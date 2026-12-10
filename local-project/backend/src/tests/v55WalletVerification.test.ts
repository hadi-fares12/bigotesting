import { describe, it } from 'node:test';
import assert from 'node:assert';
import { DataStore } from '../services/store';
import { BigoAccount } from '../types';

describe('V55.2 — Strict 3-State Wallet Verification Suite (node:test)', () => {
  const store = DataStore.getInstance();

  it('1. Authoritative Verified Zero sets VERIFIED_ZERO and 0 balance', async () => {
    const acc: BigoAccount = {
      id: 'acc_v55_zero',
      bigoId: '99990001',
      displayName: 'VerifiedZeroUser',
      avatarUrl: '',
      connectionStatus: 'CONNECTED',
      lastVerifiedAt: new Date().toISOString(),
      sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
      permissions: ['ALL'],
      tokenProvided: true,
      userCenterAuthenticated: true,
      diamonds: 0,
      beans: 0
    };

    await store.refreshAccountBalances(acc, 0);

    const diamondWallet = store.walletBalances.get('99990001_DIAMONDS');
    assert.ok(diamondWallet, 'diamondWallet must exist');
    assert.strictEqual(diamondWallet?.balance, 0);
    assert.strictEqual(diamondWallet?.walletState, 'VERIFIED_ZERO');
    assert.strictEqual(diamondWallet?.displayValue, '0 DIAMONDS');
    assert.strictEqual(diamondWallet?.externalStatus, 'LIVE_VERIFIED');
    assert.strictEqual(acc.diamonds, 0);
    assert.strictEqual(acc.diamondWalletState, 'VERIFIED_ZERO');
  });

  it('2. Authoritative Verified Non-Zero sets VERIFIED_NONZERO and positive balance', async () => {
    const acc: BigoAccount = {
      id: 'acc_v55_nonzero',
      bigoId: '99990002',
      displayName: 'VerifiedNonZeroUser',
      avatarUrl: '',
      connectionStatus: 'CONNECTED',
      lastVerifiedAt: new Date().toISOString(),
      sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
      permissions: ['ALL'],
      tokenProvided: true,
      userCenterAuthenticated: true,
      diamonds: 350,
      beans: 1200
    };

    await store.refreshAccountBalances(acc, 350);

    const diamondWallet = store.walletBalances.get('99990002_DIAMONDS');
    assert.ok(diamondWallet, 'diamondWallet must exist');
    assert.strictEqual(diamondWallet?.balance, 350);
    assert.strictEqual(diamondWallet?.walletState, 'VERIFIED_NONZERO');
    assert.strictEqual(diamondWallet?.displayValue, '350 DIAMONDS');
    assert.strictEqual(acc.diamonds, 350);
    assert.strictEqual(acc.diamondWalletState, 'VERIFIED_NONZERO');
  });

  it('3. Missing or Unauthenticated Wallet Balance must be UNAVAILABLE with null balance', async () => {
    const lbsOnlyAcc: BigoAccount = {
      id: 'local_acc_961_7279',
      bigoId: '519501595',
      displayName: 'BigoUser_519501595',
      avatarUrl: '',
      connectionStatus: 'LBS_AUTHENTICATED',
      lastVerifiedAt: new Date().toISOString(),
      sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
      permissions: ['ALL'],
      tokenProvided: false,
      userCenterAuthenticated: false,
      lbsAuthenticated: true,
      linkdAuthenticated: false,
      diamonds: null,
      beans: null
    };

    await store.refreshAccountBalances(lbsOnlyAcc);

    const diamondWallet = store.walletBalances.get('519501595_DIAMONDS');
    assert.ok(diamondWallet, 'diamondWallet must exist');
    assert.strictEqual(diamondWallet?.balance, null);
    assert.strictEqual(diamondWallet?.walletState, 'UNAVAILABLE');
    assert.strictEqual(diamondWallet?.displayValue, 'REAL WALLET BALANCE UNAVAILABLE');
    assert.strictEqual(diamondWallet?.externalStatus, 'AUTHORIZATION_REQUIRED');
    assert.strictEqual(lbsOnlyAcc.diamonds, null);
    assert.strictEqual(lbsOnlyAcc.diamondWalletState, 'UNAVAILABLE');

    const beanWallet = store.walletBalances.get('519501595_BEANS');
    assert.ok(beanWallet, 'beanWallet must exist');
    assert.strictEqual(beanWallet?.balance, null);
    assert.strictEqual(beanWallet?.walletState, 'UNAVAILABLE');
    assert.strictEqual(beanWallet?.displayValue, 'REAL WALLET BALANCE UNAVAILABLE');
    assert.strictEqual(lbsOnlyAcc.beans, null);
    assert.strictEqual(lbsOnlyAcc.beanWalletState, 'UNAVAILABLE');
  });

  it('4. Public Studio Statistic 708 Beans is isolated under STUDIO_BEANS and never overwrites viewer wallet', async () => {
    const acc: BigoAccount = {
      id: 'local_acc_961_7279',
      bigoId: '519501595',
      displayName: 'BigoUser_519501595',
      avatarUrl: '',
      connectionStatus: 'LBS_AUTHENTICATED',
      lastVerifiedAt: new Date().toISOString(),
      sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
      permissions: ['ALL'],
      tokenProvided: false,
      userCenterAuthenticated: false,
      diamonds: null,
      beans: null
    };

    const studioResponse = {
      success: true,
      uid: 519501595,
      bean: 708,
      nickname: 'BigoUser_519501595',
      verifiedAt: new Date().toISOString(),
      source: 'https://ta.bigo.tv/official_website/OUserCenter/getUserInfoStudio'
    };

    await store.refreshAccountBalances(acc, undefined, studioResponse);

    // Spendable viewer beans must remain UNAVAILABLE / null
    const viewerBeans = store.walletBalances.get('519501595_BEANS');
    assert.strictEqual(viewerBeans?.balance, null);
    assert.strictEqual(viewerBeans?.walletState, 'UNAVAILABLE');

    // Studio metric must be saved separately
    const studioBeans = store.walletBalances.get('519501595_STUDIO_BEANS');
    assert.ok(studioBeans, 'studioBeans must exist');
    assert.strictEqual(studioBeans?.balance, 708);
    assert.strictEqual(studioBeans?.isPublicProfileData, true);
    assert.strictEqual(studioBeans?.spendableInRooms, false);
    assert.ok(studioBeans?.displayValue.includes('708 BEANS (Studio Broadcaster Metric)'));
    assert.strictEqual(acc.publicStudioBeans, 708);
  });

  it('5. ReconcileAccountRecord never silently converts null wallet values to zero', () => {
    const unverifiedAcc: BigoAccount = {
      id: 'acc_recon_test',
      bigoId: '519501595',
      displayName: 'UnverifiedAccount',
      avatarUrl: '',
      connectionStatus: 'LBS_AUTHENTICATED',
      lastVerifiedAt: null,
      sessionExpiresAt: null,
      permissions: [],
      tokenProvided: false,
      diamonds: null,
      beans: null
    };

    const reconciled = store.reconcileAccountRecord(unverifiedAcc);
    assert.strictEqual(reconciled.diamonds, null);
    assert.strictEqual(reconciled.beans, null);
    assert.strictEqual(reconciled.diamondWalletState, 'UNAVAILABLE');
    assert.strictEqual(reconciled.beanWalletState, 'UNAVAILABLE');
    assert.strictEqual(reconciled.walletAuthorized, false);
  });
});
