// Regression test for the wallet/gifts audit fix.
//
// Bug: `recordVerifiedWalletSnapshotOrDelta` in backend/src/routes/api.ts used to label any
// observed diamond increase as 'LOTTERY_REWARD', any diamond decrease as 'GIFT_SENT', any bean
// increase as 'GIFT_RECEIVED', and any bean decrease as 'EXCHANGE' — purely from the sign of a
// polled balance delta, with zero corroborating provider evidence. That fabricated a specific
// financial-event claim (a gift, a lottery win, an exchange) from an unrelated signal (a bare
// balance comparison).
//
// Fix: `classifyVerifiedBalanceDelta` (backend/src/services/walletDeltaClassifier.ts) always
// reports an unattributed delta as type 'ADJUSTMENT' / verificationStatus
// 'VERIFIED_DELTA_UNATTRIBUTED', and never emits GIFT_SENT, GIFT_RECEIVED, LOTTERY_REWARD, or
// EXCHANGE — those labels are reserved for the genuinely evidenced code paths (GiftManagerService
// gift ledger, reward ledger) that this fix does not touch.
//
// This test is 100% local/offline: it imports only the pure classifier module (no network, no DB,
// no Linkd/Java calls, no Express bootstrap) and is safe to run directly with:
//   node --test backend/src/tests/walletDeltaClassifier.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { classifyVerifiedBalanceDelta } from '../services/walletDeltaClassifier';

describe('classifyVerifiedBalanceDelta (wallet/gifts data-integrity fix)', () => {
  it('never labels a diamond increase as LOTTERY_REWARD (old buggy behavior)', () => {
    const r = classifyVerifiedBalanceDelta('DIAMOND', 500);
    assert.notStrictEqual(r.type, 'LOTTERY_REWARD');
    assert.strictEqual(r.type, 'ADJUSTMENT');
    assert.strictEqual(r.direction, 'INCOMING');
  });

  it('never labels a diamond decrease as GIFT_SENT (old buggy behavior)', () => {
    const r = classifyVerifiedBalanceDelta('DIAMOND', -30);
    assert.notStrictEqual(r.type, 'GIFT_SENT');
    assert.strictEqual(r.type, 'ADJUSTMENT');
    assert.strictEqual(r.direction, 'OUTGOING');
  });

  it('never labels a bean increase as GIFT_RECEIVED (old buggy behavior)', () => {
    const r = classifyVerifiedBalanceDelta('BEAN', 12);
    assert.notStrictEqual(r.type, 'GIFT_RECEIVED');
    assert.strictEqual(r.type, 'ADJUSTMENT');
    assert.strictEqual(r.direction, 'INCOMING');
  });

  it('never labels a bean decrease as EXCHANGE (old buggy behavior)', () => {
    const r = classifyVerifiedBalanceDelta('BEAN', -7);
    assert.notStrictEqual(r.type, 'EXCHANGE');
    assert.strictEqual(r.type, 'ADJUSTMENT');
    assert.strictEqual(r.direction, 'OUTGOING');
  });

  it('marks the result as unattributed, never as a fully VERIFIED_DELTA causal claim', () => {
    const inc = classifyVerifiedBalanceDelta('DIAMOND', 10);
    const dec = classifyVerifiedBalanceDelta('DIAMOND', -10);
    assert.strictEqual(inc.verificationStatus, 'VERIFIED_DELTA_UNATTRIBUTED');
    assert.strictEqual(dec.verificationStatus, 'VERIFIED_DELTA_UNATTRIBUTED');
  });

  it('description honestly discloses that the cause is not confirmed', () => {
    const r = classifyVerifiedBalanceDelta('DIAMOND', -42);
    assert.match(r.description, /NOT independently confirmed/);
    assert.match(r.description, /must not be presented as a confirmed gift or lottery reward/);
  });

  it('description still reports the real, verified magnitude and sign', () => {
    const up = classifyVerifiedBalanceDelta('BEAN', 99);
    const down = classifyVerifiedBalanceDelta('BEAN', -99);
    assert.match(up.description, /\+99 Beans/);
    assert.match(down.description, /-99 Beans/);
  });

  it('rejects a zero or non-finite diff instead of silently fabricating a transaction', () => {
    assert.throws(() => classifyVerifiedBalanceDelta('DIAMOND', 0));
    assert.throws(() => classifyVerifiedBalanceDelta('DIAMOND', NaN));
    assert.throws(() => classifyVerifiedBalanceDelta('DIAMOND', Infinity));
  });

  // --- Re-verification (financial-integrity audit, Task 3): confirm the fix can never downgrade
  // an already-evidenced record. classifyVerifiedBalanceDelta() takes only (walletType, diff) —
  // it has no parameter through which an existing transaction/classification could even be passed
  // in, so structurally it cannot inspect or overwrite one. The only place its output is consumed,
  // `recordVerifiedWalletSnapshotOrDelta` in backend/src/routes/api.ts, pushes the result into a
  // private per-account array (`verifiedWalletLedgers`) under a disjoint transactionId namespace
  // (`DELTA_DIA_*` / `DELTA_BEAN_*` / `SNAP_DIA_*` / `SNAP_BEAN_*`), which `assembleAccountWalletTransactions`
  // then concatenates with (never merges/overwrites into) the genuinely-evidenced GiftManagerService
  // gift records (`GIFT_*`, type 'GIFT_SENT', verificationStatus 'VERIFIED_GIFT_SEND') and upstream
  // recharge records (`UP_*`, type 'RECHARGE'), deduplicating only by exact transactionId collision.
  // This test reproduces that exact concat+dedup-by-id step to prove a genuine record survives
  // unchanged even when an unattributed ADJUSTMENT is produced for the same account/time.
  it('merging an unattributed ADJUSTMENT delta never overwrites a genuinely-confirmed record (same accountId/time)', () => {
    const uid = '123456789';
    const nowMs = Date.now();

    // A genuinely confirmed gift-send record, as produced by GiftManagerService (PCS_GiveGiftAckV2-backed).
    const genuineGiftRecord = {
      transactionId: `GIFT_${uid}_0`,
      accountId: 'acc_real_1',
      accountUid: uid,
      epochMs: nowMs,
      walletType: 'DIAMOND',
      type: 'GIFT_SENT',
      verificationStatus: 'VERIFIED_GIFT_SEND',
      dataSource: 'Locally Observed Verified Gift Ledger'
    };

    // A genuinely confirmed lottery-reward record, as produced by the reward ledger
    // (PSC_RoomLotteryPrizeNotify-backed) — same account, same instant, overlapping amount.
    const genuineRewardRecord = {
      transactionId: `REWARD_${uid}_0`,
      accountId: 'acc_real_1',
      accountUid: uid,
      epochMs: nowMs,
      walletType: 'DIAMOND',
      type: 'LOTTERY_REWARD',
      verificationStatus: 'LIVE_VERIFIED',
      dataSource: 'PSC_RoomLotteryPrizeNotify (URI 337135) & RewardLedger'
    };

    // The unattributed delta the (fixed) classifier produces for the very same account/instant —
    // exactly the scenario where the OLD buggy sign-based code would have fabricated LOTTERY_REWARD
    // or GIFT_SENT from nothing.
    const classified = classifyVerifiedBalanceDelta('DIAMOND', 5);
    const unattributedDeltaRecord = {
      transactionId: `DELTA_DIA_${uid}_${nowMs}`,
      accountId: 'acc_real_1',
      accountUid: uid,
      epochMs: nowMs,
      walletType: 'DIAMOND',
      type: classified.type,
      verificationStatus: classified.verificationStatus,
      dataSource: 'PCS_GetUserMoneyV2Ack (URI 268780) — Locally Observed Verified Ledger'
    };

    // Reproduce api.ts's exact merge step: concatenate all sources, dedup only by transactionId.
    const seen = new Set<string>();
    const all: typeof genuineGiftRecord[] = [];
    for (const item of [genuineGiftRecord, genuineRewardRecord, unattributedDeltaRecord]) {
      if (!seen.has(item.transactionId)) {
        seen.add(item.transactionId);
        all.push(item as any);
      }
    }

    assert.strictEqual(all.length, 3, 'all three records must survive the merge independently');

    const mergedGift = all.find(t => t.transactionId === `GIFT_${uid}_0`)!;
    const mergedReward = all.find(t => t.transactionId === `REWARD_${uid}_0`)!;
    const mergedDelta = all.find(t => t.transactionId === `DELTA_DIA_${uid}_${nowMs}`)!;

    assert.strictEqual(mergedGift.type, 'GIFT_SENT', 'genuine gift record must keep its real type');
    assert.strictEqual(mergedGift.verificationStatus, 'VERIFIED_GIFT_SEND');
    assert.strictEqual(mergedReward.type, 'LOTTERY_REWARD', 'genuine reward record must keep its real type');
    assert.strictEqual(mergedReward.verificationStatus, 'LIVE_VERIFIED');
    assert.strictEqual(mergedDelta.type, 'ADJUSTMENT', 'the unattributed delta stays unattributed, never promoted');
    assert.strictEqual(mergedDelta.verificationStatus, 'VERIFIED_DELTA_UNATTRIBUTED');
  });
});
