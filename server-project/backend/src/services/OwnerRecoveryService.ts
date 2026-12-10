/**
 * Release 7: owner-initiated, single-account credential recovery (DESIGN.md §2).
 *
 *   IDLE ─request-otp─► REQUESTED ─PGetPINCodeRes 200/0─► PROVIDER_ACCEPTED
 *                                  ├─ 522 / 466 (or LBS breaker open) ─► COOLDOWN (no resend until it expires)
 *                                  ├─ 526 ─► OFFICIAL_APP_REQUIRED
 *                                  ├─ other provider code ─► PROVIDER_REJECTED(resCode)
 *                                  └─ no provider answer ─► REQUEST_FAILED
 *   PROVIDER_ACCEPTED ─owner types OTP + attests receipt─► OWNER_CONFIRMED_RECEIPT ─► (Java PCS_LoginLbs SMS)
 *                                  ├─ raw LBS 200 + Linkd 513047 ─► OTP_VERIFIED ─► LOGIN_COMPLETED
 *                                  ├─ raw LBS 200, Linkd not established ─► OTP_VERIFIED
 *                                  ├─ 421 ─► SECOND_AUTH_REQUIRED (owner may request a businessType 8 code)
 *                                  ├─ 466 ─► COOLDOWN
 *                                  ├─ no provider answer / local refusal ─► REQUEST_FAILED (code burnt, no retry)
 *                                  └─ anything else (e.g. wrong OTP) ─► PROVIDER_REJECTED (no retry: a new code is needed)
 *
 * Every transition is caused by one owner HTTP request for one account. There is no scheduler, no list input, no
 * automatic retry and no resend. "Delivered" is only ever owner-attested: BIGO never confirms SMS delivery.
 * The OTP and the password are passed straight to Java and are never stored, logged or put into evidence.
 */
import {
  CredentialEvidenceService,
  CredentialStateRow,
  RecoveryState,
  credentialFingerprint,
  URI_GET_PIN_CODE,
  URI_GET_PIN_CODE_RES,
  URI_LOGIN_LBS,
  URI_LOGIN_LBS_RES,
  scrubNote,
} from './CredentialEvidenceService';

/** QA-R7: a Java/provider text forwarded to the browser never carries a phone, OTP or PIN (digit runs redacted). */
function safeText(v: unknown, fallback: string): string {
  return scrubNote(v === undefined || v === null || v === '' ? fallback : String(v)) || fallback;
}

export interface JavaCaller {
  callJava(path: string, opts: { method?: string; body?: any; timeoutMs?: number }): Promise<any>;
}

export const MIN_REQUEST_GAP_MS = 60_000;
export const MAX_REQUESTS_PER_24H = 3;
export const COOLDOWN_522_MS = 5 * 60_000;
export const DEFAULT_466_COOLDOWN_MS = 5 * 60_000;
export const OTP_SUBMIT_WINDOW_MS = 10 * 60_000;
export const MIN_PASSWORD_VERIFY_GAP_MS = 60_000;
export const OFFICIAL_APP_COOLDOWN_MS = 24 * 3600_000;

export interface RecoveryResult {
  ok: boolean;
  httpStatus: number;
  accountId: string;
  state: RecoveryState;
  resCode: number | null;
  error?: string;
  message: string;
  cooldownUntil?: string | null;
  maskedPhone?: string | null;
  providerAccepted?: boolean;
  smsDeliveryConfirmed?: false;
  latchCleared?: boolean;
  credentialVerified?: boolean;
  viaCachedSession?: boolean;
  nextAction?: string | null;
}

const ACCOUNT_ID_RE = /^[A-Za-z0-9_.:-]{3,64}$/;

function num(v: any): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/** Java callJava throws on non-2xx with {statusCode, data}; transport errors carry no statusCode. */
async function callSafely(java: JavaCaller, path: string, body: any, timeoutMs: number): Promise<{ data: any; httpStatus: number | null; transportError: string | null }> {
  try {
    const data = await java.callJava(path, { method: 'POST', body, timeoutMs });
    return { data, httpStatus: 200, transportError: null };
  } catch (err: any) {
    if (err && typeof err.statusCode === 'number' && err.data && typeof err.data === 'object') {
      return { data: err.data, httpStatus: err.statusCode, transportError: null };
    }
    return { data: null, httpStatus: null, transportError: err?.message ? String(err.message).slice(0, 160) : 'Java service unavailable' };
  }
}

export class OwnerRecoveryService {
  private readonly evidence: CredentialEvidenceService;
  private readonly java: JavaCaller;
  private readonly now: () => number;
  private readonly isBlocked: (accountId: string) => string | null;
  private readonly onVerifiedPassword: (accountId: string, password: string) => void;
  private readonly inFlight = new Set<string>();
  private readonly lastPasswordVerifyAt = new Map<string, number>();

  constructor(opts: {
    evidence: CredentialEvidenceService;
    java: JavaCaller;
    now?: () => number;
    /** Returns a reason when the account must not be touched (blacklisted / provider-banned), else null. */
    isBlocked?: (accountId: string) => string | null;
    /** Called ONLY after a raw LBS 200 for the supplied password (Node vault sync). */
    onVerifiedPassword?: (accountId: string, password: string) => void;
  }) {
    this.evidence = opts.evidence;
    this.java = opts.java;
    this.now = opts.now || (() => Date.now());
    this.isBlocked = opts.isBlocked || (() => null);
    this.onVerifiedPassword = opts.onVerifiedPassword || (() => undefined);
  }

  private iso(ms: number): string {
    return new Date(ms).toISOString();
  }

  private fail(accountId: string, httpStatus: number, error: string, message: string, st?: CredentialStateRow): RecoveryResult {
    const s = st || this.evidence.getState(accountId);
    return { ok: false, httpStatus, accountId, state: s.recoveryState, resCode: s.recoveryResCode, error, message, cooldownUntil: s.recoveryCooldownUntil };
  }

  /** Common guards: one well-formed account id, explicit confirmation of that id, not blocked, not in flight. */
  private guard(accountId: string, confirmAccountId: unknown, ownerConfirmed: unknown): RecoveryResult | null {
    if (!ACCOUNT_ID_RE.test(accountId)) return this.fail(accountId, 400, 'INVALID_ACCOUNT_ID', 'Exactly one valid account id is required.');
    if (ownerConfirmed !== true || typeof confirmAccountId !== 'string' || confirmAccountId.trim() !== accountId) {
      return this.fail(accountId, 400, 'ACCOUNT_CONFIRMATION_REQUIRED',
        'Confirm the action for this account: ownerConfirmed=true and confirmAccountId equal to the account id.');
    }
    const blocked = this.isBlocked(accountId);
    if (blocked) return this.fail(accountId, 403, 'ACCOUNT_BLACKLISTED_OR_BANNED', blocked);
    if (this.inFlight.has(accountId)) return this.fail(accountId, 409, 'OPERATION_IN_PROGRESS', 'Another owner operation for this account is in progress.');
    return null;
  }

  getState(accountId: string) {
    const s = this.evidence.getState(accountId);
    const now = this.now();
    const meta = s.recoveryMeta;
    const recent = (meta.requestTimes || []).filter((t) => now - t < 24 * 3600_000);
    const cooldownMs = s.recoveryCooldownUntil ? new Date(s.recoveryCooldownUntil).getTime() : 0;
    const gapUntil = recent.length ? Math.max(...recent) + MIN_REQUEST_GAP_MS : 0;
    const quotaUntil = recent.length >= MAX_REQUESTS_PER_24H ? Math.min(...recent) + 24 * 3600_000 : 0;
    const requestAllowedAt = Math.max(cooldownMs, gapUntil, quotaUntil);
    return {
      accountId,
      state: s.recoveryState,
      lastResCode: s.recoveryResCode,
      updatedAt: s.recoveryUpdatedAt,
      cooldownUntil: s.recoveryCooldownUntil,
      cooldownReason: meta.cooldownReason,
      maskedPhone: meta.maskedPhone,
      requestsLast24h: recent.length,
      maxRequestsPer24h: MAX_REQUESTS_PER_24H,
      // REQUESTED / OWNER_CONFIRMED_RECEIPT only block while the call is actually in flight (a restart must not wedge
      // the account); OFFICIAL_APP_REQUIRED (526) is a 24h cooldown set when BIGO answered 526.
      canRequestOtp: !this.inFlight.has(accountId) && requestAllowedAt <= now,
      requestAllowedAt: requestAllowedAt > now ? this.iso(requestAllowedAt) : null,
      canSubmitOtp: this.canSubmit(s, now),
      secondAuth: s.recoveryState === 'SECOND_AUTH_REQUIRED' || (meta.lastRequestBusinessType === 8 && s.recoveryState === 'PROVIDER_ACCEPTED'),
      smsDeliveryConfirmed: false,
      history: meta.history,
      passwordVerificationAvailable: true,
      passwordResetWithoutCurrentPassword: 'OFFICIAL_APP_REQUIRED',
    };
  }

  private canSubmit(s: CredentialStateRow, now: number): boolean {
    const accepted = s.recoveryMeta.lastAcceptedAt;
    if (!accepted || now - accepted > OTP_SUBMIT_WINDOW_MS) return false;
    if (s.recoveryState === 'PROVIDER_ACCEPTED') return true;
    // 522: no new SMS, but the earlier accepted code may still be valid.
    return s.recoveryState === 'COOLDOWN' && s.recoveryMeta.cooldownReason === 'PROVIDER_522';
  }

  /** Owner step 1: ask BIGO for ONE code for ONE account. Never retried. */
  async requestOtp(accountId: string, req: { confirmAccountId: unknown; ownerConfirmed: unknown; actor: string }): Promise<RecoveryResult> {
    const g = this.guard(accountId, req.confirmAccountId, req.ownerConfirmed);
    if (g) return g;
    const view = this.getState(accountId);
    if (!view.canRequestOtp) {
      const st = this.evidence.getState(accountId);
      if (st.recoveryState === 'OFFICIAL_APP_REQUIRED') {
        return this.fail(accountId, 409, 'OFFICIAL_APP_REQUIRED', 'BIGO requires the official app for this account (resCode 526). No SMS can be requested here.');
      }
      return { ...this.fail(accountId, 429, 'COOLDOWN_OR_QUOTA', `No new code can be requested before ${view.requestAllowedAt || 'the current step completes'} (min ${MIN_REQUEST_GAP_MS / 1000}s between requests, max ${MAX_REQUESTS_PER_24H} per 24h, provider cooldowns respected).`), cooldownUntil: view.requestAllowedAt };
    }
    const prev = this.evidence.getState(accountId);
    const secondAuth = prev.recoveryState === 'SECOND_AUTH_REQUIRED' && Boolean(prev.recoveryMeta.securityUid);
    const businessType = secondAuth ? 8 : 7;
    const now = this.now();
    const requestTimes = [...(prev.recoveryMeta.requestTimes || []).filter((t) => now - t < 24 * 3600_000), now];
    this.inFlight.add(accountId);
    try {
      this.evidence.setRecovery(accountId, { state: 'REQUESTED', resCode: null, cooldownUntil: null, meta: { requestTimes, cooldownReason: null } });
      const body: any = { accountId, businessType, ownerInitiated: true };
      if (secondAuth) body.securityUid = prev.recoveryMeta.securityUid;
      const { data, httpStatus, transportError } = await callSafely(this.java, '/internal/accounts/owner-recovery-request-otp', body, 20000);
      const maskedPhone = data && typeof data.maskedPhone === 'string' ? data.maskedPhone : prev.recoveryMeta.maskedPhone;
      const resCode = data ? num(data.resCode) : null;
      const common = { accountId, kind: 'SMS_REQUEST' as const, requestUri: URI_GET_PIN_CODE, initiatedBy: req.actor, interactive: true };

      if (transportError || !data) {
        const st = this.evidence.setRecovery(accountId, { state: 'REQUEST_FAILED', resCode: null, meta: { maskedPhone } });
        this.evidence.record({ ...common, outcome: 'NO_RESPONSE', note: 'Java/transport unavailable' });
        return { ok: false, httpStatus: 502, accountId, state: st.recoveryState, resCode: null, error: 'REQUEST_FAILED', message: 'The request did not reach BIGO (service unavailable). Nothing was retried.', maskedPhone };
      }
      if (httpStatus !== 200 || (data.reason && !data.providerRequestAccepted && resCode === null && !data.lbsLoginSuppressed)) {
        // Local refusal in Java (blacklisted, no phone, in progress, ...): no provider call happened.
        const st = this.evidence.setRecovery(accountId, { state: prev.recoveryState === 'REQUESTED' ? 'IDLE' : prev.recoveryState, resCode: prev.recoveryResCode, meta: { requestTimes: prev.recoveryMeta.requestTimes || [] } });
        return { ok: false, httpStatus: httpStatus && httpStatus !== 200 ? httpStatus : 409, accountId, state: st.recoveryState, resCode: null, error: String(data.reason || 'REFUSED'), message: safeText(data.message || data.reason, 'Refused locally; no SMS was requested.'), maskedPhone };
      }
      if (data.lbsLoginSuppressed || resCode === 466) {
        const untilMs = num(data.lbsCooldownUntilMs) || now + DEFAULT_466_COOLDOWN_MS;
        const st = this.evidence.setRecovery(accountId, { state: 'COOLDOWN', resCode: 466, cooldownUntil: this.iso(untilMs), meta: { cooldownReason: data.lbsLoginSuppressed ? 'LBS_BREAKER_OPEN' : 'PROVIDER_466', maskedPhone } });
        if (!data.lbsLoginSuppressed) this.evidence.record({ ...common, responseUri: URI_GET_PIN_CODE_RES, resCode: 466, outcome: 'PROVIDER_REJECTED' });
        return { ok: false, httpStatus: 429, accountId, state: st.recoveryState, resCode: 466, error: 'COOLDOWN_466', message: `BIGO cooldown (466)${data.lbsLoginSuppressed ? ' (local LBS breaker open; no request sent)' : ''}. Try again after ${this.iso(untilMs)}. Not retried automatically.`, cooldownUntil: this.iso(untilMs), maskedPhone };
      }
      if (data.providerRequestAccepted === true) {
        const st = this.evidence.setRecovery(accountId, { state: 'PROVIDER_ACCEPTED', resCode, cooldownUntil: null, meta: { lastAcceptedAt: now, maskedPhone, cooldownReason: null, lastRequestBusinessType: businessType } });
        this.evidence.record({ ...common, responseUri: URI_GET_PIN_CODE_RES, resCode, outcome: 'PROVIDER_CONFIRMED' });
        return { ok: true, httpStatus: 200, accountId, state: st.recoveryState, resCode, providerAccepted: true, smsDeliveryConfirmed: false, maskedPhone,
          message: `BIGO accepted the code request (resCode ${resCode}). Delivery is not confirmed by BIGO: check the phone ${maskedPhone || ''} and type the code you received.`.trim(),
          nextAction: 'SUBMIT_OTP' };
      }
      if (resCode === 522) {
        const until = this.iso(now + COOLDOWN_522_MS);
        const st = this.evidence.setRecovery(accountId, { state: 'COOLDOWN', resCode, cooldownUntil: until, meta: { cooldownReason: 'PROVIDER_522', maskedPhone } });
        this.evidence.record({ ...common, responseUri: URI_GET_PIN_CODE_RES, resCode, outcome: 'PROVIDER_REJECTED' });
        return { ok: false, httpStatus: 429, accountId, state: st.recoveryState, resCode, error: 'COOLDOWN_522', cooldownUntil: until, maskedPhone,
          message: 'BIGO cooldown (522): no new SMS was sent. A code requested earlier may still be valid; no new request is possible until the cooldown ends.' };
      }
      if (resCode === 526) {
        const st = this.evidence.setRecovery(accountId, { state: 'OFFICIAL_APP_REQUIRED', resCode, cooldownUntil: this.iso(now + OFFICIAL_APP_COOLDOWN_MS), meta: { maskedPhone } });
        this.evidence.record({ ...common, responseUri: URI_GET_PIN_CODE_RES, resCode, outcome: 'PROVIDER_REJECTED' });
        return { ok: false, httpStatus: 409, accountId, state: st.recoveryState, resCode, error: 'OFFICIAL_APP_REQUIRED', maskedPhone,
          message: 'BIGO requires approval in the official BIGO LIVE app (resCode 526). No SMS was sent.' , nextAction: 'OFFICIAL_APP_REQUIRED' };
      }
      if (resCode !== null && data.providerResponded !== false) {
        const st = this.evidence.setRecovery(accountId, { state: 'PROVIDER_REJECTED', resCode, meta: { maskedPhone } });
        this.evidence.record({ ...common, responseUri: URI_GET_PIN_CODE_RES, resCode, outcome: 'PROVIDER_REJECTED' });
        return { ok: false, httpStatus: 502, accountId, state: st.recoveryState, resCode, error: 'PROVIDER_ERROR', maskedPhone,
          message: `BIGO rejected the code request (resCode ${resCode}): ${safeText(data.message, '')} Not retried.` };
      }
      const st = this.evidence.setRecovery(accountId, { state: 'REQUEST_FAILED', resCode: null, meta: { maskedPhone } });
      this.evidence.record({ ...common, outcome: 'NO_RESPONSE' });
      return { ok: false, httpStatus: 502, accountId, state: st.recoveryState, resCode: null, error: 'REQUEST_FAILED', maskedPhone, message: 'No answer from BIGO. Nothing was retried.' };
    } finally {
      this.inFlight.delete(accountId);
    }
  }

  /** Owner step 2: the owner types the code they received. One attempt per accepted request; never retried. */
  async submitOtp(accountId: string, req: { confirmAccountId: unknown; ownerConfirmed: unknown; ownerAttestsReceipt: unknown; otp: unknown; actor: string }): Promise<RecoveryResult> {
    const g = this.guard(accountId, req.confirmAccountId, req.ownerConfirmed);
    if (g) return g;
    const otp = typeof req.otp === 'string' ? req.otp.trim() : '';
    if (!/^\d{4,8}$/.test(otp)) return this.fail(accountId, 400, 'INVALID_OTP_FORMAT', 'Type the numeric code you received (4-8 digits).');
    if (req.ownerAttestsReceipt !== true) {
      return this.fail(accountId, 400, 'OWNER_ATTESTATION_REQUIRED', 'Confirm that you received the code on the account phone (BIGO does not confirm delivery).');
    }
    const prev = this.evidence.getState(accountId);
    const now = this.now();
    if (!this.canSubmit(prev, now)) {
      return this.fail(accountId, 409, 'NO_ACCEPTED_CODE_REQUEST',
        'There is no code request accepted by BIGO in the last 10 minutes for this account. Request a new code (no automatic retry).', prev);
    }
    const secondAuth = prev.recoveryMeta.lastRequestBusinessType === 8 && Boolean(prev.recoveryMeta.securityUid);
    this.inFlight.add(accountId);
    try {
      this.evidence.setRecovery(accountId, { state: 'OWNER_CONFIRMED_RECEIPT', resCode: null });
      const body: any = { accountId, pinCode: otp, businessType: secondAuth ? 8 : 7, ownerInitiated: true };
      if (secondAuth) body.securityUid = prev.recoveryMeta.securityUid;
      const { data, httpStatus, transportError } = await callSafely(this.java, '/internal/accounts/owner-recovery-sms-login', body, 30000);
      // The OTP is single-use from here on: whatever happens, it cannot be submitted again.
      const meta = { lastAcceptedAt: null as number | null };
      const common = { accountId, kind: 'SMS_LOGIN' as const, requestUri: URI_LOGIN_LBS, initiatedBy: req.actor, interactive: true };
      if (transportError || !data) {
        const st = this.evidence.setRecovery(accountId, { state: 'REQUEST_FAILED', resCode: null, meta });
        this.evidence.record({ ...common, outcome: 'NO_RESPONSE', note: 'Java/transport unavailable' });
        return { ok: false, httpStatus: 502, accountId, state: st.recoveryState, resCode: null, error: 'REQUEST_FAILED', message: 'The login did not reach BIGO. Request a new code; nothing was retried.' };
      }
      if (httpStatus !== 200) {
        const st = this.evidence.setRecovery(accountId, { state: 'REQUEST_FAILED', resCode: null, meta });
        return { ok: false, httpStatus: httpStatus ?? 502, accountId, state: st.recoveryState, resCode: null, error: String(data.reason || 'REFUSED'), message: safeText(data.message || data.reason, 'Refused locally.') };
      }
      const raw = num(data.rawLbsResCode);
      const resCode = raw !== null ? raw : num(data.resCode);
      const linkd = data.linkdSessionEstablished === true;
      if (data.success === true && raw === 200 && !data.viaCachedSession) {
        this.evidence.setRecovery(accountId, { state: 'OTP_VERIFIED', resCode: 200, meta });
        const latchCleared = data.credentialLatchCleared === true;
        this.evidence.record({ ...common, responseUri: URI_LOGIN_LBS_RES, resCode: 200, outcome: 'PROVIDER_CONFIRMED', flag: latchCleared && linkd });
        if (linkd) {
          const st = this.evidence.setRecovery(accountId, { state: 'LOGIN_COMPLETED', resCode: 200, meta: { securityUid: null, lastRequestBusinessType: null } });
          return { ok: true, httpStatus: 200, accountId, state: st.recoveryState, resCode: 200, latchCleared, providerAccepted: true,
            message: 'Login completed: BIGO LBS 200 and Linkd session established. The stored password was NOT verified by an SMS login; verify it with the password you know, or reset it in the official BIGO LIVE app.',
            nextAction: 'VERIFY_PASSWORD_OR_OFFICIAL_APP' };
        }
        const st = this.evidence.getState(accountId);
        return { ok: true, httpStatus: 200, accountId, state: st.recoveryState, resCode: 200, latchCleared: false, providerAccepted: true,
          message: 'BIGO LBS accepted the code (200) but the Linkd session was not established. The login is not complete; nothing was retried.', nextAction: 'REQUEST_NEW_CODE_LATER' };
      }
      if (resCode === 421 || data.state === 'VERIFICATION_REQUIRED') {
        const securityUid = data.securityUid ? String(data.securityUid) : null;
        const st = this.evidence.setRecovery(accountId, { state: 'SECOND_AUTH_REQUIRED', resCode: 421, meta: { ...meta, securityUid } });
        this.evidence.record({ ...common, responseUri: URI_LOGIN_LBS_RES, resCode: 421, outcome: 'PROVIDER_REJECTED' });
        return { ok: false, httpStatus: 409, accountId, state: st.recoveryState, resCode: 421, error: 'SECOND_AUTH_REQUIRED',
          message: 'BIGO requires a second authentication (421). Request a second-auth code for this account; nothing was retried.', nextAction: 'REQUEST_SECOND_AUTH_CODE' };
      }
      if (data.lbsLoginSuppressed || resCode === 466) {
        const untilMs = num(data.lbsCooldownUntilMs) || now + DEFAULT_466_COOLDOWN_MS;
        const st = this.evidence.setRecovery(accountId, { state: 'COOLDOWN', resCode: 466, cooldownUntil: this.iso(untilMs), meta: { ...meta, cooldownReason: data.lbsLoginSuppressed ? 'LBS_BREAKER_OPEN' : 'PROVIDER_466' } });
        if (!data.lbsLoginSuppressed) this.evidence.record({ ...common, responseUri: URI_LOGIN_LBS_RES, resCode: 466, outcome: 'PROVIDER_REJECTED' });
        return { ok: false, httpStatus: 429, accountId, state: st.recoveryState, resCode: 466, error: 'COOLDOWN_466', cooldownUntil: this.iso(untilMs),
          message: `BIGO cooldown (466). The code was not accepted; request a new code after ${this.iso(untilMs)}. Not retried.` };
      }
      const st = this.evidence.setRecovery(accountId, { state: resCode !== null ? 'PROVIDER_REJECTED' : 'REQUEST_FAILED', resCode, meta });
      this.evidence.record({ ...common, responseUri: resCode !== null ? URI_LOGIN_LBS_RES : null, resCode, outcome: resCode !== null ? 'PROVIDER_REJECTED' : 'NO_RESPONSE' });
      return { ok: false, httpStatus: 502, accountId, state: st.recoveryState, resCode, error: 'PROVIDER_ERROR',
        message: `BIGO rejected the login (resCode ${resCode ?? 'n/a'}). The code cannot be re-submitted; request a new code if needed. Not retried.` };
    } finally {
      this.inFlight.delete(accountId);
    }
  }

  /**
   * Owner step 3 (optional): verify the password the owner knows with ONE interactive login. The vault (Java and,
   * through onVerifiedPassword, Node) is written only after a raw LBS 200; a 401 leaves the known-good value in place.
   */
  async verifyPassword(accountId: string, req: { confirmAccountId: unknown; ownerConfirmed: unknown; password: unknown; actor: string }): Promise<RecoveryResult> {
    const g = this.guard(accountId, req.confirmAccountId, req.ownerConfirmed);
    if (g) return g;
    const password = typeof req.password === 'string' ? req.password : '';
    if (password.length < 6 || password.length > 64) return this.fail(accountId, 400, 'INVALID_PASSWORD_FORMAT', 'Enter the account password (6-64 characters).');
    const now = this.now();
    const last = this.lastPasswordVerifyAt.get(accountId) || 0;
    if (now - last < MIN_PASSWORD_VERIFY_GAP_MS) {
      return { ...this.fail(accountId, 429, 'COOLDOWN', 'Wait before another password verification for this account.'), cooldownUntil: this.iso(last + MIN_PASSWORD_VERIFY_GAP_MS) };
    }
    this.lastPasswordVerifyAt.set(accountId, now);
    this.inFlight.add(accountId);
    try {
      const fp = credentialFingerprint(password);
      const { data, httpStatus, transportError } = await callSafely(this.java, '/internal/accounts/owner-password-verify', { accountId, password, ownerInitiated: true }, 30000);
      const common = { accountId, kind: 'PASSWORD_LOGIN' as const, requestUri: URI_LOGIN_LBS, initiatedBy: req.actor, interactive: true, credentialFp: fp };
      const st0 = this.evidence.getState(accountId);
      if (transportError || !data) {
        return { ok: false, httpStatus: 502, accountId, state: st0.recoveryState, resCode: null, error: 'REQUEST_FAILED', message: 'The login did not reach BIGO. Nothing was saved or retried.' };
      }
      if (httpStatus !== 200) {
        return { ok: false, httpStatus: httpStatus ?? 502, accountId, state: st0.recoveryState, resCode: null, error: String(data.reason || 'REFUSED'), message: safeText(data.message || data.reason, 'Refused locally.') };
      }
      const raw = num(data.rawLbsResCode);
      const via = data.viaCachedSession === true;
      if (data.success === true && raw === 200 && !via && data.credentialVaultWritten === true) {
        this.evidence.record({ ...common, responseUri: URI_LOGIN_LBS_RES, resCode: 200, outcome: 'PROVIDER_CONFIRMED' });
        this.onVerifiedPassword(accountId, password);
        return { ok: true, httpStatus: 200, accountId, state: this.evidence.getState(accountId).recoveryState, resCode: 200, credentialVerified: true,
          latchCleared: data.credentialLatchCleared === true, viaCachedSession: false,
          message: 'BIGO accepted this password (raw LBS 200). It is now stored as the verified credential.' };
      }
      if (via) {
        this.evidence.record({ ...common, responseUri: URI_LOGIN_LBS_RES, resCode: raw, outcome: 'LOCAL_ONLY', viaCachedSession: true });
        return { ok: false, httpStatus: 409, accountId, state: st0.recoveryState, resCode: raw, credentialVerified: false, viaCachedSession: true, error: 'NOT_VERIFIED_CACHED_SESSION',
          message: `BIGO did not accept a fresh login (resCode ${raw ?? 'n/a'}); an existing session was reused. The password was NOT verified and NOT saved.` };
      }
      if (raw === null) {
        return { ok: false, httpStatus: data.lbsLoginSuppressed ? 429 : 502, accountId, state: st0.recoveryState, resCode: num(data.resCode), credentialVerified: false,
          error: data.lbsLoginSuppressed ? 'COOLDOWN_466' : 'NO_PROVIDER_ANSWER',
          message: data.lbsLoginSuppressed ? 'LBS cooldown (466) active; no login was sent. Nothing was saved.' : 'No answer from BIGO. Nothing was saved or retried.' };
      }
      this.evidence.record({ ...common, responseUri: URI_LOGIN_LBS_RES, resCode: raw, outcome: 'PROVIDER_REJECTED' });
      return { ok: false, httpStatus: raw === 401 ? 422 : 502, accountId, state: st0.recoveryState, resCode: raw, credentialVerified: false, error: raw === 401 ? 'CREDENTIAL_REJECTED' : 'PROVIDER_ERROR',
        message: raw === 401
          ? 'BIGO rejected this password (401). Nothing was saved; the previous credential was kept. If the password is unknown, reset it in the official BIGO LIVE app.'
          : `BIGO did not accept the login (resCode ${raw}). Nothing was saved.` };
    } finally {
      this.inFlight.delete(accountId);
    }
  }
}
