import { checkProviderSafety } from './providerSafetyGate';
import mysql from 'mysql2/promise';
import { DataStore } from './store';
import { JavaServiceClient } from './javaServiceClient';
import { NtfyService } from './ntfyService';
import { NtfyNotifier } from './ntfyNotifier';
import { winFromMyLotteryRecord } from './lotteryPrizeEvidence';
import { CreditKey, dedupeWalletCreditsAgainstWins, toTimeMs } from './winCreditDedup';

export type HistoryDirection = 'IN' | 'OUT' | 'INFO';

export interface HistoryEvent {
  id: string;
  time: Date;
  direction: HistoryDirection;
  type: string;
  accountId?: string | null;
  bigoId?: string | null;
  nickname?: string | null;
  amount?: number;
  currency?: string | null;
  balanceAfter?: number | null;
  description?: string;
  source?: string;
  details?: any;
}

export interface HistoryQuery {
  direction?: string;
  type?: string;
  account?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

const UNIFIED_SQL = `
  SELECT h.id, h.event_time AS time, h.direction, h.type, h.account_id, h.bigo_id, h.nickname,
         h.amount, h.currency, h.balance_after, h.description, h.source
    FROM history_events h
  UNION ALL
  SELECT CONCAT('wtx_', w.id), COALESCE(w.tx_time2, w.tx_time),
         CASE WHEN w.amount >= 0 THEN 'IN' ELSE 'OUT' END, w.type, w.account_id, a.bigo_id, a.nickname,
         ABS(w.amount), w.currency, w.balance_after, w.description, COALESCE(w.source, 'wallet_transactions')
    FROM wallet_transactions w LEFT JOIN accounts a ON a.id = w.account_id
`;

const BATCH_ALERT_MIN_ACCOUNTS = 1;

export class HistoryAndAlertsService {
  private static instance: HistoryAndAlertsService;
  /** release4 F2: how long a win without provider prize evidence is held back before it is stored with 0. */
  static WIN_EVIDENCE_GRACE_MS = 15 * 60 * 1000;
  private pool: mysql.Pool | null = null;
  private balances = new Map<string, number>();
  private notifiedWins = new Set<string>();
  private notifiedBatches = new Set<string>();
  private lastSweep = new Map<string, any>();
  private started = false;

  static getInstance(): HistoryAndAlertsService {
    if (!this.instance) this.instance = new HistoryAndAlertsService();
    return this.instance;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    const store = DataStore.getInstance();
    NtfyNotifier.getInstance().attachToStore(store);
    store.registerBroadcast((type, data) => this.onStoreEvent(type, data));
    setInterval(() => this.watchParticipationBatches().catch(() => {}), 30_000);

    if (!process.env.DB_HOST || !process.env.DB_USER) {
      console.warn('[History] DB_HOST/DB_USER not set - history persistence disabled.');
      return;
    }
    this.pool = mysql.createPool({
      host: process.env.DB_HOST,
      port: process.env.DB_PORT ? parseInt(process.env.DB_PORT) : 3306,
      user: process.env.DB_USER,
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'bigogreedy',
      charset: 'utf8mb4',
      connectionLimit: 3,
      timezone: 'Z',
    });
    try {
      await this.pool.query(`CREATE TABLE IF NOT EXISTS history_events (
        id varchar(160) NOT NULL PRIMARY KEY,
        event_time datetime(3) NOT NULL,
        direction varchar(8) NOT NULL,
        type varchar(48) NOT NULL,
        account_id varchar(64) NULL,
        bigo_id varchar(64) NULL,
        nickname varchar(255) NULL,
        amount bigint NOT NULL DEFAULT 0,
        currency varchar(16) NULL,
        balance_after bigint NULL,
        description varchar(500) NULL,
        source varchar(64) NULL,
        details longtext NULL,
        KEY idx_time (event_time),
        KEY idx_account (account_id),
        KEY idx_dir_type (direction, type)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await this.pool.query(`CREATE TABLE IF NOT EXISTS participation_attempts (
        act_id varchar(96) NOT NULL,
        account_id varchar(64) NOT NULL,
        room_id varchar(64) NOT NULL,
        bigo_id varchar(64) NULL,
        nickname varchar(255) NULL,
        status varchar(16) NOT NULL,
        raw_status varchar(48) NULL,
        res_code varchar(16) NULL,
        reason varchar(500) NULL,
        evidence varchar(500) NULL,
        action_time datetime(3) NULL,
        recorded_at datetime(3) NOT NULL,
        PRIMARY KEY (act_id, account_id),
        KEY idx_room (room_id),
        KEY idx_status (status)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await this.pool.query(`CREATE TABLE IF NOT EXISTS participation_rooms (
        act_id varchar(96) NOT NULL PRIMARY KEY,
        room_id varchar(64) NOT NULL,
        broadcaster_name varchar(255) NULL,
        broadcaster_uid varchar(64) NULL,
        condition_label varchar(255) NULL,
        first_seen datetime(3) NOT NULL,
        last_seen datetime(3) NOT NULL,
        ends_at datetime(3) NULL,
        valid_linkd int NULL,
        assigned_count int NULL,
        KEY idx_last_seen (last_seen)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
      await this.loadBalanceBaseline();
      await this.backfillLedger();
      setInterval(() => this.recordBalanceChanges().catch(() => {}), 60_000);
      this.recordParticipation().catch(() => {});
      setInterval(() => this.recordParticipation().catch(() => {}), 30_000);
      console.log('[History] MariaDB history_events recorder active');
    } catch (e: any) {
      console.warn(`[History] init failed: ${e.message}`);
    }
  }

  private accountLabel(a: any): string {
    return a?.displayName || a?.serverVerifiedNickname || a?.nickname || a?.bigoId || a?.id || '?';
  }

  private findAccount(bigoIdOrId?: string): any {
    if (!bigoIdOrId) return null;
    const store = DataStore.getInstance() as any;
    const direct = store.accounts.get(bigoIdOrId);
    if (direct) return direct;
    for (const a of store.accounts.values()) {
      if (a.bigoId === bigoIdOrId || a.serverVerifiedBigoId === bigoIdOrId) return a;
    }
    return null;
  }

  async insert(events: HistoryEvent[]): Promise<void> {
    if (!this.pool || events.length === 0) return;
    const rows = events.map((e) => [
      e.id.slice(0, 160), e.time, e.direction, e.type.slice(0, 48),
      e.accountId || null, e.bigoId || null, e.nickname ? String(e.nickname).slice(0, 255) : null,
      Math.round(e.amount || 0), e.currency || null, e.balanceAfter ?? null,
      e.description ? e.description.slice(0, 500) : null, e.source ? e.source.slice(0, 64) : null,
      e.details ? JSON.stringify(e.details) : null,
    ]);
    for (let i = 0; i < rows.length; i += 200) {
      await this.pool.query(
        `INSERT IGNORE INTO history_events (id, event_time, direction, type, account_id, bigo_id, nickname,
           amount, currency, balance_after, description, source, details) VALUES ?`,
        [rows.slice(i, i + 200)]
      );
    }
  }

  private async loadBalanceBaseline(): Promise<void> {
    if (!this.pool) return;
    const [rows]: any = await this.pool.query('SELECT id, diamonds, beans FROM accounts');
    for (const r of rows) {
      if (typeof r.diamonds === 'number') this.balances.set(`${r.id}|DIAMONDS`, r.diamonds);
      if (typeof r.beans === 'number') this.balances.set(`${r.id}|BEANS`, r.beans);
    }
  }

  private verifiedBalanceKeys = new Set<string>();

  private async recordBalanceChanges(): Promise<void> {
    if (!(await checkProviderSafety({ fresh: true })).allowed) return;
    const store = DataStore.getInstance() as any;
    const java = JavaServiceClient.getInstance();
    const now = new Date();
    const events: HistoryEvent[] = [];
    let checks = 0;
    for (const a of store.accounts.values()) {
      const changed = (['DIAMONDS', 'BEANS'] as const).some((cur) => {
        const v = cur === 'DIAMONDS' ? a.diamonds : a.beans;
        const p = this.balances.get(`${a.id}|${cur}`);
        return typeof v === 'number' && p !== v;
      });
      if (!changed) continue;
      // Every candidate change is confirmed against the real BIGO wallet before it is recorded.
      if (checks >= 40) continue;
      checks++;
      // Two identical BIGO wallet reads, a few seconds apart, are required before anything is recorded.
      const w: any = await java.queryAccountWallet({ accountId: a.id }).catch(() => null);
      if (!w || Number(w.resCode) !== 200 || typeof w.diamonds !== 'number') continue;
      await new Promise((r) => setTimeout(r, 4000));
      const w2: any = await java.queryAccountWallet({ accountId: a.id }).catch(() => null);
      if (!w2 || Number(w2.resCode) !== 200 || w2.diamonds !== w.diamonds || w2.beans !== w.beans) continue;
      const real: Array<['DIAMONDS' | 'BEANS', number]> = [['DIAMONDS', w.diamonds]];
      if (typeof w.beans === 'number') real.push(['BEANS', w.beans]);
      for (const [currency, value] of real) {
        if (currency === 'DIAMONDS') a.diamonds = value; else a.beans = value;
        const key = `${a.id}|${currency}`;
        const prev = this.balances.get(key);
        const prevVerified = this.verifiedBalanceKeys.has(key);
        this.balances.set(key, value);
        this.verifiedBalanceKeys.add(key);
        if (!prevVerified || prev === undefined || prev === value) continue;
        const diff = value - prev;
        events.push({
          id: `bal_${a.id}_${currency}_${now.getTime()}`,
          time: now,
          direction: diff > 0 ? 'IN' : 'OUT',
          type: diff > 0 ? 'BALANCE_IN' : 'BALANCE_OUT',
          accountId: a.id,
          bigoId: a.bigoId || a.serverVerifiedBigoId,
          nickname: this.accountLabel(a),
          amount: Math.abs(diff),
          currency,
          balanceAfter: value,
          description: `${currency.toLowerCase()} ${diff > 0 ? 'received' : 'spent'}: ${prev} → ${value} (verified by BIGO wallet PCS_GetUserMoneyV2)`,
          source: 'bigo_wallet_verified',
        });
      }
    }
    await this.insert(events);
  }

  private ledgerToEvent(rec: any): HistoryEvent {
    const acc = this.findAccount(rec.accountId || rec.bigoId);
    return {
      id: `win_${rec.transactionRef || rec.id}_${rec.bigoId}`,
      time: new Date(rec.verificationTime || Date.now()),
      direction: 'IN',
      type: 'LOTTERY_WIN',
      accountId: acc?.id || rec.accountId,
      bigoId: rec.bigoId,
      nickname: this.accountLabel(acc) ,
      amount: rec.confirmedReward ?? rec.reportedReward ?? 0,
      currency: rec.currencyType || 'DIAMONDS',
      balanceAfter: rec.balanceAfter ?? null,
      description: `Fan lottery prize in room ${rec.roomId}`,
      source: 'reward_ledger',
      details: { actId: rec.actId, roomId: rec.roomId },
    };
  }

  private async backfillLedger(): Promise<void> {
    const store = DataStore.getInstance() as any;
    const ledger: any[] = Array.isArray(store.rewardLedger) ? store.rewardLedger : [];
    const wins = ledger.filter((r) => r.stage === 'REWARD_CONFIRMED' || (r.confirmedReward ?? 0) > 0);
    for (const r of wins) this.notifiedWins.add(`${r.actId}|${r.bigoId}`);
    await this.insert(wins.map((r) => this.ledgerToEvent(r)));
  }

  private onStoreEvent(type: string, data: any): void {
    if (type === 'LEDGER_UPDATED' && data && (data.confirmedReward ?? 0) > 0) {
      this.insert([this.ledgerToEvent(data)]).catch(() => {});
      this.persistLotteryResult({
        id: `lr_${data.actId}_${data.bigoId || data.accountId}`,
        roomId: data.roomId || '0',
        actId: data.actId || '',
        prizeType: data.currencyType === 'BEANS' ? 2 : 1,
        prizeAmount: Number(data.confirmedReward ?? data.reportedReward ?? 0),
        winnerAccountId: data.accountId || null,
        winnerBigoId: data.bigoId ? String(data.bigoId) : null,
        winnerNickname: null,
        status: 'WON',
        rawResult: JSON.stringify({ source: data.dataSource || 'PSC_RoomLotteryPrizeNotify', stage: data.stage }),
      }).catch(() => {});
      this.notifyWin(data.actId, data.bigoId, data.confirmedReward, data.currencyType, data.roomId);
    } else if (type === 'NOTIFICATION_ADDED' && data?.type === 'LOTTERY_WON') {
      this.persistLotteryResult({
        id: `lr_${data.actId || 'na'}_${data.bigoId || data.accountId}`,
        roomId: data.roomId || '0',
        actId: data.actId || '',
        prizeType: data.prizeCurrency === 'BEANS' ? 2 : 1,
        prizeAmount: Number(data.prizeAmount ?? 0),
        winnerAccountId: data.accountId || null,
        winnerBigoId: data.bigoId ? String(data.bigoId) : null,
        winnerNickname: null,
        status: 'WON',
        rawResult: JSON.stringify({ source: 'NOTIFICATION_LOTTERY_WON' }),
      }).catch(() => {});
      this.notifyWin(data.actId, data.bigoId, data.prizeAmount, data.prizeCurrency, data.roomId);
    }
  }

  async persistLotteryResult(r: {
    id: string; roomId: string; actId: string; prizeType: number; prizeAmount: number;
    winnerAccountId: string | null; winnerBigoId: string | null; winnerNickname: string | null;
    status: string; rawResult?: string;
  }, opts: { preserveExisting?: boolean } = {}): Promise<{ inserted: boolean }> {
    if (!this.pool) return { inserted: false };
    // preserveExisting: an existing row is left exactly as it is (no prize/status/raw_result rewrite),
    // so deploying a fix never silently rewrites historical rows. Corrections are an owner decision.
    // release3 review: INSERT IGNORE (not "ON DUPLICATE KEY UPDATE id = id") because mysql2 connects with
    // CLIENT_FOUND_ROWS by default, under which a no-op duplicate-key update ALSO reports affectedRows = 1,
    // so "inserted" could not be told apart from "already existed". INSERT IGNORE reports 0 for a duplicate.
    const sql = opts.preserveExisting
      ? `INSERT IGNORE INTO lottery_results (id, room_id, act_id, prize_type, prize_amount, winner_account_id, winner_bigo_id, winner_nickname, status, finished_at, raw_result)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)`
      : `INSERT INTO lottery_results (id, room_id, act_id, prize_type, prize_amount, winner_account_id, winner_bigo_id, winner_nickname, status, finished_at, raw_result)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(), ?)
       ON DUPLICATE KEY UPDATE prize_amount = GREATEST(prize_amount, VALUES(prize_amount)), status = VALUES(status), raw_result = COALESCE(VALUES(raw_result), raw_result)`;
    const [res]: any = await this.pool.query(
      sql,
      [r.id, r.roomId, r.actId, r.prizeType, r.prizeAmount, r.winnerAccountId, r.winnerBigoId, r.winnerNickname, r.status, r.rawResult || null]
    );
    // Reliable only with preserveExisting (INSERT IGNORE): 1 for a fresh insert, 0 for an existing id.
    // Without it (ON DUPLICATE KEY UPDATE under CLIENT_FOUND_ROWS) an unchanged duplicate also reports 1.
    return { inserted: Number(res?.affectedRows) === 1 };
  }

  private notifyWin(actId: string, bigoId: string, amount: number, currency: string, roomId: string): void {
    const key = `${actId}|${bigoId}`;
    if (this.notifiedWins.has(key)) return;
    this.notifiedWins.add(key);
    const acc = this.findAccount(bigoId);
    NtfyService.getInstance().send(
      `Lottery WIN +${amount ?? '?'} ${currency || 'DIAMONDS'}`,
      `🎉 ${this.accountLabel(acc)} (@${bigoId}) won ${amount ?? '?'} ${currency || 'DIAMONDS'}\nRoom: ${roomId || '-'}\nLottery: ${actId || '-'}`,
      { priority: 'urgent', tags: 'tada,moneybag' }
    ).catch(() => {});
  }

  private async fetchMonitor(): Promise<any | null> {
    try {
      return await JavaServiceClient.getInstance().callJava('/internal/lottery/participation-monitor?limit=1', { method: 'GET' });
    } catch {
      return null;
    }
  }

  private async watchParticipationBatches(): Promise<void> {
    const mon = await this.fetchMonitor();
    const sweeps: Record<string, any> = mon?.roomSweepStats || {};
    const current = new Map<string, any>();
    for (const s of Object.values(sweeps)) if (s?.eventId) current.set(s.eventId, s);

    const finished: any[] = [];
    for (const [eventId, s] of current) {
      if ((s.remainingSeconds ?? 0) <= 0) finished.push(s);
    }
    for (const [eventId, s] of this.lastSweep) {
      if (!current.has(eventId)) finished.push(s);
    }
    this.lastSweep = current;

    for (const s of finished) {
      if (this.notifiedBatches.has(s.eventId) || (s.assignedCount ?? 0) < BATCH_ALERT_MIN_ACCOUNTS) continue;
      this.notifiedBatches.add(s.eventId);
      if (this.notifiedBatches.size > 2000) this.notifiedBatches.delete(this.notifiedBatches.values().next().value as string);
      const ok = s.confirmedCount ?? 0, failed = s.failedCount ?? 0, assigned = s.assignedCount ?? 0;
      const pct = assigned ? Math.round((ok / assigned) * 100) : 0;
      await this.insert([{
        id: `batch_${s.eventId}`,
        time: new Date(),
        direction: 'INFO',
        type: 'PARTICIPATION_BATCH',
        amount: ok,
        description: `Fan lottery in ${s.anchorName || s.roomId}: ${ok}/${assigned} entered, ${failed} failed`,
        source: 'participation_monitor',
        details: s,
      }]).catch(() => {});
      await NtfyService.getInstance().send(
        `Fan lottery done: ${ok}/${assigned} entered (${pct}%)`,
        `Host: ${s.anchorName || '-'}\nRoom: ${s.roomId}\n✅ Entered: ${ok}\n❌ Failed: ${failed}\n🔁 Retried: ${s.retriedCount ?? 0}`,
        { priority: failed > assigned * 0.2 ? 'high' : 'default', tags: failed > assigned * 0.2 ? 'warning' : 'white_check_mark' }
      ).catch(() => {});
    }
  }

  private classify(x: any): { status: string; reason: string | null; resCode: string | null } {
    // V-DIAG: resCode can be embedded as text in either trustedResponseEvidence/evidence
    // (e.g. "resCode=200", "rejected=403") or in failureReason (e.g. "... with resCode=403").
    // The original implementation only inspected `evidence` and only matched the literal
    // substring "resCode=", so a rejected/failed record whose resCode was recorded as
    // "rejected=<code>" in evidence (upstream condition rejections), or recorded only inside
    // failureReason (room-join rejections), was silently persisted with res_code = NULL —
    // this is the gap that made the 2026-12-08 403 incident unattributable after the fact.
    // Checking both fields and both separator keywords is a pure data-mapping/logging fix:
    // it does not change participation status classification, retries, or auth behavior.
    const evidence = String(x.trustedResponseEvidence || x.evidence || '');
    const failureReason = String(x.failureReason || '');
    const resCodePattern = /(?:resCode|rejected)=(\d+)/;
    const resCode = (evidence.match(resCodePattern) || failureReason.match(resCodePattern) || [])[1] || null;
    const ps = String(x.participationStatus || x.participation || '');
    if (ps === 'Confirmed') return { status: 'ENTERED', reason: null, resCode };
    if (x.isSkipped || ps === 'Skipped') return { status: 'SKIPPED', reason: x.skipReason || 'Skipped', resCode };
    if (x.failureReason || ps === 'Failed' || ps === 'Rejected') return { status: 'FAILED', reason: x.failureReason || ps, resCode };
    if (x.requestTransmissionStatus === 'Transmitted') {
      return { status: 'FAILED', reason: `Request sent, no confirmation (${ps || 'unknown'})`, resCode };
    }
    return { status: 'NOT_ATTEMPTED', reason: ps || 'No request sent', resCode };
  }

  private async fetchRoomRecords(roomId: string): Promise<any[]> {
    const java = JavaServiceClient.getInstance();
    const out: any[] = [];
    for (const extra of ['', '&filter=skipped']) {
      try {
        const r: any = await java.callJava(`/internal/lottery/participation-monitor?roomId=${encodeURIComponent(roomId)}&limit=3000${extra}`, { method: 'GET' });
        if (Array.isArray(r?.records)) out.push(...r.records);
      } catch {}
    }
    return out;
  }

  async recordParticipation(): Promise<void> {
    if (!this.pool) return;
    const store = DataStore.getInstance() as any;
    const linkdNow = (Array.from(store.accounts.values()) as any[]).filter((a) => a.linkdAuthenticated).length;
    const java = JavaServiceClient.getInstance();
    const mon: any = await java.callJava('/internal/lottery/participation-monitor?limit=3000', { method: 'GET' }).catch(() => null);
    if (!mon) return;
    const sweeps: Record<string, any> = mon.roomSweepStats || {};
    const roomIds = new Set<string>(Object.keys(sweeps));
    for (const x of mon.records || []) if (x.roomId) roomIds.add(String(x.roomId));

    const now = new Date();
    for (const roomId of roomIds) {
      const records = await this.fetchRoomRecords(roomId);
      const byAct = new Map<string, any[]>();
      for (const x of records) {
        const act = String(x.actId || x.eventId || '');
        if (!act || !x.accountId) continue;
        if (!byAct.has(act)) byAct.set(act, []);
        byAct.get(act)!.push(x);
      }
      for (const [actId, recs] of byAct) {
        const first = recs[0];
        const endsAt = typeof first.expiresAt === 'number' && first.expiresAt > 0 ? new Date(first.expiresAt) : null;
        const active = endsAt ? endsAt.getTime() > now.getTime() : false;
        const sweep = Object.values(sweeps).find((s: any) => s?.eventId === actId) as any;
        await this.pool.query(
          `INSERT INTO participation_rooms (act_id, room_id, broadcaster_name, broadcaster_uid, condition_label, first_seen, last_seen, ends_at, valid_linkd, assigned_count)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE last_seen = VALUES(last_seen), ends_at = COALESCE(VALUES(ends_at), ends_at),
             broadcaster_name = COALESCE(VALUES(broadcaster_name), broadcaster_name),
             valid_linkd = IF(VALUES(valid_linkd) IS NULL, valid_linkd, GREATEST(COALESCE(valid_linkd, 0), VALUES(valid_linkd))),
             assigned_count = IF(VALUES(assigned_count) IS NULL, assigned_count, GREATEST(COALESCE(assigned_count, 0), VALUES(assigned_count)))`,
          [actId, roomId, first.broadcasterName || first.broadcaster || null, first.broadcasterUid || null,
           first.conditionLabel || first.condition || null, now, now, endsAt,
           active ? linkdNow : null, sweep?.assignedCount ?? null]
        );
        const rows = recs.map((x) => {
          const c = this.classify(x);
          return [
            actId, String(x.accountId), roomId, x.accountBigoId || null, x.accountNickname ? String(x.accountNickname).slice(0, 255) : null,
            c.status, String(x.participationStatus || '').slice(0, 48), c.resCode, c.reason ? String(c.reason).slice(0, 500) : null,
            String(x.trustedResponseEvidence || x.evidence || '').slice(0, 500) || null,
            x.conditionActionTimestamp ? new Date(x.conditionActionTimestamp) : null, now,
          ];
        });
        for (let i = 0; i < rows.length; i += 300) {
          await this.pool.query(
            `INSERT INTO participation_attempts (act_id, account_id, room_id, bigo_id, nickname, status, raw_status, res_code, reason, evidence, action_time, recorded_at)
             VALUES ?
             ON DUPLICATE KEY UPDATE
               reason = IF(status = 'ENTERED', reason, VALUES(reason)),
               res_code = IF(status = 'ENTERED', res_code, VALUES(res_code)),
               raw_status = IF(status = 'ENTERED', raw_status, VALUES(raw_status)),
               evidence = IF(status = 'ENTERED', evidence, VALUES(evidence)),
               action_time = COALESCE(action_time, VALUES(action_time)),
               recorded_at = VALUES(recorded_at),
               status = IF(status = 'ENTERED', 'ENTERED', VALUES(status))`,
            [rows.slice(i, i + 300)]
          );
        }
      }
    }
    try {
      const myLot: any = await JavaServiceClient.getInstance().callJava('/internal/my-lotteries/all', { method: 'GET' });
      const recs: any[] = Array.isArray(myLot?.records) ? myLot.records : [];
      for (const r of recs) await this.persistWinFromMyLotteryRecord(r);
    } catch {}
  }

  /**
   * Persists one per-account win from a Java my-lotteries record. The prize amount comes only from the
   * provider PSC_RoomLotteryPrizeNotify evidence on that record (see lotteryPrizeEvidence.ts). An existing
   * lottery_results row is never rewritten (preserveExisting), so re-polls and historical rows are untouched.
   *
   * release3 review: NO history_events LOTTERY_WIN row is written here. The credited amount already reaches
   * history_events as a wallet-verified BALANCE_IN row (recordBalanceChanges), and query() totals and
   * getRewardIntelligence() sum BALANCE_IN + LOTTERY_WIN, so a second row for the same credit would be
   * double counted. Adding a LOTTERY_WIN row needs an owner decision on how aggregates de-duplicate it.
   */
  async persistWinFromMyLotteryRecord(r: any, nowMs: number = Date.now()): Promise<void> {
    const win = winFromMyLotteryRecord(r);
    if (!win) return;
    // release4 F2: Java can mark a record REWARD_VERIFIED (e.g. UPSTREAM_WINNER_CONFIRMED) before the
    // PSC_RoomLotteryPrizeNotify evidence is on the record. Inserting then would freeze prize_amount at 0,
    // because this path never rewrites an existing row (INSERT IGNORE). So the insert is DEFERRED while the
    // win has no provider win-notify, for up to WIN_EVIDENCE_GRACE_MS after this process first saw it
    // (re-polled every 30 s). When the evidence arrives in that window the row is inserted once, with the
    // provider amount. If it never arrives, the WON row is still recorded with 0 after the window, as before,
    // so a win is never dropped. Existing rows are still never touched.
    const id = `lr_${win.eventId}_${win.accountId}`;
    const pending: Map<string, number> = ((this as any).pendingWinEvidence ??= new Map<string, number>());
    if (!win.notify) {
      const firstSeen = pending.get(id) ?? nowMs;
      if (!pending.has(id)) {
        if (pending.size >= 5000) pending.delete(pending.keys().next().value as string);
        pending.set(id, firstSeen);
      }
      if (nowMs - firstSeen < HistoryAndAlertsService.WIN_EVIDENCE_GRACE_MS) return;
    }
    pending.delete(id);
    const acc = this.findAccount(win.accountId);
    const winnerBigoId = acc?.bigoId ? String(acc.bigoId) : null;
    await this.persistLotteryResult({
      id,
      roomId: win.roomId,
      actId: win.eventId,
      prizeType: win.prizeType,
      prizeAmount: win.prizeAmount,
      winnerAccountId: win.accountId,
      winnerBigoId,
      winnerNickname: acc ? this.accountLabel(acc) : null,
      status: 'WON',
      rawResult: JSON.stringify({
        state: r.state, source: r.confirmationSource, reward: r.verifiedReward ?? null,
        prizeNotify: win.notify ? win.notify.evidence : null,
      }),
    }, { preserveExisting: true });
  }

  async participationStats(): Promise<{ success: boolean; total: number; counts: Record<string, number> }> {
    if (!this.pool) return { success: false, total: 0, counts: {} };
    const [rows]: any = await this.pool.query('SELECT status, COUNT(*) AS n FROM participation_attempts GROUP BY status');
    const counts: Record<string, number> = {};
    let total = 0;
    for (const row of rows) {
      counts[row.status] = Number(row.n);
      total += Number(row.n);
    }
    return { success: true, total, counts };
  }

  async roomsBreakdown(limit = 50): Promise<any[]> {
    if (!this.pool) return [];
    const [rooms]: any = await this.pool.query(
      `SELECT r.*, COUNT(a.account_id) AS recorded,
              COALESCE(SUM(a.status = 'ENTERED'), 0) AS entered,
              COALESCE(SUM(a.status = 'FAILED'), 0) AS failed,
              COALESCE(SUM(a.status = 'SKIPPED'), 0) AS skipped,
              COALESCE(SUM(a.status = 'NOT_ATTEMPTED'), 0) AS not_attempted
         FROM participation_rooms r LEFT JOIN participation_attempts a ON a.act_id = r.act_id
        GROUP BY r.act_id ORDER BY r.last_seen DESC LIMIT ?`, [Math.min(Math.max(limit, 1), 500)]
    );
    if (!rooms.length) return [];
    const [reasons]: any = await this.pool.query(
      `SELECT act_id, status, COALESCE(res_code, '') AS res_code, COALESCE(reason, '') AS reason, COUNT(*) AS n
         FROM participation_attempts WHERE act_id IN (?) AND status <> 'ENTERED'
        GROUP BY act_id, status, res_code, reason ORDER BY n DESC`, [rooms.map((r: any) => r.act_id)]
    );
    const nowMs = Date.now();
    return rooms.map((r: any) => {
      const entered = Number(r.entered), failed = Number(r.failed), skipped = Number(r.skipped), notAttempted = Number(r.not_attempted);
      const recorded = Number(r.recorded);
      const valid = r.valid_linkd === null ? null : Math.max(Number(r.valid_linkd), r.assigned_count === null ? 0 : Number(r.assigned_count));
      const group = (status: string) => reasons
        .filter((x: any) => x.act_id === r.act_id && x.status === status)
        .map((x: any) => ({ resCode: x.res_code || null, reason: x.reason || null, count: Number(x.n) }));
      return {
        actId: r.act_id,
        roomId: r.room_id,
        broadcaster: r.broadcaster_name,
        broadcasterUid: r.broadcaster_uid,
        condition: r.condition_label,
        firstSeen: r.first_seen,
        endsAt: r.ends_at,
        active: r.ends_at ? new Date(r.ends_at).getTime() > nowMs : false,
        validLinkdAccounts: valid,
        assignedCount: r.assigned_count === null ? null : Number(r.assigned_count),
        recorded,
        entered,
        failed,
        skipped,
        notAttempted,
        noRecord: valid === null ? null : Math.max(0, valid - recorded),
        shortfall: valid === null ? null : Math.max(0, valid - entered),
        underperforming: valid === null ? entered < recorded : entered < valid,
        failedReasons: group('FAILED'),
        skippedReasons: group('SKIPPED'),
        notAttemptedReasons: group('NOT_ATTEMPTED'),
      };
    });
  }

  async buildParticipationReport(): Promise<{ title: string; body: string; data: any }> {
    const store = DataStore.getInstance() as any;
    const accounts: any[] = Array.from(store.accounts.values());
    const linkd = accounts.filter((a) => a.linkdAuthenticated).length;
    const needRelogin = accounts.filter((a) => !a.linkdAuthenticated);
    const mon = await this.fetchMonitor();
    const sum = mon?.summary || {};
    const sweeps: any[] = Object.values(mon?.roomSweepStats || {});

    let wins: any[] = [];
    if (this.pool) {
      const [rows]: any = await this.pool.query(
        `SELECT * FROM (${UNIFIED_SQL}) u WHERE u.type = 'LOTTERY_WIN' AND u.time >= NOW() - INTERVAL 24 HOUR ORDER BY u.time DESC LIMIT 5`
      );
      wins = rows;
    }

    const lines = [
      `👥 Accounts: ${accounts.length} total | ${linkd} active (Linkd) | ${needRelogin.length} need re-login`,
      `🎯 Lotteries: ${mon?.activeEventsCount ?? '?'} active | ${mon?.expiredEventsCount ?? '?'} finished`,
      `✅ Entered: ${sum.confirmedCount ?? '?'} | ⏭ Skipped: ${sum.skippedCount ?? '?'} | ❓ Unverified: ${sum.unverifiedCount ?? '?'}`,
      `🏆 Wins: ${sum.verifiedWins ?? 0} | Losses: ${sum.verifiedLosses ?? 0}`,
    ];
    const rooms = await this.roomsBreakdown(8).catch(() => [] as any[]);
    if (rooms.length) {
      lines.push('', 'Per room (recorded results):');
      for (const r of rooms) {
        const flag = r.underperforming ? '🔴' : '🟢';
        const top = [...r.failedReasons, ...r.skippedReasons].slice(0, 2)
          .map((x: any) => `${x.count}× ${x.reason || 'unknown'}${x.resCode ? ` (res ${x.resCode})` : ''}`).join('; ');
        lines.push(`${flag} ${r.broadcaster || r.roomId}${r.active ? ' [live]' : ''}: ${r.entered}/${r.validLinkdAccounts ?? '?'} entered, ${r.failed} failed, ${r.skipped} skipped, ${r.notAttempted} not attempted${top ? ` — ${top}` : ''}`);
      }
    } else if (sweeps.length) {
      lines.push('', 'Current rooms:');
      for (const s of sweeps.slice(0, 5)) {
        lines.push(`• ${s.anchorName || s.roomId}: ${s.confirmedCount}/${s.assignedCount} entered, ${s.failedCount} failed, ${s.remainingSeconds ?? 0}s left`);
      }
    }
    if (wins.length) {
      lines.push('', 'Wins (24h):');
      for (const w of wins) lines.push(`• ${w.nickname || w.bigo_id}: +${w.amount} ${w.currency}`);
    }
    if (needRelogin.length) {
      lines.push('', `Need re-login (${needRelogin.length}): ${needRelogin.slice(0, 8).map((a) => a.bigoId || a.id).join(', ')}${needRelogin.length > 8 ? ' …' : ''}`);
    }
    return {
      title: `Participation report: ${sum.confirmedCount ?? 0} entered, ${linkd}/${accounts.length} accounts active`,
      body: lines.join('\n'),
      data: { accounts: accounts.length, linkd, needRelogin: needRelogin.length, summary: sum, rooms, sweeps, wins },
    };
  }

  private buildWhere(q: HistoryQuery): { sql: string; params: any[] } {
    const where: string[] = [];
    const params: any[] = [];
    const dir = String(q.direction || 'all').toUpperCase();
    if (dir === 'IN' || dir === 'OUT' || dir === 'INFO') { where.push('u.direction = ?'); params.push(dir); }
    if (q.type) { where.push('u.type = ?'); params.push(q.type); }
    if (q.account) {
      where.push('(u.account_id = ? OR u.bigo_id = ? OR u.nickname LIKE ?)');
      params.push(q.account, q.account, `%${q.account}%`);
    }
    if (q.from) { where.push('u.time >= ?'); params.push(new Date(q.from)); }
    if (q.to) {
      const to = new Date(q.to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(q.to)) to.setUTCDate(to.getUTCDate() + 1);
      where.push('u.time < ?'); params.push(to);
    }
    return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
  }

  async query(q: HistoryQuery): Promise<any> {
    if (!this.pool) return { success: false, message: 'MariaDB not configured', rows: [], total: 0, totals: {}, types: [] };
    const limit = Math.min(Math.max(q.limit || 50, 1), 50_000);
    const page = Math.max(q.page || 1, 1);
    const { sql, params } = this.buildWhere(q);
    const base = `FROM (${UNIFIED_SQL}) u ${sql}`;
    const [[countRow]]: any = await this.pool.query(`SELECT COUNT(*) AS n ${base}`, params);
    const [rows]: any = await this.pool.query(
      `SELECT u.* ${base} ORDER BY u.time DESC LIMIT ? OFFSET ?`, [...params, limit, (page - 1) * limit]
    );
    const [totRows]: any = await this.pool.query(
      `SELECT u.direction, COALESCE(u.currency, '-') AS currency, SUM(u.amount) AS amount, COUNT(*) AS n ${base} GROUP BY u.direction, u.currency`, params
    );
    const [typeRows]: any = await this.pool.query(`SELECT DISTINCT u.type FROM (${UNIFIED_SQL}) u ORDER BY u.type`);
    const totals: Record<string, any> = {};
    for (const t of totRows) {
      totals[`${t.direction}_${t.currency}`] = { direction: t.direction, currency: t.currency, amount: Number(t.amount || 0), count: Number(t.n) };
    }
    return {
      success: true,
      page,
      limit,
      total: Number(countRow.n),
      totals,
      types: typeRows.map((r: any) => r.type),
      rows: rows.map((r: any) => ({
        id: r.id,
        time: r.time instanceof Date ? r.time.toISOString() : r.time,
        direction: r.direction,
        type: r.type,
        accountId: r.account_id,
        bigoId: r.bigo_id,
        nickname: r.nickname,
        amount: Number(r.amount || 0),
        currency: r.currency,
        balanceAfter: r.balance_after === null ? null : Number(r.balance_after),
        description: r.description,
        source: r.source,
      })),
    };
  }

  async getPersistedWins(): Promise<any[]> {
    if (!this.pool) return [];
    const wins: any[] = [];
    const seen = new Set<string>();
    // release4 F1: prize-bearing wins, used to drop the wallet rows that record the same credit.
    const lrWinKeys: CreditKey[] = [];
    try {
      const [lrRows]: any = await this.pool.query(
        `SELECT lr.*, a.nickname AS acc_nick, a.avatar AS acc_avatar
           FROM lottery_results lr LEFT JOIN accounts a ON a.id = lr.winner_account_id OR a.bigo_id = lr.winner_bigo_id
          WHERE lr.status = 'WON' OR lr.prize_amount > 0
          ORDER BY lr.finished_at DESC LIMIT 500`
      );
      for (const r of lrRows) {
        const key = `${r.act_id || ''}_${r.winner_bigo_id || r.winner_account_id || r.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (Number(r.prize_amount || 0) > 0) {
          const pt = Number(r.prize_type);
          lrWinKeys.push({
            ids: [r.winner_account_id, r.winner_bigo_id],
            currency: pt === 2 ? 'BEANS' : pt === 3 ? 'OTHER' : 'DIAMONDS',
            amount: Number(r.prize_amount),
            timeMs: toTimeMs(r.finished_at),
          });
        }
        wins.push({
          id: r.id,
          accountId: r.winner_account_id || `acc_${r.winner_bigo_id}`,
          accountNickname: r.winner_nickname || r.acc_nick || `BigoUser_${r.winner_bigo_id || ''}`,
          accountBigoId: r.winner_bigo_id || '',
          accountAvatar: r.acc_avatar || '/logo.png',
          roomId: r.room_id || '0',
          broadcasterName: 'Broadcaster Room',
          actId: r.act_id || '',
          prizeAmount: Number(r.prize_amount || 0),
          prizeCurrency: Number(r.prize_type) === 2 ? 'BEANS' : 'DIAMONDS',
          wonAt: (r.finished_at instanceof Date ? r.finished_at.toISOString() : r.finished_at) || new Date().toISOString(),
          source: 'MariaDB lottery_results',
          verificationStatus: 'PERSISTED_VERIFIED',
        });
      }
      const [heRows]: any = await this.pool.query(
        `SELECT h.*, a.avatar AS acc_avatar
           FROM history_events h LEFT JOIN accounts a ON a.id = h.account_id
          WHERE h.direction = 'IN' AND h.type IN ('BALANCE_IN', 'LOTTERY_WIN') AND h.amount > 0
          ORDER BY h.event_time DESC LIMIT 500`
      );
      // release4 F1: one credited win must not be listed (and summed) twice. Each history row is matched
      // at most once, and each win absorbs at most one row of each kind (see winCreditDedup.ts):
      //   1. a reward-ledger LOTTERY_WIN row that duplicates a prize-bearing lottery_results row is dropped;
      //   2. a wallet BALANCE_IN row that duplicates a remaining win (lottery_results or LOTTERY_WIN) is dropped.
      const heKey = (h: any): CreditKey => ({
        ids: [h.account_id, h.bigo_id], currency: h.currency || 'DIAMONDS', amount: Number(h.amount || 0), timeMs: toTimeMs(h.event_time),
      });
      const heWinIdx: number[] = [];
      const heBalIdx: number[] = [];
      (heRows as any[]).forEach((h, i) => (h.type === 'LOTTERY_WIN' ? heWinIdx : h.type === 'BALANCE_IN' ? heBalIdx : null)?.push(i));
      const dropped = new Set<number>();
      const winDup = dedupeWalletCreditsAgainstWins(lrWinKeys, heWinIdx.map((i) => heKey(heRows[i])));
      heWinIdx.forEach((i, k) => { if (winDup.has(k)) dropped.add(i); });
      const remainingWins = [...lrWinKeys, ...heWinIdx.filter((i) => !dropped.has(i)).map((i) => heKey(heRows[i]))];
      const balDup = dedupeWalletCreditsAgainstWins(remainingWins, heBalIdx.map((i) => heKey(heRows[i])));
      heBalIdx.forEach((i, k) => { if (balDup.has(k)) dropped.add(i); });
      for (let i = 0; i < heRows.length; i++) {
        const h = heRows[i];
        if (dropped.has(i)) continue;
        const key = `he_${h.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        wins.push({
          id: h.id,
          accountId: h.account_id || '',
          accountNickname: h.nickname || `BigoUser_${h.bigo_id || ''}`,
          accountBigoId: h.bigo_id || '',
          accountAvatar: h.acc_avatar || '/logo.png',
          roomId: '0',
          broadcasterName: h.description || 'Wallet Balance Verified',
          actId: h.id,
          prizeAmount: Number(h.amount || 0),
          prizeCurrency: h.currency || 'DIAMONDS',
          wonAt: (h.event_time instanceof Date ? h.event_time.toISOString() : h.event_time) || new Date().toISOString(),
          source: h.source || 'bigo_wallet_verified',
          verificationStatus: 'WALLET_DELTA_VERIFIED',
          historyType: h.type,
        });
      }
    } catch (_) {}
    return wins;
  }

  async getRewardIntelligence(filters: { from?: string; to?: string; accountId?: string; actId?: string } = {}): Promise<any> {
    if (!this.pool) {
      return { success: false, message: 'MariaDB not configured' };
    }
    const whereAttempts: string[] = [];
    const paramsAttempts: any[] = [];
    if (filters.accountId) {
      whereAttempts.push('(a.account_id = ? OR a.bigo_id = ?)');
      paramsAttempts.push(filters.accountId, filters.accountId);
    }
    if (filters.actId) {
      whereAttempts.push('a.act_id = ?');
      paramsAttempts.push(filters.actId);
    }
    if (filters.from) {
      whereAttempts.push('a.recorded_at >= ?');
      paramsAttempts.push(new Date(filters.from));
    }
    if (filters.to) {
      const to = new Date(filters.to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(filters.to)) to.setUTCDate(to.getUTCDate() + 1);
      whereAttempts.push('a.recorded_at < ?');
      paramsAttempts.push(to);
    }
    const wA = whereAttempts.length ? `WHERE ${whereAttempts.join(' AND ')}` : '';

    const [[roomStats]]: any = await this.pool.query(
      `SELECT COUNT(DISTINCT r.act_id) AS total_unique_lotteries,
              SUM(CASE WHEN r.ends_at IS NOT NULL AND r.ends_at < NOW() THEN 1 ELSE 0 END) AS ended_lotteries
         FROM participation_rooms r`
    );
    const [[attStats]]: any = await this.pool.query(
      `SELECT COUNT(*) AS total_records,
              COALESCE(SUM(a.status = 'ENTERED'), 0) AS condition_acks,
              COALESCE(SUM(a.status = 'FAILED'), 0) AS failed_attempts,
              COALESCE(SUM(a.status = 'SKIPPED'), 0) AS skipped_attempts,
              COALESCE(SUM(a.status = 'NOT_ATTEMPTED'), 0) AS not_attempted
         FROM participation_attempts a ${wA}`,
      paramsAttempts
    );

    const whereHe: string[] = ["h.direction = 'IN'", "h.type IN ('BALANCE_IN', 'LOTTERY_WIN')", 'h.amount > 0'];
    const paramsHe: any[] = [];
    if (filters.accountId) {
      whereHe.push('(h.account_id = ? OR h.bigo_id = ?)');
      paramsHe.push(filters.accountId, filters.accountId);
    }
    if (filters.from) {
      whereHe.push('h.event_time >= ?');
      paramsHe.push(new Date(filters.from));
    }
    if (filters.to) {
      const to = new Date(filters.to);
      if (/^\d{4}-\d{2}-\d{2}$/.test(filters.to)) to.setUTCDate(to.getUTCDate() + 1);
      whereHe.push('h.event_time < ?');
      paramsHe.push(to);
    }
    const [heWins]: any = await this.pool.query(
      `SELECT h.account_id, h.bigo_id, h.nickname, h.amount, h.currency, DATE(h.event_time) AS day_str
         FROM history_events h WHERE ${whereHe.join(' AND ')} ORDER BY h.event_time DESC`,
      paramsHe
    );
    const [lrRows]: any = await this.pool.query(
      `SELECT status, COUNT(*) AS cnt, COALESCE(SUM(prize_amount), 0) AS amt
         FROM lottery_results GROUP BY status`
    );
    const [[walletSnap]]: any = await this.pool.query(
      `SELECT COUNT(*) AS accounts_total,
              SUM(CASE WHEN diamonds > 0 THEN 1 ELSE 0 END) AS accounts_with_diamonds,
              COALESCE(SUM(diamonds), 0) AS total_diamonds_snapshot,
              COALESCE(SUM(beans), 0) AS total_beans_snapshot
         FROM accounts`
    );
    const [condTypes]: any = await this.pool.query(
      `SELECT COALESCE(NULLIF(SUBSTRING_INDEX(r.condition_label, ':', 1), ''), 'Unknown') AS cond_type,
              COUNT(DISTINCT r.act_id) AS lotteries,
              COALESCE(SUM(a.status = 'ENTERED'), 0) AS acks
         FROM participation_rooms r LEFT JOIN participation_attempts a ON a.act_id = r.act_id
        GROUP BY cond_type ORDER BY lotteries DESC LIMIT 12`
    );

    let verifiedWinsLr = 0, verifiedLossesLr = 0, lrDiamonds = 0;
    for (const r of lrRows) {
      if (r.status === 'WON' || r.status === 'COMPLETED') {
        verifiedWinsLr += Number(r.cnt || 0);
        lrDiamonds += Number(r.amt || 0);
      } else if (r.status === 'LOST') {
        verifiedLossesLr += Number(r.cnt || 0);
      }
    }

    const heDiamonds = heWins.filter((w: any) => (w.currency || 'DIAMONDS') === 'DIAMONDS').reduce((s: number, w: any) => s + Number(w.amount || 0), 0);
    const totalCreditedDiamonds = Math.max(lrDiamonds, heDiamonds);
    const verifiedWins = Math.max(verifiedWinsLr, heWins.length);
    const verifiedLosses = verifiedLossesLr; // Never infer losses from missing notifications
    const verifiedCompletedEntries = verifiedWins + verifiedLosses;
    const totalLotteries = Number(roomStats.total_unique_lotteries || 0);
    const endedLotteries = Number(roomStats.ended_lotteries || 0);
    const resultsUnavailable = Math.max(0, endedLotteries - verifiedWinsLr - verifiedLossesLr);
    const conditionAcks = Number(attStats.condition_acks || 0);
    const totalAttemptRows = Number(attStats.total_records || 0);
    const attemptedOrResolved = totalAttemptRows - Number(attStats.not_attempted || 0);
    const entryVerificationCoverage = totalAttemptRows > 0 ? Number((attemptedOrResolved / totalAttemptRows).toFixed(4)) : 0;

    const observedWinRate = verifiedCompletedEntries > 0
      ? Number((verifiedWins / verifiedCompletedEntries).toFixed(4))
      : null;
    const avgRewardPerCompletedEntry = verifiedCompletedEntries > 0
      ? Number((totalCreditedDiamonds / verifiedCompletedEntries).toFixed(2))
      : null;

    const rewardsByAccountMap: Record<string, any> = {};
    const rewardsByDayMap: Record<string, any> = {};
    for (const w of heWins) {
      const ak = w.account_id || w.bigo_id || 'unknown';
      if (!rewardsByAccountMap[ak]) {
        rewardsByAccountMap[ak] = { accountId: w.account_id, bigoId: w.bigo_id, nickname: w.nickname, diamonds: 0, wins: 0 };
      }
      rewardsByAccountMap[ak].diamonds += Number(w.amount || 0);
      rewardsByAccountMap[ak].wins += 1;

      const d = w.day_str instanceof Date ? w.day_str.toISOString().slice(0, 10) : String(w.day_str || '').slice(0, 10);
      if (d) {
        if (!rewardsByDayMap[d]) rewardsByDayMap[d] = { day: d, diamonds: 0, wins: 0 };
        rewardsByDayMap[d].diamonds += Number(w.amount || 0);
        rewardsByDayMap[d].wins += 1;
      }
    }

    return {
      success: true,
      totalUniqueLotteries: totalLotteries,
      endedLotteries,
      conditionAcknowledgments: conditionAcks,
      failedAttempts: Number(attStats.failed_attempts || 0),
      skippedAttempts: Number(attStats.skipped_attempts || 0),
      notAttempted: Number(attStats.not_attempted || 0),
      entryVerificationCoverage,
      verifiedCompletedEntries,
      verifiedWins,
      verifiedLosses,
      resultsUnavailable,
      totalRewardsCreditedDiamonds: totalCreditedDiamonds,
      observedWinRate,
      averageVerifiedRewardPerCompletedEntry: avgRewardPerCompletedEntry,
      walletSnapshot: {
        accountsTotal: Number(walletSnap.accounts_total || 0),
        accountsWithDiamonds: Number(walletSnap.accounts_with_diamonds || 0),
        totalDiamonds: Number(walletSnap.total_diamonds_snapshot || 0),
        totalBeans: Number(walletSnap.total_beans_snapshot || 0),
      },
      rewardsByAccount: Object.values(rewardsByAccountMap).sort((a: any, b: any) => b.diamonds - a.diamonds).slice(0, 50),
      rewardsByDay: Object.values(rewardsByDayMap).sort((a: any, b: any) => b.day.localeCompare(a.day)),
      rewardsByLotteryType: condTypes.map((c: any) => ({
        lotteryType: c.cond_type,
        lotteries: Number(c.lotteries || 0),
        conditionAcknowledgments: Number(c.acks || 0),
      })),
      dataCoverageLimitation:
        'Condition acknowledgments (PCS_RoomLotteryFinishCondRes resCode=200) do not prove final draw outcomes. Missing PSC_RoomLotteryPrizeNotify events are counted as RESULTS_UNAVAILABLE rather than inferred losses. Wallet snapshot reflects cumulative historical balances across accounts, while history_events tracks newly verified balance deltas.',
    };
  }
}
