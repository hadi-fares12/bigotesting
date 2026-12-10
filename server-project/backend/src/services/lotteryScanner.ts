import fs from 'fs';
import path from 'path';
import { DataStore } from './store';
import { BigoWsMonitor } from './bigoWsMonitor';
import { JavaServiceClient } from './javaServiceClient';
import { LotteryScannerStatus } from '../types';

interface PersistedScannerState {
  enabled: boolean;
  explicitlyStopped: boolean;
  poolLimit: number;
  scanIntervalMs: number;
  lastScanTimestamp: string | null;
  lastStoppedAt: string | null;
  lastError: string | null;
}

export class LotteryScannerService {
  private static instance: LotteryScannerService | null = null;
  private readonly stateFilePath: string;
  private scanTimer: NodeJS.Timeout | null = null;
  private isScanning = false;
  private enabled = true;
  private explicitlyStopped = false;
  private lastScanTimestamp: string | null = null;
  private lastStoppedAt: string | null = null;
  private lastError: string | null = null;
  private scannedRoomsTotal = 0;
  private poolLimit = 500;
  private scanIntervalMs = 15000; // 15 seconds for rapid early entry

  private constructor(customStateFilePath?: string) {
    this.stateFilePath = customStateFilePath || path.join(process.cwd(), 'secure_storage', 'lottery_scanner_state.json');
    this.loadStateFromDisk();
  }

  public static getInstance(): LotteryScannerService {
    if (!LotteryScannerService.instance) {
      LotteryScannerService.instance = new LotteryScannerService();
    }
    return LotteryScannerService.instance;
  }

  /**
   * Isolated test helper: disposes timers and re-initializes with an optional custom state file.
   */
  public static resetInstanceForTest(customStateFilePath?: string): LotteryScannerService {
    if (LotteryScannerService.instance) {
      if (LotteryScannerService.instance.scanTimer) {
        clearInterval(LotteryScannerService.instance.scanTimer);
        LotteryScannerService.instance.scanTimer = null;
      }
      LotteryScannerService.instance.isScanning = false;
      LotteryScannerService.instance = null;
    }
    LotteryScannerService.instance = new LotteryScannerService(customStateFilePath);
    return LotteryScannerService.instance;
  }

  private loadStateFromDisk(): void {
    try {
      if (!fs.existsSync(this.stateFilePath)) return;
      const raw = fs.readFileSync(this.stateFilePath, 'utf8');
      const parsed: Partial<PersistedScannerState> = JSON.parse(raw);
      if (typeof parsed.explicitlyStopped === 'boolean') this.explicitlyStopped = parsed.explicitlyStopped;
      if (typeof parsed.enabled === 'boolean') {
        this.enabled = this.explicitlyStopped ? false : parsed.enabled;
      }
      if (typeof parsed.poolLimit === 'number') this.poolLimit = Math.max(1, Math.min(2000, parsed.poolLimit));
      if (typeof parsed.scanIntervalMs === 'number' && parsed.scanIntervalMs >= 1000) this.scanIntervalMs = parsed.scanIntervalMs;
      if (typeof parsed.lastScanTimestamp === 'string' || parsed.lastScanTimestamp === null) this.lastScanTimestamp = parsed.lastScanTimestamp ?? null;
      if (typeof parsed.lastStoppedAt === 'string' || parsed.lastStoppedAt === null) this.lastStoppedAt = parsed.lastStoppedAt ?? null;
      if (typeof parsed.lastError === 'string' || parsed.lastError === null) this.lastError = parsed.lastError ?? null;
    } catch (err: any) {
      this.lastError = `Failed to load persisted scanner state: ${err.message}`;
    }
  }

  private saveStateToDisk(): void {
    try {
      const dir = path.dirname(this.stateFilePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const payload: PersistedScannerState = {
        enabled: this.enabled,
        explicitlyStopped: this.explicitlyStopped,
        poolLimit: this.poolLimit,
        scanIntervalMs: this.scanIntervalMs,
        lastScanTimestamp: this.lastScanTimestamp,
        lastStoppedAt: this.lastStoppedAt,
        lastError: this.lastError
      };
      fs.writeFileSync(this.stateFilePath, JSON.stringify(payload, null, 2), 'utf8');
    } catch (err: any) {
      this.lastError = `Failed to persist scanner state: ${err.message}`;
    }
  }

  /**
   * Called on server startup: respects persisted explicit stop state.
   * NEVER auto-starts if the operator explicitly stopped the scanner before restart.
   */
  public startOnBoot(intervalMs = 60000): boolean {
    if (this.explicitlyStopped || !this.enabled) {
      DataStore.getInstance().log('INFO', 'SCANNER', 'Automatic Fan Lottery scanner boot skipped: explicitly stopped by operator.');
      return false;
    }
    this.start(intervalMs);
    return true;
  }

  /**
   * Starts the automatic background discovery & pool monitoring cycle.
   */
  public start(intervalMs = 60000, skipInitialRun = false) {
    this.scanIntervalMs = intervalMs;
    this.enabled = true;
    this.explicitlyStopped = false;
    this.lastError = null;
    if (this.scanTimer) clearInterval(this.scanTimer);

    if (!skipInitialRun && process.env.NODE_ENV !== 'test') {
      // Initial scan run
      this.runScanCycle().catch(err => {
        this.lastError = err.message;
        console.warn(`[LotteryScanner] Initial scan cycle failed: ${err.message}`);
      });
    }

    this.scanTimer = setInterval(() => {
      if (this.explicitlyStopped || !this.enabled) return;
      this.runScanCycle().catch(err => {
        this.lastError = err.message;
        console.warn(`[LotteryScanner] Recurring scan cycle error: ${err.message}`);
      });
    }, this.scanIntervalMs);
    if (typeof this.scanTimer.unref === 'function') {
      this.scanTimer.unref();
    }

    this.saveStateToDisk();
    DataStore.getInstance().log('INFO', 'SCANNER', `Automatic Fan Lottery pool monitor started (Interval: ${intervalMs / 1000}s, Pool: ${this.poolLimit} rooms).`);
  }

  /**
   * Stops the automatic background scanner and persists explicit stop state.
   */
  public stop() {
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    this.isScanning = false;
    this.enabled = false;
    this.explicitlyStopped = true;
    this.lastStoppedAt = new Date().toISOString();
    this.saveStateToDisk();
    DataStore.getInstance().log('INFO', 'SCANNER', 'Automatic Fan Lottery pool monitor stopped (explicit stop state persisted).');
  }

  /**
   * Runs one full scan cycle:
   * 1. Fetches the latest live rooms from the official BIGO directory.
   * 2. Automatically subscribes to the top live streams up to poolLimit.
   * 3. Keeps connections alive to listen for PSC_RoomLotteryStartNotify (URI 335855).
   */
  public async runScanCycle(): Promise<{
    success: boolean;
    roomsIndexed: number;
    activeSockets: number;
    activeLotteries: number;
    message: string;
  }> {
    if (this.isScanning) {
      return {
        success: true,
        roomsIndexed: 0,
        activeSockets: BigoWsMonitor.getAllStatuses().filter(s => s.state === 'CONNECTED').length,
        activeLotteries: DataStore.getInstance().treasureBoxes.size,
        message: 'Scan cycle already in progress.'
      };
    }

    this.isScanning = true;
    const store = DataStore.getInstance();
    const nowIso = new Date().toISOString();

    try {
      store.log('INFO', 'SCANNER', 'Executing automatic room discovery & lottery pool scan cycle...');

      // 1. Fetch fresh live rooms from the official directory (vedioList/11)
      const disco = await store.discoverLiveRooms(undefined, true);
      const liveRooms = disco.rooms.filter(r => r.isLive);
      this.scannedRoomsTotal += liveRooms.length;

      // 2. Fetch operator-defined Watchlist and PRIORITIZE watched rooms
      const javaClient = JavaServiceClient.getInstance();
      let watchedRooms: any[] = [];
      try {
        const wlRes = await javaClient.getWatchlist();
        if (wlRes && wlRes.watchlist) {
          watchedRooms = wlRes.watchlist.filter((w: any) => w.monitoringEnabled);
        }
      } catch (err: any) {
        store.log('WARN', 'SCANNER', `Could not fetch watchlist from Java: ${err.message}`);
      }

      // Prioritize watched rooms at top of monitoring pool
      const watchedTargetRooms: typeof liveRooms = [];
      for (const w of watchedRooms) {
        const found = liveRooms.find(r => r.roomId === w.roomId || r.broadcasterId === w.broadcasterId);
        if (found) {
          watchedTargetRooms.push(found);
        } else {
          watchedTargetRooms.push({
            id: `room_wl_${w.roomId}`,
            roomId: String(w.roomId),
            broadcasterId: String(w.broadcasterId),
            anchorUid: String(w.broadcasterId),
            anchorName: w.broadcasterName || `Anchor_${w.broadcasterId}`,
            anchorAvatar: '',
            title: `Live Room @${w.broadcasterId}`,
            topic: 'Fan Lottery Priority Monitoring',
            connectionStatus: 'CONNECTED',
            externalStatus: 'LIVE_VERIFIED',
            viewerCount: 0,
            isLive: true,
            eventSource: 'MY_LOTTERY_WATCHLIST',
            lastVerifiedAt: new Date().toISOString(),
            lastEventAt: null,
            activeTreasureBoxesCount: 0,
            roomUrl: `https://www.bigolive.tv/${w.broadcasterId || w.roomId}`
          });
        }
      }

      const existingIds = new Set(watchedTargetRooms.map(r => r.roomId));
      const remainingLimit = Math.max(0, this.poolLimit - watchedTargetRooms.length);
      const regularRooms = liveRooms.filter(r => !existingIds.has(r.roomId)).slice(0, remainingLimit);
      const targetRooms = [...watchedTargetRooms, ...regularRooms];
      const MAX_NEW_SUBSCRIPTIONS_PER_CYCLE = 50;
      let newlySubscribed = 0;

      for (const room of targetRooms) {
        if (newlySubscribed >= MAX_NEW_SUBSCRIPTIONS_PER_CYCLE) break;
        const existingStatus = BigoWsMonitor.getStatus(room.roomId);
        if (!existingStatus || existingStatus.state !== 'CONNECTED') {
          store.subscribeRoomWebSocket(room.id, false).catch(err => {
            store.log('WARN', 'SCANNER', `Subscription notice for room @${room.broadcasterId}: ${err.message}`);
          });
          newlySubscribed++;
        }
      }

      // 3. Actively probe candidate rooms into Java 21 LotteryService
      const allWsStatuses = BigoWsMonitor.getAllStatuses();
      const activeSockets = allWsStatuses.filter(s => s.state === 'CONNECTED').length;
      const failedSockets = allWsStatuses.filter(s => s.state === 'ERROR' || s.state === 'DISCONNECTED').length;

      // Strict Anchor UID validation: only genuine positive integers are permitted
      const candidateList: { anchorUid: number; roomId: string; anchorName?: string; anchorAvatar?: string; viewerCount?: number; cond?: number; prizeNum?: number; prizeType?: number; actId?: string; verifiedLottery?: boolean }[] = [];
      for (let i = 0; i < targetRooms.length; i++) {
        const r = targetRooms[i];
        let validUid: number | null = null;
        const rawAnchorUid = (r as any).anchorUid;
        if (typeof rawAnchorUid === 'number' && Number.isInteger(rawAnchorUid) && rawAnchorUid > 0 && rawAnchorUid <= 2147483647) {
          validUid = rawAnchorUid;
        } else if (typeof rawAnchorUid === 'string' && /^\d{1,10}$/.test(rawAnchorUid.trim())) {
          const parsed = parseInt(rawAnchorUid.trim(), 10);
          if (parsed > 0 && parsed <= 2147483647) validUid = parsed;
        } else if (typeof r.broadcasterId === 'string' && /^\d{1,10}$/.test(r.broadcasterId.trim())) {
          const parsed = parseInt(r.broadcasterId.trim(), 10);
          if (parsed > 0 && parsed <= 2147483647) validUid = parsed;
        }

        if (validUid !== null) {
          // V89: a live-room LIST carries no lottery data. Send identity/coverage only - never a condition,
          // prize, actId or "verified" flag. Genuine lottery fields arrive solely from Linkd / room downlink.
          candidateList.push({
            anchorUid: validUid,
            roomId: r.roomId,
            anchorName: (r as any).anchorName || (r as any).broadcasterName || ('Anchor_' + validUid),
            anchorAvatar: (r as any).anchorAvatar || '',
            viewerCount: (r as any).viewerCount || 0
          });
        } else {
          store.log('WARN', 'SCANNER', `Excluding room #${r.roomId} from probe: non-numeric or unverified Anchor UID (broadcasterId=${r.broadcasterId})`);
        }
      }
      javaClient.probeAnchors({
        candidateRooms: candidateList,
        totalScope: Math.max(liveRooms.length, targetRooms.length),
        totalDiscoveredRooms: Math.max(liveRooms.length, targetRooms.length),
        monitoringScopeRooms: targetRooms.length,
        roomsActuallyMonitored: activeSockets,
        roomsUnavailableOrFailed: failedSockets,
        source: 'VEDIO_LIST_11_ACTIVE_PROBER'
      }).catch(err => {
        store.log('WARN', 'SCANNER', `Java prober sync error: ${err.message}`);
      });

      this.lastScanTimestamp = nowIso;
      const activeLotteries = store.treasureBoxes.size;

      const summary = `Automatic scan cycle completed: ${liveRooms.length} rooms indexed (${watchedRooms.length} prioritized on watchlist), ${activeSockets} live room sockets actively listening for Fan Lottery packets (URI 335855). Active lotteries detected: ${activeLotteries}.`;
      store.log('INFO', 'SCANNER', summary);

      return {
        success: true,
        roomsIndexed: liveRooms.length,
        activeSockets,
        activeLotteries,
        message: summary
      };
    } catch (err: any) {
      store.log('ERROR', 'SCANNER', `Scan cycle error: ${err.message}`);
      return {
        success: false,
        roomsIndexed: 0,
        activeSockets: BigoWsMonitor.getAllStatuses().filter(s => s.state === 'CONNECTED').length,
        activeLotteries: store.treasureBoxes.size,
        message: `Scan error: ${err.message}`
      };
    } finally {
      this.isScanning = false;
    }
  }

  public getStatus(): LotteryScannerStatus & { explicitlyStopped: boolean; lastStoppedAt: string | null; lastError: string | null } {
    const store = DataStore.getInstance();
    const activeWs = BigoWsMonitor.getAllStatuses().filter(s => s.state === 'CONNECTED');
    const activeLotteriesCount = Array.from(store.treasureBoxes.values()).filter(b => b.status === 'ACTIVE').length;
    const isRunning = this.scanTimer !== null;

    let statusMode: LotteryScannerStatus['status'] = 'IDLE';
    if (this.isScanning) {
      statusMode = 'SCANNING';
    } else if (isRunning && activeWs.length > 0) {
      statusMode = 'MONITORING_POOL';
    } else if (this.lastError && !isRunning) {
      statusMode = 'ERROR';
    }

    return {
      isRunning,
      explicitlyStopped: this.explicitlyStopped,
      lastStoppedAt: this.lastStoppedAt,
      lastError: this.lastError,
      activePoolSize: activeWs.length,
      monitoredRoomIds: activeWs.map(w => w.roomId),
      scannedRoomsTotal: this.scannedRoomsTotal,
      activeLotteriesFound: activeLotteriesCount,
      lastScanTimestamp: this.lastScanTimestamp,
      scanIntervalSeconds: Math.floor(this.scanIntervalMs / 1000),
      status: statusMode,
      message: isRunning
        ? (activeWs.length > 0
            ? `Actively monitoring ${activeWs.length} real live room WebSocket streams for Fan Lottery packets (URI 335855).`
            : 'Scanner running. Polling official directory for live room lotteries.')
        : (this.explicitlyStopped
            ? 'Scanner explicitly stopped by operator. Will not auto-start on restart.'
            : 'Scanner idle. Start pool monitoring to automatically discover live room lotteries.'),
      limitationNotice: 'BIGO LIVE does not expose a global public REST search API for active Fan Lotteries across all millions of broadcasts (LotteryToolsListViewModel / PCS_GetRoomLotteryReq URI 570863 require private mobile Linkd RPCs). The Automatic Discovery Service continuously polls the official directory and streams live room WebSocket events to capture PSC_RoomLotteryStartNotify packets in real time.'
    };
  }

  public setPoolLimit(limit: number) {
    this.poolLimit = Math.max(1, Math.min(2000, limit));
    this.saveStateToDisk();
  }

  public getPoolLimit(): number {
    return this.poolLimit;
  }
}
