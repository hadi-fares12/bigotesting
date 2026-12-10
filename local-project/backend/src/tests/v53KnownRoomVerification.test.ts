import { describe, it } from 'node:test';
import assert from 'node:assert';

describe('V53 Real Fan Lottery Known-Room Verification Suite', () => {

  const BASE_URL = 'http://localhost:3001';

  it('Scenario 01: Rejection of invalid and placeholder identifiers in verify-known-room', async () => {
    // 1. Placeholder identifier
    const resPlaceholder = await fetch(`${BASE_URL}/api/lottery/verify-known-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'OFFICIAL_APP_LOTTERY_ROOM_1'
      })
    });
    assert.strictEqual(resPlaceholder.status, 400, 'Must return 400 for placeholder room ID');
    const bodyP: any = await resPlaceholder.json();
    assert.strictEqual(bodyP.error, 'PLACEHOLDER_IDENTIFIER_REJECTED');

    // 2. Non-numeric display name
    const resNonNumeric = await fetch(`${BASE_URL}/api/lottery/verify-known-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: 'LUCKY -- 4'
      })
    });
    assert.strictEqual(resNonNumeric.status, 400, 'Must return 400 for display name as room ID');
    const bodyN: any = await resNonNumeric.json();
    assert.strictEqual(bodyN.error, 'INVALID_NUMERIC_IDENTIFIER');

    // 3. Broadcaster UID exceeding 32-bit integer range
    const resOverflow = await fetch(`${BASE_URL}/api/lottery/verify-known-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: '99887766',
        broadcasterId: '999999999999999'
      })
    });
    assert.strictEqual(resOverflow.status, 400, 'Must return 400 for broadcaster UID overflow');
    const bodyO: any = await resOverflow.json();
    assert.strictEqual(bodyO.error, 'INVALID_NUMERIC_IDENTIFIER');
  });

  it('Scenario 02: Verification of a genuine room identifier with live connection diagnostics', async () => {
    const testRoomId = '7022173297074080000';
    const testUid = '787791501';

    const res = await fetch(`${BASE_URL}/api/lottery/verify-known-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: testRoomId,
        broadcasterId: testUid,
        broadcasterName: 'VerifiedLiveStreamer',
        expectedPrize: '1000 Diamonds',
        expectedCond: 'Say the password'
      })
    });

    assert.strictEqual(res.status, 200, 'Must return 200 for valid room verification');
    const body: any = await res.json();
    assert.strictEqual(body.success, true);
    assert.strictEqual(body.roomId, testRoomId);
    assert.strictEqual(body.broadcasterUid, testUid);
    assert.strictEqual(body.officialRoomUrl, `https://www.bigolive.tv/${testUid}`);
    assert.strictEqual(body.officialDeepLink, `bigolive://room/${testRoomId}`);
    assert.ok(body.diagnostics, 'Diagnostics object must be present');
    assert.strictEqual(typeof body.diagnostics.packetsReceived, 'number');
    assert.strictEqual(typeof body.diagnostics.lotteryNotificationsReceived, 'number');
    assert.strictEqual(typeof body.diagnostics.parsingErrors, 'number');
    assert.strictEqual(typeof body.diagnostics.monitoringLimitation, 'string');
    assert.ok(body.diagnostics.monitoringLimitation.includes('WebSocket') || body.diagnostics.monitoringLimitation.includes('Linkd'));

    // Zero-fabrication check: if no lottery notification was received, result must be NO_MATCHING_EVENT_OBSERVED or MONITORING_PARTIAL
    if (body.diagnostics.lotteryNotificationsReceived === 0) {
      assert.ok(
        body.verificationResult === 'NO_MATCHING_EVENT_OBSERVED' || body.verificationResult === 'MONITORING_PARTIAL',
        `Verification result must reflect lack of event when 0 notifs received (got: ${body.verificationResult})`
      );
      assert.strictEqual(body.observedEvent, null, 'Must not fabricate observed event');
    }
  });

  it('Scenario 03: Parameter comparison logic between operator expectation and observed state', async () => {
    const testRoomId = '6924988898757021000';
    const testUid = '718253673';

    const res = await fetch(`${BASE_URL}/api/lottery/verify-known-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: testRoomId,
        broadcasterId: testUid,
        expectedPrize: '500 Diamonds',
        expectedCond: 'Send Gift',
        expectedCountdown: 180
      })
    });

    assert.strictEqual(res.status, 200);
    const body: any = await res.json();
    assert.ok(body.comparison, 'Comparison block must be populated');
    assert.strictEqual(body.comparison.expectedPrize, '500 Diamonds');
    assert.strictEqual(body.comparison.expectedCond, 'Send Gift');
    assert.strictEqual(body.comparison.expectedCountdown, 180);
    assert.strictEqual(body.comparison.prizeMatches, false, 'Should be false when no live lottery observed');
    assert.strictEqual(body.comparison.condMatches, false, 'Should be false when no live lottery observed');
  });

  it('Scenario 04: Diagnostics endpoint aggregates connection states and monitoring limitations', async () => {
    const res = await fetch(`${BASE_URL}/api/lottery/diagnostics`);
    assert.strictEqual(res.status, 200, 'Diagnostics endpoint must respond with 200');
    const body: any = await res.json();
    assert.ok(typeof body.count === 'number', 'Must report total monitored count');
    assert.ok(typeof body.connectedCount === 'number', 'Must report connected count');
    assert.ok(Array.isArray(body.rooms), 'Must return rooms array');

    for (const r of body.rooms) {
      assert.ok(r.roomId, 'Each room must have roomId');
      assert.ok(r.broadcasterUid, 'Each room must have broadcasterUid');
      assert.ok(r.state, 'Each room must have state');
      assert.ok(r.officialRoomUrl.startsWith('https://www.bigolive.tv/'), 'Must have valid official URL');
      assert.ok(r.officialDeepLink.startsWith('bigolive://room/'), 'Must have valid deep link');
      assert.ok(typeof r.packetsReceived === 'number', 'Packets received must be numeric');
      assert.ok(typeof r.lotteryNotificationsReceived === 'number', 'Lottery notifications must be numeric');
      assert.ok(typeof r.parsingErrors === 'number', 'Parsing errors must be numeric');
      assert.ok(typeof r.monitoringLimitation === 'string', 'Monitoring limitation must be explicit string');
    }
  });

  it('Scenario 05: Room verification automatically adds room to Java watchlist and synchronizes state', async () => {
    const testRoomId = '8192837465';
    const testUid = '5050505';

    // Ensure clean state before verification
    await fetch(`${BASE_URL}/api/lottery/watchlist/${testRoomId}`, { method: 'DELETE' });

    // Verify room
    const resVerify = await fetch(`${BASE_URL}/api/lottery/verify-known-room`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        roomId: testRoomId,
        broadcasterId: testUid,
        broadcasterName: 'SyncVerificationAnchor'
      })
    });
    assert.strictEqual(resVerify.status, 200);

    // Retrieve watchlist
    const resWatchlist = await fetch(`${BASE_URL}/api/lottery/watchlist`);
    assert.strictEqual(resWatchlist.status, 200);
    const watchlistData: any = await resWatchlist.json();
    const found = watchlistData.watchlist.find((w: any) => w.roomId === testRoomId || w.broadcasterId === testUid);
    assert.ok(found, 'Room must be recorded in the persistent watchlist');
    assert.strictEqual(found.broadcasterName, 'SyncVerificationAnchor');
    assert.ok(found.verificationResult, 'Watchlist entry must carry verificationResult');

    // Clean up
    await fetch(`${BASE_URL}/api/lottery/watchlist/${testRoomId}`, { method: 'DELETE' });
  });

});
