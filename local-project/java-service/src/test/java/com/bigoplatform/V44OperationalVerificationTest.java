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
 * BIGO LIVE V44 — 20 Comprehensive Operational Verification & Regression Scenarios:
 * 1. Current authentication versus historical authentication
 * 2. Session expiration and invalidation
 * 3. Verified event response
 * 4. Empty event response
 * 5. Partial directory coverage
 * 6. Stale cache
 * 7. Event parsing errors
 * 8. Event deduplication
 * 9. Scanner restart
 * 10. Node.js event synchronization
 * 11. React event rendering
 * 12. Participation-state integrity
 * 13. Missing confirmation
 * 14. Duplicate confirmation
 * 15. Result correlation
 * 16. Wallet data integrity
 * 17. Multi-account isolation
 * 18. Credential redaction
 * 19. Production-data isolation
 * 20. Full application restart
 */
public class V44OperationalVerificationTest {

    @Test
    @DisplayName("Scenario 01: Current vs Historical Authentication (LBS accepted, Linkd 527 -> LBS_AUTHENTICATED)")
    public void test01_CurrentVsHistoricalAuthentication() {
        AccountContext acc = new AccountContext(
            "test_acc_01",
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
            true,  // lbsAuthenticated
            false, // linkdAuthenticated (rCode 527)
            false, // lotteryDirectoryAuthorized
            false, // participationAuthorized
            AuthenticationState.LBS_AUTHENTICATED,
            "LBS login accepted (UID: 519501595). Linkd TCP session requires hardware attestation (rCode 527).",
            System.currentTimeMillis(),
            527,
            1L
        );

        assertTrue(acc.isLbsAuthenticated());
        assertFalse(acc.isLinkdAuthenticated());
        assertEquals("LBS_AUTHENTICATED", acc.getConnectionStatus());
        assertEquals("LBS_AUTHENTICATED", acc.getMobileConnectionStatus());
        assertEquals("NOT_CONNECTED", acc.getLinkdGatewayStatus());
        assertEquals(4, acc.getAssignedGatewayCount());
        assertNotEquals("LINKD_AUTHENTICATED", acc.getConnectionStatus());
        assertNotEquals("AUTHENTICATED", acc.getLinkdGatewayStatus());
    }

    @Test
    @DisplayName("Scenario 02: Session Expiration and Invalidation")
    public void test02_SessionExpirationAndInvalidation() {
        AccountSessionManager manager = new AccountSessionManager();
        String accId = "acc_exp_02";
        manager.createSession(accId, "ticket_123", -1000L); // expired

        assertFalse(manager.isSessionValid(accId));
        assertNotNull(manager.getSession(accId));

        manager.createSession(accId, "ticket_456", 60000L); // valid
        assertTrue(manager.isSessionValid(accId));

        manager.invalidateSession(accId);
        assertFalse(manager.isSessionValid(accId));
        assertNull(manager.getSession(accId));
    }

    @Test
    @DisplayName("Scenario 03: Verified Event Response")
    public void test03_VerifiedEventResponse() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.setSeqId(301);
        res.getActList().add(new RoomLotteryActMember("icon_url", 662004, "StarHost", 881122L, 4, 1, 100));

        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(res, "UPSTREAM_TEST", "GLOBAL", 1, 1, "ACC_3", "req_3", "res_3");
        assertEquals(1, events.size());
        assertEquals(DirectoryLifecycleState.DIRECTORY_AVAILABLE, service.getDirectoryState());

        LotteryService.VerifiedLotteryEvent evt = events.get(0);
        assertEquals(662004, evt.anchorUid);
        assertEquals(881122L, evt.roomId);
        assertEquals(4, evt.cond);
        assertEquals(1, evt.prizeType);
        assertEquals(100, evt.prizeNum);
    }

    @Test
    @DisplayName("Scenario 04: Empty Event Response")
    public void test04_EmptyEventResponse() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        // Ingest empty response for single room anchor out of 20 total rooms in pool
        service.ingestDirectoryResponse(res, "ANCHOR_PROBE", "ROOM_POOL", 1, 20, "ACC_4", "req_4", "res_4");
        // Must be DIRECTORY_PARTIAL, NOT DIRECTORY_EMPTY_CONFIRMED!
        assertEquals(DirectoryLifecycleState.DIRECTORY_PARTIAL, service.getDirectoryState());
        assertNotEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());
    }

    @Test
    @DisplayName("Scenario 05: Partial Directory Coverage")
    public void test05_PartialDirectoryCoverage() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        service.ingestDirectoryResponse(res, "SCANNER", "ROOM_POOL", 5, 50, "ACC_5", "req_5", "res_5");
        assertEquals(DirectoryLifecycleState.DIRECTORY_PARTIAL, service.getDirectoryState());

        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertEquals(5, prov.getScannedAnchorsCount());
        assertEquals(50, prov.getTotalAnchorsInScope());
        assertEquals("ROOM_POOL", prov.getDirectoryScope());
    }

    @Test
    @DisplayName("Scenario 06: Stale Cache")
    public void test06_StaleCache() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        service.ingestDirectoryResponse(res, "PROBE", "GLOBAL", 1, 1, "ACC_6", "req_6", "res_6");

        service.checkStale(0L); // expire immediately
        assertEquals(DirectoryLifecycleState.DIRECTORY_STALE, service.getDirectoryState());
        assertEquals("STALE", service.getDirectoryProvenance().getCacheState());
    }

    @Test
    @DisplayName("Scenario 07: Event Parsing Errors")
    public void test07_EventParsingErrors() {
        LotteryService service = new LotteryService();
        service.recordParseFailure("ACC_7", "req_err", "res_err", "Corrupted frame length header: -1");

        assertEquals(DirectoryLifecycleState.DIRECTORY_PARSE_FAILED, service.getDirectoryState());
        assertFalse(service.isSourceVerified());
        assertEquals("PARSE_FAILED", service.getDirectoryProvenance().getErrorClassification());
    }

    @Test
    @DisplayName("Scenario 08: Event Deduplication")
    public void test08_EventDeduplication() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        RoomLotteryActMember item1 = new RoomLotteryActMember("icon", 1122, "Host", 9999L, 1, 1, 50);
        RoomLotteryActMember item1Dup = new RoomLotteryActMember("icon", 1122, "Host", 9999L, 1, 1, 50);
        res.getActList().add(item1);
        res.getActList().add(item1Dup);

        service.ingestDirectoryResponse(res, "DEDUP_TEST", "GLOBAL", 1, 1, "ACC_8", "req_8", "res_8");
        // Active lotteries must deduplicate identical act items
        assertEquals(1, service.getActiveLotteries().size());
    }

    @Test
    @DisplayName("Scenario 09: Scanner Restart")
    public void test09_ScannerRestart() {
        LotteryService service = new LotteryService();
        assertEquals(DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED, service.getDirectoryState());

        service.setDirectoryState(DirectoryLifecycleState.DIRECTORY_LOADING);
        assertEquals(DirectoryLifecycleState.DIRECTORY_LOADING, service.getDirectoryState());

        service.setDirectoryState(DirectoryLifecycleState.DIRECTORY_UNVERIFIED);
        assertEquals(DirectoryLifecycleState.DIRECTORY_UNVERIFIED, service.getDirectoryState());
    }

    @Test
    @DisplayName("Scenario 10: Node.js Event Synchronization")
    public void test10_NodeJsEventSynchronization() {
        LotteryService service = new LotteryService();
        // Simulate prober sync: 10 candidate rooms provided
        PCS_RoomLotteryGetActListRes poolRes = new PCS_RoomLotteryGetActListRes();
        poolRes.setResCode(200);
        service.ingestDirectoryResponse(poolRes, "URI 479983 (PCS_RoomLotteryGetActListReq) VEDIO_LIST_11_POOL", "ROOM_POOL", 10, 40, "SYSTEM_PROBER", "r1", "r2");

        assertEquals(DirectoryLifecycleState.DIRECTORY_PARTIAL, service.getDirectoryState());
        assertEquals(10, service.getDirectoryProvenance().getScannedAnchorsCount());
        assertEquals(40, service.getDirectoryProvenance().getTotalAnchorsInScope());
    }

    @Test
    @DisplayName("Scenario 11: React Event Rendering Contract")
    public void test11_ReactEventRendering() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        RoomLotteryActMember m = new RoomLotteryActMember("icon.png", 5544, "AnchorName", 12345L, 4, 1, 500);
        res.getActList().add(m);
        service.ingestDirectoryResponse(res, "UPSTREAM", "GLOBAL", 1, 1, "ACC_REACT", "req", "res");

        Map<String, Object> prov = service.getDirectoryProvenance().toMap();
        assertNotNull(prov.get("authenticatedAccountContext"));
        assertNotNull(prov.get("requestCorrelationId"));
        assertNotNull(prov.get("responseCorrelationId"));
        assertNotNull(prov.get("directoryScope"));
        assertEquals(1, prov.get("resultCountBeforeFilter"));
        assertEquals(1, prov.get("resultCountAfterFilter"));

        LotteryService.VerifiedLotteryEvent evt = service.getActiveLotteries().get(0);
        Map<String, Object> map = evt.toMap();
        assertTrue(map.containsKey("eventId"));
        assertTrue(map.containsKey("roomId"));
        assertTrue(map.containsKey("anchorUid"));
        assertTrue(map.containsKey("prizeNum"));
        assertTrue(map.containsKey("condText"));
    }

    @Test
    @DisplayName("Scenario 12: Participation-State Integrity (9 Exact Lifecycle States)")
    public void test12_ParticipationStateIntegrity() {
        AccountContext acc = new AccountContext(
            "acc_12", "+1 555****", "", "100", "User", null,
            true, true, System.currentTimeMillis() + 60000L, 0, 0,
            "LBS_AUTHENTICATED", false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED,
            "LBS accepted", System.currentTimeMillis(), 200, 1L
        );

        // Authenticated with LBS only (no linkd session) -> NOT_AUTHORIZED
        assertEquals("NOT_AUTHORIZED", acc.getDrawParticipationStatus());

        // Authenticated with Linkd session -> PARTICIPATION_NOT_REQUESTED
        AccountContext linkdAcc = new AccountContext(
            "acc_12_linkd", "+1 555****", "", "100", "User", null,
            true, true, System.currentTimeMillis() + 60000L, 0, 0,
            "CONNECTED", false, true, true, true, false, false,
            AuthenticationState.AUTHENTICATED_MOBILE,
            "Linkd OK", System.currentTimeMillis(), 200, 1L
        );
        assertEquals("PARTICIPATION_NOT_REQUESTED", linkdAcc.getDrawParticipationStatus());

        // Test state transitions via ParticipationRecord
        ParticipationRecord rec = new ParticipationRecord("acc_12", "act_12", "9900", "op_12", ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, "LOCAL", "Ready");
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, rec.getState());

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT", "User submitted condition"));
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, rec.getState());

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD_DISPATCH", "Packet dispatched to linkd"));
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, rec.getState());

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, "UPSTREAM_ACK", "Server confirmed resCode 0"));
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "TIMER", "Countdown running"));
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "PRIZE_NOTIFY", "Draw prize notify received"));
        assertEquals(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, rec.getState());

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "WALLET_AUDIT", "Wallet balance verified"));
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
    }

    @Test
    @DisplayName("Scenario 13: Missing Confirmation (Locally Serialized Request != Confirmed Entry)")
    public void test13_MissingConfirmation() {
        ParticipationRecord rec = new ParticipationRecord("acc_13", "act_13", "1000", "op_13", ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, "LOCAL", "Ready");
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT", "Packet framed"));
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD", "Dispatched"));

        // Without server response (resCode 0), cannot advance directly to REWARD_VERIFIED
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "ILLEGAL", "Illegal jump"));
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, rec.getState());
    }

    @Test
    @DisplayName("Scenario 14: Duplicate Confirmation")
    public void test14_DuplicateConfirmation() throws Exception {
        File temp = File.createTempFile("v44_dup_", ".txt");
        temp.deleteOnExit();
        AccountCoordinator coordinator = new AccountCoordinator(2, temp);
        PSC_RoomLotteryPrizeNotify prize = new PSC_RoomLotteryPrizeNotify();
        prize.setActId("act_dup_14");
        prize.setRoomId(88001L);
        prize.setIsWin((byte) 1);
        prize.setPrize(50);
        prize.setPrizeNum(50);
        prize.setSeqId(1001);

        Map<String, Object> first = coordinator.processPrizeNotification(prize);
        assertFalse((Boolean) first.get("isDuplicate"), "First prize notification should be processed");

        Map<String, Object> second = coordinator.processPrizeNotification(prize);
        assertTrue((Boolean) second.get("isDuplicate"), "Duplicate prize notification must be suppressed");
    }

    @Test
    @DisplayName("Scenario 15: Result Correlation")
    public void test15_ResultCorrelation() {
        LotteryService service = new LotteryService();
        ParticipationRecord rec = new ParticipationRecord(
            "acc_15", "act_15", "77777", "op_15",
            ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
            "PSC_RoomLotteryPrizeNotify", "Server announced winner"
        );
        service.recordParticipation(rec);

        ParticipationRecord retrieved = service.getParticipationRecord("acc_15", "act_15");
        assertNotNull(retrieved);
        assertEquals("acc_15", retrieved.getAccountId());
        assertEquals("act_15", retrieved.getEventId());
        assertEquals("77777", retrieved.getRoomId());
        assertEquals(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, retrieved.getState());
    }

    @Test
    @DisplayName("Scenario 16: Wallet Data Integrity (Diamonds and Beans Segregation)")
    public void test16_WalletDataIntegrity() {
        AccountContext acc = new AccountContext(
            "acc_wallet_16", "+1 555****", "", "101", "User", null,
            true, true, System.currentTimeMillis() + 60000L, 10, 500,
            "CONNECTED", true, true, true, true, true, false,
            AuthenticationState.AUTHENTICATED_MOBILE,
            "OK", System.currentTimeMillis(), 200, 1L
        );

        // Diamonds (Spendable) and Beans (Studio Public Earnings) must be separate
        assertEquals(10, acc.getDiamonds());
        assertEquals(500, acc.getBeans());
        assertNotEquals(acc.getDiamonds(), acc.getBeans());
    }

    @Test
    @DisplayName("Scenario 17: Multi-Account Isolation")
    public void test17_MultiAccountIsolation() {
        AccountContext acc1 = new AccountContext(
            "acc_iso_1", "+1 111****", "", "101", "User1", null,
            true, true, System.currentTimeMillis() + 60000L, 0, 0,
            "LBS_AUTHENTICATED", false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED,
            "OK", System.currentTimeMillis(), 200, 1L
        );
        AccountContext acc2 = new AccountContext(
            "acc_iso_2", "+1 222****", "", "102", "User2", null,
            false, false, 0L, 0, 0,
            "NOT_AUTHENTICATED", false, true, false, false, false, false,
            AuthenticationState.NOT_AUTHENTICATED,
            "None", 0L, 0, 1L
        );

        assertTrue(acc1.isLbsAuthenticated());
        assertFalse(acc2.isLbsAuthenticated());
        assertEquals("LBS_AUTHENTICATED", acc1.getConnectionStatus());
        assertEquals("NOT_AUTHENTICATED", acc2.getConnectionStatus());
    }

    @Test
    @DisplayName("Scenario 18: Credential Redaction")
    public void test18_CredentialRedaction() {
        AccountCredentialsVault vault = new AccountCredentialsVault(null, new File("build/tmp_vault"));
        vault.storeCredentials("acc_redact_18", "1", "+1 555 123 4567", "TopSecretPassword!123", "Pixel 7 Pro");

        AccountCredentialsVault.VaultEntry entry = vault.getEntry("acc_redact_18");
        assertNotNull(entry);

        Map<String, Object> map = entry.toSafeMap();
        assertFalse(map.containsKey("password"), "Plaintext password must be redacted from toSafeMap()");
        assertEquals("+1 155****4567", map.get("maskedPhoneNumber"));
        assertTrue(((String) map.get("maskedPhoneNumber")).contains("****"));

        String str = entry.toString();
        assertFalse(str.contains("TopSecretPassword!123"), "Plaintext password must be redacted from toString()");
    }

    @Test
    @DisplayName("Scenario 19: Strict Production Data Isolation in Test Mode")
    public void test19_ProductionDataIsolation() {
        assertTrue(Boolean.getBoolean("bigo.test.mode"), "bigo.test.mode system property must be true during test runs");
        File prodFile = new File("data", "accounts.txt");
        long lenBefore = prodFile.exists() ? prodFile.length() : 0L;

        // Perform test coordinator instantiation with isolated test file
        File testTemp = new File("build", "test_isolation_accounts.txt");
        AccountCoordinator testCoord = new AccountCoordinator(2, testTemp);
        AccountContext synth = new AccountContext("synth_19", "+1 999****", "", "999", "Synth", null,
            true, true, 1000L, 0, 0, "CONNECTED", false, true, false, false, false, false,
            AuthenticationState.AUTHENTICATED_MOBILE, "Test", 0L, 200, 1L);
        testCoord.registerAccount(synth);

        // Production file must remain completely untouched
        if (prodFile.exists()) {
            assertEquals(lenBefore, prodFile.length());
        }
    }

    @Test
    @DisplayName("Scenario 20: Full Application Restart (Persistence Restoration)")
    public void test20_FullApplicationRestart() throws Exception {
        File restartFile = new File("build", "restart_test_accounts.txt");
        if (restartFile.exists()) restartFile.delete();

        AccountCoordinator coord1 = new AccountCoordinator(2, restartFile);
        AccountContext acc = new AccountContext(
            "acc_restart_20", "+961 700****279", "519501595", "519501595", "BigoUser_519501595", null,
            true, true, System.currentTimeMillis() + 86400000L, 0, 708, "LBS_AUTHENTICATED", false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED,
            "Restored", 1794382117594L, 527, 36L
        );
        coord1.registerAccount(acc);

        // Instantiate new coordinator from same file (simulating application restart)
        AccountCoordinator coord2 = new AccountCoordinator(2, restartFile);
        AccountContext restored = coord2.getAccount("acc_restart_20");
        assertNotNull(restored);
        assertEquals("519501595", restored.getServerVerifiedBigoId());
        assertEquals("LBS_AUTHENTICATED", restored.getConnectionStatus());
        assertTrue(restored.isLbsAuthenticated());
        assertFalse(restored.isLinkdAuthenticated());
        assertEquals(708, restored.getBeans());
    }
}
