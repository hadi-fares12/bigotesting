import { AccountValidationService, BlacklistEntry } from './AccountValidationService';

export interface BlacklistGuardResult {
  blocked: boolean;
  entry?: BlacklistEntry | null;
  httpBody?: {
    success: false;
    error: 'ACCOUNT_PERMANENTLY_BLACKLISTED';
    message: string;
  };
}

/**
 * Single shared gate used by every account-creating / account-restoring / account-reactivating
 * code path (HTTP routes in routes/api.ts and store.ts session-reactivation methods) to make sure
 * a permanently blacklisted account (data/permanent_blacklist.json, authoritative via
 * AccountValidationService) can never be silently resurrected into an active/authenticated
 * operational state by a login, import, signup, OAuth, or reconnect/verify call.
 *
 * This does NOT replace the narrower relogin_quarantine.json BANNED check already present on some
 * routes -- it closes the separate, wider gap where permanent_blacklist.json was not consulted at all
 * outside the admin-only /accounts/validation/* and /accounts/blacklist diagnostic endpoints.
 */
export function checkPermanentBlacklistGuard(
  accountId: string | null | undefined,
  actionLabel: string
): BlacklistGuardResult {
  const id = String(accountId || '').trim();
  if (!id) return { blocked: false };

  const entry = AccountValidationService.getInstance().isExplicitlyBlacklisted(id);
  if (!entry) return { blocked: false };

  return {
    blocked: true,
    entry,
    httpBody: {
      success: false,
      error: 'ACCOUNT_PERMANENTLY_BLACKLISTED',
      message: `Account ${id} is permanently blacklisted (${entry.reason}) and cannot be ${actionLabel}.`,
    },
  };
}
