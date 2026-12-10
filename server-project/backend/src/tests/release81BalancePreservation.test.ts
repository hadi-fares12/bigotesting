/**
 * Release 8.1: balance preservation after the R7 incident (r7-incident/ROOT_CAUSE.md, gaps G1-G4).
 *
 * G1  a null/undefined balance from Java never overwrites a known number: syncAccountsWithJava(), GET /api/accounts,
 *     POST /api/accounts/mobile-login. A fresh number (a real 0 included) still replaces a number.
 * G2  purgeUnverifiedAccounts() at restart never deletes an account (a zero-balance restored account survives a restart,
 *     also with the production-only legacy purge active); it only labels.
 * G3  the MariaDB mirror never persists a null balance over a known number: accounts.session_data is merged with the DB
 *     balance columns, and system_settings.store_walletBalances keeps the last numeric value.
 * G4  the background balance pass: fixed skip key, 30-minute per-account bound (owner trigger bypasses it), per-pass
 *     and concurrency caps, persisted emergency pause = no public web balance request for unauthenticated/restored
 *     accounts (also at startup). The request rate is measured by counting the stubbed fetch calls.
 *
 * Offline: Java, PhoneAuthWorker.verifyStoredSessionUpstream, ProfileResolver.* and the MariaDB pool are stubbed.
 * Phone-like fixtures use the unassigned country code 997. No secret is used.
 */
import { describe, it as nodeIt, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

delete process.env.DB_HOST;
delete process.env.DB_USER;

let failures = 0;
function it(name: string, fn: () => any) {
  return nodeIt(name, async () => {
    try { await fn(); } catch (e: any) { failures++; console.error(`FAIL ${name}: ${e && e.message}`); throw e; }
  });
}

const realNow = Date.now;

describe('release 8.1: balance preservation (G1-G4)', () => {
  let store: any;
  let java: any;
  let worker: any;
  let resolver: any;
  let javaResponse: any = null;
  let tmp = '';
  let server: http.Server | null = null;
  let baseUrl = '';

  // fetch counters (the public web balance requests)
  let studioCalls: string[] = [];
  let verifyCalls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r81-'));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    java = require('../services/javaServiceClient').JavaServiceClient.getInstance();
    java.getAccounts = async () => javaResponse;
    java.callJava = async () => { throw new Error('offline test: Java not reachable'); };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    worker = require('../services/phoneAuthWorker').PhoneAuthWorker;
    worker.verifyStoredSessionUpstream = async (cid: string) => { verifyCalls.push(String(cid)); return { valid: false, expired: false }; };
    worker.listStoredSessionIds = () => [];
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    resolver = require('../services/profileResolver').ProfileResolver;
    resolver.fetchLiveUserInfo = async (bigoId: string) => {
      studioCalls.push(String(bigoId));
      inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setImmediate(r));
      inFlight--;
      return { success: true, uid: Number(bigoId) || 1, bean: 5, nickname: '', avatarUrl: '', source: 'stub', verifiedAt: new Date(Date.now()).toISOString() };
    };
    resolver.discoverOfficialLiveRooms = async () => ({ status: 'NOT_VERIFIED', source: 'stub', verifiedAt: new Date().toISOString(), rooms: [] });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DataStore } = require('../services/store');
    store = DataStore.getInstance();
    store.STORAGE_FILE = path.join(tmp, 'store_state.json');

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const express = require('express');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const apiRouter = require('../routes/api').default;
    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => { baseUrl = `http://127.0.0.1:${(server!.address() as any).port}/api`; resolve(); }); });
  });

  after(async () => {
    Date.now = realNow;
    console.log(`R8.1 summary: failures=${failures}`);
    setTimeout(() => process.exit(failures > 0 ? 1 : (process.exitCode ?? 0)), 300).unref();
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  function call(method: string, p: string, body?: any): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const req = http.request(`${baseUrl}${p}`, { method, headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {} }, (res) => {
        let buf = '';
        res.on('data', (c) => { buf += c; });
        res.on('end', () => { let parsed: any = buf; try { parsed = JSON.parse(buf); } catch { /* text */ } resolve({ status: res.statusCode || 0, body: parsed }); });
      });
      req.on('error', reject);
      if (data) req.write(data);
      req.end();
    });
  }

  function restoredAccount(id: string, bigoId: string, diamonds: number | null, beans: number | null, extra: any = {}): any {
    return {
      id, localAccountId: id, bigoId, serverVerifiedBigoId: bigoId, uid: Number(bigoId),
      displayName: `Fixture ${id}`, avatarUrl: '', authType: 'MOBILE', source: 'JAVA_MOBILE_AUTH',
      authState: 'AUTHENTICATED_MOBILE', connectionStatus: 'RESTORED_UNVERIFIED',
      authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
      lbsAuthenticated: false, linkdAuthenticated: false, userCenterAuthenticated: false, isSessionValid: false, isAuthorized: false,
      diamonds, beans, ...extra,
    };
  }

  function javaContext(id: string, bigoId: string, diamonds: any, beans: any): any {
    const j: any = {
      accountId: id, localAccountId: id, bigoId, serverVerifiedBigoId: bigoId, uid: Number(bigoId),
      isAuthorized: true, isSessionValid: true, connectionStatus: 'SESSION_RESTORED_UNVERIFIED', authState: 'AUTHENTICATED_MOBILE',
      authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
      sessionVerificationState: 'RESTORED_UNVERIFIED', lbsAuthenticated: true, linkdAuthenticated: true, userCenterAuthenticated: false,
    };
    if (diamonds !== 'ABSENT') j.diamonds = diamonds;
    if (beans !== 'ABSENT') j.beans = beans;
    return j;
  }

  // ------------------------------------------------------------------ G2 (first: it replaces the store from a snapshot)
  it('G2: a zero-balance restored account survives a restart (never deleted, only labelled), also with the production purge', async () => {
    const fixture = [
      // matches the old purge predicate exactly: no positive balance, failure auth state, flags false after restore
      ['r81_zero_a', restoredAccount('r81_zero_a', '900000201', 0, 0, { authState: 'AUTHORIZATION_REQUIRED', connectionStatus: 'AUTHORIZATION REQUIRED' })],
      ['r81_zero_b', restoredAccount('r81_zero_b', '900000202', null, 0, { authState: 'SESSION_EXPIRED' })],
      ['r81_pos_c', restoredAccount('r81_pos_c', '900000203', 12, 3)],
    ];
    const write = () => fs.writeFileSync(store.STORAGE_FILE, JSON.stringify({ accounts: fixture, savedAt: '2026-12-09T10:00:00.000Z' }));
    const ids = fixture.map((f: any) => f[0]);

    write();
    assert.strictEqual(store.restoreStateFromDisk(), true, 'restore ran');
    const present = ids.filter((id: string) => store.accounts.has(id));
    console.log(`G2 test-mode restart: ${present.length}/${ids.length} accounts kept`);
    assert.deepStrictEqual(present, ids, 'every restored account is kept after restart');
    assert.strictEqual(store.accounts.get('r81_zero_a').diamonds, 0, 'the zero balance is kept as a real 0');

    // Production mode also runs purgeAllLegacyFakeData() step 5 at restore (genuine uid accounts must still survive).
    write();
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try { store.restoreStateFromDisk(); } finally { process.env.NODE_ENV = prevEnv; }
    const presentProd = ids.filter((id: string) => store.accounts.has(id));
    console.log(`G2 production-mode restart: ${presentProd.length}/${ids.length} accounts kept`);
    assert.deepStrictEqual(presentProd, ids, 'every restored account is kept after a production-mode restart');

    // It is persisted as well (the next snapshot still has all of them).
    store.persistStateToDisk();
    const persisted = JSON.parse(fs.readFileSync(store.STORAGE_FILE, 'utf8')).accounts.map((e: any) => e[0]);
    for (const id of ids) assert.ok(persisted.includes(id), `${id} persisted`);

    const labelled = store.purgeUnverifiedAccounts();
    assert.ok(labelled >= 2, `the two zero/no-balance failure-state records are labelled (got ${labelled})`);
    assert.strictEqual(store.accounts.get('r81_zero_a').restoreReviewLabel, 'UNVERIFIED_NO_POSITIVE_BALANCE_KEPT');
    assert.strictEqual(store.accounts.get('r81_pos_c').restoreReviewLabel, undefined, 'a positive balance is not labelled');
    assert.strictEqual(store.accounts.size, ids.length, 'purgeUnverifiedAccounts() deleted nothing');
  });

  // ------------------------------------------------------------------ G1
  it('G1: syncAccountsWithJava keeps a known number when Java reports null/absent; a fresh number (incl. 0) replaces it', async () => {
    const id = 'r81_sync_1';
    store.accounts.set(id, restoredAccount(id, '900000301', 50, 5));
    javaResponse = { status: 'SUCCESS', accounts: [javaContext(id, '900000301', null, 'ABSENT')] };
    await store.syncAccountsWithJava();
    let a = store.accounts.get(id);
    console.log(`G1 sync: Java null/absent -> diamonds=${a.diamonds} beans=${a.beans}`);
    assert.strictEqual(a.diamonds, 50, 'Java diamonds:null must not replace 50');
    assert.strictEqual(a.beans, 5, 'absent Java beans must not replace 5');

    javaResponse = { status: 'SUCCESS', accounts: [javaContext(id, '900000301', undefined, null)] };
    await store.syncAccountsWithJava();
    a = store.accounts.get(id);
    assert.strictEqual(a.diamonds, 50, 'Java diamonds:undefined must not replace 50');
    assert.strictEqual(a.beans, 5, 'Java beans:null must not replace 5');

    javaResponse = { status: 'SUCCESS', accounts: [javaContext(id, '900000301', 0, 9)] };
    await store.syncAccountsWithJava();
    a = store.accounts.get(id);
    assert.strictEqual(a.diamonds, 0, 'a fresh authoritative 0 replaces the number');
    assert.strictEqual(a.beans, 9, 'a fresh authoritative number replaces the number');
    assert.ok(!a.balanceFallback || a.balanceFallback.diamonds === undefined, 'no stale fallback marker on a fresh value');
  });

  it('G1: GET /api/accounts keeps a known number when Java reports null', async () => {
    const id = 'r81_get_1';
    store.accounts.set(id, restoredAccount(id, '900000401', 70, 7));
    javaResponse = { status: 'SUCCESS', accounts: [javaContext(id, '900000401', null, null)] };
    const r = await call('GET', '/accounts?fresh=1');
    assert.strictEqual(r.status, 200);
    const row = (r.body.accounts || []).find((x: any) => x.id === id);
    assert.ok(row, 'account listed');
    console.log(`G1 GET /api/accounts: response diamonds=${row.diamonds} beans=${row.beans}; store diamonds=${store.accounts.get(id).diamonds}`);
    assert.strictEqual(row.diamonds, 70, 'response keeps 70');
    assert.strictEqual(row.beans, 7, 'response keeps 7');
    assert.strictEqual(store.accounts.get(id).diamonds, 70, 'store keeps 70');
    assert.strictEqual(store.accounts.get(id).beans, 7, 'store keeps 7');

    javaResponse = { status: 'SUCCESS', accounts: [javaContext(id, '900000401', 71, 0)] };
    const r2 = await call('GET', '/accounts?fresh=1');
    const row2 = (r2.body.accounts || []).find((x: any) => x.id === id);
    assert.strictEqual(row2.diamonds, 71, 'a fresh Java number replaces it');
    assert.strictEqual(row2.beans, 0, 'a fresh Java 0 replaces it');
  });

  it('G1: POST /api/accounts/mobile-login (Java login result without balances) keeps the known numbers', async () => {
    const id = 'r81_login_1';
    store.accounts.set(id, restoredAccount(id, '900000501', 321, 4));
    const savedLogin = java.mobileLogin;
    java.mobileLogin = async () => ({
      success: true, state: 'AUTHENTICATED_MOBILE', resCode: 0,
      account: { id, localAccountId: id, serverVerifiedBigoId: '900000501', authState: 'AUTHENTICATED_MOBILE', isSessionValid: true, lbsAuthenticated: true, linkdAuthenticated: true },
    });
    try {
      const r = await call('POST', '/accounts/mobile-login', { countryCode: '997', phoneNumber: '5550001', password: 'r81-dummy-not-a-secret' });
      assert.ok(r.status < 500, `route answered (${r.status})`);
    } finally { java.mobileLogin = savedLogin; }
    const a = store.accounts.get(id);
    console.log(`G1 mobile-login: diamonds=${a && a.diamonds} beans=${a && a.beans}`);
    assert.ok(a, 'account still present');
    assert.strictEqual(a.diamonds, 321, 'login result without diamonds keeps 321');
    assert.strictEqual(a.beans, 4, 'login result without beans keeps 4');
  });

  // ------------------------------------------------------------------ G3
  function fakePool(opts: { dbRows: any[]; prevWallets: any; failBalanceSelect?: boolean }) {
    const captured: { accountRows: any[]; settings: Map<string, string>; queries: string[] } = { accountRows: [], settings: new Map(), queries: [] };
    const conn = {
      query: async (sql: string, params?: any) => {
        captured.queries.push(sql.replace(/\s+/g, ' ').trim().slice(0, 60));
        if (/^SELECT id, password, wallet_code FROM accounts/.test(sql.trim())) return [[]];
        if (/^SELECT id, diamonds, beans FROM accounts/.test(sql.trim())) {
          if (opts.failBalanceSelect) throw new Error('simulated read failure');
          return [opts.dbRows];
        }
        if (/^SELECT value_data FROM system_settings/.test(sql.trim())) {
          return [opts.prevWallets === undefined ? [] : [{ value_data: JSON.stringify(opts.prevWallets) }]];
        }
        if (/^INSERT INTO accounts/.test(sql.trim())) { captured.accountRows.push(...params[0]); return [{}]; }
        if (/^INSERT INTO system_settings/.test(sql.trim())) { captured.settings.set(params[0], params[1]); return [{}]; }
        return [[]];
      },
      release: () => {},
    };
    return { pool: { getConnection: async () => conn }, captured };
  }

  it('G3: session_data and store_walletBalances never persist null over a known number', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { MariaDbSyncService } = require('../services/mariadbSync');
    const svc: any = MariaDbSyncService.getInstance();
    const savedAccounts = store.accounts;
    const savedWallets = store.walletBalances;
    try {
      store.accounts = new Map<string, any>([
        ['r81_db_1', restoredAccount('r81_db_1', '900000601', null, null)],   // store null, DB numeric
        ['r81_db_2', restoredAccount('r81_db_2', '900000602', 8, 0)],          // store numeric (fresh)
        ['r81_db_3', restoredAccount('r81_db_3', '900000603', null, null)],    // nothing known anywhere
      ]);
      store.walletBalances = new Map<string, any>([
        ['900000601_DIAMONDS', { id: '900000601_DIAMONDS', bigoId: '900000601', currency: 'DIAMONDS', balance: null, externalStatus: 'AUTHORIZATION_REQUIRED', displayValue: 'REAL WALLET BALANCE UNAVAILABLE' }],
        ['900000602_DIAMONDS', { id: '900000602_DIAMONDS', bigoId: '900000602', currency: 'DIAMONDS', balance: 8, externalStatus: 'LIVE_VERIFIED' }],
      ]);
      const prevWallets = [
        ['900000601_DIAMONDS', { id: '900000601_DIAMONDS', bigoId: '900000601', currency: 'DIAMONDS', balance: 42, externalStatus: 'AUTHORIZATION_REQUIRED', displayValue: '42 DIAMONDS (LAST RECORDED)' }],
        ['900000601_BEANS', { id: '900000601_BEANS', bigoId: '900000601', currency: 'BEANS', balance: 6, externalStatus: 'AUTHORIZATION_REQUIRED' }],
        ['900000602_DIAMONDS', { id: '900000602_DIAMONDS', bigoId: '900000602', currency: 'DIAMONDS', balance: 7, externalStatus: 'LIVE_VERIFIED' }],
      ];
      const { pool, captured } = fakePool({
        dbRows: [{ id: 'r81_db_1', diamonds: 42, beans: '6' }, { id: 'r81_db_2', diamonds: 7, beans: 1 }, { id: 'r81_db_3', diamonds: null, beans: null }],
        prevWallets,
      });
      svc.pool = pool; svc.running = false;
      const st = await svc.syncNow();
      assert.strictEqual(st.lastError, null, `sync ok (${st.lastError})`);
      const byId = new Map<string, any>(captured.accountRows.map((r: any[]) => [r[0], r]));
      const sd = (id: string) => JSON.parse(byId.get(id)[17]);
      console.log(`G3 session_data: db_1 diamonds=${sd('r81_db_1').diamonds} beans=${sd('r81_db_1').beans}; db_2 diamonds=${sd('r81_db_2').diamonds} beans=${sd('r81_db_2').beans}; db_3 diamonds=${sd('r81_db_3').diamonds}`);
      assert.strictEqual(sd('r81_db_1').diamonds, 42, 'session_data takes the DB column number, not null');
      assert.strictEqual(sd('r81_db_1').beans, 6, 'session_data takes the DB column number (DECIMAL string coerced), not null');
      assert.strictEqual(sd('r81_db_2').diamonds, 8, 'a fresh store number wins');
      assert.strictEqual(sd('r81_db_2').beans, 0, 'a fresh store 0 wins');
      assert.strictEqual(sd('r81_db_3').diamonds, null, 'null only when no number is known anywhere');
      assert.strictEqual(byId.get('r81_db_1')[13], null, 'the column upsert still sends NULL (COALESCE keeps the column)');

      const wb = new Map<string, any>(JSON.parse(captured.settings.get('store_walletBalances') as string));
      console.log(`G3 store_walletBalances: 601_DIAMONDS=${wb.get('900000601_DIAMONDS')?.balance} 601_BEANS=${wb.get('900000601_BEANS')?.balance} 602_DIAMONDS=${wb.get('900000602_DIAMONDS')?.balance}`);
      assert.strictEqual(wb.get('900000601_DIAMONDS').balance, 42, 'null entry keeps the last numeric mirror value');
      assert.notStrictEqual(wb.get('900000601_DIAMONDS').externalStatus, 'LIVE_VERIFIED', 'never promoted');
      assert.strictEqual(wb.get('900000601_BEANS')?.balance, 6, 'a numeric entry missing from memory is carried over');
      assert.strictEqual(wb.get('900000602_DIAMONDS').balance, 8, 'a fresh number replaces the old one');
      const numeric = (arr: any[]) => arr.filter((e: any) => typeof e[1]?.balance === 'number').length;
      assert.ok(numeric(Array.from(wb.entries())) >= numeric(prevWallets), 'the numeric count does not fall');

      // If the DB balances cannot be read, nothing is written (no blind session_data write).
      const f = fakePool({ dbRows: [], prevWallets, failBalanceSelect: true });
      svc.pool = f.pool; svc.running = false;
      await svc.syncNow();
      assert.strictEqual(f.captured.accountRows.length, 0, 'no account upsert without the DB balance read');
    } finally {
      svc.pool = null; svc.running = false;
      store.accounts = savedAccounts;
      store.walletBalances = savedWallets;
    }
  });

  // ------------------------------------------------------------------ G4
  let seedBase = 910000000;
  function seedAccounts(n: number, prefix: string): string[] {
    store.accounts.clear();
    store.walletBalances.clear();
    const bigoIds: string[] = [];
    const base = seedBase; seedBase += 10000; // fresh bigoIds per test: no attempt history carried between tests
    for (let i = 0; i < n; i++) {
      const b = String(base + i);
      bigoIds.push(b);
      store.accounts.set(`${prefix}_${i}`, restoredAccount(`${prefix}_${i}`, b, i % 3 === 0 ? 0 : 10 + i, i % 4 === 0 ? 0 : 1 + i));
    }
    return bigoIds;
  }
  function resetCounters() { studioCalls = []; verifyCalls = []; inFlight = 0; maxInFlight = 0; }

  it('G4: measured rate - 1113 accounts, one hour of 2-minute passes (30 passes)', async () => {
    const N = 1113;
    seedAccounts(N, 'r81_rate');
    store.providerSafetyCheck = async () => ({ allowed: true, reason: null });
    const savedPersist = store.persistStateToDisk;
    store.persistStateToDisk = () => {};
    resetCounters();
    let fake = realNow.call(Date);
    Date.now = () => fake;
    const perPass: number[] = [];
    const perAccountTimes = new Map<string, number[]>();
    try {
      for (let p = 0; p < 30; p++) {
        const before = studioCalls.length;
        await store.refreshLiveBalances();
        for (const b of studioCalls.slice(before)) { const t = perAccountTimes.get(b) || []; t.push(fake); perAccountTimes.set(b, t); }
        perPass.push(studioCalls.length - before);
        fake += 120_000;
      }
    } finally {
      Date.now = realNow;
      store.persistStateToDisk = savedPersist;
    }
    const total = studioCalls.length;
    let minGapMs = Infinity;
    for (const ts of perAccountTimes.values()) for (let i = 1; i < ts.length; i++) minGapMs = Math.min(minGapMs, ts[i] - ts[i - 1]);
    const maxPerAccount = Math.max(0, ...Array.from(perAccountTimes.values()).map((t) => t.length));
    console.log(`G4 measured: accounts=${N} passes=30 (60 min) public studio fetches=${total} (unbounded code: ${N} per pass = ${N * 30}/h) `
      + `max_per_pass=${Math.max(...perPass)} max_in_flight=${maxInFlight} max_per_account_per_hour=${maxPerAccount} `
      + `min_gap_same_account_min=${minGapMs === Infinity ? 'n/a' : minGapMs / 60_000} upstream_session_checks=${verifyCalls.length}`);
    assert.ok(Math.max(...perPass) <= 25, `per-pass cap 25 (got ${Math.max(...perPass)})`);
    assert.ok(maxInFlight <= 3, `concurrency cap 3 (got ${maxInFlight})`);
    assert.ok(total <= 30 * 25, `at most 750 requests per hour (got ${total})`);
    assert.ok(minGapMs >= 30 * 60_000, `same account at most once per 30 min (min gap ${minGapMs / 60_000} min)`);
    // the balances were not touched by the bounded pass
    for (const [, a] of store.accounts) assert.strictEqual(typeof a.diamonds, 'number');
  });

  it('G4: measured per-account bound - 20 accounts, one hour of 2-minute passes: each at most once per 30 min', async () => {
    const N = 20;
    seedAccounts(N, 'r81_bound');
    store.providerSafetyCheck = async () => ({ allowed: true, reason: null });
    resetCounters();
    let fake = realNow.call(Date);
    Date.now = () => fake;
    const times = new Map<string, number[]>();
    try {
      for (let p = 0; p < 30; p++) {
        const before = studioCalls.length;
        await store.refreshLiveBalances();
        for (const b of studioCalls.slice(before)) { const t = times.get(b) || []; t.push(fake); times.set(b, t); }
        fake += 120_000;
      }
    } finally { Date.now = realNow; }
    let minGapMs = Infinity;
    for (const ts of times.values()) for (let i = 1; i < ts.length; i++) minGapMs = Math.min(minGapMs, ts[i] - ts[i - 1]);
    const perAccount = Array.from(times.values()).map((t) => t.length);
    console.log(`G4 measured bound: accounts=${N} passes=30 fetches=${studioCalls.length} (unbounded code: ${N * 30}) per_account_per_hour=${Math.min(...perAccount)}..${Math.max(...perAccount)} min_gap_min=${minGapMs / 60_000}`);
    assert.strictEqual(times.size, N, 'every account refreshed');
    assert.ok(Math.max(...perAccount) <= 2, 'at most 2 per account per hour');
    assert.ok(minGapMs >= 30 * 60_000, `min gap >= 30 min (got ${minGapMs / 60_000})`);
  });

  it('G4: the fixed skip key - a second pass 2 minutes later sends no request for accounts just refreshed', async () => {
    seedAccounts(10, 'r81_key');
    store.providerSafetyCheck = async () => ({ allowed: true, reason: null });
    resetCounters();
    let fake = realNow.call(Date);
    Date.now = () => fake;
    try {
      await store.refreshLiveBalances();
      const first = studioCalls.length;
      fake += 120_000;
      await store.refreshLiveBalances();
      const second = studioCalls.length - first;
      console.log(`G4 skip key: pass1=${first} pass2=${second}`);
      assert.strictEqual(first, 10, 'first pass refreshes the 10 accounts');
      assert.strictEqual(second, 0, 'second pass skips them (key `${bigoId}_STUDIO_BEANS` / attempt time)');
      // owner trigger bypasses the 30-minute bound (still capped)
      fake += 120_000;
      await store.refreshLiveBalances({ ownerTriggered: true });
      const third = studioCalls.length - first - second;
      console.log(`G4 owner-triggered pass: ${third}`);
      assert.strictEqual(third, 10, 'an owner-triggered pass refreshes them again');
    } finally { Date.now = realNow; }
  });

  it('G4: persisted emergency pause - no public web balance request for restored/unauthenticated accounts; values kept', async () => {
    const bigoIds = seedAccounts(40, 'r81_pause');
    const snapshot = new Map<string, [any, any]>(Array.from(store.accounts.entries()).map(([k, a]: any) => [k, [a.diamonds, a.beans]]));
    store.providerSafetyCheck = async () => ({ allowed: false, reason: 'PERSISTED_EMERGENCY_PAUSE' });
    resetCounters();
    await store.refreshLiveBalances();
    await store.refreshLiveBalances({ ownerTriggered: true });
    console.log(`G4 pause: studio fetches=${studioCalls.length} session checks=${verifyCalls.length} for ${bigoIds.length} restored accounts`);
    assert.strictEqual(studioCalls.length, 0, 'no public studio request while paused');
    assert.strictEqual(verifyCalls.length, 0, 'no web usercenter request while paused');
    for (const [k, [d, b]] of snapshot) {
      assert.strictEqual(store.accounts.get(k).diamonds, d, `${k} diamonds kept`);
      assert.strictEqual(store.accounts.get(k).beans, b, `${k} beans kept`);
    }
    // fail closed: an unreadable gate counts as paused
    store.providerSafetyCheck = async () => { throw new Error('unreadable'); };
    await store.refreshLiveBalances({ ownerTriggered: true });
    assert.strictEqual(studioCalls.length, 0, 'no request when the safety status is unreadable');

    // Flags alone are not authentication: a Linkd login with a timed-out ack (release-9 LOGIN_ACK_TIMEOUT) is skipped
    // while paused. Release 8.1 QA: a live-authenticated record is skipped too - pause on = 0 public requests.
    const [ackTimeoutB, liveB] = seedAccounts(2, 'r81_pause_flags');
    const ackTimeout = Array.from(store.accounts.values()).find((a: any) => a.bigoId === ackTimeoutB) as any;
    Object.assign(ackTimeout, { linkdAuthenticated: true, authenticationSessionStatus: 'AUTHENTICATED', linkdConnectionStatus: 'LOGIN_UNCONFIRMED', connectionStatus: 'LINKD_AUTHENTICATED', sessionVerificationState: 'LOGIN_ACK_TIMEOUT' });
    const live = Array.from(store.accounts.values()).find((a: any) => a.bigoId === liveB) as any;
    Object.assign(live, { linkdAuthenticated: true, authenticationSessionStatus: 'AUTHENTICATED_VERIFIED', linkdConnectionStatus: 'CONNECTED_VERIFIED', connectionStatus: 'LINKD_AUTHENTICATED', sessionVerificationState: 'VERIFIED' });
    store.providerSafetyCheck = async () => ({ allowed: false, reason: 'PERSISTED_EMERGENCY_PAUSE' });
    resetCounters();
    await store.refreshLiveBalances();
    console.log(`G4 pause flags: ack-timeout fetched=${studioCalls.includes(ackTimeoutB)} live-authenticated fetched=${studioCalls.includes(liveB)}`);
    assert.strictEqual(studioCalls.includes(ackTimeoutB), false, 'an unconfirmed (LOGIN_ACK_TIMEOUT) login is not refreshed while paused');
    assert.strictEqual(studioCalls.includes(liveB), false, 'release 8.1 QA: a live-authenticated account is not refreshed while paused either (0 public requests)');
    assert.strictEqual(studioCalls.length + verifyCalls.length, 0, 'release 8.1 QA: 0 public requests while paused');
  });

  it('G4: startup while paused sends no web balance request for stored sessions, and still registers them', async () => {
    seedAccounts(3, 'r81_boot');
    store.providerSafetyCheck = async () => ({ allowed: false, reason: 'PERSISTED_EMERGENCY_PAUSE' });
    worker.listStoredSessionIds = () => [String(seedBase - 10000), String(seedBase - 9999), '930000009'];
    const savedSync = store.syncAccountsWithJava;
    store.syncAccountsWithJava = async () => {};
    resetCounters();
    try {
      await store.initializeRealUpstreamState();
      await new Promise((r) => setTimeout(r, 50)); // let the background refresh pass finish
    } finally {
      worker.listStoredSessionIds = () => [];
      store.syncAccountsWithJava = savedSync;
    }
    console.log(`G4 startup paused: studio fetches=${studioCalls.length} session checks=${verifyCalls.length}`);
    assert.strictEqual(studioCalls.length + verifyCalls.length, 0, 'no web request at startup while paused');
    assert.ok(Array.from(store.accounts.values()).some((a: any) => a.bigoId === '930000009'), 'a stored session without a record is still registered');
  });
});
