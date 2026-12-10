import React, { useMemo, useState } from 'react';
import {
  Ban,
  ShieldAlert,
  RefreshCw,
  Coins,
  Search,
  Database,
  AlertTriangle,
  Info,
  KeyRound,
  LogIn,
  Sparkles,
  Lock,
  Clock,
  Trash2
} from 'lucide-react';
import { BigoAccount } from '../types';

export interface BlacklistAccountsSectionProps {
  accounts: BigoAccount[];
  onReauthenticateAccount?: (account: BigoAccount) => void;
}

type BlacklistFilter =
  | 'ALL'
  | 'KICKED'
  | 'UNVERIFIED'
  | 'BANNED'
  | 'PENDING_DELETION'
  | 'HAS_DIAMONDS';

export function isAccountBlacklisted(acc: {
  quarantineState?: string | null;
  effectiveAccountStatus?: string | null;
  authenticationSessionStatus?: string | null;
  sessionStatus?: string | null;
  state?: string | null;
}): boolean {
  const q = String(acc.quarantineState || '').toUpperCase().trim();
  const eff = String(acc.effectiveAccountStatus || '').toUpperCase().trim();
  const authSt = String(acc.authenticationSessionStatus || '').toUpperCase().trim();
  return (
    q === 'BANNED' ||
    q === 'KICKED' ||
    eff === 'PROVIDER_RESTRICTED' ||
    eff === 'REAUTH_REQUIRED' ||
    authSt === 'PROVIDER_RESTRICTED' ||
    authSt === 'REAUTH_REQUIRED'
  );
}

export function isAccountFreshlyVerified(acc: {
  quarantineState?: string | null;
  effectiveAccountStatus?: string | null;
  authenticationSessionStatus?: string | null;
  sessionVerificationState?: string | null;
  sessionStatus?: string | null;
  state?: string | null;
}): boolean {
  if (isAccountBlacklisted(acc)) return false;
  return String(acc.sessionVerificationState || '').toUpperCase().trim() === 'VERIFIED';
}

export function classifyProblemCategory(acc: BigoAccount): 'BANNED' | 'KICKED' | 'UNVERIFIED' {
  const q = String(acc.quarantineState || '').toUpperCase().trim();
  const eff = String(acc.effectiveAccountStatus || '').toUpperCase().trim();
  const authSt = String(acc.authenticationSessionStatus || '').toUpperCase().trim();
  if (q === 'BANNED' || eff === 'PROVIDER_RESTRICTED' || authSt === 'PROVIDER_RESTRICTED') {
    return 'BANNED';
  }
  if (q === 'KICKED' || eff === 'REAUTH_REQUIRED' || authSt === 'REAUTH_REQUIRED') {
    return 'KICKED';
  }
  return 'UNVERIFIED';
}

export function isPendingDeletionCandidate(acc: BigoAccount): boolean {
  if (classifyProblemCategory(acc) !== 'BANNED') return false;
  const dZero = typeof acc.diamonds === 'number' && acc.diamonds === 0;
  const bZero = typeof acc.beans === 'number' && acc.beans === 0;
  const studioZero = acc.publicStudioBeans === undefined || acc.publicStudioBeans === null || acc.publicStudioBeans === 0;
  return dZero && bZero && studioZero;
}

function maskPhoneNumber(raw?: string | null): string {
  if (!raw) return '—';
  const trimmed = String(raw).trim();
  if (!trimmed) return '—';
  if (trimmed.includes('*')) return trimmed;
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 7) return trimmed;
  const hasPlus = trimmed.startsWith('+');
  const prefixLen = Math.min(3, Math.max(2, digits.length - 6));
  const suffixLen = Math.min(4, Math.max(2, digits.length - prefixLen - 3));
  return `${hasPlus ? '+' : ''}${digits.slice(0, prefixLen)} ****${digits.slice(-suffixLen)}`;
}

const PAGE_SIZE = 50;

export const BlacklistAccountsSection: React.FC<BlacklistAccountsSectionProps> = ({
  accounts,
  onReauthenticateAccount
}) => {
  const [filter, setFilter] = useState<BlacklistFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);

  const priorityKickedWithDiamonds = useMemo(() => {
    return accounts
      .filter(acc => classifyProblemCategory(acc) === 'KICKED' && typeof acc.diamonds === 'number' && acc.diamonds > 0)
      .sort((a, b) => (Number(b.diamonds) || 0) - (Number(a.diamonds) || 0));
  }, [accounts]);

  const priorityTotalDiamonds = useMemo(
    () => priorityKickedWithDiamonds.reduce((sum, acc) => sum + (Number(acc.diamonds) || 0), 0),
    [priorityKickedWithDiamonds]
  );

  const stats = useMemo(() => {
    let bannedCount = 0;
    let bannedDiamonds = 0;
    let kickedCount = 0;
    let kickedDiamonds = 0;
    let unverifiedCount = 0;
    let pendingDeletionCount = 0;
    let withDiamondsCount = 0;
    let totalDiamonds = 0;

    for (const acc of accounts) {
      const d = typeof acc.diamonds === 'number' && Number.isFinite(acc.diamonds) ? acc.diamonds : 0;
      if (d > 0) {
        withDiamondsCount += 1;
        totalDiamonds += d;
      }
      const kind = classifyProblemCategory(acc);
      if (kind === 'BANNED') {
        bannedCount += 1;
        bannedDiamonds += d;
        if (isPendingDeletionCandidate(acc)) pendingDeletionCount += 1;
      } else if (kind === 'KICKED') {
        kickedCount += 1;
        kickedDiamonds += d;
      } else {
        unverifiedCount += 1;
      }
    }

    return {
      total: accounts.length,
      bannedCount,
      bannedDiamonds,
      kickedCount,
      kickedDiamonds,
      unverifiedCount,
      pendingDeletionCount,
      withDiamondsCount,
      totalDiamonds
    };
  }, [accounts]);

  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return accounts.filter(acc => {
      const kind = classifyProblemCategory(acc);
      if (filter === 'BANNED' && kind !== 'BANNED') return false;
      if (filter === 'KICKED' && kind !== 'KICKED') return false;
      if (filter === 'UNVERIFIED' && kind !== 'UNVERIFIED') return false;
      if (filter === 'PENDING_DELETION' && !isPendingDeletionCandidate(acc)) return false;
      if (filter === 'HAS_DIAMONDS' && !(typeof acc.diamonds === 'number' && acc.diamonds > 0)) return false;

      if (!q) return true;
      const id = String(acc.id || '').toLowerCase();
      const uid = String(acc.serverVerifiedBigoId || acc.bigoId || acc.uid || '').toLowerCase();
      const name = String(acc.serverVerifiedNickname || acc.displayName || '').toLowerCase();
      const reason = String(acc.quarantineReason || acc.lastFailureReason || acc.lastError || '').toLowerCase();
      return id.includes(q) || uid.includes(q) || name.includes(q) || reason.includes(q);
    });
  }, [accounts, filter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const paginatedAccounts = useMemo(
    () => filteredAccounts.slice(startIdx, startIdx + PAGE_SIZE),
    [filteredAccounts, startIdx]
  );

  return (
    <div className="space-y-6">
      {/* Header & Non-Destructive Preservation Banner */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 shrink-0">
              <Ban className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-ink flex items-center gap-2 flex-wrap">
                <span>Blacklist, Recovery &amp; Session Unverified Center</span>
                <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-rose-500/15 text-rose-600 border border-rose-500/30">
                  {stats.total.toLocaleString()} Isolated
                </span>
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Strict separation from Live Verified active accounts: quarantined (`BANNED`/`KICKED`) and `Session Unverified` records are isolated here so zero unverified accounts are shown as `ACTIVE_VERIFIED`.
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-xs font-mono text-indigo-700 shrink-0">
            <Database className="w-3.5 h-3.5" />
            <span>Non-Destructive Archive</span>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
          <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong>Records are preserved non-destructively</strong> (never deleted from MariaDB or the credential vault by this UI).
            UIDs, audit trails, and last-known Diamond balances are retained so <strong>KICKED</strong> accounts can be legitimately re-authenticated individually, <strong>Session Unverified</strong> accounts can be freshly checked, and <strong>BANNED</strong> accounts remain documented for official BIGO Support appeals.
          </div>
        </div>

        {/* 4 Summary Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>All Problem &amp; Unverified</span>
              <ShieldAlert className="w-4 h-4 text-rose-400" />
            </div>
            <div className="text-2xl font-black text-ink font-mono">
              {stats.total.toLocaleString()}
            </div>
            <div className="text-[11px] text-slate-400">
              {stats.unverifiedCount} session unverified · {stats.pendingDeletionCount} deletion preview
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900 border border-rose-500/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>BANNED (PROVIDER_RESTRICTED)</span>
              <Ban className="w-4 h-4 text-rose-500" />
            </div>
            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-2xl font-black text-rose-500">{stats.bannedCount.toLocaleString()}</span>
              <span className="text-xs font-bold text-sky-400">💎 {stats.bannedDiamonds.toLocaleString()}</span>
            </div>
            <div className="text-[10px] text-slate-400">
              Locked — official BIGO Support appeal only
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900 border border-amber-500/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>KICKED (REAUTH_REQUIRED)</span>
              <KeyRound className="w-4 h-4 text-amber-500" />
            </div>
            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-2xl font-black text-amber-500">{stats.kickedCount.toLocaleString()}</span>
              <span className="text-xs font-bold text-sky-400">💎 {stats.kickedDiamonds.toLocaleString()}</span>
            </div>
            <div className="text-[10px] text-slate-400">
              Recoverable after legitimate re-authentication
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-900 border border-sky-500/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Accounts With Diamonds</span>
              <Coins className="w-4 h-4 text-sky-500" />
            </div>
            <div className="flex items-baseline gap-2 font-mono">
              <span className="text-2xl font-black text-sky-500">{stats.withDiamondsCount.toLocaleString()}</span>
              <span className="text-xs font-bold text-emerald-500">💎 {stats.totalDiamonds.toLocaleString()}</span>
            </div>
            <div className="text-[10px] text-slate-400">
              Retained balances across isolated accounts
            </div>
          </div>
        </div>
      </div>

      {/* Priority Recovery Callout: KICKED Accounts With Recorded Diamonds */}
      {priorityKickedWithDiamonds.length > 0 && (
        <div className="glass-panel rounded-2xl p-5 border-2 border-amber-400/60 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-600 shrink-0">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-ink flex items-center gap-2 flex-wrap">
                  <span>Priority Recovery — KICKED Accounts With Recorded Diamonds</span>
                  <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 border border-amber-500/40">
                    {priorityKickedWithDiamonds.length} {priorityKickedWithDiamonds.length === 1 ? 'Account' : 'Accounts'} · 💎 {priorityTotalDiamonds.toLocaleString()} Last Recorded
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Sorted by descending last-recorded Diamonds. Fresh balances remain <strong>UNVERIFIED — Reauth Required</strong> until individual official BIGO login succeeds.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {priorityKickedWithDiamonds.map(acc => {
              const uid = acc.serverVerifiedBigoId || acc.bigoId || acc.uid || '—';
              const name = acc.serverVerifiedNickname || acc.displayName || acc.id;
              const maskedPhone = maskPhoneNumber(acc.phoneNumberMasked || acc.userSuppliedPhone);
              return (
                <div
                  key={acc.id}
                  className="p-4 rounded-xl bg-slate-900 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm text-ink truncate">{name}</span>
                      <span className="text-xs font-mono text-indigo-600">@{uid}</span>
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 flex items-center gap-3 flex-wrap">
                      <span dir="ltr">{maskedPhone}</span>
                      <span className="text-sky-600 font-bold">
                        Last Recorded: 💎 {(acc.diamonds as number).toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono font-bold bg-amber-500/15 text-amber-700 border border-amber-500/30">
                        <AlertTriangle className="w-3 h-3" />
                        Freshly Verified: UNVERIFIED — Reauth Required
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onReauthenticateAccount?.(acc)}
                    className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition shadow-sm shrink-0"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Re-Auth (Official Login)</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter Pills, Search & Paginated Table */}
      <div className="glass-panel rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'ALL' as const, label: `All Problem & Unverified (${stats.total})` },
              { id: 'KICKED' as const, label: `Recovery / KICKED (REAUTH_REQUIRED) (${stats.kickedCount})` },
              { id: 'UNVERIFIED' as const, label: `Session Unverified (${stats.unverifiedCount})` },
              { id: 'BANNED' as const, label: `Blacklist / BANNED (PROVIDER_RESTRICTED) (${stats.bannedCount})` },
              { id: 'PENDING_DELETION' as const, label: `Pending Deletion Candidates (${stats.pendingDeletionCount})` },
              { id: 'HAS_DIAMONDS' as const, label: `Has Diamonds > 0 (${stats.withDiamondsCount})` }
            ].map(pill => (
              <button
                key={pill.id}
                type="button"
                onClick={() => {
                  setFilter(pill.id);
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border ${
                  filter === pill.id
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-900 text-slate-400 hover:text-ink border-slate-800'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>

          <div className="relative w-full lg:w-80">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => {
                setSearchQuery(e.target.value);
                setPage(1);
              }}
              placeholder="Search by ID, UID, nickname, or reason..."
              className="w-full rounded-xl pl-9 pr-3 py-1.5 text-xs outline-none"
            />
          </div>
        </div>

        {/* Read-Only Preview Notice for Pending Deletion Candidates */}
        {filter === 'PENDING_DELETION' && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex items-start gap-2.5">
            <Trash2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong>Read-Only Preview — Requires Explicit Admin Cleanup Approval.</strong> Showing <code>BANNED</code> accounts with verified <code>0 💎</code>, <code>0 🫘</code>, and <code>0 Studio Beans</code>. No records are deleted from this interface.
            </div>
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400 font-bold">
                <th className="py-3 px-3">#</th>
                <th className="py-3 px-3">Account</th>
                <th className="py-3 px-3">UID / BIGO ID</th>
                <th className="py-3 px-3">Phone (Masked)</th>
                <th className="py-3 px-3">Status</th>
                <th className="py-3 px-3">Last Recorded Balance</th>
                <th className="py-3 px-3">Freshly Verified Balance</th>
                <th className="py-3 px-3">Reason / Guidance</th>
                <th className="py-3 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {paginatedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400 text-xs font-mono">
                    {accounts.length === 0
                      ? 'No blacklisted, recovery, or session-unverified accounts found.'
                      : 'No accounts match the current filter/search.'}
                  </td>
                </tr>
              ) : (
                paginatedAccounts.map((acc, idx) => {
                  const kind = classifyProblemCategory(acc);
                  const deletionPreview = isPendingDeletionCandidate(acc);
                  const uid = acc.serverVerifiedBigoId || acc.bigoId || acc.uid || '—';
                  const name = acc.serverVerifiedNickname || acc.displayName || acc.id;
                  const maskedPhone = maskPhoneNumber(acc.phoneNumberMasked || acc.userSuppliedPhone);
                  const knownD = typeof acc.diamonds === 'number';
                  const knownB = typeof acc.beans === 'number';
                  const reasonText =
                    acc.quarantineReason ||
                    acc.lastFailureReason ||
                    acc.lastError ||
                    (kind === 'BANNED'
                      ? 'Provider restricted — official BIGO Support appeal only'
                      : kind === 'KICKED'
                      ? 'Session kicked — recoverable after legitimate re-authentication'
                      : 'Clean account awaiting fresh upstream session verification');

                  return (
                    <tr key={acc.id} className="transition">
                      <td className="py-3 px-3 font-mono text-slate-400">{startIdx + idx + 1}</td>
                      <td className="py-3 px-3">
                        <div className="font-bold text-ink truncate max-w-[180px]">{name}</div>
                        <div className="text-[10px] font-mono text-slate-400 truncate max-w-[180px]">{acc.id}</div>
                      </td>
                      <td className="py-3 px-3 font-mono font-semibold text-indigo-600">
                        @{uid}
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-400" dir="ltr">
                        {maskedPhone}
                      </td>
                      <td className="py-3 px-3">
                        <div className="flex flex-col items-start gap-1">
                          {kind === 'BANNED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 border border-rose-500/30">
                              <Ban className="w-3 h-3" />
                              BANNED · PROVIDER_RESTRICTED
                            </span>
                          ) : kind === 'KICKED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-700 border border-amber-500/30">
                              <RefreshCw className="w-3 h-3" />
                              KICKED · REAUTH_REQUIRED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/15 text-sky-700 border border-sky-500/30">
                              <Clock className="w-3 h-3" />
                              SESSION UNVERIFIED
                            </span>
                          )}
                          {deletionPreview && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-slate-100 text-slate-600 border border-slate-300">
                              Read-Only Deletion Candidate
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        <div className="flex flex-col gap-0.5">
                          <span className={knownD && (acc.diamonds as number) > 0 ? 'font-bold text-sky-600' : 'text-slate-400'}>
                            {knownD ? `💎 ${(acc.diamonds as number).toLocaleString()}` : 'UNKNOWN'}
                          </span>
                          {knownB && (
                            <span className={(acc.beans as number) > 0 ? 'text-[10px] font-bold text-amber-600' : 'text-[10px] text-slate-400'}>
                              🫘 {(acc.beans as number).toLocaleString()}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono">
                        {kind === 'BANNED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-rose-500/15 text-rose-600 border border-rose-500/30">
                            <Lock className="w-3 h-3" />
                            LOCKED BY BIGO
                          </span>
                        ) : kind === 'KICKED' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-700 border border-amber-500/30">
                            <AlertTriangle className="w-3 h-3" />
                            UNVERIFIED — Reauth Required
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-sky-500/15 text-sky-700 border border-sky-500/30">
                            <Clock className="w-3 h-3" />
                            UNVERIFIED — Fresh Check Needed
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[11px] text-slate-400 max-w-[260px]">
                        <div className="flex items-start gap-1.5">
                          <AlertTriangle className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${kind === 'BANNED' ? 'text-rose-500' : kind === 'KICKED' ? 'text-amber-500' : 'text-sky-500'}`} />
                          <span className="line-clamp-2" title={reasonText}>{reasonText}</span>
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {kind === 'BANNED' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/10 text-rose-600 border border-rose-500/30 text-[10px] font-bold select-none">
                            <Ban className="w-3 h-3" />
                            Banned — Official BIGO Support Only
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onReauthenticateAccount?.(acc)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer transition shadow-sm"
                          >
                            <LogIn className="w-3.5 h-3.5" />
                            <span>Re-Auth (Official Login)</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {filteredAccounts.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 text-xs font-mono text-slate-400">
            <span>
              Showing {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filteredAccounts.length)} of {filteredAccounts.length.toLocaleString()}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-ink disabled:opacity-40 cursor-pointer hover:border-indigo-500"
              >
                Prev
              </button>
              <span className="px-2">
                Page {safePage} / {totalPages}
              </span>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-ink disabled:opacity-40 cursor-pointer hover:border-indigo-500"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default BlacklistAccountsSection;
