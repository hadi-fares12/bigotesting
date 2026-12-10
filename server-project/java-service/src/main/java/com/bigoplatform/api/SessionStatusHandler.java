package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.MobileAuthenticationService;
import com.bigoplatform.accounts.SessionVerificationRegistry;
import com.bigoplatform.room.LiveRoomManagerService;
import com.bigoplatform.room.RoomMonitoringRecovery;
import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpExchange;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;

/**
 * GET /internal/session-status - read-only, evidence-based account/session distribution.
 *
 * <p>Separates what is merely registered or restored from what BIGO confirmed in this process, and shows the live
 * room sessions and the persisted operator monitoring with its recovery state. No PII (counts only).
 */
public class SessionStatusHandler extends BaseHttpHandler {
    private final AccountCoordinator coordinator;
    private final MobileAuthenticationService mobileAuthService;
    private final LiveRoomManagerService roomService;

    public SessionStatusHandler(AuthInterceptor authInterceptor, AccountCoordinator coordinator,
                                MobileAuthenticationService mobileAuthService, LiveRoomManagerService roomService) {
        super(authInterceptor);
        this.coordinator = coordinator;
        this.mobileAuthService = mobileAuthService;
        this.roomService = roomService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }
        Map<String, Integer> authSession = new TreeMap<>();
        Map<String, Integer> linkdConn = new TreeMap<>();
        Map<String, Integer> verification = new TreeMap<>();
        int registered = 0;
        for (AccountContext c : coordinator.getAllAccounts()) {
            registered++;
            authSession.merge(c.getAuthenticationSessionStatus(), 1, Integer::sum);
            linkdConn.merge(c.getLinkdConnectionStatus(), 1, Integer::sum);
            SessionVerificationRegistry.Record r = c.getSessionVerification();
            verification.merge(r != null ? r.state.name() : "NOT_TRACKED", 1, Integer::sum);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("registeredAccounts", registered);
        out.put("sessionVerificationByAccount", verification);
        out.put("authenticationSessionStatus", authSession);
        out.put("linkdConnectionStatus", linkdConn);
        Map<String, Integer> live = mobileAuthService != null && mobileAuthService.getLinkdClient() != null
                ? mobileAuthService.getLinkdClient().liveRoomSessionCountsByRoom() : Map.of();
        out.put("liveRoomSessionsByRoom", live);
        out.put("liveRoomSessionsTotal", live.values().stream().mapToInt(Integer::intValue).sum());
        RoomMonitoringRecovery rec = roomService != null ? roomService.getMonitoringRecovery() : null;
        out.put("monitoringRecovery", rec != null ? rec.summary() : null);
        out.put("lotteryDirectory", mobileAuthService != null ? mobileAuthService.getLastDirectoryProbe() : null);
        out.put("definitions", Map.of(
                "RESTORED_UNVERIFIED", "vaulted session loaded at startup, not confirmed by BIGO since restart",
                "VERIFIED", "BIGO accepted a Linkd login / room join, or traffic arrived on a live room socket, in this process",
                "KICKED", "BIGO pushed 34839/1047 on the account's socket",
                "LOGIN_REJECTED", "BIGO answered the Linkd login with a non-200 code",
                "LOGIN_ACK_TIMEOUT", "Linkd login acknowledgement (513047) not received in time",
                "NOT_TRACKED", "no vaulted session and no Linkd activity in this process"));
        sendJson(exchange, 200, out);
    }
}
