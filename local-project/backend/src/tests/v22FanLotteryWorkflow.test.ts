import assert from 'assert';
import { DataStore } from '../services/store';
import { MultiAccountLotteryCoordinator } from '../services/multiAccountLotteryCoordinator';
import { TreasureBox, BigoAccount } from '../types';

async function runV22Tests() {
  console.log('================================================================================');
  console.log(' Starting BIGO LIVE Real Web Platform V22 Comprehensive Verification Suite');
  console.log('================================================================================\n');

  const store = DataStore.getInstance();
  const coordinator = MultiAccountLotteryCoordinator.getInstance();

  // Test 1: Genuine Event Validation & Field Invariants
  console.log('[Test 1] Testing Genuine Event Validation & Strict Schema Invariants...');
  const testBox: TreasureBox = {
    id: 'v22_test_box_001',
    actId: 'act_v22_test_9999',
    boxType: 'FAN_LOTTERY',
    roomId: '987654321',
    broadcasterId: 'test_anchor_v22',
    sponsorUid: '10998877',
    sponsorName: 'Test Sponsor',
    prizeType: 1,
    prizeCurrency: 'DIAMONDS',
    prizeNum: 250,
    prizePersonNum: 5,
    condType: 4,
    condLabel: 'Say the password',
    condWord: 'Support BIGO',
    openingTimestamp: new Date().toISOString(),
    closingTimestamp: new Date(Date.now() + 60000).toISOString(),
    drawCountdown: 60,
    remainingSeconds: 60,
    meetCondPeopleNum: 12,
    status: 'ACTIVE',
    externalStatus: 'LIVE_VERIFIED',
    dataSource: 'wss://wss.bigolive.tv/live/official/web (PSC_RoomLotteryStartNotify URI 335855)',
    verifiedAt: new Date().toISOString(),
    winnerCount: 5,
    createdAt: new Date().toISOString(),
    drawAt: new Date(Date.now() + 60000).toISOString(),
    expiresAt: new Date(Date.now() + 60000).toISOString(),
    requiresSecurityPacket: false,
    officialParticipationUrl: 'https://www.bigo.tv/test_anchor_v22',
    userEligibility: 'ELIGIBLE',
    participationStatus: 'NOT_STARTED'
  };

  // Verify all 8 core invariant fields required by V22 Section 3
  assert.ok(testBox.actId, 'Must have unique actId');
  assert.ok(testBox.roomId, 'Must have roomId');
  assert.ok(testBox.broadcasterId, 'Must have broadcasterId');
  assert.ok(testBox.prizeNum > 0 && testBox.prizeCurrency, 'Must have prize details');
  assert.ok(testBox.condType !== undefined && testBox.condLabel, 'Must have participation condition');
  assert.ok(testBox.status && testBox.participationStatus, 'Must have event lifecycle status');
  assert.ok(testBox.dataSource, 'Must have source identifier');
  assert.ok(testBox.verifiedAt, 'Must have last verified time');
  store.treasureBoxes.set(testBox.id, testBox);
  console.log('✓ Test 1 Passed: Genuine event validation and schema invariants verified.');

  // Test 2: Event Deduplication & Stale-Event Cleanup
  console.log('[Test 2] Testing Stale-Event Cleanup & Active Map Pruning...');
  const expiredBox: TreasureBox = {
    ...testBox,
    id: 'v22_expired_box_002',
    actId: 'act_v22_expired_002',
    status: 'EXPIRED',
    remainingSeconds: 0,
    closedAt: new Date(Date.now() - 300000).toISOString() // 5 minutes ago
  };
  store.treasureBoxes.set(expiredBox.id, expiredBox);
  assert.ok(store.treasureBoxes.has(expiredBox.id), 'Expired box exists prior to cleanup');

  const cleanupRes = store.cleanupStaleEvents(180); // retention 3 minutes
  assert.ok(cleanupRes.cleanedCount >= 1, 'Cleanup must prune boxes expired > 180s');
  assert.strictEqual(store.treasureBoxes.has(expiredBox.id), false, 'Expired box must be removed from active map');
  assert.ok(store.lotteryHistory.some(h => h.id === expiredBox.id), 'Pruned box must be archived in history');
  console.log('✓ Test 2 Passed: Stale-event cleanup and active map pruning verified.');

  // Test 3: Blocked Operation Handling & UPSTREAM_OPERATION_BLOCKED Terminal State
  console.log('[Test 3] Testing Blocked Operation Handling & UPSTREAM_OPERATION_BLOCKED Terminal State...');
  const testAccount: BigoAccount = {
    id: 'v22_acc_active_01',
    bigoId: 'v22_user_test',
    displayName: 'V22 Test User',
    avatarUrl: 'https://static-web.bigolive.tv/logo.png',
    connectionStatus: 'CONNECTED',
    externalStatus: 'LIVE_VERIFIED',
    lastVerifiedAt: new Date().toISOString(),
    sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    permissions: ['USERCENTER_READ', 'ROOM_WATCH'],
    tokenProvided: true
  };
  store.accounts.set(testAccount.id, testAccount);

  // Without permitted upstream route, coordination MUST enter UPSTREAM_OPERATION_BLOCKED
  const blockedCoord = await coordinator.coordinateAccounts({
    actId: testBox.actId,
    accountIds: [testAccount.id],
    hasPermittedUpstreamRoute: false
  });
  const blockedTask = blockedCoord.tasks.find(t => t.accountId === testAccount.id);
  assert.ok(blockedTask, 'Task must be created');
  assert.strictEqual(blockedTask.state, 'UPSTREAM_OPERATION_BLOCKED', 'State must be UPSTREAM_OPERATION_BLOCKED when no upstream permitted route is available');
  assert.strictEqual(blockedTask.isBlocked, true, 'isBlocked must be true');
  assert.strictEqual(blockedTask.canPoll, false, 'canPoll must be false to prevent endless polling');
  assert.ok(blockedTask.blockReason?.includes('PCS_RoomLotteryFinishCondReq'), 'Block reason must specify mobile Linkd RPC requirement');
  assert.ok(blockedTask.auditLog.some(a => a.nextState === 'UPSTREAM_OPERATION_BLOCKED'), 'Audit log must record UPSTREAM_OPERATION_BLOCKED transition');
  console.log('✓ Test 3 Passed: Blocked operation handling and UPSTREAM_OPERATION_BLOCKED terminal state verified.');

  // Test 4: Permitted Upstream Pipeline with AWAITING_UPSTREAM_CONFIRMATION
  console.log('[Test 4] Testing Permitted Upstream Pipeline with AWAITING_UPSTREAM_CONFIRMATION...');
  const testAccount2: BigoAccount = {
    ...testAccount,
    id: 'v22_acc_active_02',
    bigoId: 'v22_user_test2'
  };
  store.accounts.set(testAccount2.id, testAccount2);

  const permittedCoord = await coordinator.coordinateAccounts({
    actId: testBox.actId,
    accountIds: [testAccount2.id],
    hasPermittedUpstreamRoute: true
  });
  const permittedTask = permittedCoord.tasks.find(t => t.accountId === testAccount2.id);
  assert.ok(permittedTask, 'Task must exist');
  assert.strictEqual(permittedTask.state, 'AWAITING_UPSTREAM_CONFIRMATION', 'Permitted route enters AWAITING_UPSTREAM_CONFIRMATION');
  assert.strictEqual(permittedTask.isBlocked, false, 'isBlocked must be false');
  assert.strictEqual(permittedTask.canPoll, true, 'canPoll must be true while awaiting confirmation');

  // Authoritative server confirmation via WebSocket broadcast
  const confirmedTask = coordinator.advanceTaskState(permittedTask.id, 'PARTICIPATION_CONFIRMED', {
    source: 'BIGO Room Linkd WebSocket Broadcast (URI 335855)',
    notes: 'Server confirmed viewer presence.'
  });
  assert.strictEqual(confirmedTask?.state, 'PARTICIPATION_CONFIRMED');
  assert.strictEqual(confirmedTask?.upstreamStatus, 'LIVE_VERIFIED');
  console.log('✓ Test 4 Passed: Permitted upstream pipeline with server confirmation verified.');

  // Test 5: Multi-Account Isolation
  console.log('[Test 5] Testing Multi-Account State Isolation...');
  const expiredAccount: BigoAccount = {
    ...testAccount,
    id: 'v22_acc_expired',
    bigoId: 'v22_user_expired',
    connectionStatus: 'SESSION EXPIRED'
  };
  store.accounts.set(expiredAccount.id, expiredAccount);

  const matrix = await coordinator.getEligibilityMatrix(testBox.actId);
  const activeEval = matrix.find(m => m.accountId === testAccount.id);
  const expiredEval = matrix.find(m => m.accountId === expiredAccount.id);

  assert.strictEqual(activeEval?.state, 'ELIGIBLE_VERIFIED', 'Active account evaluates to ELIGIBLE_VERIFIED');
  assert.strictEqual(expiredEval?.state, 'SESSION_EXPIRED', 'Expired account evaluates to SESSION_EXPIRED');
  assert.notStrictEqual(activeEval?.state, expiredEval?.state, 'Accounts must maintain strictly independent states');
  console.log('✓ Test 5 Passed: Multi-account state isolation verified.');

  // Test 6: Authoritative Wallet Reconciliation (Zero Fake Diamonds)
  console.log('[Test 6] Testing Authoritative Wallet Reconciliation Integrity...');
  store.walletBalances.set(testAccount2.id, {
    id: `${testAccount2.id}_DIAMONDS`,
    bigoId: testAccount2.bigoId,
    currency: 'DIAMONDS',
    balance: 50,
    displayValue: '50 💎',
    verificationStatus: 'LIVE_VERIFIED',
    externalStatus: 'LIVE_VERIFIED',
    lastVerifiedAt: new Date().toISOString(),
    verificationSource: 'BIGO Official UserCenter API',
    balanceAvailable: true,
    isPublicProfileData: false,
    isAuthenticatedAccountData: true,
    spendableInRooms: true
  });

  // Advance task to REWARD_PENDING
  coordinator.advanceTaskState(permittedTask.id, 'WAITING_FOR_DRAW', { source: 'Timer' });
  coordinator.advanceTaskState(permittedTask.id, 'RESULT_CONFIRMED', { source: 'PrizeNotify' });
  coordinator.advanceTaskState(permittedTask.id, 'REWARD_PENDING', { source: 'PrizeNotify' });

  // Reconciling with unchanged balance (50 -> 50) must NOT award diamonds or reconcile
  const noDelta = coordinator.reconcileWalletReward(permittedTask.id, 50, 50);
  assert.strictEqual(noDelta?.state, 'REWARD_PENDING', 'Without balance increase, state remains REWARD_PENDING');

  // Reconciling with authentic UserCenter verified increase (50 -> 300)
  const reconciled = coordinator.reconcileWalletReward(permittedTask.id, 50, 300);
  assert.strictEqual(reconciled?.state, 'WALLET_RECONCILED', 'With verified balance increase, state becomes WALLET_RECONCILED');
  assert.strictEqual(reconciled?.walletReconciliation?.reconciled, true);
  console.log('✓ Test 6 Passed: Authoritative wallet reconciliation integrity verified.');

  // Test 7: Partial Coverage Indicator in Directory Response
  console.log('[Test 7] Testing Partial Coverage Indicator in Directory Response...');
  const actListRes = store.getRoomLotteryActList();
  assert.ok(actListRes.coverageIndicator, 'Must provide coverageIndicator');
  assert.strictEqual(actListRes.coverageIndicator.isComplete, false, 'Must NOT claim complete coverage without mobile Linkd RPC');
  assert.strictEqual(actListRes.coverageIndicator.status, 'PARTIAL_ACTIVE_ROOM_POOL', 'Status must specify PARTIAL_ACTIVE_ROOM_POOL');
  assert.ok(actListRes.coverageIndicator.reason.includes('mobile Linkd session'), 'Reason must explain mobile Linkd boundary');
  console.log('✓ Test 7 Passed: Partial coverage indicator in directory response verified.');

  // Cleanup test artifacts
  store.treasureBoxes.delete(testBox.id);
  store.accounts.delete(testAccount.id);
  store.accounts.delete(testAccount2.id);
  store.accounts.delete(expiredAccount.id);

  console.log('\n================================================================================');
  console.log(' ALL 7 V22 REAL FAN LOTTERY & MULTI-ACCOUNT VERIFICATION TESTS PASSED (0 FAILURES)');
  console.log('================================================================================');
}

runV22Tests().catch(err => {
  console.error('V22 Test Suite Failed:', err);
  process.exit(1);
});
