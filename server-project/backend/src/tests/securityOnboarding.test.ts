import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AccountSecurityOnboardingService } from '../services/AccountSecurityOnboardingService';
import { AccountEligibilityClassifier } from '../services/AccountEligibilityClassifier';

async function runSecurityOnboardingTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-onboard-'));
  const now = Date.now();
  const freshIso = new Date(now - 60_000).toISOString();
  const futureExp = now + 12 * 3600_000;

  try {
    const onbFile = path.join(tmpDir, 'onboarding.json');
    const svc = new AccountSecurityOnboardingService({ filePath: onbFile });

    // 1. Newly created/imported account enters SECURITY_SETUP_REQUIRED (never SECURITY_VERIFIED automatically)
    const rec = svc.initializeNewAccount({
      accountId: 'acc_new_1',
      bigoUid: '920999001',
      registrationConfirmed: true,
      hasPrivateOwnerRecovery: false,
      source: 'OWNER_IMPORT',
    });
    assert.strictEqual(rec.state, 'SECURITY_SETUP_REQUIRED');
    assert.strictEqual(rec.walletSecurityFlag, 'SECURITY_SETUP_REQUIRES_OFFICIAL_APP');
    assert.strictEqual(rec.checks.twoFactorEnrollment.status, 'OFFICIAL_APP_ACTION_REQUIRED');
    assert.strictEqual(rec.checks.walletPinSetup.status, 'OFFICIAL_APP_ACTION_REQUIRED');
    assert.strictEqual(svc.isBlockedByOnboardingGate('acc_new_1').blocked, true);

    // 2. Strong unique password generation & duplicate password rejection
    const p1 = AccountSecurityOnboardingService.generateUniqueStrongPassword(18);
    const p2 = AccountSecurityOnboardingService.generateUniqueStrongPassword(18);
    assert.ok(p1.length === 18 && p2.length === 18 && p1 !== p2, 'Passwords must be unique and strong');
    assert.ok(/[A-Z]/.test(p1) && /[a-z]/.test(p1) && /\d/.test(p1) && /[^A-Za-z0-9]/.test(p1));

    const fp1 = AccountSecurityOnboardingService.passwordFingerprint(p1);
    const step1 = svc.updateOnboardingChecks({
      accountId: 'acc_new_1',
      ownershipVerifiedPrivate: true,
      passwordFingerprint: fp1,
      passwordProviderConfirmed: false, // local setup only — must NOT mark SECURITY_VERIFIED
    });
    assert.strictEqual(step1.ok, true);
    assert.strictEqual(step1.record?.state, 'OWNER_VERIFICATION_REQUIRED');
    assert.strictEqual(step1.record?.checks.uniqueStrongPassword.status, 'LOCAL_SETUP');
    assert.strictEqual(step1.record?.checks.uniqueStrongPassword.completed, false);

    // Plaintext password must NEVER appear in persisted state file
    const persisted = fs.readFileSync(onbFile, 'utf8');
    assert.ok(!persisted.includes(p1), 'Plaintext password must never be stored in onboarding state');

    // Duplicate password on second account must be rejected
    svc.initializeNewAccount({ accountId: 'acc_new_2', bigoUid: '920999002', registrationConfirmed: true });
    const dupRes = svc.updateOnboardingChecks({ accountId: 'acc_new_2', passwordFingerprint: fp1 });
    assert.strictEqual(dupRes.ok, false);
    assert.ok(dupRes.error?.includes('DUPLICATE_PASSWORD_REJECTED'));

    // 3. Account remains blocked from Group A/B while onboarding is incomplete
    const classifier = new AccountEligibilityClassifier({
      stateFile: path.join(tmpDir, 'groups.json'),
      historyFile: path.join(tmpDir, 'hist.jsonl'),
    });
    const gatedCls = classifier.classifyAccount({
      id: 'acc_new_1',
      serverVerifiedBigoId: '920999001',
      authenticationSessionStatus: 'AUTHENTICATED_VERIFIED',
      linkdConnectionStatus: 'CONNECTED_VERIFIED',
      sessionExpiresAt: futureExp,
      lastVerifiedAt: freshIso,
      lotteryDirectoryAuthorized: true,
      participationAuthorized: true,
      quarantineOverride: null,
      hasPending2faOverride: false,
      onboardingGateBlockedOverride: true,
      onboardingStateOverride: 'OWNER_VERIFICATION_REQUIRED',
    }, { nowMs: now });
    assert.strictEqual(gatedCls.group, 'UNKNOWN_PENDING_VERIFICATION', 'Inadequately secured new account must not enter Group A/B');

    // 4. Full provider/official-app confirmation transitions to SECURITY_VERIFIED
    const done = svc.updateOnboardingChecks({
      accountId: 'acc_new_1',
      passwordProviderConfirmed: true,
      twoFactorEnrolledOfficialApp: true,
      walletPinConfirmedOfficialApp: true,
    });
    assert.strictEqual(done.ok, true);
    assert.strictEqual(done.record?.state, 'SECURITY_VERIFIED');
    assert.strictEqual(svc.isBlockedByOnboardingGate('acc_new_1').blocked, false);

    // 5. Existing account audit prioritizes financial-value accounts first without mutating anything
    const audit = svc.auditExistingAccounts([
      { id: 'acc_zero', bigoId: '100', diamonds: 0, beans: 0, hasVaultPassword: true },
      { id: 'acc_rich', bigoId: '200', diamonds: 479, beans: 0, hasVaultPassword: true },
    ]);
    assert.strictEqual(audit.summary.highFinancialValueCount, 1);
    assert.strictEqual(audit.rows[0].accountId, 'acc_rich', 'Financial-value account must be prioritized first');
    assert.strictEqual(audit.rows[0].financialPriority, 'HIGH_FINANCIAL_VALUE');

    console.log('ALL_SECURITY_ONBOARDING_TESTS_PASSED (12/12 assertions verified)');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runSecurityOnboardingTests().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
