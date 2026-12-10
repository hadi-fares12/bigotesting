/**
 * Release 7 - truthful credential states, owner-initiated recovery, security dashboard (offline).
 *
 * Covers: local-only save never PROVIDER_CHANGE_CONFIRMED; 401 never success; vault not written before provider
 * confirmation; recovery state machine (accept, provider rejection, 466, 522, 526, wrong OTP, no retry); latch mirror
 * cleared only by an interactive raw 200; no bulk path; no false ENABLED for 2FA / Wallet PIN; RESTORED_UNVERIFIED
 * never connected; migration additive only; no secrets in the evidence store; balances / blacklist untouched.
 *
 * Run (offline): NODE_ENV=test with the netguard preload, in a fresh temp cwd (see release runner).
 */
import { describe, it as nodeIt, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Admin session fixture (dummy, test only) - must be set before admin-auth is loaded.
process.env.ADMIN_JWT_SECRET = 'r7-dummy-admin-jwt-secret';
process.env.ADMIN_CREDS_JSON = JSON.stringify({ 'admin@example.invalid': ['dummy-not-used'] });
process.env.CREDENTIAL_TRUTH_FILE = path.join(process.cwd(), 'data', 'credential_truth_store.json');
delete process.env.DB_HOST;
delete process.env.DB_USER;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const {
  CredentialEvidenceService,
  CREDENTIAL_TRUTH_SCHEMA_SQL,
  buildTruthRow,
  classifySessionEvidence,
  classifyLocalWalletCode,
  defaultStateRow,
  passwordStateOf,
} = require('../services/CredentialEvidenceService');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { OwnerRecoveryService } = require('../services/OwnerRecoveryService');


// node:test only sets process.exitCode once the event loop drains, which background singletons prevent; count failures
// here so the forced exit below reports them.
let failures = 0;
function it(name: string, fn: () => any) {
  return nodeIt(name, async () => {
    try { await fn(); } catch (e: any) { failures++; console.error(`FAIL ${name}: ${e && e.message}`); throw e; }
  });
}

const FIXTURE_PASSWORD = 'R7-fixture-Pass-91';
const FIXTURE_OTP = '482915';
const FIXTURE_PHONE = '99755517003';

function tmpFile(name: string): string {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r7-')), name);
}

function newEvidence(nowRef: { t: number }) {
  return new CredentialEvidenceService({ file: tmpFile('truth.json'), now: () => nowRef.t, pool: null });
}

type JavaCall = { path: string; body: any };
function fakeJava(responder: (p: string, body: any) => any) {
  const calls: JavaCall[] = [];
  return {
    calls,
    async callJava(p: string, opts: { body?: any }) {
      calls.push({ path: p, body: opts?.body });
      const r = responder(p, opts?.body);
      if (r instanceof Error) throw r;
      if (r && r.__status) {
        const err: any = new Error('java error');
        err.statusCode = r.__status;
        err.data = r.body;
        throw err;
      }
      return r;
    },
  };
}

const CONFIRM = (id: string) => ({ confirmAccountId: id, ownerConfirmed: true, actor: 'admin@example.invalid' });

describe('Release 7: evidence state transitions (pure)', () => {
  it('a local-only save is LOCAL_PASSWORD_SAVED, never PROVIDER_CHANGE_CONFIRMED', () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const ev = newEvidence(now);
    const r1 = ev.record({ accountId: 'acc_a', kind: 'LOCAL_WRITE', outcome: 'PROVIDER_CONFIRMED' as any, initiatedBy: 't' });
    assert.strictEqual(r1.evidence.outcome, 'LOCAL_ONLY', 'local kinds are always local');
    assert.strictEqual(passwordStateOf(r1.state), 'LOCAL_PASSWORD_SAVED');

    // a claimed confirmation without the full 52253 / 200 / parsed proof is downgraded
    const r2 = ev.record({ accountId: 'acc_a', kind: 'PASSWORD_CHANGE', outcome: 'PROVIDER_CONFIRMED', requestUri: 51997, responseUri: 52253, resCode: 200, parsedComplete: false, initiatedBy: 't' });
    assert.notStrictEqual(r2.state.passwordChangeState, 'PROVIDER_CHANGE_CONFIRMED');
    const r3 = ev.record({ accountId: 'acc_a', kind: 'PASSWORD_CHANGE', outcome: 'PROVIDER_CONFIRMED', requestUri: 51997, responseUri: null, resCode: 200, parsedComplete: true, initiatedBy: 't' });
    assert.strictEqual(r3.evidence.outcome, 'NO_RESPONSE');
    assert.strictEqual(r3.state.passwordChangeState, 'PROVIDER_CHANGE_REQUESTED');
    assert.strictEqual(ev.blocksAutomatedRelogin('acc_a'), true, 'unknown change outcome blocks automated relogin');

    const r4 = ev.record({ accountId: 'acc_a', kind: 'PASSWORD_CHANGE', outcome: 'PROVIDER_CONFIRMED', requestUri: 51997, responseUri: 52253, resCode: 200, parsedComplete: true, initiatedBy: 't' });
    assert.strictEqual(r4.state.passwordChangeState, 'PROVIDER_CHANGE_CONFIRMED');
    // a later local write never downgrades / fakes anything
    const r5 = ev.record({ accountId: 'acc_a', kind: 'LOCAL_WRITE', outcome: 'LOCAL_ONLY', initiatedBy: 't' });
    assert.strictEqual(r5.state.passwordChangeState, 'PROVIDER_CHANGE_CONFIRMED');
  });

  it('a 401 is never success; a cached-session success is never a verification', () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const ev = newEvidence(now);
    const a = ev.record({ accountId: 'acc_b', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 401, initiatedBy: 't' });
    assert.strictEqual(a.evidence.outcome, 'PROVIDER_REJECTED');
    assert.strictEqual(a.state.localCredentialState, 'CREDENTIAL_REJECTED');
    assert.strictEqual(a.state.latch401, true);
    assert.strictEqual(ev.blocksAutomatedRelogin('acc_b'), true);

    const b = ev.record({ accountId: 'acc_b', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 200, viaCachedSession: true, interactive: true, initiatedBy: 't' });
    assert.strictEqual(b.evidence.outcome, 'LOCAL_ONLY');
    assert.strictEqual(b.state.latch401, true, 'cached-session success never clears the latch');
    assert.strictEqual(b.state.lastVerifiedAt, null);
  });

  it('latch mirror: only an interactive raw 200 clears it (automated 200 and SMS without Java clear do not)', () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const ev = newEvidence(now);
    ev.record({ accountId: 'acc_c', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_REJECTED', resCode: 401, initiatedBy: 't' });
    const sms = ev.record({ accountId: 'acc_c', kind: 'SMS_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 200, interactive: true, flag: false, initiatedBy: 't' });
    assert.strictEqual(sms.state.latch401, true, 'SMS login without Java latch clear keeps it');
    const smsOk = ev.record({ accountId: 'acc_c', kind: 'SMS_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 200, interactive: true, flag: true, initiatedBy: 't' });
    assert.strictEqual(smsOk.state.latch401, false);
    assert.strictEqual(smsOk.state.verificationRequired, true, 'the stored password is still not verified by an SMS login');
    assert.strictEqual(ev.blocksAutomatedRelogin('acc_c'), true);
    ev.record({ accountId: 'acc_c2', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_REJECTED', resCode: 401, initiatedBy: 't' });
    const auto = ev.record({ accountId: 'acc_c2', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 200, interactive: false, initiatedBy: 't' });
    assert.strictEqual(auto.state.latch401, true, 'an automated 200 never clears the latch');
    const zero = ev.record({ accountId: 'acc_c2', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 0, interactive: true, initiatedBy: 't' });
    assert.strictEqual(zero.state.latch401, true, 'resCode 0 is not a raw 200');
    const ok = ev.record({ accountId: 'acc_c', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 200, interactive: true, initiatedBy: 't' });
    assert.strictEqual(ok.state.latch401, false);
    assert.strictEqual(ok.state.localCredentialState, 'CREDENTIAL_VERIFIED');
    assert.strictEqual(ev.blocksAutomatedRelogin('acc_c'), false);
  });

  it('no passwords, OTPs, PINs or phone numbers reach the evidence store', () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const file = tmpFile('truth.json');
    const ev = new CredentialEvidenceService({ file, now: () => now.t, pool: null });
    ev.record({ accountId: 'acc_d', kind: 'SMS_REQUEST', outcome: 'NO_RESPONSE', initiatedBy: 't',
      note: `password=${FIXTURE_PASSWORD} otp ${FIXTURE_OTP} phone +${FIXTURE_PHONE} pin 123456` });
    ev.record({ accountId: 'acc_d', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_CONFIRMED', resCode: 200, interactive: true,
      credentialFp: FIXTURE_PASSWORD as any, initiatedBy: 't' });
    const raw = fs.readFileSync(file, 'utf8');
    for (const secret of [FIXTURE_PASSWORD, FIXTURE_OTP, FIXTURE_PHONE, '123456']) {
      assert.ok(!raw.includes(secret), 'secret leaked into the evidence store');
    }
  });

  it('dashboard: RESTORED_UNVERIFIED is never connected; no false ENABLED for 2FA / Wallet PIN', () => {
    const restored = { id: 'acc_e', connectionStatus: 'RESTORED_UNVERIFIED', authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED',
      linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART', linkdAuthenticated: true, isSessionValid: true, isAuthorized: true };
    const s = classifySessionEvidence(restored);
    assert.strictEqual(s.state, 'RESTORED_UNVERIFIED');
    assert.strictEqual(s.connected, false);
    const md5Code = (() => {
      const h = crypto.createHash('md5').update('acc_e_bigo_pay_pwd_v2').digest('hex');
      return String((parseInt(h.substring(0, 8), 16) % 900000) + 100000);
    })();
    const row = buildTruthRow({
      account: { ...restored, phoneNumberMasked: '+997****03', userSuppliedPhone: `+${FIXTURE_PHONE}` },
      state: defaultStateRow('acc_e', new Date().toISOString()),
      hasLocalPassword: true,
      localWalletCodeOrigin: classifyLocalWalletCode('acc_e', md5Code, null),
      blacklisted: false,
      javaLatch: { latched: true, since: '2026-12-08T00:00:00Z', resCode: 401 },
      latchFailClosedAll: false,
      securityRecord: null,
    });
    assert.strictEqual(row.session.connected, false);
    assert.notStrictEqual(row.twoFactor.state, 'PROVIDER_CONFIRMED');
    assert.notStrictEqual(row.walletPin.state, 'PROVIDER_CONFIRMED');
    assert.strictEqual(row.twoFactor.providerEvidence, false);
    assert.ok(row.ownerActionRequired.includes('CREDENTIAL_LATCH_401_OWNER_INTERACTIVE_LOGIN'));
    assert.strictEqual(row.password.state, 'VERIFICATION_REQUIRED');
    const text = JSON.stringify(row);
    assert.ok(!text.includes(FIXTURE_PHONE), 'unmasked phone in dashboard row');
    assert.ok(!/ENABLED/.test(text), 'no ENABLED label without provider evidence');
  });

  it('migration SQL is additive only (CREATE TABLE IF NOT EXISTS, two new tables)', () => {
    assert.strictEqual(CREDENTIAL_TRUTH_SCHEMA_SQL.length, 2);
    const names: string[] = [];
    for (const stmt of CREDENTIAL_TRUTH_SCHEMA_SQL) {
      const s = String(stmt).trim();
      assert.match(s, /^CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?/i);
      names.push(s.match(/^CREATE TABLE IF NOT EXISTS\s+`?(\w+)`?/i)![1]);
      assert.doesNotMatch(s, /\b(ALTER|DROP|TRUNCATE|DELETE|INSERT|RENAME|REPLACE)\b/i);
      // the only UPDATE allowed is the column default "ON UPDATE CURRENT_TIMESTAMP"
      assert.doesNotMatch(s.replace(/ON UPDATE CURRENT_TIMESTAMP(\(\d\))?/gi, ''), /\bUPDATE\b/i);
      assert.doesNotMatch(s, /\b(password|otp|pin_code|wallet_code)\b\s+(VARCHAR|TEXT|CHAR|BLOB)/i, 'no secret columns');
    }
    assert.deepStrictEqual(names.sort(), ['credential_evidence', 'credential_state']);
  });
});

describe('Release 7: owner recovery state machine (fake Java, no network)', () => {
  it('requires exactly one confirmed account; blocked accounts never reach Java', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const java = fakeJava(() => ({ success: true }));
    const svc = new OwnerRecoveryService({ evidence: newEvidence(now), java, now: () => now.t,
      isBlocked: (id: string) => (id === 'acc_banned' ? 'banned' : null) });
    let r = await svc.requestOtp('acc_f', { confirmAccountId: 'acc_g', ownerConfirmed: true, actor: 'x' });
    assert.strictEqual(r.httpStatus, 400);
    r = await svc.requestOtp('acc_f', { confirmAccountId: 'acc_f', ownerConfirmed: false, actor: 'x' });
    assert.strictEqual(r.httpStatus, 400);
    r = await svc.requestOtp('acc_banned', CONFIRM('acc_banned'));
    assert.strictEqual(r.httpStatus, 403);
    assert.strictEqual(java.calls.length, 0);
  });

  it('accepted -> wrong OTP (provider rejection) -> code is single-use, no retry', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const ev = newEvidence(now);
    const java = fakeJava((p) => p.endsWith('owner-recovery-request-otp')
      ? { success: true, providerRequestAccepted: true, providerResponded: true, resCode: 200, maskedPhone: '+997 55****03' }
      : { success: false, rawLbsResCode: 453, resCode: 453, linkdSessionEstablished: false });
    const svc = new OwnerRecoveryService({ evidence: ev, java, now: () => now.t });
    const a = await svc.requestOtp('acc_h', CONFIRM('acc_h'));
    assert.strictEqual(a.state, 'PROVIDER_ACCEPTED');
    assert.strictEqual(a.smsDeliveryConfirmed, false);

    const again = await svc.requestOtp('acc_h', CONFIRM('acc_h'));
    assert.strictEqual(again.httpStatus, 429, 'min gap between requests');
    assert.strictEqual(java.calls.length, 1);

    const noAttest = await svc.submitOtp('acc_h', { ...CONFIRM('acc_h'), ownerAttestsReceipt: false, otp: FIXTURE_OTP });
    assert.strictEqual(noAttest.httpStatus, 400);
    const wrong = await svc.submitOtp('acc_h', { ...CONFIRM('acc_h'), ownerAttestsReceipt: true, otp: FIXTURE_OTP });
    assert.strictEqual(wrong.state, 'PROVIDER_REJECTED');
    assert.strictEqual(wrong.resCode, 453);
    assert.strictEqual(java.calls.length, 2);
    const resubmit = await svc.submitOtp('acc_h', { ...CONFIRM('acc_h'), ownerAttestsReceipt: true, otp: FIXTURE_OTP });
    assert.strictEqual(resubmit.httpStatus, 409);
    assert.strictEqual(java.calls.length, 2, 'no retry with the same code');
    assert.ok(!JSON.stringify(ev.getState('acc_h')).includes(FIXTURE_OTP));
  });

  it('provider 466 -> COOLDOWN with time, then refused locally; breaker-suppressed also COOLDOWN', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const java = fakeJava(() => ({ success: false, providerResponded: true, resCode: 466, lbsCooldownUntilMs: now.t + 30 * 60_000 }));
    const svc = new OwnerRecoveryService({ evidence: newEvidence(now), java, now: () => now.t });
    const r = await svc.requestOtp('acc_i', CONFIRM('acc_i'));
    assert.strictEqual(r.state, 'COOLDOWN');
    assert.strictEqual(r.resCode, 466);
    assert.ok(r.cooldownUntil);
    now.t += 2 * 60_000;
    const again = await svc.requestOtp('acc_i', CONFIRM('acc_i'));
    assert.strictEqual(again.httpStatus, 429);
    assert.strictEqual(java.calls.length, 1, 'no request during the 466 cooldown');

    const java2 = fakeJava(() => ({ success: false, resCode: 466, lbsLoginSuppressed: true, noNetworkCall: true, lbsCooldownUntilMs: now.t + 60_000 }));
    const svc2 = new OwnerRecoveryService({ evidence: newEvidence(now), java: java2, now: () => now.t });
    const s = await svc2.requestOtp('acc_j', CONFIRM('acc_j'));
    assert.strictEqual(s.state, 'COOLDOWN');
    assert.match(s.message, /breaker/);
  });

  it('522 keeps an earlier accepted code usable; 526 is OFFICIAL_APP_REQUIRED; other codes are PROVIDER_REJECTED', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    let code = 200;
    const java = fakeJava((p) => p.endsWith('owner-recovery-request-otp')
      ? { success: code === 200, providerRequestAccepted: code === 200, providerResponded: true, resCode: code }
      : { success: true, rawLbsResCode: 200, resCode: 200, linkdSessionEstablished: true, credentialLatchCleared: true });
    const ev = newEvidence(now);
    const svc = new OwnerRecoveryService({ evidence: ev, java, now: () => now.t });
    await svc.requestOtp('acc_k', CONFIRM('acc_k'));
    now.t += 61_000;
    code = 522;
    const c = await svc.requestOtp('acc_k', CONFIRM('acc_k'));
    assert.strictEqual(c.state, 'COOLDOWN');
    assert.strictEqual(svc.getState('acc_k').canSubmitOtp, true, 'earlier accepted code still usable after 522');

    const done = await svc.submitOtp('acc_k', { ...CONFIRM('acc_k'), ownerAttestsReceipt: true, otp: FIXTURE_OTP });
    assert.strictEqual(done.state, 'LOGIN_COMPLETED');
    assert.strictEqual(done.latchCleared, true);

    code = 526;
    now.t += 10 * 60_000;
    const h = await svc.requestOtp('acc_l', CONFIRM('acc_l'));
    assert.strictEqual(h.state, 'OFFICIAL_APP_REQUIRED');
    code = 409;
    const e = await svc.requestOtp('acc_m', CONFIRM('acc_m'));
    assert.strictEqual(e.state, 'PROVIDER_REJECTED');
  });

  it('SMS login without Linkd is OTP_VERIFIED, not LOGIN_COMPLETED, and does not clear the latch', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const ev = newEvidence(now);
    ev.record({ accountId: 'acc_n', kind: 'PASSWORD_LOGIN', outcome: 'PROVIDER_REJECTED', resCode: 401, initiatedBy: 't' });
    const java = fakeJava((p) => p.endsWith('owner-recovery-request-otp')
      ? { success: true, providerRequestAccepted: true, providerResponded: true, resCode: 200 }
      : { success: true, rawLbsResCode: 200, resCode: 200, linkdSessionEstablished: false, credentialLatchCleared: false });
    const svc = new OwnerRecoveryService({ evidence: ev, java, now: () => now.t });
    await svc.requestOtp('acc_n', CONFIRM('acc_n'));
    const r = await svc.submitOtp('acc_n', { ...CONFIRM('acc_n'), ownerAttestsReceipt: true, otp: FIXTURE_OTP });
    assert.strictEqual(r.state, 'OTP_VERIFIED');
    assert.strictEqual(ev.getState('acc_n').latch401, true);
  });

  it('password verify: vault callback only after raw 200 (never on 401 or cached session)', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    let reply: any = { success: false, rawLbsResCode: 401, resCode: 401 };
    const java = fakeJava(() => reply);
    const saved: string[] = [];
    const svc = new OwnerRecoveryService({ evidence: newEvidence(now), java, now: () => now.t,
      onVerifiedPassword: (id: string) => saved.push(id) });
    let r = await svc.verifyPassword('acc_o', { ...CONFIRM('acc_o'), password: FIXTURE_PASSWORD });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.httpStatus, 422);
    reply = { success: true, rawLbsResCode: 466, resCode: 200, viaCachedSession: true };
    now.t += 61_000;
    r = await svc.verifyPassword('acc_o', { ...CONFIRM('acc_o'), password: FIXTURE_PASSWORD });
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.viaCachedSession, true);
    reply = { success: true, rawLbsResCode: 200, resCode: 200, credentialVaultWritten: true, credentialLatchCleared: true };
    now.t += 61_000;
    r = await svc.verifyPassword('acc_o', { ...CONFIRM('acc_o'), password: FIXTURE_PASSWORD });
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(saved, ['acc_o']);
    assert.ok(!JSON.stringify(r).includes(FIXTURE_PASSWORD));
  });
});

describe('Release 7: static guarantees', () => {
  const apiSrc = fs.readFileSync(path.join(__dirname, '..', 'routes', 'api.ts'), 'utf8');

  it('owner recovery has no bulk path: every route is per :accountId and no route takes an id list', () => {
    const routes = apiSrc.match(/router\.(get|post|put|patch|delete)\('\/owner-recovery[^']*'/g) || [];
    assert.ok(routes.length >= 4);
    for (const r of routes) assert.match(r, /\/owner-recovery\/:accountId\//);
    assert.doesNotMatch(apiSrc, /owner-recovery\/(bulk|all|batch)/);
    const block = apiSrc.slice(apiSrc.indexOf("router.post('/owner-recovery/:accountId/request-otp'"), apiSrc.indexOf("router.post('/owner-recovery/:accountId/verify-password'") + 600);
    assert.doesNotMatch(block, /accountIds|\.map\(|for \(/, 'single-account handlers only');
  });

  it('frontend shows no hardcoded ENABLED 2FA / PIN and no "Verified by BIGO (2FA)"', () => {
    const fe = path.join(__dirname, '..', '..', '..', 'frontend', 'src', 'components');
    if (!fs.existsSync(fe)) return; // frontend not present in this checkout
    const apc = fs.readFileSync(path.join(fe, 'AccountProfileCenter.tsx'), 'utf8');
    assert.ok(!apc.includes('AuthType 11 (PayPwd) Enabled'));
    assert.ok(!apc.includes('Verified by BIGO (2FA)'));
    const dash = fs.readFileSync(path.join(fe, 'SecurityDashboard.tsx'), 'utf8');
    assert.ok(!/type="checkbox"[^>]*select/i.test(dash) && !/selectAll|bulk/i.test(dash.replace(/no bulk|bulk selection/gi, '')), 'no bulk selection in the dashboard');
  });
});

describe('Release 7: HTTP routes (Java stubbed, loopback only)', () => {
  let server: http.Server;
  let base = '';
  let javaClient: any;
  let origCallJava: any;
  let origLatch: any;
  let store: any;
  let vault: any;
  const javaReplies: Record<string, any> = {};
  const token = (() => {
    const b64 = (s: string) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    const h = b64(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
    const b = b64(JSON.stringify({ email: 'admin@example.invalid', role: 'admin', exp: Math.floor(Date.now() / 1000) + 3600 }));
    const sig = crypto.createHmac('sha256', 'r7-dummy-admin-jwt-secret').update(`${h}.${b}`).digest('base64')
      .replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
    return `${h}.${b}.${sig}`;
  })();

  async function call(method: string, p: string, body?: any, headers: Record<string, string> = {}) {
    const res = await fetch(base + p, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json as any };
  }

  before(async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const express = require('express');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const apiRouter = require('../routes/api').default;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { JavaServiceClient } = require('../services/javaServiceClient');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DataStore } = require('../services/store');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { CredentialVault } = require('../services/credentialVault');
    javaClient = JavaServiceClient.getInstance();
    store = DataStore.getInstance();
    vault = CredentialVault.getInstance();
    origCallJava = javaClient.callJava.bind(javaClient);
    origLatch = javaClient.getCredentialLatch.bind(javaClient);
    javaClient.callJava = async (p: string) => {
      const key = Object.keys(javaReplies).find((k) => p.startsWith(k));
      if (!key) throw new Error('offline test: unexpected Java call ' + p);
      const r = javaReplies[key];
      if (r && r.__status) { const e: any = new Error('java'); e.statusCode = r.__status; e.data = r.body; throw e; }
      return r;
    };
    javaClient.getCredentialLatch = async () => ({ success: true, status: 'OWNER_ACTION_REQUIRED', failClosedAll: false,
      accounts: [{ accountId: 'local_acc_997_7004', latched: true, resCode: 401, latchedAt: '2026-12-08T00:00:00Z' }] });

    for (const id of ['local_acc_997_7004', 'local_acc_997_7005']) {
      store.accounts.set(id, {
        id, localAccountId: id, displayName: 'fixture', serverVerifiedBigoId: id === 'local_acc_997_7004' ? '700004' : '700005',
        phoneNumberMasked: '+997****04', connectionStatus: 'RESTORED_UNVERIFIED', authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED',
        linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART', linkdAuthenticated: true, isSessionValid: true, diamonds: 1234, beans: 567,
      });
    }
    vault.setCredentials('local_acc_997_7004', { accountPassword: 'known-good-fixture' });

    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    javaClient.callJava = origCallJava;
    javaClient.getCredentialLatch = origLatch;
    (server as any).closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    // Background singletons (wallet sync etc.) keep timers alive: exit after node:test has reported.
    setTimeout(() => { console.log(`# release7 failures: ${failures}`); process.exit(failures > 0 ? 1 : 0); }, 3000).unref();
  });

  it('change-password: incomplete / unanswered PUpdatePasswordRes is not success and writes nothing', async () => {
    javaReplies['/internal/accounts/change-password'] = { success: true, providerAccepted: true, resCode: 200, parsedComplete: false, responseUri: 52253, requestDispatched: true, accountId: 'local_acc_997_7004' };
    let r = await call('POST', '/api/accounts/change-password', { accountId: 'local_acc_997_7004', currentPassword: 'known-good-fixture', newPassword: 'next-fixture-1' });
    assert.strictEqual(r.body.success, false);
    assert.strictEqual(r.body.passwordChangeState, 'PROVIDER_CHANGE_REJECTED');
    assert.strictEqual(vault.getPassword('local_acc_997_7004'), 'known-good-fixture');

    javaReplies['/internal/accounts/change-password'] = { __status: 502, body: { success: false, providerAccepted: false, requestDispatched: true, responseUri: null, resCode: -1, accountId: 'local_acc_997_7004' } };
    r = await call('POST', '/api/accounts/change-password', { accountId: 'local_acc_997_7004', currentPassword: 'known-good-fixture', newPassword: 'next-fixture-2' });
    assert.strictEqual(r.body.passwordChangeState, 'PROVIDER_CHANGE_REQUESTED');
    assert.ok(!/confirmed by BIGO/i.test(String(r.body.message)));
    assert.strictEqual(vault.getPassword('local_acc_997_7004'), 'known-good-fixture');

    javaReplies['/internal/accounts/change-password'] = { success: true, providerAccepted: true, resCode: 200, parsedComplete: true, responseUri: 52253, requestDispatched: true, accountId: 'local_acc_997_7004' };
    r = await call('POST', '/api/accounts/change-password', { accountId: 'local_acc_997_7004', currentPassword: 'known-good-fixture', newPassword: 'next-fixture-3' });
    assert.strictEqual(r.body.success, true);
    assert.strictEqual(r.body.passwordChangeState, 'PROVIDER_CHANGE_CONFIRMED');
    assert.strictEqual(r.body.newPasswordVerifiedByLogin, false);
    assert.strictEqual(vault.getPassword('local_acc_997_7004'), 'next-fixture-3');
  });

  it('PATCH credentials never stores a typed password; wallet PIN generation is refused', async () => {
    const before = vault.getPassword('local_acc_997_7004');
    const r = await call('PATCH', '/api/accounts/local_acc_997_7004/credentials', { accountPassword: 'typed-unverified-fixture' });
    assert.strictEqual(r.body.passwordStored, false);
    assert.strictEqual(vault.getPassword('local_acc_997_7004'), before);
    const g = await call('POST', '/api/accounts/local_acc_997_7005/wallet-code/regenerate');
    assert.strictEqual(g.status, 409);
    assert.strictEqual(g.body.error, 'OFFICIAL_APP_REQUIRED');
    assert.strictEqual(vault.hasWalletCode('local_acc_997_7005'), false);
  });

  it('register-bot-account never overwrites an existing credential and never stores a bot wallet code', async () => {
    const before = vault.getPassword('local_acc_997_7004');
    const r = await call('POST', '/api/accounts/register-bot-account', { localAccountId: 'local_acc_997_7004', uid: '700004', countryCode: '997', phoneNumber: '55517004', password: 'bot-fixture', walletCode: '654321' });
    assert.strictEqual(r.body.passwordWrite, 'REFUSED_EXISTING_CREDENTIAL');
    assert.strictEqual(r.body.passwordStored, false);
    assert.strictEqual(vault.getPassword('local_acc_997_7004'), before);
    assert.strictEqual(vault.hasWalletCode('local_acc_997_7004'), false);
  });

  it('dashboard: admin only, paginated, RESTORED_UNVERIFIED not connected, Java latch shown, no secrets', async () => {
    const anon = await call('GET', '/api/credential-truth');
    assert.strictEqual(anon.status, 401);
    const r = await call('GET', '/api/credential-truth?page=1&limit=1', undefined, { Authorization: `Bearer ${token}` });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.rows.length, 1);
    assert.ok(r.body.total >= 2);
    assert.strictEqual(r.body.counts.connectedVerified, 0);
    const one = await call('GET', '/api/credential-truth/local_acc_997_7004', undefined, { Authorization: `Bearer ${token}` });
    assert.strictEqual(one.body.row.session.connected, false);
    assert.strictEqual(one.body.row.latch401.latched, true);
    const text = JSON.stringify(one.body);
    for (const s of ['next-fixture-3', 'known-good-fixture', '55517004']) assert.ok(!text.includes(s));
  });

  it('owner recovery POST requires CSRF + admin session and touches neither balances nor blacklist', async () => {
    const noAuth = await call('POST', '/api/owner-recovery/local_acc_997_7004/request-otp', { confirmAccountId: 'local_acc_997_7004', ownerConfirmed: true });
    assert.strictEqual(noAuth.status, 401);
    const noCsrf = await call('POST', '/api/owner-recovery/local_acc_997_7004/request-otp', { confirmAccountId: 'local_acc_997_7004', ownerConfirmed: true },
      { Authorization: `Bearer ${token}` });
    assert.strictEqual(noCsrf.status, 403);
    const acc = store.accounts.get('local_acc_997_7004');
    assert.strictEqual(acc.diamonds, 1234);
    assert.strictEqual(acc.beans, 567);
    const files = fs.existsSync(path.join(process.cwd(), 'data')) ? fs.readdirSync(path.join(process.cwd(), 'data')) : [];
    assert.ok(!files.some((f) => /blacklist|quarantine/i.test(f)), 'no blacklist / quarantine file written');
  });
});
