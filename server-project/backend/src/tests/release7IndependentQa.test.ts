/**
 * Release 7 independent QA: negative tests (offline; Java stubbed in-process; loopback HTTP only).
 *
 * authorization (no session, no CSRF, bad origin, wrong typed account, automated loopback caller, forged/expired/role
 * JWT), OTP replay (after a rejection, after success, concurrent double submit), second request inside the cooldown
 * (min gap, 24h quota, 466), spoofing of the interactive / ownerInitiated flag and of the account / phone, secret
 * leakage (responses, console, store logs, evidence file, dashboard), bot credential refusal, login evidence rules,
 * and the owner-specified recovery state names.
 */
import { describe, it as nodeIt, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

process.env.ADMIN_JWT_SECRET = 'r7qa-dummy-admin-jwt-secret';
process.env.ADMIN_CREDS_JSON = JSON.stringify({ 'admin@example.invalid': ['dummy-not-used'] });
process.env.CREDENTIAL_TRUTH_FILE = path.join(process.cwd(), 'data', 'credential_truth_store.json');
delete process.env.DB_HOST;
delete process.env.DB_USER;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { CredentialEvidenceService } = require('../services/CredentialEvidenceService');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { OwnerRecoveryService } = require('../services/OwnerRecoveryService');

let failures = 0;
function it(name: string, fn: () => any) {
  return nodeIt(name, async () => {
    try { await fn(); } catch (e: any) { failures++; console.error(`FAIL ${name}: ${e && e.message}`); throw e; }
  });
}

const FIX_PASSWORD = 'QaR7-fixture-Pw-77';
const FIX_OTP = '730518';
const FIX_OTP2 = '864209';
const FIX_PHONE_NATIONAL = '55517031';
const FIX_PHONE_FULL = `997${FIX_PHONE_NATIONAL}`;
const SECRETS = [FIX_PASSWORD, FIX_OTP, FIX_OTP2, FIX_PHONE_NATIONAL, FIX_PHONE_FULL];

// ---- capture every console line written during the test (secret-leak check)
const captured: string[] = [];
for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
  const orig = (console as any)[m].bind(console);
  (console as any)[m] = (...args: any[]) => {
    try { captured.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); } catch { /* ignore */ }
    orig(...args);
  };
}

function b64u(s: string | Buffer): string {
  return Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}
function jwt(payload: any, secret = 'r7qa-dummy-admin-jwt-secret'): string {
  const h = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const b = b64u(JSON.stringify(payload));
  const sig = b64u(crypto.createHmac('sha256', secret).update(`${h}.${b}`).digest());
  return `${h}.${b}.${sig}`;
}
const NOW_S = Math.floor(Date.now() / 1000);
const TOKEN = jwt({ email: 'admin@example.invalid', role: 'admin', exp: NOW_S + 3600 });

describe('Release 7 independent QA (HTTP, Java stubbed)', () => {
  let server: http.Server;
  let port = 0;
  let javaClient: any;
  let origCallJava: any;
  let origLatch: any;
  let origMobileLogin: any;
  let store: any;
  let vault: any;
  let csrf = '';
  const ORIGIN = 'http://127.0.0.1:3001';
  const A = 'local_acc_997_7031';
  const B = 'local_acc_997_7032';
  const C = 'local_acc_997_7033';
  const javaCalls: { path: string; body: any }[] = [];
  let javaReply: (p: string, body: any) => any = () => ({ success: false });
  const bodies: string[] = [];

  function req(method: string, p: string, body?: any, headers: Record<string, string> = {}): Promise<{ status: number; body: any; text: string }> {
    return new Promise((resolve, reject) => {
      const data = body !== undefined ? JSON.stringify(body) : undefined;
      const r = http.request({ host: '127.0.0.1', port, path: p, method,
        headers: { ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}), ...headers } }, (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          bodies.push(raw);
          let json: any = {};
          try { json = JSON.parse(raw); } catch { /* not json */ }
          resolve({ status: res.statusCode || 0, body: json, text: raw });
        });
      });
      r.on('error', reject);
      if (data) r.write(data);
      r.end();
    });
  }
  const auth = (extra: Record<string, string> = {}) => ({ Authorization: `Bearer ${TOKEN}`, Origin: ORIGIN, 'X-CSRF-Token': csrf, ...extra });
  const confirm = (id: string, extra: any = {}) => ({ confirmAccountId: id, ownerConfirmed: true, ...extra });
  const javaCount = (suffix: string) => javaCalls.filter((c) => c.path.endsWith(suffix)).length;

  before(async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const express = require('express');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const apiRouter = require('../routes/api').default;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { requireAdminAuth } = require('../routes/admin-auth');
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
    origMobileLogin = javaClient.mobileLogin.bind(javaClient);
    javaClient.callJava = async (p: string, opts: any) => {
      javaCalls.push({ path: p, body: opts?.body });
      const r = await javaReply(p, opts?.body);
      if (r && r.__status) { const e: any = new Error('java'); e.statusCode = r.__status; e.data = r.body; throw e; }
      if (r instanceof Error) throw r;
      return r;
    };
    javaClient.getCredentialLatch = async () => ({ success: true, failClosedAll: false, accounts: [] });

    for (const id of [A, B, C]) {
      store.accounts.set(id, {
        id, localAccountId: id, displayName: 'qa fixture', serverVerifiedBigoId: `70${id.slice(-4)}`,
        phoneNumberMasked: '+997****31', userSuppliedPhone: `+${FIX_PHONE_FULL}`,
        connectionStatus: 'RESTORED_UNVERIFIED', authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED',
        linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART', diamonds: 4321, beans: 765,
      });
    }

    // Same chain as index.ts: secret-stripping replacer, loopback bypass of the GLOBAL /api admin gate, then the router.
    const app = express();
    app.use(express.json());
    app.set('json replacer', (k: string, v: unknown) =>
      (k === 'accountPassword' || k === 'password' || k === 'payPassword' || k === 'walletCode' || k === 'wallet_code') ? undefined : v);
    app.use('/api', (r: any, s: any, n: any) => {
      const ip = r.socket.remoteAddress || '';
      const loopback = ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1';
      if (loopback && !r.headers['x-forwarded-for'] && !r.headers['x-real-ip']) return n(); // automated loopback caller
      return requireAdminAuth(r, s, n);
    });
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    port = (server.address() as any).port;
    const t = await req('GET', '/api/security-center/csrf-token', undefined, { Authorization: `Bearer ${TOKEN}` });
    assert.strictEqual(t.status, 200);
    csrf = String(t.body.csrfToken || '');
    assert.ok(csrf.length > 10);
  });

  after(async () => {
    javaClient.callJava = origCallJava;
    javaClient.getCredentialLatch = origLatch;
    javaClient.mobileLogin = origMobileLogin;
    (server as any).closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setTimeout(() => { process.stdout.write(`# release7 independent QA failures: ${failures}\n`); process.exit(failures > 0 ? 1 : 0); }, 3000).unref();
  });

  const OWNER_POSTS = ['request-otp', 'submit-otp', 'verify-password'];

  it('authorization: no session -> 401 on every owner/dashboard route, even from the loopback "automated" path', async () => {
    javaCalls.length = 0;
    for (const p of OWNER_POSTS) {
      const r = await req('POST', `/api/owner-recovery/${A}/${p}`, confirm(A, { otp: FIX_OTP, ownerAttestsReceipt: true, password: FIX_PASSWORD }), { Origin: ORIGIN, 'X-CSRF-Token': csrf });
      assert.strictEqual(r.status, 401, p);
    }
    for (const p of [`/api/owner-recovery/${A}/state`, '/api/credential-truth', `/api/credential-truth/${A}`]) {
      assert.strictEqual((await req('GET', p)).status, 401, p);
    }
    assert.strictEqual(javaCalls.length, 0);
  });

  it('authorization: forged, expired, wrong-role and unknown-email JWTs are refused', async () => {
    const bad = [
      jwt({ email: 'admin@example.invalid', role: 'admin', exp: NOW_S + 3600 }, 'not-the-secret'),
      jwt({ email: 'admin@example.invalid', role: 'admin', exp: NOW_S - 10 }),
      jwt({ email: 'admin@example.invalid', role: 'user', exp: NOW_S + 3600 }),
      jwt({ email: 'admin@example.invalid', role: 'admin', exp: NOW_S + 3600 }),
    ];
    for (const t of bad) {
      const r = await req('POST', `/api/owner-recovery/${A}/request-otp`, confirm(A), { Authorization: `Bearer ${t}`, Origin: ORIGIN, 'X-CSRF-Token': csrf });
      assert.strictEqual(r.status, 401);
    }
    assert.strictEqual(javaCalls.length, 0);
  });

  it('authorization: admin session without CSRF, with a wrong CSRF, a foreign Origin or no Origin -> 403, no Java call', async () => {
    const cases: Record<string, string>[] = [
      { Authorization: `Bearer ${TOKEN}`, Origin: ORIGIN },
      { Authorization: `Bearer ${TOKEN}`, Origin: ORIGIN, 'X-CSRF-Token': 'x'.repeat(csrf.length) },
      { Authorization: `Bearer ${TOKEN}`, Origin: 'https://evil.example', 'X-CSRF-Token': csrf },
      { Authorization: `Bearer ${TOKEN}`, 'X-CSRF-Token': csrf },
    ];
    for (const p of OWNER_POSTS) {
      for (const h of cases) {
        const r = await req('POST', `/api/owner-recovery/${A}/${p}`, confirm(A, { otp: FIX_OTP, ownerAttestsReceipt: true, password: FIX_PASSWORD }), h);
        assert.strictEqual(r.status, 403, `${p} ${JSON.stringify(Object.keys(h))}`);
      }
    }
    assert.strictEqual(javaCalls.length, 0);
  });

  it('authorization: the wrong typed account (other id, case change, missing flag, array) -> 400, no Java call', async () => {
    const bodies2 = [
      { confirmAccountId: B, ownerConfirmed: true },
      { confirmAccountId: A.toUpperCase(), ownerConfirmed: true },
      { confirmAccountId: A },
      { confirmAccountId: A, ownerConfirmed: 'true' },
      { confirmAccountId: [A], ownerConfirmed: true },
      { accountIds: [A, B], ownerConfirmed: true },
    ];
    for (const p of OWNER_POSTS) {
      for (const b of bodies2) {
        const r = await req('POST', `/api/owner-recovery/${A}/${p}`, { ...b, otp: FIX_OTP, ownerAttestsReceipt: true, password: FIX_PASSWORD }, auth());
        assert.strictEqual(r.status, 400, `${p} ${JSON.stringify(Object.keys(b))}`);
      }
    }
    const unknown = await req('POST', '/api/owner-recovery/local_acc_997_0000/request-otp', confirm('local_acc_997_0000'), auth());
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(javaCalls.length, 0);
  });

  it('spoofing: client-supplied interactive/ownerInitiated/accountId/phone/pinCode never reach Java; Java gets a server-built body', async () => {
    javaReply = (p) => (p.endsWith('owner-recovery-request-otp')
      ? { success: true, providerRequestAccepted: true, providerResponded: true, resCode: 200, maskedPhone: '+997 55****31' }
      : { success: false });
    const r = await req('POST', `/api/owner-recovery/${A}/request-otp`, confirm(A, {
      accountId: B, interactive: true, ownerInitiated: false, countryCode: '1', phoneNumber: FIX_PHONE_NATIONAL, businessType: 9, pinCode: FIX_OTP,
    }), auth());
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.state, 'PROVIDER_ACCEPTED');
    assert.strictEqual(r.body.smsDeliveryConfirmed, false, 'an accepted request is never shown as delivered');
    const call = javaCalls[javaCalls.length - 1];
    assert.ok(call.path.endsWith('/internal/accounts/owner-recovery-request-otp'));
    assert.deepStrictEqual(Object.keys(call.body).sort(), ['accountId', 'businessType', 'ownerInitiated']);
    assert.strictEqual(call.body.accountId, A);
    assert.strictEqual(call.body.ownerInitiated, true);
    assert.strictEqual(call.body.businessType, 7);
  });

  it('cooldown: a second request inside 60 s -> 429 with no Java call', async () => {
    const before2 = javaCount('owner-recovery-request-otp');
    const r = await req('POST', `/api/owner-recovery/${A}/request-otp`, confirm(A), auth());
    assert.strictEqual(r.status, 429);
    assert.strictEqual(r.body.error, 'COOLDOWN_OR_QUOTA');
    assert.ok(r.body.cooldownUntil);
    assert.strictEqual(javaCount('owner-recovery-request-otp'), before2);
  });

  it('OTP: missing receipt attestation / bad format refused; wrong OTP -> PROVIDER_REJECTED; replay of the same OTP -> 409, no Java call', async () => {
    const noAttest = await req('POST', `/api/owner-recovery/${A}/submit-otp`, confirm(A, { otp: FIX_OTP }), auth());
    assert.strictEqual(noAttest.status, 400);
    const badFmt = await req('POST', `/api/owner-recovery/${A}/submit-otp`, confirm(A, { otp: '12ab', ownerAttestsReceipt: true }), auth());
    assert.strictEqual(badFmt.status, 400);
    assert.strictEqual(javaCount('owner-recovery-sms-login'), 0);

    javaReply = () => ({ success: false, rawLbsResCode: 453, resCode: 453, linkdSessionEstablished: false, message: `wrong code for +${FIX_PHONE_FULL}` });
    const wrong = await req('POST', `/api/owner-recovery/${A}/submit-otp`, confirm(A, { otp: FIX_OTP, ownerAttestsReceipt: true }), auth());
    assert.strictEqual(wrong.body.state, 'PROVIDER_REJECTED');
    assert.strictEqual(wrong.body.resCode, 453);
    const sent = javaCalls.filter((c) => c.path.endsWith('owner-recovery-sms-login'));
    assert.strictEqual(sent.length, 1);
    assert.deepStrictEqual(Object.keys(sent[0].body).sort(), ['accountId', 'businessType', 'ownerInitiated', 'pinCode']);
    assert.strictEqual(sent[0].body.pinCode, FIX_OTP, 'the OTP is exactly what the owner typed');

    const replay = await req('POST', `/api/owner-recovery/${A}/submit-otp`, confirm(A, { otp: FIX_OTP, ownerAttestsReceipt: true }), auth());
    assert.strictEqual(replay.status, 409);
    assert.strictEqual(replay.body.error, 'NO_ACCEPTED_CODE_REQUEST');
    assert.strictEqual(javaCount('owner-recovery-sms-login'), 1, 'no automatic or replayed OTP submission');
  });

  it('OTP replay after a completed login and a concurrent double submit both reach Java at most once', async () => {
    const evidence = CredentialEvidenceService.getInstance();
    // seed an accepted request for B directly in the evidence store (time-independent of the 60 s gap)
    evidence.setRecovery(B, { state: 'PROVIDER_ACCEPTED', resCode: 200, cooldownUntil: null, meta: { lastAcceptedAt: Date.now(), lastRequestBusinessType: 7 } });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    javaReply = async () => { await gate; return { success: true, rawLbsResCode: 200, resCode: 200, linkdSessionEstablished: true, credentialLatchCleared: true }; };
    const first = req('POST', `/api/owner-recovery/${B}/submit-otp`, confirm(B, { otp: FIX_OTP2, ownerAttestsReceipt: true }), auth());
    await new Promise((r) => setTimeout(r, 150));
    const second = await req('POST', `/api/owner-recovery/${B}/submit-otp`, confirm(B, { otp: FIX_OTP2, ownerAttestsReceipt: true }), auth());
    assert.strictEqual(second.status, 409, 'concurrent submit refused while the first is in flight');
    release();
    const done = await first;
    assert.strictEqual(done.body.state, 'LOGIN_COMPLETED');
    assert.strictEqual(done.body.latchCleared, true);
    const after1 = await req('POST', `/api/owner-recovery/${B}/submit-otp`, confirm(B, { otp: FIX_OTP2, ownerAttestsReceipt: true }), auth());
    assert.strictEqual(after1.status, 409, 'a used OTP is never accepted again');
    assert.strictEqual(javaCalls.filter((c) => c.path.endsWith('owner-recovery-sms-login') && c.body.accountId === B).length, 1);
    const hist = evidence.getState(B).recoveryMeta.history.map((h: any) => h.state);
    for (const s of ['OWNER_CONFIRMED_RECEIPT', 'OTP_VERIFIED', 'LOGIN_COMPLETED']) assert.ok(hist.includes(s), `history has ${s}`);
    assert.ok(!hist.some((s: string) => /DELIVERED/.test(s)), 'no state is ever called DELIVERED');
  });

  it('submit-otp transport failure is REQUEST_FAILED (not a provider rejection) and burns the code', async () => {
    const evidence = CredentialEvidenceService.getInstance();
    evidence.setRecovery(C, { state: 'PROVIDER_ACCEPTED', resCode: 200, cooldownUntil: null, meta: { lastAcceptedAt: Date.now(), lastRequestBusinessType: 7 } });
    javaReply = () => new Error('ECONNREFUSED');
    const r = await req('POST', `/api/owner-recovery/${C}/submit-otp`, confirm(C, { otp: FIX_OTP, ownerAttestsReceipt: true }), auth());
    assert.strictEqual(r.status, 502);
    assert.strictEqual(r.body.state, 'REQUEST_FAILED');
    const again = await req('POST', `/api/owner-recovery/${C}/submit-otp`, confirm(C, { otp: FIX_OTP, ownerAttestsReceipt: true }), auth());
    assert.strictEqual(again.status, 409);
  });

  it('verify-password: 401 keeps the vault, second attempt inside 60 s -> 429, raw 200 without vault write is not verified', async () => {
    vault.setCredentials(C, { accountPassword: 'REDACTED_CONFIGURE_LOCALLY' });
    javaReply = () => ({ success: false, rawLbsResCode: 401, resCode: 401, message: `401 for +${FIX_PHONE_FULL}` });
    const r1 = await req('POST', `/api/owner-recovery/${C}/verify-password`, confirm(C, { password: FIX_PASSWORD }), auth());
    assert.strictEqual(r1.status, 422);
    assert.strictEqual(vault.getPassword(C), 'known-good-qa');
    const r2 = await req('POST', `/api/owner-recovery/${C}/verify-password`, confirm(C, { password: FIX_PASSWORD }), auth());
    assert.strictEqual(r2.status, 429);
    assert.strictEqual(javaCount('owner-password-verify'), 1);
    // ORS with a fake clock: a "success" that Java did not vault (e.g. resCode 0 / cached) never writes Node's vault
    const now = { t: Date.now() };
    const saved: string[] = [];
    const ev2 = new CredentialEvidenceService({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r7qa-')), 't.json'), now: () => now.t, pool: null });
    const svc = new OwnerRecoveryService({ evidence: ev2, java: { callJava: async () => ({ success: true, rawLbsResCode: 0, resCode: 0, credentialVaultWritten: false }) },
      now: () => now.t, onVerifiedPassword: (id: string) => saved.push(id) });
    const x = await svc.verifyPassword('acc_q', { confirmAccountId: 'acc_q', ownerConfirmed: true, password: FIX_PASSWORD, actor: 't' });
    assert.strictEqual(x.ok, false);
    assert.deepStrictEqual(saved, []);
  });

  it('cooldown: 24 h quota (3 requests) and a provider 466 block further requests without calling Java (fake clock)', async () => {
    const now = { t: Date.parse('2026-12-09T00:00:00Z') };
    const calls: string[] = [];
    let code = 200;
    const ev = new CredentialEvidenceService({ file: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r7qa-')), 't.json'), now: () => now.t, pool: null });
    const svc = new OwnerRecoveryService({ evidence: ev, now: () => now.t,
      java: { callJava: async (p: string) => { calls.push(p); return { success: code === 200, providerRequestAccepted: code === 200, providerResponded: true, resCode: code, lbsCooldownUntilMs: now.t + 30 * 60_000 }; } } });
    const c = { confirmAccountId: 'acc_r', ownerConfirmed: true, actor: 't' };
    for (let i = 0; i < 3; i++) { assert.strictEqual((await svc.requestOtp('acc_r', c)).ok, true); now.t += 61_000; }
    const fourth = await svc.requestOtp('acc_r', c);
    assert.strictEqual(fourth.httpStatus, 429);
    assert.strictEqual(calls.length, 3, 'max 3 per 24h');
    code = 466;
    const c2 = { confirmAccountId: 'acc_s', ownerConfirmed: true, actor: 't' };
    const t466 = await svc.requestOtp('acc_s', c2);
    assert.strictEqual(t466.state, 'COOLDOWN');
    now.t += 10 * 60_000; // still inside the 30 min provider cooldown
    code = 200;
    const blocked = await svc.requestOtp('acc_s', c2);
    assert.strictEqual(blocked.httpStatus, 429);
    assert.strictEqual(calls.length, 4, 'no request during the 466 cooldown');
  });

  it('bot: register-bot-account never stores a bot password, not even into an EMPTY vault slot', async () => {
    const id = 'local_acc_997_7039';
    const r = await req('POST', '/api/accounts/register-bot-account', { localAccountId: id, uid: '7039039', countryCode: '997', phoneNumber: '55517039', password: FIX_PASSWORD, walletCode: '135792' });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.passwordWrite, 'REFUSED_UNVERIFIED_BOT_CREDENTIAL');
    assert.strictEqual(r.body.passwordStored, false);
    assert.strictEqual(vault.hasPassword(id), false);
    assert.strictEqual(vault.hasWalletCode(id), false);
    // an existing owner account whose slot is empty cannot be seeded by a bot either
    const r2 = await req('POST', '/api/accounts/register-bot-account', { localAccountId: A, uid: '707031', countryCode: '997', phoneNumber: FIX_PHONE_NATIONAL, password: FIX_PASSWORD });
    assert.strictEqual(vault.hasPassword(A), false);
    assert.notStrictEqual(r2.body.passwordWrite, 'STORED_UNVERIFIED');
  });

  it('login evidence: resCode 0, a non-success raw 200 and a cached-session 200 are never PROVIDER_CONFIRMED', async () => {
    const evidence = CredentialEvidenceService.getInstance();
    const replies = [
      { success: true, rawLbsResCode: 0, viaCachedSession: false },
      { success: false, rawLbsResCode: 200, viaCachedSession: false },
      { success: true, rawLbsResCode: 466, resCode: 200, viaCachedSession: true },
    ];
    for (const [i, rep] of replies.entries()) {
      const id = `local_acc_997_704${i}`;
      javaClient.mobileLogin = async () => ({ ...rep, accountId: id, localAccountId: id });
      await req('POST', '/api/accounts/mobile-login', { countryCode: '997', phoneNumber: `5551704${i}`, password: FIX_PASSWORD }, { Authorization: `Bearer ${TOKEN}` });
      const st = evidence.getState(id);
      assert.notStrictEqual(st.localCredentialState, 'CREDENTIAL_VERIFIED', JSON.stringify(rep));
      assert.strictEqual(st.lastVerifiedAt, null, JSON.stringify(rep));
      assert.ok(!evidence.listEvidence(id, 5).some((e: any) => e.outcome === 'PROVIDER_CONFIRMED'));
    }
  });

  it('dashboard and per-account view: no secrets, no credential fingerprint, RESTORED_UNVERIFIED not connected, pagination capped', async () => {
    const page = await req('GET', '/api/credential-truth?page=1&limit=500', undefined, { Authorization: `Bearer ${TOKEN}` });
    assert.strictEqual(page.status, 200);
    assert.ok(page.body.limit <= 50);
    assert.strictEqual(page.body.counts.connectedVerified, 0);
    const one = await req('GET', `/api/credential-truth/${B}`, undefined, { Authorization: `Bearer ${TOKEN}` });
    assert.strictEqual(one.status, 200);
    assert.strictEqual(one.body.row.session.connected, false);
    assert.ok(!/credentialFp/.test(one.text), 'fingerprints stay server-side');
    assert.ok(!/ENABLED/.test(one.text));
  });

  it('secret leakage: no password, OTP or full phone in any HTTP response, console line, store log or the evidence file', async () => {
    const evidenceFile = process.env.CREDENTIAL_TRUTH_FILE as string;
    const ev = fs.existsSync(evidenceFile) ? fs.readFileSync(evidenceFile, 'utf8') : '';
    const storeLogs = JSON.stringify((store.logs || []).slice(0, 500));
    for (const s of SECRETS) {
      for (const [where, text] of [['responses', bodies.join('\n')], ['console', captured.join('\n')], ['store logs', storeLogs], ['evidence file', ev]] as const) {
        // the dashboard legitimately shows the account id, which embeds only the last 4 digits
        assert.ok(!text.includes(s), `fixture secret found in ${where}`);
      }
    }
    assert.ok(bodies.length > 20);
  });
});
