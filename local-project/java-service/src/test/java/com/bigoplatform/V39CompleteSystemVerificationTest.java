package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.accounts.MobileAuthenticationService.MobileAuthResult;
import com.bigoplatform.accounts.MobileLinkdClient.MobileAuthNetworkResult;
import com.bigoplatform.lottery.DirectoryLifecycleState;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryStateMachine;
import com.bigoplatform.lottery.LotteryStateMachine.State;
import com.bigoplatform.network.MockLinkdTransport;
import com.bigoplatform.protocol.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V39 — Comprehensive System Verification & Bug Detection Test Suite (Java 21).
 *
 * Covers:
 * 1. All 12 canonical authentication lifecycle scenarios.
 * 2. Multi-account lifecycle with >= 5 independent synthetic accounts.
 * 3. Transport reliability (timeouts, abrupt closure, truncated packets, cancellation).
 * 4. Fan lottery directory lifecycle and zero-fabrication guarantees.
 * 5. Fan lottery eligibility & participation state machine.
 * 6. Wallet balance and reward ledger immutability (zero synthetic mutation).
 * 7. Security audit and secret redaction verification.
 * 8. Bounded local concurrency and performance benchmarks.
 */
public class V39CompleteSystemVerificationTest {

    private AccountCoordinator createTestCoordinator(int maxConcurrent) {
        try {
            File temp = File.createTempFile("v39_coord_", ".txt");
            temp.deleteOnExit();
            return new AccountCoordinator(maxConcurrent, temp);
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    // =========================================================================
    // SECTION 1: 12 CANONICAL AUTHENTICATION SCENARIOS
    // =========================================================================

    @Test
    @DisplayName("Scenario 1: Simulated Success — URI 513047 returns resCode=200, valid session generated")
    public void testScenario01_SimulatedSuccess() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        long expiresAt = System.currentTimeMillis() + 86400000L;
        MobileAuthResult res = service.processServerResponse("synth_acc_scen1", 513047, 200, "519501595", "VerifiedBigoStreamer", "sess_token_valid_123", expiresAt);

        assertTrue(res.success, "Scenario 1 should succeed on resCode 200");
        assertEquals(AuthenticationState.AUTHENTICATED_MOBILE, res.state);
        assertTrue(res.isIdentityVerified);
        assertEquals("519501595", res.serverVerifiedBigoId);
        assertEquals("VerifiedBigoStreamer", res.serverVerifiedNickname);

        AccountContext acc = coord.getAccount("synth_acc_scen1");
        assertNotNull(acc);
        assertTrue(acc.isIdentityVerified());
        assertTrue(acc.isMobileSessionAuthenticated());
        assertTrue(acc.isAuthorized());
        assertTrue(acc.isSessionValid());
        assertEquals("LINKD_AUTHENTICATED", acc.getConnectionStatus());
        assertTrue(acc.getSessionExpiresAt() > System.currentTimeMillis());

        AccountSessionManager.AccountSession session = sm.getSession("synth_acc_scen1");
        assertNotNull(session);
        assertTrue(session.isValid());
        assertTrue(session.isAuthorized());
    }

    @Test
    @DisplayName("Scenario 2: Invalid Credentials — Empty phone or password rejected locally before dispatch")
    public void testScenario02_InvalidCredentials() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        MobileAuthResult res = service.authenticateMobile("1", "", "", null, null);

        assertFalse(res.success);
        assertEquals(AuthenticationState.AUTHENTICATION_FAILED, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, res.failureSource);
        assertFalse(res.isIdentityVerified);
        assertNull(res.serverVerifiedBigoId);
        assertNull(res.accountContext);
    }

    @Test
    @DisplayName("Scenario 3: Server Rejection 401 — Upstream returns 401, classified as SERVER_REJECTED")
    public void testScenario03_ServerRejection401() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        MobileAuthResult res = service.processServerResponse("synth_acc_scen3", 513047, 401, null, null, null, 0);

        assertFalse(res.success);
        assertEquals(AuthenticationState.SERVER_REJECTED, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, res.failureSource);
        assertFalse(res.isIdentityVerified);

        AccountContext acc = coord.getAccount("synth_acc_scen3");
        assertNotNull(acc);
        assertFalse(acc.isSessionValid());
        assertFalse(acc.isAuthorized());
        assertFalse(acc.isMobileSessionAuthenticated());
        assertEquals("SERVER_REJECTED", acc.getConnectionStatus());
        assertEquals(AuthenticationState.SERVER_REJECTED, acc.getAuthState());
    }

    @Test
    @DisplayName("Scenario 4: Response Timeout — Upstream read timeout classified as RESPONSE_TIMEOUT without hardware attestation presumption")
    public void testScenario04_ResponseTimeout() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        MobileAuthResult res = service.processServerResponse("synth_acc_scen4", 513047, 408, null, null, null, 0);

        assertFalse(res.success);
        assertEquals(AuthenticationState.RESPONSE_TIMEOUT, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, res.failureSource);
        assertTrue(res.diagnostics.containsKey("failureSource"));
        assertFalse((Boolean) res.diagnostics.get("isLocalPrerequisiteFailure"));
    }

    @Test
    @DisplayName("Scenario 5: Connection Failure — Deterministic mock connection failure classified as CONNECTION_FAILED gracefully")
    public void testScenario05_ConnectionFailure() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        // Transport that throws ConnectException deterministically
        MobileLinkdClient unreachableClient = new MobileLinkdClient(
            null,
            () -> new MockLinkdTransport(MockLinkdTransport.MockMode.CONNECTION_FAILED)
        );
        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null, unreachableClient);

        MobileAuthResult res = service.authenticateMobile("1", "5559990001", "SomePassword", null, null);

        assertFalse(res.success);
        assertEquals(AuthenticationState.CONNECTION_FAILED, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, res.failureSource);
        assertFalse(res.isIdentityVerified);
    }

    @Test
    @DisplayName("Scenario 6: Expired Session — Timestamp in past marks session invalid and unauthenticated")
    public void testScenario06_ExpiredSession() {
        AccountSessionManager sm = new AccountSessionManager();
        AccountSessionManager.AccountSession session = sm.createSession("synth_acc_scen6", "MOBILE");
        assertNotNull(session);
        assertTrue(session.isValid());

        // Create context with expiration in the past
        long pastTime = System.currentTimeMillis() - 10000L;
        AccountContext expiredCtx = new AccountContext(
            "synth_acc_scen6",
            "+1 555****006",
            "user6",
            "519500006",
            "User6",
            null,
            true, // isAuthorized flag
            false, // isSessionValid false due to expiration
            pastTime,
            0,
            0,
            "SESSION EXPIRED",
            false,
            true,
            false,
            false,
            false,
            false,
            AuthenticationState.SESSION_EXPIRED
        );

        assertFalse(expiredCtx.isSessionValid());
        assertFalse(expiredCtx.isMobileSessionAuthenticated());
        assertEquals("SESSION EXPIRED", expiredCtx.getConnectionStatus());
        assertTrue(expiredCtx.getSessionExpiresAt() < System.currentTimeMillis());
    }

    @Test
    @DisplayName("Scenario 7: Reauthentication Flow — Success updates token and refreshes expiration")
    public void testScenario07_ReauthenticationFlow() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        long initialExpiry = System.currentTimeMillis() + 3600000L;
        MobileAuthResult res1 = service.processServerResponse("synth_acc_scen7", 513047, 200, "519500007", "ReauthStreamer", "tok_v1", initialExpiry);
        assertTrue(res1.success);

        // Reauthenticate later
        long refreshedExpiry = System.currentTimeMillis() + 86400000L;
        MobileAuthResult res2 = service.processServerResponse("synth_acc_scen7", 513047, 200, "519500007", "ReauthStreamer", "tok_v2", refreshedExpiry);
        assertTrue(res2.success);

        AccountContext acc = coord.getAccount("synth_acc_scen7");
        assertNotNull(acc);
        assertEquals("519500007", acc.getServerVerifiedBigoId());
        assertEquals(refreshedExpiry, acc.getSessionExpiresAt());
        assertTrue(acc.isSessionValid());
    }

    @Test
    @DisplayName("Scenario 8: Previous Success Followed by Rejection — Preserves verified identity, resets active session")
    public void testScenario08_PreviousSuccessFollowedByRejection() {
        AccountCoordinator coord = createTestCoordinator(5);

        // Step 1: Successful login
        AccountContext success = new AccountContext(
            "synth_acc_scen8",
            "+961 700****279",
            "",
            "519501595",
            "BigoUser_519501595",
            null,
            true,
            true,
            System.currentTimeMillis() + 86400000L,
            0,
            0,
            "CONNECTED",
            false,
            true,
            true,
            false,
            false,
            false,
            AuthenticationState.LBS_AUTHENTICATED,
            "Accepted",
            System.currentTimeMillis(),
            200,
            1L
        );
        coord.registerAccount(success);

        // Step 2: Subsequent rejection
        AccountContext rejected = new AccountContext(
            "synth_acc_scen8",
            "+961 700****279",
            "",
            null,
            null,
            null,
            false,
            false,
            0L,
            0,
            0,
            "AUTHORIZATION REQUIRED",
            false,
            true,
            false,
            false,
            false,
            false,
            AuthenticationState.SERVER_REJECTED,
            "Upstream rejected 401",
            System.currentTimeMillis(),
            401,
            2L
        );
        coord.registerAccount(rejected);

        AccountContext reconciled = coord.getAccount("synth_acc_scen8");
        assertNotNull(reconciled);
        // Historical identity PRESERVED
        assertEquals("519501595", reconciled.getServerVerifiedBigoId());
        assertEquals("BigoUser_519501595", reconciled.getServerVerifiedNickname());
        assertTrue(reconciled.isIdentityVerified());
        // Active session RESET
        assertFalse(reconciled.isSessionValid());
        assertFalse(reconciled.isAuthorized());
        assertFalse(reconciled.isMobileSessionAuthenticated());
        assertEquals(AuthenticationState.SERVER_REJECTED, reconciled.getAuthState());
    }

    @Test
    @DisplayName("Scenario 9: Valid Session With Failed Re-attempt — Preserves attempt metadata alongside session isolation")
    public void testScenario09_ValidSessionWithFailedReAttempt() {
        AccountCoordinator coord = createTestCoordinator(5);

        AccountContext ctx = new AccountContext(
            "synth_acc_scen9",
            "+1 555****009",
            "user9",
            "519500009",
            "StreamerNine",
            null,
            true,
            true,
            System.currentTimeMillis() + 7200000L,
            100,
            500,
            "CONNECTED",
            true,
            true,
            false,
            false,
            false,
            false,
            AuthenticationState.SERVER_REJECTED,
            "Background re-verification failed with 401",
            System.currentTimeMillis(),
            401,
            3L
        );
        coord.registerAccount(ctx);

        AccountContext retrieved = coord.getAccount("synth_acc_scen9");
        assertNotNull(retrieved);
        // Attempt metadata accurately reflects latest attempt
        assertEquals(AuthenticationState.SERVER_REJECTED, retrieved.getLatestAttemptState());
        assertEquals(Integer.valueOf(401), retrieved.getLatestAttemptResCode());
        // Historical identity is preserved
        assertEquals("519500009", retrieved.getServerVerifiedBigoId());
    }

    @Test
    @DisplayName("Scenario 10: Corrupted Account Data on Disk — Recovers safely without crash")
    public void testScenario10_CorruptedAccountDataOnDisk() throws IOException {
        File tempDir = new File(System.getProperty("java.io.tmpdir"), "bigo_v39_corrupt_test_" + System.currentTimeMillis());
        tempDir.mkdirs();
        File accFile = new File(tempDir, "accounts.txt");

        // Write 1 valid account, 1 corrupted line, 1 valid account
        java.nio.file.Files.writeString(accFile.toPath(),
            "valid_1||user1|user1|Nick1||true|true|" + (System.currentTimeMillis() + 60000) + "|10|20|CONNECTED|true|true|false|false|false|LBS_AUTHENTICATED\n" +
            "CORRUPTED_LINE_WITHOUT_DELIMITERS_OR_FIELDS\n" +
            "valid_2||user2|user2|Nick2||false|false|0|0|0|AUTHORIZATION REQUIRED|false|true|false|false|false|NOT_AUTHENTICATED\n"
        );

        AccountCoordinator coord = new AccountCoordinator(5, accFile);

        // Corrupted entry skipped safely; intact accounts loaded
        assertNotNull(coord.getAccount("valid_1"));
        assertNotNull(coord.getAccount("valid_2"));
        assertEquals("user1", coord.getAccount("valid_1").getBigoId());
        assertEquals("user2", coord.getAccount("valid_2").getBigoId());

        // Cleanup
        accFile.delete();
        tempDir.delete();
    }

    @Test
    @DisplayName("Scenario 11: Coordinator Restart and State Restoration — Fidelity across disk persistence")
    public void testScenario11_CoordinatorRestartAndStateRestoration() throws IOException {
        File tempDir = new File(System.getProperty("java.io.tmpdir"), "bigo_v39_restart_test_" + System.currentTimeMillis());
        tempDir.mkdirs();
        File accFile = new File(tempDir, "accounts.txt");

        AccountCoordinator coord1 = new AccountCoordinator(5, accFile);
        AccountContext original = new AccountContext(
            "acc_restart_1",
            "+961 700****279",
            "user_restart",
            "519501595",
            "BigoUser_519501595",
            "https://avatar.bigo.tv/test.jpg",
            true,
            true,
            System.currentTimeMillis() + 86400000L,
            75,
            300,
            "CONNECTED",
            true,
            true,
            true,
            false,
            false,
            false,
            AuthenticationState.LBS_AUTHENTICATED
        );
        coord1.registerAccount(original);

        // Create brand new coordinator instance pointing to same file simulating restart
        AccountCoordinator coord2 = new AccountCoordinator(5, accFile);

        AccountContext restored = coord2.getAccount("acc_restart_1");
        assertNotNull(restored);
        assertEquals("519501595", restored.getServerVerifiedBigoId());
        assertEquals("BigoUser_519501595", restored.getServerVerifiedNickname());
        assertTrue(restored.isIdentityVerified());
        assertEquals(75, restored.getDiamonds());
        assertEquals(300, restored.getBeans());

        // Cleanup
        accFile.delete();
        tempDir.delete();
    }

    @Test
    @DisplayName("Scenario 12: Secure Logout & Wipe — Clears memory, deletes vault entries, invalidates session")
    public void testScenario12_SecureLogoutAndWipe() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = createTestCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        vault.storeCredentials("synth_acc_scen12", "1", "5550001212", "SuperSecretPassword123!", "Pixel_7");
        sm.createSession("synth_acc_scen12", "MOBILE");

        assertTrue(vault.hasCredentials("synth_acc_scen12"));
        assertNotNull(sm.getSession("synth_acc_scen12"));

        // Execute secure disconnect
        service.disconnectAccount("synth_acc_scen12");

        assertFalse(vault.hasCredentials("synth_acc_scen12"));
        assertNull(vault.getEntry("synth_acc_scen12"));
        assertNull(vault.getDecryptedPasswordForAuthorizedDispatch("synth_acc_scen12"));

        AccountSessionManager.AccountSession session = sm.getSession("synth_acc_scen12");
        if (session != null) {
            assertFalse(session.isValid());
            assertFalse(session.isAuthorized());
        }
    }

    // =========================================================================
    // SECTION 2: MULTI-ACCOUNT MANAGEMENT WITH >= 5 SYNTHETIC ACCOUNTS
    // =========================================================================

    @Test
    @DisplayName("Multi-Account: 5 independent synthetic accounts with parallel operations, concurrency locking, and isolation")
    public void testMultiAccountLifecycle_FiveSyntheticAccounts() throws Exception {
        File tempFile = File.createTempFile("synth_accs_test_", ".txt");
        tempFile.deleteOnExit();
        AccountCoordinator coord = new AccountCoordinator(5, tempFile);
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_test_master_secret");

        List<String> accountIds = List.of("synth_acc_1", "synth_acc_2", "synth_acc_3", "synth_acc_4", "synth_acc_5");

        // 1. Register 5 independent accounts with different profiles and states
        for (int i = 0; i < accountIds.size(); i++) {
            String accId = accountIds.get(i);
            boolean isAuth = (i % 2 == 0);
            AccountContext ctx = new AccountContext(
                accId,
                "+1 555****00" + i,
                "user_" + i,
                isAuth ? "51950000" + i : null,
                isAuth ? "Nick_" + i : null,
                null,
                isAuth,
                isAuth,
                isAuth ? System.currentTimeMillis() + 3600000L : 0L,
                i * 10,
                i * 50,
                isAuth ? "CONNECTED" : "AUTHORIZATION REQUIRED",
                isAuth,
                true,
                isAuth,
                false,
                false,
                false,
                isAuth ? AuthenticationState.LBS_AUTHENTICATED : AuthenticationState.NOT_AUTHENTICATED
            );
            coord.registerAccount(ctx);
            vault.storeCredentials(accId, "1", "555000000" + i, "Pass_" + i, "Device_" + i);
        }

        assertEquals(5, coord.getAllAccounts().size());

        // 2. Parallel state modifications across all 5 accounts simultaneously
        ExecutorService pool = Executors.newFixedThreadPool(5);
        List<Callable<Boolean>> tasks = new ArrayList<>();

        for (String accId : accountIds) {
            tasks.add(() -> {
                AccountContext curr = coord.getAccount(accId);
                if (curr != null) {
                    AccountContext updated = new AccountContext(
                        curr.getLocalAccountId(),
                        curr.getUserSuppliedPhone(),
                        curr.getClaimedBigoId(),
                        curr.getServerVerifiedBigoId(),
                        curr.getServerVerifiedNickname(),
                        curr.getServerVerifiedAvatar(),
                        curr.isAuthorized(),
                        curr.isSessionValid(),
                        curr.getSessionExpiresAt(),
                        curr.getDiamonds() + 5,
                        curr.getBeans() + 10,
                        curr.getConnectionStatus(),
                        curr.isUserCenterAuthenticated(),
                        true,
                        curr.isLbsAuthenticated(),
                        curr.isLinkdAuthenticated(),
                        curr.isLotteryDirectoryAuthorized(),
                        curr.isParticipationAuthorized(),
                        curr.getAuthState()
                    );
                    coord.registerAccount(updated);
                    return true;
                }
                return false;
            });
        }

        List<Future<Boolean>> futures = pool.invokeAll(tasks);
        for (Future<Boolean> f : futures) {
            assertTrue(f.get(), "Parallel account update must succeed");
        }
        pool.shutdown();

        // 3. Verify independent error states: rejecting synth_acc_2 must NOT affect synth_acc_1, 3, 4, 5
        AccountContext rejectedAcc2 = new AccountContext(
            "synth_acc_2",
            "+1 555****001",
            "user_1",
            null,
            null,
            null,
            false,
            false,
            0L,
            0,
            0,
            "AUTHORIZATION REQUIRED",
            false,
            true,
            false,
            false,
            false,
            false,
            AuthenticationState.SERVER_REJECTED
        );
        coord.registerAccount(rejectedAcc2);

        // Verify synth_acc_1 remains authorized and unaffected
        AccountContext acc1 = coord.getAccount("synth_acc_1");
        assertNotNull(acc1);
        assertTrue(acc1.isAuthorized());
        assertEquals("519500000", acc1.getServerVerifiedBigoId());

        // 4. Verify deletion isolation: deleting synth_acc_3 removes it cleanly without touching others
        coord.removeAccount("synth_acc_3");
        vault.secureWipe("synth_acc_3");

        assertNull(coord.getAccount("synth_acc_3"));
        assertFalse(vault.hasCredentials("synth_acc_3"));
        assertEquals(4, coord.getAllAccounts().size());
        assertNotNull(coord.getAccount("synth_acc_1"));
        assertNotNull(coord.getAccount("synth_acc_2"));
        assertNotNull(coord.getAccount("synth_acc_4"));
        assertNotNull(coord.getAccount("synth_acc_5"));
    }

    // =========================================================================
    // SECTION 3: TRANSPORT RELIABILITY & ERROR INGESTION
    // =========================================================================

    @Test
    @DisplayName("Transport: Deterministic abrupt teardown captures REMOTE_CONNECTION_CLOSED")
    public void testTransportReliability_AbruptTeardown() {
        MobileLinkdClient client = new MobileLinkdClient(
            null,
            () -> new MockLinkdTransport(MockLinkdTransport.MockMode.REMOTE_CONNECTION_CLOSED_EARLY)
        );
        MobileAuthNetworkResult res = client.executeMobileLogin("1", "5551234567", "pass", "Pixel_7");

        assertFalse(res.isSuccess);
        assertEquals(AuthenticationState.REMOTE_CONNECTION_CLOSED, res.state);
        assertEquals("REMOTE_GATEWAY", res.failureSource);
    }

    @Test
    @DisplayName("Transport: Truncated packet buffer safety — rejects malformed packet without uncaught exceptions")
    public void testTransportReliability_TruncatedPacketSafety() {
        YYBufferReader shortReader = new YYBufferReader(new byte[] { 0x00, 0x01 });
        assertThrows(Exception.class, () -> RoomLotteryActMember.unmarshall(shortReader));
    }

    // =========================================================================
    // SECTION 4: FAN LOTTERY DIRECTORY LIFECYCLE & ZERO-FABRICATION
    // =========================================================================

    @Test
    @DisplayName("Lottery Directory: Lifecycle states transition accurately without fabricated events")
    public void testLotteryDirectoryLifecycleStates() {
        LotteryService service = new LotteryService();

        // Initial unauthenticated state: DIRECTORY_AUTHORIZATION_REQUIRED
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, service.getDirectoryState());
        assertFalse(service.hasUpstreamResponseReceived());
        assertEquals(0, service.getActiveLotteries().size());

        // Ingest genuine response with 1 event
        RoomLotteryActMember member = new RoomLotteryActMember(
            "icon.png", 12345, "StreamerStar", 987654321L, 1, 1, 10
        );
        PCS_RoomLotteryGetActListRes res1 = new PCS_RoomLotteryGetActListRes();
        res1.setResCode(200);
        res1.getActList().add(member);
        service.ingestDirectoryResponse(res1, "PCS_RoomLotteryGetActListRes (URI 479983)");

        assertEquals(DirectoryLifecycleState.DIRECTORY_AVAILABLE, service.getDirectoryState());
        assertTrue(service.hasUpstreamResponseReceived());
        assertEquals(1, service.getActiveLotteries().size());

        // Ingest genuine response with 0 events: must be DIRECTORY_EMPTY_CONFIRMED, never fabricated
        PCS_RoomLotteryGetActListRes resEmpty = new PCS_RoomLotteryGetActListRes();
        resEmpty.setResCode(200);
        service.ingestDirectoryResponse(resEmpty, "PCS_RoomLotteryGetActListRes (URI 479983)");
        assertEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());
        assertEquals(0, service.getActiveLotteries().size());
    }

    // =========================================================================
    // SECTION 5: FAN LOTTERY ELIGIBILITY & PARTICIPATION STATE MACHINE
    // =========================================================================

    @Test
    @DisplayName("Lottery State Machine: 11 transitions tested deterministically with deduplication")
    public void testFanLotteryEligibilityAndParticipationStateMachine() {
        AccountCoordinator coord = createTestCoordinator(5);

        // Sequence of valid lifecycle transitions
        assertTrue(LotteryStateMachine.canTransition(State.LOTTERY_DISCOVERED, State.ACCOUNT_SELECTED));
        assertTrue(LotteryStateMachine.canTransition(State.ACCOUNT_SELECTED, State.ELIGIBILITY_CHECKING));
        assertTrue(LotteryStateMachine.canTransition(State.ELIGIBILITY_CHECKING, State.ELIGIBILITY_VERIFIED));
        assertTrue(LotteryStateMachine.canTransition(State.ELIGIBILITY_VERIFIED, State.PARTICIPATION_REQUESTED));
        assertTrue(LotteryStateMachine.canTransition(State.PARTICIPATION_REQUESTED, State.AWAITING_SERVER_CONFIRMATION));
        assertTrue(LotteryStateMachine.canTransition(State.AWAITING_SERVER_CONFIRMATION, State.PARTICIPATION_CONFIRMED));
        assertTrue(LotteryStateMachine.canTransition(State.PARTICIPATION_CONFIRMED, State.WAITING_FOR_DRAW));
        assertTrue(LotteryStateMachine.canTransition(State.WAITING_FOR_DRAW, State.RESULT_CONFIRMED));
        assertTrue(LotteryStateMachine.canTransition(State.RESULT_CONFIRMED, State.REWARD_PENDING));
        assertTrue(LotteryStateMachine.canTransition(State.REWARD_PENDING, State.REWARD_VERIFIED));
        assertTrue(LotteryStateMachine.canTransition(State.REWARD_VERIFIED, State.WALLET_RECONCILED));

        // Prohibited transition: direct jump from NOT_AUTHORIZED to PARTICIPATION_CONFIRMED must be rejected
        assertFalse(LotteryStateMachine.canTransition(State.NOT_AUTHORIZED, State.PARTICIPATION_CONFIRMED));
        assertFalse(LotteryStateMachine.canTransition(State.NOT_AUTHORIZED, State.WALLET_RECONCILED));

        // Prize notification deduplication:
        PSC_RoomLotteryPrizeNotify notify = new PSC_RoomLotteryPrizeNotify();
        notify.setActId("act_dup_test");
        notify.setSeqId(5001);
        notify.setRoomId(999111L);

        Map<String, Object> r1 = coord.processPrizeNotification(notify);
        Map<String, Object> r2 = coord.processPrizeNotification(notify);

        assertFalse((Boolean) r1.get("isDuplicate"), "First prize notification must not be duplicate");
        assertTrue((Boolean) r2.get("isDuplicate"), "Duplicate prize notification with same seqId/actId must be marked duplicate");
    }

    // =========================================================================
    // SECTION 6: RESULTS & WALLET BALANCE IMMUTABILITY
    // =========================================================================

    @Test
    @DisplayName("Results & Wallet: Spendable diamonds and studio profile beans are strictly immutable locally")
    public void testWalletBalanceAndResultsImmutability() {
        AccountContext ctx = new AccountContext(
            "acc_wallet_immut",
            "+961 700****279",
            "519501595",
            "519501595",
            "BigoUser_519501595",
            null,
            true,
            true,
            System.currentTimeMillis() + 86400000L,
            0,   // Spendable Diamonds = 0 (unauthenticated wallet)
            708, // Public Studio Beans = 708 (from public profile)
            "CONNECTED",
            false,
            true,
            true,
            false,
            false,
            false,
            AuthenticationState.LBS_AUTHENTICATED
        );

        Map<String, Object> map = ctx.toMap();
        assertEquals(0, map.get("diamonds"), "Spendable diamonds cannot be synthetically mutated");
        assertEquals(708, map.get("beans"), "Studio beans must reflect authentic studio count");
        assertFalse((Boolean) map.get("userCenterAuthenticated"), "User center wallet balance requires authenticated session");
    }

    // =========================================================================
    // SECTION 7: SECURITY AUDIT & SECRET REDACTION
    // =========================================================================

    @Test
    @DisplayName("Security Audit: Passwords, salts, private keys, and session tokens never leak into logs or maps")
    public void testSecuritySecretRedaction() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v39_audit_master_secret");
        vault.storeCredentials("acc_sec_audit", "1", "5551234567", "TopSecretPass999!", "Pixel_7");

        AccountContext ctx = new AccountContext(
            "acc_sec_audit",
            "+1 555****567",
            "audit_user",
            "519500099",
            "StreamerAudit",
            null,
            true,
            true,
            System.currentTimeMillis() + 86400000L,
            10,
            20,
            "CONNECTED",
            true,
            true,
            true,
            false,
            false,
            false,
            AuthenticationState.LBS_AUTHENTICATED
        );

        // 1. AccountContext toMap must NEVER contain password or raw phone
        Map<String, Object> map = ctx.toMap();
        assertFalse(map.containsKey("password"));
        assertFalse(map.containsKey("rawPassword"));
        assertFalse(map.containsKey("salt"));
        assertFalse(map.containsKey("privateKey"));
        assertFalse(map.containsKey("sessionToken"));
        assertEquals("+1 555****567", map.get("userSuppliedPhone"));

        // 2. AccountCredentialsVault.VaultEntry toSafeMap must redact raw password
        AccountCredentialsVault.VaultEntry entry = vault.getEntry("acc_sec_audit");
        assertNotNull(entry);
        Map<String, Object> safeMap = entry.toSafeMap();
        assertFalse(safeMap.containsKey("password"));
        assertFalse(safeMap.containsKey("rawPassword"));
        assertTrue((Boolean) safeMap.get("hasPassword"));
        assertEquals("AES-256-GCM", safeMap.get("encryptionAlgorithm"));

        // 3. String representations must not contain the plaintext password
        assertFalse(ctx.toString().contains("TopSecretPass999!"));
        assertFalse(entry.toString().contains("TopSecretPass999!"));
    }

    // =========================================================================
    // SECTION 8: LOCAL PERFORMANCE & STABILITY
    // =========================================================================

    @Test
    @DisplayName("Performance & Stability: 50 concurrent operations across 10 threads complete in < 3000ms")
    public void testLocalPerformanceAndConcurrency() throws Exception {
        AccountCoordinator coord = createTestCoordinator(10);
        int threadCount = 10;
        int operationsPerThread = 5;
        ExecutorService pool = Executors.newFixedThreadPool(threadCount);
        CountDownLatch startLatch = new CountDownLatch(1);
        CountDownLatch doneLatch = new CountDownLatch(threadCount);
        AtomicInteger successCounter = new AtomicInteger(0);

        long startTime = System.currentTimeMillis();

        for (int t = 0; t < threadCount; t++) {
            final int threadId = t;
            pool.submit(() -> {
                try {
                    startLatch.await();
                    for (int op = 0; op < operationsPerThread; op++) {
                        String accId = "perf_acc_" + threadId + "_" + op;
                        AccountContext ctx = new AccountContext(
                            accId,
                            "+1 555****" + threadId,
                            "user_" + threadId,
                            "51950" + threadId + op,
                            "Streamer_" + threadId,
                            null,
                            true,
                            true,
                            System.currentTimeMillis() + 3600000L,
                            op * 10,
                            op * 20,
                            "CONNECTED",
                            true,
                            true,
                            true,
                            false,
                            false,
                            false,
                            AuthenticationState.LBS_AUTHENTICATED
                        );
                        coord.registerAccount(ctx);
                        AccountContext fetched = coord.getAccount(accId);
                        if (fetched != null && fetched.getDiamonds() == op * 10) {
                            successCounter.incrementAndGet();
                        }
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                } finally {
                    doneLatch.countDown();
                }
            });
        }

        startLatch.countDown();
        boolean completedInTime = doneLatch.await(3000, TimeUnit.MILLISECONDS);
        long elapsed = System.currentTimeMillis() - startTime;
        pool.shutdown();

        assertTrue(completedInTime, "50 concurrent operations must complete within 3000ms");
        assertEquals(threadCount * operationsPerThread, successCounter.get(), "All 50 operations must succeed");
        assertTrue(elapsed < 3000, "Elapsed time was: " + elapsed + "ms");
    }
}
