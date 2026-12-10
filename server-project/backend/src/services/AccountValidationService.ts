import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getAccountQuarantineState, QuarantineState } from './reloginQuarantine';
import { AccountEligibilityClassifier, AccountClassificationInput, EligibilityGroup } from './AccountEligibilityClassifier';
import { SecondAuthChallengeManager } from './SecondAuthChallengeManager';
import { atomicWriteJson, sanitizeForAudit } from './AccountBotSafetyEngine';
import { appendFileSecure } from './secureFile';

export type ValidationOperationalState =
  | 'HEALTHY_VERIFIED'
  | 'AUTO_RELOGIN_ELIGIBLE'
  | 'OWNER_ACTION_REQUIRED'
  | 'TEMPORARILY_RESTRICTED'
  | 'BLACKLISTED'
  | 'UNKNOWN_PENDING_VERIFICATION';

export type PolicyOperation =
  | 'LOGIN'
  | 'AUTO_RELOGIN'
  | 'FAN_LOTTERY'
  | 'ROOM_JOIN'
  | 'ROOM_WATCH'
  | 'GIFT_SEND'
  | 'CHAT_SEND'
  | 'WALLET_QUERY'
  | 'WALLET_TRANSACTION'
  | 'PROFILE_UPDATE'
  | 'PASSWORD_UPDATE';

export type PolicyDecision =
  | 'ALLOWED'
  | 'DENIED'
  | 'OWNER_ACTION_REQUIRED'
  | 'PROVIDER_RESTRICTED'
  | 'UNKNOWN';

export interface BlacklistEntry {
  accountId: string;
  bigoUid: string | null;
  reason: string;
  source: 'PROVIDER_BAN' | 'OPERATOR_RETIRED' | 'PERMANENT_UNRECOVERABLE';
  providerBanned: boolean;
  addedAt: string;
  operatorNote: string | null;
}

export interface AccountValidationRecord {
  accountId: string;
  bigoUid: string | null;
  validationState: ValidationOperationalState;
  operationalGroup: EligibilityGroup | 'BLACKLIST';
  providerBanState: 'CONFIRMED_BANNED' | 'KICKED' | 'NONE';
  loginState: string;
  connectionState: string;
  recoverability: 'AUTO_RECOVERABLE' | 'OWNER_ACTION_ONLY' | 'NON_RECOVERABLE_BLACKLISTED' | 'ACTIVE_CONNECTED' | 'UNKNOWN';
  fanLotteryPermission: PolicyDecision;
  roomWatchPermission: PolicyDecision;
  giftPermission: PolicyDecision;
  lastVerificationTimestamp: string | null;
  evidenceSource: string;
  requiredNextAction: string;
  diamonds: number | null;
  beans: number | null;
  validatedAt: string;
}

export interface PolicyEvaluationResult {
  accountId: string;
  operation: PolicyOperation;
  decision: PolicyDecision;
  validationState: ValidationOperationalState;
  operationalGroup: EligibilityGroup | 'BLACKLIST';
  reason: string;
  evidence: string;
  timestamp: string;
}

const DEFAULT_BLACKLIST_FILE = path.resolve(process.cwd(), 'data', 'permanent_blacklist.json');
const DEFAULT_HISTORY_FILE = path.resolve(process.cwd(), 'data', 'account_validation_history.jsonl');

export class AccountValidationService {
  private static instance: AccountValidationService | null = null;
  private blacklistFile: string;
  private historyFile: string;
  private blacklist: Map<string, BlacklistEntry> = new Map();
  private lastStates: Map<string, ValidationOperationalState> = new Map();

  constructor(opts?: { blacklistFile?: string; historyFile?: string }) {
    this.blacklistFile = opts?.blacklistFile || DEFAULT_BLACKLIST_FILE;
    this.historyFile = opts?.historyFile || DEFAULT_HISTORY_FILE;
    this.loadBlacklist();
  }

  public static getInstance(): AccountValidationService {
    if (!AccountValidationService.instance) {
      AccountValidationService.instance = new AccountValidationService();
    }
    return AccountValidationService.instance;
  }

  private loadBlacklist(): void {
    try {
      if (!fs.existsSync(this.blacklistFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.blacklistFile, 'utf8'));
      if (raw?.entries && typeof raw.entries === 'object') {
        for (const [k, v] of Object.entries(raw.entries)) {
          if (v && typeof v === 'object') this.blacklist.set(k, v as BlacklistEntry);
        }
      }
    } catch {
      // Fail safe
    }
  }

  private saveBlacklist(): void {
    try {
      const entries: Record<string, BlacklistEntry> = {};
      for (const [k, v] of this.blacklist.entries()) entries[k] = v;
      atomicWriteJson(this.blacklistFile, {
        version: 1,
        updatedAt: new Date().toISOString(),
        count: this.blacklist.size,
        entries,
      });
    } catch {
      // Non-fatal
    }
  }

  private appendTransition(accountId: string, fromState: ValidationOperationalState | null, toState: ValidationOperationalState, reason: string, source: string): void {
    try {
      const row = sanitizeForAudit({
        id: `val_${crypto.randomBytes(6).toString('hex')}`,
        accountId,
        fromState,
        toState,
        reason,
        source,
        timestamp: new Date().toISOString(),
      });
      appendFileSecure(this.historyFile, `${JSON.stringify(row)}\n`); // Release 8B: 0600 file, 0700 dir
    } catch {}
  }

  public isExplicitlyBlacklisted(accountId: string): BlacklistEntry | null {
    return this.blacklist.get(accountId) || null;
  }

  public listBlacklist(): BlacklistEntry[] {
    return Array.from(this.blacklist.values());
  }

  /**
   * Permanently adds an account to the durable blacklist (NEVER deletes the account or its financial history).
   */
  public addToBlacklist(params: {
    accountId: string;
    bigoUid?: string | null;
    reason: string;
    source: BlacklistEntry['source'];
    providerBanned?: boolean;
    operatorNote?: string | null;
  }): BlacklistEntry {
    const existing = this.blacklist.get(params.accountId);
    const entry: BlacklistEntry = {
      accountId: params.accountId,
      bigoUid: params.bigoUid || existing?.bigoUid || null,
      reason: String(sanitizeForAudit(params.reason)),
      source: existing?.providerBanned ? 'PROVIDER_BAN' : params.source,
      providerBanned: Boolean(existing?.providerBanned || params.providerBanned),
      addedAt: existing?.addedAt || new Date().toISOString(),
      operatorNote: params.operatorNote ? String(sanitizeForAudit(params.operatorNote)) : (existing?.operatorNote || null),
    };
    this.blacklist.set(params.accountId, entry);
    this.saveBlacklist();
    this.appendTransition(params.accountId, this.lastStates.get(params.accountId) || null, 'BLACKLISTED', entry.reason, entry.source);
    this.lastStates.set(params.accountId, 'BLACKLISTED');
    return entry;
  }

  /**
   * Confirmed provider bans CANNOT be removed or overridden by a local database or operator edit.
   */
  public removeFromBlacklist(accountId: string): { ok: boolean; error?: string } {
    const existing = this.blacklist.get(accountId);
    const qState = getAccountQuarantineState(accountId);
    if (existing?.providerBanned || qState === 'BANNED') {
      return {
        ok: false,
        error: 'PROVIDER_BAN_IMMUTABLE: Confirmed provider-banned accounts cannot be removed from blacklist by local edit.',
      };
    }
    if (!existing) return { ok: false, error: 'NOT_BLACKLISTED' };
    this.blacklist.delete(accountId);
    this.saveBlacklist();
    this.appendTransition(accountId, 'BLACKLISTED', 'UNKNOWN_PENDING_VERIFICATION', 'Operator removed manual retirement entry', 'OPERATOR_REVIEW');
    this.lastStates.set(accountId, 'UNKNOWN_PENDING_VERIFICATION');
    return { ok: true };
  }

  /**
   * Authoritative per-account validation producing one of the 6 canonical operational states.
   */
  public validateAccount(
    acc: AccountClassificationInput & { diamonds?: number | null; beans?: number | null },
    opts?: {
      nowMs?: number;
      classifier?: AccountEligibilityClassifier;
      quarantineMap?: Map<string, QuarantineState>;
      persistTransitions?: boolean;
    }
  ): AccountValidationRecord {
    const nowMs = opts?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const classifier = opts?.classifier || AccountEligibilityClassifier.getInstance();
    const cls = classifier.classifyAccount(acc, { nowMs, persist: false });

    const qState = acc.quarantineOverride !== undefined
      ? acc.quarantineOverride
      : getAccountQuarantineState(acc, opts?.quarantineMap);
    const blEntry = this.blacklist.get(acc.id) || null;
    const resCode = typeof acc.latestAttemptResCode === 'number' ? acc.latestAttemptResCode : null;
    const isProviderBanned = Boolean(
      blEntry?.providerBanned ||
      qState === 'BANNED' ||
      resCode === 530 || resCode === 531 || resCode === 423 || resCode === 426 ||
      acc.recoveryStateOverride === 'TERMINAL_BANNED_LOCKED'
    );
    const isBlacklisted = Boolean(blEntry || isProviderBanned);
    const isKicked = qState === 'KICKED' || acc.authenticationSessionStatus === 'DISCONNECTED_BY_PROVIDER' || acc.linkdConnectionStatus === 'DISCONNECTED_BY_PROVIDER';
    const is2fa = Boolean(
      acc.hasPending2faOverride ||
      String(acc.authenticationSessionStatus || '') === 'SECOND_AUTH_REQUIRED' ||
      resCode === 421 ||
      acc.recoveryStateOverride === 'TERMINAL_421_SECOND_AUTH' ||
      SecondAuthChallengeManager.getInstance().getChallenge(acc.id, nowMs)?.challengeStatus === 'PENDING'
    );
    const isCredReview = Boolean(
      resCode === 401 || resCode === 404 ||
      acc.recoveryStateOverride === 'TERMINAL_401_CREDENTIAL_REVIEW' ||
      acc.recoveryStateOverride === 'TERMINAL_404_UNREGISTERED'
    );
    const isTempRestricted = Boolean(
      !isBlacklisted && !isCredReview && (resCode === 466 || resCode === 535 || resCode === 300 || resCode === 525)
    );
    const isFrozen = Boolean(acc.accountFrozen || acc.frozenByProvider || acc.providerFrozen);
    const isWalletFrozen = Boolean(acc.walletFrozen);
    const isExpired = cls.authStatus === 'SESSION_EXPIRED';

    let validationState: ValidationOperationalState;
    let operationalGroup: EligibilityGroup | 'BLACKLIST' = cls.group;
    let recoverability: AccountValidationRecord['recoverability'];
    let requiredNextAction: string;

    if (isBlacklisted) {
      validationState = 'BLACKLISTED';
      operationalGroup = 'BLACKLIST';
      recoverability = 'NON_RECOVERABLE_BLACKLISTED';
      requiredNextAction = isProviderBanned ? 'PRESERVE_HISTORY_OFFICIAL_APPEAL_ONLY' : 'OPERATOR_RETIRED_PRESERVE_HISTORY';
    } else if (isFrozen || is2fa || isCredReview || isKicked || isExpired) {
      validationState = 'OWNER_ACTION_REQUIRED';
      operationalGroup = 'QUARANTINED';
      recoverability = 'OWNER_ACTION_ONLY';
      requiredNextAction = is2fa
        ? 'COMPLETE_OFFICIAL_421_2FA'
        : isCredReview
        ? 'OWNER_CREDENTIAL_OR_IDENTITY_REVIEW'
        : isKicked
        ? 'OWNER_REAUTH_AFTER_LINKD_KICK'
        : isFrozen
        ? 'OFFICIAL_ACCOUNT_FREEZE_REVIEW'
        : 'OWNER_SESSION_REAUTH';
    } else if (isTempRestricted) {
      validationState = 'TEMPORARILY_RESTRICTED';
      operationalGroup = resCode === 466 ? 'UNKNOWN_PENDING_VERIFICATION' : 'QUARANTINED';
      recoverability = resCode === 466 ? 'AUTO_RECOVERABLE' : 'OWNER_ACTION_ONLY';
      requiredNextAction = resCode === 466 ? 'WAIT_COOLDOWN_BOUNDED_RECONNECT' : 'REVIEW_PROVIDER_RESTRICTION';
    } else if (cls.group === 'GROUP_A_FAN_LOTTERY' || cls.group === 'GROUP_B_WATCH_TRENDS') {
      validationState = 'HEALTHY_VERIFIED';
      operationalGroup = cls.group;
      recoverability = 'ACTIVE_CONNECTED';
      requiredNextAction = 'NONE_OPERATIONAL';
    } else if (cls.permittedActions.includes('BOUNDED_AUTO_RECONNECT')) {
      validationState = 'AUTO_RELOGIN_ELIGIBLE';
      operationalGroup = 'UNKNOWN_PENDING_VERIFICATION';
      recoverability = 'AUTO_RECOVERABLE';
      requiredNextAction = 'BOUNDED_AUTO_RECONNECT';
    } else {
      validationState = 'UNKNOWN_PENDING_VERIFICATION';
      operationalGroup = 'UNKNOWN_PENDING_VERIFICATION';
      recoverability = 'UNKNOWN';
      requiredNextAction = 'AWAIT_FRESH_PROVIDER_VERIFICATION';
    }

    const fanLotteryPermission: PolicyDecision =
      isBlacklisted || isTempRestricted ? 'PROVIDER_RESTRICTED'
        : validationState === 'OWNER_ACTION_REQUIRED' ? 'OWNER_ACTION_REQUIRED'
        : operationalGroup === 'GROUP_A_FAN_LOTTERY' && validationState === 'HEALTHY_VERIFIED' ? 'ALLOWED'
        : operationalGroup === 'GROUP_B_WATCH_TRENDS' ? 'DENIED'
        : 'UNKNOWN';

    const roomWatchPermission: PolicyDecision =
      isBlacklisted ? 'PROVIDER_RESTRICTED'
        : validationState === 'OWNER_ACTION_REQUIRED' ? 'OWNER_ACTION_REQUIRED'
        : (operationalGroup === 'GROUP_A_FAN_LOTTERY' || operationalGroup === 'GROUP_B_WATCH_TRENDS') && cls.roomWatchEligible ? 'ALLOWED'
        : validationState === 'TEMPORARILY_RESTRICTED' ? 'PROVIDER_RESTRICTED'
        : 'UNKNOWN';

    const giftPermission: PolicyDecision =
      isBlacklisted || isWalletFrozen ? 'PROVIDER_RESTRICTED'
        : validationState === 'OWNER_ACTION_REQUIRED' ? 'OWNER_ACTION_REQUIRED'
        : operationalGroup === 'GROUP_A_FAN_LOTTERY' && validationState === 'HEALTHY_VERIFIED' && typeof acc.diamonds === 'number' ? 'ALLOWED'
        : 'DENIED';

    if (opts?.persistTransitions) {
      const prev = this.lastStates.get(acc.id) || null;
      if (prev !== validationState) {
        this.appendTransition(acc.id, prev, validationState, cls.restrictionReason || requiredNextAction, cls.evidence.auth.source);
        this.lastStates.set(acc.id, validationState);
      }
    }

    return {
      accountId: acc.id,
      bigoUid: cls.bigoUid,
      validationState,
      operationalGroup,
      providerBanState: isProviderBanned ? 'CONFIRMED_BANNED' : (isKicked ? 'KICKED' : 'NONE'),
      loginState: cls.authStatus,
      connectionState: cls.linkdStatus,
      recoverability,
      fanLotteryPermission,
      roomWatchPermission,
      giftPermission,
      lastVerificationTimestamp: cls.evidence.auth.timestamp,
      evidenceSource: blEntry ? `permanent_blacklist:${blEntry.source}` : (qState ? `relogin_quarantine:${qState}` : cls.evidence.auth.source),
      requiredNextAction,
      diamonds: typeof acc.diamonds === 'number' ? acc.diamonds : null,
      beans: typeof acc.beans === 'number' ? acc.beans : null,
      validatedAt: nowIso,
    };
  }

  /**
   * Central fail-closed policy gate: evaluateAccountOperation(account, operation).
   * Must be enforced server-side before ANY automated or operator-triggered account action.
   */
  public evaluateAccountOperation(
    acc: (AccountClassificationInput & { diamonds?: number | null; beans?: number | null }) | null,
    operation: PolicyOperation,
    opts?: { nowMs?: number; classifier?: AccountEligibilityClassifier; quarantineMap?: Map<string, QuarantineState> }
  ): PolicyEvaluationResult {
    const nowIso = new Date(opts?.nowMs ?? Date.now()).toISOString();
    if (!acc || !acc.id) {
      return {
        accountId: 'UNKNOWN',
        operation,
        decision: 'UNKNOWN',
        validationState: 'UNKNOWN_PENDING_VERIFICATION',
        operationalGroup: 'UNKNOWN_PENDING_VERIFICATION',
        reason: 'Account record missing — fail-closed policy denies operation.',
        evidence: 'ACCOUNT_NOT_FOUND',
        timestamp: nowIso,
      };
    }

    const v = this.validateAccount(acc, opts);

    // 1. BLACKLISTED accounts are permanently blocked from EVERY automated/operational action
    if (v.validationState === 'BLACKLISTED') {
      return {
        accountId: acc.id,
        operation,
        decision: 'PROVIDER_RESTRICTED',
        validationState: 'BLACKLISTED',
        operationalGroup: 'BLACKLIST',
        reason: `Account ${acc.id} is permanently BLACKLISTED (${v.providerBanState}). Operation ${operation} is strictly prohibited.`,
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    // 2. OWNER_ACTION_REQUIRED blocks all automated operations (only explicit official owner login/2FA allowed)
    if (v.validationState === 'OWNER_ACTION_REQUIRED') {
      return {
        accountId: acc.id,
        operation,
        decision: 'OWNER_ACTION_REQUIRED',
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: `Account ${acc.id} requires owner action (${v.requiredNextAction}) before ${operation}.`,
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    // 3. TEMPORARILY_RESTRICTED blocks all operations until cooldown/restriction clears
    if (v.validationState === 'TEMPORARILY_RESTRICTED') {
      return {
        accountId: acc.id,
        operation,
        decision: 'PROVIDER_RESTRICTED',
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: `Account ${acc.id} is temporarily restricted (${v.requiredNextAction}). Operation ${operation} is blocked.`,
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    // 4. AUTO_RELOGIN_ELIGIBLE permits ONLY bounded AUTO_RELOGIN (blocks lottery/gifts/chat/wallet)
    if (v.validationState === 'AUTO_RELOGIN_ELIGIBLE') {
      if (operation === 'AUTO_RELOGIN') {
        return {
          accountId: acc.id,
          operation,
          decision: 'ALLOWED',
          validationState: v.validationState,
          operationalGroup: v.operationalGroup,
          reason: `Account ${acc.id} is eligible for bounded transient auto-relogin.`,
          evidence: v.evidenceSource,
          timestamp: nowIso,
        };
      }
      return {
        accountId: acc.id,
        operation,
        decision: 'DENIED',
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: `Account ${acc.id} must complete reconnection before ${operation}.`,
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    // 5. UNKNOWN_PENDING_VERIFICATION fails closed on EVERY operation
    if (v.validationState === 'UNKNOWN_PENDING_VERIFICATION') {
      return {
        accountId: acc.id,
        operation,
        decision: 'UNKNOWN',
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: `Insufficient verified evidence for ${acc.id} — fail-closed policy blocks ${operation}.`,
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    // 6. HEALTHY_VERIFIED capability-specific rules
    if (operation === 'FAN_LOTTERY') {
      return {
        accountId: acc.id,
        operation,
        decision: v.fanLotteryPermission,
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: v.fanLotteryPermission === 'ALLOWED' ? 'Verified GROUP_A_FAN_LOTTERY member.' : `Account is in ${v.operationalGroup}, not GROUP_A_FAN_LOTTERY.`,
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    if (operation === 'ROOM_JOIN' || operation === 'ROOM_WATCH') {
      return {
        accountId: acc.id,
        operation,
        decision: v.roomWatchPermission,
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: v.roomWatchPermission === 'ALLOWED' ? `Verified room-watch permission (${v.operationalGroup}).` : 'Room-watch permission not independently verified.',
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    if (operation === 'GIFT_SEND' || operation === 'WALLET_TRANSACTION') {
      if (acc.walletFrozen) {
        return {
          accountId: acc.id,
          operation,
          decision: 'PROVIDER_RESTRICTED',
          validationState: v.validationState,
          operationalGroup: v.operationalGroup,
          reason: `Wallet is frozen for ${acc.id}; financial operation ${operation} blocked.`,
          evidence: 'WALLET_FROZEN',
          timestamp: nowIso,
        };
      }
      return {
        accountId: acc.id,
        operation,
        decision: v.giftPermission,
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: v.giftPermission === 'ALLOWED' ? 'Verified healthy account with known balance (subject to budget cap).' : 'Financial action requires verified Group A account and known balance.',
        evidence: v.evidenceSource,
        timestamp: nowIso,
      };
    }

    if (operation === 'PASSWORD_UPDATE') {
      return {
        accountId: acc.id,
        operation,
        decision: 'OWNER_ACTION_REQUIRED',
        validationState: v.validationState,
        operationalGroup: v.operationalGroup,
        reason: 'Upstream BIGO password updates require official BIGO LIVE app or authorized owner OTP flow.',
        evidence: 'PROVIDER_POLICY',
        timestamp: nowIso,
      };
    }

    // CHAT_SEND, WALLET_QUERY, PROFILE_UPDATE, LOGIN, AUTO_RELOGIN on HEALTHY_VERIFIED
    return {
      accountId: acc.id,
      operation,
      decision: 'ALLOWED',
      validationState: v.validationState,
      operationalGroup: v.operationalGroup,
      reason: `Verified healthy account permitted for ${operation}.`,
      evidence: v.evidenceSource,
      timestamp: nowIso,
    };
  }
}
