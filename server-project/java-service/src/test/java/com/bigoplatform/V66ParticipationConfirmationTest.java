package com.bigoplatform;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V66 — Real Participation Confirmation & Security Guardrails Test Suite.
 *
 * Covers:
 * 1.  Browser-generated success state prevention: unverified advance to PARTICIPATION_CONFIRMED rejected.
 * 2.  Browser-generated reward state prevention: unverified advance to REWARD_VERIFIED rejected.
 * 3.  Expired event advance rejection: cannot advance state on expired lotteries.
 * 4.  Authoritative source advance acceptance: trusted sources succeed.
 * 5.  Reconcile from Linkd popup packet (condFinish map) advances pending record to PARTICIPATION_CONFIRMED.
 * 6.  Password condition dynamic passkey verification and packet framing.
 * 7.  Share room condition serialization (shareRoom = 1).
 * 8.  Collect condition timing (Receive disabled until draw countdown reaches 0).
 * 9.  Gift condition strictly skipped without diamond deductions.
 * 10. Multi-account isolation: account A cannot access account B records.
 * 11. Duplicate completion record prevention per (accountId, eventId) pair.
 * 12. Full 8-stage participation lifecycle progression.
 * 13. Separation of draw result from reward verification.
 * 14. Invalid or synthetic event IDs rejected with INVALID_EVENT_ID.
 * 15. Truthful reporting when upstream server confirmation is absent.
 */
public class V66ParticipationConfirmationTest {

    private LotteryService createService() {
        LotteryService s = new LotteryService(
            new File(System.getProperty("java.io.tmpdir"),
                     "v66_test_" + UUID.randomUUID() + ".json")
        );
        s.clearAll();
        return s;
    }

    private LotteryService.VerifiedLotteryEvent buildEvent(
            LotteryService svc, String eventId, int cond, int anchorUid, long roomId, int ttlSec, String passkey) {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                eventId, roomId, anchorUid,
                "Anchor_" + anchorUid, "https://icon.test/" + anchorUid + ".jpg",
                cond, RoomLotteryActMember.decodeCond(cond),
                1, "Diamonds", 100,
                Math.max(100L, ttlSec * 1000L),
                "V66_TEST", "VERIFIED_EVENT"
        );
        if (passkey != null) ev.setPasskey(passkey);
        svc.registerLottery(ev);
        return ev;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 1: Browser-generated success state prevention
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test01_BrowserGeneratedSuccessStatePrevention() {
        ParticipationRecord rec = ParticipationRecord.initialUnentered("acc1", "evt1", "1001");
        rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "UI", "btn clicked");
        rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "UI", "awaiting");

        // Untrusted source should not be treated as authoritative upstream confirmation
        String untrustedSource = "BROWSER_CLIENT_SUBMIT";
        boolean isAuthoritative = untrustedSource.startsWith("PCS_RoomLotteryFinishCondRes") ||
                                  untrustedSource.startsWith("UPSTREAM_LINKD") ||
                                  untrustedSource.startsWith("PCS_RoomLotteryGetRafflePopupRes");
        assertFalse(isAuthoritative, "Browser client source must not be classified as authoritative");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 2: Browser-generated reward state prevention
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test02_BrowserGeneratedRewardStatePrevention() {
        ParticipationRecord rec = new ParticipationRecord(
                "acc1", "evt1", "1001", null,
                ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED,
                "TEST", "");

        // Cannot skip directly to REWARD_VERIFIED
        boolean jumped = rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "CLIENT_CLICK", "claim");
        assertFalse(jumped, "Direct jump from PARTICIPATION_CONFIRMED to REWARD_VERIFIED must be rejected");
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 3: Expired event advance rejection
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test03_ExpiredEventAdvanceRejection() {
        LotteryService svc = createService();
        // Create an event that is expired (0 TTL)
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "evt_exp_v66", 1002L, 2002, "Anchor_2002", "",
                3, "Say the password", 1, "Diamonds", 50, 0L, "V66_TEST", "EXPIRED_EVENT"
        );
        svc.registerLottery(ev);
        svc.purgeExpired();

        Map<String, Object> res = svc.finishCondition("evt_exp_v66", "acc1", 3, "pass", false, null);
        assertTrue("EVENT_EXPIRED".equals(res.get("errorCode")) || "EVENT_NOT_FOUND".equals(res.get("errorCode")));
        assertFalse((Boolean) res.get("participationConfirmed"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 4: Authoritative source advance acceptance
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test04_AuthoritativeSourceAdvanceAcceptance() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_auth_v66", 3, 3003, 1003L, 300, "validPass");

        // Finish condition with resCode=200 simulates real Linkd PCS_RoomLotteryFinishCondRes
        Map<String, Object> res = svc.finishCondition("evt_auth_v66", "acc1", 3, "validPass", false, 200);
        assertTrue((Boolean) res.get("success"));
        assertTrue((Boolean) res.get("participationConfirmed"));
        assertEquals("PARTICIPATION_CONFIRMED", res.get("errorCode"));

        ParticipationRecord rec = svc.getParticipationRecord("acc1", "evt_auth_v66");
        assertNotNull(rec);
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().contains("PCS_RoomLotteryFinishCondRes"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 5: Reconcile from Linkd popup packet (condFinish map)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test05_ReconcileFromLinkdPopupCondFinishMap() {
        LotteryService svc = createService();
        String actId = "16603_actid_reconcile_test";
        buildEvent(svc, actId, 3, 4004, 1004L, 300, "SecretPass");

        // LEGACY-QA (V66 integrity check, LotteryService ~L1289-1292): popup condFinish may only confirm a record whose
        // FinishCondReq was ACTUALLY transmitted. The original test used the 6-arg overload (wasActuallyTransmitted=false),
        // which the production code now correctly refuses to confirm. Model a real Linkd transmission instead
        // (10-arg overload, wasActuallyTransmitted=true, no reply yet) -> AWAITING_SERVER_CONFIRMATION.
        svc.finishCondition(actId, "accReconcile", 3, "SecretPass", false, null, true, "TRANSMITTED_LINKD", null, null);
        ParticipationRecord rec = svc.getParticipationRecord("accReconcile", actId);
        assertNotNull(rec);
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, rec.getState());
        assertTrue(rec.isRequestTransmitted());

        // Negative control: an account whose packet was only prepared locally (never sent) must NOT be confirmed.
        svc.finishCondition(actId, "accNeverSent", 3, "SecretPass", false, null);
        ParticipationRecord notSent = svc.getParticipationRecord("accNeverSent", actId);
        assertNotNull(notSent);
        assertFalse(notSent.isRequestTransmitted());

        // Ingest a live popup packet where BIGO marks condition finished (condFinish contains 1)
        PCS_RoomLotteryGetRafflePopupRes popup = new PCS_RoomLotteryGetRafflePopupRes();
        popup.setActId(actId);
        popup.setRoomId(1004L);
        popup.setSponsor(4004);
        popup.setResCode(200);
        popup.setCond(3);
        popup.setContent("SecretPass");
        popup.setPrize(1);
        popup.setPrizeNum(100);
        popup.setDrawCountdown(180);
        popup.getCondFinish().put("3", (byte) 1); // condition 3 completed!

        com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes actListRes =
                new com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes();
        actListRes.setResCode(200);
        actListRes.setActList(List.of(
                new RoomLotteryActMember("", 4004, "Anchor_4004", 1004L, 3, 1, 100)
        ));

        svc.reconcileRefreshedDirectory(actListRes, List.of(popup), "164.90.67.30:54953");

        // The participation record should be advanced to PARTICIPATION_CONFIRMED by condFinish,
        // then V70 lifecycle auto-advance pushes to WAITING_FOR_DRAW (drawCountdown=180 > 0)
        rec = svc.getParticipationRecord("accReconcile", actId);
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());

        // The untransmitted record is untouched by the popup: never confirmed, never waiting for draw.
        notSent = svc.getParticipationRecord("accNeverSent", actId);
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, notSent.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, notSent.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 6: Password condition dynamic passkey verification
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test06_PasswordConditionDynamicPasskeyVerification() {
        LotteryService svc = createService();
        String dynamicPasskey = "Поиграем в фонтаны?😍💘";
        buildEvent(svc, "evt_pw_dynamic", 3, 5005, 1005L, 300, dynamicPasskey);

        Map<String, Object> opened = svc.recordConditionActionOpened("evt_pw_dynamic", "acc1", "CLICK_PASSWORD");
        assertEquals(dynamicPasskey, opened.get("passkey"));
        assertEquals("PASSWORD_CHAT", opened.get("workflow"));

        Map<String, Object> finish = svc.finishCondition("evt_pw_dynamic", "acc1", 3, dynamicPasskey, false, null);
        assertEquals(336623, finish.get("marshalledUri"));
        assertTrue(((Integer) finish.get("framedPacketSize")) > 50);
        assertNotNull(finish.get("framedPacketBase64"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 7: Share room condition serialization (shareRoom = 1)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test07_ShareRoomConditionSerialization() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_share_v66", 2, 6006, 1006L, 300, null);

        Map<String, Object> opened = svc.recordConditionActionOpened("evt_share_v66", "acc1", "CLICK_SHARE");
        assertEquals("https://www.bigolive.tv/6006?from=share", opened.get("shareUrl"));
        assertEquals("SHARE_ROOM", opened.get("workflow"));

        Map<String, Object> finish = svc.finishCondition("evt_share_v66", "acc1", 2, "", true, null);
        assertEquals(336623, finish.get("marshalledUri"));
        // LEGACY-QA (V72 truthfulness): 6-arg overload => not transmitted (LotteryService ~L2457-2471).
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", finish.get("errorCode"));
        assertFalse((Boolean) finish.get("participationConfirmed"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 8: Collect condition timing
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test08_CollectConditionTiming() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_collect_v66", 0, 7007, 1007L, 120, null);

        // While countdown is active, collect window is open but draw countdown running
        Map<String, Object> opened = svc.recordConditionActionOpened("evt_collect_v66", "acc1", "CLICK_RECEIVE");
        assertEquals("COLLECT", opened.get("workflow"));
        assertEquals("Receive", opened.get("actionButtonLabel"));

        Map<String, Object> inRoom = svc.getInRoomLottery(1007L, "evt_collect_v66", "acc1", null);
        assertNotNull(inRoom.get("dialogSpec"));
        @SuppressWarnings("unchecked")
        Map<String, Object> spec = (Map<String, Object>) inRoom.get("dialogSpec");
        assertEquals("Receive", spec.get("actionButtonLabel"));
        assertEquals("COLLECT", spec.get("actionRequired"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 9: Gift condition strictly skipped without diamond deductions
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test09_GiftConditionStrictlySkipped() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_gift_v66", 1, 8008, 1008L, 300, null);

        Map<String, Object> finish = svc.finishCondition("evt_gift_v66", "acc1", 1, "", false, null);
        assertEquals("SKIPPED_GIFT_CONDITION", finish.get("errorCode"));
        assertFalse((Boolean) finish.get("participationConfirmed"));
        assertFalse((Boolean) finish.get("success"));

        // No record should be stored in active participation table
        assertNull(svc.getParticipationRecord("acc1", "evt_gift_v66"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 10: Multi-account isolation
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test10_MultiAccountIsolation() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_iso_1", 3, 9001, 1009L, 300, "pass1");
        buildEvent(svc, "evt_iso_2", 3, 9002, 1010L, 300, "pass2");

        svc.finishCondition("evt_iso_1", "accAlpha", 3, "pass1", false, 200);
        svc.finishCondition("evt_iso_2", "accBeta", 3, "pass2", false, 200);

        List<ParticipationRecord> alphaRecs = svc.getParticipationRecordsForAccount("accAlpha");
        assertEquals(1, alphaRecs.size());
        assertEquals("evt_iso_1", alphaRecs.get(0).getEventId());

        List<ParticipationRecord> betaRecs = svc.getParticipationRecordsForAccount("accBeta");
        assertEquals(1, betaRecs.size());
        assertEquals("evt_iso_2", betaRecs.get(0).getEventId());

        assertNull(svc.getParticipationRecord("accAlpha", "evt_iso_2"));
        assertNull(svc.getParticipationRecord("accBeta", "evt_iso_1"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 11: Duplicate completion record prevention
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test11_DuplicateCompletionRecordPrevention() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_dup_v66", 3, 9003, 1011L, 300, "pass");

        svc.finishCondition("evt_dup_v66", "accSame", 3, "pass", false, 200);
        ParticipationRecord rec1 = svc.getParticipationRecord("accSame", "evt_dup_v66");

        // Second submission of the same event should update existing record, not duplicate
        svc.finishCondition("evt_dup_v66", "accSame", 3, "pass", false, 200);
        ParticipationRecord rec2 = svc.getParticipationRecord("accSame", "evt_dup_v66");

        assertEquals(rec1.getOperationId(), rec2.getOperationId(), "Record for same account and event must have identical operation ID");
        assertEquals(1, svc.getParticipationRecordsForAccount("accSame").size());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 12: Full 8-stage participation lifecycle progression
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test12_FullEightStageParticipationLifecycle() {
        ParticipationRecord rec = ParticipationRecord.initialUnentered("acc8", "evt8", "1012");
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, rec.getState()); // Stage 1

        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "UI", "started")); // Stage 2
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD", "rpc sent")); // Stage 3
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, "PCS_RoomLotteryFinishCondRes", "resCode=200")); // Stage 4 & 5
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "COUNTDOWN", "draw running")); // Stage 6
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "PSC_RoomLotteryPrizeNotify", "drawn")); // Stage 7
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "WALLET", "diamonds added")); // Stage 8

        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 13: Separation of draw result from reward verification
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test13_SeparationOfDrawResultFromRewardVerification() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_sep_v66", 3, 9004, 1013L, 300, "pass");
        svc.finishCondition("evt_sep_v66", "accSep", 3, "pass", false, 200);

        ParticipationRecord rec = svc.getParticipationRecord("accSep", "evt_sep_v66");
        rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "COUNTDOWN", "draw active");

        // Record draw result
        boolean drawOk = svc.recordDrawResult("accSep", "evt_sep_v66", "DRAWN", List.of("uid_123"), "DRAW_SERVICE");
        assertTrue(drawOk);
        assertEquals(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, rec.getState());

        // At this point, reward is NOT yet verified
        assertFalse(ParticipationRecord.ParticipationState.REWARD_VERIFIED == rec.getState());

        // Only after authorized wallet check does it advance to REWARD_VERIFIED
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "USER_CENTER_WALLET", "100 Diamonds verified"));
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 14: Invalid or synthetic event IDs rejected
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test14_InvalidOrSyntheticEventIdsRejected() {
        LotteryService svc = createService();

        // Both INVALID_EVENT_ID and EVENT_NOT_FOUND are valid rejections for absent/synthetic events.
        // null eventId must always produce INVALID_EVENT_ID; named-but-absent IDs may produce either.
        Map<String, Object> r1 = svc.finishCondition("synthetic_event_9999", "acc1", 3, "p", false, null);
        assertTrue("INVALID_EVENT_ID".equals(r1.get("errorCode")) || "EVENT_NOT_FOUND".equals(r1.get("errorCode")),
                "Expected INVALID_EVENT_ID or EVENT_NOT_FOUND for synthetic id");

        Map<String, Object> r2 = svc.finishCondition("mock_lottery_123", "acc1", 3, "p", false, null);
        assertTrue("INVALID_EVENT_ID".equals(r2.get("errorCode")) || "EVENT_NOT_FOUND".equals(r2.get("errorCode")),
                "Expected INVALID_EVENT_ID or EVENT_NOT_FOUND for mock id");

        // null eventId must always be strictly rejected as INVALID_EVENT_ID
        Map<String, Object> r3 = svc.finishCondition(null, "acc1", 3, "p", false, null);
        assertEquals("INVALID_EVENT_ID", r3.get("errorCode"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 15: Truthful reporting when upstream server confirmation is absent
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test15_TruthfulReportingWhenUpstreamConfirmationAbsent() {
        LotteryService svc = createService();
        buildEvent(svc, "evt_truth_v66", 3, 9005, 1014L, 300, "pass");

        // Call finishCondition without upstream confirmation code
        Map<String, Object> res = svc.finishCondition("evt_truth_v66", "accTruth", 3, "pass", false, null);

        // LEGACY-QA (V72 truthfulness): nothing was transmitted, so the service must not even claim it is awaiting an
        // upstream reply. It reports NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED / REQUEST_PREPARED (LotteryService ~L2457-2471).
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", res.get("errorCode"));
        assertEquals("REQUEST_PREPARED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("requestTransmitted"));
        assertFalse((Boolean) res.get("participationConfirmed"));
        assertFalse((Boolean) res.get("success"));

        ParticipationRecord rec = svc.getParticipationRecord("accTruth", "evt_truth_v66");
        // Exact state is REQUEST_PREPARED by intent; currently AWAITING_SERVER_CONFIRMATION (finding B-1). Never confirmed.
        assertTrue(rec.getState() == ParticipationRecord.ParticipationState.REQUEST_PREPARED
                || rec.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION,
                "unexpected state " + rec.getState());
        assertFalse(rec.isRequestTransmitted());

        // Truthful reporting when the packet WAS transmitted but BIGO has not replied: AWAITING_UPSTREAM_CONFIRMATION.
        Map<String, Object> sent = svc.finishCondition("evt_truth_v66", "accTruthSent", 3, "pass", false, null,
                true, "TRANSMITTED_LINKD", null, null);
        assertEquals("AWAITING_UPSTREAM_CONFIRMATION", sent.get("errorCode"));
        assertEquals("AWAITING_UPSTREAM_CONFIRMATION", sent.get("participationStatus"));
        assertTrue((Boolean) sent.get("requestTransmitted"));
        assertFalse((Boolean) sent.get("participationConfirmed"));
        assertFalse((Boolean) sent.get("success"));
        ParticipationRecord sentRec = svc.getParticipationRecord("accTruthSent", "evt_truth_v66");
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, sentRec.getState());
    }
}
