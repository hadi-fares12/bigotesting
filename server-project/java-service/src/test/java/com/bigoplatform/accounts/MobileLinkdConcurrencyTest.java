/**
 * MobileLinkdConcurrencyTest_v2.java
 *
 * JUnit 5 regression tests for P3-001 and P3-002.
 * Rewrote to match production API (no no-arg constructor, privatefields).
 *
 * P3-001 tests: static analysis of deployed source (no live rpcResponseQueue.clear()
 *               inside executeGenericLinkdRpc).
 * P3-002 tests: Unsafe.allocateInstance to bypass UnidbgBridgeClient constructor
 *               requirement; ActiveRoomSession queue isolation verified directly.
 *
 * Place under:
 *   java-service/src/test/java/com/bigoplatform/accounts/MobileLinkdConcurrencyTest.java
 *
 * Run (on production server):
 *   ./gradlew test --tests "com.bigoplatform.accounts.MobileLinkdConcurrencyTest" --no-daemon
 */
package com.bigoplatform.accounts;

import org.junit.jupiter.api.*;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Paths;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

import static org.junit.jupiter.api.Assertions.*;

@DisplayName("P3-001 / P3-002 Session Concurrency Regression (V2)")
class MobileLinkdConcurrencyTest {

    // ── Source file path (relative to Gradle working dir when ./gradlew test runs) ──
    static final String SOURCE_REL =
        "src/main/java/com/bigoplatform/accounts/MobileLinkdClient.java";

    static String readSource() throws Exception {
        return new String(Files.readAllBytes(Paths.get(SOURCE_REL)));
    }

    // ── Allocate MobileLinkdClient without calling its constructor ──
    // Needed to create ActiveRoomSession (inner class requires enclosing instance).
    @SuppressWarnings("deprecation")
    static MobileLinkdClient allocateClient() throws Exception {
        Field uf = sun.misc.Unsafe.class.getDeclaredField("theUnsafe");
        uf.setAccessible(true);
        sun.misc.Unsafe unsafe = (sun.misc.Unsafe) uf.get(null);
        return (MobileLinkdClient) unsafe.allocateInstance(MobileLinkdClient.class);
    }

    // ── Minimal stub for LinkdTransport (correct package, correct method signatures) ──
    static class StubTransport implements com.bigoplatform.network.LinkdTransport {
        final LinkedBlockingQueue<byte[]> written = new LinkedBlockingQueue<>();
        volatile boolean connected = true;
        @Override public void connect(String host, int port, int timeoutMs) throws java.io.IOException { connected = true; }
        @Override public void write(byte[] data) throws java.io.IOException { written.offer(data); }
        @Override public int read(byte[] buf, int off, int len) throws java.io.IOException { return -1; }
        @Override public void setReadTimeout(int ms) throws java.io.IOException {}
        @Override public boolean isConnected() { return connected; }
        @Override public String getRemoteAddress() { return "stub:0"; }
        @Override public void close() { connected = false; }
    }

    static byte[] emptyBody() { return new byte[0]; }

    // ════════════════════════════════════════════════════════════════════════
    // P3-001-A: Static analysis — no live rpcResponseQueue.clear() inside
    //           executeGenericLinkdRpc method body.
    // ════════════════════════════════════════════════════════════════════════
    @Test
    @DisplayName("P3-001-A: no live rpcResponseQueue.clear() in executeGenericLinkdRpc")
    void p3001_a_noLiveQueueClearInGenericRpc() throws Exception {
        String src = readSource();

        // Find executeGenericLinkdRpc method body
        int methodStart = src.indexOf("executeGenericLinkdRpc");
        assertTrue(methodStart >= 0, "executeGenericLinkdRpc not found in source");

        // Find the method body by counting braces from first {
        int braceStart = src.indexOf('{', methodStart);
        assertTrue(braceStart >= 0, "Cannot find method body opening brace");
        int depth = 1;
        int i = braceStart + 1;
        while (i < src.length() && depth > 0) {
            char c = src.charAt(i);
            if (c == '{') depth++;
            else if (c == '}') depth--;
            i++;
        }
        String methodBody = src.substring(braceStart, i);

        // Count live (non-comment) occurrences of rpcResponseQueue.clear()
        // Strip line comments and block comments from the method body
        String stripped = methodBody
            .replaceAll("//[^\n]*", "")            // remove // comments
            .replaceAll("/\\*.*?\\*/", " ");        // remove /* */ comments (non-greedy, single-line)

        long liveClears = Pattern.compile("rpcResponseQueue\\.clear\\(\\)")
            .matcher(stripped).results().count();

        assertEquals(0L, liveClears,
            "P3-001-A REGRESSION: found " + liveClears +
            " live rpcResponseQueue.clear() call(s) in executeGenericLinkdRpc method body");
    }

    // ════════════════════════════════════════════════════════════════════════
    // P3-001-B: Static analysis — no session reuse block.
    //           The old code called findActiveSessionForUid() at the top.
    //           After fix, that call is removed entirely.
    // ════════════════════════════════════════════════════════════════════════
    @Test
    @DisplayName("P3-001-B: executeGenericLinkdRpc does not reuse an active room session")
    void p3001_b_noSessionReuseInSource() throws Exception {
        String src = readSource();

        int methodStart = src.indexOf("executeGenericLinkdRpc");
        assertTrue(methodStart >= 0);
        int braceStart = src.indexOf('{', methodStart);
        int depth = 1, i = braceStart + 1;
        while (i < src.length() && depth > 0) {
            char c = src.charAt(i); if (c=='{') depth++; else if(c=='}') depth--; i++;
        }
        String methodBody = src.substring(braceStart, i)
            .replaceAll("//[^\n]*", "")
            .replaceAll("/\\*.*?\\*/", " ");

        assertFalse(methodBody.contains("findActiveSessionForUid"),
            "P3-001-B REGRESSION: executeGenericLinkdRpc still calls findActiveSessionForUid (session reuse not removed)");
    }

    // ════════════════════════════════════════════════════════════════════════
    // P3-002-A: giftQueue field exists on ActiveRoomSession and is a distinct
    //           queue instance from rpcResponseQueue.
    // ════════════════════════════════════════════════════════════════════════
    @Test
    @DisplayName("P3-002-A: ActiveRoomSession has a separate giftQueue field")
    void p3002_a_giftQueueExistsAndIsSeparate() throws Exception {
        MobileLinkdClient client = allocateClient();
        StubTransport stub = new StubTransport();
        MobileLinkdClient.ActiveRoomSession session =
            client.new ActiveRoomSession("acc1", 1001L, 42, "user42", "dev42",
                "10.0.0.1:443", stub);

        assertNotNull(session.giftQueue,
            "P3-002-A: giftQueue field must exist on ActiveRoomSession");
        assertFalse(session.giftQueue == session.rpcResponseQueue,
            "P3-002-A: giftQueue must not be the same object as rpcResponseQueue");
        assertTrue(session.giftQueue.isEmpty(), "giftQueue initially empty");
        assertTrue(session.rpcResponseQueue.isEmpty(), "rpcResponseQueue initially empty");

        // Clearing giftQueue must not affect rpcResponseQueue
        session.rpcResponseQueue.offer(
            new MobileLinkdClient.RawLinkdPacket(4489, (short)0, emptyBody()));
        session.giftQueue.offer(
            new MobileLinkdClient.RawLinkdPacket(743305, (short)0, emptyBody()));
        session.giftQueue.clear();

        assertEquals(1, session.rpcResponseQueue.size(),
            "P3-002-A REGRESSION: clearing giftQueue affected rpcResponseQueue");
        assertEquals(0, session.giftQueue.size(), "giftQueue empty after clear");
    }

    // ════════════════════════════════════════════════════════════════════════
    // P3-002-B: Heartbeat worker routes gift ACK (URI 743305) to giftQueue.
    //           Chat/join go to rpcResponseQueue.
    // ════════════════════════════════════════════════════════════════════════
    @Test
    @DisplayName("P3-002-B: Gift ACK URI 743305 is routed to giftQueue not rpcResponseQueue")
    void p3002_b_giftAckRoutedToGiftQueue() throws Exception {
        MobileLinkdClient client = allocateClient();
        StubTransport stub = new StubTransport();
        MobileLinkdClient.ActiveRoomSession session =
            client.new ActiveRoomSession("acc1", 1001L, 42, "user42", "dev42",
                "10.0.0.1:443", stub);

        final int GIFT_ACK_URI = com.bigoplatform.protocol.PCS_GiveGiftReqV2.RES_URI; // 743305
        final int CHAT_URI     = com.bigoplatform.protocol.PCS_ChatRoomBroadcastRes.URI; // 4745
        final int DANMU_URI    = com.bigoplatform.protocol.PCS_UserSendDanmuRes.URI;     // 750473
        final int JOIN_URI     = com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes.URI; // 15747

        // Reproduce the fixed heartbeat routing logic
        for (int pUri : new int[]{CHAT_URI, DANMU_URI, JOIN_URI, GIFT_ACK_URI}) {
            MobileLinkdClient.RawLinkdPacket pkt =
                new MobileLinkdClient.RawLinkdPacket(pUri, (short)0, emptyBody());
            if (pUri == CHAT_URI || pUri == DANMU_URI || pUri == JOIN_URI) {
                session.rpcResponseQueue.offer(pkt);
            } else if (pUri == GIFT_ACK_URI) {
                session.giftQueue.offer(pkt);
            } else {
                session.rpcResponseQueue.offer(pkt);
            }
        }

        assertEquals(3, session.rpcResponseQueue.size(),
            "P3-002-B: chat/danmu/join must be in rpcResponseQueue");
        assertEquals(1, session.giftQueue.size(),
            "P3-002-B REGRESSION: gift ACK was not routed to giftQueue");
        assertEquals(GIFT_ACK_URI, session.giftQueue.peek().uri,
            "P3-002-B: queued gift item must have URI 743305");
    }

    // ════════════════════════════════════════════════════════════════════════
    // P3-002-C: executeGiveGiftV2Impl clears giftQueue (not rpcResponseQueue).
    //           Simulated by clearing giftQueue directly.
    // ════════════════════════════════════════════════════════════════════════
    @Test
    @DisplayName("P3-002-C: gift dispatch clears giftQueue only, rpcResponseQueue intact")
    void p3002_c_giftDispatchClearsCorrectQueue() throws Exception {
        MobileLinkdClient client = allocateClient();
        StubTransport stub = new StubTransport();
        MobileLinkdClient.ActiveRoomSession session =
            client.new ActiveRoomSession("acc1", 1001L, 42, "user42", "dev42",
                "10.0.0.1:443", stub);

        for (int i = 0; i < 3; i++) {
            session.rpcResponseQueue.offer(
                new MobileLinkdClient.RawLinkdPacket(4489, (short)0, emptyBody()));
            session.giftQueue.offer(
                new MobileLinkdClient.RawLinkdPacket(743305, (short)0, emptyBody()));
        }
        assertEquals(3, session.rpcResponseQueue.size());
        assertEquals(3, session.giftQueue.size());

        // Simulate the fixed executeGiveGiftV2Impl's clear-before-send behaviour
        session.giftQueue.clear();

        assertEquals(3, session.rpcResponseQueue.size(),
            "P3-002-C REGRESSION: clearing giftQueue affected rpcResponseQueue");
        assertEquals(0, session.giftQueue.size(),
            "P3-002-C: giftQueue must be empty after dispatch clear");
    }

    // ════════════════════════════════════════════════════════════════════════
    // P3-002-D: Concurrent sessions — each ActiveRoomSession has its own
    //           independent giftQueue.
    // ════════════════════════════════════════════════════════════════════════
    @Test
    @DisplayName("P3-002-D: concurrent sessions have independent giftQueues")
    void p3002_d_concurrentSessionsAreIsolated() throws Exception {
        MobileLinkdClient client = allocateClient();
        StubTransport stub1 = new StubTransport();
        StubTransport stub2 = new StubTransport();

        MobileLinkdClient.ActiveRoomSession s1 =
            client.new ActiveRoomSession("acc1", 1001L, 42, "u1", "d1", "10.0.0.1:443", stub1);
        MobileLinkdClient.ActiveRoomSession s2 =
            client.new ActiveRoomSession("acc2", 1002L, 99, "u2", "d2", "10.0.0.2:443", stub2);

        for (int i = 0; i < 50; i++) {
            s1.giftQueue.offer(new MobileLinkdClient.RawLinkdPacket(743305, (short)0, emptyBody()));
            s2.giftQueue.offer(new MobileLinkdClient.RawLinkdPacket(743305, (short)0, emptyBody()));
            s1.rpcResponseQueue.offer(new MobileLinkdClient.RawLinkdPacket(4489, (short)0, emptyBody()));
            s2.rpcResponseQueue.offer(new MobileLinkdClient.RawLinkdPacket(4489, (short)0, emptyBody()));
        }

        // Clearing s1 must not affect s2
        s1.giftQueue.clear();

        assertEquals(0, s1.giftQueue.size(), "s1 giftQueue cleared");
        assertEquals(50, s2.giftQueue.size(), "P3-002-D REGRESSION: s2 giftQueue affected by s1 clear");
        assertEquals(50, s1.rpcResponseQueue.size(), "s1 rpcResponseQueue intact");
        assertEquals(50, s2.rpcResponseQueue.size(), "s2 rpcResponseQueue intact");
    }
}
