import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AccountValidationService, PolicyOperation } from '../services/AccountValidationService';
import { AccountEligibilityClassifier } from '../services/AccountEligibilityClassifier';
import { classifyRecoveryFailure } from '../services/autoRelogin';
import { AccountBotSafetyEngine, classifyProviderResponse } from '../services/AccountBotSafetyEngine';
import { SecondAuthChallengeManager } from '../services/SecondAuthChallengeManager';

async function runAll20PolicyAndRecoveryTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-val20-'));
  const now = Date.now();
  const freshIso = new Date(now - 60_000).toISOString();
  const futureExp = now + 12 * 3600_000;

  try {
    const blFile = path.join(tmpDir, 'permanent_blacklist.json');
    const histFile = path.join(tmpDir, 'validation_history.jsonl');
    const clsFile = path.join(tmpDir, 'groups.json');
    const clsHistFile = path.join(tmpDir, 'group_hist.jsonl');
    const chFile = path.join(tmpDir, 'challenges.json');
    const safetyFile = path.join(tmpDir, 'safety.json');
    const auditFile = path.join(tmpDir, 'audit.jsonl');

    const classifier = new AccountEligibilityClassifier({ stateFile: clsFile, historyFile: clsHistFile });
    const valSvc = new AccountValidationService({ blacklistFile: blFile, historyFile: histFile });
    const chMgr = new SecondAuthChallengeManager({ filePath: chFile });
    const safety = new AccountBotSafetyEngine({ stateFile: safetyFile, auditFile });

    const healthyAcc = {
      id: 'acc_healthy_1',
      serverVerifiedBigoId: '919000101',
      authenticationSessionStatus: 'AUTHENTICATED_VERIFIED',
      linkdConnectionStatus: 'CONNECTED_VERIFIED',
      sessionExpiresAt: futureExp,
      lastVerifiedAt: freshIso,
      lotteryDirectoryAuthorized: true,
      participationAuthorized: true,
      recentLotteryEnteredAt: freshIso,
      capabilityMatrix: { liveRoom: 'VERIFIED' },
      diamonds: 25,
      beans: 4,
      quarantineOverride: null as null,
      hasPending2faOverride: false,
      recoveryStateOverride: null as null,
    };

    const bannedAcc = {
      ...healthyAcc,
      id: 'acc_banned_1',
      serverVerifiedBigoId: '919000666',
      quarantineOverride: 'BANNED' as const,
    };
    valSvc.addToBlacklist({
      accountId: 'acc_banned_1',
      bigoUid: '919000666',
      reason: 'PCS_GlobalKick URI 34839 reasonCode=2 account_ban_status=1',
      source: 'PROVIDER_BAN',
      providerBanned: true,
    });

    // 1. Healthy verified account remains operational
    assert.strictEqual(valSvc.evaluateAccountOperation(healthyAcc, 'FAN_LOTTERY', { nowMs: now, classifier }).decision, 'ALLOWED', 'Case 1 failed');
    assert.strictEqual(valSvc.evaluateAccountOperation(healthyAcc, 'ROOM_WATCH', { nowMs: now, classifier }).decision, 'ALLOWED', 'Case 1 watch failed');

    // 2. Transient network failure reconnects correctly (eligible for bounded AUTO_RELOGIN)
    const transientFail = classifyRecoveryFailure('ERROR ETIMEDOUT socket hang up', null);
    assert.strictEqual(transientFail.recoveryState, 'ELIGIBLE_TRANSIENT', 'Case 2 failed');
    assert.strictEqual(transientFail.stopRetrying, false);

    // 3. Globally banned account never reconnects
    assert.strictEqual(valSvc.evaluateAccountOperation(bannedAcc, 'AUTO_RELOGIN', { nowMs: now, classifier }).decision, 'PROVIDER_RESTRICTED', 'Case 3 failed');
    assert.strictEqual(valSvc.removeFromBlacklist('acc_banned_1').ok, false, 'Case 3 provider ban must be immutable');

    // 4-9. Blacklisted account blocked from gifts, room join, room watch, Fan Lottery, chat, wallet ops
    const blockedOps: PolicyOperation[] = [
      'GIFT_SEND',          // 4
      'ROOM_JOIN',          // 5
      'ROOM_WATCH',         // 6
      'FAN_LOTTERY',        // 7
      'CHAT_SEND',          // 8
      'WALLET_QUERY',       // 9a
      'WALLET_TRANSACTION', // 9b
    ];
    for (const op of blockedOps) {
      const r = valSvc.evaluateAccountOperation(bannedAcc, op, { nowMs: now, classifier });
      assert.strictEqual(r.decision, 'PROVIDER_RESTRICTED', `Cases 4-9 failed for ${op}`);
      assert.strictEqual(r.validationState, 'BLACKLISTED');
    }

    // 10. KICKED account never silently becomes verified
    const kickedAcc = { ...healthyAcc, id: 'acc_kicked_1', quarantineOverride: 'KICKED' as const };
    const kickedVal = valSvc.validateAccount(kickedAcc, { nowMs: now, classifier });
    assert.strictEqual(kickedVal.validationState, 'OWNER_ACTION_REQUIRED', 'Case 10 failed');
    assert.notStrictEqual(valSvc.evaluateAccountOperation(kickedAcc, 'FAN_LOTTERY', { nowMs: now, classifier }).decision, 'ALLOWED');

    // 11. 421 requires account-specific official verification
    chMgr.recordChallenge({ accountId: 'acc_421_1', bigoUid: '920116050', supportedMethods: ['AUTH_TYPE_10_SMS', 'AUTH_TYPE_11_SECURITY_PASSWORD'], providerResCode: 421 });
    const acc421 = { ...healthyAcc, id: 'acc_421_1', serverVerifiedBigoId: '920116050', latestAttemptResCode: 421, hasPending2faOverride: true };
    const r421 = valSvc.evaluateAccountOperation(acc421, 'FAN_LOTTERY', { nowMs: now, classifier });
    assert.strictEqual(r421.decision, 'OWNER_ACTION_REQUIRED', 'Case 11 failed');

    // 12. 401 invalid credentials stops automated retries (sticky even after 466)
    const r401 = classifyRecoveryFailure('Invalid Credentials (401)', 401, null);
    assert.strictEqual(r401.recoveryState, 'TERMINAL_401_CREDENTIAL_REVIEW', 'Case 12 failed');
    assert.strictEqual(r401.stopRetrying, true);
    const r401Then466 = classifyRecoveryFailure('Temporary Cooldown Active (466)', 466, { recoveryState: 'TERMINAL_401_CREDENTIAL_REVIEW', hasCredentialFailure401: true });
    assert.strictEqual(r401Then466.stopRetrying, true, 'Case 12 sticky 401 failed');

    // 13. 466 cooldown is respected
    const r466 = classifyRecoveryFailure('Temporary Cooldown Active (466)', 466, null);
    assert.strictEqual(r466.isThrottle, true, 'Case 13 failed');
    const acc466 = { ...healthyAcc, id: 'acc_466_1', latestAttemptResCode: 466, authState: 'SERVER_REJECTED', lastFailureReason: 'Temporary Cooldown Active (466)' };
    assert.strictEqual(valSvc.evaluateAccountOperation(acc466, 'FAN_LOTTERY', { nowMs: now, classifier }).decision, 'PROVIDER_RESTRICTED', 'Case 13 lottery must be blocked during 466');

    // 14. Account isolation prevents data crossover (concurrent locks + challenge isolation)
    const cross = chMgr.validateChallengeForAccount({ accountId: 'acc_healthy_1', challengeId: chMgr.getChallenge('acc_421_1')!.challengeId });
    assert.strictEqual(cross.valid, false, 'Case 14 challenge crossover failed');
    const lockOrder: string[] = [];
    await Promise.all([
      safety.withAccountLock('acc_healthy_1', 'OP', async () => { lockOrder.push('1a'); await new Promise(r => setTimeout(r, 15)); lockOrder.push('1b'); }),
      safety.withAccountLock('acc_healthy_1', 'OP', async () => { lockOrder.push('2a'); lockOrder.push('2b'); }),
    ]);
    assert.deepStrictEqual(lockOrder, ['1a', '1b', '2a', '2b'], 'Case 14 lock serialization failed');

    // 15. Worker restart preserves blacklist and quarantine
    const valSvcReloaded = new AccountValidationService({ blacklistFile: blFile, historyFile: histFile });
    assert.ok(valSvcReloaded.isExplicitlyBlacklisted('acc_banned_1'), 'Case 15 blacklist persistence failed');
    assert.strictEqual(valSvcReloaded.evaluateAccountOperation(bannedAcc, 'FAN_LOTTERY', { nowMs: now, classifier }).decision, 'PROVIDER_RESTRICTED');

    // 16. Unknown account cannot bypass authorization (fail-closed)
    assert.strictEqual(valSvcReloaded.evaluateAccountOperation(null, 'FAN_LOTTERY', { nowMs: now, classifier }).decision, 'UNKNOWN', 'Case 16 null failed');
    const unknownAcc = { id: 'acc_unknown_1', quarantineOverride: null, hasPending2faOverride: false, recoveryStateOverride: null };
    assert.strictEqual(valSvcReloaded.evaluateAccountOperation(unknownAcc, 'FAN_LOTTERY', { nowMs: now, classifier }).decision, 'UNKNOWN', 'Case 16 unknown failed');

    // 17. Historical successful login does not establish current authentication (stale > 24h or RESTORED_UNVERIFIED)
    const staleAcc = { ...healthyAcc, id: 'acc_stale_1', lastVerifiedAt: new Date(now - 48 * 3600_000).toISOString(), recentLotteryEnteredAt: null };
    assert.strictEqual(valSvcReloaded.validateAccount(staleAcc, { nowMs: now, classifier }).validationState, 'UNKNOWN_PENDING_VERIFICATION', 'Case 17 stale auth failed');
    const restoredAcc = { ...healthyAcc, id: 'acc_restored_1', authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED', linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART' };
    assert.strictEqual(valSvcReloaded.validateAccount(restoredAcc, { nowMs: now, classifier }).validationState, 'UNKNOWN_PENDING_VERIFICATION', 'Case 17 restored failed');

    // 18. Provider-rejected request never becomes success
    const rej = classifyProviderResponse(200, { success: false, resCode: 300, smsDispatched: false }, 'SIGNUP_SMS_REQUEST');
    assert.strictEqual(rej.providerAccepted, false, 'Case 18 failed');
    assert.strictEqual(rej.classification, 'PROVIDER_REJECTED');

    // 19. Account and wallet data remain unchanged by status classification
    const beforeD = bannedAcc.diamonds;
    const beforeB = bannedAcc.beans;
    const vBefore = valSvcReloaded.validateAccount(bannedAcc, { nowMs: now, classifier });
    assert.strictEqual(vBefore.diamonds, beforeD, 'Case 19 diamonds mutated');
    assert.strictEqual(vBefore.beans, beforeB, 'Case 19 beans mutated');

    // 20. Account group classification remains correct after restart (Group A & Group B)
    const groupBAcc = { ...healthyAcc, id: 'acc_group_b', serverVerifiedBigoId: '919000202', lotteryRestricted: true, roomWatchVerified: true, roomWatchSource: 'PCS_UserJoinMediaGroupRes (URI 15747)' };
    classifier.classifyAccount(healthyAcc, { nowMs: now, persist: true });
    classifier.classifyAccount(groupBAcc, { nowMs: now, persist: true });
    const clsReloaded = new AccountEligibilityClassifier({ stateFile: clsFile, historyFile: clsHistFile });
    assert.strictEqual(clsReloaded.getClassification('acc_healthy_1')?.group, 'GROUP_A_FAN_LOTTERY', 'Case 20 Group A failed');
    assert.strictEqual(clsReloaded.getClassification('acc_group_b')?.group, 'GROUP_B_WATCH_TRENDS', 'Case 20 Group B failed');
    assert.strictEqual(valSvcReloaded.evaluateAccountOperation(groupBAcc, 'FAN_LOTTERY', { nowMs: now, classifier: clsReloaded }).decision, 'DENIED', 'Case 20 Group B lottery must be DENIED');
    assert.strictEqual(valSvcReloaded.evaluateAccountOperation(groupBAcc, 'ROOM_WATCH', { nowMs: now, classifier: clsReloaded }).decision, 'ALLOWED', 'Case 20 Group B watch must be ALLOWED');

    console.log('ALL_20_ACCOUNT_VALIDATION_POLICY_TESTS_PASSED (20/20 verified)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runAll20PolicyAndRecoveryTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
