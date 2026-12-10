package com.bigoplatform;

import com.bigoplatform.api.LotteryDirectoryHandler;
import com.bigoplatform.api.ProviderDispatchGate;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.safety.ProviderSafetyStateStore;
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
import java.nio.file.Files;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 8 integration QA (8A was written on the pre-release-6 base): the 8A ProviderDispatchGate must also honour the
 * release-6 participation 466 breaker ("466 = hard stop"), which lives in LotteryService's protection state. Before
 * this fix an operator finish-condition / claim-reward joined the room and dispatched while that breaker was open,
 * and /internal/lottery/safety-status (read by the Node gate) reported providerDispatchBlocked=false.
 * Offline: the provider is the 8A local stub (no sockets).
 */
public class Release8IntegrationQaTest {

    private static final long ROOM = 7634197345250392115L;
    private static final int ANCHOR = 889244077;
    private static final String PROP = "bigo.lotteryProtection.stateFile";

    /** A LotteryService whose release-6 protection state has the participation 466 breaker OPEN (loaded from disk). */
    private static LotteryService serviceWith466Open(File dir) throws Exception {
        File f = new File(dir, "lottery_participation_protection.json");
        long now = System.currentTimeMillis();
        Files.writeString(f.toPath(), "{\"version\":1,\"operatorDisabled\":false,\"accountCooldowns\":{},\"roomCircuits\":{},"
                + "\"participation466OpenUntilMs\":" + (now + 10 * 60_000L) + ",\"participation466Count\":1,"
                + "\"participation466LastAtMs\":" + now + "}", StandardCharsets.UTF_8);
        String prev = System.getProperty(PROP);
        System.setProperty(PROP, f.getAbsolutePath());
        try {
            LotteryService svc = new LotteryService();
            svc.clearAll();
            assertEquals(true, svc.getParticipationProtectionSnapshot().get("participation466Open"), "fixture: breaker open");
            return svc;
        } finally {
            if (prev == null) System.clearProperty(PROP); else System.setProperty(PROP, prev);
        }
    }

    private static void event(LotteryService svc, String eventId, int cond) {
        LotteryService.VerifiedLotteryEvent ev = new LotteryService.VerifiedLotteryEvent(
                eventId, ROOM, ANCHOR, "Anchor", "https://icon.test/a.jpg", cond, RoomLotteryActMember.decodeCond(cond),
                1, "Diamonds", 100, 300_000L, "PCS_RoomLotteryGetActListRes", "VERIFIED_EVENT");
        ev.setPrizePersonNum(2);
        if (cond == 3) ev.setPasskey("PASS");
        svc.registerLottery(ev);
    }

    private static File tempDir() throws IOException {
        return Files.createTempDirectory("r8qa-466").toFile();
    }

    @Test
    @DisplayName("gate: an open release-6 participation 466 breaker blocks every provider dispatch (fail closed)")
    void gateHonoursParticipation466Breaker() throws Exception {
        LotteryService svc = serviceWith466Open(tempDir());
        assertEquals("PARTICIPATION_466_BREAKER_OPEN", ProviderDispatchGate.blockReason(svc, null, null, "acc_x"));
        assertEquals("PARTICIPATION_466_BREAKER_OPEN", ProviderDispatchGate.blockReason(svc, null, null, null));
        // control: a fresh service with no breaker state is not blocked by this rule
        LotteryService clean = new LotteryService();
        clean.clearAll();
        assertNull(ProviderDispatchGate.blockReason(clean, null, null, "acc_x"));
    }

    @Test
    @DisplayName("finish-condition: participation 466 breaker open -> 423, no join, no chat, no dispatch, no record")
    void finishConditionRefusedWhile466Open() throws Exception {
        LotteryService svc = serviceWith466Open(tempDir());
        event(svc, "evt_r8qa_466", 3);
        Release8aTruthfulParticipationTest.StubProvider p = new Release8aTruthfulParticipationTest.StubProvider(svc);
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, p, null);
        int[] st = new int[1];
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("eventId", "evt_r8qa_466");
        body.put("accountId", "acc_466");
        body.put("condType", 3);
        body.put("content", "PASS");
        Map<String, Object> res = post(h, "/internal/lottery/finish-condition", body, st);
        assertEquals(423, st[0]);
        assertEquals("PARTICIPATION_466_BREAKER_OPEN", res.get("blockReason"));
        assertEquals(0, p.total(), "no network action while the 466 breaker is open");
        ParticipationRecord rec = svc.getParticipationRecord("acc_466", "evt_r8qa_466");
        assertNull(rec, "nothing recorded");
    }

    @Test
    @DisplayName("safety-status: Node's gate sees providerDispatchBlocked=true while the participation 466 breaker is open")
    void safetyStatusReports466() throws Exception {
        File dir = tempDir();
        LotteryService svc = serviceWith466Open(dir);
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(null, svc, null, null, null);
        h.setProviderSafetyStateStore(new ProviderSafetyStateStore(new File(dir, "provider_safety_state.json")));
        MockExchange ex = new MockExchange("GET", "/internal/lottery/safety-status", "");
        h.handle(ex);
        Map<String, Object> res = JsonUtil.parseObject(ex.getResponseBodyAsString());
        assertEquals(200, ex.getResponseCode());
        assertEquals(true, res.get("providerDispatchBlocked"));
        assertEquals("PARTICIPATION_466_BREAKER_OPEN", res.get("providerDispatchBlockReason"));
    }

    // ------------------------------------------------------------------ helpers

    private static Map<String, Object> post(com.sun.net.httpserver.HttpHandler handler, String path, Map<String, Object> body, int[] status) throws Exception {
        MockExchange ex = new MockExchange("POST", path, JsonUtil.stringify(body));
        handler.handle(ex);
        status[0] = ex.getResponseCode();
        return JsonUtil.parseObject(ex.getResponseBodyAsString());
    }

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
