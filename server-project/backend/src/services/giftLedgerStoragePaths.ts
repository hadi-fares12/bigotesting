// giftLedgerStoragePaths.ts
//
// BUG BEING FIXED (wallet/gifts audit, isolated workspace only — not deployed to production):
//
// GiftManagerService used to hardcode its storage directory as
// `path.join(process.cwd(), 'secure_storage')` with NO way for a caller (in particular, a test)
// to redirect it. During this audit, the live production file
// /var/www/bigogreedy/backend/secure_storage/gift_ledger.json (read-only verified) was found to
// already contain synthetic fixture rows — accountId "v131_rt_idem_acc", broadcasterUid "888888",
// timestamps 2026-12-06/07 — that match the RT-7 idempotency test fixture in
// backend/src/tests/v131RegressionSuite.test.ts verbatim. That test calls
// `GiftManagerService.getInstance()` with no storage override, so running it with cwd=backend
// (this project's own documented `ts-node src/tests/...` test convention) silently wrote fake
// gift transactions into the REAL financial ledger that drives the Wallet/Gift History UI — a
// production data-integrity bug, not merely a test-hygiene nit.
//
// FIX: storage path resolution is pulled out into this small, dependency-free, pure module so it
// can be unit-tested directly, and so GiftManagerService can honor a GIFT_LEDGER_STORAGE_DIR
// override (defaulting to the original production path — zero behavior change in production).

import path from 'path';

export interface GiftLedgerFilePaths {
  dir: string;
  ledgerFile: string;
  budgetsFile: string;
}

/**
 * Resolves the directory GiftManagerService persists its REAL financial records into.
 * Defaults to the original hardcoded production path. Honors GIFT_LEDGER_STORAGE_DIR so tests
 * (or any other caller that must not touch production state) can redirect it.
 */
export function resolveGiftLedgerStorageDir(
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env
): string {
  const override = env.GIFT_LEDGER_STORAGE_DIR;
  if (typeof override === 'string' && override.trim()) {
    return override.trim();
  }
  return path.join(cwd, 'secure_storage');
}

export function resolveGiftLedgerFilePaths(
  cwd: string = process.cwd(),
  env: NodeJS.ProcessEnv = process.env
): GiftLedgerFilePaths {
  const dir = resolveGiftLedgerStorageDir(cwd, env);
  return {
    dir,
    ledgerFile: path.join(dir, 'gift_ledger.json'),
    budgetsFile: path.join(dir, 'gift_budgets.json'),
  };
}
