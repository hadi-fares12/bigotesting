/**
 * Automatic wallet sweep policy (2026-12-06).
 *
 * Every account read in the automatic sweep costs a fresh Linkd login at BIGO when the account has no live room socket.
 * On 2026-12-06 the sweep logged in 1,103 accounts per hour, and 751 of them never answered the wallet request; 749 of
 * those 751 had been kicked by BIGO on 2026-12-05 (666 with an automatic punishment notice). Logging them in again every
 * hour is an automatic retry against restricted accounts.
 *
 * Rule: when Java reports that BIGO did not answer an account's wallet request (HTTP 200 with status "ERROR"), the
 * automatic sweep leaves that account alone for NO_ANSWER_HOLD_MS. A later answer for the account - from an operator's
 * single-account refresh or from any other read - lifts the hold. Failures of our own (Java unreachable, timeouts) are
 * not BIGO verdicts and never set a hold, so an outage cannot stop the sweep for every account.
 * The holds live in process memory: after a Node restart each held account is read once more by the first sweep.
 */
export const NO_ANSWER_HOLD_MS = 24 * 60 * 60_000;

export type SweepOutcome = 'ANSWERED' | 'NO_ANSWER_FROM_BIGO' | 'LOCAL_FAILURE';

/** Classifies one Java wallet call: its resolved value, or the error it threw. */
export function classifyWalletCall(result: any, thrown: unknown): SweepOutcome {
  if (thrown !== undefined && thrown !== null) return 'LOCAL_FAILURE';
  if (result && result.status === 'SUCCESS') return 'ANSWERED';
  if (result && result.status === 'ERROR') return 'NO_ANSWER_FROM_BIGO';
  return 'LOCAL_FAILURE';
}

export class WalletSweepHolds {
  private readonly heldSince = new Map<string, number>();

  constructor(private readonly holdMs: number = NO_ANSWER_HOLD_MS) {}

  /** True while the account is held; an expired hold is dropped. */
  isHeld(accountId: string, now: number): boolean {
    const since = this.heldSince.get(accountId);
    if (since === undefined) return false;
    if (now - since < this.holdMs) return true;
    this.heldSince.delete(accountId);
    return false;
  }

  /** Books the outcome of an automatic sweep read. */
  recordSweepOutcome(accountId: string, outcome: SweepOutcome, now: number): void {
    if (outcome === 'ANSWERED') this.heldSince.delete(accountId);
    else if (outcome === 'NO_ANSWER_FROM_BIGO') this.heldSince.set(accountId, now);
    // LOCAL_FAILURE: our side failed, BIGO said nothing - keep whatever was there.
  }

  /** An answer from BIGO through any other path (e.g. an operator's single-account refresh) lifts the hold. */
  recordAnswer(accountId: string): void {
    this.heldSince.delete(accountId);
  }

  /** Accounts the next sweep may read, in their original order. */
  due<T extends { id: string }>(accounts: T[], now: number): T[] {
    return accounts.filter(a => !this.isHeld(a.id, now));
  }

  heldCount(now: number): number {
    let n = 0;
    for (const id of Array.from(this.heldSince.keys())) if (this.isHeld(id, now)) n++;
    return n;
  }
}
