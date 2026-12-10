package com.bigoplatform.accounts;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Diagnostic-logging regression test (TEST_ONLY, fully offline, no network/socket activity).
 *
 * Context: a real room-join rejection (resCode=403, room gid=7382318610124986561,
 * 2026-12-08) could not be attributed to a specific managed account after the fact, because
 * MobileAuthenticationService.enterLiveRoom() returned the RoomEnterResult (which already
 * carries the real upstream resCode) to its caller (LotteryService, excluded from
 * modification) WITHOUT ever logging which local account/uid the rejection applied to. The fix
 * adds a single additive WARNING log line inside enterLiveRoom() — it does not alter the
 * method's return value, control flow, retries, or authorization logic in any way.
 *
 * This test stubs MobileLinkdClient.executeEnterLiveRoom(...) (public, non-final, easily
 * overridden) to return a canned rejected RoomEnterResult without any socket I/O, injects a
 * fake successful LBS/Linkd session via reflection into the private cachedLbsSessions map
 * (the same private-field-injection technique already used by
 * accounts/MobileLinkdConcurrencyTest.java in this suite), and asserts that calling
 * enterLiveRoom() emits a log record correlating the account id, uid, room id and the real
 * resCode.
 *
 * <p>2026-12-08 integration fix: overrides the {@code executeEnterLiveRoom} overload that also
 * takes the caller's {@code accountId} (added by the P-SESSKEY-001 room-session accountId-keying
 * fix). MobileAuthenticationService.enterLiveRoom() now calls that accountId-aware overload, not
 * the older one without it; overriding the old signature here would silently miss the stub and
 * fall through to the real (network-connecting) base implementation.
 */
public class RoomJoinRejectionLoggingTest {

    /** Returns a fixed rejected RoomEnterResult without touching the network. */
    static class StubRejectingLinkdClient extends MobileLinkdClient {
        final int canneResCode;
        StubRejectingLinkdClient(int canneResCode) {
            super(null);
            this.canneResCode = canneResCode;
        }

        @Override
        public RoomEnterResult executeEnterLiveRoom(
                List<LinkdServerAddress> linkdServers, int uid, String userName, String accountId, byte[] sessionCookie,
                byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
                String deviceId, String countryCode, long roomId, int ownerUid) {
            RoomEnterResult r = new RoomEnterResult();
            r.isConnected = true;
            r.isAuthenticated = true;
            r.requestTransmitted = true;
            r.resCode = canneResCode;
            r.joinVerified = false;
            r.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) resCode=" + canneResCode;
            r.failureReason = r.evidence;
            return r;
        }
    }

    private final List<LogRecord> captured = new ArrayList<>();
    private Handler captureHandler;
    private Logger authServiceLogger;

    @BeforeEach
    public void attachLogCapture() {
        captured.clear();
        authServiceLogger = Logger.getLogger(MobileAuthenticationService.class.getName());
        captureHandler = new Handler() {
            @Override public void publish(LogRecord record) { captured.add(record); }
            @Override public void flush() {}
            @Override public void close() {}
        };
        authServiceLogger.addHandler(captureHandler);
    }

    @AfterEach
    public void detachLogCapture() {
        if (authServiceLogger != null && captureHandler != null) {
            authServiceLogger.removeHandler(captureHandler);
        }
    }

    @SuppressWarnings("unchecked")
    private void injectFakeSession(MobileAuthenticationService service, String accountId, int verifiedUid) throws Exception {
        Field f = MobileAuthenticationService.class.getDeclaredField("cachedLbsSessions");
        f.setAccessible(true);
        Map<String, MobileLinkdClient.MobileAuthNetworkResult> sessions =
                (Map<String, MobileLinkdClient.MobileAuthNetworkResult>) f.get(service);

        MobileLinkdClient.MobileAuthNetworkResult session = new MobileLinkdClient.MobileAuthNetworkResult();
        session.isSuccess = true;
        session.verifiedUid = verifiedUid;
        session.userId = String.valueOf(verifiedUid);
        session.sessionCookie = new byte[]{1, 2, 3};
        session.serviceToken = new byte[]{4, 5, 6};
        session.securityToken = new byte[]{7, 8, 9};
        session.deviceId = "dev_" + accountId;
        List<MobileLinkdClient.LinkdServerAddress> servers = new ArrayList<>();
        servers.add(new MobileLinkdClient.LinkdServerAddress("127.0.0.1", 1, List.of(14061)));
        session.linkdServers = servers;

        sessions.put(accountId, session);
    }

    @Test
    @DisplayName("enterLiveRoom() logs account+uid+room+resCode on a rejected join (403) for future attribution")
    public void test01_RejectedJoinLogsAccountAndResCode() throws Exception {
        final int REJECT_CODE = 403;
        final long ROOM_ID = 7382318610124986561L;
        final String ACCOUNT_ID = "acc_test_403_1";
        final int UID = 99887766;
        final int OWNER_UID = 783697637; // broadcaster uid in the real incident, NOT the managed account

        StubRejectingLinkdClient stubClient = new StubRejectingLinkdClient(REJECT_CODE);
        MobileAuthenticationService service =
                new MobileAuthenticationService(null, null, null, null, null, stubClient);
        injectFakeSession(service, ACCOUNT_ID, UID);

        MobileLinkdClient.RoomEnterResult result = service.enterLiveRoom(ACCOUNT_ID, ROOM_ID, OWNER_UID);

        assertNotNull(result, "enterLiveRoom must return the stubbed result, not null");
        assertEquals(REJECT_CODE, result.resCode, "Stub must preserve the real upstream resCode");
        assertFalse(result.joinVerified, "Rejected join must not be joinVerified");

        boolean found = false;
        for (LogRecord rec : captured) {
            String msg = rec.getMessage();
            if (msg == null) continue;
            if (msg.contains(ACCOUNT_ID)
                    && msg.contains(String.valueOf(UID))
                    && msg.contains(String.valueOf(ROOM_ID))
                    && msg.contains("resCode=" + REJECT_CODE)) {
                found = true;
                break;
            }
        }
        assertTrue(found,
                "REGRESSION: no log record correlates account=" + ACCOUNT_ID + ", uid=" + UID
                + ", room=" + ROOM_ID + " with the real resCode=" + REJECT_CODE
                + ". Captured messages: " + captured.stream().map(LogRecord::getMessage).toList());
    }

    @Test
    @DisplayName("enterLiveRoom() does NOT log anything extra on a successful join (no behavior/log-noise change for the happy path)")
    public void test02_SuccessfulJoinDoesNotEmitRejectionLog() throws Exception {
        final long ROOM_ID = 1234567890123L;
        final String ACCOUNT_ID = "acc_test_success_1";
        final int UID = 11223344;

        StubRejectingLinkdClient successClient = new StubRejectingLinkdClient(200) {
            @Override
            public RoomEnterResult executeEnterLiveRoom(
                    List<LinkdServerAddress> linkdServers, int uid, String userName, String accountId, byte[] sessionCookie,
                    byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
                    String deviceId, String countryCode, long roomId, int ownerUid) {
                RoomEnterResult r = new RoomEnterResult();
                r.isConnected = true;
                r.isAuthenticated = true;
                r.requestTransmitted = true;
                r.resCode = 200;
                r.joinVerified = true;
                r.evidence = "PCS_UserJoinMediaGroupRes (URI 15747) resCode=200 (Audience Presence Registered)";
                return r;
            }
        };

        MobileAuthenticationService service =
                new MobileAuthenticationService(null, null, null, null, null, successClient);
        injectFakeSession(service, ACCOUNT_ID, UID);

        MobileLinkdClient.RoomEnterResult result = service.enterLiveRoom(ACCOUNT_ID, ROOM_ID, 0);

        assertNotNull(result);
        assertTrue(result.joinVerified);

        for (LogRecord rec : captured) {
            String msg = rec.getMessage();
            if (msg != null) {
                assertFalse(msg.contains("Room-join rejected"),
                        "Successful join must not emit a rejection diagnostic log line: " + msg);
            }
        }
    }
}
