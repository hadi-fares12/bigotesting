package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AuthenticationState;
import com.bigoplatform.api.LotteryParticipateHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V57.1 — Regression Test Suite:
 * 1. Reject nonexistent lottery events (EVENT_NOT_FOUND)
 * 2. Reject room-ID constructed & synthetic identifiers (INVALID_EVENT_ID)
 * 3. Reject expired lottery events (EVENT_EXPIRED)
 * 4. Validate room ID, broadcaster UID, and source provenance (INVALID_EVENT_ID)
 * 5. Separate LINKD_AUTHORIZATION_UNAVAILABLE from local validation errors (resCode = null)
 * 6. Separate UPSTREAM_REQUEST_REJECTED with actual upstream resCode
 * 7. Verify UPSTREAM_CONFIRMATION_RECEIVED state transitions in isolated fixture test
 * 8. Verify truthful lottery coverage reporting (never concludes zero lotteries exist globally)
 */
public class V57_1ParticipationAndCoverageTest {

    @Test
    public void test01_RejectNonexistentEventBeforeCreatingRequest() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);
        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        Map<String, Object> req = new HashMap<>();
        req.put("accountId", "local_acc_961_7279");
        req.put("actId", "act_nonexistent_7489414697730609968_9001");
        req.put("roomId", 7489414697730609968L);
        req.put("anchorUid", 1077270609);
        req.put("content", "666");

        Map<String, Object> res = handler.evaluateAndExecuteParticipation(req);

        assertEquals(false, res.get("success"));
        assertEquals("EVENT_NOT_FOUND", res.get("errorCode"));
        assertEquals("EVENT_NOT_FOUND", res.get("statusClassification"));
        assertEquals("LOCAL_VALIDATION", res.get("errorSource"));
        assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
        assertEquals(false, res.get("serverConfirmed"));
        assertEquals(false, res.get("queuedLocally"));
        assertEquals(false, res.get("awaitingResult"));
        assertEquals("UNAVAILABLE", res.get("nextButtonState"));
        assertNull(res.get("resCode"), "resCode must be null when no upstream response was received");
        assertNull(res.get("seqId"), "seqId must be null when no upstream request was transmitted");
        assertNull(res.get("framedPacketBase64"), "Must not serialize participation packet for nonexistent event");

        String msg = String.valueOf(res.get("message"));
        assertFalse(msg.contains("Task pending"));
        assertFalse(msg.contains("Wait in the livestream"));
    }

    @Test
    public void test02_RejectRoomIdConstructedAndSyntheticEventIds() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);
        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        List<String> invalidIds = List.of(
            "act_7489414697730609968",
            "active_lottery",
            "act_active",
            "10339861_lottery",
            "7489414697730609968",
            "OFFICIAL_APP_EVENT_1",
            "SYNTHETIC_LOTTERY_99",
            ""
        );

        for (String badId : invalidIds) {
            Map<String, Object> req = new HashMap<>();
            req.put("accountId", "local_acc_961_7279");
            req.put("actId", badId);
            req.put("roomId", 7489414697730609968L);
            req.put("anchorUid", 1077270609);

            Map<String, Object> res = handler.evaluateAndExecuteParticipation(req);
            assertEquals(false, res.get("success"), "Should reject invalid ID: " + badId);
            assertEquals("INVALID_EVENT_ID", res.get("errorCode"), "Expected INVALID_EVENT_ID for: " + badId);
            assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
            assertEquals(false, res.get("serverConfirmed"));
            assertEquals(false, res.get("queuedLocally"));
            assertEquals(false, res.get("awaitingResult"));
            assertEquals("UNAVAILABLE", res.get("nextButtonState"));
            assertNull(res.get("resCode"));
            assertNull(res.get("seqId"));
        }
    }

    @Test
    public void test03_RejectExpiredLotteryEvent() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);
        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        // Register an event with negative TTL so it is already expired
        LotteryService.VerifiedLotteryEvent expiredEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v57_expired_room_101",
            7489414697730609968L,
            1077270609,
            "Anchor101",
            "",
            4,
            "Say Password",
            1,
            "Diamonds",
            100,
            -5000L,
            "PSC_RoomLotteryOpenNotify (URI 335855)",
            "EXPIRED_EVENT"
        );
        lotteryService.registerLottery(expiredEvent);

        Map<String, Object> req = new HashMap<>();
        req.put("accountId", "local_acc_961_7279");
        req.put("actId", "act_v57_expired_room_101");
        req.put("roomId", 7489414697730609968L);
        req.put("anchorUid", 1077270609);

        Map<String, Object> res = handler.evaluateAndExecuteParticipation(req);
        assertEquals(false, res.get("success"));
        assertEquals("EVENT_EXPIRED", res.get("errorCode"));
        assertEquals("LOCAL_VALIDATION", res.get("errorSource"));
        assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
        assertEquals(false, res.get("serverConfirmed"));
        assertEquals(false, res.get("queuedLocally"));
        assertEquals(false, res.get("awaitingResult"));
        assertEquals("UNAVAILABLE", res.get("nextButtonState"));
        assertNull(res.get("resCode"));
        assertNull(res.get("seqId"));
    }

    @Test
    public void test04_RejectRoomAndBroadcasterMismatchOrUnverifiedProvenance() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);
        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        LotteryService.VerifiedLotteryEvent validEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v57_verified_777_888",
            7489414697730609968L,
            1077270609,
            "VerifiedHost",
            "",
            4,
            "Say 666",
            1,
            "Diamonds",
            50,
            120000L,
            "PSC_RoomLotteryOpenNotify (URI 335855)"
        );
        lotteryService.registerLottery(validEvent);

        // 1. Mismatched roomId
        Map<String, Object> wrongRoomReq = new HashMap<>();
        wrongRoomReq.put("accountId", "local_acc_961_7279");
        wrongRoomReq.put("actId", "act_v57_verified_777_888");
        wrongRoomReq.put("roomId", 1111111111111111111L);
        wrongRoomReq.put("anchorUid", 1077270609);

        Map<String, Object> resRoom = handler.evaluateAndExecuteParticipation(wrongRoomReq);
        assertEquals("INVALID_EVENT_ID", resRoom.get("errorCode"));
        assertEquals("NOT_SUBMITTED", resRoom.get("participationStatus"));
        assertNull(resRoom.get("resCode"));

        // 2. Mismatched anchorUid
        Map<String, Object> wrongAnchorReq = new HashMap<>();
        wrongAnchorReq.put("accountId", "local_acc_961_7279");
        wrongAnchorReq.put("actId", "act_v57_verified_777_888");
        wrongAnchorReq.put("roomId", 7489414697730609968L);
        wrongAnchorReq.put("anchorUid", 999999999);

        Map<String, Object> resAnchor = handler.evaluateAndExecuteParticipation(wrongAnchorReq);
        assertEquals("INVALID_EVENT_ID", resAnchor.get("errorCode"));
        assertEquals("NOT_SUBMITTED", resAnchor.get("participationStatus"));
        assertNull(resAnchor.get("resCode"));

        // 3. Unverified provenance
        LotteryService.VerifiedLotteryEvent unverifiedEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v57_unverified_prov_1",
            7489414697730609968L,
            1077270609,
            "UnverifiedHost",
            "",
            4,
            "Say 666",
            1,
            "Diamonds",
            50,
            120000L,
            "SYNTHETIC",
            "UNVERIFIED_EVENT"
        );
        lotteryService.registerLottery(unverifiedEvent);

        Map<String, Object> unverifiedReq = new HashMap<>();
        unverifiedReq.put("accountId", "local_acc_961_7279");
        unverifiedReq.put("actId", "act_v57_unverified_prov_1");
        unverifiedReq.put("roomId", 7489414697730609968L);
        unverifiedReq.put("anchorUid", 1077270609);

        Map<String, Object> resProv = handler.evaluateAndExecuteParticipation(unverifiedReq);
        assertEquals("INVALID_EVENT_ID", resProv.get("errorCode"));
        assertEquals("NOT_SUBMITTED", resProv.get("participationStatus"));
        assertNull(resProv.get("resCode"));
    }

    @Test
    public void test05_SeparateLinkdAuthorizationUnavailableFromLocalErrors() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        // Register LBS-authenticated account where Linkd is blocked (527)
        AccountContext lbsOnlyAcc = new AccountContext(
            "local_acc_961_7279", "+96170007279", "1120083380",
            "1120083380", "User1120083380", null,
            true, true, System.currentTimeMillis() + 86400000L,
            null, null, "LBS_AUTHENTICATED",
            false, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED,
            "LBS authenticated; Linkd blocked by rCode 527",
            System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(lbsOnlyAcc);

        LotteryService.VerifiedLotteryEvent activeEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v57_live_room_505",
            7489414697730609968L,
            1077270609,
            "LiveHost",
            "",
            4,
            "Say 666",
            1,
            "Diamonds",
            100,
            180000L,
            "PSC_RoomLotteryOpenNotify (URI 335855)"
        );
        lotteryService.registerLottery(activeEvent);

        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        Map<String, Object> req = new HashMap<>();
        req.put("accountId", "local_acc_961_7279");
        req.put("actId", "act_v57_live_room_505");
        req.put("roomId", 7489414697730609968L);
        req.put("anchorUid", 1077270609);
        req.put("content", "666");

        Map<String, Object> res = handler.evaluateAndExecuteParticipation(req);

        assertEquals(false, res.get("success"));
        assertEquals("LINKD_AUTHORIZATION_UNAVAILABLE", res.get("errorCode"));
        assertEquals("LINKD_AUTHORIZATION_UNAVAILABLE", res.get("statusClassification"));
        assertEquals("AUTHORIZATION_GATE", res.get("errorSource"));
        assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
        assertEquals(false, res.get("serverConfirmed"));
        assertEquals(false, res.get("queuedLocally"));
        assertEquals(false, res.get("awaitingResult"));
        assertEquals("UNAVAILABLE", res.get("nextButtonState"));
        assertNull(res.get("resCode"), "Must not assign resCode when request was not transmitted to upstream server");
        assertNull(res.get("seqId"), "Must not assign seqId when request was not transmitted to upstream server");
    }

    @Test
    public void test06_UpstreamRequestRejectedAssignsActualServerResCode() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        // Register fully Linkd-authenticated account for isolated test
        AccountContext linkdAcc = new AccountContext(
            "acc_linkd_test_6", "+96170000006", "1120083386",
            "1120083386", "LinkdUser6", null,
            true, true, System.currentTimeMillis() + 86400000L,
            50, 0, "CONNECTED",
            true, true, true, true, true, true,
            AuthenticationState.AUTHENTICATED_MOBILE,
            "Linkd authenticated in isolated test",
            System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(linkdAcc);

        LotteryService.VerifiedLotteryEvent activeEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v57_live_room_606",
            7489414697730609968L,
            1077270609,
            "LiveHost",
            "",
            4,
            "Say 666",
            1,
            "Diamonds",
            100,
            180000L,
            "PSC_RoomLotteryOpenNotify (URI 335855)"
        );
        lotteryService.registerLottery(activeEvent);

        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        Map<String, Object> req = new HashMap<>();
        req.put("accountId", "acc_linkd_test_6");
        req.put("actId", "act_v57_live_room_606");
        req.put("roomId", 7489414697730609968L);
        req.put("anchorUid", 1077270609);
        req.put("content", "666");
        req.put("upstreamResCode", 403);
        req.put("upstreamSeqId", 8801);

        Map<String, Object> res = handler.evaluateAndExecuteParticipation(req);

        assertEquals(false, res.get("success"));
        assertEquals("UPSTREAM_REQUEST_REJECTED", res.get("errorCode"));
        assertEquals("UPSTREAM_SERVER", res.get("errorSource"));
        assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
        assertEquals(false, res.get("serverConfirmed"));
        assertEquals(false, res.get("queuedLocally"));
        assertEquals(false, res.get("awaitingResult"));
        assertEquals("UNAVAILABLE", res.get("nextButtonState"));
        assertEquals(403, res.get("resCode"));
        assertEquals(8801, res.get("seqId"));

        ParticipationRecord rec = lotteryService.getParticipationRecord("acc_linkd_test_6", "act_v57_live_room_606");
        assertNotNull(rec);
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_REJECTED, rec.getState());
    }

    @Test
    public void test07_UpstreamConfirmationReceivedTransitionsStateAccurately() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        AccountContext linkdAcc = new AccountContext(
            "acc_linkd_test_7", "+96170000007", "1120083387",
            "1120083387", "LinkdUser7", null,
            true, true, System.currentTimeMillis() + 86400000L,
            50, 0, "CONNECTED",
            true, true, true, true, true, true,
            AuthenticationState.AUTHENTICATED_MOBILE,
            "Linkd authenticated in isolated test",
            System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(linkdAcc);

        LotteryService.VerifiedLotteryEvent activeEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v57_live_room_707",
            7489414697730609968L,
            1077270609,
            "LiveHost",
            "",
            4,
            "Say 666",
            1,
            "Diamonds",
            100,
            180000L,
            "PSC_RoomLotteryOpenNotify (URI 335855)"
        );
        lotteryService.registerLottery(activeEvent);

        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, lotteryService);

        Map<String, Object> req = new HashMap<>();
        req.put("accountId", "acc_linkd_test_7");
        req.put("actId", "act_v57_live_room_707");
        req.put("roomId", 7489414697730609968L);
        req.put("anchorUid", 1077270609);
        req.put("content", "666");
        req.put("upstreamResCode", 0);
        req.put("upstreamSeqId", 8802);

        Map<String, Object> res = handler.evaluateAndExecuteParticipation(req);

        assertEquals(true, res.get("success"));
        assertEquals("UPSTREAM_CONFIRMATION_RECEIVED", res.get("errorCode"));
        assertEquals("UPSTREAM_CONFIRMATION_RECEIVED", res.get("statusClassification"));
        assertEquals("PARTICIPATION_CONFIRMED", res.get("participationStatus"));
        assertEquals(true, res.get("serverConfirmed"));
        assertEquals(false, res.get("queuedLocally"));
        assertEquals(true, res.get("awaitingResult"));
        assertEquals("AWAITING_DRAW_RESULT", res.get("nextButtonState"));
        assertEquals(0, res.get("resCode"));
        assertEquals(8802, res.get("seqId"));
        assertNotNull(res.get("framedPacketBase64"));

        ParticipationRecord rec = lotteryService.getParticipationRecord("acc_linkd_test_7", "act_v57_live_room_707");
        assertNotNull(rec);
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());
    }

    @Test
    public void test08_CoverageReportDoesNotConcludeGlobalZeroLotteries() {
        LotteryService lotteryService = new LotteryService();
        lotteryService.updateCoverageStatistics(160, 24, 24, 0);

        Map<String, Object> report = lotteryService.buildCoverageReport();

        assertEquals(24, report.get("roomsMonitored"));
        assertTrue(((Number) report.get("observationDurationSeconds")).longValue() >= 1L);
        assertEquals(0, report.get("genuineLotteryNotificationsObserved"));
        assertEquals(0, report.get("roomsWithVerifiedLotteryData"));
        assertEquals(false, report.get("globalZeroLotteriesConcluded"));
        assertNotNull(report.get("coverageLimitations"));
        assertTrue(String.valueOf(report.get("coverageLimitations")).contains("Zero observed lottery notifications in monitored rooms does NOT indicate that zero lotteries exist globally"));
        assertEquals("PUBLIC_WS_SAMPLE_ONLY_LINKD_GATED_527", report.get("sourceAuthorizationStatus"));
    }
}
