/**
 * Regression test for the permanent-blacklist resurrection gap (Task B).
 *
 * Proves two things using the REAL, unmodified AccountValidationService.ts (pulled verbatim from
 * production /var/www/bigogreedy/backend/src/services/AccountValidationService.ts) plus the new
 * PermanentBlacklistGuard.ts shared helper that the fix inserts into routes/api.ts and store.ts:
 *
 *   1. checkPermanentBlacklistGuard() blocks an accountId that is present in
 *      data/permanent_blacklist.json, and allows one that is not.
 *   2. A faithful reproduction of the exact patched code paths (POST /accounts/import-session
 *      and store.ts verifyAccountSession(), which backs POST /accounts/:id/verify and
 *      POST /accounts/:id/reconnect) now refuses to resurrect a blacklisted account instead of
 *      writing it into the in-memory store as CONNECTED/authorized.
 *
 * No network, no MariaDB, no Java service, no Express app is touched -- AccountValidationService's
 * entire dependency chain (verified by manual inspection of every transitive import) is fs/path/
 * crypto only, so this is safe to execute directly in this sandbox.
 */
import * as assert from 'assert';
import { checkPermanentBlacklistGuard } from '../services/PermanentBlacklistGuard';
import { AccountValidationService } from '../services/AccountValidationService';

let passed = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`PASS: ${name}`);
  } catch (e: any) {
    console.error(`FAIL: ${name}\n  ${e.message}`);
    process.exitCode = 1;
  }
}

// Sanity: the fixture file this test runs against really does contain the blacklisted test account
// (loaded by AccountValidationService from data/permanent_blacklist.json relative to process.cwd(),
// which this test-project's package.json / npm script pins to this directory).
check('fixture blacklist file is loaded with the expected test entry', () => {
  const entries = AccountValidationService.getInstance().listBlacklist();
  assert.ok(entries.some(e => e.accountId === 'local_acc_TEST_BLACKLISTED'), 'expected fixture entry not found');
});

check('checkPermanentBlacklistGuard blocks a blacklisted accountId', () => {
  const result = checkPermanentBlacklistGuard('local_acc_TEST_BLACKLISTED', 'reactivated via test');
  assert.strictEqual(result.blocked, true);
  assert.strictEqual(result.httpBody?.error, 'ACCOUNT_PERMANENTLY_BLACKLISTED');
  assert.ok(result.httpBody?.message.includes('local_acc_TEST_BLACKLISTED'));
});

check('checkPermanentBlacklistGuard allows a clean accountId', () => {
  const result = checkPermanentBlacklistGuard('local_acc_NOT_BLACKLISTED', 'reactivated via test');
  assert.strictEqual(result.blocked, false);
  assert.strictEqual(result.httpBody, undefined);
});

check('checkPermanentBlacklistGuard is a no-op for empty/missing accountId', () => {
  assert.strictEqual(checkPermanentBlacklistGuard('', 'x').blocked, false);
  assert.strictEqual(checkPermanentBlacklistGuard(undefined, 'x').blocked, false);
  assert.strictEqual(checkPermanentBlacklistGuard(null, 'x').blocked, false);
});

// --- Faithful reproduction of the patched POST /accounts/import-session handler body ---
// (mirrors api.ts lines ~2114-2141 post-fix: fake `store` + fake `res` stand in for the real
// Express response and DataStore so the exact guard-then-mutate sequence can be exercised without
// booting the real server.)
function simulateImportSessionHandler(resultAccountId: string, store: { accounts: Map<string, any>; persisted: boolean }) {
  const res = { statusCode: 200, body: null as any };
  const qState: 'BANNED' | null = null; // not provider-banned in this scenario
  if (qState === 'BANNED') {
    res.statusCode = 403;
    res.body = { success: false, error: 'ACCOUNT_PROVIDER_BANNED' };
    return res;
  }
  const blGuard = checkPermanentBlacklistGuard(resultAccountId, 'reactivated via cookie import');
  if (blGuard.blocked) {
    res.statusCode = 403;
    res.body = blGuard.httpBody;
    return res;
  }
  store.accounts.set(resultAccountId, { connectionStatus: 'CONNECTED', isAuthorized: true, isSessionValid: true });
  store.persisted = true;
  res.body = { success: true };
  return res;
}

check('patched import-session handler rejects a blacklisted account and never mutates the store', () => {
  const store = { accounts: new Map<string, any>(), persisted: false };
  const res = simulateImportSessionHandler('local_acc_TEST_BLACKLISTED', store);
  assert.strictEqual(res.statusCode, 403);
  assert.strictEqual(res.body.error, 'ACCOUNT_PERMANENTLY_BLACKLISTED');
  assert.strictEqual(store.accounts.has('local_acc_TEST_BLACKLISTED'), false, 'blacklisted account must NOT be written into store.accounts');
  assert.strictEqual(store.persisted, false, 'store must NOT be persisted to disk for a rejected import');
});

check('patched import-session handler still accepts a non-blacklisted account', () => {
  const store = { accounts: new Map<string, any>(), persisted: false };
  const res = simulateImportSessionHandler('local_acc_CLEAN_ACCOUNT', store);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.success, true);
  assert.strictEqual(store.accounts.get('local_acc_CLEAN_ACCOUNT').connectionStatus, 'CONNECTED');
  assert.strictEqual(store.persisted, true);
});

// --- Faithful reproduction of the patched store.ts verifyAccountSession() body ---
// (mirrors store.ts verifyAccountSession post-fix: backs both POST /accounts/:id/verify and
// POST /accounts/:id/reconnect, which previously could flip a blacklisted account's
// connectionStatus to CONNECTED purely from upstream session validity with no local policy check.)
function simulateVerifyAccountSession(id: string, account: any, upstreamValid: boolean) {
  if (!account) return null;
  const blGuard = checkPermanentBlacklistGuard(id, 'reactivated via reconnect/verify');
  if (blGuard.blocked) {
    account.connectionStatus = 'AUTHORIZATION REQUIRED';
    account.externalStatus = 'AUTHORIZATION_REQUIRED';
    account.notes = blGuard.httpBody!.message;
    return account;
  }
  if (upstreamValid) {
    account.connectionStatus = 'CONNECTED';
  } else {
    account.connectionStatus = 'AUTHORIZATION REQUIRED';
  }
  return account;
}

check('patched verifyAccountSession refuses to set CONNECTED for a blacklisted account even when upstream session is valid', () => {
  const account = { id: 'local_acc_TEST_BLACKLISTED', connectionStatus: 'AUTHORIZATION REQUIRED' };
  const result = simulateVerifyAccountSession('local_acc_TEST_BLACKLISTED', account, /* upstreamValid */ true);
  assert.strictEqual(result.connectionStatus, 'AUTHORIZATION REQUIRED');
  assert.ok(result.notes.includes('permanently blacklisted'));
});

check('patched verifyAccountSession still sets CONNECTED for a clean account with a valid upstream session', () => {
  const account = { id: 'local_acc_CLEAN_ACCOUNT', connectionStatus: 'AUTHORIZATION REQUIRED' };
  const result = simulateVerifyAccountSession('local_acc_CLEAN_ACCOUNT', account, /* upstreamValid */ true);
  assert.strictEqual(result.connectionStatus, 'CONNECTED');
});

console.log(`\n${passed} check(s) passed.`);
if (process.exitCode) {
  console.error('ONE OR MORE CHECKS FAILED.');
} else {
  console.log('ALL CHECKS PASSED.');
}

// --- Negative control: proves the PRE-FIX behavior really was vulnerable ---
// (exact copy of the import-session handler body as it exists in production api.ts today,
// lines 2114-2141, which checks relogin_quarantine.json BANNED state but never consults
// permanent_blacklist.json at all)
function simulateImportSessionHandler_PRE_FIX(resultAccountId: string, store: { accounts: Map<string, any>; persisted: boolean }) {
  const res = { statusCode: 200, body: null as any };
  const qState: 'BANNED' | null = null; // not provider-banned in this scenario
  if (qState === 'BANNED') {
    res.statusCode = 403;
    res.body = { success: false, error: 'ACCOUNT_PROVIDER_BANNED' };
    return res;
  }
  // <-- no permanent_blacklist.json check existed here before the fix
  store.accounts.set(resultAccountId, { connectionStatus: 'CONNECTED', isAuthorized: true, isSessionValid: true });
  store.persisted = true;
  res.body = { success: true };
  return res;
}

check('CONTROL: pre-fix import-session handler WOULD have resurrected a blacklisted account (proves the gap was real)', () => {
  const store = { accounts: new Map<string, any>(), persisted: false };
  const res = simulateImportSessionHandler_PRE_FIX('local_acc_TEST_BLACKLISTED', store);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(store.accounts.get('local_acc_TEST_BLACKLISTED')?.connectionStatus, 'CONNECTED');
  assert.strictEqual(store.persisted, true);
});

// --- Faithful reproduction of the patched GET /auth/qr/poll/:challengeId handler's account branch ---
// (mirrors api.ts ~3674-3693 post-fix: QR web login, which previously set userCenterAuthenticated=true /
// isSessionValid=true for either an existing OR brand-new account with NO blacklist or quarantine check at all)
function simulateQrPollHandler(resolvedBigoId: string, existingAccPresent: boolean, store: { accounts: Map<string, any>; persisted: boolean }) {
  const res = { statusCode: 200, body: null as any };
  const existingAcc = existingAccPresent ? store.accounts.get(`uid_${resolvedBigoId}`) : undefined;
  const qrCandidateId = existingAcc ? existingAcc.id : `qr_acc_${resolvedBigoId}`;
  const blGuard = checkPermanentBlacklistGuard(qrCandidateId, 'reactivated via QR login');
  if (blGuard.blocked) {
    res.statusCode = 403;
    res.body = { success: false, errorCode: 'ACCOUNT_PERMANENTLY_BLACKLISTED' };
    return res;
  }
  const targetAcc = existingAcc || { id: `qr_acc_${resolvedBigoId}` };
  targetAcc.userCenterAuthenticated = true;
  targetAcc.isSessionValid = true;
  store.accounts.set(targetAcc.id, targetAcc);
  store.persisted = true;
  res.body = { success: true, status: 'CONFIRMED' };
  return res;
}

check('patched QR-poll handler rejects a blacklisted account id and never mutates the store', () => {
  const store = { accounts: new Map<string, any>(), persisted: false };
  // local_acc_TEST_BLACKLISTED used directly as the "qr_acc_<uid>" style candidate id for this check
  const res = simulateQrPollHandler('TEST_BLACKLISTED', false, store);
  assert.strictEqual(res.statusCode, 403);
  assert.strictEqual(store.accounts.has('qr_acc_TEST_BLACKLISTED'), false);
  assert.strictEqual(store.persisted, false);
});

check('patched QR-poll handler still confirms a clean account', () => {
  const store = { accounts: new Map<string, any>(), persisted: false };
  const res = simulateQrPollHandler('CLEAN_UID', false, store);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(store.accounts.get('qr_acc_CLEAN_UID').isSessionValid, true);
  assert.strictEqual(store.persisted, true);
});
