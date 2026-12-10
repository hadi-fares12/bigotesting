import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Square,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Shield,
  Server,
  Terminal,
  Settings,
  Plus,
  Trash2,
  ExternalLink,
  Users,
  Key,
  Globe,
  Radio,
  Sliders,
  Check,
  Eye,
  EyeOff
} from 'lucide-react';

interface BotSourceConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  type: 'api' | 'html';
}

interface BotStatus {
  isRunning: boolean;
  pid: number | null;
  startedAt: string | null;
  lastRunAt: string | null;
  lastCompletedCount: number;
  continuous247?: boolean;
  dailyAutoRun: boolean;
  dailyRunTime: string;
  nextScheduledRun: string | null;
  recentLogs: string[];
  totalCreatedAccounts: number;
  totalSystemAccounts?: number;
  botCreatedCount?: number;
  sources: BotSourceConfig[];
  /** Release 8a: the backend refuses /bot/start and POST /bot/config (403 BOT_DISABLED_BY_OWNER_POLICY). */
  disabledByOwnerPolicy?: boolean;
  recentLogsRedacted?: boolean;
}

interface CreatedAccount {
  nickname: string;
  phoneNumber: string;
  password: string;
  walletCode?: string;
  uid: string;
  status: string;
  createdAt: string;
}

function maskLegacyPhone(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = String(raw).trim();
  if (!trimmed) return '—';
  if (trimmed.includes('*')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return trimmed;
  const ccLen = Math.min(3, Math.max(2, digits.length - 7));
  const last4 = digits.slice(-4);
  return `+${digits.slice(0, ccLen)} ****${last4}`;
}

export default function AutoBotSection() {
  const [status, setStatus] = useState<BotStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [accounts, setAccounts] = useState<CreatedAccount[]>([]);
  const [totalAccounts, setTotalAccounts] = useState<number>(0);
  const [validLinkdCount, setValidLinkdCount] = useState<number>(0);
  const [showTableSecrets, setShowTableSecrets] = useState<boolean>(false);
  
  // Settings edit state
  const [targetCount, setTargetCount] = useState<number>(999999);
  const [continuous247, setContinuous247] = useState<boolean>(true);
  const [startIdx, setStartIdx] = useState<number>(41);
  // No default: a shared password must not ship in the public JavaScript bundle. Left empty, saving keeps the server's bot password.
  const [password, setPassword] = useState<string>('');
  const [dailyAutoRun, setDailyAutoRun] = useState<boolean>(true);
  const [dailyHour, setDailyHour] = useState<number>(4);
  const [dailyMinute, setDailyMinute] = useState<number>(0);
  const [sources, setSources] = useState<BotSourceConfig[]>([]);
  const [newSourceName, setNewSourceName] = useState<string>('');
  const [newSourceUrl, setNewSourceUrl] = useState<string>('');
  const [saveSuccess, setSaveSuccess] = useState<boolean>(false);

  const formInitializedRef = useRef<boolean>(false);
  const pollInFlightRef = useRef<boolean>(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const consecutiveErrorsRef = useRef<number>(0);

  const fetchStatus = async (signal?: AbortSignal): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bot/status?_t=${Date.now()}`, { cache: 'no-store', signal });
      if (res.ok) {
        const data: BotStatus = await res.json();
        setStatus(data);
        if (!formInitializedRef.current) {
          if (data.sources && Array.isArray(data.sources) && data.sources.length > 0) {
            setSources(data.sources);
          }
          if (data.dailyAutoRun !== undefined) {
            setDailyAutoRun(data.dailyAutoRun);
          }
          if (data.continuous247 !== undefined) {
            setContinuous247(data.continuous247);
          }
          formInitializedRef.current = true;
        }
        return true;
      }
      return false;
    } catch (e: any) {
      if (e?.name === 'AbortError') return true;
      console.error('Error fetching bot status:', e);
      return false;
    }
  };

  const fetchAccounts = async (signal?: AbortSignal): Promise<boolean> => {
    try {
      const res = await fetch(`/api/bot/verify-accounts?_t=${Date.now()}`, { cache: 'no-store', signal });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.accounts)) {
          setAccounts(data.accounts);
        }
        if (typeof data.total === 'number') {
          setTotalAccounts(data.total);
        }
        if (typeof data.validCount === 'number') {
          setValidLinkdCount(data.validCount);
        }
        return true;
      }
      return false;
    } catch (e: any) {
      if (e?.name === 'AbortError') return true;
      console.error('Error fetching bot accounts:', e);
      return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const BASE_POLL_MS = 20000;
    const MAX_BACKOFF_MS = 60000;

    const scheduleNext = (delayMs: number) => {
      if (disposed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(runPoll, delayMs);
    };

    const runPoll = async () => {
      if (disposed) return;
      if (document.hidden) {
        scheduleNext(BASE_POLL_MS);
        return;
      }
      if (pollInFlightRef.current) {
        scheduleNext(BASE_POLL_MS);
        return;
      }
      pollInFlightRef.current = true;
      const controller = new AbortController();
      abortControllerRef.current = controller;
      try {
        const [statusOk, accountsOk] = await Promise.all([
          fetchStatus(controller.signal),
          fetchAccounts(controller.signal)
        ]);
        if (disposed) return;
        if (statusOk && accountsOk) {
          consecutiveErrorsRef.current = 0;
          scheduleNext(BASE_POLL_MS);
        } else {
          consecutiveErrorsRef.current += 1;
          const backoffMs = Math.min(MAX_BACKOFF_MS, BASE_POLL_MS * Math.pow(2, consecutiveErrorsRef.current));
          scheduleNext(backoffMs);
        }
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden && !disposed && !pollInFlightRef.current) {
        scheduleNext(250);
      }
    };

    runPoll();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      disposed = true;
      if (timer) clearTimeout(timer);
      abortControllerRef.current?.abort();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  const handleStartBot = async () => {
    setActionLoading(true);
    try {
      const res = await fetch('/api/bot/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetCount: 10, startIdx, continuous: false })
      });
      const data = await res.json();
      if (!data.success) {
        alert(data.message);
      }
      await fetchStatus();
    } catch (e: any) {
      alert('Failed to start bot: ' + e.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleStopBot = async () => {
    setActionLoading(true);
    try {
      const res = await fetch('/api/bot/stop', { method: 'POST' });
      await res.json();
      await fetchStatus();
    } catch (e: any) {
      alert('Failed to stop bot: ' + e.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveConfig = async () => {
    setActionLoading(true);
    try {
      const res = await fetch('/api/bot/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetCount: 10,
          startIdx,
          ...(password ? { password } : {}),
          continuous247,
          dailyAutoRun,
          dailyRunHour: dailyHour,
          dailyRunMinute: dailyMinute,
          sources
        })
      });
      if (res.ok) {
        setSaveSuccess(true);
        setTimeout(() => setSaveSuccess(false), 2500);
        await fetchStatus();
      } else {
        // Release 8a: a refusal (403 BOT_DISABLED_BY_OWNER_POLICY) is shown, never reported as saved.
        const data = await res.json().catch(() => ({}));
        alert(data?.message || `Configuration not saved (HTTP ${res.status}).`);
      }
    } catch (e: any) {
      alert('Failed to save config: ' + e.message);
    } finally {
      setActionLoading(false);
    }
  };

  const handleToggleSource = (id: string) => {
    setSources(prev => prev.map(s => s.id === id ? { ...s, enabled: !s.enabled } : s));
  };

  const handleAddSource = () => {
    if (!newSourceName.trim() || !newSourceUrl.trim()) return;
    const newSrc: BotSourceConfig = {
      id: `src-${Date.now()}`,
      name: newSourceName.trim(),
      url: newSourceUrl.trim(),
      enabled: true,
      type: newSourceUrl.includes('api') ? 'api' : 'html'
    };
    setSources(prev => [...prev, newSrc]);
    setNewSourceName('');
    setNewSourceUrl('');
  };

  const handleRemoveSource = (id: string) => {
    setSources(prev => prev.filter(s => s.id !== id));
  };

  return (
    <div className="space-y-6 text-slate-100 animate-fadeIn" dir="rtl">
      {/* 1. Header & Live Controller Bar */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-indigo-500/30 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="absolute -top-12 -left-12 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-12 -right-12 w-48 h-48 bg-cyan-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-500 to-cyan-500 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                <Radio className="w-6 h-6 text-ink animate-pulse" />
              </div>
              <div>
                <h1 className="text-2xl font-black bg-gradient-to-r from-white via-slate-100 to-indigo-200 bg-clip-text text-transparent">
                  منظومة البوت التلقائي لتسجيل الحسابات والربط
                </h1>
                <p className="text-xs text-indigo-300/80 mt-0.5">
                  Dynamic Multi-Path HTTPS Engine • Daily Automated Run • Anti-Block Server Guard
                </p>
              </div>
            </div>
          </div>

          {/* Quick Action Controls */}
          <div className="flex items-center gap-3 w-full md:w-auto">
            {status?.isRunning ? (
              <button
                type="button"
                onClick={handleStopBot}
                disabled={actionLoading}
                className="flex-1 md:flex-none px-6 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold text-sm shadow-lg shadow-rose-600/30 transition flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>إيقاف البوت فوراً</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartBot}
                disabled={actionLoading || status?.disabledByOwnerPolicy === true}
                title={status?.disabledByOwnerPolicy ? 'Disabled by owner policy' : undefined}
                className="flex-1 md:flex-none px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm shadow-lg shadow-emerald-500/30 transition flex items-center justify-center gap-2 cursor-pointer active:scale-95"
              >
                <Play className="w-4 h-4 fill-current" />
                <span>تشغيل البوت يدوياً الآن</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => { fetchStatus(); fetchAccounts(); }}
              className="p-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-ink transition cursor-pointer"
              title="تحديث البيانات"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Status Metrics Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 mt-6">
          <div className="ds-card p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>حالة التشغيل الآن</span>
              <span className={`w-2.5 h-2.5 rounded-full ${status?.isRunning ? 'bg-emerald-400 animate-ping' : 'bg-slate-600'}`} />
            </div>
            <div className="text-lg font-black mt-1 text-ink">
              {status?.isRunning ? 'نشط ويعمل ⚡' : 'متوقف حالياً'}
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {status?.pid ? `PID: ${status.pid}` : 'جاهز للجدولة'}
            </div>
          </div>

          <div className="ds-card p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>الحسابات الموثقة (MariaDB + Linkd)</span>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="text-lg font-black mt-1 text-emerald-400">
              {status?.totalSystemAccounts ?? totalAccounts} حساب
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {validLinkdCount} موثق Linkd • أنشئ بالبوت: {status?.botCreatedCount ?? totalAccounts}
            </div>
          </div>

          <div className="ds-card p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>وضع التشغيل المستمر</span>
              <Clock className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="text-lg font-black mt-1 text-amber-300">
              {status?.continuous247 ? '24/7 مستمر دون توقف ⚡' : (status?.dailyAutoRun ? `يومياً ${status.dailyRunTime}` : 'معطل')}
            </div>
            <div className="text-[11px] text-emerald-400/90 mt-0.5">
              🛡️ درع منع التكرار الصارم نشط
            </div>
          </div>

          <div className="ds-card p-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>المسارات الديناميكية (URLs)</span>
              <Globe className="w-3.5 h-3.5 text-cyan-400" />
            </div>
            <div className="text-lg font-black mt-1 text-cyan-300">
              {sources.filter(s => s.enabled).length} مسار نشط
            </div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              من أصل {sources.length} مصادر مسجلة
            </div>
          </div>
        </div>
      </div>

      {/* 2. Main Grid: Multi-URL & Settings / Live Terminal */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column (7 cols): URL & Schedule Settings */}
        <div className="lg:col-span-7 space-y-6">
          {/* Multi-URL Dynamic Routing */}
          <div className="ds-card p-5">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2.5">
                <Globe className="w-5 h-5 text-cyan-400" />
                <h2 className="text-base font-bold text-ink">إدارة مسارات الأرقام الديناميكية (Multi-Path URLs)</h2>
              </div>
              <span className="text-xs text-slate-400">تلقائي عند انتهاء أو بطء السيرفر</span>
            </div>

            <div className="space-y-3">
              {sources.map(src => (
                <div
                  key={src.id}
                  className={`flex items-center justify-between p-3.5 rounded-xl border transition ${
                    src.enabled
                      ? 'bg-slate-800/60 border-cyan-500/40'
                      : 'bg-slate-950/40 border-slate-800/60 opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={src.enabled}
                      onChange={() => handleToggleSource(src.id)}
                      className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-sm font-bold text-ink flex items-center gap-2">
                        <span>{src.name}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800">
                          {src.type.toUpperCase()}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 font-mono mt-0.5" dir="ltr">
                        {src.url}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleRemoveSource(src.id)}
                    className="p-1.5 rounded-lg text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition cursor-pointer"
                    title="حذف المصدر"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>

            {/* Add Custom Source */}
            <div className="mt-4 pt-4 border-t border-slate-800/60 grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <input
                type="text"
                placeholder="اسم المصدر (مثال: FreeSMS UK)"
                value={newSourceName}
                onChange={e => setNewSourceName(e.target.value)}
                className="sm:col-span-4 bg-slate-950 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-ink focus:outline-none focus:border-cyan-500"
              />
              <input
                type="text"
                placeholder="رابط المصدر (https://...)"
                value={newSourceUrl}
                onChange={e => setNewSourceUrl(e.target.value)}
                className="sm:col-span-6 bg-slate-950 border border-slate-700/80 rounded-xl px-3 py-2 text-xs text-ink font-mono focus:outline-none focus:border-cyan-500"
                dir="ltr"
              />
              <button
                type="button"
                onClick={handleAddSource}
                className="sm:col-span-2 px-3 py-2 bg-cyan-600 hover:bg-cyan-500 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة</span>
              </button>
            </div>
          </div>

          {/* Daily Schedule & Execution Parameters */}
          <div className="ds-card p-5">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2.5">
                <Sliders className="w-5 h-5 text-amber-400" />
                <h2 className="text-base font-bold text-ink">إعدادات الجدولة اليومية والحماية</h2>
              </div>
              <span className="text-xs text-slate-400">تجنب الحظر التلقائي</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-slate-950/60 border border-emerald-500/30 p-3.5 rounded-xl col-span-1 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id="continuous247Toggle"
                      checked={continuous247}
                      onChange={e => setContinuous247(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500 rounded cursor-pointer"
                    />
                    <label htmlFor="continuous247Toggle" className="text-xs font-bold text-ink cursor-pointer">
                      تشغيل البوت 24/7 دون توقف (بدون حد أقصى للحسابات)
                    </label>
                  </div>
                  <span className="text-[10px] bg-emerald-950 text-emerald-400 border border-emerald-800/80 px-2 py-0.5 rounded-full font-bold">
                    UNLIMITED 24/7
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 mt-1 mr-6">
                  يعمل بشكل دائم ومتواصل مع فواصل أمان ذكية (15 ثانية) ومراقبة مستمرة لمنع تكرار أي رقم مسجل مسبقاً.
                </p>
              </div>

              <div className="bg-slate-950/60 border border-slate-800/80 p-3.5 rounded-xl">
                <label className="text-xs text-slate-300 font-bold block mb-1.5">
                  النسخ الاحتياطي والجدولة اليومية
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="dailyRunToggle"
                    checked={dailyAutoRun}
                    onChange={e => setDailyAutoRun(e.target.checked)}
                    className="w-4 h-4 accent-amber-500 rounded cursor-pointer"
                  />
                  <label htmlFor="dailyRunToggle" className="text-xs text-slate-400 cursor-pointer">
                    فحص ومزامنة يومية إضافية
                  </label>
                </div>
              </div>

              <div className="bg-slate-950/60 border border-slate-800/80 p-3.5 rounded-xl">
                <label className="text-xs text-slate-300 font-bold block mb-1.5">
                  ساعة التشغيل اليومي (24h)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="23"
                    value={dailyHour}
                    onChange={e => setDailyHour(parseInt(e.target.value) || 0)}
                    className="w-20 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-sm text-center text-ink"
                  />
                  <span className="text-xs text-slate-500">:00 صباحاً/مساءً</span>
                </div>
              </div>

              <div className="bg-slate-950/60 border border-slate-800/80 p-3.5 rounded-xl">
                <label className="text-xs text-slate-300 font-bold block mb-1.5">
                  كلمة السر الموحدة
                </label>
                <input
                  type="password"
                  value={password}
                  placeholder="Leave empty to keep the current bot password"
                  onChange={e => setPassword(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-ink font-mono"
                  dir="ltr"
                />
              </div>

              <div className="bg-slate-950/60 border border-slate-800/80 p-3.5 rounded-xl">
                <label className="text-xs text-slate-300 font-bold block mb-1.5">
                  بدء التسمية التلقائية من
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-400">l-</span>
                  <input
                    type="number"
                    min="1"
                    max="999"
                    value={startIdx}
                    onChange={e => setStartIdx(parseInt(e.target.value) || 41)}
                    className="w-24 bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1 text-sm text-center text-ink font-mono"
                  />
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-3">
              {saveSuccess && (
                <span className="text-xs text-emerald-400 flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  <span>تم حفظ الإعدادات بنجاح!</span>
                </span>
              )}
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={actionLoading || status?.disabledByOwnerPolicy === true}
                title={status?.disabledByOwnerPolicy ? 'Disabled by owner policy' : undefined}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition cursor-pointer"
              >
                حفظ إعدادات المنظومة
              </button>
            </div>
          </div>
        </div>

        {/* Right Column (5 cols): Live Terminal & Audit Output */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-slate-950 border border-slate-800 rounded-2xl p-4 shadow-xl flex flex-col h-[520px]">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Terminal className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-bold text-ink">سجل العمليات المباشر (Bot Console)</span>
              </div>
              <span className="text-[10px] text-slate-500 font-mono">auto-signup-bot.log</span>
            </div>

            <div className="flex-1 overflow-y-auto mt-3 font-mono text-[11px] text-slate-300 space-y-1 pr-1 scrollbar-thin scrollbar-thumb-slate-800" dir="ltr">
              {status?.recentLogs && status.recentLogs.length > 0 ? (
                status.recentLogs.map((logLine, idx) => (
                  <div
                    key={idx}
                    className={`leading-relaxed break-all ${
                      logLine.includes('✅') || logLine.includes('Success')
                        ? 'text-emerald-400'
                        : logLine.includes('❌') || logLine.includes('failed')
                        ? 'text-rose-400'
                        : logLine.includes('⚠')
                        ? 'text-amber-400'
                        : 'text-slate-300'
                    }`}
                  >
                    {logLine}
                  </div>
                ))
              ) : (
                <div className="text-slate-600 italic text-center py-12">
                  لا توجد عمليات نشطة حالياً. البوت في وضع الاستعداد للجدولة اليومية.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 3. Created Accounts Table (Verified LINKD_AUTHENTICATED) */}
      <div className="ds-card p-5">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-indigo-400" />
            <div>
              <h2 className="text-base font-bold text-ink">الحسابات الموثقة والمحفوظة في created_accounts.txt</h2>
              <p className="text-xs text-slate-400">جميع الحسابات نشطة ومرتبطة بسيرفر الـ Linkd واللوتري</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowTableSecrets(v => !v)}
              className="px-3 py-1 rounded-full text-xs font-bold bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 hover:bg-indigo-500/25 flex items-center gap-1.5 cursor-pointer"
            >
              {showTableSecrets ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              <span>{showTableSecrets ? 'إخفاء كلمات السر والـ PIN' : 'عرض كلمات السر والـ PIN'}</span>
            </button>
            <span className="px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              {validLinkdCount} / {totalAccounts} LINKD_AUTHENTICATED
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3">الاسم (Nickname)</th>
                <th className="py-2.5 px-3">رقم الهاتف</th>
                <th className="py-2.5 px-3">معرف الحساب (UID)</th>
                <th className="py-2.5 px-3">كلمة السر</th>
                <th className="py-2.5 px-3">ملاحظة محلية (Local wallet note — not a Wallet PIN)</th>
                <th className="py-2.5 px-3">حالة الربط</th>
                <th className="py-2.5 px-3">تاريخ الإنشاء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-slate-300">
              {accounts.map((acc, i) => (
                <tr key={i} className="hover:bg-slate-800/40 transition">
                  <td className="py-2.5 px-3 font-bold text-ink flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    <span>{acc.nickname}</span>
                  </td>
                  <td className="py-2.5 px-3 font-mono" dir="ltr">{maskLegacyPhone(acc.phoneNumber)}</td>
                  <td className="py-2.5 px-3 font-mono text-cyan-400" dir="ltr">{acc.uid}</td>
                  <td className="py-2.5 px-3 font-mono text-amber-300" dir="ltr">
                    {showTableSecrets ? (acc.password || 'Not stored') : '••••••••'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-indigo-300 tracking-wider" dir="ltr">
                    {showTableSecrets ? (acc.walletCode || '—') : '••••••'}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                      {acc.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-slate-400 font-mono text-[11px]" dir="ltr">
                    {acc.createdAt ? acc.createdAt.substring(0, 19).replace('T', ' ') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
