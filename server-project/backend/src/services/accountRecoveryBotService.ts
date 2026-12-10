import fs from 'fs';
import path from 'path';
import { DataStore } from './store';
import { JavaServiceClient } from './javaServiceClient';
import { MariaDbSyncService } from './mariadbSync';
import {
  QuarantineState,
  EffectiveAccountStatus,
  getDefaultQuarantinePath,
  clearQuarantineCache,
  loadQuarantineMap,
  getAccountQuarantineState,
  resolveSessionVerificationState,
  computeEffectiveAccountStatus,
} from './reloginQuarantine';

export type RecoveryRunState = 'IDLE' | 'RUNNING' | 'PAUSED' | 'STOPPED';

export type RecoveryStage =
  | 'VERIFIED_ACTIVE'
  | 'RECOVERY_ELIGIBLE'
  | 'VALIDATING_SESSION'
  | 'WAITING_FOR_OWNER_OTP'
  | 'RECOVERED'
  | 'REAUTH_FAILED'
  | 'PROVIDER_RESTRICTED'
  | 'PENDING_MANUAL_REVIEW';

export type RecoveryPriority =
  | 'P1_CLEAN_UNVERIFIED'
  | 'P2_KICKED_WITH_BALANCE'
  | 'P3_KICKED_ZERO_BALANCE'
  | 'P4_PROVIDER_RESTRICTED'
  | 'P0_VERIFIED';

export interface RecoveryAccountRecord {
  accountId: string;
  bigoId: string;
  displayName: string;
  phoneMasked: string | null;
  hasPhone: boolean;
  diamonds: number | null;
  beans: number | null;
  studioBeans: number | null;
  priority: RecoveryPriority;
  priorityRank: number;
  effectiveAccountStatus: EffectiveAccountStatus;
  quarantineState: QuarantineState | null;
  stage: RecoveryStage;
  requiredNextAction: string;
  lastAttemptAt: string | null;
  lastRecoveredAt: string | null;
  lastError: string | null;
  lastResCode: number | null;
  otpRequestedAt: string | null;
}

export interface RecoveryHistoryEvent {
  id: string;
  timestamp: string;
  accountId: string | null;
  action: string;
  outcome: 'INFO' | 'SUCCESS' | 'REJECTED' | 'BLOCKED' | 'ERROR';
  message: string;
  resCode?: number | null;
}

export interface RecoveryBotCounts {
  totalAudited: number;
  verifiedActive: number;
  recoveryEligible: number;
  waitingForOwnerOtp: number;
  successfullyRecovered: number;
  reauthFailed: number;
  providerRestricted: number;
  pendingManualReview: number;
}

export interface RecoveryBotStateSnapshot {
  runState: RecoveryRunState;
  lastAuditAt: string | null;
  updatedAt: string | null;
  activeAccountId: string | null;
  counts: RecoveryBotCounts;
  accounts: RecoveryAccountRecord[];
  history: RecoveryHistoryEvent[];
}

export interface RecoveryActionResult {
  ok: boolean;
  statusCode: number;
  errorCode?: string;
  message: string;
  account?: RecoveryAccountRecord | null;
  upstreamResCode?: number | null;
  state: RecoveryBotStateSnapshot;
}

interface PersistedRecoveryBotState {
  runState: RecoveryRunState;
  lastAuditAt: string | null;
  updatedAt: string | null;
  accounts: RecoveryAccountRecord[];
  history: RecoveryHistoryEvent[];
}

interface RecoveryBotDependencies {
  stateFilePath?: string;
  quarantineFilePath?: string;
  javaClient?: any;
  store?: any;
  mariadbSync?: any;
}

const MAX_HISTORY_EVENTS = 200;

export function maskPhoneNumber(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.includes('*')) return trimmed;
  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 4) return '****';
  if (digits.length <= 6) {
    return `${hasPlus ? '+' : ''}****${digits.slice(-2)}`;
  }
  const prefix = digits.slice(0, 2);
  const suffix = digits.slice(-4);
  return `${hasPlus ? '+' : ''}${prefix}****${suffix}`;
}

function parsePhoneForOtp(account: any, override?: { countryCode?: string; phoneNumber?: string }): {
  countryCode: string;
  phoneNumber: string;
} | null {
  const rawOverridePhone = typeof override?.phoneNumber === 'string' ? override.phoneNumber.trim() : '';
  const rawOverrideCc = typeof override?.countryCode === 'string' ? override.countryCode.replace(/\D/g, '') : '';
  if (rawOverridePhone) {
    const cleanDigits = rawOverridePhone.replace(/\D/g, '');
    if (cleanDigits.length >= 6) {
      return {
        countryCode: rawOverrideCc || String(account?.phoneCountryCode || '').replace(/\D/g, '') || '1',
        phoneNumber: rawOverridePhone,
      };
    }
  }

  const candidateRaw = [account?.userSuppliedPhone, account?.phoneNumber]
    .find((v) => typeof v === 'string' && v.trim().length >= 6 && !v.includes('*'));
  if (!candidateRaw) return null;

  const trimmed = String(candidateRaw).trim();
  const explicitCc = String(account?.phoneCountryCode || '').replace(/\D/g, '');
  if (explicitCc) {
    return { countryCode: explicitCc, phoneNumber: trimmed };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length < 6) return null;
  return { countryCode: digits.slice(0, Math.min(3, Math.max(1, digits.length - 8))), phoneNumber: trimmed };
}

function getNumericBalance(val: unknown): number | null {
  return typeof val === 'number' && Number.isFinite(val) ? val : null;
}

function isUpstreamAuthConfirmed(res: any): boolean {
  if (!res || typeof res !== 'object') return false;
  if (res.success === false) return false;
  const code = res.resCode !== undefined && res.resCode !== null ? Number(res.resCode) : null;
  if (code !== null && [436, 456, 466, 525, 527, 535, 666].includes(code)) {
    return false;
  }
  if (res.isAuthenticated === true) return true;
  if (res.account && (res.account.linkdAuthenticated === true || res.account.isSessionValid === true)) return true;
  if (res.success === true && (code === 200 || code === 0 || code === null)) return true;
  return false;
}

function isUpstreamOtpDispatched(res: any): boolean {
  if (!res || typeof res !== 'object') return false;
  if (res.success === false || res.smsDispatched === false) return false;
  const code = res.resCode !== undefined && res.resCode !== null ? Number(res.resCode) : null;
  if (code !== null && [456, 466, 525, 666].includes(code)) return false;
  if (res.smsDispatched === true) return true;
  if (res.success === true) return true;
  if (code !== null && [0, 200, 522].includes(code)) return true;
  return false;
}

function normalizeQuarantineEntryState(entry: any): QuarantineState | null {
  const raw = typeof entry === 'string'
    ? entry
    : (entry?.quarantinedState || entry?.quarantineState || entry?.state || entry?.status);
  if (typeof raw !== 'string') return null;
  const up = raw.trim().toUpperCase();
  if (up === 'BANNED') return 'BANNED';
  if (up === 'KICKED') return 'KICKED';
  return null;
}

export class AccountRecoveryBotService {
  private static instance: AccountRecoveryBotService | null = null;

  private readonly stateFilePath: string;
  private readonly quarantineFilePath?: string;
  private readonly injectedJavaClient?: any;
  private readonly injectedStore?: any;
  private readonly injectedMariadbSync?: any;

  private runState: RecoveryRunState = 'IDLE';
  private lastAuditAt: string | null = null;
  private updatedAt: string | null = null;
  private activeAccountId: string | null = null;
  private accountsMap: Map<string, RecoveryAccountRecord> = new Map();
  private history: RecoveryHistoryEvent[] = [];

  private constructor(deps?: RecoveryBotDependencies) {
    this.stateFilePath =
      deps?.stateFilePath || path.join(process.cwd(), 'data', 'account_recovery_bot_state.json');
    this.quarantineFilePath = deps?.quarantineFilePath;
    this.injectedJavaClient = deps?.javaClient;
    this.injectedStore = deps?.store;
    this.injectedMariadbSync = deps?.mariadbSync;
    this.loadStateFromDisk();
  }

  public static getInstance(): AccountRecoveryBotService {
    if (!AccountRecoveryBotService.instance) {
      AccountRecoveryBotService.instance = new AccountRecoveryBotService();
    }
    return AccountRecoveryBotService.instance;
  }

  /**
   * Isolated test helper: resets singleton with temp files and optional stubbed dependencies.
   */
  public static resetInstanceForTest(deps?: RecoveryBotDependencies): AccountRecoveryBotService {
    AccountRecoveryBotService.instance = new AccountRecoveryBotService(deps);
    return AccountRecoveryBotService.instance;
  }

  private getStore(): any {
    return this.injectedStore || DataStore.getInstance();
  }

  private getJavaClient(): any {
    return this.injectedJavaClient || JavaServiceClient.getInstance();
  }

  private getMariadbSync(): any {
    return this.injectedMariadbSync || MariaDbSyncService.getInstance();
  }

  private loadStateFromDisk(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed: Partial<PersistedRecoveryBotState> = JSON.parse(raw);
      if (
        parsed.runState === 'IDLE' ||
        parsed.runState === 'RUNNING' ||
        parsed.runState === 'PAUSED' ||
        parsed.runState === 'STOPPED'
      ) {
        this.runState = parsed.runState;
      }
      if (typeof parsed.lastAuditAt === 'string' || parsed.lastAuditAt === null) {
        this.lastAuditAt = parsed.lastAuditAt ?? null;
      }
      if (typeof parsed.updatedAt === 'string' || parsed.updatedAt === null) {
        this.updatedAt = parsed.updatedAt ?? null;
      }
      if (Array.isArray(parsed.accounts)) {
        this.accountsMap.clear();
        for (const rec of parsed.accounts) {
          if (rec && typeof rec.accountId === 'string') {
            this.accountsMap.set(rec.accountId, {
              ...rec,
              phoneMasked: maskPhoneNumber(rec.phoneMasked),
            });
          }
        }
      }
      if (Array.isArray(parsed.history)) {
        this.history = parsed.history.slice(0, MAX_HISTORY_EVENTS);
      }
    } catch {
      // Corrupt or missing state file starts cleanly without mutating any accounts
    }
  }

  private saveStateToDisk(): void {
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      this.updatedAt = new Date().toISOString();
      const payload: PersistedRecoveryBotState = {
        runState: this.runState,
        lastAuditAt: this.lastAuditAt,
        updatedAt: this.updatedAt,
        accounts: this.getSortedAccounts(),
        history: this.history.slice(0, MAX_HISTORY_EVENTS),
      };
      const tmpPath = `${this.stateFilePath}.tmp.${process.pid}.${Date.now()}`;
      fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.stateFilePath);
    } catch {
      // Non-fatal persistence error; keep in-memory state intact
    }
  }

  private appendHistory(
    accountId: string | null,
    action: string,
    outcome: RecoveryHistoryEvent['outcome'],
    message: string,
    resCode?: number | null
  ): void {
    const evt: RecoveryHistoryEvent = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      accountId,
      action,
      outcome,
      message,
      ...(resCode !== undefined ? { resCode } : {}),
    };
    this.history.unshift(evt);
    if (this.history.length > MAX_HISTORY_EVENTS) {
      this.history = this.history.slice(0, MAX_HISTORY_EVENTS);
    }
  }

  private getSortedAccounts(): RecoveryAccountRecord[] {
    const rankOrder = (p: RecoveryPriority): number => {
      switch (p) {
        case 'P1_CLEAN_UNVERIFIED': return 1;
        case 'P2_KICKED_WITH_BALANCE': return 2;
        case 'P3_KICKED_ZERO_BALANCE': return 3;
        case 'P4_PROVIDER_RESTRICTED': return 4;
        case 'P0_VERIFIED': return 5;
      }
    };

    return Array.from(this.accountsMap.values()).sort((a, b) => {
      const ra = rankOrder(a.priority);
      const rb = rankOrder(b.priority);
      if (ra !== rb) return ra - rb;

      if (a.priority === 'P1_CLEAN_UNVERIFIED' || a.priority === 'P2_KICKED_WITH_BALANCE') {
        const da = a.diamonds ?? -1;
        const db = b.diamonds ?? -1;
        if (da !== db) return db - da;
        const ba = a.beans ?? -1;
        const bb = b.beans ?? -1;
        if (ba !== bb) return bb - ba;
      }

      return a.accountId.localeCompare(b.accountId);
    });
  }

  private computeCounts(accounts: RecoveryAccountRecord[]): RecoveryBotCounts {
    const counts: RecoveryBotCounts = {
      totalAudited: accounts.length,
      verifiedActive: 0,
      recoveryEligible: 0,
      waitingForOwnerOtp: 0,
      successfullyRecovered: 0,
      reauthFailed: 0,
      providerRestricted: 0,
      pendingManualReview: 0,
    };
    for (const a of accounts) {
      switch (a.stage) {
        case 'VERIFIED_ACTIVE': counts.verifiedActive++; break;
        case 'RECOVERY_ELIGIBLE':
        case 'VALIDATING_SESSION':
          counts.recoveryEligible++;
          break;
        case 'WAITING_FOR_OWNER_OTP': counts.waitingForOwnerOtp++; break;
        case 'RECOVERED': counts.successfullyRecovered++; break;
        case 'REAUTH_FAILED': counts.reauthFailed++; break;
        case 'PROVIDER_RESTRICTED': counts.providerRestricted++; break;
        case 'PENDING_MANUAL_REVIEW': counts.pendingManualReview++; break;
      }
    }
    return counts;
  }

  private phoneMapCache: { loadedAt: number; map: Map<string, string> } | null = null;

  /**
   * Reads ONLY column 0 (accountId) and column 1 (unmasked E.164 phone) from java-service/data/accounts.txt.
   * Never reads passwords, tokens, or other columns; never writes unmasked phones to recovery state JSON.
   */
  private loadUnmaskedPhonesMap(): Map<string, string> {
    const now = Date.now();
    if (this.phoneMapCache && now - this.phoneMapCache.loadedAt < 60_000) {
      return this.phoneMapCache.map;
    }
    const map = new Map<string, string>();
    const candidates = [
      path.resolve(__dirname, '../../../java-service/data/accounts.txt'),
      path.resolve(process.cwd(), '../java-service/data/accounts.txt'),
      '/var/www/bigogreedy/java-service/data/accounts.txt',
    ];
    for (const filePath of candidates) {
      try {
        if (!fs.existsSync(filePath)) continue;
        const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith('#')) continue;
          const sepIdx1 = line.indexOf('|');
          if (sepIdx1 <= 0) continue;
          const accId = line.slice(0, sepIdx1).trim();
          const sepIdx2 = line.indexOf('|', sepIdx1 + 1);
          const phoneCol = (sepIdx2 > sepIdx1 ? line.slice(sepIdx1 + 1, sepIdx2) : line.slice(sepIdx1 + 1)).trim();
          if (accId && phoneCol && !phoneCol.includes('*') && /^\+?\d{6,16}$/.test(phoneCol.replace(/\s+/g, ''))) {
            map.set(accId, phoneCol);
          }
        }
        if (map.size > 0) break;
      } catch {
        // try next candidate
      }
    }
    // Fallback for accounts whose accounts.txt phone column is masked: read numeric E.164 userId from lbs_session_<id>.json
    const sessionDirs = [
      path.resolve(__dirname, '../../../java-service/data'),
      path.resolve(process.cwd(), '../java-service/data'),
      '/var/www/bigogreedy/java-service/data',
    ];
    for (const dirPath of sessionDirs) {
      try {
        if (!fs.existsSync(dirPath)) continue;
        const files = fs.readdirSync(dirPath).filter((f) => f.startsWith('lbs_session_') && f.endsWith('.json'));
        if (files.length === 0) continue;
        for (const f of files) {
          const accId = f.slice('lbs_session_'.length, -'.json'.length);
          if (!accId || map.has(accId)) continue;
          try {
            const raw = fs.readFileSync(path.join(dirPath, f), 'utf8');
            const m = raw.match(/"userId"\s*:\s*"(\d{8,15})"/);
            if (m && m[1]) {
              map.set(accId, `+${m[1]}`);
            }
          } catch {
            // skip unreadable file
          }
        }
        break;
      } catch {
        // try next dir
      }
    }
    this.phoneMapCache = { loadedAt: now, map };
    return map;
  }

  public getState(): RecoveryBotStateSnapshot {
    const store = this.getStore();
    const unmaskedPhones = this.loadUnmaskedPhonesMap();
    const accounts = this.getSortedAccounts().map((a) => {
      const rawAcc: any = store?.accounts?.get?.(a.accountId);
      const rawPhone =
        unmaskedPhones.get(a.accountId) ||
        rawAcc?.userSuppliedPhone ||
        rawAcc?.phoneNumber ||
        null;
      const cleanPhone = rawPhone && !String(rawPhone).includes('*') ? String(rawPhone).trim() : null;
      return cleanPhone ? ({ ...a, phone: cleanPhone } as RecoveryAccountRecord & { phone?: string | null }) : a;
    });
    return {
      runState: this.runState,
      lastAuditAt: this.lastAuditAt,
      updatedAt: this.updatedAt,
      activeAccountId: this.activeAccountId,
      counts: this.computeCounts(accounts),
      accounts,
      history: this.history.slice(0, MAX_HISTORY_EVENTS),
    };
  }

  /**
   * Local read-only audit of all accounts in store + relogin_quarantine.json.
   * Assigns strict priority tiers (P1 -> P2 -> P3 -> P4) without making any network calls.
   */
  public runLocalAudit(): RecoveryBotStateSnapshot {
    const store = this.getStore();
    const quarantineMap = loadQuarantineMap(this.quarantineFilePath);
    const nextMap = new Map<string, RecoveryAccountRecord>();
    const nowIso = new Date().toISOString();

    for (const rawAcc of Array.from(store.accounts.values()) as any[]) {
      const accountId = String(rawAcc?.id || rawAcc?.accountId || rawAcc?.localAccountId || '').trim();
      if (!accountId) continue;

      const prev = this.accountsMap.get(accountId);
      const quarantineState = getAccountQuarantineState(rawAcc, quarantineMap);
      const sessionVerificationState = resolveSessionVerificationState(rawAcc);
      const effectiveAccountStatus = computeEffectiveAccountStatus(sessionVerificationState, quarantineState);

      const diamonds = getNumericBalance(rawAcc.diamonds);
      const beans = getNumericBalance(rawAcc.beans);
      const studioBeans = getNumericBalance(rawAcc.publicStudioBeans ?? rawAcc.studioBeans);
      const hasBalance = (diamonds ?? 0) > 0 || (beans ?? 0) > 0 || (studioBeans ?? 0) > 0;

      const rawPhone = rawAcc.userSuppliedPhone || rawAcc.phoneNumber || rawAcc.phoneNumberMasked || null;
      const phoneMasked = maskPhoneNumber(rawPhone);
      const hasPhone = Boolean(rawPhone && String(rawPhone).trim().length >= 4);

      let priority: RecoveryPriority;
      let priorityRank: number;
      let stage: RecoveryStage;
      let requiredNextAction: string;

      if (effectiveAccountStatus === 'PROVIDER_RESTRICTED' || quarantineState === 'BANNED') {
        priority = 'P4_PROVIDER_RESTRICTED';
        priorityRank = 4;
        stage = 'PROVIDER_RESTRICTED';
        requiredNextAction = 'Excluded — provider-restricted (BANNED); never retried';
      } else if (effectiveAccountStatus === 'AUTHENTICATED_VERIFIED') {
        priority = 'P0_VERIFIED';
        priorityRank = 0;
        stage = prev?.stage === 'RECOVERED' ? 'RECOVERED' : 'VERIFIED_ACTIVE';
        requiredNextAction = 'None — session live-verified';
      } else if (effectiveAccountStatus === 'SESSION_STORED_UNVERIFIED') {
        priority = 'P1_CLEAN_UNVERIFIED';
        priorityRank = 1;
        if (prev?.stage === 'WAITING_FOR_OWNER_OTP' || prev?.stage === 'REAUTH_FAILED') {
          stage = prev.stage;
          requiredNextAction = prev.requiredNextAction;
        } else {
          stage = 'RECOVERY_ELIGIBLE';
          requiredNextAction = 'Validate existing local session';
        }
      } else {
        // REAUTH_REQUIRED (KICKED)
        priority = hasBalance ? 'P2_KICKED_WITH_BALANCE' : 'P3_KICKED_ZERO_BALANCE';
        priorityRank = hasBalance ? 2 : 3;
        if (!hasPhone) {
          stage = 'PENDING_MANUAL_REVIEW';
          requiredNextAction = 'Manual review: missing phone/credentials';
        } else if (prev?.stage === 'WAITING_FOR_OWNER_OTP' || prev?.stage === 'REAUTH_FAILED') {
          stage = prev.stage;
          requiredNextAction = prev.requiredNextAction;
        } else {
          stage = 'RECOVERY_ELIGIBLE';
          requiredNextAction = 'Owner: Request & submit official SMS OTP';
        }
      }

      nextMap.set(accountId, {
        accountId,
        bigoId: String(rawAcc.serverVerifiedBigoId || rawAcc.bigoId || ''),
        displayName: String(rawAcc.displayName || rawAcc.serverVerifiedNickname || rawAcc.nickname || accountId),
        phoneMasked,
        hasPhone,
        diamonds,
        beans,
        studioBeans,
        priority,
        priorityRank,
        effectiveAccountStatus,
        quarantineState,
        stage,
        requiredNextAction,
        lastAttemptAt: prev?.lastAttemptAt ?? null,
        lastRecoveredAt: prev?.lastRecoveredAt ?? null,
        lastError: stage === 'PROVIDER_RESTRICTED' ? 'Provider-restricted (BANNED)' : (prev?.lastError ?? null),
        lastResCode: prev?.lastResCode ?? null,
        otpRequestedAt: prev?.otpRequestedAt ?? null,
      });
    }

    this.accountsMap = nextMap;
    this.lastAuditAt = nowIso;
    this.appendHistory(null, 'LOCAL_AUDIT', 'INFO', `Local audit completed across ${nextMap.size} accounts.`);
    this.saveStateToDisk();
    return this.getState();
  }

  /**
   * Starts safe human-in-the-loop recovery:
   * - Runs local audit.
   * - Validates P1 clean unverified accounts' existing local sessions one-by-one (no SMS).
   * - Prepares P2/P3 KICKED accounts into WAITING_FOR_OWNER_OTP (ZERO bulk SMS calls).
   * - Never touches P4 PROVIDER_RESTRICTED (BANNED) accounts.
   */
  public async start(): Promise<RecoveryBotStateSnapshot> {
    this.runLocalAudit();
    this.runState = 'RUNNING';
    this.appendHistory(null, 'BOT_START', 'INFO', 'Account Recovery Bot started (human-in-the-loop mode; zero bulk SMS).');
    this.saveStateToDisk();
    return this.executeSafePass();
  }

  public pause(): RecoveryBotStateSnapshot {
    this.runState = 'PAUSED';
    this.activeAccountId = null;
    this.appendHistory(null, 'BOT_PAUSE', 'INFO', 'Account Recovery Bot paused by operator.');
    this.saveStateToDisk();
    return this.getState();
  }

  public async resume(): Promise<RecoveryBotStateSnapshot> {
    this.runLocalAudit();
    this.runState = 'RUNNING';
    this.appendHistory(null, 'BOT_RESUME', 'INFO', 'Account Recovery Bot resumed by operator.');
    this.saveStateToDisk();
    return this.executeSafePass();
  }

  public stop(): RecoveryBotStateSnapshot {
    this.runState = 'STOPPED';
    this.activeAccountId = null;
    this.appendHistory(null, 'BOT_STOP', 'INFO', 'Account Recovery Bot stopped by operator.');
    this.saveStateToDisk();
    return this.getState();
  }

  private async executeSafePass(): Promise<RecoveryBotStateSnapshot> {
    const ordered = this.getSortedAccounts();

    // Step 1: Validate P1 clean unverified accounts one-by-one via existing session check (never SMS)
    for (const rec of ordered) {
      if (this.runState !== 'RUNNING') break;
      if (rec.priority === 'P1_CLEAN_UNVERIFIED' && rec.stage === 'RECOVERY_ELIGIBLE') {
        await this.validateAccount(rec.accountId);
      }
    }

    // Step 2: Prepare P2/P3 KICKED accounts into WAITING_FOR_OWNER_OTP (NEVER call SMS OTP automatically)
    for (const rec of this.getSortedAccounts()) {
      if (this.runState !== 'RUNNING') break;
      if (
        (rec.priority === 'P2_KICKED_WITH_BALANCE' || rec.priority === 'P3_KICKED_ZERO_BALANCE') &&
        rec.stage === 'RECOVERY_ELIGIBLE'
      ) {
        rec.stage = 'WAITING_FOR_OWNER_OTP';
        rec.requiredNextAction = 'Owner: Request & submit official SMS OTP';
        this.accountsMap.set(rec.accountId, rec);
        this.appendHistory(
          rec.accountId,
          'PREPARE_OWNER_OTP',
          'INFO',
          `Account queued in WAITING_FOR_OWNER_OTP (${rec.priority}; awaiting explicit owner OTP action).`
        );
      }
    }

    this.activeAccountId = null;
    this.saveStateToDisk();
    return this.getState();
  }

  private checkProviderRestricted(accountId: string, account?: any): RecoveryActionResult | null {
    const quarantineMap = loadQuarantineMap(this.quarantineFilePath);
    const liveQuarantine = account
      ? getAccountQuarantineState(account, quarantineMap)
      : quarantineMap.get(accountId) || null;
    const audited = this.accountsMap.get(accountId);

    if (liveQuarantine === 'BANNED' || audited?.stage === 'PROVIDER_RESTRICTED' || audited?.quarantineState === 'BANNED') {
      this.appendHistory(
        accountId,
        'BLOCKED_RESTRICTED',
        'BLOCKED',
        `Blocked recovery action for provider-restricted (BANNED) account ${accountId}.`
      );
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 403,
        errorCode: 'PROVIDER_RESTRICTED_ACCOUNT',
        message: `Account ${accountId} is provider-restricted (BANNED) and is strictly excluded from recovery workflows.`,
        account: audited || null,
        state: this.getState(),
      };
    }
    return null;
  }

  /**
   * Clears ONLY a 'KICKED' entry from relogin_quarantine.json after genuine upstream recovery.
   * NEVER deletes or alters 'BANNED' entries.
   */
  private clearKickedQuarantineEntry(account: any): boolean {
    const targetPath = this.quarantineFilePath || getDefaultQuarantinePath();
    if (!fs.existsSync(targetPath)) return false;

    const idSet = new Set(
      [account?.id, account?.accountId, account?.localAccountId, account?.serverVerifiedBigoId, account?.bigoId]
        .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
        .map((v) => String(v).trim())
    );
    if (idSet.size === 0) return false;

    try {
      const raw = fs.readFileSync(targetPath, 'utf8');
      const parsed = JSON.parse(raw);
      let modified = false;

      const filterArray = (arr: any[]): any[] =>
        arr.filter((item) => {
          if (!item || typeof item !== 'object') return true;
          const st = normalizeQuarantineEntryState(item);
          if (st !== 'KICKED') return true; // NEVER touch BANNED
          const itemIds = [item.accountId, item.localAccountId, item.id, item.bigoId, item.uid]
            .filter((v) => v !== undefined && v !== null)
            .map((v) => String(v).trim());
          const matches = itemIds.some((id) => idSet.has(id));
          if (matches) modified = true;
          return !matches;
        });

      const cleanObject = (obj: Record<string, any>) => {
        for (const [key, val] of Object.entries(obj)) {
          const st = normalizeQuarantineEntryState(val);
          if (st !== 'KICKED') continue; // NEVER touch BANNED
          const valIds = val && typeof val === 'object'
            ? [val.accountId, val.localAccountId, val.id, val.bigoId, val.uid]
                .filter((v) => v !== undefined && v !== null)
                .map((v) => String(v).trim())
            : [];
          if (idSet.has(String(key).trim()) || valIds.some((id) => idSet.has(id))) {
            delete obj[key];
            modified = true;
          }
        }
      };

      if (Array.isArray(parsed)) {
        const next = filterArray(parsed);
        if (modified) {
          const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
          fs.writeFileSync(tmpPath, JSON.stringify(next, null, 2), 'utf8');
          fs.renameSync(tmpPath, targetPath);
          clearQuarantineCache();
        }
        return modified;
      }

      if (parsed && typeof parsed === 'object') {
        const wrapperKey = ['entries', 'accounts', 'quarantined'].find((k) => parsed[k] && typeof parsed[k] === 'object');
        if (wrapperKey) {
          if (Array.isArray(parsed[wrapperKey])) {
            parsed[wrapperKey] = filterArray(parsed[wrapperKey]);
          } else {
            cleanObject(parsed[wrapperKey]);
          }
        } else {
          cleanObject(parsed);
        }

        if (modified) {
          const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
          fs.writeFileSync(tmpPath, JSON.stringify(parsed, null, 2), 'utf8');
          fs.renameSync(tmpPath, targetPath);
          clearQuarantineCache();
        }
      }
      return modified;
    } catch {
      return false;
    }
  }

  private async markAccountRecovered(
    account: any,
    rec: RecoveryAccountRecord,
    upstreamRes: any,
    action: string
  ): Promise<void> {
    const nowIso = new Date().toISOString();
    const store = this.getStore();

    // Clear KICKED quarantine entry (never touches BANNED)
    this.clearKickedQuarantineEntry(account);

    // Update store account truthfully without overwriting stored balances with 0
    const updatedAccount = {
      ...account,
      connectionStatus: 'CONNECTED',
      authState: upstreamRes?.account?.authState || 'AUTHENTICATED_MOBILE',
      isAuthorized: true,
      isSessionValid: true,
      linkdAuthenticated: true,
      lbsAuthenticated: true,
      sessionVerifiedAt: nowIso,
      lastVerifiedAt: nowIso,
      sessionVerificationState: 'VERIFIED',
      effectiveAccountStatus: 'AUTHENTICATED_VERIFIED',
      quarantineState: null,
    };
    store.accounts.set(rec.accountId, updatedAccount);
    if (typeof store.persistStateToDisk === 'function') {
      try {
        store.persistStateToDisk();
      } catch {
        // ignore in test stubs
      }
    }

    // Trigger MariaDB persistence if available
    try {
      const db = this.getMariadbSync();
      if (db && typeof db.syncNow === 'function') {
        await Promise.resolve(db.syncNow()).catch(() => {});
      }
    } catch {
      // non-fatal
    }

    rec.stage = 'RECOVERED';
    rec.effectiveAccountStatus = 'AUTHENTICATED_VERIFIED';
    rec.quarantineState = null;
    rec.lastAttemptAt = nowIso;
    rec.lastRecoveredAt = nowIso;
    rec.lastError = null;
    rec.lastResCode = upstreamRes?.resCode ?? 200;
    rec.requiredNextAction = 'None — recovered and verified';
    this.accountsMap.set(rec.accountId, rec);

    this.appendHistory(
      rec.accountId,
      action,
      'SUCCESS',
      `Account ${rec.accountId} genuinely recovered and verified upstream (resCode=${rec.lastResCode}).`,
      rec.lastResCode
    );
    this.saveStateToDisk();
  }

  private ensureRecord(accountId: string): { account: any; rec: RecoveryAccountRecord } | null {
    const store = this.getStore();
    const account = store.accounts.get(accountId);
    if (!account) return null;
    if (!this.accountsMap.has(accountId)) {
      this.runLocalAudit();
    }
    const rec = this.accountsMap.get(accountId);
    if (!rec) return null;
    return { account, rec };
  }

  /**
   * Single-account existing session validation via javaClient.reconnectMobileAuth({ accountId }).
   */
  public async validateAccount(accountId: string): Promise<RecoveryActionResult> {
    const id = String(accountId || '').trim();
    const pair = this.ensureRecord(id);
    const blocked = this.checkProviderRestricted(id, pair?.account);
    if (blocked) return blocked;

    if (!pair) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ACCOUNT_NOT_FOUND',
        message: `Account ${id} not found in store.`,
        state: this.getState(),
      };
    }

    const { account, rec } = pair;
    const nowIso = new Date().toISOString();
    this.activeAccountId = id;
    rec.stage = 'VALIDATING_SESSION';
    rec.lastAttemptAt = nowIso;
    this.accountsMap.set(id, rec);
    this.saveStateToDisk();

    try {
      const javaClient = this.getJavaClient();
      const res = await javaClient.reconnectMobileAuth({ accountId: id });
      const resCode = res?.resCode !== undefined && res?.resCode !== null ? Number(res.resCode) : null;

      if (isUpstreamAuthConfirmed(res)) {
        await this.markAccountRecovered(account, rec, res, 'VALIDATE_SESSION');
        this.activeAccountId = null;
        this.saveStateToDisk();
        return {
          ok: true,
          statusCode: 200,
          message: `Session for ${id} validated and confirmed upstream.`,
          account: this.accountsMap.get(id) || rec,
          upstreamResCode: resCode ?? 200,
          state: this.getState(),
        };
      }

      const reason = res?.message || res?.reason || res?.error || 'Upstream session validation did not confirm active authentication.';
      rec.lastResCode = resCode;
      rec.lastError = String(reason);
      if (rec.quarantineState === 'KICKED' || rec.effectiveAccountStatus === 'REAUTH_REQUIRED') {
        rec.stage = 'WAITING_FOR_OWNER_OTP';
        rec.requiredNextAction = 'Owner: Request & submit official SMS OTP';
      } else {
        rec.stage = 'REAUTH_FAILED';
        rec.requiredNextAction = 'Owner: Request & submit official SMS OTP or review error';
      }
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'VALIDATE_SESSION', 'REJECTED', `Session validation failed for ${id}: ${reason}`, resCode);
      this.activeAccountId = null;
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'SESSION_VALIDATION_FAILED',
        message: String(reason),
        account: rec,
        upstreamResCode: resCode,
        state: this.getState(),
      };
    } catch (err: any) {
      rec.lastError = err?.message || 'Upstream reconnect error';
      rec.stage = rec.quarantineState === 'KICKED' ? 'WAITING_FOR_OWNER_OTP' : 'REAUTH_FAILED';
      rec.requiredNextAction = 'Owner: Request & submit official SMS OTP or retry later';
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'VALIDATE_SESSION', 'ERROR', `Session validation error for ${id}: ${rec.lastError}`);
      this.activeAccountId = null;
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 502,
        errorCode: 'UPSTREAM_ERROR',
        message: rec.lastError || 'Upstream reconnect error',
        account: rec,
        state: this.getState(),
      };
    }
  }

  /**
   * Explicit owner-triggered single-account official SMS OTP request.
   * NEVER called in a loop or automatically by start()/resume().
   */
  public async requestOwnerOtp(
    accountId: string,
    override?: { countryCode?: string; phoneNumber?: string }
  ): Promise<RecoveryActionResult> {
    const id = String(accountId || '').trim();
    const pair = this.ensureRecord(id);
    const blocked = this.checkProviderRestricted(id, pair?.account);
    if (blocked) return blocked;

    if (!pair) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ACCOUNT_NOT_FOUND',
        message: `Account ${id} not found in store.`,
        state: this.getState(),
      };
    }

    const { account, rec } = pair;
    const diskPhone = this.loadUnmaskedPhonesMap().get(id);
    const enrichedAccount = diskPhone ? { ...account, userSuppliedPhone: diskPhone, phoneNumber: diskPhone } : account;
    const phoneParts = parsePhoneForOtp(enrichedAccount, override);
    if (!phoneParts) {
      rec.stage = 'PENDING_MANUAL_REVIEW';
      rec.lastError = 'Missing unmasked phone number required for official SMS OTP request.';
      rec.requiredNextAction = 'Manual review: supply phone number for official SMS OTP';
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'REQUEST_OWNER_OTP', 'REJECTED', rec.lastError);
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'MISSING_PHONE_NUMBER',
        message: rec.lastError,
        account: rec,
        state: this.getState(),
      };
    }

    const nowIso = new Date().toISOString();
    this.activeAccountId = id;
    rec.lastAttemptAt = nowIso;

    try {
      const javaClient = this.getJavaClient();
      const res = typeof javaClient.callJava === 'function'
        ? await javaClient.callJava('/internal/accounts/sms-request', {
            method: 'POST',
            body: {
              accountId: id,
              countryCode: phoneParts.countryCode,
              phoneNumber: phoneParts.phoneNumber,
            },
            timeoutMs: 15000,
          })
        : await javaClient.mobileLogin({
            countryCode: phoneParts.countryCode,
            phoneNumber: phoneParts.phoneNumber,
            expectedBigoId: rec.bigoId || undefined,
          });

      const resCode = res?.resCode !== undefined && res?.resCode !== null ? Number(res.resCode) : null;
      if (isUpstreamOtpDispatched(res)) {
        rec.stage = 'WAITING_FOR_OWNER_OTP';
        rec.otpRequestedAt = nowIso;
        rec.lastError = null;
        rec.lastResCode = resCode;
        rec.requiredNextAction = 'Owner: Enter received SMS OTP code and submit';
        this.accountsMap.set(id, rec);
        this.appendHistory(
          id,
          'REQUEST_OWNER_OTP',
          'INFO',
          `Official SMS OTP requested for ${id} (${rec.phoneMasked || 'masked'}).`,
          resCode
        );
        this.activeAccountId = null;
        this.saveStateToDisk();
        return {
          ok: true,
          statusCode: 200,
          message: res?.message || `Official SMS OTP dispatched for ${id}.`,
          account: rec,
          upstreamResCode: resCode,
          state: this.getState(),
        };
      }

      const reason = res?.message || res?.reason || res?.error || 'Upstream rejected SMS OTP request.';
      rec.stage = 'REAUTH_FAILED';
      rec.lastError = String(reason);
      rec.lastResCode = resCode;
      rec.requiredNextAction = 'Review upstream SMS OTP rejection before retrying';
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'REQUEST_OWNER_OTP', 'REJECTED', `SMS OTP request rejected for ${id}: ${reason}`, resCode);
      this.activeAccountId = null;
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'OTP_REQUEST_REJECTED',
        message: String(reason),
        account: rec,
        upstreamResCode: resCode,
        state: this.getState(),
      };
    } catch (err: any) {
      rec.stage = 'REAUTH_FAILED';
      rec.lastError = err?.message || 'Upstream SMS OTP request error';
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'REQUEST_OWNER_OTP', 'ERROR', `SMS OTP request error for ${id}: ${rec.lastError}`);
      this.activeAccountId = null;
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 502,
        errorCode: 'UPSTREAM_ERROR',
        message: rec.lastError || 'Upstream SMS OTP request error',
        account: rec,
        state: this.getState(),
      };
    }
  }

  /**
   * Explicit owner OTP submission via javaClient.verifyMobileAuth({ accountId, verificationCode }).
   * Marks RECOVERED ONLY when upstream confirms authentication. Never zeroes stored balances on failure.
   */
  public async submitOwnerOtp(accountId: string, otpCode: string): Promise<RecoveryActionResult> {
    const id = String(accountId || '').trim();
    const pair = this.ensureRecord(id);
    const blocked = this.checkProviderRestricted(id, pair?.account);
    if (blocked) return blocked;

    if (!pair) {
      return {
        ok: false,
        statusCode: 404,
        errorCode: 'ACCOUNT_NOT_FOUND',
        message: `Account ${id} not found in store.`,
        state: this.getState(),
      };
    }

    const cleanOtp = String(otpCode || '').trim();
    if (!cleanOtp) {
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'OTP_CODE_REQUIRED',
        message: 'A valid OTP verification code is required.',
        account: pair.rec,
        state: this.getState(),
      };
    }

    const { account, rec } = pair;
    const nowIso = new Date().toISOString();
    this.activeAccountId = id;
    rec.lastAttemptAt = nowIso;

    try {
      const javaClient = this.getJavaClient();
      const res = await javaClient.verifyMobileAuth({ accountId: id, verificationCode: cleanOtp });
      const resCode = res?.resCode !== undefined && res?.resCode !== null ? Number(res.resCode) : null;

      if (isUpstreamAuthConfirmed(res)) {
        await this.markAccountRecovered(account, rec, res, 'SUBMIT_OWNER_OTP');
        this.activeAccountId = null;
        this.saveStateToDisk();
        return {
          ok: true,
          statusCode: 200,
          message: `Account ${id} recovered and verified via official OTP.`,
          account: this.accountsMap.get(id) || rec,
          upstreamResCode: resCode ?? 200,
          state: this.getState(),
        };
      }

      const reason = res?.message || res?.reason || res?.error || 'Upstream rejected OTP verification.';
      rec.stage = 'REAUTH_FAILED';
      rec.lastError = String(reason);
      rec.lastResCode = resCode;
      rec.requiredNextAction = 'Owner: Request a fresh official SMS OTP and retry';
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'SUBMIT_OWNER_OTP', 'REJECTED', `OTP verification rejected for ${id}: ${reason}`, resCode);
      this.activeAccountId = null;
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 400,
        errorCode: 'OTP_VERIFICATION_FAILED',
        message: String(reason),
        account: rec,
        upstreamResCode: resCode,
        state: this.getState(),
      };
    } catch (err: any) {
      rec.stage = 'REAUTH_FAILED';
      rec.lastError = err?.message || 'Upstream OTP verification error';
      this.accountsMap.set(id, rec);
      this.appendHistory(id, 'SUBMIT_OWNER_OTP', 'ERROR', `OTP verification error for ${id}: ${rec.lastError}`);
      this.activeAccountId = null;
      this.saveStateToDisk();
      return {
        ok: false,
        statusCode: 502,
        errorCode: 'UPSTREAM_ERROR',
        message: rec.lastError || 'Upstream OTP verification error',
        account: rec,
        state: this.getState(),
      };
    }
  }
}
