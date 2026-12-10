// Release 4 unit tests for the pure helpers behind F1 (winCreditDedup) and F3 (balanceFallback). Offline.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { dedupeWalletCreditsAgainstWins, WIN_CREDIT_MATCH_WINDOW_MS } from '../services/winCreditDedup';
import { resolveLoginBalances, balanceForDbUpsert } from '../services/balanceFallback';

const T = Date.parse('2026-12-08T10:00:00Z');
const k = (o: any = {}) => ({ ids: ['acc1', 'bigo1'], currency: 'DIAMONDS', amount: 5, timeMs: T, ...o });

describe('dedupeWalletCreditsAgainstWins', () => {
  it('matches same account/currency/amount inside +/-15 min', () => {
    assert.deepStrictEqual([...dedupeWalletCreditsAgainstWins([k()], [k({ ids: [null, 'bigo1'], timeMs: T + WIN_CREDIT_MATCH_WINDOW_MS })])], [0]);
    assert.strictEqual(dedupeWalletCreditsAgainstWins([k()], [k({ timeMs: T - WIN_CREDIT_MATCH_WINDOW_MS - 1 })]).size, 0);
  });
  it('one-to-one: a win absorbs one credit, a credit is absorbed once', () => {
    assert.deepStrictEqual([...dedupeWalletCreditsAgainstWins([k()], [k(), k()])], [0]);
    assert.deepStrictEqual([...dedupeWalletCreditsAgainstWins([k(), k()], [k(), k()])].sort(), [0, 1]);
  });
  it('never matches on a different account, currency or amount, or a zero prize', () => {
    for (const c of [k({ ids: ['x'] }), k({ currency: 'BEANS' }), k({ amount: 6 }), k({ timeMs: NaN })]) {
      assert.strictEqual(dedupeWalletCreditsAgainstWins([k()], [c]).size, 0);
    }
    assert.strictEqual(dedupeWalletCreditsAgainstWins([k({ amount: 0 })], [k({ amount: 0 })]).size, 0);
    assert.strictEqual(dedupeWalletCreditsAgainstWins([k({ ids: ['', null] })], [k({ ids: ['', null] })]).size, 0);
  });
});

describe('balanceFallback', () => {
  it('uses reported numbers, including a real 0, with no fallback marker', () => {
    assert.deepStrictEqual(resolveLoginBalances({ diamonds: 0, beans: 7 }, { diamonds: 500, beans: 40 }), { diamonds: 0, beans: 7 });
  });
  it('keeps the existing value for a missing field and marks it', () => {
    assert.deepStrictEqual(resolveLoginBalances({ diamonds: 3 }, { diamonds: 500, beans: 40 }), { diamonds: 3, beans: 40, balanceFallback: { beans: 40 } });
  });
  it('unknown (null), never 0, when there is no existing value', () => {
    assert.deepStrictEqual(resolveLoginBalances({}, undefined), { diamonds: null, beans: null, balanceFallback: { diamonds: null, beans: null } });
    assert.deepStrictEqual(resolveLoginBalances({ diamonds: 'NaN' as any }, null).diamonds, null);
  });
  it('DB value: NULL while the fallback value is unchanged; any later provider value is written', () => {
    const acc: any = { diamonds: 500, beans: null, balanceFallback: { diamonds: 500, beans: null } };
    assert.strictEqual(balanceForDbUpsert(acc, 'diamonds'), null);
    assert.strictEqual(balanceForDbUpsert(acc, 'beans'), null);
    acc.diamonds = 0;
    assert.strictEqual(balanceForDbUpsert(acc, 'diamonds'), 0);
    assert.strictEqual(balanceForDbUpsert({ diamonds: 0 }, 'diamonds'), 0);
    assert.strictEqual(balanceForDbUpsert({ diamonds: undefined }, 'diamonds'), null);
  });
});
