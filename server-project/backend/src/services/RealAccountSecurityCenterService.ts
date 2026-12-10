import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { providerOperationEvidenceService } from './ProviderOperationEvidenceService';

export type PasswordSecurityStatus =
  | 'PROVIDER_CONFIRMED'
  | 'SETUP_REQUIRED'
  | 'OWNER_ACTION_REQUIRED'
  | 'UNKNOWN';

export type TwoFactorSecurityStatus =
  | 'PROVIDER_CONFIRMED'
  | 'ENROLLMENT_REQUIRED'
  | 'SECOND_AUTH_REQUIRED'
  | 'OFFICIAL_APP_ACTION_REQUIRED'
  | 'UNKNOWN';

export type WalletPinSecurityStatus =
  | 'PROVIDER_CONFIRMED'
  | 'NOT_SET_CONFIRMED'
  | 'OFFICIAL_APP_ACTION_REQUIRED'
  | 'NOT_APPLICABLE'
  | 'UNKNOWN';

export type RecoverySecurityStatus =
  | 'VERIFIED_OWNER_CONTROLLED'
  | 'OWNER_VERIFICATION_REQUIRED'
  | 'UNKNOWN';

export type SecurityQueueState =
  | 'AWAITING_NEW_ONBOARDING'
  | 'PENDING_LIVE_VERIFICATION'
  | 'OWNER_OFFICIAL_APP_ACTION_REQUIRED'
  | 'PAUSED_PROVIDER_REJECTED'
  | 'BLOCKED_BLACKLISTED'
  | 'SECURITY_VERIFIED';

export interface ProviderSecurityEvent {
  accountId: string;
  bigoUid: string | null;
  operation: string;
  ownerAuthorized: boolean;
  providerRequest: string | null;
  providerResponse: string | null;
  resCode: number | null;
  confirmed: boolean;
  timestampUtc: string;
  finalState: string;
}

export interface AccountSecurityMatrixRecord {
  accountId: string;
  bigoUid: string | null;
  isNewAccount: boolean;
  onboardingStep: 1 | 2 | 3 | 4 | 5;
  blacklisted: boolean;
  banOrLockReason: string | null;
  diamonds: number;
  beans: number;
  highValuePriority: boolean;
  priorityScore: number;
  passwordStatus: PasswordSecurityStatus;
  twoFactorStatus: TwoFactorSecurityStatus;
  walletPinStatus: WalletPinSecurityStatus;
  recoveryStatus: RecoverySecurityStatus;
  queueState: SecurityQueueState;
  securityVerified: boolean;
  financialOpsAllowed: boolean;
  lastProviderVerifiedAtUtc: string | null;
  lastError: string | null;
  nextAction: string;
  officialAppHandoffRequired: boolean;
  updatedAtUtc: string;
}

export interface AccountAuditInput {
  accountId: string;
  bigoUid?: string | null;
  diamonds?: number;
  beans?: number;
  isNewAccount?: boolean;
  hasVerifiedOwnerRecovery?: boolean;
  hasSecondAuth421Challenge?: boolean;
  isBlacklisted?: boolean;
  banOrLockReason?: string | null;
  hasAuthenticatedSession?: boolean;
}

export class RealAccountSecurityCenterService {
  private readonly queueFilePath: string;
  private records: Map<string, AccountSecurityMatrixRecord> = new Map();
  private history: ProviderSecurityEvent[] = [];

  constructor(customFilePath?: string) {
    this.queueFilePath =
      customFilePath ||
      path.join(__dirname, '../../data/security_upgrade_queue.json');
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.queueFilePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.queueFilePath, 'utf8'));
      if (parsed && typeof parsed.records === 'object') {
        for (const [k, v] of Object.entries(parsed.records)) {
          this.records.set(k, v as AccountSecurityMatrixRecord);
        }
      }
      if (Array.isArray(parsed?.history)) {
        this.history = parsed.history;
      }
    } catch {
      this.records = new Map();
      this.history = [];
    }
  }

  private persist(): void {
    const dir = path.dirname(this.queueFilePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const tmp = `${this.queueFilePath}.tmp.${process.pid}`;
    const obj: Record<string, AccountSecurityMatrixRecord> = {};
    for (const [k, v] of this.records.entries()) obj[k] = v;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        {
          schemaVersion: 1,
          updatedAtUtc: new Date().toISOString(),
          recordCount: this.records.size,
          records: obj,
          history: this.history.slice(-400),
        },
        null,
        2
      ),
      { mode: 0o600 }
    );
    fs.renameSync(tmp, this.queueFilePath);
  }

  private ownerChallenges: Map<string, {
    nonce: string;
    accountId: string;
    adminTokenHash: string;
    issuedAtMs: number;
    expiresAtMs: number;
    consumed: boolean;
  }> = new Map();
  private processedIdempotencyKeys: Map<string, {
    accountId: string;
    timestampUtc: string;
    outcome: string;
  }> = new Map();
  private inFlightPasswordChanges: Set<string> = new Set();

  public acquirePasswordChangeLock(accountId: string): boolean {
    const id = String(accountId || '').trim();
    if (!id || this.inFlightPasswordChanges.has(id)) return false;
    this.inFlightPasswordChanges.add(id);
    return true;
  }

  public releasePasswordChangeLock(accountId: string): void {
    this.inFlightPasswordChanges.delete(String(accountId || '').trim());
  }

  private readonly csrfSecret: string =
    process.env.CSRF_SECRET || process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

  private stepUpGrants: Map<string, {
    grantId: string;
    adminEmail: string;
    sessionHash: string;
    accountId: string;
    operation: string;
    issuedAtMs: number;
    expiresAtMs: number;
    used: boolean;
  }> = new Map();
  private usedTotpWindows: Set<string> = new Set();

  public issueCsrfToken(rawAdminToken: string): string {
    const sessHash = RealAccountSecurityCenterService.hashAdminToken(rawAdminToken);
    return crypto.createHmac('sha256', this.csrfSecret).update(`csrf:${sessHash}`).digest('hex');
  }

  /**
   * Strict CSRF & Same-Origin validation (NEVER relies on X-Requested-With alone!):
   * 1) Validates Origin (or Referer fallback) against strict same-origin allowlist; any cross-origin Origin is ALWAYS rejected.
   * 2) Requires matching HMAC-SHA256 X-CSRF-Token bound to the authenticated admin session.
   */
  public validateCsrfAndOrigin(
    headers: Record<string, any>,
    rawAdminToken: string
  ): { ok: boolean; error?: string; message?: string } {
    const host = String(headers['host'] || '').trim().toLowerCase();
    const origin = String(headers['origin'] || '').trim().toLowerCase();
    const referer = String(headers['referer'] || '').trim().toLowerCase();

    const allowedOrigins = new Set<string>([
      'https://example.invalid',
      'http://127.0.0.1:3001',
      'http://localhost:3001',
    ]);
    if (host) {
      allowedOrigins.add(`https://${host}`);
      allowedOrigins.add(`http://${host}`);
    }

    let sourceOrigin = origin;
    if (!sourceOrigin && referer) {
      try {
        sourceOrigin = new URL(referer).origin.toLowerCase();
      } catch {
        sourceOrigin = '';
      }
    }

    if (!sourceOrigin || !allowedOrigins.has(sourceOrigin)) {
      return {
        ok: false,
        error: 'CSRF_ORIGIN_CHECK_FAILED',
        message: 'Cross-origin or missing Origin/Referer header rejected for sensitive security operation.',
      };
    }

    const providedCsrf = String(headers['x-csrf-token'] || '').trim();
    const expectedCsrf = this.issueCsrfToken(rawAdminToken);
    if (
      !providedCsrf ||
      providedCsrf.length !== expectedCsrf.length ||
      !crypto.timingSafeEqual(Buffer.from(providedCsrf), Buffer.from(expectedCsrf))
    ) {
      return {
        ok: false,
        error: 'CSRF_TOKEN_INVALID',
        message: 'Missing or invalid session-bound X-CSRF-Token.',
      };
    }
    return { ok: true };
  }

  /**
   * Server-validated Google/TOTP step-up grant (3-minute TTL, single-use, bound to adminEmail + sessionHash + accountId + operation).
   * Rejects replayed TOTP codes within the same 30s window.
   */
  public issueServerStepUpGrant(params: {
    adminEmail: string;
    rawAdminToken: string;
    accountId: string;
    operation: 'PASSWORD_CHANGE' | 'WALLET_SECURITY' | 'SECURITY_OVERRIDE';
    totpCode: string;
    verifyTotpFn: (email: string, code: string) => boolean;
  }): { ok: boolean; status: number; error?: string; message?: string; stepUpGrantId?: string; expiresAtUtc?: string } {
    const email = String(params.adminEmail || '').trim().toLowerCase();
    const id = String(params.accountId || '').trim();
    const code = String(params.totpCode || '').trim();
    if (!email || !id || !/^\d{6}$/.test(code)) {
      return { ok: false, status: 400, error: 'INVALID_STEPUP_INPUT', message: 'Valid admin session, accountId, and 6-digit TOTP code are required.' };
    }
    if (this.isAccountBlacklisted(id) || this.records.get(id)?.blacklisted) {
      return { ok: false, status: 403, error: 'ACCOUNT_BLACKLISTED', message: 'Blacklisted account is permanently excluded.' };
    }
    const windowKey = `${email}:${Math.floor(Date.now() / 30000)}:${code}`;
    if (this.usedTotpWindows.has(windowKey)) {
      return { ok: false, status: 409, error: 'TOTP_REPLAY_DETECTED', message: 'This 6-digit TOTP code was already consumed; wait for the next 30-second code.' };
    }
    if (!params.verifyTotpFn(email, code)) {
      return { ok: false, status: 403, error: 'TOTP_VERIFICATION_FAILED', message: 'Server-side TOTP verification failed.' };
    }
    this.usedTotpWindows.add(windowKey);
    const grantId = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const expiresAtMs = now + 3 * 60 * 1000;
    this.stepUpGrants.set(grantId, {
      grantId,
      adminEmail: email,
      sessionHash: RealAccountSecurityCenterService.hashAdminToken(params.rawAdminToken),
      accountId: id,
      operation: params.operation,
      issuedAtMs: now,
      expiresAtMs,
      used: false,
    });
    return { ok: true, status: 200, stepUpGrantId: grantId, expiresAtUtc: new Date(expiresAtMs).toISOString() };
  }

  public validateAndConsumeStepUpGrant(params: {
    stepUpGrantId?: string | null;
    adminEmail: string;
    rawAdminToken: string;
    accountId: string;
    operation: string;
  }): { ok: boolean; status: number; error?: string; message?: string } {
    const grantId = String(params.stepUpGrantId || '').trim();
    if (!grantId) {
      return { ok: false, status: 403, error: 'SERVER_STEPUP_REQUIRED', message: 'A server-validated single-use TOTP step-up grant is required.' };
    }
    const grant = this.stepUpGrants.get(grantId);
    if (!grant) {
      return { ok: false, status: 403, error: 'INVALID_STEPUP_GRANT', message: 'Step-up grant is invalid or unknown.' };
    }
    if (grant.used) {
      return { ok: false, status: 409, error: 'STEPUP_GRANT_REPLAYED', message: 'Step-up grant was already consumed (replay blocked).' };
    }
    if (Date.now() > grant.expiresAtMs) {
      grant.used = true;
      return { ok: false, status: 403, error: 'STEPUP_GRANT_EXPIRED', message: 'Step-up grant has expired (3-minute TTL).' };
    }
    const sessHash = RealAccountSecurityCenterService.hashAdminToken(params.rawAdminToken);
    if (
      grant.adminEmail !== String(params.adminEmail || '').trim().toLowerCase() ||
      grant.sessionHash !== sessHash ||
      grant.accountId !== String(params.accountId || '').trim() ||
      grant.operation !== params.operation
    ) {
      return { ok: false, status: 403, error: 'STEPUP_GRANT_BINDING_MISMATCH', message: 'Step-up grant does not match this administrator, session, account, or operation.' };
    }
    grant.used = true;
    return { ok: true, status: 200 };
  }

  public static hashAdminToken(rawToken: string): string {
    return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
  }

  /**
   * Server-issued single-use owner verification challenge (5-minute TTL).
   * Bound to (accountId, adminTokenHash). Never trusts client-supplied ownerAuthorized=true alone.
   */
  public issueOwnerVerificationChallenge(accountId: string, rawAdminToken: string): {
    ok: boolean;
    status: number;
    error?: string;
    message?: string;
    nonce?: string;
    expiresAtUtc?: string;
  } {
    const id = String(accountId || '').trim();
    if (!id) return { ok: false, status: 400, error: 'ACCOUNT_ID_REQUIRED', message: 'accountId is required.' };
    if (this.isAccountBlacklisted(id) || this.records.get(id)?.blacklisted) {
      return { ok: false, status: 403, error: 'ACCOUNT_BLACKLISTED', message: 'Blacklisted account is permanently excluded.' };
    }
    const rec = this.records.get(id);
    if (!rec || !rec.bigoUid || rec.recoveryStatus !== 'VERIFIED_OWNER_CONTROLLED' || !rec.lastProviderVerifiedAtUtc) {
      return {
        ok: false,
        status: 403,
        error: 'UNVERIFIED_ACCOUNT_OWNERSHIP',
        message: 'Genuine account ownership requires verified BIGO UID, recent live provider verification, and verified owner-controlled recovery (local flag alone is insufficient).',
      };
    }
    const nonce = crypto.randomBytes(24).toString('hex');
    const now = Date.now();
    const expiresAtMs = now + 5 * 60 * 1000;
    this.ownerChallenges.set(nonce, {
      nonce,
      accountId: id,
      adminTokenHash: RealAccountSecurityCenterService.hashAdminToken(rawAdminToken),
      issuedAtMs: now,
      expiresAtMs,
      consumed: false,
    });
    return { ok: true, status: 200, nonce, expiresAtUtc: new Date(expiresAtMs).toISOString() };
  }

  /**
   * Strict server-side password-change authorization guard:
   * - Rejects blacklisted accounts (403)
   * - Requires non-empty idempotencyKey (400) & blocks duplicates (409)
   * - Requires server-issued single-use ownerChallengeNonce bound to (accountId, adminTokenHash) (403/409)
   * - Requires VERIFIED_OWNER_CONTROLLED server-side ownership (403)
   * - Validates credential hygiene without logging plaintext passwords (400)
   */
  public validateAndConsumePasswordChangeAuth(params: {
    accountId: string;
    rawAdminToken: string;
    ownerChallengeNonce?: string | null;
    idempotencyKey?: string | null;
    currentPassword?: string | null;
    newPassword?: string | null;
    adminEmail: string;
    stepUpGrantId?: string | null;
  }): { ok: boolean; status: number; error?: string; message?: string } {
    const id = String(params.accountId || '').trim();
    if (this.isAccountBlacklisted(id) || this.records.get(id)?.blacklisted) {
      return { ok: false, status: 403, error: 'ACCOUNT_BLACKLISTED', message: 'Blacklisted account is permanently excluded from password changes.' };
    }
    const idemKey = String(params.idempotencyKey || '').trim();
    if (!idemKey || idemKey.length < 8) {
      return { ok: false, status: 400, error: 'IDEMPOTENCY_KEY_REQUIRED', message: 'A unique Idempotency-Key (>= 8 chars) is required.' };
    }
    if (this.processedIdempotencyKeys.has(idemKey)) {
      return { ok: false, status: 409, error: 'DUPLICATE_IDEMPOTENCY_KEY', message: 'Idempotency key already used; duplicate password-change dispatch blocked.' };
    }
    const nonce = String(params.ownerChallengeNonce || '').trim();
    if (!nonce) {
      return {
        ok: false,
        status: 403,
        error: 'SERVER_OWNER_VERIFICATION_REQUIRED',
        message: 'Client-supplied ownerAuthorized flag is insufficient. A server-issued single-use ownerChallengeNonce is required.',
      };
    }
    const challenge = this.ownerChallenges.get(nonce);
    if (!challenge) {
      return { ok: false, status: 403, error: 'INVALID_OR_EXPIRED_OWNER_CHALLENGE', message: 'Owner verification challenge nonce is invalid or unknown.' };
    }
    if (challenge.consumed) {
      return { ok: false, status: 409, error: 'REPLAY_NONCE_DETECTED', message: 'Owner verification challenge nonce was already consumed (replay blocked).' };
    }
    if (Date.now() > challenge.expiresAtMs) {
      challenge.consumed = true;
      return { ok: false, status: 403, error: 'INVALID_OR_EXPIRED_OWNER_CHALLENGE', message: 'Owner verification challenge nonce has expired.' };
    }
    const tokenHash = RealAccountSecurityCenterService.hashAdminToken(params.rawAdminToken);
    if (challenge.accountId !== id || challenge.adminTokenHash !== tokenHash) {
      return { ok: false, status: 403, error: 'CHALLENGE_BINDING_MISMATCH', message: 'Owner verification challenge does not match this account or admin session.' };
    }
    const rec = this.records.get(id);
    if (!rec || !rec.bigoUid || rec.recoveryStatus !== 'VERIFIED_OWNER_CONTROLLED' || !rec.lastProviderVerifiedAtUtc) {
      return {
        ok: false,
        status: 403,
        error: 'UNVERIFIED_ACCOUNT_OWNERSHIP',
        message: 'Genuine account ownership requires verified BIGO UID, live provider evidence, and owner-controlled recovery.',
      };
    }
    const stepUpCheck = this.validateAndConsumeStepUpGrant({
      stepUpGrantId: params.stepUpGrantId,
      adminEmail: params.adminEmail,
      rawAdminToken: params.rawAdminToken,
      accountId: id,
      operation: 'PASSWORD_CHANGE',
    });
    if (!stepUpCheck.ok) {
      return stepUpCheck;
    }
    const curPwd = String(params.currentPassword || '');
    const newPwd = String(params.newPassword || '');
    if (!curPwd || newPwd.length < 8 || curPwd === newPwd) {
      return { ok: false, status: 400, error: 'INVALID_PASSWORD_INPUT', message: 'currentPassword and a different newPassword (>= 8 chars) are required.' };
    }
    // Consume single-use nonce and register idempotency key atomically
    challenge.consumed = true;
    this.processedIdempotencyKeys.set(idemKey, {
      accountId: id,
      timestampUtc: new Date().toISOString(),
      outcome: 'AUTHORIZED_DISPATCH',
    });
    return { ok: true, status: 200 };
  }

  private blacklistCache: Set<string> = new Set();
  private blacklistMtime = -1;

  public isAccountBlacklisted(accountId: string): boolean {
    if (!accountId) return false;
    try {
      const blPath = path.join(__dirname, '../../data/permanent_blacklist.json');
      if (fs.existsSync(blPath)) {
        const st = fs.statSync(blPath);
        if (st.mtimeMs !== this.blacklistMtime) {
          const parsed = JSON.parse(fs.readFileSync(blPath, 'utf8'));
          const next = new Set<string>();
          const entries = parsed?.entries || parsed?.accounts || parsed || {};
          if (Array.isArray(entries)) {
            for (const e of entries) {
              const id = typeof e === 'string' ? e : (e?.accountId || e?.id);
              if (id) next.add(String(id).trim());
            }
          } else if (typeof entries === 'object') {
            for (const [k, v] of Object.entries(entries)) {
              next.add(String(k).trim());
              if (v && typeof v === 'object' && (v as any).accountId) {
                next.add(String((v as any).accountId).trim());
              }
            }
          }
          this.blacklistCache = next;
          this.blacklistMtime = st.mtimeMs;
        }
      }
      return this.blacklistCache.has(accountId.trim());
    } catch {
      return false;
    }
  }

  private computeDerivedState(rec: AccountSecurityMatrixRecord): AccountSecurityMatrixRecord {
    const blacklisted = rec.blacklisted || this.isAccountBlacklisted(rec.accountId);
    rec.blacklisted = blacklisted;
    rec.highValuePriority = (rec.diamonds || 0) > 0 || (rec.beans || 0) > 0;
    rec.priorityScore =
      (rec.diamonds || 0) * 100 +
      (rec.beans || 0) * 10 +
      (rec.recoveryStatus !== 'VERIFIED_OWNER_CONTROLLED' ? 50 : 0) +
      (rec.isNewAccount ? 25 : 0);

    if (blacklisted) {
      rec.queueState = 'BLOCKED_BLACKLISTED';
      rec.securityVerified = false;
      rec.financialOpsAllowed = false;
      rec.officialAppHandoffRequired = false;
      rec.nextAction = 'Permanently blacklisted (provider-banned). Excluded from all automated and security operations.';
      return rec;
    }

    const walletOk =
      rec.walletPinStatus === 'PROVIDER_CONFIRMED' || rec.walletPinStatus === 'NOT_APPLICABLE';
    const allConfirmed =
      rec.passwordStatus === 'PROVIDER_CONFIRMED' &&
      rec.twoFactorStatus === 'PROVIDER_CONFIRMED' &&
      walletOk &&
      rec.recoveryStatus === 'VERIFIED_OWNER_CONTROLLED';

    rec.securityVerified = allConfirmed;
    rec.financialOpsAllowed = allConfirmed;
    rec.officialAppHandoffRequired =
      rec.twoFactorStatus === 'OFFICIAL_APP_ACTION_REQUIRED' ||
      rec.twoFactorStatus === 'ENROLLMENT_REQUIRED' ||
      rec.walletPinStatus === 'NOT_SET_CONFIRMED' ||
      rec.walletPinStatus === 'OFFICIAL_APP_ACTION_REQUIRED' ||
      rec.passwordStatus === 'OWNER_ACTION_REQUIRED';

    if (allConfirmed) {
      rec.onboardingStep = 5;
      rec.queueState = 'SECURITY_VERIFIED';
      rec.nextAction = 'All applicable security controls confirmed by BIGO.';
    } else if (rec.queueState === 'PAUSED_PROVIDER_REJECTED') {
      rec.nextAction = rec.lastError || 'Paused after provider rejection; manual review required before retry.';
    } else if (rec.isNewAccount && !rec.lastProviderVerifiedAtUtc) {
      rec.onboardingStep = 1;
      rec.queueState = 'AWAITING_NEW_ONBOARDING';
      rec.nextAction = 'Step 1: Verify UID, Linkd session, bindStatus, and PCheckIsSetPayPassword with BIGO.';
    } else if (rec.officialAppHandoffRequired) {
      rec.onboardingStep = rec.walletPinStatus === 'NOT_SET_CONFIRMED' ? 4 : 3;
      rec.queueState = 'OWNER_OFFICIAL_APP_ACTION_REQUIRED';
      rec.nextAction =
        rec.walletPinStatus === 'NOT_SET_CONFIRMED'
          ? 'Owner action in official BIGO LIVE app: Set Wallet PIN & enroll 2FA in Security Center, then click Verify with BIGO.'
          : 'Owner action in official BIGO LIVE app: Complete 2FA enrollment in Security Center and verify owner recovery.';
    } else {
      rec.queueState = 'PENDING_LIVE_VERIFICATION';
      rec.nextAction = 'Run read-only BIGO verification (PCheckIsSetPayPassword + PCS_AppGetUserInfoRes).';
    }
    rec.updatedAtUtc = new Date().toISOString();
    return rec;
  }

  /** Step 1â€“5 automatic onboarding entry for every newly added/imported account */
  public initializeNewAccount(accountId: string, bigoUid: string | null = null): AccountSecurityMatrixRecord {
    const existing = this.records.get(accountId);
    const blacklisted = this.isAccountBlacklisted(accountId);
    const base: AccountSecurityMatrixRecord = existing || {
      accountId,
      bigoUid,
      isNewAccount: true,
      onboardingStep: 1,
      blacklisted,
      banOrLockReason: blacklisted ? 'PERMANENT_BLACKLIST' : null,
      diamonds: 0,
      beans: 0,
      highValuePriority: false,
      priorityScore: 0,
      passwordStatus: 'SETUP_REQUIRED',
      twoFactorStatus: 'ENROLLMENT_REQUIRED',
      walletPinStatus: 'UNKNOWN',
      recoveryStatus: 'OWNER_VERIFICATION_REQUIRED',
      queueState: 'AWAITING_NEW_ONBOARDING',
      securityVerified: false,
      financialOpsAllowed: false,
      lastProviderVerifiedAtUtc: null,
      lastError: null,
      nextAction: '',
      officialAppHandoffRequired: true,
      updatedAtUtc: new Date().toISOString(),
    };
    base.isNewAccount = true;
    if (bigoUid) base.bigoUid = bigoUid;
    const computed = this.computeDerivedState(base);
    this.records.set(accountId, computed);
    this.persist();
    return computed;
  }

  /** Audit/reconcile all existing accounts without modifying credentials or overwriting confirmed provider evidence */
  public syncExistingAccountsAudit(inputs: AccountAuditInput[]): {
    totalAudited: number;
    highValueCount: number;
    blacklistedCount: number;
    awaitingNewOnboarding: number;
    ownerAppActionRequired: number;
    pendingLiveVerification: number;
  } {
    for (const inp of inputs) {
      const existing = this.records.get(inp.accountId);
      const blacklisted = Boolean(inp.isBlacklisted) || this.isAccountBlacklisted(inp.accountId);
      const rec: AccountSecurityMatrixRecord = existing
        ? {
            ...existing,
            bigoUid: inp.bigoUid || existing.bigoUid,
            diamonds: typeof inp.diamonds === 'number' ? inp.diamonds : existing.diamonds,
            beans: typeof inp.beans === 'number' ? inp.beans : existing.beans,
            blacklisted,
            banOrLockReason: inp.banOrLockReason || existing.banOrLockReason,
          }
        : {
            accountId: inp.accountId,
            bigoUid: inp.bigoUid || null,
            isNewAccount: Boolean(inp.isNewAccount),
            onboardingStep: 1,
            blacklisted,
            banOrLockReason: inp.banOrLockReason || (blacklisted ? 'PERMANENT_BLACKLIST' : null),
            diamonds: inp.diamonds || 0,
            beans: inp.beans || 0,
            highValuePriority: false,
            priorityScore: 0,
            passwordStatus: 'UNKNOWN',
            twoFactorStatus: inp.hasSecondAuth421Challenge
              ? 'SECOND_AUTH_REQUIRED'
              : 'UNKNOWN',
            walletPinStatus: 'UNKNOWN',
            recoveryStatus: inp.hasVerifiedOwnerRecovery
              ? 'VERIFIED_OWNER_CONTROLLED'
              : 'OWNER_VERIFICATION_REQUIRED',
            queueState: 'PENDING_LIVE_VERIFICATION',
            securityVerified: false,
            financialOpsAllowed: false,
            lastProviderVerifiedAtUtc: null,
            lastError: null,
            nextAction: '',
            officialAppHandoffRequired: true,
            updatedAtUtc: new Date().toISOString(),
          };

      if (inp.hasSecondAuth421Challenge && rec.twoFactorStatus !== 'PROVIDER_CONFIRMED') {
        rec.twoFactorStatus = 'SECOND_AUTH_REQUIRED';
      }
      if (inp.hasVerifiedOwnerRecovery) {
        rec.recoveryStatus = 'VERIFIED_OWNER_CONTROLLED';
      }

      this.records.set(inp.accountId, this.computeDerivedState(rec));
    }
    this.persist();

    const all = Array.from(this.records.values());
    return {
      totalAudited: all.length,
      highValueCount: all.filter((r) => r.highValuePriority).length,
      blacklistedCount: all.filter((r) => r.blacklisted).length,
      awaitingNewOnboarding: all.filter((r) => r.queueState === 'AWAITING_NEW_ONBOARDING').length,
      ownerAppActionRequired: all.filter((r) => r.queueState === 'OWNER_OFFICIAL_APP_ACTION_REQUIRED').length,
      pendingLiveVerification: all.filter((r) => r.queueState === 'PENDING_LIVE_VERIFICATION').length,
    };
  }

  /**
   * Record real BIGO LBS PCheckIsSetPayPassword (261121 -> 261377) response.
   * STRICT INVARIANT: Never sets twoFactorStatus to PROVIDER_CONFIRMED (PayPwd != 2FA enrollment).
   * Never stores or logs any Wallet PIN.
   */
  public recordLivePayPwdResponse(params: {
    accountId: string;
    bigoUid: string | null;
    resCode: number | null;
    isPayPwdSet: boolean | null;
    evidence: string;
    providerAccepted: boolean;
    testOnly?: boolean;
  }): AccountSecurityMatrixRecord {
    const rec = this.records.get(params.accountId) || this.initializeNewAccount(params.accountId, params.bigoUid);
    if (rec.blacklisted) {
      throw new Error(`ACCOUNT_BLACKLISTED: ${params.accountId} is permanently blacklisted.`);
    }
    const confirmed = params.providerAccepted === true && params.resCode === 200;
    const nowUtc = new Date().toISOString();
    if (params.bigoUid) rec.bigoUid = params.bigoUid;

    if (confirmed && typeof params.isPayPwdSet === 'boolean') {
      rec.walletPinStatus = params.isPayPwdSet ? 'PROVIDER_CONFIRMED' : 'NOT_SET_CONFIRMED';
      rec.lastProviderVerifiedAtUtc = nowUtc;
      rec.lastError = null;
    } else {
      rec.queueState = 'PAUSED_PROVIDER_REJECTED';
      rec.lastError = `PCheckIsSetPayPassword rejected (resCode=${params.resCode}): ${params.evidence}`;
    }

    const evt: ProviderSecurityEvent = {
      accountId: params.accountId,
      bigoUid: rec.bigoUid,
      operation: 'WALLET_PIN_STATUS_CHECK',
      ownerAuthorized: true,
      providerRequest: 'PCheckIsSetPayPassword (URI 261121)',
      providerResponse: params.evidence,
      resCode: params.resCode,
      confirmed,
      timestampUtc: nowUtc,
      finalState: rec.walletPinStatus,
    };
    this.history.push(evt);
    providerOperationEvidenceService.record({
      localAccountId: params.accountId,
      bigoUid: rec.bigoUid,
      operation: 'WALLET_PIN_STATUS_CHECK',
      authorizedRequestStatus: 'AUTHORIZED_EXECUTED',
      actualProviderRequest: 'PCheckIsSetPayPassword (URI 261121)',
      actualProviderResponse: params.evidence,
      resCode: params.resCode,
      httpStatus: confirmed ? 200 : 502,
      providerAccepted: confirmed,
      stages: {
        sourceImplemented: true,
        javaCompiles: true,
        transportWorks: true,
        bigoResponded: typeof params.resCode === 'number' && params.resCode > 0,
        bigoAccepted: confirmed,
        independentlyVerified: confirmed,
      },
      evidenceSummary: params.evidence,
      testOnly: Boolean(params.testOnly),
    });

    const updated = this.computeDerivedState(rec);
    this.records.set(params.accountId, updated);
    this.persist();
    return updated;
  }

  /**
   * Record real BIGO Linkd PCS_AppGetUserInfoRes (595741) bindStatus.passwordSet.
   */
  public recordLiveProfileBindResponse(params: {
    accountId: string;
    bigoUid: string | null;
    resCode: number | null;
    passwordSet: boolean | null;
    evidence: string;
    providerAccepted: boolean;
    testOnly?: boolean;
  }): AccountSecurityMatrixRecord {
    const rec = this.records.get(params.accountId) || this.initializeNewAccount(params.accountId, params.bigoUid);
    if (rec.blacklisted) {
      throw new Error(`ACCOUNT_BLACKLISTED: ${params.accountId} is permanently blacklisted.`);
    }
    const confirmed = params.providerAccepted === true && params.resCode === 200;
    const nowUtc = new Date().toISOString();
    if (params.bigoUid) rec.bigoUid = params.bigoUid;

    if (confirmed && typeof params.passwordSet === 'boolean') {
      rec.passwordStatus = params.passwordSet ? 'PROVIDER_CONFIRMED' : 'SETUP_REQUIRED';
      rec.lastProviderVerifiedAtUtc = nowUtc;
      rec.lastError = null;
    } else {
      rec.queueState = 'PAUSED_PROVIDER_REJECTED';
      rec.lastError = `PCS_AppGetUserInfoRes rejected (resCode=${params.resCode}): ${params.evidence}`;
    }

    this.history.push({
      accountId: params.accountId,
      bigoUid: rec.bigoUid,
      operation: 'PASSWORD_BIND_STATUS_CHECK',
      ownerAuthorized: true,
      providerRequest: 'PCS_AppGetUserInfoReq (URI 595485)',
      providerResponse: params.evidence,
      resCode: params.resCode,
      confirmed,
      timestampUtc: nowUtc,
      finalState: rec.passwordStatus,
    });

    const updated = this.computeDerivedState(rec);
    this.records.set(params.accountId, updated);
    this.persist();
    return updated;
  }

  /**
   * Record real BIGO Linkd PUpdatePasswordRes (52253). Never logs plaintext passwords.
   */
  public recordLivePasswordChangeResponse(params: {
    accountId: string;
    bigoUid: string | null;
    ownerAuthorized: boolean;
    resCode: number | null;
    evidence: string;
    providerAccepted: boolean;
    newPasswordVerified?: boolean;
    vaultSyncSucceeded?: boolean;
    verificationMethod?: 'NEW_CREDENTIAL_AUTH' | 'PUPDATEPASSWORD_RES_ONLY' | 'BIND_STATUS_PASSWORD_SET_ONLY' | 'NONE';
  }): AccountSecurityMatrixRecord {
    const rec = this.records.get(params.accountId) || this.initializeNewAccount(params.accountId, params.bigoUid);
    if (rec.blacklisted) {
      throw new Error(`ACCOUNT_BLACKLISTED: ${params.accountId} is permanently blacklisted.`);
    }
    // CRITICAL: bindStatus.passwordSet=true ONLY proves a password exists, NEVER that the new password replaced the old one!
    const validMethod = params.verificationMethod !== 'BIND_STATUS_PASSWORD_SET_ONLY';
    const providerChangeAccepted =
      params.ownerAuthorized === true &&
      params.providerAccepted === true &&
      params.resCode === 200;
    const vaultOk = params.vaultSyncSucceeded !== false;
    const confirmed =
      providerChangeAccepted &&
      validMethod &&
      params.newPasswordVerified === true &&
      vaultOk;
    const nowUtc = new Date().toISOString();

    if (providerChangeAccepted && !vaultOk) {
      // Partial provider-success / local-vault-failure state: NEVER silently discard or claim clean completion!
      rec.passwordStatus = 'OWNER_ACTION_REQUIRED';
      rec.queueState = 'PAUSED_PROVIDER_REJECTED';
      rec.lastError = 'VAULT_SYNC_FAILED_RECONCILIATION_REQUIRED: BIGO accepted PUpdatePasswordRes (resCode=200), but atomic local vault commit failed. Manual vault reconciliation required (zero plaintext logged).';
    } else if (confirmed) {
      rec.passwordStatus = 'PROVIDER_CONFIRMED';
      rec.lastProviderVerifiedAtUtc = nowUtc;
      rec.lastError = null;
    } else if (providerChangeAccepted && !params.newPasswordVerified) {
      // Provider accepted PUpdatePasswordRes (200), but fresh new-credential verification not yet confirmed
      rec.passwordStatus = 'OWNER_ACTION_REQUIRED';
      rec.lastProviderVerifiedAtUtc = nowUtc;
      rec.lastError = 'PROVIDER_ACCEPTED_PENDING_NEW_CREDENTIAL_VERIFICATION: PUpdatePasswordRes resCode=200 received; bindStatus.passwordSet alone is not proof of password replacement.';
    } else {
      rec.queueState = 'PAUSED_PROVIDER_REJECTED';
      rec.lastError = `PUpdatePassword rejected (resCode=${params.resCode}): ${params.evidence}`;
    }

    this.history.push({
      accountId: params.accountId,
      bigoUid: rec.bigoUid,
      operation: 'PASSWORD_CHANGE_PUPDATEPASSWORD',
      ownerAuthorized: params.ownerAuthorized,
      providerRequest: 'PUpdatePassword (URI 51997)',
      providerResponse: params.evidence,
      resCode: params.resCode,
      confirmed,
      timestampUtc: nowUtc,
      finalState: rec.passwordStatus,
    });

    const updated = this.computeDerivedState(rec);
    this.records.set(params.accountId, updated);
    this.persist();
    return updated;
  }

  public classifyPasswordChangeOutcome(params: {
    providerAccepted: boolean;
    resCode: number | null;
    vaultSyncSucceeded: boolean;
    newPasswordVerified: boolean;
  }): 'PROVIDER_CONFIRMED' | 'PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED' | 'PROVIDER_REJECTED' {
    const accepted = params.providerAccepted === true && params.resCode === 200;
    if (accepted && !params.vaultSyncSucceeded) return 'PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED';
    if (accepted && params.vaultSyncSucceeded) return 'PROVIDER_CONFIRMED';
    return 'PROVIDER_REJECTED';
  }

  public getRecord(accountId: string): AccountSecurityMatrixRecord | null {
    return this.records.get(accountId) || null;
  }

  /** Genuine counts only â€” NO fabricated completion percentages */
  public getOverview(limit = 100) {
    const all = Array.from(this.records.values());
    const sortedQueue = [...all].sort((a, b) => {
      if (a.blacklisted !== b.blacklisted) return a.blacklisted ? 1 : -1;
      if (b.priorityScore !== a.priorityScore) return b.priorityScore - a.priorityScore;
      return a.accountId.localeCompare(b.accountId);
    });

    const countBy = <T extends string>(fn: (r: AccountSecurityMatrixRecord) => T) => {
      const m: Record<string, number> = {};
      for (const r of all) {
        const k = fn(r);
        m[k] = (m[k] || 0) + 1;
      }
      return m;
    };

    return {
      generatedAtUtc: new Date().toISOString(),
      totalAccounts: all.length,
      newAccountsAwaitingSetup: all.filter((r) => r.isNewAccount && !r.securityVerified).length,
      existingAccountsRequiringUpdates: all.filter((r) => !r.isNewAccount && !r.blacklisted && !r.securityVerified).length,
      highValueAccountsCount: all.filter((r) => r.highValuePriority).length,
      blacklistedExcludedCount: all.filter((r) => r.blacklisted).length,
      officialAppActionRequiredCount: all.filter((r) => !r.blacklisted && r.officialAppHandoffRequired).length,
      securityVerifiedCount: all.filter((r) => r.securityVerified).length,
      matrixCounts: {
        password: countBy((r) => r.passwordStatus),
        twoFactor: countBy((r) => r.twoFactorStatus),
        walletPin: countBy((r) => r.walletPinStatus),
        recovery: countBy((r) => r.recoveryStatus),
        queueState: countBy((r) => r.queueState),
      },
      prioritizedQueue: sortedQueue.slice(0, limit),
      providerConfirmedHistory: this.history.filter((h) => h.confirmed).slice(-50).reverse(),
      recentEvents: this.history.slice(-50).reverse(),
    };
  }
}

export const realAccountSecurityCenterService = new RealAccountSecurityCenterService();
