/**
 * Release 8.1 QA (owner rule "preserve all 1,113 accounts"): the in-memory account deleters become label-only.
 *
 * Three automatic paths used to delete accounts from DataStore.accounts (and, through the next persistStateToDisk(),
 * from store_state.json):
 *   1. purgeAllLegacyFakeData() step 5 (production only; runs at every restore and in the constructor),
 *   2. syncAccountsWithJava() for Java contexts it considered synthetic or without a uid and a session,
 *   3. GET /api/accounts for google_ / local_acc_ / social_ ids that Java did not return (a partial Java load).
 * None of them deletes any more. Each sets its own label field, and clears it when the record no longer matches, so
 * the labels never mask each other. Only records that by construction were never real accounts are also hidden:
 *   - SYNTHETIC_SCALE_TEST_FIXTURE: source SYNTHETIC_SCALE_TEST / id synth_acc_* (seedSyntheticAccounts; that route is
 *     refused in production),
 *   - ISOLATED_TEST_FIXTURE: verificationEndpoint 'isolated_test_fixture' (the MOCK_AUTH_WORKER test path),
 *   - SYNTHETIC_BIGO_ID_FIXTURE: bigoId 'bigo_<digits>' (the same mock path; a real BIGO ID is numeric).
 * A hidden record stays in the store and in the snapshot, but it is not listed by GET /api/accounts, not refreshed by
 * the background balance pass and not mirrored into MariaDB. Everything else (no genuine uid, google_ without a valid
 * session, the hard-coded legacy tester ids) may be a real account, so it is only labelled and stays visible.
 */

export const HIDDEN_FIXTURE_LABELS: ReadonlySet<string> = new Set([
  'SYNTHETIC_SCALE_TEST_FIXTURE',
  'ISOLATED_TEST_FIXTURE',
  'SYNTHETIC_BIGO_ID_FIXTURE',
]);

/** Labels set by purgeAllLegacyFakeData() (field `legacyPurgeLabel`). */
export const LEGACY_PURGE_LABEL_FIELD = 'legacyPurgeLabel';
/** Labels set by syncAccountsWithJava() (field `javaSyncLabel`). */
export const JAVA_SYNC_LABEL_FIELD = 'javaSyncLabel';
/** Label set by GET /api/accounts for an account Java did not return (field `javaPruneLabel`). */
export const JAVA_PRUNE_LABEL_FIELD = 'javaPruneLabel';
export const NOT_RETURNED_BY_JAVA_KEPT = 'NOT_RETURNED_BY_JAVA_KEPT';

function genuineUidAndSession(acc: any): { hasGenuineUid: boolean; hasSession: boolean } {
  const uidStr = String(acc?.uid || acc?.serverVerifiedBigoId || acc?.bigoId || '');
  const hasGenuineUid = Boolean(uidStr && uidStr !== 'null' && uidStr !== '0' && !uidStr.startsWith('358457'));
  const hasSession = Boolean(acc?.linkdAuthenticated || acc?.lbsAuthenticated || acc?.userCenterAuthenticated || acc?.isSessionValid);
  return { hasGenuineUid, hasSession };
}

/** The purgeAllLegacyFakeData() step-5 predicate, split into labels. null = no match. */
export function classifyLegacyAccountRecord(id: string, acc: any): string | null {
  if (!acc || typeof acc !== 'object') return null;
  const bigoId = typeof acc.bigoId === 'string' ? acc.bigoId : (acc.bigoId == null ? '' : String(acc.bigoId));
  if (acc.source === 'SYNTHETIC_SCALE_TEST' || String(id).startsWith('synth_acc_')) return 'SYNTHETIC_SCALE_TEST_FIXTURE';
  if (acc.verificationEndpoint === 'isolated_test_fixture') return 'ISOLATED_TEST_FIXTURE';
  if (bigoId.startsWith('bigo_')) return 'SYNTHETIC_BIGO_ID_FIXTURE';
  if (bigoId === '127258283' || bigoId === '737688235' || id === 'local_acc_google_tester1656192466_8283' || id === 'acc_737688235') {
    return 'LEGACY_TESTER_ID_KEPT';
  }
  if (String(id).startsWith('google_') && (String(acc.userSuppliedPhone || '').includes('961 700') || bigoId === '519501595')) {
    return 'LEGACY_TESTER_ID_KEPT';
  }
  const { hasGenuineUid, hasSession } = genuineUidAndSession(acc);
  if (!hasGenuineUid && !hasSession) return 'NO_GENUINE_UID_NO_SESSION_KEPT';
  if (String(id).startsWith('google_') && !acc.isSessionValid) return 'GOOGLE_SESSION_NOT_VALID_KEPT';
  return null;
}

/** The syncAccountsWithJava() removal predicate (applied to the Java context), as a label. null = no match. */
export function classifyJavaContextForRemoval(jAcc: any): string | null {
  if (!jAcc || typeof jAcc !== 'object') return null;
  if (jAcc.source === 'SYNTHETIC_SCALE_TEST') return 'SYNTHETIC_SCALE_TEST_FIXTURE';
  const { hasGenuineUid, hasSession } = genuineUidAndSession(jAcc);
  if (!hasGenuineUid && !hasSession) return 'JAVA_NO_GENUINE_UID_NO_SESSION_KEPT';
  return null;
}

/** Sets (or, with label = null, clears) one label field. Never deletes the record. */
export function setRetentionLabel(acc: any, field: string, label: string | null): void {
  if (!acc || typeof acc !== 'object') return;
  if (label) acc[field] = label;
  else delete acc[field];
}

/** true for a record that was never a real account (see HIDDEN_FIXTURE_LABELS). */
export function isHiddenFixture(acc: any): boolean {
  if (!acc || typeof acc !== 'object') return false;
  return HIDDEN_FIXTURE_LABELS.has(String(acc[LEGACY_PURGE_LABEL_FIELD] || '')) ||
    HIDDEN_FIXTURE_LABELS.has(String(acc[JAVA_SYNC_LABEL_FIELD] || ''));
}
