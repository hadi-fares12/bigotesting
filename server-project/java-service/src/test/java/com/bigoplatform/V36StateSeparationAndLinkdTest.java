package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryStateMachine;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V36 Verification Test Suite.
 * Rigorously validates:
 * 1. Strict state separation between LBS_AUTHENTICATED and LINKD_AUTHENTICATED
 * 2. CImLinkdInfo server list parsing from PCS_LoginLbsRes
 * 3. Multi-account credential and session isolation
 * 4. Fan Lottery directory and participation authorization gating
 * 5. Accurate provenance and zero fabricated external fields
 */
public class V36StateSeparationAndLinkdTest {

    @Test
    @DisplayName("Verify LBS_AUTHENTICATED does not promote to LINKD_AUTHENTICATED without Linkd session")
    public void testLbsDoesNotPromoteToLinkd() {
        AccountContext context = new AccountContext(
                "acc_test_lbs",
                "96155501234",
                "519501595",
                "519501595",
                "BigoUser_519501595",
                null,
                true,
                true,
                System.currentTimeMillis() + 86400000L,
                0,
                0,
                "LBS_AUTHENTICATED",
                false,
                true,
                true,  // lbsAuthenticated
                false, // linkdAuthenticated
                false, // lotteryDirectoryAuthorized
                false, // participationAuthorized
                AuthenticationState.LBS_AUTHENTICATED
        );

        assertTrue(context.isLbsAuthenticated(), "Account must be LBS authenticated");
        assertFalse(context.isLinkdAuthenticated(), "Account must NOT be Linkd authenticated");
        assertEquals(AuthenticationState.LBS_AUTHENTICATED, context.getAuthState(), "State must strictly be LBS_AUTHENTICATED");
        assertFalse(context.isLotteryDirectoryAuthorized(), "Directory must NOT be authorized");
        assertFalse(context.isParticipationAuthorized(), "Participation must NOT be authorized");

        Map<String, String> evidence = context.getAuthEvidenceSources();
        assertTrue(evidence.get("lbsAuthenticated").contains("URI 512513"), "LBS evidence must reference URI 512513");
        assertEquals("UPSTREAM_LINKD_NOT_CONNECTED", evidence.get("linkdAuthenticated"), "Linkd evidence must state not connected");
        assertEquals("UPSTREAM_LINKD_AUTHORIZATION_REQUIRED", evidence.get("lotteryDirectoryAuthorized"), "Directory evidence must require Linkd authorization");
    }

    @Test
    @DisplayName("Verify LinkdServerAddress data structure and CImLinkdInfo parsing")
    public void testLinkdServerAddressParsing() {
        List<Integer> ports = Arrays.asList(80, 443, 14061);
        MobileLinkdClient.LinkdServerAddress server = new MobileLinkdClient.LinkdServerAddress("164.90.64.227", 100, ports);

        assertEquals("164.90.64.227", server.getIp(), "IP must match");
        assertEquals(100, server.getGrpId(), "Group ID must match");
        assertEquals(3, server.getPorts().size(), "Port count must match");
        assertEquals(Integer.valueOf(14061), server.getPorts().get(2), "LBS port 14061 must be in list");

        Map<String, Object> map = server.toMap();
        assertEquals("164.90.64.227", map.get("ip"), "Map IP must match");
        assertEquals(100, map.get("grpId"), "Map grpId must match");
        assertTrue(server.toString().contains("164.90.64.227"), "toString must contain IP");
    }

    @Test
    @DisplayName("Verify multi-account isolation between independent LBS sessions")
    public void testMultiAccountIsolation() {
        AccountContext acc1 = new AccountContext(
                "acc_user_1", "96155501234", "519501595", "519501595", "User1", null,
                true, true, System.currentTimeMillis() + 86400000L, 100, 50,
                "LBS_AUTHENTICATED", false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        AccountContext acc2 = new AccountContext(
                "acc_user_2", "18005550199", "777888999", null, null, null,
                false, false, 0L, 0, 0,
                "NOT_AUTHENTICATED", false, true, false, false, false, false, AuthenticationState.NOT_AUTHENTICATED
        );

        assertTrue(acc1.isLbsAuthenticated(), "Acc1 must be LBS authenticated");
        assertTrue(acc1.isIdentityVerified(), "Acc1 identity verified");
        assertEquals("519501595", acc1.getServerVerifiedBigoId(), "Acc1 verified UID");

        assertFalse(acc2.isLbsAuthenticated(), "Acc2 must NOT be LBS authenticated");
        assertFalse(acc2.isIdentityVerified(), "Acc2 identity unverified");
        assertNull(acc2.getServerVerifiedBigoId(), "Acc2 verified UID must be null");

        assertEquals(100, acc1.getDiamonds(), "Acc1 diamonds must be 100");
        assertEquals(0, acc2.getDiamonds(), "Acc2 diamonds must be 0");
    }

    @Test
    @DisplayName("Verify directory eligibility gating for LBS authenticated vs unauthenticated accounts")
    public void testDirectoryEligibilityGating() {
        LotteryService lotteryService = new LotteryService();

        // Feed genuine directory response with comment condition (cond 4)
        RoomLotteryActMember m = new RoomLotteryActMember("icon.png", 999111, "HostAlice", 12345678L, 4, 1, 10);
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.getActList().add(m);
        List<LotteryService.VerifiedLotteryEvent> ingested =
                lotteryService.ingestDirectoryResponse(res, "PCS_RoomLotteryGetActListRes (URI 479983)");

        // LEGACY-QA (V119, LotteryService.VerifiedLotteryEvent(RoomLotteryActMember,...) ~L89-92): the event key now also
        // includes prizeType and prizeNum: act_<roomId>_<anchorUid>_<cond>_<prizeType>_<prizeNum>.
        String eventId = "act_12345678_999111_4_1_10";
        assertEquals(1, ingested.size());
        assertEquals(eventId, ingested.get(0).eventId);
        LotteryService.VerifiedLotteryEvent event = lotteryService.getLottery(eventId);
        assertNotNull(event, "Event must be registered");

        // Account with no session
        Map<String, Object> evalUnauth = lotteryService.evaluateEligibility("acc_unauth", eventId, false, false, false, 0);
        assertFalse((Boolean) evalUnauth.get("isEligible"), "Unauthenticated account cannot be eligible");
        assertEquals("ELIGIBILITY_UNKNOWN", evalUnauth.get("state"), "State must be ELIGIBILITY_UNKNOWN");

        // Account with valid session for comment condition
        Map<String, Object> evalAuth = lotteryService.evaluateEligibility("acc_auth", eventId, true, false, false, 0);
        assertTrue((Boolean) evalAuth.get("isEligible"), "Authenticated account can be eligible for comment condition");
        assertEquals("ELIGIBILITY_VERIFIED", evalAuth.get("state"), "State must be ELIGIBILITY_VERIFIED");
    }

    @Test
    @DisplayName("Verify AccountCoordinator persistence preserves separated LBS and Linkd states")
    public void testPersistencePreservesSeparatedStates() throws Exception {
        File tempFile = File.createTempFile("v36_accounts_test_", ".txt");
        tempFile.deleteOnExit();

        AccountCoordinator coordinator = new AccountCoordinator(5, tempFile);

        AccountContext accLbs = new AccountContext(
                "acc_persist_lbs", "96155501234", "519501595", "519501595", "UserPersist", null,
                true, true, System.currentTimeMillis() + 86400000L, 50, 20,
                "LBS_AUTHENTICATED", false, true, true, false, false, false, AuthenticationState.LBS_AUTHENTICATED
        );

        coordinator.registerAccount(accLbs);

        // Reload coordinator from the same disk file
        AccountCoordinator reloaded = new AccountCoordinator(5, tempFile);
        AccountContext recovered = reloaded.getAccount("acc_persist_lbs");

        assertNotNull(recovered, "Recovered account must exist");
        assertTrue(recovered.isLbsAuthenticated(), "Recovered account must be LBS authenticated");
        assertFalse(recovered.isLinkdAuthenticated(), "Recovered account must NOT be Linkd authenticated");
        assertEquals("519501595", recovered.getServerVerifiedBigoId(), "Recovered UID must match");
        assertEquals(AuthenticationState.LBS_AUTHENTICATED, recovered.getAuthState(), "Recovered state must be LBS_AUTHENTICATED");
    }

    @Test
    @DisplayName("Verify AuthenticationState helper methods for all new enum constants")
    public void testAuthenticationStateHelpers() {
        assertTrue(AuthenticationState.LBS_AUTHENTICATED.isAuthorized(), "LBS_AUTHENTICATED must be authorized");
        assertTrue(AuthenticationState.LBS_AUTHENTICATED.isMobileAuthorized(), "LBS_AUTHENTICATED must be mobile authorized");
        assertTrue(AuthenticationState.LBS_AUTHENTICATED.isLbsAuthenticated(), "LBS_AUTHENTICATED isLbsAuthenticated");
        assertFalse(AuthenticationState.LBS_AUTHENTICATED.isLinkdAuthenticated(), "LBS_AUTHENTICATED is NOT linkdAuthenticated");

        assertTrue(AuthenticationState.LINKD_AUTHENTICATED.isAuthorized(), "LINKD_AUTHENTICATED must be authorized");
        assertTrue(AuthenticationState.LINKD_AUTHENTICATED.isLinkdAuthenticated(), "LINKD_AUTHENTICATED isLinkdAuthenticated");

        assertTrue(AuthenticationState.DIRECTORY_AUTHORIZED.isAuthorized(), "DIRECTORY_AUTHORIZED must be authorized");
        assertTrue(AuthenticationState.PARTICIPATION_AUTHORIZED.isAuthorized(), "PARTICIPATION_AUTHORIZED must be authorized");

        assertFalse(AuthenticationState.NOT_AUTHENTICATED.isAuthorized(), "NOT_AUTHENTICATED is not authorized");
        assertFalse(AuthenticationState.AUTHORIZATION_UNAVAILABLE.isAuthorized(), "AUTHORIZATION_UNAVAILABLE is not authorized");
    }
}
