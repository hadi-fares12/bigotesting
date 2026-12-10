import assert from 'assert';
import { HistoryAndAlertsService } from '../services/historyAndAlerts';

// TEST_ONLY isolated regression suite for the participation_attempts res_code attribution fix.
//
// Context: a real 2026-12-08 incident had a room-join resCode=403 rejection that could not be
// attributed to a specific managed account because the participation_attempts.res_code column
// was NULL for the FAILED row. Root cause (reproduced here offline, no DB/network access):
// HistoryAndAlertsService.classify() only looked at the `trustedResponseEvidence`/`evidence`
// field for a literal "resCode=<digits>" substring. Two upstream Java shapes defeat that:
//   1. The upstream-condition-rejected path sets evidence to "...rejected=<code>" (not resCode=)
//      while putting "...resCode=<code>" only inside failureReason.
//   2. Some failure paths only ever populate failureReason, not evidence, with the resCode text.
// This test exercises the fixed classify() (via bracket-notation access to the intentionally
// private method, at runtime TS visibility is not enforced) against both upstream shapes and
// asserts resCode is now extracted correctly. No DB connection or network call is made:
// HistoryAndAlertsService.getInstance() is used without calling start().
function run() {
  let passed = 0;
  const check = (name: string, fn: () => void) => {
    fn();
    passed++;
    console.log(`[TEST_ONLY PASS] ${name}`);
  };

  const svc: any = HistoryAndAlertsService.getInstance();

  check('resCode is extracted from evidence "resCode=" shape (pre-existing behavior preserved)', () => {
    const out = svc.classify({
      participationStatus: 'Failed',
      failureReason: 'Upstream server rejected participation with resCode=436',
      trustedResponseEvidence: 'PCS_RoomLotteryFinishCondRes (URI 336879) resCode=436',
    });
    assert.strictEqual(out.status, 'FAILED');
    assert.strictEqual(out.resCode, '436');
  });

  check('REGRESSION FIX: resCode is extracted from evidence "rejected=" shape (finishCondition rejection path)', () => {
    // Mirrors LotteryService.java finishCondition(): rec.setTrustedResponseEvidence(
    //   "PCS_RoomLotteryFinishCondRes (URI 336879) rejected=" + upstreamResCode)
    const out = svc.classify({
      participationStatus: 'Rejected',
      failureReason: 'Upstream server rejected participation with resCode=403',
      trustedResponseEvidence: 'PCS_RoomLotteryFinishCondRes (URI 336879) rejected=403',
    });
    assert.strictEqual(out.status, 'FAILED');
    assert.strictEqual(
      out.resCode,
      '403',
      'resCode must be recovered from evidence "rejected=403" even though it does not contain the literal substring "resCode="'
    );
  });

  check('REGRESSION FIX: resCode is extracted from failureReason when evidence has none', () => {
    // Mirrors a room-join rejection surfaced only via failureReason, with no evidence field set.
    const out = svc.classify({
      participationStatus: 'Failed',
      failureReason: 'Room-join rejected: account=acc_42, uid=99887766, room #7382318610124986561, resCode=403',
      trustedResponseEvidence: null,
    });
    assert.strictEqual(out.status, 'FAILED');
    assert.strictEqual(
      out.resCode,
      '403',
      'resCode must be recovered from failureReason when trustedResponseEvidence/evidence carries no parseable resCode'
    );
  });

  check('No fabricated resCode when neither field contains one', () => {
    const out = svc.classify({
      participationStatus: 'Failed',
      failureReason: 'Packet was transmitted over the authenticated Linkd socket, but BIGO returned no reply.',
      trustedResponseEvidence: 'LINKD_DISPATCHED_NO_REPLY_336879',
    });
    assert.strictEqual(out.status, 'FAILED');
    assert.strictEqual(out.resCode, null, 'Must not invent a resCode when none is present in the upstream evidence');
  });

  check('ENTERED classification is unaffected by the resCode-parsing fix', () => {
    const out = svc.classify({
      participationStatus: 'Confirmed',
      trustedResponseEvidence: 'PCS_RoomLotteryFinishCondRes (URI 336879) resCode=200 (In-Room Audience Socket Active)',
    });
    assert.strictEqual(out.status, 'ENTERED');
    assert.strictEqual(out.resCode, '200');
    assert.strictEqual(out.reason, null);
  });

  console.log(`\nALL ${passed}/${passed} TEST_ONLY PARTICIPATION RES_CODE ATTRIBUTION ASSERTIONS PASSED`);
}

run();
