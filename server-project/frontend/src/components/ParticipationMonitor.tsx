import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Activity,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  Eye,
  RefreshCw,
  Search,
  Filter,
  ExternalLink,
  Shield,
  Info,
  Lock,
  Tv,
  Gift,
  Share2,
  Key,
  Users,
  Award,
  ChevronRight,
  ChevronLeft,
  X,
  Send
} from 'lucide-react';

export interface ParticipationMonitorRecord {
  accountId: string;
  accountBigoId: string;
  accountNickname: string;
  accountSession: 'AUTHENTICATED' | 'EXPIRED' | 'UNAUTHENTICATED';
  accountSessionStatus: string;
  linkdAuthenticated: boolean;
  broadcaster: string;
  broadcasterName: string;
  broadcasterUid: string;
  roomId: string;
  roomIdNum: string;
  eventId: string;
  actId: string;
  cond: number;
  condition: string;
  conditionLabel: string;
  conditionType: 'COLLECT' | 'GIFT' | 'SHARE' | 'PASSWORD' | 'FAN_CLUB' | 'FOLLOW' | 'UNKNOWN';
  isSkipped: boolean;
  skipReason: string | null;
  roomPresence: {
    status: 'Verified' | 'Local Only' | 'Unknown';
    presenceMode: string;
    independentlyVerified: boolean;
    presenceStatus: string;
    externalSocketAttested: boolean;
    evidence: string;
  };
  roomPresenceStatus: string;
  conditionAction: string;
  conditionActionTimestamp: string | null;
  // V77 Distinct Columns: Acknowledgment vs Eligibility
  conditionAcknowledgment: string;
  drawEligibility: string;
  drawStatus: string;
  winnerStatus: string;
  walletCreditStatus: string;
  walletCredit: string;
  evidence: string;
  participation: string;
  participationStatus: string;
  externalConfirmationStatus: string;
  confirmationSource: string;
  failureReason: string | null;
  // V72 Granular Request & Transmission Tracking
  requestPrepared: boolean;
  requestTransmitted: boolean;
  requestPreparationStatus: string;
  requestTransmissionStatus: string;
  sanitizedCorrelationId: string;
  trustedResponseEvidence: string;
  winnerVerification: string;
  rewardCreditVerification: string;
  countdown: number;
  countdownFormatted: string;
  drawCountdown?: number;
  expiresAt: number;
  isExpired: boolean;
  drawResult: string;
  winnerUids: string[];
  reward: {
    totalPrizeAmount: number;
    recipientsCount: number;
    individualAwardAmount: number;
    totalPrizeText: string;
    individualAwardText: string;
    displayReward: string;
    status: string;
    confirmedAccountCredit: string | null;
  };
  rewardText: string;
  lastChecked: string;
}

interface MonitorSummary {
  totalTracked: number;
  confirmedCount: number;
  pendingCount: number;
  rejectedCount: number;
  unverifiedCount: number;
  unsupportedCount: number;
  skippedCount: number;
  activeAccountsCount: number;
  // V77 / V79 Exact KPI Metrics
  conditionsAcknowledged: number;
  verifiedDrawEntries: number;
  eligibilityUnverified?: number;
  drawsCompleted: number;
  verifiedWins: number;
  verifiedLosses: number;
  unavailableResults: number;
  expiredWithoutEntry?: number;
  rewardsCredited: number;
}

interface ParticipationMonitorProps {
  onOpenRoom?: (roomId: string, eventId?: string) => void;
  onNotification?: (msg: string, type: 'success' | 'info' | 'warning') => void;
}

export default function ParticipationMonitor({ onOpenRoom, onNotification }: ParticipationMonitorProps) {
  const [records, setRecords] = useState<ParticipationMonitorRecord[]>([]);
  const [summary, setSummary] = useState<MonitorSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [historyStats, setHistoryStats] = useState<{total: number, entered: number, failed: number, skipped: number} | null>(null);
  const [autoParticipating, setAutoParticipating] = useState(false);
  const [participatingEventId, setParticipatingEventId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastRefreshed, setLastRefreshed] = useState<string>('');
  const [cohortSize, setCohortSize] = useState<number>(500); // Release 8 QA: the server caps the cohort at 500 (never widened)
  const [roomSweepStats, setRoomSweepStats] = useState<Record<string, any>>({});

  // Filters
  const [activeFilter, setActiveFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [accountFilter, setAccountFilter] = useState<string>('ALL');
  const [hideSkipped, setHideSkipped] = useState<boolean>(true);

  // Performance Pagination
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(50);

  // Reset page when filters change
  useEffect(() => {
    const loadHistory = async () => {
      try {
        const r = await fetch('/api/lottery/participation-stats');
        if (r.ok) {
          const d = await r.json();
          if (d.success && d.counts) {
            setHistoryStats({
              total: d.total || 0,
              entered: d.counts['ENTERED'] || 0,
              failed: d.counts['FAILED'] || 0,
              skipped: d.counts['SKIPPED'] || 0,
            });
          }
        }
      } catch (_) {}
    };
    loadHistory();
  }, []);

  useEffect(() => {
    setPage(1);
  }, [activeFilter, searchQuery, accountFilter, hideSkipped]);

  // Details Modal
  const [selectedRecord, setSelectedRecord] = useState<ParticipationMonitorRecord | null>(null);

  // Auto-participating background lock
  const autoParticipatingRef = useRef(false);

  const triggerBackgroundAutoParticipate = async () => {
    if (autoParticipatingRef.current) return;
    try {
      autoParticipatingRef.current = true;
      const res = await fetch('/api/lottery/auto-participate-eligible', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: accountFilter !== 'ALL' ? accountFilter : undefined
        })
      });
      const data = await res.json();
      if (data && data.success && data.confirmedCount > 0) {
        if (onNotification) {
          onNotification(
            `Automated Participation: ${data.confirmedCount} newly discovered lotteries confirmed by server!`,
            'success'
          );
        }
        // Silently refresh table after background confirmation
        const refRes = await fetch('/api/lottery/participation-monitor');
        if (refRes.ok) {
          const refData = await refRes.json();
          if (refData && Array.isArray(refData.records)) {
            setRecords(refData.records);
            setSummary(refData.summary || null);
            setLastRefreshed(new Date().toLocaleTimeString());
          }
        }
      }
    } catch (ignored) {
      // Background worker catches quietly
    } finally {
      autoParticipatingRef.current = false;
    }
  };

  const [sendingReport, setSendingReport] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const sendNtfyReport = async () => {
    setSendingReport(true);
    setReportStatus(null);
    try {
      const res = await fetch('/api/ntfy/participation-report', { method: 'POST' });
      const data = await res.json();
      const msg = data.success ? 'Report sent to ntfy' : `ntfy failed: ${data.error || data.message || res.status}`;
      setReportStatus(msg);
      if (onNotification) (onNotification as any)(msg, data.success ? 'success' : 'error');
    } catch (e: any) {
      setReportStatus(`ntfy failed: ${e.message}`);
    } finally {
      setSendingReport(false);
    }
  };

  const handleAutoParticipate = async () => {
    try {
      setAutoParticipating(true);
      const res = await fetch('/api/lottery/auto-participate-eligible', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: accountFilter !== 'ALL' ? accountFilter : undefined,
          cohortSize
        })
      });
      const data = await res.json();
      // Release 8 integration QA: the provider-safety gate refuses with 423; nothing was queued or sent.
      if (res.status === 423 || (data && data.errorCode === 'BLOCKED_BY_PROVIDER_SAFETY')) {
        if (onNotification) onNotification(`Not sent to BIGO: ${data?.blockReason || 'provider safety gate closed'}.`, 'warning');
        return;
      }
      if (data && data.success) {
        if (data.roomSweepStats) {
          setRoomSweepStats(data.roomSweepStats);
        }
        if (onNotification) {
          onNotification(
            `Auto-Participate Queued (Cohort: ${cohortSize}/room) across ${data.participatingAccountsCount || ''} accounts!`,
            'success'
          );
        }
        await fetchMonitorData();
      }
    } catch (err: any) {
      if (onNotification) onNotification('Auto-participate failed: ' + err.message, 'warning');
    } finally {
      setAutoParticipating(false);
    }
  };

  const handleParticipateSingle = async (r: ParticipationMonitorRecord) => {
    try {
      setParticipatingEventId(r.eventId);
      const cleanPwd = (r.conditionLabel || '').replace(/^Say the password:\s*/i, '').trim();
      const res = await fetch('/api/lottery/finish-condition', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: r.eventId,
          roomId: r.roomId,
          condType: r.cond,
          content: cleanPwd,
          shareRoom: r.cond === 2,
          accountId: r.accountId
        })
      });
      const data = await res.json();
      // Release 8a: report exactly what happened; never assume a resCode or a transmission.
      if (res.status === 423 || (data && data.errorCode === 'BLOCKED_BY_PROVIDER_SAFETY')) {
        if (onNotification) onNotification(`Not sent to BIGO: ${data?.blockReason || 'provider safety gate closed'}.`, 'warning');
      } else if (data && data.participationConfirmed) {
        if (onNotification) onNotification(`Lottery confirmed by BIGO (resCode ${data.upstreamResCode ?? 'n/a'}).`, 'success');
      } else if (data && data.errorCode === 'UPSTREAM_REQUEST_REJECTED') {
        if (onNotification) onNotification(`Rejected by Server: ${data.message || data.errorCode}`, 'warning');
      } else if (data && data.requestTransmitted === true) {
        if (onNotification) onNotification(`Sent to BIGO; no confirmation yet (${data.participationStatus || 'awaiting reply'}).`, 'info');
      } else {
        if (onNotification) onNotification(`Not transmitted: ${data?.message || data?.errorCode || data?.error || 'no provider request was sent'}.`, 'warning');
      }
      await fetchMonitorData();
    } catch (err: any) {
      if (onNotification) onNotification('Failed to participate: ' + err.message, 'warning');
    } finally {
      setParticipatingEventId(null);
    }
  };

  const fetchMonitorData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const params = new URLSearchParams();
      params.set('limit', '800');
      if (activeFilter && activeFilter !== 'ALL') {
        params.set('filter', activeFilter);
      }
      if (accountFilter && accountFilter !== 'ALL') {
        params.set('accountId', accountFilter);
      }
      const res = await fetch(`/api/lottery/participation-monitor?${params.toString()}`, {
        credentials: 'include'
      });
      if (!res.ok) {
        throw new Error(`Monitor API error: HTTP ${res.status}`);
      }
      const data = await res.json();
      if (data && Array.isArray(data.records)) {
        setRecords(data.records);
        setSummary(data.summary || null);
        if (typeof data.cohortSize === 'number') setCohortSize(data.cohortSize);
        if (data.roomSweepStats) setRoomSweepStats(data.roomSweepStats);
        setLastRefreshed(new Date().toLocaleTimeString());
      } else {
        setRecords([]);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to fetch participation monitor data');
    } finally {
      setLoading(false);
    }
  }, [activeFilter, accountFilter]);

  useEffect(() => {
    fetchMonitorData();
    const interval = setInterval(fetchMonitorData, 15000); // 15s auto-refresh
    return () => clearInterval(interval);
  }, [fetchMonitorData]);

  // Unique accounts for filter dropdown
  const uniqueAccounts = Array.from(new Set(records.map(r => r.accountId))).filter(Boolean);

  const getAccountInfo = (accId: string) => {
    const rec = records.find(r => r.accountId === accId);
    return {
      nickname: rec?.accountNickname || accId,
      bigoId: rec?.accountBigoId || '',
      sessionStatus: rec?.accountSessionStatus || 'UNKNOWN',
    };
  };

  // Apply filters (memoized for high-speed rendering)
  const filteredRecords = useMemo(() => {
    return records.filter(r => {
      // Account filter
      if (accountFilter !== 'ALL' && r.accountId !== accountFilter) {
        return false;
      }

      // Hide Skipped (Policy) by default if checkbox is checked
      if (hideSkipped && activeFilter !== 'SKIPPED' && r.isSkipped) {
        return false;
      }

      // Status filter (Exact 9 filters from BIGO LIVE V75 specification)
      if (activeFilter !== 'ALL') {
        if (activeFilter === 'CONFIRMED_ACTION' && (r.conditionAction !== 'Confirmed' && r.participation !== 'Confirmed')) return false;
        if (activeFilter === 'ELIGIBILITY_VERIFIED' && (r.drawEligibility !== 'VERIFIED_ELIGIBLE' && r.drawEligibility !== 'DRAW_ENTRY_VERIFIED')) return false;
        if (activeFilter === 'DRAW_PENDING' && (r.drawResult !== 'Pending' || r.isExpired)) return false;
        if (activeFilter === 'WON' && r.winnerStatus !== 'WON') return false;
        if (activeFilter === 'LOST' && r.winnerStatus !== 'LOST') return false;
        if (activeFilter === 'RESULT_UNAVAILABLE' && r.winnerStatus !== 'RESULT_UNAVAILABLE') return false;
        if (activeFilter === 'UNSUPPORTED' && (r.conditionAction !== 'Unsupported' && r.participation !== 'Unsupported')) return false;
        if (activeFilter === 'SKIPPED' && !r.isSkipped) return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchRoom = r.roomId.toLowerCase().includes(q);
        const matchEvent = r.eventId.toLowerCase().includes(q);
        const matchAnchor = r.broadcaster.toLowerCase().includes(q);
        const matchAcc = r.accountBigoId.toLowerCase().includes(q) || r.accountId.toLowerCase().includes(q) || r.accountNickname.toLowerCase().includes(q);
        if (!matchRoom && !matchEvent && !matchAnchor && !matchAcc) {
          return false;
        }
      }

      return true;
    });
  }, [records, accountFilter, activeFilter, searchQuery, hideSkipped]);

  // Windowed Pagination for lag-free DOM rendering
  const totalPages = Math.max(1, Math.ceil(filteredRecords.length / pageSize));
  const pagedRecords = useMemo(() => {
    if (pageSize >= 1000) return filteredRecords;
    const start = (page - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, page, pageSize]);

  const getParticipationBadge = (status: string) => {
    switch (status) {
      case 'Confirmed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
            CONFIRMED
          </span>
        );
      case 'Pending':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/30">
            <Clock className="w-3 h-3 text-amber-400" />
            PENDING
          </span>
        );
      case 'Rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-300 border border-rose-500/30">
            <XCircle className="w-3 h-3 text-rose-400" />
            REJECTED
          </span>
        );
      case 'Unsupported':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-purple-500/15 text-purple-300 border border-purple-500/30">
            <AlertTriangle className="w-3 h-3 text-purple-400" />
            UNSUPPORTED
          </span>
        );
      case 'Skipped':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-950/40 text-rose-400 border border-rose-800/40">
            <Lock className="w-3 h-3 text-rose-400" />
            SKIPPED
          </span>
        );
      case 'Prepared':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-500/15 text-orange-300 border border-orange-500/30">
            <AlertTriangle className="w-3 h-3 text-orange-400" />
            PREPARED
          </span>
        );
      case 'Awaiting Confirmation':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
            <Clock className="w-3 h-3 text-cyan-400" />
            AWAITING
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-slate-800 text-slate-400 border border-slate-700">
            UNVERIFIED
          </span>
        );
    }
  };

  const getPresenceBadge = (presence: ParticipationMonitorRecord['roomPresence']) => {
    if (presence.status === 'Verified') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
          <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
          Verified
        </span>
      );
    }
    if (presence.status === 'Local Only') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-cyan-500/10 text-cyan-300 border border-cyan-500/25" title="Local browser view context only; TEE socket required for in-room presence">
          <Eye className="w-2.5 h-2.5 text-cyan-400" />
          Local Only
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] text-slate-500 border border-slate-800">
        Unknown
      </span>
    );
  };

  const getConditionIcon = (cond: number) => {
    switch (cond) {
      case 0:
        return <Gift className="w-3.5 h-3.5 text-emerald-400" />;
      case 2:
        return <Share2 className="w-3.5 h-3.5 text-indigo-400" />;
      case 3:
        return <Key className="w-3.5 h-3.5 text-purple-400" />;
      case 1:
        return <Lock className="w-3.5 h-3.5 text-rose-400" />;
      default:
        return <Info className="w-3.5 h-3.5 text-slate-400" />;
    }
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto pb-16">
      {historyStats && (
        <div className="mb-4 bg-slate-950/80 border border-slate-700 rounded-2xl p-5 space-y-3">
          <div className="text-xs font-bold text-slate-300 uppercase tracking-wider">Historical Participation Activity</div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400 mb-1">Total Records</div>
              <div className="text-xl font-bold text-slate-200">{historyStats.total.toLocaleString()}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400 mb-1">Confirmed Entered</div>
              <div className="text-xl font-bold text-emerald-400">{historyStats.entered.toLocaleString()}</div>
              <div className="text-[10px] text-slate-500">{historyStats.total > 0 ? ((historyStats.entered / historyStats.total) * 100).toFixed(1) : 0}% of attempts</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400 mb-1">Failed</div>
              <div className="text-xl font-bold text-red-400">{historyStats.failed.toLocaleString()}</div>
            </div>
            <div className="bg-slate-900 border border-slate-800 rounded-xl p-3">
              <div className="text-[11px] text-slate-400 mb-1">Skipped</div>
              <div className="text-xl font-bold text-slate-500">{historyStats.skipped.toLocaleString()}</div>
            </div>
          </div>
          <div className="text-[10px] text-slate-500">All-time records from participation_attempts table.</div>
        </div>
      )}
      {/* Top Header Card */}
      <div className="p-6 rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-indigo-500/20 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 mb-1.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
              <Activity className="w-5 h-5 text-indigo-400" />
            </div>
            <h1 className="text-xl font-black text-ink tracking-tight flex items-center gap-2">
              <span>Live Participation Monitor</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono font-bold">
                JAVA 21 ENGINE
              </span>
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Authoritative, real-time tracking of genuine BIGO LIVE accounts, room presences, condition actions, and confirmed draw outcomes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-900 border border-indigo-500/30 text-xs">
            <span className="text-slate-400 font-bold">Batch/Room:</span>
            <select
              value={cohortSize}
              onChange={(e) => setCohortSize(Number(e.target.value))}
              className="bg-slate-950 border border-slate-700 rounded-lg px-2 py-0.5 text-cyan-300 font-mono font-bold outline-none cursor-pointer"
              title="Accounts Cohort Size per Room (200-500; the server never forwards more than 500)"
            >
              <option value={200}>200 / Room</option>
              <option value={350}>350 / Room</option>
              <option value={500}>500 / Room</option>
            </select>
          </div>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-600/15 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold shadow-sm">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
            </span>
            <span className="tracking-wide">AUTO-RETRY &amp; SHARDING: ACTIVE</span>
          </div>
          <button
            onClick={handleAutoParticipate}
            disabled={autoParticipating}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-black text-xs shadow-lg shadow-emerald-600/25 transition-all cursor-pointer"
          >
            <Activity className={`w-3.5 h-3.5 ${autoParticipating ? 'animate-spin' : ''}`} />
            <span>{autoParticipating ? 'Auto-Participating...' : 'Force Auto-Participate'}</span>
          </button>
          <button
            onClick={fetchMonitorData}
            disabled={loading}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Monitor</span>
          </button>
          <button
            onClick={sendNtfyReport}
            disabled={sendingReport}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
            title="Send a participation summary to your phone via ntfy"
          >
            <Send className={`w-3.5 h-3.5 ${sendingReport ? 'animate-pulse' : ''}`} />
            <span>{sendingReport ? 'Sending...' : 'Send report to ntfy'}</span>
          </button>
          {reportStatus && <span className="text-xs font-semibold text-slate-500">{reportStatus}</span>}
          {lastRefreshed && (
            <span className="text-[11px] text-slate-500 font-mono">
              Synced {lastRefreshed}
            </span>
          )}
        </div>
      </div>

      {/* Room Sharding (1000-2000/room) & Pre-End Verification Telemetry */}
      {Object.keys(roomSweepStats).length > 0 && (
        <div className="p-4 rounded-2xl bg-slate-900/90 border border-cyan-500/25 shadow-lg space-y-2.5">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-cyan-300">
              <Shield className="w-4 h-4 text-cyan-400" />
              <span>Multi-Room Cohort Sharding ({cohortSize.toLocaleString()} accounts/room) &amp; Pre-End Auto-Retry Verification</span>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              {Object.keys(roomSweepStats).length} active room cohort(s) monitored
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {Object.values(roomSweepStats).slice(0, 6).map((rs: any, idx: number) => (
              <div key={rs.roomId || idx} className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between text-xs font-mono">
                <div>
                  <div className="font-bold text-indigo-300">Room #{rs.roomId}</div>
                  <div className="text-[10px] text-slate-400 truncate max-w-[160px]">{rs.anchorName || rs.eventId}</div>
                </div>
                <div className="text-right">
                  <div className="font-bold text-emerald-400">{rs.confirmedCount} / {rs.assignedCount} Confirmed</div>
                  <div className="text-[10px] text-amber-300">
                    Retried: {rs.retriedCount ?? 0} • Failed: {rs.failedCount ?? 0} • {rs.remainingSeconds}s left
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Participating Accounts Banner */}
      {uniqueAccounts.length > 0 && (
        <div className="p-3.5 px-4 rounded-xl bg-slate-900 border border-slate-800 flex flex-wrap items-center justify-between gap-3 shadow-md">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-bold text-slate-300">
              Active Participating Accounts ({uniqueAccounts.length}):
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setAccountFilter('ALL')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                accountFilter === 'ALL'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              All Accounts ({uniqueAccounts.length})
            </button>
            {uniqueAccounts.map(accId => {
              const info = getAccountInfo(accId);
              const isSelected = accountFilter === accId;
              return (
                <button
                  key={accId}
                  onClick={() => setAccountFilter(isSelected ? 'ALL' : accId)}
                  className={`inline-flex items-center gap-2 px-3 py-1 rounded-lg text-xs font-mono font-bold border transition-all cursor-pointer ${
                    isSelected
                      ? 'bg-emerald-600/20 text-emerald-300 border-emerald-500 shadow-sm'
                      : 'bg-slate-800/80 text-slate-300 border-slate-700 hover:border-slate-600'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  <span>{info.nickname}</span>
                  {info.bigoId && <span className="text-[10px] text-slate-400 font-normal">(@{info.bigoId})</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Summary KPI Cards — Row 1: Pipeline Counts */}
      {summary && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            <div className="ds-card p-3.5">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Tracked</div>
              <div className="text-xl font-black text-ink mt-1 font-mono">{summary.totalTracked}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-emerald-500/30">
              <div className="text-[10px] font-bold text-emerald-400 uppercase tracking-wider">Confirmed</div>
              <div className="text-xl font-black text-emerald-300 mt-1 font-mono">{summary.confirmedCount}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-amber-500/30">
              <div className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">Pending</div>
              <div className="text-xl font-black text-amber-300 mt-1 font-mono">{summary.pendingCount}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-slate-700">
              <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Unverified</div>
              <div className="text-xl font-black text-slate-300 mt-1 font-mono">{summary.unverifiedCount}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-rose-500/30">
              <div className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">Rejected</div>
              <div className="text-xl font-black text-rose-300 mt-1 font-mono">{summary.rejectedCount}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-rose-900/40">
              <div className="text-[10px] font-bold text-rose-400 uppercase tracking-wider">Skipped (Policy)</div>
              <div className="text-xl font-black text-rose-400 mt-1 font-mono">{summary.skippedCount}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900/90 border border-indigo-500/30">
              <div className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">Active Accounts</div>
              <div className="text-xl font-black text-indigo-300 mt-1 font-mono">{summary.activeAccountsCount}</div>
            </div>
          </div>

          {/* V77 / V79 Row 2: Exact Draw Outcome Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9 gap-2.5">
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="text-[9px] font-bold text-cyan-400 uppercase tracking-wider">Cond. Acknowledged</div>
              <div className="text-lg font-black text-cyan-300 mt-1 font-mono">{summary.conditionsAcknowledged ?? 0}</div>
              <div className="text-[8px] text-slate-500">resCode=200 on URI 336879</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-teal-500/30">
              <div className="text-[9px] font-bold text-teal-400 uppercase tracking-wider">Verified Draw Entries</div>
              <div className="text-lg font-black text-teal-300 mt-1 font-mono">{summary.verifiedDrawEntries ?? 0}</div>
              <div className="text-[8px] text-slate-500">In-room + Confirmed</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-amber-500/30">
              <div className="text-[9px] font-bold text-amber-400 uppercase tracking-wider">Eligibility Unverified</div>
              <div className="text-lg font-black text-amber-300 mt-1 font-mono">{summary.eligibilityUnverified ?? 0}</div>
              <div className="text-[8px] text-slate-500">Room presence unverified</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-600">
              <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">Draws Completed</div>
              <div className="text-lg font-black text-slate-300 mt-1 font-mono">{summary.drawsCompleted ?? 0}</div>
              <div className="text-[8px] text-slate-500">Events expired/drawn</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-yellow-500/40">
              <div className="text-[9px] font-bold text-yellow-400 uppercase tracking-wider">Verified Wins</div>
              <div className="text-lg font-black text-yellow-300 mt-1 font-mono">{summary.verifiedWins ?? 0}</div>
              <div className="text-[8px] text-slate-500">UID in winnerUids</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-rose-700/30">
              <div className="text-[9px] font-bold text-rose-400 uppercase tracking-wider">Verified Losses</div>
              <div className="text-lg font-black text-rose-400 mt-1 font-mono">{summary.verifiedLosses ?? 0}</div>
              <div className="text-[8px] text-slate-500">Draw done, not in winners</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-purple-500/30">
              <div className="text-[9px] font-bold text-purple-400 uppercase tracking-wider">Result Unavailable</div>
              <div className="text-lg font-black text-purple-300 mt-1 font-mono">{summary.unavailableResults ?? 0}</div>
              <div className="text-[8px] text-slate-500">Draw done, no winner list</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-slate-700">
              <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">Expired No Entry</div>
              <div className="text-lg font-black text-slate-400 mt-1 font-mono">{summary.expiredWithoutEntry ?? 0}</div>
              <div className="text-[8px] text-slate-500">Expired without entry</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-950 border border-emerald-700/40">
              <div className="text-[9px] font-bold text-emerald-400 uppercase tracking-wider">Rewards Credited</div>
              <div className="text-lg font-black text-emerald-300 mt-1 font-mono">{summary.rewardsCredited ?? 0}</div>
              <div className="text-[8px] text-slate-500">REWARD_VERIFIED state</div>
            </div>
          </div>
        </>
      )}

      {/* Filter and Search Bar */}
      <div className="ds-card p-4 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Status Filter Buttons (BIGO LIVE V75 Exact 9 Filters) */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'ALL', label: 'All Accounts' },
              { id: 'CONFIRMED_ACTION', label: 'Confirmed Action' },
              { id: 'ELIGIBILITY_VERIFIED', label: 'Eligibility Verified' },
              { id: 'DRAW_PENDING', label: 'Draw Pending' },
              { id: 'WON', label: 'Won' },
              { id: 'LOST', label: 'Lost' },
              { id: 'RESULT_UNAVAILABLE', label: 'Result Unavailable' },
              { id: 'UNSUPPORTED', label: 'Unsupported' },
              { id: 'SKIPPED', label: 'Skipped' },
            ].map(f => (
              <button
                key={f.id}
                onClick={() => setActiveFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeFilter === f.id
                    ? 'bg-indigo-600 text-white shadow-md'
                    : 'bg-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-700/70'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {/* Account Filter & Search */}
          <div className="flex items-center gap-2">
            {uniqueAccounts.length > 1 && (
              <select
                value={accountFilter}
                onChange={e => setAccountFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 text-xs font-mono border border-slate-700 outline-none focus:border-indigo-500"
              >
                <option value="ALL">All Accounts ({uniqueAccounts.length})</option>
                {uniqueAccounts.map(accId => {
                  const info = getAccountInfo(accId);
                  return (
                    <option key={accId} value={accId}>
                      {info.nickname} {info.bigoId ? `(@${info.bigoId})` : `(${accId})`}
                    </option>
                  );
                })}
              </select>
            )}

            <label className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700/80 cursor-pointer text-xs select-none hover:bg-slate-750 transition-colors">
              <input
                type="checkbox"
                checked={!hideSkipped}
                onChange={e => setHideSkipped(!e.target.checked)}
                className="w-3.5 h-3.5 rounded text-indigo-600 bg-slate-900 border-slate-700 focus:ring-0 cursor-pointer"
              />
              <span className={!hideSkipped ? "text-amber-300 font-bold" : "text-slate-400"}>
                إظهار المستبعد (Skipped Policy: {summary?.skippedCount || 0})
              </span>
            </label>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search Room / Event / Account..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="pl-9 pr-3 py-1.5 rounded-lg bg-slate-950 text-slate-200 text-xs border border-slate-800 focus:border-indigo-500 outline-none w-52"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Monitor Table */}
      <div className="ds-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-bold tracking-wider uppercase text-[10px]">
                <th className="py-3.5 px-3">Account</th>
                <th className="py-3.5 px-3">Broadcaster</th>
                <th className="py-3.5 px-3">Room</th>
                <th className="py-3.5 px-3">Condition</th>
                <th className="py-3.5 px-3">Acct Session</th>
                <th className="py-3.5 px-3">Room Presence</th>
                <th className="py-3.5 px-3">Cond. Acknowledgment</th>
                <th className="py-3.5 px-3">Draw Eligibility</th>
                <th className="py-3.5 px-3">Draw Status</th>
                <th className="py-3.5 px-3">Winner Status</th>
                <th className="py-3.5 px-3">Wallet Credit</th>
                <th className="py-3.5 px-3">Evidence</th>
                <th className="py-3.5 px-3">Last Verified</th>
                <th className="py-3.5 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-sans">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={14} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Activity className="w-8 h-8 text-slate-600 animate-pulse" />
                      <div className="text-sm font-medium">No participation records matching current filter</div>
                      <div className="text-xs text-slate-600">Active lotteries and accounts will appear here automatically</div>
                    </div>
                  </td>
                </tr>
              ) : (
                pagedRecords.map((r, idx) => (
                  <tr
                    key={`${r.accountId}-${r.eventId}-${idx}`}
                    className="hover:bg-slate-800/40 transition-colors"
                  >
                    {/* 1. Account */}
                    <td className="py-3 px-3 font-mono">
                      <div className="font-bold text-slate-200">@{r.accountBigoId}</div>
                      <div className="text-[10px] text-slate-500 truncate max-w-[120px]">{r.accountNickname}</div>
                    </td>

                    {/* 2. Broadcaster */}
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-200 truncate max-w-[110px]">{r.broadcaster}</div>
                      <div className="text-[10px] text-slate-500 font-mono">UID: {r.broadcasterUid}</div>
                    </td>

                    {/* 3. Room (Exact 64-bit string) */}
                    <td className="py-3 px-3 font-mono font-bold text-indigo-300">
                      #{r.roomId}
                    </td>

                    {/* 4. Condition */}
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5">
                        {getConditionIcon(r.cond)}
                        <span className={`font-semibold ${r.isSkipped ? 'text-rose-400 line-through' : 'text-slate-300'}`}>
                          {r.condition}
                        </span>
                      </div>
                      {r.isSkipped && (
                        <div className="text-[9px] text-rose-400 font-medium mt-0.5">Always Skipped</div>
                      )}
                    </td>

                    {/* 5. Account Session */}
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        r.accountSessionStatus === 'ACTIVE' || r.accountSessionStatus === 'LINKD_AUTHENTICATED'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : r.accountSessionStatus === 'EXPIRED' || r.accountSessionStatus === 'REAUTH_REQUIRED'
                          ? 'bg-rose-500/20 text-rose-400'
                          : 'bg-slate-800 text-slate-400'
                      }`}>
                        {r.accountSessionStatus || 'UNKNOWN'}
                      </span>
                    </td>

                    {/* 6. Room Presence */}
                    <td className="py-3 px-3">
                      {getPresenceBadge(r.roomPresence)}
                    </td>

                    {/* 7. Cond. Acknowledgment */}
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        r.conditionAcknowledgment === 'ACKNOWLEDGED_200'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : r.conditionAcknowledgment === 'AWAITING_ACK'
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : r.conditionAcknowledgment === 'PREPARED'
                          ? 'bg-orange-500/20 text-orange-300'
                          : r.conditionAcknowledgment === 'SKIPPED'
                          ? 'bg-rose-950 text-rose-400'
                          : r.conditionAcknowledgment === 'REJECTED'
                          ? 'bg-red-500/20 text-red-400'
                          : 'bg-slate-800 text-slate-400'
                      }`}>
                        {r.conditionAcknowledgment || 'NOT_STARTED'}
                      </span>
                    </td>

                    {/* 8. Draw Eligibility */}
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        r.drawEligibility === 'VERIFIED_ELIGIBLE' || r.drawEligibility === 'DRAW_ENTRY_VERIFIED'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                          : r.drawEligibility === 'ELIGIBILITY_UNVERIFIED'
                          ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                          : r.drawEligibility === 'PENDING_CONFIRMATION'
                          ? 'bg-cyan-500/15 text-cyan-300 border border-cyan-500/30'
                          : r.drawEligibility === 'INELIGIBLE' || r.drawEligibility === 'INELIGIBLE_SKIPPED'
                          ? 'bg-rose-950/40 text-rose-400 border border-rose-800/40'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}>
                        {r.drawEligibility || 'UNVERIFIED'}
                      </span>
                    </td>

                    {/* 9. Draw Status */}
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                        r.drawStatus === 'DRAW_COMPLETED'
                          ? 'bg-slate-700 text-slate-300'
                          : r.drawStatus === 'COUNTDOWN_ACTIVE'
                          ? 'bg-indigo-500/20 text-indigo-300 animate-pulse'
                          : 'bg-slate-800 text-slate-500'
                      }`}>
                        {r.drawStatus === 'COUNTDOWN_ACTIVE' && (r.drawCountdown ?? r.countdown)
                          ? `⏱ ${r.drawCountdown ?? r.countdown}s`
                          : (r.drawStatus || 'PENDING')}
                      </span>
                    </td>

                    {/* 10. Winner Status */}
                    <td className="py-3 px-3">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                        r.winnerStatus === 'WON'
                          ? 'bg-yellow-500/20 text-yellow-300 border border-yellow-500/40'
                          : r.winnerStatus === 'LOST'
                          ? 'bg-rose-500/20 text-rose-400'
                          : r.winnerStatus === 'PENDING_DRAW'
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : r.winnerStatus === 'RESULT_UNAVAILABLE'
                          ? 'bg-amber-950/40 text-amber-400 border border-amber-800/40'
                          : r.winnerStatus === 'NOT_PARTICIPATED' || r.winnerStatus === 'NOT_ENTERED'
                          ? 'bg-slate-800 text-slate-500'
                          : 'bg-slate-800 text-slate-400'
                      }`}>
                        {r.winnerStatus || 'UNKNOWN'}
                      </span>
                    </td>

                    {/* 11. Wallet Credit */}
                    <td className="py-3 px-3 font-mono">
                      <span className={`text-[10px] font-bold ${
                        r.walletCreditStatus === 'CREDITED'
                          ? 'text-emerald-400'
                          : r.walletCreditStatus === 'PENDING_CREDIT'
                          ? 'text-amber-400'
                          : 'text-slate-500'
                      }`}>
                        {r.walletCredit || r.walletCreditStatus || 'NONE'}
                      </span>
                    </td>

                    {/* 12. Evidence */}
                    <td className="py-3 px-3 font-mono text-[10px]">
                      <span
                        className="text-slate-400 truncate max-w-[140px] block"
                        title={r.evidence || r.trustedResponseEvidence || r.confirmationSource || ''}
                      >
                        {(r.evidence || r.trustedResponseEvidence || r.confirmationSource || 'None').substring(0, 55)}
                      </span>
                    </td>

                    {/* 11. Last Verified */}
                    <td className="py-3 px-3 text-[10px] text-slate-500 font-mono">
                      {new Date(r.lastChecked).toLocaleTimeString()}
                    </td>

                    {/* 12. Action Column */}
                    <td className="py-3 px-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {!r.isSkipped && !r.isExpired && r.participation !== 'Confirmed' && (
                          <button
                            onClick={() => handleParticipateSingle(r)}
                            disabled={participatingEventId === r.eventId}
                            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-bold transition-all shadow-sm cursor-pointer flex items-center gap-1"
                          >
                            {participatingEventId === r.eventId ? (
                              <RefreshCw className="w-2.5 h-2.5 animate-spin" />
                            ) : null}
                            <span>{participatingEventId === r.eventId ? 'Sending...' : 'Participate'}</span>
                          </button>
                        )}
                        <button
                          onClick={() => setSelectedRecord(r)}
                          className="px-2 py-1 rounded-lg bg-indigo-600/30 hover:bg-indigo-600 text-indigo-300 hover:text-white text-[11px] font-bold transition-all border border-indigo-500/30 cursor-pointer"
                        >
                          Details
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {filteredRecords.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-slate-950/80 border-t border-slate-800 text-xs">
            <div className="text-slate-400 text-[11px] flex items-center gap-2">
              <span>عرض</span>
              <span className="font-mono font-bold text-ink">{(page - 1) * pageSize + 1} - {Math.min(page * pageSize, filteredRecords.length)}</span>
              <span>من أصل</span>
              <span className="font-mono font-bold text-cyan-300">{filteredRecords.length.toLocaleString()}</span>
              <span>سجل مشاركة</span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-slate-400">سجلات بالصفحة:</span>
              <select
                value={pageSize}
                onChange={e => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-ink font-mono text-[11px] outline-none"
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={200}>200</option>
              </select>

              <div className="flex items-center gap-1 mr-2">
                <button
                  type="button"
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page <= 1}
                  className="p-1.5 rounded-lg bg-slate-850 hover:bg-slate-700 border border-slate-700 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition"
                  title="الصفحة السابقة"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="px-2 font-mono text-[11px] text-slate-300">
                  {page} / {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page >= totalPages}
                  className="p-1.5 rounded-lg bg-slate-850 hover:bg-slate-700 border border-slate-700 text-slate-300 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition"
                  title="الصفحة التالية"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Details Modal */}
      {selectedRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-2xl bg-slate-900 border border-indigo-500/40 rounded-2xl p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
                  <Shield className="w-4 h-4 text-indigo-400" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-ink">Participation Record Diagnostics</h3>
                  <div className="text-xs text-slate-400">Authoritative Java 21 Event & Account Evidence</div>
                </div>
              </div>
              <button
                onClick={() => setSelectedRecord(null)}
                className="w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-ink flex items-center justify-center cursor-pointer transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Diagnostic Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Account Identity</div>
                <div className="space-y-1 font-mono">
                  <div><span className="text-slate-500">Account ID:</span> <span className="text-slate-200">{selectedRecord.accountId}</span></div>
                  <div><span className="text-slate-500">BIGO UID:</span> <span className="text-slate-200">{selectedRecord.accountBigoId}</span></div>
                  <div><span className="text-slate-500">Nickname:</span> <span className="text-slate-200">{selectedRecord.accountNickname}</span></div>
                  <div><span className="text-slate-500">Session Status:</span> <span className="text-emerald-400 font-bold">{selectedRecord.accountSessionStatus}</span></div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Room & Lottery Identity</div>
                <div className="space-y-1 font-mono">
                  <div><span className="text-slate-500">Room ID (64-bit):</span> <span className="text-indigo-300 font-bold">{selectedRecord.roomId}</span></div>
                  <div><span className="text-slate-500">Event ID:</span> <span className="text-slate-200 truncate block">{selectedRecord.eventId}</span></div>
                  <div><span className="text-slate-500">Broadcaster:</span> <span className="text-slate-200">{selectedRecord.broadcaster} (UID {selectedRecord.broadcasterUid})</span></div>
                  <div><span className="text-slate-500">Condition:</span> <span className="text-amber-300">{selectedRecord.conditionLabel} (cond={selectedRecord.cond})</span></div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Room Presence Evidence</div>
                <div className="space-y-1 font-mono">
                  <div><span className="text-slate-500">Presence Status:</span> <span className="text-cyan-300 font-bold">{selectedRecord.roomPresence.status}</span></div>
                  <div><span className="text-slate-500">Presence Mode:</span> <span className="text-slate-300">{selectedRecord.roomPresence.presenceMode}</span></div>
                  <div><span className="text-slate-500">Independently Verified:</span> <span className={selectedRecord.roomPresence.independentlyVerified ? 'text-emerald-400' : 'text-slate-400'}>{String(selectedRecord.roomPresence.independentlyVerified)}</span></div>
                  <div className="text-[11px] text-slate-400 pt-1 leading-relaxed">{selectedRecord.roomPresence.evidence}</div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Participation & Confirmation</div>
                <div className="space-y-1 font-mono">
                  <div><span className="text-slate-500">Action State:</span> <span className="text-indigo-300">{selectedRecord.conditionAction}</span></div>
                  <div><span className="text-slate-500">Action Timestamp:</span> <span className="text-slate-300">{selectedRecord.conditionActionTimestamp || 'None'}</span></div>
                  <div><span className="text-slate-500">Confirmation Status:</span> <span className="text-emerald-400 font-bold">{selectedRecord.externalConfirmationStatus}</span></div>
                  <div><span className="text-slate-500">Evidence Source:</span> <span className="text-slate-300">{selectedRecord.confirmationSource}</span></div>
                  {selectedRecord.failureReason && (
                    <div><span className="text-rose-500">Failure Reason:</span> <span className="text-rose-400">{selectedRecord.failureReason}</span></div>
                  )}
                </div>
              </div>

              {/* V72 Request & Transmission Diagnostics */}
              <div className="p-3.5 rounded-xl bg-slate-950 border border-indigo-500/20 space-y-2">
                <div className="text-[10px] font-bold text-indigo-400 uppercase tracking-wider">V72 Request & Transmission Diagnostics</div>
                <div className="space-y-1 font-mono">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Request Prepared:</span>
                    <span className={`font-bold ${selectedRecord.requestPrepared ? 'text-emerald-400' : 'text-slate-500'}`}>
                      {selectedRecord.requestPrepared ? '✓ YES' : '✗ NO'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Request Transmitted:</span>
                    <span className={`font-bold ${selectedRecord.requestTransmitted ? 'text-emerald-400' : 'text-orange-400'}`}>
                      {selectedRecord.requestTransmitted ? '✓ TRANSMITTED' : '✗ NOT TRANSMITTED'}
                    </span>
                  </div>
                  <div><span className="text-slate-500">Preparation Status:</span> <span className="text-slate-300">{selectedRecord.requestPreparationStatus || 'N/A'}</span></div>
                  <div><span className="text-slate-500">Transmission Status:</span> <span className={`font-bold ${selectedRecord.requestTransmitted ? 'text-emerald-300' : 'text-orange-300'}`}>{selectedRecord.requestTransmissionStatus || 'N/A'}</span></div>
                  <div><span className="text-slate-500">Correlation ID:</span> <span className="text-cyan-300">{selectedRecord.sanitizedCorrelationId || 'N/A'}</span></div>
                  <div><span className="text-slate-500">Response Evidence:</span> <span className="text-slate-300">{selectedRecord.trustedResponseEvidence || 'None'}</span></div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-2 col-span-1 md:col-span-2">
                <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Draw & Reward Verification</div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-[11px] pt-1">
                  <div><span className="text-slate-500 block">Draw Status:</span> <span className="text-slate-200 font-bold">{selectedRecord.drawResult}</span></div>
                  <div><span className="text-slate-500 block">Total Pool:</span> <span className="text-slate-200">{selectedRecord.reward.totalPrizeText}</span></div>
                  <div><span className="text-slate-500 block">Per Winner:</span> <span className="text-slate-200">{selectedRecord.reward.individualAwardText}</span></div>
                  <div><span className="text-slate-500 block">Verified Reward:</span> <span className="text-emerald-400 font-bold">{selectedRecord.rewardText}</span></div>
                </div>
                <div className="grid grid-cols-2 gap-3 font-mono text-[11px] pt-1 border-t border-slate-800 mt-2">
                  <div><span className="text-slate-500 block">Winner Verification:</span> <span className="text-slate-200 font-bold">{selectedRecord.winnerVerification || 'Pending'}</span></div>
                  <div><span className="text-slate-500 block">Reward Credit Verification:</span> <span className={`font-bold ${selectedRecord.rewardCreditVerification === 'Verified' ? 'text-emerald-400' : 'text-slate-400'}`}>{selectedRecord.rewardCreditVerification || 'Unavailable'}</span></div>
                </div>
              </div>
            </div>

            {/* Modal Actions */}
            <div className="flex items-center justify-between pt-4 border-t border-slate-800 text-xs">
              <div className="text-slate-500 text-[11px] flex items-center gap-1">
                <Shield className="w-3 h-3 text-emerald-400" />
                <span>Sensitive tokens, passwords and cookies strictly redacted.</span>
              </div>
              <div className="flex items-center gap-2">
                {onOpenRoom && (
                  <button
                    onClick={() => {
                      onOpenRoom(selectedRecord.roomId, selectedRecord.eventId);
                      setSelectedRecord(null);
                    }}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition-all cursor-pointer"
                  >
                    <Tv className="w-3.5 h-3.5" />
                    <span>View Room In-Engine</span>
                  </button>
                )}
                <a
                  href={`https://www.bigolive.tv/${selectedRecord.broadcasterUid}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium transition-all"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Official Web</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
