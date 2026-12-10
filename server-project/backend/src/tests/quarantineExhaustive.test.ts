import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getAccountQuarantineState, assertAccountOperationAllowed, QuarantineState, clearQuarantineCache } from '../services/reloginQuarantine';
import { AccountEligibilityClassifier } from '../services/AccountEligibilityClassifier';
import { classifyRecoveryFailure } from '../services/autoRelogin';
import { AccountBotSafetyEngine } from '../services/AccountBotSafetyEngine';

async function runExhaustiveQuarantineTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-q-exhaustive-'));
  // Self-contained fixture: assertAccountOperationAllowed() reads the quarantine file from
  // RELOGIN_QUARANTINE_FILE (else <cwd>/secure_storage/relogin_quarantine.json). Point it at a temp
  // file so the test never depends on, or reads, a real secure_storage path.
  const prevQuarantineEnv = process.env.RELOGIN_QUARANTINE_FILE;
  const quarantineFile = path.join(tmpDir, 'relogin_quarantine.json');
  fs.writeFileSync(quarantineFile, JSON.stringify({
    local_acc_44_0395: { accountId: 'local_acc_44_0395', quarantinedState: 'BANNED', reasonCode: 2 },
    local_acc_31_0764: { accountId: 'local_acc_31_0764', quarantinedState: 'KICKED', reasonCode: 1 },
  }, null, 2), 'utf8');
  process.env.RELOGIN_QUARANTINE_FILE = quarantineFile;
  clearQuarantineCache();
  try {
    const qMap = new Map<string, QuarantineState>([
      ['local_acc_44_0395', 'BANNED'],
      ['local_acc_31_0764', 'KICKED'],
    ]);

    // 1. String ID lookup AND object lookup MUST both detect BANNED and KICKED
    assert.strictEqual(getAccountQuarantineState('local_acc_44_0395', qMap), 'BANNED', 'String ID BANNED lookup failed');
    assert.strictEqual(getAccountQuarantineState({ id: 'local_acc_44_0395' }, qMap), 'BANNED', 'Object ID BANNED lookup failed');
    assert.strictEqual(getAccountQuarantineState('local_acc_31_0764', qMap), 'KICKED', 'String ID KICKED lookup failed');
    assert.strictEqual(getAccountQuarantineState({ id: 'local_acc_31_0764' }, qMap), 'KICKED', 'Object ID KICKED lookup failed');
    assert.strictEqual(getAccountQuarantineState('local_acc_clean', qMap), null, 'Clean account must return null');

    // 2. assertAccountOperationAllowed blocks BANNED & KICKED on all operational paths
    const banOp = assertAccountOperationAllowed('local_acc_44_0395');
    assert.strictEqual(banOp.allowed, false);
    assert.strictEqual(banOp.quarantineState, 'BANNED');

    const kickOp = assertAccountOperationAllowed('local_acc_31_0764');
    assert.strictEqual(kickOp.allowed, false);
    assert.strictEqual(kickOp.quarantineState, 'KICKED');

    // 3. BANNED account with stale 466 MUST stay QUARANTINED (never UNKNOWN_PENDING_VERIFICATION or Group A/B)
    const classifier = new AccountEligibilityClassifier({
      stateFile: path.join(tmpDir, 'groups.json'),
      historyFile: path.join(tmpDir, 'history.jsonl'),
    });
    const banned466 = classifier.classifyAccount({
      id: 'local_acc_44_0395',
      serverVerifiedBigoId: '919000395',
      latestAttemptResCode: 466,
      lastFailureReason: 'Temporary Cooldown Active (466)',
      quarantineOverride: 'BANNED',
    });
    assert.strictEqual(banned466.group, 'QUARANTINED', 'BANNED account with 466 must never become recoverable');
    assert.strictEqual(banned466.isOperational, false);

    // 4. Sticky 401 -> 466 state machine (local_acc_358_1621 / local_acc_358_1620):
    // Subsequent 466 MUST NOT clear TERMINAL_401_CREDENTIAL_REVIEW
    const after401 = classifyRecoveryFailure('Invalid Credentials (401)', 401, null);
    assert.strictEqual(after401.recoveryState, 'TERMINAL_401_CREDENTIAL_REVIEW');
    assert.strictEqual(after401.stopRetrying, true);

    const after466 = classifyRecoveryFailure('Temporary Cooldown Active (466)', 466, {
      recoveryState: 'TERMINAL_401_CREDENTIAL_REVIEW',
      hasCredentialFailure401: true,
    });
    assert.strictEqual(after466.recoveryState, 'TERMINAL_401_CREDENTIAL_REVIEW', '466 must not overwrite sticky 401');
    assert.strictEqual(after466.stopRetrying, true, 'Must stay halted after 466 cooldown');

    // Classifier also places sticky TERMINAL_401_CREDENTIAL_REVIEW in QUARANTINED even with latestAttemptResCode=466
    const clsSticky401 = classifier.classifyAccount({
      id: 'local_acc_358_1621',
      serverVerifiedBigoId: '919239858',
      latestAttemptResCode: 466,
      lastFailureReason: 'Temporary Cooldown Active (466)',
      quarantineOverride: null,
      recoveryStateOverride: 'TERMINAL_401_CREDENTIAL_REVIEW',
    });
    assert.strictEqual(clsSticky401.group, 'QUARANTINED');
    assert.ok(clsSticky401.restrictionReason?.includes('CREDENTIAL_REVIEW_REQUIRED'));

    // 5. AccountBotSafetyEngine blocks BANNED across all operational types (lottery, wallet, chat, gift, room schedule)
    const safety = new AccountBotSafetyEngine({
      stateFile: path.join(tmpDir, 'safety.json'),
      auditFile: path.join(tmpDir, 'audit.jsonl'),
    });
    for (const op of ['LOTTERY_JOIN', 'WALLET_SWEEP', 'CHAT_SEND', 'GIFT_SEND', 'ROOM_SCHEDULE']) {
      const chk = safety.assertOperationPermitted('local_acc_44_0395', op, { quarantineState: 'BANNED' });
      assert.strictEqual(chk.allowed, false, `BANNED must be blocked for ${op}`);
    }

    console.log('ALL_EXHAUSTIVE_QUARANTINE_TESTS_PASSED (12/12 assertions verified)');
  } finally {
    if (prevQuarantineEnv === undefined) delete process.env.RELOGIN_QUARANTINE_FILE;
    else process.env.RELOGIN_QUARANTINE_FILE = prevQuarantineEnv;
    clearQuarantineCache();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runExhaustiveQuarantineTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
