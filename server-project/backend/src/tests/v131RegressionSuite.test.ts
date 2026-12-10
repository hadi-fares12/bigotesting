/**
 * V131 — REGRESSION TEST SUITE (RT-3 .. RT-8)
 *
 * Covers:
 * - RT-3: Gift catalogue honesty (UNAVAILABLE when no Linkd session, never labelled as live)
 * - RT-4: Wallet password set/update is UNAVAILABLE (no fake 200 route exists)
 * - RT-5: Presence state integrity (0, 436, 527, 535, 200 mapping; JOIN_ACCEPTED != PRESENCE_VERIFIED)
 * - RT-6: Wallet 3-state integrity (null balance -> UNAVAILABLE, never VERIFIED_ZERO)
 * - RT-7: Gift idempotency (GiftManagerService.sendGift with duplicate idempotencyKey produces one record)
 * - RT-8: Lottery regression (participate-all / state machine without resCode=200 is not confirmed)
 *
 * Run: set NODE_ENV=test && npx ts-node src/tests/v131RegressionSuite.test.ts
 */
// Must stay the FIRST import: isolates gift-ledger storage before api.ts / GiftManagerService load.
import { isolatedGiftStorageDir } from './helpers/isolateGiftLedgerStorage';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import apiRouter from '../routes/api';
import { DataStore } from '../services/store';
import { GiftManagerService } from '../services/giftManagerService';
import { JavaServiceClient } from '../services/javaServiceClient';
import { BigoAccount } from '../types';

// AUDIT FIX (wallet/gifts audit, isolated workspace only): this suite's RT-7 test exercises
// GiftManagerService.sendGift(), which previously had no way to avoid persisting into the REAL
// production secure_storage/gift_ledger.json. Running this file with `ts-node src/tests/...`
// from the backend directory (this file's own documented run command, see header above) silently
// wrote the RT_ACC_IDEM fixture below into the live financial gift ledger. Redirecting storage to
// an isolated temp directory BEFORE the first GiftManagerService.getInstance() call below (which
// is where the storage paths are actually resolved, via giftLedgerStoragePaths.ts) eliminates
// that contamination without changing anything about what this test verifies.
// V135: the env assignment used to live here, which runs AFTER the hoisted imports above had
// already loaded api.ts/GiftManagerService with the default <cwd>/secure_storage path, so fixture
// rows still leaked into the real gift ledger. It now happens in ./helpers/isolateGiftLedgerStorage
// (first import). Fail loudly if that ordering is ever broken.
const rt131IsolatedGiftStorageDir = isolatedGiftStorageDir;
if (process.env.GIFT_LEDGER_STORAGE_DIR !== rt131IsolatedGiftStorageDir) {
  throw new Error('v131: GIFT_LEDGER_STORAGE_DIR isolation not in effect; refusing to run against real storage');
}

// RT-5 / RT-8 inspect Java sources. They used a hardcoded repo-root layout
// (backend/src/tests/../../../java-service), which raises ENOENT in a backend-only checkout. Resolve
// the java tree from JAVA_SERVICE_SRC_ROOT (path to the java-service dir) or the known sibling
// layouts. When it is absent, the Java-source assertions are SKIPPED with an explicit message rather
// than failing with ENOENT. The assertions themselves are unchanged.
function resolveJavaServiceRoot(): string | null {
  const candidates = [
    process.env.JAVA_SERVICE_SRC_ROOT,
    path.resolve(__dirname, '../../../java-service'),
    path.resolve(__dirname, '../../../../java-service'),
  ].filter((p): p is string => !!p);
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'src', 'main', 'java', 'com', 'bigoplatform'))) return c;
  }
  return null;
}
const JAVA_ROOT = resolveJavaServiceRoot();
const JAVA_ABSENT_MSG =
  'java-service source tree not found (set JAVA_SERVICE_SRC_ROOT=<path to java-service>); Java-source assertions skipped';
function javaSrc(rel: string): string {
  return path.join(JAVA_ROOT!, 'src', 'main', 'java', 'com', 'bigoplatform', rel);
}

const store = DataStore.getInstance();
const giftManager = GiftManagerService.getInstance();
const javaClient = JavaServiceClient.getInstance();

const RT_ACC_UNKNOWN = 'v131_rt_unknown_wallet';
const RT_ACC_ZERO = 'v131_rt_zero_wallet';
const RT_ACC_NONZERO = 'v131_rt_nonzero_wallet';
const RT_ACC_IDEM = 'v131_rt_idem_acc';

let server: http.Server;
let baseUrl = '';
const origGetGiftCatalog = javaClient.getGiftCatalog.bind(javaClient);

function makeSyntheticAccount(id: string, bigoId: string, diamonds: number | null): BigoAccount {
  return {
    id,
    bigoId,
    displayName: `RT ${id}`,
    avatarUrl: '',
    connectionStatus: 'CONNECTED',
    lastVerifiedAt: new Date().toISOString(),
    sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    permissions: ['ALL'],
    tokenProvided: true,
    userCenterAuthenticated: true,
    diamonds: diamonds === null ? undefined : diamonds,
    beans: diamonds === null ? undefined : diamonds
  } as BigoAccount;
}

async function httpJson(method: string, routePath: string, body?: any): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${routePath}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data: any = null;
  const text = await res.text();
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

describe('V131 — Regression Suite (RT-3 .. RT-8)', () => {
  before(async () => {
    store.accounts.set(RT_ACC_UNKNOWN, makeSyntheticAccount(RT_ACC_UNKNOWN, '910000001', null));
    store.accounts.set(RT_ACC_ZERO, makeSyntheticAccount(RT_ACC_ZERO, '910000002', 0));
    store.accounts.set(RT_ACC_NONZERO, makeSyntheticAccount(RT_ACC_NONZERO, '910000003', 25));
    store.accounts.set(RT_ACC_IDEM, makeSyntheticAccount(RT_ACC_IDEM, '910000004', 100));

    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    javaClient.getGiftCatalog = origGetGiftCatalog;
    store.accounts.delete(RT_ACC_UNKNOWN);
    store.accounts.delete(RT_ACC_ZERO);
    store.accounts.delete(RT_ACC_NONZERO);
    store.accounts.delete(RT_ACC_IDEM);
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    try { fs.rmSync(rt131IsolatedGiftStorageDir, { recursive: true, force: true }); } catch {}
    setTimeout(() => process.exit(0), 150);
  });

  it('RT-3: Gift catalogue honesty — UNAVAILABLE when no Linkd session, never labelled as live', async () => {
    javaClient.getGiftCatalog = async () => ({
      success: false,
      catalogAvailable: false,
      catalogSource: 'UNAVAILABLE',
      catalog: []
    });

    const { status, data } = await httpJson('GET', '/gifts/catalog');
    assert.strictEqual(status, 200);
    assert.strictEqual(data.catalogAvailable, false);
    assert.strictEqual(data.catalogSource, 'UNAVAILABLE');
    assert.notStrictEqual(data.catalogSource, 'UPSTREAM_LINKD');
    assert.strictEqual(data.referenceCatalogSource, 'LOCAL_REFERENCE_CATALOG');
    assert.ok(Array.isArray(data.catalog) && data.catalog.length > 0);
  });

  it('RT-4: Wallet password set/update is UNAVAILABLE (no fake 200 route exists)', async () => {
    const candidateRoutes = [
      { method: 'POST', path: '/wallet/password' },
      { method: 'PUT', path: '/wallet/password' },
      { method: 'POST', path: '/accounts/wallet-password' },
      { method: 'POST', path: '/gifts/wallet-password' }
    ];
    for (const r of candidateRoutes) {
      const { status } = await httpJson(r.method, r.path, { password: 'test' });
      assert.notStrictEqual(status, 200, `Route ${r.method} ${r.path} must NOT return fake 200`);
    }
  });

  it('RT-5: Presence state integrity (0, 436, 527, 535, 200 mapping; JOIN_ACCEPTED != PRESENCE_VERIFIED)', { skip: JAVA_ROOT ? false : JAVA_ABSENT_MSG }, () => {
    const src = fs.readFileSync(javaSrc('room/LiveRoomManagerService.java'), 'utf8');

    // JOIN_ACCEPTED and PRESENCE_VERIFIED must be distinct states
    assert.ok(src.includes('JOIN_ACCEPTED,'), 'PresenceState must define JOIN_ACCEPTED');
    assert.ok(src.includes('PRESENCE_VERIFIED,'), 'PresenceState must define PRESENCE_VERIFIED');

    // Verify resCode mappings: 527 -> SESSION_EXPIRED, 535 -> AUTHORIZATION_REQUIRED, 436 -> JOIN_REJECTED
    assert.match(src, /resCode\s*==\s*527[\s\S]*?PresenceState\.SESSION_EXPIRED/);
    assert.match(src, /resCode\s*==\s*535[\s\S]*?PresenceState\.AUTHORIZATION_REQUIRED/);
    assert.match(src, /resCode\s*==\s*436[\s\S]*?PresenceState\.JOIN_REJECTED/);

    // Verify joinVerified (200/0 admission confirmed) maps to PRESENCE_VERIFIED, while unverified resCode=0 maps to PRESENCE_UNVERIFIED
    assert.match(src, /if\s*\(enterRes\.joinVerified\)\s*\{[\s\S]*?PresenceState\.PRESENCE_VERIFIED/);
    assert.match(src, /else\s*\{[\s\S]*?PresenceState\.PRESENCE_UNVERIFIED/);
  });

  it('RT-6: Wallet 3-state integrity (null balance -> UNAVAILABLE, never VERIFIED_ZERO)', async () => {
    const unknownRes = await httpJson('GET', `/gifts/budget/${RT_ACC_UNKNOWN}`);
    assert.strictEqual(unknownRes.status, 200);
    assert.strictEqual(unknownRes.data.spendableDiamonds, null);
    assert.strictEqual(unknownRes.data.walletVerified, false);
    assert.strictEqual(unknownRes.data.walletState, 'UNAVAILABLE');
    assert.notStrictEqual(unknownRes.data.walletState, 'VERIFIED_ZERO');

    const zeroRes = await httpJson('GET', `/gifts/budget/${RT_ACC_ZERO}`);
    assert.strictEqual(zeroRes.status, 200);
    assert.strictEqual(zeroRes.data.spendableDiamonds, 0);
    assert.strictEqual(zeroRes.data.walletVerified, true);
    assert.strictEqual(zeroRes.data.walletState, 'VERIFIED_ZERO');

    const nonZeroRes = await httpJson('GET', `/gifts/budget/${RT_ACC_NONZERO}`);
    assert.strictEqual(nonZeroRes.status, 200);
    assert.strictEqual(nonZeroRes.data.spendableDiamonds, 25);
    assert.strictEqual(nonZeroRes.data.walletVerified, true);
    assert.strictEqual(nonZeroRes.data.walletState, 'VERIFIED_NONZERO');

    // Also verify api.ts account merge uses UNAVAILABLE for null diamonds/beans
    const apiSrc = fs.readFileSync(path.resolve(__dirname, '../routes/api.ts'), 'utf8');
    assert.match(apiSrc, /diamondWalletState:\s*(?:evidencedDiamonds|resolvedDiamonds)\s*===\s*null\s*\?\s*'UNAVAILABLE'/);
    assert.match(apiSrc, /beanWalletState:\s*(?:evidencedBeans|resolvedBeans)\s*===\s*null\s*\?\s*'UNAVAILABLE'/);
  });

  it('RT-7: Gift idempotency (GiftManagerService.sendGift with duplicate idempotencyKey produces one record)', async () => {
    const uniqueKey = `rt7_idem_${Date.now()}`;
    const payload = {
      accountId: RT_ACC_IDEM,
      giftId: 1,
      broadcasterUid: '888888',
      roomId: '777777',
      confirmationToken: uniqueKey,
      idempotencyKey: uniqueKey,
      operatorConfirmed: true
    };

    const first = await giftManager.sendGift(payload);
    const second = await giftManager.sendGift(payload);

    assert.ok(first.transaction, 'First sendGift should return a transaction record');
    assert.ok(second.transaction, 'Second sendGift should return the existing transaction record');
    assert.strictEqual(first.transaction!.id, second.transaction!.id);

    const matching = giftManager.getTransactionHistory(RT_ACC_IDEM).filter(t => t.idempotencyKey === uniqueKey);
    assert.strictEqual(matching.length, 1, 'Duplicate idempotencyKey must produce exactly one transaction record');
  });

  it('RT-8: Lottery regression (participate-all disabled; state machine without resCode=200 is not confirmed)', async (t) => {
    // Node-side assertion always runs.
    const { status, data } = await httpJson('POST', '/lottery/participate-all', {});
    assert.strictEqual(status, 409);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.errorCode, 'BULK_PARTICIPATION_DISABLED');

    await t.test('RT-8b: LotteryService.java requires resCode == 200 to confirm', { skip: JAVA_ROOT ? false : JAVA_ABSENT_MSG }, () => {
      const lotterySrc = fs.readFileSync(javaSrc('lottery/LotteryService.java'), 'utf8');
      // Confirming participation requires resCode == 200 (or upstreamResCode == 200)
      assert.match(lotterySrc, /(?:upstreamResCode|resCode)\s*==\s*200/);
    });
  });
});
