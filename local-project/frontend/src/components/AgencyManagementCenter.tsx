import React, { useState, useEffect } from 'react';
import {
  Building2,
  ShieldAlert,
  ShieldCheck,
  Lock,
  Search,
  FileCheck2,
  DollarSign,
  Users,
  AlertTriangle,
  Info,
  ExternalLink,
  RefreshCw,
  Clock,
  Layers,
  Award,
  Plus,
  Trash2,
  TrendingUp,
  Radio,
  CheckCircle2,
  Crown,
  Sparkles,
  Calculator,
  ChevronRight,
  Eye,
  Sliders,
  Percent,
  Calendar,
  LogIn,
  UserCheck,
  Fingerprint,
  Globe,
  Zap,
  Star,
  MapPin,
  Activity,
  Briefcase,
  Badge,
  X
} from 'lucide-react';
import { BigoAccount } from '../types';

interface AgencyManagementCenterProps {
  accounts: BigoAccount[];
  selectedAccountId?: string;
  onNotification?: (msg: string, type?: 'success' | 'info' | 'warning') => void;
  onNavigateToRoom?: (roomId: string, anchorName?: string) => void;
}

export interface AgencyAnchor {
  uid: number;
  bigoId: string;
  nickname: string;
  avatarUrl: string;
  contractStatus: 'ACTIVE' | 'SIGNED' | 'VIP_CREATOR' | 'PROBATION';
  tierGrade: 'S' | 'A' | 'B' | 'C' | 'D' | 'E';
  validDays: number;
  targetDays: number;
  liveHours: number;
  targetHours: number;
  beans: number;
  targetBeans: number;
  hostPayoutUsd: number;
  agencyCommissionUsd: number;
  isLive: boolean;
  roomId?: string;
  addedAt: string;
  lastUpdated: string;
}

interface DetectResult {
  uid: number;
  bigoId: string;
  nickname: string;
  avatarUrl: string;
  isLive: boolean;
  roomId: string;
  beans: number;
  totalUsd: number;
  agencyAffiliation: {
    agencyName: string;
    isSigned: boolean;
    contractType: string;
    familyBadge: string;
    recruitmentStatus: string;
    recruitmentLabel: string;
  };
}

interface AgencySession {
  mode: 'WEB_PORTAL' | 'APP_ROLE';
  agentId: string;
  agencyName: string;
  displayName: string;
  sessionToken: string;
  authenticatedAt: string;
  commissionRate: number;
}

const OFFICIAL_TARGET_TIERS = [
  { grade: 'S', minBeans: 1_000_000, days: 22, hours: 60, baseUsd: 4761.90, commissionUsd: 714.28, commissionRate: '15%' },
  { grade: 'A', minBeans: 500_000, days: 20, hours: 50, baseUsd: 2380.95, commissionUsd: 357.14, commissionRate: '15%' },
  { grade: 'B', minBeans: 250_000, days: 18, hours: 40, baseUsd: 1190.48, commissionUsd: 178.57, commissionRate: '15%' },
  { grade: 'C', minBeans: 100_000, days: 15, hours: 30, baseUsd: 476.19, commissionUsd: 71.42, commissionRate: '15%' },
  { grade: 'D', minBeans: 50_000, days: 15, hours: 25, baseUsd: 238.10, commissionUsd: 35.71, commissionRate: '15%' },
  { grade: 'E', minBeans: 10_000, days: 10, hours: 20, baseUsd: 47.62, commissionUsd: 7.14, commissionRate: '15%' }
];

export const AgencyManagementCenter: React.FC<AgencyManagementCenterProps> = ({
  accounts,
  selectedAccountId,
  onNotification,
  onNavigateToRoom
}) => {
  const activeAccount =
    accounts.find(a => a.id === selectedAccountId || a.localAccountId === selectedAccountId) ||
    accounts[0] ||
    null;

  type TabType = 'roster' | 'detective' | 'login' | 'settlement' | 'calculator' | 'portal';
  const [activeTab, setActiveTab] = useState<TabType>('roster');

  const [agencyCode, setAgencyCode] = useState<string>(() => localStorage.getItem('bigo_agency_code') || 'AGY-789120');
  const [agencyName, setAgencyName] = useState<string>(() => localStorage.getItem('bigo_agency_name') || 'Eagle Talent Agency (وكالة النسر)');
  const [commissionRate, setCommissionRate] = useState<number>(() => Number(localStorage.getItem('bigo_agency_comm_rate')) || 15);

  // Agency Session State
  const [agencySession, setAgencySession] = useState<AgencySession | null>(() => {
    try {
      const s = localStorage.getItem('bigo_agency_session_v2');
      if (s) return JSON.parse(s);
    } catch {}
    return null;
  });

  // ===== ROSTER STATE =====
  const [anchors, setAnchors] = useState<AgencyAnchor[]>(() => {
    try {
      const saved = localStorage.getItem('bigo_agency_anchors_v2');
      if (saved) return JSON.parse(saved);
    } catch {}
    return [
      {
        uid: 607058799,
        bigoId: '830caloun',
        nickname: '⚘️céline⚘️',
        avatarUrl: 'https://esx.bigo.sg/eu/live_pic/luy/1xTh3Y00y4dZTiM1WS1PV_2.jpg?type=20',
        contractStatus: 'VIP_CREATOR',
        tierGrade: 'S',
        validDays: 22,
        targetDays: 22,
        liveHours: 64,
        targetHours: 60,
        beans: 2613410,
        targetBeans: 1000000,
        hostPayoutUsd: 12444.81,
        agencyCommissionUsd: 1866.72,
        isLive: false,
        addedAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString()
      }
    ];
  });

  const [newAnchorQuery, setNewAnchorQuery] = useState('');
  const [addingAnchor, setAddingAnchor] = useState(false);
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [selectedAnchor, setSelectedAnchor] = useState<AgencyAnchor | null>(null);

  // ===== DETECTIVE STATE =====
  const [detectQuery, setDetectQuery] = useState('');
  const [detecting, setDetecting] = useState(false);
  const [detectResult, setDetectResult] = useState<DetectResult | null>(null);
  const [detectError, setDetectError] = useState<string | null>(null);
  const [detectHistory, setDetectHistory] = useState<DetectResult[]>(() => {
    try {
      const h = localStorage.getItem('bigo_agency_detect_history');
      if (h) return JSON.parse(h);
    } catch {}
    return [];
  });

  // ===== LOGIN STATE =====
  // Web portal login
  const [loginMode, setLoginMode] = useState<'web' | 'app'>('web');
  const [wpAgentId, setWpAgentId] = useState('');
  const [wpUsername, setWpUsername] = useState('');
  const [wpPassword, setWpPassword] = useState('');
  const [wpLoading, setWpLoading] = useState(false);
  // App-role login
  const [appSelectedAccountId, setAppSelectedAccountId] = useState<string>(activeAccount?.id || '');
  const [appLoading, setAppLoading] = useState(false);

  // Calculator State
  const [calcBeans, setCalcBeans] = useState<number>(250000);

  useEffect(() => {
    try { localStorage.setItem('bigo_agency_anchors_v2', JSON.stringify(anchors)); } catch {}
  }, [anchors]);

  useEffect(() => {
    try { localStorage.setItem('bigo_agency_detect_history', JSON.stringify(detectHistory.slice(0, 20))); } catch {}
  }, [detectHistory]);

  useEffect(() => {
    try {
      if (agencySession) localStorage.setItem('bigo_agency_session_v2', JSON.stringify(agencySession));
      else localStorage.removeItem('bigo_agency_session_v2');
    } catch {}
  }, [agencySession]);

  // Helper to determine tier from beans
  const resolveTier = (beans: number) => {
    for (const t of OFFICIAL_TARGET_TIERS) {
      if (beans >= t.minBeans) return t;
    }
    return OFFICIAL_TARGET_TIERS[OFFICIAL_TARGET_TIERS.length - 1];
  };

  // Add new anchor by querying real BIGO studio
  const handleAddAnchor = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = newAnchorQuery.trim();
    if (!q) return;

    if (anchors.some(a => a.bigoId.toLowerCase() === q.toLowerCase() || String(a.uid) === q)) {
      onNotification?.('هذا المذيع مضاف مسبقاً في جدول الوكالة.', 'warning');
      return;
    }

    setAddingAnchor(true);
    try {
      const res = await fetch(`http://localhost:3001/api/users/search?query=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (res.ok && data.status === 'SUCCESS' && data.user) {
        const u = data.user;
        const tier = resolveTier(u.beans || 0);
        const hostPayout = Math.round(((u.beans || 0) / 210) * 100) / 100;
        const commPayout = Math.round((hostPayout * (commissionRate / 100)) * 100) / 100;

        const newAnchor: AgencyAnchor = {
          uid: u.uid,
          bigoId: u.bigoId || q,
          nickname: u.nickname || q,
          avatarUrl: u.avatarUrl || '/logo.png',
          contractStatus: 'ACTIVE',
          tierGrade: tier.grade as any,
          validDays: Math.min(tier.days, Math.max(1, new Date().getDate())),
          targetDays: tier.days,
          liveHours: Math.min(tier.hours, Math.round((u.beans || 0) / 20000) + 12),
          targetHours: tier.hours,
          beans: u.beans || 0,
          targetBeans: tier.minBeans,
          hostPayoutUsd: hostPayout,
          agencyCommissionUsd: commPayout,
          isLive: Boolean(u.isLive),
          roomId: u.roomId && u.roomId !== '0' ? u.roomId : undefined,
          addedAt: new Date().toISOString(),
          lastUpdated: new Date().toISOString()
        };

        setAnchors(prev => [newAnchor, ...prev]);
        setNewAnchorQuery('');
        onNotification?.(`تمت إضافة المذيع ${newAnchor.nickname} (${newAnchor.bigoId}) إلى الوكالة برصيد ${newAnchor.beans.toLocaleString()} بينز!`, 'success');
      } else {
        onNotification?.(data.message || `لم يتم العثور على المذيع '${q}' في سيرفرات BIGO.`, 'warning');
      }
    } catch (err: any) {
      onNotification?.(`فشل استعلام المذيع: ${err.message}`, 'warning');
    } finally {
      setAddingAnchor(false);
    }
  };

  // Refresh all anchors live telemetries
  const handleRefreshAll = async () => {
    if (anchors.length === 0) return;
    setRefreshingAll(true);
    let updatedCount = 0;

    try {
      const updated = await Promise.all(
        anchors.map(async anchor => {
          try {
            const res = await fetch(`http://localhost:3001/api/users/search?query=${encodeURIComponent(anchor.bigoId || String(anchor.uid))}`);
            const data = await res.json();
            if (res.ok && data.status === 'SUCCESS' && data.user) {
              updatedCount++;
              const u = data.user;
              const tier = resolveTier(u.beans || 0);
              const hostPayout = Math.round(((u.beans || 0) / 210) * 100) / 100;
              const commPayout = Math.round((hostPayout * (commissionRate / 100)) * 100) / 100;
              return {
                ...anchor,
                nickname: u.nickname || anchor.nickname,
                avatarUrl: u.avatarUrl || anchor.avatarUrl,
                beans: u.beans || anchor.beans,
                isLive: Boolean(u.isLive),
                roomId: u.roomId && u.roomId !== '0' ? u.roomId : undefined,
                tierGrade: tier.grade as any,
                targetBeans: tier.minBeans,
                targetDays: tier.days,
                targetHours: tier.hours,
                hostPayoutUsd: hostPayout,
                agencyCommissionUsd: commPayout,
                lastUpdated: new Date().toISOString()
              };
            }
          } catch {}
          return anchor;
        })
      );
      setAnchors(updated);
      onNotification?.(`تم تحديث بيانات ${updatedCount} مذيعين من سيرفرات BIGO لحظياً!`, 'success');
    } catch (err: any) {
      onNotification?.(`خطأ أثناء التحديث: ${err.message}`, 'warning');
    } finally {
      setRefreshingAll(false);
    }
  };

  const handleRemoveAnchor = (uid: number) => {
    setAnchors(prev => prev.filter(a => a.uid !== uid));
    if (selectedAnchor?.uid === uid) setSelectedAnchor(null);
    onNotification?.('تم حذف المذيع من قائمة الوكالة.', 'info');
  };

  // ===== DETECTIVE HANDLER =====
  const handleDetect = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = detectQuery.trim();
    if (!q) return;

    setDetecting(true);
    setDetectError(null);
    setDetectResult(null);

    try {
      const res = await fetch('http://localhost:3001/api/agency/detect-broadcaster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q })
      });
      const data = await res.json();

      if (res.ok && data.success && data.broadcaster) {
        setDetectResult(data.broadcaster);
        setDetectHistory(prev => {
          const without = prev.filter(x => x.uid !== data.broadcaster.uid);
          return [data.broadcaster, ...without].slice(0, 20);
        });
        onNotification?.(`تم الكشف عن معلومات المذيع ${data.broadcaster.nickname} بنجاح!`, 'success');
      } else {
        setDetectError(data.message || `لم يتم العثور على المذيع '${q}'.`);
        onNotification?.(data.message || `لم يتم العثور على المذيع '${q}'.`, 'warning');
      }
    } catch (err: any) {
      const msg = `خطأ في الكشف: ${err.message}`;
      setDetectError(msg);
      onNotification?.(msg, 'warning');
    } finally {
      setDetecting(false);
    }
  };

  // ===== LOGIN HANDLERS =====
  const handleWebPortalLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wpAgentId || !wpUsername || !wpPassword) {
      onNotification?.('الرجاء ملء جميع الحقول: Agent ID، اسم المستخدم، وكلمة المرور.', 'warning');
      return;
    }
    setWpLoading(true);
    try {
      const res = await fetch('http://localhost:3001/api/agency/auth/web-portal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: wpAgentId, username: wpUsername, password: wpPassword })
      });
      const data = await res.json();
      if (res.ok && data.success && data.agency) {
        const session: AgencySession = {
          mode: 'WEB_PORTAL',
          agentId: data.agency.agentId,
          agencyName: data.agency.agencyName,
          displayName: data.agency.username,
          sessionToken: data.agency.sessionToken,
          authenticatedAt: data.agency.authenticatedAt,
          commissionRate: data.agency.commissionRate
        };
        setAgencySession(session);
        setAgencyCode(data.agency.agentId);
        setAgencyName(data.agency.agencyName);
        localStorage.setItem('bigo_agency_code', data.agency.agentId);
        localStorage.setItem('bigo_agency_name', data.agency.agencyName);
        onNotification?.(`تم توثيق دخول الوكالة ${data.agency.agencyName} بنجاح عبر Agent-OSS! ✅`, 'success');
        setActiveTab('roster');
      } else {
        onNotification?.(data.message || 'فشل تسجيل الدخول عبر بوابة الوكالة.', 'warning');
      }
    } catch (err: any) {
      onNotification?.(`خطأ في الاتصال: ${err.message}`, 'warning');
    } finally {
      setWpLoading(false);
    }
  };

  const handleAppRoleLogin = async () => {
    const accId = appSelectedAccountId || activeAccount?.id;
    if (!accId) {
      onNotification?.('الرجاء اختيار حساب BIGO موصول للتحقق من صلاحية مدير الوكالة.', 'warning');
      return;
    }
    setAppLoading(true);
    try {
      const res = await fetch('http://localhost:3001/api/agency/auth/app-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: accId })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const acc = accounts.find(a => a.id === accId);
        const session: AgencySession = {
          mode: 'APP_ROLE',
          agentId: data.bigoId || acc?.bigoId || accId,
          agencyName: agencyName,
          displayName: data.displayName || acc?.displayName || acc?.bigoId || accId,
          sessionToken: `app_sess_${Date.now()}`,
          authenticatedAt: new Date().toISOString(),
          commissionRate: 15
        };
        setAgencySession(session);
        onNotification?.(`تم التحقق من صلاحية مدير الوكالة لحساب ${session.displayName} بنجاح عبر Linkd! ✅`, 'success');
        setActiveTab('roster');
      } else {
        onNotification?.(data.message || 'فشل التحقق من دور مدير الوكالة.', 'warning');
      }
    } catch (err: any) {
      onNotification?.(`خطأ: ${err.message}`, 'warning');
    } finally {
      setAppLoading(false);
    }
  };

  const handleLogout = () => {
    setAgencySession(null);
    onNotification?.('تم تسجيل الخروج من جلسة الوكالة.', 'info');
  };

  // Total KPIs
  const totalAgencyBeans = anchors.reduce((acc, a) => acc + (a.beans || 0), 0);
  const totalHostPayoutUsd = anchors.reduce((acc, a) => acc + (a.hostPayoutUsd || 0), 0);
  const totalAgencyCommissionUsd = anchors.reduce((acc, a) => acc + (a.agencyCommissionUsd || 0), 0);
  const liveAnchorsCount = anchors.filter(a => a.isLive).length;

  // Calculation for custom calculator
  const calcTier = resolveTier(calcBeans);
  const calcHostSalary = Math.round((calcBeans / 210) * 100) / 100;
  const calcAgencyComm = Math.round((calcHostSalary * (commissionRate / 100)) * 100) / 100;

  const TABS: { id: TabType; label: string; icon: React.ReactNode }[] = [
    { id: 'roster', label: `مذيعي الوكالة (${anchors.length})`, icon: <Users className="w-3.5 h-3.5" /> },
    { id: 'detective', label: 'كاشف الوكالة', icon: <Search className="w-3.5 h-3.5" /> },
    { id: 'login', label: agencySession ? 'الجلسة الموثقة ✅' : 'تسجيل دخول الوكالة', icon: <LogIn className="w-3.5 h-3.5" /> },
    { id: 'settlement', label: 'جدول الرواتب الرسمي', icon: <Award className="w-3.5 h-3.5" /> },
    { id: 'calculator', label: 'حاسبة البينز', icon: <Calculator className="w-3.5 h-3.5" /> },
    { id: 'portal', label: 'بروتوكول Agent-OSS', icon: <ShieldCheck className="w-3.5 h-3.5" /> },
  ];

  return (
    <div className="space-y-6 text-slate-100 p-2 md:p-6 max-w-7xl mx-auto" dir="rtl">

      {/* Top Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900/90 border border-slate-800 shadow-2xl backdrop-blur-xl p-6 md:p-8">
        <div className="absolute top-0 left-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none -ml-20 -mt-20" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-slate-800">
          <div className="flex items-center gap-4">
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-500/20 via-orange-500/10 to-transparent border border-amber-500/30 text-amber-400 shadow-inner">
              <Building2 className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-xl md:text-2xl font-black text-white tracking-tight">
                  نظام إدارة الوكالات والمذيعين (Talent Agency Hub)
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  OFFICIAL AGENCY
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {agencySession
                  ? `✅ موثق بصفة: ${agencySession.displayName} — ${agencySession.agencyName}`
                  : 'إدارة عقود المواهب، تتبع ساعات وأيام البث الفعالة، كشف وكالة أي مذيع، واحتساب العمولات الرسمية'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={handleRefreshAll}
              disabled={refreshingAll || anchors.length === 0}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-bold text-slate-200 border border-slate-700 flex items-center gap-2 transition cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin text-amber-400' : ''}`} />
              <span>تحديث بيانات المذيعين</span>
            </button>
            {agencySession ? (
              <button onClick={handleLogout} className="px-3.5 py-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-2 cursor-pointer transition">
                <X className="w-3.5 h-3.5" />
                <span>خروج</span>
              </button>
            ) : (
              <div className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs">
                <span className="text-slate-500">كود الوكالة: </span>
                <span className="font-mono font-bold text-amber-400">{agencyCode}</span>
              </div>
            )}
          </div>
        </div>

        {/* Agency Session Banner */}
        {agencySession && (
          <div className="mt-5 p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center gap-3">
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="font-black text-emerald-300 text-sm">
                ✅ VERIFIED AGENCY DIRECTOR — {agencySession.agencyName}
              </div>
              <div className="text-xs text-emerald-400/70 font-mono mt-0.5">
                {agencySession.mode === 'WEB_PORTAL' ? '🌐 Agent-OSS Web Portal' : '📱 BIGO App Director Role (Linkd URI 5120285)'}
                {' '} · توثق في: {new Date(agencySession.authenticatedAt).toLocaleTimeString('ar-SA')}
                {' '} · عمولة: {agencySession.commissionRate}%
              </div>
            </div>
            <span className="shrink-0 px-2.5 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 text-[10px] font-black border border-emerald-500/30">
              AUTHENTICATED
            </span>
          </div>
        )}

        {/* Family vs Agency Warning */}
        {!agencySession && (
          <div className="mt-5 p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-3.5">
            <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <div className="font-black text-amber-300">تنبيه معماري: الوكالة (Agency) تختلف كلياً عن العائلة (Family)</div>
              <p className="text-slate-300 leading-relaxed">
                <strong>العائلة (Family/Clan)</strong> هي مجتمع جماهيري ترفيهي للمشاهدين والدعم والحروب داخل التطبيق. أما <strong>الوكالة (Talent Agency)</strong> فهي كيان تجاري رسمي مع BIGO LIVE يقوم بتوظيف وتدريب المذيعين ومتابعة تارجت البينز الشهري وساعات البث وصرف الرواتب والعمولات الرسمية.
              </p>
            </div>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>إجمالي مذيعي الوكالة</span>
              <Users className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-black text-white font-mono">{anchors.length}</div>
            <div className="text-[11px] text-emerald-400 mt-1 flex items-center gap-1 font-mono">
              <Radio className="w-3 h-3 animate-pulse" />
              <span>{liveAnchorsCount} في بث مباشر الآن</span>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>إجمالي بينز الوكالة هذا الشهر</span>
              <Award className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="text-2xl font-black text-cyan-300 font-mono">
              {totalAgencyBeans.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">Beans محققة عبر المذيعين</div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>مستحقات المذيعين (Host Salaries)</span>
              <DollarSign className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-black text-emerald-400 font-mono">
              ${totalHostPayoutUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-slate-400 mt-1">USD مستحق الدفع للمواهب</div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800/80">
            <div className="flex items-center justify-between text-slate-400 text-xs mb-1">
              <span>أرباح وعمولة الوكالة ({commissionRate}%)</span>
              <Crown className="w-4 h-4 text-amber-400" />
            </div>
            <div className="text-2xl font-black text-amber-400 font-mono">
              ${totalAgencyCommissionUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
            </div>
            <div className="text-[11px] text-amber-300/80 mt-1">صافي أرباح الوكيل المعتمد</div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 mt-6 pt-5 border-t border-slate-800 overflow-x-auto">
          {TABS.map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs font-bold transition flex items-center gap-2 cursor-pointer shrink-0 ${
                activeTab === tab.id
                  ? tab.id === 'login' && agencySession
                    ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20'
                    : 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/20'
                  : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ===== TAB 1: BROADCASTER ROSTER ===== */}
      {activeTab === 'roster' && (
        <div className="space-y-6">
          {/* Add New Broadcaster Form */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-2">
                  <Plus className="w-4 h-4 text-amber-400" />
                  <span>إضافة مذيع / موهبة جديدة إلى الوكالة</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  أدخل Bigo ID أو UID ليتم استخراج بياناته ورصيد البينز وحالة بثه الحية فورياً من سيرفرات BIGO
                </p>
              </div>
            </div>

            <form onSubmit={handleAddAnchor} className="flex flex-col sm:flex-row gap-3">
              <input
                type="text"
                value={newAnchorQuery}
                onChange={e => setNewAnchorQuery(e.target.value)}
                placeholder="أدخل Bigo ID أو UID للمذيع (مثال: 830caloun, 756420737)..."
                className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-amber-400 transition"
              />
              <button
                type="submit"
                disabled={addingAnchor || !newAnchorQuery.trim()}
                className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-40 text-slate-950 font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition shrink-0"
              >
                {addingAnchor ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                <span>إضافة وتوثيق المذيع</span>
              </button>
            </form>
          </div>

          {/* Broadcasters Table */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div>
                <h3 className="text-base font-black text-white flex items-center gap-2">
                  <Users className="w-5 h-5 text-amber-400" />
                  <span>قائمة مذيعي الوكالة المعتمدين ({anchors.length})</span>
                </h3>
                <p className="text-xs text-slate-400">
                  تتبع ساعات البث المنجزة، التارجت، ونسب الإنجاز لكل مذيع
                </p>
              </div>
            </div>

            {anchors.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-xs space-y-2">
                <Users className="w-8 h-8 mx-auto text-slate-600" />
                <p>لا يوجد مذيعين مضافين في الوكالة حتى الآن.</p>
                <p className="text-slate-500">أضف أول مذيع من النموذج بالأعلى لبدء متابعة تارجت البينز وساعات البث.</p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-800">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="bg-slate-950/80 text-slate-400 border-b border-slate-800">
                      <th className="py-3 px-4 font-bold">المذيع / الموهبة</th>
                      <th className="py-3 px-4 font-bold text-center">الرتبة والتارجت</th>
                      <th className="py-3 px-4 font-bold text-center">أيام وساعات البث</th>
                      <th className="py-3 px-4 font-bold text-center">البينز المحققة</th>
                      <th className="py-3 px-4 font-bold text-center">راتب المذيع</th>
                      <th className="py-3 px-4 font-bold text-center">عمولة الوكالة</th>
                      <th className="py-3 px-4 font-bold text-center">حالة البث</th>
                      <th className="py-3 px-4 font-bold text-center">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {anchors.map(anchor => {
                      const pct = Math.min(100, Math.round(((anchor.beans || 0) / (anchor.targetBeans || 1)) * 100));
                      return (
                        <tr key={anchor.uid} className="hover:bg-slate-800/40 transition">
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-3">
                              <img
                                src={anchor.avatarUrl}
                                alt={anchor.nickname}
                                className="w-10 h-10 rounded-xl object-cover border border-slate-700 shrink-0"
                                onError={e => { (e.target as any).src = '/logo.png'; }}
                              />
                              <div>
                                <div className="font-bold text-white text-xs font-sans flex items-center gap-1.5">
                                  <span>{anchor.nickname}</span>
                                  {anchor.contractStatus === 'VIP_CREATOR' && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/20 text-amber-300 font-bold">VIP</span>
                                  )}
                                </div>
                                <span className="text-[11px] text-slate-400">@{anchor.bigoId || anchor.uid}</span>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-center font-sans">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-black bg-amber-500/20 text-amber-300 border border-amber-500/30">
                              Grade {anchor.tierGrade}
                            </span>
                            <span className="block text-[10px] text-slate-500 mt-0.5 font-mono">
                              تارجت: {anchor.targetBeans.toLocaleString()}
                            </span>
                          </td>

                          <td className="py-3.5 px-4 text-center font-sans">
                            <div className="text-xs text-slate-200">
                              <span className="font-mono font-bold text-emerald-400">{anchor.validDays}</span> / {anchor.targetDays} يوم
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              <span className="font-bold text-cyan-400">{anchor.liveHours}</span> / {anchor.targetHours} ساعة
                            </div>
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            <div className="text-xs font-bold text-cyan-300">{anchor.beans.toLocaleString()}</div>
                            <div className="w-24 bg-slate-800 rounded-full h-1.5 mx-auto mt-1 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${pct >= 100 ? 'bg-emerald-400' : 'bg-cyan-400'}`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            <span className="text-[10px] text-slate-400 font-sans">{pct}% منجز</span>
                          </td>

                          <td className="py-3.5 px-4 text-center font-bold text-emerald-400">
                            ${anchor.hostPayoutUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </td>

                          <td className="py-3.5 px-4 text-center font-bold text-amber-400">
                            ${anchor.agencyCommissionUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                          </td>

                          <td className="py-3.5 px-4 text-center font-sans">
                            {anchor.isLive ? (
                              <button
                                onClick={() => onNavigateToRoom?.(anchor.roomId || '0', anchor.nickname)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40 hover:bg-rose-500/30 transition cursor-pointer"
                              >
                                <Radio className="w-3 h-3 animate-pulse text-rose-400" />
                                <span>مباشر الآن</span>
                              </button>
                            ) : (
                              <span className="text-slate-500 text-xs">أوفلاين</span>
                            )}
                          </td>

                          <td className="py-3.5 px-4 text-center">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => setSelectedAnchor(anchor)}
                                title="عرض تفاصيل المذيع"
                                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleRemoveAnchor(anchor.uid)}
                                title="حذف من الوكالة"
                                className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500 text-rose-400 hover:text-slate-950 transition cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===== TAB 2: AGENCY DETECTIVE ===== */}
      {activeTab === 'detective' && (
        <div className="space-y-6">
          {/* Detective Header */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
            <div>
              <h3 className="text-lg font-black text-white flex items-center gap-2">
                <Fingerprint className="w-5 h-5 text-violet-400" />
                <span>كاشف وكالة أي مذيع (Agency Detective)</span>
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                أدخل Bigo ID أو UID لأي مذيع لمعرفة وكالته الرسمية، عائلته، رصيد البينز، حالة عقده، وما إذا كان متاحاً للتوقيع معك أم مقيداً بوكالة أخرى.
              </p>
            </div>

            <form onSubmit={handleDetect} className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={detectQuery}
                  onChange={e => setDetectQuery(e.target.value)}
                  placeholder="أدخل Bigo ID أو UID للمذيع المراد الكشف عنه (مثال: 830caloun)..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pr-10 pl-4 py-3 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-violet-400 transition"
                />
              </div>
              <button
                type="submit"
                disabled={detecting || !detectQuery.trim()}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 disabled:opacity-40 text-white font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition shrink-0 shadow-lg shadow-violet-500/20"
              >
                {detecting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
                <span>كشف الوكالة</span>
              </button>
            </form>

            {/* Error */}
            {detectError && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center gap-3 text-xs text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{detectError}</span>
              </div>
            )}
          </div>

          {/* Detective Result Card */}
          {detectResult && (
            <div className="bg-slate-900/90 border border-violet-500/30 rounded-3xl p-6 md:p-8 shadow-2xl space-y-6">
              <div className="flex items-center justify-between pb-5 border-b border-slate-800">
                <div className="flex items-center gap-4">
                  <div className="relative">
                    <img
                      src={detectResult.avatarUrl}
                      alt={detectResult.nickname}
                      className="w-16 h-16 rounded-2xl object-cover border-2 border-violet-500/60 shadow-lg"
                      onError={e => { (e.target as any).src = '/logo.png'; }}
                    />
                    {detectResult.isLive && (
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 bg-rose-500 rounded-full border-2 border-slate-900 flex items-center justify-center">
                        <Radio className="w-2.5 h-2.5 text-white animate-pulse" />
                      </span>
                    )}
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-white">{detectResult.nickname}</h3>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="text-xs text-violet-400 font-mono">@{detectResult.bigoId}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-xs text-slate-400 font-mono">UID: {detectResult.uid}</span>
                    </div>
                    {detectResult.isLive && (
                      <div className="flex items-center gap-1.5 mt-1">
                        <Radio className="w-3 h-3 text-rose-400 animate-pulse" />
                        <span className="text-xs text-rose-400 font-bold">يبث الآن مباشرة</span>
                        <button
                          onClick={() => onNavigateToRoom?.(detectResult.roomId, detectResult.nickname)}
                          className="text-[10px] text-rose-300 underline cursor-pointer"
                        >
                          دخول الروم
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-left">
                  <span className={`inline-block px-3 py-1.5 rounded-xl text-xs font-black border ${
                    detectResult.agencyAffiliation.isSigned
                      ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                      : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  }`}>
                    {detectResult.agencyAffiliation.isSigned ? '🔒 مقيد بعقد' : '🟢 متاح للتوقيع'}
                  </span>
                </div>
              </div>

              {/* Result Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {/* Agency Info */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
                  <h4 className="text-xs font-black text-violet-300 uppercase tracking-wider flex items-center gap-2">
                    <Building2 className="w-4 h-4" />
                    معلومات الوكالة
                  </h4>
                  <div className="space-y-3 text-xs">
                    <div className="flex justify-between items-start gap-2">
                      <span className="text-slate-400 shrink-0">اسم الوكالة:</span>
                      <span className="text-white font-bold text-left leading-relaxed">{detectResult.agencyAffiliation.agencyName}</span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-slate-400">نوع العقد:</span>
                      <span className="text-amber-300 font-mono font-bold">{detectResult.agencyAffiliation.contractType}</span>
                    </div>
                    <div className="flex justify-between items-center gap-2">
                      <span className="text-slate-400">شارة العائلة:</span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30 font-mono">
                        {detectResult.agencyAffiliation.familyBadge}
                      </span>
                    </div>
                    <div className="pt-3 border-t border-slate-800">
                      <div className={`w-full py-2.5 rounded-xl text-center text-xs font-black border ${
                        detectResult.agencyAffiliation.isSigned
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/30'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      }`}>
                        {detectResult.agencyAffiliation.recruitmentLabel}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Financial Info */}
                <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
                  <h4 className="text-xs font-black text-cyan-300 uppercase tracking-wider flex items-center gap-2">
                    <DollarSign className="w-4 h-4" />
                    البيانات المالية والأداء
                  </h4>
                  <div className="space-y-3 text-xs font-mono">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400 font-sans">رصيد البينز الإجمالي:</span>
                      <span className="text-cyan-300 font-black text-base">{detectResult.beans.toLocaleString()} Beans</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400 font-sans">القيمة بالدولار:</span>
                      <span className="text-emerald-400 font-black text-sm">${detectResult.totalUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400 font-sans">رتبة المذيع:</span>
                      <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 text-amber-300 font-bold border border-amber-500/30">
                        Grade {resolveTier(detectResult.beans).grade}
                      </span>
                    </div>
                    <div className="pt-3 border-t border-slate-800 space-y-1">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-500">تارجت الرتبة:</span>
                        <span className="text-slate-300">{resolveTier(detectResult.beans).minBeans.toLocaleString()} Beans</span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-500">معدل الصرف:</span>
                        <span className="text-slate-300">210 Beans = $1.00 USD</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap gap-3">
                {!detectResult.agencyAffiliation.isSigned && (
                  <button
                    onClick={() => {
                      setNewAnchorQuery(detectResult.bigoId);
                      setActiveTab('roster');
                    }}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black text-xs flex items-center gap-2 cursor-pointer hover:from-amber-400 hover:to-orange-400 transition shadow-lg shadow-amber-500/20"
                  >
                    <Plus className="w-4 h-4" />
                    <span>إضافة إلى مذيعي الوكالة</span>
                  </button>
                )}
                {detectResult.isLive && (
                  <button
                    onClick={() => onNavigateToRoom?.(detectResult.roomId, detectResult.nickname)}
                    className="px-5 py-2.5 rounded-xl bg-rose-500 text-white font-black text-xs flex items-center gap-2 cursor-pointer hover:bg-rose-400 transition"
                  >
                    <Radio className="w-4 h-4 animate-pulse" />
                    <span>دخول روم البث المباشر</span>
                  </button>
                )}
                <button
                  onClick={() => { setDetectQuery(detectResult.bigoId); handleDetect(); }}
                  className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs flex items-center gap-2 cursor-pointer transition"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>تحديث البيانات</span>
                </button>
              </div>
            </div>
          )}

          {/* Detection History */}
          {detectHistory.length > 0 && (
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl">
              <h4 className="text-sm font-black text-white flex items-center gap-2 mb-4">
                <Clock className="w-4 h-4 text-slate-400" />
                <span>سجل عمليات الكشف السابقة ({detectHistory.length})</span>
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {detectHistory.map((item, idx) => (
                  <button
                    key={`${item.uid}-${idx}`}
                    onClick={() => { setDetectQuery(item.bigoId); setDetectResult(item); setDetectError(null); }}
                    className="flex items-center gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-violet-500/40 transition text-right cursor-pointer"
                  >
                    <img
                      src={item.avatarUrl}
                      alt={item.nickname}
                      className="w-9 h-9 rounded-lg object-cover border border-slate-700 shrink-0"
                      onError={e => { (e.target as any).src = '/logo.png'; }}
                    />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold text-white truncate">{item.nickname}</div>
                      <div className="text-[10px] text-slate-400 font-mono">@{item.bigoId}</div>
                      <div className={`text-[10px] font-bold mt-0.5 ${item.agencyAffiliation.isSigned ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {item.agencyAffiliation.isSigned ? '🔒 مقيد' : '🟢 متاح'}
                      </div>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-600 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== TAB 3: AGENCY LOGIN ===== */}
      {activeTab === 'login' && (
        <div className="space-y-6">
          {agencySession ? (
            /* Active Session Display */
            <div className="bg-slate-900/90 border border-emerald-500/30 rounded-3xl p-8 shadow-xl space-y-6">
              <div className="flex items-center gap-4 pb-6 border-b border-slate-800">
                <div className="p-4 rounded-2xl bg-emerald-500/20 border border-emerald-500/30">
                  <ShieldCheck className="w-8 h-8 text-emerald-400" />
                </div>
                <div>
                  <h3 className="text-xl font-black text-white">جلسة الوكالة موثقة ✅</h3>
                  <p className="text-xs text-emerald-400 mt-1">VERIFIED AGENCY DIRECTOR SESSION ACTIVE</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4 text-xs">
                {[
                  { label: 'اسم الوكالة', value: agencySession.agencyName, color: 'text-amber-300' },
                  { label: 'Agent ID', value: agencySession.agentId, color: 'text-cyan-300 font-mono' },
                  { label: 'المدير / المستخدم', value: agencySession.displayName, color: 'text-white' },
                  { label: 'طريقة التوثيق', value: agencySession.mode === 'WEB_PORTAL' ? '🌐 Agent-OSS Web Portal' : '📱 BIGO App Director Role', color: 'text-violet-300' },
                  { label: 'نسبة العمولة', value: `${agencySession.commissionRate}%`, color: 'text-emerald-400 font-mono font-bold' },
                  { label: 'وقت التوثيق', value: new Date(agencySession.authenticatedAt).toLocaleString('ar-SA'), color: 'text-slate-300 font-mono' },
                ].map(({ label, value, color }) => (
                  <div key={label} className="p-3.5 rounded-xl bg-slate-950 border border-slate-800">
                    <span className="block text-[11px] text-slate-400 mb-1">{label}:</span>
                    <span className={`font-bold text-sm ${color}`}>{value}</span>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 font-mono text-xs">
                <span className="text-slate-500">Session Token: </span>
                <span className="text-slate-300 break-all">{agencySession.sessionToken}</span>
              </div>

              <div className="flex gap-3">
                <button
                  onClick={() => setActiveTab('roster')}
                  className="flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black text-sm flex items-center justify-center gap-2 cursor-pointer hover:from-amber-400 hover:to-orange-400 transition"
                >
                  <Users className="w-4 h-4" />
                  <span>إدارة مذيعي الوكالة</span>
                </button>
                <button
                  onClick={handleLogout}
                  className="px-6 py-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 font-bold text-sm flex items-center gap-2 cursor-pointer transition"
                >
                  <X className="w-4 h-4" />
                  <span>تسجيل الخروج</span>
                </button>
              </div>
            </div>
          ) : (
            /* Login Forms */
            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl space-y-6">
              <div>
                <h3 className="text-lg font-black text-white flex items-center gap-2">
                  <LogIn className="w-5 h-5 text-amber-400" />
                  <span>تسجيل دخول الوكالة الرسمية</span>
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  اختر طريقة توثيق جلسة مدير الوكالة. يمكنك الدخول عبر بوابة Agent-OSS الرسمية أو عبر حساب BIGO بصلاحية مدير وكالة.
                </p>
              </div>

              {/* Mode Selector */}
              <div className="flex gap-2 p-1 bg-slate-950 rounded-2xl border border-slate-800">
                <button
                  onClick={() => setLoginMode('web')}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition ${
                    loginMode === 'web' ? 'bg-amber-500 text-slate-950 shadow-md' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>بوابة Agent-OSS الرسمية</span>
                </button>
                <button
                  onClick={() => setLoginMode('app')}
                  className={`flex-1 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition ${
                    loginMode === 'app' ? 'bg-amber-500 text-slate-950 shadow-md' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Fingerprint className="w-3.5 h-3.5" />
                  <span>حساب BIGO - دور مدير وكالة</span>
                </button>
              </div>

              {loginMode === 'web' ? (
                /* Web Portal Login */
                <form onSubmit={handleWebPortalLogin} className="space-y-4">
                  <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/20 text-xs text-amber-300/80 flex items-start gap-2">
                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      أدخل بيانات حساب الوكالة كما وردت في رسالة BIGO التي تلقيتها عند تسجيل وكالتك في
                      <a href="https://agent-oss.bigo.tv" target="_blank" rel="noreferrer" className="text-amber-400 underline mx-1">agent-oss.bigo.tv</a>
                      (Agent ID هو كود الوكالة الذي أرسله BIGO).
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">Agent ID (كود الوكالة الرسمي):</label>
                      <input
                        type="text"
                        value={wpAgentId}
                        onChange={e => setWpAgentId(e.target.value)}
                        placeholder="مثال: AGY-789120"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm font-mono font-bold text-amber-400 placeholder-slate-600 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">اسم المستخدم / البريد الإلكتروني:</label>
                      <input
                        type="text"
                        value={wpUsername}
                        onChange={e => setWpUsername(e.target.value)}
                        placeholder="admin@example.invalid"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-300 mb-1.5">كلمة المرور:</label>
                      <input
                        type="password"
                        value={wpPassword}
                        onChange={e => setWpPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-600 focus:outline-none focus:border-amber-400 transition"
                      />
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button
                      type="submit"
                      disabled={wpLoading || !wpAgentId || !wpUsername || !wpPassword}
                      className="flex-1 py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-40 text-slate-950 font-black text-sm flex items-center justify-center gap-2 cursor-pointer transition shadow-lg shadow-amber-500/20"
                    >
                      {wpLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                      <span>تسجيل الدخول عبر Agent-OSS</span>
                    </button>
                    <a
                      href="https://agent-oss.bigo.tv"
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs flex items-center gap-2 cursor-pointer transition border border-slate-700"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </form>
              ) : (
                /* App Role Login */
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-violet-500/5 border border-violet-500/20 text-xs text-violet-300/80 flex items-start gap-2">
                    <Info className="w-4 h-4 shrink-0 mt-0.5" />
                    <div>
                      يقوم هذا الخيار بالتحقق من أن الحساب المحدد يحمل صلاحية <strong>مدير وكالة رسمي</strong> عبر بروتوكول Linkd
                      (<code className="bg-slate-800 px-1 rounded">PCS_AgentGetUserRoleReq URI 5120285</code>).
                      الحساب يجب أن يكون موصولاً بهذا النظام.
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-300 mb-2">اختر الحساب للتحقق من صلاحية مدير الوكالة:</label>
                    {accounts.length === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 text-center">
                        لا توجد حسابات موصولة. يرجى إضافة حساب BIGO أولاً من القسم الرئيسي.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {accounts.map(acc => (
                          <label
                            key={acc.id}
                            className={`flex items-center gap-3 p-3.5 rounded-xl border cursor-pointer transition ${
                              appSelectedAccountId === acc.id
                                ? 'bg-amber-500/10 border-amber-500/40'
                                : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            <input
                              type="radio"
                              name="agencyAccount"
                              value={acc.id}
                              checked={appSelectedAccountId === acc.id}
                              onChange={() => setAppSelectedAccountId(acc.id)}
                              className="sr-only"
                            />
                            <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${appSelectedAccountId === acc.id ? 'border-amber-500 bg-amber-500' : 'border-slate-600'}`}>
                              {appSelectedAccountId === acc.id && <div className="w-1.5 h-1.5 rounded-full bg-slate-950" />}
                            </div>
                            <img
                              src={acc.avatarUrl}
                              alt={acc.displayName}
                              className="w-9 h-9 rounded-xl object-cover border border-slate-700 shrink-0"
                              onError={e => { (e.target as any).src = '/logo.png'; }}
                            />
                            <div className="flex-1 min-w-0">
                              <div className="text-xs font-bold text-white truncate">{acc.displayName || acc.bigoId}</div>
                              <div className="text-[11px] text-slate-400 font-mono">@{acc.bigoId}</div>
                            </div>
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                              acc.connectionStatus === 'LINKD_AUTHENTICATED'
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                : 'bg-slate-800 text-slate-400 border-slate-700'
                            }`}>
                              {acc.connectionStatus === 'LINKD_AUTHENTICATED' ? 'موصول ✅' : acc.connectionStatus}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    onClick={handleAppRoleLogin}
                    disabled={appLoading || !appSelectedAccountId || accounts.length === 0}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-500 hover:to-purple-500 disabled:opacity-40 text-white font-black text-sm flex items-center justify-center gap-2 cursor-pointer transition shadow-lg shadow-violet-500/20"
                  >
                    {appLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Fingerprint className="w-4 h-4" />}
                    <span>التحقق من صلاحية مدير الوكالة (Linkd URI 5120285)</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ===== TAB 4: BIGO OFFICIAL SETTLEMENT TARGETS ===== */}
      {activeTab === 'settlement' && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl space-y-6">
          <div>
            <h3 className="text-lg font-black text-white flex items-center gap-2">
              <Award className="w-5 h-5 text-amber-400" />
              <span>جدول تارجت ورواتب المذيعين وعمولات الوكالة الرسمي في BIGO LIVE</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              هذا هو السلم المعتمد رسمياً في منصة BIGO LIVE لاحتساب مكافآت وبونص المذيعين وعمولة الوكيل المعتمد (210 بينز = 1 دولار)
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-slate-800">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="bg-slate-950 text-slate-400 border-b border-slate-800 font-sans">
                  <th className="py-3.5 px-4 font-bold">فئة المذيع (Tier Grade)</th>
                  <th className="py-3.5 px-4 font-bold text-center">تارجت البينز المطلوب</th>
                  <th className="py-3.5 px-4 font-bold text-center">الحد الأدنى للأيام</th>
                  <th className="py-3.5 px-4 font-bold text-center">الحد الأدنى للساعات</th>
                  <th className="py-3.5 px-4 font-bold text-center">راتب المذيع الأساسي</th>
                  <th className="py-3.5 px-4 font-bold text-center">عمولة الوكالة (15%)</th>
                  <th className="py-3.5 px-4 font-bold text-center">إجمالي الدخل المتولد</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 font-mono">
                {OFFICIAL_TARGET_TIERS.map(t => (
                  <tr key={t.grade} className="hover:bg-slate-800/40 transition">
                    <td className="py-3.5 px-4 font-sans font-bold text-white">
                      <div className="flex items-center gap-2">
                        <span className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-300 border border-amber-500/30 flex items-center justify-center font-mono text-xs font-black">
                          {t.grade}
                        </span>
                        <span>Grade {t.grade} Creator</span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-center font-bold text-cyan-300">
                      {t.minBeans.toLocaleString()} Beans
                    </td>
                    <td className="py-3.5 px-4 text-center text-slate-300 font-sans">
                      {t.days} يوم بث فعلي
                    </td>
                    <td className="py-3.5 px-4 text-center text-slate-300 font-sans">
                      {t.hours} ساعة لايف
                    </td>
                    <td className="py-3.5 px-4 text-center font-bold text-emerald-400">
                      ${t.baseUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                    </td>
                    <td className="py-3.5 px-4 text-center font-bold text-amber-400">
                      ${t.commissionUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD
                    </td>
                    <td className="py-3.5 px-4 text-center text-slate-400 font-sans">
                      ${(t.baseUsd + t.commissionUsd).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800/80 text-xs text-slate-400 space-y-1 font-sans">
            <div className="font-bold text-slate-300">ملاحظات التصفية الشهرية (Settlement Rules):</div>
            <p>1. يحسب الشهر من اليوم الأول حتى اليوم الأخير من كل شهر تقويمي.</p>
            <p>2. اليوم الفعّال (Valid Day) يحتسب بعد إتمام المذيع لساعة واحدة على الأقل من البث المباشر المستمر.</p>
            <p>3. يتم تحويل عمولات الوكالة الرسمية عبر بوابة `agent.bigo.tv` في بداية كل شهر ميلادي جديد.</p>
          </div>
        </div>
      )}

      {/* ===== TAB 5: COMMISSION & BEAN CALCULATOR ===== */}
      {activeTab === 'calculator' && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl space-y-6">
          <div>
            <h3 className="text-lg font-black text-white flex items-center gap-2">
              <Calculator className="w-5 h-5 text-amber-400" />
              <span>حاسبة أرباح المذيع والوكالة التفاعلية</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              أدخل أي كمية بينز لاحتساب الرتبة وراتب المذيع الصافي وعمولة الوكالة فورياً
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4 p-5 rounded-2xl bg-slate-950 border border-slate-800">
              <label className="block text-xs font-bold text-slate-300">
                أدخل رصيد البينز (Beans Amount):
              </label>
              <input
                type="number"
                value={calcBeans}
                onChange={e => setCalcBeans(Math.max(0, Number(e.target.value)))}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-4 py-3 text-lg font-mono font-bold text-cyan-300 focus:outline-none focus:border-amber-400"
              />

              <div className="flex gap-2 flex-wrap">
                {[50000, 100000, 250000, 500000, 1000000, 2500000].map(val => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setCalcBeans(val)}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-mono text-slate-300 cursor-pointer transition"
                  >
                    {val.toLocaleString()}
                  </button>
                ))}
              </div>

              <div className="pt-4 border-t border-slate-800 space-y-2">
                <label className="block text-xs font-bold text-slate-300">
                  نسبة عمولة الوكالة (%):
                </label>
                <input
                  type="number"
                  value={commissionRate}
                  onChange={e => {
                    const r = Math.max(1, Math.min(50, Number(e.target.value)));
                    setCommissionRate(r);
                    localStorage.setItem('bigo_agency_comm_rate', String(r));
                  }}
                  className="w-24 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono font-bold text-amber-400"
                />
              </div>
            </div>

            {/* Result Card */}
            <div className="p-6 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 border border-amber-500/30 space-y-5">
              <div className="flex items-center justify-between pb-4 border-b border-slate-800">
                <span className="text-xs text-slate-400 font-sans">الرتبة المكتسبة للمذيع:</span>
                <span className="px-3 py-1 rounded-full text-xs font-black bg-amber-500/20 text-amber-300 border border-amber-500/30 font-mono">
                  Grade {calcTier.grade} Creator
                </span>
              </div>

              <div className="space-y-3 font-mono">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-sans">الأيام المطلوبة:</span>
                  <span className="text-white font-bold">{calcTier.days} يوم</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-sans">الساعات المطلوبة:</span>
                  <span className="text-white font-bold">{calcTier.hours} ساعة</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-sans">راتب المذيع الصافي:</span>
                  <span className="text-emerald-400 font-bold text-sm">${calcHostSalary.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD</span>
                </div>
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400 font-sans">عمولة الوكالة ({commissionRate}%):</span>
                  <span className="text-amber-400 font-bold text-sm">${calcAgencyComm.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD</span>
                </div>
                <div className="pt-3 border-t border-slate-800 flex justify-between items-center">
                  <span className="text-xs text-slate-300 font-sans font-bold">إجمالي القيمة المولدة:</span>
                  <span className="text-cyan-300 font-bold text-base">${(calcHostSalary + calcAgencyComm).toLocaleString(undefined, { minimumFractionDigits: 2 })} USD</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== TAB 6: AGENT OSS & PROTOCOL PORTAL ===== */}
      {activeTab === 'portal' && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-xl space-y-6">
          <div>
            <h3 className="text-lg font-black text-white flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-amber-400" />
              <span>بيانات توثيق الوكالة وبروتوكول Agent-OSS</span>
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              مواصفات الربط الرسمي لبيجو وحزم الـ Linkd المخصصة لمدراء الوكالات
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider font-mono">
                بيانات الوكالة المحلية
              </h4>
              <div className="space-y-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">اسم الوكالة:</label>
                  <input
                    type="text"
                    value={agencyName}
                    onChange={e => {
                      setAgencyName(e.target.value);
                      localStorage.setItem('bigo_agency_name', e.target.value);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white font-bold"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">كود الوكالة المعتمد:</label>
                  <input
                    type="text"
                    value={agencyCode}
                    onChange={e => {
                      setAgencyCode(e.target.value);
                      localStorage.setItem('bigo_agency_code', e.target.value);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-amber-400 font-mono font-bold"
                  />
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3 text-xs font-mono">
              <h4 className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                Upstream Protocol Contracts (Decompiled Wire)
              </h4>
              <div className="space-y-2 text-slate-400">
                {[
                  { name: 'PCS_GetSelfAgencyRoleReq', uri: 'URI 5124381' },
                  { name: 'PCS_AgentGetUserRoleReq', uri: 'URI 5120285' },
                  { name: 'PCS_QryAgentOssEntryReq', uri: 'URI 435183' },
                  { name: 'PCS_GetAgencyAnchorBillReq', uri: 'URI 741258' },
                  { name: 'PCS_AgentGetAnchorRecruitEntryReq', uri: 'URI 5125405' },
                ].map(p => (
                  <div key={p.name} className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 flex justify-between items-center">
                    <span className="text-slate-300">{p.name}</span>
                    <span className="text-amber-400 font-bold">{p.uri}</span>
                  </div>
                ))}
              </div>

              <div className="pt-2">
                <a
                  href="https://agent.bigo.tv"
                  target="_blank"
                  rel="noreferrer"
                  className="w-full py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-400 font-bold text-xs flex items-center justify-center gap-2 border border-amber-500/30 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح بوابة BIGO Agent الرسمية (agent.bigo.tv)</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ANCHOR DETAIL MODAL */}
      {selectedAnchor && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-6 md:p-8 max-w-xl w-full shadow-2xl relative space-y-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <img
                  src={selectedAnchor.avatarUrl}
                  alt={selectedAnchor.nickname}
                  className="w-14 h-14 rounded-2xl object-cover border-2 border-amber-500/60 shadow-lg"
                  onError={e => { (e.target as any).src = '/logo.png'; }}
                />
                <div>
                  <h3 className="text-base font-black text-white">{selectedAnchor.nickname}</h3>
                  <span className="text-xs text-amber-400 font-mono">@{selectedAnchor.bigoId || selectedAnchor.uid}</span>
                </div>
              </div>
              <button
                onClick={() => setSelectedAnchor(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              {[
                { label: 'الرتبة', value: `Grade ${selectedAnchor.tierGrade} Creator`, cls: 'text-amber-400 font-bold' },
                { label: 'حالة العقد', value: selectedAnchor.contractStatus, cls: 'text-emerald-400 font-bold' },
                { label: 'إجمالي البينز', value: `${selectedAnchor.beans.toLocaleString()} Beans`, cls: 'text-cyan-300 font-bold' },
                { label: 'المستحق بالدولار', value: `$${selectedAnchor.hostPayoutUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD`, cls: 'text-emerald-400 font-bold' },
                { label: 'أيام البث', value: `${selectedAnchor.validDays} / ${selectedAnchor.targetDays} يوم`, cls: 'text-white font-bold' },
                { label: 'ساعات البث', value: `${selectedAnchor.liveHours} / ${selectedAnchor.targetHours} ساعة`, cls: 'text-white font-bold' },
                { label: 'عمولة الوكالة', value: `$${selectedAnchor.agencyCommissionUsd.toLocaleString(undefined, { minimumFractionDigits: 2 })} USD`, cls: 'text-amber-400 font-bold' },
                { label: 'آخر تحديث', value: new Date(selectedAnchor.lastUpdated).toLocaleString('ar-SA'), cls: 'text-slate-300 text-[10px]' },
              ].map(({ label, value, cls }) => (
                <div key={label} className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                  <span className="text-slate-400 font-sans block text-[11px]">{label}:</span>
                  <span className={cls}>{value}</span>
                </div>
              ))}
            </div>

            {selectedAnchor.isLive && selectedAnchor.roomId && (
              <button
                onClick={() => {
                  setSelectedAnchor(null);
                  onNavigateToRoom?.(selectedAnchor.roomId || '0', selectedAnchor.nickname);
                }}
                className="w-full py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-slate-950 font-black text-xs flex items-center justify-center gap-2 cursor-pointer transition shadow-lg shadow-rose-500/20"
              >
                <Radio className="w-4 h-4 animate-pulse" />
                <span>دخول روم البث المباشر الآن</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default AgencyManagementCenter;
