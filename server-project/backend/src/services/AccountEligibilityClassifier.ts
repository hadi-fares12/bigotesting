import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { getAccountQuarantineState } from './reloginQuarantine';
import { SecondAuthChallengeManager } from './SecondAuthChallengeManager';
import { AccountSecurityOnboardingService } from './AccountSecurityOnboardingService';
import { atomicWriteJson, sanitizeForAudit } from './AccountBotSafetyEngine';
import { appendFileSecure } from './secureFile';

export type EligibilityGroup =
  | 'GROUP_A_FAN_LOTTERY'
  | 'GROUP_B_WATCH_TRENDS'
  | 'QUARANTINED'
  | 'UNKNOWN_PENDING_VERIFICATION';

export interface EligibilityEvidence {
  source: string;
  timestamp: string | null;
  freshnessPolicyMs: number;
  isFresh: boolean;
  detail: string;
}

export interface AccountClassificationResult {
  accountId: string;
  bigoUid: string | null;
  group: EligibilityGroup;
  isOperational: boolean;
  authStatus: string;
  linkdStatus: string;
  fanLotteryEligible: boolean;
  roomWatchEligible: boolean;
  restrictionReason: string | null;
  permittedActions: string[];
  evidence: {
    auth: EligibilityEvidence;
    lottery: EligibilityEvidence;
    roomWatch: EligibilityEvidence;
  };
  classifiedAt: string;
}

export interface GroupTransitionRecord {
  id: string;
  accountId: string;
  bigoUid: string | null;
  fromGroup: EligibilityGroup | null;
  toGroup: EligibilityGroup;
  reason: string;
  triggeredBy: string;
  source: string;
  timestamp: string;
}

export interface AccountClassificationInput {
  id: string;
  bigoId?: string | null;
  serverVerifiedBigoId?: string | null;
  connectionStatus?: string | null;
  authState?: string | null;
  authenticationSessionStatus?: string | null;
  linkdConnectionStatus?: string | null;
  linkdAuthenticated?: boolean;
  isSessionValid?: boolean;
  isAuthorized?: boolean;
  sessionExpiresAt?: string | number | null;
  lastVerifiedAt?: string | number | null;
  sessionVerifiedAt?: string | number | null;
  latestAttemptResCode?: number | null;
  lastFailureReason?: string | null;
  accountFrozen?: boolean;
  frozenByProvider?: boolean;
  providerFrozen?: boolean;
  walletFrozen?: boolean;
  lotteryDirectoryAuthorized?: boolean;
  participationAuthorized?: boolean;
  lotteryRestricted?: boolean;
  lotteryRestrictionReason?: string | null;
  roomWatchVerified?: boolean;
  roomWatchVerifiedAt?: string | number | null;
  roomWatchSource?: string | null;
  recentLotteryEnteredAt?: string | number | null;
  capabilityMatrix?: { liveRoom?: string; chat?: string; wallet?: string } | null;
  sessionVerification?: { state?: string; source?: string; lastVerifiedAt?: number } | null;
  quarantineOverride?: 'BANNED' | 'KICKED' | null;
  hasPending2faOverride?: boolean;
  recoveryStateOverride?: string | null;
  onboardingGateBlockedOverride?: boolean;
  onboardingStateOverride?: string | null;
}

const DEFAULT_STATE_FILE = path.resolve(process.cwd(), 'data', 'account_eligibility_groups.json');
const DEFAULT_HISTORY_FILE = path.resolve(process.cwd(), 'data', 'account_group_history.jsonl');

export class AccountEligibilityClassifier {
  private static instance: AccountEligibilityClassifier | null = null;
  public static readonly FRESHNESS_POLICY_MS = 24 * 60 * 60 * 1000; // 24 hours

  private stateFile: string;
  private historyFile: string;
  private currentMap: Map<string, AccountClassificationResult> = new Map();
  private operatorOverrides: Map<string, { lotteryRestricted?: boolean; roomWatchVerified?: boolean; note: string; updatedAt: string }> = new Map();

  constructor(opts?: { stateFile?: string; historyFile?: string }) {
    this.stateFile = opts?.stateFile || DEFAULT_STATE_FILE;
    this.historyFile = opts?.historyFile || DEFAULT_HISTORY_FILE;
    this.loadState();
  }

  public static getInstance(): AccountEligibilityClassifier {
    if (!AccountEligibilityClassifier.instance) {
      AccountEligibilityClassifier.instance = new AccountEligibilityClassifier();
    }
    return AccountEligibilityClassifier.instance;
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.stateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (raw?.classifications && typeof raw.classifications === 'object') {
        for (const [k, v] of Object.entries(raw.classifications)) {
          if (v && typeof v === 'object') {
            this.currentMap.set(k, v as AccountClassificationResult);
          }
        }
      }
      if (raw?.operatorOverrides && typeof raw.operatorOverrides === 'object') {
        for (const [k, v] of Object.entries(raw.operatorOverrides)) {
          if (v && typeof v === 'object') {
            this.operatorOverrides.set(k, v as any);
          }
        }
      }
    } catch {
      // Fail safe on unreadable persisted file
    }
  }

  private saveState(): void {
    try {
      const classifications: Record<string, AccountClassificationResult> = {};
      for (const [k, v] of this.currentMap.entries()) classifications[k] = v;
      const overrides: Record<string, any> = {};
      for (const [k, v] of this.operatorOverrides.entries()) overrides[k] = v;
      atomicWriteJson(this.stateFile, {
        version: 1,
        updatedAt: new Date().toISOString(),
        freshnessPolicyMs: AccountEligibilityClassifier.FRESHNESS_POLICY_MS,
        classifications,
        operatorOverrides: overrides,
      });
    } catch {
      // Non-fatal persistence guard
    }
  }

  private appendHistory(rec: GroupTransitionRecord): void {
    try {
      appendFileSecure(this.historyFile, `${JSON.stringify(sanitizeForAudit(rec))}\n`); // Release 8B: 0600 file, 0700 dir
    } catch {
      // Non-fatal
    }
  }

  private static toMs(ts?: string | number | null): number {
    if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return ts;
    if (typeof ts === 'string' && ts.trim()) {
      const parsed = Date.parse(ts);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 0;
  }

  /**
   * Pure deterministic classification of a single account using verified evidence and freshness rules.
   */
  public classifyAccount(
    acc: AccountClassificationInput,
    opts?: { nowMs?: number; triggeredBy?: string; persist?: boolean }
  ): AccountClassificationResult {
    const nowMs = opts?.nowMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const freshnessMs = AccountEligibilityClassifier.FRESHNESS_POLICY_MS;
    const override = this.operatorOverrides.get(acc.id);

    const uidCandidate = String(acc.serverVerifiedBigoId || acc.bigoId || '').trim();
    const hasValidUid = /^\d+$/.test(uidCandidate) && uidCandidate !== '0';
    const bigoUid = hasValidUid ? uidCandidate : null;

    const qState = acc.quarantineOverride !== undefined ? acc.quarantineOverride : getAccountQuarantineState(acc);
    const pending2fa = acc.hasPending2faOverride !== undefined
      ? acc.hasPending2faOverride
      : Boolean(SecondAuthChallengeManager.getInstance().getChallenge(acc.id, nowMs)?.challengeStatus === 'PENDING');

    let persistedRecoveryState = acc.recoveryStateOverride !== undefined ? acc.recoveryStateOverride : null;
    if (persistedRecoveryState === null) {
      try {
        const recPath = path.resolve(process.cwd(), 'data', 'connection_recovery_state.json');
        if (fs.existsSync(recPath)) {
          const recRaw = JSON.parse(fs.readFileSync(recPath, 'utf8'));
          persistedRecoveryState = recRaw?.attempts?.[acc.id]?.recoveryState || null;
        }
      } catch {}
    }

    const resCode = typeof acc.latestAttemptResCode === 'number' ? acc.latestAttemptResCode : null;
    const isBanned = qState === 'BANNED' || persistedRecoveryState === 'TERMINAL_BANNED_LOCKED' || resCode === 530 || resCode === 531 || resCode === 423 || resCode === 426;
    const isKicked = qState === 'KICKED' || acc.authenticationSessionStatus === 'DISCONNECTED_BY_PROVIDER' || acc.linkdConnectionStatus === 'DISCONNECTED_BY_PROVIDER';
    const isFrozen = Boolean(acc.accountFrozen || acc.frozenByProvider || acc.providerFrozen);
    const is2faRequired = pending2fa || persistedRecoveryState === 'TERMINAL_421_SECOND_AUTH' || String(acc.authenticationSessionStatus || '') === 'SECOND_AUTH_REQUIRED' || resCode === 421;
    const isCredentialReviewRequired = persistedRecoveryState === 'TERMINAL_401_CREDENTIAL_REVIEW' || persistedRecoveryState === 'TERMINAL_404_UNREGISTERED' || resCode === 401 || resCode === 404;
    const isTransient466 = !isCredentialReviewRequired && (resCode === 466 || /Temporary Cooldown Active \(466\)/i.test(String(acc.lastFailureReason || '')));
    const isProviderRejected = !isTransient466 && (isCredentialReviewRequired || resCode === 300 || resCode === 535 || acc.authState === 'SERVER_REJECTED' || acc.authState === 'AUTHENTICATION_FAILED');

    const expMs = AccountEligibilityClassifier.toMs(acc.sessionExpiresAt);
    const isExpired = (expMs > 0 && expMs <= nowMs) || acc.authenticationSessionStatus === 'EXPIRED' || acc.authState === 'SESSION_EXPIRED';

    const isRestoredUnverified =
      acc.authenticationSessionStatus === 'SESSION_RESTORED_UNVERIFIED' ||
      acc.linkdConnectionStatus === 'NOT_CONNECTED_SINCE_RESTART' ||
      acc.connectionStatus === 'RESTORED_UNVERIFIED' ||
      acc.sessionVerification?.state === 'RESTORED_UNVERIFIED';

    const verifiedAtMs = Math.max(
      AccountEligibilityClassifier.toMs(acc.sessionVerifiedAt),
      AccountEligibilityClassifier.toMs(acc.sessionVerification?.lastVerifiedAt),
      AccountEligibilityClassifier.toMs(acc.lastVerifiedAt)
    );
    const authIsFresh = verifiedAtMs > 0 && (nowMs - verifiedAtMs) <= freshnessMs;
    const authVerified =
      !isRestoredUnverified &&
      !isExpired &&
      !isBanned &&
      !isKicked &&
      !isFrozen &&
      !is2faRequired &&
      !isProviderRejected &&
      acc.authenticationSessionStatus === 'AUTHENTICATED_VERIFIED' &&
      acc.linkdConnectionStatus === 'CONNECTED_VERIFIED' &&
      authIsFresh;

    const lotteryRestricted = Boolean(acc.lotteryRestricted || override?.lotteryRestricted);
    const lotteryEnteredMs = AccountEligibilityClassifier.toMs(acc.recentLotteryEnteredAt);
    const lotteryEvidenceFresh =
      (lotteryEnteredMs > 0 && (nowMs - lotteryEnteredMs) <= freshnessMs) ||
      (authVerified && Boolean(acc.lotteryDirectoryAuthorized || acc.participationAuthorized));

    const roomEvidenceSource =
      acc.roomWatchSource ||
      acc.sessionVerification?.source ||
      (acc.capabilityMatrix?.liveRoom === 'VERIFIED' ? 'Linkd verified capabilityMatrix.liveRoom' : 'NONE');
    const roomVerifiedAtMs = Math.max(
      AccountEligibilityClassifier.toMs(acc.roomWatchVerifiedAt),
      verifiedAtMs
    );
    const roomEvidenceFresh = roomVerifiedAtMs > 0 && (nowMs - roomVerifiedAtMs) <= freshnessMs;
    const roomWatchVerified =
      authVerified &&
      roomEvidenceFresh &&
      Boolean(
        acc.roomWatchVerified ||
        override?.roomWatchVerified ||
        acc.capabilityMatrix?.liveRoom === 'VERIFIED' ||
        /PCS_UserJoinMediaGroupRes|Live room socket traffic|PCS_LoginLinkdRes/i.test(String(roomEvidenceSource))
      );

    let group: EligibilityGroup;
    let restrictionReason: string | null = null;
    let fanLotteryEligible = false;
    let roomWatchEligible = false;
    let permittedActions: string[] = [];

    const onboardingGate = acc.onboardingGateBlockedOverride !== undefined
      ? { blocked: acc.onboardingGateBlockedOverride, state: acc.onboardingStateOverride || 'SECURITY_SETUP_REQUIRED' }
      : AccountSecurityOnboardingService.getInstance().isBlockedByOnboardingGate(acc.id);

    if (isBanned) {
      group = 'QUARANTINED';
      restrictionReason = qState === 'BANNED' ? 'Local restriction recorded; scope and permanence unverified' : `Provider ban/lock resCode=${resCode}`;
      permittedActions = ['PRESERVE_HISTORY', 'OFFICIAL_APPEAL_HANDOFF'];
    } else if (isFrozen) {
      group = 'QUARANTINED';
      restrictionReason = 'Account marked frozen by provider';
      permittedActions = ['PRESERVE_HISTORY', 'OFFICIAL_RECOVERY_HANDOFF'];
    } else if (is2faRequired) {
      group = 'QUARANTINED';
      restrictionReason = 'SECOND_AUTH_REQUIRED (421) — owner 2FA verification required';
      permittedActions = ['OWNER_2FA_VERIFICATION_HANDOFF'];
    } else if (isKicked) {
      group = 'QUARANTINED';
      restrictionReason = 'Disconnected/kicked by provider (Linkd kick)';
      permittedActions = ['OFFICIAL_REAUTH_HANDOFF', 'OPERATOR_REVIEW'];
    } else if (isExpired) {
      group = 'QUARANTINED';
      restrictionReason = 'Session expired';
      permittedActions = ['OFFICIAL_REAUTH_HANDOFF'];
    } else if (isCredentialReviewRequired) {
      group = 'QUARANTINED';
      restrictionReason = persistedRecoveryState === 'TERMINAL_401_CREDENTIAL_REVIEW'
        ? 'CREDENTIAL_REVIEW_REQUIRED (historical 401 invalid credentials — halted even after 466 cooldown)'
        : `CREDENTIAL_REVIEW_REQUIRED (resCode=${resCode ?? persistedRecoveryState})`;
      permittedActions = ['OWNER_CREDENTIAL_REVIEW', 'OFFICIAL_RECOVERY_HANDOFF'];
    } else if (isProviderRejected) {
      group = 'QUARANTINED';
      restrictionReason = acc.lastFailureReason || `Provider rejected (resCode=${resCode ?? 'unknown'})`;
      permittedActions = ['OPERATOR_REVIEW', 'OFFICIAL_RECOVERY_HANDOFF'];
    } else if (onboardingGate.blocked) {
      group = onboardingGate.state === 'SECURITY_RESTRICTED' ? 'QUARANTINED' : 'UNKNOWN_PENDING_VERIFICATION';
      restrictionReason = `Mandatory security onboarding incomplete (${onboardingGate.state}) — cannot activate into Group A/B until SECURITY_VERIFIED.`;
      permittedActions = ['COMPLETE_SECURITY_ONBOARDING', 'OFFICIAL_APP_SECURITY_SETUP'];
    } else if (!hasValidUid || isRestoredUnverified || isTransient466 || !authVerified) {
      group = 'UNKNOWN_PENDING_VERIFICATION';
      restrictionReason = !hasValidUid
        ? 'Missing verified BIGO UID'
        : isTransient466
        ? 'Transient BIGO 466 cooldown — eligible for bounded automatic recovery'
        : (isRestoredUnverified ? 'Restored from disk after restart — unverified until fresh Linkd handshake' : 'No fresh verified Linkd session within 24h freshness window');
      permittedActions = isTransient466 ? ['BOUNDED_AUTO_RECONNECT', 'OPERATOR_REVIEW'] : ['AWAIT_VERIFICATION', 'OPERATOR_REVIEW'];
    } else if (!lotteryRestricted && lotteryEvidenceFresh) {
      group = 'GROUP_A_FAN_LOTTERY';
      fanLotteryEligible = true;
      roomWatchEligible = roomWatchVerified;
      permittedActions = ['FAN_LOTTERY_PARTICIPATE', 'ROOM_WATCH_TRENDS', 'PROFILE_READ'];
    } else if (roomWatchVerified) {
      group = 'GROUP_B_WATCH_TRENDS';
      fanLotteryEligible = false;
      roomWatchEligible = true;
      restrictionReason = lotteryRestricted
        ? (acc.lotteryRestrictionReason || 'Lottery-restricted; verified for room watch & trends only')
        : 'No fresh Fan Lottery authorization; verified for room watch & trends only';
      permittedActions = ['ROOM_WATCH_TRENDS', 'OBSERVE_METRICS', 'PROFILE_READ'];
    } else {
      group = 'UNKNOWN_PENDING_VERIFICATION';
      restrictionReason = 'Authenticated but lacks fresh room-watch or lottery eligibility evidence';
      permittedActions = ['AWAIT_VERIFICATION', 'OPERATOR_REVIEW'];
    }

    const result: AccountClassificationResult = {
      accountId: acc.id,
      bigoUid,
      group,
      isOperational: group === 'GROUP_A_FAN_LOTTERY' || group === 'GROUP_B_WATCH_TRENDS',
      authStatus: isBanned
        ? 'BANNED'
        : isFrozen
        ? 'ACCOUNT_FROZEN'
        : is2faRequired
        ? 'SECOND_AUTH_REQUIRED'
        : isRestoredUnverified
        ? 'RESTORED_UNVERIFIED'
        : isExpired
        ? 'SESSION_EXPIRED'
        : isProviderRejected
        ? 'PROVIDER_REJECTED'
        : authVerified
        ? 'AUTHENTICATED_VERIFIED'
        : 'UNKNOWN',
      linkdStatus: acc.linkdConnectionStatus || 'UNKNOWN',
      fanLotteryEligible,
      roomWatchEligible,
      restrictionReason,
      permittedActions,
      evidence: {
        auth: {
          source: acc.sessionVerification?.source || (isRestoredUnverified ? 'LOCAL_RESTORE' : 'AccountCoordinator'),
          timestamp: verifiedAtMs > 0 ? new Date(verifiedAtMs).toISOString() : null,
          freshnessPolicyMs: freshnessMs,
          isFresh: authIsFresh,
          detail: authVerified ? 'Fresh Linkd-verified session' : (restrictionReason || 'Unverified'),
        },
        lottery: {
          source: lotteryEnteredMs > 0 ? 'participation_attempts (ENTERED)' : 'Linkd lotteryDirectoryAuthorized',
          timestamp: lotteryEnteredMs > 0 ? new Date(lotteryEnteredMs).toISOString() : (verifiedAtMs > 0 ? new Date(verifiedAtMs).toISOString() : null),
          freshnessPolicyMs: freshnessMs,
          isFresh: lotteryEvidenceFresh,
          detail: lotteryRestricted ? (acc.lotteryRestrictionReason || 'Restricted from Fan Lottery') : (fanLotteryEligible ? 'Eligible for Fan Lottery' : 'No fresh lottery authorization'),
        },
        roomWatch: {
          source: String(roomEvidenceSource),
          timestamp: roomVerifiedAtMs > 0 ? new Date(roomVerifiedAtMs).toISOString() : null,
          freshnessPolicyMs: freshnessMs,
          isFresh: roomEvidenceFresh,
          detail: roomWatchEligible ? 'Verified for room join & watch' : 'Room watch permission unverified or restricted',
        },
      },
      classifiedAt: nowIso,
    };

    if (opts?.persist !== false) {
      const prev = this.currentMap.get(acc.id);
      this.currentMap.set(acc.id, result);
      if (!prev || prev.group !== result.group) {
        this.appendHistory({
          id: `grp_${crypto.randomBytes(6).toString('hex')}`,
          accountId: acc.id,
          bigoUid,
          fromGroup: prev ? prev.group : null,
          toGroup: result.group,
          reason: restrictionReason || `Classified as ${result.group}`,
          triggeredBy: opts?.triggeredBy || 'CLASSIFIER_EVAL',
          source: result.evidence.auth.source,
          timestamp: nowIso,
        });
        this.saveState();
      }
    }

    return result;
  }

  public classifyAll(
    accounts: AccountClassificationInput[],
    opts?: { nowMs?: number; triggeredBy?: string; persist?: boolean }
  ): {
    summary: {
      total: number;
      GROUP_A_FAN_LOTTERY: number;
      GROUP_B_WATCH_TRENDS: number;
      QUARANTINED: number;
      UNKNOWN_PENDING_VERIFICATION: number;
      freshnessPolicyMs: number;
      classifiedAt: string;
    };
    results: AccountClassificationResult[];
  } {
    const nowMs = opts?.nowMs ?? Date.now();
    const results: AccountClassificationResult[] = [];
    const counts = {
      GROUP_A_FAN_LOTTERY: 0,
      GROUP_B_WATCH_TRENDS: 0,
      QUARANTINED: 0,
      UNKNOWN_PENDING_VERIFICATION: 0,
    };
    for (const acc of accounts) {
      const r = this.classifyAccount(acc, { nowMs, triggeredBy: opts?.triggeredBy || 'BATCH_CLASSIFY', persist: false });
      const prev = this.currentMap.get(acc.id);
      if (opts?.persist !== false) {
        this.currentMap.set(acc.id, r);
        if (!prev || prev.group !== r.group) {
          this.appendHistory({
            id: `grp_${crypto.randomBytes(6).toString('hex')}`,
            accountId: acc.id,
            bigoUid: r.bigoUid,
            fromGroup: prev ? prev.group : null,
            toGroup: r.group,
            reason: r.restrictionReason || `Classified as ${r.group}`,
            triggeredBy: opts?.triggeredBy || 'BATCH_CLASSIFY',
            source: r.evidence.auth.source,
            timestamp: r.classifiedAt,
          });
        }
      }
      counts[r.group]++;
      results.push(r);
    }
    if (opts?.persist !== false) {
      this.saveState();
    }
    return {
      summary: {
        total: results.length,
        ...counts,
        freshnessPolicyMs: AccountEligibilityClassifier.FRESHNESS_POLICY_MS,
        classifiedAt: new Date(nowMs).toISOString(),
      },
      results,
    };
  }

  public getClassification(accountId: string): AccountClassificationResult | null {
    return this.currentMap.get(accountId) || null;
  }

  public isGroupA(accountId: string): boolean {
    return this.currentMap.get(accountId)?.group === 'GROUP_A_FAN_LOTTERY';
  }

  public isGroupB(accountId: string): boolean {
    return this.currentMap.get(accountId)?.group === 'GROUP_B_WATCH_TRENDS';
  }

  /**
   * Operator-controlled review to flag lottery-only restriction or verified room watch.
   * NEVER promotes a BANNED/QUARANTINED account into Group A or Group B.
   */
  public applyOperatorReview(params: {
    accountId: string;
    lotteryRestricted?: boolean;
    roomWatchVerified?: boolean;
    note: string;
    accountSnapshot: AccountClassificationInput;
  }): { ok: boolean; error?: string; classification?: AccountClassificationResult } {
    const q = params.accountSnapshot.quarantineOverride !== undefined
      ? params.accountSnapshot.quarantineOverride
      : getAccountQuarantineState(params.accountId);
    if (q === 'BANNED') {
      return {
        ok: false,
        error: 'ACCOUNT_PROVIDER_BANNED: Confirmed banned accounts cannot be reclassified into operational groups.',
      };
    }
    this.operatorOverrides.set(params.accountId, {
      lotteryRestricted: params.lotteryRestricted,
      roomWatchVerified: params.roomWatchVerified,
      note: String(sanitizeForAudit(params.note || 'Operator review')),
      updatedAt: new Date().toISOString(),
    });
    const updated = this.classifyAccount(params.accountSnapshot, {
      triggeredBy: `OPERATOR_REVIEW:${String(sanitizeForAudit(params.note || 'manual')).slice(0, 60)}`,
      persist: true,
    });
    this.saveState();
    return { ok: true, classification: updated };
  }

  public getHistory(opts?: { accountId?: string; limit?: number }): GroupTransitionRecord[] {
    const limit = Math.min(200, Math.max(1, opts?.limit || 50));
    try {
      if (!fs.existsSync(this.historyFile)) return [];
      const lines = fs.readFileSync(this.historyFile, 'utf8').trim().split('\n').filter(Boolean);
      const out: GroupTransitionRecord[] = [];
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as GroupTransitionRecord;
          if (!opts?.accountId || parsed.accountId === opts.accountId) {
            out.push(parsed);
          }
        } catch {}
      }
      return out.slice(-limit).reverse();
    } catch {
      return [];
    }
  }
}
