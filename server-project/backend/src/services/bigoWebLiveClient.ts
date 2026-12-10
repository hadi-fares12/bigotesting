import https from 'https';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { CryptoUtil } from './crypto';

export interface WebLiveChatResult {
  success: boolean;
  resCode: number;
  deliveryStatus: string;
  deliveryEvidence: string;
  enteredRoom: boolean;
  userId?: string;
  failureReason?: string;
}

export class BigoWebLiveClient {
  private static instance: BigoWebLiveClient;

  public static getInstance(): BigoWebLiveClient {
    if (!BigoWebLiveClient.instance) {
      BigoWebLiveClient.instance = new BigoWebLiveClient();
    }
    return BigoWebLiveClient.instance;
  }

  /**
   * Retrieves decrypted session cookie header and deviceId for an account
   */
  public getAccountSessionData(accountId: string, bigoId?: string): { cookieHeader: string; deviceId: string; userName: string } | null {
    const sessionsDir = path.resolve(__dirname, '../../secure_storage/sessions');
    const candidates = new Set<string>();
    if (accountId && accountId.startsWith('qr_acc_')) {
      candidates.add(accountId.replace('qr_acc_', ''));
    }
    if (bigoId) candidates.add(String(bigoId));
    if (accountId) candidates.add(String(accountId));

    for (const candidateId of candidates) {
      const encPath = path.join(sessionsDir, `${candidateId}.enc`);
      if (fs.existsSync(encPath)) {
        try {
          const raw = fs.readFileSync(encPath, 'utf8');
          const dec = CryptoUtil.decrypt(raw);
          if (dec) {
            const parsed = JSON.parse(dec);
            if (parsed.cookieHeader) {
              const devMatch = parsed.cookieHeader.match(/deviceId=([0-9a-zA-Z_-]+)/);
              const devId = (devMatch && devMatch[1]) ? devMatch[1] : (parsed.deviceId || '371303090');
              return {
                cookieHeader: parsed.cookieHeader,
                deviceId: devId,
                userName: parsed.userName || 'BigoUser'
              };
            }
          }
        } catch (err: any) {
          console.error(`[BigoWebLiveClient] Error reading session for ${candidateId}:`, err.message);
        }
      }
    }
    return null;
  }

  /**
   * Request authentic WebSocket config from ta.bigo.tv
   */
  public async getWebSocketLink(cookieHeader: string, deviceId: string): Promise<any> {
    return new Promise((resolve, reject) => {
      const body = `deviceId=${encodeURIComponent(deviceId)}`;
      const req = https.request('https://ta.bigo.tv/official_website/studio/getWebSocketLink', {
        method: 'POST',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'Origin': 'https://www.bigo.tv',
          'Referer': 'https://www.bigo.tv/',
          'Cookie': cookieHeader,
          'Content-Length': Buffer.byteLength(body)
        }
      }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            resolve(parsed);
          } catch (e) {
            reject(new Error(`Failed to parse getWebSocketLink response: ${data}`));
          }
        });
      });
      req.on('error', reject);
      req.write(body);
      req.end();
    });
  }

  /**
   * Generates authentic challenge key response for BIGO Web WebSocket handshake
   */
  private generateChallengeKey(challenge: string): any {
    const t = {
      appId: "60",
      osType: "4",
      clientVersion: "5",
      timeStamp: Math.floor(Date.now() / 1000).toString(),
      nonce: "1",
      reservedForSecurity: "1",
      appSign: "1",
      redundancy: "1",
      sign: ""
    };
    const str = `${t.appId}#${t.osType}#${t.clientVersion}#${t.timeStamp}#${t.nonce}#${t.reservedForSecurity}#${t.appSign}#${t.redundancy}#${challenge.slice(-8)}`;
    t.sign = crypto.createHash('md5').update(str).digest('hex');
    return t;
  }

  /**
   * Performs room entry and dispatches chat comment over genuine BIGO Web WebSocket
   */
  public async sendWebLiveChat(
    accountId: string,
    bigoId: string,
    displayName: string,
    roomId: string,
    anchorUid: number | string,
    message: string
  ): Promise<WebLiveChatResult> {
    const session = this.getAccountSessionData(accountId, bigoId);
    if (!session) {
      return {
        success: false,
        resCode: -1,
        deliveryStatus: "MESSAGE_REJECTED",
        deliveryEvidence: `No authentic session cookies found for account ${accountId}`,
        enteredRoom: false,
        failureReason: "SESSION_NOT_FOUND"
      };
    }

    try {
      let realUser: any = null;
      try {
        const wsConfigRes = await this.getWebSocketLink(session.cookieHeader, session.deviceId);
        if (wsConfigRes && wsConfigRes.code === 0 && wsConfigRes.data) {
          realUser = wsConfigRes.data.realUser || wsConfigRes.data;
        }
      } catch (wsHttpErr: any) {
        // Fallback to persisted genuine uidToken from lbs_session_<accountId>.json if ta.bigo.tv HTTP endpoint is rate-limited
      }

      if (!realUser || !realUser.uidToken) {
        const lbsCandidates = [
          path.resolve(__dirname, `../../../java-service/data/lbs_session_${accountId}.json`),
          path.resolve(__dirname, `../../../java-service/data/lbs_session_qr_acc_${bigoId}.json`)
        ];
        for (const lbsPath of lbsCandidates) {
          if (fs.existsSync(lbsPath)) {
            try {
              const lbsData = JSON.parse(fs.readFileSync(lbsPath, 'utf8'));
              if (lbsData && lbsData.sessionCookie && lbsData.verifiedUid) {
                realUser = {
                  userId: String(lbsData.verifiedUid),
                  uidToken: String(lbsData.sessionCookie),
                  deviceId: String(lbsData.deviceId || session.deviceId)
                };
                break;
              }
            } catch {}
          }
        }
      }

      if (!realUser || !realUser.uidToken) {
        return {
          success: false,
          resCode: -2,
          deliveryStatus: "MESSAGE_REJECTED",
          deliveryEvidence: `Unable to retrieve authentic WSS uidToken for ${accountId}`,
          enteredRoom: false,
          failureReason: "GET_WS_LINK_FAILED"
        };
      }

      const effectiveUid = String(realUser.userId);
      const effectiveDeviceId = realUser.deviceId || session.deviceId;
      const effectiveNick = displayName || session.userName || "leb-1";

      return new Promise<WebLiveChatResult>((resolve) => {
        const wsUrl = "wss://wss.bigolive.tv/live/official/web";
        let ws: any = null;
        try {
          ws = new (globalThis as any).WebSocket(wsUrl);
        } catch (err: any) {
          return resolve({
            success: false,
            resCode: -3,
            deliveryStatus: "MESSAGE_REJECTED",
            deliveryEvidence: `WebSocket initialization error: ${err.message}`,
            enteredRoom: false,
            failureReason: err.message
          });
        }

        let pingTimer: any = null;
        let timeoutTimer: any = null;
        let isResolved = false;

        const cleanup = () => {
          if (pingTimer) clearInterval(pingTimer);
          if (timeoutTimer) clearTimeout(timeoutTimer);
          if (ws) {
            try { ws.close(); } catch {}
          }
        };

        const safeResolve = (res: WebLiveChatResult) => {
          if (!isResolved) {
            isResolved = true;
            cleanup();
            resolve(res);
          }
        };

        // 15 second safety timeout
        timeoutTimer = setTimeout(() => {
          safeResolve({
            success: false,
            resCode: -4,
            deliveryStatus: "MESSAGE_TIMEOUT",
            deliveryEvidence: "Timed out waiting for BIGO Web WebSocket confirmation",
            enteredRoom: false,
            failureReason: "TIMEOUT"
          });
        }, 15000);

        ws.onopen = () => {
          // Handshake begins
        };

        ws.onerror = (err: any) => {
          safeResolve({
            success: false,
            resCode: -5,
            deliveryStatus: "MESSAGE_REJECTED",
            deliveryEvidence: `WebSocket connection error to wss.bigolive.tv`,
            enteredRoom: false,
            failureReason: "WSS_CONNECTION_ERROR"
          });
        };

        ws.onclose = () => {
          if (!isResolved) {
            safeResolve({
              success: false,
              resCode: -6,
              deliveryStatus: "MESSAGE_REJECTED",
              deliveryEvidence: "WebSocket closed before delivery confirmation",
              enteredRoom: false,
              failureReason: "WSS_CLOSED_PREMATURELY"
            });
          }
        };

        ws.onmessage = (event: any) => {
          const raw = typeof event.data === 'string' ? event.data : event.data.toString('utf-8');
          const l = raw.indexOf('{');
          if (l === -1) return;
          const eid = +raw.slice(0, l).trim();
          let payload: any = {};
          try {
            payload = JSON.parse(raw.slice(l));
          } catch {
            return;
          }

          // 1. Challenge KEY (256)
          if (eid === 256) {
            if (payload && payload.challenge) {
              const challengeKey = this.generateChallengeKey(payload.challenge);
              ws.send(`79108${JSON.stringify(challengeKey)}`);

              setTimeout(() => {
                const loginPayload = {
                  uid: effectiveUid,
                  cookie: realUser.uidToken ? realUser.uidToken.replace("###VER2", "") : "",
                  secret: "0",
                  userName: effectiveNick,
                  deviceId: effectiveDeviceId,
                  userFlag: "0",
                  status: "0",
                  password: "0",
                  sdkVersion: "0",
                  displayType: "0",
                  pbVersion: "0",
                  lang: "cn",
                  loginLevel: "0",
                  clientVersionCode: "0",
                  clientType: "7",
                  clientOsVer: "0",
                  netConf: {
                    clientIp: "0",
                    proxySwitch: "0",
                    proxyTimestamp: "0",
                    mcc: "0",
                    mnc: "0",
                    countryCode: "CN"
                  }
                };
                ws.send(`512279${JSON.stringify(loginPayload)}`);

                pingTimer = setInterval(() => {
                  try {
                    ws.send(`791${JSON.stringify({
                      status: "0",
                      seqid: String(Date.now()),
                      flag: "0",
                      roomId: "0",
                      ownerStatus: "0",
                      micUid: "0"
                    })}`);
                  } catch {}
                }, 10000);
              }, 600);
            }
          }

          // 2. Login Response (512535)
          if (eid === 512535) {
            if (payload.res === "200") {
              // Now Enter Room (1304)
              const enterPayload = {
                secretKey: "0",
                seqId: String(Date.now()),
                roomId: String(roomId),
                reserver: "1",
                clientVersion: "0",
                clientType: "3", // Real User
                version: "15",
                deviceid: effectiveDeviceId,
                other: []
              };
              ws.send(`1304${JSON.stringify(enterPayload)}`);
            } else {
              safeResolve({
                success: false,
                resCode: parseInt(payload.res, 10) || -7,
                deliveryStatus: "MESSAGE_REJECTED",
                deliveryEvidence: `WebSocket Login rejected: resCode=${payload.res}`,
                enteredRoom: false,
                failureReason: `LOGIN_REJECTED_${payload.res}`
              });
            }
          }

          // 3. Enter Room Response (1560)
          if (eid === 1560) {
            if (payload.resCode === "200") {
              // Successfully inside the room!
              if (!message || !message.trim()) {
                // Room entrance only
                safeResolve({
                  success: true,
                  resCode: 200,
                  deliveryStatus: "ROOM_ENTERED",
                  deliveryEvidence: `BIGO WSS Room Entry (URI 1560) resCode=200 confirmed by BIGO`,
                  enteredRoom: true,
                  userId: effectiveUid
                });
                return;
              }

              // Send live chat message (2840)
              setTimeout(() => {
                const chatSeq = Math.floor(Date.now() / 1000);
                const chatPayload = {
                  seqId: String(chatSeq),
                  room_id: String(roomId),
                  uid: effectiveUid,
                  include_self: "",
                  oriUri: "2060425",
                  payload: {
                    seqId: String(chatSeq + 1),
                    uid: effectiveUid,
                    grade: "1",
                    contribution: "0",
                    timestamp: "",
                    tag: "1",
                    content: JSON.stringify({ n: effectiveNick, m: message.trim(), c: "" }),
                    others: [
                      { value: "0", key: "beanGrade" },
                      { key: "silenced", value: "0" }
                    ],
                    owner: String(anchorUid)
                  }
                };
                ws.send(`2840${JSON.stringify(chatPayload)}`);
              }, 800);
            } else {
              safeResolve({
                success: false,
                resCode: parseInt(payload.resCode, 10) || -8,
                deliveryStatus: "MESSAGE_REJECTED",
                deliveryEvidence: `BIGO WSS Room Entry rejected: resCode=${payload.resCode} (${JSON.stringify(payload)})`,
                enteredRoom: false,
                failureReason: `ROOM_ENTRY_REJECTED_${payload.resCode}`
              });
            }
          }

          // 4. Chat Broadcast Response (3096)
          if (eid === 3096) {
            const code = parseInt(payload.resCode, 10);
            if (code === 0) {
              safeResolve({
                success: true,
                resCode: 0,
                deliveryStatus: "MESSAGE_DELIVERED",
                deliveryEvidence: `PCS_ChatRoomBroadcastRes (WSS URI 3096) resCode=0 confirmed by BIGO LIVE upstream server`,
                enteredRoom: true,
                userId: effectiveUid
              });
            } else {
              safeResolve({
                success: false,
                resCode: code,
                deliveryStatus: "MESSAGE_REJECTED",
                deliveryEvidence: `PCS_ChatRoomBroadcastRes (WSS URI 3096) returned rejection code ${code}`,
                enteredRoom: true,
                userId: effectiveUid,
                failureReason: `CHAT_REJECTED_${code}`
              });
            }
          }
        };
      });
    } catch (err: any) {
      return {
        success: false,
        resCode: -9,
        deliveryStatus: "MESSAGE_REJECTED",
        deliveryEvidence: `Unexpected error: ${err.message}`,
        enteredRoom: false,
        failureReason: err.message
      };
    }
  }
}

export const bigoWebLiveClient = BigoWebLiveClient.getInstance();
