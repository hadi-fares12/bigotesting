package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.api.LotteryParticipateHandler;
import com.bigoplatform.greedy.GreedyGamePortService;
import com.bigoplatform.lottery.DirectoryLifecycleState;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.PCS_QryGameProgressRes;
import com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

public class V60AutoRefreshRoomAndGreedyTest {

    private LotteryService createCleanLotteryService() {
        LotteryService service = new LotteryService(new File(System.getProperty("java.io.tmpdir"), "v60_lottery_test_" + UUID.randomUUID() + ".json"));
        service.clearAll();
        return service;
    }

    @Test
    public void test01_DirectoryReconciliationDiscoversNewLotteriesKeyedByGenuineEventId() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev1 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99001", 7001L, 1001, "Anchor1", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 500, 300_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );
        LotteryService.VerifiedLotteryEvent ev2 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99002", 7002L, 1002, "Anchor2", "http://icon2.jpg", 3, "Say the password: Win", 1, "Diamonds", 1000, 300_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );

        Map<String, Object> summary = service.reconcileEvents(List.of(ev1, ev2), "LINKD_TEST");
        assertEquals(2, summary.get("addedCount"));
        assertEquals(0, summary.get("updatedCount"));
        assertEquals(2, summary.get("activeCount"));

        assertNotNull(service.getLottery("16603_actid_99001"));
        assertNotNull(service.getLottery("16603_actid_99002"));
        assertEquals(DirectoryLifecycleState.DIRECTORY_AVAILABLE, service.getDirectoryState());
    }

    @Test
    public void test02_DirectoryReconciliationUpdatesExistingCountdownsAndPrizesInPlace() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev1 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99001", 7001L, 1001, "Anchor1", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 500, 300_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev1), "LINKD_TEST");

        // Next refresh cycle: prize increased, condition updated, countdown shortened
        LotteryService.VerifiedLotteryEvent ev1Updated = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99001", 7001L, 1001, "Anchor1", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 800, 150_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );
        Map<String, Object> summary = service.reconcileEvents(List.of(ev1Updated), "LINKD_TEST");
        assertEquals(0, summary.get("addedCount"));
        assertEquals(1, summary.get("updatedCount"));
        assertEquals(1, summary.get("activeCount"));

        LotteryService.VerifiedLotteryEvent existing = service.getLottery("16603_actid_99001");
        assertNotNull(existing);
        assertEquals(800, existing.prizeNum);
        assertFalse(existing.isStale());
    }

    @Test
    public void test03_DirectoryReconciliationPurgesExpiredAndCompletedLotteries() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev1 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99001", 7001L, 1001, "Anchor1", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 500, 300_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );
        LotteryService.VerifiedLotteryEvent ev2 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99002", 7002L, 1002, "Anchor2", "http://icon2.jpg", 3, "Say the password", 1, "Diamonds", 100, 300_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev1, ev2), "LINKD_TEST");
        assertEquals(2, service.getActiveLotteries().size());

        // Subsequent refresh where ev2 has completed upstream and is omitted
        Map<String, Object> summary = service.reconcileEvents(List.of(ev1), "LINKD_TEST");
        assertEquals(1, summary.get("removedCount"));
        assertEquals(1, summary.get("activeCount"));
        assertNull(service.getLottery("16603_actid_99002"));
        assertNotNull(service.getExpiredLottery("16603_actid_99002"));
    }

    @Test
    public void test04_TemporaryRefreshFailureMarksRecordsStaleWithoutClearing() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev1 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_99001", 7001L, 1001, "Anchor1", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 500, 300_000L, "LINKD_TEST", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev1), "LINKD_TEST");

        Map<String, Object> failResult = service.recordTemporaryRefreshFailure("LINKD_GATEWAY_TIMEOUT");
        assertFalse((Boolean) failResult.get("success"));
        assertEquals(1, failResult.get("preservedEventsCount"));
        assertTrue((Boolean) failResult.get("markedStale"));

        // Crucial invariant: Existing verified events must NOT be deleted on temporary failure
        assertEquals(1, service.getActiveLotteries().size());
        LotteryService.VerifiedLotteryEvent retained = service.getLottery("16603_actid_99001");
        assertNotNull(retained);
        assertTrue(retained.isStale());
        assertEquals(DirectoryLifecycleState.DIRECTORY_STALE, service.getDirectoryState());
    }

    @Test
    public void test05_BoundedExponentialBackoffProgression() {
        LotteryService service = createCleanLotteryService();
        service.configureAutoRefresh(true, 15_000L);

        Map<String, Object> f1 = service.recordTemporaryRefreshFailure("FAIL_1");
        assertEquals(1, f1.get("consecutiveRefreshFailures"));
        assertEquals(15_000L, f1.get("backoffMs"));

        Map<String, Object> f2 = service.recordTemporaryRefreshFailure("FAIL_2");
        assertEquals(2, f2.get("consecutiveRefreshFailures"));
        assertEquals(30_000L, f2.get("backoffMs"));

        Map<String, Object> f3 = service.recordTemporaryRefreshFailure("FAIL_3");
        assertEquals(3, f3.get("consecutiveRefreshFailures"));
        assertEquals(60_000L, f3.get("backoffMs"));

        Map<String, Object> f4 = service.recordTemporaryRefreshFailure("FAIL_4");
        assertEquals(4, f4.get("consecutiveRefreshFailures"));
        assertEquals(120_000L, f4.get("backoffMs")); // bounded at max 120s

        Map<String, Object> f5 = service.recordTemporaryRefreshFailure("FAIL_5");
        assertEquals(5, f5.get("consecutiveRefreshFailures"));
        assertEquals(120_000L, f5.get("backoffMs")); // bounded at max 120s
    }

    @Test
    public void test06_NewLotteryNotificationDeduplicationPerEventId() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev1 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_dedup_01", 7001L, 1001, "Anchor1", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 500, 300_000L, "AUTHORIZED_LINKD_TEST", "VERIFIED_EVENT"
        );

        // First ingestion triggers a notification record
        service.reconcileEvents(List.of(ev1), "AUTHORIZED_LINKD_TEST");
        List<Map<String, Object>> notifs1 = service.getNotifications(null, null, null, false);
        assertEquals(1, notifs1.size());
        assertEquals("16603_actid_dedup_01", notifs1.get(0).get("eventId"));

        // Subsequent reconciliation containing the same eventId must NOT produce a duplicate alert
        service.reconcileEvents(List.of(ev1), "AUTHORIZED_LINKD_TEST");
        List<Map<String, Object>> notifs2 = service.getNotifications(null, null, null, false);
        assertEquals(1, notifs2.size());
    }

    @Test
    public void test07_NotificationFilteringByPrizeConditionAndBroadcaster() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev1 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_f1", 7001L, 1001, "AlphaStreamer", "http://icon1.jpg", 1, "Send Gift", 1, "Diamonds", 50, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );
        LotteryService.VerifiedLotteryEvent ev2 = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_f2", 7002L, 1002, "BetaBroadcaster", "http://icon2.jpg", 3, "Say the password", 1, "Diamonds", 500, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );

        service.reconcileEvents(List.of(ev1, ev2), "AUTHORIZED_LINKD");

        // Filter by min prize 100
        List<Map<String, Object>> min100 = service.getNotifications(100, null, null, false);
        assertEquals(1, min100.size());
        assertEquals("16603_actid_f2", min100.get(0).get("eventId"));

        // Filter by cond 1
        List<Map<String, Object>> cond1 = service.getNotifications(null, 1, null, false);
        assertEquals(1, cond1.size());
        assertEquals("16603_actid_f1", cond1.get(0).get("eventId"));

        // Filter by broadcaster name
        List<Map<String, Object>> byName = service.getNotifications(null, null, "Beta", false);
        assertEquals(1, byName.size());
        assertEquals("16603_actid_f2", byName.get(0).get("eventId"));
    }

    @Test
    public void test08_NotificationHistoryTrackingAndMarkRead() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_read_test", 7001L, 1001, "Anchor1", "http://icon.jpg", 1, "Send Gift", 1, "Diamonds", 200, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev), "AUTHORIZED_LINKD");

        List<Map<String, Object>> unread = service.getNotifications(null, null, null, true);
        assertEquals(1, unread.size());

        service.markNotificationRead("16603_actid_read_test");

        List<Map<String, Object>> unreadAfter = service.getNotifications(null, null, null, true);
        assertEquals(0, unreadAfter.size());

        List<Map<String, Object>> allAfter = service.getNotifications(null, null, null, false);
        assertEquals(1, allAfter.size());
        assertTrue((Boolean) allAfter.get(0).get("read"));
    }

    @Test
    public void test09_RoomEntryContextGenerationWithOfficialUrls() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_room_01", 88887777L, 555666, "VerifiedHost", "http://host.jpg", 3, "Say the password: Live", 1, "Diamonds", 300, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev), "AUTHORIZED_LINKD");

        Map<String, Object> ctx = service.buildRoomEntryContext("16603_actid_room_01", 88887777L, 555666, null);
        assertTrue((Boolean) ctx.get("roomEntryAllowed"));
        assertEquals("88887777", ctx.get("roomId"));
        assertEquals("555666", ctx.get("broadcasterId"));
        assertEquals("https://www.bigolive.tv/555666", ctx.get("officialWebRoomUrl"));
        assertTrue(((String) ctx.get("officialDeepLinkUrl")).contains("roomid=88887777"));
        assertTrue((Boolean) ctx.get("hasActiveLottery"));
    }

    @Test
    public void test10_RoomEntryStrictlyPreservesNotSubmittedParticipationStatus() {
        LotteryService service = createCleanLotteryService();

        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_room_02", 99990000L, 777888, "HostTwo", "http://host2.jpg", 1, "Send Gift", 1, "Diamonds", 100, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev), "AUTHORIZED_LINKD");

        AccountContext account = new AccountContext(
                "local_acc_01", "+1 800****100", "5001", "5001", "User5001", "http://av.jpg",
                true, true, System.currentTimeMillis() + 86400000L, 50, 0, "CONNECTED",
                false, true, true, true, true, false,
                com.bigoplatform.accounts.AuthenticationState.AUTHENTICATED_MOBILE, null, System.currentTimeMillis(), 200, 1L
        );

        Map<String, Object> ctx = service.buildRoomEntryContext("16603_actid_room_02", 99990000L, 777888, account);

        // Critical V60 Invariant: Opening room entry does NOT set serverConfirmed or PARTICIPATION_CONFIRMED!
        assertFalse((Boolean) ctx.get("roomEntryMarksParticipation"));
        assertFalse((Boolean) ctx.get("serverConfirmed"));
        assertEquals("NOT_SUBMITTED", ctx.get("participationStatus"));
    }

    @Test
    public void test11_AuthorizedParticipationTransitionsToConfirmedOnlyOnServerResCode() {
        LotteryService service = createCleanLotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5);

        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_part_01", 66665555L, 333444, "AnchorPart", "http://host.jpg", 3, "Say password", 1, "Diamonds", 250, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev), "AUTHORIZED_LINKD");

        AccountContext account = new AccountContext(
                "local_acc_p1", "+1 800****200", "5002", "5002", "User5002", "http://av.jpg",
                true, true, System.currentTimeMillis() + 86400000L, 100, 0, "CONNECTED",
                false, true, true, true, true, false,
                com.bigoplatform.accounts.AuthenticationState.AUTHENTICATED_MOBILE, null, System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(account);

        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, service);

        // Case A: Dispatched without upstream server response code -> AWAITING_CONFIRMATION
        Map<String, Object> reqAwaiting = new HashMap<>();
        reqAwaiting.put("accountId", "local_acc_p1");
        reqAwaiting.put("eventId", "16603_actid_part_01");
        reqAwaiting.put("awaitingConfirmation", true);

        Map<String, Object> resAwaiting = handler.evaluateAndExecuteParticipation(reqAwaiting);
        assertEquals("AWAITING_CONFIRMATION", resAwaiting.get("participationStatus"));
        assertFalse((Boolean) resAwaiting.get("serverConfirmed"));

        // Case B: Dispatched with authoritative server response code 200 OK -> PARTICIPATION_CONFIRMED
        Map<String, Object> reqConfirmed = new HashMap<>();
        reqConfirmed.put("accountId", "local_acc_p1");
        reqConfirmed.put("eventId", "16603_actid_part_01");
        reqConfirmed.put("upstreamResCode", 200);

        Map<String, Object> resConfirmed = handler.evaluateAndExecuteParticipation(reqConfirmed);
        assertTrue((Boolean) resConfirmed.get("success"));
        assertEquals("PARTICIPATION_CONFIRMED", resConfirmed.get("participationStatus"));
        assertTrue((Boolean) resConfirmed.get("serverConfirmed"));
        assertEquals(200, resConfirmed.get("resCode"));
    }

    @Test
    public void test12_ResultVerifiedAndRewardVerifiedSeparation() {
        LotteryService service = createCleanLotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5);

        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "16603_actid_draw_01", 77771111L, 444111, "DrawHost", "http://dh.jpg", 1, "Send Gift", 1, "Diamonds", 500, 300_000L, "AUTHORIZED_LINKD", "VERIFIED_EVENT"
        );
        service.reconcileEvents(List.of(ev), "AUTHORIZED_LINKD");

        AccountContext account = new AccountContext(
                "local_acc_d1", "+1 800****300", "5003", "5003", "User5003", "http://av.jpg",
                true, true, System.currentTimeMillis() + 86400000L, 100, 0, "CONNECTED",
                false, true, true, true, true, false,
                com.bigoplatform.accounts.AuthenticationState.AUTHENTICATED_MOBILE, null, System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(account);

        LotteryParticipateHandler handler = new LotteryParticipateHandler(null, coordinator, service);

        // Case A: Draw result confirmed but reward not yet claimed
        Map<String, Object> reqResult = new HashMap<>();
        reqResult.put("accountId", "local_acc_d1");
        reqResult.put("eventId", "16603_actid_draw_01");
        reqResult.put("upstreamResCode", 200);
        reqResult.put("resultVerified", true);

        Map<String, Object> resResult = handler.evaluateAndExecuteParticipation(reqResult);
        assertEquals("RESULT_VERIFIED", resResult.get("participationStatus"));
        assertTrue((Boolean) resResult.get("serverConfirmed"));

        // Case B: Reward claimed and credited
        Map<String, Object> reqReward = new HashMap<>();
        reqReward.put("accountId", "local_acc_d1");
        reqReward.put("eventId", "16603_actid_draw_01");
        reqReward.put("upstreamResCode", 200);
        reqReward.put("rewardVerified", true);

        Map<String, Object> resReward = handler.evaluateAndExecuteParticipation(reqReward);
        assertEquals("REWARD_VERIFIED", resReward.get("participationStatus"));
        assertTrue((Boolean) resReward.get("serverConfirmed"));
    }

    @Test
    public void test13_GreedyGamePlayCenterAndGameProgressIngestionWithoutFakeOutcomes() {
        AccountCoordinator coordinator = new AccountCoordinator(5);
        GreedyGamePortService greedyService = new GreedyGamePortService(coordinator);

        PCS_QryGameProgressRes progressRes = new PCS_QryGameProgressRes();
        progressRes.setSeqId(101);
        progressRes.setResCode(200);
        progressRes.setGameStatus(0); // 0 = WAITING / PAUSED
        progressRes.setTotalPrize(5000);
        progressRes.setSecondsLeft(0);
        progressRes.setRound(1001);

        greedyService.ingestGameProgressResponse(progressRes, true);

        Map<String, Object> vmState = greedyService.getViewModelState();
        assertEquals("AUTHORIZED_UPSTREAM_PLAYCENTER_VERIFIED", vmState.get("sourceStatus"));
        assertNull(vmState.get("verifiedGameResult")); // Zero fabricated outcomes!
        assertEquals(8, ((List<?>) vmState.get("availableChoices")).size());
    }

    @Test
    public void test14_GreedyGameChoicesAndEntrancesFaithfulness() {
        AccountCoordinator coordinator = new AccountCoordinator(5);
        GreedyGamePortService greedyService = new GreedyGamePortService(coordinator);

        PCS_QryPlayCenterCfgV6Res cfgRes = new PCS_QryPlayCenterCfgV6Res();
        cfgRes.setSeqId(555);
        cfgRes.setResCode(200);
        cfgRes.setRoomShowUrl("https://esx.bigo.sg/game/show");
        cfgRes.setRoomLinkUrl("https://esx.bigo.sg/game/link");

        greedyService.ingestPlayCenterConfigResponse(cfgRes, true);

        Map<String, Object> vmState = greedyService.getViewModelState();
        assertTrue((Boolean) vmState.get("playCenterUpstreamVerified"));
        assertNotNull(vmState.get("lastSuccessfulUpdate"));
    }

    @Test
    public void test15_AutoRefreshSchedulerStateAndGapGuards() {
        LotteryService service = createCleanLotteryService();

        service.configureAutoRefresh(true, 15_000L);
        Map<String, Object> status = service.getAutoRefreshStatus();
        assertTrue((Boolean) status.get("autoRefreshEnabled"));
        assertEquals(15_000L, status.get("intervalMs"));
        assertEquals(15L, status.get("intervalSeconds"));

        // Rate limit guard: 3s gap
        assertFalse(service.isRateLimited(3_000L));
    }
}
