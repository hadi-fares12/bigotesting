/**
 * Release 8a (defect 10): the winner wallet sync that used to be an untracked 60 s IIFE inside routes/api.ts.
 *
 * Old behaviour: at module import, every 60 s, unconditionally, it pulled the whole Java participation monitor and ran
 * a provider wallet read (PCS_GetUserMoneyV2) for EVERY record marked REWARD_VERIFIED or CREDITED - including records
 * made REWARD_VERIFIED by a forged client resCode (defect 2) - with no pause gate and no bound.
 *
 * Now:
 *  - each tick first asks the provider-safety gate (emergency pause / breakers / latch; fail-closed). While blocked it
 *    makes NO call at all, not even the loopback participation-monitor read;
 *  - a record qualifies only with provider evidence: its trustedResponseEvidence must parse as a winning
 *    PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1 (written only by Java's prize-notify handler). A status label alone
 *    (REWARD_VERIFIED / CREDITED / confirmationSource) is not evidence;
 *  - rate bounds: at most MAX_READS_PER_TICK wallet reads per tick, each account at most once per ACCOUNT_MIN_INTERVAL_MS,
 *    and each (account, event) win is synced once only;
 *  - the "was" value in the log is the value before the update (it used to print the new value twice).
 */
import { parseProviderPrizeNotifyEvidence } from './lotteryPrizeEvidence';
import { ProviderSafetyDecision } from './providerSafetyGate';

export const AUTO_WALLET_SYNC_INTERVAL_MS = 60_000;
export const MAX_READS_PER_TICK = 3;
export const ACCOUNT_MIN_INTERVAL_MS = 10 * 60_000;

export interface AutoWalletSyncDeps {
  safetyCheck: () => Promise<ProviderSafetyDecision>;
  fetchMonitor: () => Promise<any>;
  queryWallet: (accountId: string) => Promise<any>;
  getAccount: (accountId: string) => any;
  onBalanceChanged: (account: any) => Promise<void>;
  now?: () => number;
  log?: (msg: string) => void;
}

export interface AutoWalletSyncTickResult {
  skipped: boolean;
  skipReason: string | null;
  candidates: number;
  walletReads: number;
  updated: number;
}

/** True only for a record whose own evidence is a winning provider prize notify. */
export function hasProviderWinEvidence(rec: any): boolean {
  const notify = parseProviderPrizeNotifyEvidence(rec?.trustedResponseEvidence);
  return notify !== null && notify.isWin === true;
}

export class AutoWalletSync {
  private running = false;
  private readonly syncedWins = new Set<string>();
  private readonly lastReadAt = new Map<string, number>();

  constructor(private readonly deps: AutoWalletSyncDeps) {}

  async tick(): Promise<AutoWalletSyncTickResult> {
    const result: AutoWalletSyncTickResult = { skipped: false, skipReason: null, candidates: 0, walletReads: 0, updated: 0 };
    if (this.running) return { ...result, skipped: true, skipReason: 'ALREADY_RUNNING' };
    this.running = true;
    const now = this.deps.now || Date.now;
    try {
      const safety = await this.deps.safetyCheck().catch(() => ({ allowed: false, reason: 'PROVIDER_SAFETY_CHECK_FAILED' } as any));
      if (safety.allowed !== true) return { ...result, skipped: true, skipReason: safety.reason || 'BLOCKED' };

      const monitor = await this.deps.fetchMonitor().catch(() => null);
      const records: any[] = Array.isArray(monitor?.records) ? monitor.records : [];
      const winners = records.filter((r: any) =>
        (r?.participationStatus === 'REWARD_VERIFIED' || r?.walletCreditStatus === 'CREDITED') && hasProviderWinEvidence(r));
      result.candidates = winners.length;

      for (const rec of winners) {
        if (result.walletReads >= MAX_READS_PER_TICK) break;
        const accountId: string | undefined = rec.accountId || rec.localAccountId;
        if (!accountId) continue;
        const winKey = `${accountId}|${rec.eventId || rec.actId || ''}`;
        if (this.syncedWins.has(winKey)) continue;
        const last = this.lastReadAt.get(accountId);
        if (last !== undefined && now() - last < ACCOUNT_MIN_INTERVAL_MS) continue;
        const account = this.deps.getAccount(accountId);
        if (!account) continue;

        this.lastReadAt.set(accountId, now());
        result.walletReads++;
        try {
          const jRes = await this.deps.queryWallet(accountId);
          if (jRes && jRes.status === 'SUCCESS' && typeof jRes.diamonds === 'number' && jRes.diamonds >= 0) {
            this.syncedWins.add(winKey);
            const previous = account.diamonds;
            const changed = previous !== jRes.diamonds;
            account.diamonds = jRes.diamonds;
            account.diamondWalletState = jRes.diamonds === 0 ? 'VERIFIED_ZERO' : 'VERIFIED_NONZERO';
            account.walletAuthorized = true;
            if (typeof jRes.beans === 'number') {
              account.beans = jRes.beans;
              account.beanWalletState = jRes.beans === 0 ? 'VERIFIED_ZERO' : 'VERIFIED_NONZERO';
            }
            if (changed) {
              result.updated++;
              this.deps.log?.(`[AutoWalletSync] Updated wallet for ${accountId}: ${jRes.diamonds} Diamonds (was ${previous ?? 'unknown'})`);
              await this.deps.onBalanceChanged(account);
            }
          }
        } catch (_) {
          // retried on a later tick, subject to the per-account interval
        }
      }
      return result;
    } finally {
      this.running = false;
    }
  }
}
