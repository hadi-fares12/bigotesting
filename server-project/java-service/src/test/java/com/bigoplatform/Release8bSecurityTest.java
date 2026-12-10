package com.bigoplatform;

import com.bigoplatform.api.HealthHandler;
import com.bigoplatform.api.MyLotteriesHandler;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.LogMask;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 8B security fixes (offline):
 * - defect 4 (Java side): the internal secret is accepted in headers only (never in the query string), compared in
 *   constant time; /internal/health without the secret returns status only;
 * - O-1: the hardcoded X-Internal-Token literal no longer authorizes a confirmed-state advance;
 * - Java phone logging: MobileLinkdClient log / failure lines never concatenate a raw phone or phone-as-userId.
 */
public class Release8bSecurityTest {

    private static final String SECRET = new AppConfig().getInternalSecret();

    private static LotteryService.VerifiedLotteryEvent ev(String id, long room, int anchor, int cond) {
        return new LotteryService.VerifiedLotteryEvent(id, room, anchor, "A_" + anchor, "", cond,
                RoomLotteryActMember.decodeCond(cond), 1, "Diamonds", 100, 300_000L, "QA", "VERIFIED_EVENT");
    }

    // ── defect 4: AuthInterceptor ────────────────────────────────────────────────────────────────────────────

    @Test
    public void querySecretIsRejected() {
        assertNotNull(SECRET);
        AuthInterceptor ai = new AuthInterceptor(new AppConfig());
        MockExchange q = new MockExchange("GET", "/internal/accounts?secret=" + SECRET, "");
        assertFalse(ai.isAuthorized(q), "secret in the query string must not authorize");
        MockExchange qLonger = new MockExchange("GET", "/internal/accounts?x=1&secret=" + SECRET + "extra", "");
        assertFalse(ai.isAuthorized(qLonger));
    }

    @Test
    public void headerSecretIsAcceptedAndWrongOrMissingIsRejected() {
        AuthInterceptor ai = new AuthInterceptor(new AppConfig());
        MockExchange ok = new MockExchange("GET", "/internal/accounts", "");
        ok.getRequestHeaders().set("X-Internal-Secret", SECRET);
        assertTrue(ai.isAuthorized(ok));
        MockExchange bearer = new MockExchange("GET", "/internal/accounts", "");
        bearer.getRequestHeaders().set("Authorization", "Bearer " + SECRET);
        assertTrue(ai.isAuthorized(bearer));
        MockExchange wrong = new MockExchange("GET", "/internal/accounts", "");
        wrong.getRequestHeaders().set("X-Internal-Secret", SECRET + "x");
        assertFalse(ai.isAuthorized(wrong));
        MockExchange prefix = new MockExchange("GET", "/internal/accounts", "");
        prefix.getRequestHeaders().set("X-Internal-Secret", SECRET.substring(0, SECRET.length() - 1));
        assertFalse(ai.isAuthorized(prefix));
        assertFalse(ai.isAuthorized(new MockExchange("GET", "/internal/accounts", "")));
    }

    @Test
    public void healthWithoutSecretReturnsStatusOnly() throws Exception {
        AppConfig cfg = new AppConfig();
        AuthInterceptor ai = new AuthInterceptor(cfg);
        HealthHandler h = new HealthHandler(ai, cfg, null);
        MockExchange anon = new MockExchange("GET", "/internal/health", "");
        h.handle(anon);
        assertEquals(200, anon.getResponseCode());
        String body = anon.body();
        assertTrue(body.contains("UP"), body);
        for (String leak : new String[] {"version", "jvm", "Memory", "threadCount", "proxy", "coordinator", "service"}) {
            assertFalse(body.contains(leak), "unauthenticated health must not include " + leak + ": " + body);
        }
    }

    // ── O-1 ──────────────────────────────────────────────────────────────────────────────────────────────

    @Test
    public void o1_hardcodedInternalTokenMustNotAuthorizeConfirmedAdvance() throws Exception {
        LotteryService svc = new LotteryService();
        svc.clearAll();
        svc.registerLottery(ev("evt_r8b_o1", 7002L, 8002, 3));
        svc.finishCondition("evt_r8b_o1", "acc_o1", 3, "pw", false, null);

        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);
        String body = "{\"accountId\":\"acc_o1\",\"eventId\":\"evt_r8b_o1\",\"nextState\":\"PARTICIPATION_CONFIRMED\","
                + "\"source\":\"PCS_RoomLotteryFinishCondRes (URI 336879)\"}";
        MockExchange ex = new MockExchange("POST", "/internal/my-lotteries/advance", body);
        ex.getRequestHeaders().set("X-Internal-Token", "bigo-internal-verified-v68");
        handler.handle(ex);

        assertEquals(403, ex.getResponseCode(), "hardcoded literal token must not authorize");
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED,
                svc.getParticipationRecord("acc_o1", "evt_r8b_o1").getState());
    }

    // ── Java phone logging ───────────────────────────────────────────────────────────────────────────────

    @Test
    public void logMaskKeepsOnlyLastTwoDigits() {
        assertEquals("***78", LogMask.maskId("9975550012378"));
        assertEquals("***17", LogMask.maskId("+997 5550 130017"));
        assertEquals("***", LogMask.maskId("12345"));
        assertEquals("null", LogMask.maskId(null));
        assertFalse(LogMask.maskId("9975550130017").contains("5550130"));
    }

    @Test
    public void mobileLinkdClientNeverConcatenatesRawPhoneIntoLogs() throws Exception {
        Path src = Paths.get("src/main/java/com/bigoplatform/accounts/MobileLinkdClient.java");
        String code = new String(Files.readAllBytes(src), StandardCharsets.UTF_8);
        // Any "+ <phone-ish variable>" in a string concatenation must go through LogMask.maskId(...).
        Pattern raw = Pattern.compile("\\+\\s*(fullPhone|lUserId|loginUserId|socialUserId|resolvedUserName)\\b(?!\\s*\\))");
        List<String> offenders = new java.util.ArrayList<>();
        String[] lines = code.split("\n");
        for (int i = 0; i < lines.length; i++) {
            String l = lines[i];
            if (!(l.contains("logger.") || l.contains("failureReason") || l.contains("\"Dispatched") || l.contains("bytes,"))) continue;
            Matcher m = raw.matcher(l);
            if (m.find()) offenders.add((i + 1) + ": " + l.trim());
        }
        assertTrue(offenders.isEmpty(), "raw phone/userId in log or failure text: " + offenders);
    }

    // ── minimal HttpExchange ─────────────────────────────────────────────────────────────────────────────

    static class MockExchange extends com.sun.net.httpserver.HttpExchange {
        private final String method; private final java.net.URI uri;
        private final java.io.ByteArrayInputStream in; private final java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        private final com.sun.net.httpserver.Headers rq = new com.sun.net.httpserver.Headers(), rs = new com.sun.net.httpserver.Headers();
        private int code = -1;
        MockExchange(String m, String u, String b) { method = m; uri = java.net.URI.create(u); in = new java.io.ByteArrayInputStream(b.getBytes(StandardCharsets.UTF_8)); }
        String body() { return out.toString(StandardCharsets.UTF_8); }
        @Override public com.sun.net.httpserver.Headers getRequestHeaders() { return rq; }
        @Override public com.sun.net.httpserver.Headers getResponseHeaders() { return rs; }
        @Override public java.net.URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public com.sun.net.httpserver.HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public java.io.InputStream getRequestBody() { return in; }
        @Override public java.io.OutputStream getResponseBody() { return out; }
        @Override public void sendResponseHeaders(int c, long l) { code = c; }
        @Override public java.net.InetSocketAddress getRemoteAddress() { return new java.net.InetSocketAddress("127.0.0.1", 1); }
        @Override public int getResponseCode() { return code; }
        @Override public java.net.InetSocketAddress getLocalAddress() { return new java.net.InetSocketAddress("127.0.0.1", 2); }
        @Override public String getProtocol() { return "HTTP/1.1"; }
        @Override public Object getAttribute(String n) { return null; }
        @Override public void setAttribute(String n, Object v) {}
        @Override public void setStreams(java.io.InputStream i, java.io.OutputStream o) {}
        @Override public com.sun.net.httpserver.HttpPrincipal getPrincipal() { return null; }
    }
}
