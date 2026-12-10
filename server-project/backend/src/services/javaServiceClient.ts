import http from 'http';

export interface JavaHealthStatus {
  status: 'UP' | 'DOWN';
  service?: string;
  version?: string;
  uptimeMs?: number;
  jvmVersion?: string;
  coordinator?: {
    registeredAccounts: number;
    availablePermits: number;
    auditLogCount: number;
  };
  error?: string;
}

export class JavaServiceClient {
  private static instance: JavaServiceClient;
  private readonly baseUrl: string;
  private readonly internalSecret: string;
  private readonly httpAgent: http.Agent;

  private constructor() {
    this.baseUrl = process.env.JAVA_SERVICE_URL || 'http://127.0.0.1:8082';
    const javaSecret = process.env.JAVA_INTERNAL_SECRET;
    if (!javaSecret) throw new Error('JAVA_INTERNAL_SECRET environment variable is required');
    this.internalSecret = javaSecret;
    this.httpAgent = new http.Agent({
      keepAlive: true,
      maxSockets: 32,
      maxFreeSockets: 16,
      keepAliveMsecs: 30000,
      timeout: 30000
    });
  }

  public static getInstance(): JavaServiceClient {
    if (!JavaServiceClient.instance) {
      JavaServiceClient.instance = new JavaServiceClient();
    }
    return JavaServiceClient.instance;
  }

  private async request<T>(path: string, options: { method?: string; body?: any; timeoutMs?: number } = {}): Promise<T> {
    const method = options.method || 'GET';
    const timeoutMs = options.timeoutMs || 25000;
    const postData = options.body ? JSON.stringify(options.body) : null;

    return new Promise((resolve, reject) => {
      const u = new URL(path, this.baseUrl);
      // P1-007 FIX: Use the keepAlive agent defined in the constructor.
      // `agent: false` previously overrode it, creating a new TCP connection for every request.
      const req = http.request({
        hostname: u.hostname,
        port: u.port || 8082,
        path: u.pathname + u.search,
        method,
        agent: this.httpAgent,
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Secret': this.internalSecret,
          ...(postData ? { 'Content-Length': Buffer.byteLength(postData) } : {})
        }
      }, res => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', chunk => raw += chunk);
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
            try {
              resolve(JSON.parse(raw) as T);
            } catch (e: any) {
              resolve(raw as any);
            }
          } else {
            let parsed: any = null;
            try { parsed = JSON.parse(raw); } catch (_) {}
            const msg = parsed?.message || `Java microservice error [${res.statusCode}] on ${path}: ${raw}`;
            const err: any = new Error(msg);
            err.statusCode = res.statusCode;
            err.error = parsed?.error || 'JAVA_SERVICE_ERROR';
            err.responseBody = raw;
            err.data = parsed;
            reject(err);
          }
        });
      });

      req.on('error', reject);
      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Timeout after ${timeoutMs}ms calling Java microservice on ${path}`));
      });

      if (postData) {
        req.write(postData);
      }
      req.end();
    });
  }

  public async checkHealth(): Promise<JavaHealthStatus> {
    try {
      return await this.request<JavaHealthStatus>('/internal/health', { timeoutMs: 8000 });
    } catch (err: any) {
      return {
        status: 'DOWN',
        error: err.message,
      };
    }
  }

  public async getLotteryCapabilities(): Promise<any> {
    return this.request('/internal/lottery/capabilities');
  }

  public async getLotteryDirectory(queryParams?: string): Promise<any> {
    const path = '/internal/lottery/directory' + (queryParams ? (queryParams.startsWith('?') ? queryParams : '?' + queryParams) : '');
    return this.request(path);
  }

  public async probeAnchors(params: {
    candidateRooms: any[];
    totalScope?: number;
    totalDiscoveredRooms?: number;
    monitoringScopeRooms?: number;
    roomsActuallyMonitored?: number;
    roomsUnavailableOrFailed?: number;
    source?: string;
  }): Promise<any> {
    return this.request('/internal/lottery/probe-anchors', { method: 'POST', body: params });
  }

  public async decodeLottery(payload: { payloadBase64?: string; payloadHex?: string; model?: string; jsonActList?: any[] }): Promise<any> {
    return this.request('/internal/lottery/decode', { method: 'POST', body: payload });
  }

  public async evaluateEligibility(params: { eventId: string; accounts: any[] }): Promise<any> {
    return this.request('/internal/lottery/eligibility/evaluate', { method: 'POST', body: params });
  }

  public async participateLottery(params: { accountId: string; actId: string; roomId: string; anchorUid: number; content?: string }): Promise<any> {
    return this.request('/internal/lottery/participate', { method: 'POST', body: params });
  }

  public async getAccounts(): Promise<any> {
    return this.request('/internal/accounts?limit=10000');
  }

  public async registerAccount(account: any): Promise<any> {
    return this.request('/internal/accounts', { method: 'POST', body: account });
  }

  public async syncAccounts(accounts: any[]): Promise<any> {
    return this.request('/internal/accounts/sync', { method: 'POST', body: { accounts } });
  }

  public async deleteAccount(accountId: string): Promise<any> {
    return this.request(`/internal/accounts?id=${encodeURIComponent(accountId)}`, { method: 'DELETE' });
  }

  public async googleLogin(params: {
    idToken: string;
    email?: string;
    name?: string;
    deviceId?: string;
  }): Promise<any> {
    return this.request('/internal/accounts/google-login', { method: 'POST', body: params, timeoutMs: 20000 });
  }

  public async mobileLogin(params: {
    countryCode: string;
    phoneNumber: string;
    password?: string;
    verificationCode?: string;
    expectedBigoId?: string;
    /**
     * Release 5: true ONLY for an owner-initiated, individual login from the operator UI. Java then bypasses the
     * credential-rejection latch and, on a real BIGO LBS success, clears it. Automated callers must omit it.
     */
    interactive?: boolean;
  }): Promise<any> {
    return this.request('/internal/accounts/mobile-login', { method: 'POST', body: params, timeoutMs: 15000 });
  }

  public async verifyMobileAuth(params: { accountId: string; verificationCode: string }): Promise<any> {
    return this.request('/internal/accounts/verify', { method: 'POST', body: params, timeoutMs: 15000 });
  }

  public async reconnectMobileAuth(params: { accountId: string }): Promise<any> {
    return this.request('/internal/accounts/reconnect', { method: 'POST', body: params, timeoutMs: 15000 });
  }

  public async reloginAccount(params: { accountId: string; phoneNumber?: string; password?: string }): Promise<any> {
    return this.request('/internal/accounts/relogin', { method: 'POST', body: params, timeoutMs: 150000 });
  }

  public async queryAccountWallet(params: { accountId: string }): Promise<any> {
    return this.request('/internal/accounts/wallet', { method: 'POST', body: params, timeoutMs: 15000 });
  }

  public async disconnectAccount(params: { accountId: string }): Promise<any> {
    return this.request('/internal/accounts/disconnect', { method: 'POST', body: params });
  }

  /** Release 5: read-only credential-rejection latch (all accounts, or one). No secrets. */
  public async getCredentialLatch(accountId?: string): Promise<any> {
    const q = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
    return this.request('/internal/accounts/credential-latch' + q);
  }

  public async getAuthDiagnostics(): Promise<any> {
    return this.request('/internal/accounts/diagnostics');
  }

  public async getAuthSessions(): Promise<any> {
    return this.request('/internal/accounts/sessions');
  }

  public async getLotteryMatrix(actId: string, accounts?: any[]): Promise<any> {
    return this.request('/internal/lottery/matrix', {
      method: 'POST',
      body: { actId, accounts },
    });
  }

  public async coordinateMulti(params: {
    actId: string;
    accountIds: string[];
    condType?: number;
    wordOrKey?: string;
    hasPermittedUpstreamRoute?: boolean;
  }): Promise<any> {
    return this.request('/internal/lottery/coordinate', { method: 'POST', body: params });
  }

  public async getLotteryTasks(actId?: string): Promise<any> {
    const query = actId ? `?actId=${encodeURIComponent(actId)}` : '';
    return this.request(`/internal/lottery/tasks${query}`);
  }

  public async advanceLotteryTask(params: {
    taskId: string;
    nextState: string;
    evidenceSource: string;
    notes?: string;
  }): Promise<any> {
    return this.request('/internal/lottery/task/advance', { method: 'POST', body: params });
  }

  public async reconcileLotteryTask(params: {
    taskId: string;
    previousBalance: number;
    currentBalance: number;
  }): Promise<any> {
    return this.request('/internal/lottery/task/reconcile', { method: 'POST', body: params });
  }

  public async getGreedyCapabilities(): Promise<any> {
    return this.request('/internal/greedy/capabilities');
  }

  public async decodeGreedyEntrance(payloadBase64: string): Promise<any> {
    return this.request('/internal/greedy/decode', { method: 'POST', body: { payloadBase64 } });
  }

  public async runGreedyAnalytics(history: number[]): Promise<any> {
    return this.request('/internal/greedy/analytics', { method: 'POST', body: { history } });
  }

  public async getWatchlist(): Promise<any> {
    return this.request('/internal/lottery/watchlist');
  }

  public async addWatchlistRoom(room: { roomId?: string; broadcasterId?: string; broadcasterName?: string; notes?: string }): Promise<any> {
    return this.request('/internal/lottery/watchlist', { method: 'POST', body: room });
  }

  public async deleteWatchlistRoom(roomId: string): Promise<any> {
    return this.request(`/internal/lottery/watchlist?roomId=${encodeURIComponent(roomId)}`, { method: 'DELETE' });
  }

  public async toggleWatchlist(params: { roomId: string; type: 'monitoring' | 'notifications'; enabled: boolean }): Promise<any> {
    return this.request('/internal/lottery/watchlist/toggle', { method: 'POST', body: params });
  }

  public async reviewLotteryEvent(params: { eventId: string; notes: string }): Promise<any> {
    return this.request('/internal/lottery/manual-review', { method: 'POST', body: params });
  }

  public async refreshAccounts(): Promise<any> {
    return this.request('/internal/accounts/refresh', { method: 'POST' });
  }

  public async getAndroidPortAppState(): Promise<any> {
    return this.request('/internal/app/state');
  }

  public async getLotteryViewModelState(): Promise<any> {
    return this.request('/internal/lottery/viewmodel');
  }

  public async postLotteryViewModelAction(payload: any): Promise<any> {
    return this.request('/internal/lottery/viewmodel', { method: 'POST', body: payload });
  }

  public async getGreedyPortState(): Promise<any> {
    return this.request('/internal/greedy/state');
  }

  public async postGreedyPortAction(payload: any): Promise<any> {
    return this.request('/internal/greedy/state', { method: 'POST', body: payload });
  }

  // ---- V60: auto-refresh, notifications, room entry (Java 21 is authoritative) ----
  public async refreshLotteryDirectory(accountId?: string): Promise<any> {
    const body = accountId && accountId.trim() ? { accountId: accountId.trim() } : {};
    return this.request('/internal/lottery/refresh', { method: 'POST', body, timeoutMs: 30000 });
  }

  public async getAutoRefresh(): Promise<any> {
    return this.request('/internal/lottery/auto-refresh');
  }

  public async setAutoRefresh(cfg: { enabled?: boolean; intervalMs?: number }): Promise<any> {
    return this.request('/internal/lottery/auto-refresh', { method: 'POST', body: cfg });
  }

  public async getLotteryNotifications(queryParams?: string): Promise<any> {
    return this.request('/internal/lottery/notifications' + (queryParams ? '?' + queryParams.replace(/^\?/, '') : ''));
  }

  public async postLotteryNotificationAction(body: any): Promise<any> {
    return this.request('/internal/lottery/notifications', { method: 'POST', body });
  }

  public async getLotteryRoomEntry(body: { eventId?: string; roomId?: string | number; anchorUid?: number; accountId?: string }): Promise<any> {
    return this.request('/internal/lottery/room-entry', { method: 'POST', body });
  }

  // ---- V61: dynamic in-room lottery (Java 21 is authoritative, zero hardcoded values) ----
  public async getInRoomLottery(params: { roomId?: string | number; eventId?: string; accountId?: string }): Promise<any> {
    return this.request('/internal/lottery/in-room', { method: 'POST', body: params });
  }

  // ---- V62: condition action opened (COLLECT/SHARE/PASSWORD — does NOT confirm participation) ----
  public async recordConditionAction(params: {
    eventId?: string;
    roomId?: string | number;
    accountId?: string;
    actionType?: string;
  }): Promise<any> {
    return this.request('/internal/lottery/condition-action', { method: 'POST', body: params });
  }

  // ---- V62: current session authorization status (live evidence, not stale historical codes) ----
  public async getSessionStatus(): Promise<any> {
    return this.request('/internal/lottery/session-status', { method: 'POST', body: {} });
  }

  // ---- V63: finish condition (serializes PCS_RoomLotteryFinishCondReq, returns AWAITING_UPSTREAM_CONFIRMATION) ----
  public async finishCondition(params: {
    eventId?: string;
    accountId?: string;
    condType?: number;
    content?: string;
    shareRoom?: boolean;
  }): Promise<any> {
    // Release 8a: no upstreamResCode field. The provider's answer is produced inside Java only; Node never supplies it.
    const { eventId, accountId, condType, content, shareRoom } = params;
    return this.request('/internal/lottery/finish-condition', { method: 'POST', body: { eventId, accountId, condType, content, shareRoom } });
  }

  // ---- V65: Generic Java call for proxying any internal path ----
  public async callJava<T = any>(path: string, options: { method?: string; body?: any; timeoutMs?: number } = {}): Promise<T> {
    return this.request<T>(path, options);
  }

  // ---- V73: ALL-ACCOUNT LIVE ROOM MANAGER ----

  /** Get all-account room state for a given roomId */
  public async getRoomManagerState(roomId: string | number | undefined): Promise<any> {
    const q = roomId ? `?roomId=${roomId}` : '';
    return this.request(`/internal/room-manager/state${q}`, { method: 'GET', timeoutMs: 25000 });
  }

  /** Start room monitoring — pass accountId='all' to start all accounts, or specific accountId */
  public async startRoomMonitoring(roomId: string | number, accountId?: string, anchorUid?: number): Promise<any> {
    const body: any = { roomId: String(roomId) };
    if (accountId) body.accountId = accountId;
    if (anchorUid && Number(anchorUid) > 0) {
      body.anchorUid = Number(anchorUid);
      body.ownerUid = Number(anchorUid);
    }
    return this.request('/internal/room-manager/monitor/start', { method: 'POST', body, timeoutMs: 50000 });
  }

  /** Stop room monitoring — pass accountId='all' or specific accountId */
  public async stopRoomMonitoring(roomId: string | number, accountId?: string): Promise<any> {
    const body: any = { roomId: String(roomId) };
    if (accountId) body.accountId = accountId;
    return this.request('/internal/room-manager/monitor/stop', { method: 'POST', body, timeoutMs: 15000 });
  }

  /** Reconnect a specific account's session and re-verify room presence */
  public async reconnectRoomAccount(accountId: string): Promise<any> {
    return this.request('/internal/room-manager/account/reconnect', { method: 'POST', body: { accountId }, timeoutMs: 20000 });
  }

  /** Send a confirmed chat message from a specific account into the live room */
  public async sendRoomChatMessage(roomId: string | number, accountId: string, message: string, anchorUid?: number): Promise<any> {
    const body: any = { roomId: String(roomId), accountId, message };
    if (anchorUid && Number(anchorUid) > 0) {
      body.anchorUid = Number(anchorUid);
      body.ownerUid = Number(anchorUid);
    }
    return this.request('/internal/room-manager/chat/send', {
      method: 'POST',
      body,
      timeoutMs: 30000,
    });
  }

  /** Get shared live room chat history */
  public async getRoomChatMessages(roomId: string | number): Promise<any> {
    return this.request(`/internal/room-manager/chat/messages?roomId=${roomId}`, { method: 'GET', timeoutMs: 4000 });
  }

  /** Get live BIGO gift catalogue via authenticated Linkd session (289261 -> 324333) */
  public async getGiftCatalog(accountId?: string): Promise<any> {
    const q = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
    return this.request(`/internal/gifts/catalog${q}`, { method: 'GET', timeoutMs: 12000 });
  }
}
