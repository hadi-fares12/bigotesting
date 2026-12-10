import React, { useState, useEffect, useRef } from 'react';
import {
  Bot,
  Crown,
  ShieldCheck,
  Sparkles,
  Activity,
  Users,
  Tv,
  Gift,
  Coins,
  BarChart3,
  Shield,
  Terminal,
  CheckCircle2,
  AlertTriangle,
  Clock,
  PlusCircle,
  RefreshCw,
  Trash2,
  Lock,
  Radio,
  Info,
  Award,
  Phone,
  Eye,
  EyeOff,
  LogOut,
  AlertCircle,
  Search,
  ExternalLink,
  Server,
  Database,
  HelpCircle,
  Bell,
  Tv2,
  Zap,
  Menu,
  Ban
} from 'lucide-react';
import MultiAccountLotteryDashboard from './components/MultiAccountLotteryDashboard';
import ThreeSectionPlatform from './components/ThreeSectionPlatform';
import ParticipationMonitor from './components/ParticipationMonitor';
import LiveSchedulerSection from './components/LiveSchedulerSection';
import GiftManagerSection from './components/GiftManagerSection';
import AccountProfileCenter, { ProfileTabId } from './components/AccountProfileCenter';
import AccountSecurityRecoveryCenter from './components/AccountSecurityRecoveryCenter';
import SecurityDashboard from './components/SecurityDashboard';
import FamilyClanCenter from './components/FamilyClanCenter';
import AgencyManagementCenter from './components/AgencyManagementCenter';
import WalletFinanceCenter from './components/WalletFinanceCenter';
import SessionHealthDashboard from './components/SessionHealthDashboard';
import { AccountHealthCenter } from './components/AccountHealthCenter';
import { AccountGroupsManager } from './components/AccountGroupsManager';
import UserSearchSection from './components/UserSearchSection';
import AutoBotSection from './components/AutoBotSection';
import GreedyGameCenter from './components/GreedyGameCenter';

// Auto-recover if any stale chunk is ever requested after a deployment
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    window.location.reload();
  });
}
import DiagnosticsPanel from './components/DiagnosticsPanel';
import WalletsOverviewPanel from './components/WalletsOverviewPanel';
import NotificationsCenter from './components/NotificationsCenter';
import RoomsExplorerPanel from './components/RoomsExplorerPanel';
import DashboardOverview from './components/DashboardOverview';
import LotteryDetailsPanel from './components/LotteryDetailsPanel';
import AdminLogin from './components/AdminLogin';
import BlacklistAccountsSection, {
  isAccountBlacklisted,
  isAccountFreshlyVerified,
  classifyProblemCategory,
  isPendingDeletionCandidate
} from './components/BlacklistAccountsSection';
import AccountRecoveryBotSection from './components/AccountRecoveryBotSection';
import {
  BigoAccount,
  LiveRoom,
  TreasureBox,
  RewardLedgerRecord,
  WalletBalance,
  GreedyChoice,
  ModelValidationMetrics,
  GameRecommendation,
  SystemLog,
  IntegrationSummary,
  SystemHealthReport,
  ExternalDataStatus,
  LotteryScannerStatus,
  RoomLotteryActMember,
  PCS_RoomLotteryGetActListRes,
  LotteryToolsInfo,
  EntranceInfoV6,
  PlatformNotification,
  AutoParticipateConfig
} from './types';

async function adminSessionExpired(response: Response | null, request = fetch): Promise<boolean> {
  if (response?.status !== 401) return false;
  try {
    const status = await request('/api/admin/status', { credentials: 'same-origin', cache: 'no-store' });
    if (status.status === 401 || status.status === 403) return true;
    if (!status.ok) return false;
    return (await status.json()).authenticated === false;
  } catch {
    return false;
  }
}

function MainDashboard({ onLogout, onSessionExpired }: { onLogout: () => void; onSessionExpired: () => void }) {
  const [activeTab, setActiveTab] = useState<string>('three-section');
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [familyTargetQuery, setFamilyTargetQuery] = useState<string>('');
  const [showDevSidebar, setShowDevSidebar] = useState<boolean>(true);
  const [lightMode, setLightMode] = useState<boolean>(true);
  const [selectedProfileAccountId, setSelectedProfileAccountId] = useState<string>('');
  const [sharedRoomId, setSharedRoomId] = useState<string>('');
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTabId>('overview');
  const [walletInitialFilter, setWalletInitialFilter] = useState<'ALL' | 'DIAMOND' | 'BEAN'>('ALL');
  const [walletInitialDirection, setWalletInitialDirection] = useState<'ALL' | 'INCOMING' | 'OUTGOING'>('ALL');
  const [accountsInitialSubView, setAccountsInitialSubView] = useState<'all-accounts' | 'add-account' | 'social-login' | 'qr-login' | 'session-health' | 'account-switching'>('all-accounts');
  const [activeNavItemId, setActiveNavItemId] = useState<string>('home-dashboard');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [accounts, setAccounts] = useState<BigoAccount[]>([]);
  const [accountStatusSummary, setAccountStatusSummary] = useState<Record<string, number> | null>(null);
  const [rooms, setRooms] = useState<LiveRoom[]>([]);
  const [treasureBoxes, setTreasureBoxes] = useState<TreasureBox[]>([]);
  const [balances, setBalances] = useState<WalletBalance[]>([]);
  const [rewardLedger, setRewardLedger] = useState<RewardLedgerRecord[]>([]);
  const [choices, setChoices] = useState<GreedyChoice[]>([]);
  const [recommendation, setRecommendation] = useState<GameRecommendation | null>(null);
  const [modelMetrics, setModelMetrics] = useState<ModelValidationMetrics | null>(null);
  const [logs, setLogs] = useState<SystemLog[]>([]);
  const [integrationSummary, setIntegrationSummary] = useState<IntegrationSummary | null>(null);
  const [systemHealth, setSystemHealth] = useState<SystemHealthReport | null>(null);
  const [lotteryLimitation, setLotteryLimitation] = useState<string>('');
  const [greedyLimitation, setGreedyLimitation] = useState<string>('');

  // V10 Dynamic Ticking & Filter States
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(Date.now());
  const [lotteryFilterRoom, setLotteryFilterRoom] = useState<string>('');
  const [lotteryFilterMinPrize, setLotteryFilterMinPrize] = useState<number>(0);
  const [lotteryFilterCurrency, setLotteryFilterCurrency] = useState<'ALL' | 'DIAMONDS' | 'BEANS' | 'CUSTOM_GIFT'>('ALL');
  const [treasureBoxesHistory, setTreasureBoxesHistory] = useState<TreasureBox[]>([]);
  const [toastNotification, setToastNotification] = useState<{ id: string; message: string; type: 'info' | 'success' | 'warning' } | null>(null);

  // V10 Greedy Game Launch Flow states
  const [selectedLaunchRoomId, setSelectedLaunchRoomId] = useState<string>('');
  const [selectedLaunchAccountId, setSelectedLaunchAccountId] = useState<string>('');
  const [generatedLaunchResult, setGeneratedLaunchResult] = useState<{
    url: string | null;
    portalUrl: string;
    notice: string;
    validationError?: string;
    launchParameters?: Record<string, string>;
    canLaunchDirectly?: boolean;
    requiresNativeBridge?: boolean;
  } | null>(null);

  // Room Discovery & Verification states
  const [discoveryQuery, setDiscoveryQuery] = useState('');
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [newRoomId, setNewRoomId] = useState('');
  const [roomActionMessage, setRoomActionMessage] = useState<string | null>(null);
  const [subscribingRoomId, setSubscribingRoomId] = useState<string | null>(null);

  // Phone Login states
  const [phoneCountryCode, setPhoneCountryCode] = useState('961');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [expectedBigoId, setExpectedBigoId] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [selectedDiagnostics, setSelectedDiagnostics] = useState<any | null>(null);
  const [loadingDiagnostics, setLoadingDiagnostics] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);
  const [verificationChallenge, setVerificationChallenge] = useState<{
    type?: string;
    message: string;
  } | null>(null);

  // Researcher Chronological Sample Evaluator state (strictly isolated from live state, no default synthetic sequence)
  const [sampleInput, setSampleInput] = useState<string>('');
  const [sampleEvaluation, setSampleEvaluation] = useState<{
    sampleSize: number;
    choices: GreedyChoice[];
    recommendation: GameRecommendation;
    validation: ModelValidationMetrics;
    markov: Record<number, Record<number, number>>;
    verifiedAt: string;
  } | null>(null);

  // V11 Scanner & Lottery Details states
  const [scannerStatus, setScannerStatus] = useState<LotteryScannerStatus | null>(null);
  const [scannerLoading, setScannerLoading] = useState(false);
  const [scannerPoolLimit, setScannerPoolLimit] = useState(8);
  const [selectedLotteryId, setSelectedLotteryId] = useState<string | null>(null);
  const [selectedDetailsAccountId, setSelectedDetailsAccountId] = useState<string>('');
  const [detailsEligibility, setDetailsEligibility] = useState<{
    eligibility: 'ELIGIBLE' | 'INELIGIBLE' | 'AUTHORIZATION REQUIRED';
    reason: string;
    status: ExternalDataStatus;
    verifiedAt: string;
  } | null>(null);
  const [detailsEligibilityLoading, setDetailsEligibilityLoading] = useState(false);

  // V12 Exact Android Java Source states (LotteryToolsListDialog, LotteryToolsJoinLotteryDialog, PlayCenter)
  const [actListRes, setActListRes] = useState<PCS_RoomLotteryGetActListRes | null>(null);
  const [playCenterEntries, setPlayCenterEntries] = useState<EntranceInfoV6[]>([]);
  const [activeLotteryInfo, setActiveLotteryInfo] = useState<LotteryToolsInfo | null>(null);
  const [taskFinished, setTaskFinished] = useState<boolean>(false);
  const [passKeywordInput, setPassKeywordInput] = useState<string>('');
  const [showRulesHelpModal, setShowRulesHelpModal] = useState<boolean>(false);
  const [showLaunchLotteryModal, setShowLaunchLotteryModal] = useState<boolean>(false);
  const [launchPrizeType, setLaunchPrizeType] = useState<number>(1);
  const [launchPrizeNum, setLaunchPrizeNum] = useState<number>(100);
  const [launchWinnersNum, setLaunchWinnersNum] = useState<number>(10);
  const [launchCountdownSec, setLaunchCountdownSec] = useState<number>(180);
  const [launchCondType, setLaunchCondType] = useState<number>(4);
  const [launchKeyword, setLaunchKeyword] = useState<string>('');
  const [launchJoinType, setLaunchJoinType] = useState<number>(0);
  const [launchingLottery, setLaunchingLottery] = useState<boolean>(false);
  const [playCenterModalOpen, setPlayCenterModalOpen] = useState<boolean>(false);
  const [selectedPlayCenterEntry, setSelectedPlayCenterEntry] = useState<EntranceInfoV6 | null>(null);

  // V14 Notifications and Explorer states
  const [notifications, setNotifications] = useState<PlatformNotification[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [roomSearchQuery, setRoomSearchQuery] = useState<string>('');

  // V20 Java Microservice Engine state
  const [javaHealth, setJavaHealth] = useState<any>(null);

  // MariaDB Live Mirror states
  const [mariaDbStatus, setMariaDbStatus] = useState<{
    enabled: boolean;
    connected: boolean;
    lastSyncAt: string | null;
    lastError: string | null;
    accountsSynced: number;
    syncCount: number;
  } | null>(null);
  const [syncingMariaDb, setSyncingMariaDb] = useState<boolean>(false);

  // V14 Greedy Interactive Fruits & Meats Game states
  const [selectedGreedyAccountId, setSelectedGreedyAccountId] = useState<string>('');
  const [selectedChipAmount, setSelectedChipAmount] = useState<number>(50);
  const [greedyBets, setGreedyBets] = useState<Record<number, number>>({});
  const [greedySpinning, setGreedySpinning] = useState<boolean>(false);
  const wheelSpinning = greedySpinning;
  const [greedyLastResult, setGreedyLastResult] = useState<{
    winningTarget: { id: number; name: string; category: string; icon: string; multiplier: number };
    totalBet: number;
    winAmount: number;
    netProfit: number;
    accountBigoId: string;
  } | null>(null);

  // V14 Multi-Account Lottery Participation states
  const [selectedLotteryAccountIds, setSelectedLotteryAccountIds] = useState<string[]>([]);
  const [lotteryParticipating, setLotteryParticipating] = useState<boolean>(false);

  // V14.1 Auto-Participate & Mobile Live Sync States
  const [autoParticipateConfig, setAutoParticipateConfig] = useState<AutoParticipateConfig | null>(null);
  const [autoParticipateLoading, setAutoParticipateLoading] = useState<boolean>(false);
  const [mobileSyncInput, setMobileSyncInput] = useState<string>('');
  const [mobileSyncLoading, setMobileSyncLoading] = useState<boolean>(false);
  const [greedyViewMode, setGreedyViewMode] = useState<'LIVE_WHEEL' | 'LIVE_H5' | 'INTERACTIVE_CONSOLE' | 'PORTAL'>('LIVE_WHEEL');
  const [wheelAngle, setWheelAngle] = useState<number>(0);
  const [wheelPhase, setWheelPhase] = useState<'BETTING' | 'LOCKED' | 'SPINNING' | 'SETTLED'>('BETTING');
  const [wheelCountdown, setWheelCountdown] = useState<number>(15);
  const [autoSpinEnabled, setAutoSpinEnabled] = useState<boolean>(true);
  // No example rounds in live mode: populated only after genuine external data is received.
  const [roundBeads, setRoundBeads] = useState<Array<{ id: number; name: string; icon: string; multiplier: number; roundId: string }>>([]);

  const corePollInFlightRef = useRef<boolean>(false);
  const allDataInFlightRef = useRef<boolean>(false);

  useEffect(() => {
    let disposed = false;
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    const connectWs = () => {
      if (disposed) return;
      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(wsProto + '//' + window.location.host + '/ws');
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'INITIAL_STATE') {
            const d = msg.data;
            if (Array.isArray(d.accounts)) {
              // Release 8B: the WS snapshot is paginated (phones masked). When it is only the first page, merge it
              // into the list loaded over REST instead of replacing that list.
              if (d.accountsPage?.truncated) {
                const page: BigoAccount[] = d.accounts;
                setAccounts(prev => {
                  const byId = new Map(page.map(a => [a.id, a] as [string, BigoAccount]));
                  const merged = prev.map(a => byId.get(a.id) || a);
                  const known = new Set(prev.map(a => a.id));
                  for (const a of page) if (!known.has(a.id)) merged.push(a);
                  return merged;
                });
              } else {
                setAccounts(d.accounts);
              }
            }
            if (Array.isArray(d.rooms)) setRooms(d.rooms);
            if (Array.isArray(d.treasureBoxes)) setTreasureBoxes(d.treasureBoxes.filter((b: TreasureBox) => b.status === 'ACTIVE' || b.participationStatus === 'RESULT_PENDING'));
            if (Array.isArray(d.balances)) setBalances(d.balances);
            if (Array.isArray(d.notifications)) {
              setNotifications(d.notifications);
              setUnreadNotificationsCount(d.notifications.filter((n: PlatformNotification) => !n.read).length);
            }
            if (d.analytics?.choices) setChoices(d.analytics.choices);
            if (d.analytics?.recommendation) setRecommendation(d.analytics.recommendation);
            if (Array.isArray(d.logs)) setLogs(d.logs);
          } else if (msg.type === 'NOTIFICATION_ADDED') {
            setNotifications(prev => [msg.data, ...prev]);
            setUnreadNotificationsCount(prev => prev + 1);
            showToast(`${msg.data.title}: ${msg.data.message}`, 'info');
          } else if (msg.type === 'TREASURE_BOX_UPDATED') {
            if (msg.data.status === 'EXPIRED' && msg.data.participationStatus !== 'RESULT_PENDING') {
              // Lottery finished — remove from active list, archive to history
              setTreasureBoxes(prev => prev.filter(b => b.id !== msg.data.id));
              setTreasureBoxesHistory(prev => [msg.data, ...prev.slice(0, 50)]);
            } else {
              setTreasureBoxes(prev => {
                const exists = prev.some(b => b.id === msg.data.id);
                return exists ? prev.map(b => b.id === msg.data.id ? msg.data : b) : [msg.data, ...prev];
              });
            }
          } else if (msg.type === 'ACCOUNT_ADDED' || msg.type === 'ACCOUNT_UPDATED') {
            setAccounts(prev => {
              const idx = prev.findIndex(a => a.id === msg.data.id);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = msg.data;
                return next;
              }
              return [msg.data, ...prev];
            });
          } else if (msg.type === 'ACCOUNT_DELETED') {
            setAccounts(prev => prev.filter(a => a.id !== msg.data.id));
          } else if (msg.type === 'ROOM_ADDED' || msg.type === 'ROOM_UPDATED') {
            setRooms(prev => {
              const idx = prev.findIndex(r => r.id === msg.data.id);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = msg.data;
                return next;
              }
              return [msg.data, ...prev];
            });
          } else if (msg.type === 'LOTTERY_COMPLETED') {
            // Lottery officially completed — remove from active, archive to history
            const boxId = msg.data?.id || msg.data?.boxId;
            if (boxId) {
              setTreasureBoxes(prev => prev.filter(b => b.id !== boxId));
              if (msg.data) setTreasureBoxesHistory(prev => [msg.data, ...prev.slice(0, 50)]);
            }
          } else if (msg.type === 'ROOM_REMOVED') {
            setRooms(prev => prev.filter(r => r.id !== msg.data.id));
          } else if (msg.type === 'BALANCES_UPDATED') {
            if (Array.isArray(msg.data)) setBalances(msg.data);
          } else if (msg.type === 'LOG_ADDED') {
            setLogs(prev => [msg.data, ...prev.slice(0, 100)]);
          }
        } catch (err) {
          console.error('WebSocket message parse error:', err);
        }
      };
      ws.onclose = () => {
        setWsConnected(false);
        if (!disposed) {
          reconnectTimer = setTimeout(connectWs, 3000);
        }
      };
    };

    connectWs();
    // Instant lightweight boot (only 5 fast cached endpoints instead of 21-request storm!)
    fetchCoreData();
    const interval = setInterval(() => {
      if (!document.hidden) fetchCoreData();
    }, 30000);
    // Avoid 1-second full-app re-render freeze! Tick every 15s only for coarse timestamps
    const clockInterval = setInterval(() => {
      if (!document.hidden) setCurrentTimeMs(Date.now());
    }, 15000);
    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      clearInterval(interval);
      clearInterval(clockInterval);
      if (ws) ws.close();
    };
  }, []);

  const showToast = (message: string, type: 'info' | 'success' | 'warning' = 'info') => {
    setToastNotification({ id: String(Date.now()), message, type });
    setTimeout(() => setToastNotification(null), 5000);
  };

  // Lightweight background poll (only 5 fast endpoints -> zero server/browser lag!)
  const fetchCoreData = async () => {
    if (corePollInFlightRef.current) return;
    corePollInFlightRef.current = true;
    try {
      const [accountsRes, healthRes, notificationsFetch, actListFetch, mariaDbFetch] = await Promise.allSettled([
        fetch('/api/accounts?compact=1'),
        fetch('/api/system/health'),
        fetch('/api/notifications'),
        fetch('/api/lottery/act-list'),
        fetch('/api/db/status')
      ]);
      const settledRes = (r: PromiseSettledResult<Response>) => (r.status === 'fulfilled' ? r.value : null);
      const parseSafe = async (r: Response | null) => {
        if (!r || !r.ok) return null;
        try { return await r.json(); } catch { return null; }
      };
      const accountsResponse = settledRes(accountsRes);
      if (await adminSessionExpired(accountsResponse)) {
        onSessionExpired();
        return;
      }
      const jAccounts = await parseSafe(accountsResponse);
      if (jAccounts) {
        const parsedAccounts = Array.isArray(jAccounts.accounts)
          ? jAccounts.accounts
          : (Array.isArray(jAccounts.data) ? jAccounts.data : null);
        if (Array.isArray(parsedAccounts)) {
          setAccounts(parsedAccounts);
        }
        if (jAccounts.statusSummary && typeof jAccounts.statusSummary === 'object') {
          setAccountStatusSummary(jAccounts.statusSummary);
        }
      }
      const jHealth = await parseSafe(settledRes(healthRes));
      if (jHealth) setSystemHealth(jHealth.data || jHealth);
      const jNotifications = await parseSafe(settledRes(notificationsFetch));
      if (jNotifications) {
        const list = Array.isArray(jNotifications.notifications) ? jNotifications.notifications : (Array.isArray(jNotifications.data?.notifications) ? jNotifications.data.notifications : []);
        setNotifications(list);
        setUnreadNotificationsCount(jNotifications.unreadCount ?? list.filter((n: PlatformNotification) => !n.read).length);
      }
      const jActList = await parseSafe(settledRes(actListFetch));
      if (jActList) setActListRes(jActList.data || jActList);
      const jMariaDb = await parseSafe(settledRes(mariaDbFetch));
      if (jMariaDb) setMariaDbStatus(jMariaDb);
    } catch {
      // Backend offline
    } finally {
      corePollInFlightRef.current = false;
    }
  };

  const fetchAllData = async () => {
    if (allDataInFlightRef.current) return;
    allDataInFlightRef.current = true;
    try {
      const [
        statusRes,
        accountsRes,
        roomsRes,
        boxesRes,
        boxesHistoryRes,
        ledgerRes,
        balancesRes,
        greedyCurrentRes,
        greedyAnalyticsRes,
        modelsRes,
        recRes,
        healthRes,
        logsRes,
        scannerRes,
        actListFetch,
        playCenterFetch,
        joinInfoFetch,
        notificationsFetch,
        autoParticipateRes,
        javaHealthFetch,
        mariaDbFetch
      ] = await Promise.allSettled([
        fetch('/api/integration-status'),
        fetch('/api/accounts?compact=1'),
        fetch('/api/rooms'),
        fetch('/api/treasure-boxes'),
        fetch('/api/treasure-boxes/history'),
        fetch('/api/ledger'),
        fetch('/api/balances'),
        fetch('/api/greedy-game/current'),
        fetch('/api/greedy-game/analytics'),
        fetch('/api/greedy-game/models'),
        fetch('/api/greedy-game/recommendation'),
        fetch('/api/system/health'),
        fetch('/api/logs?limit=60'),
        fetch('/api/lottery/scanner/status'),
        fetch('/api/lottery/act-list'),
        fetch('/api/playcenter/entries'),
        fetch('/api/lottery/join-info'),
        fetch('/api/notifications'),
        fetch('/api/lottery/auto-participate'),
        fetch('/api/java/health'),
        fetch('/api/db/status')
      ]);

      const settledRes = (r: PromiseSettledResult<Response>) => (r.status === 'fulfilled' ? r.value : undefined);
      const parseJsonSafe = async (res: Response | undefined) => {
        if (!res || !res.ok) return null;
        try {
          const ct = res.headers.get('content-type') || '';
          if (!ct.includes('json')) return null;
          return await res.json();
        } catch {
          return null;
        }
      };

      const jStatus = await parseJsonSafe(settledRes(statusRes));
      if (jStatus) setIntegrationSummary(jStatus.data || jStatus);

      const jAccounts = await parseJsonSafe(settledRes(accountsRes));
      if (jAccounts) {
        const parsedAccounts = Array.isArray(jAccounts.data)
          ? jAccounts.data
          : (Array.isArray(jAccounts.accounts) ? jAccounts.accounts : null);
        if (Array.isArray(parsedAccounts)) {
          setAccounts(parsedAccounts);
        }
        if (jAccounts.statusSummary && typeof jAccounts.statusSummary === 'object') {
          setAccountStatusSummary(jAccounts.statusSummary);
        }
      }

      const jRooms = await parseJsonSafe(settledRes(roomsRes));
      if (jRooms) setRooms(Array.isArray(jRooms.data) ? jRooms.data : (Array.isArray(jRooms.rooms) ? jRooms.rooms : []));

      const jBoxes = await parseJsonSafe(settledRes(boxesRes));
      if (jBoxes) {
        setTreasureBoxes((Array.isArray(jBoxes.data) ? jBoxes.data : (Array.isArray(jBoxes.boxes) ? jBoxes.boxes : [])).filter((b: TreasureBox) => b.status === 'ACTIVE' || b.participationStatus === 'RESULT_PENDING'));
        if (jBoxes.limitation) setLotteryLimitation(jBoxes.limitation);
      }

      const jBoxesHistory = await parseJsonSafe(settledRes(boxesHistoryRes));
      if (jBoxesHistory) setTreasureBoxesHistory(Array.isArray(jBoxesHistory.data) ? jBoxesHistory.data : (Array.isArray(jBoxesHistory.history) ? jBoxesHistory.history : []));

      const jLedger = await parseJsonSafe(settledRes(ledgerRes));
      if (jLedger) setRewardLedger(Array.isArray(jLedger.data) ? jLedger.data : (Array.isArray(jLedger.ledger) ? jLedger.ledger : []));

      const jBalances = await parseJsonSafe(settledRes(balancesRes));
      if (jBalances) setBalances(Array.isArray(jBalances.data) ? jBalances.data : (Array.isArray(jBalances.balances) ? jBalances.balances : []));

      const jGreedyCurrent = await parseJsonSafe(settledRes(greedyCurrentRes));
      if (jGreedyCurrent && jGreedyCurrent.limitation) setGreedyLimitation(jGreedyCurrent.limitation);

      const jGreedyAnalytics = await parseJsonSafe(settledRes(greedyAnalyticsRes));
      if (jGreedyAnalytics) {
        const payload = jGreedyAnalytics.data || jGreedyAnalytics;
        if (Array.isArray(payload.choices)) setChoices(payload.choices);
      }

      const jModels = await parseJsonSafe(settledRes(modelsRes));
      if (jModels) setModelMetrics(jModels.data || jModels);

      const jRec = await parseJsonSafe(settledRes(recRes));
      if (jRec) setRecommendation(jRec.data || jRec);

      const jHealth = await parseJsonSafe(settledRes(healthRes));
      if (jHealth) setSystemHealth(jHealth.data || jHealth);

      const jLogs = await parseJsonSafe(settledRes(logsRes));
      if (jLogs && Array.isArray(jLogs)) setLogs(jLogs);

      const jScanner = await parseJsonSafe(settledRes(scannerRes));
      if (jScanner) setScannerStatus(jScanner.data || jScanner);

      const jActList = await parseJsonSafe(settledRes(actListFetch));
      if (jActList) setActListRes(jActList.data || jActList);

      const jPlayCenter = await parseJsonSafe(settledRes(playCenterFetch));
      if (jPlayCenter) setPlayCenterEntries(Array.isArray(jPlayCenter.entrances) ? jPlayCenter.entrances : (Array.isArray(jPlayCenter.data) ? jPlayCenter.data : []));

      const jJoinInfo = await parseJsonSafe(settledRes(joinInfoFetch));
      if (jJoinInfo && jJoinInfo.info) setActiveLotteryInfo(jJoinInfo.info);

      const jNotifications = await parseJsonSafe(settledRes(notificationsFetch));
      if (jNotifications) {
        const list = Array.isArray(jNotifications.notifications) ? jNotifications.notifications : (Array.isArray(jNotifications.data?.notifications) ? jNotifications.data.notifications : []);
        setNotifications(list);
        setUnreadNotificationsCount(jNotifications.unreadCount ?? list.filter((n: PlatformNotification) => !n.read).length);
      }

      const jAutoParticipate = await parseJsonSafe(settledRes(autoParticipateRes));
      if (jAutoParticipate) setAutoParticipateConfig(jAutoParticipate.config || jAutoParticipate.data?.config || null);

      const jJavaHealth = await parseJsonSafe(settledRes(javaHealthFetch));
      if (jJavaHealth) setJavaHealth(jJavaHealth.javaService || jJavaHealth.data || jJavaHealth);

      const jMariaDb = await parseJsonSafe(settledRes(mariaDbFetch));
      if (jMariaDb) setMariaDbStatus(jMariaDb);
    } catch {
      // Backend offline
    } finally {
      allDataInFlightRef.current = false;
    }
  };

  const triggerMariaDbSync = async () => {
    if (syncingMariaDb) return;
    setSyncingMariaDb(true);
    try {
      const res = await fetch('/api/db/sync-now', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setMariaDbStatus(data.status);
        // /api/db/sync-now always responds HTTP 200 with success:true even when the underlying
        // sync failed internally (MariaDbSyncService swallows the error into status.lastError
        // instead of throwing) — only the absence of status.lastError proves it actually ran.
        if (!data.status?.lastError) {
          showToast(`MariaDB Live Mirror: ${data.accountsSynced} accounts safely backed up!`, 'success');
        } else {
          showToast(`MariaDB sync failed: ${data.status.lastError}`, 'warning');
        }
      } else {
        showToast('MariaDB sync request failed.', 'warning');
      }
    } catch (err: any) {
      showToast(`MariaDB sync error: ${err.message}`, 'warning');
    } finally {
      setSyncingMariaDb(false);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await fetch(`/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      setUnreadNotificationsCount(prev => Math.max(0, prev - 1));
    } catch {
      // ignore
    }
  };

  const handleClearNotifications = async () => {
    try {
      await fetch('/api/notifications/clear', { method: 'POST' });
      setNotifications([]);
      setUnreadNotificationsCount(0);
      showToast('All notifications cleared.', 'info');
    } catch {
      // ignore
    }
  };

  // Standardized V5 / V10.1 Status Badge Renderer
  const renderV5Badge = (status?: ExternalDataStatus | string | null) => {
    const raw = String(status || 'NOT_VERIFIED');
    const normalized = raw.toUpperCase().replace(/_/g, ' ');

    if (normalized.includes('LBS AUTHENTICATED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          LBS AUTHENTICATED
        </span>
      );
    }
    if (normalized.includes('LINKD AUTHENTICATED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/40">
          <Radio className="w-3 h-3 text-cyan-400" />
          LINKD AUTHENTICATED
        </span>
      );
    }
    if (normalized.includes('LINKD NOT ESTABLISHED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-500/15 text-slate-300 border border-slate-500/40">
          <Radio className="w-3 h-3 text-slate-400" />
          LINKD NOT ESTABLISHED
        </span>
      );
    }
    if (normalized.includes('DIRECTORY EMPTY CONFIRMED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/40">
          <Gift className="w-3 h-3 text-teal-400" />
          DIRECTORY EMPTY (0 EVENTS)
        </span>
      );
    }
    if (normalized.includes('PARTICIPATION CONFIRMED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <Award className="w-3 h-3 text-emerald-400" />
          PARTICIPATION CONFIRMED
        </span>
      );
    }
    if (normalized.includes('DIRECTORY AUTHORIZED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/40">
          <Gift className="w-3 h-3 text-purple-400" />
          DIRECTORY AUTHORIZED
        </span>
      );
    }
    if (normalized.includes('PARTICIPATION AUTHORIZED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <Award className="w-3 h-3 text-emerald-400" />
          PARTICIPATION AUTHORIZED
        </span>
      );
    }
    if (normalized === 'LOCALLY VERIFIED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/40">
          <Terminal className="w-3 h-3 text-indigo-400" />
          LOCALLY VERIFIED
        </span>
      );
    }
    if (normalized === 'LOCAL BACKEND ONLINE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/40">
          <Server className="w-3 h-3 text-sky-400" />
          LOCAL BACKEND ONLINE
        </span>
      );
    }
    if (normalized === 'LOCAL ONLY') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/40">
          <Terminal className="w-3 h-3 text-indigo-400" />
          LOCAL ONLY (SANDBOX)
        </span>
      );
    }
    if (normalized === 'NO ACTIVE LOTTERIES CONFIRMED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <AlertCircle className="w-3 h-3 text-amber-400" />
          NO ACTIVE LOTTERIES CONFIRMED
        </span>
      );
    }
    if (normalized === 'LOTTERY DIRECTORY SOURCE UNAVAILABLE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
          <AlertTriangle className="w-3 h-3 text-rose-400" />
          LOTTERY DIRECTORY SOURCE UNAVAILABLE
        </span>
      );
    }
    if (normalized === 'ACTIVE LOTTERIES DISCOVERED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          ACTIVE LOTTERIES DISCOVERED
        </span>
      );
    }
    if (normalized === 'ELIGIBILITY UNKNOWN') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
          <HelpCircle className="w-3 h-3 text-amber-400" />
          ELIGIBILITY UNKNOWN (MOBILE ONLY CONDITION)
        </span>
      );
    }
    if (normalized === 'BIGO ACCOUNT VERIFIED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          BIGO ACCOUNT VERIFIED
        </span>
      );
    }
    if (normalized === 'BIGO ROOM CONNECTED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/40">
          <Radio className="w-3 h-3 text-teal-400" />
          BIGO ROOM CONNECTED
        </span>
      );
    }
    if (normalized === 'FAN LOTTERY EVENT VERIFIED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-500/15 text-purple-300 border border-purple-500/40">
          <Gift className="w-3 h-3 text-purple-400" />
          FAN LOTTERY EVENT VERIFIED
        </span>
      );
    }
    if (normalized === 'FAN LOTTERY UNAVAILABLE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">
          <AlertCircle className="w-3 h-3 text-slate-400" />
          FAN LOTTERY UNAVAILABLE
        </span>
      );
    }
    if (normalized === 'GREEDY GAME AUTHORIZED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <CheckCircle2 className="w-3 h-3 text-emerald-400" />
          GREEDY GAME AUTHORIZED
        </span>
      );
    }
    if (normalized === 'GREEDY GAME DATA UNAVAILABLE') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-zinc-800 text-zinc-300 border border-zinc-700">
          <AlertTriangle className="w-3 h-3 text-amber-400" />
          GREEDY GAME DATA UNAVAILABLE
        </span>
      );
    }
    if (normalized === 'LIVE VERIFIED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
          LIVE VERIFIED
        </span>
      );
    }
    if (normalized === 'CONNECTED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-500/15 text-teal-300 border border-teal-500/40">
          <span className="w-1.5 h-1.5 rounded-full bg-teal-400" />
          CONNECTED
        </span>
      );
    }
    if (normalized.includes('AUTHORIZATION') || normalized.includes('VERIFICATION') || normalized.includes('EXPIRED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/40">
          <Lock className="w-3 h-3" />
          AUTHORIZATION REQUIRED
        </span>
      );
    }
    if (normalized.includes('UNAVAILABLE') || normalized.includes('NOT CONFIGURED') || normalized.includes('DISCONNECTED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-800 text-slate-300 border border-slate-700">
          DATA UNAVAILABLE
        </span>
      );
    }
    if (normalized.includes('ERROR') || normalized.includes('FAILED')) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/40">
          ERROR
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-500/40">
        NOT VERIFIED
      </span>
    );
  };

  // Account Handlers
  const handlePhoneLoginWithParams = async (country: string, phoneNum: string, pass: string, expectedIdVal?: string) => {
    setAuthLoading(true);
    setAuthError(null);
    setAuthSuccess(null);
    setVerificationChallenge(null);

    try {
      const res = await fetch('/api/accounts/phone-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: country,
          phoneNumber: phoneNum,
          password: pass,
          expectedBigoId: expectedIdVal?.trim() || undefined
        })
      });
      const data = await res.json();
      if (data.success && data.account) {
        setAuthSuccess(data.message || `Verified @${data.account.bigoId}`);
        showToast(`Successfully verified @${data.account.bigoId}!`, 'success');
        await fetchAllData();
      } else {
        setAuthError(data.message || 'Authentication failed');
        showToast(data.message || 'Authentication failed', 'warning');
      }
    } catch (err: any) {
      setAuthError(err.message || 'Network error');
      showToast(err.message || 'Network error', 'warning');
    } finally {
      setAuthLoading(false);
    }
  };

  const handlePhoneLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthLoading(true);
    setAuthError(null);
    setAuthSuccess(null);
    setVerificationChallenge(null);

    try {
      const res = await fetch('/api/accounts/phone-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          countryCode: phoneCountryCode,
          phoneNumber,
          password,
          expectedBigoId: expectedBigoId.trim() || undefined
        })
      });
      const data = await res.json();
      if (data.success && data.account) {
        setAuthSuccess(data.message || `Verified @${data.account.bigoId}`);
        setPassword('');
        await fetchAllData();
      } else if (data.requiresVerification) {
        setVerificationChallenge({
          type: data.verificationType,
          message: data.message
        });
      } else {
        setAuthError(data.message || 'Authentication failed.');
      }
    } catch (err: any) {
      setAuthError(`Request error: ${err.message}`);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleVerifyAccount = async (id: string) => {
    await fetch(`/api/accounts/${id}/verify`, { method: 'POST' });
    await fetchAllData();
  };

  const handleReconnectAccount = async (id: string) => {
    try {
      await fetch(`/api/accounts/${id}/reconnect`, { method: 'POST' });
      await fetchAllData();
    } catch (err: any) {
      console.warn('Reconnect account notice:', err);
    }
  };

  const handleDisconnectAccount = async (id: string) => {
    await fetch(`/api/accounts/${id}/disconnect`, { method: 'POST' });
    await fetchAllData();
  };

  const handleDeleteAccount = async (id: string) => {
    await fetch(`/api/accounts/${id}`, { method: 'DELETE' });
    await fetchAllData();
  };

  const handleViewDiagnostics = async (accountId: string) => {
    setLoadingDiagnostics(true);
    try {
      const res = await fetch('/api/accounts/diagnostics');
      if (res.ok) {
        const data = await res.json();
        const reports = Array.isArray(data.activeReports) ? data.activeReports : [];
        const match = reports.find((r: any) => r.localAccountId === accountId || r.accountId === accountId);
        setSelectedDiagnostics(match || reports[0] || { message: 'No diagnostic logs recorded yet.' });
      }
    } catch (err: any) {
      console.warn('Diagnostics fetch notice:', err);
    } finally {
      setLoadingDiagnostics(false);
    }
  };

  // Room Handlers
  const handleDiscoverRooms = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setDiscoveryLoading(true);
    setRoomActionMessage(null);
    try {
      const q = discoveryQuery.trim() ? `?q=${encodeURIComponent(discoveryQuery.trim())}` : '';
      const res = await fetch(`/api/rooms/discover${q}`);
      if (res.ok) {
        const j = await res.json();
        const list = Array.isArray(j.data) ? j.data : (Array.isArray(j.rooms) ? j.rooms : []);
        setRooms(list);
        setRoomActionMessage(`Verified ${list.length} LIVE rooms from ${j.source || 'BIGO official directory'}.`);
      }
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const handleAddVerifiedRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoomId.trim()) return;
    setDiscoveryLoading(true);
    setRoomActionMessage(null);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: newRoomId.trim() })
      });
      const j = await res.json();
      setRoomActionMessage(j.message || (res.ok ? 'Room verified against BIGO servers.' : 'Room verification failed.'));
      setNewRoomId('');
      await fetchAllData();
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const handleSubscribeRoomWs = async (roomIdOrId: string) => {
    setSubscribingRoomId(roomIdOrId);
    setRoomActionMessage(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomIdOrId)}/subscribe`, {
        method: 'POST'
      });
      const j = await res.json();
      setRoomActionMessage(j.message || 'WebSocket subscription updated.');
      await fetchAllData();
    } finally {
      setSubscribingRoomId(null);
    }
  };

  const handleReconnectRoomWs = async (roomIdOrId: string) => {
    setSubscribingRoomId(roomIdOrId);
    setRoomActionMessage(null);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomIdOrId)}/reconnect`, {
        method: 'POST'
      });
      const j = await res.json();
      setRoomActionMessage(j.message || 'WebSocket subscription reconnected.');
      await fetchAllData();
    } finally {
      setSubscribingRoomId(null);
    }
  };

  const handleRecordLotteryNavigation = async (boxId: string) => {
    try {
      const res = await fetch(`/api/treasure-boxes/${encodeURIComponent(boxId)}/record-navigation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      if (res.ok) {
        showToast('Official room navigation recorded (USER NAVIGATED). Awaiting server prize confirmation.', 'success');
      }
      await fetchAllData();
    } catch {
      showToast('Navigation recorded locally. Upstream connection pending.', 'info');
    }
  };

  // V11 Automatic Scanner & Details Handlers
  const handleTriggerScanner = async () => {
    setScannerLoading(true);
    try {
      const res = await fetch('/api/lottery/scanner/trigger', { method: 'POST' });
      if (res.ok) {
        const j = await res.json();
        // /api/lottery/scanner/trigger always responds HTTP 200 even when the scan cycle itself
        // failed (result.success === false) — only a genuine success flag earns the success toast.
        if (j.success) {
          showToast(j.message || 'Automatic Fan Lottery scan cycle executed.', 'success');
        } else {
          showToast(j.message || 'Fan Lottery scan cycle did not complete successfully.', 'warning');
        }
        await fetchAllData();
      }
    } catch (err: any) {
      showToast(`Scanner error: ${err.message}`, 'warning');
    } finally {
      setScannerLoading(false);
    }
  };

  const handleUpdatePoolLimit = async (limit: number) => {
    setScannerPoolLimit(limit);
    try {
      const res = await fetch('/api/lottery/scanner/pool-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit })
      });
      if (res.ok) {
        const j = await res.json();
        setScannerStatus(j.status);
        showToast(`Scanner pool size updated to ${limit} rooms.`, 'info');
      }
    } catch {
      // ignore
    }
  };

  const handleCheckDetailsEligibility = async (boxId: string, accountId?: string) => {
    // Cross-account/cross-lottery bleed fix: clear the previous verdict immediately so the
    // UI never shows one account's/lottery's eligibility verdict under a newly selected one
    // while the new check is still in flight.
    setDetailsEligibility(null);
    setDetailsEligibilityLoading(true);
    try {
      const q = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
      const res = await fetch(`/api/treasure-boxes/${encodeURIComponent(boxId)}/eligibility${q}`);
      if (res.ok) {
        const j = await res.json();
        const d = j.data || j;
        setDetailsEligibility({
          eligibility: d.eligibility,
          reason: d.reason,
          status: j.status || d.status,
          verifiedAt: j.verifiedAt || d.verifiedAt || new Date().toISOString()
        });
      } else {
        // Previously silently swallowed: a non-OK response left the stale verdict (or none)
        // displayed with no indication anything failed.
        showToast(`Eligibility check failed (HTTP ${res.status}).`, 'warning');
      }
    } catch (err: any) {
      showToast(`Eligibility check error: ${err.message}`, 'warning');
    } finally {
      setDetailsEligibilityLoading(false);
    }
  };

  const handleSelectLotteryForDetails = (boxId: string) => {
    setSelectedLotteryId(boxId);
    setActiveTab('lottery-details');
    handleCheckDetailsEligibility(boxId, selectedDetailsAccountId || connectedAccounts[0]?.id);
  };

  const handleFinishCondition = async (condType: number, condParam?: string) => {
    const targetActId = activeLotteryInfo?.actId || selectedLotteryId || '';
    if (!targetActId) {
      setTaskFinished(false);
      showToast('Participation rejected: No verified active lottery event ID is selected.', 'warning');
      return;
    }
    try {
      const res = await fetch('/api/lottery/finish-cond', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actId: targetActId,
          condType: condType,
          condParam: condParam || passKeywordInput || '',
          bigoId: selectedDetailsAccountId || connectedAccounts[0]?.bigoId || ''
        })
      });
      const data = await res.json();
      if (data.success === true && data.serverConfirmed === true && data.participationStatus === 'PARTICIPATION_CONFIRMED') {
        setTaskFinished(true);
        showToast(data.message || 'Upstream participation confirmed by BIGO server.', 'success');
        if (data.info) {
          setActiveLotteryInfo(data.info);
        }
      } else {
        setTaskFinished(false);
        showToast(data.message || 'Participation not submitted: Valid event and upstream Linkd confirmation required.', 'warning');
      }
    } catch (err: any) {
      setTaskFinished(false);
      showToast(`Error completing condition: ${err.message}`, 'warning');
    }
  };

  const handleParticipateMulti = async (actId: string, wordOrKey?: string, accountIds?: string[]) => {
    if (!actId) {
      setTaskFinished(false);
      showToast('Participation rejected: Valid active lottery event ID is required.', 'warning');
      return;
    }
    setLotteryParticipating(true);
    try {
      // Release 8a: participation targets only explicitly selected accounts (max 5); there is no "all connected" default.
      const targetAccountIds = accountIds && accountIds.length > 0 ? accountIds : selectedLotteryAccountIds;
      if (targetAccountIds.length === 0 || targetAccountIds.length > 5) {
        setTaskFinished(false);
        showToast(targetAccountIds.length === 0
          ? 'Select the account(s) to participate with (at most 5). Nothing was sent.'
          : `At most 5 accounts per participation request (selected ${targetAccountIds.length}). Nothing was sent.`, 'warning');
        return;
      }

      const res = await fetch('/api/lottery/participate-multi', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actId,
          accountIds: targetAccountIds,
          wordOrKey: wordOrKey || passKeywordInput || ''
        })
      });
      const data = await res.json();
      if (data.success === true && data.serverConfirmed === true && data.participationStatus === 'PARTICIPATION_CONFIRMED') {
        setTaskFinished(true);
        showToast(data.message || 'Upstream participation confirmed by BIGO server.', 'success');
        await fetchAllData();
      } else {
        setTaskFinished(false);
        showToast(data.message || 'Participation not submitted (NOT_SUBMITTED).', 'warning');
      }
    } catch (err: any) {
      setTaskFinished(false);
      showToast(`Error: ${err.message}`, 'warning');
    } finally {
      setLotteryParticipating(false);
    }
  };

  const handlePlayGreedyRound = async (overrideBets?: Array<{ targetId: number; amount: number }>) => {
    if (greedySpinning) return;
    setWheelPhase('LOCKED');
    setGreedySpinning(true);

    let betEntries = overrideBets || Object.entries(greedyBets)
      .filter(([_, amt]) => amt > 0)
      .map(([targetId, amount]) => ({ targetId: Number(targetId), amount }));

    // If no bets placed, place a 10 diamond spectator chip on target 1 (Watermelon) so round can spin
    if (betEntries.length === 0) {
      betEntries = [{ targetId: 1, amount: 10 }];
    }

    try {
      const accId = selectedGreedyAccountId || connectedAccounts[0]?.id;
      const res = await fetch('/api/greedy-game/play-round', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: accId,
          bets: betEntries
        })
      });
      const data = await res.json();
      if (data.success && data.winningTarget) {
        const winnerId = data.winningTarget.id;
        const sectorIndex = (winnerId - 1) % 8;
        const theta_m = sectorIndex * 45 + 22.5;
        const currentA = wheelAngle;
        const nextA = currentA + 2160 - (currentA % 360) + (360 - theta_m);
        setWheelAngle(nextA);
        setWheelPhase('SPINNING');

        setTimeout(() => {
          setGreedySpinning(false);
          setWheelPhase('SETTLED');
          setGreedyLastResult(data);
          setRoundBeads(prev => [
            {
              id: data.winningTarget.id,
              name: data.winningTarget.name,
              icon: data.winningTarget.icon,
              multiplier: data.winningTarget.multiplier,
              roundId: `R-${Date.now().toString().slice(-4)}`
            },
            ...prev.slice(0, 15)
          ]);

          if (data.winAmount > 0) {
            showToast(`🎉 WIN! Account won +${data.winAmount} Diamonds on ${data.winningTarget.icon} ${data.winningTarget.name} (${data.winningTarget.multiplier}x)!`, 'success');
          } else {
            showToast(`Landed on ${data.winningTarget.icon} ${data.winningTarget.name} (${data.winningTarget.multiplier}x).`, 'info');
          }
          fetchAllData();

          // After settlement window, reset to BETTING for next round
          setTimeout(() => {
            setWheelPhase('BETTING');
            setWheelCountdown(15);
          }, 3500);
        }, 4500);
      } else {
        setGreedySpinning(false);
        setWheelPhase('BETTING');
        setWheelCountdown(15);
        showToast(data.message || 'Round failed.', 'warning');
      }
    } catch (err: any) {
      setGreedySpinning(false);
      setWheelPhase('BETTING');
      setWheelCountdown(15);
      showToast(`Greedy error: ${err.message}`, 'warning');
    }
  };

  const handleTargetBetClick = (targetId: number) => {
    setGreedyBets(prev => ({
      ...prev,
      [targetId]: (prev[targetId] || 0) + selectedChipAmount
    }));
  };

  const handleClearBets = () => {
    setGreedyBets({});
  };

  const handleLaunchLottery = async () => {
    setLaunchingLottery(true);
    try {
      const res = await fetch('/api/lottery/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prize: launchPrizeType,
          prizeNum: launchPrizeNum,
          prizePersonNum: launchWinnersNum,
          drawCountdown: launchCountdownSec,
          cond: launchCondType,
          content: launchKeyword,
          joinType: launchJoinType
        })
      });
      if (!res.ok) {
        const j = await res.json();
        showToast(j.message || 'BIGO broadcaster lottery creation is unsupported.', 'warning');
      } else {
        showToast('Unexpected success response: verify source before trusting an event.', 'warning');
      }
    } catch {
      showToast('Network error launching lottery.', 'warning');
    } finally {
      setLaunchingLottery(false);
    }
  };

  const handleRefreshDirectory = async () => {
    setScannerLoading(true);
    try {
      const res = await fetch('/api/lottery/refresh-directory', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Discovered live room lotteries successfully.', 'success');
        await fetchAllData();
      } else {
        showToast(data.message || 'Failed to refresh directory.', 'warning');
      }
    } catch (err: any) {
      showToast(`Error: ${err.message}`, 'warning');
    } finally {
      setScannerLoading(false);
    }
  };

  const handleToggleAutoParticipate = async () => {
    setAutoParticipateLoading(true);
    try {
      const res = await fetch('/api/lottery/auto-participate/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (data.success) {
        setAutoParticipateConfig(data.config);
        showToast(data.message, data.enabled ? 'success' : 'info');
        await fetchAllData();
      }
    } catch (err: any) {
      showToast(`Auto-participate toggle error: ${err.message}`, 'warning');
    } finally {
      setAutoParticipateLoading(false);
    }
  };

  const handleParticipateAllRooms = async () => {
    setAutoParticipateLoading(true);
    try {
      const targetIds = selectedLotteryAccountIds.length > 0
        ? selectedLotteryAccountIds
        : accounts.filter(a => a.connectionStatus === 'CONNECTED').map(a => a.id);

      const res = await fetch('/api/lottery/participate-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountIds: targetIds })
      });
      const data = await res.json();
      if (data.success) {
        showToast(data.message || 'Participated all accounts in active room lotteries!', 'success');
        await fetchAllData();
      }
    } catch (err: any) {
      showToast(`Error: ${err.message}`, 'warning');
    } finally {
      setAutoParticipateLoading(false);
    }
  };

  const handleSyncMobileRoom = async (roomIdOrBigoId?: string) => {
    const target = (roomIdOrBigoId || mobileSyncInput).trim();
    if (!target) {
      showToast('Please enter a Broadcaster BIGO ID or Room ID from your mobile app.', 'warning');
      return;
    }
    setMobileSyncLoading(true);
    try {
      const res = await fetch('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: target })
      });
      const data = await res.json();
      if (res.ok) {
        showToast(data.message || `Successfully synchronized room @${target} with live Fan Lottery!`, 'success');
        setMobileSyncInput('');
        await fetchAllData();
        setActiveTab('lottery');
      } else {
        showToast(data.message || 'Room synchronization failed. Broadcaster may be offline.', 'warning');
      }
    } catch (err: any) {
      showToast(`Error syncing mobile room: ${err.message}`, 'warning');
    } finally {
      setMobileSyncLoading(false);
    }
  };

  const handleAddMemberToWatchlist = async (member: RoomLotteryActMember) => {
    let rId = (member.roomId && !member.roomId.includes('OFFICIAL_APP')) ? member.roomId : '';
    let bId = (member.anchorUid && member.anchorUid > 0) ? String(member.anchorUid) : '';

    if (member.isLocalFixture || !rId || !bId) {
      const input = window.prompt(`To monitor @${member.anchorName} in real-time, please enter their genuine numeric BIGO Room ID or Broadcaster UID:`);
      if (!input || !input.trim()) return;
      const cleanInput = input.trim();
      if (!/^\d+$/.test(cleanInput)) {
        showToast("Invalid identifier. Please enter positive numeric digits only.", "warning");
        return;
      }
      rId = cleanInput;
      bId = cleanInput;
    }

    try {
      const res = await fetch('/api/lottery/watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: rId,
          broadcasterId: bId,
          broadcasterName: member.anchorName,
          notes: `Fan Lottery (${member.condLabel || "Active Draw"} - ${member.prizeNum} Diamonds)`,
        })
      });
      if (res.ok) {
        showToast(`Added @${member.anchorName} to Live Watchlist!`, "success");
        fetchAllData();
      } else {
        const err = await res.json();
        showToast(err.message || 'Failed to add to watchlist', 'warning');
      }
    } catch (e: any) {
      showToast(e.message, 'warning');
    }
  };

  useEffect(() => {
    if (!autoSpinEnabled || activeTab !== 'greedy' || greedyViewMode !== 'LIVE_WHEEL') return;
    const timer = setInterval(() => {
      setWheelCountdown(prev => {
        if (prev > 1) return prev - 1;
        if (prev === 1 && wheelPhase === 'BETTING' && !greedySpinning) {
          handlePlayGreedyRound();
        }
        return 0;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [autoSpinEnabled, activeTab, greedyViewMode, wheelPhase, greedySpinning, greedyBets, selectedGreedyAccountId, accounts]);

  const handleTakeAward = async (actId: string) => {
    try {
      const res = await fetch('/api/lottery/take-award', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actId: actId || activeLotteryInfo?.actId || selectedLotteryId || '10339861_lottery',
          bigoId: selectedDetailsAccountId || connectedAccounts[0]?.bigoId || ''
        })
      });
      const data = await res.json();
      showToast(data.message || 'Take award query completed.', data.awarded ? 'success' : 'info');
    } catch (err: any) {
      showToast(`Award claim error: ${err.message}`, 'warning');
    }
  };

  const handleGenerateGreedyLaunchUrl = async () => {
    const targetRoomId = selectedLaunchRoomId || (rooms.find(r => r.isLive)?.roomId || '');
    if (!targetRoomId || targetRoomId === '0') {
      showToast('Please select a valid active live broadcast room. Launch URL cannot be generated with roomId=0.', 'warning');
      setGeneratedLaunchResult({
        url: null as any,
        canLaunchDirectly: false,
        portalUrl: 'https://www.bigo.tv/games',
        validationError: 'A valid active live broadcast room ID is required. Cannot generate room context with roomId=0.',
        notice: 'PlayCenter V6 H5 WebGame requires an active live broadcast room context. Room ID cannot be 0 or omitted. Launching outside an active room is rejected by BIGO servers.',
        requiresNativeBridge: true
      });
      return;
    }

    try {
      const res = await fetch('/api/greedy-game/launch-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: targetRoomId,
          bigoId: selectedLaunchAccountId || (connectedAccounts[0]?.bigoId || ''),
          gameId: 12,
          activityId: 90991
        })
      });
      if (res.ok) {
        const j = await res.json();
        const d = j.data || j;
        setGeneratedLaunchResult(d);
        if (d.url) {
          showToast('Generated official Greedy Game launch configuration (tokens excluded for security).', 'success');
        } else {
          showToast(d.validationError || 'Failed to generate launch URL.', 'warning');
        }
      }
    } catch (err: any) {
      showToast(`Failed to generate launch URL: ${err.message}`, 'warning');
    }
  };

  const handleRemoveRoom = async (id: string) => {
    await fetch(`/api/rooms/${id}`, { method: 'DELETE' });
    await fetchAllData();
  };

  // Researcher Sample Evaluator Handler
  const handleEvaluateSample = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = sampleInput
      .split(/[\s,]+/)
      .map(s => Number(s.trim()))
      .filter(n => !isNaN(n) && n >= 1 && n <= 8);

    if (parsed.length === 0) return;
    const res = await fetch('/api/greedy-game/evaluate-sample', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ outcomes: parsed })
    });
    if (res.ok) {
      const j = await res.json();
      const d = j.data || j;
      setSampleEvaluation({
        sampleSize: d.sampleSize,
        choices: d.choices,
        recommendation: d.recommendation,
        validation: d.validation,
        markov: d.markov,
        verifiedAt: j.verifiedAt || new Date().toISOString()
      });
    }
  };

  const blacklistedAccounts = accounts.filter(isAccountBlacklisted);
  const cleanAccounts = accounts.filter(a => !isAccountBlacklisted(a));
  const activeVerifiedAccounts = cleanAccounts.filter(isAccountFreshlyVerified);
  const sessionUnverifiedAccounts = cleanAccounts.filter(a => !isAccountFreshlyVerified(a));
  const problemAndUnverifiedAccounts = [...blacklistedAccounts, ...sessionUnverifiedAccounts];
  const connectedAccounts = activeVerifiedAccounts.filter(a =>
    (a.connectionStatus === 'CONNECTED' && a.userCenterAuthenticated) ||
    ((a.connectionStatus === 'LBS_AUTHENTICATED' || a.connectionStatus === 'LINKD_AUTHENTICATED') &&
     a.authState !== 'SERVER_REJECTED' &&
     a.authState !== 'SESSION_EXPIRED' &&
     (Boolean(a.lbsAuthenticated) || Boolean(a.linkdAuthenticated) || a.connectionStatus === 'LINKD_AUTHENTICATED'))
  );
  const liveRooms = rooms.filter(r => r.isLive);
  const wsConnectedRooms = rooms.filter(r => r.wsConnectionState === 'CONNECTED');
  const diamondBalances = balances.filter(b => b.currency === 'DIAMONDS' && !b.id.includes('STUDIO'));
  const beanBalances = balances.filter(b => b.currency === 'BEANS' && !b.id.includes('STUDIO'));
  const currentActiveAccount = accounts.find(a => a.id === selectedProfileAccountId) || accounts[0] || null;
  const activeDiamondBal = balances.find(b => (b.bigoId === currentActiveAccount?.bigoId || b.id.startsWith(currentActiveAccount?.id || '')) && b.currency === 'DIAMONDS' && !b.id.includes('STUDIO'));
  const activeViewerBeanBal = balances.find(b => (b.bigoId === currentActiveAccount?.bigoId || b.id.startsWith(currentActiveAccount?.id || '')) && b.currency === 'BEANS' && !b.id.includes('STUDIO'));
  const activeStudioBeanBal = balances.find(b => (b.bigoId === currentActiveAccount?.bigoId || b.id.startsWith(currentActiveAccount?.id || '')) && b.id.includes('STUDIO'));

  const navCategories: Array<{
    id: string;
    title: string;
    items: Array<{ id: string; label: string; icon: any; count?: number }>;
  }> = [
    {
      id: 'cat-core',
      title: 'CORE OPERATIONS',
      items: [
        { id: 'home-dashboard', label: 'Dashboard', icon: Sparkles },
        { id: 'live-lottery', label: 'Fan Lottery', icon: Gift },
        { id: 'live-participation', label: 'Participation Monitor', icon: CheckCircle2 },
        { id: 'auto-bot', label: 'Auto-Signup Bot (24/7)', icon: Bot }
      ]
    },
    {
      id: 'cat-accounts',
      title: 'ACCOUNTS & WALLET',
      items: [
        { id: 'accounts-all', label: 'Accounts & Login', icon: Users, count: accounts.length },
        { id: 'accounts-blacklist', label: 'Blacklist & Recovery', icon: Ban, count: problemAndUnverifiedAccounts.length },
        { id: 'account-recovery-bot', label: 'Account Recovery Bot', icon: RefreshCw },
        { id: 'wallet-transactions', label: 'Wallet & Export', icon: Coins },
        { id: 'profile-overview', label: 'Profile & Passwords', icon: Award },
        { id: 'accounts-security', label: 'Security & Recovery', icon: ShieldCheck },
        { id: 'security-dashboard', label: 'Security Dashboard', icon: ShieldCheck }
      ]
    },
    {
      id: 'cat-live',
      title: 'LIVE & COMMUNITY',
      items: [
        { id: 'live-discover', label: 'Live Rooms & Chat', icon: Tv },
        { id: 'room-manager', label: 'Room Manager (Find, Join & Chat)', icon: Tv },
        { id: 'live-scheduler', label: 'Watching Scheduler', icon: Clock },
        { id: 'live-gifts', label: 'Gifts & Budget', icon: Zap },
        { id: 'user-search', label: 'User Search', icon: Search },
        { id: 'family-clan', label: 'Family & Agency', icon: Crown }
      ]
    },
    {
      id: 'cat-system',
      title: 'ALERTS & SYSTEM',
      items: [
        { id: 'alerts-notifications', label: 'ntfy & Notifications', icon: Bell, count: unreadNotificationsCount > 0 ? unreadNotificationsCount : undefined },
        { id: 'sys-health', label: 'Service Health', icon: Activity },
        { id: 'sys-diagnostics', label: 'Diagnostics & Logs', icon: Server }
      ]
    }
  ];

  const handleSelectNavItem = (id: string) => {
    if (typeof window !== 'undefined' && window.location.hash.replace(/^#\/?/, '') !== id) {
      window.location.hash = id;
    }
    setActiveNavItemId(id);
    if (id === 'auto-bot') {
      setActiveTab('auto-bot');
      return;
    }
    if (id === 'accounts-security' || id === 'account-security') {
      setActiveTab('account-security');
      return;
    }
    if (id === 'security-dashboard') {
      setActiveTab('security-dashboard');
      return;
    }
    if (id === 'accounts-blacklist' || id === 'blacklist') {
      setActiveTab('accounts-blacklist');
      return;
    }
    if (id === 'account-recovery-bot') {
      setActiveTab('account-recovery-bot');
      return;
    }
    if (id === 'home-dashboard' || id === 'home-overview') {
      setActiveTab('three-section');
    } else if (id === 'home-activity') {
      setActiveTab('participation-monitor');
    } else if (id === 'accounts-all' || id === 'accounts') {
      setAccountsInitialSubView('all-accounts');
      setActiveTab('accounts');
    } else if (id === 'accounts-switch') {
      setAccountsInitialSubView('account-switching');
      setActiveTab('accounts');
    } else if (id === 'accounts-add') {
      setAccountsInitialSubView('add-account');
      setActiveTab('accounts');
    } else if (id === 'accounts-social') {
      setAccountsInitialSubView('social-login');
      setActiveTab('accounts');
    } else if (id === 'accounts-qr') {
      setAccountsInitialSubView('qr-login');
      setActiveTab('accounts');
    } else if (id === 'accounts-health' || id === 'session-health') {
      setAccountsInitialSubView('session-health');
      setActiveTab('accounts');
    } else if (id === 'account-health') {
      setActiveTab('account-health');
    } else if (id === 'profile-overview' || id === 'profile-center') {
      setProfileInitialTab('overview');
      setActiveTab('profile-center');
    } else if (id === 'profile-edit' || id === 'profile-avatar') {
      setProfileInitialTab('edit-profile');
      setActiveTab('profile-center');
    } else if (id === 'profile-details') {
      setProfileInitialTab('personal-profile');
      setActiveTab('profile-center');
    } else if (id === 'profile-linked') {
      setProfileInitialTab('linked-accounts');
      setActiveTab('profile-center');
    } else if (id === 'wallet-diamonds' || id === 'diamond-history') {
      setWalletInitialFilter('DIAMOND');
      setWalletInitialDirection('ALL');
      setActiveTab('wallet-center');
    } else if (id === 'wallet-beans' || id === 'bean-history') {
      setWalletInitialFilter('BEAN');
      setWalletInitialDirection('ALL');
      setActiveTab('wallet-center');
    } else if (id === 'wallet-income') {
      setWalletInitialFilter('ALL');
      setWalletInitialDirection('INCOMING');
      setActiveTab('wallet-center');
    } else if (id === 'wallet-outgoing') {
      setWalletInitialFilter('ALL');
      setWalletInitialDirection('OUTGOING');
      setActiveTab('wallet-center');
    } else if (id === 'wallet-transactions' || id === 'wallet-reports' || id === 'wallet-overview') {
      setWalletInitialFilter('ALL');
      setWalletInitialDirection('ALL');
      setActiveTab('wallet-center');
    } else if (id === 'user-search') {
      setActiveTab('user-search');
    } else if (id === 'family-clan' || id === 'family-center') {
      setActiveTab('family-center');
    } else if (id === 'live-scheduler' || id === 'scheduler') {
      setActiveTab('scheduler');
    } else if (id === 'live-gifts' || id === 'gifts') {
      setActiveTab('gifts');
    } else if (id === 'live-discover') {
      setActiveTab('rooms');
    } else if (id === 'live-my-rooms' || id === 'live-watch' || id === 'live-chat' || id === 'room-manager') {
      setActiveTab('room-manager');
    } else if (id === 'live-lottery' || id === 'lottery') {
      setActiveTab('lottery');
    } else if (id === 'live-participation' || id === 'participation-monitor') {
      setActiveTab('participation-monitor');
    } else if (id === 'alerts-notifications' || id === 'notifications') {
      setActiveTab('notifications');
    } else if (id === 'sys-health' || id === 'sys-diagnostics' || id === 'sys-logs' || id === 'sys-settings' || id === 'dashboard') {
      setActiveTab('dashboard');
    } else {
      setActiveTab(id);
    }
  };

  // Per-page URLs: sync the active page with location.hash so each section has
  // its own link, browser back/forward works, and a refresh stays on the page.
  useEffect(() => {
    const validIds = new Set<string>(
      navCategories.flatMap(cat => cat.items.map(item => item.id))
    );
    const applyFromHash = () => {
      const raw = window.location.hash.replace(/^#\/?/, '');
      if (raw && validIds.has(raw)) {
        handleSelectNavItem(raw);
      } else {
        handleSelectNavItem('home-dashboard');
      }
    };
    applyFromHash();
    window.addEventListener('hashchange', applyFromHash);
    return () => window.removeEventListener('hashchange', applyFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleAccountNavigateAction = (action: 'view-profile' | 'edit-profile' | 'open-rooms' | 'open-wallet', accountId: string) => {
    setSelectedProfileAccountId(accountId);
    if (action === 'view-profile') {
      setProfileInitialTab('overview');
      setActiveNavItemId('profile-overview');
      setActiveTab('profile-center');
    } else if (action === 'edit-profile') {
      setProfileInitialTab('edit-profile');
      setActiveNavItemId('profile-edit');
      setActiveTab('profile-center');
    } else if (action === 'open-rooms') {
      setActiveNavItemId('live-watch');
      setActiveTab('room-manager');
    } else if (action === 'open-wallet') {
      setWalletInitialFilter('ALL');
      setWalletInitialDirection('ALL');
      setActiveNavItemId('wallet-transactions');
      setActiveTab('wallet-center');
    }
  };

  const activePageTitle = (() => {
    for (const cat of navCategories) {
      const found = cat.items.find(i => i.id === activeNavItemId);
      if (found) return found.label;
    }
    return 'Dashboard';
  })();

  const renderSidebarContent = () => (
    <>
      <div>
        <div className="h-16 px-5 border-b border-slate-200 flex items-center justify-between bg-white">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-600 via-blue-600 to-sky-500 flex items-center justify-center font-black text-xs text-white shadow-sm">
              BP
            </div>
            <div>
              <h1 className="font-extrabold text-sm tracking-tight text-ink flex items-center gap-1.5">
                <span>BIGO PRO</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono font-bold">
                  HTTPS
                </span>
              </h1>
              <p className="text-[10px] text-slate-500 font-mono">{accounts.length.toLocaleString()} Accounts loaded</p>
            </div>
          </div>
        </div>

        <nav className="p-3 space-y-4">
          {navCategories.map(cat => {
            const isCollapsed = Boolean(collapsedCategories[cat.id]);
            return (
              <div key={cat.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => setCollapsedCategories(prev => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                  className="w-full flex items-center justify-between px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-slate-400 hover:text-indigo-600 transition cursor-pointer"
                >
                  <span>{cat.title}</span>
                  <span className="font-mono text-xs">{isCollapsed ? '+' : '−'}</span>
                </button>
                {!isCollapsed &&
                  cat.items.map(item => {
                    const Icon = item.icon;
                    const isActive = activeNavItemId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          handleSelectNavItem(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all cursor-pointer ${
                          isActive
                            ? 'bg-indigo-50 text-indigo-700 border border-indigo-200 shadow-xs font-semibold'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-ink border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-indigo-600' : 'text-slate-400'}`} />
                          <span className="truncate">{item.label}</span>
                        </div>
                        {item.count !== undefined && (
                          <span className={`px-2 py-0.5 text-[10px] rounded-full font-mono font-semibold ${
                            isActive
                              ? 'bg-indigo-600 text-white'
                              : 'bg-slate-100 text-slate-600 border border-slate-200'
                          }`}>
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>
      </div>

      {/* Live Infrastructure Telemetry Footer */}
      <div className="p-3.5 m-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-[11px] font-mono">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Java 21</span>
          <span className="text-emerald-700 font-semibold flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            Online
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">MariaDB</span>
          <span className="text-emerald-700 font-semibold">
            {mariaDbStatus?.accountsSynced ?? accounts.length} Saved
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Gateway</span>
          <span className={wsConnected ? 'text-indigo-600 font-semibold' : 'text-amber-600 font-semibold'}>
            {wsConnected ? 'Live WS' : 'Reconnecting'}
          </span>
        </div>
      </div>
    </>
  );

  return (
    <div className="light-saas-root min-h-screen flex bg-[#F4F7FB] text-ink">
      {/* Desktop Clean Light Sidebar */}
      {showDevSidebar && (
        <aside className="hidden lg:flex lg:w-64 h-screen sticky top-0 overflow-y-auto bg-white border-r border-slate-200 flex-col justify-between shrink-0 shadow-xs">
          {renderSidebarContent()}
        </aside>
      )}

      {/* Mobile Slide-Over Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] h-full overflow-y-auto bg-white border-r border-slate-200 flex flex-col justify-between z-10 shadow-2xl">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Crisp Light Minimalist Top Command Bar */}
        <header className="h-16 shrink-0 border-b border-slate-200 bg-white/95 px-4 sm:px-6 flex items-center justify-between gap-3 backdrop-blur-md sticky top-0 z-30 shadow-2xs">
          {/* Left: Sidebar Toggle & Active Page Title */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (window.innerWidth < 1024) setMobileMenuOpen(!mobileMenuOpen);
                else setShowDevSidebar(!showDevSidebar);
              }}
              className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-indigo-600 border border-slate-200 transition cursor-pointer shrink-0"
              title="Toggle Navigation Menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold text-ink tracking-tight truncate">
                  {activePageTitle}
                </h2>
                <span className="hidden sm:inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 font-mono font-semibold border border-indigo-200">
                  <ShieldCheck className="w-3 h-3" />
                  2-Admin Protected
                </span>
              </div>
              <p className="text-[11px] text-slate-500 hidden sm:block truncate">
                BIGO LIVE Pro • Light Workspace • HTTPS SSL Secured
              </p>
            </div>
          </div>

          {/* Right: Wallet Quick Button, MariaDB Pill, ntfy Bell, Refresh, Admin Sign Out */}
          <div className="flex items-center gap-2 shrink-0">
            {/* Quick Wallet Button */}
            <button
              type="button"
              onClick={() => handleSelectNavItem('wallet-transactions')}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 text-xs font-semibold cursor-pointer transition shrink-0"
              title="Open Wallet & Export"
            >
              <Coins className="w-3.5 h-3.5 text-amber-600" />
              <span>Wallet</span>
            </button>

            {/* Live MariaDB Mirror Pill */}
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs shrink-0">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
              </span>
              <Database className="w-3.5 h-3.5 text-emerald-600" />
              <span className="font-mono font-semibold text-emerald-800 hidden md:inline">MariaDB</span>
              <span className="px-1.5 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[11px] font-bold">
                {mariaDbStatus?.accountsSynced ?? accounts.length}
              </span>
              <button
                type="button"
                onClick={triggerMariaDbSync}
                disabled={syncingMariaDb}
                className="text-emerald-700 hover:text-emerald-900 cursor-pointer transition"
                title="Sync MariaDB Now"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingMariaDb ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {/* ntfy & Notifications Bell */}
            <button
              type="button"
              onClick={() => handleSelectNavItem('alerts-notifications')}
              className="relative p-2 rounded-xl bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-slate-600 hover:text-indigo-600 transition cursor-pointer shrink-0"
              title="Notifications & ntfy Push Alerts"
            >
              <Bell className="w-4 h-4" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 px-1.5 min-w-[16px] h-4 rounded-full bg-rose-600 text-white text-[9px] font-bold flex items-center justify-center">
                  {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            {/* Full Refresh */}
            <button
              type="button"
              onClick={fetchAllData}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-700 border border-indigo-200 cursor-pointer transition shrink-0"
              title="Refresh All Data"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Refresh</span>
            </button>

            {/* Strict Admin Sign Out */}
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer transition shrink-0"
              title="Sign Out (Lock behind Google 2FA)"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sign Out</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-6 overflow-y-auto space-y-6">
          {/* Compact 9-Counter Fleet Status Strip */}
          {(() => {
            const s = accountStatusSummary || {};
            const kickedCount = blacklistedAccounts.filter(a => classifyProblemCategory(a) === 'KICKED').length;
            const bannedCount = blacklistedAccounts.filter(a => classifyProblemCategory(a) === 'BANNED').length;
            const frozenCount = accounts.filter(a => a.walletDiagnosticStatus === 'FROZEN_BALANCE_CONFIRMED').length;
            const recoveryPendingCount = blacklistedAccounts.filter(
              a => classifyProblemCategory(a) === 'KICKED' && typeof a.diamonds === 'number' && a.diamonds > 0
            ).length;
            const archivedCount = blacklistedAccounts.filter(isPendingDeletionCandidate).length;
            const items = [
              { label: 'Total Stored', value: s.totalStored ?? accounts.length, tone: 'text-ink border-slate-200 bg-white' },
              { label: 'Live Verified', value: s.liveVerified ?? s.activeVerified ?? activeVerifiedAccounts.length, tone: 'text-emerald-700 border-emerald-200 bg-emerald-50' },
              { label: 'Session Unverified', value: s.sessionUnverified ?? sessionUnverifiedAccounts.length, tone: 'text-sky-700 border-sky-200 bg-sky-50' },
              { label: 'Needs Reauth', value: s.needsReauth ?? s.reauthRequired ?? kickedCount, tone: 'text-amber-700 border-amber-200 bg-amber-50' },
              { label: 'Provider Banned', value: s.providerBanned ?? s.providerRestricted ?? bannedCount, tone: 'text-rose-700 border-rose-200 bg-rose-50' },
              { label: 'Provider Frozen', value: s.providerFrozen ?? frozenCount, tone: 'text-purple-700 border-purple-200 bg-purple-50' },
              { label: 'Recovery Pending', value: s.recoveryPending ?? recoveryPendingCount, tone: 'text-amber-800 border-amber-300 bg-amber-50' },
              { label: 'Archived', value: s.archived ?? archivedCount, tone: 'text-slate-600 border-slate-200 bg-white' },
              { label: 'Connected to Room', value: s.connectedToRoom ?? wsConnectedRooms.length, tone: 'text-indigo-700 border-indigo-200 bg-indigo-50' }
            ];
            return (
              <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
                {items.map(item => (
                  <div key={item.label} className={`px-2.5 py-2 rounded-xl border ${item.tone} flex flex-col justify-between shadow-2xs`}>
                    <span className="text-[10px] font-semibold uppercase tracking-tight opacity-80 truncate" title={item.label}>
                      {item.label}
                    </span>
                    <span className="text-sm font-black font-mono mt-0.5">
                      {Number(item.value ?? 0).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            );
          })()}

          {/* V10 Real-Time Event & Action Toast Banner */}
          {toastNotification && (
            <div className={`p-4 rounded-2xl border flex items-center justify-between text-xs font-medium shadow-md transition-all ${
              toastNotification.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : toastNotification.type === 'warning'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-indigo-50 border-indigo-200 text-indigo-900'
            }`}>
              <div className="flex items-center gap-2.5">
                <Info className="w-4 h-4 shrink-0" />
                <span className="font-semibold">{toastNotification.message}</span>
              </div>
              <button
                onClick={() => setToastNotification(null)}
                className="text-slate-500 hover:text-ink ml-4 font-bold text-sm px-2 py-0.5 rounded hover:bg-black/5 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* 0. THREE-SECTION UNIFIED PLATFORM */}
          {(activeTab === 'three-section' || activeTab === 'accounts' || activeTab === 'lottery' || activeTab === 'greedy' || activeTab === 'my-lotteries') && (
            <ThreeSectionPlatform
              accounts={activeVerifiedAccounts}
              storedAccounts={accounts}
              balances={balances}
              onPhoneLogin={handlePhoneLoginWithParams}
              onDisconnect={handleDisconnectAccount}
              authLoading={authLoading}
              authError={authError}
              authSuccess={authSuccess}
              autoParticipateEnabled={Boolean(autoParticipateConfig?.enabled)}
              onToggleAutoParticipate={handleToggleAutoParticipate}
              onParticipateAll={handleParticipateAllRooms}
              autoParticipateLoading={autoParticipateLoading}
              greedyChoices={choices}
              greedyRecommendation={recommendation}
              onNotification={(msg, type) => showToast(msg, type)}
              onRefreshData={fetchAllData}
              activeSectionView={activeTab}
              initialSubView={accountsInitialSubView}
              onNavigateAction={handleAccountNavigateAction}
              initialRoomId={sharedRoomId}
              onRoomChange={setSharedRoomId}
            />
          )}

          {/* V129.1 ACCOUNT SECURITY & RECOVERY CENTER (ADMIN ONLY) */}
          {activeTab === 'account-security' && (
            <AccountSecurityRecoveryCenter
              accounts={accounts}
              onNotification={(msg, type) => showToast(msg, type === 'error' ? 'warning' : type)}
              onRefreshAccounts={fetchAllData}
            />
          )}

          {/* RELEASE 7: ACCOUNT SECURITY DASHBOARD (per-account truth, one-account owner recovery) */}
          {activeTab === 'security-dashboard' && (
            <SecurityDashboard onNotification={(msg, type) => showToast(msg, type === 'error' ? 'warning' : type)} />
          )}

          {/* NON-DESTRUCTIVE BLACKLIST & QUARANTINED ACCOUNTS */}
          {activeTab === 'accounts-blacklist' && (
            <BlacklistAccountsSection
              accounts={problemAndUnverifiedAccounts}
              onReauthenticateAccount={(acc) => {
                setSelectedProfileAccountId(acc.id);
                setAccountsInitialSubView('all-accounts');
                setActiveNavItemId('accounts-all');
                setActiveTab('three-section');
                showToast(
                  `Selected @${acc.serverVerifiedBigoId || acc.bigoId || acc.id} for individual re-authentication. Complete official OTP, password, or QR login to verify recovery.`,
                  'info'
                );
              }}
            />
          )}

          {/* ISOLATED ACCOUNT RECOVERY BOT */}
          {activeTab === 'account-recovery-bot' && (
            <AccountRecoveryBotSection
              onNotification={(msg, type) => showToast(msg, type)}
              onRefreshAccounts={fetchAllData}
            />
          )}

          {/* V99 REAL ACCOUNT & PERSONAL PROFILE CENTER */}
          {activeTab === 'profile-center' && (
            <AccountProfileCenter
              accounts={cleanAccounts}
              selectedAccountId={selectedProfileAccountId}
              onSelectAccount={id => setSelectedProfileAccountId(id)}
              initialTab={profileInitialTab}
              onOpenWalletTab={(mode = 'ALL') => {
                setWalletInitialFilter(mode);
                setWalletInitialDirection('ALL');
                setActiveTab('wallet-center');
              }}
              onReconnectAccount={handleReconnectAccount}
              onDisconnectAccount={handleDisconnectAccount}
              onRefreshAccounts={fetchAllData}
              onNotification={(msg, type) => showToast(msg, type)}
            />
          )}

          {/* V99 REAL WALLET, DIAMOND/BEAN HISTORY & CSV/EXCEL EXPORT CENTER */}
          {activeTab === 'wallet-center' && (
            <WalletFinanceCenter
              accounts={cleanAccounts}
              selectedAccountId={selectedProfileAccountId}
              onSelectAccount={id => setSelectedProfileAccountId(id)}
              initialWalletFilter={walletInitialFilter}
              initialDirection={walletInitialDirection}
              onRefreshAccounts={fetchAllData}
              onNotification={(msg, type) => showToast(msg, type)}
            />
          )}

          {/* 4. LIVE PARTICIPATION MONITOR */}
          {activeTab === 'participation-monitor' && (
            <ParticipationMonitor
              onOpenRoom={(roomId, eventId) => {
                if (roomId) setSharedRoomId(String(roomId));
                setActiveTab('three-section');
              }}
            />
          )}

          {/* 5. V73 ALL-ACCOUNT LIVE ROOM MANAGER */}
          {activeTab === 'room-manager' && (
            <ThreeSectionPlatform
              accounts={activeVerifiedAccounts}
              balances={balances}
              onPhoneLogin={handlePhoneLoginWithParams}
              onDisconnect={handleDisconnectAccount}
              authLoading={authLoading}
              authError={authError}
              authSuccess={authSuccess}
              autoParticipateEnabled={Boolean(autoParticipateConfig?.enabled)}
              onToggleAutoParticipate={handleToggleAutoParticipate}
              onParticipateAll={handleParticipateAllRooms}
              autoParticipateLoading={autoParticipateLoading}
              greedyChoices={choices}
              greedyRecommendation={recommendation}
              onNotification={(msg, type) => showToast(msg, type)}
              onRefreshData={fetchAllData}
              activeSectionView="room-manager"
              initialRoomId={sharedRoomId}
              onRoomChange={setSharedRoomId}
            />
          )}

          {/* 6. LIVE SCHEDULER */}
          {activeTab === 'scheduler' && (
            <LiveSchedulerSection
              accounts={accounts}
              onNotification={(msg, type) => showToast(msg, type)}
            />
          )}

          {/* 7. GIFT MANAGER WITH 20💎 BUDGET ENFORCEMENT */}
          {activeTab === 'gifts' && (
            <React.Suspense fallback={<div className="ds-skeleton h-64 w-full" />}>
            <GiftManagerSection
              accounts={activeVerifiedAccounts}
              onNotification={(msg, type) => showToast(msg, type)}
            />
            </React.Suspense>
          )}

          {/* 7B. DEDICATED AUTO-GIFT LIVE TAB (AUTO-DUMP ON LIVE) */}
          {activeTab === 'auto-gift' && (
            <React.Suspense fallback={<div className="ds-skeleton h-64 w-full" />}>
            <GiftManagerSection
              accounts={activeVerifiedAccounts}
              initialMode="auto_support"
              onNotification={(msg, type) => showToast(msg, type)}
            />
            </React.Suspense>
          )}

          {/* AUTO-SIGNUP BOT SECTION */}
          {activeTab === 'auto-bot' && (
            <AutoBotSection />
          )}

          {activeTab === 'family-center' && (
            <FamilyClanCenter initialQuery={familyTargetQuery} />
          )}

          {/* AGENCY MANAGEMENT CENTER -- nav item existed ('agency-center' in the
              PROFILE & DISCOVERY category) and the component was already imported,
              but this render branch was missing, so the nav link led to a blank
              tab. Restored using the same onNavigateToRoom/onNotification
              convention as the sibling UserSearchSection call below. */}
          {activeTab === 'agency-center' && (
            <React.Suspense fallback={
              <div className="space-y-4">
                <div className="ds-skeleton h-32 w-full" />
                <div className="ds-skeleton h-24 w-full" />
              </div>
            }>
            <AgencyManagementCenter
              accounts={accounts}
              selectedAccountId={selectedProfileAccountId}
              onNotification={(msg, type) => showToast(msg, type)}
              onNavigateToRoom={(roomId) => {
                if (roomId) setSharedRoomId(String(roomId));
                setActiveTab('room-manager');
              }}
            />
            </React.Suspense>
          )}

          {/* USER SEARCH & BROADCASTER DIRECTORY (V108) */}
          {activeTab === 'user-search' && (
            <UserSearchSection
              onNavigateToRoom={(roomId) => {
                if (roomId) setSharedRoomId(String(roomId));
                setActiveTab('room-manager');
              }}
              onNavigateToFamily={(bigoId) => {
                setFamilyTargetQuery(bigoId);
                setActiveTab('family-center');
              }}
              onNavigateToGifts={(targetBigoId) => {
                setActiveTab('gifts');
              }}
              onNotification={(msg, type) => showToast(msg, type)}
            />
          )}

          {/* 1. ADVANCED AUDIT DASHBOARD */}
          {activeTab === 'dashboard' && (
            <DashboardOverview
              accounts={cleanAccounts}
              connectedAccounts={connectedAccounts}
              balances={balances}
              liveRooms={liveRooms}
              wsConnectedRooms={wsConnectedRooms}
              currentActiveAccount={currentActiveAccount}
              activeDiamondBal={activeDiamondBal}
              activeStudioBeanBal={activeStudioBeanBal}
              systemHealth={systemHealth}
              handleReconnectAccount={handleReconnectAccount}
              handleDisconnectAccount={handleDisconnectAccount}
              handleViewDiagnostics={handleViewDiagnostics}
              handleDeleteAccount={handleDeleteAccount}
              renderV5Badge={renderV5Badge}
            />
          )}


          {/* V103 REAL SESSION VALIDATION & QR LOGIN CENTER */}
          {activeTab === 'session-health' && (
            <SessionHealthDashboard />
          )}

          {/* V132.7 ACCOUNT HEALTH CENTER + OPERATIONAL GROUP A / GROUP B MANAGER */}
          {activeTab === 'account-health' && (
            <div className="space-y-6">
              <AccountGroupsManager />
              <AccountHealthCenter />
            </div>
          )}

          {/* LIVE ROOM EXPLORER & BROADCAST MONITOR */}
          {activeTab === 'rooms' && (
            <RoomsExplorerPanel
              rooms={rooms}
              liveRooms={liveRooms}
              wsConnectedRooms={wsConnectedRooms}
              treasureBoxes={treasureBoxes}
              roomActionMessage={roomActionMessage}
              setRoomActionMessage={setRoomActionMessage}
              roomSearchQuery={roomSearchQuery}
              setRoomSearchQuery={setRoomSearchQuery}
              newRoomId={newRoomId}
              setNewRoomId={setNewRoomId}
              discoveryLoading={discoveryLoading}
              handleDiscoverRooms={handleDiscoverRooms}
              handleAddVerifiedRoom={handleAddVerifiedRoom}
              subscribingRoomId={subscribingRoomId}
              handleSubscribeRoomWs={handleSubscribeRoomWs}
              handleSelectLotteryForDetails={handleSelectLotteryForDetails}
              setActiveTab={setActiveTab}
              renderV5Badge={renderV5Badge}
            />
          )}

          {/* 3. FAN LOTTERY DETAILS & ELIGIBILITY */}
          {activeTab === 'lottery-details' && (
            <LotteryDetailsPanel
              treasureBoxes={treasureBoxes}
              treasureBoxesHistory={treasureBoxesHistory}
              selectedLotteryId={selectedLotteryId}
              setSelectedLotteryId={setSelectedLotteryId}
              accounts={accounts}
              connectedAccounts={connectedAccounts}
              selectedDetailsAccountId={selectedDetailsAccountId}
              setSelectedDetailsAccountId={setSelectedDetailsAccountId}
              currentTimeMs={currentTimeMs}
              activeLotteryInfo={activeLotteryInfo}
              taskFinished={taskFinished}
              passKeywordInput={passKeywordInput}
              setPassKeywordInput={setPassKeywordInput}
              selectedLotteryAccountIds={selectedLotteryAccountIds}
              setSelectedLotteryAccountIds={setSelectedLotteryAccountIds}
              lotteryParticipating={lotteryParticipating}
              detailsEligibility={detailsEligibility}
              detailsEligibilityLoading={detailsEligibilityLoading}
              setShowRulesHelpModal={setShowRulesHelpModal}
              setActiveTab={setActiveTab}
              handleCheckDetailsEligibility={handleCheckDetailsEligibility}
              handleParticipateMulti={handleParticipateMulti}
              handleRecordLotteryNavigation={handleRecordLotteryNavigation}
              renderV5Badge={renderV5Badge}
            />
          )}

          {/* V19 MULTI-ACCOUNT FAN LOTTERY DASHBOARD */}
          {activeTab === 'multi-account-lottery' && (
            <React.Suspense fallback={
              <div className="space-y-4">
                <div className="ds-skeleton h-40 w-full" />
                <div className="ds-skeleton h-24 w-full" />
              </div>
            }>
            <MultiAccountLotteryDashboard
              accounts={accounts}
              treasureBoxes={treasureBoxes}
              balances={balances}
              onNotification={(msg, type) => setToastNotification({ id: Date.now().toString(), message: msg, type })}
            />
            </React.Suspense>
          )}


          {/* NOTIFICATION CENTER */}
          {(activeTab === 'notifications' || activeTab === 'alerts-notifications') && (
            <NotificationsCenter
              notifications={notifications}
              unreadNotificationsCount={unreadNotificationsCount}
              treasureBoxes={treasureBoxes}
              handleClearNotifications={handleClearNotifications}
              handleMarkNotificationRead={handleMarkNotificationRead}
              handleSelectLotteryForDetails={handleSelectLotteryForDetails}
              setActiveTab={setActiveTab}
            />
          )}

          {/* 5. WALLETS & REWARDS */}
          {activeTab === 'wallets' && (
            <WalletsOverviewPanel
              balances={balances}
              rewardLedger={rewardLedger}
              renderV5Badge={renderV5Badge}
            />
          )}

          {/* 6. GREEDY GAME (PROTOCOL AUDIT & MATHEMATICAL RESEARCH) */}
          {activeTab === 'greedy' && (
            <React.Suspense fallback={
              <div className="space-y-4">
                <div className="ds-skeleton h-40 w-full" />
                <div className="ds-skeleton h-24 w-full" />
                <div className="ds-skeleton h-24 w-full" />
              </div>
            }>
            <GreedyGameCenter
              accounts={accounts}
              connectedAccounts={connectedAccounts}
              rooms={rooms}
              choices={choices}
              diamondBalances={diamondBalances}
              greedyViewMode={greedyViewMode}
              setGreedyViewMode={setGreedyViewMode}
              autoSpinEnabled={autoSpinEnabled}
              setAutoSpinEnabled={setAutoSpinEnabled}
              selectedGreedyAccountId={selectedGreedyAccountId}
              setSelectedGreedyAccountId={setSelectedGreedyAccountId}
              roundBeads={roundBeads}
              wheelSpinning={wheelSpinning}
              wheelAngle={wheelAngle}
              wheelPhase={wheelPhase}
              wheelCountdown={wheelCountdown}
              greedyBets={greedyBets}
              setGreedyBets={setGreedyBets}
              greedyLastResult={greedyLastResult}
              greedySpinning={greedySpinning}
              selectedChipAmount={selectedChipAmount}
              setSelectedChipAmount={setSelectedChipAmount}
              selectedLaunchAccountId={selectedLaunchAccountId}
              setSelectedLaunchAccountId={setSelectedLaunchAccountId}
              selectedLaunchRoomId={selectedLaunchRoomId}
              setSelectedLaunchRoomId={setSelectedLaunchRoomId}
              generatedLaunchResult={generatedLaunchResult}
              sampleInput={sampleInput}
              setSampleInput={setSampleInput}
              sampleEvaluation={sampleEvaluation}
              setSampleEvaluation={setSampleEvaluation}
              showToast={showToast}
              setActiveTab={setActiveTab}
              handleTargetBetClick={handleTargetBetClick}
              handlePlayGreedyRound={handlePlayGreedyRound}
              handleClearBets={handleClearBets}
              handleGenerateGreedyLaunchUrl={handleGenerateGreedyLaunchUrl}
              handleEvaluateSample={handleEvaluateSample}
              renderV5Badge={renderV5Badge}
            />
            </React.Suspense>
          )}

          {/* 7. DIAGNOSTICS & UPSTREAM STATUS */}
          {activeTab === 'diagnostics' && (
            <DiagnosticsPanel
              systemHealth={systemHealth}
              javaHealth={javaHealth}
              logs={logs}
              renderV5Badge={renderV5Badge}
            />
          )}

          {/* Official Rules & Help Modal (sg.bigo.live.web.CommonWebDialog) */}
          {showRulesHelpModal && (
            <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="max-w-lg w-full bg-slate-900 border border-slate-700 rounded-3xl p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center font-bold">
                      ℹ️
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-ink">Fan Group Lottery Rules &amp; Guidelines</h3>
                      <p className="text-[11px] font-mono text-slate-400">Official Android View: CommonWebDialog • URL: activity.bigo.tv/live/lottery/rules.html</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setShowRulesHelpModal(false)}
                    className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-3 text-xs text-slate-300 leading-relaxed max-h-96 overflow-y-auto pr-1">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-amber-300 text-sm">1. Participation &amp; Missions</div>
                    <p className="text-slate-400 text-[11px]">
                      To participate in a broadcaster's Fan Group Lottery, viewers must fulfill the specific condition configured by the anchor (stay in room, join fan club, send specified gift, or send chat password keyword).
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-teal-300 text-sm">2. Draw Countdown &amp; Presence</div>
                    <p className="text-slate-400 text-[11px]">
                      Once the mission is confirmed as completed (`R.string.d9p`), the user button transitions to State 8: <em>"Wait in the livestream for the lottery result"</em> (`R.string.c0q`). The user must remain connected to the broadcast room socket until the timer reaches 00:00.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-purple-300 text-sm">3. Authoritative Server Prize Settlement</div>
                    <p className="text-slate-400 text-[11px]">
                      Winnings are determined strictly on the BIGO server cluster via cryptographically secure RNG. Winners are published to all room subscribers via Linkd notification `PSC_RoomLotteryPrizeNotify` (URI 337135). Balances are updated only through official upstream receipts.
                    </p>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <div className="font-bold text-indigo-300 text-sm">4. Broadcaster Authority</div>
                    <p className="text-slate-400 text-[11px]">
                      Lotteries can only be initiated by verified anchors or authorized co-hosts via Linkd RPC `PCS_RoomLotterySetCondAndPrizeReq` (URI 335343).
                    </p>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between border-t border-slate-800 text-xs">
                  <a
                    href="https://activity.bigo.tv/live/lottery/rules.html"
                    target="_blank"
                    rel="noreferrer"
                    className="text-teal-400 hover:underline flex items-center gap-1 font-mono text-[11px]"
                  >
                    <span>Open Official Rules Webpage</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                  <button
                    onClick={() => setShowRulesHelpModal(false)}
                    className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs"
                  >
                    Got it
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Official Launch Lottery Modal (sg.bigo.live.lotterytools.dialog.LotteryToolsSetDialog) */}
          {showLaunchLotteryModal && (
            <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
              <div className="max-w-lg w-full bg-slate-900 border border-amber-500/40 rounded-3xl p-6 shadow-2xl space-y-5 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center text-slate-950 font-black text-lg shadow-md">
                      🚀
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-ink">Launch Fan Group Lottery</h3>
                      <p className="text-[11px] font-mono text-amber-300">Official View: LotteryToolsSetDialog • Protocol: PCS_RoomLotterySetCondAndPrizeReq (URI 335343)</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setShowLaunchLotteryModal(false)}
                    className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
                  >
                    ✕
                  </button>
                </div>

                <div className="space-y-4 max-h-[75vh] overflow-y-auto pr-1 text-xs">
                  {/* Step 1: Reward Configuration */}
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                    <div className="font-bold text-ink flex items-center justify-between">
                      <span className="text-amber-300">Step 1: Reward Configuration (LotteryToolsSetRewardFragment)</span>
                      <span className="text-[10px] font-mono text-slate-500">prizeType: {launchPrizeType}</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {[
                        { type: 1, label: 'Diamonds 💎', desc: 'R.drawable.crp' },
                        { type: 2, label: 'Beans 🫘', desc: 'R.drawable.cro' },
                        { type: 3, label: 'Custom Gift 🎁', desc: 'R.drawable.crq' }
                      ].map(p => (
                        <button
                          key={p.type}
                          type="button"
                          onClick={() => setLaunchPrizeType(p.type)}
                          className={`p-2.5 rounded-lg border text-center transition-all ${
                            launchPrizeType === p.type
                              ? 'bg-amber-500/20 border-amber-500 text-ink font-bold'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          <div className="text-xs">{p.label}</div>
                          <div className="text-[9px] font-mono text-slate-500 mt-0.5">{p.desc}</div>
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">Prize Total Amount (prizeNum):</label>
                        <input
                          type="number"
                          value={launchPrizeNum}
                          onChange={e => setLaunchPrizeNum(Number(e.target.value))}
                          min={10}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-ink font-mono"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">Winning Slots (prizePersonNum):</label>
                        <input
                          type="number"
                          value={launchWinnersNum}
                          onChange={e => setLaunchWinnersNum(Number(e.target.value))}
                          min={1}
                          max={50}
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-ink font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Draw Countdown Duration (drawCountdown):</label>
                      <div className="grid grid-cols-3 gap-2">
                        {[
                          { sec: 60, label: '1 Minute (60s)' },
                          { sec: 180, label: '3 Minutes (180s)' },
                          { sec: 300, label: '5 Minutes (300s)' }
                        ].map(d => (
                          <button
                            key={d.sec}
                            type="button"
                            onClick={() => setLaunchCountdownSec(d.sec)}
                            className={`py-1.5 px-2 rounded-lg border text-center text-xs font-mono transition-all ${
                              launchCountdownSec === d.sec
                                ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300 font-bold'
                                : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                            }`}
                          >
                            {d.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Step 2: Condition / Mission */}
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                    <div className="font-bold text-ink flex items-center justify-between">
                      <span className="text-purple-300">Step 2: Participation Mission (LotteryToolsSetCondFragment)</span>
                      <span className="text-[10px] font-mono text-slate-500">condType: {launchCondType}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { type: 0, label: 'Free Entry (In Room)' },
                        { type: 1, label: 'Join Fans Group' },
                        { type: 2, label: 'Send Required Gift' },
                        { type: 4, label: 'Say Chat Password' }
                      ].map(c => (
                        <button
                          key={c.type}
                          type="button"
                          onClick={() => setLaunchCondType(c.type)}
                          className={`p-2 rounded-lg border text-left text-xs transition-all ${
                            launchCondType === c.type
                              ? 'bg-purple-500/20 border-purple-500 text-purple-200 font-bold'
                              : 'bg-slate-900 border-slate-800 text-slate-400 hover:border-slate-700'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>

                    {launchCondType === 4 && (
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1">Required Chat Password Keyword (content):</label>
                        <input
                          type="text"
                          value={launchKeyword}
                          onChange={e => setLaunchKeyword(e.target.value)}
                          placeholder="e.g. Support BAshA"
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-ink font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {/* Step 3: Audience Scope */}
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-ink text-xs">
                      <span className="text-sky-300">Step 3: Audience Scope (LotteryToolsSetParticipantFragment)</span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setLaunchJoinType(0)}
                        className={`flex-1 py-1.5 rounded-lg border text-xs font-semibold ${
                          launchJoinType === 0 ? 'bg-sky-500/20 border-sky-500 text-sky-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        All Viewers in Room
                      </button>
                      <button
                        type="button"
                        onClick={() => setLaunchJoinType(1)}
                        className={`flex-1 py-1.5 rounded-lg border text-xs font-semibold ${
                          launchJoinType === 1 ? 'bg-sky-500/20 border-sky-500 text-sky-200' : 'bg-slate-900 border-slate-800 text-slate-400'
                        }`}
                      >
                        Fan Group Members Only
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-between border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowLaunchLotteryModal(false)}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={launchingLottery}
                    onClick={handleLaunchLottery}
                    className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-purple-600 hover:from-amber-300 hover:to-purple-500 text-slate-950 font-black text-xs shadow-lg transition-all flex items-center gap-2 disabled:opacity-50"
                  >
                    <span>{launchingLottery ? 'Dispatching PCS_RoomLotterySetCondAndPrizeReq...' : 'Confirm & Launch Fan Lottery'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* V32 Global Diagnostics Modal */}
          {selectedDiagnostics && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
              <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
                <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Terminal className="w-5 h-5 text-indigo-400" />
                    <h3 className="font-bold text-ink text-sm">Authentication Diagnostics & Stage Ledger</h3>
                  </div>
                  <button
                    onClick={() => setSelectedDiagnostics(null)}
                    className="text-slate-400 hover:text-ink px-2 py-1 rounded hover:bg-slate-800 text-sm"
                  >
                    ✕
                  </button>
                </div>

                <div className="p-4 overflow-y-auto space-y-4 text-xs font-mono">
                  <div className="grid grid-cols-2 gap-2 p-3 bg-slate-950 rounded-lg border border-slate-800">
                    <div><span className="text-slate-500">Account:</span> <span className="text-slate-200">{selectedDiagnostics.localAccountId || selectedDiagnostics.accountId}</span></div>
                    <div><span className="text-slate-500">Phone:</span> <span className="text-slate-200">{selectedDiagnostics.maskedPhone}</span></div>
                    <div><span className="text-slate-500">Claimed ID:</span> <span className="text-slate-200">{selectedDiagnostics.claimedBigoId || 'None'}</span></div>
                    <div><span className="text-slate-500">State:</span> <span className="text-amber-300">{selectedDiagnostics.finalState}</span></div>
                    <div className="col-span-2"><span className="text-slate-500">Source:</span> <span className={selectedDiagnostics.isUpstreamServerFailure ? 'text-red-400 font-bold' : 'text-cyan-400'}>{selectedDiagnostics.failureSource} {selectedDiagnostics.isUpstreamServerFailure ? '(Remote Gateway Error)' : '(Local Prerequisite Gate)'}</span></div>
                    {selectedDiagnostics.limitationReason && (
                      <div className="col-span-2 text-amber-200/90 pt-1 border-t border-slate-900">
                        <span className="text-slate-500">Limitation:</span> {selectedDiagnostics.limitationReason}
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="font-bold text-slate-300 mb-2">Protocol Stage Execution Breakdown:</div>
                    <div className="space-y-1.5">
                      {Array.isArray(selectedDiagnostics.stages) && selectedDiagnostics.stages.map((st: any, idx: number) => (
                        <div key={idx} className="p-2.5 rounded bg-slate-950 border border-slate-800/80 flex flex-col gap-1">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-slate-200 flex items-center gap-1.5">
                              <span className={st.occurred ? 'text-emerald-400' : 'text-slate-500'}>{st.occurred ? '●' : '○'}</span>
                              {st.label || st.stage}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              st.status === 'SUCCESS' ? 'bg-emerald-500/20 text-emerald-300' :
                              st.status === 'BLOCKED_LOCAL' ? 'bg-amber-500/20 text-amber-300' :
                              st.status === 'UPSTREAM_REJECTED' ? 'bg-rose-500/20 text-rose-300' :
                              'bg-slate-800 text-slate-400'
                            }`}>
                              {st.status} ({st.source})
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400">{st.detail}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const [sessionExpired, setSessionExpired] = useState(false);
  const [isAdminAuthenticated, setIsAdminAuthenticated] = useState<boolean>(false);
  const [authChecking, setAuthChecking] = useState<boolean>(true);
  const [authNetworkError, setAuthNetworkError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // Release 8B: the admin session is the HttpOnly admin_token cookie only; nothing is read from localStorage.
    try { localStorage.removeItem('admin_token'); } catch { /* storage unavailable */ }
    const retryDelaysMs = [1000, 2500];

    const checkAdminStatus = async () => {
      for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
        if (cancelled) return;
        try {
          const res = await fetch('/api/admin/status', { credentials: 'same-origin' });
          if (res.status === 401 || res.status === 403) {
            if (!cancelled) {
              setIsAdminAuthenticated(false);
              setAuthNetworkError(null);
              setAuthChecking(false);
            }
            return;
          }
          if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
          }
          const d = await res.json();
          if (!cancelled) {
            setIsAdminAuthenticated(Boolean(d.authenticated));
            setAuthNetworkError(null);
            setAuthChecking(false);
          }
          return;
        } catch {
          if (attempt < retryDelaysMs.length) {
            await new Promise(resolve => setTimeout(resolve, retryDelaysMs[attempt]));
            continue;
          }
          if (!cancelled) {
            setAuthNetworkError('Admin session status could not be verified due to a transient network error. Please retry when connectivity returns.');
            setAuthChecking(false);
          }
        }
      }
    };

    checkAdminStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  if (authChecking) {
    return (
      <div className="fixed inset-0 bg-[#F8FAFC] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-slate-500 text-xs font-mono">Verifying 2-Admin Security Session...</p>
        </div>
      </div>
    );
  }

  if (!isAdminAuthenticated) {
    return (
      <>
        {authNetworkError && (
          <div className="fixed top-0 inset-x-0 z-50 bg-amber-50 border-b border-amber-300 text-amber-900 px-4 py-2.5 text-xs flex items-center justify-center gap-3 shadow-sm">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{authNetworkError}</span>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-2.5 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-700 transition"
            >
              Retry
            </button>
          </div>
        )}
        {sessionExpired && (
          <div role="status" className="fixed top-0 inset-x-0 z-50 bg-amber-50 px-4 py-3 text-center text-sm text-amber-900">
            Your admin session expired. Sign in again to continue.
          </div>
        )}
        <AdminLogin onSuccess={() => { setSessionExpired(false); setAuthNetworkError(null); setIsAdminAuthenticated(true); }} />
      </>
    );
  }

  return (
    <MainDashboard
      onSessionExpired={() => { setSessionExpired(true); setIsAdminAuthenticated(false); }}
      onLogout={() => {
        // Release 8B: revoke the session server-side and clear the HttpOnly cookie.
        fetch('/api/admin/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
        try { localStorage.removeItem('admin_token'); } catch { /* storage unavailable */ }
        setIsAdminAuthenticated(false);
      }}
    />
  );
}
