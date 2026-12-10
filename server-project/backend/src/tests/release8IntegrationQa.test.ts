/**
 * Release 8 integration QA (independent reviewer, offline).
 *
 * 1. The three lottery routes 8A left without the Node provider-safety gate (/lottery/auto-participate-eligible,
 *    /lottery/condition-action, /lottery/room-entry) now refuse with 423 and make NO Java call while the gate is closed
 *    or unreadable (fail closed).
 * 2. /lottery/auto-participate-eligible never forwards a cohort size above the LotteryService default (500), so the
 *    API cannot expand the per-room fan-out (Java clamps to 200..2000 on its own).
 * 3. Merge resolution: the gift-ledger overflow archive (8A rotation) is created with mode 0600 (8B secureFile).
 *
 * Run (offline): NODE_ENV=test with the netguard preload, in a fresh temp cwd.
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

const SAFE_STATUS = { emergencyPaused: false, providerSafetyState: { emergencyPaused: false, directoryCircuitOpen: false }, providerDispatchBlocked: false };
const PAUSED_STATUS = { emergencyPaused: true, providerSafetyState: { emergencyPaused: true }, providerDispatchBlocked: true, providerDispatchBlockReason: 'EMERGENCY_PAUSE' };
const BREAKER_466 = { emergencyPaused: false, providerSafetyState: { emergencyPaused: false }, providerDispatchBlocked: true, providerDispatchBlockReason: 'PARTICIPATION_466_BREAKER_OPEN' };

describe('release 8 integration QA', () => {
  let server: any;
  let base = '';
  let javaClient: any;
  let origRequest: any;
  let safety: any = SAFE_STATUS;
  let safetyThrows = false;
  const calls: { path: string; body: any }[] = [];
  const callsTo = (p: string) => calls.filter((c) => c.path.startsWith(p));

  async function call(method: string, p: string, body?: any) {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json as any };
  }
  function resetSafetyCache() {
    require('../services/providerSafetyGate').resetProviderSafetyCacheForTest();
  }

  before(async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const express = require('express');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { JavaServiceClient } = require('../services/javaServiceClient');
    javaClient = JavaServiceClient.getInstance();
    origRequest = javaClient.request;
    javaClient.request = async (p: string, opts: any = {}) => {
      calls.push({ path: p, body: opts.body });
      if (p.startsWith('/internal/lottery/safety-status')) {
        if (safetyThrows) { const e: any = new Error('java down'); e.statusCode = 503; throw e; }
        return safety;
      }
      if (p.startsWith('/internal/lottery/auto-participate-eligible')) return { success: true, status: 'QUEUED' };
      if (p.startsWith('/internal/lottery/condition-action')) return { success: true, recorded: true };
      if (p.startsWith('/internal/lottery/room-entry')) return { success: true, roomEntry: true };
      const e: any = new Error('offline test: no Java'); e.statusCode = 503; throw e;
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const apiRouter = require('../routes/api').default;
    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', () => resolve()); });
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });

  after(async () => {
    javaClient.request = origRequest;
    (server as any).closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setTimeout(() => { console.log(`# release8 integration QA failures: ${failures}`); process.exit(failures > 0 ? 1 : 0); }, 3000).unref();
  });

  const ROUTES: { route: string; java: string; body: any }[] = [
    { route: '/api/lottery/auto-participate-eligible', java: '/internal/lottery/auto-participate-eligible', body: { accountId: 'acc_1' } },
    { route: '/api/lottery/condition-action', java: '/internal/lottery/condition-action', body: { eventId: 'evt-1', accountId: 'acc_1', actionType: 'OPENED' } },
    { route: '/api/lottery/room-entry', java: '/internal/lottery/room-entry', body: { eventId: 'evt-1', roomId: '123', anchorUid: 5, accountId: 'acc_1' } },
  ];

  for (const r of ROUTES) {
    it(`${r.route}: emergency pause -> 423 BLOCKED_BY_PROVIDER_SAFETY and no Java call`, async () => {
      safety = PAUSED_STATUS; safetyThrows = false; resetSafetyCache(); calls.length = 0;
      const res = await call('POST', r.route, r.body);
      assert.strictEqual(res.status, 423);
      assert.strictEqual(res.body.errorCode, 'BLOCKED_BY_PROVIDER_SAFETY');
      assert.strictEqual(res.body.noNetworkCall, true);
      assert.strictEqual(callsTo(r.java).length, 0);
    });

    it(`${r.route}: participation 466 breaker / unreadable safety status -> 423 (fail closed), no Java call`, async () => {
      safety = BREAKER_466; safetyThrows = false; resetSafetyCache(); calls.length = 0;
      let res = await call('POST', r.route, r.body);
      assert.strictEqual(res.status, 423);
      assert.strictEqual(res.body.blockReason, 'PARTICIPATION_466_BREAKER_OPEN');
      safetyThrows = true; resetSafetyCache();
      res = await call('POST', r.route, r.body);
      assert.strictEqual(res.status, 423);
      assert.strictEqual(res.body.blockReason, 'PROVIDER_SAFETY_STATUS_UNAVAILABLE');
      assert.strictEqual(callsTo(r.java).length, 0);
      safetyThrows = false;
    });

    it(`${r.route}: gate open -> forwarded to Java once (control)`, async () => {
      safety = SAFE_STATUS; safetyThrows = false; resetSafetyCache(); calls.length = 0;
      const res = await call('POST', r.route, r.body);
      assert.strictEqual(res.status, 200);
      assert.strictEqual(callsTo(r.java).length, 1);
    });
  }

  it('auto-participate-eligible: a cohort size above the default 500 is never forwarded', async () => {
    safety = SAFE_STATUS; safetyThrows = false; resetSafetyCache(); calls.length = 0;
    await call('POST', '/api/lottery/auto-participate-eligible', { accountId: 'acc_1', cohortSize: 2000 });
    const fwd = callsTo('/internal/lottery/auto-participate-eligible');
    assert.strictEqual(fwd.length, 1);
    const sent = typeof fwd[0].body === 'string' ? JSON.parse(fwd[0].body) : fwd[0].body;
    assert.ok(sent.cohortSize === undefined || sent.cohortSize <= 500, `cohortSize forwarded: ${sent.cohortSize}`);
    assert.strictEqual(sent.accountId, 'acc_1');
    calls.length = 0;
    await call('POST', '/api/lottery/auto-participate-eligible', { cohortSize: 300 });
    const sent2 = callsTo('/internal/lottery/auto-participate-eligible')[0].body;
    const b2 = typeof sent2 === 'string' ? JSON.parse(sent2) : sent2;
    assert.strictEqual(b2.cohortSize, 300, 'a smaller cohort is passed through unchanged');
  });

  it('merge resolution: the gift-ledger overflow archive is appended with mode 0600 (8A rotation + 8B secureFile)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { rotateGiftLedgerOverflow } = require('../services/giftManagerService');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r8qa-ledger-'));
    const ledger = path.join(dir, 'gift_ledger.json');
    const rows = Array.from({ length: 503 }, (_, i) => ({ id: `g${503 - i}` }));
    const seen: any[] = [];
    const origAppend = fs.appendFileSync;
    (fs as any).appendFileSync = function (file: any, data: any, opts: any) {
      seen.push({ file: String(file), opts });
      return (origAppend as any).call(fs, file, data, opts);
    };
    let kept: any[];
    try { kept = rotateGiftLedgerOverflow(rows, ledger, 500, new Date('2026-12-09T00:00:00Z')); }
    finally { (fs as any).appendFileSync = origAppend; }
    assert.strictEqual(kept.length, 500);
    const archive = seen.find((s) => s.file.includes('gift_ledger_archive_2026-12-09.jsonl'));
    assert.ok(archive, 'archive append happened');
    const mode = archive.opts && typeof archive.opts === 'object' ? archive.opts.mode : undefined;
    assert.strictEqual(mode, 0o600, `archive created with mode ${mode}`);
    const lines = fs.readFileSync(path.join(dir, 'gift_ledger_archive_2026-12-09.jsonl'), 'utf8').trim().split('\n');
    assert.deepStrictEqual(lines.map((l) => JSON.parse(l).id), ['g1', 'g2', 'g3']);
    if (process.platform !== 'win32') {
      assert.strictEqual(fs.statSync(path.join(dir, 'gift_ledger_archive_2026-12-09.jsonl')).mode & 0o777, 0o600);
    } else {
      console.log('# SKIP-POSIX-MODE (win32): archive stat mode not checkable; verified the append used mode 0o600');
    }
  });
});
