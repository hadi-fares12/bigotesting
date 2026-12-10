/**
 * R7 incident reproduction (offline): a Node restart + Java reporting every vaulted session as
 * SESSION_RESTORED_UNVERIFIED + the 2-minute refreshLiveBalances() pass => every known balance becomes null.
 *
 * Real code paths exercised: DataStore constructor -> restoreStateFromDisk() (store.ts ~530-588),
 * syncAccountsWithJava() (store.ts ~1817), reconcileAccountRecord() (store.ts ~627), refreshLiveBalances()
 * (store.ts ~2232) -> refreshAccountBalances() (store.ts ~2020), persistStateToDisk().
 * Stubs (no network): JavaServiceClient.getAccounts, PhoneAuthWorker.verifyStoredSessionUpstream,
 * ProfileResolver.fetchLiveUserInfo / discoverOfficialLiveRooms.
 *
 * T1 (W1, the incident): numbers must survive restart + Java restored-unverified + refresh pass.
 * T2 (gap G1): a Java context with diamonds:null must not wipe a known Node balance in syncAccountsWithJava().
 */
import { describe, it as nodeIt, before, after } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';

delete process.env.DB_HOST;
delete process.env.DB_USER;

let failures = 0;
function it(name: string, fn: () => any) {
  return nodeIt(name, async () => {
    try { await fn(); } catch (e: any) { failures++; console.error(`FAIL ${name}: ${e && e.message}`); throw e; }
  });
}

const N = 12;
const ids = Array.from({ length: N }, (_, i) => `local_acc_99_${String(1000 + i)}`);
const bigo = (i: number) => String(900000100 + i);
const DIAMONDS = (i: number) => (i % 3 === 0 ? 0 : 10 + i);   // includes real zeros
const BEANS = (i: number) => (i % 4 === 0 ? 0 : 1 + i);

// Persisted store as it looked before the deploy: numeric balances, and (like the 288 survivors) verified flags.
function writeFixtureStore(cwd: string) {
  const dir = path.join(cwd, 'secure_storage');
  fs.mkdirSync(dir, { recursive: true });
  const accounts = ids.map((id, i) => [id, {
    id, localAccountId: id, bigoId: bigo(i), serverVerifiedBigoId: bigo(i), claimedBigoId: bigo(i), uid: 900000100 + i,
    displayName: `Fixture ${i}`, avatarUrl: '', authType: 'MOBILE', source: 'JAVA_MOBILE_AUTH',
    authState: 'AUTHENTICATED_MOBILE', connectionStatus: 'LINKD_AUTHENTICATED',
    lbsAuthenticated: true, linkdAuthenticated: true, userCenterAuthenticated: true, isSessionValid: true, isAuthorized: true,
    authenticationSessionStatus: 'AUTHENTICATED_VERIFIED', linkdConnectionStatus: 'CONNECTED_VERIFIED',
    sessionExpiresAt: '2026-12-16T00:00:00.000Z', lastVerifiedAt: '2026-12-08T12:00:00.000Z',
    diamonds: DIAMONDS(i), beans: BEANS(i),
  }]);
  fs.writeFileSync(path.join(dir, 'store_state.json'), JSON.stringify({ accounts, savedAt: '2026-12-09T10:36:59.303Z' }));
}

// What Java returns right after its own restart (AccountContext.toMap with a RESTORED_UNVERIFIED registry record).
function javaRestoredContexts(nullDiamondsFor: Set<string> = new Set()) {
  return {
    status: 'SUCCESS',
    accounts: ids.map((id, i) => ({
      accountId: id, localAccountId: id, bigoId: bigo(i), serverVerifiedBigoId: bigo(i), uid: 900000100 + i,
      isAuthorized: true, isSessionValid: true, sessionExpiresAt: Date.parse('2026-12-16T00:00:00Z'),
      diamonds: nullDiamondsFor.has(id) ? null : DIAMONDS(i), beans: nullDiamondsFor.has(id) ? null : BEANS(i),
      connectionStatus: 'SESSION_RESTORED_UNVERIFIED', authState: 'AUTHENTICATED_MOBILE',
      authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
      sessionVerificationState: 'RESTORED_UNVERIFIED', latestAttemptResCode: 200,
      lbsAuthenticated: true, linkdAuthenticated: true, userCenterAuthenticated: true,
    })),
  };
}

describe('R7 incident: restart + restored-unverified + refresh pass', () => {
  let store: any;
  let java: any;
  let javaResponse: any = null;

  before(() => {
    writeFixtureStore(process.cwd());
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { JavaServiceClient } = require('../services/javaServiceClient');
    java = JavaServiceClient.getInstance();
    java.getAccounts = async () => javaResponse;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PhoneAuthWorker } = require('../services/phoneAuthWorker');
    PhoneAuthWorker.verifyStoredSessionUpstream = async () => ({ valid: false, expired: false });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { ProfileResolver } = require('../services/profileResolver');
    ProfileResolver.fetchLiveUserInfo = async () => null;
    ProfileResolver.discoverOfficialLiveRooms = async () => ({ status: 'NOT_VERIFIED', source: 'stub', verifiedAt: new Date().toISOString(), rooms: [] });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { DataStore } = require('../services/store');
    store = DataStore.getInstance(); // constructor -> restoreStateFromDisk() of the fixture (NODE_ENV=test: no upstream init)
  });

  after(() => {
    console.log(`R7 incident summary: failures=${failures}`);
    setTimeout(() => process.exit(failures > 0 ? 1 : (process.exitCode ?? 0)), 300);
  });

  function persistedCounts() {
    store.persistStateToDisk();
    const s = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'secure_storage', 'store_state.json'), 'utf8'));
    const acc: any[] = s.accounts.map((e: any) => e[1]).filter((a: any) => ids.includes(a.id));
    return {
      accounts: acc.length,
      diamondsNull: acc.filter(a => typeof a.diamonds !== 'number').length,
      beansNull: acc.filter(a => typeof a.beans !== 'number').length,
      flagged: acc.filter(a => a.userCenterAuthenticated || a.linkdAuthenticated).length,
    };
  }

  it('T1 restart: restored accounts + Java restored-unverified + one refresh pass keep every known balance', async () => {
    const afterRestore = persistedCounts();
    console.log('after restoreStateFromDisk:', JSON.stringify(afterRestore));
    javaResponse = javaRestoredContexts();
    await store.syncAccountsWithJava();
    const afterSync = persistedCounts();
    console.log('after syncAccountsWithJava (Java restored-unverified):', JSON.stringify(afterSync));
    await store.refreshLiveBalances();
    const afterRefresh = persistedCounts();
    console.log('after refreshLiveBalances:', JSON.stringify(afterRefresh));
    assert.strictEqual(afterRefresh.accounts, N, 'all fixture accounts still present');
    assert.strictEqual(afterRefresh.diamondsNull, 0, `diamonds nulled for ${afterRefresh.diamondsNull}/${N} accounts`);
    assert.strictEqual(afterRefresh.beansNull, 0, `beans nulled for ${afterRefresh.beansNull}/${N} accounts`);
    for (let i = 0; i < N; i++) {
      const a = store.accounts.get(ids[i]);
      assert.strictEqual(a.diamonds, DIAMONDS(i), `diamonds of fixture ${i} unchanged`);
      assert.strictEqual(a.beans, BEANS(i), `beans of fixture ${i} unchanged`);
    }
  });

  it('T2 gap G1: a Java context with diamonds:null does not wipe a known Node balance (syncAccountsWithJava)', async () => {
    const victim = ids[1];
    store.accounts.get(victim).diamonds = DIAMONDS(1); // independent of T1's outcome
    const before = store.accounts.get(victim).diamonds;
    assert.strictEqual(typeof before, 'number', 'precondition: numeric before sync');
    javaResponse = javaRestoredContexts(new Set([victim]));
    await store.syncAccountsWithJava();
    const a = store.accounts.get(victim);
    console.log(`T2: diamonds before=${before} after=${a.diamonds} beans after=${a.beans}`);
    assert.strictEqual(a.diamonds, before, 'Java null must not replace a known number');
  });
});
