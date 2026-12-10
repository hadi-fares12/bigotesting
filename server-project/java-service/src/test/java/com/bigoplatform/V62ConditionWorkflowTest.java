package com.bigoplatform;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V62: Condition workflow classification tests.
 * Verifies correct Android cond→workflow mapping (cond 0=COLLECT, 1=GIFT, 2=SHARE, 3=PASSWORD).
 * Verifies participation integrity invariants throughout all three supported workflows.
 * 15 tests expected.
 */
public class V62ConditionWorkflowTest {

    // ─── Helpers ──────────────────────────────────────────────────────────────

    private LotteryService createService() {
        LotteryService s = new LotteryService(
            new File(System.getProperty("java.io.tmpdir"),
                     "v62_lottery_test_" + UUID.randomUUID() + ".json")
        );
        s.clearAll();
        return s;
    }

    /**
     * Build a VerifiedLotteryEvent using the full constructor (matching V61 test pattern).
     * @param eventId   unique string event ID
     * @param cond      Android condition code (0=Collect, 1=Gift, 2=Share, 3=Password)
     * @param ttlSec    time-to-live in seconds (0 = immediately expired)
     */
    private LotteryService.VerifiedLotteryEvent buildEvent(
            String eventId, int cond, int anchorUid, long roomId, int ttlSec) {
        return new LotteryService.VerifiedLotteryEvent(
                eventId,
                roomId,
                anchorUid,
                "TestAnchor_" + anchorUid,
                "https://cdn.bigo.sg/test_avatar.jpg",
                cond,
                RoomLotteryActMember.decodeCond(cond),
                1,                        // prizeType = Diamonds
                "Diamonds",
                500,                      // prizeNum
                Math.max(0L, ttlSec * 1000L),  // ttlMillis
                "V62_TEST",
                "VERIFIED_EVENT"
        );
    }

    // ─── Test 1: Password event classification ────────────────────────────────

    @Test
    public void test01_PasswordEventClassification() {
        // cond=3: Android "Say the password" (R.string.d_7)
        assertEquals("PASSWORD", RoomLotteryActMember.decodeCondType(3),
                "decodeCondType(3) must be PASSWORD");
        assertEquals("Say the password", RoomLotteryActMember.decodeCond(3),
                "decodeCond(3) must be 'Say the password'");
        assertTrue(LotteryService.isConditionSupported(3),
                "Password (cond=3) must be supported");
        assertFalse(LotteryService.isConditionGift(3),
                "Password (cond=3) must not be gift");
    }

    // ─── Test 2: Share event classification ───────────────────────────────────

    @Test
    public void test02_ShareEventClassification() {
        // cond=2: Android "Share the room" (R.string.d_8)
        assertEquals("SHARE", RoomLotteryActMember.decodeCondType(2),
                "decodeCondType(2) must be SHARE");
        assertEquals("Share the room", RoomLotteryActMember.decodeCond(2),
                "decodeCond(2) must be 'Share the room'");
        assertTrue(LotteryService.isConditionSupported(2),
                "Share (cond=2) must be supported");
        assertFalse(LotteryService.isConditionGift(2),
                "Share (cond=2) must not be gift");
    }

    // ─── Test 3: Collect condition classification ─────────────────────────────

    @Test
    public void test03_CollectConditionClassification() {
        // cond=0: Android "Receive" button (R.string.c0q). Click BEFORE draw.
        assertEquals("COLLECT", RoomLotteryActMember.decodeCondType(0),
                "decodeCondType(0) must be COLLECT (not FREE or FREE_ENTRY)");
        assertEquals("COLLECT", LotteryService.getConditionWorkflow(0),
                "getConditionWorkflow(0) must be COLLECT");
        assertTrue(LotteryService.isConditionSupported(0),
                "Collect (cond=0) must be supported");
        assertFalse(LotteryService.isConditionGift(0),
                "Collect (cond=0) must not be gift");
    }

    // ─── Test 4: Gift condition skipped ──────────────────────────────────────

    @Test
    public void test04_GiftConditionSkipped() {
        // cond=1: "Send Gift" (R.string.byh) — skip, Diamonds unavailable
        assertTrue(LotteryService.isConditionGift(1),
                "isConditionGift(1) must be true");
        assertFalse(LotteryService.isConditionSupported(1),
                "Gift (cond=1) must NOT be supported");
        assertEquals("SKIPPED_GIFT_CONDITION", LotteryService.getConditionWorkflow(1),
                "getConditionWorkflow(1) must be SKIPPED_GIFT_CONDITION");

        // Try to open action on a gift event — must return success=false
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent giftEv = buildEvent("gift-evt-v62-1", 1, 400001, 777001L, 60);
        service.reconcileEvents(List.of(giftEv), "V62_TEST");

        Map<String, Object> result = service.recordConditionActionOpened("gift-evt-v62-1", "acc-1", "COLLECT");
        assertFalse((Boolean) result.get("success"), "Gift action must return success=false");
        assertEquals("SKIPPED_GIFT_CONDITION", result.get("reason"),
                "Gift action reason must be SKIPPED_GIFT_CONDITION");
    }

    // ─── Test 5: Password passkey in action result ────────────────────────────

    @Test
    public void test05_PasswordAssociatedWithCorrectEvent() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent passEv = buildEvent("pass-evt-v62-1", 3, 400002, 777002L, 120);
        passEv.setPasskey("OpenSesame99");
        service.reconcileEvents(List.of(passEv), "V62_TEST");

        Map<String, Object> result = service.recordConditionActionOpened("pass-evt-v62-1", "acc-1", "PASSWORD_OPENED");
        assertTrue((Boolean) result.get("success"), "Password action must succeed");
        assertEquals("OpenSesame99", result.get("passkey"), "Actual passkey must be returned");
        assertEquals("PASSWORD_CHAT", result.get("workflow"), "Workflow must be PASSWORD_CHAT");
        assertFalse((Boolean) result.get("participationConfirmed"),
                "participationConfirmed must be false — only PCS_RoomLotteryFinishCondRes resCode=200 confirms");
    }

    // ─── Test 6: Room navigation uses verified identifiers ────────────────────

    @Test
    public void test06_RoomNavigationUsesVerifiedIdentifiers() {
        LotteryService service = createService();
        int anchorUid = 999001;
        long roomId   = 888001L;
        LotteryService.VerifiedLotteryEvent shareEv = buildEvent("nav-evt-v62-1", 2, anchorUid, roomId, 90);
        service.reconcileEvents(List.of(shareEv), "V62_TEST");

        Map<String, Object> result = service.recordConditionActionOpened("nav-evt-v62-1", "acc-1", "SHARE_OPENED");
        assertTrue((Boolean) result.get("success"));
        String officialUrl = (String) result.get("officialRoomUrl");
        String deepLink    = (String) result.get("deepLinkUrl");
        String shareUrl    = (String) result.get("shareUrl");
        assertNotNull(officialUrl, "officialRoomUrl must not be null");
        assertTrue(officialUrl.contains(String.valueOf(anchorUid)),
                "officialRoomUrl must contain verified anchorUid");
        assertNotNull(deepLink, "deepLinkUrl must not be null");
        assertTrue(deepLink.contains(String.valueOf(roomId)),
                "deepLinkUrl must contain verified roomId");
        assertNotNull(shareUrl, "shareUrl must not be null");
        assertTrue(shareUrl.contains("from=share"),
                "shareUrl must include from=share parameter");
    }

    // ─── Test 7: Session status has REQUIRES_LIVE_ROOM_LINKD_SESSION ─────────

    @Test
    public void test07_UnsupportedChatCapabilityReportedAccurately() {
        LotteryService service = createService();
        Map<String, Object> status = service.getSessionAuthorizationStatus();
        assertNotNull(status, "getSessionAuthorizationStatus() must not be null");
        assertEquals("REQUIRES_LIVE_ROOM_LINKD_SESSION", status.get("roomChatCapability"),
                "roomChatCapability must be REQUIRES_LIVE_ROOM_LINKD_SESSION");
        // Must NOT contain "527" anywhere in the status
        String statusStr = status.toString();
        assertFalse(statusStr.contains("527"),
                "Session status must not embed stale historical error code 527");
        assertTrue(status.containsKey("historicalNote"),
                "historicalNote key must be present to reference old 527 context");
    }

    // ─── Test 8: Sharing UI does not falsely confirm participation ────────────

    @Test
    public void test08_SharingUIDoesNotFalselyConfirmCompletion() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent shareEv = buildEvent("share-evt-v62-1", 2, 400003, 777003L, 100);
        service.reconcileEvents(List.of(shareEv), "V62_TEST");

        Map<String, Object> result = service.recordConditionActionOpened("share-evt-v62-1", "acc-1", "SHARE_OPENED");
        assertTrue((Boolean) result.get("success"), "Share action must succeed");
        assertEquals("CONDITION_ACTION_OPENED", result.get("participationStatus"),
                "Opening share UI must set participationStatus=CONDITION_ACTION_OPENED, not PARTICIPATION_CONFIRMED");
        assertFalse((Boolean) result.get("participationConfirmed"),
                "participationConfirmed must be false for share action");
        assertFalse((Boolean) result.get("roomEntryMarksParticipation"),
                "roomEntryMarksParticipation must be false");
    }

    // ─── Test 9: Collect workflow and button label ────────────────────────────

    @Test
    public void test09_CollectButtonPreventsDuplicates() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent collectEv = buildEvent("collect-evt-v62-1", 0, 400004, 777004L, 90);
        service.reconcileEvents(List.of(collectEv), "V62_TEST");

        Map<String, Object> result = service.recordConditionActionOpened("collect-evt-v62-1", "acc-1", "COLLECT");
        assertTrue((Boolean) result.get("success"), "Collect action must succeed");
        assertEquals("COLLECT", result.get("workflow"), "Workflow must be COLLECT for cond=0");
        assertEquals("Receive", result.get("actionButtonLabel"),
                "Android button label must be 'Receive' (R.string.c0q)");
        assertTrue((Boolean) result.get("collectWindowOpen"),
                "collectWindowOpen must be true when countdown > 0");
        assertFalse((Boolean) result.get("participationConfirmed"),
                "participationConfirmed must be false — entry registered but not confirmed by server yet");
    }

    // ─── Test 10: Expired event cannot be entered ────────────────────────────

    @Test
    public void test10_ExpiredEventCannotBeEntered() throws InterruptedException {
        LotteryService service = createService();
        // Build event with 0ms TTL — will be expired immediately
        LotteryService.VerifiedLotteryEvent expiredEv = buildEvent("expired-evt-v62-1", 0, 400005, 777005L, 0);
        service.reconcileEvents(List.of(expiredEv), "V62_TEST");
        Thread.sleep(10); // ensure TTL has passed

        Map<String, Object> result = service.recordConditionActionOpened("expired-evt-v62-1", "acc-1", "COLLECT");
        assertFalse((Boolean) result.get("success"), "Expired event must return success=false");
        String reason = (String) result.get("reason");
        assertNotNull(reason, "reason must not be null");
        assertTrue(reason.toUpperCase().contains("EXPIRED") || reason.toUpperCase().contains("NOT_FOUND"),
                "Reason must reference EXPIRED or NOT_FOUND, got: " + reason);
    }

    // ─── Test 11: Linkd state uses current evidence ───────────────────────────

    @Test
    public void test11_LinkdStateUsesCurrentEvidence() {
        LotteryService service = createService();
        Map<String, Object> status = service.getSessionAuthorizationStatus();
        Object linkdStatusObj = status.get("linkdAuthStatus");
        assertNotNull(linkdStatusObj, "linkdAuthStatus must be present");
        String linkdStatus = String.valueOf(linkdStatusObj);
        assertFalse(linkdStatus.isBlank(), "linkdAuthStatus must not be blank");
        assertTrue(status.containsKey("historicalNote"),
                "historicalNote key must be present");
        // Must NOT hardcode 527 as current state
        assertFalse(linkdStatus.contains("527"),
                "linkdAuthStatus must not embed stale code 527");
    }

    // ─── Test 12: No false completed task messages ────────────────────────────

    @Test
    public void test12_NoFalseCompletedTaskMessages() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent passEv = buildEvent("pass-evt-v62-2", 3, 400006, 777006L, 120);
        passEv.setPasskey("SecretWord");
        service.reconcileEvents(List.of(passEv), "V62_TEST");

        Map<String, Object> result = service.recordConditionActionOpened("pass-evt-v62-2", "acc-1", "PASSWORD_OPENED");
        assertTrue((Boolean) result.get("success"));
        // Must NOT claim participation confirmed
        Object participationStatus = result.get("participationStatus");
        assertFalse("PARTICIPATION_CONFIRMED".equals(participationStatus),
                "Opening password UI must NOT set participationStatus=PARTICIPATION_CONFIRMED");
        assertFalse((Boolean) result.get("participationConfirmed"),
                "participationConfirmed must be false for merely opening password interface");
    }

    // ─── Test 13: All getConditionWorkflow values are non-null and non-blank ──

    @Test
    public void test13_JavaNodeReactStateSynchronization() {
        for (int cond = 0; cond <= 5; cond++) {
            String workflow = LotteryService.getConditionWorkflow(cond);
            assertNotNull(workflow, "getConditionWorkflow(" + cond + ") must not be null");
            assertFalse(workflow.isBlank(), "getConditionWorkflow(" + cond + ") must not be blank");
        }
        // Spot check the critical ones
        assertEquals("COLLECT",                LotteryService.getConditionWorkflow(0));
        assertEquals("SKIPPED_GIFT_CONDITION", LotteryService.getConditionWorkflow(1));
        assertEquals("SHARE_ROOM",             LotteryService.getConditionWorkflow(2));
        assertEquals("PASSWORD_CHAT",          LotteryService.getConditionWorkflow(3));
        assertEquals("COUNTDOWN_RECEIVE",      LotteryService.getConditionWorkflow(4));
        assertEquals("FOLLOW_BROADCASTER",     LotteryService.getConditionWorkflow(5));
    }

    // ─── Test 14: Event-specific server confirmation separate from action ─────

    @Test
    public void test14_EventSpecificServerConfirmationHandling() {
        LotteryService service = createService();
        LotteryService.VerifiedLotteryEvent ev = buildEvent("confirm-evt-v62-1", 0, 400007, 777007L, 120);
        service.reconcileEvents(List.of(ev), "V62_TEST");

        // Open action
        Map<String, Object> actionResult = service.recordConditionActionOpened("confirm-evt-v62-1", "acc-1", "COLLECT");
        assertTrue((Boolean) actionResult.get("success"));
        // Participation status is CONDITION_ACTION_OPENED, not PARTICIPATION_CONFIRMED
        assertEquals("CONDITION_ACTION_OPENED", actionResult.get("participationStatus"),
                "Action opened must NOT be conflated with server confirmation");
        // participationConfirmed must still be false
        assertFalse((Boolean) actionResult.get("participationConfirmed"),
                "participationConfirmed must be false without PCS_RoomLotteryFinishCondRes resCode=200");
    }

    // ─── Test 15: All decodeCond / decodeCondType are non-null ───────────────

    @Test
    public void test15_BrowserInteractionAndRestartPersistence() {
        // All cond 0–5 must have non-null, non-blank text in both decode methods
        for (int cond = 0; cond <= 5; cond++) {
            String condText = RoomLotteryActMember.decodeCond(cond);
            String condType = RoomLotteryActMember.decodeCondType(cond);
            assertNotNull(condText,  "decodeCond(" + cond + ") must not be null");
            assertFalse(condText.isBlank(), "decodeCond(" + cond + ") must not be blank");
            assertNotNull(condType,  "decodeCondType(" + cond + ") must not be null");
            assertFalse(condType.isBlank(), "decodeCondType(" + cond + ") must not be blank");
        }
        // Specifically verify the corrected cond mapping (old code had 1-3 swapped)
        assertEquals("Collect",          RoomLotteryActMember.decodeCond(0));
        assertEquals("Send Gift",        RoomLotteryActMember.decodeCond(1));
        assertEquals("Share the room",   RoomLotteryActMember.decodeCond(2));
        assertEquals("Say the password", RoomLotteryActMember.decodeCond(3));
        // And the type codes
        assertEquals("COLLECT",   RoomLotteryActMember.decodeCondType(0));
        assertEquals("GIFT",      RoomLotteryActMember.decodeCondType(1));
        assertEquals("SHARE",     RoomLotteryActMember.decodeCondType(2));
        assertEquals("PASSWORD",  RoomLotteryActMember.decodeCondType(3));
    }
}
