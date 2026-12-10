// Release 4 regression tests for the release-3 QA findings F1, F2, F3 (offline: no network, no DB, no Java).
// The QA test qa_release3_extra.test.ts (Q1-Q4) is the reference; Q2/Q3/Q4 are repeated here, plus edge cases.
// Uses only APIs that exist in release 3 as well, so the same file shows the failures there.
//   F1: /lottery/winnings-summary counts one credited win once (lottery_results / ledger vs wallet BALANCE_IN).
//   F2: a win first seen without provider prize evidence is not frozen at prize 0.
//   F3: re-login without balances keeps the known balance, and the DB mirror never writes the fallback.
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import apiRouter from '../routes/api';
import { DataStore } from '../services/store';
import { JavaServiceClient } from '../services/javaServiceClient';
import { CredentialVault } from '../services/credentialVault';
import { clearQuarantineCache } from '../services/reloginQuarantine';
import { MariaDbSyncService } from '../services/mariadbSync';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { HistoryAndAlertsService } = require('../services/historyAndAlerts');

const store = DataStore.getInstance() as any;
const javaClient = JavaServiceClient.getInstance() as any;
const vault = CredentialVault.getInstance() as any;
let server: http.Server; let baseUrl = ''; let tmp = '';
const savedCallJava = javaClient.callJava; const savedSync = store.syncAccountsWithJava;
const savedPersist = store.persistStateToDisk;

const MIN = 60_000;

describe('release4 QA findings (offline)', () => {
  before(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r4_qa_'));
    store.STORAGE_FILE = path.join(tmp, 'store_state.json');
    store.persistStateToDisk = () => {};
    process.env.RELOGIN_QUARANTINE_FILE = path.join(tmp, 'relogin_quarantine.json');
    fs.writeFileSync(process.env.RELOGIN_QUARANTINE_FILE, '{}');
    clearQuarantineCache();
    vault.persistToDisk = () => {};
    store.syncAccountsWithJava = async () => {};
    const app = express(); app.use(express.json()); app.use('/api', apiRouter);
    await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', () => { baseUrl = `http://127.0.0.1:${(server.address() as any).port}/api`; r(); }); });
  });
  after(async () => {
    javaClient.callJava = savedCallJava; store.syncAccountsWithJava = savedSync; store.persistStateToDisk = savedPersist;
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    setTimeout(() => process.exit(process.exitCode ?? 0), 300).unref();
    await new Promise<void>((r) => server.close(() => r()));
  });

  // ---------------------------------------------------------------- F1
  async function summary(accountId: string, lr: any[], he: any[], ledger: any[] = []) {
    const h: any = HistoryAndAlertsService.getInstance();
    const savedPool = h.pool; const savedLedger = store.rewardLedger;
    h.pool = { query: async (sql: string) => {
      if (sql.includes('FROM lottery_results lr')) return [lr];
      if (sql.includes('FROM history_events h')) return [he];
      return [[]];
    } };
    store.rewardLedger = ledger;
    try {
      const res = await fetch(`${baseUrl}/lottery/winnings-summary?accountId=${accountId}`);
      const body: any = await res.json();
      return (body.data || body).allTime;
    } finally { h.pool = savedPool; store.rewardLedger = savedLedger; }
  }
  const T = new Date('2026-12-08T10:00:00Z');
  const at = (ms: number) => new Date(T.getTime() + ms);
  const lrRow = (o: any = {}) => ({ id: 'lr_ev_acc_f1', act_id: 'ev_f1', room_id: '1', prize_type: 1, prize_amount: 5,
    winner_account_id: 'acc_f1', winner_bigo_id: 'bigo_f1', winner_nickname: 'f1', status: 'WON', finished_at: T, ...o });
  const bal = (o: any = {}) => ({ id: 'bal_f1_' + Math.random().toString(36).slice(2), account_id: 'acc_f1', bigo_id: 'bigo_f1', nickname: 'f1',
    direction: 'IN', type: 'BALANCE_IN', amount: 5, currency: 'DIAMONDS', event_time: T, source: 'bigo_wallet_verified', ...o });

  for (const lrPrize of [0, 5]) it(`F1/Q4 one 5-diamond win (lottery_results prize=${lrPrize} + its wallet BALANCE_IN row) totals 5`, async () => {
    const t = await summary('acc_f1', [lrRow({ prize_amount: lrPrize })], [bal()]);
    assert.strictEqual(t.diamondsWon, 5);
  });

  it('F1 wallet row 14 min after the win is the same credit (5); 16 min after is a separate credit (10)', async () => {
    assert.strictEqual((await summary('acc_f1', [lrRow()], [bal({ event_time: at(14 * MIN) })])).diamondsWon, 5);
    assert.strictEqual((await summary('acc_f1', [lrRow()], [bal({ event_time: at(-14 * MIN) })])).diamondsWon, 5);
    assert.strictEqual((await summary('acc_f1', [lrRow()], [bal({ event_time: at(16 * MIN) })])).diamondsWon, 10);
  });

  it('F1 each row is matched at most once: one win + two equal wallet credits = 10', async () => {
    const t = await summary('acc_f1', [lrRow()], [bal(), bal({ event_time: at(MIN) })]);
    assert.strictEqual(t.diamondsWon, 10);
  });

  it('F1 different amount, currency or account is never merged', async () => {
    assert.strictEqual((await summary('acc_f1', [lrRow()], [bal({ amount: 6 })])).diamondsWon, 11);
    const cur = await summary('acc_f1', [lrRow()], [bal({ currency: 'BEANS' })]);
    assert.deepStrictEqual([cur.diamondsWon, cur.beansWon], [5, 5]);
    const other = await summary('__ALL__', [lrRow()], [bal({ account_id: 'acc_other', bigo_id: 'bigo_other' })]);
    assert.strictEqual(other.diamondsWon, 10);
  });

  it('F1 ledger LOTTERY_WIN history row + lottery_results row + wallet BALANCE_IN for one win = 5', async () => {
    const ledgerRow = bal({ id: 'win_tx1_bigo_f1', type: 'LOTTERY_WIN', source: 'reward_ledger' });
    const t = await summary('acc_f1', [lrRow()], [ledgerRow, bal()]);
    assert.strictEqual(t.diamondsWon, 5);
  });

  it('F1 in-memory reward-ledger win + its wallet BALANCE_IN row (no lottery_results row) = 5', async () => {
    const ledger = [{ id: 'rl_1', accountId: 'acc_f1', bigoId: 'bigo_f1', actId: 'ev_mem', roomId: '1', stage: 'REWARD_CONFIRMED',
      confirmedReward: 5, currencyType: 'DIAMONDS', verificationTime: T.toISOString() }];
    const t = await summary('acc_f1', [], [bal()], ledger);
    assert.strictEqual(t.diamondsWon, 5);
  });

  // ---------------------------------------------------------------- F2
  function lrPool() {
    const rows = new Map<string, any[]>();
    const sqls: string[] = [];
    const pool = { query: async (sql: string, params: any[] = []) => {
      sqls.push(sql);
      if (sql.includes('INTO lottery_results')) {
        const id = params[0];
        if (rows.has(id)) {
          if (sql.includes('INSERT IGNORE')) return [{ affectedRows: 0 }];
          const r = rows.get(id)!; r[4] = Math.max(r[4], params[4]); return [{ affectedRows: 1 }];
        }
        rows.set(id, [...params]); return [{ affectedRows: 1 }];
      }
      return [{ affectedRows: 0 }];
    } };
    const svc: any = Object.create(HistoryAndAlertsService.prototype);
    svc.pool = pool; svc.findAccount = () => ({ id: 'local_acc_q3', bigoId: 'q3', displayName: 'q3' });
    return { svc, rows, sqls };
  }
  const rec = { accountId: 'local_acc_q3', eventId: 'ev_q3', roomId: '1', state: 'REWARD_VERIFIED',
    confirmationSource: 'UPSTREAM_WINNER_CONFIRMED', trustedResponseEvidence: 'PCS_RoomLotteryFinishCondRes (URI 336879) resCode=200' };
  const WIN5 = 'PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=5 Diamonds, finishPeopleNum=3';

  it('F2/Q3 win first polled without prize-notify evidence gets the provider prize once the evidence arrives', async () => {
    const { svc, rows } = lrPool();
    await svc.persistWinFromMyLotteryRecord(rec);
    await svc.persistWinFromMyLotteryRecord({ ...rec, trustedResponseEvidence: WIN5 });
    assert.strictEqual(rows.get('lr_ev_q3_local_acc_q3')![4], 5);
  });

  it('F2 the evidence-less poll writes nothing; an existing row is still never updated', async () => {
    const { svc, rows, sqls } = lrPool();
    await svc.persistWinFromMyLotteryRecord(rec);
    assert.strictEqual(rows.size, 0, 'no row frozen at 0');
    rows.set('lr_ev_q3_local_acc_q3', ['lr_ev_q3_local_acc_q3', '1', 'ev_q3', 1, 0]); // e.g. a historical prize-0 row
    await svc.persistWinFromMyLotteryRecord({ ...rec, trustedResponseEvidence: WIN5 });
    assert.strictEqual(rows.get('lr_ev_q3_local_acc_q3')![4], 0, 'existing rows are never rewritten');
    assert.ok(sqls.every((s) => !/UPDATE/.test(s)), 'no UPDATE statement');
  });

  it('F2 evidence that never arrives: the WON row is still recorded (prize 0) after the grace window', async () => {
    const { svc, rows } = lrPool();
    const t0 = Date.now();
    await svc.persistWinFromMyLotteryRecord(rec, t0);
    assert.strictEqual(rows.size, 0, 'deferred inside the window');
    await svc.persistWinFromMyLotteryRecord(rec, t0 + 16 * MIN);
    assert.strictEqual(rows.get('lr_ev_q3_local_acc_q3')?.[4], 0, 'win kept after the window');
  });

  it('F2 a win that carries its notify is inserted on the first poll (no delay)', async () => {
    const { svc, rows } = lrPool();
    await svc.persistWinFromMyLotteryRecord({ ...rec, trustedResponseEvidence: WIN5 });
    assert.strictEqual(rows.get('lr_ev_q3_local_acc_q3')![4], 5);
  });

  // ---------------------------------------------------------------- F3
  async function socialLogin(route: string, id: string, javaAccount: any) {
    javaClient.callJava = async (p: string) => p === '/internal/accounts/social-login' ? { success: true, account: { id, ...javaAccount } } : {};
    const res = await fetch(`${baseUrl}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.strictEqual(res.status, 200);
    return store.accounts.get(id);
  }
  function seed(id: string, bigoId: string, diamonds: any, beans: any) {
    store.accounts.set(id, { id, localAccountId: id, bigoId, displayName: 'hist', diamonds, beans,
      connectionStatus: 'AUTHORIZATION REQUIRED', authState: 'NOT_AUTHENTICATED', permissions: [] });
  }
  async function dbUpsertRow(id: string): Promise<any[]> {
    const svc: any = MariaDbSyncService.getInstance();
    const captured: any[] = [];
    const conn = { query: async (sql: string, params: any) => {
      if (sql.includes('INSERT INTO accounts')) for (const r of params[0]) captured.push(r);
      return [[]];
    }, release: () => {} };
    const savedPool = svc.pool;
    svc.pool = { getConnection: async () => conn };
    try { await svc.syncNow(); } finally { svc.pool = savedPool; }
    const row = captured.find((r) => r[0] === id);
    assert.ok(row, 'account row upserted');
    return row;
  }
  const D = 13, B = 14; // diamonds / beans positions in the accounts upsert row

  for (const route of ['/auth/social-login', '/accounts/social-login']) {
    it(`F3/Q2 POST ${route} for an existing account whose Java payload lacks balances keeps 500/40`, async () => {
      const id = 'local_acc_r4_q2' + route.length;
      seed(id, 'r4q2' + route.length, 500, 40);
      const acc = await socialLogin(route, id, { bigoId: 'r4q2' + route.length });
      assert.deepStrictEqual([acc.diamonds, acc.beans], [500, 40]);
    });
  }

  it('F3 the DB mirror never writes a missing-balance fallback over the stored balance', async () => {
    const id = 'local_acc_r4_db1';
    // Not in memory (e.g. DB holds 500): the login payload has no balance.
    store.accounts.delete(id);
    await socialLogin('/auth/social-login', id, { bigoId: 'r4db1' });
    const row = await dbUpsertRow(id);
    assert.strictEqual(row[D], null, 'diamonds must be NULL so COALESCE keeps the stored value');
    assert.strictEqual(row[B], null, 'beans must be NULL so COALESCE keeps the stored value');
    store.accounts.delete(id);
  });

  it('F3 a real provider-reported 0 is still written to the DB', async () => {
    const id = 'local_acc_r4_db2';
    seed(id, 'r4db2', 500, 40);
    const acc = await socialLogin('/auth/social-login', id, { bigoId: 'r4db2', diamonds: 0, beans: 0 });
    assert.deepStrictEqual([acc.diamonds, acc.beans], [0, 0]);
    const row = await dbUpsertRow(id);
    assert.deepStrictEqual([row[D], row[B]], [0, 0]);
    store.accounts.delete(id);
  });

  it('F3 after a fallback login, a later wallet read of 0 is written (the fallback marker is value-bound)', async () => {
    const id = 'local_acc_r4_db3';
    seed(id, 'r4db3', 500, 40);
    await socialLogin('/auth/social-login', id, { bigoId: 'r4db3' });
    store.accounts.get(id).diamonds = 0; // e.g. recordBalanceChanges / wallet poll reports a real 0
    const row = await dbUpsertRow(id);
    assert.strictEqual(row[D], 0);
    store.accounts.delete(id);
  });
});
