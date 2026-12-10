/**
 * Release 8B (defect 9): WebSocket payloads.
 *
 * The INITIAL_STATE message used to carry every account object, including the raw `userSuppliedPhone`, to every
 * dashboard connection. Now:
 * - every phone-bearing key on an account is masked (last-2, see phoneMask.ts);
 * - secrets are stripped as before (stripSecrets replacer);
 * - accounts are paginated: the first WS_INITIAL_ACCOUNTS_PAGE accounts are sent with `accountsPage` metadata.
 *   When `accountsPage.truncated` is true the dashboard merges this page into the list it loads over REST
 *   (GET /api/accounts) instead of replacing it.
 */
import { maskAccountPhones } from './phoneMask';

export const WS_INITIAL_ACCOUNTS_PAGE = 500;

export const stripSecrets = (key: string, value: unknown) =>
  (key === 'accountPassword' || key === 'password' || key === 'payPassword' || key === 'walletCode' || key === 'wallet_code')
    ? undefined
    : value;

const isAccountLike = (v: any) =>
  v && typeof v === 'object' && !Array.isArray(v)
  && ('userSuppliedPhone' in v || 'phoneNumberMasked' in v || 'localAccountId' in v || 'serverVerifiedBigoId' in v);

/** Mask phone keys on an account object, or on each account in an array; anything else is returned unchanged. */
export function maskBroadcastData(data: any): any {
  if (Array.isArray(data)) return data.map((d) => (isAccountLike(d) ? maskAccountPhones(d) : d));
  if (isAccountLike(data)) return maskAccountPhones(data);
  return data;
}

export interface InitialStateSources {
  accounts: any[];
  rooms: any[];
  treasureBoxes: any[];
  balances: any[];
  currentRound: any;
  analytics: { choices: any; recommendation: any };
  logs: any[];
}

export function buildInitialStatePayload(src: InitialStateSources, pageSize = WS_INITIAL_ACCOUNTS_PAGE) {
  const total = src.accounts.length;
  const page = src.accounts.slice(0, pageSize).map((a) => maskAccountPhones(a));
  return {
    type: 'INITIAL_STATE',
    data: {
      accounts: page,
      accountsPage: { page: 1, pageSize, total, truncated: total > pageSize, restPath: '/api/accounts' },
      rooms: src.rooms,
      treasureBoxes: src.treasureBoxes,
      balances: src.balances,
      currentRound: src.currentRound,
      analytics: src.analytics,
      logs: src.logs,
    },
  };
}

export function serializeInitialState(src: InitialStateSources, pageSize = WS_INITIAL_ACCOUNTS_PAGE): string {
  return JSON.stringify(buildInitialStatePayload(src, pageSize), stripSecrets);
}

export function serializeBroadcast(type: string, data: any): string {
  return JSON.stringify({ type, data: maskBroadcastData(data) }, stripSecrets);
}
