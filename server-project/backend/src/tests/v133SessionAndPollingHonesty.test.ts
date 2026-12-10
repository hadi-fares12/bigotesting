/**
 * V133 — SESSION, MARIADB & QUARANTINE HONESTY REGRESSION SUITE
 *
 * Verifies:
 * 1. relogin_quarantine.json BANNED -> PROVIDER_RESTRICTED and KICKED -> REAUTH_REQUIRED.
 * 2. mariadbSync maps sessionVerifiedAt -> last_verified_at and never defaults missing status to LINKD_AUTHENTICATED.
 * 3. autoRelogin skips BANNED accounts and resolves credentials via CredentialVault.
 * 4. /api/accounts?compact=1 preserves sessionVerificationState, sessionVerifiedAt, quarantineState,
 *    effectiveAccountStatus, and top-level statusSummary without exposing passwords or tokens.
 *
 * Run: $env:NODE_ENV='test'; npx ts-node src/tests/v133SessionAndPollingHonesty.test.ts
 */
import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import apiRouter from '../routes/api';
import { DataStore } from '../services/store';
import { JavaServiceClient } from '../services/javaServiceClient';
import { CredentialVault } from '../services/credentialVault';
import { MariaDbSyncService, resolveLastVerifiedAtDate } from '../services/mariadbSync';
import { AutoReloginService } from '../services/autoRelogin';
import {
  clearQuarantineCache,
  loadQuarantineMap,
  getAccountQuarantineState,
  resolveSessionVerificationState,
  computeEffectiveAccountStatus,
  assertAccountOperationAllowed,
} from '../services/reloginQuarantine';
import { BigoAccount } from '../types';

const store = DataStore.getInstance();
const javaClient = JavaServiceClient.getInstance();
const vault = CredentialVault.getInstance();

const ACC_VERIFIED = 'local_acc_v133_verified';
const ACC_RESTORED = 'local_acc_v133_restored';
const ACC_BANNED = 'local_acc_v133_banned';
const ACC_KICKED = 'local_acc_v133_kicked';
const ACC_DB_RESTORE = 'local_acc_v133_db_restore';

let server: http.Server;
let baseUrl = '';
let tempDir = '';
let tempQuarantineFile = '';
const prevQuarantineEnv = process.env.RELOGIN_QUARANTINE_FILE;

const origGetAccounts = javaClient.getAccounts.bind(javaClient);
const origReloginAccount = javaClient.reloginAccount.bind(javaClient);
const origPersistStateToDisk = store.persistStateToDisk.bind(store);
const origVaultPersistToDisk = (vault as any).persistToDisk.bind(vault);

let origAccountsSnapshot: Map<string, BigoAccount> = new Map();
let origVaultSecretsSnapshot: Map<string, any> = new Map();

function makeSyntheticAccount(
  id: string,
  bigoId: string,
  overrides: Record<string, any> = {}
): BigoAccount {
  return {
    id,
    localAccountId: id,
    bigoId,
    serverVerifiedBigoId: bigoId,
    displayName: `V133 ${id}`,
    avatarUrl: '/logo.png',
    connectionStatus: 'LINKD_AUTHENTICATED',
    authState: 'AUTHENTICATED_MOBILE',
    lbsAuthenticated: true,
    linkdAuthenticated: true,
    isAuthorized: true,
    isSessionValid: true,
    permissions: ['ALL'],
    tokenProvided: true,
    userCenterAuthenticated: false,
    diamonds: 10,
    beans: 5,
    ...overrides,
  } as any;
}

async function httpJson(routePath: string): Promise<{ status: number; data: any }> {
  const res = await fetch(`${baseUrl}${routePath}`);
  const data = await res.json();
  return { status: res.status, data };
}

function seedIsolatedFixtures(): void {
  // Isolate in-memory store.accounts (NEVER persists to disk)
  store.accounts.clear();
  store.accounts.set(
    ACC_VERIFIED,
    makeSyntheticAccount(ACC_VERIFIED, '933000001', {
      sessionVerificationState: 'VERIFIED',
      sessionVerifiedAt: '2026-12-06T21:30:00.000Z',
    })
  );
  store.accounts.set(
    ACC_RESTORED,
    makeSyntheticAccount(ACC_RESTORED, '933000002', {
      sessionVerificationState: 'RESTORED_UNVERIFIED',
      sessionVerifiedAt: null,
    })
  );
  store.accounts.set(
    ACC_BANNED,
    makeSyntheticAccount(ACC_BANNED, '933000003', {
      sessionVerificationState: 'RESTORED_UNVERIFIED',
      sessionVerifiedAt: null,
      linkdAuthenticated: false,
    })
  );
  store.accounts.set(
    ACC_KICKED,
    makeSyntheticAccount(ACC_KICKED, '933000004', {
      sessionVerificationState: 'RESTORED_UNVERIFIED',
      sessionVerifiedAt: null,
      linkdAuthenticated: false,
    })
  );

  // Isolate in-memory CredentialVault (NEVER persists to disk)
  (vault as any).secrets.clear();
  vault.setCredentials(ACC_KICKED, {
    accountPassword: 'REDACTED_CONFIGURE_LOCALLY',
    walletCode: '999888',
  });
  vault.setCredentials(ACC_VERIFIED, {
    accountPassword: 'REDACTED_CONFIGURE_LOCALLY',
    walletCode: '111222',
  });

  process.env.RELOGIN_QUARANTINE_FILE = tempQuarantineFile;
  clearQuarantineCache();
}

describe('V133 — Session, MariaDB & Quarantine Honesty', () => {
  before(async () => {
    // Prevent ANY disk mutation of store_state.json or account_credentials.enc during tests
    store.persistStateToDisk = () => {};
    (vault as any).persistToDisk = () => {};

    // Snapshot any pre-existing in-memory accounts & vault secrets (e.g., 1,102 production accounts)
    origAccountsSnapshot = new Map(store.accounts);
    origVaultSecretsSnapshot = new Map((vault as any).secrets);

    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v133_quarantine_'));
    tempQuarantineFile = path.join(tempDir, 'relogin_quarantine.json');
    fs.writeFileSync(
      tempQuarantineFile,
      JSON.stringify(
        {
          [ACC_BANNED]: {
            accountId: ACC_BANNED,
            quarantinedState: 'BANNED',
            reasonCode: 2,
            account_ban_status: 1,
          },
          [ACC_KICKED]: {
            accountId: ACC_KICKED,
            quarantinedState: 'KICKED',
            reasonCode: 1,
          },
        },
        null,
        2
      ),
      'utf8'
    );

    seedIsolatedFixtures();

    const app = express();
    app.use(express.json());
    app.use('/api', apiRouter);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}/api`;
        resolve();
      });
    });
  });

  beforeEach(() => {
    seedIsolatedFixtures();
  });

  after(async () => {
    javaClient.getAccounts = origGetAccounts;
    javaClient.reloginAccount = origReloginAccount;

    // Restore original in-memory accounts & vault secrets without touching disk
    store.accounts.clear();
    for (const [k, v] of origAccountsSnapshot.entries()) {
      store.accounts.set(k, v);
    }
    (vault as any).secrets.clear();
    for (const [k, v] of origVaultSecretsSnapshot.entries()) {
      (vault as any).secrets.set(k, v);
    }

    store.persistStateToDisk = origPersistStateToDisk;
    (vault as any).persistToDisk = origVaultPersistToDisk;

    if (prevQuarantineEnv === undefined) {
      delete process.env.RELOGIN_QUARANTINE_FILE;
    } else {
      process.env.RELOGIN_QUARANTINE_FILE = prevQuarantineEnv;
    }
    clearQuarantineCache();
    try {
      if (tempDir && fs.existsSync(tempDir)) {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    } catch {}
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    setTimeout(() => process.exit(0), 150);
  });

  it('1. relogin_quarantine.json maps BANNED -> PROVIDER_RESTRICTED and KICKED -> REAUTH_REQUIRED', () => {
    const qMap = loadQuarantineMap(tempQuarantineFile);
    assert.strictEqual(qMap.get(ACC_BANNED), 'BANNED');
    assert.strictEqual(qMap.get(ACC_KICKED), 'KICKED');
    assert.strictEqual(qMap.get(ACC_VERIFIED), undefined);

    const bannedState = getAccountQuarantineState({ id: ACC_BANNED }, qMap);
    const kickedState = getAccountQuarantineState({ id: ACC_KICKED }, qMap);
    assert.strictEqual(bannedState, 'BANNED');
    assert.strictEqual(kickedState, 'KICKED');

    // BANNED always maps to PROVIDER_RESTRICTED even if sessionVerificationState is VERIFIED
    assert.strictEqual(computeEffectiveAccountStatus('VERIFIED', bannedState), 'PROVIDER_RESTRICTED');
    assert.strictEqual(computeEffectiveAccountStatus('RESTORED_UNVERIFIED', bannedState), 'PROVIDER_RESTRICTED');
    // KICKED maps to REAUTH_REQUIRED
    assert.strictEqual(computeEffectiveAccountStatus('RESTORED_UNVERIFIED', kickedState), 'REAUTH_REQUIRED');
    // Unquarantined VERIFIED -> AUTHENTICATED_VERIFIED; RESTORED_UNVERIFIED / UNVERIFIED -> SESSION_STORED_UNVERIFIED
    assert.strictEqual(computeEffectiveAccountStatus('VERIFIED', null), 'AUTHENTICATED_VERIFIED');
    assert.strictEqual(computeEffectiveAccountStatus('RESTORED_UNVERIFIED', null), 'SESSION_STORED_UNVERIFIED');
    assert.strictEqual(computeEffectiveAccountStatus('UNVERIFIED', null), 'SESSION_STORED_UNVERIFIED');
    assert.strictEqual(resolveSessionVerificationState({}), 'UNVERIFIED');
  });

  it('2. mariadbSync maps sessionVerifiedAt -> last_verified_at and never defaults missing status to LINKD_AUTHENTICATED', async () => {
    // 2a. Timestamp resolution unit checks
    const tsIso = '2026-12-06T21:42:42.000Z';
    const d1 = resolveLastVerifiedAtDate({ sessionVerifiedAt: tsIso, lastVerifiedAt: '2026-12-01T00:00:00.000Z' });
    assert.ok(d1 instanceof Date);
    assert.strictEqual(d1!.toISOString(), tsIso);

    const dFallback = resolveLastVerifiedAtDate({ sessionVerifiedAt: null, lastVerifiedAt: '2026-12-05T10:00:00.000Z' });
    assert.ok(dFallback instanceof Date);
    assert.strictEqual(dFallback!.toISOString(), '2026-12-05T10:00:00.000Z');

    const dInvalid = resolveLastVerifiedAtDate({ sessionVerifiedAt: 'not-a-date', lastVerifiedAt: '' });
    assert.strictEqual(dInvalid, null);

    // 2b. Mock pool for MariaDbSyncService.restoreMissingAccountsFromDb & syncNow
    const dbService = MariaDbSyncService.getInstance() as any;
    const prevPool = dbService.pool;
    const capturedQueries: Array<{ sql: string; params: any }> = [];

    dbService.pool = {
      getConnection: async () => ({
        query: async (sql: string, params?: any) => {
          capturedQueries.push({ sql, params });
          if (sql.includes('SELECT id, phone_number')) {
            return [[
              {
                id: ACC_DB_RESTORE,
                phone_number: '+10000000001',
                bigo_id: '933000099',
                nickname: 'RestoredBlankRow',
                avatar: '',
                password: null,
                wallet_code: null,
                connection_status: null,
                auth_state: null,
                diamonds: 0,
                beans: 0,
                session_data: '{}',
              },
            ]];
          }
          return [[]];
        },
        release: () => {},
      }),
    };

    try {
      store.accounts.delete(ACC_DB_RESTORE);
      const restoredCount = await dbService.restoreMissingAccountsFromDb();
      assert.strictEqual(restoredCount, 1);

      const restoredAcc = store.accounts.get(ACC_DB_RESTORE) as any;
      assert.ok(restoredAcc, 'Missing account should be restored from DB');
      assert.notStrictEqual(restoredAcc.connectionStatus, 'LINKD_AUTHENTICATED', 'Must NEVER fabricate LINKD_AUTHENTICATED');
      assert.notStrictEqual(restoredAcc.authState, 'AUTHENTICATED_MOBILE', 'Must NEVER fabricate AUTHENTICATED_MOBILE');
      assert.strictEqual(restoredAcc.authState, 'NOT_AUTHENTICATED');
      assert.strictEqual(restoredAcc.linkdAuthenticated, false);

      // Verify syncNow writes sessionVerifiedAt into last_verified_at column (index 16)
      await dbService.syncNow();
      const insertAccountsCalls = capturedQueries.filter((q) => q.sql.includes('INSERT INTO accounts'));
      assert.ok(insertAccountsCalls.length >= 1, 'syncNow should execute INSERT INTO accounts');
      const allUpsertRows: any[][] = insertAccountsCalls.flatMap((q) => (q.params?.[0] as any[][]) || []);
      assert.strictEqual(allUpsertRows.length, 5, 'Isolated fixture set + restored DB row should upsert exactly 5 rows');
      const verifiedRow = allUpsertRows.find((r) => r[0] === ACC_VERIFIED);
      assert.ok(verifiedRow, 'Verified account should be present in upsert batch');
      assert.ok(verifiedRow![16] instanceof Date, 'last_verified_at must be a Date derived from sessionVerifiedAt');
      assert.strictEqual((verifiedRow![16] as Date).toISOString(), '2026-12-06T21:30:00.000Z');

      const restoredRow = allUpsertRows.find((r) => r[0] === ACC_RESTORED);
      assert.ok(restoredRow);
      assert.strictEqual(restoredRow![16], null, 'Unverified account with null timestamps must write NULL');
    } finally {
      dbService.pool = prevPool;
      store.accounts.delete(ACC_DB_RESTORE);
    }
  });

  // V135 test correction (autoRelogin.ts is unchanged):
  // The old version expected the KICKED fixture to be auto-relogged. Current autoRelogin.ts:241-243
  // deliberately skips BOTH quarantined BANNED and KICKED accounts ("Never retry confirmed BANNED or
  // KICKED quarantined accounts automatically"), and subtests 6/7 of this same suite assert KICKED is
  // blocked (REAUTH_REQUIRED). The old Java fixture also gave KICKED latestAttemptResCode=401, which
  // needsRelogin() treats as terminal, so the expectation could never hold. The BANNED assertion
  // always passed: there was no safety bug. The test now (a) gives BANNED/KICKED a NON-terminal Java
  // state so only the quarantine filter can exclude them, (b) checks vault password resolution on a
  // non-quarantined account, and (c) stubs reconnect + saveState so it never touches the network or
  // the real data/connection_recovery_state.json (attempts.clear() + saveState() used to be able to
  // overwrite it).
  it('3. autoRelogin skips quarantined BANNED/KICKED accounts and resolves credentials via CredentialVault', async () => {
    const ACC_VAULT = 'local_acc_v133_vault_eligible';
    const reloginCalls: Array<{ accountId: string; phoneNumber?: string; password?: string }> = [];

    store.accounts.set(ACC_VAULT, makeSyntheticAccount(ACC_VAULT, '933000005', {
      sessionVerificationState: 'RESTORED_UNVERIFIED', sessionVerifiedAt: null, linkdAuthenticated: false,
    }));
    vault.setCredentials(ACC_VAULT, { accountPassword: 'REDACTED_CONFIGURE_LOCALLY', walletCode: '333444' });

    const origSyncAccountsWithJava = store.syncAccountsWithJava.bind(store);
    const origCallJava = javaClient.callJava.bind(javaClient);
    store.syncAccountsWithJava = async () => {};
    javaClient.getAccounts = async () => ({
      accounts: [
        { accountId: ACC_VERIFIED, linkdAuthenticated: true, latestAttemptResCode: 200 },
        { accountId: ACC_RESTORED, linkdAuthenticated: true, latestAttemptResCode: 200 },
        // Non-terminal Java state: only the quarantine filter can keep these two out.
        { accountId: ACC_BANNED, linkdAuthenticated: false },
        { accountId: ACC_KICKED, linkdAuthenticated: false },
        { accountId: ACC_VAULT, linkdAuthenticated: false },
      ],
    });
    // Linkd /reconnect has no cached session -> fall through to the vault-password relogin path.
    (javaClient as any).callJava = async (p: string, o?: any) => {
      if (p === '/internal/accounts/reconnect') return { success: false, reason: 'NO_CACHED_LBS_SESSION' };
      return origCallJava(p, o);
    };
    javaClient.reloginAccount = async (payload: any) => {
      reloginCalls.push(payload);
      return { success: true, linkdAuthenticated: true, account: { linkdAuthenticated: true } };
    };

    // No plaintext password on the public store objects
    for (const id of [ACC_KICKED, ACC_VAULT]) {
      const obj = store.accounts.get(id) as any;
      delete obj.accountPassword;
      delete obj.password;
    }

    const autoRelogin = AutoReloginService.getInstance() as any;
    const origLoadCreatedPhonesByUid = autoRelogin.loadCreatedPhonesByUid.bind(autoRelogin);
    const origSaveState = autoRelogin.saveState;
    const prevAttempts = new Map(autoRelogin.attempts);
    const prevGlobalPause = autoRelogin.globalPausedUntil;
    const prevLbsAt = autoRelogin._lastLbsReloginAt;
    autoRelogin.loadCreatedPhonesByUid = () => new Map<string, string>();
    autoRelogin.saveState = () => {};
    autoRelogin.running = false;
    autoRelogin.globalPausedUntil = 0;
    autoRelogin._lastLbsReloginAt = 0;
    autoRelogin.attempts.clear();

    try {
      await autoRelogin.tick();
    } finally {
      store.syncAccountsWithJava = origSyncAccountsWithJava;
      (javaClient as any).callJava = origCallJava;
      autoRelogin.loadCreatedPhonesByUid = origLoadCreatedPhonesByUid;
      autoRelogin.saveState = origSaveState;
      autoRelogin.attempts = prevAttempts;
      autoRelogin.globalPausedUntil = prevGlobalPause;
      autoRelogin._lastLbsReloginAt = prevLbsAt;
      store.accounts.delete(ACC_VAULT);
    }

    assert.strictEqual(reloginCalls.find((c) => c.accountId === ACC_BANNED), undefined, 'BANNED account must NEVER be auto-relogged');
    assert.strictEqual(reloginCalls.find((c) => c.accountId === ACC_KICKED), undefined, 'KICKED (quarantined) account must NOT be auto-relogged');

    const vaultCall = reloginCalls.find((c) => c.accountId === ACC_VAULT);
    assert.ok(vaultCall, 'Non-quarantined disconnected account should be eligible for relogin');
    assert.strictEqual(vaultCall!.password, 'v133_secret_vault_password', 'autoRelogin must resolve password from CredentialVault');
  });

  it('4. /api/accounts?compact=1 preserves sessionVerificationState, quarantineState & statusSummary without leaking secrets', async () => {
    // Prevent /api/accounts from overwriting our synthetic store accounts from live Java
    javaClient.getAccounts = async () => null as any;

    const { status, data } = await httpJson('/accounts?compact=1&page=1&limit=2');
    assert.strictEqual(status, 200);
    assert.ok(data.statusSummary, 'Top-level statusSummary must be present on /api/accounts');
    assert.strictEqual(
      data.statusSummary.verifiedLive +
        data.statusSummary.storedUnverified +
        data.statusSummary.reauthRequired +
        data.statusSummary.restricted,
      data.statusSummary.total,
      'statusSummary buckets must sum exactly to total'
    );
    assert.strictEqual(data.statusSummary.total, 4, 'Isolated store must contain exactly 4 fixture accounts');
    assert.strictEqual(data.statusSummary.verifiedLive, 1, 'statusSummary.verifiedLive must count ACC_VERIFIED');
    assert.strictEqual(data.statusSummary.storedUnverified, 1, 'statusSummary.storedUnverified must count ACC_RESTORED');
    assert.strictEqual(data.statusSummary.reauthRequired, 1, 'statusSummary.reauthRequired must count ACC_KICKED');
    assert.strictEqual(data.statusSummary.restricted, 1, 'statusSummary.restricted must count ACC_BANNED');

    // Fetch all compact accounts (unpaginated) to inspect each synthetic fixture
    const allRes = await httpJson('/accounts?compact=1');
    assert.strictEqual(allRes.status, 200);
    const byId = new Map<string, any>(allRes.data.accounts.map((a: any) => [a.id, a]));

    const v = byId.get(ACC_VERIFIED);
    assert.ok(v);
    assert.strictEqual(v.sessionVerificationState, 'VERIFIED');
    assert.strictEqual(v.sessionVerifiedAt, '2026-12-06T21:30:00.000Z');
    assert.strictEqual(v.quarantineState, null);
    assert.strictEqual(v.effectiveAccountStatus, 'AUTHENTICATED_VERIFIED');

    const r = byId.get(ACC_RESTORED);
    assert.ok(r);
    assert.strictEqual(r.sessionVerificationState, 'RESTORED_UNVERIFIED');
    assert.strictEqual(r.sessionVerifiedAt, null);
    assert.strictEqual(r.quarantineState, null);
    assert.strictEqual(r.effectiveAccountStatus, 'SESSION_STORED_UNVERIFIED');

    const b = byId.get(ACC_BANNED);
    assert.ok(b);
    assert.strictEqual(b.quarantineState, 'BANNED');
    assert.strictEqual(b.effectiveAccountStatus, 'PROVIDER_RESTRICTED');

    const k = byId.get(ACC_KICKED);
    assert.ok(k);
    assert.strictEqual(k.quarantineState, 'KICKED');
    assert.strictEqual(k.effectiveAccountStatus, 'REAUTH_REQUIRED');

    // Security check: no secrets/passwords/tokens exposed in compact payload
    const serialized = JSON.stringify(allRes.data.accounts);
    assert.ok(!serialized.includes('v133_secret_kicked_password'), 'Must not leak CredentialVault password');
    assert.ok(!serialized.includes('v133_secret_verified_password'), 'Must not leak CredentialVault password');
    for (const acc of [v, r, b, k]) {
      assert.strictEqual(acc.password, undefined);
      assert.strictEqual(acc.accountPassword, undefined);
      assert.strictEqual(acc.walletCode, undefined);
      assert.strictEqual(acc.payPassword, undefined);
      assert.strictEqual(acc.sessionCookie, undefined);
      assert.strictEqual(acc.serviceToken, undefined);
    }
  });

  it('5. GET /api/accounts/:id/credentials returns truthful non-503 metadata without exposing secrets', async () => {
    const prevAdminToken = process.env.ADMIN_TOKEN;
    delete process.env.ADMIN_TOKEN;
    try {
      const verifiedRes = await httpJson(`/accounts/${encodeURIComponent(ACC_VERIFIED)}/credentials`);
      assert.strictEqual(verifiedRes.status, 200, 'Must never return 503 when ADMIN_TOKEN is unset');
      assert.strictEqual(verifiedRes.data.success, true);
      assert.strictEqual(verifiedRes.data.accountId, ACC_VERIFIED);
      assert.strictEqual(verifiedRes.data.hasPassword, true);
      assert.strictEqual(verifiedRes.data.hasWalletCode, true);
      assert.strictEqual(verifiedRes.data.vaultAvailable, true);
      assert.strictEqual(verifiedRes.data.source, 'credential_vault');
      const serialized = JSON.stringify(verifiedRes.data);
      assert.ok(!serialized.includes('v133_secret_verified_password'), 'Must never expose plaintext password');
      assert.ok(!serialized.includes('111222'), 'Must never expose plaintext walletCode');
      assert.strictEqual(verifiedRes.data.password, undefined);
      assert.strictEqual(verifiedRes.data.accountPassword, undefined);
      assert.strictEqual(verifiedRes.data.walletCode, undefined);

      const emptyRes = await httpJson(`/accounts/${encodeURIComponent(ACC_RESTORED)}/credentials`);
      assert.strictEqual(emptyRes.status, 200);
      assert.strictEqual(emptyRes.data.hasPassword, false);
      assert.strictEqual(emptyRes.data.hasWalletCode, false);
      assert.strictEqual(emptyRes.data.vaultAvailable, true);
      assert.strictEqual(emptyRes.data.source, 'none');
    } finally {
      if (prevAdminToken !== undefined) process.env.ADMIN_TOKEN = prevAdminToken;
      else delete process.env.ADMIN_TOKEN;
    }
  });

  it('6. /api/bot/verify-accounts excludes quarantined BANNED/KICKED accounts from validCount', async () => {
    const { AutoBotManager } = await import('../services/AutoBotManager');
    (AutoBotManager.getInstance() as any).verifyCache = null;

    const { status, data } = await httpJson('/bot/verify-accounts');
    assert.strictEqual(status, 200);
    assert.strictEqual(typeof data.total, 'number');
    assert.strictEqual(typeof data.validCount, 'number');
    assert.strictEqual(typeof data.restrictedCount, 'number');
    assert.strictEqual(typeof data.reauthRequiredCount, 'number');

    const byId = new Map<string, any>(data.accounts.map((a: any) => [a.id, a]));
    const bannedAcc = byId.get(ACC_BANNED);
    const kickedAcc = byId.get(ACC_KICKED);
    const verifiedAcc = byId.get(ACC_VERIFIED);

    assert.ok(bannedAcc, 'BANNED fixture must be present in verify-accounts output');
    assert.strictEqual(bannedAcc.status, 'PROVIDER_RESTRICTED');
    assert.strictEqual(bannedAcc.quarantineState, 'BANNED');

    assert.ok(kickedAcc, 'KICKED fixture must be present in verify-accounts output');
    assert.strictEqual(kickedAcc.status, 'REAUTH_REQUIRED');
    assert.strictEqual(kickedAcc.quarantineState, 'KICKED');

    assert.ok(verifiedAcc, 'VERIFIED fixture must be present in verify-accounts output');
    assert.strictEqual(verifiedAcc.quarantineState, null);

    assert.ok(data.restrictedCount >= 1, 'restrictedCount must include BANNED account');
    assert.ok(data.reauthRequiredCount >= 1, 'reauthRequiredCount must include KICKED account');
    assert.strictEqual(typeof data.activeStoreCount, 'number', 'activeStoreCount must be present');
    assert.strictEqual(typeof data.historicalBotOnlyCount, 'number', 'historicalBotOnlyCount must be present');
    assert.strictEqual(
      data.activeStoreCount + data.historicalBotOnlyCount,
      data.total,
      'activeStoreCount + historicalBotOnlyCount must equal total'
    );
    assert.ok(
      data.validCount <= data.total - data.restrictedCount - data.reauthRequiredCount,
      'validCount must never include restricted or reauthRequired accounts'
    );
  });

  it('7. assertAccountOperationAllowed blocks BANNED/KICKED on operational routes & statusSummary includes all 9 counters', async () => {
    // 7a. Direct unit checks on assertAccountOperationAllowed()
    const bannedCheck = assertAccountOperationAllowed(ACC_BANNED);
    assert.strictEqual(bannedCheck.allowed, false);
    assert.strictEqual(bannedCheck.code, 'ACCOUNT_RESTRICTED');
    assert.strictEqual(bannedCheck.quarantineState, 'BANNED');
    assert.ok(bannedCheck.reason && bannedCheck.reason.includes('BANNED'));

    const kickedCheck = assertAccountOperationAllowed(ACC_KICKED);
    assert.strictEqual(kickedCheck.allowed, false);
    assert.strictEqual(kickedCheck.code, 'ACCOUNT_REAUTH_REQUIRED');
    assert.strictEqual(kickedCheck.quarantineState, 'KICKED');
    assert.ok(kickedCheck.reason && kickedCheck.reason.includes('kicked'));

    const cleanCheck = assertAccountOperationAllowed(ACC_VERIFIED);
    assert.strictEqual(cleanCheck.allowed, true);
    assert.strictEqual(cleanCheck.code, undefined);

    // 7b. Backend HTTP 403 enforcement on operational routes
    const postJson = (urlPath: string, body: Record<string, any>): Promise<{ status: number; data: any }> =>
      new Promise((resolve, reject) => {
        const payload = JSON.stringify(body);
        const url = new URL(`${baseUrl}${urlPath}`);
        const req = http.request(
          {
            hostname: url.hostname,
            port: url.port,
            path: url.pathname + url.search,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            },
          },
          (res) => {
            let raw = '';
            res.on('data', (c) => (raw += c));
            res.on('end', () => {
              try {
                resolve({ status: res.statusCode || 0, data: JSON.parse(raw) });
              } catch {
                resolve({ status: res.statusCode || 0, data: raw });
              }
            });
          }
        );
        req.on('error', reject);
        req.write(payload);
        req.end();
      });

    for (const [routePath, bodyBase] of [
      ['/room-manager/monitor/start', { roomId: 'room_test_123' }],
      ['/room-manager/chat/send', { roomId: 'room_test_123', message: 'hello' }],
      ['/gifts/send', { roomId: 'room_test_123', giftId: '1', quantity: 1 }],
    ] as const) {
      const bannedResp = await postJson(routePath, { ...bodyBase, accountId: ACC_BANNED });
      assert.strictEqual(bannedResp.status, 403, `${routePath} must return 403 for BANNED account`);
      assert.strictEqual(bannedResp.data.success, false);
      assert.strictEqual(bannedResp.data.error, 'ACCOUNT_RESTRICTED');
      assert.strictEqual(bannedResp.data.quarantineState, 'BANNED');

      const kickedResp = await postJson(routePath, { ...bodyBase, accountId: ACC_KICKED });
      assert.strictEqual(kickedResp.status, 403, `${routePath} must return 403 for KICKED account`);
      assert.strictEqual(kickedResp.data.success, false);
      assert.strictEqual(kickedResp.data.error, 'ACCOUNT_REAUTH_REQUIRED');
      assert.strictEqual(kickedResp.data.quarantineState, 'KICKED');
    }

    // 7c. Verify all 9 unified counters on GET /api/accounts?compact=1 statusSummary
    const verifiedAcc = store.accounts.get(ACC_VERIFIED);
    if (verifiedAcc) {
      (verifiedAcc as any).currentRoomAssociation = 'room_active_999';
    }
    const { status, data } = await httpJson('/accounts?compact=1');
    assert.strictEqual(status, 200);
    const s = data.statusSummary;
    assert.strictEqual(s.total, 4);
    assert.strictEqual(s.totalStored, 4);
    assert.strictEqual(s.verifiedLive, 1);
    assert.strictEqual(s.liveVerified, 1);
    assert.strictEqual(s.storedUnverified, 1);
    assert.strictEqual(s.sessionUnverified, 1);
    assert.strictEqual(s.reauthRequired, 1);
    assert.strictEqual(s.needsReauth, 1);
    assert.strictEqual(s.restricted, 1);
    assert.strictEqual(s.providerBanned, 1);
    assert.strictEqual(s.providerFrozen, 0);
    assert.strictEqual(s.recoveryPending, 0);
    assert.strictEqual(s.archived, 0);
    assert.strictEqual(s.connectedToRoom, 1);
  });
});
