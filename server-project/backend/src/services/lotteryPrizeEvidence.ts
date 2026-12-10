// Pure helpers that turn a Java `/internal/my-lotteries/all` record into a lottery win to persist.
//
// Bug fixed: recordParticipation() in historyAndAlerts.ts computed the prize as
//   String(r.verifiedReward || '0').match(/(\d+)/)
// `verifiedReward` is EVENT-level. Java only fills it while the event is in activeLotteries, and
// LotteryService.handlePrizeNotify moves a won event to expiredLotteries in the same call. So for
// every real win the field arrived as null, '0' was parsed, the `r.prizeNum` fallback never ran,
// and lottery_results.prize_amount stayed 0. (That fallback was also wrong: prizeNum is the
// event's ANNOUNCED prize, not what the provider credited to this account.)
//
// The only per-record, provider-only source of the credited amount is the record's
// trustedResponseEvidence. LotteryService.handlePrizeNotify alone writes it, as
//   "PSC_RoomLotteryPrizeNotify (URI 337135) isWin=<0|1>, prize=<prizeNum> <unit>, finishPeopleNum=<n>"
// The amount is taken from there, and only from there. It is never inferred from a balance delta,
// the announced prize, or the caller-settable `detail` / `confirmationSource` fields.

export type ProviderPrizeCurrency = 'DIAMONDS' | 'BEANS' | 'OTHER';

export interface ProviderPrizeNotify {
  isWin: boolean;
  prizeNum: number;
  unit: string;
  currency: ProviderPrizeCurrency;
  evidence: string;
}

const PRIZE_NOTIFY_RE =
  /^PSC_RoomLotteryPrizeNotify \(URI 337135\) isWin=(\d+), prize=(\d+) ([^,]+), finishPeopleNum=(-?\d+)/;

/** Parses the provider prize-notify evidence string. Returns null if it is not exactly that shape. */
export function parseProviderPrizeNotifyEvidence(evidence: unknown): ProviderPrizeNotify | null {
  if (typeof evidence !== 'string') return null;
  const m = evidence.trim().match(PRIZE_NOTIFY_RE);
  if (!m) return null;
  const prizeNum = Number(m[2]);
  if (!Number.isSafeInteger(prizeNum) || prizeNum < 0) return null;
  const unit = m[3].trim();
  // Unit text comes from RoomLotteryActMember.decodePrizeType: 1 -> "Diamonds", 2 -> "Beans".
  const u = unit.toLowerCase();
  const currency: ProviderPrizeCurrency = u === 'diamonds' ? 'DIAMONDS' : u === 'beans' ? 'BEANS' : 'OTHER';
  return { isWin: m[1] === '1', prizeNum, unit, currency, evidence: evidence.trim() };
}

export interface WinToPersist {
  eventId: string;
  accountId: string;
  roomId: string;
  /** lottery_results.prize_type: 1 = diamonds, 2 = beans, 3 = other/custom (only from provider unit). */
  prizeType: number;
  /** Provider-credited amount; 0 when the notify carried no currency amount. */
  prizeAmount: number;
  /** Set only when the provider notify carried a DIAMONDS/BEANS amount > 0. */
  creditedCurrency: 'DIAMONDS' | 'BEANS' | null;
  notify: ProviderPrizeNotify | null;
  recordTimestamp: Date | null;
}

/**
 * Decides whether a my-lotteries record is a win for THIS account and what the provider credited.
 * Per-record only: the event-level `drawResult` is shared by every participant of the event (and a
 * later isWin=0 notify for another account overwrites it), so it is not used to mark a win.
 */
export function winFromMyLotteryRecord(r: any): WinToPersist | null {
  if (!r || !r.accountId || !r.eventId) return null;
  const notify = parseProviderPrizeNotifyEvidence(r.trustedResponseEvidence);
  const isWin = r.state === 'REWARD_VERIFIED' || (notify !== null && notify.isWin);
  if (!isWin) return null;
  // A record can be REWARD_VERIFIED via another path while its evidence still says isWin=0; never
  // take an amount from a losing notify.
  const winNotify = notify && notify.isWin ? notify : null;
  const credited = winNotify && winNotify.prizeNum > 0 && winNotify.currency !== 'OTHER' ? winNotify.currency : null;
  let prizeType = 1;
  if (winNotify) prizeType = winNotify.currency === 'BEANS' ? 2 : winNotify.currency === 'OTHER' ? 3 : 1;
  else if (Number(r.prizeType) === 2) prizeType = 2;
  const ts = r.timestamp ? new Date(r.timestamp) : null;
  return {
    eventId: String(r.eventId),
    accountId: String(r.accountId),
    roomId: String(r.roomId || '0'),
    prizeType,
    prizeAmount: credited ? winNotify!.prizeNum : 0,
    creditedCurrency: credited,
    notify: winNotify,
    recordTimestamp: ts && !isNaN(ts.getTime()) ? ts : null,
  };
}
