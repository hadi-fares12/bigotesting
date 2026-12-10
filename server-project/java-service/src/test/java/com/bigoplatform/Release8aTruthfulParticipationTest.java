package com.bigoplatform;

import com.bigoplatform.accounts.MobileAuthenticationService;
import com.bigoplatform.accounts.MobileLinkdClient;
import com.bigoplatform.api.LotteryDirectoryHandler;
import com.bigoplatform.api.LotteryParticipateHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.RoomLotteryActMember;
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
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 8a (defects 1 and 2): a participation or a reward is recorded as confirmed ONLY from a provider answer
 * decoded inside Java. Caller-supplied resCodes are ignored, failed room joins are not turned into made-up resCodes,
 * and nothing is sent while the emergency pause is on. Offline: the provider is a local stub, no sockets.
 */
public class Release8aTruthfulParticipationTest {

    private static final long ROOM = 7634197345250392115L;
    private static final int ANCHOR = 889244077;

    private static LotteryService service() {
        LotteryService svc = new LotteryService();
        svc.clearAll();
        return svc;
    }

    private static void event(LotteryService svc, String eventId, int cond) {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                eventId, ROOM, ANCHOR, "Anchor", "https://icon.test/a.jpg", cond, RoomLotteryActMember.decodeCond(cond),
                1, "Diamonds", 100, 300_000L, "PCS_RoomLotteryGetActListRes", "VERIFIED_EVENT");
        ev.setPrizePersonNum(2);
        if (cond == 3) ev.setPasskey("PASS");
        svc.registerLottery(ev);
    }

    /** Offline provider stub. Counts every would-be network action. */
    static class StubProvider extends MobileAuthenticationService {
        final AtomicInteger joins = new AtomicInteger();
        final AtomicInteger finishDispatches = new AtomicInteger();
        final AtomicInteger takeAwards = new AtomicInteger();
        final AtomicInteger chats = new AtomicInteger();
        boolean joinOk = true;
        Integer finishResCode = 200;   // null = transmitted, no reply
        Integer takeAwardResCode = 0;  // null = transmitted, no reply

        StubProvider(LotteryService ls) { super(null, null, null, null, null, null, ls); }

        int total() { return joins.get() + finishDispatches.get() + takeAwards.get() + chats.get(); }

        @Override
        public MobileLinkdClient.RoomEnterResult enterLiveRoom(String accountId, long roomId, int ownerUid) {
            joins.incrementAndGet();
            MobileLinkdClient.RoomEnterResult r = new MobileLinkdClient.RoomEnterResult();
            r.requestTransmitted = true;
            r.joinVerified = joinOk;
            if (!joinOk) r.failureReason = "stub: join not admitted";
            return r;
        }

        @Override
        public MobileLinkdClient.FinishConditionDispatchResult dispatchFinishCondition(String accountId,
                com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq req) {
            finishDispatches.incrementAndGet();
            MobileLinkdClient.FinishConditionDispatchResult r = new MobileLinkdClient.FinishConditionDispatchResult();
            r.requestTransmitted = true;
            r.evidence = "stub-transmitted";
            if (finishResCode != null) r.response = new com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes(1, finishResCode, "x");
            return r;
        }

        @Override
        public MobileLinkdClient.TakeAwardResult dispatchTakeAward(String accountId,
                com.bigoplatform.protocol.PCS_GetRoomLotteryReq req) {
            takeAwards.incrementAndGet();
            MobileLinkdClient.TakeAwardResult r = new MobileLinkdClient.TakeAwardResult();
            r.requestTransmitted = true;
            r.evidence = "stub-transmitted";
            if (takeAwardResCode != null) r.response = new com.bigoplatform.protocol.PCS_GetRoomLotteryRes(1, takeAwardResCode);
            return r;
        }

        @Override
        public MobileLinkdClient.ChatDispatchResult sendLiveChatMessage(String accountId, long roomId, String text, int ownerUid) {
            chats.incrementAndGet();
            return null;
        }
    }

    private static Map<String, Object> post(com.sun.net.httpserver.HttpHandler handler, String path, Map<String, Object> body, int[] status) throws Exception {
        MockExchange ex = new MockExchange("POST", path, JsonUtil.stringify(body));
        handler.handle(ex);
        status[0] = ex.getResponseCode();
        return JsonUtil.parseObject(ex.getResponseBodyAsString());
    }

    private static Map<String, Object> finishBody(String eventId, String accountId, int cond, Object forgedResCode) {
        Map<String, Object> b = new LinkedHashMap<>();
        b.put("eventId", eventId);
        b.put("accountId", accountId);
        b.put("condType", cond);
        b.put("content", cond == 3 ? "PASS" : "");
        if (forgedResCode != null) b.put("upstreamResCode", forgedResCode);
        return b;
    }

    private static void assertNotConfirmed(ParticipationRecord rec) {
        if (rec == null) return;
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, rec.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, rec.getState());
        assertNotEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, rec.getState());
        assertFalse(rec.isRequestTransmitted(), "nothing was transmitted");
    }

    // ------------------------------------------------------------------ defect 1: finish-condition

    @Test
    @DisplayName("finish-condition: a caller-supplied upstreamResCode=200 never confirms participation")
    void forgedResCodeDoesNotConfirm() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_forged", 3);
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/finish-condition", finishBody("evt_r8a_forged", "acc_a", 3, 200), st);
        assertEquals(200, st[0]);
        assertEquals(false, res.get("participationConfirmed"));
        assertNull(res.get("upstreamResCode"), "no resCode was received from BIGO");
        assertEquals(true, res.get("clientSuppliedResCodeIgnored"));
        assertFalse(String.valueOf(res.get("trustedResponseEvidence")).contains("resCode=200"));
        assertNotConfirmed(svc.getParticipationRecord("acc_a", "evt_r8a_forged"));
    }

    @Test
    @DisplayName("finish-condition: a forged code does not skip the dispatch; only the provider ack produced in Java confirms")
    void providerAckInsideJavaConfirms() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_real", 3);
        StubProvider p = new StubProvider(svc);
        p.finishResCode = 200;
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/finish-condition", finishBody("evt_r8a_real", "acc_b", 3, 436), st);
        assertEquals(1, p.finishDispatches.get(), "the caller's code must not skip the real dispatch");
        assertEquals(true, res.get("participationConfirmed"));
        assertEquals(200, ((Number) res.get("upstreamResCode")).intValue(), "the code is the provider's, not the caller's 436");
        ParticipationRecord rec = svc.getParticipationRecord("acc_b", "evt_r8a_real");
        assertTrue(rec.isRequestTransmitted());
        assertTrue(rec.getState() == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW
                || rec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED);
    }

    @Test
    @DisplayName("finish-condition: transmitted without a reply stays AWAITING, never confirmed")
    void transmittedNoReplyIsNotConfirmed() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_noreply", 0);
        StubProvider p = new StubProvider(svc);
        p.finishResCode = null;
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/finish-condition", finishBody("evt_r8a_noreply", "acc_c", 0, 200), st);
        assertEquals(false, res.get("participationConfirmed"));
        assertEquals("AWAITING_UPSTREAM_CONFIRMATION", res.get("errorCode"));
        assertNull(res.get("upstreamResCode"));
    }

    @Test
    @DisplayName("finish-condition: a failed room join is not recorded as a made-up provider rejection (resCode 403)")
    void failedJoinIsNotAFabricatedRejection() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_join", 3);
        StubProvider p = new StubProvider(svc);
        p.joinOk = false;
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/finish-condition", finishBody("evt_r8a_join", "acc_d", 3, null), st);
        assertEquals(0, p.finishDispatches.get());
        assertNull(res.get("upstreamResCode"));
        assertNotEquals("UPSTREAM_REQUEST_REJECTED", res.get("errorCode"));
        assertEquals(false, res.get("roomJoinVerified"));
        ParticipationRecord rec = svc.getParticipationRecord("acc_d", "evt_r8a_join");
        assertNotNull(rec);
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_REJECTED, rec.getState());
        assertNotConfirmed(rec);
    }

    @Test
    @DisplayName("finish-condition: emergency pause -> 423, no join, no chat, no dispatch, no record")
    void pausedSendsNothing() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_paused", 3);
        svc.setEmergencyPause(true, "TEST");
        StubProvider p = new StubProvider(svc);
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/finish-condition", finishBody("evt_r8a_paused", "acc_e", 3, 200), st);
        assertEquals(423, st[0]);
        assertEquals("BLOCKED_BY_PROVIDER_SAFETY", res.get("errorCode"));
        assertEquals("EMERGENCY_PAUSE", res.get("blockReason"));
        assertEquals(0, p.total(), "no network action while paused");
        assertNull(svc.getParticipationRecord("acc_e", "evt_r8a_paused"));
    }

    // ------------------------------------------------------------------ defect 2: claim-reward

    private static void resultConfirmed(LotteryService svc, String eventId, String acc) {
        // Simulates a provider-confirmed participation + drawn result at the service level (internal API, not HTTP).
        svc.finishCondition(eventId, acc, 3, "PASS", false, 200);
        svc.getParticipationRecord(acc, eventId).advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "Linkd", "Draw finished");
    }

    @Test
    @DisplayName("claim-reward: a caller-supplied upstreamResCode=0 never marks REWARD_VERIFIED")
    void forgedClaimDoesNotVerifyReward() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_claim_forged", 3);
        resultConfirmed(svc, "evt_r8a_claim_forged", "acc_f");
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("eventId", "evt_r8a_claim_forged");
        body.put("accountId", "acc_f");
        body.put("upstreamResCode", 0);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/claim-reward", body, st);
        assertEquals(false, res.get("awardClaimed"));
        assertNull(res.get("verifiedReward"));
        assertEquals("CLAIM_REQUEST_PREPARED", res.get("errorCode"));
        assertEquals(true, res.get("clientSuppliedResCodeIgnored"));
        assertEquals(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, svc.getParticipationRecord("acc_f", "evt_r8a_claim_forged").getState());
    }

    @Test
    @DisplayName("claim-reward: only a PCS_GetRoomLotteryRes decoded in Java verifies the reward")
    void realTakeAwardVerifiesReward() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_claim_real", 3);
        resultConfirmed(svc, "evt_r8a_claim_real", "acc_g");
        StubProvider p = new StubProvider(svc);
        p.takeAwardResCode = 0;
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("eventId", "evt_r8a_claim_real");
        body.put("accountId", "acc_g");
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/claim-reward", body, st);
        assertEquals(1, p.takeAwards.get());
        assertEquals("REWARD_VERIFIED", res.get("errorCode"));
        assertEquals(0, ((Number) res.get("upstreamResCode")).intValue());
        assertEquals(ParticipationRecord.ParticipationState.REWARD_VERIFIED, svc.getParticipationRecord("acc_g", "evt_r8a_claim_real").getState());
    }

    @Test
    @DisplayName("claim-reward: emergency pause -> 423 and no takeAward is sent")
    void pausedClaimSendsNothing() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_claim_paused", 3);
        resultConfirmed(svc, "evt_r8a_claim_paused", "acc_h");
        svc.setEmergencyPause(true, "TEST");
        StubProvider p = new StubProvider(svc);
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("eventId", "evt_r8a_claim_paused");
        body.put("accountId", "acc_h");
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/claim-reward", body, st);
        assertEquals(423, st[0]);
        assertEquals(0, p.total());
        assertEquals(false, res.get("awardClaimed"));
    }

    // ------------------------------------------------------------------ /internal/lottery/participate over HTTP

    @Test
    @DisplayName("participate (HTTP): caller-supplied upstreamResCode / rewardVerified never confirm anything")
    void participateHttpIgnoresForgedResult() throws Exception {
        LotteryService svc = service();
        event(svc, "evt_r8a_part", 4);
        com.bigoplatform.accounts.AccountCoordinator coord = new com.bigoplatform.accounts.AccountCoordinator(5);
        coord.registerAccount(new com.bigoplatform.accounts.AccountContext(
                "acc_p", "+1 800****300", "5003", "5003", "User5003", "http://av.jpg",
                true, true, System.currentTimeMillis() + 86400000L, 100, 0, "CONNECTED",
                false, true, true, true, true, true,
                com.bigoplatform.accounts.AuthenticationState.AUTHENTICATED_MOBILE, null, System.currentTimeMillis(), 200, 1L));
        LotteryParticipateHandler h = new LotteryParticipateHandler(null, coord, svc);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_p");
        body.put("actId", "evt_r8a_part");
        body.put("upstreamResCode", 200);
        body.put("rewardVerified", true);
        int[] st = new int[1];
        Map<String, Object> res = post(h, "/internal/lottery/participate", body, st);
        assertEquals(false, res.get("serverConfirmed"));
        assertNotEquals("REWARD_VERIFIED", res.get("participationStatus"));
        assertNotEquals("PARTICIPATION_CONFIRMED", res.get("participationStatus"));
        assertEquals(true, res.get("clientSuppliedResultIgnored"));
        assertNotConfirmed(svc.getParticipationRecord("acc_p", "evt_r8a_part"));
    }

    // ------------------------------------------------------------------ helpers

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

        String getResponseBodyAsString() { return responseBody.toString(StandardCharsets.UTF_8); }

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
