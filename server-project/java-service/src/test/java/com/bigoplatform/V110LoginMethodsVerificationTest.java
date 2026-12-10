package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AccountSessionManager;
import com.bigoplatform.accounts.AuthenticationState;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

public class V110LoginMethodsVerificationTest {

    @Test
    @DisplayName("V110: Provisional sessions must be AUTH_REQUIRED and possess zero capabilities")
    void testProvisionalSessionHasNoCapabilities() {
        AccountSessionManager manager = new AccountSessionManager();
        AccountSessionManager.AccountSession session = manager.createProvisionalSession("google_pending_123");

        assertFalse(session.isAuthorized(), "Provisional session must not be authorized");
        assertFalse(session.isUpstreamVerified(), "Provisional session must not be upstream-verified");
        assertEquals("AUTH_REQUIRED", session.getUpstreamVerificationStatus());
        assertEquals("LOCAL_SESSION_PRESENT", session.getSessionType());
        assertTrue(session.getCapabilities().isEmpty(), "Provisional session must have zero capabilities");
        assertEquals(0L, session.getLastUpstreamVerifiedAt());
    }

    @Test
    @DisplayName("V110: LBS-only session is BIGO_LBS_AUTHENTICATED and NOT UPSTREAM_VERIFIED")
    void testLbsOnlySessionIsNotUpstreamVerified() {
        AccountSessionManager manager = new AccountSessionManager();
        AccountSessionManager.AccountSession session = manager.createLbsOnlySession("google_519501595", "token_123", 86400000L, "MOBILE");

        assertTrue(session.isAuthorized(), "LBS session is authorized on LBS gateway");
        assertFalse(session.isUpstreamVerified(), "LBS session without Linkd ack must NOT be UPSTREAM_VERIFIED");
        assertEquals("BIGO_LBS_AUTHENTICATED", session.getUpstreamVerificationStatus());
        assertEquals("LBS_ONLY", session.getSessionType());
        assertTrue(session.getCapabilities().isEmpty(), "LBS-only session must not have Linkd/room/lottery capabilities");
    }

    @Test
    @DisplayName("V110: setUpstreamVerified upgrades session to UPSTREAM_VERIFIED with explicit capabilities")
    void testSetUpstreamVerifiedUpgradesCapabilities() {
        AccountSessionManager manager = new AccountSessionManager();
        AccountSessionManager.AccountSession session = manager.createLbsOnlySession("google_519501595", "token_123", 86400000L, "MOBILE");

        List<String> verifiedCaps = List.of("LINKD_BINARY", "LIVE_ROOM_WATCH", "FAN_LOTTERY_ENTER", "PROFILE_READ");
        session.setUpstreamVerified("519501595", "LINKD_AUTHENTICATED", verifiedCaps, 86400000L);

        assertTrue(session.isUpstreamVerified(), "Session must be UPSTREAM_VERIFIED after Linkd acknowledgement");
        assertEquals("UPSTREAM_VERIFIED", session.getUpstreamVerificationStatus());
        assertEquals("LINKD_AUTHENTICATED", session.getSessionType());
        assertEquals("519501595", session.getBigoUid());
        assertTrue(session.getCapabilities().contains("LINKD_BINARY"));
        assertTrue(session.getCapabilities().contains("PROFILE_READ"));
        assertTrue(session.getLastUpstreamVerifiedAt() > 0);
    }

    @Test
    @DisplayName("V110: Multi-account isolation prevents session leakage between phone and social accounts")
    void testSessionIsolationBetweenAccounts() {
        AccountSessionManager manager = new AccountSessionManager();
        AccountSessionManager.AccountSession phoneSession = manager.createSession("phone_acc_96155501234", "phone_tok_1", 86400000L, "MOBILE");
        AccountSessionManager.AccountSession socialSession = manager.createLbsOnlySession("google_519501595", "google_tok_2", 86400000L, "MOBILE");

        assertNotEquals(phoneSession.getSessionToken(), socialSession.getSessionToken());
        assertTrue(phoneSession.isUpstreamVerified(), "Phone session is verified");
        assertFalse(socialSession.isUpstreamVerified(), "Social session without Linkd ack is unverified");
        assertFalse(phoneSession.getCapabilities().isEmpty(), "Phone session has full capabilities");
        assertTrue(socialSession.getCapabilities().isEmpty(), "Unverified social session has no capabilities");
    }

    @Test
    @DisplayName("V110: AccountContext correctly exposes separated LBS and Linkd authorization states")
    void testAccountContextSeparatedStates() {
        long futureExpiry = System.currentTimeMillis() + 86400000L;
        AccountContext lbsOnlyCtx = new AccountContext(
                "google_12345", "admin@example.invalid", "user", "12345", "Google User",
                null, false, true, futureExpiry, 0, 0,
                "LBS_AUTHENTICATED", false, true, true, false, false, false,
                AuthenticationState.LBS_AUTHENTICATED, "LBS accepted, Linkd pending",
                System.currentTimeMillis(), 200, 1L
        );

        assertTrue(lbsOnlyCtx.isLbsAuthenticated(), "LBS authenticated should be true");
        assertFalse(lbsOnlyCtx.isLinkdAuthenticated(), "Linkd authenticated must be false");
        assertFalse(lbsOnlyCtx.isAuthorized(), "Overall authorization must be false without Linkd verification");
        assertFalse(lbsOnlyCtx.isParticipationAuthorized(), "Fan Lottery must not be authorized on LBS-only session");
    }
}
