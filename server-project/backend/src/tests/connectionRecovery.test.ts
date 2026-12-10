import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { classifyRecoveryFailure } from '../services/autoRelogin';
import { AccountEligibilityClassifier } from '../services/AccountEligibilityClassifier';
import { AccountBotSafetyEngine } from '../services/AccountBotSafetyEngine';

async function runConnectionRecoveryTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-recovery-test-'));
  try {
    // 1. Transient network / 466 cooldown -> recoverable, NOT terminal
    const r466 = classifyRecoveryFailure('Temporary Cooldown Active (466)', 466);
    assert.strictEqual(r466.recoveryState, 'ELIGIBLE_TRANSIENT');
    assert.strictEqual(r466.isThrottle, true);
    assert.strictEqual(r466.stopRetrying, false);

    const rNet = classifyRecoveryFailure('ERROR ETIMEDOUT socket hang up', null);
    assert.strictEqual(rNet.recoveryState, 'ELIGIBLE_TRANSIENT');
    assert.strictEqual(rNet.stopRetrying, false);

    // 2. 421 Second Auth -> TERMINAL_421_SECOND_AUTH, stops automatic retries
    const r421 = classifyRecoveryFailure('Second Authentication Required (421)', 421);
    assert.strictEqual(r421.recoveryState, 'TERMINAL_421_SECOND_AUTH');
    assert.strictEqual(r421.stopRetrying, true);

    // 3. 401 Invalid Credentials -> TERMINAL_401_CREDENTIAL_REVIEW, stops retries
    const r401 = classifyRecoveryFailure('AUTHENTICATION_FAILED Invalid Credentials (401)', 401);
    assert.strictEqual(r401.recoveryState, 'TERMINAL_401_CREDENTIAL_REVIEW');
    assert.strictEqual(r401.stopRetrying, true);

    // 4. 404 Empty salt / unregistered -> TERMINAL_404_UNREGISTERED, stops retries
    const r404 = classifyRecoveryFailure('BIGO server returned empty salt (resCode=404)', 404);
    assert.strictEqual(r404.recoveryState, 'TERMINAL_404_UNREGISTERED');
    assert.strictEqual(r404.stopRetrying, true);

    // 5. BANNED / 530 / 531 / 535 -> TERMINAL_BANNED_LOCKED, never retried
    const rBan = classifyRecoveryFailure('QUARANTINED_BANNED', 530);
    assert.strictEqual(rBan.recoveryState, 'TERMINAL_BANNED_LOCKED');
    assert.strictEqual(rBan.stopRetrying, true);

    // 6. AccountEligibilityClassifier treats stale 466 as UNKNOWN_PENDING_VERIFICATION (recoverable), NOT permanent QUARANTINED
    const classifier = new AccountEligibilityClassifier({
      stateFile: path.join(tmpDir, 'groups.json'),
      historyFile: path.join(tmpDir, 'history.jsonl'),
    });
    const cls466 = classifier.classifyAccount({
      id: 'acc_466',
      serverVerifiedBigoId: '919111222',
      authState: 'SERVER_REJECTED',
      latestAttemptResCode: 466,
      lastFailureReason: 'Temporary Cooldown Active (466)',
      quarantineOverride: null,
      hasPending2faOverride: false,
    });
    assert.strictEqual(cls466.group, 'UNKNOWN_PENDING_VERIFICATION', 'Transient 466 must be recoverable pending verification, not permanent quarantine');
    assert.ok(cls466.permittedActions.includes('BOUNDED_AUTO_RECONNECT'));

    // 7. Per-account lock isolation prevents duplicate simultaneous reconnects
    const safety = new AccountBotSafetyEngine({
      stateFile: path.join(tmpDir, 'safety.json'),
      auditFile: path.join(tmpDir, 'audit.jsonl'),
    });
    const seq: string[] = [];
    await Promise.all([
      safety.withAccountLock('acc_466', 'AUTO_RELOGIN', async () => {
        seq.push('1-in');
        await new Promise((r) => setTimeout(r, 20));
        seq.push('1-out');
      }),
      safety.withAccountLock('acc_466', 'AUTO_RELOGIN', async () => {
        seq.push('2-in');
        seq.push('2-out');
      }),
    ]);
    assert.deepStrictEqual(seq, ['1-in', '1-out', '2-in', '2-out']);

    console.log('ALL_CONNECTION_RECOVERY_TESTS_PASSED (8/8 verified)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runConnectionRecoveryTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
