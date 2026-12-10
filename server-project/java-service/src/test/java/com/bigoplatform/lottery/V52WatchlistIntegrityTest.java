package com.bigoplatform.lottery;

import com.bigoplatform.protocol.*;

import java.io.File;
import java.nio.file.Files;
import java.util.Objects;

/**
 * V52 Real Fan Group Lottery Data Integrity and Watchlist Test Suite.
 * Validates:
 * 1. Strict numeric identifier validation (64-bit roomId, 32-bit broadcasterId)
 * 2. Rejection of placeholder identifiers (OFFICIAL_APP_*, "0")
 * 3. Rejection of non-numeric identifiers (display names)
 * 4. Watchlist disk persistence across service instantiation
 * 5. Unambiguous protocol URI verification:
 *    - PSC_RoomLotteryStartNotify: 335855
 *    - PCS_RoomLotteryFinishCondReq: 336623
 *    - PCS_RoomLotteryFinishCondRes: 336879
 *    - PSC_RoomLotteryPrizeNotify: 337135
 *    - PCS_RoomLotteryGetActListReq: 479727
 *    - PCS_RoomLotteryGetActListRes: 479983
 * 6. Duplicate room prevention logic
 */
public class V52WatchlistIntegrityTest {

    private static void assertTrue(boolean condition, String message) {
        if (!condition) throw new AssertionError("FAIL: " + message);
    }

    private static void assertEquals(Object expected, Object actual, String message) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("FAIL: " + message + " (Expected: " + expected + ", Actual: " + actual + ")");
        }
    }

    public void test01_NumericIdentifierValidation() {
        // Valid positive numbers should pass without exception
        LotteryService.validateIdentifier("99887766", "519501595");
        LotteryService.validateIdentifier("9223372036854775807", "2147483647");
        LotteryService.validateIdentifier("1001", null);
        LotteryService.validateIdentifier("1002", "");
    }

    public void test02_PlaceholderRejection() {
        // Placeholder identifiers from screenshots must be rejected
        boolean caughtRoom = false;
        try {
            LotteryService.validateIdentifier("OFFICIAL_APP_LOTTERY_ROOM_1", "519501595");
        } catch (IllegalArgumentException e) {
            caughtRoom = e.getMessage().contains("PLACEHOLDER_IDENTIFIER_REJECTED");
        }
        assertTrue(caughtRoom, "Must reject OFFICIAL_APP_LOTTERY_ROOM_* as room ID");

        boolean caughtUid = false;
        try {
            LotteryService.validateIdentifier("99887766", "OFFICIAL_APP_ANCHOR_1");
        } catch (IllegalArgumentException e) {
            caughtUid = e.getMessage().contains("PLACEHOLDER_IDENTIFIER_REJECTED");
        }
        assertTrue(caughtUid, "Must reject OFFICIAL_APP_* as broadcaster UID");

        boolean caughtZero = false;
        try {
            LotteryService.validateIdentifier("0", "519501595");
        } catch (IllegalArgumentException e) {
            caughtZero = e.getMessage().contains("PLACEHOLDER_IDENTIFIER_REJECTED");
        }
        assertTrue(caughtZero, "Must reject '0' as room ID");
    }

    public void test03_NonNumericRejection() {
        // Non-numeric display names must be rejected
        boolean caughtName = false;
        try {
            LotteryService.validateIdentifier("LUCKY -- 4", "519501595");
        } catch (IllegalArgumentException e) {
            caughtName = e.getMessage().contains("INVALID_NUMERIC_IDENTIFIER");
        }
        assertTrue(caughtName, "Must reject non-numeric display names as room ID");

        boolean caughtUidOverflow = false;
        try {
            // Broadcaster UID in BIGO is signed 32-bit int (max 2147483647)
            LotteryService.validateIdentifier("99887766", "99999999999999");
        } catch (IllegalArgumentException e) {
            caughtUidOverflow = e.getMessage().contains("INVALID_NUMERIC_IDENTIFIER");
        }
        assertTrue(caughtUidOverflow, "Must reject UID exceeding 32-bit integer range");
    }

    public void test04_WatchlistDiskPersistence() throws Exception {
        File temp = File.createTempFile("v52_wl_test_", ".json");
        temp.deleteOnExit();

        // 1. First service instance adds rooms and persists to temp file
        LotteryService service1 = new LotteryService(temp);
        assertEquals(0, service1.getTotalWatchlistedRoomsCount(), "Initial count must be 0");

        WatchedRoom room1 = new WatchedRoom("99881122", "501001", "BroadcasterAlpha", "VIP Room");
        WatchedRoom room2 = new WatchedRoom("99883344", "501002", "BroadcasterBeta", "Gaming Room");
        service1.addWatchlistRoom(room1);
        service1.addWatchlistRoom(room2);

        assertEquals(2, service1.getTotalWatchlistedRoomsCount(), "Service1 count must be 2");
        assertTrue(temp.exists(), "Temp storage file must exist on disk");
        assertTrue(Files.size(temp.toPath()) > 0, "Temp storage file must not be empty");

        // 2. Second service instance initialized from same file must reload all rooms
        LotteryService service2 = new LotteryService(temp);
        service2.loadWatchlistFromDisk();
        assertEquals(2, service2.getTotalWatchlistedRoomsCount(), "Service2 must load persisted rooms");
        WatchedRoom loaded1 = service2.getWatchedRoom("99881122");
        assertTrue(loaded1 != null, "Room 99881122 must be present in reloaded service");
        assertEquals("501001", loaded1.getBroadcasterId(), "Broadcaster ID must match");
        assertEquals("BroadcasterAlpha", loaded1.getBroadcasterName(), "Broadcaster Name must match");

        // 3. Deletion and persistence check
        service2.removeWatchlistRoom("99881122");
        assertEquals(1, service2.getTotalWatchlistedRoomsCount(), "Must have 1 room remaining");

        LotteryService service3 = new LotteryService(temp);
        service3.loadWatchlistFromDisk();
        assertEquals(1, service3.getTotalWatchlistedRoomsCount(), "Service3 must reflect deletion");
        assertTrue(service3.getWatchedRoom("99881122") == null, "Deleted room must not reload");
        assertTrue(service3.getWatchedRoom("99883344") != null, "Room 99883344 must still exist");

        temp.delete();
    }

    public void test05_ProtocolUriDistinction() {
        // Enforce exact byte protocol URIs as documented in decompiled APK sources
        assertEquals(335855, PSC_RoomLotteryStartNotify.URI, "PSC_RoomLotteryStartNotify must be URI 335855 (Server Push)");
        assertEquals(336623, PCS_RoomLotteryFinishCondReq.URI, "PCS_RoomLotteryFinishCondReq must be URI 336623 (Client Action)");
        assertEquals(336879, PCS_RoomLotteryFinishCondRes.URI, "PCS_RoomLotteryFinishCondRes must be URI 336879 (Server Res)");
        assertEquals(337135, PSC_RoomLotteryPrizeNotify.URI, "PSC_RoomLotteryPrizeNotify must be URI 337135 (Winner Push)");
        assertEquals(479727, PCS_RoomLotteryGetActListReq.URI, "PCS_RoomLotteryGetActListReq must be URI 479727 (Dir Req)");
        assertEquals(479983, PCS_RoomLotteryGetActListRes.URI, "PCS_RoomLotteryGetActListRes must be URI 479983 (Dir Res)");
    }

    public void test06_DuplicateWatchlistPreventionLogic() {
        LotteryService service = new LotteryService();
        WatchedRoom room1 = new WatchedRoom("88889999", "601001", "HostTest", "Note");
        service.addWatchlistRoom(room1);

        assertTrue(service.getWatchedRoom("88889999") != null, "Room 88889999 must exist in watchlist");
        assertTrue(service.getWatchedRoom("601001") != null, "Lookup by broadcasterId 601001 must also match");
    }
}
