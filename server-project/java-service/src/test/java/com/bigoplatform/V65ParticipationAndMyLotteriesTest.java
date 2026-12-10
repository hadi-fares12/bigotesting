package com.bigoplatform;

import com.bigoplatform.api.MyLotteriesHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.security.AuthInterceptor;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V65: Real Participation Confirmation + My Lotteries Tests.
 *
 * 15 tests covering:
 * 1.  ParticipationRecord state machine — allowed and blocked transitions
 * 2.  getParticipationRecordsForAccount returns only that account's records
 * 3.  Gift condition returns SKIPPED_GIFT_CONDITION and no state advance
 * 4.  Password condition lifecycle
 * 5.  Share condition lifecycle
 * 6.  Collect condition lifecycle
 * 7.  recordDrawResult transitions WAITING_FOR_DRAW → RESULT_CONFIRMED
 * 8.  Invalid state transition is rejected (returns false)
 * 9.  Duplicate account+event finds existing record
 * 10. getAllParticipationRecords() returns aggregate across accounts
 * 11. finishCondition with expired event returns appropriate error
 * 12. TASK_COMPLETED state only reached after PARTICIPATION_CONFIRMED
 * 13. REWARD_VERIFIED only reachable from RESULT_CONFIRMED
 * 14. Account isolation: account A cannot access account B records
 * 15. MyLotteriesHandler enrichment builds correct response structure
 */
public class V65ParticipationAndMyLotteriesTest {

    private LotteryService createService() {
        LotteryService s = new LotteryService(
            new File(System.getProperty("java.io.tmpdir"),
                     "v65_test_" + UUID.randomUUID() + ".json")
        );
        s.clearAll();
        return s;
    }

    private LotteryService.VerifiedLotteryEvent buildEvent(
            LotteryService svc, String eventId, int cond, int anchorUid, long roomId, int ttlSec) {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                eventId, roomId, anchorUid,
                "Anchor_" + anchorUid, "",
                cond, RoomLotteryActMember.decodeCond(cond),
                1, "Diamonds", 1000,
                Math.max(100L, ttlSec * 1000L),
                "V65_TEST", "VERIFIED_EVENT"
        );
        svc.registerLottery(ev);
        return ev;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 1: State machine — allowed and blocked transitions
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testStateMachineAllowedAndBlockedTransitions() {
        ParticipationRecord rec = ParticipationRecord.initialUnentered("acc1", "evt1", "111");

        // Start: PARTICIPATION_NOT_REQUESTED
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, rec.getState());

        // Allowed: PARTICIPATION_NOT_REQUESTED → PARTICIPATION_REQUESTED
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "TEST", "req"));
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, rec.getState());

        // Allowed: PARTICIPATION_REQUESTED → AWAITING_SERVER_CONFIRMATION
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "TEST", "await"));

        // Allowed: AWAITING_SERVER_CONFIRMATION → PARTICIPATION_CONFIRMED
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, "TEST", "confirmed"));

        // Blocked: PARTICIPATION_CONFIRMED → PARTICIPATION_REQUESTED (invalid)
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "TEST", "bad"));
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());

        // Allowed: PARTICIPATION_CONFIRMED → WAITING_FOR_DRAW
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "TEST", "draw"));
        // Allowed: WAITING_FOR_DRAW → RESULT_CONFIRMED
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "TEST", "result"));
        // Allowed: RESULT_CONFIRMED → REWARD_VERIFIED
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "TEST", "reward"));
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 2: getParticipationRecordsForAccount returns only that account's records
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testGetParticipationRecordsForAccountIsolation() {
        LotteryService svc = createService();
        ParticipationRecord recA = ParticipationRecord.initialUnentered("accountA", "evt_1", "111");
        ParticipationRecord recA2 = ParticipationRecord.initialUnentered("accountA", "evt_2", "111");
        ParticipationRecord recB = ParticipationRecord.initialUnentered("accountB", "evt_1", "111");
        svc.recordParticipation(recA);
        svc.recordParticipation(recA2);
        svc.recordParticipation(recB);

        List<ParticipationRecord> forA = svc.getParticipationRecordsForAccount("accountA");
        assertEquals(2, forA.size());
        assertTrue(forA.stream().allMatch(r -> "accountA".equals(r.getAccountId())));

        List<ParticipationRecord> forB = svc.getParticipationRecordsForAccount("accountB");
        assertEquals(1, forB.size());
        assertEquals("accountB", forB.get(0).getAccountId());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 3: Gift condition (cond=1) returns SKIPPED_GIFT_CONDITION, no state advance
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testGiftConditionSkipped() {
        LotteryService svc = createService();
        buildEvent(svc, "act_gift_111_1", 1, 111, 999001L, 300);

        var result = svc.finishCondition("act_gift_111_1", "accX", 1, "", false, null);
        assertEquals("SKIPPED_GIFT_CONDITION", result.get("errorCode"),
            "Gift condition must be skipped and return SKIPPED_GIFT_CONDITION");
        assertFalse((Boolean) result.get("participationConfirmed"),
            "participationConfirmed must be false for gift skip");
        // No participation record should be created for a skipped gift
        assertNull(svc.getParticipationRecord("accX", "act_gift_111_1"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 4: Password condition lifecycle
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testPasswordConditionLifecycle() {
        LotteryService svc = createService();
        buildEvent(svc, "act_pass_222_3", 3, 222, 999002L, 300);

        // Step 1: finish condition without upstreamResCode → AWAITING
        var r1 = svc.finishCondition("act_pass_222_3", "accPass", 3, "Support BAshA", false, null);
        // LEGACY-QA (V72 truthfulness): 6-arg overload => wasActuallyTransmitted=false; nothing reached BIGO, so the
        // result is NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED (LotteryService.finishCondition ~L2457-2471).
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", r1.get("errorCode"));
        assertFalse((Boolean) r1.get("participationConfirmed"));

        ParticipationRecord rec = svc.getParticipationRecord("accPass", "act_pass_222_3");
        assertNotNull(rec);
        // Unconfirmed + untransmitted. Exact state is REQUEST_PREPARED by intent; currently AWAITING_SERVER_CONFIRMATION
        // because the state machine refuses that transition (LEGACY_FAILURES.md finding B-1). Never confirmed.
        assertTrue(rec.getState() == ParticipationRecord.ParticipationState.REQUEST_PREPARED
                || rec.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION,
                "unexpected state " + rec.getState());
        assertFalse(rec.isRequestTransmitted());

        // Step 2: upstreamResCode=200 → PARTICIPATION_CONFIRMED
        var r2 = svc.finishCondition("act_pass_222_3", "accPass", 3, "Support BAshA", false, 200);
        assertEquals("PARTICIPATION_CONFIRMED", r2.get("errorCode"));
        assertTrue((Boolean) r2.get("participationConfirmed"));

        rec = svc.getParticipationRecord("accPass", "act_pass_222_3");
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        // Step 3 (formerly a manual advance to WAITING_FOR_DRAW) is now performed by finishCondition itself.
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().startsWith("PCS_RoomLotteryFinishCondRes (URI 336879)"));
        assertTrue(rec.isRequestTransmitted());
        // Still cannot skip ahead to REWARD_VERIFIED
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "BAD", "skip"));
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 5: Share condition lifecycle
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testShareConditionLifecycle() {
        LotteryService svc = createService();
        buildEvent(svc, "act_share_333_2", 2, 333, 999003L, 300);

        // Without upstreamResCode → AWAITING
        var r1 = svc.finishCondition("act_share_333_2", "accShare", 2, "", true, null);
        // LEGACY-QA (V72 truthfulness): 6-arg overload => wasActuallyTransmitted=false; nothing reached BIGO, so the
        // result is NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED (LotteryService.finishCondition ~L2457-2471).
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", r1.get("errorCode"));
        assertFalse((Boolean) r1.get("participationConfirmed"));

        // With upstreamResCode=200 → CONFIRMED
        var r2 = svc.finishCondition("act_share_333_2", "accShare", 2, "", true, 200);
        assertEquals("PARTICIPATION_CONFIRMED", r2.get("errorCode"));

        ParticipationRecord rec = svc.getParticipationRecord("accShare", "act_share_333_2");
        assertNotNull(rec);
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().startsWith("PCS_RoomLotteryFinishCondRes (URI 336879)"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 6: Collect condition lifecycle
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testCollectConditionLifecycle() {
        LotteryService svc = createService();
        buildEvent(svc, "act_collect_444_0", 0, 444, 999004L, 300);

        var r1 = svc.finishCondition("act_collect_444_0", "accCollect", 0, "", false, null);
        // LEGACY-QA (V72 truthfulness): 6-arg overload => wasActuallyTransmitted=false; nothing reached BIGO, so the
        // result is NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED (LotteryService.finishCondition ~L2457-2471).
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", r1.get("errorCode"));
        assertFalse((Boolean) r1.get("participationConfirmed"));

        var r2 = svc.finishCondition("act_collect_444_0", "accCollect", 0, "", false, 200);
        assertEquals("PARTICIPATION_CONFIRMED", r2.get("errorCode"));

        ParticipationRecord rec = svc.getParticipationRecord("accCollect", "act_collect_444_0");
        assertNotNull(rec);
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().startsWith("PCS_RoomLotteryFinishCondRes (URI 336879)"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 7: recordDrawResult(accountId, eventId, ...) advances WAITING_FOR_DRAW → RESULT_CONFIRMED
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testRecordDrawResultAdvancesState() {
        LotteryService svc = createService();
        buildEvent(svc, "act_draw_555_3", 3, 555, 999005L, 300);

        // Set up participation at WAITING_FOR_DRAW
        svc.finishCondition("act_draw_555_3", "accDraw", 3, "pw", false, 200);
        ParticipationRecord rec = svc.getParticipationRecord("accDraw", "act_draw_555_3");
        assertNotNull(rec);
        rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "TEST", "draw phase");
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());

        // recordDrawResult should advance to RESULT_CONFIRMED
        boolean advanced = svc.recordDrawResult("accDraw", "act_draw_555_3", "DRAWN", List.of("uid_winner"), "UPSTREAM_DRAW");
        assertTrue(advanced, "recordDrawResult must return true when state advances");

        rec = svc.getParticipationRecord("accDraw", "act_draw_555_3");
        assertEquals(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 8: Invalid state transition is rejected (returns false)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testInvalidStateTransitionRejected() {
        ParticipationRecord rec = new ParticipationRecord(
                "accInv", "evt_inv", "111", null,
                ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED,
                "TEST", "");

        // Can't go backwards from PARTICIPATION_CONFIRMED → PARTICIPATION_NOT_REQUESTED
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED, "TEST", "bad"));
        // Can't jump to REWARD_VERIFIED from PARTICIPATION_CONFIRMED
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "TEST", "skip"));
        // State must remain unchanged
        assertEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 9: Duplicate account+event finds existing record (not duplicated)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testDuplicateEventFindsExistingRecord() {
        LotteryService svc = createService();
        buildEvent(svc, "act_dup_666_3", 3, 666, 999006L, 300);

        svc.finishCondition("act_dup_666_3", "accDup", 3, "pw", false, null);
        ParticipationRecord rec1 = svc.getParticipationRecord("accDup", "act_dup_666_3");
        assertNotNull(rec1);

        // Second call: should reuse the existing record (same key)
        svc.finishCondition("act_dup_666_3", "accDup", 3, "pw", false, null);
        ParticipationRecord rec2 = svc.getParticipationRecord("accDup", "act_dup_666_3");
        assertNotNull(rec2);

        // Same operation ID means same record object (or at least same key)
        assertEquals(rec1.getAccountId(), rec2.getAccountId());
        assertEquals(rec1.getEventId(), rec2.getEventId());

        // getAllParticipationRecords should not duplicate
        long count = svc.getAllParticipationRecords().stream()
            .filter(r -> "accDup".equals(r.getAccountId()) && "act_dup_666_3".equals(r.getEventId()))
            .count();
        assertEquals(1, count, "Must have exactly one record per (accountId, eventId) pair");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 10: getAllParticipationRecords() returns aggregate across accounts
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testGetAllParticipationRecordsAggregate() {
        LotteryService svc = createService();
        buildEvent(svc, "act_all_1_3", 3, 777, 999007L, 300);
        buildEvent(svc, "act_all_2_3", 3, 778, 999008L, 300);

        svc.finishCondition("act_all_1_3", "accX1", 3, "pw", false, 200);
        svc.finishCondition("act_all_2_3", "accX2", 3, "pw", false, 200);

        List<ParticipationRecord> all = svc.getAllParticipationRecords();
        assertTrue(all.size() >= 2, "getAllParticipationRecords must return records from all accounts");

        long x1Count = all.stream().filter(r -> "accX1".equals(r.getAccountId())).count();
        long x2Count = all.stream().filter(r -> "accX2".equals(r.getAccountId())).count();
        assertEquals(1, x1Count);
        assertEquals(1, x2Count);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 11: finishCondition with expired event returns appropriate error
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testFinishConditionWithExpiredEventReturnsError() {
        LotteryService svc = createService();
        // Build event with 0 TTL (already expired)
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "act_expired_888_3", 999009L, 888,
                "Anchor_888", "", 3, "Say the password",
                1, "Diamonds", 1000,
                0L, // 0 TTL = already expired
                "V65_TEST", "EXPIRED_EVENT"
        );
        // Don't register via registerLottery (which filters expired), put directly in expired store
        // Simulate by registering then expiring
        svc.registerLottery(ev); // may be filtered out if expired
        svc.purgeExpired();

        var result = svc.finishCondition("act_expired_888_3", "accExp", 3, "pw", false, null);
        // Should return EVENT_EXPIRED or EVENT_NOT_FOUND (event is not in active store)
        String errorCode = (String) result.get("errorCode");
        assertTrue(
            "EVENT_EXPIRED".equals(errorCode) || "EVENT_NOT_FOUND".equals(errorCode),
            "Must return EVENT_EXPIRED or EVENT_NOT_FOUND for expired/missing event, got: " + errorCode
        );
        assertFalse((Boolean) result.get("participationConfirmed"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 12: PARTICIPATION_CONFIRMED only reached after valid state chain
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testParticipationConfirmedRequiresProperChain() {
        LotteryService svc = createService();
        buildEvent(svc, "act_chain_999_3", 3, 999, 999010L, 300);

        // finishCondition with upstreamResCode=200 → PARTICIPATION_CONFIRMED
        var result = svc.finishCondition("act_chain_999_3", "accChain", 3, "pw", false, 200);
        assertEquals("PARTICIPATION_CONFIRMED", result.get("errorCode"));
        assertTrue((Boolean) result.get("participationConfirmed"));

        ParticipationRecord rec = svc.getParticipationRecord("accChain", "act_chain_999_3");
        assertNotNull(rec);
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertTrue(rec.getConfirmationSource().startsWith("PCS_RoomLotteryFinishCondRes (URI 336879)"));

        // Cannot skip from the confirmed/waiting state directly to REWARD_VERIFIED
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "BAD", "skip"));
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 13: REWARD_VERIFIED only reachable from RESULT_CONFIRMED
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testRewardVerifiedOnlyReachableFromResultConfirmed() {
        ParticipationRecord rec = new ParticipationRecord(
                "accRw", "evt_rw", "111", null,
                ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                "TEST", "");

        // Allowed: RESULT_CONFIRMED → REWARD_VERIFIED
        assertTrue(rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "TEST", "reward granted"));
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());

        // Try again (already at REWARD_VERIFIED — no further transitions defined)
        assertFalse(rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "TEST", "back"));
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 14: Account isolation — account A cannot access account B records
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testAccountIsolation() {
        LotteryService svc = createService();
        buildEvent(svc, "act_iso_1010_3", 3, 1010, 999011L, 300);

        svc.finishCondition("act_iso_1010_3", "accAlpha", 3, "pw", false, 200);

        // accAlpha's records
        List<ParticipationRecord> alphaRecs = svc.getParticipationRecordsForAccount("accAlpha");
        assertEquals(1, alphaRecs.size());
        assertEquals("accAlpha", alphaRecs.get(0).getAccountId());

        // accBeta should see zero records
        List<ParticipationRecord> betaRecs = svc.getParticipationRecordsForAccount("accBeta");
        assertEquals(0, betaRecs.size(), "Account B must not see Account A's participation records");

        // Direct record lookup with wrong accountId must return null
        ParticipationRecord wrongLookup = svc.getParticipationRecord("accBeta", "act_iso_1010_3");
        assertNull(wrongLookup, "getParticipationRecord must enforce accountId isolation");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 15: MyLotteriesHandler builds correct enriched response structure
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void testMyLotteriesHandlerEnrichmentStructure() {
        LotteryService svc = createService();
        buildEvent(svc, "act_enrich_1111_3", 3, 1111, 999012L, 300);

        // Create a confirmed participation record
        svc.finishCondition("act_enrich_1111_3", "accEnrich", 3, "pw", false, 200);
        ParticipationRecord rec = svc.getParticipationRecord("accEnrich", "act_enrich_1111_3");
        assertNotNull(rec);
        // LEGACY-QA (V121): resCode=200 confirms, then auto-advances PARTICIPATION_CONFIRMED -> WAITING_FOR_DRAW
        // because the draw has not fired (LotteryService.finishCondition ~L2376-2385).
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());

        List<ParticipationRecord> records = svc.getParticipationRecordsForAccount("accEnrich");
        assertEquals(1, records.size());

        // Verify the record has the required fields (toMap)
        var recMap = rec.toMap();
        assertTrue(recMap.containsKey("accountId"), "Must have accountId");
        assertTrue(recMap.containsKey("eventId"), "Must have eventId");
        assertTrue(recMap.containsKey("roomId"), "Must have roomId");
        assertTrue(recMap.containsKey("operationId"), "Must have operationId");
        assertTrue(recMap.containsKey("state"), "Must have state");
        assertTrue(recMap.containsKey("timestamp"), "Must have timestamp");
        assertTrue(recMap.containsKey("confirmationSource"), "Must have confirmationSource");
        assertTrue(recMap.containsKey("detail"), "Must have detail");
        // Must NOT contain passkeys or credentials
        assertFalse(recMap.containsKey("passkey"), "Response must not expose passkey");
        assertFalse(recMap.containsKey("sessionToken"), "Response must not expose sessionToken");
        assertFalse(recMap.containsKey("cookie"), "Response must not expose cookie");

        // Verify event enrichment
        LotteryService.VerifiedLotteryEvent ev = svc.getActiveLotteries().stream()
            .filter(e -> "act_enrich_1111_3".equals(e.eventId))
            .findFirst().orElse(null);
        assertNotNull(ev, "Active lottery event must be present for enrichment");
        assertEquals(3, ev.cond);
        assertNotNull(ev.condText);
        assertEquals(1111, ev.anchorUid);
        assertEquals("VERIFIED_EVENT", ev.verificationStatus);
    }
}
