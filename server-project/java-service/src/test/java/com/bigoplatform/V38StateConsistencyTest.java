package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.DirectoryLifecycleState;
import com.bigoplatform.lottery.LotteryService;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V38 — Authentication State Consistency & Account Synchronization Regression Suite.
 *
 * Verifies:
 * 1. Previous login success followed by rejection (preserves historical identity, resets current auth to rejected, zero contradictory booleans).
 * 2. Valid existing session alongside failed reauthentication.
 * 3. Stale legacy account records (PHONE_BROWSER_LOGIN, TOKEN_MANUAL) never promoted to mobile auth.
 * 4. Java/Node.js synchronization preserves authoritative fields without phantom states.
 * 5. Contradictory state prevention in AccountContext.toMap().
 * 6. Multi-account isolation under conflicting state updates.
 * 7. Concurrent account updates and version ordering.
 * 8. Session expiration lifecycle.
 * 9. Directory authorization integrity when unauthenticated.
 * 10. Secret redaction in diagnostics and account contexts.
 */
public class V38StateConsistencyTest {

    private AccountCoordinator createTestCoordinator(int maxConcurrent) {
        try {
            File temp = File.createTempFile("v38_coord_", ".txt");
            temp.deleteOnExit();
            return new AccountCoordinator(maxConcurrent, temp);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    @Test
    public void testPreviousLoginSuccessFollowedByRejection() {
        // Step 1: Initial successful mobile LBS authentication
        AccountContext successCtx = new AccountContext(
            "local_acc_961_7279",
            "+961 555****234",
            "",
            "519501595",
            "BigoUser_519501595",
            null,
            true, // isAuthorized
            true, // isSessionValid
            System.currentTimeMillis() + 86400000L,
            0,
            0,
            "LBS_AUTHENTICATED",
            false,
            true,
            true,  // lbsAuthenticated
            false, // linkdAuthenticated
            false,
            false,
            AuthenticationState.LBS_AUTHENTICATED,
            "LBS credentials accepted upstream (UID: 519501595)",
            System.currentTimeMillis(),
            200,
            1L
        );

        assertTrue(successCtx.isSessionValid());
        assertTrue(successCtx.isLbsAuthenticated());
        assertEquals("519501595", successCtx.getServerVerifiedBigoId());
        assertEquals("BigoUser_519501595", successCtx.getServerVerifiedNickname());
        assertTrue(successCtx.isIdentityVerified());
        assertEquals(AuthenticationState.LBS_AUTHENTICATED, successCtx.getAuthState());
        assertEquals("LBS_AUTHENTICATED", successCtx.getMobileConnectionStatus());
        assertEquals("NOT_CONNECTED", successCtx.getLinkdGatewayStatus());

        // Step 2: Subsequent login attempt rejected with 401
        AccountCoordinator coordinator = createTestCoordinator(5);
        coordinator.registerAccount(successCtx);

        // Reconcile with 401 rejection
        AccountContext rejectedAttempt = new AccountContext(
            "local_acc_961_7279",
            "+961 555****234",
            "",
            null, // incoming attempt does not re-supply server verification
            null,
            null,
            false, // isAuthorized
            false, // isSessionValid
            0L,
            0,
            0,
            "SERVER_REJECTED",
            false,
            true,
            false, // lbsAuthenticated
            false, // linkdAuthenticated
            false,
            false,
            AuthenticationState.SERVER_REJECTED,
            "Upstream server rejected mobile login with error code 401",
            System.currentTimeMillis(),
            401,
            2L
        );

        coordinator.registerAccount(rejectedAttempt);
        AccountContext reconciled = coordinator.getAccount("local_acc_961_7279");
        assertNotNull(reconciled);

        // Verify that historical identity is PRESERVED
        assertEquals("519501595", reconciled.getServerVerifiedBigoId(), "Historical verified BIGO ID must be preserved");
        assertEquals("BigoUser_519501595", reconciled.getServerVerifiedNickname(), "Historical verified nickname must be preserved");
        assertTrue(reconciled.isIdentityVerified(), "isIdentityVerified must remain true historically");
        assertTrue(reconciled.hasHistoricalAuthSuccess());

        // Verify that CURRENT auth state strictly reflects the rejection (ZERO contradiction)
        assertFalse(reconciled.isSessionValid(), "Session must NOT be valid after server rejection");
        assertFalse(reconciled.isAuthorized(), "Account must NOT be authorized after server rejection");
        assertFalse(reconciled.isLbsAuthenticated(), "lbsAuthenticated must be false");
        assertFalse(reconciled.isLinkdAuthenticated(), "linkdAuthenticated must be false");
        assertFalse(reconciled.isMobileSessionAuthenticated(), "mobileSessionAuthenticated must be false");
        assertEquals(AuthenticationState.SERVER_REJECTED, reconciled.getAuthState(), "authState must be SERVER_REJECTED");
        assertEquals("SERVER_REJECTED", reconciled.getMobileConnectionStatus(), "mobileConnectionStatus must be SERVER_REJECTED, NOT MOBILE_AUTHENTICATED");
        assertEquals("NOT_ESTABLISHED", reconciled.getLinkdGatewayStatus(), "linkdGatewayStatus must be NOT_ESTABLISHED");
        assertEquals(0, reconciled.getAssignedGatewayCount(), "assignedGatewayCount must be 0");
        assertEquals("NOT_AUTHORIZED", reconciled.getDrawParticipationStatus(), "drawParticipationStatus must be NOT_AUTHORIZED");
        assertEquals("DIRECTORY_AUTHORIZATION_REQUIRED", reconciled.getDirectoryLifecycleStatus());

        // Audit & attempt fields
        assertEquals(AuthenticationState.SERVER_REJECTED, reconciled.getLatestAttemptState());
        assertEquals(Integer.valueOf(401), reconciled.getLatestAttemptResCode());
        assertEquals("Upstream server rejected mobile login with error code 401", reconciled.getLatestAttemptReason());

        // Verify toMap() contains zero contradictory values
        Map<String, Object> map = reconciled.toMap();
        assertEquals("SERVER_REJECTED", map.get("authState"));
        assertEquals("SERVER_REJECTED", map.get("mobileConnectionStatus"));
        assertEquals(false, map.get("lbsAuthenticated"));
        assertEquals(false, map.get("linkdAuthenticated"));
        assertEquals(false, map.get("isSessionValid"));
        assertEquals("NOT_ESTABLISHED", map.get("linkdGatewayStatus"));
        assertEquals("519501595", map.get("serverVerifiedBigoId"));
    }

    @Test
    public void testValidExistingSessionAlongsideFailedReauthentication() {
        long validUntil = System.currentTimeMillis() + 43200000L; // 12 hours remaining
        AccountContext activeSessionCtx = new AccountContext(
            "local_acc_multi_1",
            "+1 202****999",
            "claimed_multi",
            "88776655",
            "ActiveUser",
            null,
            true, // isAuthorized
            true, // isSessionValid
            validUntil,
            100,
            50,
            "CONNECTED",
            false,
            true,
            true,  // lbsAuthenticated
            true,  // linkdAuthenticated
            true,  // lotteryDirectoryAuthorized
            false,
            AuthenticationState.LINKD_AUTHENTICATED,
            null,
            0L,
            null,
            1L
        );

        // Account context explicitly modeling a separate rejected attempt alongside valid session
        AccountContext dualContext = new AccountContext(
            activeSessionCtx.getLocalAccountId(),
            activeSessionCtx.getUserSuppliedPhone(),
            activeSessionCtx.getClaimedBigoId(),
            activeSessionCtx.getServerVerifiedBigoId(),
            activeSessionCtx.getServerVerifiedNickname(),
            activeSessionCtx.getServerVerifiedAvatar(),
            true, // isAuthorized preserved
            true, // isSessionValid preserved
            validUntil,
            activeSessionCtx.getDiamonds(),
            activeSessionCtx.getBeans(),
            "CONNECTED",
            false,
            true,
            true, // lbs
            true, // linkd
            true, // dir
            false,
            AuthenticationState.SERVER_REJECTED, // latest attempt failed
            "Periodic credential validation rejected by upstream gateway",
            System.currentTimeMillis(),
            401,
            2L
        );

        assertTrue(dualContext.isSessionValid(), "Existing valid session remains valid");
        assertEquals(AuthenticationState.SERVER_REJECTED, dualContext.getLatestAttemptState(), "Latest attempt recorded as SERVER_REJECTED");
        assertEquals(Integer.valueOf(401), dualContext.getLatestAttemptResCode());
        assertEquals("MOBILE_AUTHENTICATED", dualContext.getMobileConnectionStatus());
        assertEquals("AUTHENTICATED", dualContext.getLinkdGatewayStatus());
    }

    @Test
    public void testStaleLegacyAccountRecordsReconciliation() {
        // A legacy record originating from PHONE_BROWSER_LOGIN without mobile Linkd tokens
        AccountContext legacyWeb = new AccountContext(
            "acc_browser_legacy",
            "+1 555****001",
            "browser_claim",
            "12345678",
            "BrowserUser",
            null,
            true,  // isAuthorized
            true,  // isSessionValid
            System.currentTimeMillis() + 86400000L,
            20,
            10,
            "CONNECTED",
            true,  // userCenterAuthenticated
            true,  // javaContextRegistered
            false, // mobileSessionAuthenticated
            false, // lotteryDirectoryAuthorized
            false, // participationAuthorized
            AuthenticationState.AUTHENTICATED_WEB_ONLY
        );

        assertTrue(legacyWeb.isUserCenterAuthenticated());
        assertFalse(legacyWeb.isLbsAuthenticated(), "Browser login must NEVER be promoted to LBS authenticated");
        assertFalse(legacyWeb.isLinkdAuthenticated(), "Browser login must NEVER be promoted to Linkd authenticated");
        assertEquals("UNATTESTED_TEE_REQUIRED", legacyWeb.getMobileConnectionStatus(), "Mobile connection status must be UNATTESTED_TEE_REQUIRED");
        assertEquals("NOT_ESTABLISHED", legacyWeb.getLinkdGatewayStatus());
        assertEquals(0, legacyWeb.getAssignedGatewayCount());
        assertEquals(AuthenticationState.AUTHENTICATED_WEB_ONLY, legacyWeb.getAuthState());
    }

    @Test
    public void testJavaNodeSynchronizationPreservesAuthoritativeFields() {
        AccountCoordinator coordinator = createTestCoordinator(5);

        // Account with authentic LBS verification
        AccountContext mobileAuth = new AccountContext(
            "acc_sync_test",
            "+961 555****234",
            "",
            "519501595",
            "BigoUser_519501595",
            null,
            true,
            true,
            System.currentTimeMillis() + 86400000L,
            0,
            0,
            "LBS_AUTHENTICATED",
            false,
            true,
            true,  // lbsAuthenticated
            false, // linkdAuthenticated
            false,
            false,
            AuthenticationState.LBS_AUTHENTICATED
        );
        coordinator.registerAccount(mobileAuth);

        // Node.js syncs partial metadata update (e.g. balance check: diamonds=5, beans=10)
        AccountContext webUpdate = new AccountContext(
            "acc_sync_test",
            "+961 555****234",
            "",
            null, // Node did not pass serverVerifiedBigoId
            null,
            null,
            false,
            false,
            0L,
            5,  // diamonds updated
            10, // beans updated
            "CONNECTED",
            true, // userCenter balance sync
            true,
            false,
            false,
            false,
            (AuthenticationState) null
        );

        coordinator.syncAccounts(List.of(webUpdate));
        AccountContext reconciled = coordinator.getAccount("acc_sync_test");
        assertNotNull(reconciled);

        // Authoritative mobile auth and verified identity must NOT have been wiped by Node's partial sync
        assertEquals("519501595", reconciled.getServerVerifiedBigoId());
        assertEquals("BigoUser_519501595", reconciled.getServerVerifiedNickname());
        assertTrue(reconciled.isIdentityVerified());
        assertTrue(reconciled.isSessionValid());
        assertTrue(reconciled.isLbsAuthenticated());
        assertEquals(5, reconciled.getDiamonds());
        assertEquals(10, reconciled.getBeans());
    }

    @Test
    public void testContradictoryStatePreventionInAccountContextMap() {
        // Test all failure states and verify AccountContext.toMap() consistency
        List<AuthenticationState> failureStates = List.of(
            AuthenticationState.SERVER_REJECTED,
            AuthenticationState.SESSION_EXPIRED,
            AuthenticationState.AUTHENTICATION_FAILED,
            AuthenticationState.CONNECTION_FAILED,
            AuthenticationState.RESPONSE_TIMEOUT,
            AuthenticationState.AUTHORIZATION_UNAVAILABLE
        );

        for (AuthenticationState fail : failureStates) {
            AccountContext ctx = new AccountContext(
                "acc_fail_" + fail.name(),
                "+1 000****000",
                "test",
                null,
                null,
                null,
                false,
                false,
                0L,
                0,
                0,
                fail.name(),
                false,
                true,
                false,
                false,
                false,
                fail
            );

            Map<String, Object> map = ctx.toMap();
            assertFalse((Boolean) map.get("isSessionValid"), "isSessionValid must be false for " + fail);
            assertFalse((Boolean) map.get("isAuthorized"), "isAuthorized must be false for " + fail);
            assertFalse((Boolean) map.get("lbsAuthenticated"), "lbsAuthenticated must be false for " + fail);
            assertFalse((Boolean) map.get("linkdAuthenticated"), "linkdAuthenticated must be false for " + fail);
            assertFalse((Boolean) map.get("mobileSessionAuthenticated"), "mobileSessionAuthenticated must be false for " + fail);
            assertFalse("MOBILE_AUTHENTICATED".equals(map.get("mobileConnectionStatus")), "Can never be MOBILE_AUTHENTICATED for " + fail);
            assertEquals("NOT_ESTABLISHED", map.get("linkdGatewayStatus"), "linkdGatewayStatus must be NOT_ESTABLISHED for " + fail);
            assertEquals(0, map.get("assignedGatewayCount"), "assignedGatewayCount must be 0 for " + fail);
            assertEquals("NOT_AUTHORIZED", map.get("drawParticipationStatus"));
            assertEquals("DIRECTORY_AUTHORIZATION_REQUIRED", map.get("directoryLifecycleStatus"));
        }
    }

    @Test
    public void testMultiAccountIsolationUnderConflictingStateUpdates() {
        AccountCoordinator coordinator = createTestCoordinator(5);

        // Account A: Authenticated
        AccountContext accA = new AccountContext(
            "acc_iso_A",
            "+1 111****111",
            "claimed_A",
            "111111",
            "UserA",
            null,
            true, true, System.currentTimeMillis() + 86400000L,
            100, 20, "LBS_AUTHENTICATED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED
        );

        // Account B: Rejected with 401
        AccountContext accB = new AccountContext(
            "acc_iso_B",
            "+1 222****222",
            "claimed_B",
            null,
            null,
            null,
            false, false, 0L,
            0, 0, "SERVER_REJECTED",
            false, true, false, false, false, false,
            AuthenticationState.SERVER_REJECTED
        );

        coordinator.registerAccount(accA);
        coordinator.registerAccount(accB);

        AccountContext resA = coordinator.getAccount("acc_iso_A");
        AccountContext resB = coordinator.getAccount("acc_iso_B");

        assertNotNull(resA);
        assertNotNull(resB);

        assertTrue(resA.isSessionValid(), "Account A must remain valid");
        assertTrue(resA.isLbsAuthenticated(), "Account A must remain LBS authenticated");
        assertEquals("111111", resA.getServerVerifiedBigoId());

        assertFalse(resB.isSessionValid(), "Account B must remain invalid");
        assertFalse(resB.isLbsAuthenticated(), "Account B must not be LBS authenticated");
        assertEquals(AuthenticationState.SERVER_REJECTED, resB.getAuthState());
    }

    @Test
    public void testConcurrentAccountUpdatesAndVersionOrdering() throws Exception {
        AccountCoordinator coordinator = createTestCoordinator(10);
        AccountContext initial = new AccountContext(
            "acc_concurrent",
            "+1 333****333",
            "claim_c",
            "333333",
            "UserC",
            null,
            true, true, System.currentTimeMillis() + 86400000L,
            10, 10, "CONNECTED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED
        );
        coordinator.registerAccount(initial);

        int threads = 10;
        ExecutorService pool = Executors.newFixedThreadPool(threads);
        CountDownLatch latch = new CountDownLatch(threads);

        for (int i = 0; i < threads; i++) {
            final int index = i;
            pool.submit(() -> {
                try {
                    AccountContext current = coordinator.getAccount("acc_concurrent");
                    AccountContext updated = new AccountContext(
                        current.getLocalAccountId(),
                        current.getUserSuppliedPhone(),
                        current.getClaimedBigoId(),
                        current.getServerVerifiedBigoId(),
                        current.getServerVerifiedNickname(),
                        current.getServerVerifiedAvatar(),
                        current.isAuthorized(),
                        current.isSessionValid(),
                        current.getSessionExpiresAt(),
                        current.getDiamonds() + index,
                        current.getBeans(),
                        current.getConnectionStatus(),
                        current.isUserCenterAuthenticated(),
                        true,
                        current.isLbsAuthenticated(),
                        current.isLinkdAuthenticated(),
                        current.isLotteryDirectoryAuthorized(),
                        current.isParticipationAuthorized(),
                        current.getAuthState()
                    );
                    coordinator.registerAccount(updated);
                } finally {
                    latch.countDown();
                }
            });
        }

        assertTrue(latch.await(5, TimeUnit.SECONDS));
        pool.shutdown();

        AccountContext finalCtx = coordinator.getAccount("acc_concurrent");
        assertNotNull(finalCtx);
        assertTrue(finalCtx.getVersion() > 1L, "Version must monotonically increment with each update");
        assertEquals("333333", finalCtx.getServerVerifiedBigoId());
        assertTrue(finalCtx.isSessionValid());
    }

    @Test
    public void testSessionExpirationLifecycle() {
        long pastExpiry = System.currentTimeMillis() - 5000L; // Expired 5 seconds ago
        AccountContext expiredCtx = new AccountContext(
            "acc_expired_lifecycle",
            "+1 444****444",
            "claim_exp",
            "444444",
            "ExpiredUser",
            null,
            true,
            true, // isSessionValid passed as true, but sessionExpiresAt is in the past
            pastExpiry,
            50,
            0,
            "SESSION_EXPIRED",
            false,
            true,
            true,
            false,
            false,
            AuthenticationState.SESSION_EXPIRED
        );

        assertFalse(expiredCtx.isSessionValid(), "isSessionValid must evaluate to false when expired");
        assertFalse(expiredCtx.isAuthorized(), "isAuthorized must be false when expired");
        assertFalse(expiredCtx.isLbsAuthenticated(), "lbsAuthenticated must be false when expired");
        assertFalse(expiredCtx.isLinkdAuthenticated(), "linkdAuthenticated must be false when expired");
        assertEquals(AuthenticationState.SESSION_EXPIRED, expiredCtx.getAuthState());
        assertEquals("SESSION_EXPIRED", expiredCtx.getMobileConnectionStatus());
        assertEquals("NOT_ESTABLISHED", expiredCtx.getLinkdGatewayStatus());
        assertEquals("444444", expiredCtx.getServerVerifiedBigoId(), "Historical identity must be preserved across expiration");
    }

    @Test
    public void testDirectoryAuthorizationIntegrity() {
        LotteryService lotteryService = new LotteryService();
        lotteryService.resetUpstreamDirectoryStatus();

        assertFalse(lotteryService.hasUpstreamResponseReceived());
        assertNull(lotteryService.getLastDirectoryResponse());
        assertNull(lotteryService.getUpstreamResCode());
        assertFalse(lotteryService.isSourceVerified());
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, lotteryService.getDirectoryState());
        assertEquals(0, lotteryService.getActiveLotteries().size());
    }

    @Test
    public void testSecretRedactionInAccountContext() {
        AccountContext ctx = new AccountContext(
            "acc_secret_test",
            "+961 55501234",
            "519501595",
            "519501595",
            "BigoUser_519501595",
            null,
            false,
            false,
            0L,
            0,
            0,
            "SERVER_REJECTED",
            false,
            true,
            false,
            false,
            false,
            false,
            AuthenticationState.SERVER_REJECTED,
            "Upstream server rejected mobile login with error code 401",
            System.currentTimeMillis(),
            401,
            1L
        );

        Map<String, Object> map = ctx.toMap();
        assertFalse(map.containsKey("password"), "Password must not be in account map");
        assertFalse(map.containsKey("sessionToken"), "Session token must not be in account map");
        assertFalse(map.containsKey("serverSalt"), "Server salt must not be in account map");
        assertFalse(map.containsKey("cookie"), "Cookie must not be in account map");
        assertFalse(map.containsKey("privateKey"), "Private key must not be in account map");

        Map<String, String> sources = ctx.getAuthEvidenceSources();
        for (String val : sources.values()) {
            assertFalse(val.contains("password"), "Evidence sources must not leak password");
            assertFalse(val.contains("salt"), "Evidence sources must not leak salt");
        }
    }
}
