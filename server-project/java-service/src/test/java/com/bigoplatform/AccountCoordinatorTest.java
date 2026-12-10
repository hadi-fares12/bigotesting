package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AccountEligibilityResult;
import com.bigoplatform.accounts.MultiAccountParticipationTask;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryStateMachine;
import com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import org.junit.jupiter.api.Test;

import java.util.*;

public class AccountCoordinatorTest {

    @Test
    public void testAccountRegistrationAndRetrieval() {
        AccountCoordinator coordinator = new AccountCoordinator(5, null);
        AccountContext acc1 = new AccountContext(
            "acc_1", "bigo_user_1", "Alice", "http://icon/alice.png",
            true, true, System.currentTimeMillis() + 86400000L, 150, 20, "CONNECTED"
        );
        AccountContext acc2 = new AccountContext(
            "acc_2", "bigo_user_2", "Bob", "http://icon/bob.png",
            true, false, System.currentTimeMillis() - 1000L, 0, 5, "SESSION EXPIRED"
        );

        coordinator.registerAccount(acc1);
        coordinator.registerAccount(acc2);

        if (coordinator.getAllAccounts().size() != 2) {
            throw new AssertionError("Expected 2 registered accounts, found " + coordinator.getAllAccounts().size());
        }

        AccountContext fetched = coordinator.getAccount("acc_1");
        if (fetched == null || !"bigo_user_1".equals(fetched.getBigoId())) {
            throw new AssertionError("Failed to look up acc_1 by ID");
        }

        AccountContext byBigoId = coordinator.getAccount("bigo_user_2");
        if (byBigoId == null || !"acc_2".equals(byBigoId.getAccountId())) {
            throw new AssertionError("Failed to look up acc_2 by bigoId");
        }

        coordinator.removeAccount("acc_2");
        if (coordinator.getAllAccounts().size() != 1) {
            throw new AssertionError("Expected 1 registered account after removal");
        }
    }

    @Test
    public void testEligibilityMatrixEvaluation() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        // Register a Gift Lottery event (cond=1, prizeNum=10 diamonds required)
        LotteryService.VerifiedLotteryEvent lottery = new LotteryService.VerifiedLotteryEvent(
            "act_test_999", 777888999L, 123456, "StarAnchor", "", 1, "Send 10 Diamonds", 1, "Diamonds", 10, 600000L, "UnitTest"
        );
        lotteryService.registerLottery(lottery);

        // Account 1: Connected with 50 diamonds -> ELIGIBLE_VERIFIED
        AccountContext accEligible = new AccountContext(
            "acc_1", "user_eligible", "Alice", "", true, true, System.currentTimeMillis() + 86400000L, 50, 0, "CONNECTED"
        );
        // Account 2: Connected with 2 diamonds -> REQUIREMENT_INCOMPLETE (needs 10)
        AccountContext accBroke = new AccountContext(
            "acc_2", "user_broke", "Bob", "", true, true, System.currentTimeMillis() + 86400000L, 2, 0, "CONNECTED"
        );
        // Account 3: Session Expired -> SESSION_EXPIRED
        AccountContext accExpired = new AccountContext(
            "acc_3", "user_expired", "Charlie", "", true, false, System.currentTimeMillis() - 1000L, 100, 0, "SESSION EXPIRED"
        );
        // Account 4: Unverified / Disconnected -> AUTHORIZATION_REQUIRED
        AccountContext accUnverified = new AccountContext(
            "acc_4", "user_unverified", "David", "", false, false, 0, 0, 0, "AUTHORIZATION REQUIRED"
        );

        List<AccountContext> accounts = List.of(accEligible, accBroke, accExpired, accUnverified);
        List<AccountEligibilityResult> matrix = lotteryService.getEligibilityMatrix("act_test_999", accounts);

        if (matrix.size() != 4) {
            throw new AssertionError("Expected 4 matrix evaluations, got " + matrix.size());
        }

        if (!"ELIGIBLE_VERIFIED".equals(matrix.get(0).state)) {
            throw new AssertionError("Account 1 should be ELIGIBLE_VERIFIED, got " + matrix.get(0).state);
        }
        if (!"REQUIREMENT_INCOMPLETE".equals(matrix.get(1).state)) {
            throw new AssertionError("Account 2 should be REQUIREMENT_INCOMPLETE, got " + matrix.get(1).state);
        }
        if (!"SESSION_EXPIRED".equals(matrix.get(2).state)) {
            throw new AssertionError("Account 3 should be SESSION_EXPIRED, got " + matrix.get(2).state);
        }
        if (!"AUTHORIZATION_REQUIRED".equals(matrix.get(3).state)) {
            throw new AssertionError("Account 4 should be AUTHORIZATION_REQUIRED, got " + matrix.get(3).state);
        }
    }

    @Test
    public void testFollowAndFanGroupEligibilityStates() {
        LotteryService lotteryService = new LotteryService();

        // 1. Fan club condition (cond=4) -> ELIGIBILITY_UNKNOWN (requires live Linkd badge)
        LotteryService.VerifiedLotteryEvent fanClubLottery = new LotteryService.VerifiedLotteryEvent(
            "act_fanclub_1", 12345L, 999, "AnchorA", "", 4, "Join Fan Club", 1, "Diamonds", 10, 600000L, "UnitTest"
        );
        lotteryService.registerLottery(fanClubLottery);

        // 2. Follow broadcaster condition (cond=5) -> ELIGIBILITY_ESTIMATED
        LotteryService.VerifiedLotteryEvent followLottery = new LotteryService.VerifiedLotteryEvent(
            "act_follow_2", 12345L, 999, "AnchorA", "", 5, "Follow Broadcaster", 1, "Diamonds", 10, 600000L, "UnitTest"
        );
        lotteryService.registerLottery(followLottery);

        AccountContext acc = new AccountContext("acc_test", "user_test", "Test", "", true, true, System.currentTimeMillis() + 86400000L, 50, 0, "CONNECTED");

        AccountEligibilityResult resFanClub = lotteryService.evaluateAccountEligibility(acc, fanClubLottery);
        if (!"ELIGIBILITY_UNKNOWN".equals(resFanClub.state)) {
            throw new AssertionError("Fan club condition must return ELIGIBILITY_UNKNOWN, got " + resFanClub.state);
        }

        AccountEligibilityResult resFollow = lotteryService.evaluateAccountEligibility(acc, followLottery);
        if (!"ELIGIBILITY_ESTIMATED".equals(resFollow.state)) {
            throw new AssertionError("Unverified follow condition must return ELIGIBILITY_ESTIMATED, got " + resFollow.state);
        }
    }

    @Test
    public void testMultiAccountCoordinationAndIdempotency() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        LotteryService.VerifiedLotteryEvent lottery = new LotteryService.VerifiedLotteryEvent(
            "act_comment_123", 555666777L, 987654, "ChatHost", "", 4, "Say Comment", 1, "Diamonds", 100, 600000L, "UnitTest"
        );
        lotteryService.registerLottery(lottery);

        AccountContext acc1 = new AccountContext("acc_1", "user_1", "User 1", "", true, true, System.currentTimeMillis() + 86400000L, 10, 0, "CONNECTED");
        AccountContext acc2 = new AccountContext("acc_2", "user_2", "User 2", "", true, true, System.currentTimeMillis() + 86400000L, 0, 0, "CONNECTED");
        coordinator.registerAccount(acc1);
        coordinator.registerAccount(acc2);

        // Coordinate without permitted upstream (simulating mobile Linkd requirement)
        Map<String, Object> result1 = coordinator.coordinateAccounts(
            "act_comment_123", List.of("acc_1", "acc_2"), 4, "Cheer", false, lotteryService
        );

        if ((int) result1.get("eligibleCount") != 2) {
            throw new AssertionError("Expected 2 eligible accounts for comment lottery, got " + result1.get("eligibleCount"));
        }

        List<MultiAccountParticipationTask> tasks = coordinator.getTasksForLottery("act_comment_123");
        if (tasks.size() != 2) {
            throw new AssertionError("Expected 2 tasks in coordinator, got " + tasks.size());
        }

        MultiAccountParticipationTask task1 = tasks.get(0);
        if (!"UPSTREAM_OPERATION_BLOCKED".equals(task1.state)) {
            throw new AssertionError("Expected UPSTREAM_OPERATION_BLOCKED when no mobile Linkd session is present, got " + task1.state);
        }
        if (!task1.isBlocked) {
            throw new AssertionError("Expected task.isBlocked to be true");
        }

        // Test idempotency: coordinating again should not duplicate tasks
        Map<String, Object> result2 = coordinator.coordinateAccounts(
            "act_comment_123", List.of("acc_1", "acc_2"), 4, "Cheer", false, lotteryService
        );

        List<MultiAccountParticipationTask> tasksAfter = coordinator.getTasksForLottery("act_comment_123");
        if (tasksAfter.size() != 2) {
            throw new AssertionError("Idempotency failed: expected 2 tasks, found " + tasksAfter.size());
        }
    }

    @Test
    public void testStrictStateTransitionsAndProhibitedAdvances() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        LotteryService.VerifiedLotteryEvent lottery = new LotteryService.VerifiedLotteryEvent(
            "act_transition_test", 888999L, 444, "Host", "", 4, "Comment", 1, "Diamonds", 20, 600000L, "UnitTest"
        );
        lotteryService.registerLottery(lottery);

        AccountContext acc = new AccountContext("acc_t1", "user_t1", "User T1", "", true, true, System.currentTimeMillis() + 86400000L, 50, 0, "CONNECTED");
        coordinator.registerAccount(acc);

        coordinator.coordinateAccounts("act_transition_test", List.of("acc_t1"), 4, "hi", false, lotteryService);
        MultiAccountParticipationTask task = coordinator.getTasksForLottery("act_transition_test").get(0);

        // State is UPSTREAM_OPERATION_BLOCKED
        // Illegal transition: from UPSTREAM_OPERATION_BLOCKED directly to PARTICIPATION_CONFIRMED
        boolean threw = false;
        try {
            coordinator.advanceTaskState(task.taskId, "PARTICIPATION_CONFIRMED", "Test", null);
        } catch (IllegalStateException e) {
            threw = true;
        }

        if (!threw) {
            throw new AssertionError("Illegal transition was not blocked by state machine!");
        }

        // Legal transition: to RESULT_CONFIRMED (external broadcast received)
        MultiAccountParticipationTask validAdvance = coordinator.advanceTaskState(task.taskId, "RESULT_CONFIRMED", "Test", null);
        if (!"RESULT_CONFIRMED".equals(validAdvance.state)) {
            throw new AssertionError("Expected RESULT_CONFIRMED, got " + validAdvance.state);
        }
    }

    @Test
    public void testPrizeNotifyDeduplicationAndZeroLocalMutation() {
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        // Create a fake prize notify
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(7001); // seqId
        w.writeByte((byte) 1); // isWin = 1
        w.writeInt(1); // prizeType = Diamonds
        w.writeInt(50); // prizeNum = 50
        w.writeInt(1); // finishPeopleNum
        w.writeLong(99998888L); // roomId
        w.writeString("");
        w.writeString("");
        w.writeString("act_prize_test_1"); // actId
        w.writeInt(12345); // sponsorUid

        PSC_RoomLotteryPrizeNotify notify = PSC_RoomLotteryPrizeNotify.unmarshall(new YYBufferReader(w.toByteArray()));

        Map<String, Object> firstResult = coordinator.processPrizeNotification(notify);
        if (!"PROCESSED".equals(firstResult.get("status"))) {
            throw new AssertionError("Expected PROCESSED for first notification, got " + firstResult.get("status"));
        }
        if (Boolean.TRUE.equals(firstResult.get("isDuplicate"))) {
            throw new AssertionError("First notification should not be duplicate");
        }

        // Send same notification again -> duplicate suppression
        Map<String, Object> secondResult = coordinator.processPrizeNotification(notify);
        if (!"DUPLICATE_NOTIFICATION_SUPPRESSED".equals(secondResult.get("status"))) {
            throw new AssertionError("Expected DUPLICATE_NOTIFICATION_SUPPRESSED, got " + secondResult.get("status"));
        }
        if (!Boolean.TRUE.equals(secondResult.get("isDuplicate"))) {
            throw new AssertionError("Second notification must be flagged as duplicate");
        }
    }

    @Test
    public void testTaskLifecycleAndReconciliation() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(5, null);

        LotteryService.VerifiedLotteryEvent lottery = new LotteryService.VerifiedLotteryEvent(
            "act_draw_456", 111222333L, 333444, "DrawHost", "", 0, "Free", 1, "Diamonds", 50, 600000L, "UnitTest"
        );
        lotteryService.registerLottery(lottery);

        AccountContext acc = new AccountContext("acc_winner", "bigo_winner", "Winner", "", true, true, System.currentTimeMillis() + 86400000L, 10, 0, "CONNECTED");
        coordinator.registerAccount(acc);

        coordinator.coordinateAccounts("act_draw_456", List.of("acc_winner"), 0, null, true, lotteryService);
        List<MultiAccountParticipationTask> tasks = coordinator.getTasksForLottery("act_draw_456");
        MultiAccountParticipationTask task = tasks.get(0);

        // Advance to PARTICIPATION_CONFIRMED (server acknowledged participation)
        coordinator.advanceTaskState(task.taskId, "PARTICIPATION_CONFIRMED", "PCS_RoomLotteryFinishCondRes (URI 336879)", "Server confirmed condition");

        // Advance to RESULT_CONFIRMED (draw completed)
        MultiAccountParticipationTask advanced = coordinator.advanceTaskState(task.taskId, "RESULT_CONFIRMED", "PSC_RoomLotteryPrizeNotify", "Account confirmed in winners list");
        if (!"RESULT_CONFIRMED".equals(advanced.state)) {
            throw new AssertionError("Failed to advance task to RESULT_CONFIRMED, current: " + advanced.state);
        }

        // Reconcile wallet reward: previous 10, current 60 (+50 diamonds)
        MultiAccountParticipationTask reconciled = coordinator.reconcileWalletReward(task.taskId, 10, 60);
        if (!"WALLET_RECONCILED".equals(reconciled.state)) {
            throw new AssertionError("Failed to reconcile wallet reward, current: " + reconciled.state);
        }

        if (reconciled.auditTrail.size() < 4) {
            throw new AssertionError("Audit trail incomplete: " + reconciled.auditTrail.size() + " entries");
        }
    }

    @Test
    public void testSeparatedAuthenticationStates() {
        AccountContext acc = new AccountContext(
            "acc_phone_737688235",
            "737688235",
            "Infinity😎😎",
            "",
            true,  // isAuthorized (Web)
            true,  // isSessionValid
            System.currentTimeMillis() + 86400000L,
            0,
            708,
            "CONNECTED",
            true,  // userCenterAuthenticated
            true,  // javaContextRegistered
            false, // mobileSessionAuthenticated
            false, // lotteryDirectoryAuthorized
            false  // participationAuthorized
        );

        if (!acc.isUserCenterAuthenticated()) {
            throw new AssertionError("Expected userCenterAuthenticated to be true");
        }
        if (!"WEB_USERCENTER_AUTHENTICATED".equals(acc.getWebConnectionStatus())) {
            throw new AssertionError("Expected webConnectionStatus to be WEB_USERCENTER_AUTHENTICATED");
        }
        if (!acc.isJavaContextRegistered()) {
            throw new AssertionError("Expected javaContextRegistered to be true");
        }
        if (acc.isMobileSessionAuthenticated()) {
            throw new AssertionError("Expected mobileSessionAuthenticated to be false (TEE attestation required)");
        }
        if (!"UNATTESTED_TEE_REQUIRED".equals(acc.getMobileConnectionStatus())) {
            throw new AssertionError("Expected mobileConnectionStatus to be UNATTESTED_TEE_REQUIRED");
        }
        if (acc.isLotteryDirectoryAuthorized()) {
            throw new AssertionError("Expected lotteryDirectoryAuthorized to be false");
        }
        if (acc.isParticipationAuthorized()) {
            throw new AssertionError("Expected participationAuthorized to be false");
        }

        Map<String, String> sources = acc.getAuthEvidenceSources();
        if (sources == null || !sources.containsKey("mobileSessionAuthenticated")) {
            throw new AssertionError("Missing mobileSessionAuthenticated evidence source");
        }
        if (!sources.get("mobileSessionAuthenticated").contains("libanti.so")) {
            throw new AssertionError("Expected libanti.so in evidence source");
        }
    }
}
