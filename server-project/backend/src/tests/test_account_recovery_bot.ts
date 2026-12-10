/**
 * Isolated unit test suite for AccountRecoveryBotService.
 * Uses temp state/quarantine files and stubbed store/javaClient/mariadbSync.
 * Zero live network calls, zero mutation of real data files.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AccountRecoveryBotService, maskPhoneNumber } from '../services/accountRecoveryBotService';
import { clearQuarantineCache } from '../services/reloginQuarantine';

async function runTests() {
  process.env.NODE_ENV = 'test';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigogreedy-recovery-bot-test-'));
  const stateFilePath = path.join(tmpDir, 'account_recovery_bot_state.json');
  const quarantineFilePath = path.join(tmpDir, 'relogin_quarantine.json');

  let passed = 0;
  const test = async (name: string, fn: () => Promise<void> | void) => {
    try {
      await fn();
      console.log(`  [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  [FAIL] ${name}: ${err.message}`);
      throw err;
    }
  };

  console.log('=== ACCOUNT RECOVERY BOT ISOLATED UNIT TESTS ===');

  const buildFixtures = () => {
    const accounts = new Map<string, any>();
    // P1: 2 clean unverified accounts
    accounts.set('acc_p1_low', {
      id: 'acc_p1_low', bigoId: '10001', displayName: 'Clean Low',
      userSuppliedPhone: '+31612340764', diamonds: 5, beans: 0,
      sessionVerificationState: 'RESTORED_UNVERIFIED',
    });
    accounts.set('acc_p1_high', {
      id: 'acc_p1_high', bigoId: '10002', displayName: 'Clean High',
      userSuppliedPhone: '+447911123456', diamonds: 50, beans: 10,
      sessionVerificationState: 'UNVERIFIED',
    });

    // P2: 4 KICKED accounts holding 494 diamonds total (200 + 150 + 100 + 44 = 494)
    accounts.set('acc_p2_b', {
      id: 'acc_p2_b', bigoId: '20002', displayName: 'Kicked 150',
      userSuppliedPhone: '+31611110002', diamonds: 150, beans: 0,
      sessionVerificationState: 'RESTORED_UNVERIFIED',
    });
    accounts.set('acc_p2_a', {
      id: 'acc_p2_a', bigoId: '20001', displayName: 'Kicked 200',
      userSuppliedPhone: '+31611110001', diamonds: 200, beans: 12,
      sessionVerificationState: 'RESTORED_UNVERIFIED',
    });
    accounts.set('acc_p2_d', {
      id: 'acc_p2_d', bigoId: '20004', displayName: 'Kicked 44',
      userSuppliedPhone: '+31611110004', diamonds: 44, beans: 0,
      sessionVerificationState: 'RESTORED_UNVERIFIED',
    });
    accounts.set('acc_p2_c', {
      id: 'acc_p2_c', bigoId: '20003', displayName: 'Kicked 100',
      userSuppliedPhone: '+31611110003', diamonds: 100, beans: 5,
      sessionVerificationState: 'RESTORED_UNVERIFIED',
    });

    // P3: 2 KICKED accounts with 0 balance
    accounts.set('acc_p3_z', {
      id: 'acc_p3_z', bigoId: '30002', displayName: 'Kicked Zero Z',
      userSuppliedPhone: '+31622220002', diamonds: 0, beans: 0,
      sessionVerificationState: 'UNVERIFIED',
    });
    accounts.set('acc_p3_a', {
      id: 'acc_p3_a', bigoId: '30001', displayName: 'Kicked Zero A',
      userSuppliedPhone: '+31622220001', diamonds: 0, beans: 0,
      sessionVerificationState: 'UNVERIFIED',
    });

    // P4: 666 BANNED accounts (strictly excluded)
    for (let i = 1; i <= 666; i++) {
      const id = `acc_banned_${String(i).padStart(4, '0')}`;
      accounts.set(id, {
        id, bigoId: String(900000 + i), displayName: `Banned ${i}`,
        userSuppliedPhone: `+1555000${String(i).padStart(4, '0')}`, diamonds: 999, beans: 0,
        sessionVerificationState: 'RESTORED_UNVERIFIED',
      });
    }

    // Verified active account
    accounts.set('acc_verified_1', {
      id: 'acc_verified_1', bigoId: '50001', displayName: 'Live Verified',
      userSuppliedPhone: '+31699990001', diamonds: 10, beans: 0,
      sessionVerificationState: 'VERIFIED',
    });

    const quarantineObj: Record<string, string> = {
      acc_p2_a: 'KICKED',
      acc_p2_b: 'KICKED',
      acc_p2_c: 'KICKED',
      acc_p2_d: 'KICKED',
      acc_p3_a: 'KICKED',
      acc_p3_z: 'KICKED',
    };
    for (let i = 1; i <= 666; i++) {
      quarantineObj[`acc_banned_${String(i).padStart(4, '0')}`] = 'BANNED';
    }
    fs.writeFileSync(quarantineFilePath, JSON.stringify(quarantineObj, null, 2), 'utf8');
    clearQuarantineCache();

    const stubStore = {
      accounts,
      persistCalls: 0,
      persistStateToDisk() { this.persistCalls++; },
    };

    const calls = {
      reconnect: [] as string[],
      smsRequest: [] as any[],
      verify: [] as any[],
      dbSync: 0,
    };

    const stubJavaClient = {
      async reconnectMobileAuth(params: { accountId: string }) {
        calls.reconnect.push(params.accountId);
        if (params.accountId === 'acc_p1_high') {
          return { success: true, resCode: 200, isAuthenticated: true };
        }
        return { success: false, resCode: 527, message: 'Session expired' };
      },
      async callJava(route: string, opts: any) {
        if (route === '/internal/accounts/sms-request') {
          calls.smsRequest.push(opts.body);
          return { success: true, resCode: 200, smsDispatched: true, message: 'OTP dispatched' };
        }
        throw new Error(`Unexpected callJava route: ${route}`);
      },
      async verifyMobileAuth(params: { accountId: string; verificationCode: string }) {
        calls.verify.push(params);
        if (params.verificationCode === '123456') {
          return { success: true, resCode: 200, isAuthenticated: true };
        }
        return { success: false, resCode: 525, message: 'Invalid OTP code' };
      },
    };

    const stubMariadb = {
      async syncNow() {
        calls.dbSync++;
        return { enabled: true, connected: true };
      },
    };

    return { stubStore, stubJavaClient, stubMariadb, calls };
  };

  try {
    await test('1. Priority ordering: P1 (2 clean) -> P2 (4 kicked, 494 diamonds DESC) -> P3 (remaining kicked) -> P4 (666 banned excluded)', () => {
      if (fs.existsSync(stateFilePath)) fs.unlinkSync(stateFilePath);
      const { stubStore, stubJavaClient, stubMariadb } = buildFixtures();
      const bot = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });

      const state = bot.runLocalAudit();
      assert.strictEqual(state.counts.totalAudited, 2 + 4 + 2 + 666 + 1);
      assert.strictEqual(state.counts.providerRestricted, 666);
      assert.strictEqual(state.counts.verifiedActive, 1);
      assert.strictEqual(state.counts.recoveryEligible, 8);

      // P1: 2 clean unverified sorted by diamonds DESC
      assert.strictEqual(state.accounts[0].accountId, 'acc_p1_high');
      assert.strictEqual(state.accounts[0].priority, 'P1_CLEAN_UNVERIFIED');
      assert.strictEqual(state.accounts[1].accountId, 'acc_p1_low');
      assert.strictEqual(state.accounts[1].priority, 'P1_CLEAN_UNVERIFIED');

      // P2: 4 kicked with balance sorted by diamonds DESC (200, 150, 100, 44 = 494)
      const p2 = state.accounts.slice(2, 6);
      assert.deepStrictEqual(p2.map((a) => a.accountId), ['acc_p2_a', 'acc_p2_b', 'acc_p2_c', 'acc_p2_d']);
      assert.strictEqual(p2.reduce((sum, a) => sum + (a.diamonds || 0), 0), 494);

      // P3: 2 kicked zero-balance sorted by accountId ASC
      const p3 = state.accounts.slice(6, 8);
      assert.deepStrictEqual(p3.map((a) => a.accountId), ['acc_p3_a', 'acc_p3_z']);
      assert.ok(p3.every((a) => a.priority === 'P3_KICKED_ZERO_BALANCE'));

      // P4: 666 banned excluded with PROVIDER_RESTRICTED stage
      const p4 = state.accounts.slice(8, 8 + 666);
      assert.strictEqual(p4.length, 666);
      assert.ok(p4.every((a) => a.priority === 'P4_PROVIDER_RESTRICTED' && a.stage === 'PROVIDER_RESTRICTED'));

      // Phone masking check
      assert.strictEqual(maskPhoneNumber('+31612340764'), '+31****0764');
      assert.strictEqual(state.accounts[1].phoneMasked, '+31****0764');
    });

    await test('2. PROVIDER_RESTRICTED (BANNED) accounts rejected with 403 on validateAccount, requestOwnerOtp, submitOwnerOtp', async () => {
      const { stubStore, stubJavaClient, stubMariadb, calls } = buildFixtures();
      const bot = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });
      bot.runLocalAudit();

      const r1 = await bot.validateAccount('acc_banned_0001');
      assert.strictEqual(r1.ok, false);
      assert.strictEqual(r1.statusCode, 403);
      assert.strictEqual(r1.errorCode, 'PROVIDER_RESTRICTED_ACCOUNT');

      const r2 = await bot.requestOwnerOtp('acc_banned_0001');
      assert.strictEqual(r2.ok, false);
      assert.strictEqual(r2.statusCode, 403);
      assert.strictEqual(r2.errorCode, 'PROVIDER_RESTRICTED_ACCOUNT');

      const r3 = await bot.submitOwnerOtp('acc_banned_0001', '123456');
      assert.strictEqual(r3.ok, false);
      assert.strictEqual(r3.statusCode, 403);
      assert.strictEqual(r3.errorCode, 'PROVIDER_RESTRICTED_ACCOUNT');

      assert.strictEqual(calls.reconnect.length, 0, 'Must never call reconnectMobileAuth for BANNED account');
      assert.strictEqual(calls.smsRequest.length, 0, 'Must never call SMS OTP for BANNED account');
      assert.strictEqual(calls.verify.length, 0, 'Must never call verifyMobileAuth for BANNED account');
    });

    await test('3. start() NEVER triggers bulk SMS OTP; validates P1 one-by-one and prepares KICKED into WAITING_FOR_OWNER_OTP', async () => {
      if (fs.existsSync(stateFilePath)) fs.unlinkSync(stateFilePath);
      const { stubStore, stubJavaClient, stubMariadb, calls } = buildFixtures();
      const bot = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });

      const state = await bot.start();
      assert.strictEqual(state.runState, 'RUNNING');
      assert.strictEqual(calls.smsRequest.length, 0, 'start() MUST NOT trigger any SMS OTP calls');
      assert.deepStrictEqual(calls.reconnect, ['acc_p1_high', 'acc_p1_low'], 'start() validates P1 accounts sequentially');

      const p1High = state.accounts.find((a) => a.accountId === 'acc_p1_high')!;
      const p1Low = state.accounts.find((a) => a.accountId === 'acc_p1_low')!;
      assert.strictEqual(p1High.stage, 'RECOVERED');
      assert.strictEqual(p1Low.stage, 'REAUTH_FAILED');

      const p2a = state.accounts.find((a) => a.accountId === 'acc_p2_a')!;
      const p3a = state.accounts.find((a) => a.accountId === 'acc_p3_a')!;
      assert.strictEqual(p2a.stage, 'WAITING_FOR_OWNER_OTP');
      assert.strictEqual(p3a.stage, 'WAITING_FOR_OWNER_OTP');
      assert.strictEqual(state.counts.waitingForOwnerOtp, 6);
    });

    await test('4. pause(), resume(), stop() state persistence across reload', async () => {
      const { stubStore, stubJavaClient, stubMariadb } = buildFixtures();
      const bot1 = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });
      bot1.pause();
      assert.strictEqual(bot1.getState().runState, 'PAUSED');

      // Reload from persisted state file
      const bot2 = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });
      assert.strictEqual(bot2.getState().runState, 'PAUSED');

      await bot2.resume();
      assert.strictEqual(bot2.getState().runState, 'RUNNING');

      bot2.stop();
      const bot3 = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });
      assert.strictEqual(bot3.getState().runState, 'STOPPED');
    });

    await test('5. submitOwnerOtp() fails honestly on rejection (preserves balance) and recovers cleanly on resCode=200 (clears KICKED only, preserves BANNED)', async () => {
      if (fs.existsSync(stateFilePath)) fs.unlinkSync(stateFilePath);
      const { stubStore, stubJavaClient, stubMariadb, calls } = buildFixtures();
      const bot = AccountRecoveryBotService.resetInstanceForTest({
        stateFilePath,
        quarantineFilePath,
        store: stubStore,
        javaClient: stubJavaClient,
        mariadbSync: stubMariadb,
      });
      bot.runLocalAudit();

      // Explicit owner OTP request for single account acc_p2_a
      const otpReq = await bot.requestOwnerOtp('acc_p2_a');
      assert.strictEqual(otpReq.ok, true);
      assert.strictEqual(calls.smsRequest.length, 1);
      assert.strictEqual(calls.smsRequest[0].accountId, 'acc_p2_a');

      // Bad OTP -> REAUTH_FAILED, balance untouched (still 200 diamonds), NOT marked RECOVERED
      const badRes = await bot.submitOwnerOtp('acc_p2_a', '000000');
      assert.strictEqual(badRes.ok, false);
      assert.strictEqual(badRes.statusCode, 400);
      assert.strictEqual(badRes.account?.stage, 'REAUTH_FAILED');
      assert.strictEqual(stubStore.accounts.get('acc_p2_a').diamonds, 200, 'Stored balance must NEVER be zeroed on failure');

      // Good OTP -> RECOVERED, KICKED cleared from quarantine, BANNED untouched, store + MariaDB updated
      const goodRes = await bot.submitOwnerOtp('acc_p2_a', '123456');
      assert.strictEqual(goodRes.ok, true);
      assert.strictEqual(goodRes.statusCode, 200);
      assert.strictEqual(goodRes.account?.stage, 'RECOVERED');
      assert.strictEqual(stubStore.accounts.get('acc_p2_a').sessionVerificationState, 'VERIFIED');
      assert.ok(stubStore.accounts.get('acc_p2_a').sessionVerifiedAt);
      assert.strictEqual(stubStore.accounts.get('acc_p2_a').diamonds, 200);
      assert.ok(calls.dbSync >= 1, 'MariaDB sync should be triggered on recovery');

      const updatedQ = JSON.parse(fs.readFileSync(quarantineFilePath, 'utf8'));
      assert.strictEqual(updatedQ['acc_p2_a'], undefined, 'KICKED entry must be cleared on genuine recovery');
      assert.strictEqual(updatedQ['acc_p2_b'], 'KICKED', 'Other KICKED entries must remain isolated');
      assert.strictEqual(updatedQ['acc_banned_0001'], 'BANNED', 'BANNED entries must NEVER be removed');
      assert.ok(goodRes.state.history.some((h) => h.accountId === 'acc_p2_a' && h.outcome === 'SUCCESS'));
    });

    await test('6. AutoBotManager (Account Creation Bot) source & state file remain completely separate and untouched', () => {
      const recoverySrcPath = path.resolve(__dirname, '../../src/services/accountRecoveryBotService.ts');
      const recoverySrc = fs.readFileSync(recoverySrcPath, 'utf8');
      assert.strictEqual(recoverySrc.includes('AutoBotManager'), false, 'Recovery bot must not import or mix with AutoBotManager');
      assert.strictEqual(recoverySrc.includes('auto_bot_state.json'), false, 'Recovery bot must not touch auto_bot_state.json');
    });

    console.log(`\nALL ${passed} ACCOUNT RECOVERY BOT UNIT TESTS PASSED!`);
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
  }
}

runTests()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Account Recovery Bot Unit Tests FAILED:', err);
    process.exit(1);
  });
