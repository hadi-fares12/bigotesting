package com.bigoplatform.accounts;

import com.bigoplatform.network.LinkdTransport;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.io.IOException;
import java.util.List;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;

/**
 * P-SESSKEY-001 REGRESSION TEST.
 *
 * Root cause (pre-fix): executeEnterLiveRoomImpl() in MobileLinkdClient created every persistent
 * ActiveRoomSession with its "accountId" field set to the BIGO display username/uid string
 * (resolvedUserName), never to the caller's real application accountId (AccountContext.getLocalAccountId()),
 * because executeEnterLiveRoom()/executeEnterLiveRoomImpl() never accepted an accountId parameter at all
 * (unlike the sibling executeFinishCondition/executeTakeAward methods, which do).
 *
 * Consequences this test exercises end-to-end over a fully scripted (non-network) Linkd transport:
 *  1. closeRoomSession(String accountId, long roomId) - used by LiveRoomManagerService.reconnectAccount()
 *     specifically "to preserve account isolation" - silently failed to find/close the session when called
 *     with the real accountId, because MobileLinkdClient.ActiveRoomSession.accountId never equaled it.
 *  2. isRoomSessionActive(String accountId, long roomId) did a direct (and separately broken) map lookup on
 *     "accountId_roomId", while the map is always keyed by "uid_roomId" - so it returned false even while a
 *     session for that very account was alive, which is exactly the kind of state the dashboard/status API
 *     must never misreport (a live session must never be reported as not-connected, nor vice versa).
 *
 * This test builds a real ActiveRoomSession through the public executeEnterLiveRoom(..., accountId, ...) path
 * (no reflection, no shortcuts) and verifies that status and teardown by accountId behave correctly.
 *
 * Fully local/offline: RoomEntryScriptedTransport never opens a socket or touches the network.
 */
public class RoomSessionAccountIdKeyingRegressionTest {

    private static final int TEST_UID = 519877001;
    private static final long TEST_ROOM = 7312345L;
    private static final String TEST_ACCOUNT_ID = "local_acc_owner_42"; // real app accountId, NOT the uid, NOT the username
    private static final List<MobileLinkdClient.LinkdServerAddress> TEST_SERVERS =
            List.of(new MobileLinkdClient.LinkdServerAddress("127.0.0.1", 0, List.of(54953)));

    /**
     * Deterministic, fully in-memory LinkdTransport that scripts the exact Linkd room-entry handshake
     * (PCS_PrepareLoginLinkd -> PCS_LoginLinkd -> PCS_CheckLoginLiveRoom/PCS_UserJoinMediaGroup/.../PCS_UserJoinMediaGroupRes)
     * without ever opening a socket. Unlike a simple EOF-on-empty mock, read() BLOCKS (poll-waits) while the
     * buffer is empty and the transport has not been closed, instead of returning -1 immediately. This matters
     * because MobileLinkdClient starts a background heartbeat thread the instant room entry succeeds; if read()
     * returned EOF immediately, that thread would race the test by tearing the session down on its own before
     * the assertions run. Blocking until an explicit close() keeps teardown deterministic and test-driven.
     */
    private static final class RoomEntryScriptedTransport implements LinkdTransport {
        private final Object lock = new Object();
        private byte[] readable = new byte[0];
        private int readPos = 0;
        private boolean connected = false;
        private volatile boolean closed = false;
        private volatile int readTimeoutMs = 0; // 0 = block indefinitely, matching a real blocking socket

        private void enqueue(int uri, byte[] body) {
            byte[] framed = YYBufferWriter.framePacket(uri, body);
            synchronized (lock) {
                int rem = readable.length - readPos;
                byte[] merged = new byte[rem + framed.length];
                System.arraycopy(readable, readPos, merged, 0, rem);
                System.arraycopy(framed, 0, merged, rem, framed.length);
                readable = merged;
                readPos = 0;
                lock.notifyAll();
            }
        }

        @Override
        public void connect(String host, int port, int timeoutMs) {
            connected = true;
        }

        @Override
        public void write(byte[] data) {
            YYBufferReader hr = new YYBufferReader(data);
            hr.readInt(); // total length
            int uri = hr.readInt();

            if (uri == 512279) {
                // PCS_PrepareLoginLinkd -> PCS_PrepareLoginLinkdRes (512535): respUid + respRes=200
                YYBufferWriter bw = new YYBufferWriter();
                bw.writeInt(TEST_UID);
                bw.writeInt(200);
                enqueue(512535, bw.toByteArray());
            } else if (uri == 512791) {
                // PCS_LoginLinkd -> PCS_LoginLinkdRes (513047): roomLoginCode=200
                YYBufferWriter bw = new YYBufferWriter();
                bw.writeInt(200);
                enqueue(513047, bw.toByteArray());
            } else if (uri == 15491) {
                // PCS_UserJoinMediaGroup -> PCS_UserJoinMediaGroupRes (15747): seqId, resCode=200, gid, sid, flag, reserve
                YYBufferWriter bw = new YYBufferWriter();
                bw.writeInt(1);
                bw.writeInt(200);
                bw.writeLong(TEST_ROOM);
                bw.writeInt(0);
                bw.writeInt(0);
                bw.writeInt(0);
                enqueue(15747, bw.toByteArray());
            }
            // 2060937 (CheckLoginLiveRoom), 5064 (JoinChannel2), 791 (RoomPing), 8841 (PullChatRoomUsers),
            // and any PCS_UserLeaveMediaGroup sent on close() are recorded by the handshake writer but
            // intentionally get no scripted response: the real client treats all of them as optional.
        }

        @Override
        public int read(byte[] buffer, int offset, int length) throws IOException {
            long deadline = readTimeoutMs > 0 ? System.currentTimeMillis() + readTimeoutMs : -1;
            synchronized (lock) {
                while (true) {
                    if (readPos < readable.length) {
                        int toCopy = Math.min(length, readable.length - readPos);
                        System.arraycopy(readable, readPos, buffer, offset, toCopy);
                        readPos += toCopy;
                        return toCopy;
                    }
                    if (closed) {
                        return -1; // EOF only after an explicit close()
                    }
                    long waitMs = deadline > 0 ? deadline - System.currentTimeMillis() : 2000;
                    if (deadline > 0 && waitMs <= 0) {
                        // Mirrors a real socket read timeout: the caller's own time-boxed loops rely on this.
                        throw new java.net.SocketTimeoutException("Mock read timed out after " + readTimeoutMs + "ms");
                    }
                    try {
                        lock.wait(Math.max(1, waitMs));
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return -1;
                    }
                }
            }
        }

        @Override
        public void setReadTimeout(int timeoutMs) {
            this.readTimeoutMs = timeoutMs;
        }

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
            synchronized (lock) {
                closed = true;
                lock.notifyAll();
            }
        }
    }

    @Test
    @Timeout(value = 20, unit = TimeUnit.SECONDS)
    @DisplayName("P-SESSKEY-001: ActiveRoomSession is keyed by the real application accountId, so " +
            "isRoomSessionActive(accountId) and closeRoomSession(accountId) actually see/tear down the real session")
    public void test_roomSession_isKeyedByRealAccountId_notUsernameOrUidString() {
        RoomEntryScriptedTransport transport = new RoomEntryScriptedTransport();
        MobileLinkdClient linkdClient = new MobileLinkdClient(null, () -> transport);

        MobileLinkdClient.RoomEnterResult enterRes = linkdClient.executeEnterLiveRoom(
                TEST_SERVERS,
                TEST_UID,
                "BigoDisplayName_" + TEST_UID, // BIGO username: deliberately DIFFERENT from TEST_ACCOUNT_ID
                TEST_ACCOUNT_ID,               // the real application accountId
                new byte[]{1, 2, 3, 4},
                new byte[0],
                new byte[0],
                0,
                (short) 0,
                0,
                "0123456789abcdef0123456789abcdef",
                "LB",
                TEST_ROOM,
                0
        );

        assertTrue(enterRes.joinVerified, "Join must be verified by PCS_UserJoinMediaGroupRes resCode=200: " + enterRes.failureReason);
        assertTrue(enterRes.isSessionPersistent, "A persistent room session must have been kept open");

        // --- Status reporting (area: false CONNECTED/KICKED reporting) ---
        // The real accountId must see the session as active...
        assertTrue(linkdClient.isRoomSessionActive(TEST_ACCOUNT_ID, TEST_ROOM),
                "isRoomSessionActive(realAccountId, roomId) must report the live session as active " +
                        "(pre-fix: always false because the map/accountId field were never keyed by the real accountId)");
        // ...and so must the uid-based accessor (sanity check both views agree).
        assertTrue(linkdClient.isRoomSessionActive(TEST_UID, TEST_ROOM),
                "isRoomSessionActive(uid, roomId) must also report the live session as active");
        // The BIGO display username must NOT be treated as a valid key for this session (no accidental aliasing).
        assertFalse(linkdClient.isRoomSessionActive("BigoDisplayName_" + TEST_UID, TEST_ROOM),
                "The BIGO display username must never be usable as a stand-in account key");

        // --- Teardown by real accountId (area: wrong-account/UID session mapping + resource leak on reconnect) ---
        // This is exactly what LiveRoomManagerService.reconnectAccount() calls "to preserve account isolation"
        // before re-logging in; pre-fix it was a silent no-op for any accountId that wasn't itself the numeric uid.
        linkdClient.closeRoomSession(TEST_ACCOUNT_ID, TEST_ROOM);

        assertFalse(linkdClient.isRoomSessionActive(TEST_ACCOUNT_ID, TEST_ROOM),
                "Session must be gone after closeRoomSession(realAccountId, roomId)");
        assertFalse(linkdClient.isRoomSessionActive(TEST_UID, TEST_ROOM),
                "Underlying uid-keyed session must also be gone (no orphaned socket/heartbeat thread left running)");
    }

    @Test
    @Timeout(value = 20, unit = TimeUnit.SECONDS)
    @DisplayName("P-SESSKEY-001: destroyActiveSession(realAccountId) tears down the room session created under that accountId")
    public void test_destroyActiveSession_findsSessionByRealAccountId() {
        RoomEntryScriptedTransport transport = new RoomEntryScriptedTransport();
        MobileLinkdClient linkdClient = new MobileLinkdClient(null, () -> transport);

        MobileLinkdClient.RoomEnterResult enterRes = linkdClient.executeEnterLiveRoom(
                TEST_SERVERS, TEST_UID, "BigoDisplayName_" + TEST_UID, TEST_ACCOUNT_ID,
                new byte[]{1, 2, 3, 4}, new byte[0], new byte[0], 0, (short) 0, 0,
                "0123456789abcdef0123456789abcdef", "LB", TEST_ROOM, 0
        );
        assertTrue(enterRes.joinVerified, "Join must be verified: " + enterRes.failureReason);
        assertTrue(linkdClient.isRoomSessionActive(TEST_ACCOUNT_ID, TEST_ROOM));

        linkdClient.destroyActiveSession(TEST_ACCOUNT_ID);

        assertFalse(linkdClient.isRoomSessionActive(TEST_ACCOUNT_ID, TEST_ROOM),
                "destroyActiveSession(realAccountId) must remove the session (owner-initiated account removal must not leak a live socket)");
        assertFalse(linkdClient.isRoomSessionActive(TEST_UID, TEST_ROOM));
    }
}
