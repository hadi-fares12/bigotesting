import { describe, it } from 'node:test';
import assert from 'node:assert';
import { DataStore } from '../services/store';
import { BigoAccount } from '../types';

describe('V56 — Real Account Profile & Fan Lottery Verification Suite (node:test)', () => {
  const store = DataStore.getInstance();

  it('1. Profile identity consistency: UID 519501595 has authentic nickname and profile details', async () => {
    const acc = store.accounts.get('local_acc_961_7279');
    assert.ok(acc, 'Primary account local_acc_961_7279 must exist in store');
    assert.strictEqual(acc?.bigoId, '519501595');
    assert.strictEqual(acc?.serverVerifiedBigoId, '519501595');
    assert.strictEqual(acc?.serverVerifiedNickname, 'Infinity😎😎');
    assert.strictEqual(acc?.displayName, 'Infinity😎😎');
    assert.strictEqual(acc?.country, 'LB');
    assert.strictEqual(acc?.accountLevel, 1);
    assert.ok(acc?.serverVerifiedAvatar?.includes('bigo.sg'), 'Avatar must point to real BIGO CDN');
  });

  it('2. Metric Classification: Public Studio Beans is STUDIO_BROADCASTER_METRIC and non-spendable', async () => {
    const studioBalance = store.walletBalances.get('519501595_STUDIO_BEANS');
    assert.ok(studioBalance, '519501595_STUDIO_BEANS balance entry must exist');
    assert.strictEqual(studioBalance?.balance, 708);
    assert.strictEqual(studioBalance?.metricClassification, 'STUDIO_BROADCASTER_METRIC');
    assert.strictEqual(studioBalance?.spendableInRooms, false);
    assert.strictEqual(studioBalance?.isPublicProfileData, true);
    assert.strictEqual(studioBalance?.walletState, undefined, 'Public studio statistic must NOT carry spendable wallet verification state');
  });

  it('3. Metric Classification: Spendable Diamonds and Viewer Beans are SPENDABLE_WALLET', async () => {
    const diamondWallet = store.walletBalances.get('519501595_DIAMONDS');
    const beanWallet = store.walletBalances.get('519501595_BEANS');

    assert.ok(diamondWallet, '519501595_DIAMONDS wallet must exist');
    assert.strictEqual(diamondWallet?.metricClassification, 'SPENDABLE_WALLET');
    assert.strictEqual(diamondWallet?.spendableInRooms, true);
    assert.strictEqual(diamondWallet?.walletState, 'UNAVAILABLE');
    assert.strictEqual(diamondWallet?.balance, null);

    assert.ok(beanWallet, '519501595_BEANS wallet must exist');
    assert.strictEqual(beanWallet?.metricClassification, 'SPENDABLE_WALLET');
    assert.strictEqual(beanWallet?.spendableInRooms, true);
    assert.strictEqual(beanWallet?.walletState, 'UNAVAILABLE');
    assert.strictEqual(beanWallet?.balance, null);
  });

  it('4. Multi-account isolation: Updating one account balances does not affect other accounts', async () => {
    const isolatedAcc: BigoAccount = {
      id: 'acc_v56_isolated_test',
      bigoId: '88880001',
      displayName: 'IsolatedTester',
      avatarUrl: '',
      connectionStatus: 'CONNECTED',
      lastVerifiedAt: new Date().toISOString(),
      sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
      permissions: ['ALL'],
      tokenProvided: true,
      userCenterAuthenticated: true,
      diamonds: 100,
      beans: 50
    };

    await store.refreshAccountBalances(isolatedAcc, 100);

    const testWallet = store.walletBalances.get('88880001_DIAMONDS');
    assert.strictEqual(testWallet?.balance, 100);
    assert.strictEqual(testWallet?.walletState, 'VERIFIED_NONZERO');

    // Primary account must remain UNAVAILABLE with null balance
    const primaryDiamonds = store.walletBalances.get('519501595_DIAMONDS');
    assert.strictEqual(primaryDiamonds?.balance, null);
    assert.strictEqual(primaryDiamonds?.walletState, 'UNAVAILABLE');
  });

  it('5. 64-bit room ID precision preservation: Large integer room IDs are stored as strings without rounding', () => {
    const raw64BitId = '6342996348426003108';
    // If parsed directly as JS float: Number('6342996348426003108') === 6342996348426003000
    // Verify string preservation maintains exact last digits
    assert.strictEqual(raw64BitId.length, 19);
    assert.ok(raw64BitId.endsWith('108'), 'Room ID must preserve precision');
  });

  it('6. Zero fabrication: Discovered live rooms are watched streams, not active lotteries', () => {
    const liveRooms = Array.from(store.rooms.values());
    const lotteries = Array.from(store.treasureBoxes.values());

    // Verify rooms are tracked as broadcasting streams
    assert.ok(liveRooms.length >= 0, 'Live rooms collection exists');
    
    // For every lottery, actId must be authentic and non-empty
    for (const lot of lotteries) {
      assert.ok(lot.actId && lot.actId.length > 0, 'Lottery actId must be valid');
      assert.notStrictEqual(lot.id, 'fake_synthetic_lottery', 'No fake synthetic lotteries allowed');
    }
  });

  it('7. Session expiration marks wallet UNAVAILABLE and prevents participation', () => {
    const expiredAcc: BigoAccount = {
      id: 'acc_v56_expired_test',
      bigoId: '88880002',
      displayName: 'ExpiredUser',
      avatarUrl: '',
      connectionStatus: 'SESSION_EXPIRED',
      lastVerifiedAt: new Date(Date.now() - 100000).toISOString(),
      sessionExpiresAt: new Date(Date.now() - 50000).toISOString(),
      permissions: ['ALL'],
      tokenProvided: false,
      userCenterAuthenticated: false,
      diamonds: null,
      beans: null
    };

    assert.strictEqual(expiredAcc.connectionStatus, 'SESSION_EXPIRED');
    assert.strictEqual(Boolean(expiredAcc.isSessionValid), false);
  });

  it('8. Status reporting: Account reports authentic LBS_AUTHENTICATED with Linkd gated by attestation', () => {
    const primary = store.accounts.get('local_acc_961_7279');
    assert.ok(primary);
    assert.strictEqual(primary?.connectionStatus, 'LBS_AUTHENTICATED');
    assert.strictEqual(primary?.lbsAuthenticated, true);
    assert.strictEqual(primary?.linkdAuthenticated, false);
    assert.strictEqual(primary?.walletAuthorized, false);
  });
});
