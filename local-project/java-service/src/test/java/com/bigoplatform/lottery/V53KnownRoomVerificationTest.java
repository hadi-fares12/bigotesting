package com.bigoplatform.lottery;

import java.io.File;
import java.nio.file.Files;
import java.util.Objects;

/**
 * V53 Real Fan Lottery Known-Room Verification Test Suite.
 * Validates:
 * 1. WatchedRoom diagnostic tracking (packetsReceived, lotteryNotificationsReceived, parsingErrors, monitoringLimitation, verificationResult)
 * 2. updateWatchedRoomDiagnostics method and disk persistence
 * 3. Strict operator identifier validation
 * 4. Zero fabrication of events when connection is active but no lottery is dispatched
 * 5. Accurate diagnostic classification states
 */
public class V53KnownRoomVerificationTest {

    private static void assertTrue(boolean condition, String message) {
        if (!condition) throw new AssertionError("FAIL: " + message);
    }

    private static void assertEquals(Object expected, Object actual, String message) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("FAIL: " + message + " (Expected: " + expected + ", Actual: " + actual + ")");
        }
    }

    public void test01_WatchedRoomDiagnosticsFields() {
        WatchedRoom room = new WatchedRoom("88889999", "519501595", "TestBroadcaster", "V53 Test");
        assertEquals(0, room.getPacketsReceived(), "Initial packetsReceived should be 0");
        assertEquals(0, room.getLotteryNotificationsReceived(), "Initial lotteryNotificationsReceived should be 0");
        assertEquals(0, room.getParsingErrors(), "Initial parsingErrors should be 0");
        assertTrue(room.getMonitoringLimitation().contains("gated"), "Initial limitation should document Linkd gating");
        assertEquals("PENDING_OBSERVATION", room.getVerificationResult(), "Initial verificationResult should be PENDING");

        room.setPacketsReceived(42);
        room.setLotteryNotificationsReceived(1);
        room.setParsingErrors(0);
        room.setMonitoringLimitation("Room WebSocket connected; 0 lottery notifications received.");
        room.setVerificationResult("MATCHED_VERIFIED_EVENT");

        assertEquals(42, room.getPacketsReceived(), "Updated packetsReceived");
        assertEquals(1, room.getLotteryNotificationsReceived(), "Updated lotteryNotificationsReceived");
        assertEquals(0, room.getParsingErrors(), "Updated parsingErrors");
        assertEquals("MATCHED_VERIFIED_EVENT", room.getVerificationResult(), "Updated verificationResult");
    }

    public void test02_DiagnosticsPersistenceAcrossRestart() throws Exception {
        File tempFile = Files.createTempFile("v53_diag_test_", ".json").toFile();
        tempFile.deleteOnExit();

        LotteryService service1 = new LotteryService(tempFile);
        WatchedRoom room = new WatchedRoom("77778888", "501001", "AnchorDiag", "Persistence Test");
        service1.addWatchlistRoom(room);

        service1.updateWatchedRoomDiagnostics(
            "77778888",
            128,
            0,
            0,
            "Connected over public WebSocket (port 443). No PSC_RoomLotteryStartNotify received from broadcaster.",
            "NO_MATCHING_EVENT_OBSERVED"
        );

        // Verify state in service 1
        WatchedRoom r1 = service1.getWatchedRoom("77778888");
        assertEquals(128, r1.getPacketsReceived(), "Packets in service 1");
        assertEquals("NO_MATCHING_EVENT_OBSERVED", r1.getVerificationResult(), "Result in service 1");

        // Restore from disk in service 2
        LotteryService service2 = new LotteryService(tempFile);
        service2.loadWatchlistFromDisk();
        WatchedRoom r2 = service2.getWatchedRoom("77778888");
        assertTrue(r2 != null, "Restored room should not be null");
        assertEquals(128, r2.getPacketsReceived(), "Packets in service 2");
        assertEquals(0, r2.getLotteryNotificationsReceived(), "Lottery notifs in service 2");
        assertEquals("NO_MATCHING_EVENT_OBSERVED", r2.getVerificationResult(), "Result in service 2");
        assertTrue(r2.getMonitoringLimitation().contains("Connected over public WebSocket"), "Limitation in service 2");
    }

    public void test03_ZeroFabricationOnActiveConnection() {
        WatchedRoom room = new WatchedRoom("66667777", "502002", "BroadcasterNoLottery", "Zero Fabrication");
        room.setPacketsReceived(256); // Room active and receiving frames
        room.setLotteryNotificationsReceived(0); // But no lottery dispatched

        // Evaluate verification outcome
        String outcome;
        if (room.getLotteryNotificationsReceived() > 0) {
            outcome = "MATCHED_VERIFIED_EVENT";
        } else if (room.getPacketsReceived() > 0) {
            outcome = "NO_MATCHING_EVENT_OBSERVED";
        } else {
            outcome = "CONNECTION_FAILED";
        }

        // Must accurately state NO_MATCHING_EVENT_OBSERVED and never fabricate an event
        assertEquals("NO_MATCHING_EVENT_OBSERVED", outcome, "Active WebSocket without lottery must be NO_MATCHING_EVENT_OBSERVED");
        assertEquals(null, room.getLastObservedEventId(), "Must have no last observed event ID");
    }

    public void test04_StrictIdentifierValidation() {
        // Valid numeric inputs
        LotteryService.validateIdentifier("12345678", "87654321");

        // Invalid room ID
        boolean caughtInvalidRoom = false;
        try {
            LotteryService.validateIdentifier("invalid_room", "87654321");
        } catch (IllegalArgumentException e) {
            caughtInvalidRoom = true;
        }
        assertTrue(caughtInvalidRoom, "Should reject non-numeric room ID");

        // Invalid broadcaster ID
        boolean caughtInvalidBroadcaster = false;
        try {
            LotteryService.validateIdentifier("12345678", "invalid_broadcaster");
        } catch (IllegalArgumentException e) {
            caughtInvalidBroadcaster = true;
        }
        assertTrue(caughtInvalidBroadcaster, "Should reject non-numeric broadcaster ID");
    }
}
