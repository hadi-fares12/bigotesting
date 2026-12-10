package com.bigoplatform;

import com.bigoplatform.api.MyLotteriesHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpContext;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpPrincipal;
import org.junit.jupiter.api.Test;

import java.io.*;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Real wins were persisted by Node with prize_amount=0. handlePrizeNotify moves the won event to
 * expiredLotteries, and /internal/my-lotteries/all only enriches from active events, so the
 * event-level verifiedReward was null. The fix exposes the per-record provider evidence
 * (trustedResponseEvidence) that Node now parses. Offline: no sockets, no Linkd, no DB.
 */
public class V135MyLotteriesPrizeEvidenceTest {

    @SuppressWarnings("unchecked")
    @Test
    public void wonRecordExposesProviderPrizeEvidence() throws Exception {
        LotteryService svc = new LotteryService();
        svc.clearAll();
        String eventId = "16603_actid_9000000000000000001";
        long roomId = 4242L;
        svc.registerLottery(new LotteryService.VerifiedLotteryEvent(
                eventId, roomId, 777, "Anchor_test", "https://icon.test/a.jpg", 0,
                RoomLotteryActMember.decodeCond(0), 1, "Diamonds", 50, 300_000L,
                "UPSTREAM_LINKD_PROVENANCE", "VERIFIED_EVENT"));
        svc.recordParticipation(new ParticipationRecord("acc_v135_win", eventId, String.valueOf(roomId), null,
                ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "TEST", "entered"));
        svc.recordParticipation(new ParticipationRecord("acc_v135_lose", eventId, String.valueOf(roomId), null,
                ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "TEST", "entered"));

        svc.handlePrizeNotify("acc_v135_win", 111, notify(eventId, roomId, (byte) 1, 1, 5));
        svc.handlePrizeNotify("acc_v135_lose", 222, notify(eventId, roomId, (byte) 0, 0, 0));

        MockExchange ex = new MockExchange("GET", "/internal/my-lotteries/all");
        new MyLotteriesHandler(null, svc).handle(ex);
        assertEquals(200, ex.responseCode);
        Map<String, Object> resp = JsonUtil.parseObject(ex.body.toString(StandardCharsets.UTF_8));
        List<Map<String, Object>> recs = (List<Map<String, Object>>) resp.get("records");
        Map<String, Object> win = find(recs, "acc_v135_win");
        Map<String, Object> lose = find(recs, "acc_v135_lose");

        assertEquals("REWARD_VERIFIED", win.get("state"));
        // Root cause reproduced: the won event is no longer active, so event-level fields are null.
        assertNull(win.get("verifiedReward"), "event-level verifiedReward is null after a win (root cause)");
        // Fix: the provider evidence is exposed per record, in the exact shape Node parses.
        assertEquals("PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=5 Diamonds, finishPeopleNum=3",
                win.get("trustedResponseEvidence"));
        assertTrue(String.valueOf(lose.get("trustedResponseEvidence")).contains("isWin=0"));
        assertNotEquals("REWARD_VERIFIED", lose.get("state"));
    }

    private static PSC_RoomLotteryPrizeNotify notify(String actId, long roomId, byte isWin, int prize, int prizeNum) {
        PSC_RoomLotteryPrizeNotify n = new PSC_RoomLotteryPrizeNotify();
        n.setActId(actId);
        n.setRoomId(roomId);
        n.setIsWin(isWin);
        n.setPrize(prize);
        n.setPrizeNum(prizeNum);
        n.setFinishPeopleNum(3);
        return n;
    }

    private static Map<String, Object> find(List<Map<String, Object>> recs, String accountId) {
        for (Map<String, Object> r : recs) if (accountId.equals(r.get("accountId"))) return r;
        fail("record not found for " + accountId);
        return null;
    }

    private static class MockExchange extends HttpExchange {
        private final String method;
        private final URI uri;
        private final Headers reqH = new Headers();
        private final Headers resH = new Headers();
        final ByteArrayOutputStream body = new ByteArrayOutputStream();
        int responseCode = -1;

        MockExchange(String method, String uri) { this.method = method; this.uri = URI.create(uri); }

        @Override public Headers getRequestHeaders() { return reqH; }
        @Override public Headers getResponseHeaders() { return resH; }
        @Override public URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public InputStream getRequestBody() { return new ByteArrayInputStream(new byte[0]); }
        @Override public OutputStream getResponseBody() { return body; }
        @Override public void sendResponseHeaders(int rCode, long len) { this.responseCode = rCode; }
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
