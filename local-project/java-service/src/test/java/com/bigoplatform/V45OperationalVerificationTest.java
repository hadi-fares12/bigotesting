package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.*;
import com.bigoplatform.protocol.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V45 — 15 Regression and Verification Scenarios:
 * 1. Linkd rejection classification (rCode 527 -> BLOCKED_BY_EXTERNAL_AUTHORIZATION)
 * 2. Stale authentication status (expired session never promoted to authenticated)
 * 3. Incorrect event-source attribution (provenance verifies authentic origin)
 * 4. Empty partial directory (scanned < total -> DIRECTORY_PARTIAL, never EMPTY_CONFIRMED)
 * 5. Confirmed empty directory (GLOBAL scope full scan -> DIRECTORY_EMPTY_CONFIRMED)
 * 6. Multiple verified events (parses multiple simultaneous lotteries)
 * 7. Event parser failures (corrupted frames record PARSE_FAILED)
 * 8. Java/Node.js synchronization (8 coverage dimensions accurately tracked)
 * 9. React event visibility (ensures event payload meets rendering contract)
 * 10. Scanner restart and recovery (clean state recovery across scanner cycles)
 * 11. Event expiration (purgeExpired increments eventsExpired counter)
 * 12. Account-specific participation (tuple-scoped participation prevents global leakage)
 * 13. Missing confirmation (local dispatch != server-confirmed entry)
 * 14. Result and wallet separation (zero local wallet balance fabrication)
 * 15. Production/test data isolation (protection of production disk persistence)
 */
public class V45OperationalVerificationTest {

    @Test
    @DisplayName("Scenario 01: Linkd Rejection Classification (rCode 527 -> BLOCKED_BY_EXTERNAL_AUTHORIZATION)")
    public void test01_LinkdRejectionClassification() {
        AccountContext acc = new AccountContext(
            "acc_v45_01",
            "+961 700****279",
            "519501595",
            "519501595",
            "BigoUser_519501595",
            null,
            true,
            true,
            System.currentTimeMillis() + 86400000L,
            0,
            708,
            "LBS_AUTHENTICATED",
            false,
            true,
            true,  // lbsAuthenticated = true
            false, // linkdAuthenticated = false
            false,
            false,
            AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION,
            "Linkd gateway rejected login: hardware attestation required (rCode 527 / TEE libanti.so challenge)",
            System.currentTimeMillis(),
            527,
            1L
        );

        assertTrue(acc.isLbsAuthenticated());
        assertFalse(acc.isLinkdAuthenticated());
        assertEquals("LBS_AUTHENTICATED", acc.getConnectionStatus());
        assertEquals("NOT_CONNECTED", acc.getLinkdGatewayStatus());
        assertEquals(AuthenticationState.LBS_AUTHENTICATED, acc.getAuthState());
        assertEquals(AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION, acc.getLatestAttemptState());
        assertEquals(527, acc.getLatestAttemptResCode());
        assertTrue(acc.getLatestAttemptState().isTerminalFailure());
    }

    @Test
    @DisplayName("Scenario 02: Stale Authentication Status (Expired Session Protection)")
    public void test02_StaleAuthenticationStatus() {
        AccountSessionManager manager = new AccountSessionManager();
        String accId = "acc_v45_stale";
        manager.createSession(accId, "ticket_stale", -5000L); // expired 5 seconds ago

        assertFalse(manager.isSessionValid(accId));
        AccountSessionManager.AccountSession session = manager.getSession(accId);
        assertNotNull(session);
        assertFalse(session.isValid());

        // AccountContext created with expired session
        AccountContext acc = new AccountContext(
            accId, "+1 000****", "", "100", "User", null,
            false, false, System.currentTimeMillis() - 5000L, 0, 0,
            "SESSION_EXPIRED", false, true, false, false, false, false,
            AuthenticationState.SESSION_EXPIRED, "Session expired", System.currentTimeMillis(), 401, 1L
        );
        assertFalse(acc.isSessionValid());
        assertFalse(acc.isLbsAuthenticated());
        assertFalse(acc.isLinkdAuthenticated());
    }

    @Test
    @DisplayName("Scenario 03: Event Source Attribution")
    public void test03_EventSourceAttribution() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.getActList().add(new RoomLotteryActMember("icon1", 9988, "HostPro", 123456L, 1, 1, 100));

        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            res, "GENUINE_ROOM_WSS_335855", "ROOM_POOL", 1, 10, "ACC_ATTR", "req_attr", "res_attr"
        );
        assertEquals(1, events.size());
        assertEquals("GENUINE_ROOM_WSS_335855", events.get(0).source);
        assertEquals("GENUINE_ROOM_WSS_335855", service.getDirectoryProvenance().getResponseSource());
    }

    @Test
    @DisplayName("Scenario 04: Empty Partial Directory (Never Falsely EMPTY_CONFIRMED)")
    public void test04_EmptyPartialDirectory() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        // 20 candidate rooms scanned out of 160 total discovered rooms
        service.ingestDirectoryResponse(res, "SCANNER_SAMPLE", "ROOM_POOL", 20, 160, "SYS_PROBER", "r1", "r2");

        assertEquals(DirectoryLifecycleState.DIRECTORY_PARTIAL, service.getDirectoryState());
        assertNotEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());

        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertEquals(20, prov.getScannedAnchorsCount());
        assertEquals(160, prov.getTotalAnchorsInScope());
        assertEquals(0, prov.getResultCountAfterFilter());
    }

    @Test
    @DisplayName("Scenario 05: Confirmed Empty Directory (GLOBAL Scope Full Coverage)")
    public void test05_ConfirmedEmptyDirectory() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        // 50 rooms scanned of 50 in GLOBAL scope
        service.ingestDirectoryResponse(res, "FULL_GLOBAL_AUDIT", "GLOBAL", 50, 50, "SYS_AUDIT", "r1", "r2");

        assertEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());
        assertEquals("GLOBAL", service.getDirectoryProvenance().getDirectoryScope());
    }

    @Test
    @DisplayName("Scenario 06: Multiple Verified Events Parsing & Model Mapping")
    public void test06_MultipleVerifiedEvents() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.setSeqId(88001);

        RoomLotteryActMember m1 = new RoomLotteryActMember("icon1", 101, "Host1", 10001L, 1, 1, 50);
        RoomLotteryActMember m2 = new RoomLotteryActMember("icon2", 102, "Host2", 10002L, 4, 2, 200);
        RoomLotteryActMember m3 = new RoomLotteryActMember("icon3", 103, "Host3", 10003L, 5, 1, 500);
        res.getActList().addAll(List.of(m1, m2, m3));

        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            res, "MULTI_TEST", "GLOBAL", 3, 3, "ACC_MULTI", "r_m", "s_m"
        );
        assertEquals(3, events.size());
        assertEquals(DirectoryLifecycleState.DIRECTORY_AVAILABLE, service.getDirectoryState());

        assertEquals(101, events.get(0).anchorUid);
        assertEquals(50, events.get(0).prizeNum);
        assertEquals("Diamonds", events.get(0).prizeTypeText);

        assertEquals(102, events.get(1).anchorUid);
        assertEquals(200, events.get(1).prizeNum);
        assertEquals("Beans", events.get(1).prizeTypeText);

        assertEquals(103, events.get(2).anchorUid);
        assertEquals("Follow broadcaster", events.get(2).condText);
    }

    @Test
    @DisplayName("Scenario 07: Event Parser Failure Tracking")
    public void test07_EventParserFailures() {
        LotteryService service = new LotteryService();
        service.recordParseFailure("ACC_ERR", "req_err_7", "res_err_7", "BufferUnderflowException: expected 8 bytes, got 3");

        assertEquals(DirectoryLifecycleState.DIRECTORY_PARSE_FAILED, service.getDirectoryState());
        assertFalse(service.isSourceVerified());
        assertEquals("PARSE_FAILED", service.getDirectoryProvenance().getErrorClassification());
        assertTrue(service.getDirectoryProvenance().getParsingErrors().get(0).contains("BufferUnderflowException"));
    }

    @Test
    @DisplayName("Scenario 08: 8 Independent Coverage Dimensions Tracking")
    public void test08_IndependentCoverageDimensionsTracking() {
        LotteryService service = new LotteryService();
        service.updateCoverageStatistics(420, 25, 20, 5);

        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        RoomLotteryActMember m = new RoomLotteryActMember("icon", 777, "Star", 99999L, 2, 1, 100);
        res.getActList().add(m);

        service.ingestDirectoryResponse(res, "URI 479983 (PCS_RoomLotteryGetActListReq) PROBER_SYNC", "ROOM_POOL", 20, 25, "ACC_COV", "req_cov", "res_cov");

        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertNotNull(prov);
        assertEquals(420, prov.getTotalDiscoveredRooms());
        assertEquals(25, prov.getMonitoringScopeRooms());
        assertEquals(20, prov.getRoomsActuallyMonitored());
        assertEquals(5, prov.getRoomsUnavailableOrFailed());
        assertEquals(1, prov.getRoomsWithVerifiedEvents());
        assertEquals(1, prov.getEventsCurrentlyActive());
        assertEquals(0, prov.getEventsExpired());
        assertEquals(0, prov.getEventsUncertainProvenance());

        Map<String, Object> map = prov.toMap();
        assertEquals(420, map.get("totalDiscoveredRooms"));
        assertEquals(25, map.get("monitoringScopeRooms"));
        assertEquals(20, map.get("roomsActuallyMonitored"));
        assertEquals(5, map.get("roomsUnavailableOrFailed"));
    }

    @Test
    @DisplayName("Scenario 09: React Event Rendering Contract Parity")
    public void test09_ReactEventRenderingContract() {
        LotteryService service = new LotteryService();
        RoomLotteryActMember m = new RoomLotteryActMember("icon_url", 5555, "AlphaHost", 777777L, 4, 1, 300);
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.getActList().add(m);
        service.ingestDirectoryResponse(res, "REACT_CONTRACT", "ROOM_POOL", 1, 1, "ACC_R", "req_r", "res_r");

        LotteryService.VerifiedLotteryEvent evt = service.getActiveLotteries().get(0);
        Map<String, Object> map = evt.toMap();

        // Essential frontend contract assertions
        assertTrue(map.containsKey("eventId"));
        assertTrue(map.containsKey("roomId"));
        assertTrue(map.containsKey("roomIdNum"));
        assertTrue(map.containsKey("anchorUid"));
        assertTrue(map.containsKey("anchorName"));
        assertTrue(map.containsKey("cond"));
        assertTrue(map.containsKey("condLabel"));
        assertTrue(map.containsKey("condText"));
        assertTrue(map.containsKey("prizeType"));
        assertTrue(map.containsKey("prizeTypeText"));
        assertTrue(map.containsKey("prizeNum"));
        assertTrue(map.containsKey("remainingSeconds"));
        assertEquals("777777", map.get("roomId"));
        assertEquals(300, map.get("prizeNum"));
    }

    @Test
    @DisplayName("Scenario 10: Scanner Restart and Clean Recovery")
    public void test10_ScannerRestartAndRecovery() {
        LotteryService service = new LotteryService();
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, service.getDirectoryState());

        service.setDirectoryState(DirectoryLifecycleState.DIRECTORY_LOADING);
        assertEquals(DirectoryLifecycleState.DIRECTORY_LOADING, service.getDirectoryState());

        service.setDirectoryState(DirectoryLifecycleState.DIRECTORY_UNVERIFIED);
        assertEquals(DirectoryLifecycleState.DIRECTORY_UNVERIFIED, service.getDirectoryState());

        // Restart reset
        service.resetUpstreamDirectoryStatus();
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, service.getDirectoryState());
        assertEquals(0, service.getActiveLotteries().size());
    }

    @Test
    @DisplayName("Scenario 11: Event Expiration and Accounting")
    public void test11_EventExpirationAccounting() {
        LotteryService service = new LotteryService();
        // Add event with 1 millisecond TTL
        LotteryService.VerifiedLotteryEvent shortLived = new LotteryService.VerifiedLotteryEvent(
            "act_exp_11", 11111L, 2222, "HostExp", "icon", 1, "Send gift", 1, "Diamonds", 50, 1L, "TEST_EXP"
        );
        service.registerLottery(shortLived);
        assertEquals(1, service.getActiveLotteries().size());

        try { Thread.sleep(10); } catch (InterruptedException ignored) {}

        service.purgeExpired();
        assertEquals(0, service.getActiveLotteries().size());
        assertEquals(1, service.getEventsExpiredCount());
    }

    @Test
    @DisplayName("Scenario 12: Account-Specific Participation Lifecycle")
    public void test12_AccountSpecificParticipationLifecycle() {
        ParticipationRecord p1 = new ParticipationRecord("acc_1", "act_X", "100", "op_1", ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, "LOCAL", "");
        ParticipationRecord p2 = new ParticipationRecord("acc_2", "act_X", "100", "op_2", ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, "LOCAL", "");

        assertTrue(p1.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT", "Submitted"));
        assertTrue(p1.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD", "Dispatched"));
        assertTrue(p1.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, "UPSTREAM_ACK", "resCode=0"));

        // p1 advanced to CONFIRMED, p2 remains NOT_REQUESTED
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, p1.getState());
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, p2.getState());
    }

    @Test
    @DisplayName("Scenario 13: Missing Confirmation Protection")
    public void test13_MissingConfirmationProtection() {
        ParticipationRecord rec = new ParticipationRecord("acc_13", "act_13", "900", "op_13", ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT", "");

        // Prohibit skipping to confirmed or reward without upstream server response
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "ILLEGAL", "Jump prohibited"));
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "ILLEGAL", "Jump prohibited"));
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, rec.getState());
    }

    @Test
    @DisplayName("Scenario 14: Result and Wallet Separation (Zero Local Mutation)")
    public void test14_ResultAndWalletSeparation() throws Exception {
        File temp = File.createTempFile("v45_coord_", ".txt");
        temp.deleteOnExit();
        AccountCoordinator coordinator = new AccountCoordinator(2, temp);

        AccountContext acc = new AccountContext(
            "acc_wallet_14", "+961 700****279", "519501595", "519501595", "BigoUser_519501595", null,
            true, true, System.currentTimeMillis() + 60000L, 0, 708,
            "LBS_AUTHENTICATED", false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED, "OK", System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(acc);

        PSC_RoomLotteryPrizeNotify prize = new PSC_RoomLotteryPrizeNotify();
        prize.setActId("act_prize_14");
        prize.setRoomId(9999L);
        prize.setIsWin((byte) 1);
        prize.setPrize(1); // Diamonds
        prize.setPrizeNum(100);
        prize.setSeqId(501);

        Map<String, Object> outcome = coordinator.processPrizeNotification(prize);
        assertNotNull(outcome);

        // Account diamonds and beans MUST NOT have been mutated locally!
        AccountContext postAcc = coordinator.getAccount("acc_wallet_14");
        assertEquals(0, postAcc.getDiamonds(), "Local diamonds must remain 0 (never mutated by local prize notify)");
        assertEquals(708, postAcc.getBeans(), "Local beans must remain 708 (never mutated by local prize notify)");
    }

    @Test
    @DisplayName("Scenario 15: Production and Test Data Isolation")
    public void test15_ProductionAndTestDataIsolation() {
        assertTrue(Boolean.getBoolean("bigo.test.mode"), "bigo.test.mode system property must be true during test runs");
        File prodAccounts = new File("data", "accounts.txt");
        long prodLen = prodAccounts.exists() ? prodAccounts.length() : 0L;

        // Perform test operations on isolated temp file
        File temp = new File("build", "test_v45_isolation.txt");
        AccountCoordinator testCoord = new AccountCoordinator(2, temp);
        AccountContext synth = new AccountContext("synth_v45", "+1 123****", "", "123", "Synth", null,
            true, true, 1000L, 0, 0, "CONNECTED", false, true, false, false, false, false,
            AuthenticationState.AUTHENTICATED_MOBILE, "Test", 0L, 200, 1L);
        testCoord.registerAccount(synth);

        // Verify production accounts.txt was not modified
        if (prodAccounts.exists()) {
            assertEquals(prodLen, prodAccounts.length(), "Production accounts.txt must remain untouched during tests");
        }
    }
}
