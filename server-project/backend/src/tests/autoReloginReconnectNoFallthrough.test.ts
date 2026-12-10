import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AutoReloginService,
  classifyRecoveryFailure,
  classifyReconnectResponse,
  isJavaTransportFailure,
  javaCooldownUntil,
} from '../services/autoRelogin';

/**
 * Offline test (no Java service, no network): a /reconnect timeout or transport failure must never fall through
 * to /relogin in the same tick, and a 466 from /reconnect (real, or suppressed by Java's LBS circuit breaker,
 * delivered as HTTP 502) must be treated as a throttle without a second LBS login.
 */
function fakeJavaClient(reconnect: () => Promise<any>) {
  const calls = { reconnect: 0, relogin: 0 };
  const client: any = {
    callJava: async (p: string) => {
      assert.strictEqual(p, '/internal/accounts/reconnect');
      calls.reconnect++;
      return reconnect();
    },
    reloginAccount: async () => {
      calls.relogin++;
      return { success: false, resCode: 401, message: 'Invalid Credentials (401)' };
    },
  };
  return { client, calls };
}

function httpError(statusCode: number, data: any): any {
  const err: any = new Error(data?.message || `Java microservice error [${statusCode}]`);
  err.statusCode = statusCode;
  err.data = data;
  return err;
}

async function run() {
  const origCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-autorelogin-466-'));
  process.chdir(tmpDir); // CredentialVault (only reached on the /relogin path) writes under cwd
  let passed = 0;
  try {
    const account = { id: 'local_acc_999_0000', serverVerifiedBigoId: '424242' };
    const newSvc = () => new AutoReloginService({ stateFile: path.join(tmpDir, `state-${passed}.json`) }) as any;

    // 1. Node-side timeout of /reconnect (the production "Broken pipe" case) -> deferred, NO /relogin
    {
      const { client, calls } = fakeJavaClient(async () => {
        throw new Error('Timeout after 25000ms calling Java microservice on /internal/accounts/reconnect');
      });
      const out = await newSvc().relogin(client, account);
      assert.strictEqual(calls.reconnect, 1);
      assert.strictEqual(calls.relogin, 0, '/reconnect timeout must not fall through to /relogin');
      assert.strictEqual(out.success, false);
      assert.strictEqual(out.isThrottle, false);
      assert.ok(String(out.reason).startsWith('RECONNECT_DEFERRED_TRANSPORT'), out.reason);
      const cls = classifyRecoveryFailure(out.reason, out.resCode);
      assert.strictEqual(cls.stopRetrying, false, 'deferred, not terminal');
      assert.strictEqual(cls.recoveryState, 'ELIGIBLE_TRANSIENT');
      passed++;
    }

    // 2. Broken pipe / connection reset -> deferred, NO /relogin
    for (const code of ['EPIPE', 'ECONNRESET']) {
      const { client, calls } = fakeJavaClient(async () => {
        const e: any = new Error(code === 'EPIPE' ? 'write EPIPE' : 'socket hang up');
        e.code = code;
        throw e;
      });
      const out = await newSvc().relogin(client, account);
      assert.strictEqual(calls.relogin, 0, `${code} must not fall through to /relogin`);
      assert.ok(String(out.reason).startsWith('RECONNECT_DEFERRED_TRANSPORT'));
      passed++;
    }

    // 3. Java breaker suppression arrives as HTTP 502 with resCode 466 -> throttle, until carried, NO /relogin
    {
      const until = Date.now() + 20 * 60_000;
      const { client, calls } = fakeJavaClient(async () => {
        throw httpError(502, {
          success: false,
          state: 'SERVER_REJECTED',
          resCode: 466,
          lbsLoginSuppressed: true,
          failureMarker: 'LBS_LOGIN_SUPPRESSED_LOCAL_COOLDOWN',
          lbsCooldownUntilMs: until,
          message: 'Mobile authentication: LBS_LOGIN_SUPPRESSED_LOCAL_COOLDOWN: Temporary Cooldown Active (466)',
        });
      });
      const out = await newSvc().relogin(client, account);
      assert.strictEqual(calls.relogin, 0, 'a 466 from /reconnect must not trigger a /relogin LBS login');
      assert.strictEqual(out.isThrottle, true);
      assert.strictEqual(out.resCode, 466);
      assert.strictEqual(out.cooldownUntilMs, until);
      passed++;
    }

    // 4. Real BIGO 466 in a 2xx body (no breaker fields) -> throttle, NO /relogin
    {
      const { client, calls } = fakeJavaClient(async () => ({ success: false, resCode: 466, message: 'Temporary Cooldown Active (466)' }));
      const out = await newSvc().relogin(client, account);
      assert.strictEqual(calls.relogin, 0);
      assert.strictEqual(out.isThrottle, true);
      passed++;
    }

    // 5. Unchanged: a definitive non-466 HTTP failure from Java may still use the paced /relogin fallback
    {
      const { client, calls } = fakeJavaClient(async () => {
        throw httpError(502, { success: false, resCode: 404, message: 'BIGO server returned empty salt (resCode=404)' });
      });
      const out = await newSvc().relogin(client, account);
      assert.strictEqual(calls.relogin, 1, 'non-466 HTTP failures keep the existing /relogin fallback');
      assert.strictEqual(out.resCode, 401);
      passed++;
    }

    // 6. Helpers
    assert.strictEqual(isJavaTransportFailure(httpError(502, {})), false, 'an HTTP answer is not a transport failure');
    assert.strictEqual(isJavaTransportFailure(new Error('Timeout after 25000ms calling Java microservice on /x')), true);
    const now = Date.now();
    assert.strictEqual(javaCooldownUntil({ lbsCooldownUntilMs: now - 1 }, now), null);
    assert.strictEqual(javaCooldownUntil({ lbsCooldownUntilMs: now + 10 * 3600_000 }, now), now + 2 * 3600_000, 'capped');
    // release 5: a 401 is terminal even from a 502 body (throttleOnly), so it never falls through to /relogin
    assert.strictEqual(classifyReconnectResponse({ success: false, resCode: 401 }, { throttleOnly: true })?.resCode, 401);
    assert.strictEqual(classifyReconnectResponse({ success: false, resCode: 404 }, { throttleOnly: true }), null);
    assert.strictEqual(classifyReconnectResponse({ success: false, resCode: 401 })?.resCode, 401);
    passed++;

    console.log(`ALL_AUTORELOGIN_RECONNECT_NO_FALLTHROUGH_TESTS_PASSED (${passed}/${passed})`);
  } finally {
    process.chdir(origCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
