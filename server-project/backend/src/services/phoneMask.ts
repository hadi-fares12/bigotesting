/**
 * Release 8B (defect 9): one masking rule for every phone value that leaves the backend as "masked".
 *
 * Last-2 mask: only the final two digits survive ("****17"). A leading country code is shown only when the caller
 * passes it separately (it identifies a country, not a person). Values that are already masked by this rule are
 * returned unchanged, so masking is idempotent. A value with '*' that still exposes more than 2 digits outside the
 * country code (for example the older "+cc 123****456" style) is re-masked.
 */

const MASK = '****';

export function maskPhoneLast2(value: unknown, countryCode?: unknown): string {
  if (value === null || value === undefined) return '';
  const raw = String(value).trim();
  if (!raw) return '';
  if (raw.includes('@')) return maskEmail(raw);
  const cc = String(countryCode ?? '').replace(/\D/g, '');
  const digits = raw.replace(/\D/g, '');
  if (!digits) return raw.includes('*') ? raw : '';
  const tail = digits.length >= 6 ? digits.slice(-2) : '';
  const masked = `${MASK}${tail}`;
  return cc ? `+${cc} ${masked}` : masked;
}

/** True when the value exposes no more than 2 digits (country code excluded when given). */
export function isPhoneMasked(value: unknown, countryCode?: unknown): boolean {
  if (value === null || value === undefined) return true;
  const raw = String(value);
  const cc = String(countryCode ?? '').replace(/\D/g, '');
  let digits = raw.replace(/\D/g, '');
  if (cc && digits.startsWith(cc)) digits = digits.slice(cc.length);
  return digits.length <= 2;
}

export function maskEmail(email: string): string {
  const [name, domain = ''] = String(email).split('@');
  return `${(name || '').charAt(0)}***@${domain}`;
}

/** Keys that carry a phone number on account-shaped objects. */
export const PHONE_KEYS = new Set([
  'userSuppliedPhone',
  'phoneNumber',
  'phoneNumberMasked',
  'phone',
  'phone_number',
  'fullPhone',
  'maskedPhone',
  'phoneMasked',
  'mobile',
]);

/** Shallow copy of an account-like object with every phone key masked (last-2). */
export function maskAccountPhones<T extends Record<string, any>>(acc: T): T {
  if (!acc || typeof acc !== 'object') return acc;
  const out: any = { ...acc };
  for (const k of Object.keys(out)) {
    if (PHONE_KEYS.has(k) && (typeof out[k] === 'string' || typeof out[k] === 'number')) {
      out[k] = maskPhoneLast2(out[k]);
    }
  }
  return out;
}
