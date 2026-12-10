import WebSocket from 'ws';
import crypto from 'crypto';
import { ProfileResolver } from './profileResolver';
import { BigoProtocolParser } from './protocolParser';
import { LiveRoom, TreasureBox } from '../types';

function toUri(str: string): string {
  return BigoProtocolParser.toUri(str);
}

function generateChallengeKey(challenge: string) {
  const t = {
    appId: '60',
    osType: '4',
    clientVersion: '5',
    timeStamp: Math.floor(Date.now() / 1000).toString(),
    nonce: '1',
    reservedForSecurity: '1',
    appSign: '1',
    redundancy: '1',
    sign: ''
  };
  const f = `${t.appId}#${t.osType}#${t.clientVersion}#${t.timeStamp}#${t.nonce}#${t.reservedForSecurity}#${t.appSign}#${t.redundancy}#${challenge.slice(-8)}`;
  t.sign = crypto.createHash('md5').update(f).digest('hex');
  return t;
}

export interface RoomWsStatus {
  roomId: string;
  broadcasterId: string;
  state: 'CONNECTING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR';
  authenticatedUid: string | null;
  enteredAt: string | null;
  lastEventAt: string | null;
  packetsReceived: number;
  lastEid: number | null;
  lastOriUri: string | null;
  hotValue: number | null;
  unsupportedUriCount?: number;
  malformedFramesCount?: number;
  deduplicatedEventsCount?: number;
  reconnectCount?: number;
  observedEids?: Record<string, number>;
  observedOriUris?: Record<string, number>;
  lotteryNotificationsReceived: number;
  parsingErrors: number;
  lastVerifiedEvent: any | null;
  monitoringLimitation: string;
}

export class BigoWsMonitor {
  private static unsupportedUris = new Set<string>();
  private static seenEventKeys = new Set<string>();
  private static activeConnections = new Map<string, {
    ws: WebSocket;
    pingTimer: NodeJS.Timeout | null;
    status: RoomWsStatus;
  }>();

  public static isUriMarkedUnsupported(uri: string | number): boolean {
    return this.unsupportedUris.has(String(uri));
  }

  public static markUriUnsupported(uri: string | number): void {
    this.unsupportedUris.add(String(uri));
  }

  /**
   * Deduplicates room events by `(roomId, oriUri, actId/seqId)`.
   * Returns true if the event is new, or false if it is a duplicate.
   */
  public static registerUniqueEventKey(key: string): boolean {
    if (this.seenEventKeys.has(key)) {
      return false;
    }
    this.seenEventKeys.add(key);
    if (this.seenEventKeys.size > 2000) {
      const first = this.seenEventKeys.values().next().value;
      if (first) this.seenEventKeys.delete(first);
    }
    return true;
  }

  public static getStatus(roomId: string): RoomWsStatus | null {
    return this.activeConnections.get(roomId)?.status || null;
  }

  public static getAllStatuses(): RoomWsStatus[] {
    return Array.from(this.activeConnections.values()).map(c => c.status);
  }

  /**
   * Connects to wss://wss.bigolive.tv/live/official/web and enters a real LIVE room.
   */
  public static async subscribeToRoom(
    room: LiveRoom,
    cookieHeader: string | undefined,
    callbacks: {
      onStatusChange?: (roomId: string, state: RoomWsStatus['state'], details: string) => void;
      onRoomEvent?: (roomId: string, eid: number, oriUri: string | null, payload: any) => void;
      onLotteryDetected?: (box: TreasureBox) => void;
      onLotteryPrizeNotify?: (prize: {
        roomId: string;
        actId: string;
        isWin: number;
        prize: number;
        prizeNum: number;
        finishPeopleNum: number;
        selfDefinePrize: string;
        sponsorUid: number;
      }) => void;
      onRoomEnded?: (roomId: string) => void;
    }
  ): Promise<{ connected: boolean; status: RoomWsStatus; message: string }> {
    const existing = this.activeConnections.get(room.roomId);
    if (existing) {
      if (existing.status.state === 'CONNECTED') {
        return {
          connected: true,
          status: existing.status,
          message: `Already subscribed to room ${room.roomId} over wss://wss.bigolive.tv/live/official/web`
        };
      }
      // Wait for existing in-flight handshake to complete rather than stomping with a colliding socket
      let checks = 0;
      while ((existing.status.state as string) === 'CONNECTING' && checks < 40) {
        await new Promise(r => setTimeout(r, 200));
        checks++;
      }
      const isConn = (existing.status.state as string) === 'CONNECTED';
      return {
        connected: isConn,
        status: existing.status,
        message: isConn
          ? `In-flight subscription completed for room ${room.roomId} (ENTER_ROOM_RES=200)`
          : `In-flight subscription for room ${room.roomId} failed to complete within timeout`
      };
    }

    // Immediately reserve room status in activeConnections to prevent concurrent race collisions
    const reservedStatus: RoomWsStatus = {
      roomId: room.roomId,
      broadcasterId: room.broadcasterId,
      state: 'CONNECTING',
      authenticatedUid: null,
      enteredAt: null,
      lastEventAt: null,
      packetsReceived: 0,
      lastEid: null,
      lastOriUri: null,
      hotValue: null,
      lotteryNotificationsReceived: 0,
      parsingErrors: 0,
      lastVerifiedEvent: null,
      monitoringLimitation: 'Authorized WebSocket connection active (wss://wss.bigolive.tv/live/official/web). Cross-room global search requires mobile Linkd RPC gated by hardware TEE (libanti.so).'
    };
    this.activeConnections.set(room.roomId, { ws: null as any, pingTimer: null, status: reservedStatus });

    // Resolve exact 64-bit roomId and uid via getInternalStudioInfo if needed
    let studioInfo: any;
    let wsConfig: any;
    try {
      studioInfo = await ProfileResolver.fetchInternalStudioInfo(room.broadcasterId || room.roomId, cookieHeader);
    } catch (err: any) {
      this.activeConnections.delete(room.roomId);
      const errStatus: RoomWsStatus = {
        ...reservedStatus,
        state: 'ERROR',
        lastEventAt: new Date().toISOString(),
        monitoringLimitation: `Failed to fetch studio info: ${err?.message || 'unknown error'}`
      };
      return {
        connected: false,
        status: errStatus,
        message: `Failed to fetch studio info for room ${room.broadcasterId}: ${err?.message || 'unknown error'}`
      };
    }
    const targetRoomId = (studioInfo && studioInfo.roomId && studioInfo.roomId !== '0') ? studioInfo.roomId : room.roomId;
    const targetOwnerUid = (studioInfo && studioInfo.uid) ? String(studioInfo.uid) : room.anchorUid;

    // Only abort as offline if neither studioInfo nor directory snapshot marks it as live
    if (studioInfo && !studioInfo.alive && !room.isLive) {
      const offlineStatus: RoomWsStatus = {
        roomId: targetRoomId,
        broadcasterId: room.broadcasterId,
        state: 'DISCONNECTED',
        authenticatedUid: null,
        enteredAt: null,
        lastEventAt: new Date().toISOString(),
        packetsReceived: 0,
        lastEid: null,
        lastOriUri: null,
        hotValue: null,
        lotteryNotificationsReceived: 0,
        parsingErrors: 0,
        lastVerifiedEvent: null,
        monitoringLimitation: 'Broadcaster is currently OFFLINE on BIGO servers (alive=0).'
      };
      this.activeConnections.delete(room.roomId);
      return {
        connected: false,
        status: offlineStatus,
        message: `Room ${room.broadcasterId} is currently OFFLINE on BIGO servers (alive=0).`
      };
    }

    try {
      wsConfig = await ProfileResolver.fetchWebSocketLink(cookieHeader);
    } catch (err: any) {
      this.activeConnections.delete(room.roomId);
      const errStatus: RoomWsStatus = {
        ...reservedStatus,
        roomId: targetRoomId,
        state: 'ERROR',
        monitoringLimitation: `Failed to obtain uidToken: ${err?.message || 'unknown error'}`
      };
      return {
        connected: false,
        status: errStatus,
        message: `Failed to obtain uidToken from studio/getWebSocketLink: ${err?.message || 'unknown error'}`
      };
    }
    if (!wsConfig || !wsConfig.success || !wsConfig.uidToken) {
      const errStatus: RoomWsStatus = {
        roomId: targetRoomId,
        broadcasterId: room.broadcasterId,
        state: 'ERROR',
        authenticatedUid: null,
        enteredAt: null,
        lastEventAt: null,
        packetsReceived: 0,
        lastEid: null,
        lastOriUri: null,
        hotValue: null,
        lotteryNotificationsReceived: 0,
        parsingErrors: 0,
        lastVerifiedEvent: null,
        monitoringLimitation: 'Failed to obtain uidToken from studio/getWebSocketLink.'
      };
      this.activeConnections.delete(room.roomId);
      return {
        connected: false,
        status: errStatus,
        message: 'Failed to obtain uidToken from https://ta.bigo.tv/official_website/studio/getWebSocketLink'
      };
    }

    return new Promise((resolve) => {
      let settled = false;
      const status: RoomWsStatus = {
        roomId: targetRoomId,
        broadcasterId: room.broadcasterId,
        state: 'CONNECTING',
        authenticatedUid: wsConfig.userId,
        enteredAt: null,
        lastEventAt: null,
        packetsReceived: 0,
        lastEid: null,
        lastOriUri: null,
        hotValue: null,
        lotteryNotificationsReceived: 0,
        parsingErrors: 0,
        lastVerifiedEvent: null,
        monitoringLimitation: 'Authorized WebSocket connection active (wss://wss.bigolive.tv/live/official/web). Cross-room global search requires mobile Linkd RPC gated by hardware TEE (libanti.so).'
      };

      const ws = new WebSocket('wss://wss.bigolive.tv/live/official/web', {
        headers: {
          'Origin': 'https://www.bigo.tv',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });

      const record = { ws, pingTimer: null as NodeJS.Timeout | null, status };
      this.activeConnections.set(room.roomId, record);

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          const isConn = status.state === 'CONNECTED';
          if (!isConn) {
            status.state = 'ERROR';
            if (record.pingTimer) clearInterval(record.pingTimer);
            try { ws.close(); } catch {}
            this.activeConnections.delete(room.roomId);
          }
          resolve({
            connected: isConn,
            status,
            message: isConn
              ? 'Connected to BIGO WebSocket gateway'
              : 'Timed out waiting for ENTER_ROOM_RES (1560)'
          });
        }
      }, 6500);

      ws.on('message', (raw: WebSocket.RawData) => {
        try {
          const parsed = BigoProtocolParser.parseWsFrame(raw);
          status.packetsReceived += 1;
          status.lastEventAt = new Date().toISOString();

          // Handle explicit server-side rejection (`unsupported uri`) without setting eid=NaN
          if (parsed.isUnsupportedUri) {
            status.unsupportedUriCount = (status.unsupportedUriCount || 0) + 1;
            if (parsed.oriUri) {
              this.markUriUnsupported(parsed.oriUri);
            }
            return;
          }

          if (!parsed.valid || parsed.eid === null || !Number.isFinite(parsed.eid)) {
            status.malformedFramesCount = (status.malformedFramesCount || 0) + 1;
            status.parsingErrors = (status.parsingErrors || 0) + 1;
            return;
          }

          const eid = parsed.eid;
          const payload = parsed.payload || {};
          status.lastEid = eid;
          status.observedEids = status.observedEids || {};
          status.observedEids[String(eid)] = (status.observedEids[String(eid)] || 0) + 1;

          // 1. Challenge_KEY (256)
          if (eid === 256 && payload.challenge) {
            const challengeObj = generateChallengeKey(payload.challenge);
            ws.send(`79108${JSON.stringify(challengeObj)}`);

            setTimeout(() => {
              if (ws.readyState !== WebSocket.OPEN) return;
              const loginPayload = {
                uid: wsConfig.userId,
                cookie: wsConfig.uidToken.replace('###VER2', ''),
                secret: '0',
                userName: wsConfig.userName || '0',
                deviceId: wsConfig.deviceId,
                userFlag: '0',
                status: '0',
                password: '0',
                sdkVersion: '0',
                displayType: '0',
                pbVersion: '0',
                lang: 'en',
                loginLevel: '0',
                clientVersionCode: '0',
                clientType: '7',
                clientOsVer: '0',
                netConf: {
                  clientIp: '0',
                  proxySwitch: '0',
                  proxyTimestamp: '0',
                  mcc: '0',
                  mnc: '0',
                  countryCode: 'US'
                }
              };
              ws.send(`${toUri('2001|23')}${JSON.stringify(loginPayload)}`);

              record.pingTimer = setInterval(() => {
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(`791${JSON.stringify({
                    status: '0',
                    seqid: String(Date.now()),
                    flag: '0',
                    roomId: '0',
                    ownerStatus: '0',
                    micUid: '0'
                  })}`);
                }
              }, 10000);
            }, 500);
          }

          // 2. LOGIN Response (512535)
          if (eid === 512535 && payload.res === '200') {
            const enterPayload = {
              secretKey: '0',
              seqId: String(Date.now()),
              roomId: String(targetRoomId),
              reserver: '1',
              clientVersion: '0',
              clientType: wsConfig.isRealUser ? '3' : '7',
              version: '15',
              deviceid: wsConfig.deviceId,
              other: []
            };
            ws.send(`${toUri('5|24')}${JSON.stringify(enterPayload)}`);
          }

          // 3. ENTER_ROOM_RES (1560)
          if (eid === 1560) {
            if (payload.resCode === '200') {
              status.state = 'CONNECTED';
              status.enteredAt = new Date().toISOString();
              callbacks.onStatusChange?.(room.roomId, 'CONNECTED', `Entered room ${targetRoomId} (sid=${payload.sid}) via wss://wss.bigolive.tv/live/official/web`);

              // Pull room users (42|24) only if not marked unsupported
              const pullUsersUri = toUri('42|24');
              if (!this.isUriMarkedUnsupported(pullUsersUri)) {
                ws.send(`${pullUsersUri}${JSON.stringify({
                  uid: String(targetOwnerUid),
                  seqId: String(Date.now()),
                  roomid: String(targetRoomId),
                  contribution: '0',
                  enterTimestamp: '0',
                  number: '0',
                  ident: '0',
                  userGrade: '0',
                  version: '0',
                  lastUserBeanGrade: '0',
                  lastUserId: '0',
                  others: []
                })}`);
              }

              if (!settled) {
                settled = true;
                clearTimeout(timeout);
                resolve({
                  connected: true,
                  status,
                  message: `Verified live WebSocket subscription to room ${targetRoomId} (ENTER_ROOM_RES=200)`
                });
              }
            } else {
              status.state = 'ERROR';
              if (!settled) {
                settled = true;
                clearTimeout(timeout);
                resolve({
                  connected: false,
                  status,
                  message: `ENTER_ROOM_RES returned resCode=${payload.resCode}`
                });
              }
            }
          }

          // 4. Room Broadcast Wrapper (2584 NORMAL_TEXT) or Binary YYProto 335855 / 336367 / 337135
          if (eid === 2584 || eid === 335855 || eid === 336367 || eid === 337135) {
            const oriUri = (eid === 335855 || eid === 336367 || eid === 337135)
              ? String(eid)
              : (payload.oriUri ? String(payload.oriUri) : null);
            status.lastOriUri = oriUri;
            if (oriUri) {
              status.observedOriUris = status.observedOriUris || {};
              status.observedOriUris[oriUri] = (status.observedOriUris[oriUri] || 0) + 1;
            }
            if (payload.payload?.hot_value) {
              status.hotValue = Number(payload.payload.hot_value);
            }
            callbacks.onRoomEvent?.(room.roomId, eid, oriUri, payload.payload || payload);

            // V89: strict, evidence-only handling of lottery downlinks.
            //  - URI 335855 PSC_RoomLotteryStartNotify carries ONLY {seq, drawCountdown, roomId, actId}. It has no
            //    condition, prize or recipient count, so it can never create a displayable lottery by itself.
            //  - URI 336367 PCS_RoomLotteryGetRafflePopupRes carries the full record (cond, prize, prizeNum,
            //    prizePersonNum, drawCountdown, actId, ...). A box is built only when every required field is present.
            if ((oriUri === '335855' || oriUri === '336367') && (payload.payload || eid === 335855 || eid === 336367)) {
              status.lotteryNotificationsReceived = (status.lotteryNotificationsReceived || 0) + 1;
              const lp = (eid === 335855 || eid === 336367) ? payload : payload.payload;
              const actIdRaw = typeof lp.actId === 'string' ? lp.actId.trim() : '';
              const dedupKey = `lottery_${targetRoomId}_${actIdRaw || ('seq' + (lp.seqId ?? ''))}_${oriUri}`;
              if (!this.registerUniqueEventKey(dedupKey)) {
                status.deduplicatedEventsCount = (status.deduplicatedEventsCount || 0) + 1;
                return;
              }
              const drawCd = Number.isFinite(Number(lp.drawCountdown)) && lp.drawCountdown !== null && lp.drawCountdown !== undefined ? Number(lp.drawCountdown) : null;
              const condRaw = lp.cond ?? lp.condType;
              const condNum = (condRaw !== undefined && condRaw !== null && Number.isFinite(Number(condRaw))) ? Number(condRaw) : null;
              const prizeNumVal = Number(lp.prizeNum);
              const missing: string[] = [];
              if (!actIdRaw) missing.push('actId');
              if (drawCd === null) missing.push('drawCountdown');
              if (oriUri === '336367') {
                if (condNum === null) missing.push('cond');
                if (!(prizeNumVal > 0)) missing.push('prizeNum');
              }
              (status as any).lastLotteryObservation = {
                uri: oriUri,
                receivedAt: new Date().toISOString(),
                roomId: String(targetRoomId),
                actId: actIdRaw || null,
                drawCountdown: drawCd,
                complete: oriUri === '336367' && missing.length === 0,
                missingFields: missing
              };
              if (oriUri !== '336367' || missing.length > 0) {
                // Start notices and incomplete popups are recorded as observations only - never as lotteries.
                (status as any).incompleteLotteryNotices = ((status as any).incompleteLotteryNotices || 0) + 1;
                return;
              }
              const nowMs = Date.now();
              const closeIso = new Date(nowMs + (drawCd as number) * 1000).toISOString();
              const prizeTypeRaw = Number(lp.prizeType ?? lp.prize);
              if (![1, 2, 3].includes(prizeTypeRaw)) { (status as any).incompleteLotteryNotices = ((status as any).incompleteLotteryNotices || 0) + 1; return; }
              const prizeType = prizeTypeRaw as 1 | 2 | 3;
              const condVal = condNum as 0 | 1 | 2 | 3 | 4;
              const recipientsNum = Number(lp.prizePersonNum);
              const box: TreasureBox = {
                id: `box_live_${actIdRaw}`,
                actId: actIdRaw,
                boxType: 'FAN_LOTTERY',
                roomId: String(targetRoomId),
                broadcasterId: room.broadcasterId,
                roomTitle: room.title,
                creatorDetails: {
                  uid: room.anchorUid,
                  nickname: room.anchorName,
                  avatarUrl: room.anchorAvatar
                },
                sponsorUid: String(lp.sponsorUid ?? lp.sponsor ?? room.anchorUid),
                sponsorName: String(lp.sponsorName || lp.nickName || room.anchorName),
                prizeType,
                prizeCurrency: prizeType === 1 ? 'DIAMONDS' : (prizeType === 2 ? 'BEANS' : 'CUSTOM_GIFT'),
                prizeNum: prizeNumVal,
                prizePersonNum: Number.isFinite(recipientsNum) && recipientsNum > 0 ? recipientsNum : (undefined as any),
                condType: condVal,
                condLabel: String(lp.condLabel || lp.content || ''),
                openingTimestamp: new Date(nowMs).toISOString(),
                closingTimestamp: closeIso,
                drawCountdown: drawCd as number,
                remainingSeconds: drawCd as number,
                meetCondPeopleNum: Number(lp.meetCondPeopleNum ?? lp.meetCondNum ?? 0),
                status: 'ACTIVE',
                externalStatus: 'LIVE_VERIFIED',
                dataSource: `wss://wss.bigolive.tv/live/official/web (URI ${oriUri})`,
                verifiedAt: new Date(nowMs).toISOString(),
                winnerCount: 0,
                createdAt: new Date(nowMs).toISOString(),
                drawAt: closeIso,
                expiresAt: closeIso,
                requiresSecurityPacket: false,
                officialParticipationUrl: `https://www.bigo.tv/${encodeURIComponent(room.broadcasterId || room.roomId)}`,
                userEligibility: 'UNVERIFIED' as any,
                participationStatus: 'NOT_STARTED'
              };
              status.lastVerifiedEvent = box;
              callbacks.onLotteryDetected?.(box);
            }

            // Check if genuine PSC_RoomLotteryPrizeNotify (URI 337135) arrives over the stream
            if (oriUri === '337135' && (payload.payload || eid === 337135)) {
              const pp = eid === 337135 ? payload : payload.payload;
              const actId = String(pp.actId || '');
              const dedupPrizeKey = `lottery_prize_${targetRoomId}_${actId}_${pp.seqId || 0}`;
              if (this.registerUniqueEventKey(dedupPrizeKey)) {
                callbacks.onLotteryPrizeNotify?.({
                  roomId: String(pp.roomId || targetRoomId),
                  actId,
                  isWin: Number(pp.isWin || 0),
                  prize: Number(pp.prize || 1),
                  prizeNum: Number(pp.prizeNum || 0),
                  finishPeopleNum: Number(pp.finishPeopleNum || 0),
                  selfDefinePrize: String(pp.selfDefinePrize || ''),
                  sponsorUid: Number(pp.sponsorUid || room.anchorUid || 0)
                });
              }
            }
          }

          // 5. END_ROOM (0) — strictly only when prefix was explicitly "0" (TEXT_PREFIXED_JSON)
          if (parsed.kind === 'TEXT_PREFIXED_JSON' && eid === 0) {
            status.state = 'DISCONNECTED';
            callbacks.onRoomEnded?.(room.roomId);
          }
        } catch {
          status.malformedFramesCount = (status.malformedFramesCount || 0) + 1;
        }
      });

      ws.on('error', (err) => {
        status.state = 'ERROR';
        callbacks.onStatusChange?.(room.roomId, 'ERROR', err.message);
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          resolve({ connected: false, status, message: err.message });
        }
      });

      ws.on('close', () => {
        if (record.pingTimer) clearInterval(record.pingTimer);
        status.state = 'DISCONNECTED';
        this.activeConnections.delete(room.roomId);
      });
    });
  }

  public static unsubscribeFromRoom(roomId: string) {
    const existing = this.activeConnections.get(roomId);
    if (existing) {
      if (existing.pingTimer) clearInterval(existing.pingTimer);
      try {
        existing.ws.close();
      } catch {}
      this.activeConnections.delete(roomId);
    }
  }

  public static async reconnectRoom(
    room: LiveRoom,
    cookieHeader: string | undefined,
    callbacks: Parameters<typeof BigoWsMonitor.subscribeToRoom>[2]
  ): Promise<{ connected: boolean; status: RoomWsStatus; message: string }> {
    const prevCount = this.activeConnections.get(room.roomId)?.status.reconnectCount || 0;
    this.unsubscribeFromRoom(room.roomId);
    const res = await this.subscribeToRoom(room, cookieHeader, callbacks);
    res.status.reconnectCount = prevCount + 1;
    return res;
  }
}
