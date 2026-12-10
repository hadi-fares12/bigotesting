export type ExternalDataStatus =
  | 'LIVE_VERIFIED'
  | 'LBS_AUTHENTICATED'
  | 'LINKD_NOT_ESTABLISHED'
  | 'LINKD_CONNECTING'
  | 'LINKD_CONNECTED'
  | 'LINKD_AUTHENTICATED'
  | 'LINKD_AUTHENTICATION_FAILED'
  | 'DIRECTORY_NOT_REQUESTED'
  | 'DIRECTORY_AUTHORIZATION_REQUIRED'
  | 'DIRECTORY_REQUEST_IN_PROGRESS'
  | 'DIRECTORY_RESPONSE_RECEIVED'
  | 'DIRECTORY_EMPTY_CONFIRMED'
  | 'DIRECTORY_AVAILABLE'
  | 'DIRECTORY_REQUEST_FAILED'
  | 'DIRECTORY_AUTHORIZED'
  | 'PARTICIPATION_NOT_AUTHORIZED'
  | 'PARTICIPATION_AUTHORIZED'
  | 'PARTICIPATION_CONFIRMED'
  | 'WAITING_FOR_DRAW'
  | 'LOCALLY_IMPLEMENTED'
  | 'NOT_LIVE_VERIFIED'
  | 'IMPLEMENTED_NOT_LIVE_VERIFIED'
  | 'AUTHORIZATION_REQUIRED'
  | 'DATA_UNAVAILABLE'
  | 'NOT_VERIFIED'
  | 'ERROR'
  | 'LOCAL_BACKEND_ONLINE'
  | 'BIGO_ACCOUNT_VERIFIED'
  | 'BIGO_ROOM_CONNECTED'
  | 'FAN_LOTTERY_EVENT_VERIFIED'
  | 'FAN_LOTTERY_UNAVAILABLE'
  | 'NO_ACTIVE_LOTTERIES_CONFIRMED'
  | 'LOTTERY_DIRECTORY_SOURCE_UNAVAILABLE'
  | 'LOCAL_ONLY'
  | 'GREEDY_GAME_AUTHORIZED'
  | 'GREEDY_GAME_DATA_UNAVAILABLE'
  | 'SOURCE_VERIFIED'
  | 'LIVE_DATA_RECEIVED'
  | 'SERVER_ACTION_CONFIRMED'
  | 'UPSTREAM_UNAVAILABLE'
  | 'UNSUPPORTED_EXTERNAL_OPERATION'
  | 'PARTIAL_MONITORING_COVERAGE'
  | 'SOURCE_MAPPED'
  | 'LIVE_UPSTREAM_VERIFIED'
  | 'AUTHORIZED_OPERATION_AVAILABLE'
  | 'UPSTREAM_AUTHORIZATION_REQUIRED'
  | 'EXTERNAL_OPERATION_UNSUPPORTED';

export interface ExternalDataEnvelope<T> {
  status: ExternalDataStatus;
  source: string | null;
  sourceService: string | null;
  sourceIdentifier: string | null;
  verifiedAt: string | null;
  dataFreshness: 'FRESH' | 'STALE' | 'UNAVAILABLE';
  ageSeconds: number | null;
  authorizationStatus: 'AUTHORIZED_SESSION' | 'PUBLIC_AUTHORIZED' | 'AUTHORIZATION_REQUIRED' | 'UNAVAILABLE';
  independentlyVerified: boolean;
  data: T | null;
  message?: string;
  limitation?: string;
}

export type IntegrationStatus = 
  | 'LIVE_VERIFIED'
  | 'LBS_AUTHENTICATED'
  | 'LINKD_NOT_ESTABLISHED'
  | 'LINKD_CONNECTING'
  | 'LINKD_CONNECTED'
  | 'LINKD_AUTHENTICATED'
  | 'LINKD_AUTHENTICATION_FAILED'
  | 'DIRECTORY_AUTHORIZATION_REQUIRED'
  | 'DIRECTORY_AUTHORIZED'
  | 'PARTICIPATION_NOT_AUTHORIZED'
  | 'PARTICIPATION_AUTHORIZED'
  | 'PARTICIPATION_CONFIRMED'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'SERVER_REJECTED'
  | 'SESSION_EXPIRED'
  | 'AUTHENTICATION_FAILED'
  | 'AUTHORIZATION_REQUIRED'
  | 'AUTHORIZATION REQUIRED'
  | 'VERIFICATION REQUIRED'
  | 'SESSION EXPIRED'
  | 'CONNECTION FAILED'
  | 'NOT CONFIGURED'
  | 'DATA_UNAVAILABLE'
  | 'NOT_VERIFIED'
  | 'DEGRADED'
  | 'UNAVAILABLE'
  | 'ERROR'
  | 'LOCAL_BACKEND_ONLINE'
  | 'BIGO_ACCOUNT_VERIFIED'
  | 'BIGO_ROOM_CONNECTED'
  | 'FAN_LOTTERY_EVENT_VERIFIED'
  | 'FAN_LOTTERY_UNAVAILABLE'
  | 'GREEDY_GAME_AUTHORIZED'
  | 'GREEDY_GAME_DATA_UNAVAILABLE';

export type TreasureBoxType = 'FAN_LOTTERY' | 'ROOM_LOTTERY' | 'PK_TREASURE_BOX';

export type FanLotteryState = 
  | 'DETECTED'
  | 'ELIGIBILITY UNKNOWN'
  | 'UPCOMING'
  | 'ACTIVE'
  | 'ELIGIBLE'
  | 'INELIGIBLE'
  | 'USER NAVIGATED'
  | 'PARTICIPATION AVAILABLE'
  | 'PARTICIPATION CONFIRMED'
  | 'RESULT PENDING'
  | 'EXPIRED'
  | 'REWARD PENDING'
  | 'REWARD CONFIRMED'
  | 'NO REWARD'
  | 'AUTHORIZATION REQUIRED';

export type RewardLedgerStage = 
  | 'EVENT_DETECTED'
  | 'PARTICIPATION_AVAILABLE'
  | 'PARTICIPATION_SUBMITTED'
  | 'PARTICIPATION_ACCEPTED'
  | 'REWARD_ANNOUNCED'
  | 'REWARD_CONFIRMED'
  | 'WALLET_RECONCILED'
  | 'OPERATOR_REPORTED'; // typed in by an operator; not BIGO evidence

export interface BigoAccount {
  id: string;
  bigoId: string;
  uid?: number;
  displayName: string;
  avatarUrl: string;
  level?: number;
  connectionStatus: IntegrationStatus;
  externalStatus?: ExternalDataStatus;
  lastVerifiedAt: string | null;
  sessionExpiresAt: string | null;
  permissions: string[];
  tokenProvided: boolean;
  notes?: string;
  walletState?: 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
  phoneCountryCode?: string;
  phoneNumberMasked?: string;
  hasEncryptedSession?: boolean;
  verificationReason?: string;
  verificationType?: 'SLIDER_CAPTCHA' | 'SMS_OTP' | 'DEVICE_CONFIRMATION' | 'NONE';
  verifiedBigoId?: string;
  verifiedNickname?: string;
  identityConfirmed?: boolean;
  source?: 'PHONE_BROWSER_LOGIN' | 'GOOGLE_OAUTH_LOGIN' | 'ENCRYPTED_SESSION_DISK' | 'TOKEN_MANUAL' | 'JAVA_MOBILE_AUTH' | 'SYNTHETIC_SCALE_TEST';
  verificationEndpoint?: string | null;
  lastUpstreamValidation?: string | null;
  // V32 Account Identity Integrity & Separated Verification Fields
  localAccountId?: string;
  userSuppliedPhone?: string;
  claimedBigoId?: string;
  serverVerifiedBigoId?: string | null;
  serverVerifiedNickname?: string | null;
  serverVerifiedAvatar?: string | null;
  isIdentityVerified?: boolean;
  failureSource?: string;
  limitationReason?: string;
  // V28 Disambiguated Authentication States
  authType?: string;
  authState?: string;
  webConnectionStatus?: string;
  mobileConnectionStatus?: string;
  userCenterAuthenticated?: boolean;
  javaContextRegistered?: boolean;
  lbsAuthenticated?: boolean;
  linkdAuthenticated?: boolean;
  mobileSessionAuthenticated?: boolean;
  lotteryDirectoryAuthorized?: boolean;
  participationAuthorized?: boolean;
  drawParticipationStatus?: string;
  linkdGatewayStatus?: string;
  assignedGatewayCount?: number;
  directoryLifecycleStatus?: string;
  authEvidenceSources?: Record<string, string>;
  // V38 Canonical Separation & Attempt Tracking
  latestAttemptState?: string;
  latestAttemptReason?: string;
  latestAttemptAt?: number | null;
  latestAttemptResCode?: number | null;
  historicalAuthSuccess?: boolean;
  version?: number;
  diamonds?: number | null;
  beans?: number | null;
  walletAuthorized?: boolean;
  diamondWalletState?: 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
  beanWalletState?: 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
  publicStudioBeans?: number | null;
  publicStudioBeansDisplay?: string | null;
  country?: string;
  accountLevel?: number;
  profileUpdatedAt?: string;
  isAuthorized?: boolean;
  isSessionValid?: boolean;
  // V120 account classification and per-capability matrix
  v120Classification?: string;
  capabilityMatrix?: {
    identity: string;
    session: string;
    loginType: string;
    liveRoom: string;
    chat: string;
    fanLottery: string;
    wallet: string;
    lastVerification: string | null;
    error: string | null;
  };
  // V126 Enterprise Account Registry & Group Metadata
  groupId?: string;
  groupName?: string;
  tags?: string[];
  auditLog?: Array<{ timestamp: string; action: string; actor: string; details: string }>;
  canonicalStatus?: 'REGISTERED' | 'AUTHENTICATED' | 'SESSION_VERIFIED' | 'LIMITED' | 'REAUTH_REQUIRED' | 'EXPIRED' | 'REVOKED' | 'UNVERIFIED' | 'INVALID' | 'SESSION_EXPIRING' | 'REFRESH_IN_PROGRESS' | 'REFRESH_SUCCESSFUL' | 'NETWORK_DISCONNECTED' | 'RECONNECTING' | 'RECONNECTED' | 'SESSION_REVOKED' | 'PLATFORM_RESTRICTED' | 'RECOVERY_FAILED';
  // V127 Dual Status Fields & Central Session Registry Metadata
  authenticationMethod?: 'PHONE' | 'QR' | 'GOOGLE' | 'SOCIAL' | 'OTHER';
  authenticationSessionStatus?: 'AUTHENTICATED_VERIFIED' | 'ACTIVE_BUT_VERIFICATION_STALE' | 'REFRESHING' | 'REFRESHED' | 'EXPIRING' | 'EXPIRED' | 'REVOKED' | 'REAUTH_REQUIRED' | 'PROVIDER_RESTRICTED' | 'UNKNOWN'
    // 2026-12-06: evidence-based states from Java SessionVerificationRegistry
    | 'SESSION_RESTORED_UNVERIFIED' | 'DISCONNECTED_BY_PROVIDER' | 'PROVIDER_REJECTED';
  sessionAuthorizationStatus?: string;
  linkdConnectionStatus?: 'CONNECTED_VERIFIED' | 'CONNECTING' | 'DISCONNECTED' | 'RECOVERING' | 'CONNECTION_REJECTED' | 'NETWORK_UNAVAILABLE' | 'NOT_STARTED' | 'UNKNOWN'
    | 'NOT_CONNECTED_SINCE_RESTART' | 'DISCONNECTED_BY_PROVIDER' | 'LOGIN_UNCONFIRMED';
  // Java SessionVerificationRegistry state: RESTORED_UNVERIFIED | VERIFIED | KICKED | LOGIN_REJECTED | LOGIN_ACK_TIMEOUT | NOT_TRACKED
  sessionVerificationState?: string;
  sessionVerifiedAt?: number | null;
  sessionIssuedAt?: number | string | null;
  lastSuccessfulVerification?: number | string | null;
  lastSuccessfulRefresh?: number | string | null;
  refreshCapability?: string;
  lastFailureReason?: string | null;
  lastSuccessfulLinkdComm?: number | string | null;
  lastObservedHeartbeat?: number | string | null;
  lastDisconnectionReason?: string | null;
  currentRoomAssociation?: string | null;
  reauthRequired?: boolean;
  sessionEvidence?: string;
  linkdEvidence?: string;
  freshnessTimestamp?: number;
  // V132.7 Wallet Diagnostic Classification (8-state, evidence-based)
  walletDiagnosticStatus?: 'BALANCE_VERIFIED' | 'BALANCE_STALE' | 'BALANCE_UNAVAILABLE' | 'WALLET_RESTRICTED_CONFIRMED' | 'FROZEN_BALANCE_CONFIRMED' | 'TRANSACTION_PENDING' | 'REAUTH_REQUIRED' | 'STATUS_UNKNOWN';
  // V133 WALLET-1: local user annotation only — NOT provider-verified wallet protection
  walletPasswordNote?: 'USER_ENTERED' | null;
  // V133 WALLET-1: ISO timestamp when user last recorded the wallet password note
  walletPasswordNoteAt?: string | null;
  // V133 — set only by upstream Java when BIGO provider explicitly confirms frozen status (resCode from freeze response)
  frozenByProvider?: boolean;
  walletCode?: string | null;
  walletCodeSource?: 'USER_ENTERED' | 'BIGO_2FA_VERIFIED' | null;
  walletCodeVerifiedAt?: string | null;
  accountPassword?: string;
}

export interface AccountGroup {
  id: string;
  name: string;
  description: string;
  accountCount: number;
  activeCount: number;
  reauthCount: number;
  verifiedSessionCount?: number;
  connectedLinkdCount?: number;
  disconnectedCount?: number;
  reauthRequiredCount?: number;
  restrictedCount?: number;
  unknownCount?: number;
  lastSuccessfulHealthUpdate?: string;
  isPaused: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ControlCenterSummary {
  totalRegisteredAccounts: number;
  verifiedAuthenticated: number;
  linkdConnected: number;
  linkdDisconnected: number;
  notConnectedByDesign: number;
  sessionExpiring: number;
  sessionExpired: number;
  reauthRequired: number;
  recovering: number;
  recoveryFailed: number;
  providerRestricted: number;
  statusUnknown: number;
  // 2026-12-06: restored-but-unverified and provider verdicts are counted on their own, never as verified/unknown
  restoredUnverified?: number;
  disconnectedByProvider?: number;
  providerRejected?: number;
  linkdNotConnectedSinceRestart?: number;
  loginUnconfirmed?: number;
  lastSuccessfulCheck: string;
}

export interface StructuredSessionAlert {
  id: string;
  type: 'SESSION_EXPIRED' | 'SESSION_REVOKED' | 'LINKD_DISCONNECTED' | 'LINKD_RECOVERY_FAILED' | 'REAUTH_REQUIRED' | 'PROVIDER_RESTRICTED' | 'SESSION_IDENTITY_MISMATCH' | 'UNEXPECTED_SESSION_REPLACEMENT' | 'SERVICE_UNAVAILABLE';
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  title: string;
  message: string;
  affectedCount: number;
  affectedAccountIds: string[];
  affectedGroupIds: string[];
  recommendedAction: string;
  timestamp: string;
}

export interface PaginatedAccountsResponse {
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  accounts: BigoAccount[];
  statusBreakdown: Record<string, number>;
  sessionStatusBreakdown?: Record<string, number>;
  linkdStatusBreakdown?: Record<string, number>;
  groupBreakdown: Record<string, number>;
  controlCenterSummary?: ControlCenterSummary;
}

export interface PhoneLoginRequest {
  countryCode: string;
  phoneNumber: string;
  password: string;
  expectedBigoId?: string;
  accountId?: string;
}

export interface PhoneLoginResult {
  success: boolean;
  connectionStatus: IntegrationStatus;
  externalStatus?: ExternalDataStatus;
  message: string;
  account?: BigoAccount;
  requiresVerification?: boolean;
  verificationType?: 'SLIDER_CAPTCHA' | 'SMS_OTP' | 'DEVICE_CONFIRMATION' | 'NONE';
  actualBigoId?: string | null;
  actualNickname?: string | null;
  mismatch?: boolean;
}

export interface EncryptedSessionBlob {
  accountId: string;
  iv: string;
  authTag: string;
  ciphertext: string;
  savedAt: string;
  expiresAt: string;
  tidMasked?: string;
  uniqidMasked?: string;
  yyuid?: string;
}

export interface LiveRoom {
  id: string;
  roomId: string;
  broadcasterId: string;
  anchorUid: string;
  anchorName: string;
  anchorAvatar: string;
  title: string;
  topic: string;
  connectionStatus: IntegrationStatus;
  externalStatus: ExternalDataStatus;
  wsConnectionState?: 'CONNECTED' | 'DISCONNECTED' | 'CONNECTING' | 'ERROR';
  viewerCount: number;
  isLive: boolean;
  eventSource: string;
  lastVerifiedAt: string | null;
  lastEventAt: string | null;
  activeTreasureBoxesCount: number;
  roomUrl: string;
  hlsStreamUrl?: string | null;
  isAutoDiscovered?: boolean;
  watchingAccountId?: string | null;
}

export interface TreasureBox {
  id: string;
  actId: string;
  boxType: TreasureBoxType;
  roomId: string;
  broadcasterId?: string;
  roomTitle?: string;
  creatorDetails?: {
    uid: string;
    nickname: string;
    avatarUrl?: string;
  };
  sponsorUid: string;
  sponsorName: string;
  prizeType: 1 | 2 | 3; // 1: Diamonds, 2: Beans/Coins, 3: Custom Gift
  prizeCurrency: 'DIAMONDS' | 'BEANS' | 'CUSTOM_GIFT';
  prizeNum: number;
  prizePersonNum: number;
  condType: 0 | 1 | 2 | 3 | 4; // 0: Free, 1: Fans, 2: Gift, 3: Share, 4: Comment
  condLabel: string;
  condWord?: string;
  openingTimestamp: string;
  closingTimestamp: string;
  drawCountdown: number;
  remainingSeconds: number;
  meetCondPeopleNum: number;
  status: FanLotteryState;
  externalStatus: ExternalDataStatus;
  dataSource: string;
  verifiedAt: string;
  winnerCount: number;
  createdAt: string;
  drawAt: string;
  expiresAt: string;
  requiresSecurityPacket: boolean;
  officialParticipationUrl: string;
  userEligibility?: 'ELIGIBLE' | 'INELIGIBLE' | 'AUTHORIZATION REQUIRED' | 'ELIGIBILITY_UNKNOWN';
  ineligibilityReason?: string;
  userNavigationRecordedAt?: string | null;
  participationStatus?: 'NOT_STARTED' | 'OFFICIAL_ROOM_OPENED_BY_USER' | 'REWARD_CONFIRMED' | 'NO_REWARD' | 'RESULT_PENDING' | 'RESULT_UNKNOWN' | 'PARTICIPATION_UNCONFIRMED' | 'PARTICIPATION_CONFIRMED' | 'ELIGIBLE_VERIFIED';
  isExpired?: boolean;
  closedAt?: string;
  countdownRemainingSec?: number;
  broadcasterAvatar?: string;
  content?: string;
  giftId?: number;
}

export interface PlatformNotification {
  id: string;
  accountId?: string;
  bigoId?: string;
  type: 'LOTTERY_ELIGIBLE' | 'LOTTERY_DISCOVERED' | 'LOTTERY_WON' | 'SESSION_EXPIRED' | 'SECURITY_ALERT';
  title: string;
  message: string;
  roomId?: string;
  actId?: string;
  prizeAmount?: number;
  prizeCurrency?: string;
  timestamp: string;
  read: boolean;
}

export interface FanLotteryFilters {
  roomId?: string;
  minPrize?: number;
  prizeCurrency?: 'ALL' | 'DIAMONDS' | 'BEANS' | 'CUSTOM_GIFT';
  status?: string;
}

export interface GreedyH5LaunchConfig {
  officialPortalUrl: string;
  h5EntrypointUrl: string;
  activityId: number;
  gameId: number;
  requiredParameters: string[];
  webViewBridgeClass: string;
  nativeSigningDependency: string;
  multiplierTable: Array<{ id: number; label: string; multiplier: number; grossReturn: number }>;
}

export interface RewardLedgerRecord {
  id: string;
  accountId?: string;
  actId: string;
  eventId?: string;
  bigoId: string;
  roomId: string;
  boxType: TreasureBoxType;
  currencyType: 'DIAMONDS' | 'BEANS';
  announcedPrize?: number;
  reportedReward: number;
  confirmedReward: number;
  stage: RewardLedgerStage;
  lotteryState: FanLotteryState;
  participationStatus?: FanLotteryState;
  serverConfirmationStatus: 'CONFIRMED' | 'PENDING' | 'REJECTED' | 'NO_REWARD' | 'NOT_VERIFIED';
  externalStatus: ExternalDataStatus;
  balanceBefore: number | null;
  balanceAfter: number | null;
  verificationTime: string;
  dataSource: string;
  transactionRef: string;
  confirmationSource: string;
}

export interface AutoParticipateConfig {
  enabled: boolean;
  targetAccountIds: string[];
  autoCollectDiamonds: boolean;
  lastRunAt: string | null;
  totalParticipations: number;
  totalDiamondsCollected: number;
  automationSupportedByUpstream: boolean;
  limitationNotice: string;
}

export type WalletState = 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
export type MetricClassification = 'SPENDABLE_WALLET' | 'STUDIO_BROADCASTER_METRIC';

export interface WalletBalance {
  id: string;
  bigoId: string;
  uid?: number;
  currency: 'DIAMONDS' | 'BEANS';
  balance: number | null;
  displayValue: string;
  verificationStatus: IntegrationStatus;
  externalStatus: ExternalDataStatus;
  lastVerifiedAt: string | null;
  verificationSource: string | null;
  balanceAvailable: boolean;
  isPublicProfileData: boolean;
  isAuthenticatedAccountData: boolean;
  spendableInRooms: boolean;
  notes?: string;
  walletState?: WalletState;
  metricClassification?: MetricClassification;
}

export interface GreedyChoice {
  id: number;
  label: string;
  category?: 'FRUIT' | 'MEAT';
  iconEmoji?: string;
  description?: string;
  tier: 'COMMON' | 'MEDIUM' | 'RARE' | 'LEGENDARY';
  grossMultiplier: number;
  observedHits: number;
  totalRounds: number;
  observedFrequency: number;
  breakEvenProbability: number;
  expectedReturnRate: number; // EV = (p * M) - 1
  confidenceLower: number;
  confidenceUpper: number;
  bayesianPosteriorProb: number;
}

export interface LotteryScannerStatus {
  isRunning: boolean;
  activePoolSize: number;
  monitoredRoomIds: string[];
  scannedRoomsTotal: number;
  activeLotteriesFound: number;
  lastScanTimestamp: string | null;
  scanIntervalSeconds: number;
  status: 'IDLE' | 'SCANNING' | 'MONITORING_POOL' | 'ERROR';
  message: string;
  limitationNotice: string;
}

export interface LockedPrediction {
  roundId: string;
  timestamp: string;
  lockedAtState: 'BETTING';
  predictedChoiceId: number;
  predictedChoiceLabel: string;
  multiplier: number;
  modelConfidence: number;
  status: 'LOCKED' | 'EVALUATED';
  actualOutcomeId: number | null;
  isCorrect: boolean | null;
  dataSource?: string;
}

export interface GreedyRound {
  roundId: string;
  state: 'BETTING' | 'LOCKED' | 'SPINNING' | 'SETTLED' | 'UNAVAILABLE';
  timeRemainingSec: number;
  winningChoiceId: number | null;
  winningMultiplier: number | null;
  winningLabel: string | null;
  settlementStatus: 'PENDING' | 'CONFIRMED' | 'AWAITING_AUTHORIZATION' | 'DATA_UNAVAILABLE';
  startedAt: string;
  lockedPrediction: LockedPrediction | null;
  externalStatus?: ExternalDataStatus;
  source?: string | null;
}

export interface ModelValidationMetrics {
  totalRoundsEvaluated: number;
  trainSampleSize: number;
  testSampleSize: number;
  topChoiceAccuracy: number;
  randomBaselineAccuracy: number;
  brierScore: number;
  logLoss: number;
  isOverfittingDetected: boolean;
  statisticalConclusion: 'SUPPORTED STATISTICAL ADVANTAGE' | 'NO VERIFIED ADVANTAGE' | 'INSUFFICIENT DATA';
  validationMethod: string;
  summary: string;
  datasetSource?: string;
}

export interface GameRecommendation {
  status: 'SUPPORTED STATISTICAL ADVANTAGE' | 'NO VERIFIED ADVANTAGE' | 'INSUFFICIENT DATA';
  reason: string;
  houseEdgeEstimate: number;
  statisticalConfidence: string;
  recommendedChoice: string | null;
  disclaimer: string;
}

export interface SystemHealthService {
  name: string;
  status: IntegrationStatus;
  externalStatus: ExternalDataStatus;
  source: string | null;
  /** Release 8a: null unless actually measured. */
  latencyMs: number | null;
  lastCheckedAt: string | null;
  details: string;
}

export interface SystemHealthReport {
  overallStatus: IntegrationStatus;
  externalStatus: ExternalDataStatus;
  timestamp: string;
  services: {
    backendServer: SystemHealthService;
    /** Release 8a: MariaDB, from a real ping (was a hard-coded 'PostgreSQL ... CONNECTED'). */
    database: SystemHealthService;
    redisCache: SystemHealthService;
    websiteAuthentication: SystemHealthService;
    bigoAuthorizationGateway: SystemHealthService;
    roomDiscoveryEngine: SystemHealthService;
    liveEventSubscription: SystemHealthService;
    fanLotteryMonitoring: SystemHealthService;
    rewardLedgerEngine: SystemHealthService;
    walletVerificationService: SystemHealthService;
    greedyGameStream: SystemHealthService;
  };
}

export interface UserSettings {
  monitorEnabled: boolean;
  selectedLiveRooms: string[];
  notificationsEnabled: boolean;
  eligibleEventsOnly: boolean;
  minDisplayedPrize: number;
  rewardVerificationRequired: boolean;
  greedyAnalysisEnabled: boolean;
  historicalWindowSize: number;
  confidenceThreshold: number;
  maxHypotheticalStake: number;
  sessionLossLimit: number;
  noAdvantageWarnings: boolean;
}

export interface SystemLog {
  id: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  category: string;
  message: string;
  timestamp: string;
  metadata?: Record<string, any>;
}

export interface IntegrationSummary {
  accountIntegration: IntegrationStatus;
  roomStreamGateway: IntegrationStatus;
  treasureBoxMonitor: IntegrationStatus;
  greedyGameAnalytics: IntegrationStatus;
  serverAuthorityValidation: string;
  activeAccountsTotal: number;
}

// ============================================================================
// EXACT BIGO LIVE ANDROID v6.55.2 JAVA MODELS (PART A, B, C)
// ============================================================================

/**
 * Exact representation of sg.bigo.live.lotterytools.protocol.RoomLotteryActMember
 */
export interface RoomLotteryActMember {
  anchorIcon: string; // z: Broadcaster avatar image URL
  anchorUid: number; // y: Broadcaster UID
  anchorName: string; // x: Broadcaster nickname
  roomId: string; // w: 64-bit live video ID
  cond: number; // v: Condition (1=Fans Group, 2=Gift, 3=Password/Share)
  condLabel?: string; // Derived from member.z()
  prizeType: number; // u: Prize type (1=Diamond)
  prizeNum: number; // a: Diamond count (e.g. 100, 50)
  prizeDisplay?: string; // Derived from member.w()
  remainingSeconds?: number;
  isLocalFixture?: boolean;
}

/**
 * Exact representation of sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryGetActListReq (URI 479727)
 */
export interface PCS_RoomLotteryGetActListReq {
  seqId: number; // z
  anchorUid: number; // y
  version: number; // x = 2
}

/**
 * Exact representation of sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryGetActListRes (URI 479983)
 */
export interface PCS_RoomLotteryGetActListRes {
  seqId: number; // z
  resCode: number; // y
  webUrl: string; // x: Web URL for rules/help dialog
  userInBlackList: number; // w: User blacklist check
  anchorInBlackWhiteList: number; // v
  actList: RoomLotteryActMember[]; // u: List of lotteries in other rooms
  buttonVisible: number; // a: Whether "Launch lottery" button is visible
  currentRoom?: RoomLotteryActMember | null;
  currentRoomCountdown?: number;
  scannedRoomsCount?: number;
  retrievedAt?: string;
  transportLimitation?: string;
  directoryStatus?: 'NO_ACTIVE_LOTTERIES_CONFIRMED' | 'LOTTERY_DIRECTORY_SOURCE_UNAVAILABLE' | 'ACTIVE_LOTTERIES_DISCOVERED' | 'UPSTREAM_LINKD_AUTHORIZATION_REQUIRED';
  coverageIndicator?: {
    status: 'PARTIAL_ACTIVE_ROOM_POOL' | 'COMPLETE_UPSTREAM_DIRECTORY' | 'DIRECTORY_UNAVAILABLE';
    isComplete: boolean;
    monitoredRooms: number;
    activeEventsCount: number;
    reason: string;
    lastRefreshedAt: string;
  };
}

/**
 * Exact representation of sg.bigo.live.lotterytools.protocol.LotteryToolsInfo
 */
export interface LotteryToolsInfo {
  actId: string;
  condType: number; // 0=Free, 1=Fans, 2=Gift, 3=Share, 4=Password
  content: string; // Password phrase or gift description
  drawCountdown: number; // Countdown seconds remaining
  endLotteryCountdown: number;
  giftIcon: string;
  giftId: number;
  giftName: string;
  isInBlackList: number;
  joinFansFinishState: number; // 0=not finished, 1=finished
  joinType: number;
  link: string;
  meetCondPeopleNum: number;
  prizeNum: number; // e.g. 100
  prizePersonNum: number; // e.g. 10 recipients
  prizeType: number; // 1=Diamond
  refuseParticipateType: number; // 0=Able to join
  remindGetAwardUrl: string;
  roomId: string; // 64-bit room ID
  selfDefinePrize: string;
  sendGiftFinishState: number; // 0=not finished, 1=finished
  sendPassFinishState: number; // 0=not finished, 1=finished
  shareRoomFinishState: number; // 0=not finished, 1=finished
  switchState: number;
  userIcon: string; // Streamer avatar URL
  userNickName: string; // Streamer name (e.g. "BAshA")
  userUid: number; // Streamer UID
}

/**
 * Exact representation of sg.bigo.live.protocol.room.playcenter.EntranceInfoV6
 */
export interface EntranceInfoV6 {
  entranceId?: number;
  name?: string;
  activityId: number; // x (e.g. 90991 for Big Winner)
  gameId: number; // a (e.g. 12 for Big Winner)
  comment: string; // w (Title, e.g. "Big Winner", "Fan Lottery", "Diamond Task")
  showUrl: string; // z (Icon URL)
  linkUrl: string; // y (H5 URL)
  webShowType: number; // v (0=normal, 1=float)
  deepLink: string; // u
  labelText?: string; // l
}

/**
 * 8 distinct lifecycle states from Android Java source
 */
export type LotteryLifecycleState =
  | '1_LOTTERY_DISCOVERED'
  | '2_USER_ELIGIBLE'
  | '3_TASK_INCOMPLETE'
  | '4_TASK_COMPLETED'
  | '5_PARTICIPATION_CONFIRMED'
  | '6_WAITING_FOR_DRAW'
  | '7_WINNER_OR_NONWINNER'
  | '8_REWARD_CREDITED';

// ============================================================================
// V19 Multi-Account Fan Lottery Types & Canonical 12-State Lifecycle
// ============================================================================

export type V19AccountEligibilityState =
  | 'ELIGIBLE_VERIFIED'
  | 'ELIGIBILITY_ESTIMATED'
  | 'ELIGIBILITY_UNKNOWN'
  | 'CONDITION_INCOMPLETE'
  | 'REQUIREMENT_INCOMPLETE'
  | 'SESSION_EXPIRED'
  | 'AUTHORIZATION_REQUIRED'
  | 'NOT_ELIGIBLE';

export type V19ParticipationLifecycleState =
  | 'LOTTERY_DISCOVERED'
  | 'ACCOUNT_SELECTED'
  | 'ELIGIBILITY_CHECKING'
  | 'ELIGIBILITY_ESTIMATED'
  | 'ELIGIBILITY_VERIFIED'
  | 'ELIGIBLE_VERIFIED'
  | 'CONDITION_INCOMPLETE'
  | 'REQUIREMENT_INCOMPLETE'
  | 'PARTICIPATION_REQUESTED'
  | 'AWAITING_UPSTREAM_CONFIRMATION'
  | 'PARTICIPATION_CONFIRMED'
  | 'WAITING_FOR_DRAW'
  | 'RESULT_CONFIRMED'
  | 'REWARD_PENDING'
  | 'WALLET_RECONCILED'
  | 'UPSTREAM_OPERATION_BLOCKED'
  | 'RESULT_UNKNOWN';

export interface AccountEligibilityResult {
  accountId: string;
  bigoId: string;
  displayName: string;
  actId: string;
  roomId: string;
  broadcasterId: string;
  state: V19AccountEligibilityState;
  reason: string;
  conditionDetails: {
    condType: number;
    condLabel: string;
    requiredDiamonds: number;
    accountDiamonds: number;
    membershipRequired: boolean;
    membershipVerified: boolean;
    sessionValid: boolean;
    sessionStatus: string;
    serverConfirmed: boolean;
  };
  evaluatedAt: string;
}

export interface V19AuditEntry {
  timestamp: string;
  previousState: V19ParticipationLifecycleState;
  nextState: V19ParticipationLifecycleState;
  trigger: string;
  evidenceSource: string | null;
  notes?: string;
}

export interface MultiAccountParticipationTask {
  id: string;
  actId: string;
  roomId: string;
  broadcasterId: string;
  accountId: string;
  bigoId: string;
  displayName: string;
  state: V19ParticipationLifecycleState;
  participationStatus?: 'NOT_SUBMITTED' | 'PARTICIPATION_CONFIRMED';
  serverConfirmed?: boolean;
  queuedLocally?: boolean;
  awaitingResult?: boolean;
  nextButtonState?: 'UNAVAILABLE' | 'AWAITING_DRAW_RESULT';
  idempotencyKey: string;
  requestedAt: string;
  updatedAt: string;
  eligibility: AccountEligibilityResult;
  upstreamStatus: ExternalDataStatus;
  upstreamSource: string | null;
  upstreamConfirmedAt: string | null;
  officialLaunchUrl: string;
  isBlocked?: boolean;
  blockReason?: string;
  canPoll?: boolean;
  drawResult: {
    isWinner: boolean;
    prizeAmount: number;
    prizeCurrency: 'DIAMONDS' | 'BEANS';
    confirmedAt: string;
    notificationSource: string;
  } | null;
  walletReconciliation: {
    reconciled: boolean;
    previousBalance: number;
    currentBalance: number;
    reconciledAt: string;
    verificationSource: string;
  } | null;
  auditLog: V19AuditEntry[];
}

export interface MultiAccountCoordinationResult {
  actId: string;
  roomId: string;
  broadcasterId: string;
  totalRequested: number;
  eligibleCount: number;
  tasksCreated: number;
  skippedCount: number;
  tasks: MultiAccountParticipationTask[];
  summary: string;
  timestamp: string;
}

