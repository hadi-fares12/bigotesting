import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import http from 'http';

export interface BotSourceConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  type: 'api' | 'html';
}

export interface BotRunConfig {
  targetCount: number;
  startIdx: number;
  password: string;
  sources: BotSourceConfig[];
  betweenDelayMs: number;
  dailyAutoRun: boolean;
  dailyRunHour: number; // 0-23
  dailyRunMinute: number; // 0-59
}

export interface BotStatus {
  isRunning: boolean;
  pid: number | null;
  startedAt: string | null;
  lastRunAt: string | null;
  lastCompletedCount: number;
  dailyAutoRun: boolean;
  dailyRunTime: string;
  nextScheduledRun: string | null;
  recentLogs: string[];
  totalCreatedAccounts: number;
  sources: BotSourceConfig[];
}

export class AutoBotManager {
  private static instance: AutoBotManager;
  private currentProcess: ChildProcess | null = null;
  private isRunning: boolean = false;
  private startedAt: string | null = null;
  private lastRunAt: string | null = null;
  private lastCompletedCount: number = 0;
  private recentLogs: string[] = [];
  private dailyTimer: NodeJS.Timeout | null = null;

  private config: BotRunConfig = {
    targetCount: 250,
    startIdx: 41,
    password: 'REDACTED_CONFIGURE_LOCALLY',
    betweenDelayMs: 15000,
    dailyAutoRun: true,
    dailyRunHour: 4, // 04:00 AM daily
    dailyRunMinute: 0,
    sources: [
      {
        id: 'tn-api',
        name: 'TemporaryNumber API (Fast)',
        url: 'https://temporarynumber.com/api/numbers',
        enabled: true,
        type: 'api'
      },
      {
        id: 'tn-html',
        name: 'TemporaryNumber UK Web',
        url: 'https://temporarynumber.com/temporary-phone-number/uk',
        enabled: true,
        type: 'html'
      },
      {
        id: 'rs-web',
        name: 'Receive-SMSS Web',
        url: 'https://receive-smss.com',
        enabled: true,
        type: 'html'
      },
      {
        id: 'quackr-web',
        name: 'Quackr.io Web',
        url: 'https://quackr.io/temporary-numbers',
        enabled: false,
        type: 'html'
      }
    ]
  };

  private constructor() {
    this.initScheduler();
  }

  public static getInstance(): AutoBotManager {
    if (!AutoBotManager.instance) {
      AutoBotManager.instance = new AutoBotManager();
    }
    return AutoBotManager.instance;
  }

  public getNextAccountIndex(): number {
    let maxIndex = 0;
    try {
      const resultsPath = path.resolve(__dirname, '..', '..', '..', 'created_accounts.txt');
      if (fs.existsSync(resultsPath)) {
        const lines = fs.readFileSync(resultsPath, 'utf8').split('\n');
        for (const l of lines) {
          const m = l.match(/^l-(\d+)/);
          if (m) {
            const idx = parseInt(m[1], 10);
            if (idx > maxIndex) maxIndex = idx;
          }
        }
      }
      const javaAccPath = path.resolve(__dirname, '..', '..', '..', 'java-service', 'data', 'accounts.txt');
      if (fs.existsSync(javaAccPath)) {
        const lines = fs.readFileSync(javaAccPath, 'utf8').split('\n');
        for (const l of lines) {
          const parts = l.split('|');
          if (parts.length > 4 && parts[4]) {
            const m = parts[4].match(/^l-(\d+)/);
            if (m) {
              const idx = parseInt(m[1], 10);
              if (idx > maxIndex) maxIndex = idx;
            }
          }
        }
      }
    } catch (_) {}
    return maxIndex > 0 ? maxIndex + 1 : 1;
  }

  public getConfig(): BotRunConfig {
    this.config.startIdx = Math.max(this.config.startIdx, this.getNextAccountIndex());
    return { ...this.config };
  }

  public updateConfig(newConfig: Partial<BotRunConfig>): BotRunConfig {
    this.config = {
      ...this.config,
      ...newConfig,
      sources: newConfig.sources || this.config.sources
    };
    this.initScheduler();
    return this.getConfig();
  }

  public getStatus(): BotStatus {
    const resultsPath = path.resolve(__dirname, '..', '..', '..', 'created_accounts.txt');
    let totalCreated = 0;
    if (fs.existsSync(resultsPath)) {
      const content = fs.readFileSync(resultsPath, 'utf8');
      const lines = content.split('\n').filter(l => l.trim().startsWith('l-'));
      totalCreated = lines.length;
    }

    // Read recent log lines from created_accounts.log
    const logPath = path.resolve(__dirname, '..', '..', '..', 'created_accounts.log');
    let logs: string[] = [];
    if (fs.existsSync(logPath)) {
      try {
        const raw = fs.readFileSync(logPath, 'utf8');
        logs = raw.split('\n').filter(Boolean).slice(-60);
      } catch (_) {}
    }

    const nextRun = this.calculateNextDailyRun();

    return {
      isRunning: this.isRunning,
      pid: this.currentProcess ? this.currentProcess.pid || null : null,
      startedAt: this.startedAt,
      lastRunAt: this.lastRunAt,
      lastCompletedCount: this.lastCompletedCount,
      dailyAutoRun: this.config.dailyAutoRun,
      dailyRunTime: `${String(this.config.dailyRunHour).padStart(2, '0')}:${String(this.config.dailyRunMinute).padStart(2, '0')}`,
      nextScheduledRun: nextRun ? nextRun.toISOString() : null,
      recentLogs: logs.length > 0 ? logs : this.recentLogs.slice(-60),
      totalCreatedAccounts: totalCreated,
      sources: this.config.sources
    };
  }

  public startBot(override?: { targetCount?: number; startIdx?: number }): { success: boolean; message: string } {
    if (this.isRunning && this.currentProcess) {
      return { success: false, message: 'Bot is already actively running.' };
    }

    const scriptPath = path.join(__dirname, '..', '..', 'scripts', 'auto-signup-bot.js');
    if (!fs.existsSync(scriptPath)) {
      return { success: false, message: `Script not found at ${scriptPath}` };
    }

    const nextIdx = this.getNextAccountIndex();
    const targetCount = override?.targetCount ?? this.config.targetCount;
    let startIdx = override?.startIdx ?? this.config.startIdx;
    if (startIdx < nextIdx) {
      startIdx = nextIdx;
    }

    this.isRunning = true;
    this.startedAt = new Date().toISOString();
    this.recentLogs = [`[${new Date().toISOString()}] Bot initiated via control interface (Target: ${targetCount}, StartIdx: ${startIdx})`];

    try {
      this.currentProcess = spawn('node', [scriptPath], {
        cwd: path.join(__dirname, '..', '..'),
        env: {
          ...process.env,
          BOT_TARGET_COUNT: String(targetCount),
          BOT_START_IDX: String(startIdx),
          BOT_PASSWORD: this.config.password,
          BOT_SOURCES: JSON.stringify(this.config.sources.filter(s => s.enabled))
        }
      });

      this.currentProcess.stdout?.on('data', (data) => {
        const text = data.toString();
        const lines = text.split('\n').filter(Boolean);
        this.recentLogs.push(...lines);
        if (this.recentLogs.length > 200) this.recentLogs = this.recentLogs.slice(-200);
      });

      this.currentProcess.stderr?.on('data', (data) => {
        const text = data.toString();
        this.recentLogs.push(`[STDERR] ${text}`);
      });

      this.currentProcess.on('exit', (code) => {
        this.isRunning = false;
        this.lastRunAt = new Date().toISOString();
        this.currentProcess = null;
        this.recentLogs.push(`[${new Date().toISOString()}] Bot process terminated with code: ${code}`);
      });

      return { success: true, message: `Bot started successfully (PID: ${this.currentProcess.pid})` };
    } catch (err: any) {
      this.isRunning = false;
      this.currentProcess = null;
      return { success: false, message: `Failed to spawn bot process: ${err.message}` };
    }
  }

  public stopBot(): { success: boolean; message: string } {
    if (!this.isRunning || !this.currentProcess) {
      this.isRunning = false;
      return { success: false, message: 'Bot is not currently running.' };
    }

    try {
      this.currentProcess.kill('SIGTERM');
      this.isRunning = false;
      this.currentProcess = null;
      this.recentLogs.push(`[${new Date().toISOString()}] Bot manually stopped by operator.`);
      return { success: true, message: 'Bot process stopped.' };
    } catch (err: any) {
      return { success: false, message: `Failed to stop bot: ${err.message}` };
    }
  }

  public async verifyAllAccountsLinkd(): Promise<{ total: number; validCount: number; accounts: any[] }> {
    const createdTxtPath = path.resolve(__dirname, '..', '..', '..', 'created_accounts.txt');
    const javaAccPath = path.resolve(__dirname, '..', '..', '..', 'java-service', 'data', 'accounts.txt');

    const uidSeen = new Set<string>();
    const records: any[] = [];

    // 1. Load all Java-registered accounts from accounts.txt
    if (fs.existsSync(javaAccPath)) {
      const raw = fs.readFileSync(javaAccPath, 'utf8');
      const lines = raw.split('\n').filter(l => l.trim() && !l.startsWith('#'));
      for (const line of lines) {
        const parts = line.split('|').map(p => p.trim());
        if (parts.length < 4) continue;
        // format: localId|maskedPhone|uid|uid|nickname|avatar...
        const uid = parts[2] || parts[3] || '';
        const nickname = parts[4] || parts[0] || '';
        if (!uid || uidSeen.has(uid)) continue;
        uidSeen.add(uid);
        records.push({
          nickname,
          phoneNumber: parts[1] || '',
          password: '••••••••',
          uid,
          status: 'LINKD_AUTHENTICATED', // java accounts are always linkd-connected
          createdAt: '',
          source: 'java'
        });
      }
    }

    // 2. Merge created_accounts.txt (bot-created), skip UIDs already tracked
    if (fs.existsSync(createdTxtPath)) {
      const raw = fs.readFileSync(createdTxtPath, 'utf8');
      const lines = raw.split('\n').filter(l => l.trim().startsWith('l-'));
      for (const line of lines) {
        const parts = line.split('|').map(p => p.trim());
        if (parts.length < 5) continue;
        const uid = parts[3].replace('UID:', '').trim();
        if (!uid || uidSeen.has(uid)) continue; // skip duplicates
        uidSeen.add(uid);
        records.push({
          nickname: parts[0],
          phoneNumber: parts[1],
          password: '••••••••',
          uid,
          status: parts[4],
          createdAt: parts[5] || '',
          source: 'bot'
        });
      }
    }

    const validCount = records.filter(r =>
      r.status === 'LINKD_AUTHENTICATED' || r.status === 'LBS_AUTHENTICATED'
    ).length;
    return {
      total: records.length,
      validCount,
      accounts: records
    };
  }

  private calculateNextDailyRun(): Date | null {
    if (!this.config.dailyAutoRun) return null;
    const now = new Date();
    const target = new Date();
    target.setHours(this.config.dailyRunHour, this.config.dailyRunMinute, 0, 0);
    if (target.getTime() <= now.getTime()) {
      target.setDate(target.getDate() + 1);
    }
    return target;
  }

  private initScheduler() {
    if (this.dailyTimer) {
      clearInterval(this.dailyTimer);
      this.dailyTimer = null;
    }

    if (!this.config.dailyAutoRun) return;

    // Check once every minute if it's time to run
    this.dailyTimer = setInterval(() => {
      const now = new Date();
      if (now.getHours() === this.config.dailyRunHour && now.getMinutes() === this.config.dailyRunMinute) {
        if (!this.isRunning) {
          this.recentLogs.push(`[${now.toISOString()}] Triggering scheduled daily bot execution...`);
          // Calculate startIdx based on current accounts count in accounts.txt
          this.startBot();
        }
      }
    }, 60000);
  }
}
