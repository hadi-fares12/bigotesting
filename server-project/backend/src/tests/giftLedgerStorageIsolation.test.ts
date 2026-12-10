// Regression test for the wallet/gifts audit fix (isolated workspace only — not deployed).
//
// CONFIRMED PRODUCTION DATA-INTEGRITY BUG THIS GUARDS AGAINST:
// The live production file /var/www/bigogreedy/backend/secure_storage/gift_ledger.json (read-only
// verified during this audit) already contains synthetic fixture transactions written by
// backend/src/tests/v131RegressionSuite.test.ts's "RT-7: Gift idempotency" test (accountId
// "v131_rt_idem_acc", broadcasterUid "888888", timestamps 2026-12-06/07). That happened because
// GiftManagerService hardcoded its storage path to `path.join(process.cwd(), 'secure_storage', ...)`
// with no way for a test (or any other caller) to redirect it — so running that test with
// cwd=backend (the project's own `ts-node src/tests/...` convention) wrote fake gift transactions
// directly into the REAL financial ledger that drives the Wallet/Gift History UI.
//
// FIX: the path-resolution logic was pulled out into the small, dependency-free, pure module
// backend/src/services/giftLedgerStoragePaths.ts, which GiftManagerService now uses. It resolves
// the storage directory from GIFT_LEDGER_STORAGE_DIR when set, and otherwise falls back to the
// exact original production path — zero behavior change in production, but now a test (or any
// other caller) can redirect storage away from the real ledger.
//
// This test imports ONLY that pure module — not GiftManagerService itself — so it stays 100%
// local/offline with no network, no DB, no Linkd/Java calls, and no dependency on the project's
// full node_modules tree. Run with:
//   node --test backend/src/tests/giftLedgerStorageIsolation.test.ts

import { describe, it } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import { resolveGiftLedgerStorageDir, resolveGiftLedgerFilePaths } from '../services/giftLedgerStoragePaths';

describe('gift ledger storage path resolution (wallet/gifts audit fix)', () => {
  it('defaults to the original production path when no override is set (zero behavior change)', () => {
    const cwd = path.join('C:', 'var', 'www', 'bigogreedy', 'backend');
    const dir = resolveGiftLedgerStorageDir(cwd, {});
    assert.strictEqual(dir, path.join(cwd, 'secure_storage'));
  });

  it('redirects to GIFT_LEDGER_STORAGE_DIR when set, so a test run cannot reach the real ledger', () => {
    const cwd = path.join('C:', 'var', 'www', 'bigogreedy', 'backend');
    const isolatedDir = path.join('C:', 'tmp', 'gift-ledger-isolation-test-12345');
    const dir = resolveGiftLedgerStorageDir(cwd, { GIFT_LEDGER_STORAGE_DIR: isolatedDir });
    assert.strictEqual(dir, isolatedDir);
    assert.notStrictEqual(dir, path.join(cwd, 'secure_storage'));
  });

  it('ignores a blank/whitespace-only override and safely falls back to the production default', () => {
    const cwd = path.join('C:', 'var', 'www', 'bigogreedy', 'backend');
    const dir = resolveGiftLedgerStorageDir(cwd, { GIFT_LEDGER_STORAGE_DIR: '   ' });
    assert.strictEqual(dir, path.join(cwd, 'secure_storage'));
  });

  it('resolveGiftLedgerFilePaths never points gift_ledger.json / gift_budgets.json at the real secure_storage dir when isolated', () => {
    const realProdCwd = path.join('C:', 'var', 'www', 'bigogreedy', 'backend');
    const isolatedDir = path.join('C:', 'tmp', 'gift-ledger-isolation-test-67890');
    const paths = resolveGiftLedgerFilePaths(realProdCwd, { GIFT_LEDGER_STORAGE_DIR: isolatedDir });

    assert.strictEqual(paths.dir, isolatedDir);
    assert.strictEqual(paths.ledgerFile, path.join(isolatedDir, 'gift_ledger.json'));
    assert.strictEqual(paths.budgetsFile, path.join(isolatedDir, 'gift_budgets.json'));

    const realLedgerFile = path.join(realProdCwd, 'secure_storage', 'gift_ledger.json');
    const realBudgetsFile = path.join(realProdCwd, 'secure_storage', 'gift_budgets.json');
    assert.notStrictEqual(paths.ledgerFile, realLedgerFile);
    assert.notStrictEqual(paths.budgetsFile, realBudgetsFile);
  });

  it('this is exactly how the regression test for RT-7-style idempotency fixtures must now be run, to never repeat the production contamination', () => {
    // Simulates what backend/src/tests/v131RegressionSuite.test.ts should do before calling
    // GiftManagerService.getInstance(): set GIFT_LEDGER_STORAGE_DIR to a throwaway directory.
    const simulatedTestEnv = { GIFT_LEDGER_STORAGE_DIR: path.join('C:', 'tmp', 'v131-rt7-isolated') };
    const prodCwd = path.join('C:', 'var', 'www', 'bigogreedy', 'backend');
    const resolved = resolveGiftLedgerFilePaths(prodCwd, simulatedTestEnv);
    assert.ok(!resolved.ledgerFile.includes(path.join('backend', 'secure_storage')));
  });
});
