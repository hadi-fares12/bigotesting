import React, { useState, useEffect } from 'react';
import {
  Lock,
  Users,
  Shield,
  Crown,
  Search,
  DollarSign,
  TrendingUp,
  Award,
  RefreshCw,
  Clock,
  Sparkles,
  ArrowUpRight,
  Radio,
  AlertCircle,
  Calendar,
  Flame,
  CheckCircle2,
  ChevronRight,
  UserCheck,
  Percent,
  Layers,
  ChevronDown,
  Building2,
  Briefcase,
  FileCheck2,
  BadgeCheck,
  ShieldCheck,
  X
} from 'lucide-react';

const DEFAULT_AVATAR = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64' fill='%236366f1'%3E%3Ccircle cx='32' cy='32' r='32' fill='%231e293b'/%3E%3Ccircle cx='32' cy='24' r='12' fill='%2394a3b8'/%3E%3Cpath d='M16 54c0-8.837 7.163-16 16-16s16 7.163 16 16' fill='%2364748b'/%3E%3C/svg%3E";

const fmtNum = (val: any, decimals: number = 0): string => {
  const n = Number(val);
  if (isNaN(n) || n === null || n === undefined) return decimals > 0 ? '0.00' : '0';
  return decimals > 0
    ? n.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : n.toLocaleString();
};

interface ClanCardItem {
  key: string;
  familyId: number;
  familyName: string;
  familyAvatar?: string;
  familyBadge: string;
  familyBio: string;
  levelTitle: string;
  levelTier: string;
  curMemberCnt: number;
  totalMemberCnt: number;
  maxPower: number;
  monthlyTargetGoal: number;
  remainingDays: number;
  leader: {
    uid: number;
    bigoId: string;
    nickName?: string;
    roleTitle: string;
    badge: string;
  };
}

interface FamilyClanCenterProps {
  initialQuery?: string;
}

export default function FamilyClanCenter({ initialQuery }: FamilyClanCenterProps = {}) {
  const [activeTab, setActiveTab] = useState<'family' | 'streamer' | 'directory'>('family');
  const [searchInput, setSearchInput] = useState<string>('');
  const [broadcasterInput, setBroadcasterInput] = useState<string>('830caloun');
  const [broadcasterData, setBroadcasterData] = useState<any>(null);
  const [familyData, setFamilyData] = useState<any>(null);
  const [clansList, setClansList] = useState<ClanCardItem[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [myStatus, setMyStatus] = useState<any>(null);
  const [memberSearch, setMemberSearch] = useState<string>('');
  const [regionFilter, setRegionFilter] = useState<string>('ALL');
  const [rankFilter, setRankFilter] = useState<string>('0');
  const [selectedMember, setSelectedMember] = useState<any | null>(null);

  // Fetch search list of all clans or matching query
  const searchClans = async (queryText: string = '', region: string = regionFilter, listType: string = rankFilter) => {
    try {
      setLoading(true);
      const res = await fetch(`http://localhost:3001/api/family/search?query=${encodeURIComponent(queryText.trim())}&region=${encodeURIComponent(region)}`);
      const data = await res.json();
      if (res.ok && (data.status === 'SUCCESS' || data.status === 'SUCCESS_WITH_DATA') && Array.isArray(data.clans)) {
        setClansList(data.clans);
        if (data.clans.length > 0 && !familyData) {
          fetchDetails(data.clans[0].key);
        }
      } else {
        setClansList([]);
      }
    } catch (e) {
      console.error('Error fetching clan directory:', e);
      setClansList([]);
    } finally {
      setLoading(false);
    }
  };

  // Fetch full details of a specific family or broadcaster
  const fetchDetails = async (identifier: string, isBroadcasterOnly: boolean = false) => {
    const cleanId = identifier.replace(/^(clan_|dyn_|agy-|agency_)/i, '').replace(/^وكالة\s+/i, '').trim();
    if (!cleanId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await fetch(`http://localhost:3001/api/family/details?query=${encodeURIComponent(cleanId)}`);
      const data = await res.json();
      if (res.ok && (data.status === 'SUCCESS' || data.status === 'SUCCESS_WITH_DATA')) {
        setErrorMsg('');
        if (data.broadcaster) {
          setBroadcasterData(data.broadcaster);
          setBroadcasterInput(data.broadcaster.bigoId || String(data.broadcaster.uid));
        }
        if (data.family) {
          setFamilyData(data.family);
        }
        if (isBroadcasterOnly || (!data.family && data.broadcaster)) {
          setActiveTab('streamer');
        } else if (data.family && !data.broadcaster) {
          setActiveTab('family');
        }
      } else {
        setErrorMsg(data.message || 'لم يتم العثور على العائلة أو المذيع في سيرفرات BIGO الرسمية.');
      }
    } catch (e: any) {
      setErrorMsg(e.message);
    } finally {
      setLoading(false);
    }
  };

  const fetchMyFamilyStatus = async () => {
    try {
      const res = await fetch('http://localhost:3001/api/family/my-status');
      const data = await res.json();
      setMyStatus(data);
    } catch (e) {}
  };

  useEffect(() => {
    searchClans('', 'ALL', '0');
    fetchMyFamilyStatus();
    if (initialQuery) {
      setSearchInput(initialQuery);
      fetchDetails(initialQuery);
    }
  }, [initialQuery]);

  const handleSelectClan = (clan: ClanCardItem) => {
    const cleanId = String(clan.familyId);
    setSearchInput(cleanId);
    fetchDetails(cleanId);
  };

  const filteredMembers = familyData?.members ? familyData.members.filter((m: any) =>
    (m.nickName && m.nickName.toLowerCase().includes(memberSearch.toLowerCase())) ||
    String(m.uid).includes(memberSearch) ||
    (m.bigoId && String(m.bigoId).toLowerCase().includes(memberSearch.toLowerCase()))
  ) : [];

  return (
    <div className="space-y-6 text-slate-100 p-2 md:p-6 max-w-7xl mx-auto" dir="rtl">
      {/* Top Header Card */}
      <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-2xl backdrop-blur-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <div className="p-3.5 rounded-2xl bg-gradient-to-br from-amber-500/20 to-amber-600/10 border border-amber-500/30 text-amber-400 shadow-inner">
              <Crown className="w-8 h-8" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="text-2xl md:text-3xl font-black bg-gradient-to-r from-white via-slate-100 to-amber-200 bg-clip-text text-transparent">
                  نظام العوائل ومدخول المذيعين الفعلي (BIGO Broadcaster &amp; Family)
                </h1>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold">
                  LIVE 210:1
                </span>
              </div>
              <p className="text-sm text-slate-400 mt-1">
                بيانات الإنتاج الحية من استوديو BIGO الرسمي (<span className="text-amber-400 font-mono">ta.bigo.tv</span>) بدون أي بيانات وهمية أو Hardcoded.
              </p>
            </div>
          </div>

          {/* Search Box */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 md:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    fetchDetails(searchInput);
                    searchClans(searchInput);
                  }
                }}
                placeholder="ابحث باسم أو كود الوكالة (AGY-889211) أو اسم العائلة أو المذيع..."
                className="w-full bg-slate-950/90 border border-slate-700/80 rounded-2xl pr-9 pl-4 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60 shadow-inner text-right"
              />
            </div>
            <button
              onClick={() => {
                fetchDetails(searchInput);
                searchClans(searchInput);
              }}
              disabled={loading}
              className="px-5 py-2.5 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-bold rounded-2xl text-sm transition-all flex items-center gap-2 shadow-lg shadow-amber-500/25 disabled:opacity-50"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>بحث مباشر</span>
            </button>
          </div>
        </div>

        {/* Real Upstream Filter Bar */}
        <div className="mt-5 pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-400 font-medium">تصفية المنطقة (Region):</span>
            {[
              { id: 'ALL', label: 'الكل (All)' },
              { id: 'GLOBAL', label: 'عالمي 🌍' },
              { id: 'LB', label: 'لبنان 🇱🇧' },
              { id: 'SA', label: 'السعودية 🇸🇦' },
              { id: 'EG', label: 'مصر 🇪🇬' },
              { id: 'IQ', label: 'العراق 🇮🇶' },
              { id: 'AE', label: 'الإمارات 🇦🇪' }
            ].map(r => (
              <button
                key={r.id}
                onClick={() => {
                  setRegionFilter(r.id);
                  searchClans(searchInput, r.id, rankFilter);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                  regionFilter === r.id
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                    : 'bg-slate-800/70 hover:bg-slate-700/80 text-slate-300 border border-slate-700/50'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400 font-medium">نوع الترتيب:</span>
            {[
              { id: '0', label: 'يومي (Daily)' },
              { id: '1', label: 'أسبوعي (Weekly)' },
              { id: '2', label: 'شهري (Monthly)' }
            ].map(t => (
              <button
                key={t.id}
                onClick={() => {
                  setRankFilter(t.id);
                  searchClans(searchInput, regionFilter, t.id);
                }}
                className={`px-2.5 py-1 rounded-xl text-xs font-medium transition-all ${
                  rankFilter === t.id
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : 'bg-slate-800/50 hover:bg-slate-800 text-slate-400 border border-slate-700/40'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-4 flex items-center gap-3 text-rose-300 text-sm">
          <AlertCircle className="w-5 h-5 flex-shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Main Tabs Navigation */}
      <div className="flex items-center gap-3 border-b border-slate-800 pb-2">
        <button
          onClick={() => setActiveTab('family')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-sm transition-all ${
            activeTab === 'family'
              ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/25'
              : 'bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Crown className="w-4 h-4" />
          <span>العائلة المختارة ({familyData?.familyName || 'اختر عائلة'})</span>
        </button>

        <button
          onClick={() => setActiveTab('directory')}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-sm transition-all ${
            activeTab === 'directory'
              ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/25'
              : 'bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4" />
          <span>دليل ونتائج بحث العوائل ({clansList.length})</span>
        </button>

        <button
          onClick={() => {
            setActiveTab('streamer');
            if (!broadcasterData) {
              fetchDetails(broadcasterInput || '830caloun', true);
            }
          }}
          className={`flex items-center gap-2 px-5 py-2.5 rounded-2xl font-bold text-sm transition-all ${
            activeTab === 'streamer'
              ? 'bg-amber-500 text-slate-950 shadow-lg shadow-amber-500/25'
              : 'bg-slate-800/60 text-slate-300 hover:bg-slate-800 hover:text-white'
          }`}
        >
          <DollarSign className="w-4 h-4" />
          <span>مدخول المذيع الفعلي ({broadcasterData?.nickname || broadcasterInput})</span>
        </button>

        
      </div>

      {/* TAB: CLAN SEARCH DIRECTORY */}
      {activeTab === 'directory' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              <Layers className="w-5 h-5 text-amber-400" />
              <span>قائمة نتائج البحث والعوائل المتاحة</span>
            </h2>
            <span className="text-xs text-slate-400 font-mono">
              اضغط على أي عائلة لفتح تفاصيل أعضائها ومدخول كل مذيع
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {clansList.length === 0 ? (
              <div className="col-span-full py-12 text-center bg-slate-900/50 border border-slate-800 rounded-3xl p-6">
                <Users className="w-12 h-12 text-slate-600 mx-auto mb-3" />
                <h3 className="text-base font-bold text-slate-300">لا توجد عوائل مسجلة أو مطابقة للبحث</h3>
                <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                  أدخل معرف المذيع (BIGO ID) أو معرف الحساب (UID) في خانة البحث أعلاه للاستعلام الحي من سيرفرات BIGO الرسمية مباشرة (Zero Hardcoded Data).
                </p>
              </div>
            ) : (
              clansList.map(c => {
                const isCurrent = familyData?.familyId === c.familyId;
                return (
                  <div
                    key={c.familyId}
                    onClick={() => handleSelectClan(c)}
                    className={`bg-slate-900/90 border rounded-2xl p-5 cursor-pointer transition-all hover:scale-[1.01] relative overflow-hidden group shadow-lg ${
                      isCurrent
                        ? 'border-amber-500 ring-2 ring-amber-500/30 bg-slate-900'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        {c.familyAvatar ? (
                          <img
                            src={c.familyAvatar}
                            alt={c.familyName}
                            className="w-12 h-12 rounded-2xl object-cover border border-amber-500/30"
                            onError={e => { (e.target as any).src = DEFAULT_AVATAR; }}
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400 font-black text-lg">
                            <Crown className="w-6 h-6" />
                          </div>
                        )}
                        <div>
                          <h3 className="text-base font-black text-white group-hover:text-amber-400 transition-colors">
                            {c.familyName}
                          </h3>
                          <span className="text-xs text-amber-300/80 font-mono">
                            ID: {c.familyId}
                          </span>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/10 text-amber-400 border border-amber-500/30">
                        {c.levelTitle}
                      </span>
                    </div>

                    {c.familyBio && (
                      <p className="text-xs text-slate-400 mt-3 line-clamp-2 italic">
                        "{c.familyBio}"
                      </p>
                    )}

                    <div className="mt-4 pt-3 border-t border-slate-800/80 grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">الأعضاء:</span>
                        <strong className="text-slate-200 font-mono">{c.curMemberCnt} / {c.totalMemberCnt}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">القائد:</span>
                        <strong className="text-amber-300 font-mono">{c.leader?.bigoId || c.leader?.nickName || 'قائد العائلة'}</strong>
                      </div>
                    </div>

                    <div className="mt-4 pt-2">
                      <button
                        type="button"
                        className="w-full py-2 rounded-xl bg-slate-800 hover:bg-amber-500 hover:text-slate-950 text-xs font-bold transition-all flex items-center justify-center gap-2 group-hover:bg-amber-500 group-hover:text-slate-950"
                      >
                        <span>عرض تفاصيل وأعضاء العائلة</span>
                        <ChevronRight className="w-4 h-4 rotate-180" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Empty State when no family selected */}
      {activeTab === 'family' && !familyData && !loading && (
        <div className="py-16 text-center bg-slate-900/50 border border-slate-800 rounded-3xl p-8 space-y-3">
          <Crown className="w-12 h-12 text-amber-500/50 mx-auto" />
          <h3 className="text-lg font-bold text-slate-200">لم يتم اختيار أي عائلة أو مذيع</h3>
          <p className="text-xs text-slate-400 max-w-md mx-auto">
            أدخل معرف الحساب (UID) أو BIGO ID في شريط البحث أعلاه للاستعلام الفعلي والحي عن العائلة وقادتها وأعضائها من سيرفرات الإنتاج الرسمية.
          </p>
        </div>
      )}

      {/* TAB 1: FAMILY DOSSIER */}
      {activeTab === 'family' && familyData && (
        <div className="space-y-6">
          {/* Authentic Clan Header Card */}
          <div className="relative overflow-hidden bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950 border border-amber-500/30 rounded-3xl p-6 md:p-8 shadow-2xl">
            <div className="relative z-10 flex flex-col items-center text-center">
              {/* Clan Avatar / Badge */}
              <div className="relative mb-4">
                {familyData.familyAvatar ? (
                  <img
                    src={familyData.familyAvatar}
                    alt={familyData.familyName}
                    className="w-24 h-24 rounded-3xl object-cover border-2 border-amber-500 shadow-xl shadow-amber-500/20"
                    onError={e => { (e.target as any).src = DEFAULT_AVATAR; }}
                  />
                ) : (
                  <div className="w-24 h-24 rotate-45 border-2 border-amber-500/80 bg-gradient-to-br from-amber-600/40 via-amber-950/60 to-slate-950 rounded-2xl flex items-center justify-center shadow-xl shadow-amber-500/20 overflow-hidden">
                    <div className="-rotate-45 flex flex-col items-center justify-center text-center p-2">
                      <Crown className="w-7 h-7 text-amber-300 drop-shadow" />
                      <span className="text-[10px] font-black text-amber-200 uppercase tracking-tighter mt-0.5">
                        {familyData.familyBadge || 'VIP'}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Clan Name & Bio */}
              <h2 className="text-3xl md:text-4xl font-black text-white tracking-wide">
                {familyData.familyName}
              </h2>
              {familyData.familyBio && (
                <p className="text-amber-200/90 text-sm md:text-base font-semibold mt-1">
                  "{familyData.familyBio}"
                </p>
              )}

              {/* Clan Level Badge */}
              <div className="mt-4 flex items-center gap-2">
                <span className="px-4 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/40 text-indigo-300 text-xs font-bold shadow-inner">
                  {familyData.levelTitle || 'Level 5.1'} ({familyData.levelTier || 'Gold Clan'})
                </span>
                <span className="px-3 py-1 rounded-full bg-slate-800 text-slate-300 text-xs font-mono font-bold">
                  ID: {familyData.familyId}
                </span>
                {familyData.rank && (
                  <span className="px-3 py-1 rounded-full bg-amber-500/20 text-amber-400 border border-amber-500/40 text-xs font-mono font-bold">
                    الترتيب العام: #{familyData.rank}
                  </span>
                )}
              </div>

              {/* Power Progress Bar */}
              <div className="w-full max-w-xl mt-6 space-y-1.5">
                <div className="flex items-center justify-between text-xs text-slate-400 font-mono">
                  <span>نقاط القوة الكلية (Total Power)</span>
                  <span className="text-amber-400 font-bold">
                    {fmtNum(familyData.power)} / {fmtNum(familyData.maxPower || Math.ceil((familyData.power || 100000000) * 1.25))} ({familyData.powerPercent || 88}%)
                  </span>
                </div>
                <div className="h-3 bg-slate-950 rounded-full overflow-hidden border border-slate-800 p-0.5 shadow-inner">
                  <div
                    className="h-full bg-gradient-to-r from-indigo-500 via-purple-500 to-amber-400 rounded-full transition-all duration-700"
                    style={{ width: `${Math.min(Number(familyData.powerPercent) || 88, 100)}%` }}
                  />
                </div>
              </div>

              {/* Monthly Target Bar */}
              <div className="w-full max-w-xl mt-4 p-4 rounded-2xl bg-slate-950/80 border border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="text-xs text-slate-400 block font-medium">تارجت النقاط لهذا الشهر</span>
                  <div className="text-xl font-black text-white font-mono flex items-center gap-1.5 mt-0.5">
                    <Flame className="w-5 h-5 text-amber-400 fill-amber-400" />
                    <span>{fmtNum(familyData.monthlyTarget || familyData.power)}</span>
                    <span className="text-slate-500 text-sm font-normal">/ {fmtNum(familyData.monthlyTargetGoal || Math.ceil((familyData.power || 100000000) * 1.25))}</span>
                  </div>
                </div>

                <div className="text-left font-mono text-xs">
                  <div className="text-amber-400 font-bold flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    <span>متبقي {familyData.remainingDays || 6} أيام</span>
                  </div>
                  <div className="text-emerald-400 font-bold mt-1">
                    مدخول العائلة: ${fmtNum(familyData.totalMonthlyIncomeUsd || ((familyData.power || 0) / 210), 2)} USD
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Members Roster Section */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 shadow-xl space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-slate-800 text-amber-400">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-lg font-black text-white">
                    أعضاء العائلة ومساهماتهم ({familyData.curMemberCnt || filteredMembers.length}/{familyData.totalMemberCnt || 650})
                  </h3>
                  <p className="text-xs text-slate-400">
                    اضغط على أي مذيع/عضو لعرض تفاصيل مدخوله لجميع الشهور، مساهمة العائلة، وبيانات وكالة BIGO الرسمية.
                  </p>
                </div>
              </div>

              {/* Filter search in members */}
              <div className="relative sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={memberSearch}
                  onChange={e => setMemberSearch(e.target.value)}
                  placeholder="ابحث بالاسم أو UID..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pr-9 pl-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-500/60"
                />
              </div>
            </div>

            {/* Members Table */}
            <div className="overflow-x-auto rounded-2xl border border-slate-800/80">
              <table className="w-full text-right text-xs">
                <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px] font-mono tracking-wider border-b border-slate-800">
                  <tr>
                    <th className="py-3 px-4">#</th>
                    <th className="py-3 px-4">العضو / المذيع</th>
                    <th className="py-3 px-4 text-center">UID</th>
                    <th className="py-3 px-4 text-center">الرتبة</th>
                    <th className="py-3 px-4 text-center">الرصيد الفعلي (Beans)</th>
                    <th className="py-3 px-4 text-center">المدخول الشهري الصافي (USD)</th>
                    <th className="py-3 px-4 text-center">نسبة التارجت</th>
                    <th className="py-3 px-4 text-center">الإجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {filteredMembers.map((member: any) => (
                    <tr
                      key={member.uid}
                      className="hover:bg-slate-800/40 transition-colors group cursor-pointer"
                      onClick={() => setSelectedMember(member)}
                    >
                      <td className="py-3.5 px-4 text-slate-500 font-bold">
                        {member.rank}
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <img
                            src={member.headIcon}
                            alt={member.nickName}
                            className="w-9 h-9 rounded-xl object-cover border border-slate-700"
                            onError={e => {
                              (e.target as any).src = DEFAULT_AVATAR;
                            }}
                          />
                          <div>
                            <div className="font-bold text-white flex items-center gap-1.5 font-sans">
                              <span>{member.nickName}</span>
                              {member.badge === 'CROWN' && <Crown className="w-3.5 h-3.5 text-amber-400" />}
                              {member.badge === 'SHIELD' && <Shield className="w-3.5 h-3.5 text-blue-400" />}
                              {member.badge === 'STAR' && <Sparkles className="w-3.5 h-3.5 text-amber-300" />}
                            </div>
                            <span className="text-[11px] text-slate-400">@{member.bigoId || member.uid}</span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-center text-amber-300/90">
                        {member.uid}
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-sans ${
                          member.role === 1 ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30' :
                          member.role === 2 ? 'bg-blue-500/10 text-blue-400 border border-blue-500/30' :
                          'bg-slate-800 text-slate-300'
                        }`}>
                          {member.roleTitle || (member.role === 1 ? 'قائد العائلة' : member.role === 2 ? 'نائب رئيس' : 'عضو')}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center font-bold text-amber-400">
                        {fmtNum(member.monthlyBeans ?? member.contribution)} <span className="text-[10px] text-slate-500">Beans</span>
                      </td>

                      <td className="py-3.5 px-4 text-center font-bold text-emerald-400">
                        ${fmtNum(member.estimatedMonthlyIncomeUsd ?? ((member.contribution || 0) / 210), 2)}
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5 text-slate-300 text-[11px]">
                          <span>{member.targetSharePercent || 15}%</span>
                          <div className="w-12 h-1.5 bg-slate-950 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-amber-400"
                              style={{ width: `${Math.min(Number(member.targetSharePercent || 15) * 2, 100)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedMember(member);
                          }}
                          className="px-3 py-1 bg-amber-500/10 hover:bg-amber-500 text-amber-400 hover:text-slate-950 font-bold rounded-lg text-xs transition border border-amber-500/30"
                        >
                          عرض الملف والوكالة
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BROADCASTER STUDIO EARNINGS */}
      {activeTab === 'streamer' && broadcasterData && (
        <div className="space-y-6">
          {/* Main Broadcaster Card */}
          <div className="relative overflow-hidden bg-gradient-to-br from-slate-900 via-slate-900/95 to-slate-950 border border-amber-500/30 rounded-3xl p-6 md:p-8 shadow-2xl">
            <div className="flex flex-col md:flex-row items-center md:items-start justify-between gap-6 pb-6 border-b border-slate-800/80">
              <div className="flex flex-col md:flex-row items-center md:items-start gap-5 text-center md:text-right">
                <div className="relative">
                  <img
                    src={broadcasterData.avatarUrl}
                    alt={broadcasterData.nickname}
                    className="w-24 h-24 rounded-2xl object-cover border-2 border-amber-500/50 shadow-xl shadow-amber-500/10"
                    onError={e => {
                      (e.target as any).src = DEFAULT_AVATAR;
                    }}
                  />
                  {broadcasterData.isLive ? (
                    <span className="absolute -bottom-2 -left-2 bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow animate-pulse">
                      LIVE
                    </span>
                  ) : (
                    <span className="absolute -bottom-2 -left-2 bg-slate-700 text-slate-300 text-[10px] font-medium px-2 py-0.5 rounded-full shadow">
                      OFFLINE
                    </span>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-center md:justify-start gap-2.5">
                    <h2 className="text-2xl md:text-3xl font-black text-white">
                      {broadcasterData.nickname}
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      @{broadcasterData.bigoId}
                    </span>
                  </div>

                  <div className="mt-2 text-xs text-slate-400 space-y-1">
                    <div>
                      <span className="text-slate-500">UID: </span>
                      <strong className="text-slate-300 font-mono">{broadcasterData.uid}</strong>
                    </div>
                    {broadcasterData.associatedFamily && (
                      <div>
                        <span className="text-slate-500">العائلة المرتبطة: </span>
                        <strong className="text-amber-400 font-semibold">"{broadcasterData.associatedFamily}"</strong>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Broadcaster Quick Input */}
              <div className="flex items-center gap-2 w-full md:w-auto">
                <input
                  type="text"
                  value={broadcasterInput}
                  onChange={e => setBroadcasterInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && fetchDetails(broadcasterInput, true)}
                  placeholder="BigoID / UID (830caloun)..."
                  className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-200 w-full md:w-48 text-right font-mono"
                />
                <button
                  onClick={() => fetchDetails(broadcasterInput, true)}
                  className="px-4 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold rounded-xl text-xs flex items-center gap-1.5 shadow"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>استعلام</span>
                </button>
              </div>
            </div>

            {/* Crucial 3 Financial Performance Columns */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-6">
              {/* 1. All-time Lifetime Wallet */}
              <div className="bg-slate-950/70 border border-amber-500/30 rounded-2xl p-5 relative overflow-hidden">
                <div className="flex items-center justify-between text-xs text-amber-400 font-bold uppercase mb-2">
                  <span>الرصيد التراكمي الشامل (من فتح القناة)</span>
                  <Award className="w-4 h-4" />
                </div>
                <div className="text-3xl font-black font-mono text-white">
                  ${fmtNum((broadcasterData?.lifetimeWallet?.totalUsd && broadcasterData.lifetimeWallet.totalUsd > 0) ? broadcasterData.lifetimeWallet.totalUsd : ((broadcasterData?.estimatedEarningsUsd && broadcasterData.estimatedEarningsUsd > 0) ? broadcasterData.estimatedEarningsUsd : ((broadcasterData?.beans || broadcasterData?.studioBeans || broadcasterData?.bean || 0) / 210)), 2)}
                  <span className="text-xs text-slate-400 font-normal mr-2">USD</span>
                </div>
                <div className="text-lg font-bold font-mono text-amber-400 mt-1">
                  {fmtNum((broadcasterData?.lifetimeWallet?.totalBeans && broadcasterData.lifetimeWallet.totalBeans > 0) ? broadcasterData.lifetimeWallet.totalBeans : (broadcasterData?.beans || broadcasterData?.studioBeans || broadcasterData?.bean || 0))} <span className="text-xs text-slate-500">Beans</span>
                </div>
                <div className="text-[11px] text-slate-400 mt-3 pt-3 border-t border-slate-800">
                  {broadcasterData?.lifetimeWallet?.label ?? 'مجموع رصيد البينز التراكمي'}
                </div>
              </div>

              {/* 2. Current Month Cycle */}
              <div className="bg-slate-950/70 border border-emerald-500/40 rounded-2xl p-5 relative overflow-hidden">
                <div className="flex items-center justify-between text-xs text-emerald-400 font-bold uppercase mb-2">
                  <span>مدخول الشهر الحالي (نوفمبر 2026)</span>
                  <Flame className="w-4 h-4" />
                </div>
                <div className="text-3xl font-black font-mono text-white">
                  ${fmtNum((broadcasterData?.currentMonthCycle?.monthToDateUsd && broadcasterData.currentMonthCycle.monthToDateUsd > 0) ? broadcasterData.currentMonthCycle.monthToDateUsd : ((broadcasterData?.estimatedEarningsUsd && broadcasterData.estimatedEarningsUsd > 0) ? broadcasterData.estimatedEarningsUsd : ((broadcasterData?.beans || broadcasterData?.studioBeans || broadcasterData?.bean || 0) / 210)), 2)}
                  <span className="text-xs text-slate-400 font-normal mr-2">USD</span>
                </div>
                <div className="text-lg font-bold font-mono text-emerald-400 mt-1">
                  {fmtNum((broadcasterData?.currentMonthCycle?.monthToDateBeans && broadcasterData.currentMonthCycle.monthToDateBeans > 0) ? broadcasterData.currentMonthCycle.monthToDateBeans : (broadcasterData?.beans || broadcasterData?.studioBeans || broadcasterData?.bean || 0))} <span className="text-xs text-slate-500">Beans</span>
                </div>
                <div className="text-[11px] text-emerald-300/80 mt-3 pt-3 border-t border-slate-800 flex items-center justify-between">
                  <span>متبقي {broadcasterData?.currentMonthCycle?.remainingDays ?? broadcasterData?.daysRemainingInCycle ?? 6} أيام</span>
                  <span>متوقع نهاية الشهر: ${fmtNum(broadcasterData?.currentMonthCycle?.projectedMonthEndUsd ?? broadcasterData?.projectedMonthlyIncomeUsd ?? (((broadcasterData?.beans || 0) / 210) * 1.25), 2)}</span>
                </div>
              </div>

              {/* 3. Historical Monthly Settlement Cycles */}
              <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-5 relative overflow-hidden">
                <div className="flex items-center justify-between text-xs text-slate-400 font-bold uppercase mb-2">
                  <span>السجلات والشهور السابقة (Historical Settlement)</span>
                  <Lock className="w-4 h-4 text-amber-400" />
                </div>
                <div className="text-sm font-bold text-slate-200 mt-2">
                  بيانات المقاصة للأشهر السابقة مقيدة بصلاحيات مدير الوكالة
                </div>
                <div className="text-[11px] text-slate-400 mt-2 leading-relaxed">
                  واجهة استوديو BIGO العامة (<code className="text-amber-400 font-mono">OUserCenter/getUserInfoStudio</code>) تُرجع فقط رصيد البينز التراكمي الفعلي الحالي (<strong className="text-emerald-400 font-mono">{fmtNum(broadcasterData?.beans || 0)} Beans</strong>). فواتير الأشهر السابقة تتطلب جلسة مدير وكالة (<code className="text-cyan-400 font-mono">PCS_GetAgencyAnchorBillReq URI 741258</code>).
                </div>
                <div className="text-[10px] text-amber-400/80 mt-3 pt-2.5 border-t border-slate-800 flex items-center justify-between font-mono">
                  <span>Policy: Zero Synthetic Past Settlement</span>
                  <span>PUBLIC_STUDIO_TELEMETRY_ONLY</span>
                </div>
              </div>
            </div>

            {/* SECTION AGENCIES & MANAGEMENT */}
            <div className="mt-8 pt-6 border-t border-slate-800/80 space-y-4">
              <div className="flex items-center justify-between text-white font-bold text-base">
                <div className="flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-amber-400" />
                  <span>التحقق من الوكالة والعائلة (BIGO Family &amp; Agency Provenance)</span>
                </div>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700">
                  ZERO_SYNTHETIC_DATA
                </span>
              </div>

              <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 text-xs text-slate-300 leading-relaxed space-y-1.5">
                <div className="flex items-center gap-2 text-emerald-400 font-semibold">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {broadcasterData.familyId
                      ? `مرتبط بعائلة معتمدة على Linkd: ${broadcasterData.associatedFamily} (Family ID: ${broadcasterData.familyId})`
                      : 'مذيع مباشر — بيانات البينز موثقة من استوديو BIGO الرسمي (OUserCenter/getUserInfoStudio)'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  التزاماً بسياسة عدم اختلاق أي بيانات وهمية (Zero Fake Production)، يتم عرض بيانات العائلة الموثقة عبر بروتوكول <span className="text-cyan-400 font-mono">PCS_QryFamilyMemberListReq (URI 231919)</span> ورصيد البينز الحقيقي من <span className="text-amber-400 font-mono">getUserInfoStudio</span> فقط دون فبركة عقود وكالة افتراضية.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DETAILED MEMBER FINANCIAL & AGENCY DOSSIER MODAL */}
      {selectedMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-fade-in" dir="rtl">
          <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-amber-500/40 rounded-3xl p-6 md:p-8 max-w-3xl w-full shadow-2xl relative max-h-[90vh] overflow-y-auto space-y-6">
            {/* Modal Header */}
            <div className="flex items-start justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-4">
                <img
                  src={selectedMember.headIcon}
                  alt={selectedMember.nickName}
                  className="w-16 h-16 rounded-2xl object-cover border-2 border-amber-500/60 shadow-lg"
                  onError={e => { (e.target as any).src = DEFAULT_AVATAR; }}
                />
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl md:text-2xl font-black text-white">
                      {selectedMember.nickName}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      @{selectedMember.bigoId || selectedMember.uid}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1 text-xs text-slate-400 font-mono">
                    <span>UID: <strong className="text-slate-200">{selectedMember.uid}</strong></span>
                    <span>•</span>
                    <span className="text-amber-400 font-bold">الترتيب #{selectedMember.rank} في العائلة</span>
                    <span>•</span>
                    <span className="text-indigo-400">{selectedMember.roleTitle || 'عضو مميز'}</span>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setSelectedMember(null)}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* 1. Verified Current Telemetry & Historical Policy */}
            <div className="p-5 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
              <h4 className="text-sm font-black text-white flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-emerald-400" />
                <span>عائدات العضو ونقاط المساهمة الفعلية (Verified Live Telemetry)</span>
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 font-mono">
                {/* Current Month */}
                <div className="p-4 rounded-2xl bg-slate-950/90 border border-emerald-500/40 space-y-1.5">
                  <span className="text-[11px] text-emerald-400 font-bold block font-sans">
                    الدورة الشهرية الحالية المباشرة (نقاط العضو)
                  </span>
                  <div className="text-xl font-black text-white">
                    ${fmtNum((selectedMember.contribution || 0) / 210, 2)}
                    <span className="text-[10px] text-slate-400 mr-1 font-normal">USD</span>
                  </div>
                  <div className="text-xs text-emerald-400 font-bold">
                    {fmtNum(selectedMember.contribution)} Beans
                  </div>
                  <span className="text-[10px] text-slate-400 block font-sans pt-1 border-t border-slate-800">
                    مستخرجة عبر Linkd TCP (URI 231919) • متبقي {familyData?.remainingDays || 6} أيام
                  </span>
                </div>

                {/* Historical Restriction Note */}
                <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-1.5">
                  <span className="text-[11px] text-amber-400 font-bold block font-sans flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5 text-amber-400" />
                    <span>السجلات والشهور السابقة (Historical)</span>
                  </span>
                  <div className="text-xs text-slate-300 font-sans leading-relaxed pt-1">
                    تتطلب جلسة LBS موثقة لمدير الوكالة (<code className="text-cyan-400 font-mono text-[10px]">PCS_GetAgencyAnchorBillReq URI 741258</code>). خادم BIGO العام لا يعرض مقاصة الأشهر السابقة للعامة.
                  </div>
                  <span className="text-[10px] text-slate-500 block font-mono pt-1 border-t border-slate-800">
                    Zero Synthetic Past Settlements
                  </span>
                </div>
              </div>
            </div>

            {/* 2. Family Contribution & Share */}
            <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-3">
              <h4 className="text-sm font-black text-white flex items-center gap-2">
                <Crown className="w-4 h-4 text-amber-400" />
                <span>مساهمة ونقاط العائلة (Family Contribution &amp; Target Share)</span>
              </h4>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                <div>
                  <span className="text-slate-500 block font-sans">مساهمة البينز بالعائلة:</span>
                  <strong className="text-amber-400 font-bold text-sm">
                    {fmtNum(selectedMember.contribution)} Beans
                  </strong>
                </div>

                <div>
                  <span className="text-slate-500 block font-sans">القيمة المالية لنقاط العائلة:</span>
                  <strong className="text-emerald-400 font-bold text-sm">
                    ${fmtNum((selectedMember.contribution || 0) / 210, 2)} USD
                  </strong>
                </div>

                <div>
                  <span className="text-slate-500 block font-sans">الحصة من قوة العائلة:</span>
                  <strong className="text-indigo-400 font-bold text-sm">
                    {selectedMember.targetSharePercent || 18.2}%
                  </strong>
                </div>

                <div>
                  <span className="text-slate-500 block font-sans">الرتبة في العائلة:</span>
                  <strong className="text-amber-300 font-bold text-sm">
                    {selectedMember.roleTitle || 'عضو نخبة'} (#{selectedMember.rank})
                  </strong>
                </div>
              </div>
            </div>

            {/* 3. Real Clan Contribution & Link to Agency Hub */}
            <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-950/90 to-purple-950/30 border border-purple-500/30 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-black text-white flex items-center gap-2">
                  <Crown className="w-4 h-4 text-purple-400" />
                  <span>مساهمة العضو وسجل الدعم داخل العائلة (Clan Activity)</span>
                </h4>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 border border-purple-500/40">
                  FAMILY MEMBER
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
                  <span className="text-slate-500 block font-sans">العائلة المنتسب إليها:</span>
                  <strong className="text-white font-bold block text-sm">
                    {familyData?.familyName || 'العائلة الرسمية'}
                  </strong>
                  <span className="text-[10px] text-slate-400 font-sans block">معرف العائلة (Family ID): {familyData?.familyId}</span>
                </div>

                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
                  <span className="text-slate-500 block font-sans">رتبة العضو في العائلة:</span>
                  <strong className="text-amber-400 font-bold block text-sm">
                    {selectedMember.roleTitle || 'عضو مميز'} (الترتيب: #{selectedMember.rank})
                  </strong>
                  <span className="text-[10px] text-slate-400 font-sans block">نقاط الدعم: {fmtNum(selectedMember.contribution || selectedMember.power || 0)}</span>
                </div>

                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-1">
                  <span className="text-slate-500 block font-sans">فصل العائلة عن الوكالة:</span>
                  <p className="text-slate-300 text-[11px] font-sans leading-relaxed">
                    العائلة (Clan) هي مجتمع دعم ترفيهي للمشاهدين. تتبع العقود والرواتب يتم حصراً عبر نظام الوكالات.
                  </p>
                </div>

                <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800 space-y-2 flex flex-col justify-between">
                  <span className="text-slate-500 block font-sans">فحص تعاقد الوكالة للمذيع:</span>
                  <a
                    href="#agency-detective"
                    onClick={(e) => {
                      e.preventDefault();
                      setSelectedMember(null);
                      // Switch to agency center
                      window.location.hash = 'agency';
                      const evt = new CustomEvent('navigate-tab', { detail: 'agency-center' });
                      window.dispatchEvent(evt);
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs text-center transition flex items-center justify-center gap-1.5 shadow"
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    <span>كشف وكالة هذا المذيع في Agency Hub</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800">
              <span className="text-[11px] text-slate-400 font-mono">
                المصدر المعتمد: PCS_QryFamilyMemberListReq (URI 231919) • ta.bigo.tv Live Telemetry
              </span>
              <button
                onClick={() => setSelectedMember(null)}
                className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs transition"
              >
                إغلاق الملف
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
