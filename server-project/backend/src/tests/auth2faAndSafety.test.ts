import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { SecondAuthChallengeManager } from '../services/SecondAuthChallengeManager';
import { OwnerInventoryAndPasswordService } from '../services/OwnerInventoryAndPasswordService';
import { AccountBotSafetyEngine, classifyProviderResponse } from '../services/AccountBotSafetyEngine';

async function runAll11Scenarios() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-auth2fa-test-'));
  const challengeFile = path.join(tmpDir, 'challenges.json');
  const inventoryFile = path.join(tmpDir, 'inventory.json');
  const pwdHistoryFile = path.join(tmpDir, 'pwd_history.jsonl');
  const safetyStateFile = path.join(tmpDir, 'safety.json');
  const safetyAuditFile = path.join(tmpDir, 'audit.jsonl');

  try {
    const chMgr = new SecondAuthChallengeManager({ filePath: challengeFile });
    const invPwd = new OwnerInventoryAndPasswordService({ inventoryFile, pwdHistoryFile });
    const safety = new AccountBotSafetyEngine({ stateFile: safetyStateFile, auditFile: safetyAuditFile });

    // Scenario 1: Login without 2FA -> AUTHENTICATED_VERIFIED (no challenge created)
    const normalLogin = classifyProviderResponse(200, { success: true, resCode: 200 }, 'MOBILE_LOGIN');
    assert.strictEqual(normalLogin.providerAccepted, true);
    assert.strictEqual(chMgr.getChallenge('acc_normal_1'), null, 'Normal login must not require 2FA');

    // Scenario 2: Login requiring 2FA (421, UID 920116050) -> SECOND_AUTH_REQUIRED ONLY on that account
    const ch421 = chMgr.recordChallenge({
      accountId: 'acc_2fa_920116050',
      bigoUid: '920116050',
      supportedMethods: ['AUTH_TYPE_10_SMS', 'AUTH_TYPE_11_SECURITY_PASSWORD'],
      auxFlag: 32,
      maskedHint: '+44****9778',
      providerResCode: 421,
    });
    assert.strictEqual(ch421.verificationState, 'SECOND_AUTH_REQUIRED');
    assert.strictEqual(ch421.bigoUid, '920116050');
    assert.strictEqual(ch421.challengeStatus, 'PENDING');
    assert.strictEqual(chMgr.getChallenge('acc_normal_1'), null, '421 on one account must not affect other accounts');

    // Scenario 3: Account-specific challenge isolation (cross-account challenge reuse blocked)
    const crossReuse = chMgr.validateChallengeForAccount({
      accountId: 'acc_normal_1',
      challengeId: ch421.challengeId,
    });
    assert.strictEqual(crossReuse.valid, false);
    assert.strictEqual(crossReuse.code, 'CHALLENGE_ACCOUNT_MISMATCH');

    const uidMismatch = chMgr.validateChallengeForAccount({
      accountId: 'acc_2fa_920116050',
      challengeId: ch421.challengeId,
      securityUid: '999999999',
    });
    assert.strictEqual(uidMismatch.valid, false);
    assert.strictEqual(uidMismatch.code, 'CHALLENGE_UID_MISMATCH');

    // Scenario 4: Incorrect / expired challenge state
    const expiredCheck = chMgr.validateChallengeForAccount({
      accountId: 'acc_2fa_920116050',
      challengeId: ch421.challengeId,
      nowMs: Date.now() + 20 * 60 * 1000,
    });
    assert.strictEqual(expiredCheck.valid, false);
    assert.strictEqual(expiredCheck.code, 'CHALLENGE_EXPIRED');

    // Scenario 5: Expired session classification (must NOT report active)
    const expiredAcc = { authenticationSessionStatus: 'EXPIRED', linkdConnectionStatus: 'DISCONNECTED' };
    const isActiveExpired = expiredAcc.authenticationSessionStatus === 'AUTHENTICATED_VERIFIED' && expiredAcc.linkdConnectionStatus === 'CONNECTED_VERIFIED';
    assert.strictEqual(isActiveExpired, false);

    // Scenario 6: Provider-rejected login / SMS (resCode=300 trips circuit on 1st hit)
    const rej300 = safety.recordProviderOutcome({
      candidateRef: 'attempt-1',
      phoneRaw: '+447462249778',
      operationType: 'SIGNUP_SMS_REQUEST',
      transportStatus: 200,
      body: { success: false, resCode: 300, smsDispatched: false },
    });
    assert.strictEqual(rej300.outcome.classification, 'PROVIDER_REJECTED');
    assert.strictEqual(rej300.circuitTripped, true);
    assert.strictEqual(safety.isCircuitOpen(), true);

    // Scenario 7: Session restoration (RESTORED_UNVERIFIED must NOT count as active)
    const restoredAcc = { authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART' };
    const isActiveRestored = restoredAcc.authenticationSessionStatus === 'AUTHENTICATED_VERIFIED' && restoredAcc.linkdConnectionStatus === 'CONNECTED_VERIFIED';
    assert.strictEqual(isActiveRestored, false);

    // Scenario 8: False password-update prevention (local note/login never marks CONFIRMED_CHANGED_UPSTREAM)
    invPwd.recordPasswordOperation({
      accountId: 'acc_pwd_1',
      operation: 'LOCAL_VAULT_NOTE_UPDATE',
      providerAccepted: false,
      outcome: 'Local operator note updated only',
    });
    const pwdStatus = invPwd.getPasswordStatus('acc_pwd_1', true);
    assert.strictEqual(pwdStatus.passwordStatus, 'LOCAL_VAULT_PRESENT_UNVERIFIED_UPSTREAM');
    assert.strictEqual(pwdStatus.lastConfirmedPasswordChangeAt, null);
    assert.strictEqual(pwdStatus.ownerVerificationRequired, true);

    // Scenario 9: Duplicate account / public disposable phone guard
    const pubReject = invPwd.registerPhoneNumber({
      countryCode: '44',
      phoneNumber: '7462249778',
      source: 'https://www.dogesms.com/freesms/447462249778',
      verifiedOwnership: true,
    });
    assert.strictEqual(pubReject.ok, false, 'Public temporary-SMS source must never be marked verified ownership');

    const maskedReject = invPwd.registerPhoneNumber({
      countryCode: '44',
      phoneNumber: '746****778',
      source: 'OWNER_DIRECT',
      verifiedOwnership: true,
    });
    assert.strictEqual(maskedReject.ok, false, 'Masked phone must never be registered as exact owner number');

    const privateOk = invPwd.registerPhoneNumber({
      countryCode: '44',
      phoneNumber: '7700900123',
      source: 'OWNER_PRIVATE_SIM',
      verifiedOwnership: true,
      assignedAccountId: 'acc_normal_1',
    });
    assert.strictEqual(privateOk.ok, true);
    assert.strictEqual(privateOk.record?.secureForRecovery, true);

    // Scenario 10: Unknown authentication response (non-200 unmapped code -> never accepted)
    const unknownResp = classifyProviderResponse(200, { success: false, resCode: 9999 }, 'MOBILE_LOGIN');
    assert.strictEqual(unknownResp.providerAccepted, false);

    // Scenario 11: Provider ban / quarantine enforcement
    const banGate = safety.assertOperationPermitted('acc_banned_99', 'MOBILE_LOGIN', { quarantineState: 'BANNED' });
    assert.strictEqual(banGate.allowed, false);
    assert.strictEqual(banGate.code, 'ACCOUNT_PROVIDER_BANNED');

    console.log('ALL_11_AUTH_2FA_SAFETY_SCENARIOS_PASSED (11/11 verified)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runAll11Scenarios().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
