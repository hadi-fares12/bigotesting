/**
 * MariaDB persistence mirror (additive).
 *
 * The in-memory DataStore + store_state.json remain the primary runtime state.
 * This service mirrors accounts, wallet balances, lottery history and settings
 * into MariaDB on a fixed interval so all data is also saved in a real database
 * (which the laptop then pulls into its own local MariaDB for offline backup).
 *
 * If MariaDB is not configured or unreachable, it logs a warning and the
 * platform keeps running exactly as before.
 */
import mysql from 'mysql2/promise';
import { DataStore } from './store';
import { CredentialVault } from './credentialVault';
import { balanceForDbUpsert } from './balanceFallback';
import { BALANCE_FIELDS, isKnownBalance, mergeSessionDataBalances, mergeWalletBalanceSnapshot } from './balancePreservation';
import { isHiddenFixture } from './accountRetention';

export interface MariaDbStatus {
  enabled: boolean;
  connected: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  accountsSynced: number;
  syncCount: number;
}

export function resolveLastVerifiedAtDate(account: any): Date | null {
  for (const raw of [account?.sessionVerifiedAt, account?.lastVerifiedAt]) {
    if (raw === null || raw === undefined || raw === '') continue;
    const d = raw instanceof Date ? raw : new Date(raw);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

export class MariaDbSyncService {
  private static instance: MariaDbSyncService;
  private pool: mysql.Pool | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private status: MariaDbStatus = {
    enabled: false,
    connected: false,
    lastSyncAt: null,
    lastError: null,
    accountsSynced: 0,
    syncCount: 0,
  };

  static getInstance(): MariaDbSyncService {
    if (!this.instance) this.instance = new MariaDbSyncService();
    return this.instance;
  }

  getStatus(): MariaDbStatus {
    return { ...this.status };
  }

  start(intervalMs = 60_000) {
    const host = process.env.DB_HOST;
    const user = process.env.DB_USER;
    if (!host || !user) {
      console.warn('[MariaDB] DB_HOST/DB_USER not set - MariaDB mirror disabled.');
      return;
    }
    this.pool = mysql.createPool({
      host,
      port: process.env.DB_PORT ? parseInt(process.env.DB_PORT) : 3306,
      user,
      password: process.env.DB_PASSWORD || '',
      database: process.env.DB_NAME || 'bigogreedy',
      charset: 'utf8mb4',
      waitForConnections: true,
      connectionLimit: 5,
    });
    this.status.enabled = true;
    // Restore any missing accounts from MariaDB immediately on boot, then mirror continuously
    setTimeout(() => this.restoreMissingAccountsFromDb().then(() => this.syncNow()).catch(() => {}), 5_000);
    this.timer = setInterval(() => this.syncNow().catch(() => {}), intervalMs);
    console.log(`[MariaDB] Mirror & Restore enabled -> ${host}/${process.env.DB_NAME || 'bigogreedy'} every ${intervalMs / 1000}s`);
  }

  async restoreMissingAccountsFromDb(): Promise<number> {
    if (!this.pool) return 0;
    const store = DataStore.getInstance() as any;
    let restored = 0;
    let hydratedBalances = 0;
    try {
      const conn = await this.pool.getConnection();
      try {
        const [rows]: any = await conn.query('SELECT id, phone_number, bigo_id, nickname, avatar, password, wallet_code, connection_status, auth_state, diamonds, beans, session_data FROM accounts');
        if (Array.isArray(rows)) {
          for (const r of rows) {
            if (!r.id) continue;
            const existing = store.accounts.get(r.id);
            if (!existing) {
              let parsed: any = {};
              try { if (r.session_data) parsed = JSON.parse(r.session_data); } catch {}
              if (r.password || parsed.accountPassword || r.wallet_code || parsed.walletCode) {
                CredentialVault.getInstance().fillMissingCredentials(r.id, {
                  accountPassword: r.password || parsed.accountPassword || null,
                  walletCode: r.wallet_code || parsed.walletCode || null,
                  walletCodeSource: r.wallet_code ? 'MARIADB_VAULT' : null,
                });
              }
              const acc = {
                ...parsed,
                id: r.id,
                localAccountId: r.id,
                userSuppliedPhone: r.phone_number || parsed.userSuppliedPhone || '',
                bigoId: r.bigo_id || parsed.bigoId || '',
                serverVerifiedBigoId: r.bigo_id || parsed.serverVerifiedBigoId || null,
                displayName: r.nickname || parsed.displayName || r.id,
                avatarUrl: r.avatar || parsed.avatarUrl || '',
                connectionStatus: 'RESTORED_UNVERIFIED',
                authState: r.auth_state || parsed.authState || 'NOT_AUTHENTICATED',
                linkdAuthenticated: false,
                isSessionValid: false,
                isAuthorized: false,
                authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED',
                linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
                diamonds: typeof r.diamonds === 'number' ? r.diamonds : (typeof parsed.diamonds === 'number' ? parsed.diamonds : null),
                beans: typeof r.beans === 'number' ? r.beans : (typeof parsed.beans === 'number' ? parsed.beans : null),
              };
              store.accounts.set(r.id, store.reconcileAccountRecord(acc));
              restored++;
            } else {
              for (const field of BALANCE_FIELDS) {
                if (isKnownBalance(existing[field]) || !isKnownBalance(r[field])) continue;
                existing[field] = r[field];
                existing.balanceFallback = { ...existing.balanceFallback, [field]: r[field] };
                hydratedBalances++;
              }
              // Hydrate password & walletCode from MariaDB into encrypted CredentialVault (never onto public store.accounts)
              if (r.password || r.wallet_code) {
                CredentialVault.getInstance().fillMissingCredentials(r.id, {
                  accountPassword: r.password || null,
                  walletCode: r.wallet_code || null,
                  walletCodeSource: r.wallet_code ? 'MARIADB_VAULT' : null,
                });
              }
            }
          }
          if (restored > 0) {
            console.log(`[MariaDB] Restored ${restored} account(s) from MariaDB into runtime store.`);
          }
        }
      } finally {
        conn.release();
      }
      // 2026-12-08 persistence-integrity fix: this heal was, until now, memory-only - nothing ever
      // wrote it back to secure_storage/store_state.json, so a short-lived boot (process restarted
      // before any unrelated login/wallet-poll activity happened to call persistStateToDisk() on its
      // own) lost the heal completely and the exact same accounts went missing-from-disk again next
      // boot, repeating indefinitely. Persisting immediately here, right after the in-memory heal
      // completes and the DB connection is released, closes that gap: the next boot's
      // restoreStateFromDisk() now loads a JSON snapshot that already has these accounts, so
      // restoreMissingAccountsFromDb() finds nothing left to restore. persistStateToDisk() always
      // serializes whatever is in `store.accounts` et al. at the moment it is called - since nothing
      // else in this process ever writes store_state.json except this same method, there is no
      // mechanism by which this call could overwrite a fresher on-disk snapshot with a staler
      // in-memory one; and persistStateToDisk()'s own reentrancy guard (see store.ts) prevents this
      // call from ever interleaving with another in-flight write.
      if (restored > 0 || hydratedBalances > 0) {
        store.persistStateToDisk();
      }
    } catch (e: any) {
      console.warn(`[MariaDB] Startup restore notice: ${e.message}`);
    }
    return restored;
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async syncNow(): Promise<MariaDbStatus> {
    if (!this.pool || this.running) return this.getStatus();
    this.running = true;
    const store = DataStore.getInstance() as any;
    try {
      const conn = await this.pool.getConnection();
      try {
        // 0. Hydrate any missing passwords/walletCodes from MariaDB into CredentialVault (never onto public store.accounts).
        // Release 7: fill EMPTY vault slots only. MariaDB is not a credential source of truth: before this fix every sync
        // overwrote the vault with the DB value, which reverted a provider-confirmed password change within 60 s.
        try {
          const [credRows]: any = await conn.query('SELECT id, password, wallet_code FROM accounts WHERE (password IS NOT NULL AND password != "") OR (wallet_code IS NOT NULL AND wallet_code != "")');
          if (Array.isArray(credRows)) {
            for (const cr of credRows) {
              if (!store.accounts.has(cr.id)) continue;
              CredentialVault.getInstance().fillMissingCredentials(cr.id, {
                accountPassword: cr.password || null,
                walletCode: cr.wallet_code || null,
                walletCodeSource: cr.wallet_code ? 'MARIADB_VAULT' : null,
              });
            }
          }
        } catch {}

        // 1. Accounts (batched upsert; session_data is strictly sanitized without plaintext secrets)
        // Release 8.1 (G3): session_data used to be written with session_data=VALUES(session_data) and no COALESCE, so a
        // null in-memory balance replaced the numbers in the JSON every 30 s. Its diamonds/beans are now merged with the
        // DB balance columns (read here; if this read fails the sync stops before writing anything).
        const [balRows]: any = await conn.query('SELECT id, diamonds, beans FROM accounts');
        // Release 8.1 QA: a result that is not a row list counts as a failed read (no blind session_data write).
        if (!Array.isArray(balRows)) throw new Error('accounts balance read returned no row list; nothing written this cycle');
        const dbBalances = new Map<string, { diamonds: unknown; beans: unknown }>();
        for (const br of balRows) if (br && br.id) dbBalances.set(String(br.id), { diamonds: br.diamonds, beans: br.beans });
        const vault = CredentialVault.getInstance();
        // Release 8.1 QA: a hidden fixture record (never a real account; see accountRetention.ts) is not mirrored.
        const accounts: any[] = Array.from((store.accounts as Map<string, any>).values()).filter((a) => !isHiddenFixture(a));
        const rows = accounts.map((a) => {
          const clean = vault.extractAndStripSecrets(a);
          const upsertDiamonds = balanceForDbUpsert(clean, 'diamonds');
          const upsertBeans = balanceForDbUpsert(clean, 'beans');
          const sessionData = mergeSessionDataBalances(clean, { diamonds: upsertDiamonds, beans: upsertBeans }, dbBalances.get(String(clean.id)));
          const rawPhone = String(clean.userSuppliedPhone || clean.phoneNumber || '').trim();
          const unmaskedPhone = rawPhone && !rawPhone.includes('*') ? rawPhone : null;
          return [
            clean.id,
            unmaskedPhone,
            clean.bigoId || clean.serverVerifiedBigoId || clean.claimedBigoId || null,
            clean.displayName || clean.serverVerifiedNickname || clean.nickname || null,
            clean.avatarUrl || clean.serverVerifiedAvatar || null,
            // Release 8B (L9): never write a plaintext password to MariaDB. New rows get NULL; on update the column
            // is not touched at all (see the ON DUPLICATE KEY clause), so no plaintext is (re)written and no existing
            // value is erased by the sync. Clearing existing values is the owner's separate, backed-up step
            // (release8b/proposal_null_db_passwords.sql). The encrypted CredentialVault is the source of truth.
            null,
            vault.getWalletCode(clean.id) || null,
            clean.connectionStatus || 'DISCONNECTED',
            clean.authState || 'UNAUTHENTICATED',
            clean.isAuthorized ? 1 : 0,
            clean.isSessionValid ? 1 : 0,
            clean.lbsAuthenticated ? 1 : 0,
            clean.linkdAuthenticated ? 1 : 0,
            // release4 F3: NULL (keep the stored value) for a balance that is still the missing-balance
            // fallback; a provider-reported number, including a real 0, is written as before.
            upsertDiamonds,
            upsertBeans,
            typeof clean.sessionExpiresAt === 'number' ? clean.sessionExpiresAt : 0,
            resolveLastVerifiedAtDate(clean),
            JSON.stringify(sessionData),
          ];
        });
        const BATCH = 200;
        for (let i = 0; i < rows.length; i += BATCH) {
          const chunk = rows.slice(i, i + BATCH);
          await conn.query(
            `INSERT INTO accounts (
               id, phone_number, bigo_id, nickname, avatar, password, wallet_code, connection_status, auth_state,
               is_authorized, is_session_valid, lbs_authenticated, linkd_authenticated, diamonds, beans,
               session_expires_at, last_verified_at, session_data
             )
             VALUES ?
             ON DUPLICATE KEY UPDATE
               phone_number=COALESCE(NULLIF(VALUES(phone_number), ''), phone_number),
               bigo_id=COALESCE(NULLIF(VALUES(bigo_id), ''), bigo_id),
               nickname=COALESCE(NULLIF(VALUES(nickname), ''), nickname),
               avatar=COALESCE(NULLIF(VALUES(avatar), ''), avatar),
               wallet_code=COALESCE(NULLIF(VALUES(wallet_code), ''), wallet_code),
               connection_status=VALUES(connection_status),
               auth_state=VALUES(auth_state),
               is_authorized=VALUES(is_authorized),
               is_session_valid=VALUES(is_session_valid),
               lbs_authenticated=VALUES(lbs_authenticated),
               linkd_authenticated=VALUES(linkd_authenticated),
               diamonds=COALESCE(VALUES(diamonds), diamonds),
               beans=COALESCE(VALUES(beans), beans),
               session_expires_at=VALUES(session_expires_at),
               last_verified_at=COALESCE(VALUES(last_verified_at), last_verified_at),
               session_data=VALUES(session_data)`,
            [chunk]
          );
        }

        // 2. Lottery history -> lottery_participations (one row per archived event)
        const history: any[] = Array.isArray(store.lotteryHistory) ? store.lotteryHistory : [];
        const lotRows = history
          .filter((b) => b && (b.id || b.actId))
          .map((b) => [
            String(b.id || b.actId),
            String(b.accountId || store.currentAccountId || 'ALL'),
            String(b.roomId || ''),
            b.broadcasterId ? String(b.broadcasterId) : null,
            b.actId ? String(b.actId) : null,
            typeof b.cond === 'number' ? b.cond : 0,
            String(b.status || 'UNKNOWN'),
            b.createdAt ? new Date(b.createdAt) : null,
            b.closedAt ? new Date(b.closedAt) : null,
            String(b.participationStatus || 'PENDING'),
            typeof b.prizeAmount === 'number' ? b.prizeAmount : (typeof b.prizeNum === 'number' ? b.prizeNum : 0),
            typeof b.prizeType === 'number' ? b.prizeType : 0,
          ]);
        if (lotRows.length) {
          await conn.query(
            `INSERT INTO lottery_participations (id, account_id, room_id, broadcaster_id, act_id, cond, status,
               entered_at, confirmed_at, result, prize_amount, prize_type)
             VALUES ?
             ON DUPLICATE KEY UPDATE status=VALUES(status), confirmed_at=VALUES(confirmed_at), result=VALUES(result),
               prize_amount=VALUES(prize_amount)`,
            [lotRows]
          );
        }

        // 3. Snapshots of the remaining state sections (wallets, ledger, groups, settings)
        // Release 8.1 (G3): store_walletBalances keeps the last numeric balance of every entry. The previous mirror is
        // read first; if it cannot be read, this cycle does not write store_walletBalances at all.
        const currentWallets: Array<[string, any]> = Array.from((store.walletBalances as Map<string, any>)?.entries?.() || []);
        let walletSnapshot: Array<[string, any]> | undefined;
        try {
          const [prevRows]: any = await conn.query("SELECT value_data FROM system_settings WHERE key_name='store_walletBalances'");
          let previous: unknown = null;
          const raw = Array.isArray(prevRows) && prevRows.length > 0 ? prevRows[0].value_data : null;
          if (raw !== null && raw !== undefined && raw !== '') {
            previous = JSON.parse(typeof raw === 'string' ? raw : String(raw));
          }
          walletSnapshot = mergeWalletBalanceSnapshot(currentWallets, previous).entries;
        } catch (e: any) {
          walletSnapshot = undefined;
          console.warn(`[MariaDB] store_walletBalances not written this cycle (previous mirror unreadable): ${e?.message || e}`);
        }
        const snapshots: Record<string, any> = {
          ...(walletSnapshot ? { store_walletBalances: walletSnapshot } : {}),
          store_rewardLedger: store.rewardLedger || [],
          store_lotteryHistory: history,
          store_groups: store.groups ? Array.from(store.groups instanceof Map ? store.groups.entries() : store.groups) : [],
          store_userSettings: store.userSettings || null,
          store_autoParticipateConfig: store.autoParticipateConfig || null,
        };
        for (const [k, v] of Object.entries(snapshots)) {
          await conn.query(
            'INSERT INTO system_settings (key_name, value_data) VALUES (?, ?) ON DUPLICATE KEY UPDATE value_data=VALUES(value_data)',
            [k, JSON.stringify(v)]
          );
        }

        this.status.connected = true;
        this.status.lastError = null;
        this.status.accountsSynced = rows.length;
        this.status.lastSyncAt = new Date().toISOString();
        this.status.syncCount++;
      } finally {
        conn.release();
      }
    } catch (err: any) {
      this.status.connected = false;
      this.status.lastError = err?.message || String(err);
      console.warn(`[MariaDB] Sync warning: ${this.status.lastError}`);
    } finally {
      this.running = false;
    }
    return this.getStatus();
  }
}
