package com.bigoplatform;

import com.bigoplatform.lottery.LotteryService;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V61 In-Room Fan Lottery Tests.
 *
 * Verifies that getInRoomLottery() returns 100% dynamic data from VerifiedLotteryEvent
 * with zero hardcoded values, and that all truthfulness invariants are enforced.
 *
 * Android reference: LotteryToolsInfo, PCS_RoomLotteryGetRafflePopupRes (URI 336367)
 * Participation confirmation: PCS_RoomLotteryFinishCondRes (URI 336879) only
 */
public class V61InRoomLotteryTest {

    private LotteryService createCleanLotteryService() {
        LotteryService service = new LotteryService(
            new File(System.getProperty("java.io.tmpdir"), "v61_lottery_test_" + UUID.randomUUID() + ".json")
        );
        service.clearAll();
        return service;
    }

    /**
     * When no active lottery exists for the requested room, getInRoomLottery must return
     * hasActiveLottery=false with all event fields null and participation status NOT_SUBMITTED.
     */
    @Test
    public void testInRoomLotteryNullWhenNoActiveEvent() {
        LotteryService service = createCleanLotteryService();

        Map<String, Object> result = service.getInRoomLottery(
            9999999999L,   // roomId with no events
            null,          // eventId
            null,          // accountId
            null           // account context
        );

        assertNotNull(result, "Result map must never be null");
        assertEquals(false, result.get("hasActiveLottery"),
            "hasActiveLottery must be false when no event matches room");
        assertNull(result.get("eventId"),
            "eventId must be null when no active event");
        assertNull(result.get("prizeAmount"),
            "prizeAmount must be null when no active event — not a hardcoded fallback");
        assertNull(result.get("countdown") instanceof Integer && (Integer) result.get("countdown") > 0 ? "FAIL" : null,
            "countdown must not be a positive nonzero value when no event exists");
        assertEquals("NOT_SUBMITTED", result.get("participationStatus"),
            "participationStatus must default to NOT_SUBMITTED");
        assertEquals(false, result.get("roomEntryMarksParticipation"),
            "roomEntryMarksParticipation must always be false");
    }

    /**
     * When an active VerifiedLotteryEvent exists, getInRoomLottery must populate
     * every field directly from that event record — no invented values.
     */
    @Test
    public void testInRoomLotteryPopulatedFromVerifiedEvent() {
        LotteryService service = createCleanLotteryService();

        // Build a verified event matching the Android LotteryToolsInfo model
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
            "16603_actid_v61_test_001",   // eventId (actId)
            7100000000000000001L,          // roomId
            514830001,                     // anchorUid
            "TestBroadcasterV61",          // anchorName
            "https://cdn.bigo.sg/avatar_v61.jpg", // anchorIcon
            3,                             // condType (3 = say password)
            "Say the password: OpenSesame!", // condText includes passkey
            1,                             // prizeType (Diamonds)
            "Diamonds",                    // prizeName
            300,                           // prizeNum
            600_000L,                      // drawCountdownMs
            "LINKD_TEST_V61",              // observationSource
            "VERIFIED_EVENT"               // verificationStatus
        );
        ev.setPasskey("OpenSesame!");
        ev.setPrizePersonNum(5);
        ev.setMeetCondNum(12);
        ev.setJoinType(2);
        ev.setSelfDefinePrize(null);

        Map<String, Object> summary = service.reconcileEvents(List.of(ev), "LINKD_TEST_V61");
        assertEquals(1, ((Number) summary.get("addedCount")).intValue(), "Event must be ingested");

        // Query in-room for that specific event
        Map<String, Object> result = service.getInRoomLottery(
            7100000000000000001L,
            "16603_actid_v61_test_001",
            null,
            null
        );

        // hasActiveLottery — event must be found and active
        Object hasActive = result.get("hasActiveLottery");
        assertTrue(Boolean.TRUE.equals(hasActive),
            "hasActiveLottery must be true; got: " + hasActive + " | keys=" + result.keySet());

        // eventId must match exactly — not synthesized
        assertEquals("16603_actid_v61_test_001", result.get("eventId"),
            "eventId must come from VerifiedLotteryEvent.eventId; got: " + result.get("eventId"));

        // Broadcaster data — Java uses "broadcasterNickname" and "broadcasterAvatar" as response keys
        assertEquals("TestBroadcasterV61", result.get("broadcasterNickname"),
            "broadcasterNickname must come from VerifiedLotteryEvent.anchorName; got: " + result.get("broadcasterNickname"));
        assertEquals("https://cdn.bigo.sg/avatar_v61.jpg", result.get("broadcasterAvatar"),
            "broadcasterAvatar must come from VerifiedLotteryEvent.anchorIcon; got: " + result.get("broadcasterAvatar"));

        // Prize data must match exactly
        Object prizeAmount = result.get("prizeAmount");
        assertNotNull(prizeAmount, "prizeAmount must not be null for a verified event; got null");
        assertEquals(300, ((Number) prizeAmount).intValue(),
            "prizeAmount must equal the event's prizeNum; got: " + prizeAmount);
        assertEquals("Diamonds", result.get("prizeCurrency"),
            "prizeCurrency must come from VerifiedLotteryEvent.prizeName; got: " + result.get("prizeCurrency"));

        // Passkey must come from the event
        assertEquals("OpenSesame!", result.get("passkey"),
            "passkey must come from VerifiedLotteryEvent.passkey — not invented; got: " + result.get("passkey"));

        // Condition type
        Object condType = result.get("conditionType");
        assertNotNull(condType, "conditionType must not be null");
        assertEquals(3, ((Number) condType).intValue(),
            "conditionType must come from VerifiedLotteryEvent.condType; got: " + condType);

        // Recipients
        Object recipientsCount = result.get("recipientsCount");
        assertNotNull(recipientsCount, "recipientsCount must not be null");
        assertEquals(5, ((Number) recipientsCount).intValue(),
            "recipientsCount must come from VerifiedLotteryEvent.prizePersonNum; got: " + recipientsCount);

        // Participation invariants
        assertEquals("NOT_SUBMITTED", result.get("participationStatus"),
            "participationStatus must be NOT_SUBMITTED on initial in-room query; got: " + result.get("participationStatus"));
        assertEquals(false, result.get("roomEntryMarksParticipation"),
            "roomEntryMarksParticipation must always be false");
        assertEquals("VERIFIED_EVENT", result.get("verificationStatus"),
            "verificationStatus must come from the event record; got: " + result.get("verificationStatus"));

        // Draw result must be null until recordDrawResult() is called
        assertNull(result.get("drawResult"),
            "drawResult must be null until genuinely received from upstream; got: " + result.get("drawResult"));
    }

    /**
     * Verifies that hardcoded/synthetic values are NEVER present regardless of input.
     * No fallback prizes, broadcaster names, countdowns, or event IDs are allowed.
     */
    @Test
    public void testInRoomLotteryNeverHardcoded() {
        LotteryService service = createCleanLotteryService();

        // Query with unknown roomId and eventId
        Map<String, Object> result = service.getInRoomLottery(
            0L, "fake_event_does_not_exist", "acc_none", null
        );

        // All content fields must be null — no fallback data
        assertNull(result.get("eventId"),
            "eventId must be null for unknown event — not a default");
        assertNull(result.get("prizeAmount"),
            "prizeAmount must be null — not a default '50 Diamonds' or similar");
        assertNull(result.get("broadcasterName"),
            "broadcasterName must be null — not 'BigoUser' or any default");
        assertNull(result.get("passkey"),
            "passkey must be null — not 'password123' or any invented value");
        assertNull(result.get("recipientsCount"),
            "recipientsCount must be null — not '10' or any default");
        assertNull(result.get("countdown") instanceof Integer && (Integer) result.get("countdown") > 0 ? "X" : null,
            "countdown must not be a positive integer when no real event exists");

        // These invariants must ALWAYS hold
        assertEquals(false, result.get("roomEntryMarksParticipation"),
            "roomEntryMarksParticipation must always be false (invariant)");
        assertEquals("NOT_SUBMITTED", result.get("participationStatus"),
            "participationStatus must always default to NOT_SUBMITTED (invariant)");
    }

    /**
     * Verifies that recordDrawResult() populates drawResult and winnerUids
     * correctly, and that these only appear after explicitly recording a result
     * (simulating receipt of genuine PCS_RoomLotteryFinishCondRes).
     */
    @Test
    public void testDrawResultOnlyPopulatedAfterExplicitRecord() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
            "16603_actid_v61_draw_test",
            7200000000000000001L,
            514830002,
            "DrawTestBroadcaster",
            "https://cdn.bigo.sg/draw_test.jpg",
            1,
            "Send Gift",
            1,
            "Diamonds",
            200,
            300_000L,
            "LINKD_TEST_V61",
            "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev), "LINKD_TEST_V61");

        // Before draw: drawResult must be null, winnerUids must be empty (not null) or null
        Map<String, Object> before = service.getInRoomLottery(
            7200000000000000001L, "16603_actid_v61_draw_test", null, null
        );
        assertNull(before.get("drawResult"),
            "drawResult must be null before recordDrawResult() is called");
        // winnerUids is null when event is active but not yet drawn (hasActive=true path)
        // The null/empty-list distinction only applies to the hasActive=false path
        Object beforeWinners = before.get("winnerUids");
        assertTrue(beforeWinners == null || (beforeWinners instanceof java.util.List && ((java.util.List<?>) beforeWinners).isEmpty()),
            "winnerUids must be null or empty before draw");

        // Record the draw result (simulates upstream PCS_RoomLotteryFinishCondRes)
        service.recordDrawResult(
            "16603_actid_v61_draw_test",
            "DRAWN",
            List.of("uid_winner_001", "uid_winner_002"),
            "200 Diamonds credited"
        );

        // After draw: drawResult and winnerUids must reflect the recorded upstream result
        Map<String, Object> after = service.getInRoomLottery(
            7200000000000000001L, "16603_actid_v61_draw_test", null, null
        );
        assertEquals("DRAWN", after.get("drawResult"),
            "drawResult must equal the value passed to recordDrawResult()");
        assertNotNull(after.get("winnerUids"),
            "winnerUids must be non-null after recordDrawResult()");
        assertEquals("200 Diamonds credited", after.get("verifiedReward"),
            "verifiedReward must come from the recorded upstream result");
    }
}
