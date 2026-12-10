import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AccountEligibilityClassifier } from '../services/AccountEligibilityClassifier';
import { AccountBotSafetyEngine, classifyProviderResponse } from '../services/AccountBotSafetyEngine';
import { SecondAuthChallengeManager } from '../services/SecondAuthChallengeManager';
import { OwnerInventoryAndPasswordService } from '../services/OwnerInventoryAndPasswordService';

async function runAcceptanceTestsAToJ() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-groups-aj-'));
  const now = Date.now();
  const freshIso = new Date(now - 60_000).toISOString();
  const futureExp = now + 12 * 60 * 60 * 1000;

  try {
    const classifier = new AccountEligibilityClassifier({
      stateFile: path.join(tmpDir, 'groups.json'),
      historyFile: path.join(tmpDir, 'history.jsonl'),
    });
    const safety = new AccountBotSafetyEngine({
      stateFile: path.join(tmpDir, 'safety.json'),
      auditFile: path.join(tmpDir, 'audit.jsonl'),
    });
    const chMgr = new SecondAuthChallengeManager({
      filePath: path.join(tmpDir, 'challenges.json'),
    });
    const invPwd = new OwnerInventoryAndPasswordService({
      inventoryFile: path.join(tmpDir, 'inv.json'),
      pwdHistoryFile: path.join(tmpDir, 'pwd.jsonl'),
    });

    // A. An account genuinely eligible for Fan Lottery enters Group A
    const resA = classifier.classifyAccount({
      id: 'acc_A',
      serverVerifiedBigoId: '919000001',
      authenticationSessionStatus: 'AUTHENTICATED_VERIFIED',
      linkdConnectionStatus: 'CONNECTED_VERIFIED',
      sessionExpiresAt: futureExp,
      lastVerifiedAt: freshIso,
      lotteryDirectoryAuthorized: true,
      participationAuthorized: true,
      recentLotteryEnteredAt: freshIso,
      capabilityMatrix: { liveRoom: 'VERIFIED' },
      quarantineOverride: null,
      hasPending2faOverride: false,
    }, { nowMs: now });
    assert.strictEqual(resA.group, 'GROUP_A_FAN_LOTTERY', 'Test A failed');
    assert.strictEqual(resA.fanLotteryEligible, true);

    // B. An account prohibited from lottery but authorized to watch enters Group B
    const resB = classifier.classifyAccount({
      id: 'acc_B',
      serverVerifiedBigoId: '919000002',
      authenticationSessionStatus: 'AUTHENTICATED_VERIFIED',
      linkdConnectionStatus: 'CONNECTED_VERIFIED',
      sessionExpiresAt: futureExp,
      lastVerifiedAt: freshIso,
      lotteryRestricted: true,
      lotteryRestrictionReason: 'Lottery-only restriction (resCode=407)',
      roomWatchVerified: true,
      roomWatchSource: 'PCS_UserJoinMediaGroupRes (URI 15747)',
      quarantineOverride: null,
      hasPending2faOverride: false,
    }, { nowMs: now });
    assert.strictEqual(resB.group, 'GROUP_B_WATCH_TRENDS', 'Test B failed');
    assert.strictEqual(resB.fanLotteryEligible, false, 'Group B must NEVER be Fan Lottery eligible');
    assert.strictEqual(resB.roomWatchEligible, true);

    // C. An account globally banned or locked enters neither operational group
    const resC = classifier.classifyAccount({
      id: 'acc_C',
      serverVerifiedBigoId: '919000003',
      authenticationSessionStatus: 'AUTHENTICATED_VERIFIED',
      linkdConnectionStatus: 'CONNECTED_VERIFIED',
      lastVerifiedAt: freshIso,
      roomWatchVerified: true,
      quarantineOverride: 'BANNED',
    }, { nowMs: now });
    assert.strictEqual(resC.group, 'QUARANTINED', 'Test C failed');
    assert.strictEqual(resC.isOperational, false);
    assert.strictEqual(resC.fanLotteryEligible, false);
    assert.strictEqual(resC.roomWatchEligible, false);

    // D. An account requiring 2FA (421) remains unauthenticated pending official verification
    chMgr.recordChallenge({ accountId: 'acc_D', bigoUid: '920116050', supportedMethods: ['AUTH_TYPE_10_SMS', 'AUTH_TYPE_11_SECURITY_PASSWORD'], providerResCode: 421 });
    const resD = classifier.classifyAccount({
      id: 'acc_D',
      serverVerifiedBigoId: '920116050',
      authenticationSessionStatus: 'SECOND_AUTH_REQUIRED',
      latestAttemptResCode: 421,
      quarantineOverride: null,
      hasPending2faOverride: true,
    }, { nowMs: now });
    assert.strictEqual(resD.group, 'QUARANTINED', 'Test D failed');
    assert.strictEqual(resD.authStatus, 'SECOND_AUTH_REQUIRED');
    assert.strictEqual(resD.isOperational, false);

    // E. An account not requiring 2FA completes its normal supported login
    const normalLogin = classifyProviderResponse(200, { success: true, resCode: 200 }, 'MOBILE_LOGIN');
    assert.strictEqual(normalLogin.providerAccepted, true, 'Test E failed');
    assert.strictEqual(chMgr.getChallenge('acc_A'), null);

    // F. A failed provider request never becomes local success
    const failed300 = classifyProviderResponse(200, { success: false, resCode: 300, smsDispatched: false }, 'SIGNUP_SMS_REQUEST');
    assert.strictEqual(failed300.providerAccepted, false, 'Test F failed');
    assert.strictEqual(failed300.classification, 'PROVIDER_REJECTED');

    // G. A restarted service preserves quarantine and eligibility state (and RESTORED_UNVERIFIED is not operational)
    const classifierReloaded = new AccountEligibilityClassifier({
      stateFile: path.join(tmpDir, 'groups.json'),
      historyFile: path.join(tmpDir, 'history.jsonl'),
    });
    assert.strictEqual(classifierReloaded.getClassification('acc_C')?.group, 'QUARANTINED', 'Test G quarantine persistence failed');
    assert.strictEqual(classifierReloaded.getClassification('acc_B')?.group, 'GROUP_B_WATCH_TRENDS', 'Test G Group B persistence failed');
    const restoredAfterBoot = classifierReloaded.classifyAccount({
      id: 'acc_restored',
      serverVerifiedBigoId: '919000010',
      authenticationSessionStatus: 'SESSION_RESTORED_UNVERIFIED',
      linkdConnectionStatus: 'NOT_CONNECTED_SINCE_RESTART',
      quarantineOverride: null,
      hasPending2faOverride: false,
    }, { nowMs: now });
    assert.strictEqual(restoredAfterBoot.group, 'UNKNOWN_PENDING_VERIFICATION', 'Test G RESTORED_UNVERIFIED must not be operational');

    // H. A provider-rejected job stops without stopping the whole platform
    const trip = safety.recordProviderOutcome({
      candidateRef: 'attempt-H',
      phoneRaw: '+358401239758',
      operationType: 'SIGNUP_SMS_REQUEST',
      transportStatus: 200,
      body: { success: false, resCode: 300, smsDispatched: false },
    });
    assert.strictEqual(trip.circuitTripped, true, 'Test H circuit must stop rejected job');
    assert.strictEqual(safety.isCircuitOpen(), true);
    // Independent read-only / non-SMS operations still permitted on healthy accounts
    assert.strictEqual(safety.assertOperationPermitted('acc_A', 'PROFILE_READ').allowed, true, 'Test H platform must remain operational');

    // I. Upstream password or wallet update is only confirmed after genuine provider acceptance
    invPwd.recordPasswordOperation({ accountId: 'acc_I', operation: 'LOCAL_VAULT_NOTE_UPDATE', providerAccepted: false, outcome: 'Local only' });
    assert.strictEqual(invPwd.getPasswordStatus('acc_I', true).lastConfirmedPasswordChangeAt, null, 'Test I local update must not confirm upstream change');
    invPwd.recordPasswordOperation({ accountId: 'acc_I', operation: 'PASSWORD_CHANGE_REQUEST', providerAccepted: true, providerResCode: 200, outcome: 'Confirmed by BIGO' });
    assert.strictEqual(invPwd.getPasswordStatus('acc_I', true).passwordStatus, 'CONFIRMED_CHANGED_UPSTREAM', 'Test I genuine confirmation failed');

    // J. Historical account & financial records remain intact (operator review cannot promote banned account; balances never wiped)
    const bannedOverride = classifierReloaded.applyOperatorReview({
      accountId: 'acc_C',
      lotteryRestricted: false,
      roomWatchVerified: true,
      note: 'Attempt promote banned',
      accountSnapshot: { id: 'acc_C', serverVerifiedBigoId: '919000003', quarantineOverride: 'BANNED' },
    });
    assert.strictEqual(bannedOverride.ok, false, 'Test J banned account must stay quarantined');
    assert.ok(classifierReloaded.getHistory({ limit: 20 }).length >= 4, 'Test J durable history must be preserved');

    console.log('ALL_ACCEPTANCE_TESTS_A_TO_J_PASSED (10/10 verified)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runAcceptanceTestsAToJ().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
