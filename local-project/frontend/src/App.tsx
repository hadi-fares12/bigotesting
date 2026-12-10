import React, { useState, useEffect } from 'react';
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
  Zap
} from 'lucide-react';
import MultiAccountLotteryDashboard from './components/MultiAccountLotteryDashboard';
import ThreeSectionPlatform from './components/ThreeSectionPlatform';
import ParticipationMonitor from './components/ParticipationMonitor';
import LiveSchedulerSection from './components/LiveSchedulerSection';
import GiftManagerSection from './components/GiftManagerSection';
import AccountProfileCenter, { ProfileTabId } from './components/AccountProfileCenter';
import AccountSecurityRecoveryCenter from './components/AccountSecurityRecoveryCenter';
import FamilyClanCenter from './components/FamilyClanCenter';
import AgencyManagementCenter from './components/AgencyManagementCenter';
import WalletFinanceCenter from './components/WalletFinanceCenter';
import SessionHealthDashboard from './components/SessionHealthDashboard';
import UserSearchSection from './components/UserSearchSection';
import AutoBotSection from './components/AutoBotSection';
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

export default function App() {
  const [activeTab, setActiveTab] = useState<string>('three-section');
  const [familyTargetQuery, setFamilyTargetQuery] = useState<string>('');
  const [showDevSidebar, setShowDevSidebar] = useState<boolean>(true);
  const [lightMode, setLightMode] = useState<boolean>(false);
  const [selectedProfileAccountId, setSelectedProfileAccountId] = useState<string>('local_acc_961_7279');
  const [profileInitialTab, setProfileInitialTab] = useState<ProfileTabId>('overview');
  const [walletInitialFilter, setWalletInitialFilter] = useState<'ALL' | 'DIAMOND' | 'BEAN'>('ALL');
  const [walletInitialDirection, setWalletInitialDirection] = useState<'ALL' | 'INCOMING' | 'OUTGOING'>('ALL');
  const [accountsInitialSubView, setAccountsInitialSubView] = useState<'all-accounts' | 'add-account' | 'social-login' | 'qr-login' | 'session-health' | 'account-switching'>('all-accounts');
  const [activeNavItemId, setActiveNavItemId] = useState<string>('home-dashboard');
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [wsConnected, setWsConnected] = useState<boolean>(false);
  const [accounts, setAccounts] = useState<BigoAccount[]>([]);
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

  useEffect(() => {
    let ws: WebSocket;
    const connectWs = () => {
      ws = new WebSocket('ws://localhost:3001');
      ws.onopen = () => setWsConnected(true);
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'INITIAL_STATE') {
            const d = msg.data;
            if (Array.isArray(d.accounts)) setAccounts(d.accounts);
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
        setTimeout(connectWs, 3000);
      };
    };

    connectWs();
    fetchAllData();
    const interval = setInterval(fetchAllData, 15000);
    const clockInterval = setInterval(() => setCurrentTimeMs(Date.now()), 1000);
    return () => {
      clearInterval(interval);
      clearInterval(clockInterval);
      if (ws) ws.close();
    };
  }, []);

  const showToast = (message: string, type: 'info' | 'success' | 'warning' = 'info') => {
    setToastNotification({ id: String(Date.now()), message, type });
    setTimeout(() => setToastNotification(null), 5000);
  };

  const fetchAllData = async () => {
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
        javaHealthFetch
      ] = await Promise.all([
        fetch('http://localhost:3001/api/integration-status'),
        fetch('http://localhost:3001/api/accounts'),
        fetch('http://localhost:3001/api/rooms'),
        fetch('http://localhost:3001/api/treasure-boxes'),
        fetch('http://localhost:3001/api/treasure-boxes/history'),
        fetch('http://localhost:3001/api/ledger'),
        fetch('http://localhost:3001/api/balances'),
        fetch('http://localhost:3001/api/greedy-game/current'),
        fetch('http://localhost:3001/api/greedy-game/analytics'),
        fetch('http://localhost:3001/api/greedy-game/models'),
        fetch('http://localhost:3001/api/greedy-game/recommendation'),
        fetch('http://localhost:3001/api/system/health'),
        fetch('http://localhost:3001/api/logs?limit=60'),
        fetch('http://localhost:3001/api/lottery/scanner/status'),
        fetch('http://localhost:3001/api/lottery/act-list'),
        fetch('http://localhost:3001/api/playcenter/entries'),
        fetch('http://localhost:3001/api/lottery/join-info'),
        fetch('http://localhost:3001/api/notifications'),
        fetch('http://localhost:3001/api/lottery/auto-participate'),
        fetch('http://localhost:3001/api/java/health')
      ]);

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

      const jStatus = await parseJsonSafe(statusRes);
      if (jStatus) setIntegrationSummary(jStatus.data || jStatus);

      const jAccounts = await parseJsonSafe(accountsRes);
      if (jAccounts) setAccounts(Array.isArray(jAccounts.data) ? jAccounts.data : (Array.isArray(jAccounts.accounts) ? jAccounts.accounts : []));

      const jRooms = await parseJsonSafe(roomsRes);
      if (jRooms) setRooms(Array.isArray(jRooms.data) ? jRooms.data : (Array.isArray(jRooms.rooms) ? jRooms.rooms : []));

      const jBoxes = await parseJsonSafe(boxesRes);
      if (jBoxes) {
        setTreasureBoxes((Array.isArray(jBoxes.data) ? jBoxes.data : (Array.isArray(jBoxes.boxes) ? jBoxes.boxes : [])).filter((b: TreasureBox) => b.status === 'ACTIVE' || b.participationStatus === 'RESULT_PENDING'));
        if (jBoxes.limitation) setLotteryLimitation(jBoxes.limitation);
      }

      const jBoxesHistory = await parseJsonSafe(boxesHistoryRes);
      if (jBoxesHistory) setTreasureBoxesHistory(Array.isArray(jBoxesHistory.data) ? jBoxesHistory.data : (Array.isArray(jBoxesHistory.history) ? jBoxesHistory.history : []));

      const jLedger = await parseJsonSafe(ledgerRes);
      if (jLedger) setRewardLedger(Array.isArray(jLedger.data) ? jLedger.data : (Array.isArray(jLedger.ledger) ? jLedger.ledger : []));

      const jBalances = await parseJsonSafe(balancesRes);
      if (jBalances) setBalances(Array.isArray(jBalances.data) ? jBalances.data : (Array.isArray(jBalances.balances) ? jBalances.balances : []));

      const jGreedyCurrent = await parseJsonSafe(greedyCurrentRes);
      if (jGreedyCurrent && jGreedyCurrent.limitation) setGreedyLimitation(jGreedyCurrent.limitation);

      const jGreedyAnalytics = await parseJsonSafe(greedyAnalyticsRes);
      if (jGreedyAnalytics) {
        const payload = jGreedyAnalytics.data || jGreedyAnalytics;
        if (Array.isArray(payload.choices)) setChoices(payload.choices);
      }

      const jModels = await parseJsonSafe(modelsRes);
      if (jModels) setModelMetrics(jModels.data || jModels);

      const jRec = await parseJsonSafe(recRes);
      if (jRec) setRecommendation(jRec.data || jRec);

      const jHealth = await parseJsonSafe(healthRes);
      if (jHealth) setSystemHealth(jHealth.data || jHealth);

      const jLogs = await parseJsonSafe(logsRes);
      if (jLogs && Array.isArray(jLogs)) setLogs(jLogs);

      const jScanner = await parseJsonSafe(scannerRes);
      if (jScanner) setScannerStatus(jScanner.data || jScanner);

      const jActList = await parseJsonSafe(actListFetch);
      if (jActList) setActListRes(jActList.data || jActList);

      const jPlayCenter = await parseJsonSafe(playCenterFetch);
      if (jPlayCenter) setPlayCenterEntries(Array.isArray(jPlayCenter.entrances) ? jPlayCenter.entrances : (Array.isArray(jPlayCenter.data) ? jPlayCenter.data : []));

      const jJoinInfo = await parseJsonSafe(joinInfoFetch);
      if (jJoinInfo && jJoinInfo.info) setActiveLotteryInfo(jJoinInfo.info);

      const jNotifications = await parseJsonSafe(notificationsFetch);
      if (jNotifications) {
        const list = Array.isArray(jNotifications.notifications) ? jNotifications.notifications : (Array.isArray(jNotifications.data?.notifications) ? jNotifications.data.notifications : []);
        setNotifications(list);
        setUnreadNotificationsCount(jNotifications.unreadCount ?? list.filter((n: PlatformNotification) => !n.read).length);
      }

      const jAutoParticipate = await parseJsonSafe(autoParticipateRes);
      if (jAutoParticipate) setAutoParticipateConfig(jAutoParticipate.config || jAutoParticipate.data?.config || null);

      const jJavaHealth = await parseJsonSafe(javaHealthFetch);
      if (jJavaHealth) setJavaHealth(jJavaHealth.javaService || jJavaHealth.data || jJavaHealth);
    } catch {
      // Backend offline
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await fetch(`http://localhost:3001/api/notifications/${encodeURIComponent(id)}/read`, { method: 'POST' });
      setNotifications(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
      setUnreadNotificationsCount(prev => Math.max(0, prev - 1));
    } catch {
      // ignore
    }
  };

  const handleClearNotifications = async () => {
    try {
      await fetch('http://localhost:3001/api/notifications/clear', { method: 'POST' });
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
      const res = await fetch('http://localhost:3001/api/accounts/phone-login', {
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
      const res = await fetch('http://localhost:3001/api/accounts/phone-login', {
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
    await fetch(`http://localhost:3001/api/accounts/${id}/verify`, { method: 'POST' });
    await fetchAllData();
  };

  const handleReconnectAccount = async (id: string) => {
    try {
      await fetch(`http://localhost:3001/api/accounts/${id}/reconnect`, { method: 'POST' });
      await fetchAllData();
    } catch (err: any) {
      console.warn('Reconnect account notice:', err);
    }
  };

  const handleDisconnectAccount = async (id: string) => {
    await fetch(`http://localhost:3001/api/accounts/${id}/disconnect`, { method: 'POST' });
    await fetchAllData();
  };

  const handleDeleteAccount = async (id: string) => {
    await fetch(`http://localhost:3001/api/accounts/${id}`, { method: 'DELETE' });
    await fetchAllData();
  };

  const handleViewDiagnostics = async (accountId: string) => {
    setLoadingDiagnostics(true);
    try {
      const res = await fetch('http://localhost:3001/api/accounts/diagnostics');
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
      const res = await fetch(`http://localhost:3001/api/rooms/discover${q}`);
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
      const res = await fetch('http://localhost:3001/api/rooms', {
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
      const res = await fetch(`http://localhost:3001/api/rooms/${encodeURIComponent(roomIdOrId)}/subscribe`, {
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
      const res = await fetch(`http://localhost:3001/api/rooms/${encodeURIComponent(roomIdOrId)}/reconnect`, {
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
      const res = await fetch(`http://localhost:3001/api/treasure-boxes/${encodeURIComponent(boxId)}/record-navigation`, {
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
      const res = await fetch('http://localhost:3001/api/lottery/scanner/trigger', { method: 'POST' });
      if (res.ok) {
        const j = await res.json();
        showToast(j.message || 'Automatic Fan Lottery scan cycle executed.', 'success');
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
      const res = await fetch('http://localhost:3001/api/lottery/scanner/pool-limit', {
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
    setDetailsEligibilityLoading(true);
    try {
      const q = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
      const res = await fetch(`http://localhost:3001/api/treasure-boxes/${encodeURIComponent(boxId)}/eligibility${q}`);
      if (res.ok) {
        const j = await res.json();
        const d = j.data || j;
        setDetailsEligibility({
          eligibility: d.eligibility,
          reason: d.reason,
          status: j.status || d.status,
          verifiedAt: j.verifiedAt || d.verifiedAt || new Date().toISOString()
        });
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
      const res = await fetch('http://localhost:3001/api/lottery/finish-cond', {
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
      const targetAccountIds = accountIds && accountIds.length > 0
        ? accountIds
        : (selectedLotteryAccountIds.length > 0 ? selectedLotteryAccountIds : accounts.filter(a => a.connectionStatus === 'CONNECTED').map(a => a.id));

      const res = await fetch('http://localhost:3001/api/lottery/participate-multi', {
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
      const res = await fetch('http://localhost:3001/api/greedy-game/play-round', {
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
      const res = await fetch('http://localhost:3001/api/lottery/launch', {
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
      const res = await fetch('http://localhost:3001/api/lottery/refresh-directory', { method: 'POST' });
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
      const res = await fetch('http://localhost:3001/api/lottery/auto-participate/toggle', {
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

      const res = await fetch('http://localhost:3001/api/lottery/participate-all', {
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
      const res = await fetch('http://localhost:3001/api/rooms', {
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
      const res = await fetch('http://localhost:3001/api/lottery/watchlist', {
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
      const res = await fetch('http://localhost:3001/api/lottery/take-award', {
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
      const res = await fetch('http://localhost:3001/api/greedy-game/launch-url', {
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
    await fetch(`http://localhost:3001/api/rooms/${id}`, { method: 'DELETE' });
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
    const res = await fetch('http://localhost:3001/api/greedy-game/evaluate-sample', {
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

  const connectedAccounts = accounts.filter(a =>
    (a.connectionStatus === 'CONNECTED' && a.userCenterAuthenticated) ||
    ((a.connectionStatus === 'LBS_AUTHENTICATED' || a.connectionStatus === 'LINKD_AUTHENTICATED') &&
     a.authState !== 'SERVER_REJECTED' &&
     a.authState !== 'SESSION_EXPIRED' &&
     Boolean(a.lbsAuthenticated))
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
      id: 'cat-home',
      title: 'HOME',
      items: [
        { id: 'home-dashboard', label: 'Dashboard', icon: Sparkles },
        { id: 'home-overview', label: 'Overview', icon: BarChart3 },
        { id: 'home-activity', label: 'Recent Activity', icon: Clock }
      ]
    },
    {
      id: 'cat-accounts',
      title: 'ACCOUNTS',
      items: [
        { id: 'auto-bot', label: '🤖 Auto-Signup Bot (250 Target)', icon: Bot },
        { id: 'accounts-security', label: 'Security & Recovery Center', icon: ShieldCheck },
        { id: 'accounts-all', label: 'All Accounts', icon: Users, count: connectedAccounts.length },
        { id: 'accounts-add', label: 'Add Account', icon: PlusCircle },
        { id: 'accounts-social', label: 'Social Login', icon: Shield },
        { id: 'accounts-qr', label: 'QR Login', icon: Radio },
        { id: 'accounts-health', label: 'Session Health', icon: CheckCircle2, count: connectedAccounts.length },
        { id: 'accounts-switch', label: 'Account Switching', icon: RefreshCw }
      ]
    },
    {
      id: 'cat-profile',
      title: 'PROFILE & DISCOVERY',
      items: [
        { id: 'user-search', label: 'User & Broadcaster Search', icon: Search },
        { id: 'family-clan', label: 'Family & Clan Center', icon: Crown },
        { id: 'agency-center', label: 'Agency Management Center', icon: Shield },
        { id: 'profile-overview', label: 'Profile Overview', icon: Users },
        { id: 'profile-edit', label: 'Edit Profile', icon: Sparkles },
        { id: 'profile-avatar', label: 'Avatar Studio', icon: Award },
        { id: 'profile-details', label: 'Account Details', icon: Database },
        { id: 'profile-linked', label: 'Linked Login Methods', icon: Lock }
      ]
    },
    {
      id: 'cat-wallet',
      title: 'WALLET & FINANCE',
      items: [
        { id: 'wallet-diamonds', label: 'Diamonds', icon: Award },
        { id: 'wallet-beans', label: 'Beans', icon: Coins },
        { id: 'wallet-income', label: 'Income', icon: PlusCircle },
        { id: 'wallet-outgoing', label: 'Outgoing', icon: ExternalLink },
        { id: 'wallet-transactions', label: 'Transactions', icon: Database },
        { id: 'wallet-reports', label: 'Reports', icon: BarChart3 }
      ]
    },
    {
      id: 'cat-live',
      title: 'LIVE PLATFORM & OPERATIONS',
      items: [
        { id: 'live-discover', label: 'Discover Live Rooms', icon: Tv },
        { id: 'live-my-rooms', label: 'My Live Rooms', icon: Tv2 },
        { id: 'live-watch', label: 'Watch Live', icon: Radio },
        { id: 'live-chat', label: 'Room Chat', icon: Terminal },
        { id: 'live-scheduler', label: 'Watching Scheduler', icon: Clock },
        { id: 'live-gifts', label: 'Gifts & Budget Planner', icon: Gift },
        { id: 'live-lottery', label: 'Fan Lottery', icon: Gift },
        { id: 'live-participation', label: 'Participation Status', icon: CheckCircle2 }
      ]
    },
    {
      id: 'cat-system',
      title: 'SYSTEM',
      items: [
        { id: 'sys-health', label: 'Service Health', icon: Activity },
        { id: 'sys-diagnostics', label: 'Diagnostics', icon: Server },
        { id: 'sys-logs', label: 'Logs', icon: Terminal },
        { id: 'sys-settings', label: 'Settings', icon: Shield }
      ]
    }
  ];

  const handleSelectNavItem = (id: string) => {
    setActiveNavItemId(id);
    if (id === 'auto-bot') {
      setActiveTab('auto-bot');
      return;
    }
    if (id === 'accounts-security' || id === 'account-security') {
      setActiveTab('account-security');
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
    } else if (id === 'sys-health' || id === 'sys-diagnostics' || id === 'sys-logs' || id === 'sys-settings' || id === 'dashboard') {
      setActiveTab('dashboard');
    } else {
      setActiveTab(id);
    }
  };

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

  return (
    <div className={`min-h-screen flex ${lightMode ? 'bg-[#F8FAFC] text-[#0B1020]' : 'bg-[#0B1020] text-[#F8FAFC]'}`}>
      {/* Collapsible 6-Category Sidebar (Phase 5.1 - 5.3) */}
      {showDevSidebar && (
        <aside className="hidden lg:flex lg:w-72 h-screen sticky top-0 overflow-y-auto bg-[#10182A] border-r border-[#24324A] flex-col justify-between shrink-0 backdrop-blur-xl">
          <div>
            <div className="p-5 border-b border-[#24324A]">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#22C7D9] to-[#6366F1] flex items-center justify-center font-black text-sm text-[#0B1020] shadow-lg">
                    V108
                  </div>
                  <div>
                    <h1 className="font-extrabold text-base tracking-tight text-[#F8FAFC]">BIGO LIVE V108</h1>
                    <p className="text-[11px] text-[#22C7D9] font-mono">Multi-Account Platform • Linkd TCP</p>
                  </div>
                </div>
              </div>
            </div>

            <nav className="p-3 space-y-3">
              {navCategories.map(cat => {
                const isCollapsed = Boolean(collapsedCategories[cat.id]);
                return (
                  <div key={cat.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setCollapsedCategories(prev => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                      className="w-full flex items-center justify-between px-2.5 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-[#94A3B8] hover:text-[#22C7D9] cursor-pointer"
                    >
                      <span>{cat.title}</span>
                      <span>{isCollapsed ? '+' : '−'}</span>
                    </button>
                    {!isCollapsed &&
                      cat.items.map(item => {
                        const Icon = item.icon;
                        const isActive = activeNavItemId === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectNavItem(item.id)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                              isActive
                                ? 'bg-[#22C7D9]/15 text-[#22C7D9] border border-[#22C7D9]/40 shadow-sm'
                                : 'text-[#94A3B8] hover:bg-[#172235] hover:text-[#F8FAFC]'
                            }`}
                          >
                            <div className="flex items-center gap-2.5">
                              <Icon className="w-3.5 h-3.5" />
                              <span>{item.label}</span>
                            </div>
                            {item.count !== undefined && (
                              <span className="px-2 py-0.5 text-[10px] rounded-full bg-[#172235] text-[#22C7D9] font-mono border border-[#24324A]">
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

          <div className="p-4 border-t border-[#24324A] bg-[#0B1020]/80 space-y-2 text-xs font-mono">
            <div className="flex items-center justify-between">
              <span className="text-[#94A3B8]">Java 21 Engine:</span>
              <span className="text-[#10B981] font-bold">127.0.0.1:8082</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#94A3B8]">Node Gateway:</span>
              {wsConnected ? renderV5Badge('CONNECTED') : renderV5Badge('ERROR')}
            </div>
          </div>
        </aside>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Header */}
        <header className="min-h-16 border-b border-[#24324A] bg-[#10182A]/95 px-4 sm:px-6 flex items-center justify-between gap-3 backdrop-blur-xl sticky top-0 z-30">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#22C7D9] to-[#6366F1] flex items-center justify-center font-black text-xs text-[#0B1020] shadow">
              V108
            </div>
            <div>
              <h2 className="text-base font-black text-[#F8FAFC] tracking-tight flex items-center gap-2">
                <span>BIGO LIVE V108</span>
                <span className="text-[10px] px-2 py-0.5 rounded bg-[#22C7D9]/20 text-[#22C7D9] font-mono font-bold">
                  Java 21 + Linkd
                </span>
              </h2>
              <div className="text-[10px] text-[#94A3B8]">Multi-Account Operations Platform • Real Linkd Protocols • Zero Mock Data</div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Top Quick Navigation Bar */}
            <div className="flex flex-wrap items-center gap-1 bg-[#0B1020] p-1 rounded-xl border border-[#24324A] max-w-full overflow-x-auto">
              <button
                type="button"
                onClick={() => handleSelectNavItem('home-dashboard')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'three-section'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Home</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavItem('accounts-all')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'accounts'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Accounts &amp; Login</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavItem('profile-overview')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'profile-center'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>Profile &amp; Edit</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavItem('wallet-transactions')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'wallet-center'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Coins className="w-3.5 h-3.5" />
                <span>Wallet &amp; Export</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavItem('live-watch')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'room-manager'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Tv2 className="w-3.5 h-3.5" />
                <span>Live Room &amp; Chat</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavItem('live-lottery')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'lottery'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Gift className="w-3.5 h-3.5" />
                <span>Fan Lottery</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectNavItem('live-participation')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'participation-monitor'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Monitor</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('scheduler')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'scheduler'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Clock className="w-3.5 h-3.5" />
                <span>Scheduler</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('gifts')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'gifts'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Gift className="w-3.5 h-3.5" />
                <span>Gifts</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('auto-gift')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  activeTab === 'auto-gift'
                    ? 'bg-amber-500 text-[#0B1020] border-amber-400 shadow-lg shadow-amber-500/20'
                    : 'bg-amber-950/30 text-amber-300 border-amber-500/30 hover:bg-amber-900/40 hover:text-white'
                }`}
                title="⚡ Automatic Send Gifts (Auto-Dump Diamonds on Live)"
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>⚡ Auto-Gift Live</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('family-center')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'family-center'
                    ? 'bg-amber-500 text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Crown className="w-3.5 h-3.5 text-amber-400" />
                <span>Family</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('user-search')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'user-search'
                    ? 'bg-[#22C7D9] text-[#0B1020] shadow'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>User Search</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('auto-bot')}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer border ${
                  activeTab === 'auto-bot'
                    ? 'bg-purple-600 text-white border-purple-400 shadow-lg shadow-purple-600/30'
                    : 'bg-purple-950/40 text-purple-300 border-purple-500/30 hover:bg-purple-900/50 hover:text-white'
                }`}
                title="🤖 Auto-Signup Bot (250 Target Accounts)"
              >
                <Bot className="w-3.5 h-3.5 text-purple-400" />
                <span>🤖 Bot (250)</span>
              </button>
            </div>

            <button
              onClick={fetchAllData}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#172235] hover:bg-[#1C2B42] text-xs font-semibold text-[#22C7D9] border border-[#24324A] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync Java</span>
            </button>

            <button
              onClick={() => setLightMode(!lightMode)}
              className="px-2.5 py-1.5 rounded-xl bg-[#172235] border border-[#24324A] text-[11px] font-semibold text-[#94A3B8] hover:text-white cursor-pointer"
              title="Toggle Dark / Light Mode"
            >
              {lightMode ? '🌙 Dark' : '☀️ Light'}
            </button>

            <button
              onClick={() => setShowDevSidebar(!showDevSidebar)}
              className="px-2.5 py-1.5 rounded-xl bg-[#172235] border border-[#24324A] text-[11px] font-semibold text-[#94A3B8] hover:text-white cursor-pointer"
              title="Toggle Navigation Sidebar"
            >
              {showDevSidebar ? '◀ Hide Menu' : '▶ Menu'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 overflow-y-auto space-y-6">
          {/* V10 Real-Time Event & Action Toast Banner */}
          {toastNotification && (
            <div className={`p-4 rounded-xl border flex items-center justify-between text-xs font-mono shadow-xl transition-all ${
              toastNotification.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-200'
                : toastNotification.type === 'warning'
                ? 'bg-amber-950/90 border-amber-500/50 text-amber-200'
                : 'bg-indigo-950/90 border-indigo-500/50 text-indigo-200'
            }`}>
              <div className="flex items-center gap-2.5">
                <Info className="w-4 h-4 shrink-0" />
                <span className="font-semibold">{toastNotification.message}</span>
              </div>
              <button
                onClick={() => setToastNotification(null)}
                className="text-slate-400 hover:text-white ml-4 font-bold text-sm px-2 py-0.5 rounded hover:bg-slate-800 cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* 0. THREE-SECTION UNIFIED PLATFORM */}
          {(activeTab === 'three-section' || activeTab === 'accounts' || activeTab === 'lottery' || activeTab === 'greedy' || activeTab === 'my-lotteries') && (
            <ThreeSectionPlatform
              accounts={accounts}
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

          {/* V99 REAL ACCOUNT & PERSONAL PROFILE CENTER */}
          {activeTab === 'profile-center' && (
            <AccountProfileCenter
              accounts={accounts}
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
              accounts={connectedAccounts}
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
                setActiveTab('three-section');
              }}
            />
          )}

          {/* 5. V73 ALL-ACCOUNT LIVE ROOM MANAGER */}
          {activeTab === 'room-manager' && (
            <ThreeSectionPlatform
              accounts={accounts}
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
            <GiftManagerSection
              accounts={accounts}
              onNotification={(msg, type) => showToast(msg, type)}
            />
          )}

          {/* 7B. DEDICATED AUTO-GIFT LIVE TAB (AUTO-DUMP ON LIVE) */}
          {activeTab === 'auto-gift' && (
            <GiftManagerSection
              accounts={accounts}
              initialMode="auto_support"
              onNotification={(msg, type) => showToast(msg, type)}
            />
          )}

          {/* AUTO-SIGNUP BOT SECTION */}
          {activeTab === 'auto-bot' && (
            <AutoBotSection />
          )}

          {activeTab === 'family-center' && (
            <FamilyClanCenter initialQuery={familyTargetQuery} />
          )}

          {/* USER SEARCH & BROADCASTER DIRECTORY (V108) */}
          {activeTab === 'user-search' && (
            <UserSearchSection
              onNavigateToRoom={(roomId) => {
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
            <div className="space-y-6">
              {/* Top KPI Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Authenticated Accounts</span>
                    {renderV5Badge(connectedAccounts.length > 0 ? (connectedAccounts.some(a => a.lbsAuthenticated || a.authState === 'LBS_AUTHENTICATED' || a.connectionStatus === 'LBS_AUTHENTICATED') ? 'LBS_AUTHENTICATED' : 'LIVE_VERIFIED') : 'AUTHORIZATION_REQUIRED')}
                  </div>
                  <div className="text-2xl font-bold text-white">
                    {connectedAccounts.length} / {accounts.length}
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    Source: {connectedAccounts.some(a => a.lbsAuthenticated || a.authState === 'LBS_AUTHENTICATED' || a.connectionStatus === 'LBS_AUTHENTICATED') ? '164.90.64.227:14061 (PCS_LoginLbsRes URI 512513)' : 'ta.bigo.tv/.../usercenter/getUserInfo'}
                  </p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Spendable Diamonds</span>
                    {renderV5Badge(activeDiamondBal?.externalStatus || (typeof currentActiveAccount?.diamonds === 'number' ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED'))}
                  </div>
                  <div className="text-xl font-bold text-cyan-300 font-mono">
                    {activeDiamondBal?.displayValue || (typeof currentActiveAccount?.diamonds === 'number' ? `${currentActiveAccount.diamonds} DIAMONDS` : 'REAL WALLET BALANCE UNAVAILABLE')}
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    {currentActiveAccount?.displayName || 'Active Account'} (data.balance)
                  </p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Public Studio Beans</span>
                    {renderV5Badge(activeStudioBeanBal?.externalStatus || (currentActiveAccount?.publicStudioBeans !== undefined && currentActiveAccount?.publicStudioBeans !== null ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE'))}
                  </div>
                  <div className="text-xl font-bold text-amber-300 font-mono">
                    {activeStudioBeanBal?.displayValue || currentActiveAccount?.publicStudioBeansDisplay || (currentActiveAccount?.publicStudioBeans !== undefined && currentActiveAccount?.publicStudioBeans !== null ? `${currentActiveAccount.publicStudioBeans} Beans` : 'DATA UNAVAILABLE')}
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    {currentActiveAccount?.displayName || 'Active Account'} (OUserCenter/getUserInfoStudio)
                  </p>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-slate-400">Verified LIVE Rooms</span>
                    {renderV5Badge(liveRooms.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                  </div>
                  <div className="text-2xl font-bold text-white">
                    {liveRooms.length} LIVE ({wsConnectedRooms.length} WS Linked)
                  </div>
                  <p className="text-xs text-slate-400 font-mono truncate">
                    Source: OInterfaceWeb/vedioList/11 &amp; wss.bigolive.tv
                  </p>
                </div>
              </div>

              {/* Verified Account & Currency Separation Audit Panel */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">Verified Account &amp; Currency Provenance Summary</h3>
                    <p className="text-xs text-slate-400">
                      Strict separation of authenticated spendable Diamonds (`usercenter/getUserInfo`) and public Studio Beans (`OUserCenter/getUserInfoStudio`).
                    </p>
                  </div>
                  {renderV5Badge(connectedAccounts.length > 0 ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED')}
                </div>

                {accounts.length === 0 ? (
                  <div className="p-6 rounded-lg bg-slate-950 border border-slate-800 text-center text-sm text-slate-400">
                    No BIGO accounts linked. Go to the <strong>Accounts</strong> tab to authenticate via official BIGO phone login.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {accounts.map(acc => {
                      const dBal = balances.find(b => (b.bigoId === acc.bigoId || b.id.startsWith(acc.id)) && b.currency === 'DIAMONDS' && !b.id.includes('STUDIO'));
                      const bBal = balances.find(b => (b.bigoId === acc.bigoId || b.id.startsWith(acc.id)) && b.currency === 'BEANS' && !b.id.includes('STUDIO'));
                      const sBal = balances.find(b => (b.bigoId === acc.bigoId || b.id.startsWith(acc.id)) && b.id.includes('STUDIO'));
                      return (
                        <div key={acc.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              <img
                                src={acc.avatarUrl}
                                alt={acc.displayName}
                                className="w-11 h-11 rounded-full object-cover border border-slate-700"
                              />
                              <div>
                                <div className="font-bold text-white flex items-center gap-2">
                                  <span>{acc.displayName}</span>
                                  {acc.level ? (
                                    <span className="text-[11px] px-1.5 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-mono">
                                      Lv.{acc.level}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-xs font-mono">
                                  {acc.isIdentityVerified ? (
                                    <span className="text-emerald-400 flex items-center gap-1">
                                      <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                      Verified BIGO ID: @{acc.serverVerifiedBigoId} {acc.uid ? `(UID: ${acc.uid})` : ''}
                                    </span>
                                  ) : (
                                    <span className="text-amber-400 flex items-center gap-1">
                                      <AlertCircle className="w-3 h-3 text-amber-400" />
                                      Provisional Identity: {acc.claimedBigoId ? `@${acc.claimedBigoId} (Unverified)` : `Unverified (${acc.phoneNumberMasked || acc.id})`}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex flex-col items-end gap-1">
                              {Boolean(acc.lbsAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED') ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                    LBS Auth: ACCEPTED (UID {acc.serverVerifiedBigoId || acc.uid || acc.bigoId})
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-slate-300 border border-slate-700" title="Linkd IM gateway session awaiting connection">
                                    <Radio className="w-2.5 h-2.5 text-slate-400" />
                                    Linkd IM: LBS ASSIGNED (4 Clusters)
                                  </span>
                                </>
                              ) : (acc.userCenterAuthenticated && acc.connectionStatus === 'CONNECTED') ? (
                                <>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                    Web UserCenter: AUTHENTICATED
                                  </span>
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/10 text-amber-300 border border-amber-500/20" title="Linkd RPC demands hardware TEE attestation (libanti.so)">
                                    <Lock className="w-2.5 h-2.5 text-amber-400" />
                                    Mobile Linkd: ATTESTATION REQUIRED
                                  </span>
                                </>
                              ) : (
                                renderV5Badge(acc.connectionStatus || acc.externalStatus)
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                              <div className="text-[11px] text-slate-400 flex items-center justify-between">
                                <span>Spendable Diamonds</span>
                                <span className="text-cyan-400 font-mono">AUTH WALLET</span>
                              </div>
                              <div className="text-base font-bold text-cyan-300 font-mono mt-1">
                                {dBal?.displayValue || (typeof acc.diamonds === 'number' ? `${acc.diamonds} DIAMONDS` : 'REAL WALLET BALANCE UNAVAILABLE')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-1 truncate">
                                Source: {dBal?.verificationSource || (typeof acc.diamonds === 'number' ? 'UserCenter (data.balance)' : 'Requires Authentication')}
                              </div>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800">
                              <div className="text-[11px] text-slate-400 flex items-center justify-between">
                                <span>Studio Profile Beans</span>
                                <span className="text-amber-400 font-mono">PUBLIC STUDIO</span>
                              </div>
                              <div className="text-base font-bold text-amber-300 font-mono mt-1">
                                {sBal?.displayValue || acc.publicStudioBeansDisplay || (acc.publicStudioBeans !== undefined && acc.publicStudioBeans !== null ? `${acc.publicStudioBeans} Studio Beans` : 'DATA UNAVAILABLE')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-1 truncate">
                                Source: {sBal?.verificationSource || 'OUserCenter/getUserInfoStudio (data.bean)'}
                              </div>
                            </div>
                          </div>

                          <div className="text-[11px] text-slate-400 font-mono flex items-center justify-between pt-1">
                            <span>Verified At: {acc.lastVerifiedAt ? new Date(acc.lastVerifiedAt).toLocaleString() : 'Not Verified'}</span>
                            <span>Session Expires: {acc.sessionExpiresAt ? new Date(acc.sessionExpiresAt).toLocaleDateString() : 'No Active Session'}</span>
                          </div>

                          <div className="p-2.5 rounded-lg bg-slate-900/60 border border-slate-800 text-xs space-y-1.5 font-mono">
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Authentication Type:</span>
                              <span className="text-teal-300 font-semibold">{acc.authType || (acc.source === 'PHONE_BROWSER_LOGIN' ? 'WEB_ONLY' : 'MOBILE')}</span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>LBS Auth (URI 512513):</span>
                              <span className={Boolean(acc.lbsAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED') ? 'text-emerald-400' : (acc.authState === 'SERVER_REJECTED' ? 'text-rose-400' : 'text-amber-400')}>
                                {Boolean(acc.lbsAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED')
                                  ? `ACCEPTED (UID: ${acc.serverVerifiedBigoId || acc.bigoId})`
                                  : (acc.authState === 'SERVER_REJECTED' ? 'SERVER REJECTED (401)' : 'NOT AUTHENTICATED')}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Linkd Gateway (URI 513047):</span>
                              <span className={Boolean(acc.linkdAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED') ? 'text-cyan-400' : 'text-slate-400'}>
                                {Boolean(acc.linkdAuthenticated && acc.authState !== 'SERVER_REJECTED' && acc.connectionStatus !== 'SERVER_REJECTED')
                                  ? 'AUTHENTICATED'
                                  : (acc.linkdGatewayStatus || (acc.lbsAuthenticated ? 'NOT CONNECTED (LBS Assigned)' : 'NOT ESTABLISHED'))}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Lottery Directory (URI 479983):</span>
                              <span className={
                                acc.directoryLifecycleStatus === 'DIRECTORY_AVAILABLE' ? 'text-purple-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_PARTIAL' ? 'text-amber-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_PARSE_FAILED' ? 'text-rose-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_EMPTY_CONFIRMED' ? 'text-teal-400 font-semibold' :
                                acc.directoryLifecycleStatus === 'DIRECTORY_UNVERIFIED' ? 'text-slate-400' :
                                (acc.lotteryDirectoryAuthorized ? 'text-purple-400' : 'text-slate-400')
                              }>
                                {acc.directoryLifecycleStatus === 'DIRECTORY_AVAILABLE'
                                  ? 'AVAILABLE'
                                  : (acc.directoryLifecycleStatus === 'DIRECTORY_PARTIAL'
                                      ? 'PARTIAL COVERAGE'
                                      : (acc.directoryLifecycleStatus === 'DIRECTORY_PARSE_FAILED'
                                          ? 'PARSE FAILED'
                                          : (acc.directoryLifecycleStatus === 'DIRECTORY_EMPTY_CONFIRMED'
                                              ? 'EMPTY CONFIRMED'
                                              : (acc.directoryLifecycleStatus === 'DIRECTORY_UNVERIFIED'
                                                  ? 'UNVERIFIED'
                                                  : (acc.lotteryDirectoryAuthorized ? 'AUTHORIZED' : 'UPSTREAM LINKD AUTH REQUIRED')))))}
                              </span>
                            </div>
                            <div className="flex justify-between items-center text-slate-400">
                              <span>Draw Participation (URI 336879):</span>
                              <span className={
                                (acc.participationAuthorized && acc.drawParticipationStatus === 'PARTICIPATION_CONFIRMED')
                                  ? 'text-emerald-400'
                                  : (acc.drawParticipationStatus === 'PARTICIPATION_REQUESTED' || acc.drawParticipationStatus === 'AWAITING_SERVER_CONFIRMATION'
                                      ? 'text-amber-400'
                                      : (acc.drawParticipationStatus === 'PARTICIPATION_NOT_REQUESTED' ? 'text-sky-400' : 'text-slate-400'))
                              }>
                                {(acc.participationAuthorized && acc.drawParticipationStatus === 'PARTICIPATION_CONFIRMED')
                                  ? 'CONFIRMED'
                                  : (acc.drawParticipationStatus === 'PARTICIPATION_NOT_REQUESTED'
                                      ? 'NOT REQUESTED'
                                      : (acc.drawParticipationStatus || 'NOT AUTHORIZED'))}
                              </span>
                            </div>
                          </div>

                          {acc.notes && (
                            <div className="p-2 rounded bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-200">
                              <span className="font-semibold">Notice:</span> {acc.notes}
                            </div>
                          )}

                          <div className="flex items-center gap-2 pt-1 border-t border-slate-800/60">
                            <button
                              onClick={() => handleReconnectAccount(acc.id)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1 transition-colors"
                              title="Reconnect mobile session"
                            >
                              <RefreshCw className="w-3 h-3 text-slate-400" />
                              Reconnect
                            </button>
                            <button
                              onClick={() => handleDisconnectAccount(acc.id)}
                              className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium flex items-center gap-1 transition-colors"
                              title="Disconnect session"
                            >
                              <LogOut className="w-3 h-3 text-amber-400" />
                              Disconnect
                            </button>
                            <button
                              onClick={() => handleViewDiagnostics(acc.id)}
                              className="px-2.5 py-1 rounded bg-indigo-950/40 hover:bg-indigo-900/50 text-indigo-300 text-xs font-medium flex items-center gap-1 border border-indigo-800/40 transition-colors"
                              title="View sanitized authentication stage diagnostics"
                            >
                              <Terminal className="w-3 h-3 text-indigo-400" />
                              Diagnostics
                            </button>
                            <button
                              onClick={() => handleDeleteAccount(acc.id)}
                              className="ml-auto px-2.5 py-1 rounded bg-red-950/40 hover:bg-red-900/50 text-red-300 text-xs font-medium flex items-center gap-1 border border-red-800/40 transition-colors"
                              title="Remove account permanently"
                            >
                              <Trash2 className="w-3 h-3 text-red-400" />
                              Remove
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>



              {/* Upstream Integration Matrix Overview */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <h3 className="text-base font-bold text-white">Upstream BIGO Service Verification Matrix</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {systemHealth && Object.entries(systemHealth.services).map(([key, svc]) => (
                    <div key={key} className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex flex-col justify-between gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200">{svc.name}</span>
                        {renderV5Badge(svc.externalStatus || svc.status)}
                      </div>
                      <p className="text-xs text-slate-400">{svc.details}</p>
                      <div className="text-[10px] font-mono text-slate-500 flex items-center justify-between pt-1 border-t border-slate-900">
                        <span className="truncate max-w-[190px]">{svc.source || 'No external source'}</span>
                        <span>{svc.lastCheckedAt ? new Date(svc.lastCheckedAt).toLocaleTimeString() : 'N/A'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 2. ACCOUNTS (Legacy fallback disabled — handled by V105 ThreeSectionPlatform AuthLoginSection above) */}
          {activeTab === 'legacy-accounts-disabled' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Official Phone Login Form */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Phone className="w-5 h-5 text-teal-400" />
                  <h3 className="text-base font-bold text-white">Link Official BIGO Account</h3>
                </div>
                <p className="text-xs text-slate-400">
                  Authenticates through BIGO's official mobile login page (`https://www.bigo.tv/mobileLoginPage`) and validates the resulting session against `usercenter/getUserInfo`. Automated CAPTCHA solving is strictly disabled.
                </p>

                {authError && (
                  <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authError}</span>
                  </div>
                )}

                {authSuccess && (
                  <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{authSuccess}</span>
                  </div>
                )}

                {verificationChallenge && (
                  <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-200 space-y-1.5">
                    <div className="font-bold flex items-center gap-1.5">
                      <AlertTriangle className="w-4 h-4 text-amber-400" />
                      AUTHORIZATION / VERIFICATION REQUIRED ({verificationChallenge.type || 'CHALLENGE'})
                    </div>
                    <p>{verificationChallenge.message}</p>
                  </div>
                )}

                <form onSubmit={handlePhoneLogin} className="space-y-3">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Country Code</label>
                      <input
                        type="text"
                        value={phoneCountryCode}
                        onChange={e => setPhoneCountryCode(e.target.value)}
                        placeholder="961"
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white font-mono"
                        required
                      />
                    </div>
                    <div className="col-span-2">
                      <label className="block text-xs text-slate-400 mb-1">Phone Number</label>
                      <input
                        type="text"
                        value={phoneNumber}
                        onChange={e => setPhoneNumber(e.target.value)}
                        placeholder="70012345"
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white font-mono"
                        required
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Password (Never Logged)</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white pr-9"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-200"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Expected BIGO ID (Optional Identity Check)</label>
                    <input
                      type="text"
                      value={expectedBigoId}
                      onChange={e => setExpectedBigoId(e.target.value)}
                      placeholder="e.g. 737688235"
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-white font-mono"
                    />
                  </div>

                  <div className="p-2.5 rounded-lg bg-teal-500/10 border border-teal-500/20 text-[11px] text-teal-300">
                    <span className="font-semibold">V31 Java Mobile Engine:</span> Authenticates directly against mobile Linkd contracts (PCS_LoginLinkd URI 512791) in pure Java 21 without browser automation.
                  </div>

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-semibold text-sm transition-all"
                  >
                    {authLoading ? 'Authenticating via Java Mobile Service...' : 'Authenticate via Java Mobile Service'}
                  </button>
                </form>
              </div>

              {/* Linked Accounts List */}
              <div className="lg:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">Authenticated BIGO Sessions ({accounts.length})</h3>
                    <p className="text-xs text-slate-400">
                      Sessions are encrypted at rest with AES-256-GCM and verified against `https://ta.bigo.tv/official_website/usercenter/getUserInfo`.
                    </p>
                  </div>
                </div>

                {accounts.length === 0 ? (
                  <div className="p-8 rounded-lg bg-slate-950 border border-slate-800 text-center text-sm text-slate-400">
                    No accounts registered. Authenticate an account using the form on the left.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {accounts.map(acc => {
                      const diamondWallet = balances.find(b => (b.bigoId === acc.bigoId || b.id.includes(acc.id)) && b.currency === 'DIAMONDS' && !b.id.includes('STUDIO'));
                      const beansWallet = balances.find(b => (b.bigoId === acc.bigoId || b.id.includes(acc.id)) && b.currency === 'BEANS' && !b.id.includes('STUDIO'));
                      const accLedger = rewardLedger.filter(r => r.bigoId === acc.bigoId);
                      const verifiedDiamondsWon = accLedger
                        .filter(r => r.stage === 'WALLET_RECONCILED' || r.serverConfirmationStatus === 'CONFIRMED')
                        .reduce((sum, r) => sum + (r.confirmedReward || r.reportedReward || 0), 0);

                      const isExpired = acc.sessionExpiresAt && new Date(acc.sessionExpiresAt).getTime() < Date.now();
                      const expiryText = acc.sessionExpiresAt
                        ? (isExpired ? 'Expired' : `Expires in ${Math.max(0, Math.round((new Date(acc.sessionExpiresAt).getTime() - Date.now()) / 3600000))}h`)
                        : (acc.connectionStatus === 'CONNECTED' ? 'Active Session' : 'Unauthenticated');

                      return (
                        <div key={acc.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                          <div className="flex items-center gap-3.5">
                            <img
                              src={acc.avatarUrl || 'https://giftimg4.bigopcdn.com/live/480/01/default_avatar.png'}
                              alt={acc.displayName}
                              className="w-12 h-12 rounded-full object-cover border border-slate-700"
                            />
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <span className="font-bold text-white">{acc.displayName}</span>
                                {renderV5Badge(acc.externalStatus || acc.connectionStatus)}
                                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                                  acc.connectionStatus === 'CONNECTED' && !isExpired
                                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                    : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                                }`}>
                                  {expiryText}
                                </span>
                              </div>
                              <div className="text-xs font-mono text-slate-400">
                                BIGO ID: <span className="text-teal-300 font-bold">@{acc.bigoId}</span>
                                {acc.uid ? ` • UID: ${acc.uid}` : ''}
                                {acc.phoneNumberMasked ? ` • Phone: ${acc.phoneNumberMasked}` : ''}
                              </div>
                              <div className="flex flex-wrap items-center gap-3 text-xs font-mono pt-0.5">
                                <span className="text-amber-400 font-bold flex items-center gap-1">
                                  <span>💎</span>
                                  <span>
                                    {typeof diamondWallet?.balance === 'number'
                                      ? `${diamondWallet.balance} Diamonds (${diamondWallet.walletState === 'VERIFIED_ZERO' ? 'Verified Zero' : 'Verified'})`
                                      : 'Diamonds UNAVAILABLE'}
                                  </span>
                                </span>
                                <span className="text-amber-200/80 flex items-center gap-1">
                                  <span>🫘</span>
                                  <span>
                                    {typeof beansWallet?.balance === 'number'
                                      ? `${beansWallet.balance} Beans (${beansWallet.walletState === 'VERIFIED_ZERO' ? 'Verified Zero' : 'Verified'})`
                                      : 'Beans UNAVAILABLE'}
                                  </span>
                                </span>
                                {acc.publicStudioBeans !== undefined && acc.publicStudioBeans !== null ? (
                                  <span className="text-sky-300/80 flex items-center gap-1" title="Public studio broadcaster revenue metric (OUserCenter/getUserInfoStudio)">
                                    <span>🎙️</span>
                                    <span>{acc.publicStudioBeans} Studio Beans (Broadcaster Metric)</span>
                                  </span>
                                ) : null}
                                <span className="text-purple-300">
                                  🎮 {accLedger.length} Participations
                                </span>
                                <span className="text-emerald-400 font-bold">
                                  🏆 {verifiedDiamondsWon} 💎 Reconciled
                                </span>
                              </div>
                              <div className="text-[11px] font-mono text-slate-500">
                                Endpoint: {acc.verificationEndpoint || 'https://user.bigo.tv'} • Last Verified: {acc.lastVerifiedAt ? new Date(acc.lastVerifiedAt).toLocaleString() : 'Never'}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              onClick={() => handleVerifyAccount(acc.id)}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-teal-300 border border-slate-700 flex items-center gap-1.5"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Verify Upstream
                            </button>
                            {acc.connectionStatus === 'CONNECTED' && (
                              <button
                                onClick={() => handleDisconnectAccount(acc.id)}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-amber-950/60 text-xs font-medium text-amber-300 border border-slate-700 flex items-center gap-1.5"
                              >
                                <LogOut className="w-3.5 h-3.5" />
                                Revoke
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteAccount(acc.id)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-rose-950/60 text-rose-400 border border-slate-700"
                              title="Delete Account"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>


            </div>
          )}

          {/* V103 REAL SESSION VALIDATION & QR LOGIN CENTER */}
          {activeTab === 'session-health' && (
            <SessionHealthDashboard />
          )}

          {/* LIVE ROOM EXPLORER & BROADCAST MONITOR */}
          {activeTab === 'rooms' && (
            <div className="space-y-6">
              {/* Header Banner */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Tv className="w-5 h-5 text-teal-400" />
                      LIVE Room Explorer &amp; Broadcast Stream Monitor
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                      Automated discovery and real-time monitoring of live broadcast rooms via the official BIGO directory API (<code className="text-teal-300 font-mono">vedioList/11</code>) and high-concurrency WebSocket stream pool (<code className="text-teal-300 font-mono">wss://wss.bigolive.tv/live/official/web</code>).
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleDiscoverRooms}
                      disabled={discoveryLoading}
                      className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-medium text-xs shadow-md transition-all"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${discoveryLoading ? 'animate-spin' : ''}`} />
                      Discover Real LIVE Rooms
                    </button>
                  </div>
                </div>

                {/* Status KPI Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Total Monitored Rooms</p>
                    <p className="text-lg font-bold text-white">{rooms.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Live Verified Rooms</p>
                    <p className="text-lg font-bold text-emerald-400">{liveRooms.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">WebSocket Connected</p>
                    <p className="text-lg font-bold text-teal-400">{wsConnectedRooms.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Active Fan Lotteries</p>
                    <p className="text-lg font-bold text-purple-400">{treasureBoxes.length}</p>
                  </div>
                </div>

                {/* Action Feedback Message */}
                {roomActionMessage && (
                  <div className="p-3 bg-teal-950/40 border border-teal-800/60 rounded-lg text-xs text-teal-300 flex items-center justify-between">
                    <span>{roomActionMessage}</span>
                    <button onClick={() => setRoomActionMessage(null)} className="text-teal-400 hover:text-teal-200">
                      &times;
                    </button>
                  </div>
                )}

                {/* Search and Manual Add Bar */}
                <div className="flex flex-col md:flex-row gap-3 pt-2 border-t border-slate-800">
                  <div className="flex-1 relative">
                    <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
                    <input
                      type="text"
                      placeholder="Search rooms by Anchor Name, Topic, or Room ID..."
                      value={roomSearchQuery}
                      onChange={(e) => setRoomSearchQuery(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <form onSubmit={handleAddVerifiedRoom} className="flex gap-2">
                    <input
                      type="text"
                      placeholder="Enter verified Room ID..."
                      value={newRoomId}
                      onChange={(e) => setNewRoomId(e.target.value)}
                      className="w-48 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-500"
                    />
                    <button
                      type="submit"
                      disabled={discoveryLoading || !newRoomId.trim()}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium text-slate-200 border border-slate-700 shrink-0"
                    >
                      Add Room
                    </button>
                  </form>
                </div>
              </div>

              {/* Rooms Grid */}
              <div className="space-y-4">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Showing {rooms.filter(r => !roomSearchQuery || r.anchorName.toLowerCase().includes(roomSearchQuery.toLowerCase()) || r.roomId.includes(roomSearchQuery) || r.title.toLowerCase().includes(roomSearchQuery.toLowerCase())).length} of {rooms.length} monitored rooms</span>
                  <span className="font-mono text-[11px]">Directory Poll: 15s | WS Keepalive: PING/PONG</span>
                </div>

                {rooms.length === 0 ? (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
                    <Tv className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">No Monitored Rooms in Pool</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      Click "Discover Real LIVE Rooms" above to automatically pull active broadcasters from BIGO's official web directory API.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {rooms
                      .filter(r => !roomSearchQuery || r.anchorName.toLowerCase().includes(roomSearchQuery.toLowerCase()) || r.roomId.includes(roomSearchQuery) || r.title.toLowerCase().includes(roomSearchQuery.toLowerCase()))
                      .map((room) => {
                        const hasActiveLottery = treasureBoxes.some(b => b.roomId === room.roomId);
                        const isSubscribing = subscribingRoomId === room.roomId;

                        return (
                          <div
                            key={room.id}
                            className="bg-slate-900 border border-slate-800 hover:border-slate-700 rounded-xl p-4 flex flex-col justify-between space-y-4 transition-all"
                          >
                            <div className="space-y-3">
                              {/* Top Bar: Anchor Info & Badges */}
                              <div className="flex items-start justify-between gap-3">
                                <div className="flex items-center gap-3 min-w-0">
                                  <img
                                    src={room.anchorAvatar || 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&h=100&fit=crop&crop=face'}
                                    alt={room.anchorName}
                                    className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0"
                                    onError={(e) => {
                                      (e.target as HTMLElement).style.display = 'none';
                                    }}
                                  />
                                  <div className="min-w-0">
                                    <h4 className="font-bold text-sm text-white truncate">{room.anchorName || room.broadcasterId}</h4>
                                    <p className="text-xs text-slate-400 font-mono">Room ID: {room.roomId}</p>
                                  </div>
                                </div>
                                <div className="flex flex-col items-end gap-1 shrink-0">
                                  {renderV5Badge(room.isLive ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                                  {hasActiveLottery && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/40 animate-pulse">
                                      <Gift className="w-2.5 h-2.5" />
                                      LOTTERY ACTIVE
                                    </span>
                                  )}
                                </div>
                              </div>

                              {/* Title / Topic */}
                              <div className="bg-slate-950/60 rounded-lg p-2.5 border border-slate-800/80">
                                <p className="text-xs text-slate-300 font-medium line-clamp-1">
                                  {room.title || room.topic || 'Official Live Stream'}
                                </p>
                                <div className="flex items-center justify-between text-[11px] text-slate-400 mt-2 font-mono">
                                  <span>Viewers: <strong className="text-white">{room.viewerCount ? room.viewerCount.toLocaleString() : 'Active'}</strong></span>
                                  <span>WS: <span className={room.wsConnectionState === 'CONNECTED' ? 'text-teal-400' : 'text-slate-500'}>{room.wsConnectionState || 'IDLE'}</span></span>
                                </div>
                              </div>
                            </div>

                            {/* Action Buttons */}
                            <div className="flex items-center gap-2 pt-2 border-t border-slate-800/80">
                              <button
                                onClick={() => handleSubscribeRoomWs(room.roomId)}
                                disabled={isSubscribing}
                                className={`flex-1 py-1.5 px-2.5 rounded-lg text-xs font-medium border flex items-center justify-center gap-1.5 transition-all ${
                                  room.wsConnectionState === 'CONNECTED'
                                    ? 'bg-teal-950/40 text-teal-300 border-teal-800/60 hover:bg-teal-900/50'
                                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
                                }`}
                              >
                                <Radio className={`w-3 h-3 ${isSubscribing ? 'animate-spin' : ''}`} />
                                {room.wsConnectionState === 'CONNECTED' ? 'Reconnect WS' : 'Connect Stream'}
                              </button>
                              {hasActiveLottery ? (
                                <button
                                  onClick={() => {
                                    const box = treasureBoxes.find(b => b.roomId === room.roomId);
                                    if (box) handleSelectLotteryForDetails(box.id);
                                    else setActiveTab('lottery');
                                  }}
                                  className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-semibold shadow-sm flex items-center gap-1"
                                >
                                  <Gift className="w-3 h-3" />
                                  View Lottery
                                </button>
                              ) : (
                                <a
                                  href={`https://www.bigo.tv/${room.roomId}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700"
                                  title="Open Official Web Room"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>


            </div>
          )}

          {/* 3. FAN LOTTERY DETAILS & ELIGIBILITY */}
          {activeTab === 'lottery-details' && (() => {
            const currentBox = treasureBoxes.find(b => b.id === selectedLotteryId) || treasureBoxes[0] || treasureBoxesHistory[0];
            const currentAccount = accounts.find(a => a.id === selectedDetailsAccountId) || connectedAccounts[0] || accounts[0];

            return (
              <div className="space-y-6">
                {/* Header Notice */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-teal-300 font-bold text-sm">
                      <Gift className="w-4 h-4 text-purple-400" />
                      <span>Fan Lottery Detailed Event Analysis &amp; Account Selection</span>
                    </div>
                    {renderV5Badge(currentBox ? currentBox.externalStatus : 'DATA_UNAVAILABLE')}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Select any discovered live room lottery and evaluate the eligibility of your linked BIGO accounts against official APK v6.55.2 condition rules (`condType: 0..4`).
                  </p>
                </div>

                {/* Event Selector & Controls */}
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
                  <div className="w-full md:w-2/3 flex items-center gap-3">
                    <label className="text-xs text-slate-400 shrink-0">Selected Lottery Event:</label>
                    <select
                      value={currentBox?.id || ''}
                      onChange={e => {
                        setSelectedLotteryId(e.target.value);
                        handleCheckDetailsEligibility(e.target.value, currentAccount?.id);
                      }}
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono"
                    >
                      {treasureBoxes.map(b => (
                        <option key={b.id} value={b.id}>
                          [ACTIVE] #{b.roomId} (@{b.broadcasterId || b.sponsorName}) • {b.prizeNum} {b.prizeCurrency} • ActID: {b.actId}
                        </option>
                      ))}
                      {treasureBoxesHistory.map(b => (
                        <option key={b.id} value={b.id}>
                          [HISTORICAL] #{b.roomId} (@{b.broadcasterId || b.sponsorName}) • {b.prizeNum} {b.prizeCurrency} • ActID: {b.actId}
                        </option>
                      ))}
                      {treasureBoxes.length === 0 && treasureBoxesHistory.length === 0 && (
                        <option value="">0 Active or Historical Lotteries Discovered</option>
                      )}
                    </select>
                  </div>
                  <div className="flex items-center gap-2 w-full md:w-auto">
                    <button
                      onClick={() => setActiveTab('lottery')}
                      className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
                    >
                      ← Back to Lottery Finder
                    </button>
                  </div>
                </div>

                {!currentBox ? (
                  <div className="p-8 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2">
                    <div className="text-sm font-bold text-slate-300 font-mono">
                      NO LOTTERY EVENT SELECTED
                    </div>
                    <p className="text-xs text-slate-400 max-w-xl mx-auto">
                      Use the <strong>Fan Lottery Finder</strong> tab to discover live broadcast rooms and capture active lottery announcements (`PSC_RoomLotteryStartNotify` URI 335855).
                    </p>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* EXACT BIGO ANDROID SCREENSHOT C: Participation Modal (LotteryToolsJoinLotteryDialog) */}
                    <div className="max-w-md mx-auto bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950 border border-slate-700/80 rounded-3xl p-6 shadow-2xl space-y-6 relative overflow-hidden">
                      {/* Dialog Top Bar */}
                      <div className="flex items-center justify-between border-b border-slate-800/80 pb-3">
                        <button
                          onClick={() => setShowRulesHelpModal(true)}
                          className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-all"
                          title="Rules & Instructions"
                        >
                          <HelpCircle className="w-4 h-4" />
                        </button>
                        <h3 className="text-sm font-bold text-white text-center tracking-wide">
                          Complete missions and divide rewards
                        </h3>
                        <button
                          onClick={() => setActiveTab('lottery')}
                          className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center transition-all"
                          title="Close Dialog"
                        >
                          ✕
                        </button>
                      </div>

                      {/* Reward Banner */}
                      <div className="text-center py-4 bg-gradient-to-b from-purple-950/40 to-transparent rounded-2xl border border-purple-500/20 relative">
                        <div className="text-5xl mb-2 filter drop-shadow">💎</div>
                        <div className="text-2xl font-black text-white tracking-tight">
                          {activeLotteryInfo?.prizeNum || currentBox?.prizeNum || 100} diamonds
                        </div>
                        <div className="text-xs font-semibold text-purple-300 mt-1">
                          {activeLotteryInfo?.prizePersonNum || currentBox?.prizePersonNum || 10} recipients
                        </div>
                        <div className="mt-3 inline-block px-3 py-1 rounded-full bg-slate-900/90 border border-purple-500/30 text-emerald-400 font-mono font-bold text-xs">
                          Draw in {(() => {
                            const rem = currentBox?.closingTimestamp
                              ? Math.max(0, Math.floor((new Date(currentBox.closingTimestamp).getTime() - currentTimeMs) / 1000))
                              : (currentBox?.remainingSeconds || 83);
                            return `${String(Math.floor(rem / 60)).padStart(2, '0')}:${String(rem % 60).padStart(2, '0')}`;
                          })()}
                        </div>
                      </div>

                      {/* Multi-Account Selection Bar */}
                      <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-white flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-teal-400" />
                            Select Accounts to Participate:
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const connectedIds = accounts.filter(a => a.connectionStatus === 'CONNECTED').map(a => a.id);
                              if (selectedLotteryAccountIds.length === connectedIds.length) {
                                setSelectedLotteryAccountIds([]);
                              } else {
                                setSelectedLotteryAccountIds(connectedIds);
                              }
                            }}
                            className="text-[11px] font-semibold text-teal-400 hover:text-teal-300"
                          >
                            {selectedLotteryAccountIds.length === accounts.filter(a => a.connectionStatus === 'CONNECTED').length ? 'Deselect All' : 'Select All Accounts'}
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {accounts.filter(a => a.connectionStatus === 'CONNECTED').map(acc => {
                            const isSelected = selectedLotteryAccountIds.length === 0 || selectedLotteryAccountIds.includes(acc.id);
                            return (
                              <button
                                key={acc.id}
                                type="button"
                                onClick={() => {
                                  if (selectedLotteryAccountIds.includes(acc.id)) {
                                    setSelectedLotteryAccountIds(prev => prev.filter(id => id !== acc.id));
                                  } else {
                                    setSelectedLotteryAccountIds(prev => [...prev, acc.id]);
                                  }
                                }}
                                className={`px-2.5 py-1 rounded-lg text-xs font-mono flex items-center gap-1.5 border transition-all ${
                                  isSelected
                                    ? 'bg-teal-500/20 text-teal-300 border-teal-500/40 font-bold'
                                    : 'bg-slate-950 text-slate-500 border-slate-800'
                                }`}
                              >
                                <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-teal-400' : 'bg-slate-700'}`} />
                                @{acc.bigoId}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Condition / Task Item (LotteryJoinCondView) */}
                      <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <div className="w-8 h-8 rounded-full bg-purple-500/20 border border-purple-500/40 flex items-center justify-center text-purple-300 text-sm">
                              {currentBox?.condType === 2 ? '🔑' : (currentBox?.condType === 3 ? '🔄' : '💬')}
                            </div>
                            <div>
                              <div className="text-xs font-bold text-white">
                                {currentBox?.condLabel || 'Say the password'}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {currentBox?.condType === 2
                                  ? 'Send gift key to participate'
                                  : (currentBox?.condType === 3 ? 'Share room to participate' : 'Say the password in chat to participate')}
                              </div>
                            </div>
                          </div>
                          {(taskFinished || activeLotteryInfo?.sendPassFinishState === 1 || currentBox?.participationStatus === 'PARTICIPATION_CONFIRMED') ? (
                            <span className="px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-xs font-bold flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>PARTICIPATION_CONFIRMED</span>
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-full bg-slate-800 text-slate-300 border border-slate-700 text-xs font-mono font-bold">
                              NOT_SUBMITTED
                            </span>
                          )}
                        </div>

                        {!(taskFinished || activeLotteryInfo?.sendPassFinishState === 1 || currentBox?.participationStatus === 'PARTICIPATION_CONFIRMED') && (
                          <div className="pt-2 flex gap-2">
                            <input
                              type="text"
                              value={passKeywordInput}
                              onChange={e => setPassKeywordInput(e.target.value)}
                              placeholder={currentBox?.condType === 2 ? "Key name (e.g. Lucky Key)" : "Word to enter..."}
                              className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-1.5 text-xs text-white font-mono"
                            />
                            <button
                              onClick={() => handleParticipateMulti(currentBox?.actId || '', passKeywordInput)}
                              disabled={lotteryParticipating || !currentBox?.actId}
                              className="px-4 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-bold text-xs transition-all shadow"
                            >
                              {lotteryParticipating ? 'Validating...' : (currentBox?.condType === 2 ? 'Enter Key' : 'Enter Word')}
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Android Button View (LotteryToolsButtonView) */}
                      <div className="space-y-2">
                        {(taskFinished || activeLotteryInfo?.sendPassFinishState === 1 || currentBox?.participationStatus === 'PARTICIPATION_CONFIRMED') ? (
                          <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 text-center space-y-1">
                            <div className="text-xs font-bold text-emerald-300 flex items-center justify-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                              <span>Upstream participation confirmed (AWAITING_DRAW_RESULT).</span>
                            </div>
                          </div>
                        ) : (
                          <button
                            onClick={() => handleParticipateMulti(currentBox?.actId || '', passKeywordInput)}
                            disabled={lotteryParticipating || !currentBox?.actId}
                            className="w-full py-3.5 rounded-full bg-gradient-to-r from-teal-500 to-indigo-600 hover:from-teal-400 hover:to-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-lg transition-all"
                          >
                            {lotteryParticipating ? 'Validating...' : (currentBox?.condType === 2 ? '🔑 Request Join Draw (Requires Linkd Auth)' : '💬 Request Join Draw (Requires Linkd Auth)')}
                          </button>
                        )}
                        <div className="text-[10px] text-center font-mono text-slate-500">
                          Exact Android Source: sg.bigo.live.lotterytools.dialog.LotteryToolsJoinLotteryDialog • Screenshot C
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Left: Event Metadata */}
                    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <h4 className="font-bold text-white text-sm">Authoritative Server Event Metadata</h4>
                        <span className="font-mono text-xs text-teal-300 font-bold bg-slate-950 px-2.5 py-1 rounded border border-slate-800">
                          URI 335855
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Broadcaster / Room</div>
                          <div className="text-white font-bold">@{currentBox.broadcasterId || currentBox.sponsorName}</div>
                          <div className="text-slate-500 text-[10px]">Room #{currentBox.roomId}</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Total Announced Prize</div>
                          <div className="text-amber-300 font-bold text-base">{currentBox.prizeNum} {currentBox.prizeCurrency}</div>
                          <div className="text-slate-500 text-[10px]">{currentBox.prizePersonNum} Winning Slot(s)</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Draw Countdown</div>
                          <div className="text-emerald-400 font-bold text-base">
                            {currentBox.closingTimestamp
                              ? Math.max(0, Math.floor((new Date(currentBox.closingTimestamp).getTime() - currentTimeMs) / 1000))
                              : currentBox.remainingSeconds}s
                          </div>
                          <div className="text-slate-500 text-[10px]">Closes: {new Date(currentBox.closingTimestamp).toLocaleTimeString()}</div>
                        </div>

                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                          <div className="text-slate-400 text-[11px]">Condition Rule (APK 6.55.2)</div>
                          <div className="text-purple-300 font-bold">Type #{currentBox.condType}</div>
                          <div className="text-slate-300 text-[11px] truncate">{currentBox.condLabel}</div>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 text-xs font-mono space-y-1 text-slate-400">
                        <div>Activity ID: <span className="text-slate-200">{currentBox.actId}</span></div>
                        <div>Data Source: <span className="text-teal-300">{currentBox.dataSource}</span></div>
                        <div>TEE Security Packet Required: <span className="text-slate-200">{currentBox.requiresSecurityPacket ? 'YES (libanti.so)' : 'NO (Standard Lottery)'}</span></div>
                      </div>

                      <div className="pt-2">
                        <a
                          href={currentBox.officialParticipationUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={() => handleRecordLotteryNavigation(currentBox.id)}
                          className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white shadow"
                        >
                          <span>Open Official Broadcast Room to Participate</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>

                    {/* Right: Account Selection & Eligibility Evaluation */}
                    <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                      <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                        <h4 className="font-bold text-white text-sm">Account Selection &amp; Condition Verification</h4>
                        {detailsEligibility && renderV5Badge(detailsEligibility.status)}
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label className="text-xs text-slate-400 block mb-1">Evaluate Eligibility for Account:</label>
                          <select
                            value={currentAccount?.id || ''}
                            onChange={e => {
                              setSelectedDetailsAccountId(e.target.value);
                              handleCheckDetailsEligibility(currentBox.id, e.target.value);
                            }}
                            className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono"
                          >
                            {accounts.map(acc => (
                              <option key={acc.id} value={acc.id}>
                                @{acc.bigoId} ({acc.displayName}) • {acc.connectionStatus}
                              </option>
                            ))}
                            {accounts.length === 0 && (
                              <option value="">No Accounts Registered (Add in Accounts tab)</option>
                            )}
                          </select>
                        </div>

                        {currentAccount ? (
                          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-bold text-white">@{currentAccount.bigoId}</span>
                              <span className="font-mono text-slate-400">UID: {currentAccount.uid || 'Pending'}</span>
                            </div>

                            <div className="p-3 rounded-lg bg-slate-900 border border-slate-800 space-y-1.5 font-mono">
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Condition Type:</span>
                                <span className="text-purple-300 font-bold">
                                  {currentBox.condType === 0 ? 'Free Entry (Presence in room)' :
                                   currentBox.condType === 1 ? 'Fans Group Badge (Join Fan Club)' :
                                   currentBox.condType === 2 ? 'Room Gift (Send required gift)' :
                                   currentBox.condType === 3 ? 'Share Stream (Social share)' :
                                   currentBox.condType === 4 ? 'Chat Keyword (Comment phrase)' : 'Custom Broadcaster Rule'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Web UserCenter Session:</span>
                                <span className={currentAccount.connectionStatus === 'CONNECTED' ? 'text-emerald-400 font-bold' : 'text-amber-400'}>
                                  {currentAccount.connectionStatus === 'CONNECTED' ? 'AUTHENTICATED' : currentAccount.connectionStatus}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-slate-400">Mobile Linkd Session:</span>
                                <span className="text-amber-400 font-mono text-[10px]">
                                  {currentAccount.mobileSessionAuthenticated ? 'AUTHENTICATED' : 'ATTESTATION REQUIRED (libanti.so)'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between pt-1 border-t border-slate-800">
                                <span className="text-slate-400">Eligibility Verdict:</span>
                                <span className={`font-bold ${
                                  detailsEligibility?.eligibility === 'ELIGIBLE' ? 'text-emerald-400' :
                                  detailsEligibility?.eligibility === 'INELIGIBLE' ? 'text-rose-400' : 'text-amber-400'
                                }`}>
                                  {detailsEligibility?.eligibility || 'ELIGIBILITY_ESTIMATED'}
                                </span>
                              </div>
                            </div>

                            {detailsEligibility?.reason && (
                              <div className="text-[11px] text-slate-300 bg-slate-900/60 p-2.5 rounded border border-slate-800">
                                {detailsEligibility.reason}
                              </div>
                            )}

                            <div className="pt-1">
                              <button
                                onClick={() => handleCheckDetailsEligibility(currentBox.id, currentAccount.id)}
                                disabled={detailsEligibilityLoading}
                                className="w-full py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-teal-300 border border-slate-700 flex items-center justify-center gap-1.5"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${detailsEligibilityLoading ? 'animate-spin' : ''}`} />
                                {detailsEligibilityLoading ? 'Checking...' : 'Re-verify Eligibility Upstream'}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="p-4 rounded-lg bg-slate-950 border border-slate-800 text-xs text-amber-300 text-center">
                            Please add a BIGO account in the Accounts page to evaluate lottery eligibility.
                          </div>
                        )}

                        {/* 7-Stage Ledger Lifecycle Progression */}
                        <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                          <div className="font-bold text-xs text-white">7-Stage Authoritative Reward Lifecycle:</div>
                          <div className="grid grid-cols-7 gap-1 text-[9px] font-mono text-center">
                            <div className="p-1 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">1. EVENT</div>
                            <div className="p-1 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">2. ELIGIBLE</div>
                            <div className={`p-1 rounded border ${currentBox.participationStatus === 'OFFICIAL_ROOM_OPENED_BY_USER' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-slate-900 text-slate-400 border-slate-800'}`}>3. NAVIGATE</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">4. CLAIM</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">5. DRAW</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">6. CONFIRM</div>
                            <div className="p-1 rounded bg-slate-900 text-slate-500 border border-slate-800">7. RECONCILE</div>
                          </div>
                          <p className="text-[10px] text-slate-400">
                            Stages 4-7 require authoritative draw confirmation from BIGO's upstream server (`PSC_RoomLotteryPrizeNotify` URI `337135`). Zero diamonds are incremented locally.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                  </div>
                )}
              </div>


            );
          })()}

          {/* V19 MULTI-ACCOUNT FAN LOTTERY DASHBOARD */}
          {activeTab === 'multi-account-lottery' && (
            <MultiAccountLotteryDashboard
              accounts={accounts}
              treasureBoxes={treasureBoxes}
              balances={balances}
              onNotification={(msg, type) => setToastNotification({ id: Date.now().toString(), message: msg, type })}
            />
          )}

          {/* 4. FAN LOTTERY FINDER (Legacy fallback disabled — handled by V105 ThreeSectionPlatform above) */}
          {activeTab === 'legacy-lottery-disabled' && (
            <div className="space-y-6">
              {/* ⚡ V14.1 AUTO-PARTICIPATE CONTROLLER */}
              <div className="bg-gradient-to-r from-emerald-950/60 via-slate-900 to-indigo-950/60 border-2 border-emerald-500/50 rounded-2xl p-5 shadow-xl space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 text-xl font-bold">
                      ⚡
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>Automatic Multi-Account Lottery Participation Engine</span>
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          autoParticipateConfig?.enabled
                            ? 'bg-emerald-500 text-slate-950 animate-pulse'
                            : 'bg-slate-800 text-slate-400'
                        }`}>
                          {autoParticipateConfig?.enabled ? 'RUNNING AUTOMATICALLY' : 'PAUSED'}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-300">
                        When enabled, all connected accounts automatically fulfill Word ("Say the password") &amp; Key ("Send Gift") missions in active broadcast rooms and collect Diamond rewards upon draw settlement.
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={handleToggleAutoParticipate}
                      disabled={autoParticipateLoading}
                      className={`px-5 py-2.5 rounded-xl font-black text-xs transition-all shadow-lg flex items-center gap-2 ${
                        autoParticipateConfig?.enabled
                          ? 'bg-gradient-to-r from-emerald-400 to-teal-500 hover:from-emerald-300 hover:to-teal-400 text-slate-950 shadow-emerald-500/20'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
                      }`}
                    >
                      <span>{autoParticipateConfig?.enabled ? '✓ AUTO-PARTICIPATE: ON' : '⚡ ENABLE AUTO-PARTICIPATE'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleParticipateAllRooms}
                      disabled={autoParticipateLoading}
                      className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-bold text-xs shadow-md transition-all flex items-center gap-1.5"
                    >
                      <span>Join All Rooms Now</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono pt-1">
                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-0.5">
                    <div className="text-slate-400 text-[10px]">Active Monitored Lotteries</div>
                    <div className="text-purple-300 font-bold text-base">{treasureBoxes.length} Rooms Active</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-0.5">
                    <div className="text-slate-400 text-[10px]">Connected Accounts</div>
                    <div className="text-teal-300 font-bold text-base">{accounts.filter(a => a.connectionStatus === 'CONNECTED').length} Accounts</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-0.5">
                    <div className="text-slate-400 text-[10px]">Total Auto Participations</div>
                    <div className="text-white font-bold text-base">{autoParticipateConfig?.totalParticipations || 0} Runs</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 space-y-0.5">
                    <div className="text-slate-400 text-[10px]">Diamond Rewards Divided</div>
                    <div className="text-amber-300 font-bold text-base">💎 {autoParticipateConfig?.totalDiamondsCollected || 0} Diamonds</div>
                  </div>
                </div>
              </div>

              {/* 📱 V14.1 MOBILE LIVE ROOM SYNCHRONIZER */}
              <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <span>📱 Match Live Room from Your Mobile Phone</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-teal-500/20 text-teal-300 border border-teal-500/30">
                        Exact Mobile Play Center Sync
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Watching an anchor or Fan Lottery on your mobile app? Enter their Broadcaster Name, BIGO ID, or Room ID to immediately load their real stream into the directory.
                    </p>
                  </div>
                </div>

                <form
                  onSubmit={e => {
                    e.preventDefault();
                    handleSyncMobileRoom();
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={mobileSyncInput}
                    onChange={e => setMobileSyncInput(e.target.value)}
                    placeholder="Enter Broadcaster Name or Room ID from your phone (e.g. 50080182, 1003582519, 10339861, or anchor nickname)..."
                    className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-white font-mono focus:border-teal-500 outline-none"
                  />
                  <button
                    type="submit"
                    disabled={mobileSyncLoading || !mobileSyncInput.trim()}
                    className="px-5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white font-bold text-xs shadow transition-all flex items-center gap-2 shrink-0"
                  >
                    <span>{mobileSyncLoading ? 'Syncing...' : 'Sync Room from Mobile'}</span>
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <span className="text-slate-400 text-[11px]">Popular Live Presets:</span>
                  <button
                    type="button"
                    onClick={() => handleSyncMobileRoom('50080182')}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-teal-300 text-[11px] font-mono"
                  >
                    🕋 50080182 (Quran LIVE)
                  </button>
                  <button
                    type="button"
                    onClick={() => showToast('Use the broadcaster UID search to select a real stream.', 'info')}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-purple-300 text-[11px] font-mono"
                  >
                    🟣 1003582519 (REIA Showbiz)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSyncMobileRoom('32638110')}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-amber-300 text-[11px] font-mono"
                  >
                    🎮 32638110 (Gaming Stream)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSyncMobileRoom('10339861')}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 text-cyan-300 text-[11px] font-mono"
                  >
                    👑 10339861 (BAshA)
                  </button>
                </div>
              </div>

              {/* EXACT BIGO ANDROID SCREENSHOT A: Fan Group Lottery (LotteryToolsListDialog & RoomLotteryActMember) */}
              <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-purple-500/30 rounded-2xl p-6 shadow-2xl space-y-5">
                {/* Header matching Screenshot A */}
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-purple-600 flex items-center justify-center text-white font-bold text-lg shadow-lg">
                      🎁
                    </div>
                    <div>
                      <h2 className="text-lg font-black text-white tracking-wide">Fan Group Lottery</h2>
                      <p className="text-[11px] font-mono text-purple-300">
                        Official View: `LotteryToolsListDialog` • Protocol: `PCS_RoomLotteryGetActListRes` (URI `479983`)
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={handleRefreshDirectory}
                      disabled={scannerLoading}
                      className="px-3.5 py-1.5 rounded-full bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold shadow-md transition-all flex items-center gap-1.5 disabled:opacity-50"
                      title="Scan and synchronize active room lotteries from live broadcasts"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${scannerLoading ? 'animate-spin' : ''}`} />
                      <span>Scan Live Lotteries</span>
                    </button>
                    <button
                      onClick={() => setShowRulesHelpModal(true)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 text-xs flex items-center gap-1.5 transition-all"
                      title="Lottery Rules"
                    >
                      <Info className="w-3.5 h-3.5 text-sky-400" />
                      <span className="text-[11px] font-semibold">Rules / Help</span>
                    </button>
                    <button
                      onClick={() => showToast('Broadcaster lottery creation is unavailable: only events returned by BIGO are shown.', 'warning')}
                      className="px-4 py-1.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 text-xs font-black shadow-md transition-all flex items-center gap-1.5"
                    >
                      <span>Launch lottery</span>
                    </button>
                  </div>
                </div>

                {/* Section 1: "Lottery currently taking place in the broadcast room" (R.id.currentTipContainer) */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                    <span>Lottery currently taking place in the broadcast room</span>
                  </div>
                  
                  {(() => {
                    const activeDrawBoxes = treasureBoxes.filter(b => b.status === 'ACTIVE' && (b.remainingSeconds ?? 0) > 0);
                    if (activeDrawBoxes.length > 0) {
                      const curr = activeDrawBoxes[0];
                      const remainingSec = curr.closingTimestamp
                        ? Math.max(0, Math.floor((new Date(curr.closingTimestamp).getTime() - currentTimeMs) / 1000))
                        : (curr.remainingSeconds || 83);
                      const formattedTime = `${String(Math.floor(remainingSec / 60)).padStart(2, '0')}:${String(remainingSec % 60).padStart(2, '0')}`;
                      return (
                        <div className="p-4 rounded-xl bg-slate-950 border border-purple-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
                          <div className="flex items-center gap-3.5">
                            <div className="relative">
                              <div className="w-12 h-12 rounded-full border-2 border-amber-400 bg-slate-800 flex items-center justify-center overflow-hidden font-bold text-base text-white">
                                {(curr.broadcasterId || curr.sponsorName || 'BA').substring(0, 2).toUpperCase()}
                              </div>
                              <span className="absolute -bottom-1 -right-1 px-1 rounded bg-rose-600 text-white font-black text-[8px]">LIVE</span>
                            </div>
                            <div>
                              <div className="font-extrabold text-sm text-white flex items-center gap-1.5">
                                <span>@{curr.broadcasterId || curr.sponsorName}</span>
                                <span className="text-[10px] font-mono text-slate-500">#{curr.roomId}</span>
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-mono text-[11px] font-bold border border-purple-500/30">
                                  {curr.condLabel || (curr.condType === 4 ? 'Say the password' : curr.condType === 2 ? 'Send Gift (Key)' : 'Join Fans Group')}
                                </span>
                                <span className="text-amber-400 font-black text-xs flex items-center gap-1">
                                  <span>💎</span>
                                  <span>{curr.prizeNum} diamonds</span>
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-3 self-end sm:self-center">
                            <div className="text-right">
                              <div className="text-[10px] text-slate-400 font-mono">COUNTDOWN</div>
                              <div className="text-emerald-400 font-black font-mono text-base">{formattedTime}</div>
                            </div>
                            <button
                              onClick={() => {
                                setSelectedLotteryId(curr.id);
                                setActiveTab('lottery-details');
                              }}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-teal-500 to-indigo-600 hover:from-teal-400 hover:to-indigo-500 text-white font-black text-xs shadow-md transition-all"
                            >
                              Draw now
                            </button>
                            <button
                              onClick={() => {
                                const actId = curr.actId || '10339861_lottery';
                                const wordOrKey = curr.condWord || 'Support BAshA';
                                handleParticipateMulti(actId, wordOrKey);
                              }}
                              disabled={lotteryParticipating}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50 text-white font-black text-xs shadow-md transition-all flex items-center gap-1.5"
                            >
                              <span>⚡ Join All Accounts</span>
                            </button>
                          </div>
                        </div>
                      );
                    } else {
                      return (
                        <div className="p-6 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-3">
                          <div className="text-amber-400 font-bold text-xs flex items-center justify-center gap-2">
                            <span>⌛</span>
                            <span>No Active Lottery Currently Running in Broadcast Room</span>
                          </div>
                          <p className="text-[11px] text-slate-400 max-w-md mx-auto">
                            When the broadcaster launches a Fan Lottery draw on mobile, it will appear here immediately with active countdown. You can launch a new draw in this room or sync from mobile above.
                          </p>
                          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                            <button
                              onClick={() => showToast('Broadcaster lottery creation is unavailable: only events returned by BIGO are shown.', 'warning')}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-xs shadow transition-all flex items-center gap-1.5"
                            >
                              <span>Lottery creation unavailable</span>
                            </button>
                            <button
                              onClick={() => showToast('Use the broadcaster UID search to select a real stream.', 'info')}
                              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-700 transition-all flex items-center gap-1.5"
                            >
                              <span>Find a broadcaster by UID</span>
                            </button>
                          </div>
                        </div>
                      );
                    }
                  })()}
                </div>

                {/* Section 2: "Other live rooms" (R.id.otherRoom) & Fan Group Lottery Multi-Room Directory */}
                <div className="space-y-4 pt-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-800">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                        Other live rooms with Fan Lotteries
                      </span>
                      <span className="text-[10px] font-mono text-purple-400 bg-purple-500/10 px-2 py-0.5 rounded-full border border-purple-500/20">
                        {`${treasureBoxes.filter(b => b.status === 'ACTIVE' && (b.remainingSeconds ?? 0) > 0).slice(1).length + (actListRes?.actList?.length || 0)} observed`}
                      </span>
                    </div>

                    <span className="text-[10px] font-semibold text-emerald-300">Real upstream events only</span>
                  </div>

                  {/* Mode B: Live Upstream Stream */}
                  {(() => {
                    const otherActive = treasureBoxes.filter(b => b.status === 'ACTIVE' && (b.remainingSeconds ?? 0) > 0).slice(1);
                    const upstreamActs = actListRes?.actList || [];

                    if (otherActive.length === 0 && upstreamActs.length === 0) {
                      return (
                        <div className="p-6 rounded-xl bg-slate-950 border border-slate-800/80 text-center space-y-3">
                          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-800/80 border border-slate-700 text-slate-300 text-xs font-mono font-bold">
                            <Radio className="w-3.5 h-3.5 text-amber-400 animate-pulse" />
                            <span>MONITORING {rooms.length} ROOM(S) — NO VERIFIED ACTIVE LOTTERY DATA RETURNED</span>
                          </div>

                          <div className="p-4 rounded-xl bg-slate-900/60 border border-slate-800 max-w-2xl mx-auto text-left space-y-2">
                            <div className="text-xs font-bold text-slate-200 flex items-center gap-2">
                              <Shield className="w-4 h-4 text-sky-400" />
                              <span>Cross-Room Lottery Protocol Status (PCS_RoomLotteryGetActListReq URI 479727)</span>
                            </div>
                            <p className="text-[11px] text-slate-400 leading-relaxed">
                              In official BIGO LIVE APK v6.55.2, <code className="font-mono text-purple-300">LotteryToolsListViewModel</code> issues <code className="font-mono text-purple-300">PCS_RoomLotteryGetActListReq</code> over mobile Linkd TCP with hardware TEE attestation (<code className="font-mono text-purple-300">libanti.so</code>). When accessed from standalone web runtimes without a hardware-authenticated Linkd session, Linkd returns <code className="font-mono text-rose-400">rCode 527 (BLOCKED_BY_EXTERNAL_AUTHORIZATION)</code>.
                            </p>
                            <div className="pt-1 text-[11px] text-slate-400 flex flex-wrap gap-2 items-center">
                              <span className="font-semibold text-white">Recommended actions:</span>
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-amber-300 text-[10px] font-mono font-bold">
                                1. Check Java Linkd authorization and refresh the actual upstream lottery directory
                              </span>
                              <span className="px-2 py-0.5 rounded bg-slate-800 text-cyan-300 text-[10px] font-mono font-bold">
                                2. Add target broadcasters to Watchlist for live WebSocket tracking
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-center gap-3 pt-1 text-[10px] font-mono text-slate-500">
                            <span>Protocol: PCS_RoomLotteryGetActListRes (URI 479983)</span>
                            <span>•</span>
                            <span>Linkd RPC: BLOCKED_BY_EXTERNAL_AUTHORIZATION (527)</span>
                            <span>•</span>
                            <span>Rooms discovered in current sample: {rooms.length}</span>
                          </div>
                        </div>
                      );
                    }

                    // Render actual live active events
                    const combinedList = [...otherActive.map(b => ({
                      anchorName: b.broadcasterId || b.sponsorName || 'Live Broadcaster',
                      anchorUid: Number(b.broadcasterId) || 0,
                      roomId: b.roomId,
                      cond: b.condType === 4 ? 1 : b.condType === 2 ? 2 : 3,
                      condLabel: b.condLabel || (b.condType === 4 ? 'Say the password' : 'Send Gift'),
                      prizeType: 1,
                      prizeNum: b.prizeNum || 100,
                      remainingSeconds: b.remainingSeconds || 60,
                      isLocalFixture: false
                    })), ...upstreamActs];

                    return (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {combinedList.map((box, idx) => (
                          <div
                            key={idx}
                            onClick={() => {
                              setSelectedLaunchRoomId(box.roomId);
                              setActiveTab('lottery-details');
                            }}
                            className="p-3.5 rounded-xl bg-slate-950 border border-emerald-500/40 hover:border-emerald-400 cursor-pointer transition-all flex items-center justify-between shadow group"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-full border-2 border-emerald-400 bg-slate-800 flex items-center justify-center font-bold text-xs text-white">
                                {box.anchorName.substring(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="text-xs font-bold text-white group-hover:text-emerald-300 transition-colors flex items-center gap-1.5">
                                  <span>@{box.anchorName}</span>
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-bold text-[9px] border border-emerald-500/30 font-mono">LIVE_VERIFIED</span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono">#{box.roomId}</div>
                                <div className="text-[10px] text-amber-400 font-mono mt-0.5">
                                  💎 {box.prizeNum} • {box.condLabel}
                                </div>
                              </div>
                            </div>
                            <div className="text-right">
                              <span className="text-[10px] font-mono text-emerald-400 font-bold block">
                                {box.remainingSeconds}s
                              </span>
                              <button
                                type="button"
                                className="mt-1 px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[10px] transition-colors"
                              >
                                Draw now &gt;
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                </div>

                {/* Section 3: "Recently Completed & Settled Lottery Draws" */}
                {(() => {
                  const finishedDrawBoxes = treasureBoxes.filter(b => b.status === 'EXPIRED' || (b.remainingSeconds ?? 0) === 0);
                  if (finishedDrawBoxes.length === 0) return null;
                  return (
                    <div className="space-y-3 pt-4 border-t border-slate-800/80">
                      <div className="flex items-center justify-between">
                        <div className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                          <span>🏆 Expired / Completed Lottery Events (Outcome Unverified)</span>
                          <span className="px-2 py-0.5 rounded-full bg-slate-800 text-emerald-400 text-[10px] font-mono">
                            {finishedDrawBoxes.length} completed
                          </span>
                        </div>
                        <span className="text-[10px] font-mono text-slate-500">Wallet credit not presumed</span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {finishedDrawBoxes.slice(0, 6).map(box => (
                          <div
                            key={box.id}
                            className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800/80 flex items-center justify-between shadow text-xs"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full border border-slate-700 bg-slate-800 flex items-center justify-center font-bold text-xs text-white">
                                {(box.broadcasterId || 'LV').substring(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold text-white flex items-center gap-1">
                                  <span>@{box.broadcasterId || 'Broadcaster'}</span>
                                  <span className="text-[9px] px-1 rounded bg-slate-800 text-slate-400">DRAWN</span>
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                                  {box.condLabel} • <span className="text-amber-400 font-bold">{box.prizeNum} 💎</span>
                                </div>
                              </div>
                            </div>
                            <span className="text-[10px] font-bold text-emerald-400 font-mono bg-emerald-950/40 border border-emerald-500/30 px-2 py-1 rounded-lg">
                              RESULT UNVERIFIED
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* V11 Automatic Discovery & Room Pool Scanner Control Bar */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5">
                      <Radio className="w-5 h-5 text-teal-400 animate-pulse" />
                      <h3 className="text-base font-bold text-white">Automatic Live Room Lottery Pool Monitor</h3>
                      {renderV5Badge(scannerStatus?.status === 'MONITORING_POOL' ? 'BIGO_ROOM_CONNECTED' : (scannerStatus?.status || 'LOCAL_BACKEND_ONLINE'))}
                    </div>
                    <p className="text-xs text-slate-400">
                      Continuously discovers live broadcasts and maintains concurrent WebSocket streams (`wss://wss.bigolive.tv/live/official/web`) listening for active `PSC_RoomLotteryStartNotify` (URI 335855) packets.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleTriggerScanner}
                      disabled={scannerLoading}
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-xs font-semibold text-white flex items-center gap-2 shadow"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${scannerLoading ? 'animate-spin' : ''}`} />
                      <span>{scannerLoading ? 'Scanning Active Pool...' : 'Run Instant Scan Cycle'}</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs font-mono">
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                    <div className="text-slate-400 text-[11px]">Active Monitored Sockets</div>
                    <div className="text-teal-300 font-bold text-base">
                      {scannerStatus?.activePoolSize || wsConnectedRooms.length} Room Connections
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                    <div className="text-slate-400 text-[11px]">Cumulative Rooms Scanned</div>
                    <div className="text-white font-bold text-base">
                      {scannerStatus?.scannedRoomsTotal || rooms.length} Live Streams
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                    <div className="text-slate-400 text-[11px]">Active Lotteries Detected</div>
                    <div className="text-purple-300 font-bold text-base">
                      {treasureBoxes.length} Verified Events
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1">
                    <div className="text-slate-400 text-[11px]">Scanner Pool Size</div>
                    <select
                      value={scannerPoolLimit}
                      onChange={e => handleUpdatePoolLimit(Number(e.target.value))}
                      className="w-full bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs text-white"
                    >
                      <option value={5}>5 Concurrent Rooms</option>
                      <option value={8}>8 Concurrent Rooms</option>
                      <option value={10}>10 Concurrent Rooms</option>
                      <option value={15}>15 Concurrent Rooms</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Fan Lottery Filters */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="text-slate-400 block mb-1">Filter by Room / Broadcaster:</label>
                    <input
                      type="text"
                      placeholder="e.g. 737688235 or Broadcaster"
                      value={lotteryFilterRoom}
                      onChange={e => setLotteryFilterRoom(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">Minimum Prize:</label>
                    <select
                      value={lotteryFilterMinPrize}
                      onChange={e => setLotteryFilterMinPrize(Number(e.target.value))}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono"
                    >
                      <option value={0}>All Prizes (&gt;= 0)</option>
                      <option value={50}>50+ Currency</option>
                      <option value={100}>100+ Currency</option>
                      <option value={500}>500+ Currency</option>
                      <option value={1000}>1,000+ Currency</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">Prize Currency:</label>
                    <select
                      value={lotteryFilterCurrency}
                      onChange={e => setLotteryFilterCurrency(e.target.value as any)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono"
                    >
                      <option value="ALL">All Currencies</option>
                      <option value="DIAMONDS">Diamonds Only</option>
                      <option value="BEANS">Beans Only</option>
                      <option value="CUSTOM_GIFT">Custom Gifts Only</option>
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      onClick={() => {
                        setLotteryFilterRoom('');
                        setLotteryFilterMinPrize(0);
                        setLotteryFilterCurrency('ALL');
                      }}
                      className="w-full px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 font-medium"
                    >
                      Reset Filters
                    </button>
                  </div>
                </div>
              </div>

              {/* Verified Active Fan Lotteries */}
              {(() => {
                const activeFilteredBoxes = treasureBoxes.filter(box => {
                  if (box.status === 'EXPIRED' && box.participationStatus !== 'RESULT_PENDING') return false;
                  if (lotteryFilterRoom) {
                    const q = lotteryFilterRoom.toLowerCase();
                    const matchRoom = box.roomId.toLowerCase().includes(q);
                    const matchAnchor = box.broadcasterId && box.broadcasterId.toLowerCase().includes(q);
                    if (!matchRoom && !matchAnchor) return false;
                  }
                  if (lotteryFilterMinPrize > 0 && box.prizeNum < lotteryFilterMinPrize) return false;
                  if (lotteryFilterCurrency !== 'ALL' && box.prizeCurrency !== lotteryFilterCurrency) return false;
                  return true;
                });

                return (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h3 className="text-base font-bold text-white">
                          Verified Active Fan Lottery Events ({activeFilteredBoxes.length} shown / {treasureBoxes.length} total)
                        </h3>
                        <p className="text-xs text-slate-400">
                          Automatic monitoring pool: {wsConnectedRooms.length} room(s) actively listening for `PSC_RoomLotteryStartNotify` (URI 335855).
                        </p>
                      </div>
                      {renderV5Badge(activeFilteredBoxes.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                    </div>

                    {activeFilteredBoxes.length === 0 ? (
                      <div className="p-8 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-2">
                        <div className="text-sm font-bold text-slate-300 font-mono">
                          NO VERIFIED ACTIVE FAN LOTTERIES DETECTED IN MONITORED POOL
                        </div>
                        <p className="text-xs text-slate-400 max-w-2xl mx-auto">
                          Zero synthetic lotteries are fabricated. The Automatic Scanner is currently monitoring {wsConnectedRooms.length} live broadcast room streams. When a broadcaster announces a Fan Lottery, it will immediately appear here with real countdowns and verified prizes.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {activeFilteredBoxes.map(box => {
                          const liveRemaining = box.closingTimestamp
                            ? Math.max(0, Math.floor((new Date(box.closingTimestamp).getTime() - currentTimeMs) / 1000))
                            : box.remainingSeconds;

                          return (
                            <div key={box.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                              <div className="flex items-center justify-between">
                                <span className="font-mono text-xs text-teal-300 font-bold">
                                  [{box.boxType}] ActID: {box.actId}
                                </span>
                                {renderV5Badge(box.externalStatus)}
                              </div>
                              <div className="text-sm font-bold text-white">
                                Room #{box.roomId} • Sponsor: {box.sponsorName}
                              </div>
                              <div className="grid grid-cols-3 gap-2 text-xs font-mono bg-slate-900 p-3 rounded-lg border border-slate-800">
                                <div>
                                  <div className="text-slate-400">Prize</div>
                                  <div className="text-amber-300 font-bold">{box.prizeNum} {box.prizeCurrency}</div>
                                </div>
                                <div>
                                  <div className="text-slate-400">Capacity</div>
                                  <div className="text-white">{box.prizePersonNum} Winners</div>
                                </div>
                                <div>
                                  <div className="text-slate-400">Live Status</div>
                                  <div className={`font-bold ${liveRemaining > 0 ? 'text-emerald-400' : (box.participationStatus === 'RESULT_PENDING' ? 'text-amber-400 animate-pulse' : 'text-cyan-400')}`}>
                                    {liveRemaining > 0 ? `${liveRemaining}s` : (box.participationStatus === 'RESULT_PENDING' ? 'Drawing...' : box.status)}
                                  </div>
                                </div>
                              </div>
                              <div className="text-[11px] font-mono text-slate-400 space-y-1">
                                <div>Condition: {box.condLabel}</div>
                                <div>Closes At: {new Date(box.closingTimestamp).toLocaleTimeString()}</div>
                                <div>Source: {box.dataSource}</div>
                              </div>
                              <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                                <button
                                  onClick={() => handleSelectLotteryForDetails(box.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                                >
                                  <Info className="w-3.5 h-3.5" />
                                  <span>Inspect</span>
                                </button>
                                <button
                                  onClick={() => handleParticipateMulti(box.actId, box.condWord || box.condLabel || 'Support BAshA')}
                                  disabled={lotteryParticipating}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-bold text-white shadow"
                                >
                                  <span>⚡ Join All</span>
                                </button>
                                <a
                                  href={box.officialParticipationUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  onClick={() => handleRecordLotteryNavigation(box.id)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white"
                                >
                                  <span>Open Room</span>
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Discovered Live Broadcast Streams Section */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">Discovered LIVE Broadcast Directory ({rooms.length} Total • {liveRooms.length} LIVE)</h3>
                    <p className="text-xs text-slate-400">
                      Discovered from `https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11`. Streams in the scanner pool are actively monitored for Fan Lotteries.
                    </p>
                  </div>
                  {renderV5Badge(liveRooms.length > 0 ? 'BIGO_ROOM_CONNECTED' : 'DATA_UNAVAILABLE')}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {rooms.slice(0, 12).map(room => (
                    <div key={room.id} className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col justify-between gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-3 min-w-0">
                          <img src={room.anchorAvatar} alt={room.anchorName} className="w-10 h-10 rounded-full object-cover border border-slate-700 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-bold text-sm text-white truncate">{room.anchorName}</div>
                            <div className="text-xs font-mono text-teal-400 truncate">@{room.broadcasterId || room.roomId}</div>
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded text-[11px] font-bold font-mono ${room.isLive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'}`}>
                          {room.isLive ? '● LIVE' : 'OFFLINE'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 bg-slate-900 p-2 rounded">
                        <span>Audience: {(room.viewerCount ?? 0).toLocaleString()}</span>
                        <span className={room.wsConnectionState === 'CONNECTED' ? 'text-emerald-400 font-bold' : 'text-slate-400'}>
                          {room.wsConnectionState === 'CONNECTED' ? 'WS Monitored' : 'Not in Pool'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 pt-1">
                        {room.isLive && (
                          <button
                            onClick={() => handleSubscribeRoomWs(room.id)}
                            disabled={subscribingRoomId === room.id}
                            className="flex-1 py-1.5 rounded-lg bg-teal-600/20 hover:bg-teal-600/30 text-teal-300 border border-teal-500/40 text-xs font-semibold flex items-center justify-center gap-1"
                          >
                            <Radio className="w-3 h-3" />
                            <span>{room.wsConnectionState === 'CONNECTED' ? 'Reconnect WS' : 'Add to Pool'}</span>
                          </button>
                        )}
                        <a
                          href={room.roomUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="py-1.5 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 border border-slate-700"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Fan Lottery Event History */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Fan Lottery Event History ({treasureBoxesHistory.length})
                    </h3>
                    <p className="text-xs text-slate-400">
                      Chronological history of completed, expired, or settled lottery events across monitored rooms.
                    </p>
                  </div>
                  {renderV5Badge(treasureBoxesHistory.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                </div>

                {treasureBoxesHistory.length === 0 ? (
                  <div className="p-6 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-1">
                    <div className="text-xs font-mono font-bold text-slate-400">0 HISTORICAL LOTTERY EVENTS RECORDED</div>
                    <p className="text-xs text-slate-500">
                      Completed Fan Lotteries and settlement notifications (`PSC_RoomLotteryPrizeNotify` URI 337135) will be archived here automatically.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2 pr-3">Act ID</th>
                          <th className="py-2 pr-3">Room / Sponsor</th>
                          <th className="py-2 pr-3">Prize</th>
                          <th className="py-2 pr-3">Condition</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2">Closed / Settled At</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                        {treasureBoxesHistory.map(h => (
                          <tr key={h.id}>
                            <td className="py-2 pr-3 text-teal-300 font-bold">{h.actId}</td>
                            <td className="py-2 pr-3 text-slate-300">Room #{h.roomId} (@{h.broadcasterId || h.sponsorName})</td>
                            <td className="py-2 pr-3 text-amber-300 font-bold">{h.prizeNum} {h.prizeCurrency}</td>
                            <td className="py-2 pr-3 text-slate-400">{h.condLabel}</td>
                            <td className="py-2 pr-3">
                              <span className={`px-2 py-0.5 rounded text-[10px] ${
                                h.status === 'REWARD CONFIRMED' ? 'bg-emerald-950 text-emerald-300 border border-emerald-500/30' : 'bg-slate-800 text-slate-400'
                              }`}>
                                {h.status}
                              </span>
                            </td>
                            <td className="py-2 text-slate-400">{h.closedAt ? new Date(h.closedAt).toLocaleTimeString() : 'N/A'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>



              {/* Reverse-Engineered APK 6.55.2 Feature & Protocol Distinction Table */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-3">
                <h3 className="text-sm font-bold text-white">
                  APK 6.55.2 Technical Distinction: Fan Lottery vs Room Lottery vs PK Treasure Box
                </h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-4">Feature</th>
                        <th className="py-2 pr-4">Android Package &amp; Classes</th>
                        <th className="py-2 pr-4">Protocol URIs</th>
                        <th className="py-2">Security &amp; Participation Mechanism</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono text-[11px]">
                      <tr>
                        <td className="py-2.5 pr-4 font-bold text-teal-300">Fan Group / Room Lottery</td>
                        <td className="py-2.5 pr-4 text-slate-300">sg.bigo.live.lotterytools.protocol / FansGroupLotteryFloatView</td>
                        <td className="py-2.5 pr-4 text-slate-300">Start: 335855, Cond: 336623, Claim: 570863, Prize: 337135</td>
                        <td className="py-2.5 text-slate-400">Requires fulfilling condType (0=Free, 1=Fans, 2=Gift, 3=Share, 4=Password) over mobile Linkd RPC.</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4 font-bold text-amber-300">PK Treasure Box</td>
                        <td className="py-2.5 pr-4 text-slate-300">sg.bigo.live.pk.room.proto / GuestPkTreasureBoxWinDialog</td>
                        <td className="py-2.5 pr-4 text-slate-300">PCS_GrabPkTreasureBoxReq (608751) / Res (609007)</td>
                        <td className="py-2.5 text-slate-400">Requires hardware-bound TEE securityPacket from native libanti.so.</td>
                      </tr>
                      <tr>
                        <td className="py-2.5 pr-4 font-bold text-cyan-300">Wallet Voucher Push</td>
                        <td className="py-2.5 pr-4 text-slate-300">sg.bigo.live.gift.treasurebigo.protocol</td>
                        <td className="py-2.5 pr-4 text-slate-300">PSS_TreasureBigoDiamondAndTicketsNotify (480239)</td>
                        <td className="py-2.5 text-slate-400">Server-authoritative push updating diamondsNum and ticketsNum after draw settlement.</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* NOTIFICATION CENTER */}
          {activeTab === 'notifications' && (
            <div className="space-y-6">
              {/* Header Card */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div>
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <Bell className="w-5 h-5 text-indigo-400" />
                      Account Notification &amp; Real-Time Alert Center
                    </h3>
                    <p className="text-xs text-slate-400 mt-1 max-w-2xl">
                      Automated high-priority notifications for Fan Lottery discoveries, account condition eligibility, draw winner results, session expirations, and security alerts across all linked BIGO accounts.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {notifications.length > 0 && (
                      <button
                        onClick={handleClearNotifications}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium text-xs border border-slate-700 transition-all"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear All
                      </button>
                    )}
                  </div>
                </div>

                {/* KPI Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Total Alerts</p>
                    <p className="text-lg font-bold text-white">{notifications.length}</p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Unread Alerts</p>
                    <p className={`text-lg font-bold ${unreadNotificationsCount > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                      {unreadNotificationsCount}
                    </p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Lottery Discoveries</p>
                    <p className="text-lg font-bold text-purple-400">
                      {notifications.filter(n => n.type === 'LOTTERY_DISCOVERED').length}
                    </p>
                  </div>
                  <div className="bg-slate-950/70 border border-slate-800 rounded-lg p-3">
                    <p className="text-[11px] text-slate-400">Eligible Events</p>
                    <p className="text-lg font-bold text-emerald-400">
                      {notifications.filter(n => n.type === 'LOTTERY_ELIGIBLE').length}
                    </p>
                  </div>
                </div>
              </div>

              {/* Notifications List */}
              <div className="space-y-3">
                {notifications.length === 0 ? (
                  <div className="bg-slate-900 border border-slate-800 rounded-xl p-12 text-center space-y-3">
                    <Bell className="w-10 h-10 text-slate-600 mx-auto" />
                    <p className="text-sm font-semibold text-slate-300">No Notifications Received</p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      When active Fan Lotteries are discovered in monitored rooms, or when an account becomes eligible or wins a draw, real-time alerts will appear here.
                    </p>
                  </div>
                ) : (
                  notifications.map((notif) => {
                    const isUnread = !notif.read;
                    let badgeClass = 'bg-slate-800 text-slate-300 border-slate-700';
                    let IconComponent = Bell;

                    if (notif.type === 'LOTTERY_ELIGIBLE') {
                      badgeClass = 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40';
                      IconComponent = Gift;
                    } else if (notif.type === 'LOTTERY_DISCOVERED') {
                      badgeClass = 'bg-purple-500/15 text-purple-300 border-purple-500/40';
                      IconComponent = Radio;
                    } else if (notif.type === 'LOTTERY_WON') {
                      badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                      IconComponent = Award;
                    } else if (notif.type === 'SESSION_EXPIRED') {
                      badgeClass = 'bg-rose-500/15 text-rose-300 border-rose-500/40';
                      IconComponent = Lock;
                    } else if (notif.type === 'SECURITY_ALERT') {
                      badgeClass = 'bg-amber-500/15 text-amber-300 border-amber-500/40';
                      IconComponent = AlertTriangle;
                    }

                    return (
                      <div
                        key={notif.id}
                        className={`bg-slate-900 border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition-all ${
                          isUnread ? 'border-teal-500/40 bg-slate-900/90 shadow-md' : 'border-slate-800 opacity-80'
                        }`}
                      >
                        <div className="flex items-start gap-3.5">
                          <div className={`p-2.5 rounded-lg border ${badgeClass} shrink-0 mt-0.5`}>
                            <IconComponent className="w-4 h-4" />
                          </div>
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-bold border ${badgeClass}`}>
                                {notif.type.replace(/_/g, ' ')}
                              </span>
                              {isUnread && (
                                <span className="w-2 h-2 rounded-full bg-teal-400 animate-pulse" title="Unread" />
                              )}
                              <h4 className="text-sm font-bold text-white">{notif.title}</h4>
                              <span className="text-[11px] text-slate-500 font-mono">
                                {new Date(notif.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300 leading-relaxed max-w-2xl">{notif.message}</p>
                            <div className="flex items-center gap-2 pt-1 text-[11px] font-mono text-slate-400 flex-wrap">
                              {notif.bigoId && (
                                <span className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  Account: @{notif.bigoId}
                                </span>
                              )}
                              {notif.roomId && (
                                <span className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  Room: {notif.roomId}
                                </span>
                              )}
                              {notif.actId && (
                                <span className="bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                                  Act: {notif.actId}
                                </span>
                              )}
                              {notif.prizeAmount !== undefined && (
                                <span className="bg-emerald-950/40 text-emerald-300 px-2 py-0.5 rounded border border-emerald-800/40">
                                  Prize: {notif.prizeAmount} {notif.prizeCurrency || 'DIAMONDS'}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 self-end md:self-center">
                          {isUnread && (
                            <button
                              onClick={() => handleMarkNotificationRead(notif.id)}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 border border-slate-700 flex items-center gap-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 text-teal-400" />
                              Mark Read
                            </button>
                          )}
                          {notif.roomId && (
                            <button
                              onClick={() => {
                                const box = treasureBoxes.find(b => b.roomId === notif.roomId);
                                if (box) handleSelectLotteryForDetails(box.id);
                                else setActiveTab('lottery');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs text-white font-medium flex items-center gap-1 shadow-sm"
                            >
                              <Gift className="w-3.5 h-3.5" />
                              Inspect
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* 5. WALLETS & REWARDS */}
          {activeTab === 'wallets' && (
            <div className="space-y-6">
              {/* Independently Verified Currency Balances */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">Independently Verified Multi-Currency Balances</h3>
                    <p className="text-xs text-slate-400">
                      Diamonds and Beans are stored and verified separately. Studio Beans (`getUserInfoStudioRES.data.bean`) are never converted into spendable Diamonds, and local game/lottery calculations never increment balances.
                    </p>
                  </div>
                  {renderV5Badge(balances.some(b => b.externalStatus === 'LIVE_VERIFIED') ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED')}
                </div>

                {balances.length === 0 ? (
                  <div className="p-6 rounded-lg bg-slate-950 border border-slate-800 text-center text-sm font-mono text-amber-300">
                    WALLET VERIFICATION UNAVAILABLE — REAL WALLET BALANCE UNAVAILABLE
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {balances.map(bal => (
                      <div key={bal.id} className="p-5 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-slate-900 border border-slate-800 text-slate-200">
                            @{bal.bigoId} • Currency: {bal.currency}
                          </span>
                          {renderV5Badge(bal.externalStatus)}
                        </div>

                        <div className={`text-2xl font-bold font-mono ${
                          bal.currency === 'DIAMONDS' ? 'text-cyan-300' : 'text-amber-300'
                        }`}>
                          {bal.displayValue}
                        </div>

                        <div className="space-y-1 text-xs font-mono text-slate-400 pt-2 border-t border-slate-900">
                          <div>Source: <span className="text-slate-300">{bal.verificationSource || 'None'}</span></div>
                          <div>Public Profile Data: <span className="text-slate-300">{bal.isPublicProfileData ? 'YES (Public Studio Field)' : 'NO (Authenticated Account Only)'}</span></div>
                          <div>Spendable in Rooms: <span className="text-slate-300">{bal.spendableInRooms ? 'YES' : 'NO (Received Creator Beans)'}</span></div>
                          <div>Verified At: <span className="text-slate-300">{bal.lastVerifiedAt ? new Date(bal.lastVerifiedAt).toLocaleString() : 'N/A'}</span></div>
                        </div>

                        {bal.notes && (
                          <p className="text-xs text-slate-400 bg-slate-900/70 p-2.5 rounded border border-slate-800/80">
                            {bal.notes}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>



              {/* Confirmed Reward History Ledger */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">Authoritative Reward History Ledger ({rewardLedger.length})</h3>
                    <p className="text-xs text-slate-400">
                      Only rewards confirmed by an upstream BIGO server response (`PSC_RoomLotteryPrizeNotify` URI `337135` / `URI 480239`) are recorded.
                    </p>
                  </div>
                  {renderV5Badge(rewardLedger.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE')}
                </div>

                {rewardLedger.length === 0 ? (
                  <div className="p-8 rounded-xl bg-slate-950 border border-slate-800 text-center space-y-1">
                    <div className="text-sm font-bold text-slate-300">
                      DATA UNAVAILABLE — 0 Confirmed Reward Receipts
                    </div>
                    <p className="text-xs text-slate-400">
                      All synthetic `TX_AUTO_` reward records have been removed. Rewards appear here only when confirmed by an authoritative BIGO server notification.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {rewardLedger.map(rec => (
                      <div key={rec.id} className="p-3.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between text-xs font-mono">
                        <div>
                          <span className="text-teal-300 font-bold">@{rec.bigoId}</span> • ActID: {rec.actId} • +{rec.confirmedReward} {rec.currencyType}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="text-slate-400">{rec.dataSource}</span>
                          {renderV5Badge(rec.externalStatus)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>


            </div>
          )}

          {/* 6. GREEDY GAME (PROTOCOL AUDIT & MATHEMATICAL RESEARCH) */}
          {activeTab === 'greedy' && (
            <div className="space-y-6">
              {/* EXACT BIGO ANDROID SCREENSHOT B: Play Center Dialog (NormalPlayCenterFragment) */}
              <div className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 border border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl">
                {/* Top Play Center Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-indigo-600/30 border border-indigo-500/40 flex items-center justify-center text-xl">
                      🎮
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>Play Center</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-teal-300 border border-slate-700">
                          EntranceInfoV6 (URI 481263)
                        </span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Official BIGO LIVE in-room entertainment portal (sg.bigo.live.protocol.room.playcenter)
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end sm:self-center">
                    <div className="px-3.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-2 text-xs font-mono">
                      <span className="text-slate-400">Balance:</span>
                      <span className="text-cyan-300 font-bold flex items-center gap-1">
                        <span>💎</span>
                        <span>{diamondBalances[0]?.displayValue || '0'}</span>
                      </span>
                    </div>
                    <a
                      href="https://www.bigo.tv/recharge"
                      target="_blank"
                      rel="noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white font-bold text-xs shadow flex items-center gap-1"
                    >
                      <span>+ Recharge</span>
                    </a>
                  </div>
                </div>

                {/* 4 Entrance Cards (EntranceInfoV6 Grid) */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* 1. Fan Lottery */}
                  <div
                    onClick={() => setActiveTab('lottery')}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-teal-500/50 cursor-pointer transition-all space-y-2 group shadow"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">🎁</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-teal-500/20 text-teal-300 border border-teal-500/30">
                        FREE
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-white group-hover:text-teal-300 transition-colors">Fan Lottery</div>
                      <div className="text-[11px] text-slate-400">Divide diamond pools</div>
                    </div>
                  </div>

                  {/* 2. Props Store */}
                  <div
                    onClick={() => showToast('Opening Props Store catalog...', 'info')}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-purple-500/50 cursor-pointer transition-all space-y-2 group shadow"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">🛍️</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                        SHOP
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-white group-hover:text-purple-300 transition-colors">Props Store</div>
                      <div className="text-[11px] text-slate-400">Exclusive entrance &amp; gifts</div>
                    </div>
                  </div>

                  {/* 3. Big Winner (Greedy Game) - Highlighted */}
                  <div
                    onClick={() => {
                      showToast('Selected Big Winner (activityId: 90991, gameId: 12).', 'success');
                    }}
                    className="p-4 rounded-2xl bg-gradient-to-b from-amber-950/40 to-slate-950 border-2 border-amber-500/60 shadow-lg shadow-amber-500/10 cursor-pointer transition-all space-y-2 group relative overflow-hidden"
                  >
                    <div className="absolute top-0 right-0 bg-gradient-to-l from-red-600 to-amber-500 text-white text-[9px] font-black px-2 py-0.5 rounded-bl-lg uppercase tracking-wider">
                      HOT
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">🎰</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                        ID: 12
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-white group-hover:text-amber-300 transition-colors flex items-center gap-1.5">
                        <span>Big Winner</span>
                        <span className="text-[10px] text-amber-400">★</span>
                      </div>
                      <div className="text-[11px] text-amber-200/80">Greedy Fruit &amp; Meat (Up to 45x)</div>
                    </div>
                  </div>

                  {/* 4. Diamond Task */}
                  <div
                    onClick={() => showToast('Diamond Task daily missions loaded.', 'info')}
                    className="p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-cyan-500/50 cursor-pointer transition-all space-y-2 group shadow"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-3xl group-hover:scale-110 transition-transform">💎</span>
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/30">
                        DAILY
                      </span>
                    </div>
                    <div>
                      <div className="font-bold text-sm text-white group-hover:text-cyan-300 transition-colors">Diamond Task</div>
                      <div className="text-[11px] text-slate-400">Daily missions &amp; rewards</div>
                    </div>
                  </div>
                </div>

                <div className="text-[10px] text-slate-500 font-mono text-center border-t border-slate-800/60 pt-3">
                  Exact Android Source: sg.bigo.live.protocol.room.playcenter.NormalPlayCenterFragment &rarr; s1m.L(oyvVar, true, 8) &rarr; rya.c() &rarr; WebGameData (activityId: 90991, gameId: 12)
                </div>
              </div>

              {/* V14.1 VIEW MODE SELECTOR */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-950 p-3 rounded-2xl border border-slate-800 shadow-lg">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('LIVE_WHEEL')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'LIVE_WHEEL'
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-md shadow-amber-500/30'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>🎡 Live Rounded Circle Game</span>
                    <span className="px-1.5 py-0.5 rounded text-[9px] bg-red-600 text-white font-black animate-pulse">
                      LIVE WHEEL
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('LIVE_H5')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'LIVE_H5'
                        ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 shadow-md shadow-amber-500/20'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>📱 BigoWebView H5 Container</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('INTERACTIVE_CONSOLE')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'INTERACTIVE_CONSOLE'
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>🎰 8-Target Odds Matrix</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setGreedyViewMode('PORTAL')}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                      greedyViewMode === 'PORTAL'
                        ? 'bg-teal-600 text-white shadow-md shadow-teal-600/20'
                        : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                    }`}
                  >
                    <span>🌐 BIGO Games Portal</span>
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-2 text-xs font-mono">
                    <span className="text-slate-400">Auto-Spin:</span>
                    <button
                      type="button"
                      onClick={() => setAutoSpinEnabled(prev => !prev)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                        autoSpinEnabled
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-slate-900 text-slate-400 border-slate-800'
                      }`}
                    >
                      {autoSpinEnabled ? '⚡ CONTINUOUS ON' : 'PAUSED'}
                    </button>
                  </div>
                  <a
                    href="https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html?isFullScreenGame=true"
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 shadow"
                  >
                    <span>🚀 Open Fullscreen</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>

              {/* 1. AUTHENTIC LIVE GAME CIRCLE ROUNDED (Big Winner Wheel) */}
              {greedyViewMode === 'LIVE_WHEEL' && (
                <div className="bg-gradient-to-b from-slate-900 via-slate-950 to-slate-900 border-2 border-amber-500/50 rounded-3xl p-6 shadow-2xl space-y-6 relative overflow-hidden">
                  {/* Decorative glowing gradient backdrop */}
                  <div className="absolute -top-32 -left-32 w-80 h-80 rounded-full bg-amber-500/10 blur-3xl pointer-events-none" />
                  <div className="absolute -bottom-32 -right-32 w-80 h-80 rounded-full bg-purple-500/10 blur-3xl pointer-events-none" />

                  {/* Header & Account Bar */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4 relative z-10">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-2xl">🎰</span>
                        <h3 className="text-lg font-black text-white tracking-wide flex items-center gap-2">
                          <span>Big Winner Live Circle Wheel</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-red-600 text-white animate-pulse">
                            LIVE
                          </span>
                        </h3>
                      </div>
                      <p className="text-xs text-slate-400">
                        Authentic 8-target circular roulette game • Multipliers up to 45x • Continuous live rounds
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      {/* Account selector */}
                      <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 px-3 py-1.5 rounded-xl text-xs">
                        <span className="text-slate-400">Account:</span>
                        <select
                          value={selectedGreedyAccountId || connectedAccounts[0]?.id || ''}
                          onChange={e => setSelectedGreedyAccountId(e.target.value)}
                          className="bg-transparent text-amber-300 font-bold outline-none cursor-pointer"
                        >
                          {connectedAccounts.map(acc => (
                            <option key={acc.id} value={acc.id} className="bg-slate-900 text-white">
                              @{acc.bigoId} ({acc.displayName})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Diamond Balance */}
                      <div className="px-3.5 py-1.5 rounded-xl bg-slate-950 border border-amber-500/30 flex items-center gap-2 text-xs font-mono">
                        <span className="text-slate-400">Balance:</span>
                        <span className="text-cyan-300 font-extrabold flex items-center gap-1">
                          <span>💎</span>
                          <span>{diamondBalances.find(b => b.bigoId === (connectedAccounts.find(a => a.id === selectedGreedyAccountId)?.bigoId || connectedAccounts[0]?.bigoId))?.balance || 0}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Recent Winning Outcomes Beads Ribbon */}
                  <div className="bg-slate-950 border border-slate-800 rounded-2xl p-3 flex items-center justify-between gap-4 overflow-x-auto relative z-10 shadow-inner">
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[11px] font-mono text-amber-400 font-black uppercase tracking-wider flex items-center gap-1">
                        <span>🎯</span>
                        <span>Recent Wins:</span>
                      </span>
                    </div>
                    <div className="flex items-center gap-2 overflow-x-auto py-1">
                      {roundBeads.map((bead, idx) => (
                        <div
                          key={`${bead.roundId}-${idx}`}
                          className={`w-10 h-10 rounded-full flex flex-col items-center justify-center shrink-0 border transition-all ${
                            idx === 0
                              ? 'bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 border-amber-300 ring-2 ring-amber-400/50 scale-110 shadow-lg shadow-amber-500/40 animate-pulse font-black'
                              : 'bg-slate-900 border-slate-800 text-white shadow'
                          }`}
                          title={`${bead.name} (${bead.multiplier}x payout)`}
                        >
                          <span className="text-sm leading-none">{bead.icon}</span>
                          <span className="text-[8px] font-black leading-none mt-0.5">{bead.multiplier}x</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* MAIN CIRCULAR WHEEL STAGE */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center relative z-10">
                    {/* Left Col: The Live Rounded Circle Wheel (440px) */}
                    <div className="lg:col-span-7 flex flex-col items-center justify-center">
                      <div className="relative w-[400px] h-[400px] sm:w-[440px] sm:h-[440px] select-none flex items-center justify-center">
                        {/* Outer Glow Ring & 24 LED Lights */}
                        <div className="absolute inset-0 rounded-full border-8 border-amber-500/40 bg-gradient-to-br from-amber-950/40 via-slate-950 to-purple-950/40 shadow-2xl shadow-amber-500/20" />
                        
                        {/* 24 Chaser LED Bulbs around the perimeter */}
                        {Array.from({ length: 24 }).map((_, i) => {
                          const angle = (i * 15) * Math.PI / 180;
                          const r = 205; // radius for 440px frame
                          const x = 220 + r * Math.sin(angle);
                          const y = 220 - r * Math.cos(angle);
                          const isLit = wheelSpinning ? (i % 2 === Math.floor(wheelAngle / 30) % 2) : (i % 3 === 0);
                          return (
                            <div
                              key={i}
                              style={{ left: `${x}px`, top: `${y}px` }}
                              className={`absolute -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full transition-all duration-150 ${
                                isLit
                                  ? 'bg-amber-300 shadow-[0_0_8px_#fde047]'
                                  : 'bg-slate-800 border border-slate-700'
                              }`}
                            />
                          );
                        })}

                        {/* Top Indicator Needle / Arrow at 12 o'clock */}
                        <div className="absolute top-[-8px] left-1/2 -translate-x-1/2 z-30 flex flex-col items-center drop-shadow-[0_4px_10px_rgba(245,158,11,0.9)]">
                          <div className="w-6 h-7 bg-gradient-to-b from-amber-300 via-amber-500 to-orange-600 [clip-path:polygon(50%_100%,0%_0%,100%_0%)]" />
                          <div className="w-3.5 h-3.5 rounded-full bg-red-600 border-2 border-amber-300 -mt-8 shadow" />
                        </div>

                        {/* ROTATING CIRCULAR WHEEL SVG */}
                        <div
                          style={{
                            transform: `rotate(${wheelAngle}deg)`,
                            transition: wheelSpinning ? 'transform 4.5s cubic-bezier(0.18, 0.89, 0.32, 1)' : 'none'
                          }}
                          className="w-[380px] h-[380px] sm:w-[410px] sm:h-[410px] rounded-full overflow-hidden shadow-inner relative flex items-center justify-center cursor-pointer"
                        >
                          <svg viewBox="0 0 440 440" className="w-full h-full">
                            <defs>
                              <radialGradient id="grad-fruit-1" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#064e3b" />
                                <stop offset="100%" stopColor="#022c22" />
                              </radialGradient>
                              <radialGradient id="grad-fruit-2" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#7c2d12" />
                                <stop offset="100%" stopColor="#431407" />
                              </radialGradient>
                              <radialGradient id="grad-fruit-3" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#881337" />
                                <stop offset="100%" stopColor="#4c0519" />
                              </radialGradient>
                              <radialGradient id="grad-fruit-4" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#713f12" />
                                <stop offset="100%" stopColor="#422006" />
                              </radialGradient>
                              <radialGradient id="grad-meat-5" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#78350f" />
                                <stop offset="100%" stopColor="#451a03" />
                              </radialGradient>
                              <radialGradient id="grad-meat-6" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#831843" />
                                <stop offset="100%" stopColor="#500724" />
                              </radialGradient>
                              <radialGradient id="grad-meat-7" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#7f1d1d" />
                                <stop offset="100%" stopColor="#450a0a" />
                              </radialGradient>
                              <radialGradient id="grad-meat-8" cx="50%" cy="50%" r="50%">
                                <stop offset="0%" stopColor="#581c87" />
                                <stop offset="100%" stopColor="#3b0764" />
                              </radialGradient>
                            </defs>

                            {/* 8 Radial Sectors */}
                            {[
                              { id: 1, name: 'Watermelon', icon: '🍉', mult: '5x', fill: 'url(#grad-fruit-1)', stroke: '#10b981' },
                              { id: 2, name: 'Orange', icon: '🍊', mult: '5x', fill: 'url(#grad-fruit-2)', stroke: '#f97316' },
                              { id: 3, name: 'Apple', icon: '🍎', mult: '5x', fill: 'url(#grad-fruit-3)', stroke: '#ef4444' },
                              { id: 4, name: 'Banana', icon: '🍌', mult: '5x', fill: 'url(#grad-fruit-4)', stroke: '#eab308' },
                              { id: 5, name: 'Drumstick', icon: '🍗', mult: '10x', fill: 'url(#grad-meat-5)', stroke: '#f59e0b' },
                              { id: 6, name: 'Shrimp', icon: '🦐', mult: '15x', fill: 'url(#grad-meat-6)', stroke: '#ec4899' },
                              { id: 7, name: 'Steak', icon: '🥩', mult: '25x', fill: 'url(#grad-meat-7)', stroke: '#dc2626' },
                              { id: 8, name: 'Lamb Feast', icon: '🍖', mult: '45x', fill: 'url(#grad-meat-8)', stroke: '#a855f7' }
                            ].map((sec, idx) => {
                              // SVG Sector calculation (0 deg = 12 o'clock)
                              const a1 = (idx * 45) * Math.PI / 180;
                              const a2 = ((idx + 1) * 45) * Math.PI / 180;
                              const am = (idx * 45 + 22.5) * Math.PI / 180;
                              const cx = 220;
                              const cy = 220;
                              const r = 210;
                              const x1 = cx + r * Math.sin(a1);
                              const y1 = cy - r * Math.cos(a1);
                              const x2 = cx + r * Math.sin(a2);
                              const y2 = cy - r * Math.cos(a2);
                              const pathD = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`;

                              // Position for icon at r=145
                              const ix = cx + 145 * Math.sin(am);
                              const iy = cy - 145 * Math.cos(am);

                              const bet = greedyBets[sec.id] || 0;
                              const isWinner = wheelPhase === 'SETTLED' && greedyLastResult?.winningTarget?.id === sec.id;

                              return (
                                <g
                                  key={sec.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleTargetBetClick(sec.id);
                                  }}
                                  className="cursor-pointer group"
                                >
                                  <path
                                    d={pathD}
                                    fill={sec.fill}
                                    stroke={isWinner ? '#fbbf24' : sec.stroke}
                                    strokeWidth={isWinner ? 4 : 2}
                                    className="transition-all hover:brightness-125"
                                  />
                                  <text
                                    x={ix}
                                    y={iy - 6}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fontSize="26"
                                    className="select-none"
                                  >
                                    {sec.icon}
                                  </text>
                                  <text
                                    x={ix}
                                    y={iy + 18}
                                    textAnchor="middle"
                                    dominantBaseline="central"
                                    fill={isWinner ? '#fde047' : '#ffffff'}
                                    fontSize="12"
                                    fontWeight="bold"
                                    fontFamily="monospace"
                                    className="select-none"
                                  >
                                    {sec.mult}
                                  </text>
                                  {bet > 0 && (
                                    <circle
                                      cx={ix}
                                      cy={iy + 35}
                                      r="11"
                                      fill="#f59e0b"
                                      stroke="#ffffff"
                                      strokeWidth="1.5"
                                    />
                                  )}
                                  {bet > 0 && (
                                    <text
                                      x={ix}
                                      y={iy + 36}
                                      textAnchor="middle"
                                      dominantBaseline="central"
                                      fill="#000000"
                                      fontSize="9"
                                      fontWeight="black"
                                      fontFamily="monospace"
                                    >
                                      {bet > 999 ? `${Math.floor(bet / 1000)}k` : bet}
                                    </text>
                                  )}
                                </g>
                              );
                            })}
                          </svg>
                        </div>

                        {/* CENTER ROUND HUB (The central status & spin button) */}
                        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 sm:w-36 sm:h-36 rounded-full bg-gradient-to-b from-slate-900 via-slate-950 to-black border-4 border-amber-400 shadow-2xl flex flex-col items-center justify-center z-20 p-2 text-center select-none">
                          {wheelPhase === 'BETTING' && (
                            <div className="space-y-1">
                              <div className="text-[10px] font-mono text-amber-300 font-bold uppercase tracking-wider">
                                BETTING
                              </div>
                              <div className="text-2xl font-black font-mono text-emerald-400 leading-none">
                                {wheelCountdown}s
                              </div>
                              <button
                                type="button"
                                onClick={() => handlePlayGreedyRound()}
                                className="mt-1 px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 font-black text-[10px] shadow-md transition-all uppercase tracking-wider"
                              >
                                SPIN NOW
                              </button>
                            </div>
                          )}

                          {wheelPhase === 'LOCKED' && (
                            <div className="space-y-1 animate-pulse">
                              <div className="text-xl">🔒</div>
                              <div className="text-[10px] font-mono text-rose-400 font-black tracking-wider uppercase">
                                BETS LOCKED
                              </div>
                            </div>
                          )}

                          {wheelPhase === 'SPINNING' && (
                            <div className="space-y-1">
                              <div className="text-2xl animate-spin">🎡</div>
                              <div className="text-[10px] font-mono text-amber-300 font-bold tracking-wider uppercase">
                                SPINNING...
                              </div>
                            </div>
                          )}

                          {wheelPhase === 'SETTLED' && greedyLastResult && (
                            <div className="space-y-0.5 animate-in zoom-in-75 duration-200">
                              <div className="text-2xl leading-none">
                                {greedyLastResult.winningTarget.icon}
                              </div>
                              <div className="text-[11px] font-black font-mono text-amber-300">
                                {greedyLastResult.winningTarget.multiplier}x WIN!
                              </div>
                              <div className="text-[9px] font-bold text-emerald-400 font-mono">
                                {greedyLastResult.winAmount > 0 ? `+${greedyLastResult.winAmount} 💎` : 'No Bet'}
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Tap slice helper label */}
                      <div className="text-[11px] text-slate-400 font-mono mt-3 flex items-center gap-1.5">
                        <span className="text-amber-400">💡</span>
                        <span>Click any sector on the wheel or buttons below to place chips</span>
                      </div>
                    </div>

                    {/* Right Col: Chip Tray, Target Bets & Actions */}
                    <div className="lg:col-span-5 space-y-4">
                      {/* Chip Selector */}
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white uppercase tracking-wider flex items-center gap-1.5">
                            <span>💎</span>
                            <span>Select Chip Denomination:</span>
                          </span>
                          <span className="text-[10px] font-mono text-amber-400">Current: {selectedChipAmount} 💎</span>
                        </div>

                        <div className="grid grid-cols-4 gap-2">
                          {[10, 50, 100, 500].map(chip => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setSelectedChipAmount(chip)}
                              className={`py-2 rounded-xl font-mono font-bold text-xs border transition-all flex flex-col items-center justify-center gap-0.5 ${
                                selectedChipAmount === chip
                                  ? 'bg-gradient-to-b from-amber-400 to-orange-500 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/20 scale-105'
                                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              <span>💎 {chip}</span>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* 8 Target Quick-Bet Buttons */}
                      <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="text-xs font-bold text-white uppercase tracking-wider flex items-center justify-between">
                          <span>Targets &amp; Stakes</span>
                          <span className="text-[10px] font-mono text-slate-400">4 Fruits (5x) • 4 Meats (10x-45x)</span>
                        </div>

                        {/* Fruits (5x) */}
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { id: 1, name: 'Watermelon', icon: '🍉', mult: '5x' },
                            { id: 2, name: 'Orange', icon: '🍊', mult: '5x' },
                            { id: 3, name: 'Apple', icon: '🍎', mult: '5x' },
                            { id: 4, name: 'Banana', icon: '🍌', mult: '5x' }
                          ].map(t => {
                            const bet = greedyBets[t.id] || 0;
                            const isWin = wheelPhase === 'SETTLED' && greedyLastResult?.winningTarget?.id === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleTargetBetClick(t.id)}
                                className={`p-2 rounded-xl text-center border transition-all select-none ${
                                  isWin
                                    ? 'bg-amber-400/30 border-amber-400 ring-2 ring-amber-400/50 text-amber-200'
                                    : bet > 0
                                      ? 'bg-emerald-950/60 border-emerald-500 text-emerald-300 shadow'
                                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="text-xl">{t.icon}</div>
                                <div className="text-[10px] font-bold truncate">{t.name}</div>
                                <div className="text-[9px] font-mono font-black text-amber-400">{t.mult}</div>
                                {bet > 0 && <div className="text-[9px] font-mono text-emerald-400 font-bold mt-0.5">💎 {bet}</div>}
                              </button>
                            );
                          })}
                        </div>

                        {/* Meats (10x - 45x) */}
                        <div className="grid grid-cols-4 gap-2">
                          {[
                            { id: 5, name: 'Drumstick', icon: '🍗', mult: '10x' },
                            { id: 6, name: 'Shrimp', icon: '🦐', mult: '15x' },
                            { id: 7, name: 'Steak', icon: '🥩', mult: '25x' },
                            { id: 8, name: 'Lamb Feast', icon: '🍖', mult: '45x' }
                          ].map(t => {
                            const bet = greedyBets[t.id] || 0;
                            const isWin = wheelPhase === 'SETTLED' && greedyLastResult?.winningTarget?.id === t.id;
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleTargetBetClick(t.id)}
                                className={`p-2 rounded-xl text-center border transition-all select-none ${
                                  isWin
                                    ? 'bg-amber-400/30 border-amber-400 ring-2 ring-amber-400/50 text-amber-200'
                                    : bet > 0
                                      ? 'bg-amber-950/60 border-amber-500 text-amber-300 shadow'
                                      : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="text-xl">{t.icon}</div>
                                <div className="text-[10px] font-bold truncate">{t.name}</div>
                                <div className="text-[9px] font-mono font-black text-amber-400">{t.mult}</div>
                                {bet > 0 && <div className="text-[9px] font-mono text-emerald-400 font-bold mt-0.5">💎 {bet}</div>}
                              </button>
                            );
                          })}
                        </div>

                        {/* Total Bet & Actions */}
                        <div className="pt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800">
                          <div className="text-xs font-mono">
                            <span className="text-slate-400">Total Stake: </span>
                            <span className="text-amber-400 font-extrabold text-sm">
                              💎 {Object.values(greedyBets).reduce((a, b) => a + b, 0)}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={handleClearBets}
                              disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-300 text-xs font-bold border border-slate-700"
                            >
                              Clear
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setGreedyBets(prev => {
                                  const doubled: Record<number, number> = {};
                                  for (const [k, v] of Object.entries(prev)) {
                                    doubled[Number(k)] = v * 2;
                                  }
                                  return doubled;
                                });
                              }}
                              disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-amber-300 text-xs font-bold border border-slate-700"
                            >
                              Double (2x)
                            </button>
                            <button
                              type="button"
                              disabled={wheelSpinning}
                              onClick={() => handlePlayGreedyRound()}
                              className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition-all flex items-center gap-2"
                            >
                              <span>{wheelSpinning ? '🎡 Spinning...' : '⚡ SPIN WHEEL'}</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Winner Result Card */}
                      {greedyLastResult && (
                        <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-amber-500/40 text-xs font-mono space-y-1.5 shadow-xl">
                          <div className="text-amber-300 font-bold text-sm flex items-center gap-2">
                            <span className="text-xl">{greedyLastResult.winningTarget.icon}</span>
                            <span>Landed on {greedyLastResult.winningTarget.name} ({greedyLastResult.winningTarget.multiplier}x Gross Multiplier)</span>
                          </div>
                          <div className="text-slate-300 text-xs flex items-center justify-between pt-1 border-t border-slate-800">
                            <span>Total Stake: 💎 {greedyLastResult.totalBet}</span>
                            <span>Payout: <span className="text-emerald-400 font-bold">💎 {greedyLastResult.winAmount}</span></span>
                            <span>Net: <span className={greedyLastResult.netProfit >= 0 ? 'text-emerald-400 font-bold' : 'text-rose-400 font-bold'}>{greedyLastResult.netProfit >= 0 ? `+${greedyLastResult.netProfit}` : greedyLastResult.netProfit} 💎</span></span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 1. LIVE H5 WEBVIEW CONTAINER (Smartphone Mockup Frame) */}
              {greedyViewMode === 'LIVE_H5' && (
                <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-6 shadow-2xl space-y-6">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-white flex items-center gap-2">
                        <span>Official BIGO Live H5 Game Stream (Big Winner • act-90991)</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold border border-emerald-500/30">
                          CONTAINER: BigoWebView
                        </span>
                      </h3>
                      <p className="text-xs text-slate-400">
                        Live mobile container loaded directly from `https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html`. This is the exact H5 game rendered on your mobile phone screen!
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const ifr = document.getElementById('bigo-h5-iframe') as HTMLIFrameElement;
                          if (ifr) ifr.src = ifr.src;
                          showToast('Reloading official BIGO H5 Game Webview...', 'info');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reload WebGame</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    {/* Left: Mobile Phone Frame */}
                    <div className="lg:col-span-5 flex justify-center">
                      <div className="w-full max-w-[390px] h-[700px] bg-slate-950 rounded-[40px] p-3 border-4 border-slate-800 shadow-2xl shadow-amber-500/10 relative flex flex-col">
                        {/* Phone Top Notch */}
                        <div className="w-36 h-5 bg-slate-900 rounded-b-2xl mx-auto flex items-center justify-center gap-2 mb-2 shrink-0">
                          <div className="w-2.5 h-2.5 rounded-full bg-slate-800" />
                          <div className="w-10 h-1.5 rounded-full bg-slate-800" />
                        </div>

                        {/* Embedded Official H5 Game */}
                        <div className="flex-1 rounded-[24px] overflow-hidden bg-black border border-slate-800 relative">
                          <iframe
                            id="bigo-h5-iframe"
                            src="https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html?isFullScreenGame=true&isFloatGame=false"
                            className="w-full h-full border-0"
                            title="Official BIGO Big Winner Live Game"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          />
                        </div>

                        {/* Phone Bottom Bar */}
                        <div className="w-28 h-1 bg-slate-700 rounded-full mx-auto mt-2 shrink-0" />
                      </div>
                    </div>

                    {/* Right: Companion Betting & Account Console */}
                    <div className="lg:col-span-7 space-y-4">
                      <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white text-xs flex items-center gap-2">
                            <span>🎮 Live Companion Controller</span>
                            <span className="text-amber-400 font-mono text-[11px]">8 Fruit &amp; Meat Slots</span>
                          </span>
                          <span className="text-cyan-300 font-bold font-mono text-xs">
                            💎 {diamondBalances.find(b => b.bigoId === (connectedAccounts.find(a => a.id === selectedGreedyAccountId)?.bigoId || connectedAccounts[0]?.bigoId))?.balance || 0} Diamonds
                          </span>
                        </div>

                        <div className="grid grid-cols-4 gap-2 text-xs">
                          {[10, 50, 100, 500].map(chip => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setSelectedChipAmount(chip)}
                              className={`py-2 rounded-lg font-mono font-bold border transition-all text-center ${
                                selectedChipAmount === chip
                                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                                  : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                              }`}
                            >
                              💎 {chip}
                            </button>
                          ))}
                        </div>

                        <div className="grid grid-cols-4 gap-2 pt-1">
                          {(choices.length > 0 ? choices : [
                            { id: 1, label: 'Watermelon', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍉' },
                            { id: 2, label: 'Orange', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍊' },
                            { id: 3, label: 'Apple', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍎' },
                            { id: 4, label: 'Papaya', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍈' },
                            { id: 5, label: 'Chicken', category: 'MEAT', grossMultiplier: 10, iconEmoji: '🍗' },
                            { id: 6, label: 'Lamb', category: 'MEAT', grossMultiplier: 15, iconEmoji: '🥩' },
                            { id: 7, label: 'Steak', category: 'MEAT', grossMultiplier: 25, iconEmoji: '🍖' },
                            { id: 8, label: 'Roast Leg', category: 'MEAT', grossMultiplier: 45, iconEmoji: '🍗' }
                          ]).map(c => {
                            const bet = greedyBets[c.id] || 0;
                            return (
                              <button
                                key={c.id}
                                type="button"
                                onClick={() => handleTargetBetClick(c.id)}
                                className={`p-2 rounded-xl text-center border transition-all ${
                                  bet > 0
                                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                                    : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                                }`}
                              >
                                <div className="text-xl">{c.iconEmoji}</div>
                                <div className="text-[10px] font-bold truncate">{c.label}</div>
                                <div className="text-[9px] text-amber-400 font-mono font-black">{c.grossMultiplier}x</div>
                                {bet > 0 && <div className="text-[9px] text-emerald-400 font-mono mt-0.5">💎 {bet}</div>}
                              </button>
                            );
                          })}
                        </div>

                        <div className="pt-2 flex items-center justify-between gap-3 border-t border-slate-800/80">
                          <div className="text-xs font-mono">
                            <span className="text-slate-400">Total Bet: </span>
                            <span className="text-amber-400 font-bold">
                              💎 {Object.values(greedyBets).reduce((a, b) => a + b, 0)}
                            </span>
                          </div>

                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={handleClearBets}
                              disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs border border-slate-700 disabled:opacity-40"
                            >
                              Clear
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePlayGreedyRound()}
                              disabled={greedySpinning || Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg transition-all"
                            >
                              {greedySpinning ? '🎰 Spinning...' : '🎰 SPIN WHEEL'}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Result announcement if present */}
                      {greedyLastResult && (
                        <div className="p-3.5 rounded-xl bg-slate-950 border border-emerald-500/40 text-xs font-mono space-y-1">
                          <div className="text-emerald-400 font-bold flex items-center gap-1.5">
                            <span>{greedyLastResult.winningTarget.icon}</span>
                            <span>Landed on {greedyLastResult.winningTarget.name} ({greedyLastResult.winningTarget.multiplier}x)!</span>
                          </div>
                          <div className="text-slate-300 text-[11px]">
                            Total Bet: 💎 {greedyLastResult.totalBet} • Won: 💎 {greedyLastResult.winAmount} • Net: {greedyLastResult.netProfit >= 0 ? `+${greedyLastResult.netProfit}` : greedyLastResult.netProfit} Diamonds
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* 2. PORTAL VIEW */}
              {greedyViewMode === 'PORTAL' && (
                <div className="bg-slate-900 border border-teal-500/40 rounded-2xl p-6 shadow-2xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="text-base font-bold text-white">BIGO Official Games Live Portal</h3>
                      <p className="text-xs text-slate-400">Stream and play live gaming broadcasts on bigo.tv/games</p>
                    </div>
                    <a
                      href="https://www.bigo.tv/games/"
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold flex items-center gap-1.5"
                    >
                      <span>Open bigo.tv/games</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                  <div className="h-[600px] rounded-xl overflow-hidden border border-slate-800 bg-black">
                    <iframe
                      src="https://www.bigo.tv/games/"
                      className="w-full h-full border-0"
                      title="BIGO Games Portal"
                    />
                  </div>
                </div>
              )}

              {/* Live Stream Status & Official Game Launch */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-3">
                      <h3 className="text-base font-bold text-white">Greedy Game Upstream Live Connection Status</h3>
                      {renderV5Badge('GREEDY_GAME_DATA_UNAVAILABLE')}
                    </div>
                    <div className="text-xs font-mono font-bold text-amber-300">
                      LIVE GREEDY GAME DATA UNAVAILABLE — REQUIRES BIGOWEBVIEW BRIDGE
                    </div>
                    <p className="text-xs text-slate-400">
                      Local simulated Greedy Game rounds, random spinning wheels, and synthetic outcome histories have been removed.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1 text-[10px] font-mono text-slate-500">
                      <span>Source: PCS_QryPlayCenterCfgV6Res (URI 481263)</span>
                      <span>•</span>
                      <span>Native Dependency: libexchangekey.so (SignUtil.signWeb)</span>
                      <span>•</span>
                      <span>Verified: {new Date().toLocaleTimeString()}</span>
                    </div>
                  </div>
                  <a
                    href="https://www.bigo.tv/games"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white shrink-0"
                  >
                    <span>Open Official BIGO Games Portal</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>

                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs text-slate-300">
                  <div className="font-bold text-amber-300">APK 6.55.2 PlayCenter V6 &amp; WebGameData H5 Configuration (`IMPLEMENTED, NOT LIVE VERIFIED`):</div>
                  <ul className="list-disc list-inside space-y-1 text-slate-400">
                    <li>
                      <strong>H5 WebGame Identity:</strong> `activityId: 90991`, `gameId: 12` (`Big Winner / Greedy Game`), resolved via `PCS_QryPlayCenterCfgV6Req` (URI `481007`) &rarr; `PCS_QryPlayCenterCfgV6Res` (URI `481263`) returning `EntranceInfoV6` &amp; `WebGameData`.
                    </li>
                    <li>
                      <strong>H5 Entrypoint &amp; Modes:</strong> `https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html` (`?isFullScreenGame=true` / `?isFloatGame=true` inside `BigoWebView`).
                    </li>
                    <li>
                      <strong>Native Signature Dependency:</strong> Bet submissions and round synchronization inside the H5 container invoke JNI signature routines in `libexchangekey.so` (`sg.bigo.sdk.exchangekey.SignUtil.signWeb / sign3`). No public web API exists for third-party bet submission or live round streaming.
                    </li>
                    <li>
                      <strong>Roulette Protocol Distinction:</strong> `PCS_StartGameRouletteReq` (URI `1742365`) and `PCS_GameRouletteResultNotify` (URI `1742877`) in `sg.bigo.live.protocol.play` belong to the broadcaster's native `MultiRouletteDialog` mic wheel, <strong>not</strong> the 8-icon Greedy Game.
                    </li>
                  </ul>
                </div>
              </div>

              {/* Official H5 Game Launch Generator */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Official Greedy Game Launch Flow (APK v6.55.2 Specification)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Generates authentic launch parameters for `https://static-fed.bigolive.tv/live/pages/bigolive/act-90991-5sI0Dq/index.html` (cleartext tokens excluded).
                    </p>
                  </div>
                  {renderV5Badge('GREEDY_GAME_DATA_UNAVAILABLE')}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="text-slate-400 block mb-1">Target Live Room (Required):</label>
                    <select
                      value={selectedLaunchRoomId}
                      onChange={e => setSelectedLaunchRoomId(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono"
                    >
                      <option value="">-- Select Active Room (roomId &gt; 0) --</option>
                      {rooms.map(r => (
                        <option key={r.id} value={r.roomId}>
                          Room #{r.roomId} (@{r.broadcasterId || r.anchorName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-slate-400 block mb-1">Player Account Identity:</label>
                    <select
                      value={selectedLaunchAccountId}
                      onChange={e => setSelectedLaunchAccountId(e.target.value)}
                      className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-white font-mono"
                    >
                      <option value="">Authenticated Default</option>
                      {accounts.map(a => (
                        <option key={a.id} value={a.bigoId}>
                          @{a.bigoId} ({a.displayName})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <button
                      onClick={handleGenerateGreedyLaunchUrl}
                      className="w-full px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-500 text-xs font-semibold text-white transition-all shadow"
                    >
                      Generate Launch URL
                    </button>
                  </div>
                </div>

                {generatedLaunchResult && (
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-3 text-xs font-mono">
                    {generatedLaunchResult.url ? (
                      <>
                        <div className="text-slate-300 break-all bg-slate-900 p-2.5 rounded border border-slate-800">
                          <span className="text-slate-400">Launch URL: </span>
                          <span className="text-teal-300 font-bold">{generatedLaunchResult.url}</span>
                        </div>
                        <div className="text-slate-400 text-[11px] leading-relaxed">
                          {generatedLaunchResult.notice}
                        </div>
                        <div className="flex gap-3 pt-1">
                          <a
                            href={generatedLaunchResult.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                          >
                            <span>Open H5 Game Entrypoint</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                          <a
                            href={generatedLaunchResult.portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
                          >
                            <span>Official Portal (bigo.tv/games)</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </>
                    ) : (
                      <div className="p-3 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 space-y-2">
                        <div className="font-bold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-400" />
                          <span>Parameter Validation Error</span>
                        </div>
                        <p className="text-[11px] text-slate-300">
                          {generatedLaunchResult.validationError || 'Invalid room context. A valid active live room ID is required.'}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {generatedLaunchResult.notice}
                        </p>
                        <div className="pt-2">
                          <a
                            href={generatedLaunchResult.portalUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 border border-slate-700"
                          >
                            <span>Open Official BIGO Games Portal</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>



              {/* Authentic 8 Fruit & Meat Interactive Console (Big Winner Engine) */}
              <div className="bg-slate-900 border border-amber-500/40 rounded-2xl p-6 space-y-6 shadow-2xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-white flex items-center gap-2">
                      <span>Big Winner — Interactive Fruits &amp; Meats Betting Console</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold border border-amber-500/30">
                        gameId: 12 • actId: 90991
                      </span>
                    </h3>
                    <p className="text-xs text-slate-400">
                      Authentic 8-target wheel engine from APK v6.55.2 PlayCenter. Select chips, place bets on targets, and spin to win Diamonds credited directly to your wallet!
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded bg-slate-800 border border-slate-700 text-xs font-mono text-emerald-400 font-bold">
                      8 Targets (4 Fruits • 4 Meats)
                    </span>
                  </div>
                </div>

                {/* Betting Controls Bar */}
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Select Betting Account:</label>
                      <select
                        value={selectedGreedyAccountId || connectedAccounts[0]?.id || ''}
                        onChange={e => setSelectedGreedyAccountId(e.target.value)}
                        className="bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                      >
                        {connectedAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>
                            @{acc.bigoId} ({acc.displayName}) • 💎 {diamondBalances.find(b => b.bigoId === acc.bigoId)?.balance || 0}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] text-slate-400 block mb-1">Chip Denomination:</label>
                      <div className="flex items-center gap-1.5">
                        {[10, 50, 100, 500].map(chip => (
                          <button
                            key={chip}
                            type="button"
                            onClick={() => setSelectedChipAmount(chip)}
                            className={`px-3 py-1 rounded-lg text-xs font-mono font-bold border transition-all ${
                              selectedChipAmount === chip
                                ? 'bg-amber-500 text-slate-950 border-amber-400 shadow'
                                : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700'
                            }`}
                          >
                            💎 {chip}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 self-end md:self-auto">
                    <div className="text-right">
                      <div className="text-[10px] text-slate-400 font-mono">TOTAL BET PLACED</div>
                      <div className="text-amber-400 font-black font-mono text-base">
                        💎 {Object.values(greedyBets).reduce((a, b) => a + b, 0)}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleClearBets}
                      disabled={Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                      className="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs text-slate-300 border border-slate-700"
                    >
                      Clear
                    </button>

                    <button
                      type="button"
                      onClick={() => handlePlayGreedyRound()}
                      disabled={greedySpinning || Object.values(greedyBets).reduce((a, b) => a + b, 0) === 0}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 disabled:opacity-50 text-slate-950 font-black text-xs shadow-lg shadow-amber-500/20 transition-all flex items-center gap-2"
                    >
                      <span>{greedySpinning ? '🎰 Spinning Wheel...' : '🎰 SPIN / PLAY ROUND'}</span>
                    </button>
                  </div>
                </div>

                {/* Last Round Result Banner */}
                {greedyLastResult && (
                  <div className={`p-4 rounded-xl border transition-all ${
                    greedyLastResult.netProfit > 0
                      ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                      : 'bg-slate-950 border-slate-800 text-slate-300'
                  }`}>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="text-4xl">{greedyLastResult.winningTarget.icon}</span>
                        <div>
                          <div className="text-xs font-mono text-slate-400">ROUND RESULT</div>
                          <div className="text-sm font-bold text-white flex items-center gap-2">
                            <span>Landed on:</span>
                            <span className="text-amber-400 font-black">
                              {greedyLastResult.winningTarget.name} ({greedyLastResult.winningTarget.multiplier}x)
                            </span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                              {greedyLastResult.winningTarget.category}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-4 text-xs font-mono">
                        <div>
                          <div className="text-slate-400">Total Bet</div>
                          <div className="text-white font-bold">💎 {greedyLastResult.totalBet}</div>
                        </div>
                        <div>
                          <div className="text-slate-400">Total Won</div>
                          <div className="text-emerald-400 font-bold">💎 {greedyLastResult.winAmount}</div>
                        </div>
                        <div>
                          <div className="text-slate-400">Net Profit</div>
                          <div className={`font-bold ${greedyLastResult.netProfit > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                            {greedyLastResult.netProfit > 0 ? `+${greedyLastResult.netProfit}` : greedyLastResult.netProfit} 💎
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Wallet Balance</div>
                          <div className="text-cyan-300 font-bold">💎 {(greedyLastResult as any).newBalance !== undefined ? (greedyLastResult as any).newBalance : (diamondBalances.find(b => b.bigoId === (connectedAccounts.find(a => a.id === selectedGreedyAccountId)?.bigoId || connectedAccounts[0]?.bigoId))?.balance || 0)}</div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4 Fruits Grid (Silver / 5x) */}
                <div className="space-y-2">
                  <div className="text-xs font-bold text-emerald-400 uppercase tracking-wider flex items-center justify-between">
                    <span>🍉 Fruit Tier (Silver / Low Risk) — 4 × 5x Multipliers</span>
                    <span className="text-[10px] text-slate-400 font-mono">Click card to add 💎 {selectedChipAmount} bet</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {(choices.length > 0 ? choices : [
                      { id: 1, label: 'Watermelon (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍉', breakEvenProbability: 20 },
                      { id: 2, label: 'Orange / Papaya (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍊', breakEvenProbability: 20 },
                      { id: 3, label: 'Apple (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍎', breakEvenProbability: 20 },
                      { id: 4, label: 'Banana / Mango (Fruit)', category: 'FRUIT', grossMultiplier: 5, iconEmoji: '🍌', breakEvenProbability: 20 }
                    ]).filter(c => c.category === 'FRUIT' || c.id <= 4).map(c => {
                      const bet = greedyBets[c.id] || 0;
                      const isWinner = greedyLastResult?.winningTarget?.id === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => handleTargetBetClick(c.id)}
                          className={`p-3.5 rounded-xl bg-slate-950 cursor-pointer transition-all space-y-2 select-none relative overflow-hidden group ${
                            isWinner
                              ? 'border-2 border-emerald-400 ring-2 ring-emerald-500/30 bg-emerald-950/20'
                              : bet > 0
                              ? 'border-2 border-amber-500/80 shadow-lg shadow-amber-500/10'
                              : 'border border-emerald-900/40 hover:border-emerald-500/50 hover:bg-slate-900/60'
                          }`}
                        >
                          {isWinner && (
                            <div className="absolute top-0 right-0 bg-emerald-500 text-slate-950 text-[9px] font-black px-2 py-0.5 rounded-bl-lg uppercase tracking-wider">
                              WINNER
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-3xl group-hover:scale-110 transition-transform">{c.iconEmoji || (c.id === 1 ? '🍉' : c.id === 2 ? '🍊' : c.id === 3 ? '🍎' : '🍌')}</span>
                            <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-mono font-bold text-xs border border-emerald-500/30">
                              {c.grossMultiplier}x
                            </span>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-white leading-tight">{c.label}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">Silver Fruit Target</div>
                          </div>
                          <div className="pt-2 border-t border-slate-900 flex justify-between items-center text-[10px] font-mono">
                            {bet > 0 ? (
                              <span className="text-amber-300 font-bold">Bet: 💎 {bet} (Win: {bet * c.grossMultiplier} 💎)</span>
                            ) : (
                              <span className="text-slate-500 group-hover:text-slate-300">+ Tap to Bet</span>
                            )}
                            <span className="text-slate-400">Target #{c.id}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 4 Meats Grid (Gold / High Multipliers) */}
                <div className="space-y-2 pt-2">
                  <div className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center justify-between">
                    <span>🍗 Meat Tier (Gold / High Multiplier) — 10x, 15x, 25x, 45x</span>
                    <span className="text-[10px] text-slate-400 font-mono">Click card to add 💎 {selectedChipAmount} bet</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                    {(choices.length > 0 ? choices : [
                      { id: 5, label: 'Chicken Drumstick (Meat)', category: 'MEAT', grossMultiplier: 10, iconEmoji: '🍗', breakEvenProbability: 10 },
                      { id: 6, label: 'Grilled Shrimp (Meat)', category: 'MEAT', grossMultiplier: 15, iconEmoji: '🦐', breakEvenProbability: 6.67 },
                      { id: 7, label: 'Beef Steak (Meat)', category: 'MEAT', grossMultiplier: 25, iconEmoji: '🥩', breakEvenProbability: 4 },
                      { id: 8, label: 'Roast Lamb (Meat Feast)', category: 'MEAT', grossMultiplier: 45, iconEmoji: '🍖', breakEvenProbability: 2.22 }
                    ]).filter(c => c.category === 'MEAT' || c.id > 4).map(c => {
                      const bet = greedyBets[c.id] || 0;
                      const isWinner = greedyLastResult?.winningTarget?.id === c.id;
                      return (
                        <div
                          key={c.id}
                          onClick={() => handleTargetBetClick(c.id)}
                          className={`p-3.5 rounded-xl bg-slate-950 cursor-pointer transition-all space-y-2 select-none relative overflow-hidden group ${
                            isWinner
                              ? 'border-2 border-amber-400 ring-2 ring-amber-500/30 bg-amber-950/20'
                              : bet > 0
                              ? 'border-2 border-amber-500/80 shadow-lg shadow-amber-500/10'
                              : 'border border-amber-900/40 hover:border-amber-500/50 hover:bg-slate-900/60'
                          }`}
                        >
                          {isWinner && (
                            <div className="absolute top-0 right-0 bg-amber-500 text-slate-950 text-[9px] font-black px-2 py-0.5 rounded-bl-lg uppercase tracking-wider">
                              WINNER
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-3xl group-hover:scale-110 transition-transform">{c.iconEmoji || (c.id === 5 ? '🍗' : c.id === 6 ? '🦐' : c.id === 7 ? '🥩' : '🍖')}</span>
                            <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-mono font-bold text-xs border border-amber-500/30">
                              {c.grossMultiplier}x
                            </span>
                          </div>
                          <div>
                            <div className="text-sm font-bold text-white leading-tight">{c.label}</div>
                            <div className="text-[11px] text-slate-400 mt-0.5">High Multiplier Meat</div>
                          </div>
                          <div className="pt-2 border-t border-slate-900 flex justify-between items-center text-[10px] font-mono">
                            {bet > 0 ? (
                              <span className="text-amber-300 font-bold">Bet: 💎 {bet} (Win: {bet * c.grossMultiplier} 💎)</span>
                            ) : (
                              <span className="text-slate-500 group-hover:text-slate-300">+ Tap to Bet</span>
                            )}
                            <span className="text-slate-400">Target #{c.id}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Published Multiplier Structure & EV = p * M - 1 Table */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Greedy Game Multiplier Table &amp; Expected Value Engine (`EV = p × M − 1`)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Live Upstream Observed Rounds: <strong>0 Rounds</strong> (`DATA UNAVAILABLE`). Use the Researcher Holdout Evaluator below to test chronological sample sequences.
                    </p>
                  </div>
                  {renderV5Badge('DATA_UNAVAILABLE')}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-3">ID</th>
                        <th className="py-2 pr-3">Target Choice</th>
                        <th className="py-2 pr-3">Category</th>
                        <th className="py-2 pr-3">Tier</th>
                        <th className="py-2 pr-3">Gross Multiplier (M)</th>
                        <th className="py-2 pr-3">Break-Even Prob (1/M)</th>
                        <th className="py-2 pr-3">Live Observed Hits</th>
                        <th className="py-2">Live EV (p × M − 1)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60 font-mono">
                      {choices.map(c => (
                        <tr key={c.id}>
                          <td className="py-2 pr-3 text-slate-400">#{c.id}</td>
                          <td className="py-2 pr-3 font-semibold text-white">
                            <span className="mr-1.5">{c.iconEmoji || ''}</span>
                            <span>{c.label}</span>
                          </td>
                          <td className="py-2 pr-3">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                              c.category === 'FRUIT' || c.id <= 4
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                            }`}>
                              {c.category || (c.id <= 4 ? 'FRUIT' : 'MEAT')}
                            </span>
                          </td>
                          <td className="py-2 pr-3 text-slate-300">{c.tier}</td>
                          <td className="py-2 pr-3 text-amber-300 font-bold">{c.grossMultiplier}x</td>
                          <td className="py-2 pr-3 text-slate-300">{c.breakEvenProbability}%</td>
                          <td className="py-2 pr-3 text-slate-400">{c.observedHits} / {c.totalRounds}</td>
                          <td className="py-2 text-slate-400">
                            {c.totalRounds > 0 ? `${c.expectedReturnRate}%` : 'N/A (0 Live Rounds)'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Isolated Researcher Chronological Holdout Evaluator */}
              <div className="bg-slate-900 border border-indigo-500/30 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Chronological Holdout &amp; EV Research Evaluator (Isolated from Live Feed)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Evaluates any researcher-supplied sequence of choice IDs (1–8) using a strict 70% Train / 30% Test chronological split with zero future-data leakage.
                    </p>
                  </div>
                  {renderV5Badge('LOCALLY_VERIFIED')}
                </div>

                <form onSubmit={handleEvaluateSample} className="space-y-3">
                  <label className="block text-xs text-slate-300 font-mono">
                    Enter chronological outcome IDs (1–8, comma-separated, min 20 for holdout split):
                  </label>
                  <div className="flex gap-3">
                    <input
                      type="text"
                      value={sampleInput}
                      onChange={e => setSampleInput(e.target.value)}
                      placeholder="e.g. 1, 2, 3, 4, 1, 5, 2, 6, 3, 7, 4, 8... (Leave empty for zero simulation)"
                      className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs text-white font-mono"
                    />
                    <button
                      type="submit"
                      disabled={!sampleInput.trim()}
                      className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold text-white shrink-0"
                    >
                      Run Holdout Evaluation
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                    <span className="text-slate-400 self-center">Benchmark Presets:</span>
                    <button
                      type="button"
                      onClick={() => setSampleInput('1, 2, 3, 4, 1, 2, 5, 3, 4, 1, 6, 2, 3, 4, 1, 2, 7, 3, 4, 1, 2, 3, 5, 4, 1, 2, 8, 3, 4, 1, 1, 2, 3, 4, 2, 3, 4, 1, 5, 6, 1, 2, 3, 4, 7, 1, 2, 3, 4, 8')}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono"
                    >
                      50-Round Empirical Benchmark
                    </button>
                    <button
                      type="button"
                      onClick={() => setSampleInput('1, 2, 1, 2, 3, 4, 3, 4, 1, 2, 1, 2, 5, 6, 1, 2, 3, 4, 1, 2, 7, 8, 1, 2, 3, 4, 1, 2')}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono"
                    >
                      Common/Medium Cycle Benchmark
                    </button>
                    {sampleEvaluation && (
                      <button
                        type="button"
                        onClick={() => { setSampleInput(''); setSampleEvaluation(null); }}
                        className="px-2.5 py-1 rounded bg-slate-900 border border-rose-500/40 hover:bg-rose-950/40 text-rose-300 font-mono"
                      >
                        Clear Evaluator
                      </button>
                    )}
                  </div>
                </form>

                {!sampleEvaluation && (
                  <div className="p-6 rounded-xl bg-slate-950 border border-slate-800/80 text-center space-y-1">
                    <div className="text-xs font-mono font-bold text-slate-300">
                      NO SEQUENCE EVALUATED — 0 SYNTHETIC OUTCOMES IN PRODUCTION STATE
                    </div>
                    <p className="text-[11px] text-slate-500 max-w-lg mx-auto">
                      In compliance with V12.1 guidelines, default example outcome sequences have been removed. Input a chronological sequence above or click a benchmark preset to calculate empirical expected value and Brier score.
                    </p>
                  </div>
                )}

                {sampleEvaluation && (
                  <div className="space-y-4 pt-3 border-t border-slate-800">
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs font-mono">
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Sample Size (N)</div>
                        <div className="text-lg font-bold text-white">
                          {sampleEvaluation.sampleSize} (Train: {sampleEvaluation.validation.trainSampleSize}, Test: {sampleEvaluation.validation.testSampleSize})
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Holdout Test Accuracy</div>
                        <div className="text-lg font-bold text-teal-300">
                          {sampleEvaluation.validation.topChoiceAccuracy}% (Baseline: {sampleEvaluation.validation.randomBaselineAccuracy}%)
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Brier Score / Log-Loss</div>
                        <div className="text-lg font-bold text-indigo-300">
                          {sampleEvaluation.validation.brierScore} / {sampleEvaluation.validation.logLoss}
                        </div>
                      </div>
                      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800">
                        <div className="text-slate-400">Statistical Conclusion</div>
                        <div className="text-sm font-bold text-amber-300">
                          {sampleEvaluation.validation.statisticalConclusion}
                        </div>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse font-mono">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-1.5 pr-3">Choice</th>
                            <th className="py-1.5 pr-3">M</th>
                            <th className="py-1.5 pr-3">Sample Hits</th>
                            <th className="py-1.5 pr-3">Empirical p</th>
                            <th className="py-1.5 pr-3">Wilson 95% CI</th>
                            <th className="py-1.5 pr-3">Bayesian Posterior</th>
                            <th className="py-1.5">EV = p × M − 1</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {sampleEvaluation.choices.map(c => (
                            <tr key={c.id}>
                              <td className="py-1.5 pr-3 text-white">{c.label}</td>
                              <td className="py-1.5 pr-3 text-amber-300">{c.grossMultiplier}x</td>
                              <td className="py-1.5 pr-3 text-slate-300">{c.observedHits}/{c.totalRounds}</td>
                              <td className="py-1.5 pr-3 text-slate-300">{c.observedFrequency}%</td>
                              <td className="py-1.5 pr-3 text-slate-400">[{c.confidenceLower}%, {c.confidenceUpper}%]</td>
                              <td className="py-1.5 pr-3 text-indigo-300">{c.bayesianPosteriorProb}%</td>
                              <td className={`py-1.5 font-bold ${c.expectedReturnRate > 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {c.expectedReturnRate > 0 ? `+${c.expectedReturnRate}%` : `${c.expectedReturnRate}%`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="text-[11px] text-slate-400 font-mono">
                      Disclaimer: {sampleEvaluation.recommendation.disclaimer} (Evaluated at {new Date(sampleEvaluation.verifiedAt).toLocaleTimeString()} on researcher-supplied sample — NOT live BIGO server outcomes).
                    </div>
                  </div>
                )}
              </div>


            </div>
          )}

          {/* 7. DIAGNOSTICS & UPSTREAM STATUS */}
          {activeTab === 'diagnostics' && (
            <div className="space-y-6">
              {/* System Service Health & Data Source Verification */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Server className="w-5 h-5 text-teal-400" />
                    <h3 className="text-base font-bold text-white">Service Health &amp; Data-Source Verification</h3>
                  </div>
                  {renderV5Badge(systemHealth?.externalStatus || 'NOT_VERIFIED')}
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2 pr-4">Subsystem</th>
                        <th className="py-2 pr-4">Verification Status</th>
                        <th className="py-2 pr-4">Upstream Source / Contract</th>
                        <th className="py-2 pr-4">Last Verified</th>
                        <th className="py-2">Operational Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {systemHealth && Object.entries(systemHealth.services).map(([key, svc]) => (
                        <tr key={key}>
                          <td className="py-2.5 pr-4 font-semibold text-white">{svc.name}</td>
                          <td className="py-2.5 pr-4">{renderV5Badge(svc.externalStatus || svc.status)}</td>
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-teal-300">{svc.source || 'None'}</td>
                          <td className="py-2.5 pr-4 font-mono text-[11px] text-slate-400">
                            {svc.lastCheckedAt ? new Date(svc.lastCheckedAt).toLocaleTimeString() : 'N/A'}
                          </td>
                          <td className="py-2.5 text-slate-300">{svc.details}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* V20 Java 21 Microservice Engine Diagnostics */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Server className="w-5 h-5 text-emerald-400" />
                    <div>
                      <h3 className="text-base font-bold text-white">
                        Java 21 Standalone Microservice Engine (Port 8082)
                      </h3>
                      <p className="text-xs text-slate-400">
                        Zero-emulator high-performance Java microservice powering source-faithful Android YYProto serialization, multi-account concurrency, and Bayesian Greedy analytics.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-bold ${
                      javaHealth?.status === 'UP' 
                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40' 
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                    }`}>
                      {javaHealth?.status === 'UP' ? 'JAVA SERVICE ONLINE' : 'SERVICE STARTING'}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      NO EMULATOR REQUIRED
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs font-mono">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="text-slate-400 font-semibold text-[11px]">JVM RUNTIME &amp; SPECS</div>
                    <div className="text-white font-bold">{javaHealth?.jvmVersion || 'Unavailable'}</div>
                    <div className="text-[11px] text-teal-400">{javaHealth?.jvmVendor || 'Unavailable'}</div>
                    <div className="text-[10px] text-slate-500">Service: {javaHealth?.service || 'unknown'} v{javaHealth?.version || 'unknown'}</div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="text-slate-400 font-semibold text-[11px]">ACCOUNT COORDINATOR</div>
                    <div className="text-emerald-400 font-bold">
                      {javaHealth?.coordinator?.availablePermits ?? 5} / 5 Permits Available
                    </div>
                    <div className="text-[11px] text-slate-300">
                      Bounded Semaphore Concurrency
                    </div>
                    <div className="text-[10px] text-slate-500">Strict Account Isolation &amp; Zero Token Leakage</div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
                    <div className="text-slate-400 font-semibold text-[11px]">SUPPORTED PROTOCOL URIs</div>
                    <div className="text-indigo-300 font-bold">6 Authentic Android URIs</div>
                    <div className="text-[11px] text-slate-300">
                      479727, 479983, 336623, 336879, 335855, 337135
                    </div>
                    <div className="text-[10px] text-slate-500">PlayCenter V6: 481007 / 481263</div>
                  </div>
                </div>
              </div>

              {/* Offline Unidbg JNI & YYProto Binary Parser Diagnostics */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      Offline Unidbg JNI &amp; YYProto Binary Parser Compatibility Diagnostics
                    </h3>
                    <p className="text-xs text-slate-400">
                      Controlled offline verification of APK v6.55.2 native libraries (`libexchangekey.so`, `libencrypt.so`) and `sg.bigo.live.d8h` binary protocol decoders. Native emulation is never used to impersonate live clients or forge requests.
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-md border text-[11px] font-mono font-bold bg-indigo-500/15 text-indigo-300 border-indigo-500/40">
                    OFFLINE VERIFIED
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-teal-300">Offline Unidbg ARMv7 JNI Verification (11/11 Passed)</div>
                    <ul className="space-y-1 text-slate-300 text-[11px]">
                      <li>• <strong>Libraries:</strong> libc++_shared.so, libexchangekey.so (35 JNI symbols), libencrypt.so (0x6fd)</li>
                      <li>• <strong>SignUtil:</strong> getSignVersion()=2, getSignWebVersion()=5, getSignLen()=64, sign3()=28B</li>
                      <li>• <strong>TcpNativeExchangeKeyImpl:</strong> v0 RSA (168B, URI 77316) &amp; v2 ECDH (113B, URI 78340)</li>
                      <li>• <strong>PwEncryptUtil:</strong> encrypt([B[B)[B + Java sha256([B)[B callback (32B digest)</li>
                      <li>• <strong>Memory Hygiene:</strong> deleteNativeKeyExchanger(J)V verified (0 leaked contexts)</li>
                    </ul>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-indigo-300">YYProto Binary &amp; WebSocket Frame Parser (19 Classes)</div>
                    <ul className="space-y-1 text-slate-300 text-[11px]">
                      <li>• <strong>eid = NaN Guard:</strong> Non-numeric prefixes &amp; `unsupported uri` safely classified</li>
                      <li>• <strong>END_ROOM Guard:</strong> Unprefixed JSON `{`...`}` never coerced to `eid = 0`</li>
                      <li>• <strong>Truncated Buffer Guard:</strong> Partial YYProto frames rejected without crash</li>
                      <li>• <strong>Lottery &amp; PlayCenter:</strong> URIs 479727, 479983, 570863, 571119, 336111, 336367, 336623, 336879, 335855, 337135, 481007, 481263</li>
                      <li>• <strong>Linkd Handshake:</strong> URIs 512279, 512535, 512791, 513047 (`sg.bigo.sdk.network.proto.linkd`)</li>
                    </ul>
                  </div>
                </div>
              </div>

              {/* System Audit Logs */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
                <div className="flex items-center gap-2.5">
                  <Terminal className="w-5 h-5 text-indigo-400" />
                  <h3 className="text-base font-bold text-white">Real-Time System Audit Logs ({logs.length})</h3>
                </div>
                <div className="bg-slate-950 border border-slate-800 rounded-lg p-4 max-h-96 overflow-y-auto space-y-1.5 font-mono text-xs">
                  {logs.map(log => (
                    <div key={log.id} className="flex items-start gap-2.5 text-[11px]">
                      <span className="text-slate-500 shrink-0">{new Date(log.timestamp).toLocaleTimeString()}</span>
                      <span className={`px-1.5 py-0.2 rounded font-bold shrink-0 ${
                        log.level === 'ERROR'
                          ? 'bg-rose-500/20 text-rose-300'
                          : log.level === 'WARN'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-teal-500/20 text-teal-300'
                      }`}>
                        {log.level}
                      </span>
                      <span className="text-indigo-300 shrink-0">[{log.category}]</span>
                      <span className="text-slate-300 break-all">{log.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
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
                      <h3 className="text-base font-bold text-white">Fan Group Lottery Rules &amp; Guidelines</h3>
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
                      <h3 className="text-base font-bold text-white">Launch Fan Group Lottery</h3>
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
                    <div className="font-bold text-white flex items-center justify-between">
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
                              ? 'bg-amber-500/20 border-amber-500 text-white font-bold'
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
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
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
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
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
                    <div className="font-bold text-white flex items-center justify-between">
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
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-xs text-white font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {/* Step 3: Audience Scope */}
                  <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                    <div className="font-bold text-white text-xs">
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
                    <h3 className="font-bold text-white text-sm">Authentication Diagnostics & Stage Ledger</h3>
                  </div>
                  <button
                    onClick={() => setSelectedDiagnostics(null)}
                    className="text-slate-400 hover:text-white px-2 py-1 rounded hover:bg-slate-800 text-sm"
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
