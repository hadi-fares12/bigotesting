/**
 * Release 8.1 (R7 incident gaps G1 and G3): a null or undefined balance must never overwrite a known number.
 *
 * Owner rule: never wipe a known balance. Only a fresh, authoritative number replaces a number (a real 0 included).
 * A value that is not a finite number (null, undefined, NaN, a string) is "no information", never "zero" and never
 * "erase". These helpers are pure so that every merge site (Java account sync, GET /api/accounts, the login routes,
 * the MariaDB mirror) applies the same rule and can be tested offline.
 */
import { resolveLoginBalances } from './balanceFallback';

export const BALANCE_FIELDS = ['diamonds', 'beans'] as const;
export type BalanceFieldName = typeof BALANCE_FIELDS[number];

const WALLET_STATE_KEY: Record<BalanceFieldName, 'diamondWalletState' | 'beanWalletState'> = {
  diamonds: 'diamondWalletState',
  beans: 'beanWalletState',
};

export function isKnownBalance(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** DB drivers may return DECIMAL columns as strings. Only a plain decimal literal is accepted. */
export function coerceDbBalance(v: unknown): number | null {
  if (isKnownBalance(v)) return v;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : null;
  }
  if (typeof v === 'bigint') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/**
 * Sets diamonds/beans on `target`: a fresh number from `incoming` wins; otherwise the known number of `existing` is
 * kept (recorded in `balanceFallback`, so the MariaDB mirror sends NULL = keep the stored column for it); otherwise null.
 * Returns the fields that were preserved from `existing`.
 */
export function applyPreservedBalances(
  target: any,
  incoming: { diamonds?: unknown; beans?: unknown } | null | undefined,
  existing: { diamonds?: unknown; beans?: unknown; diamondWalletState?: unknown; beanWalletState?: unknown } | null | undefined,
): BalanceFieldName[] {
  const resolved = resolveLoginBalances(incoming, existing);
  const preserved: BalanceFieldName[] = [];
  for (const f of BALANCE_FIELDS) {
    const v = resolved[f];
    target[f] = v;
    const stateKey = WALLET_STATE_KEY[f];
    const fresh = incoming ? isKnownBalance((incoming as any)[f]) : false;
    if (!fresh && isKnownBalance(v)) {
      preserved.push(f);
      const prevState = existing ? (existing as any)[stateKey] : undefined;
      target[stateKey] = typeof prevState === 'string' && prevState !== 'UNAVAILABLE'
        ? prevState
        : (v === 0 ? 'VERIFIED_ZERO' : 'VERIFIED_NONZERO');
    } else if (isKnownBalance(v)) {
      target[stateKey] = v === 0 ? 'VERIFIED_ZERO' : 'VERIFIED_NONZERO';
    } else {
      target[stateKey] = 'UNAVAILABLE';
    }
  }
  // The marker describes this merge only: a field Java reported freshly must not keep an older marker.
  const marker: Record<string, number> = {};
  if (resolved.balanceFallback) {
    for (const f of BALANCE_FIELDS) {
      const m = (resolved.balanceFallback as any)[f];
      if (isKnownBalance(m)) marker[f] = m;
    }
  }
  if (Object.keys(marker).length > 0) target.balanceFallback = marker;
  else delete target.balanceFallback;
  return preserved;
}

/**
 * Merges a Java account context over the existing store record the way the old `{ ...existing, ...jAcc }` spread did,
 * except that a non-numeric Java balance never replaces a known number.
 */
export function mergeJavaAccountPreservingBalances(existing: any, jAcc: any, overrides: Record<string, any> = {}): any {
  const merged: any = { ...(existing || {}), ...(jAcc || {}), ...overrides };
  applyPreservedBalances(merged, jAcc, existing);
  return merged;
}

/**
 * G3: the balance values written into accounts.session_data. Same precedence as the columns after the upsert:
 * the value sent to the column when it is a number, else the stored column value, else the in-memory number.
 * A null is written only when no number is known anywhere.
 */
export function mergeSessionDataBalances(
  clean: any,
  upsertValues: { diamonds: number | null; beans: number | null },
  dbRow: { diamonds?: unknown; beans?: unknown } | null | undefined,
): any {
  const out: any = { ...clean };
  for (const f of BALANCE_FIELDS) {
    const candidates = [upsertValues[f], dbRow ? coerceDbBalance(dbRow[f]) : null, isKnownBalance(clean?.[f]) ? clean[f] : null];
    const pick = candidates.find((c) => isKnownBalance(c));
    out[f] = isKnownBalance(pick) ? pick : null;
  }
  return out;
}

/**
 * G3: walletBalances mirror (system_settings.store_walletBalances). An entry whose balance is not a number keeps the
 * last numeric balance of the previous mirror, labelled LAST RECORDED (never promoted to LIVE_VERIFIED). A numeric
 * entry of the previous mirror that is absent from the current map is carried over unchanged.
 */
function notLiveVerified(status: unknown): unknown {
  return status === 'LIVE_VERIFIED' || status === undefined || status === null || status === '' ? 'AUTHORIZATION_REQUIRED' : status;
}

export function mergeWalletBalanceSnapshot(
  current: Array<[string, any]>,
  previous: unknown,
): { entries: Array<[string, any]>; keptFromPrevious: number; carriedOver: number } {
  const prevMap = new Map<string, any>();
  if (Array.isArray(previous)) {
    for (const e of previous) {
      if (Array.isArray(e) && e.length === 2 && typeof e[0] === 'string' && e[1] && typeof e[1] === 'object') prevMap.set(e[0], e[1]);
    }
  }
  const entries: Array<[string, any]> = [];
  const seen = new Set<string>();
  let keptFromPrevious = 0;
  let carriedOver = 0;
  for (const [k, v] of current) {
    seen.add(k);
    const p = prevMap.get(k);
    if (!isKnownBalance(v?.balance) && p && isKnownBalance(p.balance)) {
      const currency = String(v?.currency || p.currency || '').trim();
      entries.push([k, {
        ...(v || {}),
        balance: p.balance,
        displayValue: `${p.balance.toLocaleString()}${currency ? ' ' + currency : ''} (LAST RECORDED)`,
        balanceAvailable: true,
        // Release 8.1 QA: a preserved value is never LIVE_VERIFIED, whichever side the status would come from.
        externalStatus: notLiveVerified(v?.externalStatus ?? p.externalStatus),
        lastVerifiedAt: v?.lastVerifiedAt ?? p.lastVerifiedAt ?? null,
        lastRecordedPreservedBy: 'MIRROR_KEEP_LAST_NUMERIC',
      }]);
      keptFromPrevious++;
    } else {
      entries.push([k, v]);
    }
  }
  for (const [k, p] of prevMap.entries()) {
    if (!seen.has(k) && isKnownBalance(p.balance)) {
      // Release 8.1 QA: carried over from the previous mirror = not fresh, so never (again) labelled LIVE_VERIFIED.
      entries.push([k, p.externalStatus === 'LIVE_VERIFIED' ? {
        ...p,
        externalStatus: 'AUTHORIZATION_REQUIRED',
        displayValue: `${p.balance.toLocaleString()}${p.currency ? ' ' + String(p.currency).trim() : ''} (LAST RECORDED)`,
        lastRecordedPreservedBy: 'MIRROR_CARRIED_OVER',
      } : p]);
      carriedOver++;
    }
  }
  return { entries, keptFromPrevious, carriedOver };
}
