import { DataStore } from './store';
import { BigoWsMonitor } from './bigoWsMonitor';
import { JavaServiceClient } from './javaServiceClient';
import { LotteryScannerStatus } from '../types';

export class LotteryScannerService {
  private static instance: LotteryScannerService | null = null;
  private scanTimer: NodeJS.Timeout | null = null;
  private isScanning = false;
  private lastScanTimestamp: string | null = null;
  private scannedRoomsTotal = 0;
  private poolLimit = 100;
  private scanIntervalMs = 15000; // 15 seconds for rapid early entry

  private constructor() {}

  public static getInstance(): LotteryScannerService {
    if (!LotteryScannerService.instance) {
      LotteryScannerService.instance = new LotteryScannerService();
    }
    return LotteryScannerService.instance;
  }

  /**
   * Starts the automatic background discovery & pool monitoring cycle.
   */
  public start(intervalMs = 60000) {
    this.scanIntervalMs = intervalMs;
    if (this.scanTimer) clearInterval(this.scanTimer);

    // Initial scan run
    this.runScanCycle().catch(err => {
      console.warn(`[LotteryScanner] Initial scan cycle failed: ${err.message}`);
    });

    this.scanTimer = setInterval(() => {
      this.runScanCycle().catch(err => {
        console.warn(`[LotteryScanner] Recurring scan cycle error: ${err.message}`);
      });
    }, this.scanIntervalMs);

    DataStore.getInstance().log('INFO', 'SCANNER', `Automatic Fan Lottery pool monitor started (Interval: ${intervalMs / 1000}s, Pool: ${this.poolLimit} rooms).`);
  }

  /**
   * Stops the automatic background scanner.
   */
  public stop() {
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    DataStore.getInstance().log('INFO', 'SCANNER', 'Automatic Fan Lottery pool monitor stopped.');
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
      let newlySubscribed = 0;

      for (const room of targetRooms) {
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

  public getStatus(): LotteryScannerStatus {
    const store = DataStore.getInstance();
    const activeWs = BigoWsMonitor.getAllStatuses().filter(s => s.state === 'CONNECTED');
    const activeLotteriesCount = Array.from(store.treasureBoxes.values()).filter(b => b.status === 'ACTIVE').length;

    let statusMode: LotteryScannerStatus['status'] = 'IDLE';
    if (this.isScanning) {
      statusMode = 'SCANNING';
    } else if (activeWs.length > 0) {
      statusMode = 'MONITORING_POOL';
    }

    return {
      isRunning: this.scanTimer !== null || activeWs.length > 0,
      activePoolSize: activeWs.length,
      monitoredRoomIds: activeWs.map(w => w.roomId),
      scannedRoomsTotal: this.scannedRoomsTotal,
      activeLotteriesFound: activeLotteriesCount,
      lastScanTimestamp: this.lastScanTimestamp,
      scanIntervalSeconds: Math.floor(this.scanIntervalMs / 1000),
      status: statusMode,
      message: activeWs.length > 0
        ? `Actively monitoring ${activeWs.length} real live room WebSocket streams for Fan Lottery packets (URI 335855).`
        : 'Scanner idle. Start pool monitoring to automatically discover live room lotteries.',
      limitationNotice: 'BIGO LIVE does not expose a global public REST search API for active Fan Lotteries across all millions of broadcasts (LotteryToolsListViewModel / PCS_GetRoomLotteryReq URI 570863 require private mobile Linkd RPCs). The Automatic Discovery Service continuously polls the official directory and streams live room WebSocket events to capture PSC_RoomLotteryStartNotify packets in real time.'
    };
  }

  public setPoolLimit(limit: number) {
    this.poolLimit = Math.max(1, Math.min(100, limit));
  }

  public getPoolLimit(): number {
    return this.poolLimit;
  }
}
