import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  AutoReloginService,
  CREDENTIAL_REJECTED_LATCHED,
  classifyRecoveryFailure,
  classifyReconnectResponse,
  isCredentialRejection,
} from '../services/autoRelogin';
import { JavaServiceClient } from '../services/javaServiceClient';

/**
 * Release 5 (offline: no Java service, no network). Path B of 2026-12-09: Node relogin() called Java /reconnect
 * (LBS 401), then fell through to /relogin (VAULT 401, SUPPLIED 401): 3 LBS 401s per attempt. A 401 /
 * CREDENTIAL_REJECTED(_LATCHED) from /reconnect is now terminal for the account, with no /relogin call.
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

function expectTerminal401(out: any, calls: { reconnect: number; relogin: number }, label: string) {
  assert.strictEqual(calls.reconnect, 1, `${label}: one /reconnect`);
  assert.strictEqual(calls.relogin, 0, `${label}: NO /relogin fallthrough`);
  assert.strictEqual(out.success, false);
  assert.strictEqual(out.resCode, 401, `${label}: resCode 401`);
  assert.strictEqual(out.isThrottle, false, `${label}: not a throttle`);
  const cls = classifyRecoveryFailure(out.reason, out.resCode);
  assert.strictEqual(cls.recoveryState, 'TERMINAL_401_CREDENTIAL_REVIEW', `${label}: terminal state`);
  assert.strictEqual(cls.stopRetrying, true, `${label}: stop retrying`);
}

async function run() {
  const origCwd = process.cwd();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bigo-r5-credential-'));
  process.chdir(tmpDir);
  let passed = 0;
  const step = (name: string) => { passed++; console.log(`  ok ${passed} - ${name}`); };
  try {
    const account = { id: 'local_acc_997_7001', serverVerifiedBigoId: '778001' };
    const newSvc = () => new AutoReloginService({ stateFile: path.join(tmpDir, `state-${passed}.json`) }) as any;

    // 1. Real BIGO 401 from /reconnect, delivered as HTTP 502 with Java's result in the body (production Path B)
    {
      const { client, calls } = fakeJavaClient(async () => {
        throw httpError(502, {
          success: false, state: 'AUTHENTICATION_FAILED', resCode: 401, providerOutcome: 'PROVIDER_REJECTED',
          message: 'Mobile authentication: Invalid Credentials (401)',
        });
      });
      expectTerminal401(await newSvc().relogin(client, account), calls, '502 + real 401');
      step('502 /reconnect with a real BIGO 401 is terminal, no /relogin (3 LBS 401s -> 1)');
    }

    // 2. Java latch refusal (no packet sent) as HTTP 502
    {
      const { client, calls } = fakeJavaClient(async () => {
        throw httpError(502, {
          success: false, resCode: 401, credentialRejectedLatched: true, failureMarker: CREDENTIAL_REJECTED_LATCHED,
          reason: CREDENTIAL_REJECTED_LATCHED, ownerActionRequired: true, noNetworkCall: true,
          message: 'CREDENTIAL_REJECTED_LATCHED: OWNER_ACTION_REQUIRED (CREDENTIAL_REJECTED_BY_PROVIDER)',
        });
      });
      expectTerminal401(await newSvc().relogin(client, account), calls, '502 + latched');
      step('502 /reconnect with CREDENTIAL_REJECTED_LATCHED is terminal, no /relogin');
    }

    // 3. 2xx body with resCode 401
    {
      const { client, calls } = fakeJavaClient(async () => ({ success: false, resCode: 401, message: 'Invalid Credentials (401)' }));
      expectTerminal401(await newSvc().relogin(client, account), calls, '2xx + 401');
      step('2xx /reconnect body with resCode 401 is terminal, no /relogin');
    }

    // 4. Only the marker in the error message (no parsed body)
    {
      const { client, calls } = fakeJavaClient(async () => {
        const e: any = new Error(`${CREDENTIAL_REJECTED_LATCHED}: automated login refused`);
        e.statusCode = 502;
        throw e;
      });
      expectTerminal401(await newSvc().relogin(client, account), calls, 'message marker');
      step('a CREDENTIAL_REJECTED_LATCHED message without a body is still terminal');
    }

    // 5. Earlier fixes kept: transport error -> RECONNECT_DEFERRED_TRANSPORT, 466 -> throttle, both without /relogin
    {
      const { client, calls } = fakeJavaClient(async () => {
        throw new Error('Timeout after 25000ms calling Java microservice on /internal/accounts/reconnect');
      });
      const out = await newSvc().relogin(client, account);
      assert.strictEqual(calls.relogin, 0);
      assert.ok(String(out.reason).startsWith('RECONNECT_DEFERRED_TRANSPORT'), out.reason);
      assert.strictEqual(classifyRecoveryFailure(out.reason, out.resCode).stopRetrying, false);

      const until = Date.now() + 10 * 60_000;
      const t466 = fakeJavaClient(async () => {
        throw httpError(502, { success: false, resCode: 466, lbsLoginSuppressed: true, lbsCooldownUntilMs: until,
          failureMarker: 'LBS_LOGIN_SUPPRESSED_LOCAL_COOLDOWN', message: 'Temporary Cooldown Active (466)' });
      });
      const o466 = await newSvc().relogin(t466.client, account);
      assert.strictEqual(t466.calls.relogin, 0);
      assert.strictEqual(o466.isThrottle, true);
      assert.strictEqual(o466.resCode, 466);
      assert.strictEqual(o466.cooldownUntilMs, until);
      step('transport error stays RECONNECT_DEFERRED_TRANSPORT and 466 stays a throttle (earlier fixes kept)');
    }

    // 6. Non-credential definitive failures keep the paced /relogin fallback (unchanged)
    {
      const { client, calls } = fakeJavaClient(async () => {
        throw httpError(502, { success: false, resCode: 404, message: 'BIGO server returned empty salt (resCode=404)' });
      });
      await newSvc().relogin(client, account);
      assert.strictEqual(calls.relogin, 1, 'a 404 still uses the /relogin fallback');
      step('a non-credential 502 (404) still uses the paced /relogin fallback (unchanged)');
    }

    // 7. Helpers: 401 wins over a 466-looking text; not a credential rejection for 466/404/empty
    {
      assert.strictEqual(classifyReconnectResponse({ resCode: 401, message: 'after 466 cooldown' })?.isThrottle, false);
      assert.strictEqual(isCredentialRejection({ resCode: 466 }), false);
      assert.strictEqual(isCredentialRejection({ resCode: 404 }), false);
      assert.strictEqual(isCredentialRejection(null), false);
      assert.strictEqual(isCredentialRejection({ failureMarker: CREDENTIAL_REJECTED_LATCHED }), true);
      step('helpers: 401 is never classified as a throttle; 466/404/null are not credential rejections');
    }

    // 8. Only the two operator UI login routes send interactive:true; automated callers never do
    {
      const src = (rel: string) => fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
      const api = src('routes/api.ts');
      const block = (route: string) => {
        const i = api.indexOf(`router.post('${route}'`);
        assert.ok(i >= 0, `route ${route} exists`);
        return api.slice(i, api.indexOf('router.', i + 20));
      };
      for (const r of ['/accounts/mobile-login', '/accounts/phone-login']) {
        assert.ok(/mobileLogin\(\{[\s\S]*?interactive: true[\s\S]*?\}\)/.test(block(r)), `${r} flags interactive`);
      }
      const interactiveUses = (api.match(/interactive: true/g) || []).length;
      assert.strictEqual(interactiveUses, 2, 'exactly two interactive call sites in api.ts');
      assert.ok(!/interactive/.test(src('services/autoRelogin.ts').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '')), 'autoRelogin never sends interactive');
      assert.ok(!/interactive:\s*true/.test(src('services/accountRecoveryBotService.ts')), 'recovery bot never sends interactive');
      step('only /accounts/mobile-login and /accounts/phone-login send interactive:true');
    }

    // 9. Node passthrough for the read-only latch view
    {
      const jc: any = JavaServiceClient.getInstance();
      const orig = jc.request;
      const seen: string[] = [];
      jc.request = async (p: string, opts?: any) => { seen.push(`${opts?.method || 'GET'} ${p}`); return { success: true }; };
      try {
        await jc.getCredentialLatch();
        await jc.getCredentialLatch('local_acc_997_7001');
      } finally {
        jc.request = orig;
      }
      assert.deepStrictEqual(seen, [
        'GET /internal/accounts/credential-latch',
        'GET /internal/accounts/credential-latch?accountId=local_acc_997_7001',
      ]);
      step('getCredentialLatch passthrough is a read-only GET');
    }

    console.log(`ALL_RELEASE5_CREDENTIAL_REJECTION_TESTS_PASSED (${passed}/${passed})`);
  } finally {
    process.chdir(origCwd);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST_FAILED:', err);
  process.exit(1);
});
