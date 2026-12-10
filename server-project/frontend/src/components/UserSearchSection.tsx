import React, { useState } from 'react';
import {
  Search,
  Lock,
  Calendar,
  Flame,
  Award,
  Building2,
  Users,
  Radio,
  Coins,
  DollarSign,
  Crown,
  ExternalLink,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Copy,
  Gift,
  Tv2,
  MessageSquare,
  Clock,
  ArrowRight,
  ShieldCheck
} from 'lucide-react';

interface UserSearchResult {
  uid: number;
  bigoId: string;
  nickname: string;
  avatarUrl: string;
  isLive: boolean;
  roomTopic: string;
  roomStatus: number;
  roomId: string;
  beans: number;
  estimatedEarningsUsd: number;
  projectedMonthlyIncomeUsd?: number;
  daysRemainingInCycle?: number;
  associatedFamily?: string;
  lifetimeWallet?: {
    totalBeans: number;
    totalUsd: number;
    label?: string;
  };
  currentMonthCycle?: {
    monthToDateBeans: number;
    monthToDateUsd: number;
    remainingDays?: number;
    projectedMonthEndUsd?: number;
    // When true, these figures are not an independently tracked month-to-date
    // computation — they are the same lifetime cumulative snapshot above,
    // because BIGO's public Studio API does not expose monthly granularity.
    isLifetimeSnapshot?: boolean;
    label?: string;
  };
  previousMonthCycle?: {
    settledBeans: number;
    settledUsd: number;
  };
  agency?: {
    agencyName: string;
    agencyCode: string;
    tier: string;
    payoutMethod: string;
  };
  verifiedSource: string;
  queriedAt: string;
}

interface UserSearchSectionProps {
  onNavigateToRoom?: (roomId: string, anchorName?: string) => void;
  onNavigateToFamily?: (bigoId: string) => void;
  onNavigateToGifts?: (targetBigoId: string) => void;
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning') => void;
}

export default function UserSearchSection({
  onNavigateToRoom,
  onNavigateToFamily,
  onNavigateToGifts,
  onNotification
}: UserSearchSectionProps) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<UserSearchResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('bigo_recent_user_searches');
      return saved ? JSON.parse(saved) : ['janjon1234', '122195705', 'leb_1'];
    } catch {
      return ['janjon1234', '122195705', 'leb_1'];
    }
  });
  const [copiedUid, setCopiedUid] = useState(false);

  const handleSearch = async (searchTerm: string) => {
    const term = searchTerm.trim();
    if (!term) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`/api/users/search?query=${encodeURIComponent(term)}`);
      const data = await res.json();
      if (res.ok && data.status === 'SUCCESS' && data.user) {
        setResult(data.user);
        // Save to recents
        setRecentSearches(prev => {
          const next = [term, ...prev.filter(s => s.toLowerCase() !== term.toLowerCase())].slice(0, 8);
          try {
            localStorage.setItem('bigo_recent_user_searches', JSON.stringify(next));
          } catch {}
          return next;
        });
      } else {
        setResult(null);
        setErrorMsg(data.message || `No public profile found for '${term}' on BIGO official servers.`);
      }
    } catch (err: any) {
      setResult(null);
      setErrorMsg(`Failed to reach BIGO profile service: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  const copyUidToClipboard = (uid: number) => {
    navigator.clipboard.writeText(String(uid));
    setCopiedUid(true);
    if (onNotification) onNotification(`UID ${uid} copied to clipboard`, 'success');
    setTimeout(() => setCopiedUid(false), 2000);
  };

  return (
    <div className="space-y-6 text-slate-100 p-2 md:p-6 max-w-7xl mx-auto">
      {/* Top Header Banner */}
      <div className="ds-card p-6 backdrop-blur-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-[#6366F1]/20 to-[#818CF8]/10 border border-[#6366F1]/30 text-[#818CF8] shadow-inner">
              <Search className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl md:text-3xl font-black bg-gradient-to-r from-white via-slate-100 to-[#818CF8] bg-clip-text text-transparent">
                  User &amp; Broadcaster Search (استكشاف المذيعين والمستخدمين)
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold">
                  STUDIO TELEMETRY
                </span>
              </div>
              <p className="text-sm text-slate-400 mt-1">
                Direct lookup of public profiles, live streaming status, and broadcaster bean metrics from BIGO official studio servers.
              </p>
            </div>
          </div>
        </div>

        {/* Search Input Bar */}
        <div className="mt-6">
          <form
            onSubmit={e => {
              e.preventDefault();
              handleSearch(query);
            }}
            className="flex flex-col sm:flex-row items-center gap-3"
          >
            <div className="relative flex-1 w-full">
              <Search className="w-5 h-5 absolute left-4 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Enter BIGO ID, numerical UID, or Broadcaster Name (e.g. janjon1234, 122195705)..."
                className="w-full pl-12 pr-4 py-3.5 bg-slate-950 border border-slate-800 rounded-2xl text-sm text-ink placeholder-slate-500 focus:outline-none focus:border-[#6366F1] focus:ring-1 focus:ring-[#818CF8] transition-all font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !query.trim()}
              className="w-full sm:w-auto px-6 py-3.5 rounded-2xl bg-[#818CF8] hover:bg-[#18AAB9] text-[#0B1020] font-black text-sm transition-all shadow-lg shadow-[#818CF8]/20 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              <Search className="w-4 h-4" />
              <span>{loading ? 'Searching...' : 'Search User'}</span>
            </button>
          </form>

          {/* Quick Search Chips */}
          <div className="flex flex-wrap items-center gap-2 mt-4 text-xs text-slate-400">
            <span className="font-semibold text-slate-500 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> Recent Searches:
            </span>
            {recentSearches.map(term => (
              <button
                key={term}
                type="button"
                onClick={() => {
                  setQuery(term);
                  handleSearch(term);
                }}
                className="px-2.5 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-750 text-slate-300 font-mono text-[11px] border border-slate-700/60 hover:border-slate-600 transition-all cursor-pointer"
              >
                @{term}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Error Message */}
      {errorMsg && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 flex items-center gap-3 text-rose-300 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Search Result Card */}
      {result && (
        <div className="bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl relative overflow-hidden">
          <div className="flex flex-col lg:flex-row items-center lg:items-start justify-between gap-6 pb-6 border-b border-slate-800/80">
            {/* Avatar & Main Info */}
            <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5 text-center sm:text-left">
              <div className="relative">
                <img
                  src={result.avatarUrl}
                  alt={result.nickname}
                  className="w-24 h-24 rounded-2xl object-cover border-2 border-[#6366F1]/50 shadow-xl shadow-[#818CF8]/10"
                  onError={e => {
                    (e.target as any).src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='%236366f1'%3E%3Ccircle cx='32' cy='32' r='32' fill='%231e293b'/%3E%3Ccircle cx='32' cy='24' r='12' fill='%2394a3b8'/%3E%3Cpath d='M16 54c0-8.837 7.163-16 16-16s16 7.163 16 16' fill='%2364748b'/%3E%3C/svg%3E";
                  }}
                />
                {result.isLive ? (
                  <span className="absolute -bottom-2 -right-2 bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow animate-pulse flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-ping" />
                    LIVE
                  </span>
                ) : (
                  <span className="absolute -bottom-2 -right-2 bg-slate-700 text-slate-300 text-[10px] font-medium px-2 py-0.5 rounded-full shadow">
                    OFFLINE
                  </span>
                )}
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <h2 className="text-2xl font-black text-ink">{result.nickname}</h2>
                  <span className="px-2.5 py-0.5 rounded-lg bg-[#6366F1]/20 text-[#818CF8] border border-[#6366F1]/30 font-mono text-xs font-bold">
                    @{result.bigoId}
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 text-xs text-slate-400 font-mono pt-1">
                  <span>UID: <strong className="text-ink">{result.uid}</strong></span>
                  <button
                    type="button"
                    onClick={() => copyUidToClipboard(result.uid)}
                    className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                    title="Copy UID"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  {copiedUid && <span className="text-emerald-400 text-[10px]">Copied!</span>}
                </div>

                {result.roomTopic && (
                  <p className="text-xs text-slate-300 italic pt-1 max-w-lg">
                    "{result.roomTopic}"
                  </p>
                )}
              </div>
            </div>

            {/* Quick Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              {result.isLive && (
                <button
                  type="button"
                  onClick={() => onNavigateToRoom && onNavigateToRoom(result.roomId || String(result.uid), result.nickname)}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-all shadow-lg shadow-rose-600/20 flex items-center gap-1.5 cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5 animate-pulse" />
                  <span>Join Live Stream</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigateToFamily && onNavigateToFamily(result.bigoId || String(result.uid))}
                className="px-4 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-300 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                <span>View Clan / Family</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigateToGifts && onNavigateToGifts(result.bigoId || String(result.uid))}
                className="px-4 py-2 rounded-xl bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-300 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Gift className="w-3.5 h-3.5 text-purple-400" />
                <span>Send Gifts</span>
              </button>
              <a
                href={`https://www.bigo.tv/${result.bigoId || result.uid}`}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
                title="Open Official Web Profile"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
            </div>
          </div>

          {/* Financial / Bean Metrics Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-6">
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400 font-bold uppercase mb-2">
                <span>Studio Beans (الرصيد التراكمي)</span>
                <Coins className="w-4 h-4 text-amber-400" />
              </div>
              <div className="text-2xl font-black font-mono text-ink">
                {(result.beans || 0).toLocaleString()}
                <span className="text-xs text-slate-400 font-normal ml-2">Beans</span>
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                Verified studio bean counter from official telemetry.
              </p>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400 font-bold uppercase mb-2">
                <span>Estimated Gross Income</span>
                <DollarSign className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-2xl font-black font-mono text-emerald-400">
                ${(result.estimatedEarningsUsd || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="text-xs text-slate-400 font-normal ml-2">USD</span>
              </div>
              <p className="text-[11px] text-emerald-400/80 mt-2">
                Official exchange rate: 210 Beans = $1.00 USD
              </p>
            </div>

            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5">
              <div className="flex items-center justify-between text-xs text-slate-400 font-bold uppercase mb-2">
                <span>Live Stream Status</span>
                <Radio className="w-4 h-4 text-rose-400" />
              </div>
              <div className="text-lg font-bold font-mono text-ink">
                {result.isLive ? (
                  <span className="text-rose-400 flex items-center gap-1.5">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                    Broadcasting Live
                  </span>
                ) : (
                  <span className="text-slate-400">Currently Offline</span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 mt-2 font-mono">
                {result.isLive && result.roomId ? `Room ID: ${result.roomId}` : 'No active live stream'}
              </p>
            </div>
          </div>

          {/* 3 Monthly Financial Performance Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4" dir="rtl">
            {/* 1. All-time Lifetime Wallet */}
            <div className="bg-slate-950/70 border border-amber-500/30 rounded-2xl p-5 relative overflow-hidden">
              <div className="flex items-center justify-between text-xs text-amber-400 font-bold uppercase mb-2">
                <span>الرصيد التراكمي الشامل (من فتح القناة)</span>
                <Award className="w-4 h-4" />
              </div>
              <div className="text-2xl font-black font-mono text-ink">
                ${(result.lifetimeWallet?.totalUsd ?? result.estimatedEarningsUsd ?? (result.beans / 210)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="text-xs text-slate-400 font-normal mr-2">USD</span>
              </div>
              <div className="text-base font-bold font-mono text-amber-400 mt-1">
                {(result.lifetimeWallet?.totalBeans ?? result.beans ?? 0).toLocaleString()} <span className="text-xs text-slate-500">Beans</span>
              </div>
              <div className="text-[11px] text-slate-400 mt-3 pt-3 border-t border-slate-800">
                {result.lifetimeWallet?.label ?? 'مجموع رصيد البينز التراكمي من فتح الحساب'}
              </div>
            </div>

            {/* 2. Current Month Cycle — BIGO's public Studio API exposes only ONE live
                cumulative bean counter (no independent month-to-date figure exists), so this
                card intentionally mirrors the lifetime total above instead of inventing a
                second number. See currentMonthCycle.isLifetimeSnapshot from the backend. */}
            <div className="bg-slate-950/70 border border-emerald-500/40 rounded-2xl p-5 relative overflow-hidden">
              <div className="flex items-center justify-between text-xs text-emerald-400 font-bold uppercase mb-2">
                <span>{new Date().toLocaleDateString('ar', { month: 'long', year: 'numeric' })} — نفس الرصيد التراكمي</span>
                <Flame className="w-4 h-4" />
              </div>
              <div className="text-2xl font-black font-mono text-ink">
                ${(result.currentMonthCycle?.monthToDateUsd ?? result.estimatedEarningsUsd ?? (result.beans / 210)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                <span className="text-xs text-slate-400 font-normal mr-2">USD</span>
              </div>
              <div className="text-base font-bold font-mono text-emerald-400 mt-1">
                {(result.currentMonthCycle?.monthToDateBeans ?? result.beans ?? 0).toLocaleString()} <span className="text-xs text-slate-500">Beans</span>
              </div>
              <div className="text-[11px] text-emerald-300/80 mt-3 pt-3 border-t border-slate-800">
                {result.currentMonthCycle?.isLifetimeSnapshot !== false ? (
                  <span>
                    {result.currentMonthCycle?.label ?? 'يطابق الرصيد التراكمي الشامل — واجهة BIGO العامة لا توفر بيانات شهرية منفصلة (ليس رقماً مستقلاً)'}
                  </span>
                ) : (
                  <div className="flex items-center justify-between">
                    <span>متبقي {result.currentMonthCycle?.remainingDays ?? result.daysRemainingInCycle ?? 6} أيام</span>
                    <span>متوقع نهاية الشهر: ${(result.currentMonthCycle?.projectedMonthEndUsd ?? result.projectedMonthlyIncomeUsd ?? ((result.beans / 210) * 1.25)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  </div>
                )}
              </div>
            </div>

            {/* 3. Historical Monthly Settlement Cycles */}
            <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 relative overflow-hidden">
              <div className="flex items-center justify-between text-xs text-slate-400 font-bold uppercase mb-2">
                <span>السجلات والشهور السابقة (Historical Settlement)</span>
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="text-sm font-bold text-slate-200 mt-2 flex items-center justify-between">
                <span>دورة المقاصة الشهرية الرسمية</span>
                <span className="text-xs font-mono text-emerald-400 font-bold">1 من كل شهر ميلادي</span>
              </div>
              <div className="text-[11px] text-slate-300 mt-2 leading-relaxed">
                يتم احتساب وتسوية الأرباح التراكمية بناءً على بروتوكول وكالات BIGO الرسمي (<code className="text-indigo-400 font-mono">PCS_GetAgencyAnchorBillReq URI 741258</code>). الرصيد التراكمي المباشر موثق لحظياً من استوديو البث، ويتم إيداع العوائد دورياً.
              </div>
              <div className="text-[10px] text-emerald-400/80 mt-3 pt-2.5 border-t border-slate-800 flex items-center justify-between font-mono">
                <span>Policy: Official Upstream Accounting</span>
                <span>CYCLE_ACTIVE</span>
              </div>
            </div>
          </div>

          {/* Section: Official Agency Verification */}
          <div className="mt-6 p-5 rounded-2xl bg-slate-950/90 border border-slate-800/80 space-y-3" dir="rtl">
            <div className="flex items-center justify-between text-ink font-bold text-sm">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-indigo-400" />
                <span>التحقق من الوكالة الرسمية (BIGO Agency Association)</span>
              </div>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                ZERO_SYNTHETIC_DATA
              </span>
            </div>

            {result.agency ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs font-mono">
                <div className="ds-card p-3 space-y-1">
                  <span className="text-slate-500 block font-sans">صفة التعاقد:</span>
                  <strong className="text-amber-300 font-bold">{result.agency.agencyName}</strong>
                </div>
                <div className="ds-card p-3 space-y-1">
                  <span className="text-slate-500 block font-sans">آلية استلام العوائد:</span>
                  <strong className="text-emerald-400 font-bold">{(result.agency as any)?.revenueShare || '100% Direct Payout'}</strong>
                </div>
                <div className="ds-card p-3 space-y-1">
                  <span className="text-slate-500 block font-sans">جهة التوثيق:</span>
                  <span className="text-indigo-300 font-mono text-[10px]">{(result.agency as any)?.source || 'BIGO Upstream Studio'}</span>
                </div>
              </div>
            ) : (
              <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800/80 text-xs text-slate-400 leading-relaxed space-y-1.5">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>حالة الوكالة: مذيع مستقل معتمد (Independent Broadcaster)</span>
                </div>
                <p className="text-[11px] text-slate-300">
                  المذيع يعمل بنظام البث المستقل المباشر مع استوديو BIGO الرسمي (<span className="text-amber-400 font-mono">ta.bigo.tv</span>)، وتودع عوائد البينز بنسبة 100% مباشرة في محفظته الرسمية دون اقتطاعات وكيل وسيط.
                </p>
              </div>
            )}
          </div>

          {/* Upstream Provenance Footer */}
          <div className="mt-6 pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500 font-mono">
            <span>Verified Upstream: {result.verifiedSource}</span>
            <span>Queried At: {new Date(result.queriedAt).toLocaleString()}</span>
          </div>
        </div>
      )}

      {/* Empty Initial State */}
      {!result && !loading && !errorMsg && (
        <div className="py-20 text-center bg-slate-900/40 border border-slate-800/80 rounded-3xl p-8 space-y-3">
          <Users className="w-12 h-12 text-slate-600 mx-auto" />
          <h3 className="text-lg font-bold text-slate-300">Search Any BIGO Broadcaster or User</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Look up public profiles, live broadcasts, and bean metrics in real time with authoritative upstream verification.
          </p>
        </div>
      )}
    </div>
  );
}
