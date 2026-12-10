import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Coins,
  History,
  KeyRound,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  XCircle,
} from 'lucide-react';

export interface AccountRecoveryBotSectionProps {
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning') => void;
  onRefreshAccounts?: () => void | Promise<void>;
}

type RecoveryRunState = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED';

type RecoveryStage =
  | 'VERIFIED_ACTIVE'
  | 'RECOVERY_ELIGIBLE'
  | 'WAITING_FOR_OWNER_OTP'
  | 'SUCCESSFULLY_RECOVERED'
  | 'REAUTH_FAILED'
  | 'PROVIDER_RESTRICTED'
  | 'PENDING_MANUAL_REVIEW'
  | string;

type PriorityTier =
  | 'P1_CLEAN_UNVERIFIED'
  | 'P2_KICKED_WITH_DIAMONDS'
  | 'P3_KICKED'
  | 'P4_BANNED_EXCLUDED'
  | 'ACTIVE'
  | string;

interface RecoveryCounts {
  totalAudited: number;
  verifiedActive: number;
  recoveryEligible: number;
  waitingForOwnerOtp: number;
  successfullyRecovered: number;
  reauthFailed: number;
  providerRestricted: number;
  pendingManualReview: number;
}

interface RecoveryAccountRecord {
  accountId: string;
  bigoId?: string | null;
  nickname?: string | null;
  maskedPhone?: string | null;
  phone?: string | null;
  priorityTier: PriorityTier;
  stage: RecoveryStage;
  recordedDiamonds?: number | null;
  recordedBeans?: number | null;
  verifiedDiamonds?: number | null;
  verifiedBeans?: number | null;
  balanceVerified?: boolean;
  lastAttemptAt?: string | null;
  lastProviderResponse?: string | null;
  providerResponse?: string | null;
  requiredNextAction?: string | null;
  nextAction?: string | null;
  isBanned?: boolean;
  otpRequestedAt?: string | null;
  attemptsCount?: number;
}

interface RecoveryHistoryEvent {
  id?: string;
  timestamp: string;
  accountId: string;
  action: string;
  fromStage?: string | null;
  toStage?: string | null;
  stage?: string | null;
  providerMessage?: string | null;
  message?: string | null;
  detail?: string | null;
}

interface RecoveryBotState {
  runState: RecoveryRunState;
  counts: RecoveryCounts;
  accounts: RecoveryAccountRecord[];
  history: RecoveryHistoryEvent[];
  lastAuditedAt?: string | null;
  updatedAt?: string | null;
}

type FilterTabId =
  | 'PRIORITY_QUEUE'
  | 'WAITING_FOR_OWNER_OTP'
  | 'RECOVERY_ELIGIBLE'
  | 'SUCCESSFULLY_RECOVERED'
  | 'REAUTH_FAILED'
  | 'PROVIDER_RESTRICTED'
  | 'PENDING_MANUAL_REVIEW'
  | 'VERIFIED_ACTIVE'
  | 'ALL';

const PAGE_SIZE = 25;

const EMPTY_COUNTS: RecoveryCounts = {
  totalAudited: 0,
  verifiedActive: 0,
  recoveryEligible: 0,
  waitingForOwnerOtp: 0,
  successfullyRecovered: 0,
  reauthFailed: 0,
  providerRestricted: 0,
  pendingManualReview: 0,
};

function normalizeRunState(raw: unknown): RecoveryRunState {
  const s = String(raw || 'IDLE').toUpperCase().trim();
  if (s === 'RUNNING' || s === 'PAUSED' || s === 'STOPPED' || s === 'IDLE') return s;
  return 'IDLE';
}

function maskPhoneFallback(raw?: string | null): string {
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

function formatTimestamp(ts?: string | null): string {
  if (!ts) return '—';
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts);
    return d.toLocaleString();
  } catch {
    return String(ts);
  }
}

function isBannedRecord(rec: RecoveryAccountRecord): boolean {
  const stage = String(rec.stage || '').toUpperCase();
  const tier = String(rec.priorityTier || '').toUpperCase();
  return Boolean(
    rec.isBanned ||
      stage === 'PROVIDER_RESTRICTED' ||
      tier.startsWith('P4') ||
      tier.includes('BANNED')
  );
}

function isP1Record(rec: RecoveryAccountRecord): boolean {
  const tier = String(rec.priorityTier || '').toUpperCase();
  return tier === 'P1_CLEAN_UNVERIFIED' || tier === 'P1' || tier.startsWith('P1_');
}

function isP2Record(rec: RecoveryAccountRecord): boolean {
  const tier = String(rec.priorityTier || '').toUpperCase();
  return tier === 'P2_KICKED_WITH_DIAMONDS' || tier === 'P2' || tier.startsWith('P2_');
}

function extractBotState(rawPayload: any): RecoveryBotState {
  const root = rawPayload?.data || rawPayload?.state || rawPayload || {};
  const rawCounts = root.counts || {};
  const rawAccounts: any[] = Array.isArray(root.accounts)
    ? root.accounts
    : Array.isArray(root.items)
      ? root.items
      : [];
  const rawHistory: any[] = Array.isArray(root.history)
    ? root.history
    : Array.isArray(root.events)
      ? root.events
      : [];

  const accounts: RecoveryAccountRecord[] = rawAccounts.map((a: any) => {
    const rawStage = String(a.stage || a.status || 'PENDING_MANUAL_REVIEW').toUpperCase();
    return {
    accountId: String(a.accountId || a.id || ''),
    bigoId: a.bigoId ?? a.serverVerifiedBigoId ?? null,
    nickname: a.nickname ?? a.displayName ?? null,
    maskedPhone: a.phoneMasked || a.maskedPhone || maskPhoneFallback(a.phone || a.phoneNumber),
    phone: a.phone ?? null,
    priorityTier: String(a.priorityTier || a.priority || 'P3_KICKED').toUpperCase(),
    stage: rawStage === 'RECOVERED' ? 'SUCCESSFULLY_RECOVERED' : rawStage,
    recordedDiamonds:
      typeof a.recordedDiamonds === 'number'
        ? a.recordedDiamonds
        : typeof a.diamonds === 'number'
          ? a.diamonds
          : null,
    recordedBeans:
      typeof a.recordedBeans === 'number'
        ? a.recordedBeans
        : typeof a.beans === 'number'
          ? a.beans
          : null,
    verifiedDiamonds: typeof a.verifiedDiamonds === 'number' ? a.verifiedDiamonds : null,
    verifiedBeans: typeof a.verifiedBeans === 'number' ? a.verifiedBeans : null,
    balanceVerified: Boolean(a.balanceVerified),
    lastAttemptAt: a.lastAttemptAt ?? a.lastAttempt ?? null,
    lastProviderResponse: a.lastProviderResponse ?? a.providerResponse ?? a.lastError ?? null,
    providerResponse: a.providerResponse ?? a.lastProviderResponse ?? null,
    requiredNextAction: a.requiredNextAction ?? a.nextAction ?? null,
    nextAction: a.nextAction ?? a.requiredNextAction ?? null,
    isBanned: Boolean(a.isBanned),
    otpRequestedAt: a.otpRequestedAt ?? null,
    attemptsCount: typeof a.attemptsCount === 'number' ? a.attemptsCount : undefined,
  };
  });

  const counts: RecoveryCounts = {
    totalAudited: Number(rawCounts.totalAudited ?? accounts.length) || 0,
    verifiedActive: Number(rawCounts.verifiedActive ?? 0) || 0,
    recoveryEligible: Number(rawCounts.recoveryEligible ?? 0) || 0,
    waitingForOwnerOtp: Number(rawCounts.waitingForOwnerOtp ?? 0) || 0,
    successfullyRecovered: Number(rawCounts.successfullyRecovered ?? 0) || 0,
    reauthFailed: Number(rawCounts.reauthFailed ?? 0) || 0,
    providerRestricted: Number(rawCounts.providerRestricted ?? 0) || 0,
    pendingManualReview: Number(rawCounts.pendingManualReview ?? 0) || 0,
  };

  const history: RecoveryHistoryEvent[] = rawHistory.map((h: any, idx: number) => ({
    id: String(h.id || `${h.timestamp || 'evt'}_${h.accountId || 'sys'}_${idx}`),
    timestamp: String(h.timestamp || h.createdAt || ''),
    accountId: String(h.accountId || 'SYSTEM'),
    action: String(h.action || h.event || 'EVENT'),
    fromStage: h.fromStage ?? h.previousStage ?? null,
    toStage: h.toStage ?? h.newStage ?? h.stage ?? h.outcome ?? null,
    stage: h.stage ?? h.outcome ?? null,
    providerMessage: h.providerMessage ?? h.message ?? h.detail ?? null,
    message: h.message ?? null,
    detail: h.detail ?? null,
  }));

  return {
    runState: normalizeRunState(root.runState ?? root.status),
    counts,
    accounts,
    history,
    lastAuditedAt: root.lastAuditedAt ?? root.lastAuditAt ?? null,
    updatedAt: root.updatedAt ?? null,
  };
}

function getRunStateBadge(runState: RecoveryRunState): { label: string; className: string; dotClass: string } {
  switch (runState) {
    case 'RUNNING':
      return {
        label: 'RUNNING',
        className: 'bg-emerald-50 text-emerald-800 border-emerald-300',
        dotClass: 'bg-emerald-500 animate-pulse',
      };
    case 'PAUSED':
      return {
        label: 'PAUSED',
        className: 'bg-amber-50 text-amber-800 border-amber-300',
        dotClass: 'bg-amber-500',
      };
    case 'STOPPED':
      return {
        label: 'STOPPED',
        className: 'bg-rose-50 text-rose-800 border-rose-300',
        dotClass: 'bg-rose-500',
      };
    default:
      return {
        label: 'IDLE',
        className: 'bg-slate-100 text-slate-700 border-slate-300',
        dotClass: 'bg-slate-400',
      };
  }
}

function getPriorityBadge(tier: PriorityTier): { label: string; className: string } {
  const t = String(tier || '').toUpperCase();
  if (t === 'P1_CLEAN_UNVERIFIED' || t === 'P1' || t.startsWith('P1_')) {
    return {
      label: 'P1 Clean Unverified',
      className: 'bg-sky-50 text-sky-800 border-sky-300',
    };
  }
  if (t === 'P2_KICKED_WITH_DIAMONDS' || t === 'P2' || t.startsWith('P2_')) {
    return {
      label: 'P2 Kicked + 💎',
      className: 'bg-amber-50 text-amber-900 border-amber-300',
    };
  }
  if (t === 'P3_KICKED' || t === 'P3' || t.startsWith('P3_')) {
    return {
      label: 'P3 Kicked',
      className: 'bg-indigo-50 text-indigo-800 border-indigo-300',
    };
  }
  if (t.startsWith('P4') || t.includes('BANNED')) {
    return {
      label: 'P4 Banned — Excluded',
      className: 'bg-rose-50 text-rose-800 border-rose-300',
    };
  }
  return {
    label: 'Active',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  };
}

function getStageBadge(stage: RecoveryStage): { label: string; className: string } {
  const s = String(stage || '').toUpperCase();
  switch (s) {
    case 'VERIFIED_ACTIVE':
      return { label: 'Verified Active', className: 'bg-emerald-50 text-emerald-800 border-emerald-300' };
    case 'SUCCESSFULLY_RECOVERED':
      return { label: 'Successfully Recovered', className: 'bg-teal-50 text-teal-800 border-teal-300' };
    case 'RECOVERY_ELIGIBLE':
      return { label: 'Recovery Eligible', className: 'bg-indigo-50 text-indigo-800 border-indigo-300' };
    case 'WAITING_FOR_OWNER_OTP':
      return { label: 'Waiting for Owner OTP', className: 'bg-amber-50 text-amber-900 border-amber-300' };
    case 'REAUTH_FAILED':
      return { label: 'Reauthentication Failed', className: 'bg-orange-50 text-orange-900 border-orange-300' };
    case 'PROVIDER_RESTRICTED':
      return { label: 'Provider Restricted', className: 'bg-rose-50 text-rose-800 border-rose-300' };
    case 'PENDING_MANUAL_REVIEW':
      return { label: 'Pending Manual Review', className: 'bg-purple-50 text-purple-800 border-purple-300' };
    default:
      return { label: s.replace(/_/g, ' '), className: 'bg-slate-100 text-slate-700 border-slate-300' };
  }
}

export const AccountRecoveryBotSection: React.FC<AccountRecoveryBotSectionProps> = ({
  onNotification,
  onRefreshAccounts,
}) => {
  const [botState, setBotState] = useState<RecoveryBotState>({
    runState: 'IDLE',
    counts: EMPTY_COUNTS,
    accounts: [],
    history: [],
    lastAuditedAt: null,
    updatedAt: null,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [controlBusy, setControlBusy] = useState<string | null>(null);
  const [rowBusy, setRowBusy] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  // Filters, search, pagination
  const [activeFilter, setActiveFilter] = useState<FilterTabId>('PRIORITY_QUEUE');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [page, setPage] = useState<number>(1);
  const [showFullPhones, setShowFullPhones] = useState<boolean>(false);

  // Per-row inline OTP code state
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [otpExpandedRows, setOtpExpandedRows] = useState<Record<string, boolean>>({});

  // Collapsible history log
  const [historyOpen, setHistoryOpen] = useState<boolean>(true);

  // AbortController ref for clean fetch & polling hygiene
  const fetchAbortRef = useRef<AbortController | null>(null);
  const pollInFlightRef = useRef<boolean>(false);

  const fetchState = useCallback(
    async (silent = false) => {
      if (silent && pollInFlightRef.current) return;
      if (!silent) {
        fetchAbortRef.current?.abort();
      }
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      pollInFlightRef.current = true;
      if (!silent) setLoading(true);
      try {
        const res = await fetch('/api/recovery-bot/state', {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          throw new Error(errText || `HTTP ${res.status}`);
        }
        const json = await res.json();
        const parsed = extractBotState(json);
        setBotState(parsed);
        setError(null);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        const msg = err?.message || 'Failed to load Account Recovery Bot state.';
        if (!silent) setError(msg);
      } finally {
        pollInFlightRef.current = false;
        if (!silent) setLoading(false);
      }
    },
    []
  );

  // Initial load + unmount abort
  useEffect(() => {
    fetchState(false);
    return () => {
      fetchAbortRef.current?.abort();
    };
  }, [fetchState]);

  // Poll every 10s ONLY while runState === 'RUNNING' and document is visible
  useEffect(() => {
    if (botState.runState !== 'RUNNING') return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const startTimer = () => {
      if (timer) clearInterval(timer);
      timer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        fetchState(true);
      }, 10000);
    };

    const handleVisibilityChange = () => {
      if (typeof document === 'undefined') return;
      if (document.hidden) {
        if (timer) {
          clearInterval(timer);
          timer = null;
        }
      } else {
        fetchState(true);
        startTimer();
      }
    };

    if (typeof document === 'undefined' || !document.hidden) {
      startTimer();
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [botState.runState, fetchState]);

  // Reset pagination when filter or search changes
  useEffect(() => {
    setPage(1);
  }, [activeFilter, searchQuery]);

  // Global bot control actions
  const runControlAction = async (
    actionKey: 'audit' | 'start' | 'pause' | 'resume' | 'stop',
    endpoint: string,
    successLabel: string
  ) => {
    setControlBusy(actionKey);
    setError(null);
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        const msg = json?.error || json?.message || `Action failed (HTTP ${res.status})`;
        setError(msg);
        onNotification?.(msg, 'warning');
      } else {
        if (json?.state || json?.data || json?.counts || Array.isArray(json?.accounts)) {
          setBotState(extractBotState(json));
        } else {
          await fetchState(true);
        }
        onNotification?.(json?.message || successLabel, 'success');
      }
    } catch (err: any) {
      const msg = err?.message || `Failed to run ${actionKey}`;
      setError(msg);
      onNotification?.(msg, 'warning');
    } finally {
      setControlBusy(null);
    }
  };

  // Per-account action helper
  const setAccountBusy = (accountId: string, action: string | null) => {
    setRowBusy(prev => {
      if (!action) {
        const next = { ...prev };
        delete next[accountId];
        return next;
      }
      return { ...prev, [accountId]: action };
    });
  };

  const handleValidateSession = async (acc: RecoveryAccountRecord) => {
    if (isBannedRecord(acc)) return;
    setAccountBusy(acc.accountId, 'validate');
    try {
      const res = await fetch(
        `/api/recovery-bot/account/${encodeURIComponent(acc.accountId)}/validate`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        onNotification?.(
          json?.error || json?.message || `Session validation failed for ${acc.accountId}.`,
          'warning'
        );
      } else {
        onNotification?.(
          json?.message || `Validated session for ${acc.accountId}.`,
          'success'
        );
        await onRefreshAccounts?.();
      }
      if (json?.state || json?.data?.counts) {
        setBotState(extractBotState(json));
      } else {
        await fetchState(true);
      }
    } catch (err: any) {
      onNotification?.(`Validation error: ${err?.message || 'Network error'}`, 'warning');
    } finally {
      setAccountBusy(acc.accountId, null);
    }
  };

  const handleRequestOtp = async (acc: RecoveryAccountRecord) => {
    if (isBannedRecord(acc)) return;
    setAccountBusy(acc.accountId, 'request-otp');
    try {
      const res = await fetch(
        `/api/recovery-bot/account/${encodeURIComponent(acc.accountId)}/request-otp`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        onNotification?.(
          json?.error || json?.message || `OTP request failed for ${acc.accountId}.`,
          'warning'
        );
      } else {
        setOtpExpandedRows(prev => ({ ...prev, [acc.accountId]: true }));
        onNotification?.(
          json?.message || `Official SMS OTP requested for ${acc.accountId}. Enter the code once received.`,
          'info'
        );
      }
      if (json?.state || json?.data?.counts) {
        setBotState(extractBotState(json));
      } else {
        await fetchState(true);
      }
    } catch (err: any) {
      onNotification?.(`OTP request error: ${err?.message || 'Network error'}`, 'warning');
    } finally {
      setAccountBusy(acc.accountId, null);
    }
  };

  const handleSubmitOtp = async (acc: RecoveryAccountRecord) => {
    if (isBannedRecord(acc)) return;
    const otpCode = (otpInputs[acc.accountId] || '').trim();
    if (!otpCode) {
      onNotification?.('Please enter the SMS OTP code first.', 'warning');
      return;
    }
    setAccountBusy(acc.accountId, 'submit-otp');
    try {
      const res = await fetch(
        `/api/recovery-bot/account/${encodeURIComponent(acc.accountId)}/submit-otp`,
        {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ otpCode }),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json?.success === false) {
        onNotification?.(
          json?.error || json?.message || `OTP verification failed for ${acc.accountId}.`,
          'warning'
        );
      } else {
        setOtpInputs(prev => ({ ...prev, [acc.accountId]: '' }));
        setOtpExpandedRows(prev => ({ ...prev, [acc.accountId]: false }));
        onNotification?.(
          json?.message || `OTP submitted and account ${acc.accountId} recovered.`,
          'success'
        );
        await onRefreshAccounts?.();
      }
      if (json?.state || json?.data?.counts) {
        setBotState(extractBotState(json));
      } else {
        await fetchState(true);
      }
    } catch (err: any) {
      onNotification?.(`OTP submission error: ${err?.message || 'Network error'}`, 'warning');
    } finally {
      setAccountBusy(acc.accountId, null);
    }
  };

  // Filtered accounts
  const filteredAccounts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return botState.accounts.filter(acc => {
      const stage = String(acc.stage || '').toUpperCase();
      switch (activeFilter) {
        case 'PRIORITY_QUEUE':
          if (!(isP1Record(acc) || isP2Record(acc)) || isBannedRecord(acc)) return false;
          break;
        case 'WAITING_FOR_OWNER_OTP':
          if (stage !== 'WAITING_FOR_OWNER_OTP') return false;
          break;
        case 'RECOVERY_ELIGIBLE':
          if (stage !== 'RECOVERY_ELIGIBLE' && stage !== 'VALIDATING_SESSION') return false;
          break;
        case 'SUCCESSFULLY_RECOVERED':
          if (stage !== 'SUCCESSFULLY_RECOVERED') return false;
          break;
        case 'REAUTH_FAILED':
          if (stage !== 'REAUTH_FAILED') return false;
          break;
        case 'PROVIDER_RESTRICTED':
          if (!isBannedRecord(acc)) return false;
          break;
        case 'PENDING_MANUAL_REVIEW':
          if (stage !== 'PENDING_MANUAL_REVIEW') return false;
          break;
        case 'VERIFIED_ACTIVE':
          if (stage !== 'VERIFIED_ACTIVE') return false;
          break;
        case 'ALL':
        default:
          break;
      }

      if (!q) return true;
      const haystack = [
        acc.accountId,
        acc.bigoId,
        acc.nickname,
        acc.maskedPhone,
        acc.lastProviderResponse,
        acc.providerResponse,
        acc.requiredNextAction,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [botState.accounts, activeFilter, searchQuery]);

  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedAccounts = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredAccounts.slice(start, start + PAGE_SIZE);
  }, [filteredAccounts, safePage]);

  const priorityQueueCount = useMemo(
    () => botState.accounts.filter(a => (isP1Record(a) || isP2Record(a)) && !isBannedRecord(a)).length,
    [botState.accounts]
  );

  const runBadge = getRunStateBadge(botState.runState);

  const kpiCards: Array<{
    label: string;
    value: number;
    accentClass: string;
    borderClass: string;
    filterTarget?: FilterTabId;
  }> = [
    {
      label: 'Total Accounts Audited',
      value: botState.counts.totalAudited,
      accentClass: 'text-ink',
      borderClass: 'border-slate-200',
      filterTarget: 'ALL',
    },
    {
      label: 'Verified Active',
      value: botState.counts.verifiedActive,
      accentClass: 'text-emerald-700',
      borderClass: 'border-emerald-200',
      filterTarget: 'VERIFIED_ACTIVE',
    },
    {
      label: 'Recovery Eligible',
      value: botState.counts.recoveryEligible,
      accentClass: 'text-indigo-700',
      borderClass: 'border-indigo-200',
      filterTarget: 'RECOVERY_ELIGIBLE',
    },
    {
      label: 'Waiting for Owner OTP',
      value: botState.counts.waitingForOwnerOtp,
      accentClass: 'text-amber-700',
      borderClass: 'border-amber-200',
      filterTarget: 'WAITING_FOR_OWNER_OTP',
    },
    {
      label: 'Successfully Recovered',
      value: botState.counts.successfullyRecovered,
      accentClass: 'text-teal-700',
      borderClass: 'border-teal-200',
      filterTarget: 'SUCCESSFULLY_RECOVERED',
    },
    {
      label: 'Reauthentication Failed',
      value: botState.counts.reauthFailed,
      accentClass: 'text-orange-700',
      borderClass: 'border-orange-200',
      filterTarget: 'REAUTH_FAILED',
    },
    {
      label: 'Provider Restricted',
      value: botState.counts.providerRestricted,
      accentClass: 'text-rose-700',
      borderClass: 'border-rose-200',
      filterTarget: 'PROVIDER_RESTRICTED',
    },
    {
      label: 'Pending Manual Review',
      value: botState.counts.pendingManualReview,
      accentClass: 'text-purple-700',
      borderClass: 'border-purple-200',
      filterTarget: 'PENDING_MANUAL_REVIEW',
    },
  ];

  const filterTabs: Array<{ id: FilterTabId; label: string; count: number }> = [
    { id: 'PRIORITY_QUEUE', label: 'Priority Queue (P1 + P2)', count: priorityQueueCount },
    { id: 'WAITING_FOR_OWNER_OTP', label: 'Waiting for OTP', count: botState.counts.waitingForOwnerOtp },
    { id: 'RECOVERY_ELIGIBLE', label: 'Recovery Eligible', count: botState.counts.recoveryEligible },
    { id: 'SUCCESSFULLY_RECOVERED', label: 'Recovered', count: botState.counts.successfullyRecovered },
    { id: 'REAUTH_FAILED', label: 'Failed', count: botState.counts.reauthFailed },
    { id: 'PROVIDER_RESTRICTED', label: 'Provider Restricted (Banned)', count: botState.counts.providerRestricted },
    { id: 'PENDING_MANUAL_REVIEW', label: 'Manual Review', count: botState.counts.pendingManualReview },
    { id: 'VERIFIED_ACTIVE', label: 'Verified Active', count: botState.counts.verifiedActive },
    { id: 'ALL', label: 'All', count: botState.accounts.length },
  ];

  return (
    <div className="space-y-6">
      {/* Header & Global Controls */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-sm shrink-0">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-xl font-black text-ink tracking-tight">
                  Account Recovery Bot
                </h2>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                  <ShieldAlert className="w-3 h-3" />
                  ISOLATED FROM ACCOUNT CREATION BOT
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${runBadge.className}`}
                >
                  <span className={`w-2 h-2 rounded-full ${runBadge.dotClass}`} />
                  {runBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1">
                Safe, owner-verified session recovery and audit queue. Completely separate from the stopped Account Creation Bot.
                {botState.lastAuditedAt && (
                  <span className="ml-2 font-mono text-slate-500">
                    · Last audit: {formatTimestamp(botState.lastAuditedAt)}
                  </span>
                )}
              </p>
            </div>
          </div>

          {/* Safe Persisted Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => runControlAction('audit', '/api/recovery-bot/audit', 'Local account recovery audit completed.')}
              disabled={controlBusy !== null}
              className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Activity className={`w-3.5 h-3.5 ${controlBusy === 'audit' ? 'animate-spin' : ''}`} />
              <span>Run Local Audit</span>
            </button>

            <button
              type="button"
              onClick={() => runControlAction('start', '/api/recovery-bot/start', 'Account Recovery Bot started.')}
              disabled={controlBusy !== null || botState.runState === 'RUNNING'}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Start Recovery</span>
            </button>

            <button
              type="button"
              onClick={() => runControlAction('pause', '/api/recovery-bot/pause', 'Account Recovery Bot paused.')}
              disabled={controlBusy !== null || botState.runState !== 'RUNNING'}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Pause className="w-3.5 h-3.5" />
              <span>Pause</span>
            </button>

            <button
              type="button"
              onClick={() => runControlAction('resume', '/api/recovery-bot/resume', 'Account Recovery Bot resumed.')}
              disabled={controlBusy !== null || botState.runState !== 'PAUSED'}
              className="px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              <span>Resume</span>
            </button>

            <button
              type="button"
              onClick={() => runControlAction('stop', '/api/recovery-bot/stop', 'Account Recovery Bot stopped.')}
              disabled={controlBusy !== null || botState.runState === 'STOPPED' || botState.runState === 'IDLE'}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Stop</span>
            </button>

            <button
              type="button"
              onClick={() => fetchState(false)}
              disabled={loading || controlBusy !== null}
              className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-indigo-600' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Safety Notice Banner */}
        <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-xs leading-relaxed font-medium">
            Each account operates in an independent session. Banned accounts are never retried. SMS OTP is requested only when you explicitly trigger verification for an individual account.
          </p>
        </div>

        {error && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            <div className="flex items-center gap-2">
              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span className="font-medium">{error}</span>
            </div>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-rose-700 hover:text-rose-900 font-bold px-2 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}
      </div>

      {/* 8 Exact KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {kpiCards.map(card => (
          <button
            key={card.label}
            type="button"
            onClick={() => card.filterTarget && setActiveFilter(card.filterTarget)}
            className={`text-left p-4 rounded-2xl bg-white border ${card.borderClass} shadow-sm hover:shadow-md transition cursor-pointer`}
          >
            <div className="text-[11px] font-semibold text-slate-600">{card.label}</div>
            <div className={`text-2xl font-black font-mono mt-1 ${card.accentClass}`}>
              {card.value}
            </div>
          </button>
        ))}
      </div>

      {/* Filter Pills + Search + Table */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
        {/* Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {filterTabs.map(tab => {
            const isActive = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  isActive
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                    isActive
                      ? 'bg-white/20 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Search & Pagination Meta */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              placeholder="Search by account ID, phone number, or provider response..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-300 text-xs text-ink placeholder-slate-400 focus:outline-none focus:border-indigo-500"
            />
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 font-mono">
            <button
              type="button"
              onClick={() => setShowFullPhones(v => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-sans font-bold border transition cursor-pointer ${
                showFullPhones
                  ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                  : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
              }`}
              title="Toggle between masked and full phone numbers (Admin only)"
            >
              {showFullPhones ? 'Hide Full Numbers' : 'Show Full Numbers'}
            </button>
            <span>
              Showing {paginatedAccounts.length} of {filteredAccounts.length} account(s)
            </span>
            {botState.runState === 'RUNNING' && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-sans font-semibold">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Live 10s poll
              </span>
            )}
          </div>
        </div>

        {/* Per-Account Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs min-w-[1100px]">
            <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-600 font-bold">
              <tr>
                <th className="py-3 px-3">Account ID &amp; Masked Phone</th>
                <th className="py-3 px-3">Priority Tier</th>
                <th className="py-3 px-3">Balances (Recorded vs Verified)</th>
                <th className="py-3 px-3">Current Stage</th>
                <th className="py-3 px-3">Last Attempt &amp; Provider Response</th>
                <th className="py-3 px-3">Required Next Action</th>
                <th className="py-3 px-3 text-right">Individual Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {loading && botState.accounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 text-xs">
                    Loading Account Recovery Bot state...
                  </td>
                </tr>
              ) : paginatedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500 text-xs">
                    No accounts match the current filter. Click <strong>Run Local Audit</strong> to scan accounts.
                  </td>
                </tr>
              ) : (
                paginatedAccounts.map(acc => {
                  const banned = isBannedRecord(acc);
                  const isP1 = isP1Record(acc);
                  const stage = String(acc.stage || '').toUpperCase();
                  const busyAction = rowBusy[acc.accountId];
                  const priorityBadge = getPriorityBadge(acc.priorityTier);
                  const stageBadge = getStageBadge(acc.stage);
                  const canRequestOtp =
                    !banned &&
                    (stage === 'RECOVERY_ELIGIBLE' ||
                      stage === 'WAITING_FOR_OWNER_OTP' ||
                      stage === 'REAUTH_FAILED');
                  const showOtpInput =
                    !banned &&
                    (stage === 'WAITING_FOR_OWNER_OTP' || Boolean(otpExpandedRows[acc.accountId]));
                  const providerText = acc.lastProviderResponse || acc.providerResponse || '—';
                  const nextActionText = acc.requiredNextAction || acc.nextAction || '—';

                  return (
                    <tr key={acc.accountId} className="hover:bg-slate-50 transition">
                      {/* 1. Account ID & Phone */}
                      <td className="py-3 px-3">
                        <div className="font-mono font-bold text-ink">{acc.accountId}</div>
                        <div className="text-[11px] font-mono text-slate-600 mt-0.5 select-all">
                          {showFullPhones && acc.phone
                            ? acc.phone
                            : (acc.maskedPhone || maskPhoneFallback(acc.phone))}
                        </div>
                        {(acc.bigoId || acc.nickname) && (
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {acc.nickname ? `${acc.nickname} ` : ''}
                            {acc.bigoId ? `@${acc.bigoId}` : ''}
                          </div>
                        )}
                      </td>

                      {/* 2. Priority Tier */}
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${priorityBadge.className}`}
                        >
                          {priorityBadge.label}
                        </span>
                      </td>

                      {/* 3. Recorded vs Verified Balances */}
                      <td className="py-3 px-3">
                        <div className="space-y-1 font-mono text-[11px]">
                          <div className="flex items-center gap-1.5 text-slate-800">
                            <Coins className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                            <span>
                              {acc.balanceVerified && acc.verifiedDiamonds !== null && acc.verifiedDiamonds !== undefined
                                ? `${acc.verifiedDiamonds} 💎`
                                : acc.recordedDiamonds !== null && acc.recordedDiamonds !== undefined
                                  ? `${acc.recordedDiamonds} 💎`
                                  : '— 💎'}
                            </span>
                            <span className="text-slate-400">/</span>
                            <span>
                              {acc.balanceVerified && acc.verifiedBeans !== null && acc.verifiedBeans !== undefined
                                ? `${acc.verifiedBeans} 🫘`
                                : acc.recordedBeans !== null && acc.recordedBeans !== undefined
                                  ? `${acc.recordedBeans} 🫘`
                                  : '— 🫘'}
                            </span>
                          </div>
                          <div>
                            {acc.balanceVerified ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-sans font-semibold">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Verified
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10px] font-sans font-semibold">
                                Recorded
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 4. Current Stage */}
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${stageBadge.className}`}
                        >
                          {stageBadge.label}
                        </span>
                      </td>

                      {/* 5. Last Attempt & Provider Response */}
                      <td className="py-3 px-3 max-w-[260px]">
                        <div className="flex items-center gap-1 text-[10px] font-mono text-slate-500">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{formatTimestamp(acc.lastAttemptAt)}</span>
                        </div>
                        <div
                          className="text-[11px] text-slate-700 mt-1 truncate"
                          title={providerText}
                        >
                          {providerText}
                        </div>
                      </td>

                      {/* 6. Required Next Action */}
                      <td className="py-3 px-3 max-w-[200px]">
                        <span className="text-[11px] font-medium text-slate-700">
                          {nextActionText}
                        </span>
                      </td>

                      {/* 7. Individual Actions */}
                      <td className="py-3 px-3 text-right">
                        {banned ? (
                          <span
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 border border-rose-200 text-[11px] font-bold cursor-not-allowed select-none"
                            title="Provider-restricted accounts are permanently excluded from retries."
                          >
                            <Ban className="w-3.5 h-3.5 text-rose-600" />
                            <span>Banned — Official BIGO Support Only</span>
                          </span>
                        ) : (
                          <div className="flex flex-col items-end gap-2">
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {isP1 && stage !== 'VERIFIED_ACTIVE' && (
                                <button
                                  type="button"
                                  onClick={() => handleValidateSession(acc)}
                                  disabled={Boolean(busyAction)}
                                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  {busyAction === 'validate' ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <ShieldCheck className="w-3 h-3" />
                                  )}
                                  <span>Validate Session</span>
                                </button>
                              )}

                              {canRequestOtp && (
                                <button
                                  type="button"
                                  onClick={() => handleRequestOtp(acc)}
                                  disabled={Boolean(busyAction)}
                                  className="px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  {busyAction === 'request-otp' ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <Send className="w-3 h-3" />
                                  )}
                                  <span>Send Official OTP</span>
                                </button>
                              )}

                              {!isP1 && !canRequestOtp && stage === 'VERIFIED_ACTIVE' && (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200 text-[11px] font-semibold">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Active
                                </span>
                              )}
                            </div>

                            {showOtpInput && (
                              <div className="flex items-center justify-end gap-1.5">
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={otpInputs[acc.accountId] || ''}
                                  onChange={e =>
                                    setOtpInputs(prev => ({
                                      ...prev,
                                      [acc.accountId]: e.target.value,
                                    }))
                                  }
                                  onKeyDown={e => {
                                    if (e.key === 'Enter' && !busyAction) {
                                      handleSubmitOtp(acc);
                                    }
                                  }}
                                  placeholder="OTP code"
                                  className="w-28 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-xs font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:border-indigo-500"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleSubmitOtp(acc)}
                                  disabled={Boolean(busyAction) || !(otpInputs[acc.accountId] || '').trim()}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                >
                                  {busyAction === 'submit-otp' ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    <KeyRound className="w-3 h-3" />
                                  )}
                                  <span>Submit OTP</span>
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filteredAccounts.length > PAGE_SIZE && (
          <div className="flex items-center justify-between pt-2">
            <div className="text-xs text-slate-600 font-mono">
              Page {safePage} of {totalPages} ({PAGE_SIZE} rows/page)
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage(p => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>
              <button
                type="button"
                onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold flex items-center gap-1 cursor-pointer disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Recovery History Log Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <button
          type="button"
          onClick={() => setHistoryOpen(prev => !prev)}
          className="w-full px-5 py-4 flex items-center justify-between bg-slate-50 hover:bg-slate-100 border-b border-slate-200 transition cursor-pointer"
        >
          <div className="flex items-center gap-2">
            <History className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Recovery History Log</h3>
            <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-mono font-bold">
              {botState.history.length} event(s)
            </span>
          </div>
          {historyOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-500" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-500" />
          )}
        </button>

        {historyOpen && (
          <div className="max-h-72 overflow-y-auto">
            {botState.history.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No recovery history events recorded yet.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-600 font-bold sticky top-0">
                  <tr>
                    <th className="py-2.5 px-4">Timestamp</th>
                    <th className="py-2.5 px-4">Account ID</th>
                    <th className="py-2.5 px-4">Action</th>
                    <th className="py-2.5 px-4">Stage Transition</th>
                    <th className="py-2.5 px-4">Provider Message</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-mono text-[11px]">
                  {botState.history.map((evt, idx) => {
                    const transition =
                      evt.fromStage && evt.toStage
                        ? `${evt.fromStage} → ${evt.toStage}`
                        : evt.toStage || evt.stage || '—';
                    const msg = evt.providerMessage || evt.message || evt.detail || '—';
                    return (
                      <tr key={evt.id || `${evt.timestamp}_${idx}`} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {formatTimestamp(evt.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 font-bold text-slate-900 whitespace-nowrap">
                          {evt.accountId}
                        </td>
                        <td className="py-2.5 px-4 text-indigo-700 font-semibold whitespace-nowrap">
                          {evt.action}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {transition}
                        </td>
                        <td className="py-2.5 px-4 font-sans text-slate-700 max-w-md truncate" title={msg}>
                          {msg}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AccountRecoveryBotSection;
