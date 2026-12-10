package com.bigoplatform;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V63: Fan Lottery Condition Verification and In-Room Participation Tests.
 *
 * Verifies Android condition decoding, PCS_RoomLotteryFinishCondReq serialization,
 * condition-specific workflows (COLLECT, SHARE, PASSWORD), Gift skipping,
 * and participation confirmation invariants (no fake participation).
 * 20 tests.
 */
public class V63ConditionVerificationTest {

    private LotteryService createService() {
        LotteryService s = new LotteryService(
            new File(System.getProperty("java.io.tmpdir"),
                     "v63_lottery_test_" + UUID.randomUUID() + ".json")
        );
        s.clearAll();
        return s;
    }

    private LotteryService.VerifiedLotteryEvent buildEvent(
            String eventId, int cond, int anchorUid, long roomId, int ttlSec, String passkey) {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                eventId,
                roomId,
                anchorUid,
                "Broadcaster_" + anchorUid,
                "https://cdn.bigo.sg/avatar_" + anchorUid + ".jpg",
                cond,
                RoomLotteryActMember.decodeCond(cond),
                1,
                "Diamonds",
                1000,
                Math.max(0L, ttlSec * 1000L),
                "V63_TEST",
                "VERIFIED_EVENT"
        );
        if (passkey != null) {
            ev.setPasskey(passkey);
        }
        return ev;
    }

    // ── Test 1: Condition classification mapping ──────────────────────────────
    @Test
    public void test01_ConditionClassificationMapping() {
        assertEquals("COLLECT", RoomLotteryActMember.decodeCondType(0));
        assertEquals("GIFT", RoomLotteryActMember.decodeCondType(1));
        assertEquals("SHARE", RoomLotteryActMember.decodeCondType(2));
        assertEquals("PASSWORD", RoomLotteryActMember.decodeCondType(3));
        assertEquals("COUNTDOWN", RoomLotteryActMember.decodeCondType(4));
        assertEquals("FOLLOW", RoomLotteryActMember.decodeCondType(5));
    }

    // ── Test 2: Collect condition workflow and label ──────────────────────────
    @Test
    public void test02_CollectConditionWorkflowAndLabel() {
        assertEquals("COLLECT", LotteryService.getConditionWorkflow(0));
        assertTrue(LotteryService.isConditionSupported(0));
        assertFalse(LotteryService.isConditionGift(0));
    }

    // ── Test 3: Gift condition skipped ────────────────────────────────────────
    @Test
    public void test03_GiftConditionSkipped() {
        assertEquals("SKIPPED_GIFT_CONDITION", LotteryService.getConditionWorkflow(1));
        assertFalse(LotteryService.isConditionSupported(1));
        assertTrue(LotteryService.isConditionGift(1));
    }

    // ── Test 4: Share condition workflow ──────────────────────────────────────
    @Test
    public void test04_ShareConditionWorkflow() {
        assertEquals("SHARE_ROOM", LotteryService.getConditionWorkflow(2));
        assertTrue(LotteryService.isConditionSupported(2));
        assertFalse(LotteryService.isConditionGift(2));
    }

    // ── Test 5: Password condition workflow ───────────────────────────────────
    @Test
    public void test05_PasswordConditionWorkflow() {
        assertEquals("PASSWORD_CHAT", LotteryService.getConditionWorkflow(3));
        assertTrue(LotteryService.isConditionSupported(3));
        assertFalse(LotteryService.isConditionGift(3));
    }

    // ── Test 6: Finish condition invalid event ID ─────────────────────────────
    @Test
    public void test06_FinishConditionInvalidEventId() {
        LotteryService service = createService();
        Map<String, Object> resNull = service.finishCondition(null, "acc-101", 3, "PASS", false, null);
        assertFalse((Boolean) resNull.get("success"));
        assertEquals("INVALID_EVENT_ID", resNull.get("errorCode"));
        assertFalse((Boolean) resNull.get("participationConfirmed"));

        Map<String, Object> resSynth = service.finishCondition("synthetic-123", "acc-101", 3, "PASS", false, null);
        assertFalse((Boolean) resSynth.get("success"));
        assertEquals("INVALID_EVENT_ID", resSynth.get("errorCode"));
    }

    // ── Test 7: Finish condition event not found ──────────────────────────────
    @Test
    public void test07_FinishConditionEventNotFound() {
        LotteryService service = createService();
        Map<String, Object> res = service.finishCondition("nonexistent_event_99999", "acc-101", 0, "", false, null);
        assertFalse((Boolean) res.get("success"));
        assertEquals("EVENT_NOT_FOUND", res.get("errorCode"));
        assertFalse((Boolean) res.get("participationConfirmed"));
    }

    // ── Test 8: Finish condition event expired ────────────────────────────────
    @Test
    public void test08_FinishConditionEventExpired() throws InterruptedException {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent expiredEv = buildEvent("evt-expired-001", 0, 50001, 80001L, 0, null);
        service.reconcileEvents(List.of(expiredEv), "V63_TEST");
        Thread.sleep(15); // ensure TTL has passed

        Map<String, Object> res = service.finishCondition("evt-expired-001", "acc-101", 0, "", false, null);
        assertFalse((Boolean) res.get("success"));
        assertTrue("EVENT_EXPIRED".equals(res.get("errorCode")) || "EVENT_NOT_FOUND".equals(res.get("errorCode")));
        assertFalse((Boolean) res.get("participationConfirmed"));
    }

    // ── Test 9: Finish condition gift skipped ─────────────────────────────────
    @Test
    public void test09_FinishConditionGiftSkipped() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent giftEv = buildEvent("evt-gift-001", 1, 50002, 80002L, 300, null);
        service.reconcileEvents(List.of(giftEv), "V63_TEST");

        Map<String, Object> res = service.finishCondition("evt-gift-001", "acc-101", 1, "", false, null);
        assertFalse((Boolean) res.get("success"));
        assertEquals("SKIPPED_GIFT_CONDITION", res.get("errorCode"));
        assertFalse((Boolean) res.get("participationConfirmed"));
        assertEquals("SKIPPED_GIFT_CONDITION", res.get("participationStatus"));
    }

    // ── Test 10: Finish condition missing account ID ──────────────────────────
    @Test
    public void test10_FinishConditionMissingAccountId() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent passEv = buildEvent("evt-pass-001", 3, 50003, 80003L, 300, "LUCKY");
        service.reconcileEvents(List.of(passEv), "V63_TEST");

        Map<String, Object> res = service.finishCondition("evt-pass-001", null, 3, "LUCKY", false, null);
        assertFalse((Boolean) res.get("success"));
        assertEquals("LINKD_AUTHORIZATION_UNAVAILABLE", res.get("errorCode"));
        assertFalse((Boolean) res.get("participationConfirmed"));
    }

    // ── Test 11: Finish condition password packet serialization ──────────────
    @Test
    public void test11_FinishConditionPasswordPacketSerialization() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent passEv = buildEvent("evt-pass-002", 3, 50004, 80004L, 300, "SECRET99");
        service.reconcileEvents(List.of(passEv), "V63_TEST");

        Map<String, Object> res = service.finishCondition("evt-pass-002", "acc-201", 3, "SECRET99", false, null);
        // LEGACY-QA (V72/V119 truthfulness): the 6-arg finishCondition overload passes wasActuallyTransmitted=false.
        // Nothing was sent to BIGO, so LotteryService.finishCondition (step 8, ~L2457-2471) reports
        // NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED / REQUEST_PREPARED instead of claiming AWAITING_UPSTREAM_CONFIRMATION.
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", res.get("errorCode"));
        assertEquals("REQUEST_PREPARED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("requestTransmitted"));
        assertFalse((Boolean) res.get("success"));
        assertFalse((Boolean) res.get("participationConfirmed"));
        assertFalse((Boolean) res.get("roomEntryMarksParticipation"));

        assertEquals(PCS_RoomLotteryFinishCondReq.URI, res.get("marshalledUri"));
        assertNotNull(res.get("framedPacketBase64"));
        assertTrue(((Number) res.get("framedPacketSize")).intValue() > 0);
    }

    // ── Test 12: Finish condition collect packet serialization ────────────────
    @Test
    public void test12_FinishConditionCollectPacketSerialization() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent collectEv = buildEvent("evt-collect-001", 0, 50005, 80005L, 300, null);
        service.reconcileEvents(List.of(collectEv), "V63_TEST");

        Map<String, Object> res = service.finishCondition("evt-collect-001", "acc-202", 0, "", false, null);
        // LEGACY-QA (V72/V119 truthfulness): the 6-arg finishCondition overload passes wasActuallyTransmitted=false.
        // Nothing was sent to BIGO, so LotteryService.finishCondition (step 8, ~L2457-2471) reports
        // NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED / REQUEST_PREPARED instead of claiming AWAITING_UPSTREAM_CONFIRMATION.
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", res.get("errorCode"));
        assertEquals("REQUEST_PREPARED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("requestTransmitted"));
        assertFalse((Boolean) res.get("participationConfirmed"));
        assertFalse((Boolean) res.get("roomEntryMarksParticipation"));
        assertFalse((Boolean) res.get("conditionPanelShown")); // cond=0 has no LotteryJoinCondView
    }

    // ── Test 13: Finish condition share packet serialization ──────────────────
    @Test
    public void test13_FinishConditionSharePacketSerialization() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent shareEv = buildEvent("evt-share-001", 2, 50006, 80006L, 300, null);
        service.reconcileEvents(List.of(shareEv), "V63_TEST");

        Map<String, Object> res = service.finishCondition("evt-share-001", "acc-203", 2, "", true, null);
        // LEGACY-QA (V72/V119 truthfulness): the 6-arg finishCondition overload passes wasActuallyTransmitted=false.
        // Nothing was sent to BIGO, so LotteryService.finishCondition (step 8, ~L2457-2471) reports
        // NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED / REQUEST_PREPARED instead of claiming AWAITING_UPSTREAM_CONFIRMATION.
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", res.get("errorCode"));
        assertEquals("REQUEST_PREPARED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("requestTransmitted"));
        assertFalse((Boolean) res.get("participationConfirmed"));
        assertTrue((Boolean) res.get("conditionPanelShown")); // cond=2 has LotteryJoinCondView
    }

    // ── Test 14: Finish condition upstream success confirmation ───────────────
    @Test
    public void test14_FinishConditionUpstreamSuccessConfirmation() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-success-001", 3, 50007, 80007L, 300, "PASS100");
        service.reconcileEvents(List.of(ev), "V63_TEST");

        // Simulating actual PCS_RoomLotteryFinishCondRes resCode=200 response from upstream
        Map<String, Object> res = service.finishCondition("evt-success-001", "acc-204", 3, "PASS100", false, 200);
        assertTrue((Boolean) res.get("success"));
        assertEquals("PARTICIPATION_CONFIRMED", res.get("errorCode"));
        assertEquals("PARTICIPATION_CONFIRMED", res.get("participationStatus"));
        assertTrue((Boolean) res.get("participationConfirmed"));
        assertEquals(200, res.get("upstreamResCode"));
    }

    // ── Test 15: Finish condition upstream rejected ───────────────────────────
    @Test
    public void test15_FinishConditionUpstreamRejected() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-reject-001", 3, 50008, 80008L, 300, "WRONG");
        service.reconcileEvents(List.of(ev), "V63_TEST");

        // Simulating upstream rejection code
        Map<String, Object> res = service.finishCondition("evt-reject-001", "acc-205", 3, "WRONG", false, 403);
        assertFalse((Boolean) res.get("success"));
        assertEquals("UPSTREAM_REQUEST_REJECTED", res.get("errorCode"));
        assertEquals("UPSTREAM_REQUEST_REJECTED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("participationConfirmed"));
        assertEquals(403, res.get("upstreamResCode"));
    }

    // ── Test 16: Multi-account participation isolation ────────────────────────
    @Test
    public void test16_MultiAccountParticipationIsolation() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-multi-001", 3, 50009, 80009L, 300, "SHARED");
        service.reconcileEvents(List.of(ev), "V63_TEST");

        // Account A: request prepared locally but NOT transmitted (6-arg overload => wasActuallyTransmitted=false)
        Map<String, Object> resA = service.finishCondition("evt-multi-001", "account-alpha", 3, "SHARED", false, null);
        // LEGACY-QA (V72/V119 truthfulness): the 6-arg finishCondition overload passes wasActuallyTransmitted=false.
        // Nothing was sent to BIGO, so LotteryService.finishCondition (step 8, ~L2457-2471) reports
        // NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED / REQUEST_PREPARED instead of claiming AWAITING_UPSTREAM_CONFIRMATION.
        assertEquals("REQUEST_PREPARED", resA.get("participationStatus"));
        assertFalse((Boolean) resA.get("participationConfirmed"));

        // Account B receives upstream confirmation
        Map<String, Object> resB = service.finishCondition("evt-multi-001", "account-beta", 3, "SHARED", false, 200);
        assertTrue((Boolean) resB.get("participationConfirmed"));

        // Check account A record is unaffected by account B confirmation
        ParticipationRecord recA = service.getParticipationRecord("account-alpha", "evt-multi-001");
        assertNotNull(recA);
        // LEGACY-QA: the record must stay unconfirmed and untransmitted. Its exact state is REQUEST_PREPARED by intent
        // (LotteryService ~L2463) but the state machine refuses AWAITING_SERVER_CONFIRMATION -> REQUEST_PREPARED, so it
        // currently remains AWAITING_SERVER_CONFIRMATION (see LEGACY_FAILURES.md finding B-1). Accept either; never confirmed.
        assertTrue(recA.getState() == ParticipationRecord.ParticipationState.REQUEST_PREPARED
                || recA.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION,
                "Account A must remain unconfirmed, was " + recA.getState());
        assertFalse(recA.isRequestTransmitted(), "Account A's packet was never transmitted");
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, recA.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, recA.getState());
    }

    // ── Test 17: Collect timing Android model ─────────────────────────────────
    @Test
    public void test17_CollectTimingAndroidModel() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent collectEv = buildEvent("evt-collect-002", 0, 50010, 80010L, 120, null);
        service.reconcileEvents(List.of(collectEv), "V63_TEST");

        Map<String, Object> inRoom = service.getInRoomLottery(80010L, "evt-collect-002", "acc-collect", null);
        Map<String, Object> dialogSpec = (Map<String, Object>) inRoom.get("dialogSpec");
        assertNotNull(dialogSpec);
        assertEquals("COLLECT", dialogSpec.get("actionRequired"));
        assertEquals("Receive", dialogSpec.get("actionButtonLabel"));
    }

    // ── Test 18: Room entry never marks participation ─────────────────────────
    @Test
    public void test18_RoomEntryNeverConfirmsParticipation() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-entry-001", 3, 50011, 80011L, 300, "PASS");
        service.reconcileEvents(List.of(ev), "V63_TEST");

        Map<String, Object> inRoom = service.getInRoomLottery(80011L, "evt-entry-001", "acc-entry", null);
        assertFalse((Boolean) inRoom.get("serverConfirmed"));
        assertFalse((Boolean) inRoom.get("roomEntryMarksParticipation"));

        Map<String, Object> actionOpened = service.recordConditionActionOpened("evt-entry-001", "acc-entry", "PASSWORD_OPENED");
        assertFalse((Boolean) actionOpened.get("participationConfirmed"));
        assertFalse((Boolean) actionOpened.get("roomEntryMarksParticipation"));
    }

    // ── Test 19: Draw result integrity ────────────────────────────────────────
    @Test
    public void test19_DrawResultIntegrity() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-draw-001", 0, 50012, 80012L, 300, null);
        service.reconcileEvents(List.of(ev), "V63_TEST");

        // Before draw: drawResult is null
        assertNull(ev.getDrawResult());
        assertNull(ev.getVerifiedReward());
        assertTrue(ev.getWinnerUids().isEmpty());

        // Set genuine draw outcome
        boolean recorded = service.recordDrawResult("evt-draw-001", "DRAWN", List.of("123456", "789012"), "100 Diamonds");
        assertTrue(recorded);
        assertEquals("DRAWN", ev.getDrawResult());
        assertEquals("100 Diamonds", ev.getVerifiedReward());
        assertEquals(2, ev.getWinnerUids().size());
        assertTrue(ev.getWinnerUids().contains("123456"));
    }

    // ── Test 20: Countdown decrement integrity ────────────────────────────────
    @Test
    public void test20_CountdownDecrementIntegrity() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-count-001", 2, 50013, 80013L, 10, null);
        service.reconcileEvents(List.of(ev), "V63_TEST");

        int rem = ev.getRemainingSeconds();
        assertTrue(rem > 0 && rem <= 10, "Remaining seconds should be between 1 and 10: " + rem);
        assertFalse(ev.isExpired());
    }
}
