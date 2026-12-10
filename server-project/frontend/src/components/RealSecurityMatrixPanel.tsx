import React, { useEffect, useState, useCallback } from 'react';
import { ShieldCheck, ShieldAlert, RefreshCw, Coins, Lock, Key, Smartphone, CheckCircle2, AlertTriangle } from 'lucide-react';

interface MatrixRecord {
  accountId: string;
  bigoUid: string | null;
  isNewAccount: boolean;
  onboardingStep: number;
  blacklisted: boolean;
  diamonds: number;
  beans: number;
  highValuePriority: boolean;
  passwordStatus: string;
  twoFactorStatus: string;
  walletPinStatus: string;
  recoveryStatus: string;
  queueState: string;
  securityVerified: boolean;
  lastProviderVerifiedAtUtc: string | null;
  lastError: string | null;
  nextAction: string;
}

interface SecurityOverview {
  generatedAtUtc: string;
  totalAccounts: number;
  newAccountsAwaitingSetup: number;
  existingAccountsRequiringUpdates: number;
  highValueAccountsCount: number;
  blacklistedExcludedCount: number;
  officialAppActionRequiredCount: number;
  securityVerifiedCount: number;
  matrixCounts: {
    password: Record<string, number>;
    twoFactor: Record<string, number>;
    walletPin: Record<string, number>;
    recovery: Record<string, number>;
  };
  prioritizedQueue: MatrixRecord[];
  providerConfirmedHistory: Array<{
    accountId: string;
    bigoUid: string | null;
    operation: string;
    providerResponse: string | null;
    resCode: number | null;
    timestampUtc: string;
    finalState: string;
  }>;
}

const badgeClass = (status: string) => {
  if (status === 'PROVIDER_CONFIRMED' || status === 'VERIFIED_OWNER_CONTROLLED') {
    return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
  }
  if (status === 'NOT_SET_CONFIRMED' || status === 'SECOND_AUTH_REQUIRED' || status === 'SETUP_REQUIRED') {
    return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
  }
  if (status === 'OFFICIAL_APP_ACTION_REQUIRED' || status === 'ENROLLMENT_REQUIRED' || status === 'OWNER_VERIFICATION_REQUIRED') {
    return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
  }
  return 'bg-slate-800 text-slate-300 border-slate-700';
};

export const RealSecurityMatrixPanel: React.FC = () => {
  const [overview, setOverview] = useState<SecurityOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Release 8B: authenticated by the HttpOnly admin_token cookie (no token in localStorage).
      const res = await fetch('/api/security-center/overview?limit=60', {
        credentials: 'include',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setOverview(data.overview || null);
    } catch (e: any) {
      setError(e?.message || 'Unable to load Real Security Center overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleVerifyLive = async (accountId: string) => {
    setVerifyingId(accountId);
    setError(null);
    try {
      const res = await fetch(`/api/security-center/account/${encodeURIComponent(accountId)}/verify-live`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
      });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        throw new Error(j?.message || `HTTP ${res.status}`);
      }
      await loadOverview();
    } catch (e: any) {
      setError(e?.message || 'Live BIGO verification failed');
    } finally {
      setVerifyingId(null);
    }
  };

  return (
    <div className="ds-card p-5 space-y-5 border border-slate-800/80">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-400" />
          <div>
            <h3 className="text-base font-bold text-ink">Real BIGO Account Security Matrix &amp; Durable Upgrade Queue</h3>
            <p className="text-xs text-slate-400">
              Genuine BIGO server evidence only (PCheckIsSetPayPassword URI 261121 &amp; PCS_AppGetUserInfoRes URI 595741). Zero fabricated completion percentages.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Matrix
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {overview && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Audited Accounts</div>
              <div className="text-lg font-bold text-ink mt-0.5">{overview.totalAccounts}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">New Awaiting Setup</div>
              <div className="text-lg font-bold text-amber-400 mt-0.5">{overview.newAccountsAwaitingSetup}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">High-Value Priority</div>
              <div className="text-lg font-bold text-indigo-400 mt-0.5">{overview.highValueAccountsCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Official App Action</div>
              <div className="text-lg font-bold text-sky-400 mt-0.5">{overview.officialAppActionRequiredCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">Blacklisted Excluded</div>
              <div className="text-lg font-bold text-rose-400 mt-0.5">{overview.blacklistedExcludedCount}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-slate-400">BIGO Security Verified</div>
              <div className="text-lg font-bold text-emerald-400 mt-0.5">{overview.securityVerifiedCount}</div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-2.5">Account / UID</th>
                  <th className="p-2.5">Value</th>
                  <th className="p-2.5"><Key className="w-3 h-3 inline mr-1" />Password</th>
                  <th className="p-2.5"><Smartphone className="w-3 h-3 inline mr-1" />2FA</th>
                  <th className="p-2.5"><Lock className="w-3 h-3 inline mr-1" />Wallet PIN</th>
                  <th className="p-2.5">Recovery</th>
                  <th className="p-2.5">Next Action / Error</th>
                  <th className="p-2.5 text-right">BIGO Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {overview.prioritizedQueue.slice(0, 25).map((r) => (
                  <tr key={r.accountId} className="hover:bg-slate-900/40">
                    <td className="p-2.5 font-mono">
                      <div className="text-ink font-semibold">{r.accountId}</div>
                      <div className="text-[11px] text-slate-400">UID: {r.bigoUid || '—'}</div>
                    </td>
                    <td className="p-2.5">
                      {r.highValuePriority ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-300 border border-indigo-500/30 font-semibold">
                          <Coins className="w-3 h-3" /> {r.diamonds}💎 / {r.beans}🫘
                        </span>
                      ) : (
                        <span className="text-slate-500">0</span>
                      )}
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${badgeClass(r.passwordStatus)}`}>
                        {r.passwordStatus}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${badgeClass(r.twoFactorStatus)}`}>
                        {r.twoFactorStatus}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${badgeClass(r.walletPinStatus)}`}>
                        {r.walletPinStatus}
                      </span>
                    </td>
                    <td className="p-2.5">
                      <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${badgeClass(r.recoveryStatus)}`}>
                        {r.recoveryStatus}
                      </span>
                    </td>
                    <td className="p-2.5 max-w-xs">
                      <div className="text-slate-300 leading-snug">{r.nextAction}</div>
                      {r.lastError && <div className="text-[11px] text-rose-400 mt-0.5">{r.lastError}</div>}
                    </td>
                    <td className="p-2.5 text-right">
                      {r.blacklisted ? (
                        <span className="text-[11px] text-rose-400 font-semibold">BLACKLISTED</span>
                      ) : (
                        <button
                          type="button"
                          disabled={verifyingId === r.accountId}
                          onClick={() => handleVerifyLive(r.accountId)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[11px] font-semibold cursor-pointer"
                        >
                          {verifyingId === r.accountId ? 'Checking...' : 'Verify with BIGO'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {overview.providerConfirmedHistory.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Provider-Confirmed Verification History ({overview.providerConfirmedHistory.length})
              </div>
              <div className="max-h-40 overflow-y-auto space-y-1.5 text-[11px] font-mono">
                {overview.providerConfirmedHistory.slice(0, 10).map((h, i) => (
                  <div key={i} className="p-2 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                    [{h.timestampUtc}] {h.accountId} (UID {h.bigoUid || '—'}) • {h.operation} → <strong className="text-emerald-300">{h.finalState}</strong> ({h.providerResponse})
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
