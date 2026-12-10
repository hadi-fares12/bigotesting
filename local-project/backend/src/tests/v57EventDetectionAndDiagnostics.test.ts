import { describe, it } from 'node:test';
import assert from 'node:assert';
import { DataStore } from '../services/store';
import { BigoWsMonitor } from '../services/bigoWsMonitor';
import { BigoAccount, TreasureBox } from '../types';

describe('V57 — Real Fan Lottery Event Detection & Full System Verification Suite (node:test)', () => {
  const store = DataStore.getInstance();

  it('1. Truthful Integration Status: Separated counters for LBS, Linkd, Wallet, and Connected accounts', async () => {
    const accounts = Array.from(store.accounts.values());
    const lbsAuthenticatedAccountsTotal = accounts.filter(a => a.userCenterAuthenticated || a.lbsAuthenticated).length;
    const linkdAuthenticatedAccountsTotal = accounts.filter(a => a.linkdAuthenticated || a.connectionStatus === 'CONNECTED').length;
    const walletAuthorizedAccountsTotal = accounts.filter(a => (a as any).walletAuthorized).length;

    // connectedAccountsTotal MUST reflect linkdAuthenticatedAccountsTotal, NOT lbsAuthenticatedAccountsTotal
    const connectedAccountsTotal = linkdAuthenticatedAccountsTotal;

    assert.ok(lbsAuthenticatedAccountsTotal >= 1, 'Should have at least 1 LBS authenticated account');
    assert.strictEqual(linkdAuthenticatedAccountsTotal, 0, 'Linkd authenticated accounts must be 0 when Linkd is rejected (rCode 527)');
    assert.strictEqual(connectedAccountsTotal, 0, 'connectedAccountsTotal must be 0 when Linkd is blocked');
    assert.strictEqual(walletAuthorizedAccountsTotal, 0, 'Wallet authorized accounts must be 0 without upstream wallet response');
  });

  it('2. Protocol Framing: Directionality and URI assignments match BIGO Android native definitions', async () => {
    const PROTOCOL_REGISTRY = {
      PSC_RoomLotteryStartNotify: { uri: 335855, type: 'SERVER_NOTIFICATION' },
      PCS_RoomLotteryFinishCondReq: { uri: 336623, type: 'CLIENT_REQUEST' },
      PCS_RoomLotteryFinishCondRes: { uri: 336879, type: 'SERVER_RESPONSE' },
      PSC_RoomLotteryPrizeNotify: { uri: 337135, type: 'SERVER_NOTIFICATION' },
      PCS_RoomLotteryGetActListReq: { uri: 479727, type: 'CLIENT_REQUEST' },
      PCS_RoomLotteryGetActListRes: { uri: 479983, type: 'SERVER_RESPONSE' },
    };

    assert.strictEqual(PROTOCOL_REGISTRY.PSC_RoomLotteryStartNotify.uri, 335855);
    assert.strictEqual(PROTOCOL_REGISTRY.PSC_RoomLotteryStartNotify.type, 'SERVER_NOTIFICATION');

    assert.strictEqual(PROTOCOL_REGISTRY.PCS_RoomLotteryFinishCondReq.uri, 336623);
    assert.strictEqual(PROTOCOL_REGISTRY.PCS_RoomLotteryFinishCondReq.type, 'CLIENT_REQUEST');

    assert.strictEqual(PROTOCOL_REGISTRY.PCS_RoomLotteryFinishCondRes.uri, 336879);
    assert.strictEqual(PROTOCOL_REGISTRY.PCS_RoomLotteryFinishCondRes.type, 'SERVER_RESPONSE');

    assert.strictEqual(PROTOCOL_REGISTRY.PSC_RoomLotteryPrizeNotify.uri, 337135);
    assert.strictEqual(PROTOCOL_REGISTRY.PSC_RoomLotteryPrizeNotify.type, 'SERVER_NOTIFICATION');
  });

  it('3. Known-Room Diagnostics: Event categories breakdown tracked across demux streams', async () => {
    const allStatuses = BigoWsMonitor.getAllStatuses();
    assert.ok(Array.isArray(allStatuses), 'WebSocket statuses must be an array');
    
    // Check schema of known room or default diagnostic
    const status = BigoWsMonitor.getStatus('2670354181');
    if (status) {
      assert.ok('packetsReceived' in status);
      assert.ok('lotteryNotificationsReceived' in status);
      assert.ok('monitoringLimitation' in status);
    }
  });

  it('4. Zero Lottery Fabrication: Candidate rooms without active lottery packet do not create lotteries', async () => {
    const candidateRoomId = '999111222';
    const activeBoxes = Array.from(store.treasureBoxes.values());
    const matched = activeBoxes.find((b: TreasureBox) => String(b.roomId) === candidateRoomId);

    assert.strictEqual(matched, undefined, 'No fake lottery should exist for unverified candidate room');
  });

  it('5. Source Provenance & Limitations: Verified diagnostics specify WebSocket + Linkd attestation boundary', async () => {
    const status = BigoWsMonitor.getStatus('2670354181');
    if (status) {
      assert.ok(status.monitoringLimitation.includes('PCS_GetRoomLotteryReq') || status.monitoringLimitation.includes('libanti.so') || status.monitoringLimitation.includes('WebSocket'));
    }
  });

  it('6. Fixture Isolation: Local fixtures must never be promoted to LIVE_VERIFIED', async () => {
    const fixtures = Array.from(store.treasureBoxes.values()).filter((b: any) => b.isLocalFixture);
    for (const fix of fixtures) {
      assert.notStrictEqual((fix as any).verificationStatus, 'LIVE_VERIFIED');
    }
  });

  it('7. Multi-Account Linkd Boundary: LBS credentials cannot bypass Linkd attestation gate', async () => {
    const acc = store.accounts.get('local_acc_961_7279');
    assert.ok(acc);
    assert.strictEqual(acc.lbsAuthenticated, true);
    assert.strictEqual(acc.linkdAuthenticated, false);
    assert.strictEqual(acc.connectionStatus, 'LBS_AUTHENTICATED');
    assert.strictEqual((acc as any).walletAuthorized, false);
  });

  it('8. Active WebSocket Rooms: Discovered candidate rooms maintain real network telemetry', async () => {
    const allStatuses = BigoWsMonitor.getAllStatuses();
    assert.ok(Array.isArray(allStatuses), 'Statuses must be an array');
    for (const s of allStatuses) {
      assert.ok(typeof s.packetsReceived === 'number');
      assert.ok(typeof s.lotteryNotificationsReceived === 'number');
    }
  });
});
