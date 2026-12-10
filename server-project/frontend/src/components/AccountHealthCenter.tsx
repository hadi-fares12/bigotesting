import React, { useState, useEffect, useCallback } from 'react';
import {
  Shield, CheckCircle2, AlertTriangle, XCircle, Clock, RefreshCw,
  Wallet, Activity, Wifi, WifiOff, Eye, ChevronLeft, ChevronRight,
  Search, Filter, Trophy, Gift, AlertCircle, Info, Zap
} from 'lucide-react';
import { BigoAccount } from '../types';

type WalletDiagnosticStatus =
  | 'BALANCE_VERIFIED' | 'BALANCE_STALE' | 'BALANCE_UNAVAILABLE'
  | 'WALLET_RESTRICTED_CONFIRMED' | 'FROZEN_BALANCE_CONFIRMED'
  | 'TRANSACTION_PENDING' | 'REAUTH_REQUIRED' | 'STATUS_UNKNOWN';

interface AccountHealth {
  internalAccountId: string;
  verifiedBigoUid: string | null;
  maskedPhone: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  accountLevel: number | null;
  verificationState: string;
  loginMethod: string;
  lastSuccessfulAuthentication: string | null;
  sessionStatus: string;
  sessionExpiresAt: string | null;
  linkdConnectivity: string;
  lastSuccessfulProviderResponse: string | null;
  providerRestrictionStatus: string;
  roomPresenceStatus: string;
  chatCapability: string;
  walletCapability: string;
  walletDiagnosticStatus: WalletDiagnosticStatus;
  diamonds: number | null;
  beans: number | null;
  lastBalanceVerification: string | null;
  giftHistory: any[];
  lotteryHistory: any[];
  lastVerifiedWin: { actId: string; roomId: string; status: string; verifiedAt: string } | null;
  lastVerifiedReward: { actId: string; currencyType: string; confirmedReward: number; verificationTime: string; confirmationSource: string } | null;
  lastProfileSync: string | null;
  recoveryRequirement: string;
  lastErrorCode: number | null;
  lastErrorMessage: string | null;
  fieldSources: Record<string, string>;
  capabilityMatrix: Record<string, string> | null;
  canonicalStatus: string | null;
  v120Classification: string | null;
}

function WalletBadge({ status }: { status?: WalletDiagnosticStatus }) {
  const s = status || 'STATUS_UNKNOWN';
  const cfg: Record<string, { cls: string; icon: React.ReactNode }> = {
    BALANCE_VERIFIED:            { cls: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50', icon: <CheckCircle2 className="w-2.5 h-2.5" /> },
    BALANCE_STALE:               { cls: 'bg-amber-950/80 text-amber-300 border-amber-500/50',   icon: <Clock className="w-2.5 h-2.5" /> },
    BALANCE_UNAVAILABLE:         { cls: 'bg-slate-800 text-slate-400 border-slate-600',          icon: <XCircle className="w-2.5 h-2.5" /> },
    WALLET_RESTRICTED_CONFIRMED: { cls: 'bg-purple-950/80 text-purple-300 border-purple-500/50', icon: <AlertTriangle className="w-2.5 h-2.5" /> },
    FROZEN_BALANCE_CONFIRMED:    { cls: 'bg-blue-950/80 text-blue-300 border-blue-500/50',       icon: <AlertCircle className="w-2.5 h-2.5" /> },
    TRANSACTION_PENDING:         { cls: 'bg-indigo-950/80 text-indigo-300 border-indigo-500/50', icon: <Zap className="w-2.5 h-2.5" /> },
    REAUTH_REQUIRED:             { cls: 'bg-rose-950/80 text-rose-300 border-rose-500/50',       icon: <AlertTriangle className="w-2.5 h-2.5" /> },
    STATUS_UNKNOWN:              { cls: 'bg-slate-800 text-slate-400 border-slate-600',          icon: <Info className="w-2.5 h-2.5" /> },
  };
  const { cls, icon } = cfg[s] || cfg.STATUS_UNKNOWN;
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border inline-flex items-center gap-1 ${cls}`}>
      {icon}{s.replace(/_/g, ' ')}
    </span>
  );
}

function HealthStatusBadge({ status }: { status?: string }) {
  const s = status || 'UNKNOWN';
  const colorMap: Record<string, string> = {
    AUTHENTICATED_VERIFIED: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
    REFRESHED: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
    ACTIVE_BUT_VERIFICATION_STALE: 'bg-blue-950/80 text-blue-300 border-blue-500/50',
    EXPIRING: 'bg-amber-950/80 text-amber-300 border-amber-500/50',
    EXPIRED: 'bg-orange-950/80 text-orange-300 border-orange-500/50',
    REAUTH_REQUIRED: 'bg-rose-950/80 text-rose-300 border-rose-500/50',
    REVOKED: 'bg-red-950/80 text-red-300 border-red-500/50',
    PROVIDER_RESTRICTED: 'bg-purple-950/80 text-purple-300 border-purple-500/50',
    SESSION_RESTORED_UNVERIFIED: 'bg-yellow-950/80 text-yellow-300 border-yellow-500/50',
    DISCONNECTED_BY_PROVIDER: 'bg-red-950/80 text-red-300 border-red-500/50',
    PROVIDER_REJECTED: 'bg-rose-950/80 text-rose-300 border-rose-500/50',
    VERIFIED_ACTIVE: 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50',
    VERIFIED_LIMITED: 'bg-cyan-950/80 text-cyan-300 border-cyan-500/50',
    IDENTITY_VERIFIED: 'bg-teal-950/80 text-teal-300 border-teal-500/50',
  };
  return (
    <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${colorMap[s] || 'bg-slate-800 text-slate-400 border-slate-600'}`}>
      {s}
    </span>
  );
}

function FieldRow({ label, value, source, mono }: { label: string; value: React.ReactNode; source?: string; mono?: boolean }) {
  return (
    <div className="flex justify-between items-start py-1.5 border-b border-slate-800/60 gap-2">
      <div className="text-xs text-slate-400 shrink-0 w-48">{label}</div>
      <div className={`text-xs text-right ${mono ? 'font-mono text-slate-200' : 'text-slate-200'}`}>
        {value ?? <span className="text-slate-600 italic">null</span>}
        {source && <div className="text-[10px] text-slate-600 mt-0.5">{source}</div>}
      </div>
    </div>
  );
}

function AccountDetailModal({ accountId, onClose }: { accountId: string; onClose: () => void }) {
  const [health, setHealth] = useState<AccountHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/accounts/${encodeURIComponent(accountId)}/health`)
      .then(r => r.json())
      .then(d => { if (d.success) setHealth(d.health); else setError(d.error || 'FAILED'); })
      .catch(e => setError(e.message))
      .finally(() => setLoading(false));
  }, [accountId]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-slate-900 border border-slate-700 rounded-xl w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 border-b border-slate-800 sticky top-0 bg-slate-900 z-10">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-cyan-400" />
            <span className="font-semibold text-slate-200">Account Health Detail</span>
            <span className="font-mono text-xs text-slate-500">{accountId}</span>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-200 text-xl leading-none">×</button>
        </div>

        {loading && <div className="p-8 text-center text-slate-400">Loading health data…</div>}
        {error && <div className="p-8 text-center text-rose-400">Error: {error}</div>}

        {health && (
          <div className="p-4 space-y-6">
            {/* Identity & Registration */}
            <section>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Identity & Registration</h3>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-0.5">
                <FieldRow label="Internal Account ID" value={health.internalAccountId} mono source="Local registry" />
                <FieldRow label="Verified BIGO UID" value={health.verifiedBigoUid} mono source={health.fieldSources?.bigoUid} />
                <FieldRow label="Masked Phone" value={health.maskedPhone} mono />
                <FieldRow label="Nickname" value={health.nickname} source={health.fieldSources?.nickname} />
                <FieldRow label="Account Level" value={health.accountLevel} />
                <FieldRow label="Verification State" value={<HealthStatusBadge status={health.verificationState} />} />
                <FieldRow label="Login Method" value={health.loginMethod} mono />
                <FieldRow label="Canonical Status" value={<HealthStatusBadge status={health.canonicalStatus || 'UNKNOWN'} />} />
                <FieldRow label="V120 Classification" value={<HealthStatusBadge status={health.v120Classification || 'UNKNOWN'} />} />
              </div>
            </section>

            {/* Session State */}
            <section>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Session State</h3>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-0.5">
                <FieldRow label="Session Status" value={<HealthStatusBadge status={health.sessionStatus} />} />
                <FieldRow label="Session Expires At" value={health.sessionExpiresAt ? new Date(health.sessionExpiresAt).toLocaleString() : null} mono />
                <FieldRow label="Last Auth" value={health.lastSuccessfulAuthentication ? new Date(health.lastSuccessfulAuthentication).toLocaleString() : null} mono />
                <FieldRow label="Last Provider Response" value={health.lastSuccessfulProviderResponse ? new Date(health.lastSuccessfulProviderResponse).toLocaleString() : null} mono />
                <FieldRow label="Provider Restriction" value={health.providerRestrictionStatus} mono />
                <FieldRow label="Recovery Requirement" value={<span className={health.recoveryRequirement !== 'NONE' ? 'text-rose-400 font-bold' : 'text-emerald-400'}>{health.recoveryRequirement}</span>} />
              </div>
            </section>

            {/* Linkd & Presence */}
            <section>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Linkd & Presence</h3>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-0.5">
                <FieldRow label="Linkd Connectivity" value={<HealthStatusBadge status={health.linkdConnectivity} />} />
                <FieldRow label="Room Presence" value={<HealthStatusBadge status={health.roomPresenceStatus} />} />
                <FieldRow label="Chat Capability" value={<HealthStatusBadge status={health.chatCapability} />} />
              </div>
            </section>

            {/* Wallet */}
            <section>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Wallet & Balances</h3>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-0.5">
                <FieldRow label="Wallet Diagnostic" value={<WalletBadge status={health.walletDiagnosticStatus} />} />
                <FieldRow label="Wallet Capability" value={<HealthStatusBadge status={health.walletCapability} />} />
                <FieldRow label="Diamonds" value={health.diamonds !== null ? <span className="text-yellow-300 font-bold">💎 {health.diamonds.toLocaleString()}</span> : null} source={health.fieldSources?.balance} />
                <FieldRow label="Beans" value={health.beans !== null ? <span className="text-green-300 font-bold">🫘 {health.beans.toLocaleString()}</span> : null} />
                <FieldRow label="Last Balance Verification" value={health.lastBalanceVerification ? new Date(health.lastBalanceVerification).toLocaleString() : null} mono />
              </div>
            </section>

            {/* Lottery */}
            <section>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Lottery History</h3>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-0.5">
                <FieldRow label="Last Verified Win" value={
                  health.lastVerifiedWin
                    ? <span className="text-emerald-300">Act {health.lastVerifiedWin.actId} · Room {health.lastVerifiedWin.roomId}</span>
                    : <span className="text-slate-600 italic">None recorded</span>
                } />
                <FieldRow label="Last Verified Reward" value={
                  health.lastVerifiedReward
                    ? <span className="text-emerald-300">+{health.lastVerifiedReward.confirmedReward} {health.lastVerifiedReward.currencyType}</span>
                    : <span className="text-slate-600 italic">None recorded</span>
                } source={health.lastVerifiedReward?.confirmationSource} />
                {health.lotteryHistory.length > 0 && (
                  <div className="mt-2">
                    <div className="text-[10px] text-slate-500 mb-1">Recent entries ({health.lotteryHistory.length})</div>
                    {health.lotteryHistory.slice(0, 5).map((h: any, i: number) => (
                      <div key={i} className="flex items-center justify-between text-[11px] py-0.5 border-b border-slate-700/50">
                        <span className="text-slate-400 font-mono">{h.actId || h.id}</span>
                        <span className={h.participationStatus === 'REWARD_CONFIRMED' || h.status === 'REWARD CONFIRMED' ? 'text-emerald-400' : 'text-slate-500'}>
                          {h.participationStatus || h.status || 'UNKNOWN'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Errors & Profile */}
            <section>
              <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Errors & Profile</h3>
              <div className="bg-slate-800/50 rounded-lg p-3 space-y-0.5">
                <FieldRow label="Last Profile Sync" value={health.lastProfileSync ? new Date(health.lastProfileSync).toLocaleString() : null} mono />
                <FieldRow label="Last Error Code" value={health.lastErrorCode} mono />
                <FieldRow label="Last Error Message" value={health.lastErrorMessage} />
              </div>
            </section>

            {/* Capability Matrix */}
            {health.capabilityMatrix && (
              <section>
                <h3 className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2">Capability Matrix</h3>
                <div className="bg-slate-800/50 rounded-lg p-3 grid grid-cols-2 gap-1">
                  {Object.entries(health.capabilityMatrix).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between text-[11px] py-0.5">
                      <span className="text-slate-500 capitalize">{k.replace(/([A-Z])/g, ' $1')}</span>
                      <span className={v === 'VERIFIED' || v === 'AVAILABLE' || v === 'ELIGIBLE' ? 'text-emerald-400' : v === 'UNAVAILABLE' ? 'text-slate-600' : 'text-amber-400'}>{v}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function AccountHealthRow({
  account,
  onViewDetail
}: {
  account: BigoAccount;
  onViewDetail: (id: string) => void;
}) {
  const walletDiag = (account as any).walletDiagnosticStatus as WalletDiagnosticStatus | undefined;
  const authSt = String(account.authenticationSessionStatus || '').toUpperCase();
  const verSt = String(account.sessionVerificationState || '').toUpperCase();
  const failureReason = String(account.lastFailureReason || account.lastDisconnectionReason || account.lastError || '');
  const isQuarantined =
    authSt === 'PROVIDER_REJECTED' ||
    authSt === 'PROVIDER_RESTRICTED' ||
    authSt === 'DISCONNECTED_BY_PROVIDER' ||
    authSt === 'REVOKED' ||
    verSt === 'BANNED' ||
    verSt === 'KICKED' ||
    verSt === 'QUARANTINED' ||
    failureReason.toUpperCase().includes('BANNED') ||
    failureReason.toUpperCase().includes('KICKED');
  const verifiedTimestamp = account.lastVerifiedAt || account.lastSuccessfulVerification || account.sessionVerifiedAt;
  const formattedVerifiedAt = verifiedTimestamp
    ? (() => {
        const dt = new Date(verifiedTimestamp);
        return Number.isNaN(dt.getTime()) ? null : dt.toLocaleString();
      })()
    : null;
  const hasIssue = isQuarantined || (walletDiag && ['WALLET_RESTRICTED_CONFIRMED', 'FROZEN_BALANCE_CONFIRMED', 'REAUTH_REQUIRED'].includes(walletDiag));

  return (
    <div className={`flex items-center gap-3 px-4 py-3 border-b border-slate-800/60 hover:bg-slate-800/30 transition-colors ${hasIssue ? 'bg-rose-950/10' : ''}`}>
      {/* Avatar */}
      <div className="w-8 h-8 rounded-full bg-slate-700 flex items-center justify-center shrink-0 overflow-hidden">
        {account.avatarUrl
          ? <img src={account.avatarUrl} alt="" className="w-full h-full object-cover" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} />
          : <span className="text-xs font-bold text-slate-400">{(account.displayName || account.bigoId || '?')[0]?.toUpperCase()}</span>
        }
      </div>

      {/* Identity */}
      <div className="min-w-0 w-32 shrink-0">
        <div className="text-sm font-medium text-slate-200 truncate">{account.displayName || account.bigoId}</div>
        <div className="text-[10px] text-slate-500 font-mono truncate">@{account.bigoId}</div>
      </div>

      {/* Session & Verification Truth */}
      <div className="hidden md:flex flex-col gap-0.5 w-48 shrink-0">
        <div className="flex items-center gap-1 flex-wrap">
          <span className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-bold border ${
            isQuarantined
              ? 'bg-rose-950/90 text-rose-300 border-rose-500/60'
              : account.authenticationSessionStatus === 'AUTHENTICATED_VERIFIED' || account.authenticationSessionStatus === 'REFRESHED'
                ? 'bg-emerald-950/80 text-emerald-300 border-emerald-500/50'
                : account.authenticationSessionStatus === 'SESSION_RESTORED_UNVERIFIED'
                  ? 'bg-yellow-950/80 text-yellow-300 border-yellow-500/50'
                  : account.authenticationSessionStatus === 'REAUTH_REQUIRED' || account.authenticationSessionStatus === 'EXPIRED'
                    ? 'bg-rose-950/80 text-rose-300 border-rose-500/50'
                    : 'bg-slate-800 text-slate-400 border-slate-600'
          }`} title={
            isQuarantined
              ? `Quarantined: ${failureReason || authSt || verSt}`
              : account.authenticationSessionStatus === 'SESSION_RESTORED_UNVERIFIED'
                ? 'Session loaded from the encrypted store at startup; BIGO has not confirmed it since the restart'
                : undefined
          }>
            {isQuarantined ? `QUARANTINED (${verSt === 'BANNED' || verSt === 'KICKED' ? verSt : (account.authenticationSessionStatus || 'REJECTED')})` : (account.authenticationSessionStatus || 'UNKNOWN')}
          </span>
        </div>
        <span className="text-[10px] text-slate-500 font-mono truncate" title={formattedVerifiedAt ? `Last verified at ${formattedVerifiedAt}` : 'Not yet verified by BIGO'}>
          {formattedVerifiedAt ? `Verified: ${formattedVerifiedAt}` : 'Last verified: never'}
        </span>
      </div>

      {/* Linkd */}
      <div className="hidden lg:flex items-center w-24 shrink-0">
        {account.linkdConnectionStatus === 'CONNECTED_VERIFIED'
          ? <Wifi className="w-3.5 h-3.5 text-cyan-400 mr-1" />
          : <WifiOff className="w-3.5 h-3.5 text-slate-600 mr-1" />
        }
        <span className="text-[10px] text-slate-400 truncate">{account.linkdConnectionStatus || 'UNKNOWN'}</span>
      </div>

      {/* Wallet */}
      <div className="hidden xl:block w-40 shrink-0">
        <WalletBadge status={walletDiag} />
      </div>

      {/* Balances */}
      <div className="hidden xl:flex gap-3 w-32 shrink-0 text-xs">
        {account.diamonds !== null && account.diamonds !== undefined
          ? <span className="text-yellow-300 font-mono">💎 {account.diamonds.toLocaleString()}</span>
          : <span className="text-slate-600">—</span>
        }
        {account.beans !== null && account.beans !== undefined
          ? <span className="text-green-300 font-mono">🫘 {account.beans.toLocaleString()}</span>
          : null
        }
      </div>

      {/* Detail button */}
      <div className="ml-auto shrink-0">
        <button
          onClick={() => onViewDetail(account.id)}
          className="flex items-center gap-1 px-2 py-1 text-[11px] text-slate-400 hover:text-cyan-300 border border-slate-700 hover:border-cyan-700 rounded transition-colors"
        >
          <Eye className="w-3 h-3" /> Detail
        </button>
      </div>
    </div>
  );
}

export const AccountHealthCenter: React.FC = () => {
  const [accounts, setAccounts] = useState<BigoAccount[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [walletFilter, setWalletFilter] = useState('');
  const [sessionFilter, setSessionFilter] = useState('');
  const [detailAccountId, setDetailAccountId] = useState<string | null>(null);
  const LIMIT = 50;

  // Full-dataset summary counts (sourced from server controlCenterSummary + compact full dataset)
  const [summary, setSummary] = useState({
    total: 0, verifiedActive: 0, restoredUnverified: 0, quarantined: 0, reauthRequired: 0,
    walletVerified: 0, walletRestricted: 0, frozen: 0, stale: 0
  });

  const fetchFullWalletSummary = useCallback(async () => {
    try {
      const r = await fetch('/api/accounts?compact=1');
      if (!r.ok) return;
      const d = await r.json();
      const allAccs: BigoAccount[] = Array.isArray(d.accounts) ? d.accounts : (Array.isArray(d.data) ? d.data : []);
      if (allAccs.length === 0) return;
      const wds = allAccs.map(a => (a as any).walletDiagnosticStatus as WalletDiagnosticStatus | undefined);
      setSummary(prev => ({
        ...prev,
        walletVerified: wds.filter(w => w === 'BALANCE_VERIFIED').length,
        walletRestricted: wds.filter(w => w === 'WALLET_RESTRICTED_CONFIRMED').length,
        frozen: wds.filter(w => w === 'FROZEN_BALANCE_CONFIRMED').length,
        stale: wds.filter(w => w === 'BALANCE_STALE').length,
      }));
    } catch (_) {
      // Keep last known full-dataset wallet summary
    }
  }, []);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(LIMIT));
      if (search) params.set('search', search);
      if (sessionFilter) params.set('sessionStatus', sessionFilter);

      const r = await fetch(`/api/accounts/paginated?${params}`);
      if (!r.ok) return;
      const d = await r.json();
      const accs: BigoAccount[] = d.accounts || [];
      setAccounts(accs);
      setTotal(d.total || accs.length);
      setTotalPages(d.totalPages || 1);

      // Use server-computed full-dataset summary whenever available instead of only the 50-row page slice
      const serverSummary = d.controlCenterSummary;
      if (serverSummary && typeof serverSummary.totalRegisteredAccounts === 'number') {
        const quarantinedCount =
          (Number(serverSummary.providerRestricted) || 0) +
          (Number(serverSummary.disconnectedByProvider) || 0) +
          (Number(serverSummary.providerRejected) || 0);
        // serverSummary.reauthRequired already includes sessionExpired — do not double-count
        const reauthCount = Number(serverSummary.reauthRequired) || 0;
        setSummary(prev => ({
          ...prev,
          total: serverSummary.totalRegisteredAccounts,
          verifiedActive: Number(serverSummary.verifiedAuthenticated) || 0,
          restoredUnverified: Number(serverSummary.restoredUnverified) || 0,
          quarantined: quarantinedCount,
          reauthRequired: reauthCount,
        }));
      } else {
        const totalAcc = d.total || accs.length;
        const verifiedActive = accs.filter(a => a.authenticationSessionStatus === 'AUTHENTICATED_VERIFIED' || a.authenticationSessionStatus === 'REFRESHED').length;
        const restoredUnverified = accs.filter(a => a.authenticationSessionStatus === 'SESSION_RESTORED_UNVERIFIED').length;
        const quarantined = accs.filter(a =>
          a.authenticationSessionStatus === 'PROVIDER_REJECTED' ||
          a.authenticationSessionStatus === 'PROVIDER_RESTRICTED' ||
          a.authenticationSessionStatus === 'DISCONNECTED_BY_PROVIDER' ||
          a.authenticationSessionStatus === 'REVOKED'
        ).length;
        const reauthReq = accs.filter(a => a.reauthRequired || a.authenticationSessionStatus === 'REAUTH_REQUIRED' || a.authenticationSessionStatus === 'EXPIRED').length;
        const wds = accs.map(a => (a as any).walletDiagnosticStatus as WalletDiagnosticStatus);
        setSummary({
          total: totalAcc,
          verifiedActive,
          restoredUnverified,
          quarantined,
          reauthRequired: reauthReq,
          walletVerified: wds.filter(w => w === 'BALANCE_VERIFIED').length,
          walletRestricted: wds.filter(w => w === 'WALLET_RESTRICTED_CONFIRMED').length,
          frozen: wds.filter(w => w === 'FROZEN_BALANCE_CONFIRMED').length,
          stale: wds.filter(w => w === 'BALANCE_STALE').length,
        });
      }
    } catch (e: any) {
      console.error('AccountHealthCenter fetch error:', e);
    } finally {
      setLoading(false);
    }
  }, [page, search, sessionFilter]);

  useEffect(() => { fetchAccounts(); }, [fetchAccounts]);
  useEffect(() => { fetchFullWalletSummary(); }, [fetchFullWalletSummary]);

  const filteredAccounts = walletFilter
    ? accounts.filter(a => (a as any).walletDiagnosticStatus === walletFilter)
    : accounts;

  return (
    <div className="bg-slate-950 min-h-screen text-slate-200">
      {/* Header */}
      <div className="px-4 py-4 border-b border-slate-800">
        <div className="flex items-center gap-3 mb-4">
          <Shield className="w-6 h-6 text-cyan-400" />
          <h1 className="text-lg font-bold text-slate-200">Account Health Center</h1>
          <span className="text-xs bg-slate-800 text-slate-400 rounded px-2 py-0.5">{summary.total} accounts</span>
          <button onClick={() => { fetchAccounts(); fetchFullWalletSummary(); }} className="ml-auto text-slate-400 hover:text-cyan-300">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Summary cards (full dataset) */}
        <div className="grid grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-2">
          {[
            { label: 'Total', value: summary.total, cls: 'text-slate-300', icon: <Activity className="w-3 h-3" /> },
            { label: 'Verified', value: summary.verifiedActive, cls: 'text-emerald-400', icon: <CheckCircle2 className="w-3 h-3" /> },
            { label: 'Restored, unverified', value: summary.restoredUnverified, cls: 'text-yellow-300', icon: <Clock className="w-3 h-3" /> },
            { label: 'Quarantined', value: summary.quarantined, cls: 'text-rose-400', icon: <XCircle className="w-3 h-3" /> },
            { label: 'Reauth', value: summary.reauthRequired, cls: 'text-orange-400', icon: <AlertTriangle className="w-3 h-3" /> },
            { label: 'Balance ✓', value: summary.walletVerified, cls: 'text-emerald-400', icon: <Wallet className="w-3 h-3" /> },
            { label: 'Stale', value: summary.stale, cls: 'text-amber-400', icon: <Clock className="w-3 h-3" /> },
            { label: 'Restricted', value: summary.walletRestricted, cls: 'text-purple-400', icon: <AlertCircle className="w-3 h-3" /> },
            { label: 'Frozen', value: summary.frozen, cls: 'text-blue-400', icon: <AlertCircle className="w-3 h-3" /> },
          ].map(({ label, value, cls, icon }) => (
            <div key={label} className="bg-slate-800/50 rounded-lg p-2 text-center">
              <div className={`flex items-center justify-center gap-1 ${cls} mb-0.5`}>{icon}<span className="font-bold text-sm">{value}</span></div>
              <div className="text-[10px] text-slate-500">{label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Filters */}
      <div className="px-4 py-3 flex flex-wrap gap-2 border-b border-slate-800">
        <div className="flex items-center gap-1 bg-slate-800 rounded px-2">
          <Search className="w-3.5 h-3.5 text-slate-400" />
          <input
            className="bg-transparent text-xs text-slate-200 outline-none py-1 w-40"
            placeholder="Search account / BID…"
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
          />
        </div>
        <select
          className="bg-slate-800 text-xs text-slate-300 rounded px-2 py-1 border-none outline-none"
          value={sessionFilter}
          onChange={e => { setSessionFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Sessions</option>
          <option value="AUTHENTICATED_VERIFIED">Authenticated Verified</option>
          <option value="REAUTH_REQUIRED">Reauth Required</option>
          <option value="EXPIRED">Expired</option>
          <option value="PROVIDER_RESTRICTED">Provider Restricted</option>
          <option value="SESSION_RESTORED_UNVERIFIED">Restored, not yet re-verified</option>
          <option value="DISCONNECTED_BY_PROVIDER">Disconnected by BIGO</option>
          <option value="PROVIDER_REJECTED">Login rejected by BIGO</option>
        </select>
        <select
          className="bg-slate-800 text-xs text-slate-300 rounded px-2 py-1 border-none outline-none"
          value={walletFilter}
          onChange={e => { setWalletFilter(e.target.value); setPage(1); }}
        >
          <option value="">All Wallet States</option>
          <option value="BALANCE_VERIFIED">Balance Verified</option>
          <option value="BALANCE_STALE">Balance Stale</option>
          <option value="BALANCE_UNAVAILABLE">Balance Unavailable</option>
          <option value="WALLET_RESTRICTED_CONFIRMED">Wallet Restricted</option>
          <option value="FROZEN_BALANCE_CONFIRMED">Frozen Balance</option>
          <option value="REAUTH_REQUIRED">Reauth Required</option>
          <option value="STATUS_UNKNOWN">Unknown</option>
        </select>
        <div className="ml-auto text-xs text-slate-500">
          {filteredAccounts.length} of {total} shown
        </div>
      </div>

      {/* Column headers */}
      <div className="flex items-center gap-3 px-4 py-2 text-[10px] font-bold text-slate-500 uppercase tracking-wider border-b border-slate-800">
        <div className="w-8 shrink-0" />
        <div className="w-32 shrink-0">Account</div>
        <div className="hidden md:block w-36 shrink-0">Session</div>
        <div className="hidden lg:block w-24 shrink-0">Linkd</div>
        <div className="hidden xl:block w-40 shrink-0">Wallet Diagnostic</div>
        <div className="hidden xl:block w-32 shrink-0">Balances</div>
        <div className="ml-auto shrink-0">Detail</div>
      </div>

      {/* Account list */}
      {loading ? (
        <div className="p-8 text-center text-slate-400">Loading accounts…</div>
      ) : filteredAccounts.length === 0 ? (
        <div className="p-8 text-center text-slate-500">No accounts match the current filters.</div>
      ) : (
        filteredAccounts.map(acc => (
          <AccountHealthRow key={acc.id} account={acc} onViewDetail={setDetailAccountId} />
        ))
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4 py-4 border-t border-slate-800">
          <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} className="p-1 disabled:opacity-30 hover:text-cyan-300">
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-xs text-slate-400">Page {page} / {totalPages}</span>
          <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} className="p-1 disabled:opacity-30 hover:text-cyan-300">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Detail modal */}
      {detailAccountId && (
        <AccountDetailModal accountId={detailAccountId} onClose={() => setDetailAccountId(null)} />
      )}
    </div>
  );
};

export default AccountHealthCenter;
