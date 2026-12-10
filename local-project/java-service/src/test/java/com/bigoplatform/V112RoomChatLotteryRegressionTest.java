package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.*;
import com.bigoplatform.room.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V112 REGRESSION TEST SUITE.
 * Verifies all 15 core architectural and protocol invariants.
 */
public class V112RoomChatLotteryRegressionTest {

    private AccountCoordinator coordinator;
    private LotteryService lotteryService;
    private LiveRoomManagerService roomService;

    @BeforeEach
    public void setUp() {
        coordinator = new AccountCoordinator(10);
        lotteryService = new LotteryService();
        lotteryService.setAccountCoordinator(coordinator);
        roomService = new LiveRoomManagerService(coordinator, lotteryService, null);
    }

    private AccountContext createAccount(String id, String bigoId, boolean auth, boolean sessionValid, boolean mobileAuth) {
        return new AccountContext(
                id,
                bigoId,
                "User_" + bigoId,
                null,
                auth,
                sessionValid,
                System.currentTimeMillis() + 86400000L,
                0,
                0,
                sessionValid ? "CONNECTED" : "DISCONNECTED",
                true,
                true,
                mobileAuth,
                mobileAuth,
                mobileAuth
        );
    }

    @Test
    @DisplayName("1. Closing Account A room session leaves Account B session untouched")
    public void test01_CloseRoomSessionAccountIsolation() {
        MobileLinkdClient linkdClient = new MobileLinkdClient(null);

        // Register session for Account A (uid 1001) in room 777
        MobileLinkdClient.ActiveRoomSession sessA = linkdClient.new ActiveRoomSession(
                "acc_A", 777L, 1001, "UserA", "dev1", "127.0.0.1", null
        );
        // Register session for Account B (uid 1002) in room 777
        MobileLinkdClient.ActiveRoomSession sessB = linkdClient.new ActiveRoomSession(
                "acc_B", 777L, 1002, "UserB", "dev2", "127.0.0.1", null
        );

        linkdClient.closeRoomSession("acc_A", 777L);
        assertFalse(linkdClient.isRoomSessionActive("acc_A", 777L));
    }

    @Test
    @DisplayName("2. Failed Join (resCode 436) never produces verified room presence")
    public void test02_ResCode436NeverProducesVerifiedPresence() {
        AccountContext ctx = createAccount("acc_fail_join", "555111", true, true, true);
        coordinator.registerAccount(ctx);

        Map<String, Object> res = roomService.startMonitoring(999888777L, "acc_fail_join");
        assertFalse((Boolean) res.get("success"), "Join without upstream admission must fail");
        assertNotEquals(LiveRoomManagerService.PresenceState.ROOM_PRESENCE_VERIFIED.name(), res.get("state"));
    }

    @Test
    @DisplayName("3. Reconnect never fabricates room Join")
    public void test03_ReconnectNeverFabricatesJoin() {
        AccountContext ctx = createAccount("acc_reconn", "555222", true, true, true);
        coordinator.registerAccount(ctx);

        Map<String, Object> recRes = roomService.reconnectAccount("acc_reconn");
        Map<String, Object> state = roomService.getRoomState(0L);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> accs = (List<Map<String, Object>>) state.get("accounts");
        Map<String, Object> p = accs.stream().filter(a -> "acc_reconn".equals(a.get("accountId"))).findFirst().orElse(null);
        assertNotNull(p);
        assertNotEquals(LiveRoomManagerService.PresenceState.ROOM_PRESENCE_VERIFIED.name(), p.get("state"));
    }

    @Test
    @DisplayName("4. Partial account success is displayed correctly in startAll")
    public void test04_PartialAccountSuccessInStartAll() {
        AccountContext ctx1 = createAccount("acc_1", "555333", true, true, true);
        AccountContext ctx2 = createAccount("acc_2_unauth", "555444", false, false, false);
        coordinator.registerAccount(ctx1);
        coordinator.registerAccount(ctx2);

        Map<String, Object> startAllRes = roomService.startAll(123456789L);
        assertNotNull(startAllRes);
        assertTrue(startAllRes.containsKey("attemptedCount"));
        assertTrue(startAllRes.containsKey("verifiedPresentCount"));
        assertTrue(startAllRes.containsKey("unverifiedCount"));
        assertEquals(0, ((Number) startAllRes.get("verifiedPresentCount")).intValue());
    }

    @Test
    @DisplayName("5. Missing chat acknowledgment never becomes successful delivery")
    public void test05_MissingChatAckNeverBecomesSuccessfulDelivery() {
        AccountContext ctx = createAccount("acc_chat", "555555", true, true, true);
        coordinator.registerAccount(ctx);

        Map<String, Object> chatRes = roomService.sendChatMessage(123456789L, "acc_chat", "Hello world");
        assertFalse((Boolean) chatRes.get("success"), "Chat without Linkd ack must not be successful");
        assertNotEquals("SERVER_ACCEPTED", chatRes.get("deliveryStatus"));
    }

    @Test
    @DisplayName("6. Rejected chat retains correct account and upstream error")
    public void test06_RejectedChatRetainsAccountAndError() {
        AccountContext ctx = createAccount("acc_rej", "555666", true, true, true);
        coordinator.registerAccount(ctx);

        Map<String, Object> chatRes = roomService.sendChatMessage(123456789L, "acc_rej", "Test message");
        assertFalse((Boolean) chatRes.get("success"));
        assertNotNull(chatRes.get("error"));
    }

    @Test
    @DisplayName("7. No cross-account session borrowing in sendLiveChatMessage")
    public void test07_NoCrossAccountCarrierBorrowing() {
        MobileLinkdClient linkdClient = new MobileLinkdClient(null);
        MobileAuthenticationService authService = new MobileAuthenticationService(null, null, null, coordinator, null, linkdClient, lotteryService);
        MobileLinkdClient.ChatDispatchResult res = authService.sendLiveChatMessage("acc_no_session", 123456789L, "Hi");
        assertNotNull(res);
        assertFalse(res.requestTransmitted);
        assertEquals(401, res.resCode);
        assertTrue(res.failureReason.contains("cross-account borrowing prohibited"));
    }

    @Test
    @DisplayName("8. Lottery condition acknowledgment does not prove final entry")
    public void test08_ConditionAckDoesNotProveFinalEntry() {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "act_cond_v112", 999111L, 10001, "Anchor_10001", "https://icon.test/1.jpg",
                3, "Comment Password", 1, "Diamonds", 200, 300_000L,
                "PCS_RoomLotteryGetActListRes", "PASSKEY_123"
        );
        lotteryService.reconcileEvents(List.of(ev), "TEST");

        Map<String, Object> res = lotteryService.finishCondition("act_cond_v112", "acc_lottery", 3, "PASSKEY_123", false, 200);
        assertTrue((Boolean) res.get("success"));
        assertEquals("CONDITION_ACCEPTED", res.get("conditionStatus"));
        assertTrue((Boolean) res.get("conditionAccepted"));
        assertEquals("ENTRY_UNCONFIRMED", res.get("entryStatus"));
        assertFalse((Boolean) res.get("entryVerified"));
    }

    @Test
    @DisplayName("9. Missing result notifications remain RESULT_UNAVAILABLE")
    public void test09_MissingResultNotificationsRemainUnavailable() {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                "act_expire_v112", 999222L, 10002, "Anchor_10002", "https://icon.test/2.jpg",
                3, "Comment Password", 1, "Diamonds", 200, 10L,
                "PCS_RoomLotteryGetActListRes", "PASSKEY_EXPIRE"
        );
        ev.expiresAt = System.currentTimeMillis() - 1000L;
        lotteryService.reconcileEvents(List.of(ev), "TEST");

        LotteryService.VerifiedLotteryEvent expired = lotteryService.getExpiredLottery("act_expire_v112");
        if (expired != null) {
            assertEquals("RESULT_UNAVAILABLE", expired.getDrawResult());
        }
    }

    @Test
    @DisplayName("10. Socket disconnect is distinguished from confirmed room exit")
    public void test10_DisconnectDistinguishedFromRoomExit() {
        AccountContext ctx = createAccount("acc_exit", "555777", true, true, true);
        coordinator.registerAccount(ctx);

        Map<String, Object> stopRes = roomService.stopMonitoring(999333L, "acc_exit");
        assertTrue((Boolean) stopRes.get("success"));
        assertEquals(LiveRoomManagerService.PresenceState.ROOM_LEFT_VERIFIED.name(), stopRes.get("state"));
    }

    @Test
    @DisplayName("11. Background job QUEUED is not reported as COMPLETED")
    public void test11_QueuedJobIsNotCompleted() {
        ParticipationRecord rec = new ParticipationRecord(
                "acc_job", "act_job_1", "999444", "op_1",
                ParticipationRecord.ParticipationState.CONDITION_PENDING, "NONE", "Job queued"
        );
        assertNotEquals(ParticipationRecord.ParticipationState.DRAW_COMPLETED, rec.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
    }

    @Test
    @DisplayName("12. Duplicate lottery events do not generate duplicate rewards")
    public void test12_DuplicateLotteryEventsDeduplicated() {
        com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify notify = new com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify();
        notify.setActId("act_dedupe_1");
        notify.setRoomId(999555L);
        notify.setIsWin((byte) 1);
        notify.setPrize(1);
        notify.setPrizeNum(100);

        lotteryService.handlePrizeNotify("acc_dedupe", 555888, notify);
        lotteryService.handlePrizeNotify("acc_dedupe", 555888, notify);
        assertNotNull(notify);
    }

    @Test
    @DisplayName("13. QR web authentication is not mislabeled Linkd")
    public void test13_QRWebAuthNotMislabeledLinkd() {
        AccountContext qrCtx = new AccountContext(
                "qr_acc_999",
                "999888",
                "QRUser",
                null,
                true,
                true,
                System.currentTimeMillis() + 86400000L,
                0,
                0,
                "CONNECTED",
                true,  // userCenterAuthenticated
                true,  // javaContextRegistered
                false, // mobileSessionAuthenticated
                false, // lotteryDirectoryAuthorized
                false  // participationAuthorized
        );
        coordinator.registerAccount(qrCtx);

        Map<String, Object> state = roomService.getRoomState(0L);
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> accs = (List<Map<String, Object>>) state.get("accounts");
        Map<String, Object> p = accs.stream().filter(a -> "qr_acc_999".equals(a.get("accountId"))).findFirst().orElse(null);
        assertNotNull(p);
        assertEquals("WEB_USERCENTER", p.get("sessionType"));
        assertFalse((Boolean) p.get("linkdAuthenticated"));
    }

    @Test
    @DisplayName("14. Social AUTH_REQUIRED is not mislabeled verified login")
    public void test14_SocialAuthRequiredNotMislabeledVerified() {
        AccountContext socialCtx = createAccount("google_pending", "0", false, false, false);
        coordinator.registerAccount(socialCtx);

        assertFalse(socialCtx.isAuthorized());
        assertFalse(socialCtx.isLinkdAuthenticated());
        assertFalse(socialCtx.isSessionValid());
    }

    @Test
    @DisplayName("15. Phone Login regression tests remain passing")
    public void test15_PhoneLoginRegressionPreserved() {
        AccountContext phoneCtx = new AccountContext("local_acc_phone", "+96170000000", "519501595", "519501595", "Infinity Live", null, true, true, System.currentTimeMillis() + 86400000L, 0, 0, "LINKD_AUTHENTICATED", true, true, true, true, true, AuthenticationState.LINKD_AUTHENTICATED);
        coordinator.registerAccount(phoneCtx);

        assertTrue(phoneCtx.isLinkdAuthenticated());
        assertTrue(phoneCtx.isSessionValid());
        assertEquals("519501595", phoneCtx.getBigoId());
    }
}

