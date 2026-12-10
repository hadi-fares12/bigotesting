import { DataStore } from './store';
import { JavaServiceClient } from './javaServiceClient';

/**
 * V60 single sync loop. Java 21 is the authoritative source of lottery and game state and performs
 * the upstream Linkd refresh itself; this service only READS Java state, diffs it, and pushes
 * changes to browsers (WebSocket via DataStore.broadcast + SSE). One loop only, no duplicate polling.
 */
export type SyncEventType =
  | 'LOTTERY_DIRECTORY_UPDATED'
  | 'NEW_LOTTERY_NOTIFICATION'
  | 'LOTTERY_EVENT_EXPIRED'
  | 'LOTTERY_REFRESH_FAILED'
  | 'GREEDY_GAME_UPDATED';

export interface SseClient { write: (chunk: string) => void; }

export class LotterySyncService {
  private static instance: LotterySyncService;
  public static getInstance(): LotterySyncService {
    if (!LotterySyncService.instance) LotterySyncService.instance = new LotterySyncService();
    return LotterySyncService.instance;
  }

  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private inFlight = false;
  private sseClients = new Set<SseClient>();
  private knownEvents = new Map<string, any>(); // eventId -> last event snapshot
  private deliveredNotificationIds = new Set<string>();
  private lastDirectoryFingerprint = '';
  private lastGreedyFingerprint = '';
  private lastFailureKey = '';
  private primed = false;
  public lastSnapshot: any = null;
  public lastPollAt = 0;
  public pollIntervalMs = 5000;
  public stats = { polls: 0, directoryUpdates: 0, notificationsDelivered: 0, expired: 0, failures: 0, greedyUpdates: 0 };

  public start(intervalMs = 5000) {
    if (this.running) return;
    this.running = true;
    this.pollIntervalMs = intervalMs;
    this.timer = setInterval(() => { void this.pollOnce(); }, intervalMs);
    void this.pollOnce();
  }

  public stop() {
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  public addSseClient(c: SseClient) {
    this.sseClients.add(c);
    if (this.lastSnapshot) c.write(this.format('LOTTERY_DIRECTORY_UPDATED', this.lastSnapshot));
  }
  public removeSseClient(c: SseClient) { this.sseClients.delete(c); }

  private format(type: string, data: any): string {
    return `event: ${type}\ndata: ${JSON.stringify({ type, data, ts: Date.now() })}\n\n`;
  }

  private emit(type: SyncEventType, data: any) {
    DataStore.getInstance().broadcast(type, data);
    const frame = this.format(type, data);
    for (const c of this.sseClients) {
      try { c.write(frame); } catch (_) { this.sseClients.delete(c); }
    }
  }

  /** Diff a Java directory payload against known state and emit the appropriate events. */
  public processDirectory(dir: any, notifications: any[] | null): void {
    const events: any[] = Array.isArray(dir?.actList) ? dir.actList : [];
    const auto = dir?.autoRefresh || {};
    const snapshot = {
      actList: events,
      count: events.length,
      autoRefresh: auto,
      directoryLifecycleStatus: dir?.directoryLifecycleStatus,
      sourceVerified: Boolean(dir?.sourceVerified),
      upstreamResponseReceived: Boolean(dir?.upstreamResponseReceived),
      lastSuccessfulRefreshTimestamp: auto.lastSuccessfulRefreshTimestamp || 0,
      lastSuccessfulRefreshIso: auto.lastSuccessfulRefreshIso || null,
      stale: events.some((e) => e.stale === true) || dir?.directoryLifecycleStatus === 'DIRECTORY_STALE',
      source: 'JAVA_21_AUTHORITATIVE',
    };
    this.lastSnapshot = snapshot;

    // Expired / removed events
    const currentIds = new Set(events.map((e) => String(e.eventId)));
    if (this.primed) {
      for (const [id, prev] of this.knownEvents) {
        if (!currentIds.has(id)) {
          this.knownEvents.delete(id);
          this.stats.expired++;
          this.emit('LOTTERY_EVENT_EXPIRED', { eventId: id, roomId: prev.roomId, broadcasterName: prev.broadcasterName });
        }
      }
    } else {
      for (const id of [...this.knownEvents.keys()]) if (!currentIds.has(id)) this.knownEvents.delete(id);
    }
    for (const e of events) this.knownEvents.set(String(e.eventId), e);

    // Directory changes: ignore pure countdown drift so we don't spam; react to ids, prize, stale, refresh timestamp.
    const fp = JSON.stringify([
      events.map((e) => [e.eventId, e.prizeNum, e.condText, e.stale, e.verificationStatus]).sort(),
      auto.lastSuccessfulRefreshTimestamp,
      snapshot.stale,
      auto.consecutiveFailures,
    ]);
    if (fp !== this.lastDirectoryFingerprint) {
      this.lastDirectoryFingerprint = fp;
      this.stats.directoryUpdates++;
      this.emit('LOTTERY_DIRECTORY_UPDATED', snapshot);
    }

    // Refresh failure (only emitted once per distinct failure state)
    const failureKey = auto.lastRefreshError ? `${auto.lastRefreshError}|${auto.consecutiveFailures}` : '';
    if (failureKey && failureKey !== this.lastFailureKey) {
      this.stats.failures++;
      this.emit('LOTTERY_REFRESH_FAILED', {
        error: auto.lastRefreshError,
        consecutiveFailures: auto.consecutiveFailures,
        backoffRemainingMs: auto.backoffRemainingMs,
        preservedEventsCount: events.length,
        stale: true,
        lastSuccessfulRefreshIso: auto.lastSuccessfulRefreshIso || null,
      });
    }
    this.lastFailureKey = failureKey;

    // Notifications: deliver each notificationId / eventId exactly once. First poll after startup primes the set
    // so already-existing notifications are not replayed to browsers that were never connected.
    if (Array.isArray(notifications)) {
      for (const n of notifications) {
        const key = String(n.eventId || n.notificationId);
        if (this.deliveredNotificationIds.has(key)) continue;
        this.deliveredNotificationIds.add(key);
        this.stats.notificationsDelivered++;
        this.emit('NEW_LOTTERY_NOTIFICATION', n);
      }
    }
    this.primed = true;
  }

  public processGreedy(state: any): void {
    if (!state) return;
    const stable = {
      round: state.currentRoundId ?? state.bigWinnerProgress?.round ?? null,
      phase: state.gameState ?? state.bigWinnerProgress?.gameStatus ?? null,
      source: state.sourceStatus ?? null,
      last: state.lastSuccessfulUpdate ?? null,
      history: Array.isArray(state.resultHistory) ? state.resultHistory.length : 0,
    };
    const fp = JSON.stringify(stable);
    if (fp !== this.lastGreedyFingerprint) {
      this.lastGreedyFingerprint = fp;
      this.stats.greedyUpdates++;
      this.emit('GREEDY_GAME_UPDATED', state);
    }
  }

  public async pollOnce(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    this.stats.polls++;
    this.lastPollAt = Date.now();
    const java = JavaServiceClient.getInstance();
    try {
      const dir = await java.getLotteryDirectory();
      let notifications: any[] | null = null;
      if (Array.isArray(dir?.notifications)) notifications = dir.notifications;
      this.processDirectory(dir, notifications);
    } catch (err: any) {
      DataStore.getInstance().log('WARN', 'LOTTERY_SYNC', `Java directory read failed: ${err.message}`);
    }
    try {
      const greedy = await java.getGreedyPortState();
      this.processGreedy(greedy);
    } catch (_) { /* greedy state unavailable; browsers keep last state */ }
    this.inFlight = false;
  }
}
