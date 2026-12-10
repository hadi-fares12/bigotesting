package com.bigoplatform.accounts;

import com.bigoplatform.api.LotteryDirectoryHandler;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.safety.ProviderSafetyStartup;
import com.bigoplatform.safety.ProviderSafetyStateStore;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpContext;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpPrincipal;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.*;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Provider-safety pauses survive a (simulated) restart: new store + new service instances on the same file. */
class ProviderSafetyPersistenceIntegrationTest {
    @TempDir
    Path tmp;

    private File stateFile() { return tmp.resolve("data").resolve("provider_safety_state.json").toFile(); }

    private static MobileAuthenticationService newService(LotteryService ls) {
        return new MobileAuthenticationService(null, null, null, null, null, null, ls);
    }

    @Test
    void directoryCircuitAndAccountRestrictionsSurviveRestart() {
        long now = System.currentTimeMillis();
        MobileAuthenticationService first = newService(new LotteryService());
        first.setProviderSafetyStateStore(new ProviderSafetyStateStore(stateFile()));
        first.recordDirectoryAccountRestriction("local_acc_961_7279", now);
        first.recordDirectoryAccountRestriction("local_acc_961_2903", now);
        first.openDirectoryCircuit(now, "PROVIDER_LOTTERY_BLACKLIST_MULTIPLE_ACCOUNTS");
        long openUntil = first.getDirectoryCircuitOpenUntil();
        assertTrue(openUntil >= now + MobileAuthenticationService.DIRECTORY_RESTRICTION_PAUSE_MS - 1);
        assertTrue(stateFile().isFile());

        // restart
        LotteryService ls2 = new LotteryService();
        MobileAuthenticationService second = newService(ls2);
        assertEquals(0L, second.getDirectoryCircuitOpenUntil(), "in-memory store (test default) starts closed");
        second.setProviderSafetyStateStore(new ProviderSafetyStateStore(stateFile()));
        assertEquals(openUntil, second.getDirectoryCircuitOpenUntil());
        assertNotNull(second.getDirectoryRestrictedUntil("local_acc_961_7279"));
        assertNotNull(second.getDirectoryRestrictedUntil("local_acc_961_2903"));
        assertNull(second.getDirectoryRestrictedUntil("other"));

        Map<String, Object> probe = second.getLastDirectoryProbe();
        assertNotNull(probe.get("circuitOpenUntil"));
        Map<String, Object> r = second.refreshLiveDirectoryFromLinkd(false);
        assertEquals(Boolean.TRUE, r.get("skipped"));
        assertTrue(String.valueOf(r.get("reason")).equals("DIRECTORY_CIRCUIT_OPEN_PROVIDER_BLACKLIST")
                || String.valueOf(r.get("reason")).equals("NOT_YET_DUE_OR_BACKOFF_ACTIVE"), String.valueOf(r));
    }

    @Test
    void restoredWindowIsCappedAtOneRestrictionPeriod() throws Exception {
        long now = System.currentTimeMillis();
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(stateFile());
        s.recordDirectoryCircuitOpen(now + 1000L * MobileAuthenticationService.DIRECTORY_RESTRICTION_PAUSE_MS, "BOGUS_FAR_FUTURE");
        MobileAuthenticationService svc = newService(new LotteryService());
        svc.setProviderSafetyStateStore(new ProviderSafetyStateStore(stateFile()));
        long until = svc.getDirectoryCircuitOpenUntil();
        assertTrue(until > now);
        assertTrue(until <= System.currentTimeMillis() + MobileAuthenticationService.DIRECTORY_RESTRICTION_PAUSE_MS);
    }

    @Test
    void emergencyPausePostPersistsAndIsRestoredAfterRestart() throws Exception {
        AuthInterceptor auth = new AuthInterceptor(new AppConfig());
        LotteryService ls = new LotteryService();
        LotteryDirectoryHandler h = new LotteryDirectoryHandler(auth, ls);
        h.setProviderSafetyStateStore(new ProviderSafetyStateStore(stateFile()));

        MockExchange ex = post(h, "/internal/lottery/emergency-pause", "{\"paused\":true,\"reason\":\"PROVIDER_USERINBLACKLIST\"}");
        assertEquals(200, ex.code);
        Map<String, Object> resp = JsonUtil.parseObject(ex.body());
        assertEquals(Boolean.TRUE, resp.get("emergencyPaused"));
        assertEquals(Boolean.TRUE, resp.get("persisted"));
        assertTrue(Files.readString(stateFile().toPath()).contains("PROVIDER_USERINBLACKLIST"));

        // starting a participation job does not silently clear the operator pause
        MockExchange job = post(h, "/internal/lottery/auto-participate-eligible", "{}");
        assertEquals(409, job.code);
        assertTrue(ls.isEmergencyPaused());

        // restart: fresh LotteryService is unpaused until the startup restore runs
        LotteryService ls2 = new LotteryService();
        assertFalse(ls2.isEmergencyPaused());
        assertTrue(ProviderSafetyStartup.restoreEmergencyPause(new ProviderSafetyStateStore(stateFile()), ls2));
        assertTrue(ls2.isEmergencyPaused());
        assertEquals("PROVIDER_USERINBLACKLIST", ls2.getEmergencyPauseReason());

        // a non-boolean "true" string must not clear the pause (it previously did)
        LotteryDirectoryHandler h2 = new LotteryDirectoryHandler(auth, ls2);
        h2.setProviderSafetyStateStore(new ProviderSafetyStateStore(stateFile()));
        post(h2, "/internal/lottery/emergency-pause", "{\"paused\":\"true\"}");
        assertTrue(ls2.isEmergencyPaused());

        // only an explicit operator paused:false clears it, and that is persisted
        MockExchange clear = post(h2, "/internal/lottery/emergency-pause", "{\"paused\":false,\"reason\":\"OPERATOR_CLEARED\"}");
        assertEquals(Boolean.FALSE, JsonUtil.parseObject(clear.body()).get("emergencyPaused"));
        assertFalse(ls2.isEmergencyPaused());
        LotteryService ls3 = new LotteryService();
        assertFalse(ProviderSafetyStartup.restoreEmergencyPause(new ProviderSafetyStateStore(stateFile()), ls3));
        assertFalse(ls3.isEmergencyPaused());
    }

    private static MockExchange post(LotteryDirectoryHandler h, String path, String body) throws IOException {
        MockExchange ex = new MockExchange("POST", path, body);
        ex.getRequestHeaders().set("X-Internal-Secret", new AppConfig().getInternalSecret());
        h.handle(ex);
        return ex;
    }

    private static class MockExchange extends HttpExchange {
        private final String method;
        private final URI uri;
        private final ByteArrayInputStream requestBody;
        private final ByteArrayOutputStream responseBody = new ByteArrayOutputStream();
        private final Headers requestHeaders = new Headers();
        private final Headers responseHeaders = new Headers();
        int code = -1;

        MockExchange(String method, String uriString, String body) {
            this.method = method;
            this.uri = URI.create(uriString);
            this.requestBody = new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
            this.requestHeaders.set("Content-Type", "application/json");
        }

        String body() { return responseBody.toString(StandardCharsets.UTF_8); }

        @Override public Headers getRequestHeaders() { return requestHeaders; }
        @Override public Headers getResponseHeaders() { return responseHeaders; }
        @Override public URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public InputStream getRequestBody() { return requestBody; }
        @Override public OutputStream getResponseBody() { return responseBody; }
        @Override public void sendResponseHeaders(int rCode, long responseLength) { this.code = rCode; }
        @Override public InetSocketAddress getRemoteAddress() { return new InetSocketAddress("127.0.0.1", 12345); }
        @Override public int getResponseCode() { return code; }
        @Override public InetSocketAddress getLocalAddress() { return new InetSocketAddress("127.0.0.1", 8082); }
        @Override public String getProtocol() { return "HTTP/1.1"; }
        @Override public Object getAttribute(String name) { return null; }
        @Override public void setAttribute(String name, Object value) {}
        @Override public void setStreams(InputStream i, OutputStream o) {}
        @Override public HttpPrincipal getPrincipal() { return null; }
    }
}
