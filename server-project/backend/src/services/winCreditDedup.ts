// Release 4 (QA F1): one lottery win must be counted once in the winnings summary.
//
// A credited lottery prize reaches MariaDB twice: as a prize-bearing lottery_results row (or an in-memory
// reward-ledger win) and as the wallet-verified BALANCE_IN history row that recordBalanceChanges writes
// when the BIGO wallet grows by the same amount. getPersistedWins() and /lottery/winnings-summary listed
// both and summed them (one 5-diamond win -> 10).
//
// A wallet credit is treated as the same money as a win only when ALL of these hold:
//   - same account (account id or BIGO id),
//   - same currency,
//   - same amount (> 0),
//   - timestamps within +/- 15 minutes,
// and each win absorbs at most one credit (each credit is matched at most once). Unmatched credits stay.

export const WIN_CREDIT_MATCH_WINDOW_MS = 15 * 60 * 1000;

export interface CreditKey {
  /** Account id and/or BIGO id; empty values are ignored. */
  ids: Array<string | null | undefined>;
  currency: string | null | undefined;
  amount: number;
  /** Epoch milliseconds; NaN never matches. */
  timeMs: number;
}

function norm(ids: Array<string | null | undefined>): Set<string> {
  const s = new Set<string>();
  for (const x of ids) if (x !== null && x !== undefined && String(x).trim() !== '') s.add(String(x).trim());
  return s;
}

export function toTimeMs(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  if (typeof v === 'string' && v) return new Date(v).getTime();
  return NaN;
}

/**
 * Returns the indexes of `credits` that duplicate one of `wins`. Greedy, closest-in-time win first,
 * one-to-one. Wins with amount <= 0 never absorb anything.
 */
export function dedupeWalletCreditsAgainstWins(
  wins: CreditKey[],
  credits: CreditKey[],
  windowMs: number = WIN_CREDIT_MATCH_WINDOW_MS,
): Set<number> {
  const used = new Set<number>();
  const dup = new Set<number>();
  const winIds = wins.map((w) => norm(w.ids));
  credits.forEach((c, ci) => {
    const amount = Number(c.amount);
    if (!(amount > 0) || !Number.isFinite(c.timeMs)) return;
    const cur = String(c.currency || 'DIAMONDS').toUpperCase();
    const cIds = norm(c.ids);
    let best = -1;
    let bestDt = Infinity;
    wins.forEach((w, wi) => {
      if (used.has(wi)) return;
      if (!(Number(w.amount) > 0) || Number(w.amount) !== amount) return;
      if (String(w.currency || 'DIAMONDS').toUpperCase() !== cur) return;
      if (!Number.isFinite(w.timeMs)) return;
      const dt = Math.abs(w.timeMs - c.timeMs);
      if (dt > windowMs) return;
      let same = false;
      for (const id of cIds) if (winIds[wi].has(id)) { same = true; break; }
      if (!same) return;
      if (dt < bestDt) { bestDt = dt; best = wi; }
    });
    if (best >= 0) {
      used.add(best);
      dup.add(ci);
    }
  });
  return dup;
}
