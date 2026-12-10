import fs from 'fs';
import path from 'path';
import { DataStore } from './store';
import { JavaServiceClient } from './javaServiceClient';
import { CredentialVault } from './credentialVault';
import { loadQuarantineMap, getAccountQuarantineState } from './reloginQuarantine';
import { AccountBotSafetyEngine, atomicWriteJson, sanitizeForAudit } from './AccountBotSafetyEngine';
import { SecondAuthChallengeManager } from './SecondAuthChallengeManager';
import { CredentialEvidenceService } from './CredentialEvidenceService';

// Paced per-account connection recovery engine:
// - Recovers eligible accounts from transient disconnects / restarts with bounded exponential backoff
// - Immediately halts automatic retries on 401 (invalid password), 404 (unknown/empty salt),
//   421 (2FA required), and BANNED/LOCKED (530/531/423/426/535)
// - Persists recovery state atomically to disk so restarts never cause mass login storms.
const TICK_MS = 30_000;
const MAX_PER_TICK = 3; // gentle pacing to avoid 466 bursts
const MIN_ATTEMPT_GAP_MS = 120_000;
const THROTTLE_RETRY_MS = 300_000;
const GLOBAL_466_PAUSE_MS = 300_000; // 5m global pause on 466
const MAX_TRANSIENT_FAILURES = 5;
const EXPIRY_MARGIN_MS = 6 * 3600_000;
const EXPIRY_COOLDOWN_MS = 6 * 3600_000;
const CREATED_ACCOUNTS_FILE = '/var/www/bigogreedy/created_accounts.txt';

/**
 * Release 8B: created_accounts.txt is read for UID -> phone only. Its PWD:/PIN: fields are dropped before parsing and
 * are never returned or used: relogin passwords come from the encrypted CredentialVault alone, so the owner may
 * redact those fields in place without breaking anything.
 */
export function parseCreatedAccountsPhones(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of String(text || '').split('\n')) {
    const kept = line.split('|').map((f) => f.trim()).filter((f) => !/^(PWD|PIN|PASS(WORD)?)\s*:/i.test(f)).join(' | ');
    const phone = kept.match(/\+\d{8,15}/)?.[0];
    const uid = kept.match(/UID:(\d+)/)?.[1];
    if (phone && uid) map.set(uid, phone);
  }
  return map;
}
const RECOVERY_STATE_FILE = path.resolve(process.cwd(), 'data', 'connection_recovery_state.json');

export type RecoveryState =
  | 'ELIGIBLE_TRANSIENT'
  | 'RECOVERED'
  | 'TERMINAL_401_CREDENTIAL_REVIEW'
  | 'TERMINAL_404_UNREGISTERED'
  | 'TERMINAL_421_SECOND_AUTH'
  | 'TERMINAL_BANNED_LOCKED'
  | 'PAUSED_MAX_TRANSIENT_RETRIES';

export interface Attempt {
  failures: number;
  nextAt: number;
  lastAttemptAt: number;
  lastSuccessAt: number;
  lastReason?: string;
  recoveryState?: RecoveryState;
  resCode?: number | null;
  hasCredentialFailure401?: boolean;
}

export function classifyRecoveryFailure(
  detail: string,
  resCode?: number | null,
  priorAttempt?: Partial<Attempt> | null
): {
  recoveryState: RecoveryState;
  isThrottle: boolean;
  stopRetrying: boolean;
} {
  const txt = String(detail || '');
  const code = typeof resCode === 'number' ? resCode : (() => {
    const m = txt.match(/resCode[=\s]+(\d{3})|\((\d{3})\)|\b(401|404|421|423|426|466|525|527|530|531|535|300)\b/);
    return m ? parseInt(m[1] || m[2] || m[3], 10) : null;
  })();

  if (code === 530 || code === 531 || code === 423 || code === 426 || code === 535 || /BANNED|ACCOUNT_LOCKED|QUARANTINED_BANNED/i.test(txt)) {
    return { recoveryState: 'TERMINAL_BANNED_LOCKED', isThrottle: false, stopRetrying: true };
  }
  if (code === 421 || /SECOND_AUTH_REQUIRED|Second Authentication Required|VERIFICATION_REQUIRED/i.test(txt)) {
    return { recoveryState: 'TERMINAL_421_SECOND_AUTH', isThrottle: false, stopRetrying: true };
  }
  if (code === 401 || /Invalid Credentials/i.test(txt)) {
    return { recoveryState: 'TERMINAL_401_CREDENTIAL_REVIEW', isThrottle: false, stopRetrying: true };
  }
  if (code === 404 || /empty salt|USER_NOT_FOUND/i.test(txt)) {
    return { recoveryState: 'TERMINAL_404_UNREGISTERED', isThrottle: false, stopRetrying: true };
  }
  // Sticky 401 protection: a subsequent transient 466 cooldown MUST NOT overwrite a prior 401 credential failure
  if (priorAttempt?.hasCredentialFailure401 || priorAttempt?.recoveryState === 'TERMINAL_401_CREDENTIAL_REVIEW') {
    return { recoveryState: 'TERMINAL_401_CREDENTIAL_REVIEW', isThrottle: code === 466, stopRetrying: true };
  }
  if (code === 466 || /466|Temporary Cooldown/i.test(txt)) {
    return { recoveryState: 'ELIGIBLE_TRANSIENT', isThrottle: true, stopRetrying: false };
  }
  return { recoveryState: 'ELIGIBLE_TRANSIENT', isThrottle: false, stopRetrying: false };
}

export interface ReloginOutcome {
  success: boolean;
  reason?: string;
  isThrottle?: boolean;
  resCode?: number | null;
  securityUid?: string | null;
  /** Java LBS circuit-breaker until-timestamp (epoch ms) reported with a 466, if any. */
  cooldownUntilMs?: number | null;
}

const MAX_JAVA_COOLDOWN_HONOURED_MS = 2 * 3600_000;

/** Reads Java's LBS breaker until-timestamp from a /reconnect or /relogin body (null when absent or implausible). */
export function javaCooldownUntil(body: any, now: number = Date.now()): number | null {
  const v = Number(body?.lbsCooldownUntilMs);
  if (!Number.isFinite(v) || v <= now) return null;
  return Math.min(v, now + MAX_JAVA_COOLDOWN_HONOURED_MS);
}

/** True for a Node-side transport failure calling Java (timeout, reset, broken pipe), as opposed to an HTTP answer. */
export function isJavaTransportFailure(err: any): boolean {
  if (!err) return false;
  if (typeof err.statusCode === 'number') return false; // Java answered
  const code = String(err.code || '');
  const msg = String(err.message || '');
  return /^(ETIMEDOUT|ECONNRESET|EPIPE|ECONNREFUSED|ECONNABORTED|ESOCKETTIMEDOUT|EHOSTUNREACH|ENETUNREACH)$/.test(code)
    || /Timeout after|timed out|socket hang up|ECONNRESET|EPIPE|broken pipe|ECONNREFUSED/i.test(msg);
}

/** Java's local refusal marker for a credential-latched account (release 5). */
export const CREDENTIAL_REJECTED_LATCHED = 'CREDENTIAL_REJECTED_LATCHED';

/**
 * Release 5: true when a Java /reconnect (or /relogin) body says BIGO rejected this account's credentials: a provider
 * LBS 401 ("Invalid Credentials") or Java's credential-rejection latch (CREDENTIAL_REJECTED_LATCHED, resCode 401,
 * no packet sent). Either way the password is known bad and only the owner can fix it.
 */
export function isCredentialRejection(body: any): boolean {
  if (!body || typeof body !== 'object') return false;
  if (body.resCode === 401 || body.credentialRejectedLatched === true) return true;
  const marker = `${body.failureMarker || ''} ${body.reason || ''} ${body.limitationReason || ''}`;
  return /CREDENTIAL_REJECTED/.test(marker);
}

/**
 * Early outcome for a Java /reconnect body that must NOT fall through to /relogin: a 466 (BIGO's own or the
 * Java LBS breaker's local suppression), a credential rejection (401 / latched; release 5: always, also from an
 * HTTP 502 body) or a terminal code. Returns null when /relogin may still be considered.
 */
export function classifyReconnectResponse(recRes: any, opts?: { throttleOnly?: boolean }): ReloginOutcome | null {
  if (!recRes || typeof recRes !== 'object') return null;
  const recCode = typeof recRes.resCode === 'number' ? recRes.resCode : null;
  const recDetail = `${recRes.reason || recRes.state || ''} ${recRes.message || ''} ${recRes.failureMarker || ''}`.trim();
  // Release 5: checked before the 466 branch: a latched refusal is resCode 401 and must never look like a throttle.
  if (isCredentialRejection(recRes)) {
    return { success: false, reason: `CREDENTIAL_REJECTED: ${recDetail}`.slice(0, 220), isThrottle: false, resCode: 401 };
  }
  if (recCode === 466 || recRes.lbsLoginSuppressed === true || /\b466\b|LBS_LOGIN_SUPPRESSED_LOCAL_COOLDOWN/.test(recDetail)) {
    return { success: false, reason: recDetail.slice(0, 220), isThrottle: true, resCode: 466, cooldownUntilMs: javaCooldownUntil(recRes) };
  }
  // Terminal-code handling stays exactly as before (2xx bodies only), so recovery classification is unchanged.
  if (opts?.throttleOnly) return null;
  if (recCode === 421 || recCode === 401 || recCode === 530 || recCode === 531 || /ACCOUNT_BLACKLISTED|BANNED|421/i.test(recDetail)) {
    return { success: false, reason: recDetail.slice(0, 220), isThrottle: false, resCode: recCode };
  }
  return null;
}

export class AutoReloginService {
  private static instance: AutoReloginService;
  private running = false;
  private globalPausedUntil = 0;
  private stateFile: string;
  private attempts = new Map<string, Attempt>();
  private stats = {
    lastTickAt: null as string | null,
    pending: 0,
    reloggedTotal: 0,
    failedTotal: 0,
    throttledTotal: 0,
    terminalHaltedCount: 0,
  };

  constructor(opts?: { stateFile?: string }) {
    this.stateFile = opts?.stateFile || RECOVERY_STATE_FILE;
    this.loadState();
  }

  static getInstance(): AutoReloginService {
    if (!this.instance) this.instance = new AutoReloginService();
    return this.instance;
  }

  private loadState(): void {
    try {
      if (!fs.existsSync(this.stateFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (raw?.attempts && typeof raw.attempts === 'object') {
        for (const [k, v] of Object.entries(raw.attempts)) {
          if (v && typeof v === 'object') this.attempts.set(k, v as Attempt);
        }
      }
      if (typeof raw?.globalPausedUntil === 'number' && raw.globalPausedUntil > Date.now()) {
        this.globalPausedUntil = raw.globalPausedUntil;
      }
      this.recomputeTerminalCount();
    } catch {
      // Fail safe on unreadable state file
    }
  }

  private saveState(): void {
    try {
      const obj: Record<string, Attempt> = {};
      for (const [k, v] of this.attempts.entries()) obj[k] = v;
      atomicWriteJson(this.stateFile, {
        version: 1,
        updatedAt: new Date().toISOString(),
        globalPausedUntil: this.globalPausedUntil,
        attempts: obj,
      });
    } catch {
      // Non-fatal
    }
  }

  private recomputeTerminalCount(): void {
    let cnt = 0;
    for (const a of this.attempts.values()) {
      if (a.recoveryState && a.recoveryState.startsWith('TERMINAL_')) cnt++;
    }
    this.stats.terminalHaltedCount = cnt;
  }

  public getAccountRecoveryAttempt(accountId: string): Attempt | null {
    return this.attempts.get(accountId) || null;
  }

  public clearTerminalHold(accountId: string): void {
    this.attempts.delete(accountId);
    this.recomputeTerminalCount();
    this.saveState();
  }

  getStatus() {
    this.recomputeTerminalCount();
    const failing = Array.from(this.attempts.entries())
      .filter(([, a]) => a.failures > 0 || (a.recoveryState && a.recoveryState.startsWith('TERMINAL_')))
      .map(([id, a]) => ({
        id,
        failures: a.failures,
        recoveryState: a.recoveryState || 'ELIGIBLE_TRANSIENT',
        reason: a.lastReason || null,
        nextAt: a.nextAt > 0 && a.nextAt < Number.MAX_SAFE_INTEGER ? new Date(a.nextAt).toISOString() : null,
      }));
    return {
      ...this.stats,
      globalPausedUntil: this.globalPausedUntil > Date.now() ? new Date(this.globalPausedUntil).toISOString() : null,
      failing,
    };
  }

  start() {
    this.saveState();
    setTimeout(() => this.tick().catch(() => {}), 20_000);
    setInterval(() => this.tick().catch(() => {}), TICK_MS);
    console.log(`[AutoRelogin] Durable per-account recovery engine enabled (max ${MAX_PER_TICK}/tick, terminal-stop on 401/404/421/BANNED)`);
  }

  private loadCreatedPhonesByUid(): Map<string, string> {
    try {
      return parseCreatedAccountsPhones(fs.readFileSync(CREATED_ACCOUNTS_FILE, 'utf8'));
    } catch { /* file optional */ }
    return new Map<string, string>();
  }

  private isTerminalHalted(accountId: string): boolean {
    const at = this.attempts.get(accountId);
    if (!at) return false;
    if (at.recoveryState && (at.recoveryState.startsWith('TERMINAL_') || at.recoveryState === 'PAUSED_MAX_TRANSIENT_RETRIES')) {
      return true;
    }
    return false;
  }

  private needsRelogin(a: any, j: any | undefined, now: number): boolean {
    if (this.isTerminalHalted(a.id)) return false;
    if (a.accountFrozen || a.frozenByProvider || a.providerFrozen) return false;
    if (SecondAuthChallengeManager.getInstance().getChallenge(a.id, now)?.challengeStatus === 'PENDING') return false;
    // Release 7 (P11): never re-send a password BIGO rejected (401 latch / CREDENTIAL_REJECTED), one that needs owner
    // verification, or one whose change outcome is unknown (PROVIDER_CHANGE_REQUESTED). Owner-interactive only.
    try {
      if (CredentialEvidenceService.getInstance().blocksAutomatedRelogin(a.id)) return false;
    } catch {
      return false; // evidence state unreadable: fail closed for this account
    }
    const rc = j?.latestAttemptResCode ?? a.latestAttemptResCode;
    if (rc === 401 || rc === 404 || rc === 421 || rc === 530 || rc === 531 || rc === 423 || rc === 426 || rc === 535) {
      return false;
    }
    if (!j) return true;
    if (rc !== null && rc !== undefined && ![200, 0, -1].includes(Number(rc))) return true;
    if (!j.linkdAuthenticated) return true;
    const expRaw = j?.sessionExpiresAt ?? a.sessionExpiresAt;
    const exp = expRaw ? new Date(expRaw).getTime() : 0;
    const last = this.attempts.get(a.id)?.lastSuccessAt || 0;
    return exp > 0 && exp - now < EXPIRY_MARGIN_MS && now - last > EXPIRY_COOLDOWN_MS;
  }

  async tick(): Promise<void> {
    if (this.running) return;
    if (Date.now() < this.globalPausedUntil) return;
    this.running = true;
    try {
      const store = DataStore.getInstance() as any;
      const javaClient = JavaServiceClient.getInstance();
      const javaRes = await javaClient.getAccounts().catch(() => null);
      if (!javaRes || !Array.isArray(javaRes.accounts)) return;
      const javaMap = new Map<string, any>();
      for (const j of javaRes.accounts) {
        const id = String(j.accountId || j.localAccountId || j.id || '').trim();
        if (id) javaMap.set(id, j);
      }

      const now = Date.now();
      const quarantineMap = loadQuarantineMap();
      const candidates = (Array.from(store.accounts.values()) as any[]).filter((a) => {
        if (!String(a.id).startsWith('local_acc_')) return false;
        const q = getAccountQuarantineState(a, quarantineMap);
        // Never retry confirmed BANNED or KICKED quarantined accounts automatically
        if (q === 'BANNED' || q === 'KICKED') return false;
        return this.needsRelogin(a, javaMap.get(a.id), now);
      });
      this.stats.pending = candidates.length;
      this.stats.lastTickAt = new Date(now).toISOString();
      const due = candidates
        .filter((a) => {
          const at = this.attempts.get(a.id);
          return !at || (at.nextAt <= now && now - at.lastAttemptAt >= MIN_ATTEMPT_GAP_MS);
        })
        .sort((x, y) => {
          const fx = this.attempts.get(x.id)?.failures || 0;
          const fy = this.attempts.get(y.id)?.failures || 0;
          if (fx !== fy) return fx - fy;
          return Number(Boolean(javaMap.get(x.id)?.linkdAuthenticated)) - Number(Boolean(javaMap.get(y.id)?.linkdAuthenticated));
        })
        .slice(0, MAX_PER_TICK);
      if (!due.length) return;

      const createdPhones = this.loadCreatedPhonesByUid();
      const safety = AccountBotSafetyEngine.getInstance();
      let ok = 0, failed = 0, throttled = 0;

      for (const a of due) {
        const uid = String(a.serverVerifiedBigoId || a.bigoId || '');
        const outcome = await safety.withAccountLock(a.id, 'AUTO_RELOGIN', () =>
          this.relogin(javaClient, a, createdPhones.get(uid))
        );
        const prev = this.attempts.get(a.id) || { failures: 0, nextAt: 0, lastAttemptAt: 0, lastSuccessAt: 0 };
        const t = Date.now();

        if (outcome.success) {
          this.attempts.set(a.id, {
            failures: 0,
            nextAt: 0,
            lastAttemptAt: t,
            lastSuccessAt: t,
            recoveryState: 'RECOVERED',
            resCode: 200,
          });
          ok++;
        } else {
          const classified = classifyRecoveryFailure(outcome.reason || '', outcome.resCode, prev);
          if (classified.stopRetrying) {
            this.attempts.set(a.id, {
              ...prev,
              failures: prev.failures + 1,
              lastAttemptAt: t,
              nextAt: Number.MAX_SAFE_INTEGER,
              lastReason: String(sanitizeForAudit(outcome.reason || classified.recoveryState)),
              recoveryState: classified.recoveryState,
              resCode: outcome.resCode ?? null,
              hasCredentialFailure401: Boolean(prev.hasCredentialFailure401 || classified.recoveryState === 'TERMINAL_401_CREDENTIAL_REVIEW'),
            });
            if (classified.recoveryState === 'TERMINAL_421_SECOND_AUTH') {
              SecondAuthChallengeManager.getInstance().recordChallenge({
                accountId: a.id,
                bigoUid: outcome.securityUid || uid || null,
                supportedMethods: ['AUTH_TYPE_10_SMS', 'AUTH_TYPE_11_SECURITY_PASSWORD'],
                lastProviderError: outcome.reason || 'Second Authentication Required (421)',
                providerResCode: 421,
              });
            }
            failed++;
            console.warn(`[AutoRelogin] Halted automatic retries for ${a.id} (${classified.recoveryState}): ${outcome.reason}`);
          } else if (classified.isThrottle || outcome.isThrottle) {
            const throttleFailures = prev.failures + 1;
            const throttleBackoffMs = Math.min(THROTTLE_RETRY_MS * (2 ** (throttleFailures - 1)), 24 * 3600_000);
            this.attempts.set(a.id, {
              ...prev,
              failures: throttleFailures,
              lastAttemptAt: t,
              nextAt: t + throttleBackoffMs,
              lastReason: String(sanitizeForAudit(outcome.reason || '466 cooldown')),
              recoveryState: throttleFailures >= MAX_TRANSIENT_FAILURES ? 'PAUSED_MAX_TRANSIENT_RETRIES' : 'ELIGIBLE_TRANSIENT',
              resCode: 466,
            });
            throttled++;
            // Keep the 5m global pause, and extend it to Java's LBS breaker window when Java reports one.
            this.globalPausedUntil = Math.max(t + GLOBAL_466_PAUSE_MS, javaCooldownUntil({ lbsCooldownUntilMs: outcome.cooldownUntilMs }, t) || 0);
            this.recomputeTerminalCount();
            this.saveState();
            console.warn(`[AutoRelogin] Hit BIGO 466 cooldown on ${a.id} (#${throttleFailures}); global pause until ${new Date(this.globalPausedUntil).toISOString()}.`);
            break;
          } else {
            const failures = prev.failures + 1;
            const backoff = Math.min(5 * 60_000 * 2 ** (failures - 1), 6 * 3600_000);
            this.attempts.set(a.id, {
              ...prev,
              failures,
              lastAttemptAt: t,
              nextAt: failures >= MAX_TRANSIENT_FAILURES ? Number.MAX_SAFE_INTEGER : (t + backoff),
              lastReason: String(sanitizeForAudit(outcome.reason || 'Transient failure')),
              recoveryState: failures >= MAX_TRANSIENT_FAILURES ? 'PAUSED_MAX_TRANSIENT_RETRIES' : 'ELIGIBLE_TRANSIENT',
              resCode: outcome.resCode ?? null,
            });
            failed++;
          }
        }
        this.recomputeTerminalCount();
        this.saveState();
        await new Promise((r) => setTimeout(r, 3000));
      }

      if (ok > 0) await store.syncAccountsWithJava().catch(() => {});
      this.stats.reloggedTotal += ok;
      this.stats.failedTotal += failed;
      this.stats.throttledTotal += throttled;
      console.log(`[AutoRelogin] ${ok} re-logged, ${failed} failed, ${throttled} throttled (466), ${Math.max(0, candidates.length - ok)} still pending`);
    } finally {
      this.running = false;
    }
  }

  private async relogin(
    javaClient: JavaServiceClient,
    a: any,
    createdPhone?: string
  ): Promise<ReloginOutcome> {
    try {
      const q = getAccountQuarantineState(a);
      if (q === 'BANNED' || q === 'KICKED') {
        return { success: false, reason: `QUARANTINED_${q}` };
      }
      // Step 1: Java /reconnect. NOTE: this is NOT LBS-free. Java first tries a Linkd-only recovery with the
      // persisted LBS session token, but when that fails it runs reconnectAccount() -> authenticateMobile(), i.e. a
      // full password PCS_LoginLbs. Java's LBS circuit breaker refuses that login during a BIGO 466 cooldown and
      // answers resCode 466 with lbsLoginSuppressed=true and lbsCooldownUntilMs=<until>.
      try {
        const recRes: any = await javaClient.callJava('/internal/accounts/reconnect', { method: 'POST', body: { accountId: a.id } });
        const recOk = Boolean(
          recRes?.success &&
          (recRes?.providerOutcome === 'PROVIDER_CONFIRMED' || recRes?.account?.linkdAuthenticated || recRes?.linkdAuthenticated)
        );
        if (recOk) {
          return { success: true, resCode: 200 };
        }
        const early = classifyReconnectResponse(recRes);
        if (early) return early;
      } catch (recErr: any) {
        const msg = String(recErr?.message || '');
        // Release 5: a 401 / CREDENTIAL_REJECTED(_LATCHED) from /reconnect (Java answers HTTP 502 with its result in
        // the body) is terminal for this account: never fall through to /relogin, which used to send the same
        // rejected vault password twice more (VAULT, then SUPPLIED): 3 LBS 401s per attempt.
        if (isCredentialRejection(recErr?.data) || msg.includes(CREDENTIAL_REJECTED_LATCHED)) {
          const d = recErr?.data || {};
          return {
            success: false,
            reason: `CREDENTIAL_REJECTED: ${d.failureMarker || d.reason || ''} ${d.message || msg}`.trim().slice(0, 220),
            isThrottle: false,
            resCode: 401,
          };
        }
        if (/403|ACCOUNT_BLACKLISTED|BANNED/i.test(msg)) {
          return { success: false, reason: msg.slice(0, 220), isThrottle: false, resCode: 403 };
        }
        // A failed reconnect comes back as HTTP 502 with Java's result in the body: honour a 466 / terminal code
        // from it exactly as for a 2xx body, instead of falling through to a second LBS login via /relogin.
        if (recErr?.data && typeof recErr.data === 'object') {
          const early = classifyReconnectResponse(recErr.data, { throttleOnly: true });
          if (early) return early;
        }
        // Timeout / transport failure (Node gave up, socket reset, broken pipe): Java may still be running the LBS
        // login it started. Never fire /relogin in the same tick; defer with the normal per-account backoff.
        if (isJavaTransportFailure(recErr)) {
          return {
            success: false,
            reason: `RECONNECT_DEFERRED_TRANSPORT: ${msg}`.slice(0, 220),
            isThrottle: false,
            resCode: null,
          };
        }
        // Otherwise (a definitive non-466 failure from Java) the paced /relogin fallback below may run.
      }

      // Step 2: Respect BIGO's 60-second LBS cooldown before any full password /relogin fallback
      const nowMs = Date.now();
      const lastLbsMs = (this as any)._lastLbsReloginAt || 0;
      if (nowMs - lastLbsMs < 65_000) {
        return {
          success: false,
          reason: 'LOCAL_LBS_PACING_WAIT: Skipping full LBS password relogin within 65s window to prevent 466 cooldown.',
          isThrottle: false,
          resCode: null,
        };
      }
      (this as any)._lastLbsReloginAt = nowMs;

      const password = CredentialVault.getInstance().getPassword(a.id) || undefined;
      const j: any = await javaClient.reloginAccount({
        accountId: a.id,
        phoneNumber: createdPhone,
        password,
      });
      const success = Boolean(j?.success && (j.account?.linkdAuthenticated ?? j.linkdAuthenticated));
      if (success) return { success: true, resCode: 200 };
      const resCode = typeof j?.resCode === 'number' ? j.resCode : (typeof j?.account?.latestAttemptResCode === 'number' ? j.account.latestAttemptResCode : null);
      const detail = `${j?.reason || j?.state || 'UNKNOWN'} ${j?.message || j?.limitationReason || ''}`.trim();
      const isThrottle = resCode === 466 || /\b466\b/.test(detail);
      if (!isThrottle) console.warn(`[AutoRelogin] ${a.id} failed: ${detail.slice(0, 180)}`);
      return {
        success: false,
        reason: detail.slice(0, 220),
        isThrottle,
        resCode,
        securityUid: j?.securityUid ? String(j.securityUid) : null,
        cooldownUntilMs: isThrottle ? javaCooldownUntil(j) : null,
      };
    } catch (e: any) {
      console.warn(`[AutoRelogin] ${a.id} error: ${e.message}`);
      return { success: false, reason: 'ERROR ' + e.message, isThrottle: /Timeout/i.test(e.message), resCode: null };
    }
  }
}
