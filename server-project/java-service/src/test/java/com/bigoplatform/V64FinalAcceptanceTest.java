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
 * BIGO LIVE V64 — Final In-Room Lottery Verification and Completion Tests.
 *
 * Verifies:
 * 1. Collect / Receive timing model from Android LotteryToolsButtonView (state y=6, 7, 8).
 * 2. Distinction between Draw Countdown, Entry Availability, and Reward Collection.
 * 3. Password condition workflow with dynamic passkey and chat correlation.
 * 4. Share room condition workflow with shareRoom byte flag.
 * 5. Gift condition exclusion without diamond transaction attempts.
 * 6. Authentic participation evidence tracking and multi-account isolation.
 * 7. Draw completion vs reward verification separation.
 * 8. Live session status reflecting current capabilities without stale codes.
 */
public class V64FinalAcceptanceTest {

    private LotteryService createService() {
        LotteryService s = new LotteryService(
            new File(System.getProperty("java.io.tmpdir"),
                     "v64_lottery_test_" + UUID.randomUUID() + ".json")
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
                "Anchor_" + anchorUid,
                "https://cdn.bigo.sg/avatar_" + anchorUid + ".jpg",
                cond,
                RoomLotteryActMember.decodeCond(cond),
                1,
                "Diamonds",
                1000,
                Math.max(0L, ttlSec * 1000L),
                "V64_TEST",
                "VERIFIED_EVENT"
        );
        if (passkey != null) {
            ev.setPasskey(passkey);
        }
        return ev;
    }

    // ── Test 1: Android Collect timing - draw countdown running ────────────────
    @Test
    public void test01_CollectTimingDrawCountdownRunning() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-c1", 0, 90001, 100001L, 120, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");

        Map<String, Object> inRoom = service.getInRoomLottery(100001L, "evt-v64-c1", "acc-1", null);
        assertNotNull(inRoom);
        assertEquals("COLLECT", ((Map<?, ?>) inRoom.get("dialogSpec")).get("actionRequired"));
        assertEquals("Receive", ((Map<?, ?>) inRoom.get("dialogSpec")).get("actionButtonLabel"));

        int remaining = ((Number) inRoom.get("countdown")).intValue();
        assertTrue(remaining > 0 && remaining <= 120, "Countdown must reflect active draw timer: " + remaining);
        // During countdown, button is disabled in UI (Android button state y=6)
    }

    // ── Test 2: Android Collect timing - countdown expired unlocks Receive ─────
    @Test
    public void test02_CollectTimingUnlockedAfterCountdown() throws InterruptedException {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-c2", 0, 90002, 100002L, 0, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");
        Thread.sleep(15); // ensure countdown reaches 0

        // In Android, when drawCountdown <= 0, button transitions to state y=7 ("Receive" enabled)
        assertTrue(ev.isExpired() || ev.getRemainingSeconds() <= 0);
    }

    // ── Test 3: Receive click does not equate to confirmed winning ─────────────
    @Test
    public void test03_ReceiveClickDoesNotEquateToConfirmedWinning() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-c3", 0, 90003, 100003L, 300, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");

        // Action opened
        Map<String, Object> actionRes = service.recordConditionActionOpened("evt-v64-c3", "acc-1", "COLLECT");
        assertTrue((Boolean) actionRes.get("success"));
        assertFalse((Boolean) actionRes.get("participationConfirmed"),
                "Opening or clicking Collect must NOT mark participationConfirmed");
        assertNull(ev.getDrawResult(), "Draw result must remain null until authoritative draw event");
        assertNull(ev.getVerifiedReward(), "Reward must remain null until verified");
    }

    // ── Test 4: Password workflow preserves authentic passkey ─────────────────
    @Test
    public void test04_PasswordWorkflowPreservesAuthenticPasskey() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-p1", 3, 90004, 100004L, 300, "V64_SECRET");
        service.reconcileEvents(List.of(ev), "V64_TEST");

        Map<String, Object> inRoom = service.getInRoomLottery(100004L, "evt-v64-p1", "acc-1", null);
        assertEquals("V64_SECRET", inRoom.get("passkey"), "Passkey must match genuine Linkd event");
        assertEquals("PASSWORD", ((Map<?, ?>) inRoom.get("dialogSpec")).get("actionRequired"));

        // Finish condition packet serialization with passkey
        Map<String, Object> finishRes = service.finishCondition("evt-v64-p1", "acc-1", 3, "V64_SECRET", false, null);
        // LEGACY-QA (V72 truthfulness): 6-arg overload => wasActuallyTransmitted=false; nothing reached BIGO, so
        // LotteryService.finishCondition reports REQUEST_PREPARED / NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED (~L2457-2471).
        assertEquals("REQUEST_PREPARED", finishRes.get("participationStatus"));
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", finishRes.get("errorCode"));
        assertFalse((Boolean) finishRes.get("requestTransmitted"));
        assertFalse((Boolean) finishRes.get("participationConfirmed"));
        assertNotNull(finishRes.get("framedPacketBase64"));
    }

    // ── Test 5: Password chat URL does not mark task completed ────────────────
    @Test
    public void test05_PasswordChatUrlDoesNotMarkTaskCompleted() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-p2", 3, 90005, 100005L, 300, "WINNER");
        service.reconcileEvents(List.of(ev), "V64_TEST");

        Map<String, Object> actionRes = service.recordConditionActionOpened("evt-v64-p2", "acc-1", "PASSWORD_OPENED");
        assertTrue((Boolean) actionRes.get("success"));
        assertFalse((Boolean) actionRes.get("participationConfirmed"));
        assertEquals("CONDITION_ACTION_OPENED", actionRes.get("participationStatus"));
    }

    // ── Test 6: Share condition generates correct shareRoom byte ──────────────
    @Test
    public void test06_ShareConditionGeneratesCorrectShareRoomByte() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-s1", 2, 90006, 100006L, 300, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");

        Map<String, Object> inRoom = service.getInRoomLottery(100006L, "evt-v64-s1", "acc-1", null);
        assertEquals("SHARE", ((Map<?, ?>) inRoom.get("dialogSpec")).get("actionRequired"));
        assertTrue(String.valueOf(inRoom.get("officialWebRoomUrl")).contains("90006"));

        // Serialize with shareRoom=true
        Map<String, Object> finishRes = service.finishCondition("evt-v64-s1", "acc-1", 2, "", true, null);
        // LEGACY-QA (V72 truthfulness): 6-arg overload => wasActuallyTransmitted=false; nothing reached BIGO, so
        // LotteryService.finishCondition reports REQUEST_PREPARED / NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED (~L2457-2471).
        assertEquals("REQUEST_PREPARED", finishRes.get("participationStatus"));
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", finishRes.get("errorCode"));
        assertFalse((Boolean) finishRes.get("requestTransmitted"));
        assertFalse((Boolean) finishRes.get("participationConfirmed"));
        assertEquals(PCS_RoomLotteryFinishCondReq.URI, finishRes.get("marshalledUri"));
    }

    // ── Test 7: Share action opened distinguished from completion ─────────────
    @Test
    public void test07_ShareActionOpenedDistinguishedFromCompletion() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-s2", 2, 90007, 100007L, 300, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");

        Map<String, Object> actionRes = service.recordConditionActionOpened("evt-v64-s2", "acc-1", "SHARE_OPENED");
        assertEquals("CONDITION_ACTION_OPENED", actionRes.get("participationStatus"));
        assertFalse((Boolean) actionRes.get("participationConfirmed"));
        assertFalse((Boolean) actionRes.get("roomEntryMarksParticipation"));
    }

    // ── Test 8: Gift condition strictly skipped without diamond transactions ──
    @Test
    public void test08_GiftConditionStrictlySkippedWithoutDiamondTransactions() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-g1", 1, 90008, 100008L, 300, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");

        // Action opened returns SKIPPED_GIFT_CONDITION
        Map<String, Object> actionRes = service.recordConditionActionOpened("evt-v64-g1", "acc-1", "GIFT");
        assertFalse((Boolean) actionRes.get("success"));
        assertEquals("SKIPPED_GIFT_CONDITION", actionRes.get("reason"));

        // Finish condition returns SKIPPED_GIFT_CONDITION
        Map<String, Object> finishRes = service.finishCondition("evt-v64-g1", "acc-1", 1, "", false, null);
        assertFalse((Boolean) finishRes.get("success"));
        assertEquals("SKIPPED_GIFT_CONDITION", finishRes.get("errorCode"));
        assertFalse((Boolean) finishRes.get("participationConfirmed"));
    }

    // ── Test 9: Gift limitation does not affect other conditions ───────────────
    @Test
    public void test09_GiftLimitationDoesNotAffectOtherConditions() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent giftEv = buildEvent("evt-v64-g2", 1, 90009, 100009L, 300, null);
        LotteryService.VerifiedLotteryEvent passEv = buildEvent("evt-v64-p3", 3, 90010, 100010L, 300, "HELLO");
        service.reconcileEvents(List.of(giftEv, passEv), "V64_TEST");

        // Gift is skipped
        assertFalse(LotteryService.isConditionSupported(1));
        // Password is fully supported
        assertTrue(LotteryService.isConditionSupported(3));
        Map<String, Object> passAction = service.recordConditionActionOpened("evt-v64-p3", "acc-1", "PASSWORD_OPENED");
        assertTrue((Boolean) passAction.get("success"));
    }

    // ── Test 10: Multi-account isolation preserves independent records ─────────
    @Test
    public void test10_MultiAccountIsolationPreservesIndependentRecords() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-m1", 3, 90011, 100011L, 300, "PASS");
        service.reconcileEvents(List.of(ev), "V64_TEST");

        // User A enters
        service.finishCondition("evt-v64-m1", "account_A", 3, "PASS", false, null);
        ParticipationRecord recA = service.getParticipationRecord("account_A", "evt-v64-m1");
        assertNotNull(recA);
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, recA.getState());

        // User B has not entered
        ParticipationRecord recB = service.getParticipationRecord("account_B", "evt-v64-m1");
        assertNull(recB, "Account B must not have record from Account A's action");
    }

    // ── Test 11: Authoritative server confirmation transitions to confirmed ────
    @Test
    public void test11_AuthoritativeServerConfirmationTransitionsToConfirmed() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-auth1", 3, 90012, 100012L, 300, "KEY");
        service.reconcileEvents(List.of(ev), "V64_TEST");

        // Server returns resCode=200
        Map<String, Object> finishRes = service.finishCondition("evt-v64-auth1", "acc-1", 3, "KEY", false, 200);
        assertTrue((Boolean) finishRes.get("success"));
        assertEquals("PARTICIPATION_CONFIRMED", finishRes.get("participationStatus"));
        assertTrue((Boolean) finishRes.get("participationConfirmed"));

        ParticipationRecord rec = service.getParticipationRecord("acc-1", "evt-v64-auth1");
        // LEGACY-QA (V121): on upstream resCode=200 LotteryService.finishCondition advances PARTICIPATION_CONFIRMED ->
        // WAITING_FOR_DRAW while the draw has not fired (~L2376-2385). WAITING_FOR_DRAW is only reachable via
        // PARTICIPATION_CONFIRMED, so this still proves an authoritative confirmation happened.
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().startsWith("PCS_RoomLotteryFinishCondRes (URI 336879)"));
        assertTrue(rec.isRequestTransmitted());
    }

    // ── Test 12: Draw completion separated from reward verification ────────────
    @Test
    public void test12_DrawCompletionSeparatedFromRewardVerification() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-draw1", 0, 90013, 100013L, 300, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");

        // Set draw result without personal reward
        service.recordDrawResult("evt-v64-draw1", "DRAWN", List.of("519501595", "600000001"), null);
        assertEquals("DRAWN", ev.getDrawResult());
        assertNull(ev.getVerifiedReward(), "Verified reward must remain null if user was not rewarded");

        // Now record reward explicitly
        service.recordDrawResult("evt-v64-draw1", "DRAWN", List.of("519501595"), "500 Diamonds");
        assertEquals("500 Diamonds", ev.getVerifiedReward());
    }

    // ── Test 13: Live session status reflects current capabilities ─────────────
    @Test
    public void test13_LiveSessionStatusReflectsCurrentCapabilities() {
        LotteryService service = createService();
        Map<String, Object> status = service.getSessionAuthorizationStatus();
        assertNotNull(status);
        assertTrue(status.containsKey("lbsAuthStatus"));
        assertTrue(status.containsKey("linkdAuthStatus"));
        assertTrue(status.containsKey("directoryAuthorized"));
        assertTrue(status.containsKey("supportedConditions"));
        assertTrue(status.containsKey("skippedConditions"));

        // Must not contain stale 527 error
        assertFalse(String.valueOf(status.get("linkdAuthStatus")).contains("527"));
    }

    // ── Test 14: Room entry strictly preserves unconfirmed participation ───────
    @Test
    public void test14_RoomEntryStrictlyPreservesUnconfirmedParticipation() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-room1", 3, 90014, 100014L, 300, "P123");
        service.reconcileEvents(List.of(ev), "V64_TEST");

        Map<String, Object> roomData = service.getInRoomLottery(100014L, "evt-v64-room1", "acc-new", null);
        assertFalse((Boolean) roomData.get("serverConfirmed"));
        assertFalse((Boolean) roomData.get("roomEntryMarksParticipation"));
        assertEquals("NOT_SUBMITTED", roomData.get("participationStatus"));
    }

    // ── Test 15: Expired event prevents participation attempt ──────────────────
    @Test
    public void test15_ExpiredEventPreventsParticipationAttempt() throws InterruptedException {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("evt-v64-exp1", 0, 90015, 100015L, 0, null);
        service.reconcileEvents(List.of(ev), "V64_TEST");
        Thread.sleep(15);

        Map<String, Object> finishRes = service.finishCondition("evt-v64-exp1", "acc-1", 0, "", false, null);
        assertFalse((Boolean) finishRes.get("success"));
        assertTrue("EVENT_EXPIRED".equals(finishRes.get("errorCode")) || "EVENT_NOT_FOUND".equals(finishRes.get("errorCode")));
        assertFalse((Boolean) finishRes.get("participationConfirmed"));
    }
}
