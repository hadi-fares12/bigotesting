package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.api.LotteryDirectoryHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpContext;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpPrincipal;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.*;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V70: Reward Integrity, False Confirmation Prevention, and Room-State Integrity Test Suite.
 *
 * Verifies:
 * 1. Strict rejection of reward claims for skipped conditions (Gift, Fan Club, Follow).
 * 2. Rejection of claims without confirmed participation.
 * 3. Prevention of treating serialized claim packets as collection proof.
 * 4. Authoritative server response requirement for REWARD_VERIFIED.
 * 5. Separation of total prize, recipients, and individual award amount.
 * 6. Honest classification of BROWSER_VIEW presence as unverified local view context.
 * 7. Preservation of 64-bit room IDs as exact strings across layers.
 * 8. Consistency of account participation authorization flags for authenticated sessions.
 */
public class V70RewardIntegrityAndRoomStateTest {

    private LotteryService createService() {
        LotteryService svc = new LotteryService();
        svc.clearAll();
        return svc;
    }

    private LotteryService.VerifiedLotteryEvent buildEvent(LotteryService svc, String eventId, long roomId, int anchorUid, int cond, int prizeNum, int recipients, String passkey) {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                eventId,
                roomId,
                anchorUid,
                "Anchor_" + anchorUid,
                "https://icon.test/" + anchorUid + ".jpg",
                cond,
                RoomLotteryActMember.decodeCond(cond),
                1,
                "Diamonds",
                prizeNum,
                300_000L,
                "PCS_RoomLotteryGetActListRes",
                "VERIFIED_EVENT"
        );
        ev.setPrizePersonNum(recipients);
        if (passkey != null) ev.setPasskey(passkey);
        svc.registerLottery(ev);
        return ev;
    }

    private Map<String, Object> executeClaimReward(LotteryService svc, Map<String, Object> requestBody, int expectedStatus) throws Exception {
        AuthInterceptor auth = new AuthInterceptor(new com.bigoplatform.config.AppConfig());
        LotteryDirectoryHandler handler = new LotteryDirectoryHandler(auth, svc);
        String jsonBody = JsonUtil.stringify(requestBody);
        MockExchange ex = new MockExchange("POST", "/internal/lottery/claim-reward", jsonBody);
        ex.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");

        handler.handle(ex);
        assertEquals(expectedStatus, ex.getResponseCode(), "HTTP response code mismatch for /claim-reward");
        return JsonUtil.parseObject(ex.getResponseBodyAsString());
    }

    @Test
    @DisplayName("1. Claim reward is strictly rejected (400) for skipped Gift condition (cond=1)")
    public void test01_ClaimRewardRejectedForSkippedGiftCondition() throws Exception {
        LotteryService svc = createService();
        String eventId = "evt_gift_v70_skip";
        buildEvent(svc, eventId, 7634197345250392115L, 889244077, 1, 100, 3, null);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v70_gift");
        body.put("eventId", eventId);
        body.put("roomId", "7634197345250392115");

        Map<String, Object> res = executeClaimReward(svc, body, 400);
        assertFalse((Boolean) res.get("success"));
        assertEquals("GIFT_CONDITION_SKIPPED", res.get("errorCode"));
        assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("awardClaimed"));
        assertNull(res.get("verifiedReward"));
        assertNull(res.get("confirmedAccountCredit"));
        assertTrue(((String) res.get("message")).contains("Gift lotteries are strictly skipped"));
    }

    @Test
    @DisplayName("2. Claim reward is strictly rejected (400) for Countdown without record (cond=4) and Follow (cond=5)")
    public void test02_ClaimRewardRejectedForSkippedFanClubAndFollow() throws Exception {
        LotteryService svc = createService();
        String fanClubEvt = "evt_fanclub_v70";
        String followEvt = "evt_follow_v70";
        buildEvent(svc, fanClubEvt, 1001L, 2001, 4, 50, 1, null);
        buildEvent(svc, followEvt, 1002L, 2002, 5, 50, 1, null);

        Map<String, Object> bodyFan = new LinkedHashMap<>();
        bodyFan.put("accountId", "acc_v70_fan");
        bodyFan.put("eventId", fanClubEvt);
        Map<String, Object> resFan = executeClaimReward(svc, bodyFan, 400);
        assertEquals("NO_PARTICIPATION_RECORD", resFan.get("errorCode"));
        assertFalse((Boolean) resFan.get("awardClaimed"));

        Map<String, Object> bodyFollow = new LinkedHashMap<>();
        bodyFollow.put("accountId", "acc_v70_follow");
        bodyFollow.put("eventId", followEvt);
        Map<String, Object> resFollow = executeClaimReward(svc, bodyFollow, 400);
        assertEquals("CONDITION_SKIPPED", resFollow.get("errorCode"));
        assertFalse((Boolean) resFollow.get("awardClaimed"));
    }

    @Test
    @DisplayName("3. Claim reward is rejected (400) when account has no participation record")
    public void test03_ClaimRewardRejectedWhenNoParticipationRecord() throws Exception {
        LotteryService svc = createService();
        String eventId = "evt_pw_v70_nopart";
        buildEvent(svc, eventId, 7634197345250392115L, 889244077, 3, 300, 3, "SECRET123");

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_ghost_viewer");
        body.put("eventId", eventId);
        body.put("roomId", "7634197345250392115");

        Map<String, Object> res = executeClaimReward(svc, body, 400);
        assertFalse((Boolean) res.get("success"));
        assertEquals("NO_PARTICIPATION_RECORD", res.get("errorCode"));
        assertEquals("NOT_SUBMITTED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("awardClaimed"));
        assertNull(res.get("verifiedReward"));
    }

    @Test
    @DisplayName("4. Claim reward is rejected (400) when draw is not completed (e.g. PARTICIPATION_CONFIRMED / WAITING_FOR_DRAW)")
    public void test04_ClaimRewardRejectedWhenDrawNotCompleted() throws Exception {
        LotteryService svc = createService();
        String eventId = "evt_pw_v70_running";
        buildEvent(svc, eventId, 5001L, 6001, 3, 200, 2, "RUNNING_PASS");

        // User finishes password condition -> server confirmed with upstream resCode=200
        svc.finishCondition(eventId, "acc_v70_running", 3, "RUNNING_PASS", false, 200);
        ParticipationRecord rec = svc.getParticipationRecord("acc_v70_running", eventId);
        assertNotNull(rec);
        // LEGACY-QA (V121): on upstream resCode=200 LotteryService.finishCondition advances PARTICIPATION_CONFIRMED ->
        // WAITING_FOR_DRAW while the draw has not fired (~L2376-2385). WAITING_FOR_DRAW is only reachable via
        // PARTICIPATION_CONFIRMED, so this still proves an authoritative confirmation happened.
        assertEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v70_running");
        body.put("eventId", eventId);
        body.put("roomId", "5001");

        Map<String, Object> res = executeClaimReward(svc, body, 400);
        assertFalse((Boolean) res.get("success"));
        assertEquals("DRAW_NOT_COMPLETED", res.get("errorCode"));
        assertEquals("WAITING_FOR_DRAW", res.get("participationStatus"));
        assertFalse((Boolean) res.get("awardClaimed"));
        assertNull(res.get("verifiedReward"));
    }

    @Test
    @DisplayName("5. Packet preparation without authoritative result does NOT claim award or verify reward")
    public void test05_ClaimRewardPacketPreparationWithoutAuthoritativeResultDoesNotClaim() throws Exception {
        LotteryService svc = createService();
        String eventId = "evt_collect_v70_draw";
        buildEvent(svc, eventId, 7001L, 8001, 0, 150, 3, null);

        // Account confirms participation then draw expires -> RESULT_CONFIRMED
        svc.finishCondition(eventId, "acc_v70_draw", 0, "", false, 200);
        ParticipationRecord rec = svc.getParticipationRecord("acc_v70_draw", eventId);
        assertNotNull(rec);
        rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "Linkd_DrawExpired", "Draw countdown reached zero");

        // User initiates claim RPC without providing upstream result
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v70_draw");
        body.put("eventId", eventId);
        body.put("roomId", "7001");

        Map<String, Object> res = executeClaimReward(svc, body, 200);
        assertTrue((Boolean) res.get("success"));
        assertEquals("CLAIM_REQUEST_PREPARED", res.get("errorCode"));
        assertEquals("RESULT_CONFIRMED", res.get("participationStatus"));
        assertFalse((Boolean) res.get("awardClaimed"), "Serialized packet must NEVER claim award without upstream confirmation");
        assertNull(res.get("verifiedReward"), "verifiedReward must be null before authoritative upstream confirmation");
        assertNull(res.get("confirmedAccountCredit"), "confirmedAccountCredit must be null before authoritative upstream confirmation");
        assertFalse((Boolean) res.get("stateAdvanced"));
        assertEquals(570863, res.get("marshalledUri"));
        assertNotNull(res.get("framedPacketBase64"));
    }

    @Test
    @DisplayName("6. Separate total lottery prize, recipients count, and individual award amount")
    public void test06_ClaimRewardPrizeSeparationTotalVsIndividual() throws Exception {
        LotteryService svc = createService();
        String eventId = "evt_prize_sep_v70";
        buildEvent(svc, eventId, 9001L, 9002, 3, 450, 3, "SHARE_KEY");

        // Advance account to RESULT_CONFIRMED
        svc.finishCondition(eventId, "acc_sep", 3, "SHARE_KEY", false, 200);
        ParticipationRecord rec = svc.getParticipationRecord("acc_sep", eventId);
        rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "Linkd", "Draw finished");

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_sep");
        body.put("eventId", eventId);
        body.put("roomId", "9001");

        Map<String, Object> res = executeClaimReward(svc, body, 200);
        assertEquals(450, ((Number) res.get("totalPrizeAmount")).intValue());
        assertEquals(3, ((Number) res.get("recipientsCount")).intValue());
        assertEquals(150, ((Number) res.get("individualAwardAmount")).intValue());
        assertEquals("450 Diamonds", res.get("totalPrizeText"));
        assertEquals("150 Diamonds", res.get("individualAwardText"));
    }

    @Test
    @DisplayName("7. Authoritative upstream success (resCode=0) advances RESULT_CONFIRMED to REWARD_VERIFIED")
    public void test07_AuthoritativeUpstreamSuccessAdvancesToRewardVerified() throws Exception {
        LotteryService svc = createService();
        String eventId = "evt_claim_success_v70";
        buildEvent(svc, eventId, 9101L, 9202, 3, 100, 2, "SUCCESS_KEY");

        // Advance account to RESULT_CONFIRMED
        svc.finishCondition(eventId, "acc_win", 3, "SUCCESS_KEY", false, 200);
        ParticipationRecord rec = svc.getParticipationRecord("acc_win", eventId);
        rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "Linkd", "Draw finished");

        // Release 8a: a caller-supplied upstreamResCode is NOT provider evidence and must not verify anything.
        Map<String, Object> forged = new LinkedHashMap<>();
        forged.put("accountId", "acc_win");
        forged.put("eventId", eventId);
        forged.put("roomId", "9101");
        forged.put("upstreamResCode", 0);
        Map<String, Object> forgedRes = executeClaimReward(svc, forged, 200);
        assertEquals("CLAIM_REQUEST_PREPARED", forgedRes.get("errorCode"));
        assertFalse((Boolean) forgedRes.get("awardClaimed"));
        assertNull(forgedRes.get("verifiedReward"));
        assertEquals(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, rec.getState());

        // Dispatched takeAward RPC returned resCode=0 from BIGO Linkd (decoded inside Java; offline provider stub)
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_win");
        body.put("eventId", eventId);
        body.put("roomId", "9101");

        Release8aTruthfulParticipationTest.StubProvider provider = new Release8aTruthfulParticipationTest.StubProvider(svc);
        provider.takeAwardResCode = 0;
        AuthInterceptor auth = new AuthInterceptor(new com.bigoplatform.config.AppConfig());
        LotteryDirectoryHandler handler = new LotteryDirectoryHandler(auth, svc, null, provider, null);
        MockExchange ex = new MockExchange("POST", "/internal/lottery/claim-reward", JsonUtil.stringify(body));
        ex.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");
        handler.handle(ex);
        assertEquals(200, ex.getResponseCode(), "HTTP response code mismatch for /claim-reward");
        Map<String, Object> res = JsonUtil.parseObject(ex.getResponseBodyAsString());
        assertEquals(1, provider.takeAwards.get());
        assertTrue((Boolean) res.get("success"));
        assertEquals("REWARD_VERIFIED", res.get("errorCode"));
        assertEquals("REWARD_VERIFIED", res.get("participationStatus"));
        assertTrue((Boolean) res.get("awardClaimed"));
        assertTrue((Boolean) res.get("stateAdvanced"));
        assertEquals("50 Diamonds", res.get("verifiedReward"));
        assertEquals("50 Diamonds", res.get("confirmedAccountCredit"));

        // Verify participation record in service was updated
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
        assertTrue(rec.getConfirmationSource().contains("takeAward"));
    }

    @Test
    @DisplayName("8. Room presence truthfully reports LOCAL_VIEW_CONTEXT and independentlyVerified=false")
    public void test08_RoomPresenceReportsLocalViewContextWithoutFalselyClaimingIndependentVerification() {
        LotteryService svc = createService();
        svc.recordAccountRoomPresence("acc_pres_1", 7634197345250392115L, 889244077, "evt_pres_1", "BROWSER_VIEW");

        LotteryService.RoomPresenceEntry presence = svc.getAccountRoomPresence("acc_pres_1");
        assertNotNull(presence);
        Map<String, Object> m = presence.toMap();
        assertEquals("acc_pres_1", m.get("accountId"));
        assertEquals("7634197345250392115", m.get("roomId"));
        assertEquals(889244077, m.get("anchorUid"));
        assertEquals("BROWSER_VIEW", m.get("presenceMode"));
        assertEquals(false, m.get("independentlyVerified"), "Browser view must NOT claim independent verification");
        assertEquals("LOCAL_VIEW_CONTEXT", m.get("presenceStatus"));
        assertEquals(false, m.get("externalSocketAttested"));
        assertTrue(((String) m.get("capabilityNotice")).contains("libanti.so rCode 527"));
    }

    @Test
    @DisplayName("9. 64-bit room IDs are strictly preserved as exact strings without JS precision loss")
    public void test09_PreserveLarge64BitRoomIdPrecision() {
        LotteryService svc = createService();
        long bigRoomId = 7634197345250392115L; // Exceeds Number.MAX_SAFE_INTEGER (9007199254740991)
        LotteryService.VerifiedLotteryEvent ev = buildEvent(svc, "evt_big_id", bigRoomId, 12345, 0, 100, 1, null);

        Map<String, Object> m = ev.toMap();
        assertEquals("7634197345250392115", m.get("roomId"), "Room ID must be preserved as exact string");
        assertEquals("7634197345250392115", m.get("roomIdNum"), "roomIdNum must be exact string to prevent 53-bit truncation");

        // Verify RoomLotteryActMember round-trip preserves 64-bit precision as string
        RoomLotteryActMember member = new RoomLotteryActMember("act_1", 12345, "Anchor", bigRoomId, 0, 1, 100);
        Map<String, Object> memberMap = member.toMap();
        assertEquals("7634197345250392115", memberMap.get("roomId"));
        assertEquals("7634197345250392115", memberMap.get("roomIdNum"));
    }

    @Test
    @DisplayName("10. Authenticated mobile session has participationAuthorized=true without conflicting flags")
    public void test10_AuthenticatedAccountHasParticipationAuthorizedTrue() {
        AccountCoordinator coordinator = new AccountCoordinator(10);
        AccountContext acc = new AccountContext(
                "acc_auth_test",
                "+961 555****234",
                "519501595",
                "519501595",
                "BigoUser_519501595",
                "https://avatar.test/519501595.jpg",
                true,  // isAuthorized
                true,  // isSessionValid
                System.currentTimeMillis() + 86400000L,
                100,
                708,
                "CONNECTED",
                false, // userCenterAuthenticated
                true,  // javaContextRegistered
                true,  // lbsAuthenticated
                true,  // linkdAuthenticated
                true,  // lotteryDirectoryAuthorized
                true,  // participationAuthorized
                com.bigoplatform.accounts.AuthenticationState.AUTHENTICATED_MOBILE
        );
        coordinator.registerAccount(acc);

        AccountContext stored = coordinator.getAccount("acc_auth_test");
        assertNotNull(stored);
        assertTrue(stored.isAuthorized());
        assertTrue(stored.isSessionValid());
        assertTrue(stored.isLinkdAuthenticated());
        assertTrue(stored.isLotteryDirectoryAuthorized());
        assertTrue(stored.isParticipationAuthorized(), "Authenticated Linkd account must have participationAuthorized=true");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // MockHttpExchange for unit testing HttpHandlers without socket
    // ─────────────────────────────────────────────────────────────────────────
    private static class MockExchange extends HttpExchange {
        private final String method;
        private final URI uri;
        private final ByteArrayInputStream requestBody;
        private final ByteArrayOutputStream responseBody = new ByteArrayOutputStream();
        private final Headers requestHeaders = new Headers();
        private final Headers responseHeaders = new Headers();
        private int responseCode = -1;

        MockExchange(String method, String uriString, String body) {
            this.method = method;
            this.uri = URI.create(uriString);
            this.requestBody = new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
            this.requestHeaders.set("Content-Type", "application/json");
        }

        public String getResponseBodyAsString() {
            return responseBody.toString(StandardCharsets.UTF_8);
        }

        @Override public Headers getRequestHeaders() { return requestHeaders; }
        @Override public Headers getResponseHeaders() { return responseHeaders; }
        @Override public URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public InputStream getRequestBody() { return requestBody; }
        @Override public OutputStream getResponseBody() { return responseBody; }
        @Override public void sendResponseHeaders(int rCode, long responseLength) { this.responseCode = rCode; }
        @Override public InetSocketAddress getRemoteAddress() { return new InetSocketAddress("127.0.0.1", 12345); }
        @Override public int getResponseCode() { return responseCode; }
        @Override public InetSocketAddress getLocalAddress() { return new InetSocketAddress("127.0.0.1", 8082); }
        @Override public String getProtocol() { return "HTTP/1.1"; }
        @Override public Object getAttribute(String name) { return null; }
        @Override public void setAttribute(String name, Object value) {}
        @Override public void setStreams(InputStream i, OutputStream o) {}
        @Override public HttpPrincipal getPrincipal() { return null; }
    }
}
