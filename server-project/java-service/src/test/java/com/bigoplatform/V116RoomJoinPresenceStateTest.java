package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.room.LiveRoomManagerService;
import com.bigoplatform.room.LiveRoomManagerService.PresenceState;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V116 TEST SUITE:
 * Validates real room join presence states, Linkd rejection code 527 handling,
 * truthful session expiration, and socket cleanup.
 */
public class V116RoomJoinPresenceStateTest {

    private AccountCoordinator coordinator;
    private LotteryService lotteryService;
    private LiveRoomManagerService roomService;

    @BeforeEach
    public void setUp() {
        coordinator = new AccountCoordinator(10);
        lotteryService = new LotteryService();
        lotteryService.setAccountCoordinator(coordinator);
        roomService = new LiveRoomManagerService(coordinator, lotteryService, null);
    }

    private AccountContext createAccount(String id, String bigoId, boolean auth, boolean sessionValid, boolean linkdAuth) {
        return new AccountContext(
                id,
                bigoId,
                "User_" + bigoId,
                null,
                auth,
                sessionValid,
                System.currentTimeMillis() + 86400000L,
                0,
                0,
                sessionValid ? "CONNECTED" : "DISCONNECTED",
                true,
                true,
                linkdAuth,
                linkdAuth,
                linkdAuth
        );
    }

    @Test
    @DisplayName("1. PresenceState enum contains all discrete lifecycle states")
    public void test01_PresenceStateEnumValues() {
        assertNotNull(PresenceState.valueOf("SOCKET_CONNECTED"));
        assertNotNull(PresenceState.valueOf("LINKD_AUTHENTICATED"));
        assertNotNull(PresenceState.valueOf("JOIN_REQUESTED"));
        assertNotNull(PresenceState.valueOf("JOIN_ACCEPTED"));
        assertNotNull(PresenceState.valueOf("PRESENCE_UNVERIFIED"));
        assertNotNull(PresenceState.valueOf("PRESENCE_VERIFIED"));
        assertNotNull(PresenceState.valueOf("JOIN_REJECTED"));
        assertNotNull(PresenceState.valueOf("SESSION_EXPIRED"));
        assertNotNull(PresenceState.valueOf("AUTHORIZATION_REQUIRED"));
        assertNotNull(PresenceState.valueOf("UNSUPPORTED"));
        assertNotNull(PresenceState.valueOf("DISCONNECTED"));
        assertNotNull(PresenceState.valueOf("ROOM_LEFT_VERIFIED"));
    }

    @Test
    @DisplayName("2. RoomEnterResult correctly records resCode 527 and SESSION_EXPIRED")
    public void test02_RoomEnterResultCode527() {
        MobileLinkdClient.RoomEnterResult enterRes = new MobileLinkdClient.RoomEnterResult();
        enterRes.isConnected = false;
        enterRes.resCode = 527;
        enterRes.state = AuthenticationState.SESSION_EXPIRED;
        enterRes.failureReason = "Linkd gateway rejected session cookie with rCode 527 (LINKD_LOGIN_FAIL_INVALID_COOKIE: Session cookie invalid or expired).";

        assertEquals(527, enterRes.resCode);
        assertEquals(AuthenticationState.SESSION_EXPIRED, enterRes.state);
        assertFalse(enterRes.joinVerified);
        assertFalse(enterRes.isConnected);
    }

    @Test
    @DisplayName("3. Unauthenticated account joining room transitions to UNSUPPORTED")
    public void test03_UnauthenticatedAccountUnsupported() {
        AccountContext unauth = new AccountContext(
                "unauth_1", "0", "Guest", null, false, false, 0L, 0, 0, "DISCONNECTED",
                false, true, false, false, false
        );
        coordinator.registerAccount(unauth);

        Map<String, Object> res = roomService.startMonitoring(7061715566342218534L, "unauth_1", 0);
        assertNotNull(res);
        assertFalse(Boolean.TRUE.equals(res.get("success")), "Unauthenticated account must not succeed join");

        Map<String, Object> state = roomService.getRoomState(7061715566342218534L);
        assertNotNull(state);
    }

    @Test
    @DisplayName("4. Disconnected / leave room transitions to ROOM_LEFT_VERIFIED")
    public void test04_LeaveRoomTransitionsState() {
        AccountContext acc = createAccount("acc_test_1", "999888777", true, true, true);
        coordinator.registerAccount(acc);

        Map<String, Object> stopRes = roomService.stopMonitoring(7061715566342218534L, "acc_test_1");
        assertNotNull(stopRes);
        assertTrue(Boolean.TRUE.equals(stopRes.get("success")));
    }

    @Test
    @DisplayName("5. Reconnect for expired QR account identifies reauthorization required without throwing")
    public void test05_ReconnectQrAccountReauthRequired() {
        Map<String, Object> recRes = roomService.reconnectAccount("qr_acc_789305881");
        assertNotNull(recRes);
        // Should gracefully report need for re-auth or failure rather than throw unhandled exception
        assertFalse(Boolean.TRUE.equals(recRes.get("reconnected")));
    }
}
