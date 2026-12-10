import React, { useState, useEffect, useRef } from 'react';
import {
  Activity,
  Users,
  Gift,
  CheckCircle2,
  AlertTriangle,
  Clock,
  RefreshCw,
  Coins,
  Shield,
  ExternalLink,
  ChevronRight,
  Info,
  Award,
  Lock,
  ArrowRight,
  ListFilter,
  CheckSquare,
  Square,
  FileText,
  Bookmark,
  Bell,
  BellRing,
  Trash2,
  Plus,
  Search,
  Filter,
  Check,
  Radio,
  HelpCircle,
  History,
  X
} from 'lucide-react';
import {
  BigoAccount,
  TreasureBox,
  AccountEligibilityResult,
  MultiAccountParticipationTask,
  V19ParticipationLifecycleState,
  WalletBalance
} from '../types';

export interface WatchedRoom {
  roomId: string;
  broadcasterId: string;
  broadcasterName: string;
  notes: string;
  monitoringEnabled: boolean;
  notificationsEnabled: boolean;
  monitoringStatus: string;
  lastObservedEventId?: string;
  lastObservedPrize?: string;
  lastObservedCountdown?: number;
  lastObservedAt?: string;
  officialRoomUrl: string;
  officialDeepLink: string;
  addedAt: string;
}

interface MultiAccountLotteryDashboardProps {
  accounts: BigoAccount[];
  treasureBoxes: TreasureBox[];
  balances: WalletBalance[];
  onNotification?: (msg: string, type: 'info' | 'success' | 'warning') => void;
}

const LIFECYCLE_STEPS: Array<{ state: V19ParticipationLifecycleState; label: string; num: number }> = [
  { state: 'LOTTERY_DISCOVERED', label: 'Discovered', num: 1 },
  { state: 'ACCOUNT_SELECTED', label: 'Selected', num: 2 },
  { state: 'ELIGIBILITY_CHECKING', label: 'Checking', num: 3 },
  { state: 'ELIGIBLE_VERIFIED', label: 'Eligible', num: 4 },
  { state: 'PARTICIPATION_REQUESTED', label: 'Requested', num: 5 },
  { state: 'UPSTREAM_OPERATION_BLOCKED', label: 'Blocked', num: 6 },
  { state: 'AWAITING_UPSTREAM_CONFIRMATION', label: 'Awaiting Upstream', num: 7 },
  { state: 'PARTICIPATION_CONFIRMED', label: 'Confirmed', num: 8 },
  { state: 'WAITING_FOR_DRAW', label: 'Waiting Draw', num: 9 },
  { state: 'RESULT_CONFIRMED', label: 'Result', num: 10 },
  { state: 'REWARD_PENDING', label: 'Reward Pending', num: 11 },
  { state: 'WALLET_RECONCILED', label: 'Reconciled', num: 12 }
];

export default function MultiAccountLotteryDashboard({
  accounts,
  treasureBoxes,
  balances,
  onNotification
}: MultiAccountLotteryDashboardProps) {
  const [selectedBoxId, setSelectedBoxId] = useState<string>('');
  const [selectedAccountIds, setSelectedAccountIds] = useState<Set<string>>(new Set());
  const [matrix, setMatrix] = useState<AccountEligibilityResult[]>([]);
  const [tasks, setTasks] = useState<MultiAccountParticipationTask[]>([]);
  const [loadingMatrix, setLoadingMatrix] = useState<boolean>(false);
  const [coordinating, setCoordinating] = useState<boolean>(false);
  const [refreshingSessions, setRefreshingSessions] = useState<boolean>(false);
  const [activeAuditTask, setActiveAuditTask] = useState<MultiAccountParticipationTask | null>(null);

  // V46 Watchlist States
  const [watchlist, setWatchlist] = useState<WatchedRoom[]>([]);
  const [showAddWatchModal, setShowAddWatchModal] = useState<boolean>(false);
  const [liveRooms, setLiveRooms] = useState<any[]>([]);
  const [loadingLiveRooms, setLoadingLiveRooms] = useState<boolean>(false);
  const [showLiveRoomsModal, setShowLiveRoomsModal] = useState<boolean>(false);
  const [liveRoomsSearch, setLiveRoomsSearch] = useState<string>('');

  const [drawHistory, setDrawHistory] = useState<any[]>([]);
  const [loadingDrawHistory, setLoadingDrawHistory] = useState<boolean>(false);
  const [showDrawHistoryModal, setShowDrawHistoryModal] = useState<boolean>(false);
  const [coveringAllRooms, setCoveringAllRooms] = useState<boolean>(false);
  const [coverAllLog, setCoverAllLog] = useState<string[]>([]);
  const [showCoverAllLog, setShowCoverAllLog] = useState<boolean>(false);

  const [showRulesModal, setShowRulesModal] = useState<boolean>(false);
  const [newRoomId, setNewRoomId] = useState('');
  const [newBroadcasterId, setNewBroadcasterId] = useState('');
  const [newBroadcasterName, setNewBroadcasterName] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [addingWatch, setAddingWatch] = useState(false);

  // V46 Filters
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'ACTIVE' | 'EXPIRED'>('ACTIVE');
  const [searchQuery, setSearchQuery] = useState('');
  const [filterPrizeType, setFilterPrizeType] = useState<string>('ALL');
  const [filterCondition, setFilterCondition] = useState<string>('ALL');
  const [filterVerification, setFilterVerification] = useState<string>('ALL');

  // V46 Manual Review state
  const [reviewModalEventId, setReviewModalEventId] = useState<string | null>(null);
  const [operatorNotesInput, setOperatorNotesInput] = useState<string>('');
  const [submittingReview, setSubmittingReview] = useState<boolean>(false);

  // V46 Alerts & Browser Notifications
  const [browserNotificationPerm, setBrowserNotificationPerm] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const notifiedEventsRef = useRef<Set<string>>(new Set());

  // V53 Known-Room Verification states
  const [verifyRoomId, setVerifyRoomId] = useState('');
  const [verifyBroadcasterId, setVerifyBroadcasterId] = useState('');
  const [verifyBroadcasterName, setVerifyBroadcasterName] = useState('');
  const [verifyExpectedPrize, setVerifyExpectedPrize] = useState('');
  const [verifyExpectedCond, setVerifyExpectedCond] = useState('');
  const [verifyExpectedCountdown, setVerifyExpectedCountdown] = useState('');
  const [verifyingRoom, setVerifyingRoom] = useState(false);
  const [verifyResult, setVerifyResult] = useState<any | null>(null);
  const [liveDiagnostics, setLiveDiagnostics] = useState<any[]>([]);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);
  const [showLiveDiagnosticsTable, setShowLiveDiagnosticsTable] = useState(false);

  // V45, V46 & V57.1 Directory Coverage & Lifecycle Accounting
  const [coverageData, setCoverageData] = useState<{
    lifecycleStatus: string;
    totalDiscovered: number;
    watchlistedCount: number;
    monitoringScope: number;
    roomsMonitored: number;
    observationDurationSeconds: number;
    genuineLotteryNotificationsObserved: number;
    roomsWithVerifiedLotteryData: number;
    coverageLimitations: string;
    sourceAuthorizationStatus: string;
    globalZeroLotteriesConcluded: boolean;
    roomsFailed: number;
    roomsWithEvents: number;
    eventsActive: number;
    eventsExpired: number;
    eventsUncertain: number;
  }>({
    lifecycleStatus: 'DIRECTORY_UNVERIFIED',
    totalDiscovered: 160,
    watchlistedCount: 0,
    monitoringScope: 20,
    roomsMonitored: 20,
    observationDurationSeconds: 0,
    genuineLotteryNotificationsObserved: 0,
    roomsWithVerifiedLotteryData: 0,
    coverageLimitations: 'Public room WebSockets only observe lotteries in the currently connected room sample; global cross-room lottery directory requires mobile Linkd RPC (URI 479727) with TEE hardware attestation (rCode 527). Zero observed notifications in monitored rooms does NOT conclude zero lotteries exist globally on BIGO LIVE.',
    sourceAuthorizationStatus: 'LBS_AUTHENTICATED_LINKD_BLOCKED_527',
    globalZeroLotteriesConcluded: false,
    roomsFailed: 0,
    roomsWithEvents: 0,
    eventsActive: 0,
    eventsExpired: 0,
    eventsUncertain: 0
  });

  // Filtered Boxes
  const filteredBoxes = treasureBoxes.filter(box => {
    // Status filter
    const isActive = box.status === 'ACTIVE' || box.participationStatus === 'RESULT_PENDING';
    const isExpired = box.status === 'EXPIRED' || (box.remainingSeconds !== undefined && box.remainingSeconds <= 0 && box.participationStatus !== 'RESULT_PENDING');
    if (filterStatus === 'ACTIVE' && !isActive) return false;
    if (filterStatus === 'EXPIRED' && !isExpired) return false;

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchBroadcaster = (box.broadcasterId || '').toLowerCase().includes(q);
      const matchRoom = String(box.roomId || '').toLowerCase().includes(q);
      const matchTitle = (box.roomTitle || '').toLowerCase().includes(q);
      if (!matchBroadcaster && !matchRoom && !matchTitle) return false;
    }

    // Prize type filter
    if (filterPrizeType !== 'ALL') {
      if (filterPrizeType === 'DIAMONDS' && box.prizeCurrency !== 'DIAMONDS') return false;
      if (filterPrizeType === 'BEANS' && box.prizeCurrency !== 'BEANS') return false;
      if (filterPrizeType === 'GIFTS' && box.prizeCurrency !== 'CUSTOM_GIFT') return false;
    }

    // Condition filter
    if (filterCondition !== 'ALL') {
      const cond = (box.condLabel || '').toLowerCase();
      if (filterCondition === 'FREE' && !cond.includes('free') && !cond.includes('open')) return false;
      if (filterCondition === 'FOLLOW' && !cond.includes('follow')) return false;
      if (filterCondition === 'GIFT' && !cond.includes('gift')) return false;
      if (filterCondition === 'PASSWORD' && !cond.includes('password') && !cond.includes('say')) return false;
    }

    // Verification filter
    if (filterVerification !== 'ALL') {
      const vStatus = (box as any).verificationStatus || ((box as any).externalStatus === 'LIVE_VERIFIED' ? 'VERIFIED_EVENT' : 'PARTIALLY_VERIFIED');
      if (filterVerification !== vStatus) return false;
    }

    return true;
  });

  const activeBoxes = filteredBoxes.filter(b => b.status === 'ACTIVE' || b.participationStatus === 'RESULT_PENDING');
  const selectedBox = activeBoxes.find(b => b.id === selectedBoxId || b.actId === selectedBoxId) || activeBoxes[0];

  // Request browser notification permission
  const requestNotificationPermission = async () => {
    if (typeof Notification !== 'undefined') {
      try {
        const perm = await Notification.requestPermission();
        setBrowserNotificationPerm(perm);
        if (perm === 'granted' && onNotification) {
          onNotification('Browser notifications enabled for live Fan Lottery events!', 'success');
        }
      } catch (err) {
        console.warn('Failed to request notification permission:', err);
      }
    }
  };

  // Dispatch alert for newly active verified lottery
  const alertNewVerifiedEvent = (box: TreasureBox) => {
    const id = box.actId || box.id;
    if (notifiedEventsRef.current.has(id)) return;
    notifiedEventsRef.current.add(id);

    if (onNotification) {
      onNotification(`🎉 Active Fan Lottery in Room @${box.broadcasterId || box.roomId}: ${box.prizeNum?.toLocaleString() || ''} ${box.prizeCurrency || ''} (${box.condLabel || 'Free'})!`, 'success');
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        const n = new Notification('BIGO LIVE Fan Lottery Alert!', {
          body: `Room @${box.broadcasterId || box.roomId}: ${box.prizeNum?.toLocaleString() || ''} ${box.prizeCurrency || ''} (${box.condLabel || 'Free'}). Click to open room!`,
          icon: '/favicon.ico'
        });
        n.onclick = () => {
          window.open(box.webUrl || `https://www.bigolive.tv/${box.broadcasterId || box.roomId}`, '_blank', 'noopener,noreferrer');
        };
      } catch (e) {
        console.warn('Browser notification error:', e);
      }
    }
  };

  // Fetch Matrix for selected lottery
  const fetchMatrix = async (actId: string) => {
    if (!actId) return;
    setLoadingMatrix(true);
    try {
      const res = await fetch(`http://localhost:3001/api/lottery/matrix/${actId}`);
      const data = await res.json();
      if (data.data && Array.isArray(data.data)) {
        setMatrix(data.data);
      }
    } catch (err: any) {
      console.error('Failed to fetch eligibility matrix:', err);
    } finally {
      setLoadingMatrix(false);
    }
  };

  // Fetch Active Tasks
  const fetchTasks = async () => {
    try {
      const res = await fetch('http://localhost:3001/api/lottery/tasks');
      const data = await res.json();
      if (data.data && Array.isArray(data.data)) {
        setTasks(data.data);
      }
    } catch (err: any) {
      console.error('Failed to fetch tasks:', err);
    }
  };

  // Fetch Live Rooms from BIGO Production Discovery
  const fetchLiveRooms = async () => {
    setLoadingLiveRooms(true);
    try {
      const res = await fetch('http://localhost:3001/api/rooms');
      const json = await res.json();
      if (Array.isArray(json.data)) {
        setLiveRooms(json.data);
      } else if (json.data?.rooms && Array.isArray(json.data.rooms)) {
        setLiveRooms(json.data.rooms);
      }
    } catch (err: any) {
      console.error('Error fetching live rooms:', err);
    } finally {
      setLoadingLiveRooms(false);
    }
  };

  // Fetch Draw History Ledger
  const fetchDrawHistory = async () => {
    setLoadingDrawHistory(true);
    try {
      const res = await fetch('http://localhost:3001/api/lottery/history');
      const json = await res.json();
      if (json.data?.history && Array.isArray(json.data.history)) {
        setDrawHistory(json.data.history);
      }
    } catch (err: any) {
      console.error('Error fetching draw history:', err);
    } finally {
      setLoadingDrawHistory(false);
    }
  };

  // V53 Known-Room Verification Handler
  const handleVerifyKnownRoom = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!verifyRoomId.trim() && !verifyBroadcasterId.trim()) {
      if (onNotification) onNotification('Please provide either a Room ID or Broadcaster UID', 'warning');
      return;
    }
    setVerifyingRoom(true);
    setVerifyResult(null);
    try {
      const res = await fetch('/api/lottery/verify-known-room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: verifyRoomId.trim(),
          broadcasterId: verifyBroadcasterId.trim(),
          broadcasterName: verifyBroadcasterName.trim(),
          expectedPrize: verifyExpectedPrize.trim(),
          expectedCond: verifyExpectedCond.trim(),
          expectedCountdown: verifyExpectedCountdown.trim() ? Number(verifyExpectedCountdown.trim()) : undefined
        })
      });
      const data = await res.json();
      setVerifyResult(data);
      if (res.ok && data.success) {
        if (data.verificationResult === 'MATCHED_VERIFIED_EVENT') {
          if (onNotification) onNotification(`Found matching lottery in room #${data.roomId}!`, 'success');
        } else {
          if (onNotification) onNotification(`Room evaluated: ${data.verificationResult}`, 'info');
        }
        await fetchWatchlist();
        await fetchLiveDiagnostics();
      } else {
        if (onNotification) onNotification(data.message || 'Verification failed', 'warning');
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Error verifying room: ${err.message}`, 'warning');
    } finally {
      setVerifyingRoom(false);
    }
  };

  const fetchLiveDiagnostics = async () => {
    setLoadingDiagnostics(true);
    try {
      const res = await fetch('/api/lottery/diagnostics');
      if (res.ok) {
        const data = await res.json();
        setLiveDiagnostics(data.rooms || []);
      }
    } catch (err) {
      console.error('Failed to fetch diagnostics', err);
    } finally {
      setLoadingDiagnostics(false);
    }
  };

  // Quick Add Room to Watchlist from Explorer
  const handleQuickWatch = async (rId: string, bId: string, name: string) => {
    try {
      const res = await fetch('http://localhost:3001/api/lottery/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: rId,
          broadcasterId: bId,
          broadcasterName: name,
          notes: 'Added from Live Stream Explorer'
        })
      });
      if (res.ok) {
        if (onNotification) onNotification(`Added @${name || bId} to Lottery Watchlist!`, 'success');
        await fetchWatchlist();
        await fetchCoverage();
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Watchlist error: ${err.message}`, 'warning');
    }
  };

  // Fetch Watchlist
  const fetchWatchlist = async () => {
    try {
      const res = await fetch('http://localhost:3001/api/lottery/watchlist');
      const data = await res.json();
      if (data && Array.isArray(data.watchlist)) {
        setWatchlist(data.watchlist);
      }
    } catch (err: any) {
      console.warn('Failed to fetch watchlist:', err);
    }
  };

  // Fetch Coverage & Provenance Data
  const fetchCoverage = async () => {
    try {
      const res = await fetch('http://localhost:3001/api/lottery/directory');
      const data = await res.json();
      const payload = data.data || data;
      const nextCoverage = {
        lifecycleStatus: payload.directoryLifecycleStatus || 'DIRECTORY_UNVERIFIED',
        totalDiscovered: payload.totalDiscoveredRooms ?? 160,
        watchlistedCount: payload.watchlistedRoomsCount ?? 0,
        monitoringScope: payload.monitoringScopeRooms ?? 20,
        roomsMonitored: payload.roomsMonitored ?? payload.roomsActuallyMonitored ?? 20,
        observationDurationSeconds: payload.observationDurationSeconds ?? 0,
        genuineLotteryNotificationsObserved: payload.genuineLotteryNotificationsObserved ?? 0,
        roomsWithVerifiedLotteryData: payload.roomsWithVerifiedLotteryData ?? payload.roomsWithVerifiedEvents ?? 0,
        coverageLimitations: payload.coverageLimitations || 'Public room WebSockets only observe lotteries in the currently connected room sample; global cross-room lottery directory requires mobile Linkd RPC (URI 479727) with TEE hardware attestation (rCode 527).',
        sourceAuthorizationStatus: payload.sourceAuthorizationStatus || 'LBS_AUTHENTICATED_LINKD_BLOCKED_527',
        globalZeroLotteriesConcluded: false,
        roomsFailed: payload.roomsUnavailableOrFailed ?? 0,
        roomsWithEvents: payload.roomsWithVerifiedLotteryData ?? payload.roomsWithVerifiedEvents ?? 0,
        eventsActive: payload.eventsCurrentlyActive ?? payload.count ?? 0,
        eventsExpired: payload.eventsExpired ?? 0,
        eventsUncertain: payload.eventsUncertainProvenance ?? 0
      };
      setCoverageData(nextCoverage);
      return nextCoverage;
    } catch (err: any) {
      console.warn('Failed to fetch coverage:', err);
      return null;
    }
  };

  // Add Room to Watchlist
  const handleAddWatchRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const bId = newBroadcasterId.trim() || newRoomId.trim();
    const rId = newRoomId.trim() || newBroadcasterId.trim();
    if (!bId) {
      if (onNotification) onNotification('Please enter a Broadcaster ID or Room ID.', 'warning');
      return;
    }
    setAddingWatch(true);
    try {
      const res = await fetch('http://localhost:3001/api/lottery/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: rId,
          broadcasterId: bId,
          broadcasterName: newBroadcasterName.trim() || undefined,
          notes: newNotes.trim()
        })
      });
      const data = await res.json();
      if (res.ok) {
        if (onNotification) onNotification(`Room @${bId} added to My Lottery Watchlist!`, 'success');
        setNewRoomId('');
        setNewBroadcasterId('');
        setNewBroadcasterName('');
        setNewNotes('');
        setShowAddWatchModal(false);
        await fetchWatchlist();
        await fetchCoverage();
      } else {
        if (onNotification) onNotification(data.message || 'Failed to add room to watchlist.', 'warning');
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Watchlist error: ${err.message}`, 'warning');
    } finally {
      setAddingWatch(false);
    }
  };

  // Delete Room from Watchlist
  const handleDeleteWatchRoom = async (roomId: string) => {
    try {
      const res = await fetch(`http://localhost:3001/api/lottery/watchlist/${encodeURIComponent(roomId)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        if (onNotification) onNotification(`Room #${roomId} removed from Watchlist.`, 'info');
        await fetchWatchlist();
        await fetchCoverage();
      }
    } catch (err: any) {
      console.error('Failed to delete watched room:', err);
    }
  };

  // Toggle Watchlist Monitoring or Notifications
  const handleToggleWatchRoom = async (roomId: string, type: 'monitoring' | 'notifications', enabled: boolean) => {
    try {
      const res = await fetch(`http://localhost:3001/api/lottery/watchlist/${encodeURIComponent(roomId)}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type, enabled })
      });
      if (res.ok) {
        await fetchWatchlist();
        await fetchCoverage();
      }
    } catch (err: any) {
      console.error('Failed to toggle watched room:', err);
    }
  };

  // Auto-Refresh Sessions
  const handleAutoRefreshSessions = async () => {
    setRefreshingSessions(true);
    try {
      const res = await fetch('http://localhost:3001/api/accounts/refresh', { method: 'POST' });
      const data = await res.json();
      if (onNotification) onNotification('Account sessions refreshed to rolling 7-day validity.', 'success');
    } catch (err: any) {
      if (onNotification) onNotification(`Failed to refresh sessions: ${err.message}`, 'warning');
    } finally {
      setRefreshingSessions(false);
    }
  };

  // Submit Manual Review Notes
  const handleSubmitReview = async () => {
    if (!reviewModalEventId) return;
    setSubmittingReview(true);
    try {
      const res = await fetch(`http://localhost:3001/api/lottery/events/${encodeURIComponent(reviewModalEventId)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notes: operatorNotesInput })
      });
      if (res.ok) {
        if (onNotification) onNotification(`Event #${reviewModalEventId.slice(-6)} marked manually reviewed.`, 'success');
        setReviewModalEventId(null);
        setOperatorNotesInput('');
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Review error: ${err.message}`, 'warning');
    } finally {
      setSubmittingReview(false);
    }
  };

  useEffect(() => {
    if (selectedBox) {
      setSelectedBoxId(selectedBox.actId || selectedBox.id);
      fetchMatrix(selectedBox.actId || selectedBox.id);
    }
    fetchTasks();
    fetchCoverage();
    fetchWatchlist();
    fetchLiveRooms();
    fetchDrawHistory();
    const interval = setInterval(() => {
      fetchTasks();
      fetchCoverage();
      fetchWatchlist();
    }, 6000);
    return () => clearInterval(interval);
  }, [selectedBox?.actId]);

  // Alert on active verified boxes
  useEffect(() => {
    for (const box of activeBoxes) {
      alertNewVerifiedEvent(box);
    }
  }, [activeBoxes.length]);

  // Handle Box Selection
  const handleSelectBox = (box: TreasureBox) => {
    setSelectedBoxId(box.actId || box.id);
    setSelectedAccountIds(new Set());
    fetchMatrix(box.actId || box.id);
  };

  // Select all ELIGIBLE_VERIFIED accounts
  const handleSelectAllEligible = () => {
    const eligibleIds = matrix
      .filter(m => m.state === 'ELIGIBLE_VERIFIED')
      .map(m => m.accountId);
    setSelectedAccountIds(new Set(eligibleIds));
    if (onNotification) {
      onNotification(`Selected ${eligibleIds.length} eligible account(s).`, 'info');
    }
  };

  // Select all valid and connected accounts to enter lottery simultaneously
  const handleSelectAllValid = () => {
    const validIds = matrix
      .filter(m => m.state !== 'SESSION_EXPIRED' && m.conditionDetails?.sessionStatus !== 'NOT_FOUND')
      .map(m => m.accountId);
    const idsToSelect = validIds.length > 0 ? validIds : matrix.map(m => m.accountId);
    setSelectedAccountIds(new Set(idsToSelect));
    if (onNotification) {
      onNotification(`Selected ${idsToSelect.length} valid accounts ready for simultaneous lottery participation!`, 'success');
    }
  };

  // Toggle single account selection
  const handleToggleAccount = (accId: string) => {
    setSelectedAccountIds(prev => {
      const next = new Set(prev);
      if (next.has(accId)) next.delete(accId);
      else next.add(accId);
      return next;
    });
  };

  // Coordinate Selected Accounts
  const handleCoordinate = async () => {
    if (!selectedBox || selectedAccountIds.size === 0) return;
    setCoordinating(true);
    try {
      const res = await fetch('http://localhost:3001/api/lottery/coordinate-multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actId: selectedBox.actId || selectedBox.id,
          accountIds: Array.from(selectedAccountIds),
          condType: selectedBox.condType,
          wordOrKey: selectedBox.condWord || selectedBox.condLabel
        })
      });
      const data = await res.json();
      if (data.data) {
        if (onNotification) {
          onNotification(data.data.summary, 'success');
        }
        await fetchTasks();
      } else {
        if (onNotification) {
          onNotification(data.message || 'Coordination failed', 'warning');
        }
      }
    } catch (err: any) {
      if (onNotification) onNotification(`Error: ${err.message}`, 'warning');
    } finally {
      setCoordinating(false);
    }
  };

  // Cover ALL active lottery rooms simultaneously with ALL valid accounts
  const handleCoverAllRooms = async () => {
    const roomsToCover = activeBoxes.filter(b => b.actId || b.id);
    if (roomsToCover.length === 0) {
      if (onNotification) onNotification('No active lottery rooms found to cover.', 'warning');
      return;
    }
    // Use all valid account IDs
    const validAccountIds = accounts
      .filter(a =>
        a.connectionStatus === 'LINKD_AUTHENTICATED' ||
        a.connectionStatus === 'LBS_AUTHENTICATED' ||
        a.connectionStatus === 'CONNECTED'
      )
      .map(a => a.id);
    if (validAccountIds.length === 0) {
      if (onNotification) onNotification('No valid connected accounts to coordinate.', 'warning');
      return;
    }

    setCoveringAllRooms(true);
    setCoverAllLog([]);
    setShowCoverAllLog(true);

    if (onNotification) {
      onNotification(
        `🚀 Covering ${roomsToCover.length} active rooms with ${validAccountIds.length} accounts simultaneously!`,
        'success'
      );
    }

    // Fire all rooms in parallel
    const results = await Promise.allSettled(
      roomsToCover.map(async box => {
        const actId = box.actId || box.id;
        try {
          const res = await fetch('http://localhost:3001/api/lottery/coordinate-multi', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              actId,
              accountIds: validAccountIds,
              condType: box.condType,
              wordOrKey: box.condWord || box.condLabel
            })
          });
          const data = await res.json();
          const summary = data.data?.summary || data.message || 'submitted';
          setCoverAllLog(prev => [...prev, `✅ Room ${box.roomId || actId}: ${summary}`]);
          return { actId, ok: true, summary };
        } catch (err: any) {
          setCoverAllLog(prev => [...prev, `❌ Room ${box.roomId || actId}: ${err.message}`]);
          return { actId, ok: false, error: err.message };
        }
      })
    );

    const succeeded = results.filter(r => r.status === 'fulfilled' && (r.value as any).ok).length;
    const failed = roomsToCover.length - succeeded;
    setCoverAllLog(prev => [
      ...prev,
      ``,
      `📊 Done: ${succeeded}/${roomsToCover.length} rooms covered${failed > 0 ? `, ${failed} failed` : ' ✓'}`
    ]);
    if (onNotification) {
      onNotification(
        `Covered ${succeeded}/${roomsToCover.length} rooms with ${validAccountIds.length} accounts. ${failed > 0 ? `${failed} failed.` : 'All successful!'}`,
        succeeded > 0 ? 'success' : 'warning'
      );
    }
    await fetchTasks();
    setCoveringAllRooms(false);
  };

  // Badge Color Helper
  const getEligibilityBadge = (state: string) => {
    switch (state) {
      case 'ELIGIBLE_VERIFIED':
        return 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30';
      case 'REQUIREMENT_INCOMPLETE':
        return 'bg-amber-500/20 text-amber-400 border-amber-500/30';
      case 'ELIGIBILITY_UNKNOWN':
        return 'bg-blue-500/20 text-blue-400 border-blue-500/30';
      case 'SESSION_EXPIRED':
        return 'bg-red-500/20 text-red-400 border-red-500/30';
      case 'AUTHORIZATION_REQUIRED':
        return 'bg-orange-500/20 text-orange-400 border-orange-500/30';
      default:
        return 'bg-slate-500/20 text-slate-400 border-slate-500/30';
    }
  };

  const getOperationalCategoryBadge = (task: MultiAccountParticipationTask) => {
    if (task.state === 'UPSTREAM_OPERATION_BLOCKED' || task.isBlocked || (task as any).participationStatus === 'NOT_SUBMITTED') {
      return { label: 'NOT_SUBMITTED (LINKD_AUTH_UNAVAILABLE)', color: 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-bold' };
    }
    if (task.state === 'PARTICIPATION_CONFIRMED' || task.state === 'WAITING_FOR_DRAW' || task.state === 'RESULT_CONFIRMED' || task.state === 'WALLET_RECONCILED') {
      return { label: 'SERVER CONFIRMED', color: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold' };
    }
    if (task.state === 'AWAITING_UPSTREAM_CONFIRMATION') {
      return { label: 'UPSTREAM REQUEST SUBMITTED', color: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40 font-bold' };
    }
    return { label: 'NOT_SUBMITTED', color: 'bg-amber-500/20 text-amber-300 border-amber-500/40 font-bold' };
  };

  const getLifecycleStateBadge = (state: V19ParticipationLifecycleState) => {
    switch (state) {
      case 'WALLET_RECONCILED':
      case 'RESULT_CONFIRMED':
      case 'PARTICIPATION_CONFIRMED':
        return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40';
      case 'AWAITING_UPSTREAM_CONFIRMATION':
      case 'WAITING_FOR_DRAW':
      case 'REWARD_PENDING':
        return 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40';
      case 'PARTICIPATION_REQUESTED':
        return 'bg-blue-500/20 text-blue-300 border-blue-500/40';
      case 'UPSTREAM_OPERATION_BLOCKED':
        return 'bg-rose-500/20 text-rose-300 border-rose-500/40 font-bold';
      case 'ELIGIBLE_VERIFIED':
        return 'bg-indigo-500/20 text-indigo-300 border-indigo-500/40';
      case 'CONDITION_INCOMPLETE':
      case 'REQUIREMENT_INCOMPLETE':
        return 'bg-amber-500/20 text-amber-300 border-amber-500/40';
      default:
        return 'bg-slate-500/20 text-slate-300 border-slate-500/40';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 border border-indigo-500/30 rounded-2xl p-6 shadow-2xl relative overflow-hidden">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-2xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400 shadow-inner">
              <Users className="w-7 h-7" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-xl font-bold text-white tracking-wide">Multi-Account Fan Lottery Dashboard</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
                  CANONICAL 12-STATE ENGINE
                </span>
              </div>
              <p className="text-sm text-slate-400 mt-1">
                Centralized multi-account eligibility evaluation, simultaneous coordination, and authoritative reward reconciliation without emulator dependencies or fake claims.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={requestNotificationPermission}
              className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition shadow-sm border ${
                browserNotificationPerm === 'granted'
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30'
              }`}
              title="Toggle browser push notifications for newly active lotteries"
            >
              {browserNotificationPerm === 'granted' ? <BellRing className="w-3.5 h-3.5 text-emerald-400" /> : <Bell className="w-3.5 h-3.5 text-amber-400" />}
              {browserNotificationPerm === 'granted' ? 'Alerts Active' : 'Enable Alerts'}
            </button>

            <button
              onClick={handleAutoRefreshSessions}
              disabled={refreshingSessions}
              className="px-3 py-2 rounded-xl bg-blue-600/30 text-blue-300 border border-blue-500/40 hover:bg-blue-600/40 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
              title="Auto-refresh account sessions to rolling 7-day validity"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingSessions ? 'animate-spin' : ''}`} /> Auto-Refresh Sessions
            </button>

            <button
              onClick={async () => {
                try {
                  await fetch('http://localhost:3001/api/lottery/refresh-directory', { method: 'POST' });
                  const cov = await fetchCoverage();
                  if (onNotification) {
                    const count = cov?.eventsActive ?? 0;
                    const monitored = cov?.roomsMonitored ?? 0;
                    if (count > 0) {
                      onNotification(`Discovered ${count} verified active Fan Lottery event(s) across ${monitored} monitored rooms.`, 'success');
                    } else {
                      onNotification(`Scanned ${monitored} monitored rooms: 0 active Fan Lottery notifications observed in current sample (global directory gated by Linkd rCode 527).`, 'info');
                    }
                  }
                  if (selectedBox) fetchMatrix(selectedBox.actId || selectedBox.id);
                  fetchTasks();
                } catch {}
              }}
              className="px-3.5 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold flex items-center gap-2 transition shadow-md"
            >
              <RefreshCw className="w-4 h-4" /> Scan Live Lotteries
            </button>
            <button
              onClick={() => {
                if (selectedBox) fetchMatrix(selectedBox.actId || selectedBox.id);
                fetchTasks();
                fetchCoverage();
                fetchWatchlist();
              }}
              disabled={loadingMatrix}
              className="px-3.5 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 text-xs font-semibold hover:bg-slate-700 flex items-center gap-2 transition"
            >
              <RefreshCw className={`w-4 h-4 ${loadingMatrix ? 'animate-spin' : ''}`} /> Refresh Matrix
            </button>

            <button
              onClick={() => {
                fetchLiveRooms();
                setShowLiveRoomsModal(true);
              }}
              className="px-3 py-2 rounded-xl bg-teal-600/30 text-teal-300 border border-teal-500/40 hover:bg-teal-600/40 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
              title="Explore upstream discovered live rooms from BIGO production CDN"
            >
              <Radio className="w-3.5 h-3.5 text-teal-400" /> Live Streams {liveRooms.length > 0 && `(${liveRooms.length})`}
            </button>

            <button
              onClick={() => {
                fetchDrawHistory();
                setShowDrawHistoryModal(true);
              }}
              className="px-3 py-2 rounded-xl bg-amber-600/30 text-amber-300 border border-amber-500/40 hover:bg-amber-600/40 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
              title="View authoritative draw outcomes and prize ledger"
            >
              <History className="w-3.5 h-3.5 text-amber-400" /> Draw History {drawHistory.length > 0 && `(${drawHistory.length})`}
            </button>

            {/* ── COVER ALL ACTIVE ROOMS ── */}
            <button
              onClick={handleCoverAllRooms}
              disabled={coveringAllRooms || activeBoxes.length === 0}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition shadow-sm ${
                coveringAllRooms
                  ? 'bg-purple-700/40 text-purple-300 border-purple-500/50 cursor-wait animate-pulse'
                  : activeBoxes.length === 0
                  ? 'bg-slate-800 text-slate-500 border-slate-700 cursor-not-allowed'
                  : 'bg-purple-600/30 text-purple-200 border-purple-500/40 hover:bg-purple-600/50'
              }`}
              title={`Enter ALL ${activeBoxes.length} active lottery rooms with ALL valid accounts simultaneously`}
            >
              {coveringAllRooms
                ? <><RefreshCw className="w-3.5 h-3.5 animate-spin" /> Covering {activeBoxes.length} Rooms...</>
                : <><Activity className="w-3.5 h-3.5" /> Cover All Rooms ({activeBoxes.length})</>
              }
            </button>
            {coverAllLog.length > 0 && (
              <button
                onClick={() => setShowCoverAllLog(v => !v)}
                className="px-2.5 py-2 rounded-xl bg-slate-700/60 text-slate-300 border border-slate-600 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1 transition"
              >
                <FileText className="w-3.5 h-3.5" /> Log
              </button>
            )}

            <button
              onClick={() => setShowRulesModal(true)}
              className="px-3 py-2 rounded-xl bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 hover:bg-indigo-600/40 text-xs font-semibold flex items-center gap-1.5 transition shadow-sm"
              title="View official BIGO Fan Lottery protocol and condition rules"
            >
              <HelpCircle className="w-3.5 h-3.5 text-indigo-400" /> Rules & Protocol
            </button>
          </div>
        </div>

        {/* Top KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mt-6 pt-6 border-t border-slate-800">
          <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800">
            <div className="text-xs text-slate-400 uppercase font-semibold">Registered Accounts</div>
            <div className="text-lg font-bold text-white mt-1">{accounts.length} total ({accounts.filter(a => a.connectionStatus === 'CONNECTED' || a.connectionStatus === 'LBS_AUTHENTICATED').length} active)</div>
          </div>
          <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800">
            <div className="text-xs text-slate-400 uppercase font-semibold">Active Fan Lotteries</div>
            <div className="text-lg font-bold text-pink-400 mt-1">{activeBoxes.length} verified events</div>
          </div>
          <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800">
            <div className="text-xs text-slate-400 uppercase font-semibold">My Watchlist</div>
            <div className="text-lg font-bold text-amber-300 mt-1">{watchlist.length} rooms ({watchlist.filter(w => w.monitoringEnabled).length} active)</div>
          </div>
          <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800">
            <div className="text-xs text-slate-400 uppercase font-semibold">Eligible for Selection</div>
            <div className="text-lg font-bold text-emerald-400 mt-1">
              {matrix.filter(m => m.state === 'ELIGIBLE_VERIFIED').length} accounts
            </div>
          </div>
          <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800">
            <div className="text-xs text-slate-400 uppercase font-semibold">Coordinated Tasks</div>
            <div className="text-lg font-bold text-cyan-400 mt-1">{tasks.length} active</div>
          </div>
        </div>
      </div>

      {/* Section 0: My Lottery Watchlist */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-amber-400" />
            <h3 className="text-base font-bold text-white">My Lottery Watchlist</h3>
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40">
              {watchlist.length} Rooms
            </span>
          </div>

          <button
            onClick={() => setShowAddWatchModal(!showAddWatchModal)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30 transition flex items-center gap-1.5 self-start sm:self-auto"
          >
            <Plus className="w-4 h-4" /> {showAddWatchModal ? 'Close Form' : 'Add Broadcaster / Room'}
          </button>
        </div>

        {/* Quick Add Form */}
        {showAddWatchModal && (
          <form onSubmit={handleAddWatchRoom} className="mb-6 p-4 bg-slate-950/80 border border-slate-800 rounded-xl space-y-3">
            <div className="text-xs font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
              <Plus className="w-3.5 h-3.5 text-amber-400" /> Add Live Room to Priority Monitoring
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Broadcaster / BIGO ID *</label>
                <input
                  type="text"
                  placeholder="e.g. 519501595 or username"
                  value={newBroadcasterId}
                  onChange={e => setNewBroadcasterId(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-amber-400"
                  required
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Room ID (optional)</label>
                <input
                  type="text"
                  placeholder="e.g. 2384792182"
                  value={newRoomId}
                  onChange={e => setNewRoomId(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Broadcaster Nickname</label>
                <input
                  type="text"
                  placeholder="e.g. TopGamerLive"
                  value={newBroadcasterName}
                  onChange={e => setNewBroadcasterName(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="text-[11px] text-slate-400 block mb-1">Operator Notes</label>
                <input
                  type="text"
                  placeholder="e.g. Regularly hosts 5000💎 lotteries"
                  value={newNotes}
                  onChange={e => setNewNotes(e.target.value)}
                  className="w-full px-3 py-1.5 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-amber-400"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddWatchModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addingWatch}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 transition flex items-center gap-1.5 shadow"
              >
                {addingWatch ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                Save to Watchlist
              </button>
            </div>
          </form>
        )}

        {/* Watched Rooms Grid */}
        {watchlist.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {watchlist.map(room => (
              <div key={room.roomId} className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-xl relative overflow-hidden flex flex-col justify-between">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-1.5">
                        <span>@{room.broadcasterId}</span>
                        {room.broadcasterName && room.broadcasterName !== ('Anchor_' + room.broadcasterId) && (
                          <span className="text-[11px] text-slate-400 font-normal">({room.broadcasterName})</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">Room #{room.roomId}</div>
                    </div>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                      room.monitoringStatus === 'MONITORING'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : (room.monitoringStatus === 'CONNECTING'
                            ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                            : 'bg-slate-800 text-slate-400 border-slate-700')
                    }`}>
                      {room.monitoringStatus}
                    </span>
                  </div>

                  {room.notes && (
                    <div className="text-[11px] text-slate-400 italic mt-2 bg-slate-900/60 p-1.5 rounded border border-slate-800/80">
                      📝 {room.notes}
                    </div>
                  )}

                  {room.lastObservedEventId && (
                    <div className="mt-2 text-[11px] text-emerald-400 bg-emerald-950/30 p-1.5 rounded border border-emerald-500/30 flex items-center justify-between">
                      <span>Last: {room.lastObservedPrize || 'Event Observed'}</span>
                      <span className="font-mono text-[10px]">#{room.lastObservedEventId.slice(-6)}</span>
                    </div>
                  )}
                </div>

                <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1 cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                      <input
                        type="checkbox"
                        checked={room.monitoringEnabled}
                        onChange={e => handleToggleWatchRoom(room.roomId, 'monitoring', e.target.checked)}
                        className="rounded border-slate-700 text-amber-500 focus:ring-0"
                      />
                      <span>Monitor</span>
                    </label>

                    <label className="flex items-center gap-1 cursor-pointer text-[11px] text-slate-400 hover:text-slate-200">
                      <input
                        type="checkbox"
                        checked={room.notificationsEnabled}
                        onChange={e => handleToggleWatchRoom(room.roomId, 'notifications', e.target.checked)}
                        className="rounded border-slate-700 text-amber-500 focus:ring-0"
                      />
                      <span>Alerts</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <a
                      href={room.officialRoomUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-semibold flex items-center gap-1 transition"
                      title="Open official live room in browser"
                    >
                      <ExternalLink className="w-3 h-3 text-cyan-400" /> Open Room
                    </a>
                    <button
                      onClick={() => handleDeleteWatchRoom(room.roomId)}
                      className="p-1 rounded text-slate-500 hover:text-rose-400 transition"
                      title="Remove from watchlist"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-6 text-slate-500 text-xs italic bg-slate-950/40 rounded-xl border border-slate-800">
            No rooms currently in My Lottery Watchlist. Click "Add Broadcaster / Room" above to prioritize your favorite live streamers.
          </div>
        )}
      </div>

      {/* Section 0.5: Real-Time Known-Room Verification (Official App Cross-Check) */}
      <div className="bg-slate-900 border-2 border-indigo-500/40 rounded-2xl p-6 shadow-2xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-black text-white flex items-center gap-2">
                <span>Real-Time Known-Room Verification</span>
                <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                  V53 Live Diagnostic Workflow
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Cross-check visibly active lotteries from the official mobile application against live authorized monitoring.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={fetchLiveDiagnostics}
              disabled={loadingDiagnostics}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingDiagnostics ? 'animate-spin text-indigo-400' : ''}`} />
              <span>{loadingDiagnostics ? 'Fetching...' : 'Refresh Active Connections'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLiveDiagnosticsTable(!showLiveDiagnosticsTable)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600/30 text-indigo-300 border border-indigo-500/40 hover:bg-indigo-600/40 transition flex items-center gap-1.5"
            >
              <Activity className="w-3.5 h-3.5" />
              <span>{showLiveDiagnosticsTable ? 'Hide Connections' : 'Show All Monitored Rooms'}</span>
            </button>
          </div>
        </div>

        {/* Verification Form */}
        <form onSubmit={handleVerifyKnownRoom} className="p-4 bg-slate-950/70 border border-slate-800 rounded-xl space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                BIGO Live Room ID *
              </label>
              <input
                type="text"
                placeholder="e.g. 7022173297074080000 (Numeric 64-bit)"
                value={verifyRoomId}
                onChange={e => setVerifyRoomId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-indigo-400"
              />
              <span className="text-[10px] text-slate-500">Numeric 64-bit identifier from stream URL or sharing link</span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Broadcaster UID (Numeric 32-bit)
              </label>
              <input
                type="text"
                placeholder="e.g. 787791501 or 519501595"
                value={verifyBroadcasterId}
                onChange={e => setVerifyBroadcasterId(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-indigo-400"
              />
              <span className="text-[10px] text-slate-500">Official numeric user ID (max 2147483647)</span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Broadcaster Display Name (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. LUCKY -- 4 or Official Streamer"
                value={verifyBroadcasterName}
                onChange={e => setVerifyBroadcasterName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
              />
              <span className="text-[10px] text-slate-500">Label for audit trail and watchlist entry</span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Expected Prize from Mobile App (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. 1000 Diamonds or 500"
                value={verifyExpectedPrize}
                onChange={e => setVerifyExpectedPrize(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
              />
              <span className="text-[10px] text-slate-500">Visible prize value on mobile dialog</span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Expected Participation Condition (Optional)
              </label>
              <select
                value={verifyExpectedCond}
                onChange={e => setVerifyExpectedCond(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400"
              >
                <option value="">-- Any Condition / Unspecified --</option>
                <option value="Say the password">Say the password (Keyword / Word)</option>
                <option value="Send Gift">Send Gift (Key / Gift)</option>
                <option value="Share the room">Share the room</option>
                <option value="Follow Broadcaster">Follow Broadcaster</option>
                <option value="Join Fans Club">Join Fans Club</option>
              </select>
              <span className="text-[10px] text-slate-500">Requirement shown under anchor name</span>
            </div>

            <div>
              <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                Expected Countdown Sec (Optional)
              </label>
              <input
                type="number"
                placeholder="e.g. 180"
                value={verifyExpectedCountdown}
                onChange={e => setVerifyExpectedCountdown(e.target.value)}
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-indigo-400"
              />
              <span className="text-[10px] text-slate-500">Approximate seconds remaining</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
            <div className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-indigo-400" />
              <span>Strict Validation: Rejects placeholders like <code>OFFICIAL_APP_*</code> and non-numeric display names.</span>
            </div>

            <button
              type="submit"
              disabled={verifyingRoom}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs shadow-lg shadow-indigo-600/30 transition flex items-center gap-2 cursor-pointer"
            >
              {verifyingRoom ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-white" />
                  <span>Connecting &amp; Evaluating Room...</span>
                </>
              ) : (
                <>
                  <Activity className="w-4 h-4 text-indigo-200" />
                  <span>Verify Known Room in Real-Time</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Verification Result Card */}
        {verifyResult && (
          <div className="p-5 bg-slate-950 border border-indigo-500/30 rounded-xl space-y-4 animate-fadeIn">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <span className={`px-3 py-1 rounded-full text-xs font-black tracking-wide ${
                  verifyResult.verificationResult === 'MATCHED_VERIFIED_EVENT'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                    : verifyResult.verificationResult === 'NO_MATCHING_EVENT_OBSERVED'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : verifyResult.verificationResult === 'MONITORING_PARTIAL'
                    ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                    : verifyResult.verificationResult === 'PARSE_FAILED'
                    ? 'bg-purple-500/20 text-purple-300 border border-purple-500/40'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                }`}>
                  {verifyResult.verificationResult}
                </span>

                <span className="text-xs font-bold text-white">
                  Room #{verifyResult.roomId} (@{verifyResult.broadcasterName || verifyResult.broadcasterUid})
                </span>
              </div>

              <div className="flex items-center gap-3">
                <a
                  href={verifyResult.officialRoomUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-indigo-400 hover:text-indigo-300 font-semibold flex items-center gap-1 hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Open Official Room</span>
                </a>
                <span className="text-slate-600">|</span>
                <a
                  href={verifyResult.officialDeepLink}
                  className="text-xs text-purple-400 hover:text-purple-300 font-semibold flex items-center gap-1 hover:underline"
                >
                  <span>Mobile Deep Link</span>
                </a>
              </div>
            </div>

            {/* Diagnostic Reason */}
            <div className="p-3 bg-slate-900/90 border border-slate-800 rounded-lg space-y-1.5">
              <div className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                <Info className="w-3.5 h-3.5 text-indigo-400" /> Diagnostic Assessment:
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {verifyResult.diagnosticReason}
              </p>
            </div>

            {/* Telemetry Metrics */}
            {verifyResult.diagnostics && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-[10px] text-slate-400 uppercase">Connection State</div>
                    <div className="text-sm font-bold text-white font-mono mt-0.5">
                      {verifyResult.diagnostics.state}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-[10px] text-slate-400 uppercase">Packets Received</div>
                    <div className="text-sm font-bold text-emerald-400 font-mono mt-0.5">
                      {verifyResult.diagnostics.packetsReceived}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-[10px] text-slate-400 uppercase">Lottery URI 335855</div>
                    <div className="text-sm font-bold text-purple-400 font-mono mt-0.5">
                      {verifyResult.diagnostics.lotteryNotificationsReceived}
                    </div>
                  </div>
                  <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg">
                    <div className="text-[10px] text-slate-400 uppercase">Parsing Failures</div>
                    <div className="text-sm font-bold text-rose-400 font-mono mt-0.5">
                      {verifyResult.diagnostics.parsingErrors}
                    </div>
                  </div>
                </div>

                {/* Event Categories Breakdown */}
                {verifyResult.diagnostics.eventCategoriesCount && (
                  <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2">
                    <div className="text-[11px] font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                      <span>Observed Protocol Event Categories:</span>
                      <span className="text-[10px] text-slate-400 font-normal">Real-Time WebSocket Demux</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono">
                      <div className="p-2 bg-slate-950/80 rounded border border-slate-850">
                        <span className="text-slate-400 block text-[10px]">Chat Comments:</span>
                        <span className="font-bold text-teal-300">{verifyResult.diagnostics.eventCategoriesCount.chatComments ?? 0}</span>
                      </div>
                      <div className="p-2 bg-slate-950/80 rounded border border-slate-850">
                        <span className="text-slate-400 block text-[10px]">Gift Notifs (760969):</span>
                        <span className="font-bold text-amber-300">{verifyResult.diagnostics.eventCategoriesCount.giftNotifications ?? 0}</span>
                      </div>
                      <div className="p-2 bg-slate-950/80 rounded border border-slate-850">
                        <span className="text-slate-400 block text-[10px]">Room Stats (2060425):</span>
                        <span className="font-bold text-sky-300">{verifyResult.diagnostics.eventCategoriesCount.roomStatsAndRanking ?? 0}</span>
                      </div>
                      <div className="p-2 bg-slate-950/80 rounded border border-slate-850">
                        <span className="text-slate-400 block text-[10px]">Viewer Enters (2062217):</span>
                        <span className="font-bold text-indigo-300">{verifyResult.diagnostics.eventCategoriesCount.viewerEnterCurtain ?? 0}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 pt-1 border-t border-slate-800/60 font-sans">
                      <span><strong>Provenance:</strong> {verifyResult.sourceProvenance || verifyResult.diagnostics.sourceProvenance}</span>
                      <span><strong>Observed At:</strong> {verifyResult.observationTimestamp ? new Date(verifyResult.observationTimestamp).toLocaleTimeString() : 'In-flight'}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Comparison Details if Provided */}
            {verifyResult.comparison && (verifyResult.comparison.expectedPrize || verifyResult.comparison.expectedCond) && (
              <div className="p-3 bg-slate-900/60 border border-slate-800 rounded-lg space-y-2">
                <div className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                  Operator Expectation vs Observed Event:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="p-2 bg-slate-950 rounded border border-slate-850">
                    <span className="text-slate-400 block text-[10px]">Expected Prize:</span>
                    <span className="font-semibold text-white">{verifyResult.comparison.expectedPrize || 'Unspecified'}</span>
                    <span className={`block text-[10px] mt-0.5 font-bold ${verifyResult.comparison.prizeMatches ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {verifyResult.comparison.prizeMatches ? '✓ Matches' : '✗ No Match'}
                    </span>
                  </div>
                  <div className="p-2 bg-slate-950 rounded border border-slate-850">
                    <span className="text-slate-400 block text-[10px]">Expected Condition:</span>
                    <span className="font-semibold text-white">{verifyResult.comparison.expectedCond || 'Unspecified'}</span>
                    <span className={`block text-[10px] mt-0.5 font-bold ${verifyResult.comparison.condMatches ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {verifyResult.comparison.condMatches ? '✓ Matches' : '✗ No Match'}
                    </span>
                  </div>
                  <div className="p-2 bg-slate-950 rounded border border-slate-850">
                    <span className="text-slate-400 block text-[10px]">Observed Live Event:</span>
                    <span className="font-semibold text-white font-mono">
                      {verifyResult.observedEvent ? verifyResult.observedEvent.actId : 'None Active'}
                    </span>
                    <span className="block text-[10px] mt-0.5 text-slate-500">
                      {verifyResult.observedEvent ? `${verifyResult.observedEvent.prizeNum} ${verifyResult.observedEvent.prizeCurrency}` : '0 events dispatched'}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Monitoring Limitation Note */}
            <div className="text-[11px] text-slate-400 bg-slate-900/40 p-2.5 rounded border border-slate-800/80 leading-normal">
              <span className="font-bold text-amber-300">Technical Note: </span>
              {verifyResult.diagnostics?.monitoringLimitation || 'Authorized WebSocket stream active. Cross-room global directory retrieval via mobile Linkd RPC is gated by TEE hardware attestation (libanti.so rCode 527).'}
            </div>
          </div>
        )}

        {/* Live Monitored Rooms Table */}
        {showLiveDiagnosticsTable && (
          <div className="space-y-3 pt-2 border-t border-slate-800">
            <div className="flex items-center justify-between">
              <div className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                <Activity className="w-3.5 h-3.5 text-indigo-400" />
                <span>Live Monitored Broadcast Streams ({liveDiagnostics.length})</span>
              </div>
              <span className="text-[11px] text-slate-400 font-mono">
                {liveDiagnostics.filter(r => r.state === 'CONNECTED').length} Connected
              </span>
            </div>

            {liveDiagnostics.length > 0 ? (
              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-slate-950">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-900/80 text-slate-400 uppercase text-[10px] font-bold border-b border-slate-800">
                    <tr>
                      <th className="px-3 py-2.5">Room ID</th>
                      <th className="px-3 py-2.5">Broadcaster</th>
                      <th className="px-3 py-2.5">WS State</th>
                      <th className="px-3 py-2.5">Packets</th>
                      <th className="px-3 py-2.5">Lottery Notifs</th>
                      <th className="px-3 py-2.5">Errors</th>
                      <th className="px-3 py-2.5">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-850 text-slate-300 font-mono text-[11px]">
                    {liveDiagnostics.map(room => (
                      <tr key={room.roomId} className="hover:bg-slate-900/50">
                        <td className="px-3 py-2 text-white font-semibold">{room.roomId}</td>
                        <td className="px-3 py-2 font-sans text-slate-300">{room.broadcasterName || room.broadcasterUid}</td>
                        <td className="px-3 py-2">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            room.state === 'CONNECTED' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' :
                            room.state === 'CONNECTING' ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30' :
                            'bg-slate-800 text-slate-400'
                          }`}>
                            {room.state}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-emerald-400">{room.packetsReceived}</td>
                        <td className="px-3 py-2 text-purple-400">{room.lotteryNotificationsReceived}</td>
                        <td className="px-3 py-2 text-rose-400">{room.parsingErrors}</td>
                        <td className="px-3 py-2 font-sans">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setVerifyRoomId(room.roomId);
                                setVerifyBroadcasterId(room.broadcasterUid);
                                setVerifyBroadcasterName(room.broadcasterName || '');
                              }}
                              className="text-[10px] text-indigo-400 hover:text-indigo-300 font-bold hover:underline"
                            >
                              Inspect
                            </button>
                            <a
                              href={room.officialRoomUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[10px] text-slate-400 hover:text-white"
                            >
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="text-center py-4 text-xs text-slate-500 bg-slate-950/40 rounded-xl border border-slate-800">
                Click "Refresh Active Connections" above to display all currently monitored rooms.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Section 1: Active Lotteries Selection */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Gift className="w-5 h-5 text-pink-400" />
            <h3 className="text-base font-bold text-white">1. Select Target Fan Lottery</h3>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">Directory Status:</span>
            {coverageData.lifecycleStatus === 'DIRECTORY_AVAILABLE' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                DIRECTORY_AVAILABLE
              </span>
            )}
            {coverageData.lifecycleStatus === 'DIRECTORY_PARTIAL' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                DIRECTORY_PARTIAL
              </span>
            )}
            {coverageData.lifecycleStatus === 'DIRECTORY_UNVERIFIED' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                DIRECTORY_UNVERIFIED
              </span>
            )}
            {coverageData.lifecycleStatus === 'DIRECTORY_EMPTY_CONFIRMED' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40">
                DIRECTORY_EMPTY_CONFIRMED
              </span>
            )}
            {coverageData.lifecycleStatus === 'DIRECTORY_AUTHORIZATION_REQUIRED' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                DIRECTORY_AUTHORIZATION_REQUIRED
              </span>
            )}
            {coverageData.lifecycleStatus === 'DIRECTORY_REQUEST_FAILED' && (
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-500/20 text-red-300 border border-red-500/40">
                DIRECTORY_REQUEST_FAILED
              </span>
            )}
          </div>
        </div>

        {/* V45 & V46 Coverage Accounting Ribbon (9 Dimensions) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-9 gap-2 mb-4 p-3 bg-slate-950/70 border border-slate-800 rounded-xl text-center text-xs">
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Discovered</div>
            <div className="text-sm font-bold text-slate-200 mt-0.5">{coverageData.totalDiscovered}</div>
          </div>
          <div>
            <div className="text-[10px] text-amber-400 uppercase font-semibold">Watchlisted</div>
            <div className="text-sm font-bold text-amber-300 mt-0.5">{coverageData.watchlistedCount || watchlist.length}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Scope</div>
            <div className="text-sm font-bold text-slate-200 mt-0.5">{coverageData.monitoringScope}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Monitored</div>
            <div className="text-sm font-bold text-cyan-300 mt-0.5">{coverageData.roomsMonitored}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Unavailable</div>
            <div className="text-sm font-bold text-rose-400 mt-0.5">{coverageData.roomsFailed}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Rooms w/ Events</div>
            <div className="text-sm font-bold text-pink-300 mt-0.5">{coverageData.roomsWithEvents}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Active Events</div>
            <div className="text-sm font-bold text-emerald-400 mt-0.5">{coverageData.eventsActive}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Expired</div>
            <div className="text-sm font-bold text-slate-400 mt-0.5">{coverageData.eventsExpired}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-400 uppercase font-semibold">Uncertain</div>
            <div className="text-sm font-bold text-amber-400 mt-0.5">{coverageData.eventsUncertain}</div>
          </div>
        </div>

        {/* V57.1 Explicit Coverage & Authorization Evidence Banner */}
        <div className="p-3 bg-slate-950/80 border border-slate-800 rounded-xl mb-4 space-y-2 text-xs font-mono">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="p-2 bg-slate-900/70 rounded border border-slate-800">
              <span className="text-slate-400 block text-[10px]">roomsMonitored</span>
              <span className="text-cyan-300 font-bold">{coverageData.roomsMonitored}</span>
            </div>
            <div className="p-2 bg-slate-900/70 rounded border border-slate-800">
              <span className="text-slate-400 block text-[10px]">observationDurationSeconds</span>
              <span className="text-emerald-300 font-bold">{coverageData.observationDurationSeconds}s</span>
            </div>
            <div className="p-2 bg-slate-900/70 rounded border border-slate-800">
              <span className="text-slate-400 block text-[10px]">genuineLotteryNotificationsObserved</span>
              <span className="text-purple-300 font-bold">{coverageData.genuineLotteryNotificationsObserved}</span>
            </div>
            <div className="p-2 bg-slate-900/70 rounded border border-slate-800">
              <span className="text-slate-400 block text-[10px]">roomsWithVerifiedLotteryData</span>
              <span className="text-pink-300 font-bold">{coverageData.roomsWithVerifiedLotteryData}</span>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-sans text-slate-300 pt-1 border-t border-slate-800/80">
            <span><strong>sourceAuthorizationStatus:</strong> <code className="text-amber-300">{coverageData.sourceAuthorizationStatus}</code></span>
            <span className="text-slate-400">{coverageData.coverageLimitations}</span>
          </div>
        </div>

        {/* V46 Filter Bar */}
        <div className="p-3 bg-slate-950/60 border border-slate-800 rounded-xl mb-4 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 text-slate-400 font-semibold">
              <Filter className="w-3.5 h-3.5 text-indigo-400" /> Filters:
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                placeholder="Search Room / Broadcaster..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-400 w-44"
              />
              <select
                value={filterStatus}
                onChange={e => setFilterStatus(e.target.value as any)}
                className="px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="ACTIVE">Active Events</option>
                <option value="EXPIRED">Expired Events</option>
                <option value="ALL">All Events</option>
              </select>
              <select
                value={filterPrizeType}
                onChange={e => setFilterPrizeType(e.target.value)}
                className="px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="ALL">All Prizes</option>
                <option value="DIAMONDS">Diamonds 💎</option>
                <option value="BEANS">Beans 🫘</option>
                <option value="GIFTS">Gifts 🎁</option>
              </select>
              <select
                value={filterCondition}
                onChange={e => setFilterCondition(e.target.value)}
                className="px-2 py-1 bg-slate-900 border border-slate-700 rounded-lg text-xs text-slate-200"
              >
                <option value="ALL">All Conditions</option>
                <option value="FREE">Free / Open</option>
                <option value="FOLLOW">Follow Broadcaster</option>
                <option value="GIFT">Send Gift</option>
                <option value="PASSWORD">Say Password</option>
              </select>
            </div>
          </div>
        </div>

        {activeBoxes.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {activeBoxes.map(box => {
              const isSelected = selectedBox && (selectedBox.id === box.id || selectedBox.actId === box.actId);
              const verificationBadge = (box as any).verificationStatus || 'VERIFIED_EVENT';
              return (
                <div
                  key={box.id}
                  onClick={() => handleSelectBox(box)}
                  className={`p-4 rounded-xl border transition-all cursor-pointer relative overflow-hidden ${
                    isSelected
                      ? 'bg-gradient-to-br from-indigo-950/80 to-slate-900 border-indigo-500/80 shadow-lg ring-2 ring-indigo-500/30'
                      : 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-pink-400">@{box.broadcasterId || 'Broadcaster'}</span>
                        <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                          {verificationBadge}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white mt-0.5 truncate max-w-[160px]">{box.roomTitle || `Room #${box.roomId}`}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-black text-amber-300 flex items-center gap-1 justify-end">
                        <Coins className="w-3.5 h-3.5 text-amber-400" /> {box.prizeNum?.toLocaleString()} {box.prizeCurrency}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        ⏳ {box.remainingSeconds ? `${Math.floor(box.remainingSeconds / 60)}m ${box.remainingSeconds % 60}s` : (box.participationStatus === 'RESULT_PENDING' ? 'Drawing...' : 'Active')}
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-400">
                    <span>Condition: <span className="text-slate-200 font-semibold">{box.condLabel || 'Free'}</span></span>
                    <span className="font-mono text-[10px] text-slate-500">#{box.actId.slice(-6)}</span>
                  </div>

                  {/* V46 Manual Review & Official Link Action Ribbon */}
                  <div className="mt-2.5 pt-2 border-t border-slate-800/60 flex items-center justify-between text-xs" onClick={e => e.stopPropagation()}>
                    <button
                      onClick={() => {
                        setReviewModalEventId(box.actId || box.id);
                        setOperatorNotesInput((box as any).operatorNotes || '');
                      }}
                      className="text-[11px] text-slate-400 hover:text-indigo-300 flex items-center gap-1 transition"
                    >
                      <FileText className="w-3 h-3" />
                      {(box as any).operatorReviewed ? 'Reviewed ✓' : 'Mark Reviewed'}
                    </button>

                    <a
                      href={box.webUrl || `https://www.bigolive.tv/${box.broadcasterId || box.roomId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-cyan-400 hover:text-cyan-300 flex items-center gap-1 transition"
                    >
                      <ExternalLink className="w-3 h-3" /> Open Official Room
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="text-center py-8 text-slate-400 text-xs italic bg-slate-950/40 rounded-xl border border-slate-800">
            No verified Fan Lotteries found in currently monitored rooms.
            <div className="mt-2 text-slate-500 font-normal">
              Use "My Lottery Watchlist" above to add and prioritize known active live rooms for instant discovery.
            </div>
          </div>
        )}
      </div>

      {/* Manual Review Modal */}
      {reviewModalEventId && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-md w-full p-6 shadow-2xl">
            <h4 className="text-base font-bold text-white mb-2 flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-400" />
              Manual Event Review & Notes
            </h4>
            <p className="text-xs text-slate-400 mb-4">
              Annotate event #{reviewModalEventId.slice(-6)} for audit integrity. Opening a room or recording notes does not alter participation status or wallet balances.
            </p>
            <textarea
              value={operatorNotesInput}
              onChange={e => setOperatorNotesInput(e.target.value)}
              placeholder="e.g. Manually verified broadcaster requirements; official entry confirmed via mobile app."
              className="w-full h-24 p-2.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-slate-200 focus:outline-none focus:border-indigo-400"
            />
            <div className="flex items-center justify-end gap-2 mt-4">
              <button
                onClick={() => setReviewModalEventId(null)}
                className="px-3 py-1.5 rounded-lg text-xs bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
              >
                Cancel
              </button>
              <button
                onClick={handleSubmitReview}
                disabled={submittingReview}
                className="px-4 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white transition flex items-center gap-1.5"
              >
                {submittingReview ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                Save Review
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Section 2: Account Selection & Eligibility Matrix */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <CheckSquare className="w-5 h-5 text-indigo-400" />
            <h3 className="text-base font-bold text-white">2. Genuine Eligibility Matrix & Account Selection</h3>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleSelectAllValid}
              className="px-3 py-1.5 rounded-lg text-xs font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 hover:bg-cyan-500/30 transition flex items-center gap-1.5 shadow-sm"
              title="Select all verified & valid accounts to enter together"
            >
              <Users className="w-3.5 h-3.5 text-cyan-400" /> All Valid Accounts ({matrix.filter(m => m.state !== 'SESSION_EXPIRED').length})
            </button>
            <button
              onClick={handleSelectAllEligible}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 transition flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Select All Eligible ({matrix.filter(m => m.state === 'ELIGIBLE_VERIFIED').length})
            </button>
            <button
              onClick={() => setSelectedAccountIds(new Set())}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-slate-300 hover:bg-slate-700 transition"
            >
              Clear Selection
            </button>
          </div>
        </div>

        {/* Matrix Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-800">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-950 text-slate-400 uppercase font-semibold">
              <tr>
                <th className="p-3 w-10">Select</th>
                <th className="p-3">BIGO Account</th>
                <th className="p-3">Session State</th>
                <th className="p-3">Verified Diamonds</th>
                <th className="p-3">Eligibility State</th>
                <th className="p-3">Evaluation Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800 text-slate-300 bg-slate-900/60">
              {matrix.length > 0 ? (
                matrix.map(row => {
                  const isChecked = selectedAccountIds.has(row.accountId);
                  const isEligible = row.state === 'ELIGIBLE_VERIFIED';
                  return (
                    <tr
                      key={row.accountId}
                      className={`hover:bg-slate-800/50 transition cursor-pointer ${isChecked ? 'bg-indigo-950/30' : ''}`}
                      onClick={() => handleToggleAccount(row.accountId)}
                    >
                      <td className="p-3">
                        <button
                          type="button"
                          className="text-slate-400 hover:text-white"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleAccount(row.accountId);
                          }}
                        >
                          {isChecked ? (
                            <CheckSquare className="w-4 h-4 text-indigo-400" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-600" />
                          )}
                        </button>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-white">@{row.bigoId}</div>
                        <div className="text-[11px] text-slate-400">{row.displayName}</div>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-col gap-1">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold w-fit ${
                            row.conditionDetails.sessionValid
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-red-500/20 text-red-400'
                          }`}>
                            Web UserCenter: {row.conditionDetails.sessionStatus}
                          </span>
                          <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-500/10 text-amber-300 border border-amber-500/20 w-fit">
                            Mobile Linkd: {row.conditionDetails.mobileStatus || 'TRANSPORT_DIAGNOSED'}
                          </span>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-amber-300 flex items-center gap-1">
                          <Coins className="w-3.5 h-3.5 text-amber-400" />
                          {typeof row?.conditionDetails?.accountDiamonds === 'number'
                            ? (row.conditionDetails.accountDiamonds === 0 ? '0 💎 (Verified Zero)' : `${row.conditionDetails.accountDiamonds.toLocaleString()} 💎`)
                            : <span className="text-amber-400/80 text-xs font-normal">UNAVAILABLE</span>}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getEligibilityBadge(row.state)}`}>
                          {row.state}
                        </span>
                      </td>
                      <td className="p-3 text-slate-400 max-w-xs truncate" title={row.reason}>
                        {row.reason}
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500 italic">
                    {loadingMatrix ? 'Evaluating eligibility matrix...' : 'Select a verified lottery above to inspect account eligibility.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Coordination Action Bar */}
        <div className="mt-4 pt-4 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            Selected: <span className="font-bold text-white">{selectedAccountIds.size}</span> account(s) for coordination.
          </div>

          <button
            onClick={handleCoordinate}
            disabled={coordinating || selectedAccountIds.size === 0}
            className="px-5 py-2.5 rounded-xl font-bold text-sm bg-gradient-to-r from-indigo-600 to-pink-600 hover:from-indigo-500 hover:to-pink-500 text-white shadow-lg transition flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {coordinating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Coordinating Accounts...
              </>
            ) : (
              <>
                <Users className="w-4 h-4" /> Coordinate Selected Accounts ({selectedAccountIds.size})
              </>
            )}
          </button>
        </div>
      </div>

      {/* Section 3: Canonical 12-State Participation Lifecycle & Progress Tracker */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-cyan-400" />
            <h3 className="text-base font-bold text-white">3. Coordinated Account Tasks & 12-State Lifecycle</h3>
          </div>
          <span className="text-xs text-slate-400 font-mono">{tasks.length} tracked tasks</span>
        </div>

        {tasks.length > 0 ? (
          <div className="space-y-4">
            {tasks.map(task => (
              <div
                key={task.id}
                className="bg-slate-950/80 border border-slate-800 rounded-xl p-4 transition shadow-md"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-white text-sm">@{task.bigoId}</span>
                      <span className="text-xs text-slate-400">({task.displayName})</span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getOperationalCategoryBadge(task).color}`}>
                        {getOperationalCategoryBadge(task).label}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${getLifecycleStateBadge(task.state)}`}>
                        {task.state}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      Room: <span className="text-slate-200 font-semibold">#{task.roomId}</span> (@{task.broadcasterId}) | Lottery: <span className="font-mono text-slate-400">{task.actId.slice(-8)}</span>
                    </div>
                    {task.isBlocked && (
                      <div className="mt-2 text-xs text-rose-300 bg-rose-950/40 border border-rose-800/40 rounded-lg p-2 flex items-start gap-2">
                        <span className="text-sm">⚠️</span>
                        <div>
                          <div className="font-bold">UPSTREAM OPERATION BLOCKED (Terminal State)</div>
                          <div>{task.blockReason || 'Direct web RPC submission blocked. Mobile Linkd RPC session with TEE device attestation is required. Click "Official Stream Room" to join in BIGO app.'}</div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setActiveAuditTask(task)}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 flex items-center gap-1.5"
                    >
                      <FileText className="w-3.5 h-3.5 text-cyan-400" /> Audit Trail ({task.auditLog?.length || 0})
                    </button>
                    <a
                      href={task.officialLaunchUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 border border-indigo-500/40 flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Official Stream Room
                    </a>
                  </div>
                </div>

                {/* 12-State Step Visualizer */}
                <div className="mt-4 pt-3 border-t border-slate-800">
                  <div className="grid grid-cols-6 md:grid-cols-11 gap-1 text-center">
                    {LIFECYCLE_STEPS.map((step, idx) => {
                      const isReached = task.auditLog?.some(entry => entry.nextState === step.state) || task.state === step.state;
                      const isCurrent = task.state === step.state;
                      return (
                        <div
                          key={idx}
                          className={`p-1.5 rounded-lg text-[10px] transition-all font-semibold ${
                            isCurrent
                              ? 'bg-cyan-500 text-black font-bold shadow-md'
                              : isReached
                              ? 'bg-slate-800 text-slate-300'
                              : 'bg-slate-900 text-slate-600'
                          }`}
                          title={`State ${step.num}: ${step.state}`}
                        >
                          <div className="truncate">{step.label}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-slate-500 text-xs italic bg-slate-950/40 rounded-xl border border-slate-800">
            No active multi-account coordination tasks yet. Select an active lottery and eligible accounts above, then click "Coordinate Selected Accounts".
          </div>
        )}
      </div>

      {/* Audit Log Drawer Modal */}
      {activeAuditTask && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-2xl w-full p-6 shadow-2xl space-y-4 max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <Shield className="w-5 h-5 text-indigo-400" />
                  Audit Trail: @{activeAuditTask.bigoId} (Lottery #{activeAuditTask.actId.slice(-8)})
                </h3>
                <div className="text-xs text-slate-400 mt-0.5">Idempotency Key: {activeAuditTask.idempotencyKey.slice(0, 16)}...</div>
              </div>
              <button
                onClick={() => setActiveAuditTask(null)}
                className="text-slate-400 hover:text-white text-sm font-bold"
              >
                ✕ Close
              </button>
            </div>

            <div className="overflow-y-auto space-y-2 flex-1 pr-1 font-mono text-xs">
              {activeAuditTask.auditLog?.map((entry, i) => (
                <div key={i} className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                  <div className="flex items-center justify-between text-slate-400 text-[11px]">
                    <span>{new Date(entry.timestamp).toLocaleTimeString()}</span>
                    <span className="text-cyan-400 font-bold">{entry.previousState} ➔ {entry.nextState}</span>
                  </div>
                  <div className="text-slate-200 font-sans">{entry.trigger}</div>
                  {entry.evidenceSource && (
                    <div className="text-[11px] text-indigo-400 truncate">Source: {entry.evidenceSource}</div>
                  )}
                  {entry.notes && (
                    <div className="text-[11px] text-slate-400 italic font-sans">{entry.notes}</div>
                  )}
                </div>
              ))}
            </div>

            <div className="pt-3 border-t border-slate-800 text-right">
              <button
                onClick={() => setActiveAuditTask(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-white"
              >
                Close Audit Log
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Authoritative Draw History & Won Results Modal */}
      {showDrawHistoryModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4 animate-in fade-in">
          <div className="bg-slate-900 border border-amber-500/40 rounded-3xl p-6 max-w-4xl w-full max-h-[85vh] flex flex-col space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <History className="w-6 h-6 text-amber-400" />
                <div>
                  <h4 className="font-black text-base text-white">Authoritative Fan Lottery Draw &amp; Won Results</h4>
                  <p className="text-xs text-slate-400">Live &amp; historical outcomes from official BIGO draw downlinks</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={fetchDrawHistory}
                  disabled={loadingDrawHistory}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingDrawHistory ? 'animate-spin text-amber-400' : ''}`} />
                  <span>Refresh</span>
                </button>
                <button
                  onClick={() => setShowDrawHistoryModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {drawHistory.length === 0 ? (
                <div className="text-center py-12 text-slate-400 text-xs">
                  {loadingDrawHistory ? 'Loading draw history...' : 'No draw history recorded yet.'}
                </div>
              ) : (
                drawHistory.map((item, idx) => (
                  <div
                    key={item.id || item.actId || idx}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-amber-500/30 transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-sm text-white">{item.broadcasterName || 'Broadcaster'}</span>
                        <span className="text-xs font-mono text-cyan-400">Room #{item.roomId}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                          {item.prizeTitle || `${item.prizeNum} 💎`}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400 flex items-center gap-2">
                        <span>Condition: <strong className="text-slate-300">{item.condLabel || item.condWord || 'Free'}</strong></span>
                        <span>·</span>
                        <span>Winners: <strong className="text-emerald-400">{item.winnerCount || item.winnersCount || 10}</strong></span>
                        {item.closedAt && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-[11px] text-slate-500">{new Date(item.closedAt).toLocaleTimeString()}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-3 py-1 rounded-xl text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                        DRAW COMPLETED
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-3 border-t border-slate-800 flex justify-between items-center text-xs text-slate-400">
              <span>Total recorded draws: <strong className="text-white">{drawHistory.length}</strong></span>
              <button
                onClick={() => setShowDrawHistoryModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cover All Rooms — Execution Log Modal */}
      {showCoverAllLog && coverAllLog.length > 0 && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-slate-900 rounded-2xl border border-purple-500/40 shadow-2xl w-full max-w-lg flex flex-col gap-4 p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-purple-400" />
                <span className="font-bold text-white text-base">Cover All Rooms — Live Log</span>
                {coveringAllRooms && <RefreshCw className="w-4 h-4 text-purple-400 animate-spin" />}
              </div>
              <button onClick={() => setShowCoverAllLog(false)} className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-black/40 rounded-xl p-3 font-mono text-xs text-slate-300 max-h-72 overflow-y-auto space-y-1">
              {coverAllLog.map((line, i) => (
                <div key={i} className={
                  line.startsWith('✅') ? 'text-emerald-400' :
                  line.startsWith('❌') ? 'text-rose-400' :
                  line.startsWith('📊') ? 'text-cyan-300 font-bold pt-2' :
                  'text-slate-400'
                }>{line || '\u00a0'}</div>
              ))}
              {coveringAllRooms && <div className="text-purple-400 animate-pulse">⏳ Coordinating remaining rooms...</div>}
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => { setShowCoverAllLog(false); setCoverAllLog([]); }}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-white"
              >
                Close & Clear
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}