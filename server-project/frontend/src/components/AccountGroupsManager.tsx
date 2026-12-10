import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, Eye, ShieldAlert, HelpCircle, RefreshCw, Activity, ExternalLink, History, AlertTriangle } from 'lucide-react';

type GroupKey =
  | 'GROUP_A_FAN_LOTTERY'
  | 'GROUP_B_WATCH_TRENDS'
  | 'QUARANTINED'
  | 'UNKNOWN_PENDING_VERIFICATION';

interface GroupSummary {
  total: number;
  GROUP_A_FAN_LOTTERY: number;
  GROUP_B_WATCH_TRENDS: number;
  QUARANTINED: number;
  UNKNOWN_PENDING_VERIFICATION: number;
  freshnessPolicyMs: number;
  classifiedAt: string;
}

interface GroupMember {
  accountId: string;
  bigoUid: string | null;
  displayName: string;
  maskedPhone: string | null;
  currentGroup: GroupKey;
  isOperational: boolean;
  authStatus: string;
  linkdStatus: string;
  fanLotteryEligibility: string;
  roomWatchEligibility: string;
  twoFactorRequirement: string;
  passwordStatus: string;
  walletPinStatus: string;
  balanceVerificationState: string;
  diamonds: number | null;
  beans: number | null;
  lastProviderVerification: string | null;
  restrictionReason: string | null;
  permittedActions: string[];
}

interface WorkerHealth {
  serviceStatus: string;
  uptimeSeconds: number;
  memoryMb: { rss: number; heapUsed: number };
  javaServiceHealthy: boolean;
  databaseConnected: boolean;
  totalAccountsInStore: number;
  circuitBreaker: { state: string; reason: string | null };
  signupBot: { isRunning: boolean; explicitlyStopped: boolean; blockedReason: string | null };
}

interface TransitionItem {
  id: string;
  accountId: string;
  bigoUid: string | null;
  fromGroup: string | null;
  toGroup: string;
  reason: string;
  triggeredBy: string;
  timestamp: string;
}

export const AccountGroupsManager: React.FC = () => {
  const [activeGroup, setActiveGroup] = useState<GroupKey>('GROUP_A_FAN_LOTTERY');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState<GroupSummary | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [workerHealth, setWorkerHealth] = useState<WorkerHealth | null>(null);
  const [history, setHistory] = useState<TransitionItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        group: activeGroup,
        page: String(page),
        limit: '50',
        ...(search.trim() ? { search: search.trim() } : {}),
      });
      const [mRes, hRes] = await Promise.all([
        fetch(`/api/account-groups/members?${params}`),
        fetch('/api/system/worker-health'),
      ]);
      if (mRes.ok) {
        const mData = await mRes.json();
        setSummary(mData.summary || null);
        setMembers(Array.isArray(mData.members) ? mData.members : []);
        setTotalPages(mData.pagination?.totalPages || 1);
      }
      if (hRes.ok) {
        const hData = await hRes.json();
        setWorkerHealth(hData);
      }
    } catch {
      // keep previous state on transient network error
    } finally {
      setLoading(false);
    }
  }, [activeGroup, page, search]);

  const loadHistory = async () => {
    try {
      const r = await fetch('/api/account-groups/history?limit=40');
      if (r.ok) {
        const d = await r.json();
        setHistory(Array.isArray(d.history) ? d.history : []);
      }
    } catch {}
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const authBadgeClass = (status: string) => {
    if (status === 'AUTHENTICATED_VERIFIED') return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    if (status === 'SECOND_AUTH_REQUIRED') return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    if (status === 'RESTORED_UNVERIFIED' || status === 'UNKNOWN') return 'bg-slate-500/15 text-slate-300 border-slate-500/30';
    return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
  };

  const handleFlagLotteryRestricted = async (accId: string, lotteryRestricted: boolean) => {
    setActionNotice(null);
    try {
      const res = await fetch('/api/account-groups/reclassify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: accId,
          lotteryRestricted,
          roomWatchVerified: lotteryRestricted ? true : undefined,
          note: lotteryRestricted ? 'Operator marked lottery-restricted (Group B Watch only)' : 'Operator cleared manual lottery restriction flag',
        }),
      });
      const data = await res.json();
      if (data.success) {
        setActionNotice({ text: `Reclassification saved for ${accId}.`, kind: 'ok' });
        await loadData();
      } else {
        setActionNotice({ text: `Reclassification failed for ${accId}: ${data.error || data.message || 'Unknown error'}`, kind: 'err' });
      }
    } catch (err: any) {
      setActionNotice({ text: `Reclassification error for ${accId}: ${err.message}`, kind: 'err' });
    }
  };

  return (
    <div className="space-y-4 p-3 sm:p-5 text-slate-100">
      {/* Header + 24/7 Worker Health Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-slate-900/80 border border-slate-800 rounded-2xl p-4">
        <div>
          <h2 className="text-lg font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-indigo-400" />
            Operational Account Groups (Group A &amp; Group B)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Evidence-based classification (24h freshness policy). Group B never participates in Fan Lottery; Quarantined &amp; Unknown remain inactive.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {workerHealth && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-slate-800 border border-slate-700 text-slate-200">
              <Activity className="w-3.5 h-3.5 text-emerald-400" />
              24/7 Engine: {workerHealth.serviceStatus} | Java: {workerHealth.javaServiceHealthy ? 'UP' : 'CHECK'} | DB: {workerHealth.databaseConnected ? 'OK' : 'OFF'} | Breaker: {workerHealth.circuitBreaker?.state}
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setShowHistory(!showHistory);
              if (!showHistory) loadHistory();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700"
          >
            <History className="w-3.5 h-3.5" />
            History
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {actionNotice && (
        <div
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-medium border ${
            actionNotice.kind === 'ok'
              ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
              : 'bg-rose-950/60 border-rose-500/40 text-rose-200'
          }`}
        >
          {actionNotice.kind === 'ok' ? <ShieldCheck className="w-3.5 h-3.5 shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
          <span>{actionNotice.text}</span>
        </div>
      )}

      {/* Group Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => { setActiveGroup('GROUP_A_FAN_LOTTERY'); setPage(1); }}
          className={`text-left p-4 rounded-2xl border transition ${
            activeGroup === 'GROUP_A_FAN_LOTTERY'
              ? 'bg-emerald-950/40 border-emerald-500/60'
              : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-emerald-300">
            <span>GROUP A — FAN LOTTERY</span>
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1">{summary?.GROUP_A_FAN_LOTTERY ?? '—'}</div>
          <div className="text-[11px] text-slate-400 mt-1">Verified Fan Lottery eligible</div>
        </button>

        <button
          type="button"
          onClick={() => { setActiveGroup('GROUP_B_WATCH_TRENDS'); setPage(1); }}
          className={`text-left p-4 rounded-2xl border transition ${
            activeGroup === 'GROUP_B_WATCH_TRENDS'
              ? 'bg-sky-950/40 border-sky-500/60'
              : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-sky-300">
            <span>GROUP B — WATCH &amp; TRENDS</span>
            <Eye className="w-4 h-4" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1">{summary?.GROUP_B_WATCH_TRENDS ?? '—'}</div>
          <div className="text-[11px] text-slate-400 mt-1">Room watch only (no lottery)</div>
        </button>

        <button
          type="button"
          onClick={() => { setActiveGroup('QUARANTINED'); setPage(1); }}
          className={`text-left p-4 rounded-2xl border transition ${
            activeGroup === 'QUARANTINED'
              ? 'bg-rose-950/40 border-rose-500/60'
              : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-rose-300">
            <span>QUARANTINED</span>
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1">{summary?.QUARANTINED ?? '—'}</div>
          <div className="text-[11px] text-slate-400 mt-1">Banned / Locked / 2FA / Expired</div>
        </button>

        <button
          type="button"
          onClick={() => { setActiveGroup('UNKNOWN_PENDING_VERIFICATION'); setPage(1); }}
          className={`text-left p-4 rounded-2xl border transition ${
            activeGroup === 'UNKNOWN_PENDING_VERIFICATION'
              ? 'bg-slate-800/80 border-slate-500/60'
              : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-bold text-slate-300">
            <span>UNKNOWN / PENDING</span>
            <HelpCircle className="w-4 h-4" />
          </div>
          <div className="text-2xl font-extrabold text-white mt-1">{summary?.UNKNOWN_PENDING_VERIFICATION ?? '—'}</div>
          <div className="text-[11px] text-slate-400 mt-1">Restored unverified / awaiting evidence</div>
        </button>
      </div>

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Filter by Account ID, BIGO UID, or restriction reason..."
          className="w-full sm:max-w-md px-3 py-2 rounded-xl bg-slate-900 border border-slate-800 text-xs text-white placeholder-slate-500"
        />
        <div className="text-xs text-slate-400">
          Total inventory: <strong className="text-white">{summary?.total ?? 0}</strong> accounts | Page {page} of {totalPages}
        </div>
      </div>

      {/* Responsive Table */}
      <div className="overflow-x-auto bg-slate-900/80 border border-slate-800 rounded-2xl">
        <table className="w-full text-left text-xs border-collapse min-w-[1050px]">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] text-slate-400 uppercase">
              <th className="py-3 px-3">Account / BIGO UID</th>
              <th className="py-3 px-3">Group</th>
              <th className="py-3 px-3">Auth Status</th>
              <th className="py-3 px-3">Fan Lottery</th>
              <th className="py-3 px-3">Room Watch</th>
              <th className="py-3 px-3">2FA</th>
              <th className="py-3 px-3">Password / Wallet PIN</th>
              <th className="py-3 px-3">Balance State</th>
              <th className="py-3 px-3">Last Verified</th>
              <th className="py-3 px-3">Restriction / Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {members.length === 0 ? (
              <tr>
                <td colSpan={10} className="py-8 text-center text-slate-500">
                  No accounts currently classified in {activeGroup}.
                </td>
              </tr>
            ) : members.map((m) => (
              <tr key={m.accountId} className="hover:bg-slate-800/40">
                <td className="py-2.5 px-3">
                  <div className="font-mono font-semibold text-white">{m.bigoUid || 'Unverified'}</div>
                  <div className="text-[10px] text-slate-400">{m.accountId} {m.maskedPhone ? `• ${m.maskedPhone}` : ''}</div>
                </td>
                <td className="py-2.5 px-3 font-semibold text-[11px]">{m.currentGroup}</td>
                <td className="py-2.5 px-3">
                  <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${authBadgeClass(m.authStatus)}`}>
                    {m.authStatus}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-[11px]">{m.fanLotteryEligibility}</td>
                <td className="py-2.5 px-3 text-[11px]">{m.roomWatchEligibility}</td>
                <td className="py-2.5 px-3 text-[11px]">{m.twoFactorRequirement}</td>
                <td className="py-2.5 px-3">
                  <div className="text-[10px] text-slate-300">{m.passwordStatus}</div>
                  <div className="text-[10px] text-slate-500">{m.walletPinStatus}</div>
                </td>
                <td className="py-2.5 px-3">
                  <div className="text-[11px] text-white">{m.diamonds !== null ? `${m.diamonds} 💎` : 'UNKNOWN'} / {m.beans !== null ? `${m.beans} 🫘` : '—'}</div>
                  <div className="text-[10px] text-slate-400">{m.balanceVerificationState}</div>
                </td>
                <td className="py-2.5 px-3 text-[10px] text-slate-400">
                  {m.lastProviderVerification ? new Date(m.lastProviderVerification).toLocaleString() : 'Never / Stale'}
                </td>
                <td className="py-2.5 px-3 space-y-1">
                  {m.restrictionReason && <div className="text-[10px] text-amber-300 max-w-xs">{m.restrictionReason}</div>}
                  <div className="flex flex-wrap gap-1">
                    {m.currentGroup === 'GROUP_A_FAN_LOTTERY' && (
                      <button
                        type="button"
                        onClick={() => handleFlagLotteryRestricted(m.accountId, true)}
                        className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/30 text-[10px]"
                      >
                        Move to Group B (Watch Only)
                      </button>
                    )}
                    {m.currentGroup === 'QUARANTINED' && (
                      <a
                        href="https://activity.bigo.tv/live/security/find-password"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 text-[10px]"
                      >
                        Official Recovery <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-3 py-1 rounded-lg bg-slate-800 disabled:opacity-40"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="px-3 py-1 rounded-lg bg-slate-800 disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}

      {/* Durable Group Transition History */}
      {showHistory && (
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 space-y-2">
          <div className="text-xs font-bold text-indigo-300">Durable Group Transition History (Latest 40)</div>
          <div className="max-h-60 overflow-y-auto space-y-1 text-[11px]">
            {history.length === 0 ? (
              <div className="text-slate-500">No transitions recorded yet.</div>
            ) : history.map((h) => (
              <div key={h.id} className="flex flex-wrap justify-between gap-2 py-1 border-b border-slate-800/60">
                <span className="font-mono text-white">{h.accountId} ({h.bigoUid || 'no-uid'})</span>
                <span className="text-slate-300">{h.fromGroup || 'INIT'} → <strong>{h.toGroup}</strong></span>
                <span className="text-slate-400">{h.reason}</span>
                <span className="text-slate-500">{new Date(h.timestamp).toLocaleString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default AccountGroupsManager;
