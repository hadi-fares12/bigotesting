import { DataStore } from './store';
import { NtfyService, NtfyConfig } from './ntfyService';

export type { NtfyConfig };

const MAX_LINES = 15;

export class NtfyNotifier {
  private static instance: NtfyNotifier;
  private prevBalances = new Map<string, number | null>();
  private attached = false;

  static getInstance(): NtfyNotifier {
    if (!NtfyNotifier.instance) NtfyNotifier.instance = new NtfyNotifier();
    return NtfyNotifier.instance;
  }

  private get config(): NtfyConfig {
    return NtfyService.getInstance().getConfig();
  }

  updateConfig(update: Partial<NtfyConfig>): NtfyConfig {
    return NtfyService.getInstance().updateConfig(update);
  }

  getConfig(): NtfyConfig {
    return this.config;
  }

  async send(title: string, message: string, priority = 3, tags: string[] = []): Promise<boolean> {
    const r = await NtfyService.getInstance().send(title, message, {
      priority: String(Math.max(1, Math.min(5, priority))),
      tags: tags.length ? tags.join(',') : undefined,
    });
    return r.ok;
  }

  attachToStore(store: DataStore): void {
    if (this.attached) return;
    this.attached = true;
    setInterval(() => {
      if (!this.config.enabled) return;
      this.checkBalanceChanges(store);
    }, 120000);
  }

  private summarize(lines: string[]): string {
    return lines.length > MAX_LINES
      ? `${lines.slice(0, MAX_LINES).join('\n')}\n…and ${lines.length - MAX_LINES} more`
      : lines.join('\n');
  }

  private checkBalanceChanges(store: DataStore): void {
    const balances = Array.from(store.walletBalances.values());
    if (balances.length === 0) return;

    let totalDiamonds = 0;
    let totalBeans = 0;
    const deductions: string[] = [];
    const gains: string[] = [];

    for (const bal of balances) {
      const key = `${bal.bigoId}_${bal.currency}`;
      const prev = this.prevBalances.get(key);
      const current = bal.balance;
      if (bal.currency === 'DIAMONDS') totalDiamonds += current ?? 0;
      if (bal.currency === 'BEANS') totalBeans += current ?? 0;
      if (prev !== undefined && prev !== null && current !== null && current !== prev) {
        const diff = (current ?? 0) - (prev ?? 0);
        if (diff < 0) deductions.push(`@${bal.bigoId}: -${Math.abs(diff)} ${bal.currency} (now ${current})`);
        else gains.push(`@${bal.bigoId}: +${diff} ${bal.currency} (now ${current})`);
      }
      this.prevBalances.set(key, current);
    }

    const totals = `\n\nTotal 💎: ${totalDiamonds.toLocaleString()} | Total 🫘: ${totalBeans.toLocaleString()}`;
    if (deductions.length > 0 && this.config.notifyOnTransaction) {
      this.send(`Wallet deduction (${deductions.length})`, this.summarize(deductions) + totals, 3, ['chart_with_downwards_trend']).catch(() => {});
    }
    if (gains.length > 0 && this.config.notifyOnBalanceChange) {
      this.send(`Balance update (${gains.length})`, this.summarize(gains) + totals, 2, ['chart_with_upwards_trend']).catch(() => {});
    }
  }

  async sendTest(): Promise<boolean> {
    const store = DataStore.getInstance();
    const balances = Array.from(store.walletBalances.values());
    const totalDiamonds = balances.filter(b => b.currency === 'DIAMONDS').reduce((s, b) => s + (b.balance ?? 0), 0);
    const totalBeans = balances.filter(b => b.currency === 'BEANS').reduce((s, b) => s + (b.balance ?? 0), 0);
    return this.send(
      'BIGO Diamond — Test Notification',
      `Ntfy is connected!\nTopic: ${this.config.topic}\n\nTotal Diamonds: ${totalDiamonds.toLocaleString()}\nTotal Beans: ${totalBeans.toLocaleString()}`,
      3,
      ['white_check_mark', 'bell']
    );
  }
}
