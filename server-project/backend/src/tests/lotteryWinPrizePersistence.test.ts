// Regression test: real lottery wins were persisted with prize_amount = 0 and no DIAMONDS history row.
//
// Production (2026-12-08): 14 lottery_results rows status=WON, prize_amount=0, raw_result
// {"state":"REWARD_VERIFIED","source":"PSC_RoomLotteryPrizeNotify (URI 337135)","reward":null},
// while the provider notify carried e.g. "isWin=1, prize=5 Diamonds". Cause: recordParticipation parsed
// the EVENT-level verifiedReward, which Java returns as null once the won event is moved to expiredLotteries,
// so '0' was parsed. The fix reads the per-record provider evidence instead.
//
// Offline only: no network, no DB (a fake pool records SQL), no Java. Run with:
//   npx ts-node src/tests/lotteryWinPrizePersistence.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseProviderPrizeNotifyEvidence, winFromMyLotteryRecord } from '../services/lotteryPrizeEvidence';

// historyAndAlerts -> store -> crypto.ts throws at import time without a master key. Use a throwaway
// test-only value (never a real key) and load the service lazily, after the env is set.
if (!process.env.ENCRYPTION_MASTER_KEY) process.env.ENCRYPTION_MASTER_KEY = 'test-only-not-a-real-key-0123456789abcdef';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { HistoryAndAlertsService } = require('../services/historyAndAlerts');

const WIN5 = 'PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=5 Diamonds, finishPeopleNum=10';

// Shape of a real /internal/my-lotteries/all record after a win (event already moved to expired).
function realWinRecord(over: any = {}) {
  return {
    accountId: 'local_acc_test_1', eventId: '16603_actid_1000', roomId: '777', state: 'REWARD_VERIFIED',
    timestamp: '2026-12-08T00:22:11Z', confirmationSource: 'PSC_RoomLotteryPrizeNotify (URI 337135)',
    detail: 'Reward verified: 5 Diamonds', verifiedReward: null, prizeNum: null, drawResult: null,
    trustedResponseEvidence: WIN5, ...over,
  };
}

describe('parseProviderPrizeNotifyEvidence', () => {
  it('parses the exact evidence written by LotteryService.handlePrizeNotify', () => {
    const p = parseProviderPrizeNotifyEvidence(WIN5)!;
    assert.deepStrictEqual([p.isWin, p.prizeNum, p.currency], [true, 5, 'DIAMONDS']);
  });
  it('parses beans and multi-word custom units', () => {
    assert.strictEqual(parseProviderPrizeNotifyEvidence(WIN5.replace('Diamonds', 'Beans'))!.currency, 'BEANS');
    const c = parseProviderPrizeNotifyEvidence('PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=0 Physical / Custom Prize, finishPeopleNum=2')!;
    assert.deepStrictEqual([c.prizeNum, c.currency, c.unit], [0, 'OTHER', 'Physical / Custom Prize']);
  });
  it('rejects anything that is not provider notify evidence', () => {
    for (const e of [null, undefined, 42, '', 'NONE', 'SKIPPED_POLICY', 'PCS_RoomLotteryFinishCondRes (URI 336879) resCode=200',
      'Reward verified: 50 Diamonds', 'x PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=5 Diamonds, finishPeopleNum=1']) {
      assert.strictEqual(parseProviderPrizeNotifyEvidence(e), null, String(e));
    }
  });
});

describe('winFromMyLotteryRecord', () => {
  it('OLD BUG: verifiedReward null used to give prize 0; now the provider prizeNum is used', () => {
    const w = winFromMyLotteryRecord(realWinRecord())!;
    assert.strictEqual(w.prizeAmount, 5);
    assert.strictEqual(w.creditedCurrency, 'DIAMONDS');
    assert.strictEqual(w.prizeType, 1);
  });
  it('never takes the amount from verifiedReward, the announced prizeNum, or the caller-settable detail', () => {
    const w = winFromMyLotteryRecord(realWinRecord({ trustedResponseEvidence: null, verifiedReward: '99 Diamonds', prizeNum: 77, detail: 'Reward verified: 66 Diamonds' }))!;
    assert.strictEqual(w.prizeAmount, 0);
    assert.strictEqual(w.creditedCurrency, null);
  });
  it('isWin=1 with prize 0 or a custom prize records 0 and no credited currency', () => {
    const w = winFromMyLotteryRecord(realWinRecord({ trustedResponseEvidence: 'PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=0 Physical / Custom Prize, finishPeopleNum=2' }))!;
    assert.deepStrictEqual([w.prizeAmount, w.creditedCurrency, w.prizeType], [0, null, 3]);
  });
  it('a losing notify never yields an amount, even if state says REWARD_VERIFIED', () => {
    const w = winFromMyLotteryRecord(realWinRecord({ trustedResponseEvidence: WIN5.replace('isWin=1', 'isWin=0') }))!;
    assert.strictEqual(w.prizeAmount, 0);
  });
  it('event-level drawResult=WON alone does not mark this account as a winner', () => {
    assert.strictEqual(winFromMyLotteryRecord(realWinRecord({ state: 'WAITING_FOR_DRAW', drawResult: 'WON', trustedResponseEvidence: 'PCS_RoomLotteryFinishCondRes (URI 336879) resCode=200' })), null);
  });
});

describe('HistoryAndAlertsService.persistWinFromMyLotteryRecord (fake pool)', () => {
  // Models mysql2's default CLIENT_FOUND_ROWS: INSERT IGNORE on a duplicate -> 0; ON DUPLICATE KEY UPDATE on a
  // duplicate whose values do not change -> 1 (found), indistinguishable from a fresh insert.
  function makeSvc(existingLrIds: Set<string>) {
    const calls: Array<{ sql: string; params: any }> = [];
    const pool = {
      query: async (sql: string, params: any) => {
        calls.push({ sql, params });
        if (/INSERT (IGNORE )?INTO lottery_results/.test(sql)) {
          const id = params[0];
          if (existingLrIds.has(id)) return [{ affectedRows: sql.includes('INSERT IGNORE') ? 0 : 1 }];
          existingLrIds.add(id);
          return [{ affectedRows: 1 }];
        }
        return [{ affectedRows: 1 }];
      },
    };
    const svc: any = Object.create(HistoryAndAlertsService.prototype);
    svc.pool = pool;
    svc.findAccount = () => ({ id: 'local_acc_test_1', bigoId: 'testbigo', displayName: 'Test' });
    return { svc, calls };
  }

  it('new win: lottery_results row gets the provider prize; no extra history_events row (credit is already a BALANCE_IN row)', async () => {
    const { svc, calls } = makeSvc(new Set());
    await svc.persistWinFromMyLotteryRecord(realWinRecord());
    const lr = calls.find((c) => c.sql.includes('INTO lottery_results'))!;
    assert.strictEqual(lr.params[4], 5, 'prize_amount');
    assert.strictEqual(lr.params[3], 1, 'prize_type diamonds');
    assert.match(lr.sql, /^INSERT IGNORE INTO lottery_results/);
    assert.doesNotMatch(lr.sql, /ON DUPLICATE KEY UPDATE/);
    assert.strictEqual(calls.filter((c) => c.sql.includes('history_events')).length, 0, 'no LOTTERY_WIN double count');
  });

  it('existing row (historical or re-poll): nothing is rewritten and no history row is added', async () => {
    const { svc, calls } = makeSvc(new Set(['lr_16603_actid_1000_local_acc_test_1']));
    await svc.persistWinFromMyLotteryRecord(realWinRecord());
    assert.strictEqual(calls.filter((c) => c.sql.includes('history_events')).length, 0);
    assert.strictEqual(calls.length, 1);
    assert.doesNotMatch(calls[0].sql, /UPDATE/);
  });

  it('preserveExisting reports inserted=false for an existing id even under CLIENT_FOUND_ROWS', async () => {
    const { svc } = makeSvc(new Set(['lr_x']));
    const base = { id: 'lr_x', roomId: '1', actId: 'x', prizeType: 1, prizeAmount: 5, winnerAccountId: 'a', winnerBigoId: null, winnerNickname: null, status: 'WON' };
    assert.deepStrictEqual(await svc.persistLotteryResult(base, { preserveExisting: true }), { inserted: false });
    const fresh = makeSvc(new Set());
    assert.deepStrictEqual(await fresh.svc.persistLotteryResult(base, { preserveExisting: true }), { inserted: true });
  });

  it('win without a provider amount: WON row with 0, no history row (never inferred)', async () => {
    const { svc, calls } = makeSvc(new Set());
    // release4 F2: held back while the provider evidence may still arrive, then stored with 0.
    const t0 = Date.now();
    await svc.persistWinFromMyLotteryRecord(realWinRecord({ trustedResponseEvidence: null, verifiedReward: '9 Diamonds' }), t0);
    assert.strictEqual(calls.length, 0, 'deferred inside the evidence grace window');
    await svc.persistWinFromMyLotteryRecord(realWinRecord({ trustedResponseEvidence: null, verifiedReward: '9 Diamonds' }), t0 + HistoryAndAlertsService.WIN_EVIDENCE_GRACE_MS);
    const lr = calls.find((c) => c.sql.includes('INTO lottery_results'))!;
    assert.strictEqual(lr.params[4], 0);
    assert.strictEqual(calls.filter((c) => c.sql.includes('history_events')).length, 0);
  });

  it('same event, two participants: only the account whose own record won gets a row', async () => {
    const { svc, calls } = makeSvc(new Set());
    await svc.persistWinFromMyLotteryRecord(realWinRecord());
    await svc.persistWinFromMyLotteryRecord(realWinRecord({
      accountId: 'local_acc_test_2', state: 'WAITING_FOR_DRAW', drawResult: 'WON',
      trustedResponseEvidence: WIN5.replace('isWin=1', 'isWin=0').replace('prize=5', 'prize=0'),
    }));
    const lrIds = calls.filter((c) => c.sql.includes('INTO lottery_results')).map((c) => c.params[0]);
    assert.deepStrictEqual(lrIds, ['lr_16603_actid_1000_local_acc_test_1']);
  });

  it('non-win record writes nothing', async () => {
    const { svc, calls } = makeSvc(new Set());
    await svc.persistWinFromMyLotteryRecord(realWinRecord({ state: 'WAITING_FOR_DRAW', trustedResponseEvidence: 'NONE' }));
    assert.strictEqual(calls.length, 0);
  });
});
