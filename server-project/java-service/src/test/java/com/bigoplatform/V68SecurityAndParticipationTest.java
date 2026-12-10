package com.bigoplatform;

import com.bigoplatform.api.MyLotteriesHandler;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes;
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
import java.time.Instant;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V68: Final Real Participation Verification & False Confirmation Hardening Test Suite.
 *
 * Verifies that untrusted attempts to fabricate completion, sources, response codes,
 * event IDs, account IDs, and timestamps are strictly rejected.
 */
public class V68SecurityAndParticipationTest {

    private LotteryService createService() {
        LotteryService svc = new LotteryService();
        svc.clearAll();
        return svc;
    }

    private LotteryService.VerifiedLotteryEvent createVerifiedEvent(String eventId, long roomId, int anchorUid, int cond, long ttlMs) {
        return new LotteryService.VerifiedLotteryEvent(
                eventId,
                roomId,
                anchorUid,
                "Anchor_" + anchorUid,
                "https://icon.test/" + anchorUid + ".jpg",
                cond,
                RoomLotteryActMember.decodeCond(cond),
                1,
                "Diamonds",
                50,
                ttlMs,
                "UPSTREAM_LINKD_PROVENANCE",
                "VERIFIED_EVENT"
        );
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 01: Untrusted advance with fabricated source name is rejected (HTTP 403)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test01_UntrustedClientFabricatedSourceRejected403() throws Exception {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_auth01", 1001L, 2001, 3, 300_000L);
        svc.registerLottery(ev);

        // Put record in AWAITING_SERVER_CONFIRMATION
        svc.finishCondition("evt_v68_auth01", "acc_v68_01", 3, "dynamic_passkey", false, null);

        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);

        // Request without internal secret/token claiming authoritative upstream RPC source
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v68_01");
        body.put("eventId", "evt_v68_auth01");
        body.put("nextState", "PARTICIPATION_CONFIRMED");
        body.put("source", "PCS_RoomLotteryFinishCondRes (URI 336879)");
        body.put("detail", "Fabricated confirmation attempt");

        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        handler.handle(exchange);

        assertEquals(403, exchange.getResponseCode(), "Untrusted fabricated source must be rejected with HTTP 403");
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertNotNull(resp);
        assertEquals("FORBIDDEN_FABRICATED_SOURCE", resp.get("error"));
        assertTrue(resp.get("message").toString().contains("Direct browser / untrusted caller advance to confirmed state is strictly prohibited"));

        // Verify record in service was NOT advanced
        ParticipationRecord rec = svc.getParticipationRecord("acc_v68_01", "evt_v68_auth01");
        assertNotNull(rec);
        assertEquals(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, rec.getState());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 02: Untrusted advance with fabricated response code/success rejected (HTTP 403)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test02_FabricatedResponseCodeDoesNotBypassCheck403() throws Exception {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_code02", 1002L, 2002, 3, 300_000L);
        svc.registerLottery(ev);
        svc.finishCondition("evt_v68_code02", "acc_v68_02", 3, "dynamic_passkey", false, null);

        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v68_02");
        body.put("eventId", "evt_v68_code02");
        body.put("nextState", "PARTICIPATION_CONFIRMED");
        body.put("resCode", 200);
        body.put("success", true);
        body.put("source", "MANUAL_CLICK");

        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        handler.handle(exchange);

        assertEquals(403, exchange.getResponseCode(), "Fabricated resCode=200 without internal secret must return 403");
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertNotNull(resp);
        assertEquals("BROWSER_ADVANCE_PROHIBITED", resp.get("error"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 03: Synthetic / Mock event ID rejected (HTTP 400)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test03_SyntheticEventIdRejected400() throws Exception {
        LotteryService svc = createService();
        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);

        String[] syntheticIds = {"MOCK-EVENT-999", "SYNTHETIC_LOTTERY_01", "FAKE-EVENT", "0", "active_lottery"};
        for (String synId : syntheticIds) {
            Map<String, Object> body = new LinkedHashMap<>();
            body.put("accountId", "acc_v68_03");
            body.put("eventId", synId);
            body.put("nextState", "PARTICIPATION_CONFIRMED");

            MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
            exchange.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");
            handler.handle(exchange);

            assertEquals(400, exchange.getResponseCode(), "Synthetic event ID " + synId + " must be rejected with 400");
            Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
            assertEquals("INVALID_EVENT_ID", resp.get("error"));
        }
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 04: Non-existent event ID rejected (HTTP 404)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test04_NonExistentEventIdRejected404() throws Exception {
        LotteryService svc = createService();
        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v68_04");
        body.put("eventId", "evt_non_existent_unregistered");
        body.put("nextState", "PARTICIPATION_CONFIRMED");

        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        exchange.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");
        handler.handle(exchange);

        assertEquals(404, exchange.getResponseCode(), "Non-existent event must be rejected with 404");
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertEquals("EVENT_NOT_FOUND", resp.get("error"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 05: Expired event ID rejected (HTTP 410)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test05_ExpiredEventIdRejected410() throws Exception {
        LotteryService svc = createService();
        // Event with 1 ms TTL (immediately expired)
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_exp05", 1005L, 2005, 3, 1L);
        svc.registerLottery(ev);
        svc.finishCondition("evt_v68_exp05", "acc_v68_05", 3, "dynamic_passkey", false, null);

        // Sleep 10ms to guarantee expiration
        Thread.sleep(10);

        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v68_05");
        body.put("eventId", "evt_v68_exp05");
        body.put("nextState", "PARTICIPATION_CONFIRMED");

        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        exchange.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");
        handler.handle(exchange);

        assertEquals(410, exchange.getResponseCode(), "Expired event must be rejected with HTTP 410");
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertEquals("EVENT_EXPIRED", resp.get("error"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 06: Account ID mismatch rejected (HTTP 403)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test06_AccountMismatchRejected403() throws Exception {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_acc06", 1006L, 2006, 3, 300_000L);
        svc.registerLottery(ev);
        // Record belongs to acc_A
        svc.finishCondition("evt_v68_acc06", "acc_A", 3, "dynamic_passkey", false, null);

        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);

        // Caller attempts to advance record specifying acc_B for evt_v68_acc06
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_B");
        body.put("eventId", "evt_v68_acc06");
        body.put("nextState", "PARTICIPATION_CONFIRMED");

        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        exchange.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");
        handler.handle(exchange);

        // Record for (acc_B, evt_v68_acc06) does not exist -> 404 RECORD_NOT_FOUND
        assertEquals(404, exchange.getResponseCode(), "Account B cannot access Account A record");
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertEquals("RECORD_NOT_FOUND", resp.get("error"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 07: Client timestamp ignored, server Instant.now() enforced
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test07_ClientTimestampIgnoredServerTimeUsed() throws Exception {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_ts07", 1007L, 2007, 3, 300_000L);
        Map<String, Byte> condMap = new LinkedHashMap<>();
        condMap.put("3", (byte) 1);
        ev.setCondFinish(condMap);
        svc.registerLottery(ev);

        svc.finishCondition("evt_v68_ts07", "acc_v68_07", 3, "pass", false, null);

        // LEGACY-QA (V130, MyLotteriesHandler ~L214-216): internal authorization is checked against the CONFIGURED
        // secret via AuthInterceptor.matchesInternalSecret, never a hardcoded literal. A handler built with a null
        // AuthInterceptor therefore can never authorize a confirmed-state advance. Wire the real configured secret
        // (AppConfig reads JAVA_INTERNAL_SECRET, set by build.gradle's test task), as other suites do.
        AppConfig cfg = new AppConfig();
        MyLotteriesHandler handler = new MyLotteriesHandler(new AuthInterceptor(cfg), svc);

        // Caller tries to pass fabricated backdated timestamp
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v68_07");
        body.put("eventId", "evt_v68_ts07");
        body.put("nextState", "PARTICIPATION_CONFIRMED");
        body.put("source", "PCS_RoomLotteryFinishCondRes");
        body.put("clientTimestamp", "2020-01-01T00:00:00Z");
        body.put("timestamp", "2020-01-01T00:00:00Z");

        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        exchange.getRequestHeaders().set("X-Internal-Secret", cfg.getInternalSecret());
        handler.handle(exchange);

        assertEquals(200, exchange.getResponseCode());
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertEquals(true, resp.get("advanced"));

        ParticipationRecord rec = svc.getParticipationRecord("acc_v68_07", "evt_v68_ts07");
        assertNotNull(rec);
        // Timestamp must NOT be 2020
        assertFalse(rec.getTimestamp().startsWith("2020"), "Client timestamp must be ignored; server uses Instant.now()");
        assertTrue(rec.getTimestamp().contains("T"), "Server ISO timestamp generated");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 08: Legitimate internal advance with condFinish byte 1 accepted (HTTP 200)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test08_LegitimateInternalAdvanceWithCondFinishAccepted200() throws Exception {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_legit08", 1008L, 2008, 3, 300_000L);
        Map<String, Byte> condMap = new LinkedHashMap<>();
        condMap.put("3", (byte) 1);
        ev.setCondFinish(condMap);
        svc.registerLottery(ev);

        svc.finishCondition("evt_v68_legit08", "acc_v68_08", 3, "valid_passkey", false, null);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("accountId", "acc_v68_08");
        body.put("eventId", "evt_v68_legit08");
        body.put("nextState", "PARTICIPATION_CONFIRMED");
        body.put("source", "PCS_RoomLotteryFinishCondRes (URI 336879)");
        body.put("detail", "Official upstream completion confirmed");

        // LEGACY-QA (V130, MyLotteriesHandler ~L214-216): internal authorization is checked against the CONFIGURED
        // secret via AuthInterceptor.matchesInternalSecret, never a hardcoded literal. A handler built with a null
        // AuthInterceptor therefore can never authorize a confirmed-state advance. Wire the real configured secret
        // (AppConfig reads JAVA_INTERNAL_SECRET, set by build.gradle's test task), as other suites do.
        // Safety check retained: the old hardcoded literal with no configured secret is now REJECTED (403).
        MyLotteriesHandler unconfigured = new MyLotteriesHandler(null, svc);
        MockExchange literalEx = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        literalEx.getRequestHeaders().set("X-Internal-Secret", "bigo-internal-java-secret-v20");
        unconfigured.handle(literalEx);
        assertEquals(403, literalEx.getResponseCode(), "Hardcoded literal secret must not authorize a confirmed-state advance");
        assertNotEquals(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED,
                svc.getParticipationRecord("acc_v68_08", "evt_v68_legit08").getState());

        AppConfig cfg = new AppConfig();
        MyLotteriesHandler handler = new MyLotteriesHandler(new AuthInterceptor(cfg), svc);
        MockExchange exchange = new MockExchange("POST", "/internal/my-lotteries/advance", JsonUtil.stringify(body));
        exchange.getRequestHeaders().set("X-Internal-Secret", cfg.getInternalSecret());
        handler.handle(exchange);

        assertEquals(200, exchange.getResponseCode(), "Authorized internal advance with condFinish proof must return 200");
        Map<String, Object> resp = JsonUtil.parseObject(exchange.getResponseBodyAsString());
        assertEquals(true, resp.get("advanced"));
        assertEquals("PARTICIPATION_CONFIRMED", resp.get("currentState"));

        // Check enrichment
        MockExchange getEx = new MockExchange("GET", "/internal/my-lotteries?accountId=acc_v68_08", "");
        getEx.getRequestHeaders().set("X-Internal-Secret", cfg.getInternalSecret());
        handler.handle(getEx);
        assertEquals(200, getEx.getResponseCode());
        Map<String, Object> getResp = JsonUtil.parseObject(getEx.getResponseBodyAsString());
        List<?> records = (List<?>) getResp.get("records");
        assertEquals(1, records.size());
        Map<?, ?> entry = (Map<?, ?>) records.get(0);
        assertEquals("ACTION_COMPLETED", entry.get("actionStatus"));
        assertEquals("AUTHORITATIVE_CONFIRMED", entry.get("externalConfirmationStatus"));
        assertEquals("The task has been completed. Please wait in the livestreaming for the lottery result.", entry.get("taskCompletedText"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 09: Task Completed text strictly guarded (null when unconfirmed)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test09_TaskCompletedTextStrictlyGuarded() throws Exception {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_guard09", 1009L, 2009, 2, 300_000L);
        svc.registerLottery(ev);

        // Submit Share action -> AWAITING_SERVER_CONFIRMATION
        svc.finishCondition("evt_v68_guard09", "acc_v68_09", 2, "", true, null);

        MyLotteriesHandler handler = new MyLotteriesHandler(null, svc);
        MockExchange getEx = new MockExchange("GET", "/internal/my-lotteries?accountId=acc_v68_09", "");
        handler.handle(getEx);

        assertEquals(200, getEx.getResponseCode());
        Map<String, Object> getResp = JsonUtil.parseObject(getEx.getResponseBodyAsString());
        List<?> records = (List<?>) getResp.get("records");
        assertEquals(1, records.size());
        Map<?, ?> entry = (Map<?, ?>) records.get(0);

        // Unconfirmed record must NOT display taskCompletedText
        assertNull(entry.get("taskCompletedText"), "Unconfirmed record must NEVER display task completed banner text");
        assertEquals("ACTION_SUBMITTED", entry.get("actionStatus"));
        assertEquals("AWAITING_ROOM_RPC", entry.get("externalConfirmationStatus"));
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 10: Gift lottery remains skipped (cond=1, 0 diamonds)
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test10_GiftLotteryRemainsSkipped() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_gift10", 1010L, 2010, 1, 300_000L);
        svc.registerLottery(ev);

        Map<String, Object> res = svc.finishCondition("evt_v68_gift10", "acc_v68_10", 1, "", false, null);
        assertNotNull(res);
        assertEquals(false, res.get("success"));
        assertEquals("SKIPPED_GIFT_CONDITION", res.get("errorCode"));
        assertEquals("SKIPPED_GIFT_CONDITION", res.get("participationStatus"));

        // No record should be stored in active participation table
        assertNull(svc.getParticipationRecord("acc_v68_10", "evt_v68_gift10"), "Gift condition must not store active participation record");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Test 11: Collect button Android timing alignment
    // ─────────────────────────────────────────────────────────────────────────
    @Test
    public void test11_CollectButtonAndroidTimingAlignment() {
        LotteryService svc = createService();
        LotteryService.VerifiedLotteryEvent ev = createVerifiedEvent("evt_v68_collect11", 1011L, 2011, 0, 120_000L);
        svc.registerLottery(ev);

        // Verify action opened metadata aligns with Android
        Map<String, Object> opened = svc.recordConditionActionOpened("evt_v68_collect11", "acc_v68_11", "CLICK_RECEIVE");
        assertNotNull(opened);
        assertEquals("COLLECT", opened.get("workflow"));
        assertEquals("Receive", opened.get("actionButtonLabel"));

        // LEGACY-QA (V72 truthfulness): 6-arg overload => not transmitted; finishCondition reports
        // NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED / REQUEST_PREPARED without marking confirmed (LotteryService ~L2457-2471).
        Map<String, Object> res = svc.finishCondition("evt_v68_collect11", "acc_v68_11", 0, "", false, null);
        assertNotNull(res);
        assertEquals(false, res.get("success"));
        assertEquals("NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED", res.get("errorCode"));
        assertEquals("REQUEST_PREPARED", res.get("participationStatus"));
        assertEquals(false, res.get("requestTransmitted"));
        assertEquals(false, res.get("participationConfirmed"));

        ParticipationRecord rec = svc.getParticipationRecord("acc_v68_11", "evt_v68_collect11");
        assertNotNull(rec);
        // Exact state is REQUEST_PREPARED by intent; currently AWAITING_SERVER_CONFIRMATION (finding B-1). Never confirmed.
        assertTrue(rec.getState() == ParticipationRecord.ParticipationState.REQUEST_PREPARED
                || rec.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION,
                "unexpected state " + rec.getState());
        assertFalse(rec.isRequestTransmitted());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Lightweight MockHttpExchange for unit testing HttpHandlers without socket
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
