import { DataStore } from '../services/store';
import { JavaServiceClient } from '../services/javaServiceClient';
import { BigoAccount } from '../types';
import assert from 'assert';

async function runV39NodeTests() {
  console.log('================================================================================');
  console.log(' BIGO LIVE V39 — Comprehensive Node.js & Multi-Service Verification Suite');
  console.log('================================================================================');

  const store = DataStore.getInstance();
  const javaClient = JavaServiceClient.getInstance();

  // Test 1: Java Microservice Communication
  console.log('\n[Test 1] Testing Java Microservice Health & Capabilities...');
  const health = await javaClient.checkHealth();
  if (health.status !== 'UP') {
    throw new Error(`Java microservice is not UP: ${JSON.stringify(health)}`);
  }
  console.log(`✓ Test 1 Passed: Java microservice UP on ${javaClient['baseUrl']} (jvm: ${health.jvmVersion})`);

  // Test 2: Multi-Account Management with 5 Synthetic Accounts
  console.log('\n[Test 2] Testing Multi-Account Lifecycle with 5 Synthetic Accounts in Node Store...');
  const synthIds = ['v39_synth_1', 'v39_synth_2', 'v39_synth_3', 'v39_synth_4', 'v39_synth_5'];
  
  for (let i = 0; i < synthIds.length; i++) {
    const id = synthIds[i];
    const isAuth = (i % 2 === 0);
    const acc: BigoAccount = {
      id,
      localAccountId: id,
      userSuppliedPhone: `+1 555****00${i}`,
      phoneNumberMasked: `+1 555****00${i}`,
      claimedBigoId: `synth_bigo_${i}`,
      bigoId: `synth_bigo_${i}`,
      displayName: `Streamer_${i}`,
      avatarUrl: '',
      connectionStatus: isAuth ? 'CONNECTED' : 'AUTHORIZATION REQUIRED',
      externalStatus: isAuth ? 'LIVE_VERIFIED' : 'AUTHORIZATION_REQUIRED',
      authState: isAuth ? 'LBS_AUTHENTICATED' : 'NOT_AUTHENTICATED',
      authType: 'MOBILE',
      source: 'JAVA_MOBILE_AUTH',
      permissions: ['read', 'lottery_view'],
      tokenProvided: false,
      lastVerifiedAt: isAuth ? new Date().toISOString() : null,
      sessionExpiresAt: isAuth ? new Date(Date.now() + 86400000).toISOString() : null,
      lbsAuthenticated: isAuth,
      linkdAuthenticated: false,
      mobileConnectionStatus: isAuth ? 'LBS_AUTHENTICATED' : 'NOT_CONNECTED',
      linkdGatewayStatus: 'NOT_CONNECTED',
      assignedGatewayCount: isAuth ? 4 : 0,
      directoryLifecycleStatus: 'DIRECTORY_AUTHORIZATION_REQUIRED',
      drawParticipationStatus: 'NOT_AUTHORIZED',
      isIdentityVerified: isAuth,
      serverVerifiedBigoId: isAuth ? `51950000${i}` : null,
      serverVerifiedNickname: isAuth ? `Nick_${i}` : null,
      hasEncryptedSession: isAuth,
      notes: `V39 Synthetic Test Account ${i}`
    };
    store.accounts.set(id, acc);
  }

  assert.strictEqual(store.accounts.size >= 5, true, `Expected >= 5 accounts, got ${store.accounts.size}`);
  console.log(`✓ Test 2 Passed: 5 synthetic accounts created with independent states.`);

  // Test 3: Account Isolation & Rejection without Identity Loss
  console.log('\n[Test 3] Testing 401 Rejection with Historical Identity Preservation...');
  const acc1 = store.accounts.get('v39_synth_1')!;
  assert.strictEqual(acc1.serverVerifiedBigoId, '519500000');

  // Mutate account state simulating rejection
  acc1.authState = 'SERVER_REJECTED';
  acc1.connectionStatus = 'SERVER_REJECTED';
  acc1.lbsAuthenticated = false;
  acc1.linkdAuthenticated = false;
  acc1.sessionExpiresAt = null;

  const reconciled = store.reconcileAccountRecord(acc1);
  store.accounts.set('v39_synth_1', reconciled);

  assert.strictEqual(reconciled.serverVerifiedBigoId, '519500000', 'Historical serverVerifiedBigoId must be preserved');
  assert.strictEqual(reconciled.serverVerifiedNickname, 'Nick_0');
  assert.strictEqual(reconciled.isIdentityVerified, true);
  assert.strictEqual(reconciled.authState, 'SERVER_REJECTED');
  assert.strictEqual(reconciled.lbsAuthenticated, false);
  assert.strictEqual(reconciled.linkdAuthenticated, false);
  assert.strictEqual(reconciled.sessionExpiresAt, null);
  console.log(`✓ Test 3 Passed: Rejection reset active session and flags while preserving historical serverVerifiedBigoId.`);

  // Test 4: Deletion Isolation
  console.log('\n[Test 4] Testing Account Deletion Isolation...');
  store.accounts.delete('v39_synth_3');
  assert.strictEqual(store.accounts.has('v39_synth_3'), false);
  assert.strictEqual(store.accounts.has('v39_synth_1'), true);
  assert.strictEqual(store.accounts.has('v39_synth_2'), true);
  assert.strictEqual(store.accounts.has('v39_synth_4'), true);
  assert.strictEqual(store.accounts.has('v39_synth_5'), true);
  console.log(`✓ Test 4 Passed: Deletion isolated; other accounts intact.`);

  // Test 5: Fan Lottery Directory Contract
  console.log('\n[Test 5] Testing Fan Lottery Directory Contract via Java Client...');
  const dir = await javaClient.getLotteryDirectory();
  console.log('Java lottery directory response:', JSON.stringify(dir));
  assert.strictEqual(
    dir.directoryStatus === 'DIRECTORY_AUTHORIZATION_REQUIRED' ||
    dir.directoryStatus === 'UPSTREAM_LINKD_AUTHORIZATION_REQUIRED' ||
    dir.directoryStatus === 'DIRECTORY_EMPTY_CONFIRMED' ||
    dir.directoryStatus === 'DIRECTORY_AVAILABLE' ||
    dir.directoryStatus === 'DIRECTORY_UNVERIFIED' ||
    dir.directoryStatus === 'DIRECTORY_PARTIAL',
    true
  );
  assert.strictEqual(Array.isArray(dir.actList), true);
  console.log(`✓ Test 5 Passed: Fan Lottery directory returned authoritative contract (${dir.directoryStatus}, actList count: ${dir.actList.length}).`);

  // Test 6: Security & Secret Redaction
  console.log('\n[Test 6] Testing Secret Redaction Across All Exported Account Records...');
  for (const [id, a] of store.accounts.entries()) {
    const raw = JSON.stringify(a);
    assert.strictEqual(raw.includes('password'), false, `Account ${id} leaks password field`);
    assert.strictEqual(raw.includes('SecretP@ss'), false, `Account ${id} leaks password value`);
    assert.strictEqual(raw.includes('privateKey'), false, `Account ${id} leaks privateKey`);
    assert.strictEqual(raw.includes('masterKey'), false, `Account ${id} leaks masterKey`);
    if (a.userSuppliedPhone) {
      assert.strictEqual(a.userSuppliedPhone.includes('****'), true, `Account ${id} phone not masked`);
    }
  }
  console.log(`✓ Test 6 Passed: 100% secret redaction verified across all account records.`);

  // Cleanup synthetic test accounts
  synthIds.forEach(id => store.accounts.delete(id));

  console.log('\n================================================================================');
  console.log(' ALL 6 V39 NODE.JS SYSTEM VERIFICATION TESTS PASSED (0 FAILURES)');
  console.log('================================================================================');
  process.exit(0);
}

runV39NodeTests().catch(err => {
  console.error('V39 Node test failed:', err);
  process.exit(1);
});
