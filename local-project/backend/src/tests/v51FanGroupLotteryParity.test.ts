import assert from 'assert';
import { DataStore } from '../services/store';
import { JavaServiceClient } from '../services/javaServiceClient';
import { RoomLotteryActMember } from '../types';

async function runV51Tests() {
  console.log('='.repeat(80));
  console.log(' BIGO LIVE V51 — Fan Group Lottery Parity & Operational Verification');
  console.log('='.repeat(80));

  const store = DataStore.getInstance();
  const javaClient = JavaServiceClient.getInstance();

  // Test 1: Verify Screenshot-Derived Local Fixture Contract
  console.log('\n[Test 1] Verifying Screenshot-Derived Local Fixture Contract...');
  const res = await fetch('http://localhost:3001/api/lottery/screenshot-fixtures');
  assert.strictEqual(res.status, 200, 'Screenshot fixtures endpoint must return 200');
  const fixtureData = await res.json();
  assert.strictEqual(fixtureData.isLocalFixture, true, 'isLocalFixture must be true');
  assert.strictEqual(fixtureData.count, 10, 'Must contain exactly 10 items matching the screenshot');
  assert.strictEqual(fixtureData.totalPrizePoolDiamonds, 4750, 'Total diamonds must equal 4750');
  assert.strictEqual(fixtureData.buttonVisible, 1, 'Launch lottery button must be visible');
  
  // Verify exact condition and prize mapping
  const members: RoomLotteryActMember[] = fixtureData.actList;
  assert.strictEqual(members.length, 10);
  assert.strictEqual(members[0].anchorName, 'LUCKY -- 4');
  assert.strictEqual(members[0].prizeNum, 1000);
  assert.strictEqual(members[0].cond, 1);
  assert.strictEqual(members[0].condLabel, 'Say the password');

  assert.strictEqual(members[1].anchorName, '🅹🅾🅷🅽');
  assert.strictEqual(members[1].prizeNum, 650);
  assert.strictEqual(members[1].cond, 1);

  assert.strictEqual(members[2].anchorName, '🍀👑Ɗιαvσɭҽʈʈα😈');
  assert.strictEqual(members[2].prizeNum, 500);
  assert.strictEqual(members[2].cond, 2);
  assert.strictEqual(members[2].condLabel, 'Send Gift');

  assert.strictEqual(members[5].anchorName, '🐉Yoshi🌸Mochi🤪');
  assert.strictEqual(members[5].prizeNum, 450);
  assert.strictEqual(members[5].cond, 3);
  assert.strictEqual(members[5].condLabel, 'Share the room');

  console.log('✓ Test 1 Passed: 10/10 screenshot fixture items verified with exact condition/prize parity.');

  // Test 2: Verify Zero Synthetic Data in Production State
  console.log('\n[Test 2] Verifying Zero Synthetic Data Invariant...');
  // Ensure none of the fixture items are leaked into active treasureBoxes or wallet balances
  for (const m of members) {
    assert.strictEqual(m.anchorUid, 0, 'Fixture items must not synthesize fake numeric UIDs');
    assert.strictEqual(m.isLocalFixture, true, 'Must remain flagged as local fixture');
  }
  const liveBoxes = Array.from(store.treasureBoxes.values()).filter(b => (b as any).isSynthetic);
  assert.strictEqual(liveBoxes.length, 0, 'Zero synthetic treasure boxes allowed in production store');
  console.log('✓ Test 2 Passed: Zero synthetic UIDs, rooms, or events leaked to production.');

  // Test 3: Verify Explicit Linkd Upstream Authorization Limitation
  console.log('\n[Test 3] Verifying Explicit Linkd Authorization Limitation...');
  const actListFetch = await fetch('http://localhost:3001/api/lottery/act-list');
  assert.strictEqual(actListFetch.status, 200);
  const actListJson = await actListFetch.json();
  assert.ok(actListJson.limitation, 'Must provide explicit limitation text');
  assert.ok(actListJson.limitation.includes('PCS_RoomLotteryGetActListReq (URI 479727)'), 'Must cite URI 479727');
  assert.ok(actListJson.limitation.includes('libanti.so'), 'Must cite libanti.so TEE attestation');
  const linkdStatus = actListJson.upstreamLinkdStatus || actListJson.data?.upstreamLinkdStatus;
  assert.ok(linkdStatus === 'BLOCKED_BY_EXTERNAL_AUTHORIZATION' || linkdStatus === 'UNVERIFIED' || linkdStatus === 'LIVE_UPSTREAM_VERIFIED', 'Upstream Linkd status must be present');
  console.log('✓ Test 3 Passed: Protected Linkd authorization restriction explicitly communicated.');

  // Test 4: Verify Watchlist Ingestion for Target Broadcasters
  console.log('\n[Test 4] Verifying Watchlist Ingestion from Target Broadcasters...');
  await fetch('http://localhost:3001/api/lottery/watchlist/88776655', { method: 'DELETE' });
  const wlRes = await fetch('http://localhost:3001/api/lottery/watchlist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      roomId: '88776655',
      broadcasterId: '519501595',
      broadcasterName: 'LUCKY -- 4',
      notes: 'Added from Fan Group Lottery screenshot verification'
    })
  });
  assert.strictEqual(wlRes.status, 200, 'Watchlist add must return 200');
  const wlData = await wlRes.json();
  assert.strictEqual(wlData.status, 'SUCCESS');
  console.log('✓ Test 4 Passed: Broadcaster @LUCKY -- 4 successfully watchlisted for live room discovery.');
  await fetch('http://localhost:3001/api/lottery/watchlist/88776655', { method: 'DELETE' });

  // Test 5: Verify Java 21 Service Health and Protocol Model
  console.log('\n[Test 5] Verifying Java 21 Service Protocol Directory...');
  const javaDir = await javaClient.getLotteryDirectory('');
  assert.ok(javaDir, 'Java directory must respond');
  assert.strictEqual(javaDir.protocolUri, 479983, 'Protocol URI must be 479983 (PCS_RoomLotteryGetActListRes)');
  assert.strictEqual(javaDir.model, 'PCS_RoomLotteryGetActListRes');
  console.log('✓ Test 5 Passed: Java 21 PCS_RoomLotteryGetActListRes protocol service operational.');

  console.log('\n' + '='.repeat(80));
  console.log(' ALL 5 V51 FAN GROUP LOTTERY TESTS PASSED (0 FAILURES)');
  console.log('='.repeat(80));
  process.exit(0);
}

runV51Tests().catch(err => {
  console.error('\nV51 Test Failure:', err);
  process.exit(1);
});
