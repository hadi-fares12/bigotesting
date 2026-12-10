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
  | 'GREEDY_GAME_DATA_UNAVAILABLE';

export interface ExternalDataEnvelope<T> {
  status: ExternalDataStatus;
  source: string | null;
  verifiedAt: string | null;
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
  | 'WALLET_RECONCILED';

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
  phoneCountryCode?: string;
  phoneNumberMasked?: string;
  hasEncryptedSession?: boolean;
  verificationReason?: string;
  verificationType?: 'SLIDER_CAPTCHA' | 'SMS_OTP' | 'DEVICE_CONFIRMATION' | 'NONE';
  verifiedBigoId?: string;
  verifiedNickname?: string;
  identityConfirmed?: boolean;
  source?: 'PHONE_BROWSER_LOGIN' | 'ENCRYPTED_SESSION_DISK' | 'TOKEN_MANUAL';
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
  failureSource?: 'LOCAL_ENGINE' | 'REMOTE_GATEWAY';
  limitationReason?: string;
  // V28 Disambiguated Authentication States
  authType?: 'MOBILE' | 'WEB_ONLY' | 'LOCAL_MANAGED';
  authState?: AuthenticationState;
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
  beans?: number | null;
  diamonds?: number | null;
  walletAuthorized?: boolean;
  diamondWalletState?: 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
  beanWalletState?: 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
  walletDiagnosticStatus?: 'BALANCE_VERIFIED' | 'BALANCE_STALE' | 'BALANCE_UNAVAILABLE' | 'WALLET_RESTRICTED_CONFIRMED' | 'FROZEN_BALANCE_CONFIRMED' | 'TRANSACTION_PENDING' | 'REAUTH_REQUIRED' | 'STATUS_UNKNOWN';
  // V133 WALLET-1: local annotation only — not provider-verified wallet protection
  walletPasswordNote?: 'USER_ENTERED' | null;
  walletPasswordNoteAt?: string | null;
  publicStudioBeans?: number | null;
  publicStudioBeansDisplay?: string | null;
  country?: string;
  accountLevel?: number;
  profileUpdatedAt?: string;
  isAuthorized?: boolean;
  isSessionValid?: boolean;
  sessionValid?: boolean;
  sessionStatus?: string;
  state?: string;
  lastError?: string;
  loginMethod?: string;
  // V126 Enterprise Account Registry & Group Metadata
  groupId?: string;
  groupName?: string;
  tags?: string[];
  auditLog?: Array<{ timestamp: string; action: string; actor: string; details: string }>;
  canonicalStatus?: 'REGISTERED' | 'AUTHENTICATED' | 'SESSION_VERIFIED' | 'LIMITED' | 'REAUTH_REQUIRED' | 'EXPIRED' | 'REVOKED' | 'UNVERIFIED' | 'INVALID' | 'SESSION_EXPIRING' | 'REFRESH_IN_PROGRESS' | 'REFRESH_SUCCESSFUL' | 'NETWORK_DISCONNECTED' | 'RECONNECTING' | 'RECONNECTED' | 'SESSION_REVOKED' | 'PLATFORM_RESTRICTED' | 'RECOVERY_FAILED';
  // V127 Dual Status Fields & Central Session Registry Metadata
  authenticationMethod?: 'PHONE' | 'QR' | 'GOOGLE' | 'SOCIAL' | 'OTHER';
  authenticationSessionStatus?: 'AUTHENTICATED_VERIFIED' | 'ACTIVE_BUT_VERIFICATION_STALE' | 'REFRESHING' | 'REFRESHED' | 'EXPIRING' | 'EXPIRED' | 'REVOKED' | 'REAUTH_REQUIRED' | 'PROVIDER_RESTRICTED' | 'UNKNOWN'
    | 'SESSION_RESTORED_UNVERIFIED' | 'DISCONNECTED_BY_PROVIDER' | 'PROVIDER_REJECTED';
  sessionAuthorizationStatus?: string;
  linkdConnectionStatus?: 'CONNECTED_VERIFIED' | 'CONNECTING' | 'DISCONNECTED' | 'RECOVERING' | 'CONNECTION_REJECTED' | 'NETWORK_UNAVAILABLE' | 'NOT_STARTED' | 'UNKNOWN'
    | 'NOT_CONNECTED_SINCE_RESTART' | 'DISCONNECTED_BY_PROVIDER' | 'LOGIN_UNCONFIRMED';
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
  walletCode?: string | null;
  walletCodeSource?: 'USER_ENTERED' | 'BIGO_2FA_VERIFIED' | null;
  walletCodeVerifiedAt?: string | null;
  accountPassword?: string;
  quarantineState?: 'BANNED' | 'KICKED' | string | null;
  quarantineReason?: string | null;
  quarantinedAt?: string | number | null;
  effectiveAccountStatus?: string | null;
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

export type AuthenticationState =
  | 'NOT_AUTHENTICATED'
  | 'AUTHENTICATION_IN_PROGRESS'
  | 'CONNECTION_FAILED'
  | 'CONNECTION_TIMEOUT'
  | 'REMOTE_CONNECTION_CLOSED'
  | 'RESPONSE_TIMEOUT'
  | 'INVALID_RESPONSE'
  | 'SERVER_REJECTED'
  | 'VERIFICATION_REQUIRED'
  | 'AUTHORIZATION_UNAVAILABLE'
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
  | 'AUTHENTICATED_MOBILE'
  | 'AUTHENTICATED_WEB_ONLY'
  | 'SESSION_EXPIRED'
  | 'AUTHENTICATION_FAILED';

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
  prizeType: 1 | 2 | 3;
  prizeCurrency: 'DIAMONDS' | 'BEANS' | 'CUSTOM_GIFT';
  prizeNum: number;
  prizePersonNum: number;
  condType: 0 | 1 | 2 | 3 | 4;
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
  webUrl?: string;
  verificationStatus?: 'VERIFIED_EVENT' | 'PARTIALLY_VERIFIED' | 'UNVERIFIED_EVENT' | 'EXPIRED_EVENT' | 'SOURCE_UNAVAILABLE';
  operatorReviewed?: boolean;
  operatorNotes?: string;
  userEligibility?: 'ELIGIBLE' | 'INELIGIBLE' | 'AUTHORIZATION REQUIRED';
  ineligibilityReason?: string;
  userNavigationRecordedAt?: string | null;
  participationStatus?: 'NOT_STARTED' | 'OFFICIAL_ROOM_OPENED_BY_USER' | 'REWARD_CONFIRMED' | 'NO_REWARD' | 'RESULT_PENDING' | 'PARTICIPATION_UNCONFIRMED' | 'PARTICIPATION_CONFIRMED' | 'ELIGIBLE_VERIFIED';
  isExpired?: boolean;
  closedAt?: string;
  countdownRemainingSec?: number;
}

export interface RewardLedgerRecord {
  id: string;
  actId: string;
  bigoId: string;
  roomId: string;
  boxType: TreasureBoxType;
  currencyType: 'DIAMONDS' | 'BEANS';
  reportedReward: number;
  confirmedReward: number;
  stage: RewardLedgerStage;
  lotteryState: FanLotteryState;
  serverConfirmationStatus: 'CONFIRMED' | 'PENDING' | 'REJECTED' | 'NO_REWARD' | 'NOT_VERIFIED';
  externalStatus: ExternalDataStatus;
  balanceBefore: number | null;
  balanceAfter: number | null;
  verificationTime: string;
  dataSource: string;
  transactionRef: string;
  confirmationSource: string;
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
  walletState?: 'VERIFIED_ZERO' | 'VERIFIED_NONZERO' | 'UNAVAILABLE';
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
  expectedReturnRate: number;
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
  wsRoomGateway?: IntegrationStatus;
  treasureBoxMonitor: IntegrationStatus;
  greedyGameLiveStream?: IntegrationStatus;
  greedyGameAnalytics: IntegrationStatus;
  serverAuthorityValidation: string;
  activeAccountsTotal: number;
  connectedAccountsTotal?: number;
  activeRoomsTotal: number;
  wsConnectedRoomsTotal?: number;
  timestamp: string;
}

// ============================================================================
// EXACT BIGO LIVE ANDROID v6.55.2 JAVA MODELS (PART A, B, C)
// ============================================================================

export interface RoomLotteryActMember {
  anchorIcon: string; // z: Broadcaster avatar
  anchorUid: number; // y: Broadcaster UID
  anchorName: string; // x: Broadcaster nickname
  roomId: string; // w: 64-bit live video ID
  cond: number; // v: Condition (1=Fans Group, 2=Gift, 3=Password/Share)
  condLabel?: string; // from z()
  prizeType: number; // u: Prize type (1=Diamond)
  prizeNum: number; // a: Diamond count (e.g. 100, 50)
  prizeDisplay?: string; // from w()
  remainingSeconds?: number;
  isLocalFixture?: boolean;
}

export interface PCS_RoomLotteryGetActListRes {
  seqId: number;
  resCode: number;
  webUrl: string;
  userInBlackList: number;
  anchorInBlackWhiteList: number;
  actList: RoomLotteryActMember[];
  buttonVisible: number;
  currentRoom?: RoomLotteryActMember | null;
  currentRoomCountdown?: number;
  scannedRoomsCount?: number;
  retrievedAt?: string;
  transportLimitation?: string;
  directoryStatus?: 'NO_ACTIVE_LOTTERIES_CONFIRMED' | 'LOTTERY_DIRECTORY_SOURCE_UNAVAILABLE' | 'ACTIVE_LOTTERIES_DISCOVERED';
  coverageIndicator?: {
    status: 'PARTIAL_ACTIVE_ROOM_POOL' | 'COMPLETE_UPSTREAM_DIRECTORY' | 'DIRECTORY_UNAVAILABLE';
    isComplete: boolean;
    monitoredRooms: number;
    activeEventsCount: number;
    reason: string;
    lastRefreshedAt: string;
  };
}

export interface LotteryToolsInfo {
  actId: string;
  condType: number;
  content: string;
  drawCountdown: number;
  endLotteryCountdown: number;
  giftIcon: string;
  giftId: number;
  giftName: string;
  isInBlackList: number;
  joinFansFinishState: number;
  joinType: number;
  link: string;
  meetCondPeopleNum: number;
  prizeNum: number;
  prizePersonNum: number;
  prizeType: number;
  refuseParticipateType: number;
  remindGetAwardUrl: string;
  roomId: string;
  selfDefinePrize: string;
  sendGiftFinishState: number;
  sendPassFinishState: number;
  shareRoomFinishState: number;
  switchState: number;
  userIcon: string;
  userNickName: string;
  userUid: number;
}

export interface EntranceInfoV6 {
  entranceId?: number;
  name?: string;
  activityId: number;
  gameId: number;
  comment: string;
  showUrl: string;
  linkUrl: string;
  webShowType: number;
  deepLink: string;
  labelText?: string;
}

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
  | 'UPSTREAM_OPERATION_BLOCKED';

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
    accountDiamonds: number | null;
    membershipRequired: boolean;
    membershipVerified: boolean;
    sessionValid: boolean;
    sessionStatus: string;
    serverConfirmed: boolean;
    mobileStatus?: string;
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
