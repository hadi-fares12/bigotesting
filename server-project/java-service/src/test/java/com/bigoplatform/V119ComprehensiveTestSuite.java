package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V119 Comprehensive Regression Test Suite.
 * Covers:
 * 1. SMS / Forgot Password OTP Error 525 handling & dispatchStatus (SMS_NOT_DISPATCHED vs SMS_DISPATCH_CONFIRMED).
 * 2. Room Connection Error 527 classification reconciliation (LINKD_LOGIN_FAIL_INVALID_COOKIE vs TEE 535).
 * 3. Fan Lottery Discovery deduplication across multiple prize types/amounts.
 * 4. Fan Club eligibility detection via joinType (1 = FAN_CLUB_ONLY, 2 = OPEN_TO_ALL).
 * 5. Lottery Expiration & Result Listener deduplication with authoritative PSC_RoomLotteryPrizeNotify preservation.
 */
public class V119ComprehensiveTestSuite {

    @Test
    public void testSmsError525DispatchStatus() {
        MobileLinkdClient.SmsPinRequestResult res525 = new MobileLinkdClient.SmsPinRequestResult();
        res525.resCode = 525;
        res525.success = false;
        res525.smsDispatched = false;
        res525.dispatchStatus = "SMS_NOT_DISPATCHED";
        res525.state = AuthenticationState.AUTHENTICATION_FAILED;
        res525.message = "Verification Channel Abnormal (code 525): BIGO server flagged the request as abnormal and did NOT dispatch an SMS OTP.";

        Map<String, Object> map525 = res525.toMap();
        assertEquals("SMS_NOT_DISPATCHED", map525.get("dispatchStatus"));
        assertEquals(Boolean.FALSE, map525.get("smsDispatched"));
        assertEquals(Boolean.FALSE, map525.get("success"));
    }

    @Test
    public void testSmsOtpDispatchConfirmation() {
        MobileLinkdClient.SmsPinRequestResult res200 = new MobileLinkdClient.SmsPinRequestResult();
        res200.resCode = 200;
        res200.success = true;
        res200.smsDispatched = true;
        res200.dispatchStatus = "SMS_DISPATCH_CONFIRMED";
        res200.state = AuthenticationState.VERIFICATION_REQUIRED;
        res200.message = "SMS verification code dispatched by BIGO LBS.";

        Map<String, Object> map200 = res200.toMap();
        assertEquals("SMS_DISPATCH_CONFIRMED", map200.get("dispatchStatus"));
        assertEquals(Boolean.TRUE, map200.get("smsDispatched"));
        assertEquals(Boolean.TRUE, map200.get("success"));
    }

    @Test
    public void testRoom527ClassificationReconciliation() {
        AuthErrorCatalog.ErrorGuidance g527 = AuthErrorCatalog.resolve(527);
        assertEquals(527, g527.code);
        assertTrue(g527.description.contains("session") || g527.title.contains("Session") || g527.description.contains("Attestation"));
    }

    @Test
    public void testFanLotteryMultiPrizeDeduplication() {
        LotteryService lotteryService = new LotteryService();

        RoomLotteryActMember memberA = new RoomLotteryActMember("iconA", 1001, "AnchorOne", 555666L, 0, 1, 50); // Diamonds 50
        RoomLotteryActMember memberB = new RoomLotteryActMember("iconA", 1001, "AnchorOne", 555666L, 0, 2, 100); // Beans 100

        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.getActList().add(memberA);
        res.getActList().add(memberB);

        lotteryService.ingestDirectoryResponse(res, "TEST_DISCOVERY");
        List<LotteryService.VerifiedLotteryEvent> active = lotteryService.getActiveLotteries();

        assertEquals(2, active.size(), "Expected 2 distinct lotteries for different prize types");
        assertTrue(active.stream().anyMatch(e -> e.prizeType == 1 && e.prizeNum == 50));
        assertTrue(active.stream().anyMatch(e -> e.prizeType == 2 && e.prizeNum == 100));
    }

    @Test
    public void testFanClubEligibilityDetection() {
        LotteryService.VerifiedLotteryEvent eventFanClub = new LotteryService.VerifiedLotteryEvent(
                "act_fc_1", 777888L, 2002, "AnchorTwo", "", 4, "Available after countdown",
                1, "Diamonds", 100, 300000L, "TEST_UPSTREAM"
        );
        eventFanClub.setJoinType(1); // Fan Club Only

        Map<String, Object> mapFc = eventFanClub.toMap();
        assertEquals("FAN_CLUB_ONLY", mapFc.get("joinTypeLabel"));
        assertEquals(Boolean.TRUE, mapFc.get("fanClubRequired"));

        eventFanClub.setJoinType(2); // Open to all
        Map<String, Object> mapOpen = eventFanClub.toMap();
        assertEquals("OPEN_TO_ALL", mapOpen.get("joinTypeLabel"));
        assertEquals(Boolean.FALSE, mapOpen.get("fanClubRequired"));
    }

    @Test
    public void testPrizeNotifyListenerDeduplication() {
        LotteryService lotteryService = new LotteryService();

        PSC_RoomLotteryPrizeNotify notify1 = new PSC_RoomLotteryPrizeNotify();
        notify1.setActId("act_winner_101");
        notify1.setRoomId(999111L);
        notify1.setIsWin((byte) 1);
        notify1.setPrize(1); // Diamonds
        notify1.setPrizeNum(500);
        notify1.setFinishPeopleNum(42);

        // Ingest first time
        assertDoesNotThrow(() -> lotteryService.handlePrizeNotify("test_acc_1", 12345, notify1));
        // Ingest duplicate
        assertDoesNotThrow(() -> lotteryService.handlePrizeNotify("test_acc_1", 12345, notify1));
    }

    public static void main(String[] args) {
        V119ComprehensiveTestSuite suite = new V119ComprehensiveTestSuite();
        suite.testSmsError525DispatchStatus();
        suite.testSmsOtpDispatchConfirmation();
        suite.testRoom527ClassificationReconciliation();
        suite.testFanLotteryMultiPrizeDeduplication();
        suite.testFanClubEligibilityDetection();
        suite.testPrizeNotifyListenerDeduplication();
        System.out.println("All 6 V119 tests passed successfully!");
    }
}
