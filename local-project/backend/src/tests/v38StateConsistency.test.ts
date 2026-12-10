import assert from 'assert';
import { DataStore } from '../services/store';
import { BigoAccount } from '../types';

async function runV38NodeTests() {
  console.log('================================================================================');
  console.log(' Testing BIGO LIVE V38 Node.js State Consistency & Reconciliation');
  console.log('================================================================================');

  const store = DataStore.getInstance();

  // Test 1: Rejection after previous verification must eliminate contradiction
  console.log('[Test 1] Testing rejection state reconciliation after prior verified identity...');
  const priorVerifiedAcc: BigoAccount = {
    id: 'local_acc_961_7279',
    localAccountId: 'local_acc_961_7279',
    userSuppliedPhone: '+961 700****279',
    claimedBigoId: '',
    serverVerifiedBigoId: '519501595',
    serverVerifiedNickname: 'BigoUser_519501595',
    serverVerifiedAvatar: null,
    isIdentityVerified: true,
    bigoId: '519501595',
    displayName: 'BigoUser_519501595',
    avatarUrl: '',
    connectionStatus: 'SERVER_REJECTED',
    lastVerifiedAt: '2026-11-10T12:00:00.000Z',
    sessionExpiresAt: null,
    permissions: ['read', 'lottery_view'],
    tokenProvided: false,
    authType: 'MOBILE',
    source: 'JAVA_MOBILE_AUTH',
    authState: 'SERVER_REJECTED',
    lbsAuthenticated: false,
    linkdAuthenticated: false,
    mobileSessionAuthenticated: false,
    mobileConnectionStatus: 'MOBILE_AUTHENTICATED', // Stale string from previous session!
    lotteryDirectoryAuthorized: false,
    participationAuthorized: false,
    drawParticipationStatus: 'NOT_AUTHORIZED',
    linkdGatewayStatus: 'NOT_ESTABLISHED',
    assignedGatewayCount: 0,
    directoryLifecycleStatus: 'DIRECTORY_AUTHORIZATION_REQUIRED'
  };

  const reconciled = store.reconcileAccountRecord(priorVerifiedAcc);

  // Assert historical identity is preserved
  assert.strictEqual(reconciled.serverVerifiedBigoId, '519501595', 'Historical serverVerifiedBigoId must be preserved');
  assert.strictEqual(reconciled.serverVerifiedNickname, 'BigoUser_519501595');
  assert.strictEqual(reconciled.isIdentityVerified, true);
  assert.strictEqual(reconciled.bigoId, '519501595');

  // Assert ZERO contradictory booleans/statuses
  assert.strictEqual(reconciled.lbsAuthenticated, false, 'lbsAuthenticated must be false after server rejection');
  assert.strictEqual(reconciled.linkdAuthenticated, false, 'linkdAuthenticated must be false after server rejection');
  assert.strictEqual(reconciled.mobileSessionAuthenticated, false);
  assert.strictEqual(reconciled.mobileConnectionStatus, 'SERVER_REJECTED', 'mobileConnectionStatus must NOT remain stale MOBILE_AUTHENTICATED');
  assert.strictEqual(reconciled.connectionStatus, 'SERVER_REJECTED');
  assert.strictEqual(reconciled.linkdGatewayStatus, 'NOT_ESTABLISHED');
  assert.strictEqual(reconciled.assignedGatewayCount, 0);
  assert.strictEqual(reconciled.authEvidenceSources?.lbsAuthenticated, 'UNAUTHENTICATED');
  assert.strictEqual(reconciled.authEvidenceSources?.linkdAuthenticated, 'UPSTREAM_LINKD_NOT_CONNECTED');
  assert.strictEqual(reconciled.authEvidenceSources?.participationAuthorized, 'NOT_AUTHORIZED');
  console.log('✓ Test 1 Passed: Historical identity preserved while all mobile authentication flags strictly reflect rejection.');

  // Test 2: Legacy browser import must not promote to mobile auth
  console.log('[Test 2] Testing legacy PHONE_BROWSER_LOGIN record reconciliation...');
  const legacyBrowserAcc: BigoAccount = {
    id: 'acc_browser_legacy_1',
    bigoId: '99887766',
    displayName: 'LegacyBrowserUser',
    avatarUrl: '',
    connectionStatus: 'CONNECTED',
    lastVerifiedAt: '2026-11-10T10:00:00.000Z',
    sessionExpiresAt: '2026-11-11T10:00:00.000Z',
    permissions: ['read'],
    tokenProvided: true,
    source: 'PHONE_BROWSER_LOGIN',
    authType: 'WEB_ONLY',
    userCenterAuthenticated: true,
    mobileSessionAuthenticated: true, // Stale bug in legacy record!
    lbsAuthenticated: true,           // Stale bug!
    linkdAuthenticated: true          // Stale bug!
  };

  const reconciledLegacy = store.reconcileAccountRecord(legacyBrowserAcc);
  assert.strictEqual(reconciledLegacy.webConnectionStatus, 'WEB_USERCENTER_AUTHENTICATED');
  assert.strictEqual(reconciledLegacy.lbsAuthenticated, false, 'Legacy browser record must NEVER have lbsAuthenticated');
  assert.strictEqual(reconciledLegacy.linkdAuthenticated, false, 'Legacy browser record must NEVER have linkdAuthenticated');
  assert.strictEqual(reconciledLegacy.mobileSessionAuthenticated, false);
  assert.strictEqual(reconciledLegacy.mobileConnectionStatus, 'UNATTESTED_TEE_REQUIRED');
  assert.strictEqual(reconciledLegacy.linkdGatewayStatus, 'NOT_ESTABLISHED');
  assert.strictEqual(reconciledLegacy.assignedGatewayCount, 0);
  console.log('✓ Test 2 Passed: Legacy browser login records safely isolated from mobile Linkd status.');

  // Test 3: Multi-account isolation in store
  console.log('[Test 3] Testing multi-account isolation in store...');
  store.accounts.set('acc_test_A', store.reconcileAccountRecord({
    id: 'acc_test_A',
    bigoId: 'user_A',
    displayName: 'User A',
    avatarUrl: '',
    connectionStatus: 'LBS_AUTHENTICATED',
    lastVerifiedAt: new Date().toISOString(),
    sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    permissions: ['read'],
    tokenProvided: false,
    authType: 'MOBILE',
    authState: 'LBS_AUTHENTICATED',
    lbsAuthenticated: true
  }));

  store.accounts.set('acc_test_B', store.reconcileAccountRecord({
    id: 'acc_test_B',
    bigoId: 'user_B',
    displayName: 'User B',
    avatarUrl: '',
    connectionStatus: 'SERVER_REJECTED',
    lastVerifiedAt: null,
    sessionExpiresAt: null,
    permissions: ['read'],
    tokenProvided: false,
    authType: 'MOBILE',
    authState: 'SERVER_REJECTED',
    lbsAuthenticated: false
  }));

  const accA = store.accounts.get('acc_test_A');
  const accB = store.accounts.get('acc_test_B');
  assert.ok(accA && accB);
  assert.strictEqual(accA.lbsAuthenticated, true);
  assert.strictEqual(accA.mobileConnectionStatus, 'LBS_AUTHENTICATED');
  assert.strictEqual(accB.lbsAuthenticated, false);
  assert.strictEqual(accB.mobileConnectionStatus, 'SERVER_REJECTED');
  console.log('✓ Test 3 Passed: Multi-account state transitions are strictly isolated.');

  // Clean up test accounts
  store.accounts.delete('acc_test_A');
  store.accounts.delete('acc_test_B');

  console.log('================================================================================');
  console.log(' ALL 3 V38 NODE.JS REGRESSION TESTS PASSED (0 FAILURES)');
  console.log('================================================================================');
  process.exit(0);
}

runV38NodeTests().catch(err => {
  console.error('V38 Node test failed:', err);
  process.exit(1);
});
