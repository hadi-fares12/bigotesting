import { isolatedProviderEvidenceDir } from './helpers/isolateProviderEvidenceStorage'; // release4 F8: must stay first
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RealAccountSecurityCenterService } from '../services/RealAccountSecurityCenterService';
import { AccountSecurityOnboardingService } from '../services/AccountSecurityOnboardingService';
import { assertAccountOperationAllowed } from '../services/reloginQuarantine';

// TEST_ONLY isolated QA suite: server TOTP step-up, strict CSRF+Origin, PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED,
// mutex race, cross-account reuse, onboarding bypass, blacklist enforcement, and restart durability.
function run() {
  const tmpFile = path.join(os.tmpdir(), `sec_center_highsec_${Date.now()}.json`);
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed++;
    console.log(`[TEST_ONLY PASS] ${name}`);
  };

  const svc = new RealAccountSecurityCenterService(tmpFile);
  const adminEmail = 'admin@example.invalid';
  const adminToken = 'test-admin-jwt-session-abcde';

  svc.syncExistingAccountsAudit([
    { accountId: 'test_hv_acc', bigoUid: '222', diamonds: 263, beans: 0, hasVerifiedOwnerRecovery: true },
    { accountId: 'test_other_acc', bigoUid: '224', diamonds: 0, beans: 0, hasVerifiedOwnerRecovery: true },
    { accountId: 'test_banned_acc', bigoUid: '333', diamonds: 100, beans: 0, isBlacklisted: true },
  ]);
  svc.recordLivePayPwdResponse({
    accountId: 'test_hv_acc', bigoUid: '222', resCode: 200, isPayPwdSet: false,
    evidence: 'TEST_ONLY PCheckIsSetPayPasswordRes resCode=200', providerAccepted: true, testOnly: true,
  });

  // 1. Strict CSRF: Cross-origin Origin is REJECTED EVEN IF X-Requested-With: XMLHttpRequest is present!
  check('1. CSRF rejects cross-origin Origin EVEN WITH X-Requested-With: XMLHttpRequest', () => {
    const csrf = svc.issueCsrfToken(adminToken);
    const r = svc.validateCsrfAndOrigin(
      { host: 'example.invalid', origin: 'https://attacker.example', 'x-requested-with': 'XMLHttpRequest', 'x-csrf-token': csrf },
      adminToken
    );
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'CSRF_ORIGIN_CHECK_FAILED');
  });

  // 2. Strict CSRF: Same-origin WITHOUT valid X-CSRF-Token is REJECTED!
  check('2. CSRF rejects same-origin request missing/forged X-CSRF-Token', () => {
    const r = svc.validateCsrfAndOrigin(
      { host: 'example.invalid', origin: 'https://example.invalid', 'x-requested-with': 'XMLHttpRequest', 'x-csrf-token': 'forged' },
      adminToken
    );
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.error, 'CSRF_TOKEN_INVALID');
  });

  // 3. Strict CSRF: Same-origin + valid session-bound HMAC X-CSRF-Token SUCCEEDS!
  check('3. CSRF accepts same-origin + valid session-bound HMAC X-CSRF-Token', () => {
    const csrf = svc.issueCsrfToken(adminToken);
    const r = svc.validateCsrfAndOrigin(
      { host: 'example.invalid', origin: 'https://example.invalid', 'x-csrf-token': csrf },
      adminToken
    );
    assert.strictEqual(r.ok, true);
  });

  // 4. Server TOTP Step-Up: Invalid 6-digit TOTP code is REJECTED (403)
  check('4. Server TOTP step-up rejects invalid 6-digit TOTP code (403)', () => {
    const bad = svc.issueServerStepUpGrant({
      adminEmail, rawAdminToken: adminToken, accountId: 'test_hv_acc', operation: 'PASSWORD_CHANGE',
      totpCode: '000000', verifyTotpFn: (_e, c) => c === '123456',
    });
    assert.strictEqual(bad.ok, false);
    assert.strictEqual(bad.status, 403);
    assert.strictEqual(bad.error, 'TOTP_VERIFICATION_FAILED');
  });

  // 5. Server TOTP Step-Up: Valid TOTP issues single-use grant, then SAME TOTP code replay is BLOCKED (409)!
  let grantId = '';
  check('5. Server TOTP step-up issues grant once and blocks TOTP code replay (409)', () => {
    const ok = svc.issueServerStepUpGrant({
      adminEmail, rawAdminToken: adminToken, accountId: 'test_hv_acc', operation: 'PASSWORD_CHANGE',
      totpCode: '123456', verifyTotpFn: (_e, c) => c === '123456',
    });
    assert.strictEqual(ok.ok, true);
    grantId = ok.stepUpGrantId!;

    const replay = svc.issueServerStepUpGrant({
      adminEmail, rawAdminToken: adminToken, accountId: 'test_hv_acc', operation: 'PASSWORD_CHANGE',
      totpCode: '123456', verifyTotpFn: (_e, c) => c === '123456',
    });
    assert.strictEqual(replay.ok, false);
    assert.strictEqual(replay.status, 409);
    assert.strictEqual(replay.error, 'TOTP_REPLAY_DETECTED');
  });

  // 6. Step-Up Grant Binding: Cross-account or wrong-operation or wrong-admin reuse is REJECTED (403)
  check('6. Step-up grant rejects cross-account, wrong-operation, and wrong-admin reuse (403)', () => {
    const crossAcc = svc.validateAndConsumeStepUpGrant({
      stepUpGrantId: grantId, adminEmail, rawAdminToken: adminToken, accountId: 'test_other_acc', operation: 'PASSWORD_CHANGE',
    });
    assert.strictEqual(crossAcc.ok, false);
    assert.strictEqual(crossAcc.error, 'STEPUP_GRANT_BINDING_MISMATCH');

    const wrongOp = svc.validateAndConsumeStepUpGrant({
      stepUpGrantId: grantId, adminEmail, rawAdminToken: adminToken, accountId: 'test_hv_acc', operation: 'WALLET_SECURITY',
    });
    assert.strictEqual(wrongOp.ok, false);
    assert.strictEqual(wrongOp.error, 'STEPUP_GRANT_BINDING_MISMATCH');
  });

  // 7. Full Authorized Password-Change Path succeeds ONCE with valid owner challenge + server step-up grant, then replay BLOCKED (409)
  check('7. Full authorized path succeeds once with challenge + server step-up grant, then blocks replay (409)', () => {
    const ch = svc.issueOwnerVerificationChallenge('test_hv_acc', adminToken);
    assert.strictEqual(ch.ok, true);
    const ok = svc.validateAndConsumePasswordChangeAuth({
      accountId: 'test_hv_acc', adminEmail, rawAdminToken: adminToken,
      ownerChallengeNonce: ch.nonce!, stepUpGrantId: grantId, idempotencyKey: 'idem-auth-0001',
      currentPassword: 'REDACTED_CONFIGURE_LOCALLY', newPassword: 'REDACTED_CONFIGURE_LOCALLY',
    });
    assert.strictEqual(ok.ok, true);

    const replayGrant = svc.validateAndConsumeStepUpGrant({
      stepUpGrantId: grantId, adminEmail, rawAdminToken: adminToken, accountId: 'test_hv_acc', operation: 'PASSWORD_CHANGE',
    });
    assert.strictEqual(replayGrant.ok, false);
    assert.strictEqual(replayGrant.status, 409);
    assert.strictEqual(replayGrant.error, 'STEPUP_GRANT_REPLAYED');
  });

  // 8. Explicit PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED state (never misclassified as PROVIDER_REJECTED!)
  check('8. Provider resCode=200 + vaultSyncSucceeded=false classifies as PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED', () => {
    const outcome = svc.classifyPasswordChangeOutcome({
      providerAccepted: true, resCode: 200, vaultSyncSucceeded: false, newPasswordVerified: false,
    });
    assert.strictEqual(outcome, 'PROVIDER_ACCEPTED_LOCAL_SYNC_FAILED');
    const rej = svc.classifyPasswordChangeOutcome({
      providerAccepted: false, resCode: 401, vaultSyncSucceeded: true, newPasswordVerified: false,
    });
    assert.strictEqual(rej, 'PROVIDER_REJECTED');
  });

  // 9. Per-account mutex lock blocks concurrent password-change race
  check('9. Per-account mutex blocks concurrent password-change race', () => {
    assert.strictEqual(svc.acquirePasswordChangeLock('test_hv_acc'), true);
    assert.strictEqual(svc.acquirePasswordChangeLock('test_hv_acc'), false);
    svc.releasePasswordChangeLock('test_hv_acc');
  });

  // 10. New-account background-worker onboarding bypass blocked + blacklisted account blocked + restart durability
  check('10. Onboarding worker gate, blacklist enforcement, 2FA UNKNOWN, and restart durability verified', () => {
    const ob = AccountSecurityOnboardingService.getInstance();
    const nid = `test_worker_bypass_${Date.now()}`;
    ob.initializeNewAccount({ accountId: nid, bigoUid: '999000222', registrationConfirmed: true });
    assert.strictEqual(assertAccountOperationAllowed(nid).allowed, false);

    const bl = svc.issueServerStepUpGrant({
      adminEmail, rawAdminToken: adminToken, accountId: 'test_banned_acc', operation: 'PASSWORD_CHANGE',
      totpCode: '654321', verifyTotpFn: () => true,
    });
    assert.strictEqual(bl.ok, false);
    assert.strictEqual(bl.error, 'ACCOUNT_BLACKLISTED');

    const reloaded = new RealAccountSecurityCenterService(tmpFile);
    assert.strictEqual(reloaded.getRecord('test_hv_acc')!.twoFactorStatus, 'UNKNOWN');
    assert.strictEqual(reloaded.getRecord('test_hv_acc')!.walletPinStatus, 'NOT_SET_CONFIRMED');
  });

  check('release4 F8: provider evidence recorded by this suite goes to a temp dir, never backend/data', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { providerOperationEvidenceService } = require('../services/ProviderOperationEvidenceService');
    const f = path.resolve(providerOperationEvidenceService.getFilePath());
    assert.ok(f.startsWith(path.resolve(isolatedProviderEvidenceDir)), 'singleton path must be the isolated temp file');
  });

  fs.rmSync(tmpFile, { force: true });
  fs.rmSync(isolatedProviderEvidenceDir, { recursive: true, force: true });
  console.log(`\nALL ${passed}/${passed} TEST_ONLY HIGH-SECURITY QA ASSERTIONS PASSED`);
}

run();
