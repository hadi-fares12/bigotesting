/**
 * Release 8 QA W1: a failed wallet refresh must never wipe a known balance.
 *
 * Production finding: restored-unverified accounts (neither userCenterAuthenticated nor linkdAuthenticated)
 * had their numeric in-memory diamonds/beans set to null + 'UNAVAILABLE' on every refresh that could not
 * reach an authoritative wallet. Owner rule: never overwrite / wipe a known balance.
 *
 * Expected: the last-recorded number is kept, labelled AUTHORIZATION_REQUIRED / LAST RECORDED with
 * balanceAvailable true, and NEVER LIVE_VERIFIED (not even under NODE_ENV=test). null only when no number
 * was ever known.
 *
 * Offline: PhoneAuthWorker.verifyStoredSessionUpstream is stubbed to fail; studio is pre-fetched as null.
 */
import { describe, it as nodeIt, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

delete process.env.DB_HOST;
delete process.env.DB_USER;

let failures = 0;
function it(name: string, fn: () => any) {
  return nodeIt(name, async () => {
    try { await fn(); } catch (e: any) { failures++; console.error(`FAIL ${name}: ${e && e.message}`); throw e; }
  });
}

describe('release 8 W1: last-recorded balances survive a failed refresh', () => {
  let store: any;
  let worker: any;
  let origVerify: any;
  let verifyCalls = 0;
  let tmp = '';

  before(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r8w1-'));
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DataStore } = require('../services/store');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    worker = require('../services/phoneAuthWorker').PhoneAuthWorker;
    store = DataStore.getInstance();
    store.STORAGE_FILE = path.join(tmp, 'store_state.json');
    store.persistStateToDisk = () => {};
    origVerify = worker.verifyStoredSessionUpstream;
    worker.verifyStoredSessionUpstream = async () => { verifyCalls++; return { valid: false, reason: 'W1_TEST_REFRESH_FAILED' }; };
  });

  after(() => {
    worker.verifyStoredSessionUpstream = origVerify;
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
    console.log(`W1 summary: failures=${failures}`);
    // DataStore starts an un-referenced countdown setInterval that keeps the loop alive; exit after the
    // reporter has flushed (same pattern as release4QaFindings / v130AccountIsolation).
    setTimeout(() => process.exit(failures > 0 ? 1 : (process.exitCode ?? 0)), 300);
  });

  function restoredUnverified(id: string, diamonds: number | null, beans: number | null): any {
    return {
      id, bigoId: id, uid: 900000 + Number(id.replace(/\D/g, '') || 0),
      diamonds, beans,
      userCenterAuthenticated: false, linkdAuthenticated: false,
      restoredUnverified: true, lastVerifiedAt: '2026-01-01T00:00:00.000Z',
    };
  }

  it('restored-unverified account keeps numeric diamonds and beans after a failed refresh', async () => {
    const acc = restoredUnverified('w1acc1', 1234, 56);
    await store.refreshAccountBalances(acc, undefined, null);
    assert.ok(verifyCalls > 0, 'refresh attempted the (stubbed) upstream');
    assert.strictEqual(acc.diamonds, 1234, 'diamonds must stay the last-recorded number');
    assert.strictEqual(acc.beans, 56, 'beans must stay the last-recorded number');
    assert.notStrictEqual(acc.diamondWalletState, 'UNAVAILABLE');
    assert.notStrictEqual(acc.beanWalletState, 'UNAVAILABLE');
  });

  it('wallet entries are LAST RECORDED / AUTHORIZATION_REQUIRED, never LIVE_VERIFIED', async () => {
    const acc = restoredUnverified('w1acc2', 777, 0);
    await store.refreshAccountBalances(acc, undefined, null);
    const d = store.walletBalances.get('w1acc2_DIAMONDS');
    const b = store.walletBalances.get('w1acc2_BEANS');
    assert.ok(d && b, 'wallet entries written');
    assert.strictEqual(d.balance, 777);
    assert.strictEqual(d.externalStatus, 'AUTHORIZATION_REQUIRED');
    assert.notStrictEqual(d.externalStatus, 'LIVE_VERIFIED');
    assert.strictEqual(d.balanceAvailable, true);
    assert.match(d.displayValue, /LAST RECORDED/);
    assert.strictEqual(b.balance, 0, 'a known zero is a known number and is kept');
    assert.strictEqual(b.externalStatus, 'AUTHORIZATION_REQUIRED');
    assert.match(b.displayValue, /LAST RECORDED/);
  });

  it('an authenticated account with a cached number is also never promoted to LIVE_VERIFIED (even in NODE_ENV=test)', async () => {
    const acc = { ...restoredUnverified('w1acc3', 42, 7), userCenterAuthenticated: true, linkdAuthenticated: true };
    await store.refreshAccountBalances(acc, undefined, null);
    assert.strictEqual(acc.diamonds, 42);
    assert.strictEqual(acc.beans, 7);
    assert.strictEqual(store.walletBalances.get('w1acc3_DIAMONDS').externalStatus, 'AUTHORIZATION_REQUIRED');
    assert.strictEqual(store.walletBalances.get('w1acc3_BEANS').externalStatus, 'AUTHORIZATION_REQUIRED');
  });

  it('null only when no number was ever known (control)', async () => {
    const acc = restoredUnverified('w1acc4', null, null);
    await store.refreshAccountBalances(acc, undefined, null);
    assert.strictEqual(acc.diamonds, null);
    assert.strictEqual(acc.beans, null);
    assert.strictEqual(store.walletBalances.get('w1acc4_DIAMONDS').balanceAvailable, false);
    assert.strictEqual(store.walletBalances.get('w1acc4_DIAMONDS').externalStatus, 'AUTHORIZATION_REQUIRED');
  });

  it('a fresh authoritative value still replaces the cached number and is LIVE_VERIFIED (control)', async () => {
    const acc = restoredUnverified('w1acc5', 10, null);
    await store.refreshAccountBalances(acc, 99, null);
    assert.strictEqual(acc.diamonds, 99);
    assert.strictEqual(store.walletBalances.get('w1acc5_DIAMONDS').externalStatus, 'LIVE_VERIFIED');
  });
});
