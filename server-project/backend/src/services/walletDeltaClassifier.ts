// walletDeltaClassifier.ts
//
// BUG BEING FIXED (wallet/gifts audit, isolated workspace only — not deployed to production):
//
// `recordVerifiedWalletSnapshotOrDelta` in backend/src/routes/api.ts previously classified any
// observed balance delta purely by its SIGN:
//   - diamonds increased  -> labeled type 'LOTTERY_REWARD'
//   - diamonds decreased  -> labeled type 'GIFT_SENT'
//   - beans increased     -> labeled type 'GIFT_RECEIVED'
//   - beans decreased     -> labeled type 'EXCHANGE'
//
// None of those labels were backed by any actual confirming evidence (no PCS_GiveGiftAckV2,
// no PCS_RoomLotteryPrizeNotify, no PCS_SendGiftReq, nothing). The ONLY thing verified was that
// the raw balance number changed between two polls. A diamond top-up, an admin correction, an
// upstream currency exchange, or literally any other cause would be mislabeled as a confirmed
// "Lottery Reward" or "Gift Sent" event in the wallet history UI (WalletFinanceCenter.tsx lets
// operators filter directly on these type values), which is a real financial-event provenance bug:
// a specific causal claim ("this delta was a gift" / "this delta was a lottery win") was being
// manufactured from an unrelated signal (a bare balance comparison) rather than from genuine
// provider confirmation. Genuinely confirmed GIFT_SENT entries (from GiftManagerService, backed by
// PCS_GiveGiftAckV2 evidence) and genuinely confirmed LOTTERY_REWARD entries (from the reward ledger,
// backed by PCS_RoomLotteryPrizeNotify) are unaffected by this fix — they come from a different,
// already-evidenced code path and keep their real type labels.
//
// FIX: an unattributed balance delta is now always reported as 'ADJUSTMENT' (a type value that
// already existed in the VerifiedWalletTransaction union for exactly this "cause unknown" case),
// with verificationStatus 'VERIFIED_DELTA_UNATTRIBUTED' and a description that says plainly that the
// cause was not independently confirmed. This keeps the (real, verified) balance delta visible while
// removing the fabricated causal label.

export type WalletCurrencyType = 'DIAMOND' | 'BEAN';

export interface BalanceDeltaClassification {
  /** Always 'ADJUSTMENT' for an unattributed delta — never a specific causal claim. */
  type: 'ADJUSTMENT';
  direction: 'INCOMING' | 'OUTGOING';
  verificationStatus: 'VERIFIED_DELTA_UNATTRIBUTED';
  description: string;
}

/**
 * Classifies a verified (polled) balance delta WITHOUT inventing a specific cause.
 * `diff` is `newBalance - previousBalance` and must be non-zero.
 */
export function classifyVerifiedBalanceDelta(
  walletType: WalletCurrencyType,
  diff: number
): BalanceDeltaClassification {
  if (!Number.isFinite(diff) || diff === 0) {
    throw new Error('classifyVerifiedBalanceDelta requires a non-zero finite diff');
  }
  const unit = walletType === 'DIAMOND' ? 'Diamonds' : 'Beans';
  const direction: 'INCOMING' | 'OUTGOING' = diff > 0 ? 'INCOMING' : 'OUTGOING';
  const magnitude = Math.abs(diff);
  const changeWord = diff > 0 ? 'increase' : 'decrease';
  const sign = diff > 0 ? '+' : '-';
  return {
    type: 'ADJUSTMENT',
    direction,
    verificationStatus: 'VERIFIED_DELTA_UNATTRIBUTED',
    description:
      `Observed verified ${unit} ${changeWord} (${sign}${magnitude} ${unit}). ` +
      'The balance change itself is verified against the live BIGO wallet, but its cause is ' +
      'NOT independently confirmed by this event (no matching gift-send or lottery-reward evidence) ' +
      'and must not be presented as a confirmed gift or lottery reward. See Gift History / Reward ' +
      'Ledger for entries that carry genuine provider evidence.',
  };
}
