/**
 * Release 8a (defect 12): the real database status for /api/system/health.
 *
 * The old report claimed "PostgreSQL Schema & Encrypted State Storage: CONNECTED / LIVE_VERIFIED, latencyMs 2", all
 * hard-coded; the platform uses MariaDB (mariadbSync.ts) and never imports `pg`. This pings the MariaDB pool that
 * MariaDbSyncService already owns (SELECT 1, 2 s timeout, result cached 10 s so the unauthenticated health route
 * cannot hammer the DB). No pool means NOT_CONFIGURED, never CONNECTED.
 */
import { MariaDbSyncService } from './mariadbSync';

export interface DbPingResult {
  engine: 'MariaDB';
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  checkedAt: string;
  error: string | null;
}

const CACHE_MS = 10_000;
let cached: { at: number; result: DbPingResult } | null = null;

/** `poolOverride` is a test hook: undefined -> use MariaDbSyncService's pool; null -> not configured. */
export async function pingMariaDb(poolOverride?: { query: (sql: string) => Promise<any> } | null): Promise<DbPingResult> {
  const now = Date.now();
  if (poolOverride === undefined && cached && now - cached.at < CACHE_MS) return cached.result;
  const pool = poolOverride !== undefined ? poolOverride : ((MariaDbSyncService.getInstance() as any).pool ?? null);
  let result: DbPingResult;
  if (!pool) {
    result = { engine: 'MariaDB', configured: false, connected: false, latencyMs: null, checkedAt: new Date(now).toISOString(), error: null };
  } else {
    const t0 = Date.now();
    try {
      await Promise.race([
        pool.query('SELECT 1'),
        new Promise((_, reject) => setTimeout(() => reject(new Error('ping timeout (2000 ms)')), 2000).unref?.()),
      ]);
      result = { engine: 'MariaDB', configured: true, connected: true, latencyMs: Date.now() - t0, checkedAt: new Date().toISOString(), error: null };
    } catch (e: any) {
      result = { engine: 'MariaDB', configured: true, connected: false, latencyMs: null, checkedAt: new Date().toISOString(), error: String(e?.code || e?.message || 'ping failed').slice(0, 120) };
    }
  }
  if (poolOverride === undefined) cached = { at: now, result };
  return result;
}

/** The `services.database` entry of the health report, built only from an actual ping result. */
export function databaseHealthEntry(p: DbPingResult) {
  return {
    name: 'MariaDB mirror database',
    status: p.connected ? 'CONNECTED' : (p.configured ? 'DISCONNECTED' : 'NOT CONFIGURED'),
    externalStatus: p.connected ? 'LOCAL_BACKEND_ONLINE' : 'DATA_UNAVAILABLE',
    source: p.configured ? 'mysql2 pool (DB_HOST/DB_NAME) SELECT 1' : null,
    latencyMs: p.latencyMs,
    lastCheckedAt: p.checkedAt,
    details: p.connected
      ? `MariaDB answered SELECT 1 in ${p.latencyMs} ms. Primary runtime state remains store_state.json; MariaDB is the mirror.`
      : (p.configured ? `MariaDB ping failed: ${p.error}` : 'MariaDB mirror not configured (DB_HOST/DB_USER unset); no database ping possible.'),
  } as const;
}
