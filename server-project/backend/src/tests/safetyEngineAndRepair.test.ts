import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AccountBotSafetyEngine,
  classifyProviderResponse,
  maskPhoneNumber,
  sanitizeForAudit,
} from '../services/AccountBotSafetyEngine';

async function runTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-safety-test-'));
  const stateFile = path.join(tmpDir, 'safety_state.json');
  const auditFile = path.join(tmpDir, 'safety_audit.jsonl');

  try {
    // 1. HTTP 200 with resCode=300 MUST be classified as PROVIDER_REJECTED, never accepted
    const r300 = classifyProviderResponse(200, { success: false, resCode: 300, smsDispatched: false }, 'SIGNUP_SMS_REQUEST');
    assert.strictEqual(r300.providerAccepted, false, 'resCode=300 must not be accepted');
    assert.strictEqual(r300.classification, 'PROVIDER_REJECTED');
    assert.strictEqual(r300.retryDecision, 'NO_RETRY_STOP_CAMPAIGN');
    assert.strictEqual(r300.shouldTripCircuit, true);

    // Spoofed success: true with resCode=300 must still be rejected
    const r300Spoofed = classifyProviderResponse(200, { success: true, resCode: 300, smsDispatched: false }, 'SIGNUP_SMS_REQUEST');
    assert.strictEqual(r300Spoofed.providerAccepted, false, 'resCode=300 with success:true must still be rejected');
    assert.strictEqual(r300Spoofed.classification, 'PROVIDER_REJECTED');

    // 2. Genuine SMS acceptance (HTTP 200, success: true, smsDispatched: true, resCode: 200)
    const r200 = classifyProviderResponse(200, { success: true, resCode: 200, smsDispatched: true }, 'SIGNUP_SMS_REQUEST');
    assert.strictEqual(r200.providerAccepted, true);
    assert.strictEqual(r200.classification, 'PROVIDER_ACCEPTED');

    // 3. Immediate 1st-hit resCode=300 stops campaign immediately & persists across restart
    const engine1 = new AccountBotSafetyEngine({ stateFile, auditFile });
    assert.strictEqual(engine1.isCircuitOpen(), false);

    const first = engine1.recordProviderOutcome({
      candidateRef: 'attempt-1',
      phoneRaw: '+358401239758',
      operationType: 'SIGNUP_SMS_REQUEST',
      transportStatus: 200,
      body: { success: false, resCode: 300, smsDispatched: false },
    });
    assert.strictEqual(first.circuitTripped, true, '1st resCode=300 must immediately trip circuit breaker');
    assert.strictEqual(engine1.isCircuitOpen(), true, 'circuit must be OPEN after 1st resCode=300');
    assert.strictEqual(engine1.isPhoneInCooldown('+358401239758'), true, 'rejected phone must enter cooldown');

    // Simulate process restart: state must remain OPEN until explicit manual resume
    const engine2 = new AccountBotSafetyEngine({ stateFile, auditFile });
    assert.strictEqual(engine2.isCircuitOpen(), true, 'circuit breaker must persist across restarts');
    assert.strictEqual(engine2.getCircuitBreakerState().manualResumeRequired, true);

    // Explicit manual resume resets circuit
    engine2.resumeCircuit('Verified upstream fix');
    assert.strictEqual(engine2.isCircuitOpen(), false);

    // 4. Concurrent per-account lock serialization + exception safety (negative case)
    const order: string[] = [];
    await Promise.all([
      engine2.withAccountLock('local_acc_44_1234', 'LOGIN', async () => {
        order.push('start-1');
        await new Promise((r) => setTimeout(r, 25));
        order.push('throw-1');
        throw new Error('simulated upstream failure');
      }).catch(() => {
        order.push('caught-1');
      }),
      engine2.withAccountLock('local_acc_44_1234', 'LOGIN', async () => {
        order.push('start-2');
        order.push('end-2');
      }),
    ]);
    assert.deepStrictEqual(
      order,
      ['start-1', 'throw-1', 'caught-1', 'start-2', 'end-2'],
      'per-account lock must serialize ops and release cleanly after exception'
    );

    // Distinct accounts can run concurrently without blocking each other
    const crossOrder: string[] = [];
    await Promise.all([
      engine2.withAccountLock('acc_A', 'LOGIN', async () => {
        crossOrder.push('A-start');
        await new Promise((r) => setTimeout(r, 25));
        crossOrder.push('A-end');
      }),
      engine2.withAccountLock('acc_B', 'LOGIN', async () => {
        crossOrder.push('B-run');
      }),
    ]);
    assert.strictEqual(crossOrder[0], 'A-start');
    assert.strictEqual(crossOrder[1], 'B-run', 'independent accounts must not block each other');

    // 5. Idempotency deduplication
    assert.strictEqual(engine2.checkIdempotency('sms:447000001234').duplicate, false);
    engine2.recordIdempotency('sms:447000001234', { accepted: false }, 5000);
    assert.strictEqual(engine2.checkIdempotency('sms:447000001234').duplicate, true);

    // 6. Quarantine, Account-Frozen & Wallet-Frozen enforcement (positive & negative cases)
    const bannedCheck = engine2.assertOperationPermitted('acc_banned_1', 'LOTTERY_JOIN', { quarantineState: 'BANNED' });
    assert.strictEqual(bannedCheck.allowed, false);
    assert.strictEqual(bannedCheck.code, 'ACCOUNT_PROVIDER_BANNED');

    const frozenAccCheck = engine2.assertOperationPermitted('acc_frozen_1', 'CHAT_SEND', { accountFrozen: true });
    assert.strictEqual(frozenAccCheck.allowed, false);
    assert.strictEqual(frozenAccCheck.code, 'ACCOUNT_FROZEN');

    const walletFrozenGift = engine2.assertOperationPermitted('acc_wf_1', 'GIFT_SEND', { walletFrozen: true });
    assert.strictEqual(walletFrozenGift.allowed, false);
    assert.strictEqual(walletFrozenGift.code, 'WALLET_FROZEN');

    const walletFrozenSweep = engine2.assertOperationPermitted('acc_wf_1', 'WALLET_SWEEP', { walletFrozen: true });
    assert.strictEqual(walletFrozenSweep.allowed, false);
    assert.strictEqual(walletFrozenSweep.code, 'WALLET_FROZEN');

    const walletFrozenProfile = engine2.assertOperationPermitted('acc_wf_1', 'PROFILE_READ', { walletFrozen: true });
    assert.strictEqual(walletFrozenProfile.allowed, true, 'wallet-only freeze should not block non-financial reads');

    // 7. Secret & phone redaction in audit log
    assert.strictEqual(maskPhoneNumber('+358401239758'), '+358****9758');
    const sanitized = sanitizeForAudit({ otp: '123456', password: 'secret', note: 'password=abc token=xyz' }) as any;
    assert.strictEqual(sanitized.otp, '[REDACTED]');
    assert.strictEqual(sanitized.password, '[REDACTED]');
    assert.ok(!sanitized.note.includes('abc') && !sanitized.note.includes('xyz'));

    const auditContent = fs.readFileSync(auditFile, 'utf8');
    assert.ok(auditContent.includes('+358****9758'));
    assert.ok(!auditContent.includes('358401239758'), 'unmasked phone must never appear in audit log');

    console.log('ALL_SAFETY_ENGINE_TESTS_PASSED (10/10 assertions verified)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
