import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getAccountQuarantineState } from './reloginQuarantine';

export type AccountOpState =
  | 'IDLE'
  | 'LOCKED'
  | 'REQUESTING_SMS'
  | 'AWAITING_OTP'
  | 'VERIFYING'
  | 'AUTHENTICATED'
  | 'PROVIDER_REJECTED'
  | 'CIRCUIT_OPEN'
  | 'QUARANTINED_BANNED'
  | 'FROZEN';

export type ProviderClassification =
  | 'PROVIDER_ACCEPTED'
  | 'PROVIDER_REJECTED'
  | 'PROVIDER_RESTRICTED'
  | 'ACCOUNT_RESTRICTED'
  | 'CHALLENGE_REQUIRED'
  | 'TRANSPORT_ERROR'
  | 'UNKNOWN_REASON';

export interface ProviderOutcomeClassification {
  transportStatus: number;
  providerResCode: number | null;
  providerAccepted: boolean;
  classification: ProviderClassification;
  reasonCode: string;
  retryDecision: 'NO_RETRY_STOP_CAMPAIGN' | 'NO_RETRY_ACCOUNT_HOLD' | 'NO_RETRY' | 'ACCEPTED';
  actualOutcome: string;
  shouldTripCircuit: boolean;
}

export interface SafetyAuditEntry {
  timestamp: string;
  correlationId: string;
  candidateRef: string | null;
  accountId: string | null;
  redactedPhone: string | null;
  operationType: string;
  transportStatus: number;
  providerResCode: number | null;
  classification: ProviderClassification;
  providerAccepted: boolean;
  retryDecision: string;
  actualOutcome: string;
}

export interface CircuitBreakerState {
  state: 'CLOSED' | 'OPEN' | 'PAUSED';
  openedAt: string | null;
  reason: string | null;
  lastResCode: number | null;
  consecutive300Count: number;
  consecutiveProviderRejectionCount: number;
  manualResumeRequired: boolean;
  updatedAt: string;
}

interface PersistedSafetyState {
  version: number;
  circuitBreaker: CircuitBreakerState;
  perNumberCooldowns: Record<string, number>;
}

const DEFAULT_STATE_FILE = path.resolve(process.cwd(), 'data', 'bot_safety_state.json');
const DEFAULT_AUDIT_FILE = path.resolve(process.cwd(), 'data', 'account_safety_audit.jsonl');

const SECRET_KEYS = /password|passwd|pin|otp|token|cookie|secret|privatekey|authheader|authorization/i;

export function maskPhoneNumber(raw?: string | null): string | null {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 4) return '****';
  if (digits.length <= 6) return `****${digits.slice(-2)}`;
  const prefix = digits.slice(0, Math.min(3, digits.length - 4));
  const suffix = digits.slice(-4);
  return `+${prefix}****${suffix}`;
}

export function sanitizeForAudit(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return value.replace(/(otp|pin|password|token|secret)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]');
  }
  if (Array.isArray(value)) return value.map(sanitizeForAudit);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEYS.test(k) ? '[REDACTED]' : sanitizeForAudit(v);
    }
    return out;
  }
  return value;
}

export function atomicWriteJson(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, filePath);
}

/**
 * Strictly separates HTTP transport status from BIGO application-level acceptance.
 * HTTP 200 with resCode=300 is classified as PROVIDER_REJECTED, never success.
 */
export function classifyProviderResponse(
  transportStatus: number,
  body: any,
  operationType: string = 'SMS_REQUEST'
): ProviderOutcomeClassification {
  if (transportStatus < 200 || transportStatus >= 300 || !body || typeof body !== 'object') {
    return {
      transportStatus,
      providerResCode: null,
      providerAccepted: false,
      classification: 'TRANSPORT_ERROR',
      reasonCode: `HTTP_${transportStatus || 0}`,
      retryDecision: 'NO_RETRY',
      actualOutcome: `Transport failure (HTTP ${transportStatus || 0}) during ${operationType}`,
      shouldTripCircuit: false,
    };
  }

  const rawResCode = body.resCode ?? body.providerResCode ?? body.code ?? null;
  const providerResCode = typeof rawResCode === 'number' && Number.isFinite(rawResCode) ? rawResCode : null;
  const isSmsOp = /SMS|OTP|FORGOT_PASSWORD/i.test(operationType);

  // Explicit BIGO application acceptance rules
  const resCodeAccepted = providerResCode === 0 || providerResCode === 200 || (isSmsOp && providerResCode === 522);
  const smsFlagAccepted = !isSmsOp || body.smsDispatched === true;
  const providerAccepted = body.success === true && smsFlagAccepted && (providerResCode === null ? !isSmsOp : resCodeAccepted);

  if (providerAccepted) {
    return {
      transportStatus,
      providerResCode,
      providerAccepted: true,
      classification: 'PROVIDER_ACCEPTED',
      reasonCode: providerResCode !== null ? `RESCODE_${providerResCode}` : 'ACCEPTED',
      retryDecision: 'ACCEPTED',
      actualOutcome: `${operationType} accepted by provider (resCode=${providerResCode ?? 'n/a'})`,
      shouldTripCircuit: false,
    };
  }

  if (providerResCode === 300) {
    return {
      transportStatus,
      providerResCode: 300,
      providerAccepted: false,
      classification: 'PROVIDER_REJECTED',
      reasonCode: 'PROVIDER_REJECTED_RESCODE_300',
      retryDecision: 'NO_RETRY_STOP_CAMPAIGN',
      actualOutcome: `Provider rejected ${operationType} with resCode=300 (HTTP ${transportStatus}); SMS/operation not accepted`,
      shouldTripCircuit: true,
    };
  }

  if (providerResCode === 544 || providerResCode === 545) {
    return {
      transportStatus,
      providerResCode,
      providerAccepted: false,
      classification: 'CHALLENGE_REQUIRED',
      reasonCode: `CHALLENGE_RESCODE_${providerResCode}`,
      retryDecision: 'NO_RETRY_STOP_CAMPAIGN',
      actualOutcome: `Provider requires interactive challenge (resCode=${providerResCode})`,
      shouldTripCircuit: true,
    };
  }

  if (providerResCode === 456 || providerResCode === 457 || providerResCode === 453 || providerResCode === 429 || providerResCode === 525) {
    return {
      transportStatus,
      providerResCode,
      providerAccepted: false,
      classification: 'PROVIDER_RESTRICTED',
      reasonCode: `RATE_OR_CHANNEL_RESCODE_${providerResCode}`,
      retryDecision: 'NO_RETRY_STOP_CAMPAIGN',
      actualOutcome: `Provider rate/channel rejection (resCode=${providerResCode})`,
      shouldTripCircuit: true,
    };
  }

  if (providerResCode === 530 || providerResCode === 531 || providerResCode === 423 || providerResCode === 426) {
    return {
      transportStatus,
      providerResCode,
      providerAccepted: false,
      classification: 'ACCOUNT_RESTRICTED',
      reasonCode: `ACCOUNT_RESTRICTED_RESCODE_${providerResCode}`,
      retryDecision: 'NO_RETRY_ACCOUNT_HOLD',
      actualOutcome: `Account restricted/locked by provider (resCode=${providerResCode})`,
      shouldTripCircuit: false,
    };
  }

  return {
    transportStatus,
    providerResCode,
    providerAccepted: false,
    classification: providerResCode !== null ? 'PROVIDER_REJECTED' : 'UNKNOWN_REASON',
    reasonCode: providerResCode !== null ? `PROVIDER_RESCODE_${providerResCode}` : 'UNKNOWN_REASON',
    retryDecision: 'NO_RETRY',
    actualOutcome: `Provider did not accept ${operationType} (HTTP ${transportStatus}, resCode=${providerResCode ?? 'unknown'})`,
    shouldTripCircuit: false,
  };
}

export class AccountBotSafetyEngine {
  private static instance: AccountBotSafetyEngine | null = null;
  private stateFile: string;
  private auditFile: string;
  private accountStates: Map<string, AccountOpState> = new Map();
  private accountLocks: Map<string, Promise<unknown>> = new Map();
  private idempotencyCache: Map<string, { expiresAt: number; outcome: unknown }> = new Map();
  private perNumberCooldowns: Map<string, number> = new Map();
  private circuitBreaker: CircuitBreakerState;

  public static readonly RESCODE_300_TRIP_THRESHOLD = 1;
  public static readonly PROVIDER_REJECTION_TRIP_THRESHOLD = 3;
  public static readonly DEFAULT_NUMBER_COOLDOWN_MS = 6 * 60 * 60 * 1000; // 6h

  constructor(opts?: { stateFile?: string; auditFile?: string }) {
    this.stateFile = opts?.stateFile || DEFAULT_STATE_FILE;
    this.auditFile = opts?.auditFile || DEFAULT_AUDIT_FILE;
    this.circuitBreaker = {
      state: 'CLOSED',
      openedAt: null,
      reason: null,
      lastResCode: null,
      consecutive300Count: 0,
      consecutiveProviderRejectionCount: 0,
      manualResumeRequired: false,
      updatedAt: new Date().toISOString(),
    };
    this.loadState();
  }

  public static getInstance(): AccountBotSafetyEngine {
    if (!AccountBotSafetyEngine.instance) {
      AccountBotSafetyEngine.instance = new AccountBotSafetyEngine();
    }
    return AccountBotSafetyEngine.instance;
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.stateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as Partial<PersistedSafetyState>;
      if (raw.circuitBreaker && typeof raw.circuitBreaker === 'object') {
        this.circuitBreaker = { ...this.circuitBreaker, ...raw.circuitBreaker };
      }
      if (raw.perNumberCooldowns && typeof raw.perNumberCooldowns === 'object') {
        const now = Date.now();
        for (const [k, exp] of Object.entries(raw.perNumberCooldowns)) {
          if (typeof exp === 'number' && exp > now) {
            this.perNumberCooldowns.set(k, exp);
          }
        }
      }
    } catch {
      // Fail safe: keep clean in-memory state if file is unreadable
    }
  }

  private saveState(): void {
    try {
      const now = Date.now();
      const cooldownObj: Record<string, number> = {};
      for (const [k, exp] of this.perNumberCooldowns.entries()) {
        if (exp > now) cooldownObj[k] = exp;
      }
      const payload: PersistedSafetyState = {
        version: 1,
        circuitBreaker: this.circuitBreaker,
        perNumberCooldowns: cooldownObj,
      };
      atomicWriteJson(this.stateFile, payload);
    } catch {
      // Never crash caller on telemetry persistence failure
    }
  }

  public getAccountState(accountId: string): AccountOpState {
    return this.accountStates.get(accountId) || 'IDLE';
  }

  public setAccountState(accountId: string, state: AccountOpState): void {
    if (!accountId) return;
    this.accountStates.set(accountId, state);
  }

  public getCircuitBreakerState(): CircuitBreakerState {
    return { ...this.circuitBreaker };
  }

  public isCircuitOpen(): boolean {
    return this.circuitBreaker.state === 'OPEN' || this.circuitBreaker.state === 'PAUSED';
  }

  public pauseCircuit(reason: string): void {
    this.circuitBreaker = {
      ...this.circuitBreaker,
      state: 'PAUSED',
      openedAt: this.circuitBreaker.openedAt || new Date().toISOString(),
      reason,
      manualResumeRequired: true,
      updatedAt: new Date().toISOString(),
    };
    this.saveState();
  }

  public resumeCircuit(operatorNote: string = 'Manual operator resume'): void {
    this.circuitBreaker = {
      state: 'CLOSED',
      openedAt: null,
      reason: null,
      lastResCode: null,
      consecutive300Count: 0,
      consecutiveProviderRejectionCount: 0,
      manualResumeRequired: false,
      updatedAt: new Date().toISOString(),
    };
    this.saveState();
    this.appendAudit({
      timestamp: new Date().toISOString(),
      correlationId: crypto.randomUUID(),
      candidateRef: null,
      accountId: null,
      redactedPhone: null,
      operationType: 'CIRCUIT_RESUME',
      transportStatus: 200,
      providerResCode: null,
      classification: 'PROVIDER_ACCEPTED',
      providerAccepted: true,
      retryDecision: 'ACCEPTED',
      actualOutcome: String(sanitizeForAudit(operatorNote)),
    });
  }

  public isPhoneInCooldown(phoneKey: string): boolean {
    const normalized = String(phoneKey || '').replace(/\D/g, '');
    if (!normalized) return false;
    const exp = this.perNumberCooldowns.get(normalized) || 0;
    return exp > Date.now();
  }

  public setPhoneCooldown(phoneKey: string, durationMs: number = AccountBotSafetyEngine.DEFAULT_NUMBER_COOLDOWN_MS): void {
    const normalized = String(phoneKey || '').replace(/\D/g, '');
    if (!normalized) return;
    this.perNumberCooldowns.set(normalized, Date.now() + durationMs);
    this.saveState();
  }

  /**
   * Per-account concurrency lock: prevents parallel overlapping mutations/logins/SMS on the same account.
   */
  public async withAccountLock<T>(accountId: string, operation: string, fn: () => Promise<T>): Promise<T> {
    const key = accountId || '__global__';
    const prev = this.accountLocks.get(key) || Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => gate, () => gate);
    this.accountLocks.set(key, chained);

    await prev.catch(() => {});
    const priorState = this.getAccountState(key);
    this.setAccountState(key, 'LOCKED');
    try {
      return await fn();
    } finally {
      if (this.getAccountState(key) === 'LOCKED') {
        this.setAccountState(key, priorState === 'LOCKED' ? 'IDLE' : priorState);
      }
      release();
      if (this.accountLocks.get(key) === chained) {
        this.accountLocks.delete(key);
      }
    }
  }

  /**
   * Job idempotency guard to prevent duplicate SMS/signup/password/login submissions.
   */
  public checkIdempotency(key: string): { duplicate: boolean; cachedOutcome?: unknown } {
    const now = Date.now();
    const entry = this.idempotencyCache.get(key);
    if (entry && entry.expiresAt > now) {
      return { duplicate: true, cachedOutcome: entry.outcome };
    }
    if (entry) this.idempotencyCache.delete(key);
    return { duplicate: false };
  }

  public recordIdempotency(key: string, outcome: unknown, ttlMs: number = 60_000): void {
    this.idempotencyCache.set(key, { expiresAt: Date.now() + ttlMs, outcome });
    // Prune if cache grows large
    if (this.idempotencyCache.size > 2000) {
      const now = Date.now();
      for (const [k, v] of this.idempotencyCache.entries()) {
        if (v.expiresAt <= now) this.idempotencyCache.delete(k);
      }
    }
  }

  /**
   * Enforces quarantine & frozen-account rules before any provider-facing or financial operation.
   */
  public assertOperationPermitted(
    accountId: string,
    operationType: string,
    accountSnapshot?: {
      walletFrozen?: boolean;
      providerFrozen?: boolean;
      accountFrozen?: boolean;
      frozenByProvider?: boolean;
      quarantineState?: string | null;
    }
  ): { allowed: boolean; code?: string; reason?: string } {
    const q = getAccountQuarantineState(accountId);
    const effectiveQ = q || accountSnapshot?.quarantineState || null;

    if (effectiveQ === 'BANNED') {
      this.setAccountState(accountId, 'QUARANTINED_BANNED');
      return {
        allowed: false,
        code: 'ACCOUNT_PROVIDER_BANNED',
        reason: `Account ${accountId} is confirmed provider-banned in quarantine. Operation ${operationType} is blocked; history and balances are preserved.`,
      };
    }

    const isAccountFrozen = Boolean(accountSnapshot?.accountFrozen || accountSnapshot?.providerFrozen || accountSnapshot?.frozenByProvider);
    const isWalletFrozen = Boolean(accountSnapshot?.walletFrozen);
    const isFinancialOp = /GIFT|WALLET|SPEND|SWEEP|WITHDRAW|RECHARGE|TRANSFER/i.test(operationType);

    if (isAccountFrozen) {
      this.setAccountState(accountId, 'FROZEN');
      return {
        allowed: false,
        code: 'ACCOUNT_FROZEN',
        reason: `Account ${accountId} is marked frozen by provider. Operation ${operationType} is blocked.`,
      };
    }

    if (isWalletFrozen && isFinancialOp) {
      return {
        allowed: false,
        code: 'WALLET_FROZEN',
        reason: `Account ${accountId} wallet is frozen. Financial operation ${operationType} is blocked; last-recorded balances are preserved.`,
      };
    }

    return { allowed: true };
  }

  /**
   * Records a provider response, updates circuit-breaker state, applies per-number cooldowns,
   * and writes a redacted structured audit log entry.
   */
  public recordProviderOutcome(params: {
    correlationId?: string;
    candidateRef?: string | null;
    accountId?: string | null;
    phoneRaw?: string | null;
    operationType: string;
    transportStatus: number;
    body: any;
  }): { outcome: ProviderOutcomeClassification; circuitTripped: boolean } {
    const outcome = classifyProviderResponse(params.transportStatus, params.body, params.operationType);
    const correlationId = params.correlationId || crypto.randomUUID();
    const redactedPhone = maskPhoneNumber(params.phoneRaw);
    let circuitTripped = false;

    if (outcome.providerAccepted) {
      this.circuitBreaker.consecutive300Count = 0;
      this.circuitBreaker.consecutiveProviderRejectionCount = 0;
      this.circuitBreaker.updatedAt = new Date().toISOString();
      if (params.accountId) this.setAccountState(params.accountId, 'AUTHENTICATED');
      this.saveState();
    } else {
      if (params.accountId) {
        this.setAccountState(
          params.accountId,
          outcome.classification === 'ACCOUNT_RESTRICTED' ? 'QUARANTINED_BANNED' : 'PROVIDER_REJECTED'
        );
      }

      if (params.phoneRaw && (outcome.providerResCode === 300 || outcome.shouldTripCircuit || outcome.classification === 'ACCOUNT_RESTRICTED')) {
        this.setPhoneCooldown(params.phoneRaw);
      }

      if (outcome.providerResCode === 300) {
        this.circuitBreaker.consecutive300Count += 1;
        this.circuitBreaker.consecutiveProviderRejectionCount += 1;
        this.circuitBreaker.lastResCode = 300;
        if (this.circuitBreaker.consecutive300Count >= AccountBotSafetyEngine.RESCODE_300_TRIP_THRESHOLD) {
          this.tripCircuit(
            `Circuit breaker tripped: ${this.circuitBreaker.consecutive300Count} consecutive provider resCode=300 rejections on ${params.operationType}. Automatic retries halted; manual review and explicit resume required.`,
            300
          );
          circuitTripped = true;
        } else {
          this.circuitBreaker.updatedAt = new Date().toISOString();
          this.saveState();
        }
      } else if (outcome.shouldTripCircuit) {
        this.circuitBreaker.consecutiveProviderRejectionCount += 1;
        this.circuitBreaker.lastResCode = outcome.providerResCode;
        if (this.circuitBreaker.consecutiveProviderRejectionCount >= AccountBotSafetyEngine.PROVIDER_REJECTION_TRIP_THRESHOLD) {
          this.tripCircuit(
            `Circuit breaker tripped: ${this.circuitBreaker.consecutiveProviderRejectionCount} consecutive provider rejections (last resCode=${outcome.providerResCode}) on ${params.operationType}. Automatic retries halted.`,
            outcome.providerResCode
          );
          circuitTripped = true;
        } else {
          this.circuitBreaker.updatedAt = new Date().toISOString();
          this.saveState();
        }
      }
    }

    this.appendAudit({
      timestamp: new Date().toISOString(),
      correlationId,
      candidateRef: params.candidateRef || null,
      accountId: params.accountId || null,
      redactedPhone,
      operationType: params.operationType,
      transportStatus: outcome.transportStatus,
      providerResCode: outcome.providerResCode,
      classification: outcome.classification,
      providerAccepted: outcome.providerAccepted,
      retryDecision: circuitTripped ? 'NO_RETRY_STOP_CAMPAIGN' : outcome.retryDecision,
      actualOutcome: outcome.actualOutcome,
    });

    return { outcome, circuitTripped };
  }

  private tripCircuit(reason: string, lastResCode: number | null): void {
    this.circuitBreaker = {
      ...this.circuitBreaker,
      state: 'OPEN',
      openedAt: new Date().toISOString(),
      reason,
      lastResCode,
      manualResumeRequired: true,
      updatedAt: new Date().toISOString(),
    };
    this.saveState();
  }

  public appendAudit(entry: SafetyAuditEntry): void {
    try {
      fs.mkdirSync(path.dirname(this.auditFile), { recursive: true });
      const cleanEntry = sanitizeForAudit(entry);
      fs.appendFileSync(this.auditFile, `${JSON.stringify(cleanEntry)}\n`, { encoding: 'utf8', mode: 0o600 });
    } catch {
      // Do not crash on audit append error
    }
  }

  public getRecentAuditEntries(limit: number = 50): SafetyAuditEntry[] {
    try {
      if (!fs.existsSync(this.auditFile)) return [];
      const lines = fs.readFileSync(this.auditFile, 'utf8').trim().split('\n').filter(Boolean);
      return lines.slice(-limit).map((l) => JSON.parse(l));
    } catch {
      return [];
    }
  }
}
