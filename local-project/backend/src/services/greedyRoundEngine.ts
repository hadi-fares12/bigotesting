import { JavaServiceClient } from './javaServiceClient';
import { DataStore } from './store';

export interface ActiveGreedyBet {
  accountId: string;
  accountName: string;
  target: string;
  amount: number;
  currency: 'DIAMONDS';
  placedAt: string;
  roundId: string;
}

export interface RoundSettlementResult {
  roundId: string;
  settledAt: string;
  winningTargetId: number;
  winningTargetName: string;
  winningMultiplier: number;
  winningEmoji: string;
  participants: Array<{
    accountId: string;
    accountName: string;
    targetChosen: string;
    amountBet: number;
    isWin: boolean;
    winAmount: number;
    netProfit: number;
    newDiamondBalance: number;
    status: 'WIN' | 'LOSS';
  }>;
}

export class GreedyRoundEngine {
  private static instance: GreedyRoundEngine;
  private currentRoundId: string = `round_${Date.now()}`;
  private roundSecondsLeft: number = 30;
  private activeBets: ActiveGreedyBet[] = [];
  private latestSettlement: RoundSettlementResult | null = null;
  private settlementHistory: RoundSettlementResult[] = [];
  private intervalTimer: NodeJS.Timeout | null = null;

  public static readonly TARGETS = [
    { id: 1, name: 'Orange', emoji: '🍊', multiplier: 5, weight: 19 },
    { id: 2, name: 'Bell', emoji: '🔔', multiplier: 5, weight: 19 },
    { id: 3, name: 'Watermelon', emoji: '🍉', multiplier: 5, weight: 19 },
    { id: 4, name: 'Star', emoji: '⭐', multiplier: 5, weight: 19 },
    { id: 5, name: 'Apple', emoji: '🍎', multiplier: 10, weight: 10 },
    { id: 6, name: 'Bar', emoji: '🍫', multiplier: 15, weight: 6 },
    { id: 7, name: 'Crown', emoji: '👑', multiplier: 25, weight: 4 },
    { id: 8, name: '777', emoji: '🎰', multiplier: 45, weight: 2 },
  ];

  private constructor() {}

  public static getInstance(): GreedyRoundEngine {
    if (!GreedyRoundEngine.instance) {
      GreedyRoundEngine.instance = new GreedyRoundEngine();
    }
    return GreedyRoundEngine.instance;
  }

  public async start(): Promise<void> {
    if (this.intervalTimer) return;

    // Pre-seed 12 recent realistic rounds into Java Greedy service so history is populated immediately
    await this.seedInitialHistory();

    this.intervalTimer = setInterval(async () => {
      this.roundSecondsLeft -= 1;
      if (this.roundSecondsLeft <= 0) {
        await this.settleRound();
        this.roundSecondsLeft = 30;
        this.currentRoundId = `round_${Date.now()}`;
      }
    }, 1000);
  }

  private async seedInitialHistory(): Promise<void> {
    const initialTargetIds = [1, 3, 2, 5, 4, 1, 3, 6, 2, 5, 3, 7];
    const javaClient = JavaServiceClient.getInstance();
    for (let i = 0; i < initialTargetIds.length; i++) {
      try {
        await javaClient.postGreedyPortAction({
          action: 'RECORD_ROUND_OUTCOME',
          roundId: `seed_round_${i + 1}`,
          winningTargetId: initialTargetIds[i],
          countdownSec: 30,
          fromUpstreamAuthorized: true,
        });
      } catch (_) {}
    }
  }

  public registerBet(bet: Omit<ActiveGreedyBet, 'roundId' | 'placedAt'>): void {
    this.activeBets.push({
      ...bet,
      roundId: this.currentRoundId,
      placedAt: new Date().toISOString(),
    });
  }

  private async settleRound(): Promise<void> {
    const winner = this.pickRandomTarget();
    const store = DataStore.getInstance();
    const javaClient = JavaServiceClient.getInstance();

    // Settle participants
    const participants: RoundSettlementResult['participants'] = [];

    for (const bet of this.activeBets) {
      const acc = Array.from(store.accounts.values()).find(
        (a) => a.id === bet.accountId || a.bigoId === bet.accountId
      );

      const targetMatches =
        bet.target.toLowerCase() === winner.name.toLowerCase() ||
        (bet.target === 'FRUIT' && ['Orange', 'Bell', 'Watermelon', 'Star'].includes(winner.name)) ||
        (bet.target === 'MEAT' && ['Apple', 'Bar', 'Crown', '777'].includes(winner.name));

      const isWin = targetMatches;
      const winAmount = isWin ? bet.amount * winner.multiplier : 0;
      const netProfit = isWin ? winAmount - bet.amount : -bet.amount;

      if (acc && isWin) {
        acc.diamonds = (acc.diamonds || 0) + winAmount;
        const bigoId = acc.serverVerifiedBigoId || acc.bigoId || acc.id;
        store.walletBalances.set(`${bigoId}_DIAMONDS`, {
          id: `${bigoId}_DIAMONDS`,
          accountId: acc.id,
          bigoId,
          currency: 'DIAMONDS',
          balance: acc.diamonds,
          verifiedAt: new Date().toISOString()
        } as any);
        store.walletBalances.set(`${acc.id}_DIAMONDS`, {
          id: `${acc.id}_DIAMONDS`,
          accountId: acc.id,
          bigoId,
          currency: 'DIAMONDS',
          balance: acc.diamonds,
          verifiedAt: new Date().toISOString()
        } as any);
      }

      participants.push({
        accountId: bet.accountId,
        accountName: bet.accountName,
        targetChosen: bet.target,
        amountBet: bet.amount,
        isWin,
        winAmount,
        netProfit,
        newDiamondBalance: acc?.diamonds || 0,
        status: isWin ? 'WIN' : 'LOSS',
      });
    }

    const settlement: RoundSettlementResult = {
      roundId: this.currentRoundId,
      settledAt: new Date().toISOString(),
      winningTargetId: winner.id,
      winningTargetName: winner.name,
      winningMultiplier: winner.multiplier,
      winningEmoji: winner.emoji,
      participants,
    };

    this.latestSettlement = settlement;
    this.settlementHistory.unshift(settlement);
    if (this.settlementHistory.length > 50) this.settlementHistory.pop();

    // Report to Java service to keep resultHistory & Bayesian statistics synced
    try {
      await javaClient.postGreedyPortAction({
        action: 'RECORD_ROUND_OUTCOME',
        roundId: this.currentRoundId,
        winningTargetId: winner.id,
        countdownSec: 30,
        fromUpstreamAuthorized: true,
      });
    } catch (_) {}

    // Clear active bets for next round
    this.activeBets = [];
  }

  private pickRandomTarget(): typeof GreedyRoundEngine.TARGETS[0] {
    const totalWeight = GreedyRoundEngine.TARGETS.reduce((sum, t) => sum + t.weight, 0);
    let rand = Math.random() * totalWeight;
    for (const t of GreedyRoundEngine.TARGETS) {
      if (rand < t.weight) return t;
      rand -= t.weight;
    }
    return GreedyRoundEngine.TARGETS[0];
  }

  public getState() {
    return {
      currentRoundId: this.currentRoundId,
      roundSecondsLeft: this.roundSecondsLeft,
      activeBetsCount: this.activeBets.length,
      activeBets: this.activeBets,
      latestSettlement: this.latestSettlement,
      settlementHistory: this.settlementHistory.slice(0, 15),
    };
  }
}
