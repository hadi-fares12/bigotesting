package com.bigoplatform;

import com.bigoplatform.lottery.*;
import com.bigoplatform.protocol.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V42 — 11 Comprehensive Investigation & Regression Scenarios:
 * 1. Valid empty directory (full scope scanned -> DIRECTORY_EMPTY_CONFIRMED)
 * 2. Valid directory with multiple events -> DIRECTORY_AVAILABLE
 * 3. Incorrect filtering (items before vs after filter count tracking in provenance)
 * 4. Corrupted event data (truncated buffer throws exception -> DIRECTORY_PARSE_FAILED, never false empty)
 * 5. Wrong account scope (anchorUid = 0 or unpolled anchor -> DIRECTORY_PARTIAL or DIRECTORY_UNVERIFIED)
 * 6. Cache returning stale empty results (TTL expiry -> DIRECTORY_STALE)
 * 7. Missing response correlation (requestCorrelationId and responseCorrelationId tracked)
 * 8. Java/Node count mismatch prevention (authoritative count preserved)
 * 9. Partial directory coverage (scanned < total -> DIRECTORY_PARTIAL)
 * 10. React rendering / serialization of active events and provenance envelope
 * 11. Task 3 Protocol Parsing: empty, 1 event, multiple events, duplicate records, truncated buffers
 */
public class V42DirectoryInvestigationTest {

    @Test
    @DisplayName("Scenario 01: Valid empty directory (full scope scanned -> DIRECTORY_EMPTY_CONFIRMED)")
    public void testScenario01_ValidEmptyDirectoryFullScope() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes emptyRes = new PCS_RoomLotteryGetActListRes();
        emptyRes.setResCode(200);
        emptyRes.setSeqId(201);

        // Ingest with full scope: 5 scanned anchors out of 5 total in GLOBAL scope
        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            emptyRes,
            "PCS_RoomLotteryGetActListRes",
            "GLOBAL",
            5,
            5,
            "ACCOUNT_GLOBAL",
            "req_corr_101",
            "res_corr_101"
        );

        assertEquals(0, events.size());
        assertEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());
        assertTrue(service.hasUpstreamResponseReceived());
        assertEquals(200, service.getUpstreamResCode());

        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertNotNull(prov);
        assertEquals("ACCOUNT_GLOBAL", prov.getAuthenticatedAccountContext());
        assertEquals("req_corr_101", prov.getRequestCorrelationId());
        assertEquals("res_corr_101", prov.getResponseCorrelationId());
        assertEquals(0, prov.getResultCountBeforeFilter());
        assertEquals(0, prov.getResultCountAfterFilter());
        assertEquals(5, prov.getScannedAnchorsCount());
        assertEquals(5, prov.getTotalAnchorsInScope());
        assertEquals("GLOBAL", prov.getDirectoryScope());
    }

    @Test
    @DisplayName("Scenario 02: Valid directory with multiple events -> DIRECTORY_AVAILABLE")
    public void testScenario02_ValidDirectoryMultipleEvents() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.setSeqId(202);

        RoomLotteryActMember e1 = new RoomLotteryActMember("icon1", 1001, "HostOne", 90001L, 4, 1, 100);
        RoomLotteryActMember e2 = new RoomLotteryActMember("icon2", 1002, "HostTwo", 90002L, 5, 2, 500);
        res.getActList().add(e1);
        res.getActList().add(e2);

        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            res,
            "PCS_RoomLotteryGetActListRes",
            "GLOBAL",
            2,
            2,
            "ACCOUNT_GLOBAL",
            "req_corr_102",
            "res_corr_102"
        );

        assertEquals(2, events.size());
        assertEquals(DirectoryLifecycleState.DIRECTORY_AVAILABLE, service.getDirectoryState());
        assertEquals(2, service.getActiveLotteries().size());

        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertEquals(2, prov.getResultCountBeforeFilter());
        assertEquals(2, prov.getResultCountAfterFilter());
        assertTrue(prov.isSourceVerified());
    }

    @Test
    @DisplayName("Scenario 03: Incorrect filtering (items before vs after filter count tracking)")
    public void testScenario03_IncorrectFilteringTracking() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        // Add 1 valid event and 1 invalid event (roomId <= 0)
        RoomLotteryActMember valid = new RoomLotteryActMember("icon1", 2001, "ValidHost", 55555L, 1, 1, 50);
        RoomLotteryActMember invalid = new RoomLotteryActMember("icon2", 2002, "InvalidHost", 0L, 1, 1, 50);
        res.getActList().add(valid);
        res.getActList().add(invalid);

        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            res,
            "FILTER_TEST",
            "GLOBAL",
            1,
            1,
            "ACCOUNT_TEST",
            "req_3",
            "res_3"
        );

        assertEquals(1, events.size());
        DirectoryProvenance prov = service.getDirectoryProvenance();
        // Provenance must faithfully record that 2 items came from upstream, but 1 remained after filtering
        assertEquals(2, prov.getResultCountBeforeFilter());
        assertEquals(1, prov.getResultCountAfterFilter());
    }

    @Test
    @DisplayName("Scenario 04: Corrupted event data (truncated buffer throws parse exception -> DIRECTORY_PARSE_FAILED)")
    public void testScenario04_CorruptedEventDataParseFailed() {
        LotteryService service = new LotteryService();

        // Simulate corrupted truncated packet
        byte[] corruptedBytes = new byte[]{ 0x00, 0x01, 0x02 }; // truncated header
        try {
            YYBufferReader reader = new YYBufferReader(corruptedBytes);
            PCS_RoomLotteryGetActListRes.unmarshall(reader);
            fail("Expected exception on truncated buffer");
        } catch (Exception ex) {
            service.recordParseFailure("ACCOUNT_TEST", "req_err_1", "res_err_1", ex.getMessage());
        }

        assertEquals(DirectoryLifecycleState.DIRECTORY_PARSE_FAILED, service.getDirectoryState());
        assertFalse(service.isSourceVerified());

        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertNotNull(prov);
        assertEquals("PARSE_FAILED", prov.getErrorClassification());
        assertFalse(prov.getParsingErrors().isEmpty());
    }

    @Test
    @DisplayName("Scenario 05: Wrong account scope (anchorUid = 0 -> DIRECTORY_PARTIAL or DIRECTORY_UNVERIFIED)")
    public void testScenario05_WrongAccountScopeNotFalselyEmpty() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        // Querying anchorUid = 0 (no anchor) returns 0 lotteries, but scanned is 0 out of 50 active room anchors
        List<LotteryService.VerifiedLotteryEvent> events = service.ingestDirectoryResponse(
            res,
            "ANCHOR_PROBE_0",
            "ANCHOR_0",
            0,
            50,
            "UID_0",
            "req_scope",
            "res_scope"
        );

        assertEquals(0, events.size());
        // Must NEVER be DIRECTORY_EMPTY_CONFIRMED!
        assertNotEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());
        assertEquals(DirectoryLifecycleState.DIRECTORY_UNVERIFIED, service.getDirectoryState());
    }

    @Test
    @DisplayName("Scenario 06: Cache returning stale empty results (TTL expiry -> DIRECTORY_STALE)")
    public void testScenario06_CacheStalenessTransition() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        service.ingestDirectoryResponse(res, "UPSTREAM", "GLOBAL", 10, 10, "ACC_1", "req_stale", "res_stale");
        assertEquals(DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED, service.getDirectoryState());

        // Check stale with maxAge = 0 ms (immediate staleness)
        service.checkStale(0L);
        assertEquals(DirectoryLifecycleState.DIRECTORY_STALE, service.getDirectoryState());
        assertEquals("STALE", service.getDirectoryProvenance().getCacheState());
    }

    @Test
    @DisplayName("Scenario 07: Missing response correlation (correlation IDs tracked & validated)")
    public void testScenario07_CorrelationTracking() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);

        String reqId = "corr-req-" + UUID.randomUUID();
        String resId = "corr-res-" + UUID.randomUUID();

        service.ingestDirectoryResponse(res, "UPSTREAM", "GLOBAL", 1, 1, "ACC_CORR", reqId, resId);
        DirectoryProvenance prov = service.getDirectoryProvenance();

        assertEquals(reqId, prov.getRequestCorrelationId());
        assertEquals(resId, prov.getResponseCorrelationId());
        assertEquals("ACC_CORR", prov.getAuthenticatedAccountContext());
    }

    @Test
    @DisplayName("Scenario 08: Java/Node count mismatch prevention (Java authoritative count preserved)")
    public void testScenario08_CountPreservation() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.getActList().add(new RoomLotteryActMember("icon", 3001, "HostA", 100001L, 1, 1, 10));
        res.getActList().add(new RoomLotteryActMember("icon", 3002, "HostB", 100002L, 2, 1, 20));
        res.getActList().add(new RoomLotteryActMember("icon", 3003, "HostC", 100003L, 3, 1, 30));

        service.ingestDirectoryResponse(res, "UPSTREAM", "GLOBAL", 3, 3, "ACC_COUNT", "req", "res");
        assertEquals(3, service.getActiveLotteries().size());

        Map<String, Object> provMap = service.getDirectoryProvenance().toMap();
        assertEquals(3, provMap.get("resultCountBeforeFilter"));
        assertEquals(3, provMap.get("resultCountAfterFilter"));
        assertEquals(3, provMap.get("count"));
    }

    @Test
    @DisplayName("Scenario 09: Partial directory coverage (scanned < total -> DIRECTORY_PARTIAL)")
    public void testScenario09_PartialDirectoryCoverage() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200); // 0 lotteries in this 2-anchor sample

        // Scanned 2 anchors out of 20 total active room anchors
        service.ingestDirectoryResponse(res, "PARTIAL_SCAN", "ROOM_POOL", 2, 20, "ACC_POOL", "req_p", "res_p");

        assertEquals(DirectoryLifecycleState.DIRECTORY_PARTIAL, service.getDirectoryState());
        DirectoryProvenance prov = service.getDirectoryProvenance();
        assertEquals(2, prov.getScannedAnchorsCount());
        assertEquals(20, prov.getTotalAnchorsInScope());
        assertEquals("ROOM_POOL", prov.getDirectoryScope());
    }

    @Test
    @DisplayName("Scenario 10: React / API envelope rendering of active events and provenance")
    public void testScenario10_EnvelopeRendering() {
        LotteryService service = new LotteryService();
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(200);
        res.getActList().add(new RoomLotteryActMember("icon", 4001, "HostEnv", 88888L, 4, 1, 100));

        service.ingestDirectoryResponse(res, "UPSTREAM", "GLOBAL", 1, 1, "ACC_ENV", "req_env", "res_env");

        Map<String, Object> provMap = service.getDirectoryProvenance().toMap();
        assertNotNull(provMap.get("authenticatedAccountContext"));
        assertNotNull(provMap.get("requestCorrelationId"));
        assertNotNull(provMap.get("responseCorrelationId"));
        assertNotNull(provMap.get("dataSourceClassification"));
        assertNotNull(provMap.get("verificationTimestamp"));
        assertEquals(1, provMap.get("resultCountBeforeFilter"));
        assertEquals(1, provMap.get("resultCountAfterFilter"));
    }

    @Test
    @DisplayName("Scenario 11: Task 3 Protocol Parsing: empty, 1 event, multiple events, duplicate records, truncated buffers")
    public void testScenario11_ProtocolParsingRoundTrip() throws Exception {
        // 1. Empty list round trip
        PCS_RoomLotteryGetActListRes empty = new PCS_RoomLotteryGetActListRes();
        empty.setResCode(200);
        empty.setSeqId(301);
        empty.setWebUrl("https://bigo.tv");
        byte[] emptyBytes = empty.marshall();
        PCS_RoomLotteryGetActListRes decodedEmpty = PCS_RoomLotteryGetActListRes.unmarshall(new YYBufferReader(emptyBytes));
        assertEquals(200, decodedEmpty.getResCode());
        assertEquals(301, decodedEmpty.getSeqId());
        assertEquals("https://bigo.tv", decodedEmpty.getWebUrl());
        assertEquals(0, decodedEmpty.getActList().size());

        // 2. Single event round trip
        PCS_RoomLotteryGetActListRes single = new PCS_RoomLotteryGetActListRes();
        single.setResCode(200);
        single.setSeqId(302);
        RoomLotteryActMember m1 = new RoomLotteryActMember("http://icon/1", 5001, "Broadcaster_1", 123456L, 1, 1, 50);
        single.getActList().add(m1);
        byte[] singleBytes = single.marshall();
        PCS_RoomLotteryGetActListRes decodedSingle = PCS_RoomLotteryGetActListRes.unmarshall(new YYBufferReader(singleBytes));
        assertEquals(1, decodedSingle.getActList().size());
        assertEquals(5001, decodedSingle.getActList().get(0).getAnchorUid());
        assertEquals(123456L, decodedSingle.getActList().get(0).getRoomId());

        // 3. Multiple events round trip with duplicates
        PCS_RoomLotteryGetActListRes multi = new PCS_RoomLotteryGetActListRes();
        multi.setResCode(200);
        multi.setSeqId(303);
        RoomLotteryActMember m2 = new RoomLotteryActMember("http://icon/2", 5002, "Broadcaster_2", 789012L, 4, 2, 200);
        multi.getActList().add(m1);
        multi.getActList().add(m2);
        multi.getActList().add(m1); // duplicate record
        byte[] multiBytes = multi.marshall();
        PCS_RoomLotteryGetActListRes decodedMulti = PCS_RoomLotteryGetActListRes.unmarshall(new YYBufferReader(multiBytes));
        assertEquals(3, decodedMulti.getActList().size());

        // 4. Truncated buffer throws safe exception
        byte[] truncated = Arrays.copyOf(multiBytes, multiBytes.length - 10);
        assertThrows(Exception.class, () -> {
            PCS_RoomLotteryGetActListRes.unmarshall(new YYBufferReader(truncated));
        });
    }
}
