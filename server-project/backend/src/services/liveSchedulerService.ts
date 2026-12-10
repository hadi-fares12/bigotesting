import fs from 'fs';
import path from 'path';
import { JavaServiceClient } from './javaServiceClient';
import { DataStore } from './store';
import { GiftManagerService } from './giftManagerService';
import { ProfileResolver } from './profileResolver';
import { checkProviderSafety, ProviderSafetyDecision } from './providerSafetyGate';

export interface ScheduledSession {
  id: string;
  name: string;
  broadcasterUid: string;
  broadcasterName?: string;
  roomId?: string;
  targetAccountIds: string[];
  activity: 'WATCH_ONLY' | 'WATCH_AND_CHAT' | 'WATCH_AND_GIFT';
  approvedChatMessage?: string;
  chatDispatched?: boolean;
  chatEvidence?: {
    dispatchedAt: string;
    accountId: string;
    message: string;
    resCode: number;
    evidenceText: string;
  };
  giftId?: number;
  giftName?: string;
  diamondCost?: number;
  giftDispatched?: boolean;
  giftEvidence?: {
    dispatchedAt: string;
    accountId: string;
    giftId: number;
    giftName: string;
    diamondCost: number;
    resCode: number;
    evidenceText: string;
  };
  startDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm (24h)
  stopTime: string;  // HH:mm (24h)
  timezone: string;  // default 'Asia/Beirut'
  recurring: 'ONCE' | 'DAILY';
  status: 'SCHEDULED' | 'STARTING' | 'JOIN_PENDING' | 'JOIN_VERIFIED' | 'PARTIAL_SUCCESS' | 'RUNNING' | 'COMPLETED' | 'PAUSED' | 'CANCELLED' | 'MISSED' | 'FAILED' | 'STOPPING' | 'STOPPED_VERIFIED' | 'STOP_FAILED';
  connectionEvidence?: {
    connectedAt: string;
    roomId: string;
    accountsActive: string[];
    socketStatus: string;
    joinVerified: boolean;
  };
  disconnectionEvidence?: {
    disconnectedAt: string;
    reason: string;
  };
  createdAt: string;
  updatedAt: string;
  logs: Array<{ timestamp: string; level: 'INFO' | 'WARN' | 'ERROR'; message: string }>;
}

interface PersistedSchedulerState {
  enabled: boolean;
  explicitlyStopped: boolean;
  lastStoppedAt: string | null;
  lastError: string | null;
}

export class LiveSchedulerService {
  private static instance: LiveSchedulerService | null = null;
  private readonly STORAGE_FILE: string;
  private readonly STATE_FILE: string;
  private schedules: Map<string, ScheduledSession> = new Map();
  private checkIntervalTimer: NodeJS.Timeout | null = null;
  private isProcessing = false;
  // Release 8a (defect 14): OFF by default. The 5 s loop runs only after an explicit operator start that was persisted
  // (live_scheduler_state.json enabled:true, explicitlyStopped:false). A first boot / missing state file stays off.
  private enabled = false;
  private explicitlyStopped = false;
  /** Release 8a: injectable for tests; production asks Java's provider-safety gate (fail-closed). */
  private safetyCheck: () => Promise<ProviderSafetyDecision> = () => checkProviderSafety();
  private lastSafetyBlockReason: string | null = null;
  private lastStoppedAt: string | null = null;
  private lastError: string | null = null;

  private constructor(customStorageFile?: string, customStateFile?: string) {
    this.STORAGE_FILE = customStorageFile || path.join(process.cwd(), 'secure_storage', 'live_schedules.json');
    this.STATE_FILE = customStateFile || path.join(process.cwd(), 'secure_storage', 'live_scheduler_state.json');
    this.loadFromDisk();
    this.loadControlStateFromDisk();
    if (!this.explicitlyStopped && this.enabled && process.env.NODE_ENV !== 'test') {
      this.startSchedulerLoop();
    }
  }

  public static getInstance(): LiveSchedulerService {
    if (!LiveSchedulerService.instance) {
      LiveSchedulerService.instance = new LiveSchedulerService();
    }
    return LiveSchedulerService.instance;
  }

  public static resetInstanceForTest(customStorageFile?: string, customStateFile?: string): LiveSchedulerService {
    if (LiveSchedulerService.instance) {
      LiveSchedulerService.instance.dispose();
      LiveSchedulerService.instance = null;
    }
    LiveSchedulerService.instance = new LiveSchedulerService(customStorageFile, customStateFile);
    return LiveSchedulerService.instance;
  }

  /** Test hook: replace the provider-safety check. */
  public setProviderSafetyCheckForTest(fn: () => Promise<ProviderSafetyDecision>): void {
    this.safetyCheck = fn;
  }

  public dispose(): void {
    if (this.checkIntervalTimer) {
      clearInterval(this.checkIntervalTimer);
      this.checkIntervalTimer = null;
    }
    this.isProcessing = false;
  }

  private loadControlStateFromDisk(): void {
    try {
      if (!fs.existsSync(this.STATE_FILE)) return;
      const raw = fs.readFileSync(this.STATE_FILE, 'utf8');
      const parsed: Partial<PersistedSchedulerState> = JSON.parse(raw);
      if (typeof parsed.explicitlyStopped === 'boolean') this.explicitlyStopped = parsed.explicitlyStopped;
      if (typeof parsed.enabled === 'boolean') {
        this.enabled = this.explicitlyStopped ? false : parsed.enabled;
      }
      if (typeof parsed.lastStoppedAt === 'string' || parsed.lastStoppedAt === null) this.lastStoppedAt = parsed.lastStoppedAt ?? null;
      if (typeof parsed.lastError === 'string' || parsed.lastError === null) this.lastError = parsed.lastError ?? null;
    } catch (err: any) {
      this.lastError = `Failed to load scheduler control state: ${err.message}`;
    }
  }

  private saveControlStateToDisk(): void {
    try {
      const dir = path.dirname(this.STATE_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedSchedulerState = {
        enabled: this.enabled,
        explicitlyStopped: this.explicitlyStopped,
        lastStoppedAt: this.lastStoppedAt,
        lastError: this.lastError
      };
      fs.writeFileSync(this.STATE_FILE, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err: any) {
      this.lastError = `Failed to persist scheduler control state: ${err.message}`;
    }
  }

  public startScheduler(): { success: boolean; isRunning: boolean; explicitlyStopped: boolean; message: string } {
    this.enabled = true;
    this.explicitlyStopped = false;
    this.lastError = null;
    this.startSchedulerLoop();
    this.saveControlStateToDisk();
    return {
      success: true,
      isRunning: this.checkIntervalTimer !== null,
      explicitlyStopped: this.explicitlyStopped,
      message: 'Live scheduler loop started.'
    };
  }

  public stopScheduler(): { success: boolean; isRunning: boolean; explicitlyStopped: boolean; message: string } {
    if (this.checkIntervalTimer) {
      clearInterval(this.checkIntervalTimer);
      this.checkIntervalTimer = null;
    }
    this.enabled = false;
    this.explicitlyStopped = true;
    this.lastStoppedAt = new Date().toISOString();
    this.saveControlStateToDisk();
    return {
      success: true,
      isRunning: false,
      explicitlyStopped: true,
      message: 'Live scheduler loop stopped and explicit stop state persisted.'
    };
  }

  public getStatus(): {
    isRunning: boolean;
    enabled: boolean;
    explicitlyStopped: boolean;
    lastStoppedAt: string | null;
    lastError: string | null;
    lastSafetyBlockReason: string | null;
    totalSchedules: number;
    activeSchedules: number;
  } {
    const all = Array.from(this.schedules.values());
    const active = all.filter(s => s.status === 'RUNNING' || s.status === 'PARTIAL_SUCCESS').length;
    return {
      isRunning: this.checkIntervalTimer !== null,
      enabled: this.enabled,
      explicitlyStopped: this.explicitlyStopped,
      lastStoppedAt: this.lastStoppedAt,
      lastError: this.lastError,
      lastSafetyBlockReason: this.lastSafetyBlockReason,
      totalSchedules: all.length,
      activeSchedules: active
    };
  }

  private loadFromDisk() {
    try {
      if (fs.existsSync(this.STORAGE_FILE)) {
        const raw = fs.readFileSync(this.STORAGE_FILE, 'utf8');
        const list: ScheduledSession[] = JSON.parse(raw);
        if (Array.isArray(list)) {
          for (const s of list) {
            this.schedules.set(s.id, s);
          }
        }
      }
    } catch (err: any) {
      console.warn('[LiveSchedulerService] Load error:', err.message);
    }
  }

  private saveToDisk() {
    try {
      const dir = path.dirname(this.STORAGE_FILE);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const list = Array.from(this.schedules.values());
      fs.writeFileSync(this.STORAGE_FILE, JSON.stringify(list, null, 2), 'utf8');
    } catch (err: any) {
      console.warn('[LiveSchedulerService] Save error:', err.message);
    }
  }

  public getAllSchedules(): ScheduledSession[] {
    return Array.from(this.schedules.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  public getSchedule(id: string): ScheduledSession | undefined {
    return this.schedules.get(id);
  }

  public createSchedule(params: {
    name?: string;
    broadcasterUid: string;
    broadcasterName?: string;
    targetAccountIds: string[];
    activity?: 'WATCH_ONLY' | 'WATCH_AND_CHAT' | 'WATCH_AND_GIFT';
    approvedChatMessage?: string;
    giftId?: number;
    giftName?: string;
    diamondCost?: number;
    startDate?: string;
    startTime: string; // "13:00"
    stopTime: string;  // "14:00"
    timezone?: string; // "Asia/Beirut"
    recurring?: 'ONCE' | 'DAILY';
  }): ScheduledSession {
    const id = `sched_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const now = new Date();
    const defaultDate = params.startDate || now.toISOString().split('T')[0];
    const tz = params.timezone || 'Asia/Beirut';

    const session: ScheduledSession = {
      id,
      name: params.name || `Session for Broadcaster @${params.broadcasterUid}`,
      broadcasterUid: String(params.broadcasterUid).trim(),
      broadcasterName: params.broadcasterName || `Broadcaster ${params.broadcasterUid}`,
      targetAccountIds: Array.isArray(params.targetAccountIds) ? params.targetAccountIds : [],
      activity: params.activity === 'WATCH_AND_GIFT' ? 'WATCH_AND_GIFT' : (params.activity === 'WATCH_AND_CHAT' ? 'WATCH_AND_CHAT' : 'WATCH_ONLY'),
      approvedChatMessage: params.approvedChatMessage?.trim() || undefined,
      chatDispatched: false,
      giftId: params.giftId,
      giftName: params.giftName,
      diamondCost: params.diamondCost,
      giftDispatched: false,
      startDate: defaultDate,
      startTime: params.startTime, // "13:00"
      stopTime: params.stopTime,   // "14:00"
      timezone: tz,
      recurring: params.recurring === 'DAILY' ? 'DAILY' : 'ONCE',
      status: 'SCHEDULED',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      logs: [{
        timestamp: now.toISOString(),
        level: 'INFO',
        message: `Schedule created: ${params.activity || 'WATCH_ONLY'} for broadcaster @${params.broadcasterUid} from ${params.startTime} to ${params.stopTime} (${tz}).`
      }]
    };

    this.schedules.set(id, session);
    this.saveToDisk();
    return session;
  }

  public pauseSchedule(id: string): ScheduledSession | null {
    const s = this.schedules.get(id);
    if (!s) return null;
    s.status = 'PAUSED';
    s.updatedAt = new Date().toISOString();
    s.logs.unshift({ timestamp: new Date().toISOString(), level: 'INFO', message: 'Operator paused schedule.' });
    this.saveToDisk();
    return s;
  }

  public resumeSchedule(id: string): ScheduledSession | null {
    const s = this.schedules.get(id);
    if (!s) return null;
    s.status = 'SCHEDULED';
    s.updatedAt = new Date().toISOString();
    s.logs.unshift({ timestamp: new Date().toISOString(), level: 'INFO', message: 'Operator resumed schedule.' });
    this.saveToDisk();
    return s;
  }

  public async cancelSchedule(id: string): Promise<ScheduledSession | null> {
    const s = this.schedules.get(id);
    if (!s) return null;
    if (s.status === 'RUNNING' || s.status === 'PARTIAL_SUCCESS') {
      await this.stopScheduledSession(s, 'Operator cancelled active session');
    }
    s.status = 'CANCELLED';
    s.updatedAt = new Date().toISOString();
    s.logs.unshift({ timestamp: new Date().toISOString(), level: 'INFO', message: 'Operator cancelled schedule.' });
    this.saveToDisk();
    return s;
  }

  public async deleteSchedule(id: string): Promise<boolean> {
    const s = this.schedules.get(id);
    if (!s) return false;
    if (s.status === 'RUNNING' || s.status === 'PARTIAL_SUCCESS') {
      await this.stopScheduledSession(s, 'Session deleted by operator');
    }
    this.schedules.delete(id);
    this.saveToDisk();
    return true;
  }

  public reactivateSchedule(id: string): ScheduledSession | null {
    const s = this.schedules.get(id);
    if (!s) return null;
    s.status = 'SCHEDULED';
    s.updatedAt = new Date().toISOString();
    s.logs.unshift({ timestamp: new Date().toISOString(), level: 'INFO', message: 'Operator reactivated schedule for retry.' });
    this.saveToDisk();
    return s;
  }

  /**
   * Helper to get current wall-clock time string in specified timezone (e.g. "13:05:22" and "2026-11-16")
   */
  private getTimeInTimezone(tz: string): { currentDate: string; currentHM: string; currentMs: number } {
    try {
      const now = new Date();
      const formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      const parts = formatter.formatToParts(now);
      const getVal = (type: string) => parts.find(p => p.type === type)?.value || '00';
      const year = getVal('year');
      const month = getVal('month');
      const day = getVal('day');
      const hour = getVal('hour');
      const minute = getVal('minute');
      return {
        currentDate: `${year}-${month}-${day}`,
        currentHM: `${hour}:${minute}`,
        currentMs: now.getTime()
      };
    } catch {
      const now = new Date();
      return {
        currentDate: now.toISOString().split('T')[0],
        currentHM: now.toISOString().substring(11, 16),
        currentMs: now.getTime()
      };
    }
  }

  /**
   * Periodic scheduler tick (evaluated every 5 seconds)
   */
  private startSchedulerLoop() {
    if (this.checkIntervalTimer) clearInterval(this.checkIntervalTimer);
    if (this.explicitlyStopped || !this.enabled) return;
    this.checkIntervalTimer = setInterval(async () => {
      if (this.explicitlyStopped || !this.enabled) return;
      if (this.isProcessing) return;
      this.isProcessing = true;
      try {
        await this.evaluateSchedules();
      } catch (err: any) {
        this.lastError = err.message;
        console.warn('[LiveSchedulerService] Evaluation tick error:', err.message);
      } finally {
        this.isProcessing = false;
      }
    }, 5000);
    if (typeof this.checkIntervalTimer.unref === 'function') {
      this.checkIntervalTimer.unref();
    }
  }

  private async evaluateSchedules() {
    // Release 8a: nothing new starts (no room lookup, no joins, no chat, no gift) while the provider-safety gate is
    // closed (emergency pause, breakers, latch, or Java unreachable). Stopping running sessions is still allowed.
    let startsAllowed = true;
    if (Array.from(this.schedules.values()).some(s => s.status === 'SCHEDULED')) {
      const d = await this.safetyCheck().catch(() => ({ allowed: false, reason: 'PROVIDER_SAFETY_CHECK_FAILED' } as any));
      startsAllowed = d.allowed === true;
      this.lastSafetyBlockReason = startsAllowed ? null : (d.reason || 'BLOCKED');
    }
    for (const session of this.schedules.values()) {
      if (session.status === 'PAUSED' || session.status === 'CANCELLED' || session.status === 'FAILED') {
        continue;
      }

      const { currentDate, currentHM } = this.getTimeInTimezone(session.timezone);

      // Check if session should START
      if (session.status === 'SCHEDULED' && startsAllowed) {
        const isDateMatch = session.recurring === 'DAILY' || session.startDate <= currentDate;
        if (isDateMatch && currentHM >= session.startTime && currentHM < session.stopTime) {
          await this.startScheduledSession(session);
        } else if (session.recurring === 'ONCE' && currentDate > session.startDate && currentHM >= session.stopTime) {
          session.status = 'MISSED';
          session.updatedAt = new Date().toISOString();
          session.logs.unshift({
            timestamp: new Date().toISOString(),
            level: 'WARN',
            message: `Scheduled window (${session.startTime} - ${session.stopTime} on ${session.startDate}) passed while system was offline.`
          });
          this.saveToDisk();
        }
      }

      // Check if session should STOP
      if (session.status === 'RUNNING' || session.status === 'PARTIAL_SUCCESS') {
        if (currentHM >= session.stopTime || (session.recurring === 'ONCE' && currentDate > session.startDate)) {
          await this.stopScheduledSession(session, `Scheduled stop time reached (${session.stopTime} in ${session.timezone}).`);
        }
      }
    }
  }

  /**
   * Initiates live viewing session across selected authorized accounts
   */
  public async startScheduledSession(session: ScheduledSession): Promise<boolean> {
    const store = DataStore.getInstance();
    const javaClient = JavaServiceClient.getInstance();
    const logTime = new Date().toISOString();

    // Release 8a: also gate here, because POST /scheduler/schedules/:id/trigger-now calls this directly.
    const safety = await this.safetyCheck().catch(() => ({ allowed: false, reason: 'PROVIDER_SAFETY_CHECK_FAILED' } as any));
    if (safety.allowed !== true) {
      this.lastSafetyBlockReason = safety.reason || 'BLOCKED';
      session.logs.unshift({
        timestamp: logTime,
        level: 'WARN',
        message: `Scheduled session not started: provider-safety gate is closed (${this.lastSafetyBlockReason}). Nothing was sent.`
      });
      session.updatedAt = logTime;
      this.saveToDisk();
      return false;
    }

    session.logs.unshift({
      timestamp: logTime,
      level: 'INFO',
      message: `Starting scheduled viewing session for Broadcaster @${session.broadcasterUid} with ${session.targetAccountIds.length} account(s).`
    });

    try {
      // 1. Resolve room for broadcaster UID
      let targetRoomId = session.roomId;
      if (!targetRoomId) {
        if (/^\d{16,21}$/.test(session.broadcasterUid)) {
          targetRoomId = session.broadcasterUid;
        } else {
          // Query official BIGO UserCenter Studio API via ProfileResolver
          try {
            const liveInfo = await ProfileResolver.fetchLiveUserInfo(session.broadcasterUid);
            if (liveInfo && liveInfo.success && liveInfo.alive && liveInfo.roomId && liveInfo.roomId !== '0') {
              targetRoomId = String(liveInfo.roomId);
              session.broadcasterName = liveInfo.nickname || session.broadcasterName;
            } else {
              const internal = await ProfileResolver.fetchInternalStudioInfo(session.broadcasterUid);
              if (internal && internal.success && internal.alive && internal.roomId && internal.roomId !== '0') {
                targetRoomId = String(internal.roomId);
                session.broadcasterName = internal.nickName || session.broadcasterName;
              }
            }
          } catch (_) {}

          if (!targetRoomId) {
            const roomsResult = await store.discoverLiveRooms(undefined, false);
            const matched = roomsResult.rooms.find(r =>
              String(r.anchorUid) === session.broadcasterUid ||
              String(r.broadcasterId) === session.broadcasterUid
            );
            if (matched) {
              targetRoomId = String(matched.roomId);
              session.broadcasterName = matched.anchorName || session.broadcasterName;
            } else {
              // Check Java directory
              const lotteries = await javaClient.getLotteryDirectory('');
              const lMatch = (lotteries?.actList || []).find((l: any) => String(l.anchorUid) === session.broadcasterUid);
              if (lMatch) {
                targetRoomId = String(lMatch.roomId);
                session.broadcasterName = lMatch.broadcasterName || session.broadcasterName;
              }
            }
          }
        }
      }

      // If room still not found, broadcaster is currently offline
      if (!targetRoomId) {
        session.logs.unshift({
          timestamp: logTime,
          level: 'WARN',
          message: `Broadcaster @${session.broadcasterUid} (${session.broadcasterName || 'Broadcaster'}) is currently not live. Keeping session scheduled to retry next cycle.`
        });
        session.updatedAt = logTime;
        this.saveToDisk();
        return false;
      }

      session.roomId = targetRoomId;

      // 2. Connect each selected authorized account (strictly enforce quarantine & ban gate)
      const { assertAccountOperationAllowed } = require('./reloginQuarantine');
      const activeAccounts: string[] = [];
      for (const accId of session.targetAccountIds) {
        const qCheck = assertAccountOperationAllowed(accId);
        if (!qCheck.allowed) {
          console.warn(`[LiveSchedulerService] Blocked quarantined/banned account ${accId} from room scheduling: ${qCheck.reason}`);
          continue;
        }
        try {
          const joinResult = await javaClient.callJava('/internal/room-manager/monitor/start', {
            method: 'POST',
            body: {
              roomId: targetRoomId,
              accountId: accId,
              anchorUid: parseInt(session.broadcasterUid, 10) || 0
            },
            timeoutMs: 5000
          });
          if (joinResult && (joinResult.success || joinResult.status === 'SUCCESS' || joinResult.resCode === 200 || joinResult.connectionStatus === 'LIVE_ROOM_WATCHING')) {
            activeAccounts.push(accId);
          } else {
            console.warn(`[LiveSchedulerService] Room join failed for account ${accId}:`, joinResult);
          }
        } catch (jErr: any) {
          console.error(`[LiveSchedulerService] Room join exception for account ${accId}:`, jErr?.message);
        }
      }

      // 3. Optional Single Approved Chat Message Dispatch (Strictly single, operator-confirmed)
      if (session.activity === 'WATCH_AND_CHAT' && session.approvedChatMessage && !session.chatDispatched && activeAccounts.length > 0) {
        const chatAccount = activeAccounts[0];
        try {
          const chatRes = await javaClient.callJava('/internal/room-manager/chat/send', {
            method: 'POST',
            body: {
              roomId: targetRoomId,
              accountId: chatAccount,
              message: session.approvedChatMessage,
              anchorUid: parseInt(session.broadcasterUid, 10) || 0
            },
            timeoutMs: 4000
          });
          // Release 8a (defect 12): only a resCode Java actually returned counts; `success` without a resCode is not
          // turned into resCode 0, and no "dispatched" evidence text is made up.
          const chatResCode = typeof chatRes?.resCode === 'number' ? chatRes.resCode : -1;
          session.chatDispatched = chatResCode === 0;
          session.chatEvidence = {
            dispatchedAt: new Date().toISOString(),
            accountId: chatAccount,
            message: session.approvedChatMessage,
            resCode: chatResCode,
            evidenceText: chatRes?.deliveryEvidence || chatRes?.evidence
              || (chatResCode === 0 ? 'resCode 0 returned by Java (no evidence text supplied)' : `No provider resCode returned${chatRes?.error ? `: ${chatRes.error}` : ''}`)
          };
          if (chatResCode === 0) {
            session.logs.unshift({
              timestamp: new Date().toISOString(),
              level: 'INFO',
              message: `Single approved scheduled message delivered via account ${chatAccount}: "${session.approvedChatMessage}" (resCode=0).`
            });
          } else {
            session.logs.unshift({
              timestamp: new Date().toISOString(),
              level: 'WARN',
              message: `Scheduled message rejected via account ${chatAccount}: "${session.approvedChatMessage}" (resCode=${chatResCode}, error=${chatRes?.error || 'REJECTED'}).`
            });
          }
        } catch (chatErr: any) {
          session.chatDispatched = false;
          session.chatEvidence = {
            dispatchedAt: new Date().toISOString(),
            accountId: chatAccount,
            message: session.approvedChatMessage,
            resCode: -1,
            evidenceText: `Chat exception: ${chatErr.message}`
          };
          session.logs.unshift({
            timestamp: new Date().toISOString(),
            level: 'WARN',
            message: `Scheduled chat delivery exception: ${chatErr.message}`
          });
        }
      }

      // 4. Optional Scheduled Gift Dispatch
      if (session.activity === 'WATCH_AND_GIFT' && session.giftId && !session.giftDispatched && activeAccounts.length > 0) {
        const giftAccount = activeAccounts[0];
        try {
          const giftMgr = GiftManagerService.getInstance();
          const sendRes = await giftMgr.sendGift({
            accountId: giftAccount,
            giftId: session.giftId,
            broadcasterUid: session.broadcasterUid,
            broadcasterName: session.broadcasterName,
            roomId: targetRoomId,
            confirmationToken: `sched_token_${session.id}`,
            operatorConfirmed: true
          });
          if (sendRes.success) {
            session.giftDispatched = true;
            session.giftEvidence = {
              dispatchedAt: new Date().toISOString(),
              accountId: giftAccount,
              giftId: session.giftId,
              giftName: session.giftName || 'Gift',
              diamondCost: session.diamondCost || 0,
              // Release 8a (defect 12): the provider's own code/evidence only; -1 / a plain note when none was returned.
              resCode: typeof sendRes.transaction?.resCode === 'number' ? sendRes.transaction.resCode : -1,
              evidenceText: sendRes.transaction?.serverEvidence || 'No provider evidence text was returned for this gift.'
            };
            session.logs.unshift({
              timestamp: new Date().toISOString(),
              level: 'INFO',
              message: `Scheduled gift ${session.giftName || 'Gift'} (${session.diamondCost || 0}💎) sent to @${session.broadcasterUid} via account ${giftAccount}.`
            });
          } else {
            session.logs.unshift({
              timestamp: new Date().toISOString(),
              level: 'WARN',
              message: `Scheduled gift note: ${sendRes.message}`
            });
          }
        } catch (giftErr: any) {
          session.logs.unshift({
            timestamp: new Date().toISOString(),
            level: 'WARN',
            message: `Scheduled gift dispatch error: ${giftErr.message}`
          });
        }
      }

      if (activeAccounts.length === 0) {
        session.status = 'FAILED';
        session.connectionEvidence = {
          connectedAt: logTime,
          roomId: targetRoomId,
          accountsActive: [],
          socketStatus: 'ROOM_JOIN_FAILED',
          joinVerified: false
        };
        session.logs.unshift({
          timestamp: logTime,
          level: 'ERROR',
          message: `Scheduled session failed for Room #${targetRoomId}: 0/${session.targetAccountIds.length} accounts successfully joined room socket.`
        });
        session.updatedAt = logTime;
        this.saveToDisk();
        return false;
      }

      const isAllJoined = activeAccounts.length === session.targetAccountIds.length;
      session.status = isAllJoined ? 'RUNNING' : 'PARTIAL_SUCCESS';
      session.connectionEvidence = {
        connectedAt: logTime,
        roomId: targetRoomId,
        accountsActive: activeAccounts,
        socketStatus: isAllJoined ? 'PERSISTENT_AUDIENCE_SOCKET_ACTIVE' : 'PARTIAL_AUDIENCE_SOCKET_ACTIVE',
        joinVerified: isAllJoined
      };
      session.logs.unshift({
        timestamp: logTime,
        level: isAllJoined ? 'INFO' : 'WARN',
        message: `${isAllJoined ? '✓' : '⚠'} Scheduled session ${isAllJoined ? 'active' : 'partially active'} in Room #${targetRoomId}. ${activeAccounts.length}/${session.targetAccountIds.length} account(s) listening on persistent audience socket.`
      });
      session.updatedAt = logTime;
      this.saveToDisk();
      return true;
    } catch (err: any) {
      session.logs.unshift({
        timestamp: logTime,
        level: 'WARN',
        message: `Transient session initiation note: ${err.message}. Retrying next cycle...`
      });
      session.updatedAt = logTime;
      this.saveToDisk();
      return false;
    }
  }

  /**
   * Concludes live viewing session safely
   */
  public async stopScheduledSession(session: ScheduledSession, reason: string): Promise<boolean> {
    const javaClient = JavaServiceClient.getInstance();
    const logTime = new Date().toISOString();

    session.logs.unshift({
      timestamp: logTime,
      level: 'INFO',
      message: `Stopping scheduled session for Room #${session.roomId || session.broadcasterUid}. Reason: ${reason}`
    });

    try {
      if (session.roomId) {
        for (const accId of session.targetAccountIds) {
          try {
            await javaClient.callJava('/internal/room-manager/monitor/stop', {
              method: 'POST',
              body: { roomId: session.roomId, accountId: accId },
              timeoutMs: 3000
            }).catch((err: any) => {
              session.logs.unshift({
                timestamp: new Date().toISOString(),
                level: 'WARN',
                message: `Account ${accId} room leave warning: ${err?.message || 'timeout'}`
              });
            });
          } catch (accErr: any) {
            session.logs.unshift({
              timestamp: new Date().toISOString(),
              level: 'WARN',
              message: `Account ${accId} room leave error: ${accErr?.message || 'unknown'}`
            });
          }
        }
      }
    } catch (e: any) {
      session.logs.unshift({
        timestamp: new Date().toISOString(),
        level: 'WARN',
        message: `Session termination error: ${e?.message || 'unknown'}`
      });
    }

    session.disconnectionEvidence = {
      disconnectedAt: logTime,
      reason
    };
    session.status = session.recurring === 'DAILY' ? 'SCHEDULED' : 'COMPLETED';
    session.chatDispatched = false; // Reset for next recurring iteration
    session.giftDispatched = false; // Reset for next recurring iteration
    session.logs.unshift({
      timestamp: logTime,
      level: 'INFO',
      message: `Scheduled session cleanly terminated. Resources released. Status: ${session.status}.`
    });
    session.updatedAt = logTime;
    this.saveToDisk();
    return true;
  }
}
