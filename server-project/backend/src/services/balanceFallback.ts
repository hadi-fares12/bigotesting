// Release 4 (QA F3): a re-login must never turn a known balance into a fabricated 0.
//
// The login routes in api.ts rebuild the whole account object from the provider/Java payload. When that
// payload carried no balance they used to write `diamonds: 0, beans: 0`, and mariadbSync then wrote the
// 0 over the stored DB balance (COALESCE only protects against NULL).
//
// Rules:
// - A balance the payload reports as a number (including a real 0) is used as-is.
// - A balance missing from the payload keeps the existing in-memory value; if there is none it is null
//   (unknown), never 0.
// - Every field filled by that fallback is recorded in `balanceFallback` together with the exact value it
//   was given. mariadbSync sends NULL (keep the stored DB value) for such a field while the account still
//   holds that same value. As soon as any provider path writes a different value (a real 0 included), the
//   value no longer matches the marker and it is written normally, so a provider-reported 0 stays
//   representable.

export type BalanceField = 'diamonds' | 'beans';
export type BalanceFallbackMarker = Partial<Record<BalanceField, number | null>>;

export interface ResolvedLoginBalances {
  diamonds: number | null;
  beans: number | null;
  /** Present only when at least one field came from the missing-balance fallback. */
  balanceFallback?: BalanceFallbackMarker;
}

function isReported(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function resolveLoginBalances(
  incoming: { diamonds?: unknown; beans?: unknown } | null | undefined,
  existing: { diamonds?: unknown; beans?: unknown } | null | undefined,
): ResolvedLoginBalances {
  const out: ResolvedLoginBalances = { diamonds: null, beans: null };
  const marker: BalanceFallbackMarker = {};
  for (const f of ['diamonds', 'beans'] as const) {
    const v = incoming ? incoming[f] : undefined;
    if (isReported(v)) {
      out[f] = v;
    } else {
      const prev = existing ? existing[f] : undefined;
      out[f] = isReported(prev) ? prev : null;
      marker[f] = out[f];
    }
  }
  if (Object.keys(marker).length > 0) out.balanceFallback = marker;
  return out;
}

/**
 * Value to send to the DB upsert for one balance field. null means "keep the stored value"
 * (the upsert uses COALESCE(VALUES(x), x)).
 */
export function balanceForDbUpsert(account: any, field: BalanceField): number | null {
  const v = account ? account[field] : undefined;
  if (!isReported(v)) return null;
  const marker = account?.balanceFallback;
  if (marker && typeof marker === 'object' && Object.prototype.hasOwnProperty.call(marker, field) && marker[field] === v) {
    // Still exactly the value the missing-balance fallback put there: not provider evidence.
    return null;
  }
  return v;
}
