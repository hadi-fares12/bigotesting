import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  LogOut,
  QrCode,
  Globe,
  Phone,
  Activity,
  XCircle,
  Info,
  Search,
  Download,
  ChevronLeft,
  ChevronRight,
  Bell,
  Layers,
  Tag,
  Wifi,
  WifiOff,
  FileText
} from 'lucide-react';
import { BigoAccount, AccountGroup, ControlCenterSummary, StructuredSessionAlert } from '../types';

interface SessionHealthDashboardProps {
  onSwitchAccount?: (accountId: string) => void;
  onViewProfile?: (accountId: string) => void;
  onNavigateLogin?: () => void;
}

function SessionStatusBadge({ status }: { status?: string }) {
  const s = status || 'UNKNOWN';
  const cfg: Record<string, string> = {
    AUTHENTICATED_VERIFIED: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
    REFRESHED: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
    ACTIVE_BUT_VERIFICATION_STALE: 'bg-blue-950/80 text-blue-300 border-blue-500/50',
    REFRESHING: 'bg-indigo-950/80 text-indigo-300 border-indigo-500/50',
    EXPIRING: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
    EXPIRED: 'bg-orange-950/80 text-orange-300 border-orange-500/50',
    REAUTH_REQUIRED: 'bg-rose-950/80 text-rose-300 border-rose-500/50',
    REVOKED: 'bg-red-950/80 text-red-300 border-red-500/50',
    PROVIDER_RESTRICTED: 'bg-purple-950/80 text-purple-300 border-purple-500/50',
    // Loaded from the encrypted session store at startup; BIGO has not confirmed it since the restart.
    SESSION_RESTORED_UNVERIFIED: 'bg-yellow-950/80 text-yellow-300 border-yellow-500/50',
    DISCONNECTED_BY_PROVIDER: 'bg-red-950/80 text-red-300 border-red-500/50',
    PROVIDER_REJECTED: 'bg-rose-950/80 text-rose-300 border-rose-500/50',
    UNKNOWN: 'bg-slate-800 text-slate-300 border-slate-600'
  };
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${cfg[s] || cfg.UNKNOWN}`}>
      {s}
    </span>
  );
}

function LinkdStatusBadge({ status }: { status?: string }) {
  const s = status || 'UNKNOWN';
  const cfg: Record<string, string> = {
    CONNECTED_VERIFIED: 'bg-indigo-950/80 text-indigo-300 border-indigo-500/50',
    CONNECTING: 'bg-blue-950/80 text-blue-300 border-blue-500/50',
    RECOVERING: 'bg-indigo-950/80 text-indigo-300 border-indigo-500/50',
    NOT_STARTED: 'bg-slate-800 text-slate-300 border-slate-600',
    DISCONNECTED: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
    CONNECTION_REJECTED: 'bg-rose-950/80 text-rose-300 border-rose-500/50',
    NETWORK_UNAVAILABLE: 'bg-red-950/80 text-red-300 border-red-500/50',
    NOT_CONNECTED_SINCE_RESTART: 'bg-slate-800 text-yellow-300 border-yellow-600/50',
    DISCONNECTED_BY_PROVIDER: 'bg-red-950/80 text-red-300 border-red-500/50',
    LOGIN_UNCONFIRMED: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
    UNKNOWN: 'bg-slate-800 text-slate-400 border-slate-700'
  };
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border inline-flex items-center gap-1 ${cfg[s] || cfg.UNKNOWN}`}>
      {s === 'CONNECTED_VERIFIED' ? <Wifi className="w-2.5 h-2.5" /> : <WifiOff className="w-2.5 h-2.5" />}
      {s}
    </span>
  );
}

export const SessionHealthDashboard: React.FC<SessionHealthDashboardProps> = ({
  onSwitchAccount,
  onViewProfile,
  onNavigateLogin
}) => {
  const [summary, setSummary] = useState<ControlCenterSummary>({
    totalRegisteredAccounts: 0,
    verifiedAuthenticated: 0,
    linkdConnected: 0,
    linkdDisconnected: 0,
    notConnectedByDesign: 0,
    sessionExpiring: 0,
    sessionExpired: 0,
    reauthRequired: 0,
    recovering: 0,
    recoveryFailed: 0,
    providerRestricted: 0,
    statusUnknown: 0,
    lastSuccessfulCheck: new Date().toISOString()
  });
  const [accounts, setAccounts] = useState<BigoAccount[]>([]);
  const [groups, setGroups] = useState<AccountGroup[]>([]);
  const [alerts, setAlerts] = useState<StructuredSessionAlert[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [page, setPage] = useState<number>(1);
  const [limit, setLimit] = useState<number>(50);
  const [totalPages, setTotalPages] = useState<number>(1);

  // Filters & Sorting
  const [search, setSearch] = useState<string>('');
  const [sessionFilter, setSessionFilter] = useState<string>('');
  const [linkdFilter, setLinkdFilter] = useState<string>('');
  const [groupFilter, setGroupFilter] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('');
  const [activeSubTab, setActiveSubTab] = useState<'ALL' | 'REAUTH_QUEUE' | 'ALERTS'>('ALL');

  const [loading, setLoading] = useState<boolean>(true);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [signingOutId, setSigningOutId] = useState<string | null>(null);
  const [diagnosticAccount, setDiagnosticAccount] = useState<BigoAccount | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkTagText, setBulkTagText] = useState<string>('');
  const [actionNotice, setActionNotice] = useState<{ text: string; kind: 'ok' | 'warn' | 'err' } | null>(null);

  const fetchControlCenter = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(limit));
      if (search) params.set('search', search);
      if (sessionFilter) params.set('sessionStatus', sessionFilter);
      if (linkdFilter) params.set('linkdStatus', linkdFilter);
      if (groupFilter) params.set('groupId', groupFilter);
      if (sortBy) params.set('sortBy', sortBy);
      if (activeSubTab === 'REAUTH_QUEUE' && !sessionFilter) {
        params.set('sessionStatus', 'REAUTH_REQUIRED');
      }

      const [sumRes, pageRes] = await Promise.all([
        fetch('/api/session-control/summary'),
        fetch(`/api/accounts/paginated?${params.toString()}`)
      ]);

      if (sumRes.ok) {
        const sumData = await sumRes.json();
        if (sumData.summary) setSummary(sumData.summary);
        if (Array.isArray(sumData.groups)) setGroups(sumData.groups);
        if (Array.isArray(sumData.alerts)) setAlerts(sumData.alerts);
      }

      if (pageRes.ok) {
        const pageData = await pageRes.json();
        setAccounts(pageData.accounts || []);
        setTotal(pageData.total || 0);
        setTotalPages(pageData.totalPages || 1);
        if (pageData.controlCenterSummary) {
          setSummary(pageData.controlCenterSummary);
        }
      }
    } catch (err: any) {
      setActionNotice({ text: `Control Center sync error: ${err.message}`, kind: 'err' });
    } finally {
      setLoading(false);
    }
  }, [page, limit, search, sessionFilter, linkdFilter, groupFilter, sortBy, activeSubTab]);

  useEffect(() => {
    fetchControlCenter();
  }, [fetchControlCenter]);

  const handleCardFilter = (sess: string, linkd: string) => {
    setActiveSubTab('ALL');
    setSessionFilter(prev => (prev === sess && linkdFilter === linkd ? '' : sess));
    setLinkdFilter(prev => (prev === linkd && sessionFilter === sess ? '' : linkd));
    setPage(1);
  };

  const handleVerify = async (accountId: string) => {
    setVerifyingId(accountId);
    setActionNotice(null);
    try {
      const res = await fetch('/api/auth/session-validation/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId })
      });
      const data = await res.json();
      if (data.success) {
        setActionNotice({
          text: `Verified UID ${data.verifiedBigoUid} — Session & Linkd active (Diamonds: ${data.diamonds ?? 0}, Beans: ${data.beans ?? 0})`,
          kind: 'ok'
        });
        await fetchControlCenter();
      } else {
        setActionNotice({ text: `Verification probe notice: ${data.message}`, kind: 'warn' });
      }
    } catch (err: any) {
      setActionNotice({ text: `Probe error: ${err.message}`, kind: 'err' });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleSignOut = async (accountId: string) => {
    setSigningOutId(accountId);
    setActionNotice(null);
    try {
      const res = await fetch('/api/auth/sign-out', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId })
      });
      const data = await res.json();
      if (data.success) {
        setActionNotice({ text: `${accountId} signed out and isolated without affecting other accounts.`, kind: 'ok' });
        await fetchControlCenter();
      } else {
        setActionNotice({ text: `Sign-out failed: ${data.message}`, kind: 'warn' });
      }
    } catch (err: any) {
      setActionNotice({ text: `Sign-out error: ${err.message}`, kind: 'err' });
    } finally {
      setSigningOutId(null);
    }
  };

  const handleBulkTag = async () => {
    if (!bulkTagText.trim() || selectedIds.size === 0) return;
    const tags = bulkTagText.split(',').map(t => t.trim()).filter(Boolean);
    setActionNotice(null);
    try {
      const res = await fetch('/api/accounts/bulk-tag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountIds: Array.from(selectedIds), tags })
      });
      const data = await res.json();
      if (data.success) {
        setActionNotice({ text: `Tagged ${data.updatedCount} accounts with [${tags.join(', ')}]`, kind: 'ok' });
        setBulkTagText('');
        setSelectedIds(new Set());
        await fetchControlCenter();
      } else {
        setActionNotice({ text: `Bulk tag failed: ${data.error || data.message || 'Unknown error'}`, kind: 'warn' });
      }
    } catch (err: any) {
      setActionNotice({ text: `Bulk tag error: ${err.message}`, kind: 'err' });
    }
  };

  const handleExport = (format: 'csv' | 'json') => {
    window.open(`/api/session-control/export?format=${format}`, '_blank');
  };

  const summaryCards = [
    { label: 'TOTAL REGISTERED ACCOUNTS', value: summary.totalRegisteredAccounts, color: 'text-ink border-slate-700', sess: '', linkd: '' },
    { label: 'VERIFIED AUTHENTICATED', value: summary.verifiedAuthenticated, color: 'text-emerald-400 border-emerald-500/30', sess: 'AUTHENTICATED_VERIFIED', linkd: '' },
    { label: 'LINKD CONNECTED', value: summary.linkdConnected, color: 'text-indigo-400 border-indigo-500/30', sess: '', linkd: 'CONNECTED_VERIFIED' },
    { label: 'RESTORED — NOT YET RE-VERIFIED', value: summary.restoredUnverified ?? 0, color: 'text-yellow-300 border-yellow-500/30', sess: 'SESSION_RESTORED_UNVERIFIED', linkd: '' },
    { label: 'NO LINKD SOCKET SINCE RESTART', value: summary.linkdNotConnectedSinceRestart ?? 0, color: 'text-yellow-200 border-yellow-600/30', sess: '', linkd: 'NOT_CONNECTED_SINCE_RESTART' },
    { label: 'DISCONNECTED BY BIGO', value: summary.disconnectedByProvider ?? 0, color: 'text-red-400 border-red-500/30', sess: 'DISCONNECTED_BY_PROVIDER', linkd: '' },
    { label: 'LOGIN REJECTED BY BIGO', value: summary.providerRejected ?? 0, color: 'text-rose-400 border-rose-500/30', sess: 'PROVIDER_REJECTED', linkd: '' },
    { label: 'LINKD DISCONNECTED', value: summary.linkdDisconnected, color: 'text-amber-400 border-amber-500/30', sess: '', linkd: 'DISCONNECTED' },
    { label: 'NOT CONNECTED BY DESIGN', value: summary.notConnectedByDesign, color: 'text-slate-300 border-slate-700', sess: '', linkd: 'NOT_STARTED' },
    { label: 'SESSION EXPIRING', value: summary.sessionExpiring, color: 'text-yellow-400 border-yellow-500/30', sess: 'EXPIRING', linkd: '' },
    { label: 'SESSION EXPIRED', value: summary.sessionExpired, color: 'text-orange-400 border-orange-500/30', sess: 'EXPIRED', linkd: '' },
    { label: 'REAUTH REQUIRED', value: summary.reauthRequired, color: 'text-rose-400 border-rose-500/30', sess: 'REAUTH_REQUIRED', linkd: '' },
    { label: 'RECOVERING', value: summary.recovering, color: 'text-indigo-400 border-indigo-500/30', sess: '', linkd: 'RECOVERING' },
    { label: 'RECOVERY FAILED', value: summary.recoveryFailed, color: 'text-red-400 border-red-500/30', sess: '', linkd: 'CONNECTION_REJECTED' },
    { label: 'PROVIDER RESTRICTED', value: summary.providerRestricted, color: 'text-purple-400 border-purple-500/30', sess: 'PROVIDER_RESTRICTED', linkd: '' },
    { label: 'STATUS UNKNOWN', value: summary.statusUnknown, color: 'text-slate-400 border-slate-700', sess: 'UNKNOWN', linkd: '' }
  ];

  const noticeColor = actionNotice?.kind === 'ok'
    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
    : actionNotice?.kind === 'warn'
      ? 'bg-amber-950/60 border-amber-500/40 text-amber-200'
      : 'bg-rose-950/60 border-rose-500/40 text-rose-200';

  return (
    <div className="space-y-6">
      {/* ── V127 Control Center Header ─────────────────────────────── */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-indigo-500/30 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-indigo-400" />
            <h2 className="text-lg font-bold text-ink tracking-wide">
              SESSION & LINKD CONTROL CENTER (V127 — 100,000 ACCOUNT CAPACITY)
            </h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 max-w-3xl leading-relaxed">
            Authoritative Dual-State Registry: Every account tracks <strong>Authentication Session Status</strong> and <strong>Linkd TCP Connection Status</strong> independently.
            Enforces the Strict No Ended Auto-Relogin Rule (zero password retry loops on 401/527 accounts).
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => handleExport('csv')}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-emerald-300 border border-emerald-500/30 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => handleExport('json')}
            className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-indigo-300 border border-indigo-500/30 flex items-center gap-1.5 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={fetchControlCenter}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white flex items-center gap-1.5 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Health
          </button>
        </div>
      </div>

      {/* ── Action Notice ────────────────────────────────────────── */}
      {actionNotice && (
        <div className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${noticeColor}`}>
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 shrink-0" />
            <span>{actionNotice.text}</span>
          </div>
          <button type="button" onClick={() => setActionNotice(null)} className="text-[10px] opacity-60 hover:opacity-100 cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* ── 16 Clickable Summary Cards (Priority 6) ──────────────── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-8 gap-2.5">
        {summaryCards.map((card, i) => {
          const isActive = (card.sess && sessionFilter === card.sess) || (card.linkd && linkdFilter === card.linkd);
          return (
            <button
              key={i}
              type="button"
              onClick={() => handleCardFilter(card.sess, card.linkd)}
              className={`p-3 rounded-xl bg-slate-900/90 border text-left transition-all cursor-pointer hover:bg-slate-800/80 ${
                isActive ? 'ring-2 ring-indigo-400 bg-indigo-950/40' : card.color
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 line-clamp-1">
                {card.label}
              </div>
              <div className={`text-xl font-extrabold mt-1 font-mono ${card.color.split(' ')[0]}`}>
                {card.value.toLocaleString()}
              </div>
            </button>
          );
        })}
        <div className="p-3 rounded-xl bg-slate-900/90 border border-slate-700 text-left">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            LAST SUCCESSFUL CHECK
          </div>
          <div className="text-xs font-bold mt-2 font-mono text-emerald-300">
            {summary.lastSuccessfulCheck ? new Date(summary.lastSuccessfulCheck).toLocaleTimeString() : 'Live'}
          </div>
        </div>
      </div>

      {/* ── Structured Alerts Bar (Priority 8) ───────────────────── */}
      {alerts.length > 0 && (
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-amber-500/30 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
              <Bell className="w-4 h-4" />
              Structured Session & Linkd Alerts ({alerts.length} Aggregated Categories)
            </div>
            <button
              type="button"
              onClick={() => {
                setActiveSubTab('REAUTH_QUEUE');
                setSessionFilter('REAUTH_REQUIRED');
                setPage(1);
              }}
              className="text-xs text-indigo-300 hover:text-ink underline cursor-pointer"
            >
              Open Reauthentication Queue ({summary.reauthRequired}) →
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {alerts.map(alert => (
              <div
                key={alert.id}
                className={`p-3 rounded-xl border text-xs flex flex-col justify-between gap-1.5 ${
                  alert.severity === 'CRITICAL'
                    ? 'bg-rose-950/40 border-rose-500/40 text-rose-200'
                    : alert.severity === 'WARNING'
                      ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                      : 'bg-slate-950/70 border-slate-800 text-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold font-mono text-[11px]">{alert.type} — {alert.title}</span>
                  <span className="px-1.5 py-0.5 rounded bg-black/40 text-[10px] font-mono">
                    {alert.affectedCount} accounts
                  </span>
                </div>
                <p className="text-[11px] opacity-90">{alert.message}</p>
                <div className="text-[10px] text-emerald-300 font-semibold">
                  Action: {alert.recommendedAction}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Control Center Sub-Navigation & Filter Bar ───────────── */}
      <div className="ds-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setActiveSubTab('ALL'); setSessionFilter(''); setLinkdFilter(''); setPage(1); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeSubTab === 'ALL' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              All Accounts ({summary.totalRegisteredAccounts.toLocaleString()})
            </button>
            <button
              type="button"
              onClick={() => { setActiveSubTab('REAUTH_QUEUE'); setSessionFilter('REAUTH_REQUIRED'); setLinkdFilter(''); setPage(1); }}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                activeSubTab === 'REAUTH_QUEUE' ? 'bg-rose-600 text-white' : 'bg-slate-800 text-rose-300 hover:bg-slate-700'
              }`}
            >
              Reauthentication Queue ({summary.reauthRequired.toLocaleString()})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search ID, UID, Phone, Tag..."
                value={search}
                onChange={e => { setSearch(e.target.value); setPage(1); }}
                className="pl-8 pr-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200 w-52 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <select
              value={sessionFilter}
              onChange={e => { setSessionFilter(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="">All Session States</option>
              <option value="AUTHENTICATED_VERIFIED">AUTHENTICATED_VERIFIED</option>
              <option value="ACTIVE_BUT_VERIFICATION_STALE">ACTIVE_BUT_VERIFICATION_STALE</option>
              <option value="REFRESHING">REFRESHING</option>
              <option value="REFRESHED">REFRESHED</option>
              <option value="EXPIRING">EXPIRING</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="REVOKED">REVOKED</option>
              <option value="REAUTH_REQUIRED">REAUTH_REQUIRED</option>
              <option value="PROVIDER_RESTRICTED">PROVIDER_RESTRICTED</option>
              <option value="SESSION_RESTORED_UNVERIFIED">SESSION_RESTORED_UNVERIFIED</option>
              <option value="DISCONNECTED_BY_PROVIDER">DISCONNECTED_BY_PROVIDER</option>
              <option value="PROVIDER_REJECTED">PROVIDER_REJECTED</option>
              <option value="UNKNOWN">UNKNOWN</option>
            </select>

            <select
              value={linkdFilter}
              onChange={e => { setLinkdFilter(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="">All Linkd States</option>
              <option value="CONNECTED_VERIFIED">CONNECTED_VERIFIED</option>
              <option value="CONNECTING">CONNECTING</option>
              <option value="DISCONNECTED">DISCONNECTED</option>
              <option value="RECOVERING">RECOVERING</option>
              <option value="CONNECTION_REJECTED">CONNECTION_REJECTED</option>
              <option value="NETWORK_UNAVAILABLE">NETWORK_UNAVAILABLE</option>
              <option value="NOT_STARTED">NOT_STARTED</option>
              <option value="NOT_CONNECTED_SINCE_RESTART">NOT_CONNECTED_SINCE_RESTART</option>
              <option value="DISCONNECTED_BY_PROVIDER">DISCONNECTED_BY_PROVIDER</option>
              <option value="LOGIN_UNCONFIRMED">LOGIN_UNCONFIRMED</option>
              <option value="UNKNOWN">UNKNOWN</option>
            </select>

            <select
              value={groupFilter}
              onChange={e => { setGroupFilter(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="">All Groups</option>
              {groups.map(g => (
                <option key={g.id} value={g.id}>{g.name}</option>
              ))}
            </select>

            <select
              value={sortBy}
              onChange={e => { setSortBy(e.target.value); setPage(1); }}
              className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"
            >
              <option value="">Sort: Default</option>
              <option value="status">Sort: Session Status</option>
              <option value="linkd">Sort: Linkd Status</option>
              <option value="uid">Sort: BIGO UID</option>
              <option value="group">Sort: Group</option>
            </select>
          </div>
        </div>

        {/* Bulk Tagging Bar */}
        {selectedIds.size > 0 && (
          <div className="p-2.5 rounded-xl bg-indigo-950/40 border border-indigo-500/40 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-indigo-300">{selectedIds.size} accounts selected</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                placeholder="Add tags (comma-separated)..."
                value={bulkTagText}
                onChange={e => setBulkTagText(e.target.value)}
                className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-xs text-ink"
              />
              <button
                type="button"
                onClick={handleBulkTag}
                className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold cursor-pointer"
              >
                Apply Tags
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="text-slate-400 hover:text-ink underline cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>
        )}

        {/* ── V127 Priority 6 Account Table ─────────────────────── */}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-950 border-b border-slate-800 text-[11px] font-bold uppercase text-slate-400">
                <th className="p-3 w-8">
                  <input
                    type="checkbox"
                    onChange={e => {
                      if (e.target.checked) {
                        const s = new Set(selectedIds);
                        accounts.forEach(a => s.add(a.id));
                        setSelectedIds(s);
                      } else {
                        setSelectedIds(new Set());
                      }
                    }}
                    checked={accounts.length > 0 && accounts.every(a => selectedIds.has(a.id))}
                  />
                </th>
                <th className="p-3">Account</th>
                <th className="p-3">Group</th>
                <th className="p-3">UID</th>
                <th className="p-3">Session</th>
                <th className="p-3">Linkd</th>
                <th className="p-3">Last Seen</th>
                <th className="p-3">Failure</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {accounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="p-8 text-center text-slate-500">
                    {loading ? 'Loading authoritative account session registry...' : 'No accounts match the selected filter.'}
                  </td>
                </tr>
              ) : (
                accounts.map(acc => {
                  const sessSt = acc.authenticationSessionStatus || (acc.linkdAuthenticated ? 'AUTHENTICATED_VERIFIED' : 'REAUTH_REQUIRED');
                  const linkdSt = acc.linkdConnectionStatus || (acc.linkdAuthenticated ? 'CONNECTED_VERIFIED' : 'DISCONNECTED');
                  const lastSeen = acc.lastSuccessfulLinkdComm || acc.lastSuccessfulVerification || acc.lastVerifiedAt;
                  const failure = acc.lastFailureReason || (sessSt === 'REAUTH_REQUIRED' ? 'Session token missing/expired (REAUTH_REQUIRED)' : 'None');

                  return (
                    <tr key={acc.id} className="hover:bg-slate-800/40 transition-colors">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(acc.id)}
                          onChange={() => {
                            const s = new Set(selectedIds);
                            if (s.has(acc.id)) s.delete(acc.id);
                            else s.add(acc.id);
                            setSelectedIds(s);
                          }}
                        />
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-slate-200">{acc.displayName || acc.serverVerifiedNickname || acc.id}</div>
                        <div className="text-[10px] font-mono text-slate-400 flex items-center gap-1.5">
                          <span>{acc.id}</span>
                          <span>•</span>
                          <span className="text-indigo-400">{acc.authenticationMethod || 'PHONE'}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-[10px] font-medium">
                          {acc.groupName || acc.groupId || 'Unassigned'}
                        </span>
                      </td>
                      <td className="p-3 font-mono font-bold text-slate-200">
                        {acc.serverVerifiedBigoId || acc.bigoId || 'Unverified'}
                      </td>
                      <td className="p-3">
                        <SessionStatusBadge status={sessSt} />
                      </td>
                      <td className="p-3">
                        <LinkdStatusBadge status={linkdSt} />
                      </td>
                      <td className="p-3 text-[11px] text-slate-400 font-mono">
                        {lastSeen ? new Date(lastSeen).toLocaleTimeString() : 'Never'}
                      </td>
                      <td className="p-3 max-w-xs">
                        <div className={`text-[11px] truncate ${failure !== 'None' ? 'text-rose-300' : 'text-slate-500'}`} title={failure}>
                          {failure}
                        </div>
                      </td>
                      <td className="p-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {acc.reauthRequired && onNavigateLogin && (
                            <button
                              type="button"
                              onClick={onNavigateLogin}
                              className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Reauth
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleVerify(acc.id)}
                            disabled={verifyingId === acc.id}
                            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            {verifyingId === acc.id ? 'Checking...' : 'Verify'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDiagnosticAccount(acc)}
                            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 border border-slate-700 text-[10px] font-bold cursor-pointer"
                          >
                            Details
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        <div className="flex items-center justify-between text-xs text-slate-400 pt-2">
          <div>
            Showing page {page} of {totalPages} ({total.toLocaleString()} matching accounts)
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPage(p => Math.max(1, p - 1))}
              disabled={page <= 1 || loading}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="font-mono text-slate-200">{page} / {totalPages}</span>
            <button
              type="button"
              onClick={() => setPage(p => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages || loading}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* ── Failure Diagnostics Modal ─────────────────────────────── */}
      {diagnosticAccount && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="ds-card-elevated p-6 max-w-xl w-full space-y-4">
            <div className="flex items-start justify-between border-b border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-ink">
                  V127 Account Session & Linkd Diagnostics
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  {diagnosticAccount.id} • UID: {diagnosticAccount.serverVerifiedBigoId || diagnosticAccount.bigoId}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDiagnosticAccount(null)}
                className="text-slate-400 hover:text-ink font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Authentication Session Status</div>
                <div className="mt-1.5">
                  <SessionStatusBadge status={diagnosticAccount.authenticationSessionStatus} />
                </div>
                <div className="text-[10px] text-slate-400 mt-2 font-mono">
                  Evidence: {diagnosticAccount.sessionEvidence || 'Authoritative Java Session Registry'}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                <div className="text-[10px] text-slate-400 uppercase font-bold">Linkd Connection Status</div>
                <div className="mt-1.5">
                  <LinkdStatusBadge status={diagnosticAccount.linkdConnectionStatus} />
                </div>
                <div className="text-[10px] text-slate-400 mt-2 font-mono">
                  Evidence: {diagnosticAccount.linkdEvidence || 'PCS_LoginLinkd (URI 513047)'}
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-xs font-mono">
              <div><span className="text-slate-500">Auth Method:</span> <span className="text-slate-200">{diagnosticAccount.authenticationMethod || 'PHONE'}</span></div>
              <div><span className="text-slate-500">Refresh Capability:</span> <span className="text-slate-200">{diagnosticAccount.refreshCapability || 'MANUAL_REAUTH_REQUIRED'}</span></div>
              <div><span className="text-slate-500">Session Expires At:</span> <span className="text-slate-200">{diagnosticAccount.sessionExpiresAt ? new Date(diagnosticAccount.sessionExpiresAt).toLocaleString() : 'N/A'}</span></div>
              <div><span className="text-slate-500">Last Verified:</span> <span className="text-slate-200">{diagnosticAccount.lastSuccessfulVerification ? new Date(diagnosticAccount.lastSuccessfulVerification).toLocaleString() : 'Never'}</span></div>
              <div><span className="text-slate-500">Last Heartbeat:</span> <span className="text-slate-200">{diagnosticAccount.lastObservedHeartbeat ? new Date(diagnosticAccount.lastObservedHeartbeat).toLocaleString() : 'N/A'}</span></div>
              <div><span className="text-slate-500">Last Failure Reason:</span> <span className="text-rose-300">{diagnosticAccount.lastFailureReason || 'None'}</span></div>
              <div><span className="text-slate-500">Last Disconnect Reason:</span> <span className="text-amber-300">{diagnosticAccount.lastDisconnectionReason || 'None'}</span></div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              {onSwitchAccount && (
                <button
                  type="button"
                  onClick={() => { onSwitchAccount(diagnosticAccount.id); setDiagnosticAccount(null); }}
                  className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer"
                >
                  Switch to Account
                </button>
              )}
              <button
                type="button"
                onClick={() => { handleSignOut(diagnosticAccount.id); setDiagnosticAccount(null); }}
                disabled={signingOutId === diagnosticAccount.id}
                className="px-3 py-1.5 rounded-xl bg-rose-900/60 hover:bg-rose-800 text-rose-200 text-xs font-bold cursor-pointer"
              >
                Sign Out Account
              </button>
              <button
                type="button"
                onClick={() => setDiagnosticAccount(null)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default SessionHealthDashboard;
