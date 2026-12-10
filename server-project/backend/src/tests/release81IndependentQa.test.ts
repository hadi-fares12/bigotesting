/**
 * Release 8.1 independent QA: defects found in review (each subtest fails on the author's 8.1 and passes after the QA
 * fixes), plus a characterization of the production restart sequence.
 *
 * Q1  G4: pause on (or safety status unreadable) = 0 public requests, live-authenticated accounts included.
 * Q2  GET /api/accounts on a partial Java load keeps every account, in memory and in the snapshot (label only).
 * Q3  syncAccountsWithJava never deletes a Node account for a synthetic / no-uid-no-session Java context (label only).
 * Q4  purgeAllLegacyFakeData (production restore) never deletes; provable fixtures are labelled and hidden.
 * Q5  the wallet mirror never labels a preserved / carried-over value LIVE_VERIFIED.
 * Q6  mariadbSync writes nothing when the DB balance read returns no row list.
 * C1  characterization: restoreMissingAccountsFromDb ("[MariaDB] Restored N account(s)") does NOT refill an existing
 *     account's null balance; it only re-adds missing accounts.
 * C2  characterization: production restart simulation (all-null snapshot, Java numbers for most accounts, pause on,
 *     5 refresh passes, 2 mirror syncs) - the store/DB/session_data picture expected 10 minutes after the deploy.
 * C3  session_data carries no password / wallet-code key (and reports whether a phone field is present).
 *
 * Offline: Java, PhoneAuthWorker, ProfileResolver and the MariaDB pool are stubbed. Phone-like fixtures use +997.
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

describe('release 8.1 independent QA', () => {
  let store: any;
  let java: any;
  let worker: any;
  let resolver: any;
  let javaResponse: any = null;
  let tmp = '';
  let server: http.Server | null = null;
  let baseUrl = '';
  let studioCalls: string[] = [];
  let verifyCalls: string[] = [];

  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r81qa-'));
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
      return { success: true, uid: Number(bigoId) || 1, bean: 5, nickname: '', avatarUrl: '', source: 'stub', verifiedAt: new Date().toISOString() };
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
    console.log(`R8.1 QA summary: failures=${failures}`);
    setTimeout(() => process.exit(failures > 0 ? 1 : (process.exitCode ?? 0)), 300).unref();
    if (server) await new Promise<void>((r) => server!.close(() => r()));
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  function call(method: string, p: string): Promise<{ status: number; body: any }> {
    return new Promise((resolve, reject) => {
      const req = http.request(`${baseUrl}${p}`, { method }, (res) => {
        let buf = '';
        res.on('data', (c) => { buf += c; });
        res.on('end', () => { let parsed: any = buf; try { parsed = JSON.parse(buf); } catch { /* text */ } resolve({ status: res.statusCode || 0, body: parsed }); });
      });
      req.on('error', reject);
      req.end();
    });
  }

  function acct(id: string, bigoId: string, diamonds: number | null, beans: number | null, extra: any = {}): any {
    return {
      id, localAccountId: id, bigoId, serverVerifiedBigoId: bigoId, uid: Number(bigoId) || undefined,
      displayName: `QA ${id}`, avatarUrl: '/logo.png', authType: 'MOBILE', source: 'JAVA_MOBILE_AUTH',
      authState: 'AUTHENTICATED_MOBILE', connectionStatus: 'RESTORED_UNVERIFIED',
      authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
      lbsAuthenticated: false, linkdAuthenticated: false, userCenterAuthenticated: false, isSessionValid: false, isAuthorized: false,
      publicStudioBeans: 0, diamonds, beans, ...extra,
    };
  }
  function javaCtx(id: string, bigoId: string, diamonds: any, beans: any, extra: any = {}): any {
    return {
      accountId: id, localAccountId: id, bigoId, serverVerifiedBigoId: bigoId, uid: Number(bigoId) || 0,
      isAuthorized: true, isSessionValid: true, connectionStatus: 'SESSION_RESTORED_UNVERIFIED', authState: 'AUTHENTICATED_MOBILE',
      authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
      sessionVerificationState: 'RESTORED_UNVERIFIED', lbsAuthenticated: true, linkdAuthenticated: false, userCenterAuthenticated: false,
      diamonds, beans, ...extra,
    };
  }
  function persistedIds(): string[] {
    store.persistStateToDisk();
    return JSON.parse(fs.readFileSync(store.STORAGE_FILE, 'utf8')).accounts.map((e: any) => e[0]);
  }
  function restoreProduction(entries: Array<[string, any]>) {
    fs.writeFileSync(store.STORAGE_FILE, JSON.stringify({ accounts: entries, savedAt: '2026-12-09T10:00:00.000Z' }));
    const prev = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      assert.strictEqual(store.restoreStateFromDisk(), true, 'restore ran');
      store.purgeAllLegacyFakeData(); // the constructor runs it a second time
    } finally { process.env.NODE_ENV = prev; }
  }

  // ------------------------------------------------------------------ Q1
  it('Q1 G4: emergency pause / unreadable safety status = 0 public requests, live-authenticated accounts included', async () => {
    store.accounts.clear(); store.walletBalances.clear();
    store.accounts.set('qa_live', acct('qa_live', '940000001', 5, 1, {
      linkdAuthenticated: true, userCenterAuthenticated: true, isSessionValid: true, connectionStatus: 'LINKD_AUTHENTICATED',
      authenticationSessionStatus: 'AUTHENTICATED_VERIFIED', linkdConnectionStatus: 'CONNECTED_VERIFIED', sessionVerificationState: 'VERIFIED',
    }));
    store.accounts.set('qa_restored', acct('qa_restored', '940000002', 7, 2));
    studioCalls = []; verifyCalls = [];
    store.providerSafetyCheck = async () => ({ allowed: false, reason: 'PERSISTED_EMERGENCY_PAUSE' });
    await store.refreshLiveBalances();
    await store.refreshLiveBalances({ ownerTriggered: true });
    store.providerSafetyCheck = async () => { throw new Error('unreadable'); };
    await store.refreshLiveBalances({ ownerTriggered: true });
    console.log(`Q1 paused: studio=${studioCalls.length} usercenter=${verifyCalls.length}`);
    assert.strictEqual(studioCalls.length + verifyCalls.length, 0, 'no public request at all while paused / unreadable');
    assert.strictEqual(store.accounts.get('qa_live').diamonds, 5);
    assert.strictEqual(store.accounts.get('qa_restored').diamonds, 7);
    // gate open: the same pass does send (the cap and interval apply)
    store.providerSafetyCheck = async () => ({ allowed: true, reason: null });
    await store.refreshLiveBalances();
    assert.ok(studioCalls.length >= 2, 'gate open: both accounts are refreshed');
  });

  // ------------------------------------------------------------------ Q2
  it('Q2: GET /api/accounts with a partial Java load drops no account from the store or its snapshot', async () => {
    store.accounts.clear();
    const ids = ['local_acc_qa_1', 'local_acc_qa_2', 'google_qa_3', 'social_qa_4', 'local_acc_qa_5'];
    ids.forEach((id, i) => store.accounts.set(id, acct(id, String(941000000 + i), 10 + i, i)));
    javaResponse = { status: 'SUCCESS', accounts: [javaCtx('local_acc_qa_1', '941000000', 10, 0)] }; // Java loaded 1 of 5
    const r = await call('GET', '/accounts?fresh=1');
    assert.strictEqual(r.status, 200);
    const present = ids.filter((id) => store.accounts.has(id));
    const snap = persistedIds();
    const inSnap = ids.filter((id) => snap.includes(id));
    console.log(`Q2 partial Java load (1/5): store kept ${present.length}/5, snapshot kept ${inSnap.length}/5, listed ${(r.body.accounts || []).filter((a: any) => ids.includes(a.id)).length}/5`);
    assert.deepStrictEqual(present, ids, 'every account stays in the store');
    assert.deepStrictEqual(inSnap, ids, 'every account stays in the snapshot');
    assert.strictEqual(store.accounts.get('google_qa_3').javaPruneLabel, 'NOT_RETURNED_BY_JAVA_KEPT', 'labelled');
    assert.strictEqual(store.accounts.get('local_acc_qa_1').javaPruneLabel, undefined, 'returned account not labelled');
    assert.strictEqual(store.accounts.get('google_qa_3').diamonds, 12, 'balance untouched');
    // Java returns everything again: the label is cleared
    javaResponse = { status: 'SUCCESS', accounts: ids.map((id, i) => javaCtx(id, String(941000000 + i), 10 + i, i)) };
    await call('GET', '/accounts?fresh=1');
    assert.strictEqual(store.accounts.get('google_qa_3').javaPruneLabel, undefined, 'label cleared once Java returns it');
  });

  // ------------------------------------------------------------------ Q3
  it('Q3: syncAccountsWithJava keeps (labels) a Node account whose Java context is synthetic or has no uid/session', async () => {
    store.accounts.clear();
    store.accounts.set('local_acc_qa_s1', acct('local_acc_qa_s1', '942000001', 3, 1));
    store.accounts.set('local_acc_qa_s2', acct('local_acc_qa_s2', '942000002', 4, 0));
    javaResponse = { status: 'SUCCESS', accounts: [
      javaCtx('local_acc_qa_s1', '942000001', 3, 1, { source: 'SYNTHETIC_SCALE_TEST' }),
      javaCtx('local_acc_qa_s2', '', null, null, { uid: 0, serverVerifiedBigoId: '', isSessionValid: false, lbsAuthenticated: false }),
    ] };
    await store.syncAccountsWithJava();
    console.log(`Q3 java sync: kept=${['local_acc_qa_s1', 'local_acc_qa_s2'].filter((i) => store.accounts.has(i)).length}/2`);
    assert.ok(store.accounts.has('local_acc_qa_s1'), 'not deleted (synthetic Java context)');
    assert.ok(store.accounts.has('local_acc_qa_s2'), 'not deleted (no uid / no session Java context)');
    assert.strictEqual(store.accounts.get('local_acc_qa_s2').diamonds, 4, 'record unchanged');
    assert.ok(persistedIds().includes('local_acc_qa_s2'), 'kept in the snapshot');
    assert.strictEqual(store.accounts.get('local_acc_qa_s2').javaSyncLabel, 'JAVA_NO_GENUINE_UID_NO_SESSION_KEPT');
  });

  // ------------------------------------------------------------------ Q4
  it('Q4: a production restore deletes no account (purgeAllLegacyFakeData labels; only provable fixtures are hidden)', async () => {
    const entries: Array<[string, any]> = [
      ['google_qa_g1', acct('google_qa_g1', '943000001', 9, 2, { isSessionValid: true, userCenterAuthenticated: true })], // real Google-linked
      ['local_acc_qa_nouid', acct('local_acc_qa_nouid', '358457001', 0, 0)],  // uid prefix the old predicate calls "not genuine"
      ['local_acc_qa_real', acct('local_acc_qa_real', '943000003', 1, 1)],
      ['synth_acc_qa_9', acct('synth_acc_qa_9', '920000009', 3, 3, { source: 'SYNTHETIC_SCALE_TEST', externalStatus: 'LIVE_VERIFIED' })],
      ['local_acc_qa_fx', acct('local_acc_qa_fx', 'bigo_0042', 0, 0, { verificationEndpoint: 'isolated_test_fixture' })],
    ];
    const ids = entries.map((e) => e[0]);
    restoreProduction(entries);
    const present = ids.filter((id) => store.accounts.has(id));
    const snap = persistedIds();
    console.log(`Q4 production restore: store kept ${present.length}/${ids.length}, snapshot kept ${ids.filter((i) => snap.includes(i)).length}/${ids.length}`);
    assert.deepStrictEqual(present, ids, 'no account deleted at a production restore');
    for (const id of ids) assert.ok(snap.includes(id), `${id} in the snapshot`);
    assert.strictEqual(store.accounts.get('google_qa_g1').diamonds, 9);
    assert.strictEqual(store.accounts.get('google_qa_g1').legacyPurgeLabel, 'GOOGLE_SESSION_NOT_VALID_KEPT');
    assert.strictEqual(store.accounts.get('local_acc_qa_nouid').legacyPurgeLabel, 'NO_GENUINE_UID_NO_SESSION_KEPT');
    assert.strictEqual(store.accounts.get('local_acc_qa_real').legacyPurgeLabel, undefined);
    assert.strictEqual(store.accounts.get('synth_acc_qa_9').legacyPurgeLabel, 'SYNTHETIC_SCALE_TEST_FIXTURE');
    assert.strictEqual(store.accounts.get('local_acc_qa_fx').legacyPurgeLabel, 'ISOLATED_TEST_FIXTURE');
    // hidden fixtures: not listed, not refreshed; real (labelled) accounts are listed
    javaResponse = null;
    const r = await call('GET', '/accounts');
    const listed = (r.body.accounts || []).map((a: any) => a.id);
    assert.ok(listed.includes('google_qa_g1') && listed.includes('local_acc_qa_nouid'), 'labelled real accounts stay listed');
    assert.ok(!listed.includes('synth_acc_qa_9') && !listed.includes('local_acc_qa_fx'), 'fixtures are hidden from the list');
    store.providerSafetyCheck = async () => ({ allowed: true, reason: null });
    studioCalls = [];
    await store.refreshLiveBalances({ ownerTriggered: true });
    assert.ok(!studioCalls.includes('920000009') && !studioCalls.includes('bigo_0042'), 'fixtures are never refreshed');
  });

  // ------------------------------------------------------------------ Q5
  it('Q5: the wallet mirror never labels a preserved or carried-over value LIVE_VERIFIED', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { mergeWalletBalanceSnapshot } = require('../services/balancePreservation');
    const prev = [
      ['1_DIAMONDS', { currency: 'DIAMONDS', balance: 11, externalStatus: 'LIVE_VERIFIED' }],
      ['2_DIAMONDS', { currency: 'DIAMONDS', balance: 22, externalStatus: 'LIVE_VERIFIED' }],
    ];
    const current: Array<[string, any]> = [['1_DIAMONDS', { currency: 'DIAMONDS', balance: null }]]; // no externalStatus
    const out = new Map<string, any>(mergeWalletBalanceSnapshot(current, prev).entries);
    console.log(`Q5 mirror: preserved=${out.get('1_DIAMONDS').externalStatus} carried=${out.get('2_DIAMONDS').externalStatus}`);
    assert.strictEqual(out.get('1_DIAMONDS').balance, 11);
    assert.notStrictEqual(out.get('1_DIAMONDS').externalStatus, 'LIVE_VERIFIED', 'preserved value not LIVE_VERIFIED');
    assert.strictEqual(out.get('2_DIAMONDS').balance, 22, 'carried over');
    assert.notStrictEqual(out.get('2_DIAMONDS').externalStatus, 'LIVE_VERIFIED', 'carried-over value not LIVE_VERIFIED');
  });

  // ------------------------------------------------------------------ fake MariaDB
  function fakeDb(opts: { rows: any[]; balanceRead?: 'ok' | 'throw' | 'nonarray'; prevWallets?: any }) {
    const cap = { upserts: [] as any[], settings: new Map<string, string>(), selects: 0 };
    const conn = {
      query: async (sql: string, params?: any) => {
        const s = sql.trim();
        if (/^SELECT id, password, wallet_code FROM accounts WHERE/.test(s)) return [[]];
        if (/^SELECT id, diamonds, beans FROM accounts/.test(s)) {
          cap.selects++;
          if (opts.balanceRead === 'throw') throw new Error('simulated read failure');
          if (opts.balanceRead === 'nonarray') return [undefined];
          return [opts.rows.map((r) => ({ id: r.id, diamonds: r.diamonds, beans: r.beans }))];
        }
        if (/^SELECT id, phone_number/.test(s)) return [opts.rows];
        if (/^SELECT value_data FROM system_settings/.test(s)) return [opts.prevWallets === undefined ? [] : [{ value_data: JSON.stringify(opts.prevWallets) }]];
        if (/^INSERT INTO accounts/.test(s)) {
          for (const row of params[0]) {
            cap.upserts.push(row);
            const db = opts.rows.find((r) => r.id === row[0]);
            if (db) { if (row[13] !== null) db.diamonds = row[13]; if (row[14] !== null) db.beans = row[14]; db.session_data = row[17]; }
            else opts.rows.push({ id: row[0], diamonds: row[13], beans: row[14], session_data: row[17] });
          }
          return [{}];
        }
        if (/^INSERT INTO system_settings/.test(s)) { cap.settings.set(params[0], params[1]); return [{}]; }
        return [[]];
      },
      release: () => {},
    };
    return { pool: { getConnection: async () => conn }, cap };
  }

  // ------------------------------------------------------------------ Q6
  it('Q6: mariadbSync writes nothing when the DB balance read fails or returns no row list', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const svc: any = require('../services/mariadbSync').MariaDbSyncService.getInstance();
    store.accounts.clear();
    store.accounts.set('local_acc_qa_m1', acct('local_acc_qa_m1', '944000001', null, null));
    try {
      for (const mode of ['throw', 'nonarray'] as const) {
        const f = fakeDb({ rows: [{ id: 'local_acc_qa_m1', diamonds: 5, beans: 1, session_data: '{"diamonds":5,"beans":1}' }], balanceRead: mode });
        svc.pool = f.pool; svc.running = false;
        await svc.syncNow();
        console.log(`Q6 balance read ${mode}: account upserts=${f.cap.upserts.length} settings writes=${f.cap.settings.size}`);
        assert.strictEqual(f.cap.upserts.length, 0, `no account upsert (${mode})`);
        assert.strictEqual(f.cap.settings.size, 0, `no settings write (${mode})`);
      }
    } finally { svc.pool = null; svc.running = false; }
  });

  // ------------------------------------------------------------------ C1
  it('C1 (characterization): "[MariaDB] Restored N account(s)" re-adds missing accounts only; it does not refill a null balance', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const svc: any = require('../services/mariadbSync').MariaDbSyncService.getInstance();
    store.accounts.clear();
    store.accounts.set('local_acc_qa_c1', acct('local_acc_qa_c1', '945000001', null, null));
    const f = fakeDb({ rows: [
      { id: 'local_acc_qa_c1', phone_number: null, bigo_id: '945000001', nickname: 'x', avatar: '', password: null, wallet_code: null, connection_status: 'X', auth_state: 'X', diamonds: 50, beans: 5, session_data: '{}' },
      { id: 'local_acc_qa_c2', phone_number: null, bigo_id: '945000002', nickname: 'y', avatar: '', password: null, wallet_code: null, connection_status: 'X', auth_state: 'X', diamonds: 60, beans: 6, session_data: '{}' },
    ] });
    svc.pool = f.pool;
    const savedPersist = store.persistStateToDisk; store.persistStateToDisk = () => {};
    try {
      const n = await svc.restoreMissingAccountsFromDb();
      console.log(`C1 restoreMissingAccountsFromDb: restored=${n} existing_null_after=${store.accounts.get('local_acc_qa_c1').diamonds} missing_added_diamonds=${store.accounts.get('local_acc_qa_c2')?.diamonds}`);
      assert.strictEqual(n, 1, 'only the missing account is restored');
      assert.strictEqual(store.accounts.get('local_acc_qa_c1').diamonds, null, 'FINDING: an existing null balance is NOT refilled from the DB column');
      assert.strictEqual(store.accounts.get('local_acc_qa_c2').diamonds, 60, 'a missing account gets its DB column value');
    } finally { svc.pool = null; store.persistStateToDisk = savedPersist; }
  });

  // ------------------------------------------------------------------ C2
  it('C2 (characterization): production restart, all-null snapshot, Java numbers, pause on - the store 10 minutes later', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const svc: any = require('../services/mariadbSync').MariaDbSyncService.getInstance();
    const N = 20; // 0..14: Java numeric; 15..17: Java null, DB numeric ("45"); 18..19: null everywhere ("7")
    const ids = Array.from({ length: N }, (_, i) => `local_acc_qa_r${i}`);
    const dbD = (i: number) => (i >= 18 ? null : (i % 4 === 0 ? 0 : 100 + i));
    const dbB = (i: number) => (i >= 18 ? null : (i % 3 === 0 ? 0 : i));
    const entries: Array<[string, any]> = ids.map((id, i) => [id, acct(id, String(946000000 + i), null, null)]);
    restoreProduction(entries); // the persisted store is all-null today
    const dbRows = ids.map((id, i) => ({ id, diamonds: dbD(i), beans: dbB(i), session_data: JSON.stringify({ diamonds: null, beans: null }) }));
    const dbBefore = JSON.stringify(dbRows.map((r) => [r.id, r.diamonds, r.beans]));
    // Java (restored-unverified) holds the same numbers as the DB, except 15..19 (null)
    javaResponse = { status: 'SUCCESS', accounts: ids.map((id, i) => javaCtx(id, String(946000000 + i), i >= 15 ? null : dbD(i), i >= 15 ? null : dbB(i))) };
    store.providerSafetyCheck = async () => ({ allowed: false, reason: 'PERSISTED_EMERGENCY_PAUSE' });
    studioCalls = []; verifyCalls = [];
    const f = fakeDb({ rows: dbRows });
    svc.pool = f.pool;
    try {
      await store.refreshLiveBalances();            // startup pass (paused)
      await store.syncAccountsWithJava();           // startup Java sync
      await svc.restoreMissingAccountsFromDb();     // +5 s
      svc.running = false; await svc.syncNow();     // first mirror write
      for (let p = 0; p < 5; p++) await store.refreshLiveBalances(); // 10 minutes of 2-minute passes
      javaResponse = { status: 'SUCCESS', accounts: ids.map((id, i) => javaCtx(id, String(946000000 + i), null, null)) };
      await store.syncAccountsWithJava();           // a later Java sync with nulls (G1)
      svc.running = false; await svc.syncNow();
    } finally { svc.pool = null; svc.running = false; }
    const acc = ids.map((id) => store.accounts.get(id));
    const numD = acc.filter((a) => typeof a.diamonds === 'number').length;
    const sd = dbRows.map((r) => JSON.parse(r.session_data));
    const sdNum = sd.filter((x) => typeof x.diamonds === 'number').length;
    const dbAfter = JSON.stringify(dbRows.map((r) => [r.id, r.diamonds, r.beans]));
    console.log(`C2 after 10 min: store_accounts=${acc.length}/${N} store_numeric_diamonds=${numD} (Java-numeric 15) store_null=${N - numD} `
      + `db_columns_unchanged=${dbAfter === dbBefore} session_data_numeric_diamonds=${sdNum} (db numeric 18) public_requests=${studioCalls.length + verifyCalls.length}`);
    assert.strictEqual(acc.filter(Boolean).length, N, 'no account lost');
    assert.strictEqual(numD, 15, 'Java numbers refill the store; Java-null accounts stay null (not refilled from the DB)');
    for (let i = 0; i < 15; i++) assert.strictEqual(acc[i].diamonds, dbD(i), `account ${i} equals its DB value`);
    assert.strictEqual(dbAfter, dbBefore, 'DB balance columns unchanged (no null, no new 0)');
    assert.strictEqual(sdNum, 18, 'session_data takes the DB column numbers');
    assert.strictEqual(studioCalls.length + verifyCalls.length, 0, '0 public requests while paused');
  });

  // ------------------------------------------------------------------ C3
  it('C3: session_data carries no password / wallet-code key', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const svc: any = require('../services/mariadbSync').MariaDbSyncService.getInstance();
    store.accounts.clear();
    store.accounts.set('local_acc_qa_sec', acct('local_acc_qa_sec', '947000001', 1, 1, {
      accountPassword: 'qa-dummy-not-a-secret', walletCode: '000000', password: 'qa-dummy-not-a-secret', payPassword: '000000', userSuppliedPhone: '+9970000000001',
    }));
    const f = fakeDb({ rows: [] });
    svc.pool = f.pool; svc.running = false;
    try { await svc.syncNow(); } finally { svc.pool = null; svc.running = false; }
    const row = f.cap.upserts.find((r) => r[0] === 'local_acc_qa_sec');
    const sdObj = JSON.parse(row[17]);
    const secretKeys = ['password', 'accountPassword', 'payPassword', 'walletCode', 'privateKey', 'masterKey'].filter((k) => k in sdObj);
    console.log(`C3 session_data: secret_keys=${secretKeys.length} password_column=${row[5] === null ? 'NULL' : 'SET'} phone_field_present=${'userSuppliedPhone' in sdObj}`);
    assert.strictEqual(secretKeys.length, 0, 'no secret key in session_data');
    assert.strictEqual(row[5], null, 'no plaintext password column write');
  });
});
