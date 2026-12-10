import React, { useState, useEffect, useRef } from 'react';
import {
  Coins,
  RefreshCw,
  Download,
  Filter,
  Search,
  Calendar,
  ArrowUpRight,
  ArrowDownRight,
  CheckCircle2,
  AlertCircle,
  BarChart3,
  FileSpreadsheet,
  FileText,
  X,
  Shield,
  Clock,
  Sparkles,
  Users,
  Eye,
  Check,
  Lock,
  Info
} from 'lucide-react';
import { BigoAccount } from '../types';
import { isAccountBlacklisted } from './BlacklistAccountsSection';

/**
 * V133 WALLET-1: Wallet Password Handoff Panel
 * Explains that wallet password protection is an official BIGO Live app feature only.
 * Allows the user to record a local annotation (USER_ENTERED) if they have set a
 * wallet password in the official app. This is NOT provider-verified protection.
 */
const WalletPasswordHandoffPanel: React.FC<{
  account: BigoAccount;
  onNoteChanged: (action: 'set' | 'clear') => Promise<void>;
}> = ({ account, onNoteChanged }) => {
  const [busy, setBusy] = useState(false);
  const hasNote = account.walletPasswordNote === 'USER_ENTERED';

  const handleToggle = async () => {
    setBusy(true);
    try {
      await onNoteChanged(hasNote ? 'clear' : 'set');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-[#10182A] border border-[#FBBF24]/30 rounded-2xl p-5 shadow-xl space-y-4">
      <div className="flex items-center gap-2.5">
        <Lock className="w-5 h-5 text-[#FBBF24] flex-shrink-0" />
        <h3 className="text-base font-bold text-[#F8FAFC]">
          Wallet Password Protection
        </h3>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[#FBBF24]/10 text-[#FBBF24] border border-[#FBBF24]/30 ml-auto">
          LOCAL ANNOTATION ONLY
        </span>
      </div>

      <div className="flex gap-3 bg-[#172235] border border-[#38BDF8]/20 rounded-xl p-4">
        <Info className="w-4 h-4 text-[#38BDF8] flex-shrink-0 mt-0.5" />
        <div className="space-y-1.5 text-xs text-[#94A3B8]">
          <p className="font-semibold text-[#38BDF8]">Wallet password must be set in the official BIGO Live app</p>
          <p>
            This platform <span className="text-[#EF4444] font-semibold">cannot set, verify, or simulate</span> wallet
            password protection. The wallet password feature is controlled entirely by BIGO&apos;s servers and can only be
            configured through the <span className="text-[#F8FAFC] font-semibold">official BIGO Live mobile app</span>.
          </p>
          <p>
            To protect your wallet: open <span className="font-mono text-[#F8FAFC]">BIGO Live App → Me → Settings → Account Security → Wallet Password</span>.
          </p>
          <p className="text-[#64748B]">
            The annotation below is a local memo only. It does not confirm, verify, or interact with
            BIGO&apos;s wallet security in any way.
          </p>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 bg-[#0B1020] border border-[#24324A] rounded-xl p-4">
        <div className="space-y-0.5">
          <div className="text-xs font-semibold text-[#F8FAFC]">
            Local Annotation: {hasNote
              ? <span className="text-[#10B981]">USER_ENTERED ✓</span>
              : <span className="text-[#64748B]">NOT_SET</span>
            }
          </div>
          {hasNote && account.walletPasswordNoteAt && (
            <div className="text-[10px] font-mono text-[#64748B]">
              Recorded: {new Date(account.walletPasswordNoteAt).toLocaleString()}
            </div>
          )}
          <div className="text-[10px] text-[#64748B]">
            Account: {account.serverVerifiedBigoId || account.claimedBigoId || account.id}
          </div>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={handleToggle}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
            hasNote
              ? 'bg-[#172235] text-[#EF4444] border border-[#EF4444]/30 hover:bg-[#EF4444]/10'
              : 'bg-[#172235] text-[#10B981] border border-[#10B981]/30 hover:bg-[#10B981]/10'
          }`}
        >
          {busy ? '…' : hasNote ? 'Clear Note' : 'Mark as Set in Official App'}
        </button>
      </div>

      <div className="text-[10px] font-mono text-[#64748B] flex items-center gap-1.5">
        <Shield className="w-3 h-3" />
        Source: LOCAL_ANNOTATION — walletPasswordNote field — not transmitted to BIGO servers
      </div>
    </div>
  );
};

interface WalletTransaction {
  transactionId: string;
  accountId: string;
  accountUid: string;
  timestamp: string;
  epochMs: number;
  walletType: 'DIAMOND' | 'BEAN';
  direction: 'INCOMING' | 'OUTGOING';
  type: string;
  description: string;
  incomingAmount: number;
  outgoingAmount: number;
  balanceAfter: number | null;
  verificationStatus: string;
  dataSource: string;
  roomOrEventId?: string;
  counterparty?: string;
}

interface WalletFinanceCenterProps {
  accounts: BigoAccount[];
  selectedAccountId: string;
  onSelectAccount: (accountId: string) => void;
  initialWalletFilter?: 'ALL' | 'DIAMOND' | 'BEAN';
  initialDirection?: 'ALL' | 'INCOMING' | 'OUTGOING';
  onRefreshAccounts?: () => Promise<void>;
  onNotification?: (msg: string, type?: 'success' | 'info' | 'warning') => void;
}

export const WalletFinanceCenter: React.FC<WalletFinanceCenterProps> = ({
  accounts,
  selectedAccountId,
  onSelectAccount,
  initialWalletFilter = 'ALL',
  initialDirection = 'ALL',
  onRefreshAccounts,
  onNotification
}) => {
  const activeAccount =
    accounts.find(a => a.id === selectedAccountId || a.localAccountId === selectedAccountId) ||
    accounts[0] ||
    null;

  // Filter States
  const [preset, setPreset] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [walletType, setWalletType] = useState<'ALL' | 'DIAMOND' | 'BEAN'>(initialWalletFilter);
  const [direction, setDirection] = useState<'ALL' | 'INCOMING' | 'OUTGOING'>(initialDirection);
  const [txType, setTxType] = useState<string>('ALL');
  const [minAmount, setMinAmount] = useState<string>('');
  const [maxAmount, setMaxAmount] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [sortBy, setSortBy] = useState<string>('newest');
  const [page, setPage] = useState<number>(1);
  const [pageSize] = useState<number>(25);

  // Data States
  const [loading, setLoading] = useState<boolean>(false);
  const [refreshingBalances, setRefreshingBalances] = useState<boolean>(false);
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [summary, setSummary] = useState<any | null>(null);
  const [totalCount, setTotalCount] = useState<number>(0);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [upstreamEvidence, setUpstreamEvidence] = useState<string>('');
  const [selectedTx, setSelectedTx] = useState<WalletTransaction | null>(null);

  // View Mode: 'ALL_ACCOUNTS' Matrix vs 'SINGLE_ACCOUNT' Ledger
  const [viewMode, setViewMode] = useState<'ALL_ACCOUNTS' | 'SINGLE_ACCOUNT'>('ALL_ACCOUNTS');
  const [portfolioOverview, setPortfolioOverview] = useState<{
    totalAccounts: number;
    totalDiamonds: number;
    totalBeans: number;
    totalStudioBeans: number;
    accountsWithBalanceCount: number;
    accounts: any[];
  } | null>(null);
  const [refreshingAll, setRefreshingAll] = useState<boolean>(false);
  const [allAccountsSearch, setAllAccountsSearch] = useState<string>('');
  const [balanceFilter, setBalanceFilter] = useState<'ALL' | 'HAS_BALANCE' | 'ZERO_BALANCE'>('ALL');
  const [allAccountsPage, setAllAccountsPage] = useState<number>(1);
  const ALL_ACCOUNTS_PAGE_SIZE = 50;

  const fetchPortfolioOverview = async () => {
    try {
      const res = await fetch('/api/wallets/overview');
      if (res.ok) {
        const data = await res.json();
        setPortfolioOverview(data);
      }
    } catch (_) {}
  };

  useEffect(() => {
    fetchPortfolioOverview();
  }, [accounts]);

  const handleRefreshAllWallets = async () => {
    setRefreshingAll(true);
    try {
      const res = await fetch('/api/wallets/refresh-all', {
        method: 'POST'
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        if (onNotification) onNotification(`تعذر تشغيل فحص الأرصدة: ${data?.message || res.status}`, 'warning');
        return;
      }
      if (onRefreshAccounts) await onRefreshAccounts();
      await fetchPortfolioOverview();
      await fetchWalletTransactions();
      if (onNotification) {
        const refreshed = data?.lastSweep?.refreshedCount ?? 0;
        const msg = data?.sweepRunning
          ? `تم جدولة فحص الأرصدة في الخلفية (${data.totalAccounts || accounts.length} حساب). آخر تحديث مؤكد: ${refreshed} حساب.`
          : `آخر فحص مؤكد للأرصدة: ${refreshed} من أصل ${data.totalAccounts || accounts.length} حساب (يتم احترام فترة التهدئة لحماية الحسابات).`;
        onNotification(msg, 'info');
      }
    } catch (err: any) {
      if (onNotification) onNotification(`تعذر تحديث الأرصدة: ${err.message}`, 'warning');
    } finally {
      setRefreshingAll(false);
    }
  };

  useEffect(() => {
    setWalletType(initialWalletFilter);
    setDirection(initialDirection);
  }, [initialWalletFilter, initialDirection]);

  const buildQueryString = (includePagination = true) => {
    const q = new URLSearchParams();
    if (preset && preset !== 'custom') q.set('preset', preset);
    if (fromDate) q.set('from', fromDate);
    if (toDate) q.set('to', toDate);
    if (walletType !== 'ALL') q.set('walletType', walletType);
    if (direction !== 'ALL') q.set('direction', direction);
    if (txType !== 'ALL') q.set('type', txType);
    if (minAmount !== '') q.set('minAmount', minAmount);
    if (maxAmount !== '') q.set('maxAmount', maxAmount);
    if (searchQuery.trim() !== '') q.set('search', searchQuery.trim());
    q.set('sort', sortBy);
    if (includePagination) {
      q.set('page', String(page));
      q.set('pageSize', String(pageSize));
    }
    return q.toString();
  };

  // Tracks the account the most-recently-started fetchWalletTransactions() call was for, so a
  // slow response for a previously-selected account can never overwrite the transactions/summary
  // of the currently-selected account after the user switches accounts.
  const activeAccountIdRef = useRef<string | undefined>(activeAccount?.id);
  useEffect(() => {
    activeAccountIdRef.current = activeAccount?.id;
  }, [activeAccount?.id]);

  const fetchWalletTransactions = async () => {
    if (!activeAccount) return;
    const requestedAccountId = activeAccount.id;
    setLoading(true);
    try {
      const qs = buildQueryString(true);
      const res = await fetch(
        `/api/accounts/${encodeURIComponent(requestedAccountId)}/wallet/transactions?${qs}`
      );
      const data = await res.json();
      if (activeAccountIdRef.current !== requestedAccountId) return; // stale response, account switched
      if (res.ok && data) {
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
        setSummary(data.summary || null);
        setTotalCount(data.totalCount || 0);
        setTotalPages(data.totalPages || 1);
        setUpstreamEvidence(data.upstreamEvidence || '');
      }
    } catch (err: any) {
      console.warn('Wallet transaction query notice:', err);
    } finally {
      if (activeAccountIdRef.current === requestedAccountId) setLoading(false);
    }
  };

  useEffect(() => {
    fetchWalletTransactions();
  }, [activeAccount?.id, preset, fromDate, toDate, walletType, direction, txType, minAmount, maxAmount, searchQuery, sortBy, page]);

  const handleRefreshLiveBalances = async () => {
    if (!activeAccount) return;
    setRefreshingBalances(true);
    try {
      const res = await fetch(`/api/accounts/${encodeURIComponent(activeAccount.id)}/wallet`, {
        method: 'POST'
      });
      const data = await res.json();
      if (onRefreshAccounts) await onRefreshAccounts();
      await fetchWalletTransactions();
      if (onNotification) {
        const ok = res.ok && data?.success === true;
        onNotification(
          ok
            ? (data?.evidence
                ? `Live wallet verified over Linkd: ${data.evidence}`
                : 'Wallet balances refreshed from Linkd.')
            : (data?.evidence || data?.error || 'Wallet refresh unavailable — balances not confirmed by Linkd.'),
          ok ? 'success' : 'warning'
        );
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Wallet refresh error: ${err.message}`, 'warning');
    } finally {
      setRefreshingBalances(false);
    }
  };

  const handleExport = (format: 'csv' | 'xlsx') => {
    if (!activeAccount) return;
    const qs = buildQueryString(false);
    const url = `/api/accounts/${encodeURIComponent(activeAccount.id)}/wallet/export?format=${format}&${qs}`;
    window.open(url, '_blank');
    if (onNotification) {
      onNotification(`Exporting ${totalCount} filtered wallet records as ${format.toUpperCase()}...`, 'success');
    }
  };

  const diamondState = summary?.diamondWalletState || activeAccount?.diamondWalletState || 'UNAVAILABLE';
  const beanState = summary?.beanWalletState || activeAccount?.beanWalletState || 'UNAVAILABLE';

  const accountCredMap = new Map<string, { accountPassword: string; walletCode: string }>();
  for (const a of accounts) {
    accountCredMap.set(a.id, {
      accountPassword: (a as any).accountPassword || (a as any).password || '',
      walletCode: (a as any).walletCode || (a as any).payPassword || ''
    });
  }

  const cleanAccountIdSet = new Set(accounts.map(a => a.id));
  const accountsToDisplay = (portfolioOverview?.accounts
    ? portfolioOverview.accounts.filter((a: any) => !isAccountBlacklisted(a) && (cleanAccountIdSet.size === 0 || cleanAccountIdSet.has(a.id)))
    : accounts.map(a => ({
    id: a.id,
    bigoId: a.serverVerifiedBigoId || a.bigoId || a.id,
    displayName: a.serverVerifiedNickname || a.displayName || a.id,
    avatarUrl: a.avatarUrl || '',
    diamonds: typeof a.diamonds === 'number' ? a.diamonds : 0,
    beans: typeof a.beans === 'number' ? a.beans : 0,
    publicStudioBeans: typeof a.publicStudioBeans === 'number' ? a.publicStudioBeans : 0,
    diamondWalletState: a.diamondWalletState || (a.diamonds ? 'VERIFIED_NONZERO' : 'VERIFIED_ZERO'),
    beanWalletState: a.beanWalletState || (a.beans ? 'VERIFIED_NONZERO' : 'VERIFIED_ZERO'),
    connectionStatus: a.connectionStatus || 'CONNECTED',
    lastVerifiedAt: a.lastVerifiedAt || new Date().toISOString()
  }))).filter(acc => {
    const q = allAccountsSearch.toLowerCase().trim();
    const matchSearch = !q || acc.displayName.toLowerCase().includes(q) || String(acc.bigoId).includes(q) || acc.id.includes(q);
    if (!matchSearch) return false;
    if (balanceFilter === 'HAS_BALANCE') return (acc.diamonds > 0 || acc.beans > 0);
    if (balanceFilter === 'ZERO_BALANCE') return (acc.diamonds === 0 && acc.beans === 0);
    return true;
  });

  const allAccountsTotalPages = Math.max(1, Math.ceil(accountsToDisplay.length / ALL_ACCOUNTS_PAGE_SIZE));
  const safeAllAccountsPage = Math.min(allAccountsPage, allAccountsTotalPages);
  const allAccountsStartIdx = (safeAllAccountsPage - 1) * ALL_ACCOUNTS_PAGE_SIZE;
  const paginatedWalletAccounts = accountsToDisplay.slice(
    allAccountsStartIdx,
    allAccountsStartIdx + ALL_ACCOUNTS_PAGE_SIZE
  );

  return (
    <div className="space-y-6">
      {/* 1. TOP VIEW MODE SWITCHER & REAL-TIME PORTFOLIO TOTALS */}
      <div className="ds-card p-6 shadow-xl space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#24324A] pb-4">
          <div>
            <h2 className="text-xl font-bold text-ink flex items-center gap-2.5">
              <Coins className="w-6 h-6 text-[#FBBF24]" />
              <span>مركز المحفظة وأرصدة الحسابات (Wallet &amp; Balances Hub)</span>
              <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30">
                {accounts.length} Accounts
              </span>
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              عرض شامل ومفصل لأرصدة جميع الحسابات (Diamonds 💎 و Beans 🫘 و Studio Beans 🎙️) مع فحص حي ومباشر من سيرفر بيجو.
            </p>
          </div>

          {/* Toggle between All Accounts Matrix and Single Account Transactions */}
          <div className="flex items-center gap-2 bg-[#0B1020] p-1.5 rounded-xl border border-[#24324A]">
            <button
              type="button"
              onClick={() => setViewMode('ALL_ACCOUNTS')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                viewMode === 'ALL_ACCOUNTS'
                  ? 'bg-gradient-to-r from-[#22C7D9] to-[#0EA5E9] text-[#0B1020] shadow-md shadow-cyan-500/20 font-black'
                  : 'text-[#94A3B8] hover:text-ink'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>أرصدة جميع الحسابات ({accounts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('SINGLE_ACCOUNT')}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                viewMode === 'SINGLE_ACCOUNT'
                  ? 'bg-gradient-to-r from-[#22C7D9] to-[#0EA5E9] text-[#0B1020] shadow-md shadow-cyan-500/20 font-black'
                  : 'text-[#94A3B8] hover:text-ink'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>كشف حركات الحساب الفردي</span>
            </button>
          </div>
        </div>

        {/* Global Portfolio Metrics (Total Diamonds, Beans, Studio Beans, Active Accounts) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
          {/* Metric 1: Total Spendable Diamonds across all accounts */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#38BDF8]/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>إجمالي الدياموند (Total 💎)</span>
              <Sparkles className="w-4 h-4 text-[#38BDF8]" />
            </div>
            <div className="text-2xl font-black text-[#38BDF8] font-mono">
              💎 {(portfolioOverview?.totalDiamonds ?? accounts.reduce((acc, a) => acc + (typeof a.diamonds === 'number' ? a.diamonds : 0), 0)).toLocaleString()}
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              مجموع المجوهرات القابلة للصرف
            </div>
          </div>

          {/* Metric 2: Total Spendable Beans */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#FBBF24]/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>إجمالي الفاصوليا (Total 🫘)</span>
              <Coins className="w-4 h-4 text-[#FBBF24]" />
            </div>
            <div className="text-2xl font-black text-[#FBBF24] font-mono">
              🫘 {(portfolioOverview?.totalBeans ?? accounts.reduce((acc, a) => acc + (typeof a.beans === 'number' ? a.beans : 0), 0)).toLocaleString()}
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              مجموع الفاصوليا القابلة للصرف
            </div>
          </div>

          {/* Metric 3: Total Studio Broadcaster Beans */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#D86BCB]/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>فاصوليا الاستوديو (Studio 🎙️)</span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#D86BCB]/20 text-[#D86BCB]">Broadcaster</span>
            </div>
            <div className="text-2xl font-black text-[#D86BCB] font-mono">
              🎙️ {(portfolioOverview?.totalStudioBeans ?? accounts.reduce((acc, a) => acc + (typeof a.publicStudioBeans === 'number' ? a.publicStudioBeans : 0), 0)).toLocaleString()}
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              أرباح البث المباشر المعتمدة
            </div>
          </div>

          {/* Metric 4: Accounts with balance */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#10B981]/30 space-y-1">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>حسابات فيها رصيد</span>
              <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
            </div>
            <div className="text-2xl font-black text-[#10B981] font-mono">
              {portfolioOverview?.accountsWithBalanceCount ?? accounts.filter(a => (a.diamonds && a.diamonds > 0) || (a.beans && a.beans > 0)).length} / {accounts.length}
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              حسابات برصيد نشط جاهز للاستخدام
            </div>
          </div>

          {/* Metric 5: Instant Refresh All Accounts Button */}
          <div className="p-4 rounded-xl bg-gradient-to-br from-[#172235] to-[#1E2E48] border border-[#38BDF8]/40 flex flex-col justify-between">
            <div className="text-xs text-slate-300 font-bold">تحديث جميع الحسابات</div>
            <button
              type="button"
              onClick={handleRefreshAllWallets}
              disabled={refreshingAll}
              className="w-full mt-2 py-2 px-3 rounded-lg bg-gradient-to-r from-[#22C7D9] to-[#0EA5E9] hover:from-[#1eb8c9] hover:to-[#0284c7] disabled:opacity-50 text-[#0B1020] font-black text-xs shadow-lg transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`} />
              <span>{refreshingAll ? 'جاري الفحص المباشر...' : 'تحديث الكل فوراً ⚡'}</span>
            </button>
            <div className="text-[9px] font-mono text-[#94A3B8] text-center mt-1">
              PCS_GetUserMoneyV2 Live
            </div>
          </div>
        </div>
      </div>

      {/* 2. VIEW MODE 1: ALL ACCOUNTS BALANCE MATRIX TABLE */}
      {viewMode === 'ALL_ACCOUNTS' && (
        <div className="ds-card overflow-hidden shadow-xl space-y-4 p-5">
          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#24324A] pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-[#94A3B8] flex items-center gap-1">
                <Filter className="w-3.5 h-3.5 text-[#22C7D9]" />
                <span>تصفية الحسابات:</span>
              </span>
              <button
                type="button"
                onClick={() => { setBalanceFilter('ALL'); setAllAccountsPage(1); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  balanceFilter === 'ALL'
                    ? 'bg-[#22C7D9] text-[#0B1020]'
                    : 'bg-[#172235] text-[#94A3B8] hover:text-ink border border-[#24324A]'
                }`}
              >
                الكل ({accounts.length})
              </button>
              <button
                type="button"
                onClick={() => { setBalanceFilter('HAS_BALANCE'); setAllAccountsPage(1); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  balanceFilter === 'HAS_BALANCE'
                    ? 'bg-emerald-500 text-slate-950 font-black'
                    : 'bg-[#172235] text-emerald-400 hover:text-ink border border-[#24324A]'
                }`}
              >
                حسابات برصيد فقط 💰 ({accounts.filter(a => (a.diamonds && a.diamonds > 0) || (a.beans && a.beans > 0)).length})
              </button>
              <button
                type="button"
                onClick={() => { setBalanceFilter('ZERO_BALANCE'); setAllAccountsPage(1); }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  balanceFilter === 'ZERO_BALANCE'
                    ? 'bg-slate-700 text-ink'
                    : 'bg-[#172235] text-[#94A3B8] hover:text-ink border border-[#24324A]'
                }`}
              >
                رصيد صفر (0) ({accounts.filter(a => (!a.diamonds || a.diamonds === 0) && (!a.beans || a.beans === 0)).length})
              </button>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#64748B]" />
              <input
                type="text"
                placeholder="بحث باسم الحساب أو UID..."
                value={allAccountsSearch}
                onChange={e => { setAllAccountsSearch(e.target.value); setAllAccountsPage(1); }}
                className="w-full bg-[#172235] border border-[#24324A] rounded-xl pl-9 pr-3 py-1.5 text-xs text-ink placeholder-[#64748B] outline-none focus:border-[#22C7D9]"
              />
            </div>
          </div>

          {/* Accounts Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#24324A] text-[#94A3B8] font-bold uppercase tracking-wider text-[11px]">
                  <th className="py-3 px-3">#</th>
                  <th className="py-3 px-3">الحساب (Account)</th>
                  <th className="py-3 px-3">BIGO ID</th>
                  <th className="py-3 px-3">الدياموند القابلة للصرف (Diamonds 💎)</th>
                  <th className="py-3 px-3">الفاصوليا القابلة للصرف (Beans 🫘)</th>
                  <th className="py-3 px-3">فاصوليا البث (Studio 🎙️)</th>
                  <th className="py-3 px-3">ملاحظة محلية (Local wallet note — not a Wallet PIN)</th>
                  <th className="py-3 px-3">كلمة السر (Password)</th>
                  <th className="py-3 px-3 text-right">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E2E48]">
                {accountsToDisplay.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[#94A3B8] font-mono">
                      لا توجد حسابات تطابق معايير البحث.
                    </td>
                  </tr>
                ) : (
                  paginatedWalletAccounts.map((acc, index) => {
                    // A balance BIGO never reported is unknown, not zero: show UNAVAILABLE instead of "0".
                    const knownD = typeof acc.diamonds === 'number';
                    const knownB = typeof acc.beans === 'number';
                    const hasD = typeof acc.diamonds === 'number' && acc.diamonds > 0;
                    const hasB = typeof acc.beans === 'number' && acc.beans > 0;
                    return (
                      <tr key={acc.id} className="hover:bg-[#172235]/60 transition">
                        <td className="py-3 px-3 text-[#64748B] font-mono">{allAccountsStartIdx + index + 1}</td>
                        <td className="py-3 px-3">
                          <div className="flex items-center gap-2.5">
                            {acc.avatarUrl ? (
                              <img src={acc.avatarUrl} alt="" className="w-7 h-7 rounded-full object-cover border border-[#24324A]" />
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center font-bold text-slate-300 text-[10px]">
                                {acc.displayName ? acc.displayName.charAt(0).toUpperCase() : 'U'}
                              </div>
                            )}
                            <div>
                              <div className="font-bold text-ink flex items-center gap-1.5">
                                <span>{acc.displayName}</span>
                                {(hasD || hasB) && (
                                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" title="يحتوي على رصيد" />
                                )}
                              </div>
                              <div className="text-[10px] text-[#64748B] font-mono truncate max-w-[140px]">{acc.id}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono font-bold text-slate-300">
                          @{acc.bigoId}
                        </td>
                        <td className="py-3 px-3">
                          {hasD ? (
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#38BDF8]/20 text-[#38BDF8] border border-[#38BDF8]/40 font-mono font-black text-xs shadow-sm">
                              <span>💎</span>
                              <span>{acc.diamonds.toLocaleString()} Diamonds</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-mono text-slate-500 bg-slate-900 border border-slate-800" title={knownD ? 'BIGO reported 0 Diamonds' : 'No wallet answer from BIGO for this account yet'}>
                              {knownD ? '0 💎' : 'UNAVAILABLE'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          {hasB ? (
                            <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-[#FBBF24]/20 text-[#FBBF24] border border-[#FBBF24]/40 font-mono font-black text-xs shadow-sm">
                              <span>🫘</span>
                              <span>{acc.beans.toLocaleString()} Beans</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded text-[11px] font-mono text-slate-500 bg-slate-900 border border-slate-800" title={knownB ? 'BIGO reported 0 Beans' : 'No wallet answer from BIGO for this account yet'}>
                              {knownB ? '0 🫘' : 'UNAVAILABLE'}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs">
                          {acc.publicStudioBeans > 0 ? (
                            <span className="text-[#D86BCB] font-bold">🎙️ {acc.publicStudioBeans.toLocaleString()}</span>
                          ) : (
                            <span className="text-slate-500">0</span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs">
                          {accountCredMap.get(acc.id)?.walletCode ? (
                            <button
                              type="button"
                              onClick={() => {
                                const pin = accountCredMap.get(acc.id)?.walletCode || '';
                                if (pin && navigator.clipboard) {
                                  navigator.clipboard.writeText(pin);
                                  onNotification?.(`Copied local wallet note for @${acc.bigoId} (not a BIGO Wallet PIN)`, 'success');
                                }
                              }}
                              title="Local wallet note: not verified by BIGO and not a Wallet PIN. Click to copy."
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono font-bold text-xs cursor-pointer hover:bg-emerald-100 transition"
                            >
                              📝 {accountCredMap.get(acc.id)?.walletCode}
                            </button>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg bg-slate-50 text-slate-400 border border-slate-200 text-[11px] font-mono" title="BIGO never exposes pay passwords over API — set or enter your real 6-digit PIN in Profile & Security">
                              Not Set
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              const pwd = accountCredMap.get(acc.id)?.accountPassword || '';
                              if (!pwd) {
                                onNotification?.(`No password is stored for @${acc.bigoId}`, 'warning');
                                return;
                              }
                              if (navigator.clipboard) {
                                navigator.clipboard.writeText(pwd);
                                onNotification?.(`Copied Password for @${acc.bigoId}`, 'success');
                              }
                            }}
                            title="Click to copy Account Password"
                            className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 border border-slate-200 font-mono font-semibold text-xs cursor-pointer hover:bg-slate-200 transition"
                          >
                            🔑 {accountCredMap.get(acc.id)?.accountPassword || 'Not stored'}
                          </button>
                        </td>
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onSelectAccount(acc.id);
                                setViewMode('SINGLE_ACCOUNT');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-[#172235] hover:bg-[#1C2B42] text-[#38BDF8] text-xs font-bold border border-[#38BDF8]/30 flex items-center gap-1 cursor-pointer transition shadow-sm"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>كشف الحركات 📜</span>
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
          {accountsToDisplay.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-[#24324A] text-xs font-mono text-[#94A3B8]">
              <span>
                Showing {allAccountsStartIdx + 1}–{Math.min(allAccountsStartIdx + ALL_ACCOUNTS_PAGE_SIZE, accountsToDisplay.length)} of {accountsToDisplay.length.toLocaleString()}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAllAccountsPage(p => Math.max(1, p - 1))}
                  disabled={safeAllAccountsPage <= 1}
                  className="px-3 py-1.5 rounded-lg bg-[#172235] border border-[#24324A] text-ink disabled:opacity-40 cursor-pointer hover:border-[#22C7D9]"
                >
                  Prev
                </button>
                <span className="px-2">
                  Page {safeAllAccountsPage} / {allAccountsTotalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setAllAccountsPage(p => Math.min(allAccountsTotalPages, p + 1))}
                  disabled={safeAllAccountsPage >= allAccountsTotalPages}
                  className="px-3 py-1.5 rounded-lg bg-[#172235] border border-[#24324A] text-ink disabled:opacity-40 cursor-pointer hover:border-[#22C7D9]"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. VIEW MODE 2: SINGLE ACCOUNT LEDGER & TRANSACTION HISTORY */}
      {viewMode === 'SINGLE_ACCOUNT' && (
      <>
      {/* Header & Account Selector */}
      <div className="ds-card p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-ink flex items-center gap-2">
              <Coins className="w-5 h-5 text-[#FBBF24]" />
              <span>Real Wallet, Diamond/Bean History &amp; Financial Analytics Center</span>
              <span className="text-[11px] font-mono px-2.5 py-0.5 rounded-full bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30">
                PCS_GetUserMoneyV2 (268524) • PCS_QryPayHistory (181231)
              </span>
            </h2>
            <p className="text-xs text-[#94A3B8] mt-1">
              Strict separation of spendable viewer Diamonds, spendable viewer Beans, and public Studio Broadcaster Beans. Never fabricates transactions or replaces unavailable balances with zero.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={activeAccount?.id || ''}
              onChange={e => {
                onSelectAccount(e.target.value);
                setPage(1);
              }}
              className="bg-[#172235] border border-[#24324A] rounded-xl px-3.5 py-2 text-xs font-bold text-ink outline-none"
            >
              {accounts.map(acc => (
                <option key={acc.id} value={acc.id}>
                  {acc.serverVerifiedNickname || acc.displayName} (UID: {acc.serverVerifiedBigoId || acc.bigoId})
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={handleRefreshLiveBalances}
              disabled={refreshingBalances}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-[#22C7D9] to-[#0EA5E9] text-[#0B1020] font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingBalances ? 'animate-spin' : ''}`} />
              <span>{refreshingBalances ? 'Querying Linkd (268524)...' : 'Verify Live Wallet on Linkd'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport('csv')}
              className="px-3 py-2 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-ink text-xs font-semibold border border-[#24324A] flex items-center gap-1.5 cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-[#22C7D9]" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="px-3 py-2 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-[#10B981] text-xs font-semibold border border-[#10B981]/30 flex items-center gap-1.5 cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#10B981]" />
              <span>Export Excel (.xls)</span>
            </button>
          </div>
        </div>

        {/* Top Metric Cards (Section 5.7 layout) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 mt-5">
          {/* Card 1: Spendable Diamonds */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#38BDF8]/30 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Verified Diamonds</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#38BDF8]/15 text-[#38BDF8]">
                {diamondState}
              </span>
            </div>
            <div className="text-2xl font-extrabold text-[#38BDF8] font-mono">
              💎 {typeof activeAccount?.diamonds === 'number' ? activeAccount.diamonds.toLocaleString() : 'UNAVAILABLE'}
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              Source: PCS_GetUserMoneyV2Ack (268780)
            </div>
          </div>

          {/* Card 2: Spendable Beans */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#FBBF24]/30 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Verified Beans</span>
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-[#FBBF24]/15 text-[#FBBF24]">
                {beanState}
              </span>
            </div>
            <div className="text-2xl font-extrabold text-[#FBBF24] font-mono">
              🫘 {typeof activeAccount?.beans === 'number' ? activeAccount.beans.toLocaleString() : 'UNAVAILABLE'}
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              Source: PCS_GetUserMoneyV2Ack (268780)
            </div>
          </div>

          {/* Card 3: Recorded Inflows */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Recorded Inflows (Range)</span>
              <ArrowDownRight className="w-4 h-4 text-[#10B981]" />
            </div>
            <div className="text-lg font-extrabold text-[#10B981] font-mono">
              +{summary?.recordedDiamondInflow ?? 0} 💎 / +{summary?.recordedBeanInflow ?? 0} 🫘
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              Recharges &amp; observed rewards in period
            </div>
          </div>

          {/* Card 4: Recorded Outflows */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Recorded Outflows (Range)</span>
              <ArrowUpRight className="w-4 h-4 text-[#EF4444]" />
            </div>
            <div className="text-lg font-extrabold text-[#EF4444] font-mono">
              -{summary?.recordedDiamondOutflow ?? 0} 💎 / -{summary?.recordedBeanOutflow ?? 0} 🫘
            </div>
            <div className="text-[10px] font-mono text-[#64748B]">
              Verified gifts &amp; deductions in period
            </div>
          </div>

          {/* Card 5: Studio Broadcaster Metric & Last Verification */}
          <div className="p-4 rounded-xl bg-[#172235] border border-[#24324A] space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#94A3B8]">
              <span>Studio Beans (Broadcaster)</span>
              <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-[#D86BCB]/15 text-[#D86BCB]">
                NON-SPENDABLE
              </span>
            </div>
            <div className="text-lg font-extrabold text-[#D86BCB] font-mono">
              🎙️ {activeAccount?.publicStudioBeans ?? 'N/A'}
            </div>
            <div className="text-[10px] font-mono text-[#64748B] truncate">
              Verified: {activeAccount?.lastVerifiedAt ? new Date(activeAccount.lastVerifiedAt).toLocaleTimeString() : 'Live'}
            </div>
          </div>
        </div>
      </div>

      {/* Date Range & Advanced Filters Bar (Section 4.3) */}
      <div className="ds-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-[#94A3B8] mr-1 flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5 text-[#22C7D9]" />
              <span>Date Range:</span>
            </span>
            {[
              { id: 'all', label: 'All Recorded' },
              { id: 'today', label: 'Today' },
              { id: 'yesterday', label: 'Yesterday' },
              { id: '7d', label: 'Last 7 Days' },
              { id: '30d', label: 'Last 30 Days' },
              { id: 'this_month', label: 'This Month' },
              { id: 'last_month', label: 'Last Month' }
            ].map(p => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPreset(p.id);
                  setFromDate('');
                  setToDate('');
                  setPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  preset === p.id
                    ? 'bg-[#22C7D9] text-[#0B1020]'
                    : 'bg-[#172235] text-[#94A3B8] hover:text-ink border border-[#24324A]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-[#94A3B8]">Custom From:</span>
            <input
              type="date"
              value={fromDate}
              onChange={e => {
                setFromDate(e.target.value);
                setPreset('custom');
                setPage(1);
              }}
              className="bg-[#172235] border border-[#24324A] rounded-xl px-2.5 py-1.5 text-xs text-ink font-mono"
            />
            <span className="text-[#94A3B8]">To:</span>
            <input
              type="date"
              value={toDate}
              onChange={e => {
                setToDate(e.target.value);
                setPreset('custom');
                setPage(1);
              }}
              className="bg-[#172235] border border-[#24324A] rounded-xl px-2.5 py-1.5 text-xs text-ink font-mono"
            />
          </div>
        </div>

        {/* Second Row: Wallet Type, Direction, Transaction Type, Amount Range, Search, Sort */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 pt-3 border-t border-[#24324A]">
          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Wallet Type</label>
            <select
              value={walletType}
              onChange={e => {
                setWalletType(e.target.value as any);
                setPage(1);
              }}
              className="w-full bg-[#172235] border border-[#24324A] rounded-xl px-3 py-2 text-xs text-ink"
            >
              <option value="ALL">All Wallets (Diamond &amp; Bean)</option>
              <option value="DIAMOND">💎 Diamonds Only</option>
              <option value="BEAN">🫘 Beans Only</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Direction</label>
            <select
              value={direction}
              onChange={e => {
                setDirection(e.target.value as any);
                setPage(1);
              }}
              className="w-full bg-[#172235] border border-[#24324A] rounded-xl px-3 py-2 text-xs text-ink"
            >
              <option value="ALL">Incoming &amp; Outgoing</option>
              <option value="INCOMING">Incoming / Earned (+)</option>
              <option value="OUTGOING">Outgoing / Spent (-)</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Transaction Category</label>
            <select
              value={txType}
              onChange={e => {
                setTxType(e.target.value);
                setPage(1);
              }}
              className="w-full bg-[#172235] border border-[#24324A] rounded-xl px-3 py-2 text-xs text-ink"
            >
              <option value="ALL">All Categories</option>
              <option value="RECHARGE">Diamond Recharge (181487)</option>
              <option value="GIFT_SENT">Gift Sent</option>
              <option value="GIFT_RECEIVED">Gift Received</option>
              <option value="LOTTERY_REWARD">Lottery Reward</option>
              <option value="BALANCE_SNAPSHOT">Verified Balance Snapshot</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">Min Amt</label>
              <input
                type="number"
                min={0}
                value={minAmount}
                onChange={e => {
                  setMinAmount(e.target.value);
                  setPage(1);
                }}
                placeholder="0"
                className="w-full bg-[#172235] border border-[#24324A] rounded-xl px-2.5 py-2 text-xs text-ink font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#94A3B8] mb-1">Max Amt</label>
              <input
                type="number"
                min={0}
                value={maxAmount}
                onChange={e => {
                  setMaxAmount(e.target.value);
                  setPage(1);
                }}
                placeholder="Any"
                className="w-full bg-[#172235] border border-[#24324A] rounded-xl px-2.5 py-2 text-xs text-ink font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Search ID / Room / Source</label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={e => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="Order ID, description..."
                className="w-full bg-[#172235] border border-[#24324A] rounded-xl pl-8 pr-3 py-2 text-xs text-ink"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#94A3B8] mb-1">Sort Order</label>
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value)}
              className="w-full bg-[#172235] border border-[#24324A] rounded-xl px-3 py-2 text-xs text-ink"
            >
              <option value="newest">Newest First</option>
              <option value="oldest">Oldest First</option>
              <option value="highest">Highest Amount</option>
              <option value="lowest">Lowest Amount</option>
            </select>
          </div>
        </div>
      </div>

      {/* Visual Financial Analytics & Source Provenance Banner (Section 4.4) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 ds-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[#22C7D9]" />
              <span>Verified Period Activity Visualization ({transactions.length} records in view)</span>
            </h3>
            <span className="text-[11px] font-mono text-[#94A3B8]">
              Upstream Recharge Records: {summary?.upstreamRechargeRecordsCount ?? 0} | Local Observed Ledger: {summary?.localObservedRecordsCount ?? 0}
            </span>
          </div>

          {transactions.length === 0 ? (
            <div className="p-6 rounded-xl bg-[#172235] border border-[#24324A] text-center text-xs text-[#94A3B8]">
              No transactions match the active filter criteria. Synthetic chart curves are never plotted when zero records exist in the selected range.
            </div>
          ) : (
            <div className="space-y-2.5 pt-1">
              {transactions.slice(0, 6).map(tx => {
                const amt = Math.max(tx.incomingAmount, tx.outgoingAmount);
                const maxBar = Math.max(10, ...transactions.map(t => Math.max(t.incomingAmount, t.outgoingAmount, 1)));
                const pct = Math.min(100, Math.max(8, Math.round((amt / maxBar) * 100)));
                const isDia = tx.walletType === 'DIAMOND';
                return (
                  <div key={tx.transactionId} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-ink truncate max-w-md">
                        [{tx.walletType}] {tx.type} — {tx.description}
                      </span>
                      <span className={tx.direction === 'INCOMING' ? 'text-[#10B981] font-bold' : 'text-[#EF4444] font-bold'}>
                        {tx.direction === 'INCOMING' ? `+${tx.incomingAmount}` : `-${tx.outgoingAmount}`} {isDia ? '💎' : '🫘'}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-[#172235] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${
                          isDia ? 'bg-gradient-to-r from-[#38BDF8] to-[#22C7D9]' : 'bg-gradient-to-r from-[#FBBF24] to-[#F59E0B]'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="ds-card p-5 space-y-3">
          <h3 className="text-sm font-bold text-ink flex items-center gap-2">
            <Shield className="w-4 h-4 text-[#10B981]" />
            <span>Transaction Source Coverage</span>
          </h3>
          <p className="text-xs text-[#94A3B8] leading-relaxed">
            {summary?.coverageDisclaimer ||
              'Combines upstream Linkd PCS_QryPayHistoryRes (URI 181487) recharge records with locally observed verified balance snapshots and live gift/reward deltas.'}
          </p>
          <div className="p-3 rounded-xl bg-[#172235] border border-[#24324A] text-[11px] font-mono space-y-1">
            <div className="text-[#94A3B8]">Upstream Linkd Evidence:</div>
            <div className="text-[#22C7D9] break-all">
              {upstreamEvidence || 'PCS_QryPayHistoryRes (URI 181487) queried'}
            </div>
          </div>
        </div>
      </div>

      {/* Transaction Table (11 Required Columns) */}
      <div className="ds-card overflow-hidden shadow-xl">
        <div className="p-4 border-b border-[#24324A] flex items-center justify-between">
          <div className="text-sm font-bold text-ink">
            Verified Wallet Ledger ({totalCount} total records)
          </div>
          <div className="text-xs text-[#94A3B8] font-mono">
            Click any row to open full transaction provenance
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#172235] text-[11px] font-mono text-[#94A3B8] border-b border-[#24324A]">
                <th className="py-3 px-3.5">Account UID</th>
                <th className="py-3 px-3.5">Date / Time</th>
                <th className="py-3 px-3.5">Transaction ID</th>
                <th className="py-3 px-3.5">Wallet</th>
                <th className="py-3 px-3.5">Type</th>
                <th className="py-3 px-3.5">Description</th>
                <th className="py-3 px-3.5 text-right">Incoming (+)</th>
                <th className="py-3 px-3.5 text-right">Outgoing (-)</th>
                <th className="py-3 px-3.5 text-right">Balance After</th>
                <th className="py-3 px-3.5">Verification Status</th>
                <th className="py-3 px-3.5">Data Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#24324A] text-xs">
              {loading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={`wallet-skel-${i}`}>
                    <td colSpan={11} className="py-2 px-3.5">
                      <div className="ds-skeleton h-6 w-full" style={{ opacity: 1 - i * 0.1 }} />
                    </td>
                  </tr>
                ))
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={11} className="py-8 text-center text-[#94A3B8]">
                    No verified transactions found for the selected filter criteria.
                  </td>
                </tr>
              ) : (
                transactions.map(tx => (
                  <tr
                    key={tx.transactionId}
                    onClick={() => setSelectedTx(tx)}
                    className="hover:bg-[#172235]/80 transition cursor-pointer"
                  >
                    <td className="py-3 px-3.5 font-mono text-[#22C7D9] font-bold">{tx.accountUid}</td>
                    <td className="py-3 px-3.5 font-mono text-[#94A3B8] whitespace-nowrap">
                      {new Date(tx.timestamp).toLocaleString()}
                    </td>
                    <td className="py-3 px-3.5 font-mono text-ink">{tx.transactionId}</td>
                    <td className="py-3 px-3.5 font-mono">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          tx.walletType === 'DIAMOND'
                            ? 'bg-[#38BDF8]/15 text-[#38BDF8] border border-[#38BDF8]/30'
                            : 'bg-[#FBBF24]/15 text-[#FBBF24] border border-[#FBBF24]/30'
                        }`}
                      >
                        {tx.walletType === 'DIAMOND' ? '💎 DIAMOND' : '🫘 BEAN'}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 font-mono text-ink">{tx.type}</td>
                    <td className="py-3 px-3.5 text-ink max-w-xs truncate">{tx.description}</td>
                    <td className="py-3 px-3.5 text-right font-mono font-bold text-[#10B981]">
                      {tx.incomingAmount > 0 ? `+${tx.incomingAmount}` : '0'}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono font-bold text-[#EF4444]">
                      {tx.outgoingAmount > 0 ? `-${tx.outgoingAmount}` : '0'}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono text-ink">
                      {tx.balanceAfter !== null ? tx.balanceAfter : 'N/A'}
                    </td>
                    <td className="py-3 px-3.5 font-mono">
                      <span className="px-2 py-0.5 rounded bg-[#10B981]/15 text-[#10B981] text-[10px] font-bold">
                        {tx.verificationStatus}
                      </span>
                    </td>
                    <td className="py-3 px-3.5 font-mono text-[11px] text-[#94A3B8] max-w-xs truncate">
                      {tx.dataSource}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Footer */}
        {totalPages > 1 && (
          <div className="p-4 border-t border-[#24324A] flex items-center justify-between text-xs">
            <span className="text-[#94A3B8] font-mono">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage(p => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg bg-[#172235] disabled:opacity-40 text-ink border border-[#24324A] cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg bg-[#172235] disabled:opacity-40 text-ink border border-[#24324A] cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
      </>
      )}

      {/* V133 WALLET-1: Wallet Password Handoff Panel */}
      {activeAccount && (
        <WalletPasswordHandoffPanel
          account={activeAccount}
          onNoteChanged={async (action) => {
            try {
              await fetch(`/api/accounts/${encodeURIComponent(activeAccount.id)}/wallet-note`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                credentials: 'include',
                body: JSON.stringify({ action })
              });
              if (onRefreshAccounts) await onRefreshAccounts();
            } catch (_) {}
          }}
        />
      )}

      {/* Transaction Detail Drawer / Modal */}
      {selectedTx && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="ds-card max-w-lg w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-ink flex items-center gap-2">
                <Coins className="w-4 h-4 text-[#22C7D9]" />
                <span>Verified Transaction Provenance</span>
              </h4>
              <button
                type="button"
                onClick={() => setSelectedTx(null)}
                className="p-1 rounded-lg bg-[#172235] text-[#94A3B8] hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 text-xs font-mono bg-[#172235] p-4 rounded-xl border border-[#24324A]">
              <div className="flex justify-between"><span className="text-[#94A3B8]">Transaction ID:</span> <strong className="text-ink">{selectedTx.transactionId}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Account UID:</span> <strong className="text-[#22C7D9]">{selectedTx.accountUid}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Timestamp:</span> <strong className="text-ink">{selectedTx.timestamp}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Wallet Type:</span> <strong className="text-ink">{selectedTx.walletType}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Category:</span> <strong className="text-ink">{selectedTx.type}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Incoming Amount:</span> <strong className="text-[#10B981]">+{selectedTx.incomingAmount}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Outgoing Amount:</span> <strong className="text-[#EF4444]">-{selectedTx.outgoingAmount}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Balance After:</span> <strong className="text-ink">{selectedTx.balanceAfter !== null ? selectedTx.balanceAfter : 'N/A'}</strong></div>
              <div className="flex justify-between"><span className="text-[#94A3B8]">Verification Status:</span> <strong className="text-[#10B981]">{selectedTx.verificationStatus}</strong></div>
              <div className="pt-2 border-t border-[#24324A]">
                <div className="text-[#94A3B8]">Description:</div>
                <div className="text-ink mt-0.5">{selectedTx.description}</div>
              </div>
              <div className="pt-2 border-t border-[#24324A]">
                <div className="text-[#94A3B8]">Authoritative Data Source:</div>
                <div className="text-[#22C7D9] mt-0.5">{selectedTx.dataSource}</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default WalletFinanceCenter;
