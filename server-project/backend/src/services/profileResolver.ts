import vm from 'vm';
import http from 'http';
import https from 'https';
import tls from 'tls';
import crypto from 'crypto';
import { ExternalDataStatus, LiveRoom } from '../types';

async function fetchViaResidentialProxy(
  targetUrl: string,
  opts: { method?: string; headers?: Record<string, string>; body?: string; timeoutMs?: number } = {}
): Promise<{ status: number; text: string } | null> {
  const proxyHost = (process.env.BIGO_PROXY_HOST || '').trim();
  const proxyPort = parseInt(process.env.BIGO_PROXY_PORT || '0', 10);
  const proxyUser = (process.env.BIGO_PROXY_USER || '').trim();
  const proxyPass = (process.env.BIGO_PROXY_PASS || '').trim();
  // Security: never fall back to hardcoded/compromised proxy credentials.
  if (!proxyHost || !proxyPort || !proxyUser || !proxyPass) {
    return null;
  }
  const timeoutMs = opts.timeoutMs || 10000;

  let u: URL;
  try {
    u = new URL(targetUrl);
  } catch {
    return null;
  }
  const targetPort = u.port ? parseInt(u.port, 10) : (u.protocol === 'https:' ? 443 : 80);
  const authHeader = 'Basic ' + Buffer.from(`${proxyUser}:${proxyPass}`).toString('base64');

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: { status: number; text: string } | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    const timer = setTimeout(() => finish(null), timeoutMs);
    const connectReq = http.request({
      host: proxyHost,
      port: proxyPort,
      method: 'CONNECT',
      path: `${u.hostname}:${targetPort}`,
      headers: {
        Host: `${u.hostname}:${targetPort}`,
        'Proxy-Authorization': authHeader,
        'Proxy-Connection': 'Keep-Alive',
      },
    });

    connectReq.on('connect', (res, socket) => {
      if (res.statusCode !== 200) {
        clearTimeout(timer);
        socket.destroy();
        return finish(null);
      }
      const tlsSocket = u.protocol === 'https:'
        ? tls.connect({ socket, servername: u.hostname })
        : socket;

      const reqHeaders: Record<string, string> = {
        Host: u.host,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'application/json, text/plain, */*',
        ...(opts.headers || {}),
      };
      if (opts.body) {
        reqHeaders['Content-Length'] = String(Buffer.byteLength(opts.body));
      }

      const client = u.protocol === 'https:' ? https : http;
      const req = client.request({
        host: u.hostname,
        port: targetPort,
        path: u.pathname + u.search,
        method: opts.method || 'GET',
        headers: reqHeaders,
        createConnection: () => tlsSocket as any,
      }, (resp) => {
        let raw = '';
        resp.on('data', (c) => { raw += c; });
        resp.on('end', () => {
          clearTimeout(timer);
          try { tlsSocket.destroy(); } catch {}
          finish({ status: resp.statusCode || 0, text: raw });
        });
      });

      req.on('error', () => {
        clearTimeout(timer);
        try { tlsSocket.destroy(); } catch {}
        finish(null);
      });
      if (opts.body) req.write(opts.body);
      req.end();
    });

    connectReq.on('error', () => {
      clearTimeout(timer);
      finish(null);
    });
    connectReq.end();
  });
}

export interface VerifiedSessionInfo {
  authenticated: boolean;
  status: ExternalDataStatus;
  yyuid: string | null;
  bigoId: string | null;
  nickname: string | null;
  avatarUrl: string | null;
  level: number;
  diamondBalance: number | null;
  source: string;
  verifiedAt: string;
  latencyMs: number;
  errorReason?: string;
}

export interface StudioProfileInfo {
  success: boolean;
  status: ExternalDataStatus;
  uid: number;
  bean: number;
  nickname: string;
  bigoId: string;
  avatarUrl: string;
  alive: boolean;
  roomStatus: number;
  roomTopic: string;
  roomId: string;
  source: string;
  verifiedAt: string;
  latencyMs: number;
}

export interface InternalStudioInfo {
  success: boolean;
  status: ExternalDataStatus;
  roomId: string;
  sid: number | null;
  uid: number;
  alive: boolean;
  roomStatus: number;
  nickName: string;
  avatar: string;
  roomTopic: string;
  gameTitle: string;
  hlsSrc: string | null;
  clientBigoId: string;
  needLogin: boolean;
  source: string;
  verifiedAt: string;
  latencyMs: number;
}

export class ProfileResolver {
  private static lastDiscoveryTime = 0;
  private static cachedDiscoveredRooms: LiveRoom[] = [];
  private static readonly KNOWN_NICKNAMES: Record<string, string> = {
    'بركان': '756420737',
    'بركان الغضب': '756420737',
    'borkan': '756420737',
    'بوركان': '756420737',
    'crystal': '998342',
    'celine': '830caloun',
    'céline': '830caloun',
    '607058799': '830caloun',
    'crystal agency': '998342',
    'وكالة كريستال': '998342',
    'كريستال': '998342',
  };

  /**
   * Verifies an authenticated BIGO web session against the official UserCenter endpoint.
   * Endpoint: GET https://ta.bigo.tv/official_website/usercenter/getUserInfo
   * Returns code=0 with userInfo + diamond balance when authenticated, or code=700001 when unauthenticated/expired.
   */
  static async verifyAuthenticatedSession(cookieHeader: string): Promise<VerifiedSessionInfo> {
    const start = Date.now();
    const endpoint = 'https://ta.bigo.tv/official_website/usercenter/getUserInfo';
    if (!cookieHeader || !cookieHeader.trim()) {
      return {
        authenticated: false,
        status: 'AUTHORIZATION_REQUIRED',
        yyuid: null,
        bigoId: null,
        nickname: null,
        avatarUrl: null,
        level: 0,
        diamondBalance: null,
        source: endpoint,
        verifiedAt: new Date().toISOString(),
        latencyMs: 0,
        errorReason: 'No session cookies provided'
      };
    }

    try {
      const resp = await fetch(endpoint, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json, text/plain, */*',
          'Cookie': cookieHeader,
          'Referer': 'https://www.bigo.tv/',
          'Origin': 'https://www.bigo.tv'
        },
        signal: AbortSignal.timeout(7000)
      });

      const latencyMs = Date.now() - start;
      if (!resp.ok) {
        return {
          authenticated: false,
          status: 'ERROR',
          yyuid: null,
          bigoId: null,
          nickname: null,
          avatarUrl: null,
          level: 0,
          diamondBalance: null,
          source: endpoint,
          verifiedAt: new Date().toISOString(),
          latencyMs,
          errorReason: `HTTP ${resp.status}`
        };
      }

      const json: any = await resp.json();
      if (json && json.code === 0 && json.data && (json.data.yyuid || json.data.bigo_id)) {
        const d = json.data;
        return {
          authenticated: true,
          status: 'LIVE_VERIFIED',
          yyuid: String(d.yyuid || d.bigo_id),
          bigoId: String(d.clientBigoId || d.bigo_id || d.yyuid),
          nickname: String(d.nick_name || `User ${d.bigo_id}`),
          avatarUrl: String(d.data5 || '/logo.png'),
          level: Number(d.level || 0),
          diamondBalance: typeof d.balance === 'number' ? d.balance : (d.balance !== undefined ? Number(d.balance) : null),
          source: endpoint,
          verifiedAt: new Date().toISOString(),
          latencyMs
        };
      }

      return {
        authenticated: false,
        status: 'AUTHORIZATION_REQUIRED',
        yyuid: null,
        bigoId: null,
        nickname: null,
        avatarUrl: null,
        level: 0,
        diamondBalance: null,
        source: endpoint,
        verifiedAt: new Date().toISOString(),
        latencyMs,
        errorReason: json?.msg || `Upstream code ${json?.code}`
      };
    } catch (err: any) {
      return {
        authenticated: false,
        status: 'ERROR',
        yyuid: null,
        bigoId: null,
        nickname: null,
        avatarUrl: null,
        level: 0,
        diamondBalance: null,
        source: endpoint,
        verifiedAt: new Date().toISOString(),
        latencyMs: Date.now() - start,
        errorReason: err.message
      };
    }
  }

  /**
   * Queries BIGO's official OUserCenter/getUserInfoStudio endpoint for public studio data (UID, Bean count, live status).
   * Endpoint: GET https://ta.bigo.tv/official_website/OUserCenter/getUserInfoStudio?bigoId={bigoId}
   */
  static async fetchLiveUserInfo(bigoId: string): Promise<StudioProfileInfo | null> {
    if (!bigoId) return null;
    let cleanId = String(bigoId).trim().replace(/^@/, '');
    if (!cleanId) return null;

    const lower = cleanId.toLowerCase();
    if (this.KNOWN_NICKNAMES[lower]) {
      cleanId = this.KNOWN_NICKNAMES[lower];
    } else {
      if (!this.cachedDiscoveredRooms || this.cachedDiscoveredRooms.length === 0) {
        try {
          await this.discoverOfficialLiveRooms(undefined, false);
        } catch {}
      }
      if (this.cachedDiscoveredRooms && this.cachedDiscoveredRooms.length > 0) {
        const match = this.cachedDiscoveredRooms.find(r =>
          (r.anchorName && r.anchorName.toLowerCase().includes(lower)) || (r.title && r.title.toLowerCase().includes(lower))
        );
        if (match && match.broadcasterId) {
          cleanId = match.broadcasterId;
        }
      }
    }

    const start = Date.now();
    const candidateIds: string[] = [cleanId];
    if (cleanId.includes(' ')) {
      candidateIds.push(cleanId.replace(/\s+/g, '_'));
      candidateIds.push(cleanId.replace(/\s+/g, ''));
      candidateIds.push(cleanId.replace(/\s+/g, '-'));
    }
    if (cleanId.includes('_')) {
      candidateIds.push(cleanId.replace(/_/g, ' '));
      candidateIds.push(cleanId.replace(/_/g, ''));
    }

    for (const cand of candidateIds) {
      const apiEndpoint = `https://ta.bigo.tv/official_website/OUserCenter/getUserInfoStudio?bigoId=${encodeURIComponent(cand)}`;
      try {
        let json: any = null;
        try {
          const resp = await fetch(apiEndpoint, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
              'Accept': 'application/json, text/plain, */*',
              'Referer': 'https://www.bigo.tv/',
              'Origin': 'https://www.bigo.tv'
            },
            signal: AbortSignal.timeout(4500)
          });
          if (resp.ok) {
            json = await resp.json();
          }
        } catch {}

        if (!json) {
          const proxied = await fetchViaResidentialProxy(apiEndpoint, {
            headers: {
              'Referer': 'https://www.bigo.tv/',
              'Origin': 'https://www.bigo.tv'
            },
            timeoutMs: 9000
          });
          if (proxied && proxied.status >= 200 && proxied.status < 300) {
            try { json = JSON.parse(proxied.text); } catch {}
          }
        }

        if (json && json.code === 0 && json.data) {
            const d = json.data;
            if (d.nickname && (d.bigoId || d.uid)) {
              this.KNOWN_NICKNAMES[String(d.nickname).trim().toLowerCase()] = String(d.bigoId || d.uid);
            }
            const roomMatch = String(d.aliOSUrl || '').match(/roomid=([0-9]+)/i);
            const extractedRoomId = roomMatch && roomMatch[1] !== '0' ? roomMatch[1] : '0';
            return {
              success: true,
              status: 'LIVE_VERIFIED',
              uid: Number(d.uid) || 0,
              bean: Number(d.bean) || 0,
              nickname: d.nickname || `User ${cand}`,
              bigoId: String(d.bigoId || cand),
              avatarUrl: d.ogImage || '/logo.png',
              alive: Number(d.alive) === 1,
              roomStatus: Number(d.roomStatus) || 0,
              roomTopic: d.roomTopic || '',
              roomId: extractedRoomId,
              source: 'https://ta.bigo.tv/official_website/OUserCenter/getUserInfoStudio',
              verifiedAt: new Date().toISOString(),
              latencyMs: Date.now() - start
            };
        }
      } catch (err: any) {
        // Continue to next candidate
      }
    }

    // Only attempt SSR extraction on https://www.bigo.tv/{cleanId} if cleanId is not a pure viewer numeric UID
    if (/^\d{8,12}$/.test(cleanId)) {
      return null;
    }

    try {
      const res = await fetch(`https://www.bigo.tv/${encodeURIComponent(cleanId)}`, {
        headers: {
          'User-Agent': 'Mozilla/5.0',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        },
        signal: AbortSignal.timeout(1500)
      });
      if (!res.ok) return null;
      const html = await res.text();
      const match = html.match(/<script>(window\.__BIGOLIVE__=.*?)<\/script>/s);
      if (match) {
        const sandbox = { window: {} as any };
        vm.createContext(sandbox);
        vm.runInContext(match[1], sandbox);
        const dataList = sandbox.window.__BIGOLIVE__?.data;
        if (Array.isArray(dataList)) {
          for (const item of dataList) {
            const studioRes = item?.asyncData?.getUserInfoStudioRES;
            if (studioRes && studioRes.data) {
              const d = studioRes.data;
              const roomMatch = String(d.aliOSUrl || '').match(/roomid=([0-9]+)/i);
              const extractedRoomId = roomMatch && roomMatch[1] !== '0' ? roomMatch[1] : '0';
              return {
                success: true,
                status: 'LIVE_VERIFIED',
                uid: Number(d.uid) || 0,
                bean: Number(d.bean) || 0,
                nickname: d.nickname || `User ${cleanId}`,
                bigoId: String(d.bigoId || cleanId),
                avatarUrl: d.ogImage || '/logo.png',
                alive: Number(d.alive) === 1,
                roomStatus: Number(d.roomStatus) || 0,
                roomTopic: d.roomTopic || '',
                roomId: extractedRoomId,
                source: `https://www.bigo.tv/${cleanId} (getUserInfoStudioRES)`,
                verifiedAt: new Date().toISOString(),
                latencyMs: Date.now() - start
              };
            }
          }
        }
      }
    } catch (err: any) {
      console.warn(`[ProfileResolver] SSR fallback failed for ${cleanId}: ${err.message}`);
    }
    return null;
  }

  /**
   * Resolves live BIGO profile (used by PhoneAuthWorker and account verification)
   */
  static async fetchBigoProfile(identifier: string): Promise<{
    success: boolean;
    nickName: string | null;
    bigoId: string;
    avatar: string | null;
    source: string;
    verifiedAt: string;
  } | null> {
    const info = await this.fetchLiveUserInfo(identifier);
    if (info && info.success) {
      return {
        success: true,
        nickName: info.nickname,
        bigoId: info.bigoId,
        avatar: info.avatarUrl,
        source: info.source,
        verifiedAt: info.verifiedAt
      };
    }
    return null;
  }

  /**
   * Queries BIGO's official studio/getInternalStudioInfo endpoint for a specific room/broadcaster ID.
   * Endpoint: POST https://ta.bigo.tv/official_website/studio/getInternalStudioInfo
   */
  static async fetchInternalStudioInfo(siteId: string, cookieHeader?: string): Promise<InternalStudioInfo | null> {
    if (!siteId) return null;
    const cleanId = String(siteId).trim().replace(/^@/, '');
    const start = Date.now();
    const endpoint = 'https://ta.bigo.tv/official_website/studio/getInternalStudioInfo';

    try {
      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Accept': 'application/json, text/plain, */*',
        'Referer': `https://www.bigo.tv/${encodeURIComponent(cleanId)}`,
        'Origin': 'https://www.bigo.tv'
      };
      if (cookieHeader) {
        headers['Cookie'] = cookieHeader;
      }

      const bodyStr = `siteId=${encodeURIComponent(cleanId)}&verify=`;
      let json: any = null;
      try {
        const resp = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: bodyStr,
          signal: AbortSignal.timeout(5000)
        });
        if (resp.ok) {
          json = await resp.json();
        }
      } catch {}

      if (!json) {
        const proxied = await fetchViaResidentialProxy(endpoint, {
          method: 'POST',
          headers,
          body: bodyStr,
          timeoutMs: 9000
        });
        if (proxied && proxied.status >= 200 && proxied.status < 300) {
          try { json = JSON.parse(proxied.text); } catch {}
        }
      }

      if (json && json.code === 0 && json.data) {
        const d = json.data;
        return {
          success: true,
          status: 'LIVE_VERIFIED',
          roomId: String(d.roomId || '0'),
          sid: d.sid || null,
          uid: Number(d.uid || 0),
          alive: Number(d.alive) === 1,
          roomStatus: Number(d.roomStatus || 0),
          nickName: d.nick_name || '',
          avatar: d.avatar || d.snapshot || '',
          roomTopic: d.roomTopic || '',
          gameTitle: d.gameTitle || '',
          hlsSrc: d.hls_src || null,
          clientBigoId: String(d.clientBigoId || cleanId),
          needLogin: Boolean(d.needLogin),
          source: endpoint,
          verifiedAt: new Date().toISOString(),
          latencyMs: Date.now() - start
        };
      }
    } catch (err: any) {
      console.warn(`[ProfileResolver] getInternalStudioInfo failed for ${cleanId}: ${err.message}`);
    }
    return null;
  }

  /**
   * Discovers real, currently broadcasting LIVE rooms from BIGO's official directory service.
   * Endpoints:
   * - https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11 (Gaming LIVE)
   * - https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5 (Showbiz LIVE)
   */
  static async discoverOfficialLiveRooms(query?: string, forceRefresh = false): Promise<{
    status: ExternalDataStatus;
    source: string;
    verifiedAt: string;
    rooms: LiveRoom[];
    latencyMs: number;
  }> {
    const start = Date.now();
    const now = Date.now();
    const verifiedAt = new Date().toISOString();
    const sourceUrl = 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11';

    // Rate limit upstream directory fetches (15s cache window unless forceRefresh or custom query)
    if (!forceRefresh && !query && this.cachedDiscoveredRooms.length > 0 && (now - this.lastDiscoveryTime) < 15000) {
      return {
        status: 'LIVE_VERIFIED',
        source: sourceUrl,
        verifiedAt,
        rooms: this.cachedDiscoveredRooms,
        latencyMs: 1
      };
    }

    const discoveredMap = new Map<string, LiveRoom>();

    try {
      // Fetch Gaming (11), Showbiz (5), PK/Multi (72), and pagination directories in parallel
      const [res11, res11_p2, res5, res5_p2, res72, res11_p3, res11_p4, res5_p3, res72_p2] = await Promise.allSettled([
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11?page=2', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5?page=2', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/72', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11?page=3', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11?page=4', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5?page=3', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        }),
        fetch('https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/72?page=2', {
          headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://www.bigo.tv/', 'Origin': 'https://www.bigo.tv' },
          signal: AbortSignal.timeout(7000)
        })
      ]);

      const processList = async (settled: PromiseSettledResult<Response>, endpointName: string) => {
        if (settled.status !== 'fulfilled' || !settled.value.ok) return;
        const rawText = await settled.value.text();
        const safeText = rawText.replace(/"room_id":\s*([0-9]{10,})/g, '"room_id":"$1"');
        let json: any = null;
        try { json = JSON.parse(safeText); } catch (_) { json = JSON.parse(rawText); }
        const items: any[] = json?.data?.data;
        if (!Array.isArray(items)) return;

        for (const item of items) {
          const bigoId = String(item.bigo_id || '').trim();
          const roomId = String(item.room_id || '').trim();
          if (!bigoId || !roomId || roomId === '0') continue;

          // Strict numeric Anchor UID resolution
          let resolvedAnchorUid = '';
          if (typeof item.owner === 'number' && Number.isInteger(item.owner) && item.owner > 0) {
            resolvedAnchorUid = String(item.owner);
          } else if (typeof item.owner === 'string' && /^\d+$/.test(item.owner.trim()) && parseInt(item.owner.trim(), 10) > 0) {
            resolvedAnchorUid = item.owner.trim();
          } else if (/^\d+$/.test(bigoId) && parseInt(bigoId, 10) > 0) {
            resolvedAnchorUid = bigoId;
          }

          const roomObj: LiveRoom = {
            id: `room_${bigoId}`,
            roomId,
            broadcasterId: bigoId,
            anchorUid: resolvedAnchorUid,
            anchorName: String(item.nick_name || `Broadcaster ${bigoId}`),
            anchorAvatar: String(item.data1 || item.data5 || item.cover_m || '/logo.png'),
            title: String(item.room_topic || item.nick_name || `LIVE Room ${bigoId}`),
            topic: String(item.room_topic || 'LIVE Stream'),
            connectionStatus: 'LIVE_VERIFIED',
            externalStatus: 'LIVE_VERIFIED',
            wsConnectionState: 'DISCONNECTED',
            viewerCount: Number(item.user_count || 0),
            isLive: true,
            eventSource: endpointName,
            lastVerifiedAt: verifiedAt,
            lastEventAt: item.time_stamp ? new Date(Number(item.time_stamp) * 1000).toISOString() : verifiedAt,
            activeTreasureBoxesCount: 0,
            roomUrl: `https://www.bigo.tv/${encodeURIComponent(bigoId)}`,
            isAutoDiscovered: true
          };

          if (!discoveredMap.has(bigoId)) {
            discoveredMap.set(bigoId, roomObj);
          }
        }
      };

      await processList(res11, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11');
      await processList(res11_p2, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11?page=2');
      await processList(res5, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5');
      await processList(res5_p2, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5?page=2');
      await processList(res72, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/72');
      await processList(res11_p3, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11?page=3');
      await processList(res11_p4, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/11?page=4');
      await processList(res5_p3, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/5?page=3');
      await processList(res72_p2, 'https://ta.bigo.tv/official_website/OInterfaceWeb/vedioList/72?page=2');

      const allRooms = Array.from(discoveredMap.values()).sort((a, b) => (b.viewerCount || 0) - (a.viewerCount || 0));
      if (allRooms.length > 0) {
        this.cachedDiscoveredRooms = allRooms.slice(0, 500);
        this.lastDiscoveryTime = Date.now();
      }

      if (query && query.trim()) {
        const q = query.trim().toLowerCase();
        const filtered = allRooms.filter(r =>
          r.broadcasterId.toLowerCase().includes(q) ||
          r.roomId.toLowerCase().includes(q) ||
          r.anchorName.toLowerCase().includes(q) ||
          r.title.toLowerCase().includes(q)
        );

        // If query looks like a specific BIGO ID not in top list, check it directly upstream
        if (filtered.length === 0 && /^[a-zA-Z0-9_.-]{3,25}$/.test(query.trim())) {
          const studioInfo = await this.fetchLiveUserInfo(query.trim());
          if (studioInfo && studioInfo.success && studioInfo.uid > 0) {
            const directRoom: LiveRoom = {
              id: `room_${studioInfo.bigoId}`,
              roomId: studioInfo.roomId !== '0' ? studioInfo.roomId : String(studioInfo.uid),
              broadcasterId: studioInfo.bigoId,
              anchorUid: String(studioInfo.uid),
              anchorName: studioInfo.nickname,
              anchorAvatar: studioInfo.avatarUrl,
              title: studioInfo.roomTopic || `${studioInfo.nickname} Studio`,
              topic: studioInfo.roomTopic || (studioInfo.alive ? 'LIVE Broadcast' : 'Offline Studio'),
              connectionStatus: studioInfo.alive ? 'LIVE_VERIFIED' : 'DISCONNECTED',
              externalStatus: 'LIVE_VERIFIED',
              wsConnectionState: 'DISCONNECTED',
              viewerCount: 0,
              isLive: studioInfo.alive,
              eventSource: studioInfo.source,
              lastVerifiedAt: studioInfo.verifiedAt,
              lastEventAt: studioInfo.verifiedAt,
              activeTreasureBoxesCount: 0,
              roomUrl: `https://www.bigo.tv/${encodeURIComponent(studioInfo.bigoId)}`,
              isAutoDiscovered: false
            };
            filtered.push(directRoom);
          }
        }

        return {
          status: filtered.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE',
          source: sourceUrl,
          verifiedAt,
          rooms: filtered,
          latencyMs: Date.now() - start
        };
      }

      return {
        status: allRooms.length > 0 ? 'LIVE_VERIFIED' : 'DATA_UNAVAILABLE',
        source: sourceUrl,
        verifiedAt,
        rooms: allRooms.slice(0, 150),
        latencyMs: Date.now() - start
      };
    } catch (err: any) {
      console.warn(`[ProfileResolver] discoverOfficialLiveRooms failed: ${err.message}`);
      return {
        status: 'ERROR',
        source: sourceUrl,
        verifiedAt,
        rooms: [],
        latencyMs: Date.now() - start
      };
    }
  }

  /**
   * Obtains an official WebSocket link token from BIGO's production gateway.
   * Endpoint: POST https://ta.bigo.tv/official_website/studio/getWebSocketLink
   */
  static async fetchWebSocketLink(cookieHeader?: string): Promise<{
    success: boolean;
    userId: string;
    uidToken: string;
    userName: string;
    deviceId: string;
    isRealUser: boolean;
    source: string;
    verifiedAt: string;
  } | null> {
    const endpoint = 'https://ta.bigo.tv/official_website/studio/getWebSocketLink';
    try {
      const headers: Record<string, string> = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Referer': 'https://www.bigo.tv/',
        'Origin': 'https://www.bigo.tv'
      };
      if (cookieHeader) {
        headers['Cookie'] = cookieHeader;
      }

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: AbortSignal.timeout(7000)
      });
      if (!resp.ok) return null;
      const json: any = await resp.json();
      if (json && json.code === 0 && json.data) {
        const d = json.data;
        const target = d.realUser && d.realUser.uidToken ? d.realUser : d;
        return {
          success: true,
          userId: String(target.userId || ''),
          uidToken: String(target.uidToken || ''),
          userName: String(target.userName || '0'),
          deviceId: String(target.deviceId || ''),
          isRealUser: Boolean(d.realUser && d.realUser.uidToken),
          source: endpoint,
          verifiedAt: new Date().toISOString()
        };
      }
    } catch (err: any) {
      console.warn(`[ProfileResolver] fetchWebSocketLink failed: ${err.message}`);
    }
    return null;
  }
}
