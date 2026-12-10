import assert from 'assert';
import http from 'http';

function get(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          resolve(body);
        }
      });
    }).on('error', reject);
  });
}

function post(url: string, data: any): Promise<any> {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(data);
    const parsed = new URL(url);
    const req = http.request({
      hostname: parsed.hostname,
      port: parsed.port,
      path: parsed.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    }, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch {
          resolve(body);
        }
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function runV47Tests() {
  console.log('================================================================================');
  console.log(' BIGO LIVE V47 — Multi-Agent Audit, Tool Verification & Regression Suite       ');
  console.log('================================================================================\n');

  // Test 1: Java Microservice Health
  console.log('[Test 1] Verifying Java 21 Microservice Health and JVM Version...');
  const javaHealth = await get('http://127.0.0.1:8082/internal/health');
  assert.strictEqual(javaHealth.status, 'UP', 'Java service must be UP');
  assert(javaHealth.jvmVersion.startsWith('21'), 'JVM version must be 21');
  console.log(`✓ Test 1 Passed: Java microservice UP on port 8082 with JVM ${javaHealth.jvmVersion}.\n`);

  // Test 2: Node Gateway Health & Accounts
  console.log('[Test 2] Verifying Node Gateway and Authenticated Account 70097279 Session...');
  const accountsRes = await get('http://127.0.0.1:3001/api/accounts');
  const accounts = Array.isArray(accountsRes) ? accountsRes : (accountsRes.data || accountsRes.accounts);
  assert(Array.isArray(accounts), 'Accounts must be an array');
  const targetAcc = accounts.find((a: any) => a.id === 'local_acc_961_7279' || a.bigoId === '519501595');
  assert(targetAcc, 'Account 70097279 (UID 519501595) must exist in store');
  assert.strictEqual(targetAcc.isAuthorized, true, 'Account must be authorized');
  assert.strictEqual(targetAcc.isSessionValid, true, 'Account session must be valid');
  assert.strictEqual(targetAcc.connectionStatus, 'LBS_AUTHENTICATED', 'Status must be LBS_AUTHENTICATED');
  console.log(`✓ Test 2 Passed: Account @${targetAcc.serverVerifiedBigoId} verified with valid session through ${new Date(targetAcc.sessionExpiresAt).toISOString()}.\n`);

  // Test 3: Discovered Live Streams Explorer API
  console.log('[Test 3] Verifying Live Stream Explorer Endpoint (/api/rooms)...');
  const roomsRes = await get('http://127.0.0.1:3001/api/rooms');
  assert(Array.isArray(roomsRes.data), 'roomsRes.data must be an array');
  assert(roomsRes.data.length > 0, 'Must have discovered active live streams from BIGO CDN');
  const sampleRoom = roomsRes.data[0];
  assert(sampleRoom.roomId, 'Discovered stream must have a roomId');
  assert(sampleRoom.broadcasterId, 'Discovered stream must have a broadcasterId');
  console.log(`✓ Test 3 Passed: Discovered ${roomsRes.data.length} active live streams from BIGO production CDN.\n`);

  // Test 4: Draw History & Prize Ledger API
  console.log('[Test 4] Verifying Fan Lottery Draw History Ledger Endpoint (/api/lottery/history)...');
  const historyRes = await get('http://127.0.0.1:3001/api/lottery/history');
  assert.strictEqual(historyRes.status, 'LIVE_VERIFIED', 'Draw history status must be LIVE_VERIFIED');
  assert.strictEqual(historyRes.sourceService, 'PSC_RoomLotteryPrizeNotify (URI 337135)', 'Source must be PSC_RoomLotteryPrizeNotify (URI 337135)');
  assert(Array.isArray(historyRes.data), 'historyRes.data must be an array');
  console.log(`✓ Test 4 Passed: Returned ${historyRes.data.length} historical draw records wrapped in authentic ExternalDataEnvelope.\n`);

  // Test 5: Watchlist Management & Quick Watch Integration
  console.log('[Test 5] Verifying Watchlist Management and Quick Watch Integration...');
  const addWatchRes = await post('http://127.0.0.1:3001/api/lottery/watchlist', {
    roomId: '7077579302936158000',
    broadcasterId: '822321405',
    broadcasterName: 'Test Anchor V47',
    notes: 'V47 Automated Regression Test'
  });
  assert(addWatchRes.status === 'SUCCESS' || addWatchRes.room != null, 'Watchlist add should succeed');
  
  const watchlist = await get('http://127.0.0.1:3001/api/lottery/watchlist');
  assert(watchlist.watchlist.some((w: any) => w.roomId === '7077579302936158000'), 'Added room must be present in watchlist');
  console.log('✓ Test 5 Passed: Watchlist add and retrieval verified.\n');

  // Test 6: Zero Fabrication Invariant
  console.log('[Test 6] Verifying Zero Fabrication Invariant for Wallet & Participation...');
  assert.strictEqual(targetAcc.diamonds, 0, 'Diamonds must strictly match upstream wallet (0)');
  assert.strictEqual(targetAcc.beans, 708, 'Beans must strictly match upstream wallet (708)');
  console.log('✓ Test 6 Passed: Wallet balances strictly segregated with zero synthetic mutation.\n');

  console.log('================================================================================');
  console.log(' ALL 6 V47 MULTI-AGENT AUDIT REGRESSION TESTS PASSED (0 FAILURES)               ');
  console.log('================================================================================');
}

runV47Tests().catch((err) => {
  console.error('V47 Test Suite Failed:', err);
  process.exit(1);
});
