package com.bigoplatform.accounts;

import com.bigoplatform.network.LinkdTransport;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.junit.jupiter.api.Assertions.*;

@DisplayName("Gift Catalogue & Fresh-Socket PCS_LoginLinkdRes (513047) Ordering Regression Tests")
public class GiftCatalogAndLinkdOrderingTest {

    private static final int TEST_UID = 519501595;
    private static final List<MobileLinkdClient.LinkdServerAddress> TEST_SERVERS =
            List.of(new MobileLinkdClient.LinkdServerAddress("127.0.0.1", 0, List.of(54953)));

    /**
     * Deterministic scriptable LinkdTransport that records every client-written packet URI
     * and feeds server packets strictly in response to client writes.
     */
    private static final class ScriptedLinkdTransport implements LinkdTransport {
        private final List<Integer> writtenUris;
        private final List<String> eventTimeline;
        private final int loginResCode;
        private final boolean emitLoginRes;
        private final boolean emitAsyncPushesBeforeLoginRes;
        private final Map<Integer, byte[]> rpcResponses;

        private final ByteArrayOutputStream readBuffer = new ByteArrayOutputStream();
        private byte[] readable = new byte[0];
        private int readPos = 0;
        private boolean connected = false;
        private boolean closed = false;

        ScriptedLinkdTransport(
                List<Integer> writtenUris,
                List<String> eventTimeline,
                int loginResCode,
                boolean emitLoginRes,
                boolean emitAsyncPushesBeforeLoginRes,
                Map<Integer, byte[]> rpcResponses) {
            this.writtenUris = writtenUris;
            this.eventTimeline = eventTimeline;
            this.loginResCode = loginResCode;
            this.emitLoginRes = emitLoginRes;
            this.emitAsyncPushesBeforeLoginRes = emitAsyncPushesBeforeLoginRes;
            this.rpcResponses = rpcResponses;
        }

        private void enqueueFrame(int uri, byte[] body) {
            byte[] framed = YYBufferWriter.framePacket(uri, body);
            try {
                readBuffer.write(framed);
            } catch (IOException ignored) {}
            flushBuffer();
        }

        private void flushBuffer() {
            byte[] added = readBuffer.toByteArray();
            readBuffer.reset();
            if (added.length == 0) return;
            int rem = readable.length - readPos;
            byte[] merged = new byte[rem + added.length];
            if (rem > 0) {
                System.arraycopy(readable, readPos, merged, 0, rem);
            }
            System.arraycopy(added, 0, merged, rem, added.length);
            readable = merged;
            readPos = 0;
        }

        @Override
        public void connect(String host, int port, int timeoutMs) {
            this.connected = true;
        }

        @Override
        public void write(byte[] data) {
            YYBufferReader hr = new YYBufferReader(data);
            int pLen = hr.readInt();
            int uri = hr.readInt();
            writtenUris.add(uri);
            eventTimeline.add("WRITE:" + uri);

            if (uri == 512279) {
                // PCS_PrepareLoginLinkdRes (512535): uid + resCode=200
                YYBufferWriter bw = new YYBufferWriter();
                bw.writeInt(TEST_UID);
                bw.writeInt(200);
                enqueueFrame(512535, bw.toByteArray());
                eventTimeline.add("ENQUEUE:512535");
            } else if (uri == 512791) {
                if (emitAsyncPushesBeforeLoginRes) {
                    // Simulate BIGO Linkd async pushes (607511, 36505) arriving before 513047
                    YYBufferWriter push = new YYBufferWriter();
                    push.writeInt(1);
                    enqueueFrame(607511, push.toByteArray());
                    enqueueFrame(36505, push.toByteArray());
                }
                if (emitLoginRes) {
                    YYBufferWriter loginRes = new YYBufferWriter();
                    loginRes.writeInt(loginResCode);
                    enqueueFrame(513047, loginRes.toByteArray());
                    eventTimeline.add("ENQUEUE:513047:" + loginResCode);
                }
            } else if (rpcResponses.containsKey(uri)) {
                byte[] respFrame = rpcResponses.get(uri);
                try {
                    readBuffer.write(respFrame);
                } catch (IOException ignored) {}
                flushBuffer();
                eventTimeline.add("ENQUEUE_RPC_FOR:" + uri);
            }
        }

        @Override
        public int read(byte[] buffer, int offset, int length) {
            if (readPos >= readable.length) {
                return -1; // EOF
            }
            int toCopy = Math.min(length, readable.length - readPos);
            System.arraycopy(readable, readPos, buffer, offset, toCopy);
            readPos += toCopy;
            return toCopy;
        }

        @Override
        public void setReadTimeout(int timeoutMs) {}

        @Override
        public boolean isConnected() {
            return connected && !closed;
        }

        @Override
        public String getRemoteAddress() {
            return "127.0.0.1:54953";
        }

        @Override
        public void close() {
            closed = true;
            connected = false;
        }
    }

    private static byte[] buildGiftListAckFrame(int seqId, int errCode, int... giftIds) {
        YYBufferWriter bw = new YYBufferWriter();
        bw.writeInt(seqId);
        bw.writeInt(errCode);
        bw.writeInt(giftIds.length);
        for (int gid : giftIds) {
            bw.writeInt(gid);
            bw.writeShort((short) 1); // giftVersion
        }
        return YYBufferWriter.framePacket(289517, bw.toByteArray());
    }

    private static byte[] buildGiftInfoAckFrame(int seqId, int errCode, int giftId, String name, int price) {
        YYBufferWriter bw = new YYBufferWriter();
        bw.writeInt(seqId);
        bw.writeInt(errCode);
        bw.writeInt(1); // list size = 1 VGiftInfoV14
        bw.writeInt(giftId);                  // giftId
        bw.writeShort((short) 1);             // giftType
        bw.writeString("GLOBAL");             // area
        bw.writeString(name);                 // name
        bw.writeString("https://img/rose.png"); // imgUrl
        bw.writeInt(0);                       // roomType
        bw.writeInt(10);                      // sortKey
        bw.writeInt(0);                       // sortKeyGame
        bw.writeShort((short) 1);             // oldCombo
        bw.writeShort((short) 1);             // showType
        bw.writeShort((short) 1);             // moneyType (diamonds)
        bw.writeInt(price);                   // price
        bw.writeString("Classic Rose");       // desc
        bw.writeString("");                   // showUrl
        bw.writeString("");                   // descUrl
        bw.writeString("https://icon/rose.png"); // iconUrl
        bw.writeShort((short) 1);             // giftVersion
        bw.writeShort((short) 1);             // combo
        bw.writeString("");                   // giftStory
        bw.writeInt(0);                       // others map (empty)
        return YYBufferWriter.framePacket(324589, bw.toByteArray());
    }

    @Test
    @DisplayName("Fresh-socket executeGenericLinkdRpc waits for PCS_LoginLinkdRes (513047) before sending 289261 and parses VGiftInfoV14")
    void testFreshSocketWaitsForLoginAckAndParsesVGiftInfoV14() {
        List<Integer> writtenUris = new CopyOnWriteArrayList<>();
        List<String> timeline = new CopyOnWriteArrayList<>();
        Map<Integer, byte[]> rpcResponses = new LinkedHashMap<>();
        rpcResponses.put(289261, buildGiftListAckFrame(1001, 200, 777));
        rpcResponses.put(324333, buildGiftInfoAckFrame(1002, 200, 777, "Golden Rose", 99));

        MobileLinkdClient client = new MobileLinkdClient(null, () ->
                new ScriptedLinkdTransport(writtenUris, timeline, 200, true, true, rpcResponses));

        MobileLinkdClient.GiftCatalogResult catalogRes = client.queryGiftCatalog(
                TEST_SERVERS,
                TEST_UID,
                "96155501234",
                new byte[]{1, 2, 3, 4},
                new byte[0],
                new byte[0],
                0,
                (short) 0,
                0,
                "0123456789abcdef0123456789abcdef",
                "LB"
        );

        assertTrue(catalogRes.success, "Gift catalog query should succeed when 513047 returns 200: " + catalogRes.failureReason);
        assertTrue(catalogRes.catalogAvailable, "catalogAvailable must be true");
        assertEquals("UPSTREAM_LINKD", catalogRes.catalogSource);
        assertEquals(1, catalogRes.catalog.size(), "Should parse 1 VGiftInfoV14 record");
        assertEquals(777, catalogRes.catalog.get(0).get("giftId"));
        assertEquals("Golden Rose", catalogRes.catalog.get(0).get("name"));
        assertEquals(99, catalogRes.catalog.get(0).get("price"));

        // Verify strict ordering: 512279 -> 512791 -> ENQUEUE:513047:200 -> WRITE:289261
        int idxLoginAck = timeline.indexOf("ENQUEUE:513047:200");
        int idxGiftListReq = timeline.indexOf("WRITE:289261");
        assertTrue(idxLoginAck >= 0, "513047 must be enqueued before 289261");
        assertTrue(idxGiftListReq > idxLoginAck, "289261 must only be written AFTER 513047 is received; timeline=" + timeline);
    }

    @Test
    @DisplayName("PCS_LoginLinkdRes (513047) rejection with resCode=527 aborts executeGenericLinkdRpc and NEVER writes 289261")
    void testLoginLinkdRejected527NeverWrites289261() {
        List<Integer> writtenUris = new CopyOnWriteArrayList<>();
        List<String> timeline = new CopyOnWriteArrayList<>();

        MobileLinkdClient client = new MobileLinkdClient(null, () ->
                new ScriptedLinkdTransport(writtenUris, timeline, 527, true, true, Collections.emptyMap()));

        MobileLinkdClient.GenericLinkdDispatchResult rpcRes = client.executeGenericLinkdRpc(
                TEST_SERVERS,
                TEST_UID,
                "96155501234",
                new byte[]{1, 2, 3, 4},
                new byte[0],
                new byte[0],
                0,
                (short) 0,
                0,
                "0123456789abcdef0123456789abcdef",
                "LB",
                289261,
                new byte[]{0, 0, 0, 60}
        );

        assertFalse(rpcRes.success, "executeGenericLinkdRpc must fail when 513047 returns 527");
        assertEquals(527, rpcRes.resCode, "Must propagate exact 513047 resCode=527");
        assertNotNull(rpcRes.failureReason);
        assertTrue(rpcRes.failureReason.contains("527"), "failureReason must report resCode=527: " + rpcRes.failureReason);
        assertFalse(writtenUris.contains(289261), "289261 must NEVER be written when 513047 rejects with 527; written=" + writtenUris);
        assertEquals(List.of(512279, 512791), writtenUris);
    }

    @Test
    @DisplayName("PCS_LoginLinkdRes (513047) rejection with resCode=535 aborts queryGiftCatalog and NEVER writes 289261 or 324333")
    void testLoginLinkdRejected535AbortsGiftCatalogWithoutWritingRpc() {
        List<Integer> writtenUris = new CopyOnWriteArrayList<>();
        List<String> timeline = new CopyOnWriteArrayList<>();

        MobileLinkdClient client = new MobileLinkdClient(null, () ->
                new ScriptedLinkdTransport(writtenUris, timeline, 535, true, false, Collections.emptyMap()));

        MobileLinkdClient.GiftCatalogResult catalogRes = client.queryGiftCatalog(
                TEST_SERVERS,
                TEST_UID,
                "96155501234",
                new byte[]{1, 2, 3, 4},
                new byte[0],
                new byte[0],
                0,
                (short) 0,
                0,
                "0123456789abcdef0123456789abcdef",
                "LB"
        );

        assertFalse(catalogRes.success, "queryGiftCatalog must fail when 513047 returns 535");
        assertEquals(535, catalogRes.resCode, "Must propagate exact resCode=535");
        assertNotNull(catalogRes.failureReason);
        assertTrue(catalogRes.failureReason.contains("535"), "failureReason must report resCode=535");
        assertFalse(writtenUris.contains(289261), "289261 must NEVER be written on 535 rejection");
        assertFalse(writtenUris.contains(324333), "324333 must NEVER be written when 289261 failed");
    }

    @Test
    @DisplayName("Missing PCS_LoginLinkdRes (513047) aborts executeGenericLinkdRpc and NEVER writes 289261")
    void testMissingLoginLinkdResAbortsWithoutWriting289261() {
        List<Integer> writtenUris = new CopyOnWriteArrayList<>();
        List<String> timeline = new CopyOnWriteArrayList<>();

        MobileLinkdClient client = new MobileLinkdClient(null, () ->
                new ScriptedLinkdTransport(writtenUris, timeline, 200, false, true, Collections.emptyMap()));

        MobileLinkdClient.GenericLinkdDispatchResult rpcRes = client.executeGenericLinkdRpc(
                TEST_SERVERS,
                TEST_UID,
                "96155501234",
                new byte[]{1, 2, 3, 4},
                new byte[0],
                new byte[0],
                0,
                (short) 0,
                0,
                "0123456789abcdef0123456789abcdef",
                "LB",
                289261,
                new byte[]{0, 0, 0, 60}
        );

        assertFalse(rpcRes.success, "executeGenericLinkdRpc must abort when 513047 is missing");
        assertEquals(-1, rpcRes.resCode);
        assertNotNull(rpcRes.failureReason);
        assertFalse(writtenUris.contains(289261), "289261 must NEVER be written when 513047 is missing; written=" + writtenUris);
    }

    @Test
    @DisplayName("Fresh-socket executeLinkdSession waits for PCS_LoginLinkdRes (513047) before sending 479727 and aborts on 527")
    void testExecuteLinkdSessionWaitsFor513047AndAbortsOn527() {
        List<Integer> writtenUris = new CopyOnWriteArrayList<>();
        List<String> timeline = new CopyOnWriteArrayList<>();

        MobileLinkdClient client = new MobileLinkdClient(null, () ->
                new ScriptedLinkdTransport(writtenUris, timeline, 527, true, true, Collections.emptyMap()));

        MobileLinkdClient.LinkdSessionResult sessionRes = client.executeLinkdSession(
                TEST_SERVERS,
                TEST_UID,
                "96155501234",
                new byte[]{1, 2, 3, 4},
                new byte[0],
                new byte[0],
                0,
                (short) 0,
                0,
                "0123456789abcdef0123456789abcdef",
                "LB",
                null
        );

        assertFalse(sessionRes.isAuthenticated, "executeLinkdSession must not mark session authenticated on 513047 resCode=527");
        assertEquals(527, sessionRes.resCode);
        assertFalse(writtenUris.contains(479727), "479727 (PCS_RoomLotteryGetActListReq) must NEVER be sent when 513047 rejects with 527; written=" + writtenUris);
        assertEquals(List.of(512279, 512791), writtenUris);
    }

    @Test
    @DisplayName("queryGiftCatalog reuses ONE Linkd socket across 289261 + multiple 324333 batches and caches verified result")
    void testQueryGiftCatalogSingleSocketAndCache() {
        List<Integer> writtenUris = new CopyOnWriteArrayList<>();
        List<String> timeline = new CopyOnWriteArrayList<>();
        java.util.concurrent.atomic.AtomicInteger transportsCreated = new java.util.concurrent.atomic.AtomicInteger(0);

        int[] thirtyGiftIds = new int[30];
        for (int i = 0; i < 30; i++) thirtyGiftIds[i] = 1000 + i;

        Map<Integer, byte[]> rpcResponses = new LinkedHashMap<>();
        rpcResponses.put(289261, buildGiftListAckFrame(1001, 200, thirtyGiftIds));
        rpcResponses.put(324333, buildGiftInfoAckFrame(1002, 200, 1000, "Rose", 1));

        MobileLinkdClient client = new MobileLinkdClient(null, () -> {
            transportsCreated.incrementAndGet();
            return new ScriptedLinkdTransport(writtenUris, timeline, 200, true, true, rpcResponses);
        });

        MobileLinkdClient.GiftCatalogResult first = client.queryGiftCatalog(
                TEST_SERVERS, TEST_UID, "96155501234", new byte[]{1, 2, 3, 4},
                new byte[0], new byte[0], 0, (short) 0, 0, "0123456789abcdef0123456789abcdef", "LB");

        assertTrue(first.success, "First queryGiftCatalog should succeed: " + first.failureReason);
        assertEquals(1, transportsCreated.get(), "Must open ONLY ONE Linkd socket for 289261 + 2 batches of 324333");
        assertEquals(List.of(512279, 512791, 289261, 324333, 324333), writtenUris);

        MobileLinkdClient.GiftCatalogResult second = client.queryGiftCatalog(
                TEST_SERVERS, TEST_UID, "96155501234", new byte[]{1, 2, 3, 4},
                new byte[0], new byte[0], 0, (short) 0, 0, "0123456789abcdef0123456789abcdef", "LB");

        assertTrue(second.success);
        assertEquals(1, transportsCreated.get(), "Second queryGiftCatalog within TTL must hit cache without opening a new socket");
    }

    @Test
    @DisplayName("Gift catalogue cache and Linkd sockets are strictly isolated per-UID with targeted invalidation")
    void testGiftCatalogCacheAndSocketStrictAccountIsolation() {
        final int uidA = 1001;
        final int uidB = 2002;
        final int uidC = 3003;

        List<ScriptedLinkdTransport> createdTransports = new CopyOnWriteArrayList<>();
        List<List<Integer>> writtenUrisPerTransport = new CopyOnWriteArrayList<>();
        java.util.concurrent.atomic.AtomicInteger transportsCreated = new java.util.concurrent.atomic.AtomicInteger(0);

        Map<Integer, byte[]> rpcResponsesA = new LinkedHashMap<>();
        rpcResponsesA.put(289261, buildGiftListAckFrame(1001, 200, 777));
        rpcResponsesA.put(324333, buildGiftInfoAckFrame(1002, 200, 777, "AccountA Rose", 99));

        Map<Integer, byte[]> rpcResponsesC = new LinkedHashMap<>();
        rpcResponsesC.put(289261, buildGiftListAckFrame(3001, 200, 888));
        rpcResponsesC.put(324333, buildGiftInfoAckFrame(3002, 200, 888, "AccountC Crown", 500));

        MobileLinkdClient client = new MobileLinkdClient(null, () -> {
            int idx = transportsCreated.incrementAndGet();
            List<Integer> uris = new CopyOnWriteArrayList<>();
            List<String> timeline = new CopyOnWriteArrayList<>();
            writtenUrisPerTransport.add(uris);
            ScriptedLinkdTransport t;
            if (idx == 1) {
                // Socket A for Account A (uid=1001): succeeds
                t = new ScriptedLinkdTransport(uris, timeline, 200, true, true, rpcResponsesA);
            } else if (idx == 2) {
                // Socket B for Account B (uid=2002): 513047 returns 527
                t = new ScriptedLinkdTransport(uris, timeline, 527, true, true, Collections.emptyMap());
            } else if (idx == 3) {
                // Socket C for Account C (uid=3003): succeeds with distinct catalog
                t = new ScriptedLinkdTransport(uris, timeline, 200, true, true, rpcResponsesC);
            } else {
                // Socket D for Account A (uid=1001) after cache invalidation
                t = new ScriptedLinkdTransport(uris, timeline, 200, true, true, rpcResponsesA);
            }
            createdTransports.add(t);
            return t;
        });

        // 1. Account A (uid=1001) queries Gift Catalogue -> opens Socket A (1 socket), succeeds, caches under uid=1001
        MobileLinkdClient.GiftCatalogResult resA1 = client.queryGiftCatalog(
                TEST_SERVERS, uidA, "userA", new byte[]{1, 2, 3, 4},
                new byte[0], new byte[0], 0, (short) 0, 0, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "LB");

        assertTrue(resA1.success, "Account A gift catalog should succeed: " + resA1.failureReason);
        assertTrue(resA1.catalogAvailable, "Account A catalogAvailable must be true");
        assertEquals(1, transportsCreated.get(), "Account A must open exactly 1 socket");
        assertFalse(createdTransports.get(0).isConnected(), "Socket A must be closed in finally after queryGiftCatalog returns");
        assertEquals(777, resA1.catalog.get(0).get("giftId"));

        // 2. Account B (uid=2002) queries Gift Catalogue -> MUST NOT read Account A's cache! Opens independent Socket B
        MobileLinkdClient.GiftCatalogResult resB = client.queryGiftCatalog(
                TEST_SERVERS, uidB, "userB", new byte[]{5, 6, 7, 8},
                new byte[0], new byte[0], 0, (short) 0, 0, "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "LB");

        assertEquals(2, transportsCreated.get(), "Account B MUST NOT read Account A's cache and must open its own Socket B");
        assertFalse(resB.success, "Account B must fail when its Socket B 513047 returns 527");
        assertFalse(resB.catalogAvailable, "Account B catalogAvailable must be false on 527");
        assertEquals(527, resB.resCode, "Account B must receive resCode=527");
        assertFalse(writtenUrisPerTransport.get(1).contains(289261), "Socket B must never write 289261 after 527");
        assertFalse(createdTransports.get(1).isConnected(), "Socket B must be closed in finally");

        // 3. Account A (uid=1001) remains cached and unaffected by Account B's 527 rejection
        MobileLinkdClient.GiftCatalogResult resA2 = client.queryGiftCatalog(
                TEST_SERVERS, uidA, "userA", new byte[]{1, 2, 3, 4},
                new byte[0], new byte[0], 0, (short) 0, 0, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "LB");

        assertTrue(resA2.success && resA2.catalogAvailable, "Account A must remain cached and unaffected");
        assertEquals(2, transportsCreated.get(), "Account A must hit its own per-UID cache without opening a new socket");
        assertEquals(777, resA2.catalog.get(0).get("giftId"));

        // 4. Account C (uid=3003) caches its own independent catalog on Socket C
        MobileLinkdClient.GiftCatalogResult resC1 = client.queryGiftCatalog(
                TEST_SERVERS, uidC, "userC", new byte[]{9, 10, 11, 12},
                new byte[0], new byte[0], 0, (short) 0, 0, "cccccccccccccccccccccccccccccccc", "LB");

        assertTrue(resC1.success && resC1.catalogAvailable);
        assertEquals(3, transportsCreated.get(), "Account C must open its own Socket C");
        assertEquals(888, resC1.catalog.get(0).get("giftId"));

        // 5. invalidateGiftCatalogCache(1001) clears ONLY Account A's cache without affecting Account C (uid=3003)
        client.invalidateGiftCatalogCache(uidA);

        MobileLinkdClient.GiftCatalogResult resC2 = client.queryGiftCatalog(
                TEST_SERVERS, uidC, "userC", new byte[]{9, 10, 11, 12},
                new byte[0], new byte[0], 0, (short) 0, 0, "cccccccccccccccccccccccccccccccc", "LB");
        assertTrue(resC2.success && resC2.catalogAvailable);
        assertEquals(3, transportsCreated.get(), "Invalidating uid=1001 must NOT clear uid=3003's cache");
        assertEquals(888, resC2.catalog.get(0).get("giftId"));

        MobileLinkdClient.GiftCatalogResult resA3 = client.queryGiftCatalog(
                TEST_SERVERS, uidA, "userA", new byte[]{1, 2, 3, 4},
                new byte[0], new byte[0], 0, (short) 0, 0, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "LB");
        assertTrue(resA3.success && resA3.catalogAvailable);
        assertEquals(4, transportsCreated.get(), "Account A must open a fresh socket after invalidateGiftCatalogCache(1001)");
    }
}
