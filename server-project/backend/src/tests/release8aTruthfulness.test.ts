/**
 * Release 8a - truthfulness and automation safety (offline).
 *
 * Covers: no fabricated participation confirmation / resCode / evidence; client resCodes never forwarded or trusted;
 * bounded explicit participation (no 'all', max 5) behind the provider-safety gate (no Java dispatch while paused);
 * single-account room chat / monitor; signup bot refused (403) + redacted logs + neutralised timers; live scheduler
 * off by default and gated; winner wallet sync gated, evidence-bound and rate-bounded; real MariaDB ping instead of a
 * hard-coded PostgreSQL entry; honest session-refresh log; bounded account page size; append-only gift ledger rotation.
 *
 * New modules are required lazily inside each test so that, run against the release-7 sources, every test fails on
 * its own assertion instead of the whole file failing to load.
 *
 * Run (offline): NODE_ENV=test with the netguard preload, in a fresh temp cwd (see release runner).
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
const WIN = 'PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=5 Diamonds, finishPeopleNum=10';
const LIVE_ACT = 'r8a-live-event-a1b2c3';
const LOSS = 'PSC_RoomLotteryPrizeNotify (URI 337135) isWin=0, prize=0 Diamonds, finishPeopleNum=10';

describe('release 8a truthfulness', () => {
  let server: any;
  let base = '';
  let javaClient: any;
  let store: any;
  let origRequest: any;
  let safety: any = SAFE_STATUS;
  let finishReply: any = null;
  const calls: { path: string; body: any }[] = [];
  const callsTo = (p: string) => calls.filter((c) => c.path.startsWith(p));

  async function call(method: string, p: string, body?: any) {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, body: json as any };
  }
  function resetSafetyCache() {
    try { require('../services/providerSafetyGate').resetProviderSafetyCacheForTest(); } catch (_) { /* release 7: absent */ }
  }

  before(async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const express = require('express');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { JavaServiceClient } = require('../services/javaServiceClient');
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DataStore } = require('../services/store');
    javaClient = JavaServiceClient.getInstance();
    store = DataStore.getInstance();
    origRequest = javaClient.request;
    // Every Java call (callJava and the typed helpers) goes through request(): record it, answer offline.
    javaClient.request = async (p: string, opts: any = {}) => {
      calls.push({ path: p, body: opts.body });
      if (p.startsWith('/internal/lottery/safety-status')) return safety;
      if (p.startsWith('/internal/lottery/finish-condition')) {
        if (finishReply && finishReply.__status) { const e: any = new Error('java'); e.statusCode = finishReply.__status; e.data = finishReply.body; throw e; }
        return finishReply;
      }
      if (p.startsWith('/internal/lottery/claim-reward')) return { success: true, participationStatus: 'CLAIM_REQUEST_PREPARED', awardClaimed: false };
      const e: any = new Error('offline test: no Java'); e.statusCode = 503; throw e;
    };
    for (let i = 1; i <= 7; i++) {
      const id = `r8a_acc_${i}`;
      store.accounts.set(id, {
        id, localAccountId: id, bigoId: `80000${i}`, serverVerifiedBigoId: `80000${i}`, displayName: `fixture ${i}`,
        authType: 'MOBILE', connectionStatus: 'CONNECTED', linkdAuthenticated: true, isSessionValid: true, diamonds: 10, beans: 0,
      });
    }
    // A valid, active lottery event so the store's participation path reaches its resCode check.
    store.treasureBoxes.set(LIVE_ACT, { id: LIVE_ACT, actId: LIVE_ACT, roomId: '123', broadcasterId: '555', status: 'ACTIVE', remainingSeconds: 600, dataSource: 'LINKD_ACT_LIST' });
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
    setTimeout(() => { console.log(`# release8a failures: ${failures}`); process.exit(failures > 0 ? 1 : 0); }, 3000).unref();
  });

  // ---- Defects 1 and 5: /lottery/participate ----
  it('participate: no account, "all" and more than 5 accounts are refused before any Java call', async () => {
    safety = SAFE_STATUS; resetSafetyCache(); calls.length = 0; finishReply = { requestTransmitted: true, participationConfirmed: true, upstreamResCode: 200 };
    let r = await call('POST', '/api/lottery/participate', { actId: 'evt-1', content: 'pk' });
    assert.strictEqual(r.status, 400); assert.strictEqual(r.body.errorCode, 'EXPLICIT_ACCOUNT_REQUIRED');
    r = await call('POST', '/api/lottery/participate', { actId: 'evt-1', content: 'pk', accountId: 'all' });
    assert.strictEqual(r.status, 400);
    r = await call('POST', '/api/lottery/participate', { actId: 'evt-1', content: 'pk', accountIds: ['r8a_acc_1', 'r8a_acc_2', 'r8a_acc_3', 'r8a_acc_4', 'r8a_acc_5', 'r8a_acc_6'] });
    assert.strictEqual(r.status, 400); assert.strictEqual(r.body.errorCode, 'TOO_MANY_ACCOUNTS');
    assert.strictEqual(callsTo('/internal/lottery/finish-condition').length, 0);
  });

  it('participate: emergency pause -> 423 and no finish-condition dispatch', async () => {
    safety = PAUSED_STATUS; resetSafetyCache(); calls.length = 0; finishReply = { requestTransmitted: true, participationConfirmed: true, upstreamResCode: 200 };
    const r = await call('POST', '/api/lottery/participate', { actId: 'evt-2', content: 'pk', accountId: 'r8a_acc_1' });
    assert.strictEqual(r.status, 423);
    assert.strictEqual(r.body.errorCode, 'BLOCKED_BY_PROVIDER_SAFETY');
    assert.strictEqual(callsTo('/internal/lottery/finish-condition').length, 0);
    safety = SAFE_STATUS; resetSafetyCache();
  });

  it('participate: forged client resCode is not forwarded; transmitted-without-reply is NOT confirmed and gets no evidence', async () => {
    safety = SAFE_STATUS; resetSafetyCache(); calls.length = 0;
    finishReply = { success: true, requestTransmitted: true, participationConfirmed: false, upstreamResCode: null, participationStatus: 'AWAITING_UPSTREAM_CONFIRMATION' };
    const r = await call('POST', '/api/lottery/participate', { actId: 'evt-3', content: 'pk', accountId: 'r8a_acc_2', upstreamResCode: 200 });
    assert.strictEqual(r.status, 200);
    const sent = callsTo('/internal/lottery/finish-condition');
    assert.strictEqual(sent.length, 1);
    assert.ok(!('upstreamResCode' in (sent[0].body || {})), 'Node must never send a resCode to Java');
    assert.strictEqual(r.body.success, false);
    assert.strictEqual(r.body.participatedCount, 0);
    assert.notStrictEqual(r.body.externalStatus, 'LIVE_VERIFIED');
    const a = r.body.accounts[0];
    assert.strictEqual(a.participationConfirmed, false);
    assert.strictEqual(a.resCode, null);
    assert.strictEqual(a.evidence, null);
  });

  it('participate: confirmed only when Java decoded an accepting provider reply', async () => {
    safety = SAFE_STATUS; resetSafetyCache(); calls.length = 0;
    finishReply = { success: true, requestTransmitted: true, participationConfirmed: true, upstreamResCode: 200, participationStatus: 'PARTICIPATION_CONFIRMED', trustedResponseEvidence: 'PCS_RoomLotteryFinishCondRes resCode=200' };
    const r = await call('POST', '/api/lottery/participate', { actId: 'evt-4', content: 'pk', accountIds: ['r8a_acc_3'] });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.participatedCount, 1);
    assert.strictEqual(r.body.accounts[0].resCode, 200);
  });

  // ---- Defect 2 ----
  it('participate-multi: forged upstreamResCode does not confirm; implicit "all" targets refused', async () => {
    let r = await call('POST', '/api/lottery/participate-multi', { actId: 'evt-5', condType: 4, wordOrKey: 'pk', upstreamResCode: 200 });
    assert.strictEqual(r.status, 400, 'no account list must not default to every account');
    r = await call('POST', '/api/lottery/participate-multi', { actId: LIVE_ACT, roomId: '123', condType: 4, wordOrKey: 'pk', accountIds: ['r8a_acc_4'], upstreamResCode: 200 });
    assert.strictEqual(r.body.participationStatus, 'NOT_SUBMITTED');
    assert.notStrictEqual(r.body.serverConfirmed, true);
    assert.notStrictEqual(r.body.success, true);
  });

  it('store.executeValidatedParticipation: a resCode without a Java provider ack is not transmitted / not confirmed', async () => {
    const res = store.executeValidatedParticipation({ actId: LIVE_ACT, roomId: '123', accountIds: ['r8a_acc_5'], condType: 4, wordOrKey: 'pk', upstreamResCode: 200 });
    assert.strictEqual(res.participationStatus, 'NOT_SUBMITTED');
    assert.strictEqual(res.serverConfirmed, false);
    assert.deepStrictEqual(res.participatingAccounts, []);
    // Control: the same event with a Java-produced provider ack is accepted (the event itself is valid).
    const ok = store.executeValidatedParticipation({ actId: LIVE_ACT, roomId: '123', accountIds: ['r8a_acc_5'], condType: 4, wordOrKey: 'pk', upstreamResCode: 200, providerAckFromJava: true });
    assert.strictEqual(ok.participationStatus, 'PARTICIPATION_CONFIRMED');
  });

  it('finish-condition and claim-reward never forward a client upstreamResCode', async () => {
    safety = SAFE_STATUS; resetSafetyCache(); calls.length = 0;
    finishReply = { success: true, requestTransmitted: false, participationConfirmed: false, upstreamResCode: null };
    await call('POST', '/api/lottery/finish-condition', { eventId: 'evt-7', accountId: 'r8a_acc_1', condType: 4, content: 'pk', upstreamResCode: 0 });
    await call('POST', '/api/lottery/claim-reward', { eventId: 'evt-7', accountId: 'r8a_acc_1', upstreamResCode: 0 });
    const f = callsTo('/internal/lottery/finish-condition');
    const c = callsTo('/internal/lottery/claim-reward');
    assert.strictEqual(f.length, 1); assert.strictEqual(c.length, 1);
    assert.ok(!('upstreamResCode' in f[0].body) || f[0].body.upstreamResCode === undefined);
    assert.ok(!('upstreamResCode' in c[0].body) || c[0].body.upstreamResCode === undefined);
  });

  // ---- Defects 5 and 14: room manager ----
  it('room-manager chat/send: no account / "all" refused; paused -> 423 with no Java call', async () => {
    calls.length = 0;
    let r = await call('POST', '/api/room-manager/chat/send', { roomId: '123', message: 'hello' });
    assert.strictEqual(r.status, 400);
    r = await call('POST', '/api/room-manager/chat/send', { roomId: '123', message: 'hello', accountId: 'all' });
    assert.strictEqual(r.status, 400);
    safety = PAUSED_STATUS; resetSafetyCache();
    r = await call('POST', '/api/room-manager/chat/send', { roomId: '123', message: 'hello', accountId: 'r8a_acc_1' });
    assert.strictEqual(r.status, 423);
    assert.deepStrictEqual(calls.filter((c) => !c.path.startsWith('/internal/lottery/safety-status')).map((c) => c.path), []);
    safety = SAFE_STATUS; resetSafetyCache();
  });

  it('room-manager monitor/start: "all" refused; paused -> 423 with no Java call', async () => {
    calls.length = 0;
    let r = await call('POST', '/api/room-manager/monitor/start', { roomId: '123', accountId: 'all' });
    assert.strictEqual(r.status, 400);
    r = await call('POST', '/api/room-manager/monitor/start', { roomId: '123' });
    assert.strictEqual(r.status, 400);
    safety = PAUSED_STATUS; resetSafetyCache();
    r = await call('POST', '/api/room-manager/monitor/start', { roomId: '123', accountId: 'r8a_acc_1' });
    assert.strictEqual(r.status, 423);
    assert.deepStrictEqual(calls.filter((c) => !c.path.startsWith('/internal/lottery/safety-status')).map((c) => c.path), []);
    safety = SAFE_STATUS; resetSafetyCache();
  });

  // ---- Defect 3: signup bot ----
  it('bot: start and config refused with 403 BOT_DISABLED_BY_OWNER_POLICY; status log lines redacted', async () => {
    let r = await call('POST', '/api/bot/start', {});
    assert.strictEqual(r.status, 403); assert.strictEqual(r.body.errorCode, 'BOT_DISABLED_BY_OWNER_POLICY');
    r = await call('POST', '/api/bot/config', { continuous247: true, password: 'x' });
    assert.strictEqual(r.status, 403);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { AutoBotManager } = require('../services/AutoBotManager');
    const mgr = AutoBotManager.getInstance();
    (mgr as any).recentLogs?.push?.('[sms] otp=482915 for +99755517003 password=hunter2');
    r = await call('GET', '/api/bot/status');
    const joined = JSON.stringify(r.body.recentLogs || []);
    assert.ok(!joined.includes('482915') && !joined.includes('99755517003') && !joined.includes('hunter2'), 'raw secrets / numbers leaked');
    assert.strictEqual(r.body.recentLogsRedacted, true);
  });

  it('bot: importing the routes leaves no scheduler / watchdog timer armed', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { AutoBotManager } = require('../services/AutoBotManager');
    const mgr: any = AutoBotManager.getInstance();
    assert.strictEqual(mgr.dailyTimer, null);
    assert.strictEqual(mgr.heartbeatTimer, null);
    assert.strictEqual(mgr.restartTimer, null);
    assert.strictEqual(mgr.getStatus().explicitlyStopped, true);
  });

  it('redactBotLogLine masks key=value secrets and long digit runs', async () => {
    const { redactBotLogLine } = require('../routes/api');
    assert.strictEqual(typeof redactBotLogLine, 'function');
    const out = redactBotLogLine('pwd: abc123 code=991122 phone +997 555 17003');
    assert.ok(!out.includes('abc123') && !out.includes('991122') && !out.includes('17003'));
  });

  // ---- Defects 5 and 14: live scheduler ----
  it('live scheduler: off by default and starts nothing while the provider-safety gate is closed', async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { LiveSchedulerService } = require('../services/liveSchedulerService');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r8a-sched-'));
    const svc = LiveSchedulerService.resetInstanceForTest(path.join(dir, 's.json'), path.join(dir, 'state.json'));
    assert.strictEqual(svc.getStatus().enabled, false, 'scheduler must be off by default');
    assert.strictEqual(typeof svc.setProviderSafetyCheckForTest, 'function');
    svc.setProviderSafetyCheckForTest(async () => ({ allowed: false, reason: 'EMERGENCY_PAUSE', checkedAt: '', source: 'JAVA_SAFETY_STATUS' }));
    const session = svc.createSchedule({ roomId: '123', broadcasterName: 'b', accountIds: ['r8a_acc_1'], startDate: '2026-01-01', startTime: '00:00', stopTime: '23:59', timezone: 'UTC', recurring: 'DAILY', chatEnabled: true, chatMessage: 'hi' } as any);
    calls.length = 0;
    const started = await svc.startScheduledSession(session);
    assert.strictEqual(started, false);
    assert.deepStrictEqual(calls.map((c) => c.path), []);
    assert.strictEqual(svc.getStatus().lastSafetyBlockReason, 'EMERGENCY_PAUSE');
    svc.dispose?.();
  });

  // ---- Defect 10: wallet sync ----
  it('auto wallet sync: nothing while blocked; only provider-evidenced wins; bounded per tick and per account', async () => {
    const { AutoWalletSync, MAX_READS_PER_TICK } = require('../services/autoWalletSync');
    let allowed = false; let monitorReads = 0; const reads: string[] = [];
    const accounts: Record<string, any> = {};
    const records: any[] = [];
    for (let i = 0; i < 6; i++) { accounts[`w${i}`] = { id: `w${i}`, diamonds: 1 }; records.push({ accountId: `w${i}`, eventId: `e${i}`, participationStatus: 'REWARD_VERIFIED', trustedResponseEvidence: WIN }); }
    accounts.forged = { id: 'forged', diamonds: 1 };
    records.push({ accountId: 'forged', eventId: 'ef', participationStatus: 'REWARD_VERIFIED', trustedResponseEvidence: 'client resCode 0' });
    records.push({ accountId: 'forged', eventId: 'el', walletCreditStatus: 'CREDITED', trustedResponseEvidence: LOSS });
    const sync = new AutoWalletSync({
      safetyCheck: async () => ({ allowed, reason: allowed ? null : 'EMERGENCY_PAUSE' }),
      fetchMonitor: async () => { monitorReads++; return { records }; },
      queryWallet: async (id: string) => { reads.push(id); return { status: 'SUCCESS', diamonds: 6, beans: 0 }; },
      getAccount: (id: string) => accounts[id],
      onBalanceChanged: async () => {},
    });
    let t = await sync.tick();
    assert.strictEqual(t.skipped, true); assert.strictEqual(monitorReads, 0); assert.strictEqual(reads.length, 0);
    allowed = true;
    t = await sync.tick();
    assert.strictEqual(t.candidates, 6);
    assert.strictEqual(reads.length, MAX_READS_PER_TICK);
    assert.ok(!reads.includes('forged'));
    await sync.tick(); await sync.tick();
    assert.strictEqual(reads.length, 6, 'each evidenced win is synced exactly once');
    assert.strictEqual(new Set(reads).size, 6);
  });

  // ---- Defects 12 and 13 ----
  it('system health: real MariaDB status, no hard-coded PostgreSQL / latency', async () => {
    const r = await call('GET', '/api/system/health');
    assert.strictEqual(r.status, 200);
    const services = r.body.services || {};
    assert.ok(!('postgreSqlDatabase' in services), 'no PostgreSQL entry');
    assert.ok(services.database, 'database entry present');
    assert.strictEqual(services.database.status, 'NOT CONFIGURED');
    for (const [k, v] of Object.entries<any>(services)) {
      if (k !== 'database') assert.strictEqual(v.latencyMs, null, `${k} latency must not be invented`);
    }
    const { pingMariaDb, databaseHealthEntry } = require('../services/dbHealth');
    const ok = await pingMariaDb({ query: async () => [[{ 1: 1 }]] });
    assert.strictEqual(databaseHealthEntry(ok).status, 'CONNECTED');
    const bad = await pingMariaDb({ query: async () => { throw Object.assign(new Error('x'), { code: 'ECONNREFUSED' }); } });
    assert.strictEqual(databaseHealthEntry(bad).status, 'DISCONNECTED');
  });

  it('session refresh: no "auto-refreshed to 7-day validity" claim and no extended expiry', async () => {
    const id = 'r8a_acc_7';
    const acc = store.accounts.get(id);
    const exp = new Date(Date.now() + 3600_000).toISOString();
    acc.sessionExpiresAt = exp;
    store.syncAccountsWithJava = async () => {};
    const before = store.logs.length;
    await store.autoRefreshAccountSessions();
    const newLogs = store.logs.slice(0, store.logs.length - before).map((l: any) => l.message).join('\n');
    assert.ok(!/7-day validity/i.test(newLogs), newLogs);
    assert.ok(/no session was extended/i.test(newLogs), newLogs);
    assert.strictEqual(acc.sessionExpiresAt, exp);
  });

  it('greedy history is labelled operator-recorded, predictions are flagged as estimates', async () => {
    let r = await call('GET', '/api/greedy/live-outcomes');
    assert.strictEqual(r.body.dataSource, 'OPERATOR_RECORDED');
    assert.strictEqual(r.body.providerVerified, false);
    r = await call('GET', '/api/greedy/predictions');
    assert.strictEqual(r.body.isPrediction, true);
    assert.strictEqual(r.body.providerVerified, false);
  });

  // ---- Defect 11 ----
  it('accounts/paginated: default page size 100, max 500', async () => {
    let r = await call('GET', '/api/accounts/paginated');
    assert.strictEqual(r.status, 200);
    assert.strictEqual(Number(r.body.limit ?? r.body.pagination?.limit ?? r.body.pageSize), 100);
    r = await call('GET', '/api/accounts/paginated?limit=100000');
    assert.strictEqual(Number(r.body.limit ?? r.body.pagination?.limit ?? r.body.pageSize), 500);
  });

  it('gift ledger: overflow is appended to a dated archive, never deleted', async () => {
    const { rotateGiftLedgerOverflow, giftLedgerArchivePath } = require('../services/giftManagerService');
    assert.strictEqual(typeof rotateGiftLedgerOverflow, 'function');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'r8a-gift-'));
    const ledger = path.join(dir, 'gift_ledger.json');
    const now = new Date('2026-12-09T10:00:00Z');
    const rows = Array.from({ length: 505 }, (_, i) => ({ id: `tx${504 - i}` })); // newest first
    const kept = rotateGiftLedgerOverflow(rows, ledger, 500, now);
    assert.strictEqual(kept.length, 500);
    assert.strictEqual(kept[0].id, 'tx504');
    const archive = giftLedgerArchivePath(ledger, now);
    assert.ok(archive.endsWith('gift_ledger_archive_2026-12-09.jsonl'));
    let lines = fs.readFileSync(archive, 'utf8').trim().split('\n').map((l) => JSON.parse(l).id);
    assert.deepStrictEqual(lines, ['tx0', 'tx1', 'tx2', 'tx3', 'tx4']);
    // Append-only: a second rotation the same day adds, never truncates.
    rotateGiftLedgerOverflow([{ id: 'n1' }, { id: 'n0' }], ledger, 1, now);
    lines = fs.readFileSync(archive, 'utf8').trim().split('\n').map((l) => JSON.parse(l).id);
    assert.deepStrictEqual(lines, ['tx0', 'tx1', 'tx2', 'tx3', 'tx4', 'n0']);
    const all = new Set([...kept.map((r: any) => r.id), ...lines]);
    for (let i = 0; i < 505; i++) assert.ok(all.has(`tx${i}`), `tx${i} lost`);
  });
});
