import assert from 'assert';
import { JavaServiceClient } from '../services/javaServiceClient';
import { DataStore } from '../services/store';

async function runV70RewardIntegrityTests() {
  console.log('================================================================================');
  console.log(' V70 REWARD INTEGRITY, FALSE CONFIRMATION & ROOM-STATE VERIFICATION SUITE');
  console.log('================================================================================');

  const client = JavaServiceClient.getInstance();
  const store = DataStore.getInstance();

  // Test 1: Skipped Gift Condition Rejection on Claim Reward
  console.log('[Test 1] Testing Claim Reward Rejection for Skipped Gift Condition...');
  // Discover genuine lotteries to find an active gift lottery or register one
  const dirRes: any = await client.callJava('/internal/lottery/directory', { method: 'GET' });
  const giftEvent = (dirRes.actList || []).find((e: any) => e.cond === 1 || e.condType === 1);
  assert.ok(giftEvent, 'At least one active Gift lottery (cond=1) must exist in live directory');

  try {
    const claimRes: any = await client.callJava('/internal/lottery/claim-reward', {
      method: 'POST',
      body: {
        accountId: 'local_acc_961_7279',
        eventId: giftEvent.eventId || giftEvent.actId,
        roomId: giftEvent.roomId,
      },
    });
    // Should NOT succeed
    assert.fail('Claim reward on Gift lottery must not succeed');
  } catch (err: any) {
    assert.strictEqual(err.statusCode, 400, 'Must return 400 Bad Request');
    assert.ok(err.message.includes('Gift lotteries are strictly skipped'), 'Must explain gift lotteries are skipped');
    console.log('✓ Test 1 Passed: Claim reward strictly rejected (400) for Gift condition without diamond spending.');
  }

  // Test 2: Unparticipated Event Claim Rejection
  console.log('[Test 2] Testing Claim Reward Rejection for Account Without Confirmed Participation...');
  const pwEvent = (dirRes.actList || []).find((e: any) => e.cond === 3 || e.condType === 3) || dirRes.actList[0];
  try {
    await client.callJava('/internal/lottery/claim-reward', {
      method: 'POST',
      body: {
        accountId: 'acc_non_participating_user',
        eventId: pwEvent.eventId || pwEvent.actId,
        roomId: pwEvent.roomId,
      },
    });
    assert.fail('Claim reward on unparticipated event must not succeed');
  } catch (err: any) {
    assert.strictEqual(err.statusCode, 400);
    assert.ok(err.message.includes('No participation record found') || err.message.includes('strictly skipped'));
    console.log('✓ Test 2 Passed: Claim reward strictly rejected (400) when account has no confirmed participation record.');
  }

  // Test 3: Large 64-bit Room ID Exact String Preservation
  console.log('[Test 3] Testing 64-bit Room ID Precision Preservation...');
  const largeIdEvent = dirRes.actList[0];
  assert.ok(largeIdEvent, 'At least one event required');
  assert.strictEqual(typeof largeIdEvent.roomId, 'string', 'roomId must be string');
  assert.strictEqual(typeof largeIdEvent.roomIdNum, 'string', 'roomIdNum must be exact string to prevent JS 53-bit truncation');
  assert.strictEqual(largeIdEvent.roomId, largeIdEvent.roomIdNum, 'roomId and roomIdNum string values must match exactly');
  console.log(`✓ Test 3 Passed: 64-bit room ID (${largeIdEvent.roomId}) preserved as exact string across layers.`);

  // Test 4: Room Presence Honest Reporting (independentlyVerified=false)
  console.log('[Test 4] Testing Room Presence Truthful Local Context Classification...');
  const entryRes: any = await client.callJava('/internal/lottery/room-entry', {
    method: 'POST',
    body: {
      accountId: 'local_acc_961_7279',
      roomId: largeIdEvent.roomId,
      broadcasterId: String(largeIdEvent.anchorUid),
      eventId: largeIdEvent.eventId || largeIdEvent.actId,
    },
  });
  assert.strictEqual(entryRes.roomEntryAllowed, true);
  assert.strictEqual(entryRes.roomEntryMarksParticipation, false);
  const presence = entryRes.roomPresence;
  assert.ok(presence, 'Room presence entry must exist');
  assert.strictEqual(presence.independentlyVerified, false, 'Local view context must NOT claim independent verification');
  assert.strictEqual(presence.presenceStatus, 'LOCAL_VIEW_CONTEXT');
  assert.strictEqual(presence.externalSocketAttested, false);
  console.log('✓ Test 4 Passed: Room presence truthfully classified as LOCAL_VIEW_CONTEXT (independentlyVerified=false).');

  // Test 5: Authenticated Account Authorization Consistency
  console.log('[Test 5] Testing Authenticated Session Authorization Consistency...');
  const accs: any = await client.getAccounts();
  const primary = (accs.accounts || []).find((a: any) => a.id === 'local_acc_961_7279' || a.localAccountId === 'local_acc_961_7279');
  assert.ok(primary, 'Primary account must exist');
  assert.strictEqual(primary.isAuthorized, true);
  assert.strictEqual(primary.isSessionValid, true);
  assert.strictEqual(primary.linkdAuthenticated, true);
  assert.strictEqual(primary.participationAuthorized, true, 'Authenticated Linkd account must have participationAuthorized=true');
  console.log('✓ Test 5 Passed: Authenticated session consistently reports participationAuthorized=true.');

  // Test 6: Prize Separation (Total vs Individual Award)
  console.log('[Test 6] Testing Prize Separation (Total Pool vs Individual Award)...');
  assert.ok(largeIdEvent.totalPrizeAmount !== undefined, 'totalPrizeAmount must be present');
  assert.ok(largeIdEvent.individualAwardAmount !== undefined, 'individualAwardAmount must be present');
  console.log(`✓ Test 6 Passed: Prize amounts separated: Total=${largeIdEvent.totalPrizeAmount}, Individual=${largeIdEvent.individualAwardAmount}.`);

  console.log('================================================================================');
  console.log(' ALL 6 V70 REWARD & ROOM-STATE INTEGRITY TESTS PASSED (0 FAILURES)');
  console.log('================================================================================');
}

runV70RewardIntegrityTests().catch((err) => {
  console.error('V70 Test Suite Failed:', err);
  process.exit(1);
});
