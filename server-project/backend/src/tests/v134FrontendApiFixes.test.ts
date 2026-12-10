/**
 * V134 — FRONTEND/API DEFECT FIX REGRESSION SUITE
 *
 * Covers the 2026-12-08 frontend-qa audit round:
 * - FX-1: /ntfy/config — frontend was calling PUT (unregistered -> 404) against a
 *   backend that only registers POST. Fix moved the frontend to POST (the convention
 *   used by every other config-save endpoint in this API). This test proves (a) POST
 *   now round-trips end to end, and (b) PUT genuinely 404s, documenting the root cause
 *   so nobody "fixes" this again by re-adding a PUT the frontend doesn't use.
 * - FX-2: /accounts/bulk-tag and /account-groups/reclassify failure response shapes —
 *   SessionHealthDashboard's bulk-tag handler and AccountGroupsManager's reclassify
 *   handler were updated to surface non-success responses to the user. This test pins
 *   down the exact failure body shape (`{ success:false, error }`) those new UI error
 *   branches depend on, so a backend shape change would be caught here instead of
 *   silently breaking the (now-added) user-facing error toast.
 * - FX-3: Wallet snapshot honesty (UserSearchSection) — lifetimeWallet and
 *   currentMonthCycle must no longer be presented as two independent real timeframes;
 *   currentMonthCycle must flag isLifetimeSnapshot and its numbers must equal the
 *   lifetime snapshot, since BIGO's public Studio API only exposes one live counter.
 *
 * Run: set NODE_ENV=test && npx ts-node src/tests/v134FrontendApiFixes.test.ts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import express from 'express';
import apiRouter from '../routes/api';
import { NtfyService } from '../services/ntfyService';
import { ProfileResolver } from '../services/profileResolver';

let server: http.Server;
let baseUrl = '';

const origFetchLiveUserInfo = ProfileResolver.fetchLiveUserInfo.bind(ProfileResolver);
const origGetConfig = NtfyService.getInstance().getConfig.bind(NtfyService.getInstance());
const origUpdateConfig = NtfyService.getInstance().updateConfig.bind(NtfyService.getInstance());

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

describe('V134 — Frontend/API Defect Fix Regression Suite', () => {
  before(async () => {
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
    ProfileResolver.fetchLiveUserInfo = origFetchLiveUserInfo;
    NtfyService.getInstance().getConfig = origGetConfig;
    NtfyService.getInstance().updateConfig = origUpdateConfig;
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    setTimeout(() => process.exit(0), 150);
  });

  it('FX-1a: POST /ntfy/config saves and echoes the updated config (the method the fixed frontend now uses)', async () => {
    const original = NtfyService.getInstance().getConfig();
    try {
      const { status, data } = await httpJson('POST', '/ntfy/config', {
        enabled: true,
        serverUrl: 'https://ntfy.sh',
        topic: 'v134-test-topic',
        notifyOnWin: false,
      });
      assert.strictEqual(status, 200);
      assert.strictEqual(data.success, true);
      assert.strictEqual(data.config.topic, 'v134-test-topic');
      assert.strictEqual(data.config.notifyOnWin, false);

      const { status: getStatus, data: getData } = await httpJson('GET', '/ntfy/config');
      assert.strictEqual(getStatus, 200);
      assert.strictEqual(getData.topic, 'v134-test-topic');
    } finally {
      NtfyService.getInstance().updateConfig(original);
    }
  });

  it('FX-1b: PUT /ntfy/config is NOT registered (404) — confirms the original frontend/backend method mismatch', async () => {
    const { status } = await httpJson('PUT', '/ntfy/config', { enabled: true });
    assert.strictEqual(status, 404, 'Backend only ever registered POST for /ntfy/config; PUT must 404, proving the old frontend call could never have succeeded.');
  });

  it('FX-2a: POST /accounts/bulk-tag failure returns { success:false, error } — shape the fixed SessionHealthDashboard error toast depends on', async () => {
    const { status, data } = await httpJson('POST', '/accounts/bulk-tag', { accountIds: 'not-an-array', tags: ['x'] });
    assert.strictEqual(status, 400);
    assert.strictEqual(data.success, false);
    assert.ok(typeof data.error === 'string' && data.error.length > 0);
  });

  it('FX-2b: POST /account-groups/reclassify on an unknown account returns { success:false, error } — shape the fixed AccountGroupsManager error toast depends on', async () => {
    const { status, data } = await httpJson('POST', '/account-groups/reclassify', {
      accountId: 'v134_does_not_exist',
      lotteryRestricted: true,
    });
    assert.strictEqual(status, 404);
    assert.strictEqual(data.success, false);
    assert.strictEqual(data.error, 'ACCOUNT_NOT_FOUND');
  });

  it('FX-3: /api/users/search wallet snapshot is honestly labelled — currentMonthCycle mirrors lifetimeWallet and flags isLifetimeSnapshot', async () => {
    (ProfileResolver as any).fetchLiveUserInfo = async (_q: string) => ({
      success: true,
      status: 'LIVE_VERIFIED',
      uid: 123456,
      bean: 42000,
      nickname: 'V134TestAnchor',
      bigoId: 'v134_test_anchor',
      avatarUrl: '',
      alive: false,
      roomStatus: 0,
      roomTopic: '',
      roomId: '0',
      source: 'TEST_STUB',
      verifiedAt: new Date().toISOString(),
      latencyMs: 1,
    });

    const { status, data } = await httpJson('GET', '/users/search?query=v134_test_anchor');
    assert.strictEqual(status, 200);
    assert.strictEqual(data.status, 'SUCCESS');
    const user = data.user;
    assert.ok(user.lifetimeWallet, 'lifetimeWallet must be present');
    assert.ok(user.currentMonthCycle, 'currentMonthCycle must be present');
    // The core defect: both blocks must not silently claim to be independent real
    // timeframes when they are the same underlying snapshot.
    assert.strictEqual(user.currentMonthCycle.monthToDateBeans, user.lifetimeWallet.totalBeans);
    assert.strictEqual(user.currentMonthCycle.monthToDateUsd, user.lifetimeWallet.totalUsd);
    assert.strictEqual(user.currentMonthCycle.isLifetimeSnapshot, true, 'currentMonthCycle must flag that it is not an independently computed month-to-date figure');
  });
});
