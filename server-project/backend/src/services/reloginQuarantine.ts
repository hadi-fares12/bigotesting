import { AccountSecurityOnboardingService } from './AccountSecurityOnboardingService';
import fs from 'fs';
import path from 'path';

export type QuarantineState = 'BANNED' | 'KICKED';
export type SessionVerificationState = 'VERIFIED' | 'RESTORED_UNVERIFIED' | 'UNVERIFIED';
export type EffectiveAccountStatus =
  | 'PROVIDER_RESTRICTED'
  | 'REAUTH_REQUIRED'
  | 'AUTHENTICATED_VERIFIED'
  | 'SESSION_STORED_UNVERIFIED';

interface QuarantineCacheEntry {
  filePath: string;
  mtimeMs: number;
  size: number;
  map: Map<string, QuarantineState>;
}

let cache: QuarantineCacheEntry | null = null;

export function getDefaultQuarantinePath(): string {
  if (process.env.RELOGIN_QUARANTINE_FILE) {
    return process.env.RELOGIN_QUARANTINE_FILE;
  }
  return path.join(process.cwd(), 'secure_storage', 'relogin_quarantine.json');
}

export function clearQuarantineCache(): void {
  cache = null;
}

function normalizeQuarantineState(raw: unknown): QuarantineState | null {
  if (typeof raw !== 'string') return null;
  const upper = raw.trim().toUpperCase();
  if (upper === 'BANNED') return 'BANNED';
  if (upper === 'KICKED') return 'KICKED';
  return null;
}

function extractEntryState(entry: any): QuarantineState | null {
  if (typeof entry === 'string') return normalizeQuarantineState(entry);
  if (!entry || typeof entry !== 'object') return null;
  return (
    normalizeQuarantineState(entry.quarantinedState) ||
    normalizeQuarantineState(entry.quarantineState) ||
    normalizeQuarantineState(entry.state) ||
    normalizeQuarantineState(entry.status)
  );
}

function parseQuarantinePayload(parsed: any): Map<string, QuarantineState> {
  const map = new Map<string, QuarantineState>();
  if (!parsed || typeof parsed !== 'object') return map;

  const recordKeyed = (obj: Record<string, any>) => {
    for (const [key, val] of Object.entries(obj)) {
      const state = extractEntryState(val);
      if (!state) continue;
      const k = String(key).trim();
      if (k) map.set(k, state);
      if (val && typeof val === 'object') {
        for (const alt of [val.accountId, val.localAccountId, val.id, val.bigoId, val.uid]) {
          if (alt !== undefined && alt !== null && String(alt).trim() !== '') {
            map.set(String(alt).trim(), state);
          }
        }
      }
    }
  };

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      const state = extractEntryState(item);
      if (!state || !item || typeof item !== 'object') continue;
      for (const idCandidate of [item.accountId, item.localAccountId, item.id, item.bigoId, item.uid]) {
        if (idCandidate !== undefined && idCandidate !== null && String(idCandidate).trim() !== '') {
          map.set(String(idCandidate).trim(), state);
        }
      }
    }
    return map;
  }

  // Handle wrapper objects ({ entries: ... }, { accounts: ... }, { quarantined: ... }) as well as flat maps
  const wrapped = parsed.entries || parsed.accounts || parsed.quarantined;
  if (wrapped && typeof wrapped === 'object') {
    if (Array.isArray(wrapped)) {
      return parseQuarantinePayload(wrapped);
    }
    recordKeyed(wrapped);
    return map;
  }

  recordKeyed(parsed);
  return map;
}

/**
 * Read-only, mtime-cached loader for secure_storage/relogin_quarantine.json.
 * Never mutates or deletes the file or any accounts.
 */
export function loadQuarantineMap(filePath?: string): Map<string, QuarantineState> {
  const targetPath = filePath || getDefaultQuarantinePath();
  try {
    const stat = fs.statSync(targetPath);
    if (cache && cache.filePath === targetPath && cache.mtimeMs === stat.mtimeMs && cache.size === stat.size) {
      return cache.map;
    }
    const raw = fs.readFileSync(targetPath, 'utf8');
    const parsed = JSON.parse(raw);
    const map = parseQuarantinePayload(parsed);
    cache = { filePath: targetPath, mtimeMs: stat.mtimeMs, size: stat.size, map };
    return map;
  } catch {
    return new Map<string, QuarantineState>();
  }
}

export function getAccountQuarantineState(
  account: any,
  quarantineMap?: Map<string, QuarantineState>
): QuarantineState | null {
  if (!account) return null;
  const map = quarantineMap || loadQuarantineMap();
  if (map.size === 0) return null;
  const candidates = typeof account === 'string'
    ? [account]
    : [
        account.id,
        account.accountId,
        account.localAccountId,
        account.serverVerifiedBigoId,
        account.bigoId,
      ];
  for (const c of candidates) {
    if (c === undefined || c === null) continue;
    const key = String(c).trim();
    if (!key) continue;
    const found = map.get(key);
    if (found) return found;
  }
  return null;
}

export function resolveSessionVerificationState(account: any): SessionVerificationState {
  const raw = account?.sessionVerificationState;
  if (raw === 'VERIFIED') return 'VERIFIED';
  if (raw === 'RESTORED_UNVERIFIED') return 'RESTORED_UNVERIFIED';
  return 'UNVERIFIED';
}

export function resolveSessionVerifiedAt(account: any): string | number | null {
  const raw = account?.sessionVerifiedAt;
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : raw;
  }
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw.toISOString();
  }
  return null;
}

export function computeEffectiveAccountStatus(
  sessionVerificationState: SessionVerificationState,
  quarantineState: QuarantineState | null
): EffectiveAccountStatus {
  if (quarantineState === 'BANNED') return 'PROVIDER_RESTRICTED';
  if (quarantineState === 'KICKED') return 'REAUTH_REQUIRED';
  if (sessionVerificationState === 'VERIFIED') return 'AUTHENTICATED_VERIFIED';
  return 'SESSION_STORED_UNVERIFIED';
}

export interface AccountOperationCheckResult {
  allowed: boolean;
  code?: 'ACCOUNT_RESTRICTED' | 'ACCOUNT_REAUTH_REQUIRED';
  reason?: string;
  quarantineState?: string;
}

/**
 * Authoritative backend operational gate for account actions (room monitor, chat, gifts).
 * Cross-checks the account against relogin_quarantine.json so BANNED/KICKED accounts
 * cannot perform operational actions even if triggered by a stale UI or direct API call.
 */
export function assertAccountOperationAllowed(
  accountId: string,
  account?: any
): AccountOperationCheckResult {
  const id = String(accountId || '').trim();
  if (!id && !account) return { allowed: true };
  const target = account
    ? {
        ...account,
        id: account.id || id,
        accountId: account.accountId || id,
        localAccountId: account.localAccountId || id,
      }
    : {
        id,
        accountId: id,
        localAccountId: id,
        serverVerifiedBigoId: id,
        bigoId: id,
      };
  const quarantineState = getAccountQuarantineState(target);
  if (quarantineState === 'BANNED') {
    return {
      allowed: false,
      code: 'ACCOUNT_RESTRICTED',
      quarantineState: 'BANNED',
      reason: 'Account is provider-restricted (BANNED) and cannot perform operational actions.',
    };
  }
  if (quarantineState === 'KICKED') {
    return {
      allowed: false,
      code: 'ACCOUNT_REAUTH_REQUIRED',
      quarantineState: 'KICKED',
      reason: 'Account session was kicked and requires official re-authentication before operational actions.',
    };
  }
  const obKey = id || String(account?.id || account?.accountId || '');
  if (obKey) {
    const ob = AccountSecurityOnboardingService.getInstance().isBlockedByOnboardingGate(obKey);
    if (ob.blocked) {
      return { allowed: false, reason: `SECURITY_ONBOARDING_INCOMPLETE: ${ob.reason || ob.state}` };
    }
  }
  return { allowed: true };
}
