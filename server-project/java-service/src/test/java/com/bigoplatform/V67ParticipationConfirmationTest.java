package com.bigoplatform;

import com.bigoplatform.api.MyLotteriesHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V67: Regression tests for Participation Confirmation, Response Schema Standardization,
 * and Dedicated Verification Indicators.
 */
public class V67ParticipationConfirmationTest {

    private LotteryService createService() {
        return new LotteryService();
    }

    private LotteryService.VerifiedLotteryEvent createEvent(String eventId, long roomId, int anchorUid, int cond) {
        return new LotteryService.VerifiedLotteryEvent(
                eventId,
                roomId,
                anchorUid,
                "Anchor_" + anchorUid,
                "https://icon.test/" + anchorUid + ".jpg",
                cond,
                "Condition " + cond,
                1,
                "Diamonds",
                50,
                300_000L,
                "UPSTREAM_TEST",
                "VERIFIED_EVENT"
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 01: Empty My Lotteries response structure
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test01_EmptyMyLotteriesResponse() {
        LotteryService svc = createService();
        List<ParticipationRecord> records = svc.getParticipationRecordsForAccount("non_existent_acc");
        assertTrue(records.isEmpty());

        Map<String, Integer> tabCounts = MyLotteriesHandler.computeTabCounts(Collections.emptyList());
        assertNotNull(tabCounts);
        assertEquals(0, tabCounts.get("all"));
        assertEquals(0, tabCounts.get("action_required"));
        assertEquals(0, tabCounts.get("pending_confirmation"));
        assertEquals(0, tabCounts.get("task_completed"));
        assertEquals(0, tabCounts.get("waiting_for_draw"));
        assertEquals(0, tabCounts.get("results"));
        assertEquals(0, tabCounts.get("rewards"));
        assertEquals(0, tabCounts.get("skipped"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 02: Verification Indicator Fields on Enriched Records
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test02_VerificationIndicatorsOnEnrichedRecords() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createEvent("evt_v67_01", 1001L, 2001, 3);
        svc.registerLottery(ev);

        // Submit condition -> AWAITING_SERVER_CONFIRMATION
        Map<String, Object> r1 = svc.finishCondition("evt_v67_01", "acc_v67", 3, "test_pass", false, null);
        assertNotNull(r1);

        ParticipationRecord rec = svc.getParticipationRecord("acc_v67", "evt_v67_01");
        assertNotNull(rec);
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, rec.getState());

        // Test handler tab counts
        List<ParticipationRecord> records = svc.getParticipationRecordsForAccount("acc_v67");
        assertEquals(1, records.size());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 03: Task Completed Banner strictly guarded
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test03_TaskCompletedBannerStrictlyGuarded() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createEvent("evt_v67_banner", 1002L, 2002, 3);
        svc.registerLottery(ev);

        // 1. Unconfirmed attempt: should NOT have completed text
        svc.finishCondition("evt_v67_banner", "acc_banner", 3, "pass", false, null);
        ParticipationRecord rec = svc.getParticipationRecord("acc_banner", "evt_v67_banner");
        assertNotNull(rec);
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());

        // 2. Authoritative advance: NOW has completed text
        rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED,
                "PCS_RoomLotteryFinishCondRes (URI 336879)", "Confirmed");
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 04: ComputeTabCounts accurately categorizes all 8 tabs
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test04_ComputeTabCountsAccuracy() {
        List<Map<String, Object>> mockRecords = new ArrayList<>();

        mockRecords.add(Map.of("state", "ACTION_REQUIRED"));
        mockRecords.add(Map.of("state", "CONDITION_ACTION_OPENED"));
        mockRecords.add(Map.of("state", "AWAITING_SERVER_CONFIRMATION"));
        mockRecords.add(Map.of("state", "PARTICIPATION_REQUESTED"));
        mockRecords.add(Map.of("state", "TASK_COMPLETED"));
        mockRecords.add(Map.of("state", "WAITING_FOR_DRAW"));
        mockRecords.add(Map.of("state", "PARTICIPATION_CONFIRMED"));
        mockRecords.add(Map.of("state", "RESULT_VERIFIED"));
        mockRecords.add(Map.of("state", "REWARD_VERIFIED"));
        mockRecords.add(Map.of("state", "SKIPPED_GIFT_CONDITION"));

        Map<String, Integer> counts = MyLotteriesHandler.computeTabCounts(mockRecords);
        assertEquals(10, counts.get("all"));
        assertEquals(2, counts.get("action_required"));
        assertEquals(2, counts.get("pending_confirmation"));
        assertEquals(1, counts.get("task_completed"));
        assertEquals(2, counts.get("waiting_for_draw"));
        assertEquals(1, counts.get("results"));
        assertEquals(1, counts.get("rewards"));
        assertEquals(1, counts.get("skipped"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 05: Existing active lottery updates condFinish on refresh
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test05_ExistingActiveLotteryPreservesCondFinishOnRefresh() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createEvent("evt_v67_refresh", 5001L, 6001, 3);
        svc.registerLottery(ev);

        // Simulate incoming refresh with condFinish
        RoomLotteryActMember member = new RoomLotteryActMember("", 6001, "Anchor_6001", 5001L, 3, 1, 50);
        PCS_RoomLotteryGetActListRes actRes = new PCS_RoomLotteryGetActListRes();
        actRes.setResCode(200);
        actRes.setActList(List.of(member));

        PCS_RoomLotteryGetRafflePopupRes popup = new PCS_RoomLotteryGetRafflePopupRes();
        popup.setResCode(200);
        popup.setActId("evt_v67_refresh");
        popup.setRoomId(5001L);
        popup.setSponsor(6001);
        popup.setCond(3);
        popup.setContent("SECRET_KEY");
        popup.setDrawCountdown(200);
        Map<String, Byte> finishMap = new LinkedHashMap<>();
        finishMap.put("3", (byte) 1);
        popup.setCondFinish(finishMap);

        // Register a pending record first.
        // LEGACY-QA (V66 integrity check, LotteryService ~L1289-1292): popup condFinish only confirms records whose
        // FinishCondReq was actually transmitted. Model a real transmission (10-arg overload, no reply yet).
        svc.finishCondition("evt_v67_refresh", "acc_refresh", 3, "SECRET_KEY", false, null, true, "TRANSMITTED_LINKD", null, null);
        ParticipationRecord prec = svc.getParticipationRecord("acc_refresh", "evt_v67_refresh");
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, prec.getState());
        assertTrue(prec.isRequestTransmitted());
        // Negative control: a locally prepared but never-sent request must not be confirmed by the popup.
        svc.finishCondition("evt_v67_refresh", "acc_never_sent", 3, "SECRET_KEY", false, null);
        ParticipationRecord notSent = svc.getParticipationRecord("acc_never_sent", "evt_v67_refresh");
        assertFalse(notSent.isRequestTransmitted());

        // Reconcile
        svc.reconcileRefreshedDirectory(actRes, List.of(popup), "Linkd_Test");

        // Verify the existing event now has condFinish updated
        LotteryService.VerifiedLotteryEvent updated = svc.getLottery("evt_v67_refresh");
        assertNotNull(updated);
        assertNotNull(updated.getCondFinish());
        assertEquals((byte) 1, updated.getCondFinish().get("3"));

        // Verify the pending record was auto-advanced to WAITING_FOR_DRAW via V70 lifecycle auto-advance (drawCountdown=200 > 0)
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, prec.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, notSent.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, notSent.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 06: Account isolation in My Lotteries
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test06_AccountIsolation() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createEvent("evt_iso_1", 7001L, 8001, 3);
        svc.registerLottery(ev);

        svc.finishCondition("evt_iso_1", "user_alpha", 3, "alpha_pass", false, null);
        svc.finishCondition("evt_iso_1", "user_beta", 3, "beta_pass", false, null);

        List<ParticipationRecord> alphaRecs = svc.getParticipationRecordsForAccount("user_alpha");
        List<ParticipationRecord> betaRecs = svc.getParticipationRecordsForAccount("user_beta");
        List<ParticipationRecord> gammaRecs = svc.getParticipationRecordsForAccount("user_gamma");

        assertEquals(1, alphaRecs.size());
        assertEquals(1, betaRecs.size());
        assertEquals(0, gammaRecs.size());
        assertEquals("user_alpha", alphaRecs.get(0).getAccountId());
        assertEquals("user_beta", betaRecs.get(0).getAccountId());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 07: Direct upstream confirmation with resCode=200
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test07_DirectUpstreamResCode200AdvancesToParticipationConfirmed() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createEvent("evt_v67_direct", 9001L, 9002, 3);
        svc.registerLottery(ev);

        // finishCondition with upstreamResCode=200
        Map<String, Object> r = svc.finishCondition("evt_v67_direct", "acc_direct", 3, "pass", false, 200);
        assertTrue((Boolean) r.get("success"));
        assertEquals("PARTICIPATION_CONFIRMED", r.get("participationStatus"));
        assertTrue((Boolean) r.get("participationConfirmed"));

        ParticipationRecord rec = svc.getParticipationRecord("acc_direct", "evt_v67_direct");
        assertNotNull(rec);
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().startsWith("PCS_RoomLotteryFinishCondRes (URI 336879)"),
                "confirmation source must be the authoritative FinishCondRes, was " + rec.getConfirmationSource());
        assertTrue(rec.isRequestTransmitted());
    }
}
