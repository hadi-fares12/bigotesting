/**
 * Release 8B - security fixes (offline).
 *
 * Defect 4  loopback bypass removed; internal callers need X-Internal-Api-Secret (header only, constant time);
 *           unauthenticated /api/system/health returns liveness only.
 * Defect 6  admin login: per-IP / per-email rate limit with lockout backoff, uniform errors (no enumeration),
 *           TOTP enrolment only with a signed-in admin or an out-of-band enrolment token, session only in an
 *           HttpOnly cookie (not in the body / localStorage), server-side revocation on logout.
 * Defect 7  secret / state files written 0600 (atomic) in 0700 dirs; MariaDB sync writes no plaintext password.
 * Defect 8  no UI path labels the local wallet code as a (verified) BIGO Wallet PIN.
 * Defect 9  "masked" phone fields are really masked; /db/export-accounts admin-only, paginated, masked;
 *           WS INITIAL_STATE masked and paginated.
 * Defect 15 ntfy server URL restricted to the owner allow-list.
 * created_accounts.txt: PWD fields are never parsed.
 *
 * Modules are required inside each test so that a run against an older tree reports per-test failures.
 * Run (offline): NODE_ENV=test with the netguard preload, in a fresh temp cwd (see release runner).
 */
import { describe, it as nodeIt, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

// Dummy fixtures (test only). Must be set before admin-auth / api are loaded.
const ADMIN = 'admin@example.invalid';
const ADMIN2 = 'admin@example.invalid';
const ADMIN_PASS = 'r8b-dummy-admin-pass';
const INTERNAL = 'r8b-dummy-internal-api-secret-0000000000';
const ENROL = 'r8b-dummy-enrolment-token-000000';
process.env.ADMIN_JWT_SECRET = 'r8b-dummy-admin-jwt-secret';
process.env.ADMIN_CREDS_JSON = JSON.stringify({ [ADMIN]: [ADMIN_PASS], [ADMIN2]: [ADMIN_PASS + '-2'] });
process.env.ADMIN_TOTP_ENROLLMENT_TOKEN = ENROL;
process.env.INTERNAL_API_SECRET = INTERNAL;
delete process.env.NTFY_ALLOWED_SERVERS;
delete process.env.DB_HOST;
delete process.env.DB_USER;

const SRC = path.resolve(__dirname, '..');
const FRONTEND = path.resolve(__dirname, '..', '..', '..', 'frontend', 'src');
const IS_WIN = process.platform === 'win32';
const FIXTURE_PHONE = '+99755517003';

let failures = 0;
function it(name: string, fn: () => any) {
  return nodeIt(name, async () => {
    try { await fn(); } catch (e: any) { failures++; console.error(`FAIL ${name}: ${e && e.message}`); throw e; }
  });
}

// ── helpers ─────────────────────────────────────────────────────────────────────────────────────────────────
function base32Decode(s: string): Buffer {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of s.toUpperCase().replace(/=/g, '')) {
    const i = A.indexOf(ch); if (i < 0) continue;
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}
function totp(secret: string): string {
  const buf = Buffer.alloc(8); buf.writeBigInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(buf).digest();
  const o = h[h.length - 1] & 0x0f;
  const c = ((h[o] & 0x7f) << 24 | (h[o + 1] & 0xff) << 16 | (h[o + 2] & 0xff) << 8 | (h[o + 3] & 0xff)) % 1000000;
  return c.toString().padStart(6, '0');
}
function wrongCode(secret: string): string {
  const good = totp(secret);
  return String((Number(good) + 500000) % 1000000).padStart(6, '0');
}

/** Record the `mode` passed to fs.openSync / fs.writeFileSync / fs.appendFileSync / fs.mkdirSync while fn runs. */
function captureModes(fn: () => void): Array<{ op: string; p: string; mode: number | undefined }> {
  const f: any = require('fs');
  const seen: Array<{ op: string; p: string; mode: number | undefined }> = [];
  const orig = { openSync: f.openSync, writeFileSync: f.writeFileSync, appendFileSync: f.appendFileSync, mkdirSync: f.mkdirSync };
  f.openSync = (p: any, flags: any, mode?: any) => { seen.push({ op: 'open', p: String(p), mode }); return orig.openSync(p, flags, mode); };
  f.writeFileSync = (p: any, d: any, o?: any) => { if (typeof p !== 'number') seen.push({ op: 'write', p: String(p), mode: o && typeof o === 'object' ? o.mode : undefined }); return orig.writeFileSync(p, d, o); };
  f.appendFileSync = (p: any, d: any, o?: any) => { seen.push({ op: 'append', p: String(p), mode: o && typeof o === 'object' ? o.mode : undefined }); return orig.appendFileSync(p, d, o); };
  f.mkdirSync = (p: any, o?: any) => { seen.push({ op: 'mkdir', p: String(p), mode: o && typeof o === 'object' ? o.mode : undefined }); return orig.mkdirSync(p, o); };
  try { fn(); } finally { Object.assign(f, orig); }
  return seen;
}

/** Assert that `file` was created with 0600: real stat on POSIX; on Windows the open/write mode argument. */
function assertMode600(file: string, seen: Array<{ op: string; p: string; mode: number | undefined }>) {
  if (IS_WIN) {
    const dir = path.dirname(file); const base = path.basename(file);
    const writes = seen.filter((s) => (s.op === 'open' || s.op === 'write' || s.op === 'append') && path.dirname(s.p) === dir && path.basename(s.p).includes(base));
    assert.ok(writes.length > 0, `no write observed for ${base}`);
    for (const w of writes) assert.strictEqual(w.mode, 0o600, `${w.op} ${path.basename(w.p)} mode ${w.mode?.toString(8)}`);
    console.log(`# SKIP-POSIX-MODE (win32): ${base} stat mode not checkable on Windows; verified the ${writes.map((w) => w.op).join('/')} call used mode 0o600`);
  } else {
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600, `${file} mode`);
  }
}

function read(rel: string): string { return fs.readFileSync(path.join(SRC, rel), 'utf8'); }

let server: any; let base = '';
async function call(method: string, p: string, body?: any, headers: Record<string, string> = {}) {
  const r = await fetch(base + p, {
    method, redirect: 'manual',
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, body: json, text, headers: r.headers };
}

function cookieOf(r: { headers: Headers }): string {
  const sc = r.headers.get('set-cookie') || '';
  const m = sc.match(/admin_token=([^;]*)/);
  return m ? `admin_token=${m[1]}` : '';
}

function totpSecretsFile(): string { return path.join(process.cwd(), 'secure_storage', 'admin_totp.json'); }

/** Full login through the HTTP flow the frontend uses; returns the session cookie. */
async function loginAs(email: string, password: string, secret: string): Promise<string> {
  const v = await call('POST', '/api/admin/verify-totp', { email, code: totp(secret) });
  assert.strictEqual(v.status, 200, `verify-totp ${v.status}`);
  const l = await call('POST', '/api/admin/login', { email, password, totpToken: v.body.totpToken });
  assert.strictEqual(l.status, 200, `login ${l.status}`);
  return cookieOf(l);
}

// ── HTTP app (same composition as index.ts) ─────────────────────────────────────────────────────────────────
describe('Release 8B security', () => {
  let resetLimiter: () => void = () => {};
  let enrolledSecret = '';

  before(async () => {
    const express = require('express');
    const adminAuth = require('../routes/admin-auth');
    resetLimiter = adminAuth.__resetAdminAuthLimiterForTests || (() => {});
    const apiRouter = require('../routes/api').default;
    const app = express();
    app.use(express.json());
    let gate: any;
    try { gate = require('../services/internalAuth').createApiAuthGate(adminAuth.requireAdminAuth, adminAuth.isAdminTokenValid); }
    catch { gate = (_q: any, _s: any, n: any) => n(); }
    app.use('/api', gate);
    app.use('/api', apiRouter);
    app.use('/api/admin', adminAuth.default);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(async () => {
    server?.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setTimeout(() => { console.log(`# release8b failures: ${failures}`); process.exit(failures > 0 ? 1 : 0); }, 3000).unref();
  });

  // ── defect 4 ──────────────────────────────────────────────────────────────────────────────────────────────
  it('defect 4: loopback with no secret is 401 (no admin by address)', async () => {
    const r = await call('GET', '/api/db/status');
    assert.strictEqual(r.status, 401);
    const r2 = await call('GET', '/api/bot/status');
    assert.strictEqual(r2.status, 401);
  });

  it('defect 4: secret in the query string or as Bearer is 401; wrong / short / proxied secret is 401', async () => {
    for (const q of [`?secret=${INTERNAL}`, `?internalApiSecret=${INTERNAL}`, `?x-internal-api-secret=${INTERNAL}`]) {
      assert.strictEqual((await call('GET', '/api/db/status' + q)).status, 401, q.split('=')[0]);
    }
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { Authorization: `Bearer ${INTERNAL}` })).status, 401);
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { 'X-Internal-Api-Secret': INTERNAL + 'x' })).status, 401);
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { 'X-Internal-Api-Secret': INTERNAL.slice(0, -1) })).status, 401);
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { 'X-Internal-Api-Secret': INTERNAL, 'X-Forwarded-For': '203.0.113.9' })).status, 401);
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { 'X-Internal-Api-Secret': INTERNAL, 'X-Real-IP': '203.0.113.9' })).status, 401);
  });

  it('defect 4: the correct secret header from loopback is accepted; disabled when INTERNAL_API_SECRET is short', async () => {
    const ok = await call('GET', '/api/db/status', undefined, { 'X-Internal-Api-Secret': INTERNAL });
    assert.strictEqual(ok.status, 200);
    const { isAuthenticatedInternalRequest } = require('../services/internalAuth');
    const fake = (h: any) => ({ socket: { remoteAddress: '127.0.0.1' }, headers: h });
    assert.strictEqual(isAuthenticatedInternalRequest(fake({ 'x-internal-api-secret': 'short' }), { INTERNAL_API_SECRET: 'short' }), false);
    assert.strictEqual(isAuthenticatedInternalRequest(fake({ 'x-internal-api-secret': INTERNAL }), {}), false);
    assert.strictEqual(isAuthenticatedInternalRequest({ socket: { remoteAddress: '10.0.0.5' }, headers: { 'x-internal-api-secret': INTERNAL } }, { INTERNAL_API_SECRET: INTERNAL }), false);
  });

  it('defect 4: unauthenticated /api/system/health returns liveness only', async () => {
    const r = await call('GET', '/api/system/health');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body, { status: 'ok' });
    const full = await call('GET', '/api/system/health', undefined, { 'X-Internal-Api-Secret': INTERNAL });
    assert.strictEqual(full.status, 200);
    assert.ok(Object.keys(full.body || {}).length > 1, 'internal caller gets the full report');
  });

  it('defect 4: index.ts no longer trusts loopback by address', () => {
    const idx = read('index.ts');
    assert.ok(!/isInternalRequest\(req\)\)\s*return next\(\)/.test(idx), 'loopback bypass still present');
    assert.ok(/createApiAuthGate\(requireAdminAuth, isAdminTokenValid\)/.test(idx));
  });

  // ── defect 6 ──────────────────────────────────────────────────────────────────────────────────────────────
  it('defect 6: check-email gives the same answer for an admin and a non-admin (no enumeration)', async () => {
    resetLimiter();
    const a = await call('POST', '/api/admin/check-email', { email: ADMIN });
    const b = await call('POST', '/api/admin/check-email', { email: 'admin@example.invalid' });
    assert.strictEqual(a.status, b.status);
    const strip = (x: any) => { const c = { ...(x || {}) }; delete c.email; return c; };
    assert.deepStrictEqual(strip(a.body), strip(b.body));
    assert.ok(!('totpConfigured' in (a.body || {})) && !('authorized' in (a.body || {})));
  });

  it('defect 6: TOTP enrolment needs a signed-in admin or the enrolment token, never a bare email (+password)', async () => {
    resetLimiter();
    const bare = await call('POST', '/api/admin/setup-totp', { email: ADMIN, showQr: true });
    const withPw = await call('POST', '/api/admin/setup-totp', { email: ADMIN, password: ADMIN_PASS, showQr: true });
    const unknown = await call('POST', '/api/admin/setup-totp', { email: 'admin@example.invalid', enrolmentToken: ENROL });
    const badTok = await call('POST', '/api/admin/setup-totp', { email: ADMIN, enrolmentToken: ENROL + 'x' });
    for (const r of [bare, withPw, unknown, badTok]) {
      assert.strictEqual(r.status, 401);
      assert.ok(!r.body?.secret && !r.body?.qrCodeBase64, 'no secret issued');
    }
    assert.deepStrictEqual(bare.body, unknown.body, 'uniform refusal');
    assert.deepStrictEqual(bare.body, badTok.body, 'uniform refusal');
    const stored = fs.existsSync(totpSecretsFile()) ? JSON.parse(fs.readFileSync(totpSecretsFile(), 'utf8')) : {};
    assert.ok(!Object.keys(stored).some((k) => k.includes(ADMIN)), 'nothing pending/enrolled for the admin');

    // With the out-of-band token: QR issued, enrolment completes on a valid code, token is then spent.
    resetLimiter();
    const ok = await call('POST', '/api/admin/setup-totp', { email: ADMIN, enrolmentToken: ENROL });
    assert.strictEqual(ok.status, 200);
    assert.ok(ok.body.secret && ok.body.qrCodeBase64);
    enrolledSecret = ok.body.secret;
    const v = await call('POST', '/api/admin/verify-totp', { email: ADMIN, code: totp(enrolledSecret) });
    assert.strictEqual(v.status, 200);
    assert.strictEqual(v.body.firstTimeSetup, true);
    const reuse = await call('POST', '/api/admin/setup-totp', { email: ADMIN2, enrolmentToken: ENROL });
    assert.strictEqual(reuse.status, 401, 'enrolment token is single-use');
    // An enrolled admin's QR is not re-shown without that admin's session.
    const reshow = await call('POST', '/api/admin/setup-totp', { email: ADMIN, showQr: true, enrolmentToken: ENROL });
    assert.strictEqual(reshow.status, 401);
  });

  it('defect 6: wrong code / unknown email / wrong password / unknown email at login all fail identically', async () => {
    resetLimiter();
    assert.ok(enrolledSecret, 'enrolment step ran');
    const wrong = await call('POST', '/api/admin/verify-totp', { email: ADMIN, code: wrongCode(enrolledSecret) });
    const unknown = await call('POST', '/api/admin/verify-totp', { email: 'admin@example.invalid', code: '123456' });
    const unenrolled = await call('POST', '/api/admin/verify-totp', { email: ADMIN2, code: '123456' });
    assert.strictEqual(wrong.status, 401);
    assert.deepStrictEqual(wrong.body, unknown.body);
    assert.deepStrictEqual(wrong.body, unenrolled.body);

    resetLimiter();
    const v = await call('POST', '/api/admin/verify-totp', { email: ADMIN, code: totp(enrolledSecret) });
    const badPw = await call('POST', '/api/admin/login', { email: ADMIN, password: 'REDACTED_CONFIGURE_LOCALLY', totpToken: v.body.totpToken });
    const noUser = await call('POST', '/api/admin/login', { email: 'admin@example.invalid', password: 'x', totpToken: v.body.totpToken });
    assert.strictEqual(badPw.status, 401);
    assert.deepStrictEqual(badPw.body, noUser.body);
    assert.ok(!JSON.stringify([wrong.body, unknown.body, badPw.body, noUser.body]).includes(ADMIN), 'no email echoed in failures');
  });

  it('defect 6: rate limit locks the email after 5 failures (even a correct code is refused) with Retry-After', async () => {
    resetLimiter();
    for (let i = 0; i < 5; i++) {
      const r = await call('POST', '/api/admin/verify-totp', { email: ADMIN, code: wrongCode(enrolledSecret) });
      assert.strictEqual(r.status, 401);
    }
    const locked = await call('POST', '/api/admin/verify-totp', { email: ADMIN, code: totp(enrolledSecret) });
    assert.strictEqual(locked.status, 429);
    assert.ok(Number(locked.headers.get('retry-after')) >= 60);
    const loginLocked = await call('POST', '/api/admin/login', { email: ADMIN, password: ADMIN_PASS, totpToken: 'x' });
    assert.strictEqual(loginLocked.status, 429);
    // Unknown emails are limited the same way (the limiter is not an oracle either).
    resetLimiter();
    for (let i = 0; i < 5; i++) await call('POST', '/api/admin/verify-totp', { email: 'admin@example.invalid', code: '000000' });
    assert.strictEqual((await call('POST', '/api/admin/verify-totp', { email: 'admin@example.invalid', code: '000000' })).status, 429);
  });

  it('defect 6: per-IP limit locks after 20 failures across different emails', async () => {
    resetLimiter();
    for (let i = 0; i < 20; i++) await call('POST', '/api/admin/verify-totp', { email: `probe${i}@example.test`, code: '000000' });
    const r = await call('POST', '/api/admin/check-email', { email: 'admin@example.invalid' });
    assert.strictEqual(r.status, 429);
    resetLimiter();
  });

  it('defect 6: login flow works; session only in an HttpOnly cookie; logout revokes it server-side', async () => {
    resetLimiter();
    const v = await call('POST', '/api/admin/verify-totp', { email: ADMIN, code: totp(enrolledSecret) });
    const l = await call('POST', '/api/admin/login', { email: ADMIN, password: ADMIN_PASS, totpToken: v.body.totpToken });
    assert.strictEqual(l.status, 200);
    assert.ok(!('token' in (l.body || {})), 'session token not in the response body');
    const sc = l.headers.get('set-cookie') || '';
    assert.ok(/admin_token=[^;]+;/.test(sc) && /HttpOnly/i.test(sc) && /SameSite=Strict/i.test(sc));
    const cookie = cookieOf(l);
    const st = await call('GET', '/api/admin/status', undefined, { Cookie: cookie });
    assert.strictEqual(st.body.authenticated, true);
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { Cookie: cookie })).status, 200);
    await call('POST', '/api/admin/logout', undefined, { Cookie: cookie });
    const after = await call('GET', '/api/admin/status', undefined, { Cookie: cookie });
    assert.strictEqual(after.body.authenticated, false, 'revoked after logout');
    assert.strictEqual((await call('GET', '/api/db/status', undefined, { Cookie: cookie })).status, 401);
  });

  it('defect 6: frontend keeps no admin token in localStorage and logs out server-side', () => {
    const login = fs.readFileSync(path.join(FRONTEND, 'components', 'AdminLogin.tsx'), 'utf8');
    const app = fs.readFileSync(path.join(FRONTEND, 'App.tsx'), 'utf8');
    const matrix = fs.readFileSync(path.join(FRONTEND, 'components', 'RealSecurityMatrixPanel.tsx'), 'utf8');
    assert.ok(!/localStorage\.setItem\(\s*['"]admin_token/.test(login + app + matrix));
    assert.ok(!/localStorage\.getItem\(\s*['"]admin_token/.test(login + app + matrix));
    assert.ok(/\/api\/admin\/logout/.test(app));
    assert.ok(/enrolmentToken/.test(login) && !/checkData\.totpConfigured/.test(login));
  });

  // ── defect 7 ──────────────────────────────────────────────────────────────────────────────────────────────
  it('defect 7: admin_totp.json is written 0600 (atomic) in a 0700 dir', async () => {
    resetLimiter();
    // Enrol the second admin with a signed-in session and capture the write.
    const cookie = await loginAs(ADMIN, ADMIN_PASS, enrolledSecret);
    const r = await call('POST', '/api/admin/setup-totp', { email: ADMIN2 }, { Cookie: cookie });
    assert.strictEqual(r.status, 200, 'signed-in admin may enrol an un-enrolled admin');
    const f: any = require('fs');
    const seen: any[] = []; const origOpen = f.openSync;
    f.openSync = (p: any, fl: any, m?: any) => { seen.push({ op: 'open', p: String(p), mode: m }); return origOpen(p, fl, m); };
    try {
      const v = await call('POST', '/api/admin/verify-totp', { email: ADMIN2, code: totp(r.body.secret) });
      assert.strictEqual(v.status, 200);
    } finally { f.openSync = origOpen; }
    assertMode600(totpSecretsFile(), seen);
    if (!IS_WIN) assert.strictEqual(fs.statSync(path.dirname(totpSecretsFile())).mode & 0o777, 0o700);
    assert.ok(!/writeFileSync\(TOTP_FILE/.test(read('routes/admin-auth.ts')));
  });

  it('defect 7: writeFileAtomicSecure, store_state.json(+backup), vault, ntfy config all use 0600', () => {
    const { writeFileAtomicSecure } = require('../services/secureFile');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'r8b-'));
    const target = path.join(tmpDir, 'sub', 'state.json');
    let seen = captureModes(() => writeFileAtomicSecure(target, '{"a":1}'));
    assertMode600(target, seen);
    assert.ok(seen.some((s) => s.op === 'mkdir' && s.mode === 0o700), 'dir created 0700');
    assert.strictEqual(fs.readFileSync(target, 'utf8'), '{"a":1}');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(target)), ['state.json'], 'no temp file left behind');

    const { DataStore } = require('../services/store');
    const store = DataStore.getInstance();
    store.accounts.set('local_acc_r8b_1', { id: 'local_acc_r8b_1', localAccountId: 'local_acc_r8b_1', accountPassword: 'REDACTED_CONFIGURE_LOCALLY' });
    seen = captureModes(() => store.persistStateToDisk());
    const stateFile = path.join(process.cwd(), 'secure_storage', 'store_state.json');
    assertMode600(stateFile, seen);
    assertMode600(path.join(process.cwd(), 'secure_storage', 'store_state_backup.json'), seen);
    assert.ok(!fs.readFileSync(stateFile, 'utf8').includes('r8b-should-not-persist'));

    const { CredentialVault } = require('../services/credentialVault');
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'r8b-persist-check'; // the vault skips disk writes under NODE_ENV=test
    try {
      seen = captureModes(() => CredentialVault.getInstance().setCredentials('local_acc_r8b_2', { accountPassword: 'r8b-vault-fixture' }));
    } finally { process.env.NODE_ENV = prevEnv; }
    assertMode600(path.join(process.cwd(), 'secure_storage', 'account_credentials.enc'), seen);

    const { NtfyService } = require('../services/ntfyService');
    seen = captureModes(() => NtfyService.getInstance().updateConfig({ notifyOnWin: true }));
    assertMode600(path.join(process.cwd(), 'secure_storage', 'ntfy_config.json'), seen);

    for (const rel of ['services/credentialVault.ts', 'services/store.ts', 'services/phoneAuthWorker.ts', 'services/ntfyService.ts', 'services/giftManagerService.ts', 'routes/admin-auth.ts']) {
      assert.ok(!/fs\.writeFileSync\(/.test(read(rel)), `${rel} still has a raw fs.writeFileSync`);
    }
  });

  it('defect 7 (L9): MariaDB sync writes NULL for password and never updates the column', async () => {
    const { MariaDbSyncService } = require('../services/mariadbSync');
    const { CredentialVault } = require('../services/credentialVault');
    const { DataStore } = require('../services/store');
    const store = DataStore.getInstance();
    store.accounts.set('local_acc_r8b_db', { id: 'local_acc_r8b_db', localAccountId: 'local_acc_r8b_db', userSuppliedPhone: FIXTURE_PHONE });
    CredentialVault.getInstance().setCredentials('local_acc_r8b_db', { accountPassword: 'r8b-db-fixture-pass' });
    const db = MariaDbSyncService.getInstance() as any;
    const prev = db.pool; const queries: Array<{ sql: string; params: any }> = [];
    db.pool = { getConnection: async () => ({ query: async (sql: string, params?: any) => { queries.push({ sql, params }); return [[]]; }, release: () => {} }) };
    try { await db.syncNow(); } finally { db.pool = prev; }
    const ins = queries.filter((q) => q.sql.includes('INSERT INTO accounts'));
    assert.ok(ins.length >= 1);
    const rows: any[][] = ins.flatMap((q) => q.params?.[0] || []);
    assert.ok(rows.length >= 1);
    for (const r of rows) assert.strictEqual(r[5], null, 'password column value is NULL');
    assert.ok(!JSON.stringify(queries.map((q) => q.params)).includes('r8b-db-fixture-pass'), 'no plaintext password sent to the DB');
    assert.ok(!/password\s*=/.test(ins[0].sql.split('ON DUPLICATE KEY UPDATE')[1] || ''), 'ON DUPLICATE KEY UPDATE does not touch password');
    // DB -> vault stays fill-only (release 7): never overwrites a vault credential.
    assert.ok(!/setCredentials\(/.test(read('services/mariadbSync.ts')));
  });

  it('created_accounts.txt: PWD / PIN fields are never parsed', () => {
    const { parseCreatedAccountsPhones } = require('../services/autoRelogin');
    const text = [
      `l-1 | ${FIXTURE_PHONE} | UID:900001 | PWD:r8b-txt-secret | PIN:123456 | LINKD_AUTHENTICATED | 2026-12-01T00:00:00Z`,
      'l-2 | +99755517004 | PWD:+99912345678 | UID:900002',
    ].join('\n');
    const m: Map<string, string> = parseCreatedAccountsPhones(text);
    assert.strictEqual(m.get('900001'), FIXTURE_PHONE);
    assert.strictEqual(m.get('900002'), '+99755517004');
    assert.ok(!JSON.stringify(Array.from(m.entries())).includes('r8b-txt-secret'));
    assert.ok(!JSON.stringify(Array.from(m.entries())).includes('99912345678'));
  });

  // ── defect 8 ──────────────────────────────────────────────────────────────────────────────────────────────
  it('defect 8: no UI labels the local wallet code as a (verified) BIGO Wallet PIN', () => {
    const files = ['components/AccountProfileCenter.tsx', 'components/WalletFinanceCenter.tsx', 'components/AutoBotSection.tsx'];
    const text = files.map((f) => fs.readFileSync(path.join(FRONTEND, f), 'utf8')).join('\n');
    for (const bad of [/BIGO 6-digit Wallet PIN/i, /BIGO Wallet 6-Digit PIN/i, /verified 6-digit Wallet PIN/i, /Copied Wallet PIN/i, /Wallet PIN 🔐/, /رمز المحفظة \(Wallet PIN\)/]) {
      assert.ok(!bad.test(text), `label still present: ${bad}`);
    }
    // the backend never generates a PIN (release 7) - still true
    assert.ok(!/generateBigoWalletPin\(/.test(read('routes/api.ts')));
  });

  // ── defect 9 ──────────────────────────────────────────────────────────────────────────────────────────────
  it('defect 9: masking helper keeps only the last 2 digits; api.ts masked fields use it', () => {
    const { maskPhoneLast2, isPhoneMasked } = require('../services/phoneMask');
    assert.strictEqual(maskPhoneLast2(FIXTURE_PHONE), '****03');
    assert.strictEqual(maskPhoneLast2('55517003', '997'), '+997 ****03');
    assert.strictEqual(maskPhoneLast2('+997 555****003'), '****03');
    assert.ok(isPhoneMasked(maskPhoneLast2(FIXTURE_PHONE)));
    const api = read('routes/api.ts');
    assert.ok(!/phoneNumberMasked:\s*(jAcc|acc|a)\.userSuppliedPhone\s*\|\|/.test(api), 'raw phone assigned to a masked field');
    const { DataStore } = require('../services/store');
    const rec = DataStore.getInstance().reconcileAccountRecord({ id: 'local_acc_r8b_m', phoneNumberMasked: FIXTURE_PHONE } as any);
    assert.strictEqual(rec.phoneNumberMasked, '****03', 'legacy raw value in the masked field is masked on reconcile');
  });

  it('defect 9: /db/export-accounts is admin-only (internal secret refused), paginated, masked', async () => {
    const { DataStore } = require('../services/store');
    const store = DataStore.getInstance();
    for (let i = 0; i < 205; i++) {
      const id = `local_acc_r8b_x${i}`;
      store.accounts.set(id, { id, localAccountId: id, userSuppliedPhone: `+9975551${String(1000 + i)}`, phoneNumberMasked: `+9975551${String(1000 + i)}` });
    }
    assert.strictEqual((await call('GET', '/api/db/export-accounts')).status, 401);
    assert.strictEqual((await call('GET', '/api/db/export-accounts', undefined, { 'X-Internal-Api-Secret': INTERNAL })).status, 401, 'admin only');
    resetLimiter();
    const cookie = await loginAs(ADMIN, ADMIN_PASS, enrolledSecret);
    const r = await call('GET', '/api/db/export-accounts?limit=1000&page=1', undefined, { Cookie: cookie });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.limit, 200);
    assert.strictEqual(r.body.accounts.length, 200);
    assert.ok(r.body.total >= 205 && r.body.totalPages >= 2);
    const p2 = await call('GET', '/api/db/export-accounts?limit=200&page=2', undefined, { Cookie: cookie });
    assert.ok(p2.body.accounts.length >= 5);
    for (const a of [...r.body.accounts, ...p2.body.accounts]) {
      assert.ok(String(a.phone_number).replace(/\D/g, '').length <= 2, 'masked phone only');
    }
    assert.ok(!/\+9975551\d{4}/.test(r.text + p2.text), 'no raw fixture phone in the export');
  });

  it('defect 9: WebSocket INITIAL_STATE masks phones, strips secrets and is paginated', () => {
    const { buildInitialStatePayload, serializeInitialState, serializeBroadcast } = require('../services/wsSnapshot');
    const accounts = [0, 1, 2].map((i) => ({ id: `a${i}`, localAccountId: `a${i}`, userSuppliedPhone: `+9975551700${i}`, phoneNumberMasked: `+9975551700${i}`, accountPassword: 'REDACTED_CONFIGURE_LOCALLY' }));
    const src = { accounts, rooms: [], treasureBoxes: [], balances: [], currentRound: null, analytics: { choices: [], recommendation: null }, logs: [] };
    const p = buildInitialStatePayload(src, 2);
    assert.strictEqual(p.data.accounts.length, 2);
    assert.deepStrictEqual({ ...p.data.accountsPage, restPath: undefined }, { page: 1, pageSize: 2, total: 3, truncated: true, restPath: undefined });
    const text = serializeInitialState(src, 2);
    assert.ok(!/\+9975551700\d/.test(text), 'no raw phone in INITIAL_STATE');
    assert.ok(!text.includes('r8b-ws-secret'));
    const b = serializeBroadcast('ACCOUNT_UPDATED', accounts[0]);
    assert.ok(!/\+9975551700\d/.test(b) && !b.includes('r8b-ws-secret'));
    const idx = read('index.ts');
    assert.ok(/serializeInitialState\(/.test(idx) && /serializeBroadcast\(/.test(idx));
    assert.ok(!/accounts: Array\.from\(store\.accounts\.values\(\)\),\s*\n\s*rooms[\s\S]{0,400}JSON\.stringify\(initialPayload/.test(idx));
  });

  // ── defect 15 ─────────────────────────────────────────────────────────────────────────────────────────────
  it('defect 15: ntfy serverUrl must be on the allow-list; API rejects others; send() refuses a stored bad URL', async () => {
    const { NtfyService, isAllowedNtfyServer } = require('../services/ntfyService');
    const svc = NtfyService.getInstance();
    for (const bad of ['http://127.0.0.1:3001', 'https://evil.example', 'https://admin@example.invalid', 'file:///etc/passwd', 'https://ntfy.sh/topic?x=1', 'gopher://ntfy.sh']) {
      assert.throws(() => svc.updateConfig({ serverUrl: bad }), /allow-list|NTFY/i, bad);
    }
    assert.strictEqual(svc.getConfig().serverUrl.replace(/\/+$/, ''), 'https://ntfy.sh');
    assert.strictEqual(svc.updateConfig({ serverUrl: 'https://ntfy.sh/' }).serverUrl, 'https://ntfy.sh');
    process.env.NTFY_ALLOWED_SERVERS = 'https://ntfy.example.org';
    try {
      assert.strictEqual(isAllowedNtfyServer('https://ntfy.example.org'), true);
      assert.strictEqual(isAllowedNtfyServer('https://ntfy.sh'), false);
    } finally { delete process.env.NTFY_ALLOWED_SERVERS; }

    const cookie = await loginAs(ADMIN, ADMIN_PASS, enrolledSecret).catch(() => '');
    resetLimiter();
    const viaApi = await call('POST', '/api/ntfy/config', { serverUrl: 'https://evil.example' }, cookie ? { Cookie: cookie } : { 'X-Internal-Api-Secret': INTERNAL });
    assert.strictEqual(viaApi.status, 400);

    (svc as any).config.serverUrl = 'https://evil.example';
    (svc as any).config.enabled = true;
    const origFetch = (globalThis as any).fetch; let fetched = 0;
    (globalThis as any).fetch = async () => { fetched++; return { ok: true, status: 200, text: async () => '' }; };
    try {
      const out = await svc.send('t', 'm');
      assert.strictEqual(out.ok, false);
      assert.strictEqual(fetched, 0, 'nothing sent to a non-allowed server');
    } finally { (globalThis as any).fetch = origFetch; (svc as any).config.serverUrl = 'https://ntfy.sh'; }
  });
});
