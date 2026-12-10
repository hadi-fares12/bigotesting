import { isolatedProviderEvidenceDir } from './helpers/isolateProviderEvidenceStorage'; // release4 F8: must stay first
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  classifyProviderResponse,
  ProviderOperationEvidenceService,
} from '../services/ProviderOperationEvidenceService';

// TEST_ONLY isolated regression suite for the Strict Real-Result Provider Contract
function run() {
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed++;
    console.log(`[TEST_ONLY PASS] ${name}`);
  };

  check('HTTP 200 with resCode=525 maps to PROVIDER_REJECTED', () => {
    const out = classifyProviderResponse({
      httpStatus: 200,
      resCode: 525,
      explicitOutcome: 'PROVIDER_CONFIRMED',
      providerAccepted: true,
      bigoResponded: true,
    });
    assert.strictEqual(out, 'PROVIDER_REJECTED');
  });

  check('HTTP 200 with resCode=200 and providerAccepted=true maps to PROVIDER_CONFIRMED', () => {
    const out = classifyProviderResponse({
      httpStatus: 200,
      resCode: 200,
      providerAccepted: true,
      bigoResponded: true,
    });
    assert.strictEqual(out, 'PROVIDER_CONFIRMED');
  });

  check('2FA enrollment / Wallet PIN maps to REQUIRES_OFFICIAL_APP', () => {
    const out = classifyProviderResponse({
      httpStatus: 501,
      resCode: null,
      requiresOfficialApp: true,
      bigoResponded: false,
    });
    assert.strictEqual(out, 'REQUIRES_OFFICIAL_APP');
  });

  check('Unsupported operation maps to NOT_SUPPORTED', () => {
    const out = classifyProviderResponse({
      httpStatus: 501,
      resCode: null,
      notSupported: true,
      bigoResponded: false,
    });
    assert.strictEqual(out, 'NOT_SUPPORTED');
  });

  check('Local-only flag without independent verification is rejected from PROVIDER_CONFIRMED', () => {
    const tmpFile = path.join(os.tmpdir(), `poe_test_${Date.now()}.json`);
    const svc = new ProviderOperationEvidenceService(tmpFile);
    const rec = svc.record({
      localAccountId: 'test_acc_1',
      bigoUid: '123456',
      operation: 'PASSWORD_CHANGE',
      authorizedRequestStatus: 'NOT_EXECUTED',
      actualProviderRequest: null,
      actualProviderResponse: null,
      resCode: 200,
      httpStatus: 200,
      providerAccepted: true,
      stages: {
        sourceImplemented: false,
        javaCompiles: true,
        transportWorks: false,
        bigoResponded: true,
        bigoAccepted: false,
        independentlyVerified: false,
      },
      evidenceSummary: 'TEST_ONLY local flag check',
      testOnly: true,
    });
    assert.strictEqual(rec.providerOutcome, 'PROVIDER_REJECTED');
    assert.strictEqual(rec.providerAccepted, false);
    const summary = svc.getProductionSummary();
    assert.strictEqual(summary.productionRecordCount, 0);
    assert.strictEqual(summary.excludedTestOnlyCount, 1);
    fs.rmSync(tmpFile, { force: true });
  });

  check('release4 F8: the evidence singleton writes to a temp dir, never backend/data', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { providerOperationEvidenceService } = require('../services/ProviderOperationEvidenceService');
    const f = path.resolve(providerOperationEvidenceService.getFilePath());
    assert.ok(f.startsWith(path.resolve(isolatedProviderEvidenceDir)), 'singleton path must be the isolated temp file');
    assert.ok(!f.startsWith(path.resolve(__dirname, '../../data')), 'never the backend data dir');
  });
  fs.rmSync(isolatedProviderEvidenceDir, { recursive: true, force: true });

  console.log(`\nALL ${passed}/${passed} TEST_ONLY STRICT REAL-RESULT CONTRACT ASSERTIONS PASSED`);
}

run();
