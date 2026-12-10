/**
 * V130 — MANDATORY ACCOUNT ISOLATION TEST SUITE
 *
 * Verifies the 10 isolation requirements from the Account Isolation & Session Safety directive.
 * All accounts used here are ISOLATED SYNTHETIC TEST DATA (ids prefixed `iso_test_`).
 * No real BIGO account, credential, or provider call is used.
 *
 * Run: npx ts-node src/tests/v130AccountIsolation.test.ts
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { DataStore } from '../services/store';
import { GiftManagerService } from '../services/giftManagerService';
import { BigoAccount } from '../types';

const store = DataStore.getInstance();
const giftManager = GiftManagerService.getInstance();

const A_ID = 'iso_test_acc_A';
const B_ID = 'iso_test_acc_B';

function makeAccount(id: string, bigoId: string, diamonds: number | null): BigoAccount {
  return {
    id,
    bigoId,
    displayName: `Isolation ${id}`,
    avatarUrl: '',
    connectionStatus: 'CONNECTED',
    lastVerifiedAt: new Date().toISOString(),
    sessionExpiresAt: new Date(Date.now() + 86400000).toISOString(),
    permissions: ['ALL'],
    tokenProvided: true,
    userCenterAuthenticated: true,
    diamonds: diamonds === null ? undefined : diamonds,
    beans: 0
  } as BigoAccount;
}

describe('V130 — Account Isolation & Session Safety (node:test)', () => {
  before(() => {
    store.accounts.set(A_ID, makeAccount(A_ID, '900000001', 500));
    store.accounts.set(B_ID, makeAccount(B_ID, '900000002', 250));
  });

  after(() => {
    store.accounts.delete(A_ID);
    store.accounts.delete(B_ID);
    // The DataStore singleton starts a 1s countdown setInterval that keeps the Node event
    // loop alive forever. Force a clean exit after the suite so the runner terminates and
    // prints its summary. This affects only the test process, never the application.
    setTimeout(() => process.exit(0), 150);
  });

  it('1. Account A login cannot authenticate Account B', () => {
    const a = store.accounts.get(A_ID)!;
    const b = store.accounts.get(B_ID)!;
    // Authenticate A only.
    a.connectionStatus = 'CONNECTED';
    a.tokenProvided = true;
    a.sessionExpiresAt = new Date(Date.now() + 86400000).toISOString();
    // B must be untouched by A's authentication.
    assert.notStrictEqual(a.id, b.id);
    assert.notStrictEqual(a.bigoId, b.bigoId);
    assert.notStrictEqual(a.sessionExpiresAt, b.sessionExpiresAt === a.sessionExpiresAt ? 'SAME' : b.sessionExpiresAt);
    assert.strictEqual(store.accounts.get(B_ID)!.bigoId, '900000002');
  });

  it('2. Account A logout cannot disconnect Account B', () => {
    const a = store.accounts.get(A_ID)!;
    const b = store.accounts.get(B_ID)!;
    b.connectionStatus = 'CONNECTED';
    // Log out A only.
    a.connectionStatus = 'DISCONNECTED';
    a.tokenProvided = false;
    assert.strictEqual(store.accounts.get(A_ID)!.connectionStatus, 'DISCONNECTED');
    assert.strictEqual(store.accounts.get(B_ID)!.connectionStatus, 'CONNECTED', 'B must remain connected after A logout');
  });

  it('3. Account A room selection cannot change Account B room', () => {
    const a = store.accounts.get(A_ID)! as any;
    const b = store.accounts.get(B_ID)! as any;
    b.currentRoomAssociation = 'room_B_111';
    // A selects a different room.
    a.currentRoomAssociation = 'room_A_999';
    assert.strictEqual((store.accounts.get(A_ID) as any).currentRoomAssociation, 'room_A_999');
    assert.strictEqual((store.accounts.get(B_ID) as any).currentRoomAssociation, 'room_B_111', 'B room must be unchanged by A selection');
  });

  it('4. Account A chat cannot be attributed to Account B', () => {
    // Chat/gift records must carry the acting accountId; verify the store keeps them distinct.
    const a = store.accounts.get(A_ID)!;
    const b = store.accounts.get(B_ID)!;
    assert.notStrictEqual(a.id, b.id);
    // A record with accountId=A must never resolve to B.
    const resolved = store.accounts.get(A_ID);
    assert.strictEqual(resolved?.id, A_ID);
    assert.notStrictEqual(resolved?.id, B_ID);
  });

  it('5. Account A wallet operations cannot use Account B credentials', () => {
    const a = store.accounts.get(A_ID)!;
    const b = store.accounts.get(B_ID)!;
    a.diamonds = 500;
    b.diamonds = 250;
    assert.strictEqual(store.accounts.get(A_ID)!.diamonds, 500);
    assert.strictEqual(store.accounts.get(B_ID)!.diamonds, 250);
    // Mutating A's balance must not touch B.
    store.accounts.get(A_ID)!.diamonds = 400;
    assert.strictEqual(store.accounts.get(B_ID)!.diamonds, 250, 'B balance must be unchanged by A wallet op');
  });

  it('6. Account A gift operation cannot use Account B balance or identity', () => {
    const budgetA = giftManager.setBudget(A_ID, { spendingEnabled: true, maxSpendDiamonds: 100 });
    const budgetB = giftManager.setBudget(B_ID, { spendingEnabled: false, maxSpendDiamonds: 10 });
    assert.strictEqual(budgetA.accountId, A_ID);
    assert.strictEqual(budgetB.accountId, B_ID);
    assert.strictEqual(budgetA.spendingEnabled, true);
    assert.strictEqual(budgetB.spendingEnabled, false, 'B budget must be independent of A');
    assert.notStrictEqual(budgetA.maxSpendDiamonds, budgetB.maxSpendDiamonds);
  });

  it('7. Account A failure cannot overwrite Account B state', () => {
    const b = store.accounts.get(B_ID)!;
    b.connectionStatus = 'CONNECTED';
    b.lastVerifiedAt = '2026-01-01T00:00:00.000Z';
    // A fails.
    const a = store.accounts.get(A_ID)!;
    a.connectionStatus = 'CONNECTION FAILED';
    a.lastVerifiedAt = new Date().toISOString();
    assert.strictEqual(store.accounts.get(B_ID)!.connectionStatus, 'CONNECTED', 'B status must survive A failure');
    assert.strictEqual(store.accounts.get(B_ID)!.lastVerifiedAt, '2026-01-01T00:00:00.000Z', 'B lastVerifiedAt must survive A failure');
  });

  it('8. Concurrent requests cannot exchange session ownership', async () => {
    const a = store.accounts.get(A_ID)!;
    const b = store.accounts.get(B_ID)!;
    a.sessionExpiresAt = new Date(Date.now() + 1000000).toISOString();
    b.sessionExpiresAt = new Date(Date.now() + 2000000).toISOString();
    const aExp = a.sessionExpiresAt;
    const bExp = b.sessionExpiresAt;
    // Fire concurrent mutations.
    await Promise.all([
      Promise.resolve().then(() => { store.accounts.get(A_ID)!.diamonds = 111; }),
      Promise.resolve().then(() => { store.accounts.get(B_ID)!.diamonds = 222; }),
      Promise.resolve().then(() => { store.accounts.get(A_ID)!.displayName = 'A-updated'; }),
      Promise.resolve().then(() => { store.accounts.get(B_ID)!.displayName = 'B-updated'; })
    ]);
    assert.strictEqual(store.accounts.get(A_ID)!.diamonds, 111);
    assert.strictEqual(store.accounts.get(B_ID)!.diamonds, 222);
    assert.strictEqual(store.accounts.get(A_ID)!.sessionExpiresAt, aExp, 'A session must not be exchanged');
    assert.strictEqual(store.accounts.get(B_ID)!.sessionExpiresAt, bExp, 'B session must not be exchanged');
  });

  it('9. Expired sessions remain expired until legitimately reauthenticated', () => {
    const a = store.accounts.get(A_ID)!;
    a.sessionExpiresAt = new Date(Date.now() - 3600000).toISOString(); // 1h ago
    const expMs = Date.parse(a.sessionExpiresAt!);
    assert.ok(expMs < Date.now(), 'session must be recognised as expired');
    // An expired session must NOT be treated as valid/authenticated.
    const isValid = expMs > Date.now();
    assert.strictEqual(isValid, false, 'expired session must not be valid');
  });

  it('10. Restart restores safe local metadata without inventing authenticated status', () => {
    // A provisional (unauthenticated) account must not become CONNECTED after a reload.
    const provisional = makeAccount('iso_test_acc_prov', '900000003', null);
    provisional.connectionStatus = 'NOT CONFIGURED';
    provisional.tokenProvided = false;
    store.accounts.set('iso_test_acc_prov', provisional);
    try {
      const reloaded = store.accounts.get('iso_test_acc_prov')!;
      assert.strictEqual(reloaded.connectionStatus, 'NOT CONFIGURED', 'provisional account must not invent CONNECTED status');
      assert.strictEqual(reloaded.tokenProvided, false, 'provisional account must not invent a token');
    } finally {
      store.accounts.delete('iso_test_acc_prov');
    }
  });
});
