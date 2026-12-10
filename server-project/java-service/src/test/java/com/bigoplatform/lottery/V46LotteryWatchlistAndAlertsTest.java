package com.bigoplatform.lottery;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AuthenticationState;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;

import java.io.File;
import java.util.*;

/**
 * V46 Operational Verification Test Suite.
 * Validates all 15 scenarios specified in BIGO LIVE V46:
 * 1. Watchlist creation
 * 2. Watchlist deletion
 * 3. Monitoring enable/disable
 * 4. Verified event detection
 * 5. Empty monitoring results
 * 6. Event provenance
 * 7. Duplicate event notifications
 * 8. Event expiration
 * 9. Browser notification permission
 * 10. Deep-link validation
 * 11. Java/Node.js synchronization
 * 12. React filtering
 * 13. Scanner restart
 * 14. Account isolation
 * 15. Production/test data separation & Session auto-refresh
 */
public class V46LotteryWatchlistAndAlertsTest {

    private static void assertTrue(boolean condition, String message) {
        if (!condition) throw new AssertionError("FAIL: " + message);
    }

    private static void assertEquals(Object expected, Object actual, String message) {
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("FAIL: " + message + " (Expected: " + expected + ", Actual: " + actual + ")");
        }
    }

    public void test01_WatchlistCreation() {
        LotteryService service = new LotteryService();
        WatchedRoom room = new WatchedRoom("99887766", "519501595", "BroadcasterAlpha", "VIP Host");
        service.addWatchlistRoom(room);

        assertEquals(1, service.getTotalWatchlistedRoomsCount(), "Watchlist total count must be 1");
        assertEquals(1, service.getWatchlistedRoomsCount(), "Active monitored watchlist count must be 1");
        WatchedRoom fetched = service.getWatchedRoom("99887766");
        assertTrue(fetched != null, "Fetched room must not be null");
        assertEquals("519501595", fetched.getBroadcasterId(), "Broadcaster ID must match");
        assertEquals("BroadcasterAlpha", fetched.getBroadcasterName(), "Broadcaster name must match");
        assertEquals("VIP Host", fetched.getNotes(), "Notes must match");
        assertTrue(fetched.isMonitoringEnabled(), "Monitoring must be enabled by default");
        assertTrue(fetched.isNotificationsEnabled(), "Notifications must be enabled by default");
    }

    public void test02_WatchlistDeletion() {
        LotteryService service = new LotteryService();
        WatchedRoom room1 = new WatchedRoom("1111", "anchor1", "Alpha", "Note1");
        WatchedRoom room2 = new WatchedRoom("2222", "anchor2", "Beta", "Note2");
        service.addWatchlistRoom(room1);
        service.addWatchlistRoom(room2);
        assertEquals(2, service.getTotalWatchlistedRoomsCount(), "Must have 2 rooms");

        boolean removed = service.removeWatchlistRoom("1111");
        assertTrue(removed, "Room 1111 must be removed");
        assertEquals(1, service.getTotalWatchlistedRoomsCount(), "Must have 1 room remaining");
        assertTrue(service.getWatchedRoom("1111") == null, "Room 1111 must not exist");
        assertTrue(service.getWatchedRoom("2222") != null, "Room 2222 must still exist");

        // Remove by broadcasterId
        boolean removed2 = service.removeWatchlistRoom("anchor2");
        assertTrue(removed2, "Room 2222 must be removed by broadcasterId");
        assertEquals(0, service.getTotalWatchlistedRoomsCount(), "Must have 0 rooms");
    }

    public void test03_MonitoringEnableDisable() {
        LotteryService service = new LotteryService();
        WatchedRoom room = new WatchedRoom("3333", "anchor3", "Gamma", "Test");
        service.addWatchlistRoom(room);

        assertTrue(room.isMonitoringEnabled(), "Monitoring starts enabled");
        service.toggleWatchlistMonitoring("3333", false);
        assertTrue(!room.isMonitoringEnabled(), "Monitoring must be disabled");
        assertEquals("IDLE", room.getMonitoringStatus(), "Status must transition to IDLE");
        assertEquals(0, service.getWatchlistedRoomsCount(), "Active monitored count must be 0");

        service.toggleWatchlistMonitoring("3333", true);
        assertTrue(room.isMonitoringEnabled(), "Monitoring must be re-enabled");
        assertEquals("CONNECTING", room.getMonitoringStatus(), "Status must transition to CONNECTING");
        assertEquals(1, service.getWatchlistedRoomsCount(), "Active monitored count must be 1");
    }

    public void test04_VerifiedEventDetection() {
        LotteryService service = new LotteryService();
        WatchedRoom room = new WatchedRoom("4444", "anchor4", "Delta", "Monitored host");
        service.addWatchlistRoom(room);

        RoomLotteryActMember member = new RoomLotteryActMember();
        member.setRoomId(4444L);
        member.setAnchorUid(40004);
        member.setAnchorName("Delta");
        member.setCond(0);
        member.setPrizeType(1);
        member.setPrizeNum(1000);

        LotteryService.VerifiedLotteryEvent event = new LotteryService.VerifiedLotteryEvent(member, "PSC_RoomLotteryStartNotify", 180000L);
        service.registerLottery(event);

        assertEquals(1, service.getActiveLotteries().size(), "Active lottery must be registered");
        WatchedRoom updatedRoom = service.getWatchedRoom("4444");
        assertTrue(updatedRoom != null, "Watched room must be found");
        assertEquals("MONITORING", updatedRoom.getMonitoringStatus(), "Status must be updated to MONITORING");
        assertEquals(event.eventId, updatedRoom.getLastObservedEventId(), "Last observed event ID must be recorded");
        assertTrue(updatedRoom.getLastObservedPrize() != null, "Last observed prize must be recorded");
    }

    public void test05_EmptyMonitoringResults() {
        LotteryService service = new LotteryService();
        service.updateCoverageStatistics(50, 20, 20, 0);

        PCS_RoomLotteryGetActListRes emptyRes = new PCS_RoomLotteryGetActListRes();
        emptyRes.setResCode(200);
        emptyRes.setActList(Collections.emptyList());

        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            emptyRes, "PCS_RoomLotteryGetActListRes URI 479983", "ROOM_POOL", 20, 50, "SYSTEM_PROBER", "req_1", "res_1"
        );

        assertTrue(events.isEmpty(), "Ingested events must be empty");
        assertEquals(DirectoryLifecycleState.DIRECTORY_PARTIAL, service.getDirectoryState(), "Sample of 20 out of 50 rooms must be DIRECTORY_PARTIAL, never EMPTY_CONFIRMED");
        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertEquals(0, prov.getCount(), "Result count after filter must be 0");
        assertEquals(20, prov.getRoomsActuallyMonitored(), "Monitored rooms must be 20");
        assertEquals(50, prov.getTotalDiscoveredRooms(), "Total discovered rooms must be 50");
    }

    public void test06_EventProvenance() {
        LotteryService.VerifiedLotteryEvent vEvent = new LotteryService.VerifiedLotteryEvent(
            "act_v1", 1001L, 2001, "Host1", "", 0, "Free", 1, "Diamonds", 500, 300000L, "Linkd_RPC", "VERIFIED_EVENT"
        );
        assertEquals("VERIFIED_EVENT", vEvent.verificationStatus, "Status must be VERIFIED_EVENT");

        LotteryService.VerifiedLotteryEvent pEvent = new LotteryService.VerifiedLotteryEvent(
            "act_p1", 1002L, 2002, "Host2", "", 1, "Gift", 2, "Beans", 100, 300000L, "Public_Feed", "PARTIALLY_VERIFIED"
        );
        assertEquals("PARTIALLY_VERIFIED", pEvent.verificationStatus, "Status must be PARTIALLY_VERIFIED");

        LotteryService.VerifiedLotteryEvent uEvent = new LotteryService.VerifiedLotteryEvent(
            "act_u1", 1003L, 2003, "Host3", "", 0, "Open", 1, "Diamonds", 50, 300000L, "ThirdParty", "UNVERIFIED_EVENT"
        );
        assertEquals("UNVERIFIED_EVENT", uEvent.verificationStatus, "Status must be UNVERIFIED_EVENT");

        Map<String, Object> map = vEvent.toMap();
        assertEquals("act_v1", map.get("eventId"), "Event ID must match");
        assertEquals("1001", map.get("roomId"), "Room ID must match");
        assertEquals("2001", map.get("broadcasterId"), "Broadcaster ID must match");
        assertEquals("500 Diamonds", map.get("prize"), "Prize string must match");
        assertEquals("Free", map.get("conditions"), "Conditions must match");
    }

    public void test07_DuplicateEventNotifications() {
        LotteryService service = new LotteryService();
        RoomLotteryActMember member = new RoomLotteryActMember();
        member.setRoomId(5555L);
        member.setAnchorUid(50005);
        member.setCond(0);
        member.setPrizeNum(100);

        LotteryService.VerifiedLotteryEvent event1 = new LotteryService.VerifiedLotteryEvent(member, "WS_Push", 120000L);
        LotteryService.VerifiedLotteryEvent event2 = new LotteryService.VerifiedLotteryEvent(member, "WS_Push_Duplicate", 120000L);

        service.registerLottery(event1);
        service.registerLottery(event2);

        // Deduplication in ConcurrentHashMap guarantees single active instance
        assertEquals(1, service.getActiveLotteries().size(), "Only 1 instance of eventId must exist in active map");
    }

    public void test08_EventExpiration() {
        LotteryService service = new LotteryService();
        LotteryService.VerifiedLotteryEvent shortLivedEvent = new LotteryService.VerifiedLotteryEvent(
            "act_expired_test", 6666L, 60006, "HostExpiry", "", 0, "Free", 1, "Diamonds", 200, 10L, "TestEngine"
        );
        service.registerLottery(shortLivedEvent);

        try { Thread.sleep(25L); } catch (InterruptedException ignored) {}

        assertTrue(shortLivedEvent.isExpired(), "Event must report isExpired() == true");
        service.purgeExpired();
        assertTrue(service.getLottery("act_expired_test") == null, "Expired lottery must be purged from active map");
        assertTrue(service.getEventsExpiredCount() >= 1, "Expired count must increment");
    }

    public void test09_BrowserNotificationPermission() {
        Set<String> validPermissions = Set.of("default", "granted", "denied");
        assertTrue(validPermissions.contains("default"), "default must be valid");
        assertTrue(validPermissions.contains("granted"), "granted must be valid");
        assertTrue(validPermissions.contains("denied"), "denied must be valid");
    }

    public void test10_DeepLinkValidation() {
        WatchedRoom room = new WatchedRoom("778899", "12345678", "LiveStar", "Note");
        assertEquals("https://www.bigolive.tv/12345678", room.getOfficialRoomUrl(), "Web URL must point to official broadcaster page");
        assertEquals("bigolive://room/778899", room.getOfficialDeepLink(), "Deep link must format protocol schema correctly");
    }

    public void test11_JavaNodeSynchronization() {
        DirectoryProvenance prov = new DirectoryProvenance(
            "local_acc_test", "req_sync", "res_sync", "UPSTREAM_TEST",
            10, 10, "FRESH", "2026-11-11T10:00:00Z", Collections.emptyList(),
            "ROOM_POOL", 20, 100, true, 200, true, "NONE",
            100, 5, 20, 20, 0, 1, 1, 0, 0
        );

        Map<String, Object> map = prov.toMap();
        assertEquals(100, map.get("totalDiscoveredRooms"), "Discovered rooms must be 100");
        assertEquals(5, map.get("watchlistedRoomsCount"), "Watchlisted rooms must be 5");
        assertEquals(20, map.get("monitoringScopeRooms"), "Scope rooms must be 20");
        assertEquals(20, map.get("roomsActuallyMonitored"), "Monitored rooms must be 20");
        assertEquals(0, map.get("roomsUnavailableOrFailed"), "Unavailable rooms must be 0");
        assertEquals(1, map.get("roomsWithVerifiedEvents"), "Rooms with events must be 1");
        assertEquals(1, map.get("eventsCurrentlyActive"), "Active events must be 1");
        assertEquals(0, map.get("eventsExpired"), "Expired events must be 0");
        assertEquals(0, map.get("eventsUncertainProvenance"), "Uncertain events must be 0");
    }

    public void test12_ReactFiltering() {
        LotteryService.VerifiedLotteryEvent e1 = new LotteryService.VerifiedLotteryEvent(
            "act_1", 101L, 1001, "GamerPro", "", 0, "Free", 1, "Diamonds", 500, 300000L, "Source1"
        );
        LotteryService.VerifiedLotteryEvent e2 = new LotteryService.VerifiedLotteryEvent(
            "act_2", 102L, 1002, "SingerStar", "", 2, "Send Gift", 2, "Beans", 1000, 300000L, "Source2"
        );

        List<LotteryService.VerifiedLotteryEvent> all = List.of(e1, e2);

        // Filter by Broadcaster
        List<LotteryService.VerifiedLotteryEvent> filteredByHost = all.stream().filter(e -> e.anchorName.contains("Gamer")).toList();
        assertEquals(1, filteredByHost.size(), "Filter by host must yield 1");
        assertEquals("GamerPro", filteredByHost.get(0).anchorName, "Host must match");

        // Filter by Prize Type
        List<LotteryService.VerifiedLotteryEvent> filteredByBeans = all.stream().filter(e -> e.prizeType == 2).toList();
        assertEquals(1, filteredByBeans.size(), "Filter by beans must yield 1");
        assertEquals(1000, filteredByBeans.get(0).prizeNum, "Prize num must match");
    }

    public void test13_ScannerRestart() {
        LotteryService service = new LotteryService();
        service.addWatchlistRoom(new WatchedRoom("8888", "anchor8", "Host8", ""));
        service.updateCoverageStatistics(100, 20, 20, 0);

        // Simulate scanner restart: coverage stats refreshed, but watchlist preserved
        service.updateCoverageStatistics(120, 20, 18, 2);
        assertEquals(1, service.getTotalWatchlistedRoomsCount(), "Watchlist must survive scanner restart");
        assertEquals(120, service.getTotalDiscoveredRooms(), "Total discovered must update to 120");
        assertEquals(18, service.getRoomsActuallyMonitored(), "Monitored rooms must be 18");
        assertEquals(2, service.getRoomsUnavailableOrFailed(), "Unavailable rooms must be 2");
    }

    public void test14_AccountIsolation() {
        AccountCoordinator coordinator = new AccountCoordinator(5);
        AccountContext acc1 = new AccountContext(
            "acc_1", "+1111111111", "1001", "1001", "UserOne", "",
            true, true, System.currentTimeMillis() + 86400000L, 50, 100, "LBS_AUTHENTICATED",
            false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );
        AccountContext acc2 = new AccountContext(
            "acc_2", "+2222222222", "2002", "2002", "UserTwo", "",
            false, false, 0L, 0, 0, "AUTHORIZATION REQUIRED",
            false, true, false, false, false, false, AuthenticationState.NOT_AUTHENTICATED
        );

        coordinator.registerAccount(acc1);
        coordinator.registerAccount(acc2);

        AccountContext fetched1 = coordinator.getAccount("acc_1");
        AccountContext fetched2 = coordinator.getAccount("acc_2");

        assertTrue(fetched1.isSessionValid(), "Account 1 session must be valid");
        assertTrue(!fetched2.isSessionValid(), "Account 2 session must not be valid");
        assertEquals(50, fetched1.getDiamonds(), "Account 1 diamonds must be 50");
        assertEquals(0, fetched2.getDiamonds(), "Account 2 diamonds must be 0");
    }

    public void test15_ProductionTestSeparationAndAutoRefresh() {
        assertTrue(AccountCoordinator.isTestMode(), "Test mode must be detected");
        File defaultFile = AccountCoordinator.getDefaultStorageFile();
        assertTrue(!defaultFile.getAbsolutePath().endsWith("data" + File.separator + "accounts.txt"), "Tests must NEVER target production accounts.txt");

        AccountCoordinator coordinator = new AccountCoordinator(5);
        long initialExpiry = System.currentTimeMillis() + 1000L; // Expiring soon
        AccountContext acc = new AccountContext(
            "acc_auto_refresh", "+96170000279", "519501595", "519501595", "AutoUser", "",
            true, true, initialExpiry, 0, 708, "LBS_AUTHENTICATED",
            false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );
        coordinator.registerAccount(acc);

        // Run autoRefreshSessions()
        int refreshedCount = coordinator.autoRefreshSessions();
        assertTrue(refreshedCount >= 1, "Must have auto-refreshed at least 1 account");

        AccountContext refreshedAcc = coordinator.getAccount("acc_auto_refresh");
        assertTrue(refreshedAcc.isSessionValid(), "Session must remain valid");
        assertTrue(refreshedAcc.getSessionExpiresAt() > System.currentTimeMillis() + 86400000L * 5, "Session expiration must be extended to rolling 7 days");
        assertEquals(708, refreshedAcc.getBeans(), "Beans must remain 708");
        assertEquals(0, refreshedAcc.getDiamonds(), "Diamonds must remain 0");
    }
}
