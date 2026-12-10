import React, { useCallback, useEffect, useState } from 'react';

/**
 * Release 7: Account Security Dashboard.
 *
 * Read-only per-account truth (GET /api/credential-truth, paginated) plus ONE owner-initiated recovery action for ONE
 * account at a time, behind a typed account-id confirmation. There is deliberately no bulk selection and no "recover
 * all" action. A RESTORED_UNVERIFIED session is never shown as connected. Nothing here displays a password, OTP,
 * PIN, token or unmasked phone number; the OTP field is masked and cleared after each submission.
 */

type Notify = (msg: string, type: 'info' | 'success' | 'warning' | 'error') => void;

interface TruthRow {
  accountId: string;
  displayName: string | null;
  bigoId: string | null;
  maskedPhone: string | null;
  blacklisted: boolean;
  localCredential: { state: string; hasLocalPassword: boolean; knownGoodFingerprintStored: boolean };
  password: { state: string; changeState: string; changeConfirmed: boolean; changeEvidence: { at: string | null; resCode: number | null; responseUri: number | null } | null };
  lastProviderVerification: { at: string | null; resCode: number | null; kind: string | null } | null;
  lastError: { resCode: number | null; at: string | null; kind: string | null } | null;
  twoFactor: { state: string; providerEvidence: boolean };
  walletPin: { state: string; providerEvidence: boolean; localCode: string };
  latch401: { latched: boolean; since: string | null; source: string };
  session: { state: string; connected: boolean; evidence: string };
  recovery: { state: string; lastResCode: number | null; cooldownUntil: string | null; updatedAt: string | null };
  ownerActionRequired: string[];
}

interface TruthPage {
  success: boolean;
  page: number;
  limit: number;
  total: number;
  pages: number;
  counts: Record<string, number>;
  javaLatchAvailable: boolean;
  latchFailClosedAll: boolean;
  rows: TruthRow[];
}

const PAGE_SIZE = 25;

function fmt(ts: string | null | undefined): string {
  if (!ts) return '-';
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString();
}

function stateClass(state: string): string {
  if (['PROVIDER_CONFIRMED', 'PROVIDER_CHANGE_CONFIRMED', 'CREDENTIAL_VERIFIED', 'CONNECTED_VERIFIED', 'LOGIN_COMPLETED'].includes(state)) return 'text-emerald-400';
  if (['FAILED', 'PROVIDER_CHANGE_REJECTED', 'CREDENTIAL_REJECTED', 'PROVIDER_REJECTED', 'REQUEST_FAILED'].includes(state)) return 'text-red-400';
  if (['UNKNOWN', 'RESTORED_UNVERIFIED', 'DISCONNECTED', 'IDLE', 'NO_LOCAL_CREDENTIAL'].includes(state)) return 'text-slate-400';
  return 'text-amber-400';
}

async function fetchCsrf(): Promise<string> {
  const r = await fetch('/api/security-center/csrf-token', { credentials: 'include' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.csrfToken) throw new Error('Could not obtain a CSRF token (admin session required).');
  return String(d.csrfToken);
}

const RecoveryDrawer: React.FC<{ row: TruthRow; onClose: () => void; onDone: () => void; notify?: Notify }> = ({ row, onClose, onDone, notify }) => {
  const [confirmId, setConfirmId] = useState('');
  const [state, setState] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [otp, setOtp] = useState('');
  const [attest, setAttest] = useState(false);
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const confirmed = confirmId.trim() === row.accountId;

  const loadState = useCallback(async () => {
    const r = await fetch(`/api/owner-recovery/${encodeURIComponent(row.accountId)}/state`, { credentials: 'include' });
    const d = await r.json().catch(() => null);
    if (r.ok && d) setState(d);
  }, [row.accountId]);

  useEffect(() => { loadState(); }, [loadState]);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const post = async (path: string, body: Record<string, unknown>) => {
    setBusy(true);
    setMessage(null);
    try {
      const csrf = await fetchCsrf();
      const r = await fetch(`/api/owner-recovery/${encodeURIComponent(row.accountId)}/${path}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify({ ...body, confirmAccountId: confirmId.trim(), ownerConfirmed: true }),
      });
      const d = await r.json().catch(() => ({}));
      setMessage(String(d.message || d.error || (r.ok ? 'Done.' : 'Refused.')));
      notify?.(String(d.message || d.error || ''), d.ok ? 'success' : 'warning');
      await loadState();
      onDone();
    } catch (e: any) {
      setMessage(e?.message || 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const cooldownUntil = state?.requestAllowedAt || state?.cooldownUntil || null;
  const cooldownLeft = cooldownUntil ? Math.max(0, Math.ceil((new Date(cooldownUntil).getTime() - now) / 1000)) : 0;
  const canRequest = confirmed && !busy && !row.blacklisted && (state ? state.canRequestOtp !== false : true) && cooldownLeft === 0;
  const canSubmit = confirmed && !busy && attest && /^\d{4,8}$/.test(otp) && Boolean(state?.canSubmitOtp);

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex justify-end" role="dialog" aria-modal="true">
      <div className="w-full max-w-md h-full overflow-y-auto bg-[#10182A] border-l border-[#24324A] p-5 space-y-4 text-xs">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-white">Owner recovery: one account</h4>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">Close</button>
        </div>
        <div className="font-mono text-slate-300 space-y-1">
          <div>Account: {row.accountId}</div>
          <div>Phone: {row.maskedPhone || '-'}</div>
          <div>Recovery state: <span className={stateClass(state?.state || row.recovery.state)}>{state?.state || row.recovery.state}</span></div>
          {cooldownLeft > 0 && <div className="text-amber-400">Next request possible in {cooldownLeft}s</div>}
        </div>
        {row.blacklisted && (
          <div className="p-2 rounded bg-red-900/30 text-red-300">Provider-restricted account: recovery is OFFICIAL_APP_REQUIRED (appeal in the official BIGO LIVE app).</div>
        )}
        <label className="block space-y-1">
          <span className="text-slate-300">Type the account id to confirm this action applies to this account only</span>
          <input value={confirmId} onChange={(e) => setConfirmId(e.target.value)} autoComplete="off"
            className="w-full px-2 py-1 rounded bg-[#0B1220] border border-[#24324A] text-white font-mono" />
        </label>

        <div className="p-3 rounded border border-[#24324A] space-y-2">
          <div className="font-semibold text-white">1. Request ONE SMS code (PGetPINCode)</div>
          <div className="text-slate-400">BIGO only confirms that it accepted the request, not that the SMS was delivered. No automatic retry.</div>
          <button type="button" disabled={!canRequest} onClick={() => post('request-otp', {})}
            className="px-3 py-1 rounded bg-indigo-600 disabled:opacity-40 text-white">Request code</button>
        </div>

        <div className="p-3 rounded border border-[#24324A] space-y-2">
          <div className="font-semibold text-white">2. Type the code you received</div>
          <input type="password" inputMode="numeric" autoComplete="one-time-code" value={otp} maxLength={8}
            onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
            className="w-full px-2 py-1 rounded bg-[#0B1220] border border-[#24324A] text-white font-mono" />
          <label className="flex items-center gap-2 text-slate-300">
            <input type="checkbox" checked={attest} onChange={(e) => setAttest(e.target.checked)} />
            I received this code on the account phone
          </label>
          <button type="button" disabled={!canSubmit}
            onClick={async () => { const code = otp; setOtp(''); setAttest(false); await post('submit-otp', { otp: code, ownerAttestsReceipt: true }); }}
            className="px-3 py-1 rounded bg-indigo-600 disabled:opacity-40 text-white">Submit code (single use)</button>
        </div>

        <div className="p-3 rounded border border-[#24324A] space-y-2">
          <div className="font-semibold text-white">3. Optional: verify the password you know</div>
          <div className="text-slate-400">One login with BIGO. Saved only if BIGO answers 200; a 401 keeps the previous credential. Unknown password: reset it in the official BIGO LIVE app.</div>
          <input type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)}
            className="w-full px-2 py-1 rounded bg-[#0B1220] border border-[#24324A] text-white" />
          <button type="button" disabled={!confirmed || busy || password.length < 6}
            onClick={async () => { const p = password; setPassword(''); await post('verify-password', { password: p }); }}
            className="px-3 py-1 rounded bg-indigo-600 disabled:opacity-40 text-white">Verify with BIGO</button>
        </div>

        {message && <div className="p-2 rounded bg-[#172235] text-slate-200">{message}</div>}
        <div className="text-slate-500">2FA enrolment, Wallet PIN set/change, unban and handoff (526) are OFFICIAL_APP_REQUIRED.</div>
      </div>
    </div>
  );
};

export const SecurityDashboard: React.FC<{ onNotification?: Notify }> = ({ onNotification }) => {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<'ALL' | 'OWNER_ACTION' | 'LATCHED'>('ALL');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<TruthPage | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoverRow, setRecoverRow] = useState<TruthRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const q = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), filter, search });
      const r = await fetch(`/api/credential-truth?${q.toString()}`, { credentials: 'include', cache: 'no-store' });
      const d = await r.json().catch(() => null);
      if (!r.ok || !d?.success) throw new Error(d?.message || 'Security dashboard unavailable.');
      setData(d);
    } catch (e: any) {
      setError(e?.message || 'Security dashboard unavailable.');
    } finally {
      setLoading(false);
    }
  }, [page, filter, search]);

  useEffect(() => { load(); }, [load]);

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-base font-bold text-white mr-auto">Account Security Dashboard</h3>
        <input placeholder="Search id / UID / name" value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }}
          className="px-2 py-1 rounded bg-[#0B1220] border border-[#24324A] text-white" />
        <select value={filter} onChange={(e) => { setPage(1); setFilter(e.target.value as any); }}
          className="px-2 py-1 rounded bg-[#0B1220] border border-[#24324A] text-white">
          <option value="ALL">All accounts</option>
          <option value="OWNER_ACTION">Owner action required</option>
          <option value="LATCHED">401 latch</option>
        </select>
        <button type="button" onClick={load} className="px-3 py-1 rounded bg-[#172235] border border-[#24324A] text-white">Refresh</button>
      </div>

      {data && (
        <div className="grid grid-cols-2 md:grid-cols-6 gap-2 font-mono">
          {Object.entries(data.counts).map(([k, v]) => (
            <div key={k} className="p-2 rounded bg-[#172235] border border-[#24324A]">
              <div className="text-slate-400">{k}</div>
              <div className="text-white text-sm font-bold">{v}</div>
            </div>
          ))}
        </div>
      )}
      {data && !data.javaLatchAvailable && <div className="text-amber-400">Java latch view unavailable: latch column shows the Node mirror.</div>}
      {data && data.latchFailClosedAll && <div className="text-red-400">Latch state unreadable in Java: all automated logins are blocked (fail closed).</div>}
      {error && <div className="text-red-400">{error}</div>}
      {loading && <div className="text-slate-400">Loading...</div>}

      <div className="overflow-x-auto">
        <table className="min-w-full font-mono">
          <thead className="text-slate-400 text-left">
            <tr>
              <th className="p-2">Account</th>
              <th className="p-2">Local credential</th>
              <th className="p-2">Password</th>
              <th className="p-2">Last provider verification</th>
              <th className="p-2">Last error</th>
              <th className="p-2">2FA</th>
              <th className="p-2">Wallet PIN</th>
              <th className="p-2">Session</th>
              <th className="p-2">Owner action</th>
              <th className="p-2"></th>
            </tr>
          </thead>
          <tbody>
            {(data?.rows || []).map((r) => (
              <tr key={r.accountId} className="border-t border-[#24324A] align-top">
                <td className="p-2 text-white">
                  <div>{r.accountId}</div>
                  <div className="text-slate-400">{r.displayName || '-'} {r.bigoId ? `UID ${r.bigoId}` : ''}</div>
                  <div className="text-slate-500">{r.maskedPhone || ''}</div>
                </td>
                <td className={`p-2 ${stateClass(r.localCredential.state)}`}>{r.localCredential.state}</td>
                <td className="p-2">
                  <div className={stateClass(r.password.state)}>{r.password.state}</div>
                  {r.password.changeEvidence && (
                    <div className="text-slate-500">change {fmt(r.password.changeEvidence.at)} res {r.password.changeEvidence.resCode ?? '-'}</div>
                  )}
                </td>
                <td className="p-2 text-slate-300">
                  {r.lastProviderVerification ? `${fmt(r.lastProviderVerification.at)} (${r.lastProviderVerification.resCode})` : 'never'}
                </td>
                <td className="p-2 text-slate-300">{r.lastError ? `${r.lastError.resCode} ${fmt(r.lastError.at)}` : '-'}</td>
                <td className={`p-2 ${stateClass(r.twoFactor.state)}`}>{r.twoFactor.state}</td>
                <td className={`p-2 ${stateClass(r.walletPin.state)}`}>
                  <div>{r.walletPin.state}</div>
                  {r.walletPin.localCode !== 'NONE' && <div className="text-slate-500">local note: {r.walletPin.localCode} (not a PIN)</div>}
                </td>
                <td className="p-2">
                  <div className={r.session.connected ? 'text-emerald-400' : stateClass(r.session.state)}>
                    {r.session.connected ? 'CONNECTED (verified)' : `${r.session.state} (not connected)`}
                  </div>
                </td>
                <td className="p-2 text-amber-300">
                  {r.latch401.latched && <div className="text-red-400">401 latch since {fmt(r.latch401.since)}</div>}
                  {r.ownerActionRequired.map((a) => <div key={a}>{a}</div>)}
                </td>
                <td className="p-2">
                  <button type="button" onClick={() => setRecoverRow(r)}
                    className="px-2 py-1 rounded bg-indigo-700 text-white">Recover...</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {data && (
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="px-2 py-1 rounded bg-[#172235] disabled:opacity-40 text-white">Prev</button>
          <span className="text-slate-300">Page {data.page} / {data.pages} ({data.total} accounts)</span>
          <button type="button" disabled={page >= data.pages} onClick={() => setPage(page + 1)} className="px-2 py-1 rounded bg-[#172235] disabled:opacity-40 text-white">Next</button>
        </div>
      )}

      {recoverRow && (
        <RecoveryDrawer row={recoverRow} notify={onNotification} onClose={() => setRecoverRow(null)} onDone={load} />
      )}
    </div>
  );
};

export default SecurityDashboard;
