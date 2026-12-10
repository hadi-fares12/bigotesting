import { spawn, ChildProcess } from 'child_process';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { DataStore } from './store';
import { loadQuarantineMap, getAccountQuarantineState } from './reloginQuarantine';

export interface BotSourceConfig {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  type: 'api' | 'html';
}

export interface BotRunConfig {
  targetCount: number; // Unlimited (default 999999)
  startIdx: number;
  password: string;
  passwordConfigured?: boolean;
  sources: BotSourceConfig[];
  betweenDelayMs: number;
  continuous247: boolean; // 24/7 continuous mode
  dailyAutoRun: boolean;
  dailyRunHour: number; // 0-23
  dailyRunMinute: number; // 0-59
}

export interface BotStatus {
  isRunning: boolean;
  explicitlyStopped: boolean;
  pid: number | null;
  startedAt: string | null;
  lastRunAt: string | null;
  lastStoppedAt: string | null;
  lastError: string | null;
  lastCompletedCount: number;
  continuous247: boolean;
  dailyAutoRun: boolean;
  dailyRunTime: string;
  nextScheduledRun: string | null;
  passwordConfigured: boolean;
  recentLogs: string[];
  totalCreatedAccounts: number;
  totalSystemAccounts?: number;
  botCreatedCount?: number;
  sources: BotSourceConfig[];
  // Cooldown/rate-limit tracking
  nextAllowedAt: string | null;
  blockedReason: string | null;
  lastHeartbeatAt: string | null;
}

interface PersistedBotState {
  targetCount: number;
  startIdx: number;
  betweenDelayMs: number;
  continuous247?: boolean;
  dailyAutoRun: boolean;
  dailyRunHour: number;
  dailyRunMinute: number;
  sources: BotSourceConfig[];
  explicitlyStopped: boolean;
  lastRunAt: string | null;
  lastStoppedAt: string | null;
  lastError: string | null;
  lastCompletedCount: number;
}

export class AutoBotManager {
  private static instance: AutoBotManager | null = null;
  private readonly stateFilePath: string;
  private currentProcess: ChildProcess | null = null;
  private isRunning: boolean = false;
  private isManualStopped: boolean = false;
  private explicitlyStopped: boolean = false;
  private restartTimer: NodeJS.Timeout | null = null;
  private startedAt: string | null = null;
  private lastRunAt: string | null = null;
  private lastStoppedAt: string | null = null;
  private lastError: string | null = null;
  private lastCompletedCount: number = 0;
  private recentLogs: string[] = [];
  private dailyTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private verifyCache: {
    ts: number;
    data: {
      total: number;
      validCount: number;
      restrictedCount: number;
      reauthRequiredCount: number;
      activeStoreCount: number;
      historicalBotOnlyCount: number;
      accounts: any[];
    };
  } | null = null;
  private lastHeartbeatAt: string | null = null;
  // Provider cooldown tracking — set when a resCode 456/466/525 is detected in logs
  private nextAllowedAt: string | null = null;
  private blockedReason: string | null = null;
  // resCode 300 is not in AuthErrorCatalog; its upstream meaning is unconfirmed (round 8, 2026-12-06). Unlike the
  // time-bound cooldowns above, repeated occurrences trigger a PERSISTENT hold (no nextAllowedAt) so the 24/7
  // watchdog cannot silently resume into the same failure; only an explicit POST /api/bot/start clears it.
  private consecutive300Count: number = 0;
  private static readonly RESCODE_300_HOLD_THRESHOLD = 1;
  private static readonly MAX_RECENT_LOGS = 200;
  private logScanMark: number = 0;

  /** Appends log lines into the bounded buffer and triggers immediate circuit-breaker scan on provider rejections. */
  public appendLogLines(lines: string[]): void {
    const cleanLines = lines.filter(Boolean);
    if (cleanLines.length === 0) return;
    this.recentLogs.push(...cleanLines);
    if (this.recentLogs.length > AutoBotManager.MAX_RECENT_LOGS) {
      const dropped = this.recentLogs.length - AutoBotManager.MAX_RECENT_LOGS;
      this.recentLogs = this.recentLogs.slice(-AutoBotManager.MAX_RECENT_LOGS);
      this.logScanMark = Math.max(0, this.logScanMark - dropped);
    }
    if (cleanLines.some((l) => /resCode[=\s](300|456|525|544|545)\b|\[CIRCUIT_OPEN\]/.test(l))) {
      this.runHeartbeatTick();
    }
  }

  private config: BotRunConfig = {
    targetCount: 999999,
    startIdx: 41,
    password: process.env.BOT_PASSWORD || '',
    betweenDelayMs: 19000,
    continuous247: false,
    dailyAutoRun: false,
    dailyRunHour: 4, // 04:00 AM daily
    dailyRunMinute: 0,
    sources: [
      { id: 'tn-api', name: '1. TemporaryNumber Global API (Fast)', url: 'https://temporarynumber.com/api/numbers', enabled: true, type: 'api' },
      { id: 'tn-uk', name: '2. TemporaryNumber UK (+44)', url: 'https://temporarynumber.com/temporary-phone-number/uk', enabled: true, type: 'html' },
      { id: 'tn-nl', name: '3. TemporaryNumber Netherlands (+31)', url: 'https://temporarynumber.com/temporary-phone-number/netherlands', enabled: true, type: 'html' },
      { id: 'tn-fi', name: '4. TemporaryNumber Finland (+358)', url: 'https://temporarynumber.com/temporary-phone-number/finland', enabled: true, type: 'html' },
      { id: 'tn-se', name: '5. TemporaryNumber Sweden (+46)', url: 'https://temporarynumber.com/temporary-phone-number/sweden', enabled: true, type: 'html' },
      { id: 'tn-fr', name: '6. TemporaryNumber France (+33)', url: 'https://temporarynumber.com/temporary-phone-number/france', enabled: true, type: 'html' },
      { id: 'tn-de', name: '7. TemporaryNumber Germany (+49)', url: 'https://temporarynumber.com/temporary-phone-number/germany', enabled: true, type: 'html' },
      { id: 'tn-us', name: '8. TemporaryNumber USA/Canada (+1)', url: 'https://temporarynumber.com/temporary-phone-number/usa', enabled: true, type: 'html' },
      { id: 'tn-be', name: '9. TemporaryNumber Belgium (+32)', url: 'https://temporarynumber.com/temporary-phone-number/belgium', enabled: true, type: 'html' },
      { id: 'tn-pl', name: '10. TemporaryNumber Poland (+48)', url: 'https://temporarynumber.com/temporary-phone-number/poland', enabled: true, type: 'html' },
      { id: 'rs-web', name: '11. Receive-SMSS.com Pool', url: 'https://receive-smss.com', enabled: true, type: 'html' },
      { id: 'quackr-web', name: '12. Quackr.io / SMS24 Pool', url: 'https://quackr.io/temporary-numbers', enabled: true, type: 'html' }
    ]
  };

  private constructor(customStateFilePath?: string) {
    this.stateFilePath = customStateFilePath || path.join(process.cwd(), 'secure_storage', 'auto_bot_state.json');
    this.loadStateFromDisk();
    if (this.explicitlyStopped) {
      this.isManualStopped = true;
    }
    this.initScheduler();
  }

  public static getInstance(): AutoBotManager {
    if (!AutoBotManager.instance) {
      AutoBotManager.instance = new AutoBotManager();
    }
    return AutoBotManager.instance;
  }

  /**
   * Isolated test helper: disposes timers/process and re-initializes with an optional custom state file.
   */
  public static resetInstanceForTest(customStateFilePath?: string): AutoBotManager {
    if (AutoBotManager.instance) {
      AutoBotManager.instance.dispose();
      AutoBotManager.instance = null;
    }
    AutoBotManager.instance = new AutoBotManager(customStateFilePath);
    return AutoBotManager.instance;
  }

  public dispose(): void {
    if (this.dailyTimer) {
      clearInterval(this.dailyTimer);
      this.dailyTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.currentProcess) {
      try {
        this.currentProcess.kill('SIGTERM');
      } catch (_) {}
      this.currentProcess = null;
    }
    this.isRunning = false;
  }

  private loadStateFromDisk(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed: Partial<PersistedBotState> = JSON.parse(raw);
      if (typeof parsed.targetCount === 'number') this.config.targetCount = parsed.targetCount;
      if (typeof parsed.startIdx === 'number') this.config.startIdx = parsed.startIdx;
      if (typeof parsed.betweenDelayMs === 'number') this.config.betweenDelayMs = parsed.betweenDelayMs;
      if (typeof parsed.continuous247 === 'boolean') this.config.continuous247 = parsed.continuous247;
      if (typeof parsed.dailyRunHour === 'number') this.config.dailyRunHour = parsed.dailyRunHour;
      if (typeof parsed.dailyRunMinute === 'number') this.config.dailyRunMinute = parsed.dailyRunMinute;
      if (Array.isArray(parsed.sources)) this.config.sources = parsed.sources;
      if (typeof parsed.explicitlyStopped === 'boolean') this.explicitlyStopped = parsed.explicitlyStopped;
      if (this.explicitlyStopped) {
        this.config.continuous247 = false;
      }
      if (typeof parsed.dailyAutoRun === 'boolean') {
        this.config.dailyAutoRun = this.explicitlyStopped ? false : parsed.dailyAutoRun;
      }
      if (typeof parsed.lastRunAt === 'string' || parsed.lastRunAt === null) this.lastRunAt = parsed.lastRunAt ?? null;
      if (typeof parsed.lastStoppedAt === 'string' || parsed.lastStoppedAt === null) this.lastStoppedAt = parsed.lastStoppedAt ?? null;
      if (typeof parsed.lastError === 'string' || parsed.lastError === null) this.lastError = parsed.lastError ?? null;
      if (typeof parsed.lastCompletedCount === 'number') this.lastCompletedCount = parsed.lastCompletedCount;
    } catch (err: any) {
      this.lastError = `Failed to load persisted bot state: ${err.message}`;
    }
  }

  private saveStateToDisk(): void {
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      // NEVER persist plaintext password to disk
      const payload: PersistedBotState = {
        targetCount: this.config.targetCount,
        startIdx: this.config.startIdx,
        betweenDelayMs: this.config.betweenDelayMs,
        continuous247: this.config.continuous247,
        dailyAutoRun: this.config.dailyAutoRun,
        dailyRunHour: this.config.dailyRunHour,
        dailyRunMinute: this.config.dailyRunMinute,
        sources: this.config.sources,
        explicitlyStopped: this.explicitlyStopped,
        lastRunAt: this.lastRunAt,
        lastStoppedAt: this.lastStoppedAt,
        lastError: this.lastError,
        lastCompletedCount: this.lastCompletedCount
      };
      fs.writeFileSync(this.stateFilePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err: any) {
      this.lastError = `Failed to persist bot state: ${err.message}`;
    }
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
    return {
      ...this.config,
      // Never expose plaintext password via config API
      password: '',
      passwordConfigured: Boolean(this.config.password && this.config.password.trim())
    };
  }

  public updateConfig(newConfig: Partial<BotRunConfig>): BotRunConfig {
    const nextPassword =
      typeof newConfig.password === 'string' && newConfig.password.trim().length > 0
        ? newConfig.password.trim()
        : this.config.password;

    this.config = {
      ...this.config,
      ...newConfig,
      password: nextPassword,
      sources: newConfig.sources || this.config.sources
    };
    if (newConfig.continuous247 !== undefined) {
      this.config.continuous247 = newConfig.continuous247;
      if (newConfig.continuous247) {
        this.isManualStopped = false;
      }
    }
    if (newConfig.dailyAutoRun === true) {
      this.explicitlyStopped = false;
      this.isManualStopped = false;
    } else if (newConfig.dailyAutoRun === false) {
      this.explicitlyStopped = true;
    }
    this.initScheduler();
    this.saveStateToDisk();
    return this.getConfig();
  }

  public getStatus(): BotStatus {
    const store = DataStore.getInstance();
    const totalSystemAccounts = store.accounts.size;

    const resultsPath = path.resolve(__dirname, '..', '..', '..', 'created_accounts.txt');
    let botCreatedCount = 0;
    if (fs.existsSync(resultsPath)) {
      const content = fs.readFileSync(resultsPath, 'utf8');
      const lines = content.split('\n').filter(l => l.trim().startsWith('l-'));
      botCreatedCount = lines.length;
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

    // Check if cooldown has expired
    if (this.nextAllowedAt && new Date(this.nextAllowedAt).getTime() <= Date.now()) {
      this.nextAllowedAt = null;
      this.blockedReason = null;
    }

    return {
      isRunning: this.isRunning,
      explicitlyStopped: this.explicitlyStopped,
      pid: this.currentProcess ? this.currentProcess.pid || null : null,
      startedAt: this.startedAt,
      lastRunAt: this.lastRunAt,
      lastStoppedAt: this.lastStoppedAt,
      lastError: this.lastError,
      lastCompletedCount: this.lastCompletedCount,
      continuous247: this.config.continuous247,
      dailyAutoRun: this.config.dailyAutoRun,
      dailyRunTime: `${String(this.config.dailyRunHour).padStart(2, '0')}:${String(this.config.dailyRunMinute).padStart(2, '0')}`,
      nextScheduledRun: nextRun ? nextRun.toISOString() : null,
      passwordConfigured: Boolean(this.config.password && this.config.password.trim()),
      recentLogs: this.recentLogs.length > 0 ? this.recentLogs.slice(-60) : logs,
      totalCreatedAccounts: Math.max(totalSystemAccounts, botCreatedCount),
      totalSystemAccounts,
      botCreatedCount,
      sources: this.config.sources,
      nextAllowedAt: this.nextAllowedAt,
      blockedReason: this.blockedReason,
      lastHeartbeatAt: this.lastHeartbeatAt,
    };
  }

  public startBot(override?: { targetCount?: number; startIdx?: number; continuous?: boolean }): { success: boolean; message: string } {
    if (this.isRunning && this.currentProcess) {
      return { success: true, message: `Bot is already actively running (PID: ${this.currentProcess.pid}).` };
    }

    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }

    if (!this.config.password || !this.config.password.trim()) {
      const msg = 'BOT_PASSWORD is not configured. Set BOT_PASSWORD in environment or bot settings before starting.';
      this.lastError = msg;
      this.appendLogLines([`[${new Date().toISOString()}] [ERROR] ${msg}`]);
      this.saveStateToDisk();
      return { success: false, message: msg };
    }

    this.isManualStopped = false;
    this.explicitlyStopped = false;
    this.lastError = null;
    if (override?.continuous !== undefined) {
      this.config.continuous247 = override.continuous;
    }

    const scriptPath = path.join(__dirname, '..', '..', 'scripts', 'auto-signup-bot.js');
    if (!fs.existsSync(scriptPath)) {
      const msg = `Script not found at ${scriptPath}`;
      this.lastError = msg;
      this.appendLogLines([`[${new Date().toISOString()}] [ERROR] ${msg}`]);
      this.saveStateToDisk();
      return { success: false, message: msg };
    }

    const nextIdx = this.getNextAccountIndex();
    const targetCount = override?.targetCount ?? this.config.targetCount ?? 999999;
    let startIdx = override?.startIdx ?? this.config.startIdx;
    if (startIdx < nextIdx) {
      startIdx = nextIdx;
    }

    this.isRunning = true;
    this.startedAt = new Date().toISOString();
    this.recentLogs = [];
    this.logScanMark = 0;
    this.consecutive300Count = 0;
    this.appendLogLines([`[${this.startedAt}] Bot initiated via control interface (Target: ${targetCount}, StartIdx: ${startIdx})`]);

    try {
      this.currentProcess = spawn('node', [scriptPath], {
        cwd: path.join(__dirname, '..', '..'),
        detached: true,
        env: {
          ...process.env,
          BOT_TARGET_COUNT: String(targetCount),
          BOT_MAX_ACCOUNTS: '999999',
          BOT_START_IDX: String(startIdx),
          BOT_PASSWORD: this.config.password,
          BOT_BETWEEN_DELAY_MS: String(this.config.betweenDelayMs || 19000),
          BOT_SOURCES: JSON.stringify(this.config.sources.filter(s => s.enabled))
        }
      });

      this.currentProcess.stdout?.on('data', (data) => {
        const text = data.toString();
        this.appendLogLines(text.split('\n'));
      });

      this.currentProcess.stderr?.on('data', (data) => {
        const text = data.toString();
        const lines = text.split('\n').filter(Boolean).map((l: string) => `[STDERR] ${l}`);
        this.appendLogLines(lines);
      });

      this.currentProcess.on('exit', (code) => {
        this.isRunning = false;
        this.lastRunAt = new Date().toISOString();
        this.currentProcess = null;
        this.appendLogLines([`[${this.lastRunAt}] Bot process terminated with code: ${code}`]);

        // 24/7 Watchdog Supervisor: Auto-respawn unless manually stopped or in provider cooldown
        if (!this.isManualStopped && this.config.continuous247) {
          if (this.nextAllowedAt && new Date(this.nextAllowedAt).getTime() > Date.now()) {
            this.appendLogLines([`[${this.lastRunAt}] [24/7 Watchdog] Skipping respawn — provider cooldown active until ${this.nextAllowedAt}`]);
            return;
          }
          this.appendLogLines([`[${this.lastRunAt}] [24/7 Watchdog] Auto-restarting in 20s...`]);
          this.restartTimer = setTimeout(() => {
            if (!this.isManualStopped && !this.isRunning) {
              this.startBot();
            }
          }, 20000);
          this.restartTimer.unref?.();
        }
      });

      return { success: true, message: `Bot started in 24/7 continuous mode (PID: ${this.currentProcess.pid})` };
    } catch (err: any) {
      this.isRunning = false;
      this.currentProcess = null;
      return { success: false, message: `Failed to spawn bot process: ${err.message}` };
    }
  }

  public stopBot(): { success: boolean; message: string; stoppedProcess?: boolean } {
    const nowIso = new Date().toISOString();
    this.isManualStopped = true;
    this.explicitlyStopped = true;
    this.config.dailyAutoRun = false;
    this.lastStoppedAt = nowIso;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.dailyTimer) {
      clearInterval(this.dailyTimer);
      this.dailyTimer = null;
    }

    if (!this.isRunning || !this.currentProcess) {
      this.isRunning = false;
      this.currentProcess = null;
      this.appendLogLines([`[${nowIso}] Bot explicit stop state persisted (no active process running; dailyAutoRun disabled).`]);
      this.saveStateToDisk();
      return {
        success: true,
        stoppedProcess: false,
        message: 'Bot is not actively running. Explicit stop state persisted and daily auto-run disabled.'
      };
    }

    try {
      this.currentProcess.kill('SIGTERM');
      this.isRunning = false;
      this.currentProcess = null;
      this.appendLogLines([`[${nowIso}] Bot manually stopped by operator. Explicit stop state persisted.`]);
      this.saveStateToDisk();
      return { success: true, stoppedProcess: true, message: 'Bot process stopped and explicit stop state persisted.' };
    } catch (err: any) {
      this.lastError = `Failed to stop bot: ${err.message}`;
      this.saveStateToDisk();
      return { success: false, stoppedProcess: false, message: this.lastError };
    }
  }

  public async verifyAllAccountsLinkd(): Promise<{
    total: number;
    validCount: number;
    restrictedCount: number;
    reauthRequiredCount: number;
    activeStoreCount: number;
    historicalBotOnlyCount: number;
    accounts: any[];
  }> {
    const now = Date.now();
    if (this.verifyCache && now - this.verifyCache.ts < 5000) {
      return this.verifyCache.data;
    }

    const store = DataStore.getInstance();
    const createdTxtPath = path.resolve(__dirname, '..', '..', '..', 'created_accounts.txt');
    const javaAccPath = path.resolve(__dirname, '..', '..', '..', 'java-service', 'data', 'accounts.txt');

    const byUid = new Map<string, any>();
    const byNick = new Map<string, any>();
    const byPhoneTail = new Map<string, any>();

    const phoneTail = (p: string) => {
      const digits = String(p || '').replace(/\D/g, '');
      return digits.length >= 4 ? digits.slice(-4) : '';
    };

    for (const acc of store.accounts.values()) {
      const a: any = acc;
      const uid = String(a.serverVerifiedBigoId || a.bigoId || a.claimedBigoId || a.id || '').trim();
      if (!uid) continue;
      const nick = String(a.displayName || a.serverVerifiedNickname || a.nickname || a.id || '').trim();
      const phone = String(a.userSuppliedPhone || a.phoneNumberMasked || '').trim();
      const rec = {
        id: a.id,
        nickname: nick,
        phoneNumber: phone,
        password: '••••••••',
        uid,
        status: a.connectionStatus || (a.linkdAuthenticated ? 'LINKD_AUTHENTICATED' : 'LBS_AUTHENTICATED'),
        createdAt: a.lastVerifiedAt || '',
        source: a.source || 'store'
      };
      byUid.set(uid, rec);
      if (nick && nick.startsWith('l-')) byNick.set(nick, rec);
      const tail = phoneTail(phone);
      if (tail) byPhoneTail.set(tail, rec);
    }

    const activeStoreCount = byUid.size;

    if (fs.existsSync(createdTxtPath)) {
      const raw = fs.readFileSync(createdTxtPath, 'utf8');
      const lines = raw.split('\n').filter(l => l.trim().startsWith('l-'));
      for (const line of lines) {
        const parts = line.split('|').map(p => p.trim());
        if (parts.length < 5) continue;

        const nick = parts[0];
        const phone = parts[1];
        let uid = '';
        let status = 'LINKD_AUTHENTICATED';
        let createdAt = '';

        for (let idx = 2; idx < parts.length; idx++) {
          const p = parts[idx];
          if (p.startsWith('UID:')) {
            uid = p.replace('UID:', '').trim();
          } else if (p.includes('AUTHENTICATED') || p.includes('PENDING') || p.includes('CONNECTED')) {
            status = p;
          } else if (/^\d{4}-\d{2}-\d{2}T/.test(p)) {
            createdAt = p;
          }
        }
        if (!uid) continue;

        const tail = phoneTail(phone);
        const existing = byUid.get(uid) || byNick.get(nick) || (tail ? byPhoneTail.get(tail) : undefined);
        if (existing) {
          if (!existing.createdAt && createdAt) existing.createdAt = createdAt;
        } else {
          const rec = {
            nickname: nick,
            phoneNumber: phone,
            password: '••••••••',
            uid,
            status,
            createdAt,
            source: 'bot'
          };
          byUid.set(uid, rec);
          if (nick.startsWith('l-')) byNick.set(nick, rec);
          if (tail) byPhoneTail.set(tail, rec);
        }
      }
    }

    if (fs.existsSync(javaAccPath)) {
      const raw = fs.readFileSync(javaAccPath, 'utf8');
      const lines = raw.split('\n').filter(l => l.trim() && !l.startsWith('#'));
      for (const line of lines) {
        const parts = line.split('|').map(p => p.trim());
        if (parts.length < 4) continue;
        const uid = parts[2] || parts[3] || '';
        const nickname = parts[4] || parts[0] || '';
        const phone = parts[1] || '';
        const tail = phoneTail(phone);
        if (!uid || byUid.has(uid) || (nickname.startsWith('l-') && byNick.has(nickname)) || (tail && byPhoneTail.has(tail))) continue;
        byUid.set(uid, {
          id: parts[0],
          nickname,
          phoneNumber: phone,
          password: '••••••••',
          uid,
          status: 'LINKD_AUTHENTICATED',
          createdAt: '',
          source: 'java'
        });
      }
    }

    const quarantineMap = loadQuarantineMap();
    const records = Array.from(byUid.values()).map((r) => {
      const quarantineState = getAccountQuarantineState(
        {
          id: r.id,
          accountId: r.id,
          localAccountId: r.id,
          serverVerifiedBigoId: r.uid,
          bigoId: r.uid,
        },
        quarantineMap
      );
      if (quarantineState === 'BANNED') {
        return {
          ...r,
          status: 'PROVIDER_RESTRICTED',
          quarantineState: 'BANNED',
          effectiveAccountStatus: 'PROVIDER_RESTRICTED',
        };
      }
      if (quarantineState === 'KICKED') {
        return {
          ...r,
          status: 'REAUTH_REQUIRED',
          quarantineState: 'KICKED',
          effectiveAccountStatus: 'REAUTH_REQUIRED',
        };
      }
      return {
        ...r,
        quarantineState: null,
      };
    });

    const restrictedCount = records.filter(
      (r) => r.status === 'PROVIDER_RESTRICTED' || r.quarantineState === 'BANNED'
    ).length;
    const reauthRequiredCount = records.filter(
      (r) => r.status === 'REAUTH_REQUIRED' || r.quarantineState === 'KICKED'
    ).length;
    const validCount = records.filter(
      (r) =>
        !r.quarantineState &&
        (r.status === 'LINKD_AUTHENTICATED' || r.status === 'LBS_AUTHENTICATED' || r.status === 'CONNECTED')
    ).length;

    const historicalBotOnlyCount = Math.max(0, records.length - activeStoreCount);

    const result = {
      total: records.length,
      validCount,
      restrictedCount,
      reauthRequiredCount,
      activeStoreCount,
      historicalBotOnlyCount,
      accounts: records
    };
    this.verifyCache = { ts: now, data: result };
    return result;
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

  /** Executes one heartbeat cycle against real internal state and bounded log buffer. */
  public runHeartbeatTick(nowMs: number = Date.now()): void {
    this.lastHeartbeatAt = new Date(nowMs).toISOString();

    if (this.nextAllowedAt && new Date(this.nextAllowedAt).getTime() <= nowMs) {
      this.nextAllowedAt = null;
      this.blockedReason = null;
    }

    const startIdx = Math.min(this.logScanMark, this.recentLogs.length);
    const newLines = this.recentLogs.slice(startIdx);
    this.logScanMark = this.recentLogs.length;

    for (const line of newLines) {
      if (/resCode[=\s]456/.test(line) && !this.nextAllowedAt) {
        this.nextAllowedAt = new Date(nowMs + 30 * 60 * 1000).toISOString();
        this.blockedReason = 'resCode 456: BIGO registration rate-limit — new registrations blocked from this number/IP. Cooldown: 30 min.';
      }
      if (/resCode[=\s]525/.test(line) && !this.nextAllowedAt) {
        this.nextAllowedAt = new Date(nowMs + 60 * 60 * 1000).toISOString();
        this.blockedReason = 'resCode 525: BIGO verification-channel security rejection — OTP channel blocked. Cooldown: 60 min.';
      }
      if (/resCode[=\s]466|BIGO 466 cooldown|Hit BIGO 466/.test(line) && !this.nextAllowedAt) {
        this.nextAllowedAt = new Date(nowMs + 10 * 60 * 1000).toISOString();
        this.blockedReason = 'resCode 466: BIGO LBS burst rate-limit. Cooldown: 10 min.';
      }
      // resCode 300 (round 8): not in AuthErrorCatalog, meaning unconfirmed. A dispatch confirmation resets the
      // streak; repeated rejections (no confirmation in between) trigger a persistent, manually-cleared hold —
      // never treated as a time-bound cooldown, a ban, or an expired session, because none of that is established.
      if (/resCode[=\s](200|0|522)\b/.test(line)) {
        this.consecutive300Count = 0;
      }
      if (/resCode[=\s]300\b|\[CIRCUIT_OPEN\]/.test(line)) {
        if (/resCode[=\s]300\b/.test(line)) this.consecutive300Count++;
        const trippedByWorker = /\[CIRCUIT_OPEN\]/.test(line);
        if ((trippedByWorker || this.consecutive300Count >= AutoBotManager.RESCODE_300_HOLD_THRESHOLD) && !this.isManualStopped) {
          this.blockedReason = `PROVIDER_REJECTED (resCode=300 / circuit open; not confirmed as an expired session or account ban): `
            + `Immediate stop triggered on SMS rejection (${this.consecutive300Count} hit(s)) with no dispatch confirmation. `
            + `Bot halted and persisted — resume only via explicit operator POST /api/bot/start after review.`;
          this.nextAllowedAt = null; // persistent: no automatic expiry or 15s restart
          this.isManualStopped = true;
          this.explicitlyStopped = true;
          this.config.continuous247 = false;
          if (this.restartTimer) { clearTimeout(this.restartTimer); this.restartTimer = null; }
          if (this.currentProcess) { try { this.currentProcess.kill('SIGTERM'); } catch (_) {} }
          this.isRunning = false;
          this.currentProcess = null;
          this.saveStateToDisk();
          this.appendLogLines([`[${this.lastHeartbeatAt}] [HOLD] ${this.blockedReason}`]);
        }
      }
    }

    if (this.isRunning && !this.currentProcess) {
      this.isRunning = false;
      this.lastRunAt = new Date(nowMs).toISOString();
      this.appendLogLines([`[${this.lastHeartbeatAt}] [Heartbeat] Detected orphaned isRunning=true with no process — corrected to false.`]);
    }
  }

  private initScheduler() {
    if (this.dailyTimer) {
      clearInterval(this.dailyTimer);
      this.dailyTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    // 10-second monitoring heartbeat: refresh status, detect cooldown codes in logs
    this.heartbeatTimer = setInterval(() => {
      this.runHeartbeatTick();
    }, 10000);
    this.heartbeatTimer.unref?.();

    if (this.explicitlyStopped || this.isManualStopped) {
      return;
    }

    // Check once every minute:
    // If 24/7 continuous mode is enabled and not manually stopped, ensure bot is alive (respecting cooldowns)!
    this.dailyTimer = setInterval(() => {
      if (this.explicitlyStopped || this.isManualStopped) return;
      if (this.config.continuous247 && !this.isRunning && !this.isManualStopped) {
        if (!this.config.password || !this.config.password.trim()) {
          const msg = 'BOT_PASSWORD is not configured — 24/7 auto-start paused until configured.';
          if (this.blockedReason !== msg) {
            this.blockedReason = msg;
            this.lastError = msg;
            this.appendLogLines([`[${new Date().toISOString()}] [24/7 Scheduler] ${msg}`]);
          }
          return;
        }
        if (this.nextAllowedAt && new Date(this.nextAllowedAt).getTime() > Date.now()) {
          return;
        }
        this.appendLogLines([`[${new Date().toISOString()}] [24/7 Scheduler] Ensuring bot is actively running...`]);
        this.startBot();
        return;
      }

      if (!this.config.dailyAutoRun) return;

      const now = new Date();
      if (now.getHours() === this.config.dailyRunHour && now.getMinutes() === this.config.dailyRunMinute) {
        if (!this.isRunning) {
          // Respect provider-side cooldowns — never trigger during a rate-limit window
          if (this.nextAllowedAt && new Date(this.nextAllowedAt).getTime() > Date.now()) {
            this.appendLogLines([`[${now.toISOString()}] Skipping scheduled run — provider cooldown active until ${this.nextAllowedAt}: ${this.blockedReason}`]);
            return;
          }
          this.appendLogLines([`[${now.toISOString()}] Triggering scheduled daily bot execution...`]);
          this.startBot();
        }
      }
    }, 60000);
    this.dailyTimer.unref?.();
  }
}
