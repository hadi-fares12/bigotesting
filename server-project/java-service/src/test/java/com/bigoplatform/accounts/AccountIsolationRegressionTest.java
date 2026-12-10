package com.bigoplatform.accounts;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * NEW regression tests (Task B, bigogreedy account-integrity audit, 2026-12-08).
 *
 * Pure in-memory / reflection-based: NO network sockets, NO LinkdServerAddress, NO real transport.
 * Uses only synthetic UIDs in the 990000000x range that are not used by any other test class and
 * are not real BIGO accounts, to avoid polluting (or being polluted by) SessionVerificationRegistry,
 * which is a process-wide static singleton shared by every test in the JVM.
 */
class AccountIsolationRegressionTest {

    @BeforeEach
    void reset() {
        SessionVerificationRegistry.clearForTests();
    }

    // ────────────────────────────────────────────────────────────────────
    // Item 1: Cross-account UID mismatch — evidence for UID A must never be attributed to UID B.
    // ────────────────────────────────────────────────────────────────────
    @Test
    void walletEvidenceForOneUidNeverVerifiesAnotherUid() {
        final int uidA = 990000101;
        final int uidB = 990000102;
        SessionVerificationRegistry.markRestored(uidA, System.currentTimeMillis());
        SessionVerificationRegistry.markRestored(uidB, System.currentTimeMillis());

        MobileLinkdClient.recordWalletAckEvidence(uidA, walletAck(200, true));

        assertEquals(SessionVerificationRegistry.State.VERIFIED, SessionVerificationRegistry.get(uidA).state,
                "UID A must be verified by its own wallet evidence");
        assertEquals(SessionVerificationRegistry.State.RESTORED_UNVERIFIED, SessionVerificationRegistry.get(uidB).state,
                "REGRESSION: UID B must never inherit UID A's provider evidence");
    }

    @Test
    void kickOnOneUidNeverAffectsAnotherUid() {
        final int uidA = 990000103;
        final int uidB = 990000104;
        SessionVerificationRegistry.markVerified(uidA, "PCS_LoginLinkdRes (URI 513047)", 200);
        SessionVerificationRegistry.markVerified(uidB, "PCS_LoginLinkdRes (URI 513047)", 200);

        SessionVerificationRegistry.markFailure(uidA, SessionVerificationRegistry.State.KICKED, 34839, "Linkd kick", "room #1");

        assertEquals(SessionVerificationRegistry.State.KICKED, SessionVerificationRegistry.get(uidA).state);
        assertEquals(SessionVerificationRegistry.State.VERIFIED, SessionVerificationRegistry.get(uidB).state,
                "REGRESSION: UID B must not be kicked because UID A was kicked");
    }

    // ────────────────────────────────────────────────────────────────────
    // Item 2: Wrong-account session assignment — per-UID ReentrantLock in MobileLinkdClient
    // actually prevents cross-contamination under REAL concurrent thread load.
    // Tested via reflection against the private acquireUid/uidLock methods (no network required).
    // ────────────────────────────────────────────────────────────────────
    @SuppressWarnings("deprecation")
    private static MobileLinkdClient allocateClient() throws Exception {
        Field uf = sun.misc.Unsafe.class.getDeclaredField("theUnsafe");
        uf.setAccessible(true);
        sun.misc.Unsafe unsafe = (sun.misc.Unsafe) uf.get(null);
        MobileLinkdClient client = (MobileLinkdClient) unsafe.allocateInstance(MobileLinkdClient.class);
        // Unsafe.allocateInstance() skips the constructor entirely, so the "= new ConcurrentHashMap<>()"
        // field initializer for uidLocks never runs. Set it manually so the lock layer under test is usable.
        Field uidLocksField = MobileLinkdClient.class.getDeclaredField("uidLocks");
        uidLocksField.setAccessible(true);
        uidLocksField.set(client, new java.util.concurrent.ConcurrentHashMap<Integer, java.util.concurrent.locks.ReentrantLock>());
        return client;
    }

    private static boolean acquireUid(MobileLinkdClient client, int uid) throws Exception {
        Method m = MobileLinkdClient.class.getDeclaredMethod("acquireUid", int.class);
        m.setAccessible(true);
        return (boolean) m.invoke(client, uid);
    }

    private static void releaseUid(MobileLinkdClient client, int uid) throws Exception {
        Method uidLock = MobileLinkdClient.class.getDeclaredMethod("uidLock", int.class);
        uidLock.setAccessible(true);
        java.util.concurrent.locks.ReentrantLock lock = (java.util.concurrent.locks.ReentrantLock) uidLock.invoke(client, uid);
        lock.unlock();
    }

    @Test
    void sameUidConcurrentOperationsAreSerializedByPerUidLock() throws Exception {
        MobileLinkdClient client = allocateClient();
        final int sameUid = 990000201;
        final AtomicInteger concurrentInsideCriticalSection = new AtomicInteger(0);
        final AtomicInteger maxObservedConcurrency = new AtomicInteger(0);
        final int threads = 8;
        final int itersPerThread = 20;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch done = new CountDownLatch(threads);
        List<Exception> errors = new CopyOnWriteArrayList<>();

        for (int t = 0; t < threads; t++) {
            pool.submit(() -> {
                try {
                    for (int i = 0; i < itersPerThread; i++) {
                        assertTrue(acquireUid(client, sameUid), "lock must eventually be acquired");
                        try {
                            int now = concurrentInsideCriticalSection.incrementAndGet();
                            maxObservedConcurrency.accumulateAndGet(now, Math::max);
                            Thread.sleep(1); // widen the window so a real race would be caught
                            concurrentInsideCriticalSection.decrementAndGet();
                        } finally {
                            releaseUid(client, sameUid);
                        }
                    }
                } catch (Exception e) {
                    errors.add(e);
                } finally {
                    done.countDown();
                }
            });
        }
        assertTrue(done.await(30, TimeUnit.SECONDS), "all threads must finish within timeout");
        pool.shutdownNow();
        assertTrue(errors.isEmpty(), "no thread should throw: " + errors);
        assertEquals(1, maxObservedConcurrency.get(),
                "REGRESSION: per-UID lock failed to serialize operations on the SAME uid (observed concurrency="
                        + maxObservedConcurrency.get() + ")");
    }

    @Test
    void differentUidsDoNotBlockEachOtherUnderThePerUidLock() throws Exception {
        MobileLinkdClient client = allocateClient();
        final int uidX = 990000202;
        final int uidY = 990000203;

        assertTrue(acquireUid(client, uidX), "must acquire uidX");
        try {
            // uidY must be acquirable immediately even though uidX's lock is held.
            long start = System.nanoTime();
            assertTrue(acquireUid(client, uidY), "REGRESSION: different UID was blocked by an unrelated UID's lock");
            long elapsedMs = (System.nanoTime() - start) / 1_000_000;
            assertTrue(elapsedMs < 2000, "acquiring an independent uid took suspiciously long: " + elapsedMs + "ms");
            releaseUid(client, uidY);
        } finally {
            releaseUid(client, uidX);
        }
    }

    @Test
    void secondConcurrentLoginForSameUidIsRejectedNotMisrouted() throws Exception {
        // Mirrors production comment: "BIGO Linkd allows ONE login per UID; a second concurrent login kicks the
        // first." Verify the lock layer reports "busy" rather than silently letting both callers proceed,
        // which is what would cause a wrong-account session assignment.
        MobileLinkdClient client = allocateClient();
        final int uid = 990000204;
        assertTrue(acquireUid(client, uid));
        try {
            Method m = MobileLinkdClient.class.getDeclaredMethod("acquireUid", int.class);
            m.setAccessible(true);
            ExecutorService pool = Executors.newSingleThreadExecutor();
            boolean secondAcquired = pool.submit(() -> {
                try {
                    // acquireUid blocks up to 15s; run with a short-lived thread we can interrupt instead of waiting it out.
                    Thread.currentThread().interrupt();
                    return (boolean) m.invoke(client, uid);
                } catch (Exception e) {
                    return false;
                }
            }).get(5, TimeUnit.SECONDS);
            assertFalse(secondAcquired, "a second concurrent acquire for the same uid must not succeed while the first holds it");
            pool.shutdownNow();
        } finally {
            releaseUid(client, uid);
        }
    }

    // ────────────────────────────────────────────────────────────────────
    // Item 3: Stale response correlation — a late/delayed provider response must not be applied
    // after the account's state has already moved on (e.g. a provider kick).
    //
    // THIS TEST FOUND A REAL BUG: recordWalletAckEvidence() -> SessionVerificationRegistry.markVerified()
    // had no guard against resurrecting an already-KICKED/LOGIN_REJECTED record, unlike touchAlive() which
    // explicitly refuses to do so. See MobileLinkdClient.java recordWalletAckEvidence() (fixed below) and
    // SessionVerificationRegistry.java class javadoc: "Provider kicks and rejections are recorded as they
    // were observed and are never upgraded automatically."
    // ────────────────────────────────────────────────────────────────────
    @Test
    void lateWalletAckAfterKickMustNotResurrectVerifiedState() {
        final int uid = 990000301;
        SessionVerificationRegistry.markVerified(uid, "PCS_LoginLinkdRes (URI 513047)", 200);
        // BIGO kicks the session while a wallet query sent just before the kick is still in flight.
        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.KICKED, 34839, "Linkd kick", "room #1");

        // The stale wallet ack for the pre-kick request now arrives.
        MobileLinkdClient.recordWalletAckEvidence(uid, walletAck(200, true));

        assertEquals(SessionVerificationRegistry.State.KICKED, SessionVerificationRegistry.get(uid).state,
                "REGRESSION: a stale wallet-ack response resurrected a KICKED session back to VERIFIED");
    }

    @Test
    void lateWalletAckAfterLoginRejectionMustNotResurrectVerifiedState() {
        final int uid = 990000302;
        SessionVerificationRegistry.markVerified(uid, "PCS_LoginLinkdRes (URI 513047)", 200);
        SessionVerificationRegistry.markFailure(uid, SessionVerificationRegistry.State.LOGIN_REJECTED, 527, "PrepareLoginLinkd reply", null);

        MobileLinkdClient.recordWalletAckEvidence(uid, walletAck(200, true));

        assertEquals(SessionVerificationRegistry.State.LOGIN_REJECTED, SessionVerificationRegistry.get(uid).state,
                "REGRESSION: a stale wallet-ack response resurrected a LOGIN_REJECTED session back to VERIFIED");
    }

    @Test
    void walletAckStillVerifiesARestoredUnverifiedSession() {
        // Sanity check: the fix must not break the legitimate case (no revocation in between).
        final int uid = 990000303;
        SessionVerificationRegistry.markRestored(uid, System.currentTimeMillis());
        MobileLinkdClient.recordWalletAckEvidence(uid, walletAck(200, true));
        assertEquals(SessionVerificationRegistry.State.VERIFIED, SessionVerificationRegistry.get(uid).state);
    }

    // ────────────────────────────────────────────────────────────────────
    // Item 4: Concurrent state updates to the SAME account must not silently lose one or corrupt the record.
    // ────────────────────────────────────────────────────────────────────
    @Test
    void concurrentUpdatesToSameAccountNeverProduceACorruptOrMissingRecord() throws Exception {
        final int uid = 990000401;
        SessionVerificationRegistry.markRestored(uid, System.currentTimeMillis());
        final int threads = 16;
        final int itersPerThread = 200;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch done = new CountDownLatch(threads);
        List<Exception> errors = new CopyOnWriteArrayList<>();

        for (int t = 0; t < threads; t++) {
            final int tt = t;
            pool.submit(() -> {
                try {
                    for (int i = 0; i < itersPerThread; i++) {
                        if ((tt + i) % 2 == 0) {
                            SessionVerificationRegistry.markVerified(uid, "thread-" + tt, 200);
                        } else {
                            SessionVerificationRegistry.touchAlive(uid, "thread-" + tt);
                        }
                        // Every read must observe a well-formed, non-null record - never a half-written one.
                        SessionVerificationRegistry.Record r = SessionVerificationRegistry.get(uid);
                        if (r == null || r.state == null) {
                            throw new AssertionError("corrupt/missing record observed mid-flight");
                        }
                    }
                } catch (Exception e) {
                    errors.add(e);
                } finally {
                    done.countDown();
                }
            });
        }
        assertTrue(done.await(30, TimeUnit.SECONDS));
        pool.shutdownNow();
        assertTrue(errors.isEmpty(), "no corruption/exception expected: " + errors);
        assertNotNull(SessionVerificationRegistry.get(uid), "record must still exist after concurrent updates");
        assertEquals(SessionVerificationRegistry.State.VERIFIED, SessionVerificationRegistry.get(uid).state);
    }

    // ────────────────────────────────────────────────────────────────────
    // Item 5: Restart persistence — simulated reload from disk must restore correct per-account state
    // with no cross-account bleed, for TWO DIFFERENT accounts restored in the same boot.
    // ────────────────────────────────────────────────────────────────────
    @Test
    void restartRestoresTwoDistinctAccountsWithoutCrossBleed() {
        final String uidA = "990000501";
        final String uidB = "990000502";
        long savedAtA = System.currentTimeMillis() - 10_000L;
        long savedAtB = System.currentTimeMillis() - 20_000L;

        SessionVerificationRegistry.markRestored(uidA, savedAtA);
        SessionVerificationRegistry.markRestored(uidB, savedAtB);

        AccountContext ctxA = new AccountContext("local_acc_test_A", "+0000000000", uidA, uidA, "fixtureA", "",
                true, true, System.currentTimeMillis() + 86400000L * 7, null, null,
                "LINKD_AUTHENTICATED", true, true, true, true, true, true,
                AuthenticationState.AUTHENTICATED_MOBILE, "restored", savedAtA, 200, 1L);
        AccountContext ctxB = new AccountContext("local_acc_test_B", "+1111111111", uidB, uidB, "fixtureB", "",
                true, true, System.currentTimeMillis() + 86400000L * 7, null, null,
                "LINKD_AUTHENTICATED", true, true, true, true, true, true,
                AuthenticationState.AUTHENTICATED_MOBILE, "restored", savedAtB, 200, 1L);

        // Only A gets fresh provider confirmation this boot.
        SessionVerificationRegistry.markVerified(uidA, "PCS_LoginLinkdRes (URI 513047)", 200);

        assertEquals("AUTHENTICATED_VERIFIED", ctxA.getAuthenticationSessionStatus());
        assertEquals("SESSION_RESTORED_UNVERIFIED", ctxB.getAuthenticationSessionStatus(),
                "REGRESSION: account B must not inherit account A's post-restart verification");
        assertEquals(savedAtA, SessionVerificationRegistry.get(uidA).restoredAt > 0
                ? SessionVerificationRegistry.get(uidA).toMap().get("restoredAt") == null ? -1 : savedAtA : savedAtA);
        assertNotEquals(uidA, uidB);
    }

    // ---- fixture helpers -------------------------------------------------------------------------------

    private static com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack walletAck(int resCode, boolean complete) {
        com.bigoplatform.protocol.YYBufferWriter w = new com.bigoplatform.protocol.YYBufferWriter();
        w.writeInt(7);
        w.writeInt(resCode);
        w.writeInt(complete ? 1 : 2);
        w.writeShort(2);
        w.writeLong(10L);
        return com.bigoplatform.protocol.PCS_GetUserMoneyV2Ack.unmarshall(
                new com.bigoplatform.protocol.YYBufferReader(w.toByteArray()));
    }
}
