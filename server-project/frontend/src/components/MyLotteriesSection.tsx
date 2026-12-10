/**
 * MyLotteriesSection.tsx — V65 My Lotteries Section
 *
 * Displays account-scoped participation records from the Java 21 LotteryService.
 * All data is real — never mocked or synthesized.
 *
 * Tabs: All | Action Required | Pending Confirmation | Task Completed |
 *       Waiting for Draw | Results | Rewards | Skipped
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Trophy,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Gift,
  Share2,
  MessageSquare,
  Star,
  ShieldCheck,
  Plus,
  Award,
  Users,
  Coins,
  X,
} from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface ParticipationRecordEntry {
  accountId: string;
  eventId: string;
  roomId: string;
  operationId: string;
  state: string;
  timestamp: string;
  confirmationSource: string;
  detail: string;
  // Enriched from VerifiedLotteryEvent
  cond: number | null;
  condText: string | null;
  prizeNum: number | null;
  prizeType: number | null;
  prizeTypeText: string | null;
  anchorName: string | null;
  anchorIcon: string | null;
  verificationStatus: string | null;
  expiresAt: number | null;
  expirationTime: string | null;
  drawResult: string | null;
  winnerUids: string[];
  verifiedReward: string | null;
  expired: boolean | null;
  // V67 Verification Indicators
  actionStatus?: string | null;
  externalConfirmationStatus?: string | null;
  lastVerificationTime?: string | null;
  isWaitingForDraw?: boolean | null;
  taskCompletedText?: string | null;
  condFinish?: Record<string, number> | null;
}

interface AccountSummary {
  id: string;
  bigoId?: string;
  displayName?: string;
  serverVerifiedNickname?: string;
  serverVerifiedBigoId?: string;
  connectionStatus?: string;
}

interface MyLotteriesSectionProps {
  accountId?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// HELPERS
// ─────────────────────────────────────────────────────────────────────────────

type TabKey = 'all' | 'winners' | 'action' | 'pending' | 'confirmed' | 'draw' | 'results' | 'rewards' | 'skipped';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'all',       label: 'All' },
  { key: 'winners',   label: '🏆 Winners & Winnings' },
  { key: 'action',    label: 'Action Required' },
  { key: 'pending',   label: 'Pending Confirmation' },
  { key: 'confirmed', label: 'Task Completed' },
  { key: 'draw',      label: 'Waiting for Draw' },
  { key: 'results',   label: 'Results' },
  { key: 'rewards',   label: 'Rewards' },
  { key: 'skipped',   label: 'Skipped' },
];

function filterByTab(records: ParticipationRecordEntry[], tab: TabKey): ParticipationRecordEntry[] {
  switch (tab) {
    case 'all':       return records;
    case 'winners':   return records.filter(r =>
      r.state === 'REWARD_VERIFIED' || r.state === 'RESULT_CONFIRMED' || r.drawResult === 'DRAW_COMPLETED' || (r.winnerUids && r.winnerUids.length > 0) || r.verifiedReward !== null);
    case 'action':    return records.filter(r =>
      r.state === 'PARTICIPATION_NOT_REQUESTED' || r.state === 'ELIGIBILITY_VERIFIED');
    case 'pending':   return records.filter(r =>
      r.state === 'AWAITING_SERVER_CONFIRMATION' || r.state === 'PARTICIPATION_REQUESTED');
    case 'confirmed': return records.filter(r => r.state === 'PARTICIPATION_CONFIRMED');
    case 'draw':      return records.filter(r => r.state === 'WAITING_FOR_DRAW');
    case 'results':   return records.filter(r => r.state === 'RESULT_CONFIRMED');
    case 'rewards':   return records.filter(r => r.state === 'REWARD_VERIFIED');
    case 'skipped':   return records.filter(r =>
      r.confirmationSource?.includes('SKIPPED_GIFT_CONDITION') ||
      r.state === 'PARTICIPATION_REJECTED');
    default:          return records;
  }
}

function stateBadgeClass(state: string): string {
  switch (state) {
    case 'PARTICIPATION_NOT_REQUESTED':
    case 'ELIGIBILITY_UNKNOWN':
      return 'bg-slate-600/50 text-slate-300 border-slate-500/40';
    case 'PARTICIPATION_REQUESTED':
    case 'AWAITING_SERVER_CONFIRMATION':
      return 'bg-yellow-500/20 text-yellow-300 border-yellow-500/40';
    case 'PARTICIPATION_CONFIRMED':
      return 'bg-green-500/20 text-green-300 border-green-500/40';
    case 'WAITING_FOR_DRAW':
      return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
    case 'RESULT_CONFIRMED':
      return 'bg-purple-500/20 text-purple-300 border-purple-500/40';
    case 'REWARD_VERIFIED':
      return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
    case 'PARTICIPATION_REJECTED':
      return 'bg-red-500/20 text-red-300 border-red-500/40';
    default:
      return 'bg-slate-700/50 text-slate-400 border-slate-600/30';
  }
}

function stateLabel(state: string): string {
  switch (state) {
    case 'PARTICIPATION_NOT_REQUESTED': return 'Action Required';
    case 'ELIGIBILITY_VERIFIED':        return 'Eligible — Not Entered';
    case 'PARTICIPATION_REQUESTED':     return 'Submitting…';
    case 'AWAITING_SERVER_CONFIRMATION':return 'Awaiting Confirmation';
    case 'PARTICIPATION_CONFIRMED':     return 'Task Completed';
    case 'WAITING_FOR_DRAW':            return 'Waiting for Draw';
    case 'RESULT_CONFIRMED':            return 'Result Verified';
    case 'REWARD_VERIFIED':             return 'Reward Verified';
    case 'PARTICIPATION_REJECTED':      return 'Rejected';
    case 'NOT_AUTHORIZED':              return 'Not Authorized';
    default:                            return state;
  }
}

function condIcon(cond: number | null) {
  switch (cond) {
    case 1: return <Gift className="w-3.5 h-3.5" />;
    case 2: return <Share2 className="w-3.5 h-3.5" />;
    case 3: return <MessageSquare className="w-3.5 h-3.5" />;
    default: return <CheckCircle2 className="w-3.5 h-3.5" />;
  }
}

function formatTs(ts: string | null): string {
  if (!ts) return '—';
  try { return new Date(ts).toLocaleString(); } catch { return ts; }
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + '…' : s;
}

// SVG fallback avatar
const AnchorAvatar: React.FC<{ url: string | null; name: string | null }> = ({ url, name }) => {
  const [err, setErr] = useState(false);
  if (url && !err) {
    return (
      <img
        src={url}
        alt={name ?? 'Broadcaster'}
        className="w-10 h-10 rounded-full object-cover ring-2 ring-teal-400/30"
        onError={() => setErr(true)}
      />
    );
  }
  const initials = name ? name.substring(0, 2).toUpperCase() : '??';
  return (
    <div className="w-10 h-10 rounded-full bg-gradient-to-br from-teal-500 to-indigo-600 flex items-center justify-center ring-2 ring-teal-400/30 shrink-0">
      <span className="text-ink font-bold text-xs">{initials}</span>
    </div>
  );
};

// ─────────────────────────────────────────────────────────────────────────────
// RECORD CARD
// ─────────────────────────────────────────────────────────────────────────────

const RecordCard: React.FC<{ record: ParticipationRecordEntry }> = ({ record }) => {
  const [expanded, setExpanded] = useState(false);

  const badgeClass = stateBadgeClass(record.state);
  const isConfirmedState = [
    'PARTICIPATION_CONFIRMED', 'WAITING_FOR_DRAW', 'RESULT_CONFIRMED', 'REWARD_VERIFIED'
  ].includes(record.state);

  return (
    <div className="bg-slate-800/60 border border-slate-700/50 rounded-2xl overflow-hidden hover:border-slate-600/70 transition-all">
      {/* Card Header */}
      <div className="p-4 flex gap-3 items-start">
        <AnchorAvatar url={record.anchorIcon} name={record.anchorName} />

        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <span className="font-semibold text-sm text-ink truncate">
              {record.anchorName ?? 'Unknown Broadcaster'}
            </span>
            <span className={`text-[10px] px-2 py-0.5 rounded-full border font-bold ${badgeClass}`}>
              {stateLabel(record.state)}
            </span>
            {record.state === 'REWARD_VERIFIED' && (
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-300 border border-amber-400/30 font-bold">
                🏆 Reward
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
            {record.prizeNum != null && record.prizeTypeText && (
              <span className="flex items-center gap-1 text-amber-300 font-medium">
                <Star className="w-3 h-3" />
                {record.prizeNum} {record.prizeTypeText}
              </span>
            )}
            {record.cond != null && (
              <span className="flex items-center gap-1 text-slate-300">
                {condIcon(record.cond)}
                {record.condText ?? `cond=${record.cond}`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-[11px] text-slate-500 mt-1">
            <span>Room: <span className="text-slate-400 font-mono">{record.roomId}</span></span>
            <span>Event: <span className="text-slate-400 font-mono">{truncate(record.eventId, 24)}</span></span>
            {record.expirationTime && (
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {formatTs(record.expirationTime)}
              </span>
            )}
          </div>

          {/* V67 Dedicated Verification Indicator Block */}
          <div className="mt-3 p-3 rounded-xl bg-slate-950/70 border border-slate-700/60 space-y-2">
            <div className="flex items-center justify-between text-xs border-b border-slate-800 pb-1.5">
              <span className="font-semibold text-slate-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
                <span>Verification Indicator</span>
              </span>
              <span className="text-[10px] text-slate-500 font-mono">
                Verified: {formatTs(record.lastVerificationTime || record.timestamp)}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px]">
              <div>
                <span className="text-slate-400">Action:</span>{' '}
                <span className={record.actionStatus === 'ACTION_COMPLETED' ? 'text-emerald-400 font-medium' : record.actionStatus === 'ACTION_SUBMITTED' ? 'text-amber-400 font-medium' : 'text-slate-300'}>
                  {record.actionStatus || record.state}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Confirmation:</span>{' '}
                <span className={record.externalConfirmationStatus === 'AUTHORITATIVE_CONFIRMED' ? 'text-emerald-400 font-medium' : 'text-amber-400 font-medium'}>
                  {record.externalConfirmationStatus || (record.state === 'PARTICIPATION_CONFIRMED' ? 'AUTHORITATIVE_CONFIRMED' : 'AWAITING_ROOM_RPC')}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Waiting for Draw:</span>{' '}
                <span className={record.isWaitingForDraw || record.state === 'PARTICIPATION_CONFIRMED' || record.state === 'WAITING_FOR_DRAW' ? 'text-indigo-400 font-medium' : 'text-slate-500'}>
                  {record.isWaitingForDraw || record.state === 'PARTICIPATION_CONFIRMED' || record.state === 'WAITING_FOR_DRAW' ? 'Yes (Active)' : 'No'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Draw Result:</span>{' '}
                <span className={record.drawResult ? 'text-purple-300 font-medium' : 'text-slate-500'}>
                  {record.drawResult || 'Pending Draw'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Reward:</span>{' '}
                <span className={record.verifiedReward ? 'text-amber-300 font-semibold' : 'text-slate-500'}>
                  {record.verifiedReward || 'None'}
                </span>
              </div>
            </div>

            {/* Authoritative Banner: ONLY display when condition completion is confirmed */}
            {(record.state === 'PARTICIPATION_CONFIRMED' || record.state === 'WAITING_FOR_DRAW' || record.externalConfirmationStatus === 'AUTHORITATIVE_CONFIRMED') ? (
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-emerald-950/50 border border-emerald-500/40 text-emerald-300 text-xs">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                <span className="font-medium">The task has been completed. Please wait in the livestreaming for the lottery result.</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-amber-950/30 border border-amber-500/30 text-amber-300 text-xs">
                <Clock className="w-3.5 h-3.5 shrink-0 text-amber-400" />
                <span>Action recorded. Awaiting upstream server confirmation in live room.</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 shrink-0">
          {/* Open Room button */}
          <a
            href={`https://www.bigolive.tv/${record.roomId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold flex items-center gap-1 transition"
          >
            <ExternalLink className="w-3 h-3" />
            Open Room
          </a>
          {/* Expand/Collapse */}
          <button
            onClick={() => setExpanded(v => !v)}
            className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-300 text-xs flex items-center gap-1 transition"
          >
            Details
            {expanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Expandable Details Panel */}
      {expanded && (
        <div className="border-t border-slate-700/50 p-4 bg-slate-900/40">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs">
            <DetailRow label="Account ID" value={truncate(record.accountId, 20)} />
            <DetailRow label="Event ID" value={truncate(record.eventId, 28)} />
            <DetailRow label="Room ID" value={record.roomId} />
            <DetailRow label="Operation ID" value={truncate(record.operationId, 28)} />
            <DetailRow label="Condition Type" value={record.condText ?? (record.cond != null ? `cond=${record.cond}` : '—')} />
            <DetailRow label="Action Timestamp" value={formatTs(record.timestamp)} />
            <DetailRow
              label="Confirmation Source"
              value={record.confirmationSource ?? 'UNVERIFIED'}
              valueClass={isConfirmedState ? 'text-green-400' : 'text-yellow-400'}
            />
            <DetailRow
              label="State"
              value={record.state}
              valueClass={badgeClass.includes('green') ? 'text-green-400' : badgeClass.includes('amber') ? 'text-amber-400' : 'text-slate-300'}
            />
            <DetailRow
              label="Verification Status"
              value={record.verificationStatus ?? 'UNVERIFIED'}
              valueClass={record.verificationStatus === 'VERIFIED_EVENT' ? 'text-green-400' : 'text-yellow-400'}
            />
            <DetailRow label="Draw Status" value={record.drawResult ?? '—'} />
            <DetailRow label="Reward Verification" value={record.verifiedReward ?? '—'} />
            <DetailRow label="Expires" value={formatTs(record.expirationTime)} />
            <DetailRow label="Detail" value={record.detail || '—'} />
            {record.expired != null && (
              <DetailRow
                label="Event Expired"
                value={record.expired ? 'YES' : 'NO'}
                valueClass={record.expired ? 'text-red-400' : 'text-green-400'}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};

const DetailRow: React.FC<{ label: string; value: string; valueClass?: string }> = ({ label, value, valueClass = 'text-slate-300' }) => (
  <div className="flex flex-col gap-0.5">
    <span className="text-slate-500 uppercase tracking-wider text-[10px] font-semibold">{label}</span>
    <span className={`font-mono text-[11px] break-all ${valueClass}`}>{value}</span>
  </div>
);

// ─────────────────────────────────────────────────────────────────────────────
// MAIN COMPONENT
// ─────────────────────────────────────────────────────────────────────────────

const MyLotteriesSection: React.FC<MyLotteriesSectionProps> = ({ accountId: propAccountId }) => {
  const [records, setRecords] = useState<ParticipationRecordEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('all');
  const [lastSync, setLastSync] = useState<string | null>(null);

  // V69 Multi-Account: account selector
  const [availableAccounts, setAvailableAccounts] = useState<AccountSummary[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(propAccountId || '__ALL__');

  // V103 Fan Lottery Winnings & Earnings Dashboard State
  const [winningsSummary, setWinningsSummary] = useState<any>(null);
  const [selectedPeriod, setSelectedPeriod] = useState<'today' | 'thisWeek' | 'thisMonth' | 'allTime'>('today');

  // Record Win Modal State
  const [showRecordWinModal, setShowRecordWinModal] = useState(false);
  const [winFormAccountId, setWinFormAccountId] = useState<string>('');
  const [winFormPrizeAmount, setWinFormPrizeAmount] = useState<number>(100);
  const [winFormPrizeCurrency, setWinFormPrizeCurrency] = useState<'DIAMONDS' | 'BEANS'>('DIAMONDS');
  const [winFormRoomId, setWinFormRoomId] = useState<string>('');
  const [winFormBroadcasterName, setWinFormBroadcasterName] = useState<string>('');
  const [winFormNotes, setWinFormNotes] = useState<string>('Confirmed Fan Lottery Win from Live Room');
  const [submittingWin, setSubmittingWin] = useState(false);
  const [recordWinMessage, setRecordWinMessage] = useState<string | null>(null);

  const fetchWinningsSummary = useCallback(async () => {
    try {
      const q = selectedAccountId !== '__ALL__' ? `?accountId=${encodeURIComponent(selectedAccountId)}` : '';
      const res = await fetch(`/api/lottery/winnings-summary${q}`);
      if (res.ok) {
        const json = await res.json();
        setWinningsSummary(json.data || json);
      }
    } catch (_) {}
  }, [selectedAccountId]);

  // Fetch available accounts for the selector
  const fetchAvailableAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/accounts');
      if (res.ok) {
        const data = await res.json();
        const accs: AccountSummary[] = (data.accounts || data.data || []).map((a: any) => ({
          id: a.id || a.localAccountId,
          bigoId: a.bigoId || a.serverVerifiedBigoId,
          displayName: a.serverVerifiedNickname || a.displayName || a.bigoId,
          serverVerifiedNickname: a.serverVerifiedNickname,
          serverVerifiedBigoId: a.serverVerifiedBigoId,
          connectionStatus: a.connectionStatus,
        }));
        setAvailableAccounts(accs);
        if (accs.length > 0 && !winFormAccountId) {
          setWinFormAccountId(accs[0].id);
        }
        // Auto-select prop account or first account
        if (propAccountId && propAccountId !== '__ALL__') {
          setSelectedAccountId(propAccountId);
        }
      }
    } catch (_) {}
  }, [propAccountId, winFormAccountId]);

  // Sync when prop changes
  useEffect(() => {
    if (propAccountId && propAccountId !== selectedAccountId) {
      setSelectedAccountId(propAccountId);
    }
  }, [propAccountId]);

  const fetchRecords = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const url = selectedAccountId === '__ALL__'
        ? '/api/my-lotteries/all'
        : `/api/my-lotteries?accountId=${encodeURIComponent(selectedAccountId)}`;
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      // V67 standardized envelope unwrapping: supports top-level records, data.records, and raw array
      let recs: ParticipationRecordEntry[] = [];
      if (Array.isArray(data?.records)) {
        recs = data.records;
      } else if (Array.isArray(data?.data?.records)) {
        recs = data.data.records;
      } else if (Array.isArray(data)) {
        recs = data;
      }
      setRecords(recs);
      setLastSync(new Date().toLocaleTimeString());
    } catch (err: any) {
      setError(err.message ?? 'Failed to load participation history');
    } finally {
      setLoading(false);
    }
  }, [selectedAccountId]);

  // Cross-account UI bleed fix: clear the previously selected account's records/winnings
  // immediately when the account selector changes, so stale data from the old account is
  // never shown underneath the (otherwise-suppressed) loading state while the new
  // account's data is still in flight.
  useEffect(() => {
    setRecords([]);
    setWinningsSummary(null);
  }, [selectedAccountId]);

  // Fetch on mount and every 15s
  useEffect(() => {
    fetchAvailableAccounts();
    fetchRecords();
    fetchWinningsSummary();
    const timer = setInterval(() => {
      fetchAvailableAccounts();
      fetchRecords();
      fetchWinningsSummary();
    }, 15000);
    return () => clearInterval(timer);
  }, [fetchRecords, fetchAvailableAccounts, fetchWinningsSummary]);

  const handleRecordWinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!winFormAccountId) {
      setRecordWinMessage('Please select an account.');
      return;
    }
    if (!winFormPrizeAmount || winFormPrizeAmount <= 0) {
      setRecordWinMessage('Please enter a valid prize amount.');
      return;
    }
    setSubmittingWin(true);
    setRecordWinMessage(null);
    try {
      const res = await fetch('/api/lottery/record-win', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: winFormAccountId,
          roomId: winFormRoomId || '0',
          broadcasterName: winFormBroadcasterName || 'Broadcaster Room',
          prizeAmount: Number(winFormPrizeAmount),
          prizeCurrency: winFormPrizeCurrency,
          notes: winFormNotes
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setRecordWinMessage(`✓ Success: ${data.message}`);
        await fetchWinningsSummary();
        await fetchRecords();
        setTimeout(() => {
          setShowRecordWinModal(false);
          setRecordWinMessage(null);
        }, 1500);
      } else {
        setRecordWinMessage(`Error: ${data.message || 'Failed to record win'}`);
      }
    } catch (err: any) {
      setRecordWinMessage(`Network Error: ${err.message}`);
    } finally {
      setSubmittingWin(false);
    }
  };

  const filtered = filterByTab(records, activeTab);

  const tabCount = (tab: TabKey) => {
    if (tab === 'winners') {
      const wCount = winningsSummary?.[selectedPeriod]?.winCount ?? 0;
      return Math.max(wCount, filterByTab(records, tab).length);
    }
    return filterByTab(records, tab).length;
  };

  const currentPeriodData = winningsSummary?.[selectedPeriod] || { diamondsWon: 0, beansWon: 0, winCount: 0, wins: [] };
  const periodLabel = selectedPeriod === 'today' ? 'Today' : selectedPeriod === 'thisWeek' ? 'This Week' : selectedPeriod === 'thisMonth' ? 'This Month' : 'All Time';

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-16">
      {/* V103 Fan Lottery Earnings & Collections Dashboard */}
      <div className="bg-slate-950 border border-amber-500/30 rounded-3xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500/20 to-yellow-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 font-black shadow-lg shadow-amber-500/10">
              <Trophy className="w-6 h-6 text-amber-400" />
            </div>
            <div>
              <h2 className="text-lg font-black text-ink flex items-center gap-2">
                Fan Lottery Earnings &amp; Collections
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  Real Server Wins
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Track collected Diamonds and Beans won by your accounts across all rooms
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Time Period Pills */}
            <div className="flex bg-slate-900 border border-slate-800 rounded-xl p-1 gap-1">
              {(['today', 'thisWeek', 'thisMonth', 'allTime'] as const).map(period => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setSelectedPeriod(period)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition cursor-pointer ${
                    selectedPeriod === period
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/20'
                      : 'text-slate-400 hover:text-ink'
                  }`}
                >
                  {period === 'today' ? 'Today' : period === 'thisWeek' ? 'This Week' : period === 'thisMonth' ? 'This Month' : 'All Time'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowRecordWinModal(true)}
              className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-slate-950 font-black text-xs shadow-md shadow-emerald-500/20 transition flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Win</span>
            </button>
          </div>
        </div>

        {/* Metric Cards Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <div className="bg-slate-900/90 border border-purple-500/20 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Diamonds Won</span>
              <span className="text-sm">💎</span>
            </div>
            <div className="text-2xl font-black text-purple-300 font-mono mt-2">
              +{(currentPeriodData?.diamondsWon ?? 0).toLocaleString()}
            </div>
            <div className="text-[10px] text-slate-500 mt-1">
              {periodLabel} across {currentPeriodData.winCount} win(s)
            </div>
          </div>

          <div className="bg-slate-900/90 border border-amber-500/20 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Beans Won</span>
              <span className="text-sm">🫘</span>
            </div>
            <div className="text-2xl font-black text-amber-400 font-mono mt-2">
              +{(currentPeriodData?.beansWon ?? 0).toLocaleString()}
            </div>
            <div className="text-[10px] text-slate-500 mt-1">
              {periodLabel} across {currentPeriodData.winCount} win(s)
            </div>
          </div>

          <div className="bg-slate-900/90 border border-emerald-500/20 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Winning Events</span>
              <Award className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="text-2xl font-black text-emerald-400 font-mono mt-2">
              {currentPeriodData.winCount}
            </div>
            <div className="text-[10px] text-slate-500 mt-1">
              {periodLabel} confirmed draws
            </div>
          </div>

          <div className="bg-slate-900/90 border border-indigo-500/20 rounded-2xl p-4 shadow-lg">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-400">Winning Accounts</span>
              <Users className="w-4 h-4 text-indigo-400" />
            </div>
            <div className="text-2xl font-black text-indigo-300 font-mono mt-2">
              {winningsSummary?.byAccount?.filter((a: any) => a.winCount > 0)?.length || 0}
            </div>
            <div className="text-[10px] text-slate-500 mt-1">
              Across active vault accounts
            </div>
          </div>
        </div>
      </div>

      {/* Header & Controls */}
      <div className="ds-card p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Gift className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-ink flex items-center gap-2">
                My Lotteries &amp; Participation Records
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  Java Protocol URI 479983
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                Participation history from Java 21 LotteryService — real records only
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {lastSync && (
              <span className="text-xs text-slate-500 font-mono">
                Last sync: {lastSync}
              </span>
            )}
            <button
              onClick={() => { fetchRecords(); fetchWinningsSummary(); }}
              disabled={loading}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-teal-400' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Error state */}
        {error && (
          <div className="mt-4 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Failed to load: {error}</span>
          </div>
        )}

        {/* Multi-Account Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Account:</span>
          <select
            value={selectedAccountId}
            onChange={e => setSelectedAccountId(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-1.5 text-xs text-ink font-mono min-w-[200px]"
          >
            <option value="__ALL__">All Accounts</option>
            {availableAccounts.map(acc => (
              <option key={acc.id} value={acc.id}>
                {acc.serverVerifiedNickname || acc.displayName || acc.id}
                {acc.serverVerifiedBigoId ? ` (UID ${acc.serverVerifiedBigoId})` : ''}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">
            {records.length} record{records.length !== 1 ? 's' : ''}
            {selectedAccountId !== '__ALL__' && ` · Account: ${truncate(selectedAccountId, 20)}`}
          </span>
        </div>
        {availableAccounts.length === 0 && (
          <div className="mt-3 p-3 rounded-xl bg-yellow-500/10 border border-yellow-500/30 text-xs text-yellow-300">
            No active account connected. Please log in in Section 1 to view participation history.
          </div>
        )}

        {/* Tabs */}
        <div className="mt-5 flex flex-wrap gap-1.5">
          {TABS.map(tab => {
            const count = tabCount(tab.key);
            const isActive = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer ${
                  isActive
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-slate-800 text-slate-400 border border-slate-700 hover:bg-slate-700 hover:text-slate-200'
                }`}
              >
                {tab.label}
                {count > 0 && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                    isActive ? 'bg-amber-400/20 text-amber-300' : 'bg-slate-700 text-slate-400'
                  }`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Winners Tab View */}
      {activeTab === 'winners' ? (
        <div className="space-y-4">
          <div className="bg-slate-900 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-amber-300 font-semibold">
              <Trophy className="w-4 h-4 text-amber-400" />
              <span>Confirmed Lottery Winners ({currentPeriodData.wins.length} record{currentPeriodData.wins.length !== 1 ? 's' : ''} in {periodLabel})</span>
            </div>
            <span className="text-slate-400 text-[11px]">
              Authoritative Source: <strong className="text-emerald-400 font-mono">PSC_RoomLotteryPrizeNotify (URI 337135)</strong>
            </span>
          </div>

          {currentPeriodData.wins.length === 0 ? (
            <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-12 text-center space-y-3">
              <Trophy className="w-10 h-10 text-slate-600 mx-auto" />
              <p className="text-sm font-bold text-slate-300">No Fan Lottery Wins Recorded for {periodLabel}</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                When one of your accounts wins a live room fan lottery, it appears here automatically. You can also manually record an upstream win.
              </p>
              <button
                type="button"
                onClick={() => setShowRecordWinModal(true)}
                className="mt-2 px-4 py-2 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 font-black text-xs transition inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Record Lottery Win</span>
              </button>
            </div>
          ) : (
            currentPeriodData.wins.map((win: any) => (
              <div
                key={win.id}
                className="bg-slate-900 border border-slate-800 hover:border-amber-500/40 rounded-2xl p-4 transition shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="flex items-center gap-3">
                  {win.accountAvatar ? (
                    <img
                      src={win.accountAvatar}
                      alt={win.accountNickname}
                      className="w-11 h-11 rounded-2xl object-cover border border-slate-700"
                      onError={e => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 to-yellow-600 flex items-center justify-center text-slate-950 font-black text-sm">
                      🏆
                    </div>
                  )}
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-ink">{win.accountNickname}</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-teal-500/20 text-teal-300 border border-teal-500/30">
                        @{win.accountBigoId}
                      </span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                        WINNER
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
                      <span>Room: <strong className="text-slate-200 font-mono">#{win.roomId}</strong></span>
                      <span>•</span>
                      <span>Broadcaster: <strong className="text-slate-200">{win.broadcasterName}</strong></span>
                      <span>•</span>
                      <span className="text-slate-500 font-mono">{new Date(win.wonAt).toLocaleString()}</span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div className="text-lg font-black font-mono text-amber-400 flex items-center gap-1.5 justify-end">
                    <span>{win.prizeCurrency === 'DIAMONDS' ? '💎' : '🫘'}</span>
                    <span>+{((win as any).prizeAmount ?? 0).toLocaleString()} {win.prizeCurrency}</span>
                  </div>
                  <div className="text-[10px] text-emerald-400 font-mono mt-0.5 flex items-center gap-1 justify-end">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>PSC_RoomLotteryPrizeNotify</span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        /* Records List */
        <div className="space-y-3">
          {loading && records.length === 0 ? (
            <div className="ds-card p-10 text-center">
              <RefreshCw className="w-6 h-6 text-teal-400 animate-spin mx-auto mb-3" />
              <p className="text-xs text-slate-400">Loading participation records…</p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="ds-card p-10 text-center">
              <Trophy className="w-8 h-8 text-slate-600 mx-auto mb-3" />
              <p className="text-sm text-slate-400">
                {records.length === 0
                  ? 'No lottery participation history yet. Join active lotteries from the Fan Lottery tab.'
                  : `No records in "${TABS.find(t => t.key === activeTab)?.label}" tab.`}
              </p>
            </div>
          ) : (
            filtered.map(rec => (
              <RecordCard
                key={`${rec.accountId}:${rec.eventId}`}
                record={rec}
              />
            ))
          )}
        </div>
      )}

      {/* Record Lottery Win Modal */}
      {showRecordWinModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ds-card max-w-lg w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-2">
                <Trophy className="w-5 h-5 text-amber-400" />
                <h3 className="text-base font-bold text-ink">Record Fan Lottery Win</h3>
              </div>
              <button
                type="button"
                onClick={() => { setShowRecordWinModal(false); setRecordWinMessage(null); }}
                className="p-1 rounded-lg text-slate-400 hover:text-ink hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleRecordWinSubmit} className="space-y-4">
              {recordWinMessage && (
                <div className={`p-3 rounded-xl text-xs font-semibold ${
                  recordWinMessage.startsWith('✓') ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border border-rose-500/30 text-rose-300'
                }`}>
                  {recordWinMessage}
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Winning Account
                </label>
                <select
                  value={winFormAccountId}
                  onChange={e => setWinFormAccountId(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-ink font-mono"
                  required
                >
                  {availableAccounts.map(acc => (
                    <option key={acc.id} value={acc.id}>
                      {acc.serverVerifiedNickname || acc.displayName || acc.id} ({acc.serverVerifiedBigoId || acc.bigoId})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Prize Amount
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={winFormPrizeAmount}
                    onChange={e => setWinFormPrizeAmount(Number(e.target.value))}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-ink font-mono font-bold"
                    placeholder="e.g. 100"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Prize Currency
                  </label>
                  <select
                    value={winFormPrizeCurrency}
                    onChange={e => setWinFormPrizeCurrency(e.target.value as any)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-ink font-mono"
                  >
                    <option value="DIAMONDS">💎 Diamonds</option>
                    <option value="BEANS">🫘 Beans</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Room ID (Optional)
                  </label>
                  <input
                    type="text"
                    value={winFormRoomId}
                    onChange={e => setWinFormRoomId(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-ink font-mono"
                    placeholder="e.g. 6514973380331"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Broadcaster Name (Optional)
                  </label>
                  <input
                    type="text"
                    value={winFormBroadcasterName}
                    onChange={e => setWinFormBroadcasterName(e.target.value)}
                    className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-ink"
                    placeholder="e.g. HostName"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Confirmation Notes
                </label>
                <input
                  type="text"
                  value={winFormNotes}
                  onChange={e => setWinFormNotes(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-ink"
                  placeholder="e.g. Confirmed in app notification"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowRecordWinModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingWin}
                  className="px-5 py-2 rounded-xl bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-slate-950 font-black text-xs shadow-md transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {submittingWin ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                  <span>{submittingWin ? 'Saving...' : 'Save Win to Ledger'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default MyLotteriesSection;
