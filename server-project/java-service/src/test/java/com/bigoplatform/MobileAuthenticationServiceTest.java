package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.accounts.MobileAuthenticationService.MobileAuthResult;
import com.bigoplatform.api.AccountHandler;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

public class MobileAuthenticationServiceTest {

    private HttpServer activeTestServer;

    @AfterEach
    public void stopAnyTestServer() {
        if (activeTestServer != null) {
            activeTestServer.stop(0);
            activeTestServer = null;
        }
    }

    /**
     * Starts AccountHandler on a loopback-only (127.0.0.1) ephemeral port for in-process HTTP
     * dispatcher tests. No external/BIGO network calls are made anywhere by this helper.
     */
    private String startAccountHandlerServer(MobileAuthenticationService service) throws Exception {
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        AccountCoordinator coord = new AccountCoordinator(5);
        AccountHandler handler = new AccountHandler(null, coord, service);
        server.createContext("/internal/accounts", handler);
        server.start();
        activeTestServer = server;
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    @Test
    @DisplayName("AuthenticationState enum covers all lifecycle states with correct authorization logic")
    public void testAuthenticationStateValues() {
        assertEquals(52, AuthenticationState.values().length);

        assertFalse(AuthenticationState.NOT_AUTHENTICATED.isAuthorized());
        assertFalse(AuthenticationState.AUTHENTICATION_IN_PROGRESS.isAuthorized());
        assertFalse(AuthenticationState.CONNECTION_FAILED.isAuthorized());
        assertFalse(AuthenticationState.CONNECTION_TIMEOUT.isAuthorized());
        assertFalse(AuthenticationState.REMOTE_CONNECTION_CLOSED.isAuthorized());
        assertFalse(AuthenticationState.RESPONSE_TIMEOUT.isAuthorized());
        assertFalse(AuthenticationState.INVALID_RESPONSE.isAuthorized());
        assertFalse(AuthenticationState.SERVER_REJECTED.isAuthorized());
        assertFalse(AuthenticationState.VERIFICATION_REQUIRED.isAuthorized());
        assertTrue(AuthenticationState.LBS_AUTHENTICATED.isAuthorized());
        assertFalse(AuthenticationState.LINKD_NOT_ESTABLISHED.isAuthorized());
        assertFalse(AuthenticationState.LINKD_CONNECTING.isAuthorized());
        assertFalse(AuthenticationState.LINKD_CONNECTED.isAuthorized());
        assertTrue(AuthenticationState.LINKD_AUTHENTICATED.isAuthorized());
        assertFalse(AuthenticationState.LINKD_AUTHENTICATION_FAILED.isAuthorized());
        assertFalse(AuthenticationState.DIRECTORY_AUTHORIZATION_REQUIRED.isAuthorized());
        assertTrue(AuthenticationState.DIRECTORY_AUTHORIZED.isAuthorized());
        assertFalse(AuthenticationState.PARTICIPATION_NOT_AUTHORIZED.isAuthorized());
        assertTrue(AuthenticationState.PARTICIPATION_AUTHORIZED.isAuthorized());
        assertTrue(AuthenticationState.PARTICIPATION_CONFIRMED.isAuthorized());
        assertTrue(AuthenticationState.AUTHENTICATED_MOBILE.isAuthorized());
        assertTrue(AuthenticationState.AUTHENTICATED_WEB_ONLY.isAuthorized());
        assertFalse(AuthenticationState.SESSION_EXPIRED.isAuthorized());
        assertFalse(AuthenticationState.AUTHORIZATION_UNAVAILABLE.isAuthorized());
        assertFalse(AuthenticationState.AUTHENTICATION_FAILED.isAuthorized());

        assertTrue(AuthenticationState.LBS_AUTHENTICATED.isMobileAuthorized());
        assertTrue(AuthenticationState.LINKD_AUTHENTICATED.isMobileAuthorized());
        assertTrue(AuthenticationState.AUTHENTICATED_MOBILE.isMobileAuthorized());
        assertFalse(AuthenticationState.AUTHENTICATED_WEB_ONLY.isMobileAuthorized());
        assertTrue(AuthenticationState.RESPONSE_TIMEOUT.isNetworkError());
        assertTrue(AuthenticationState.CONNECTION_FAILED.isNetworkError());
    }

    @Test
    @DisplayName("AccountCredentialsVault: PBKDF2WithHmacSHA512 hashing, AES-256-GCM encryption, secure wipe, and zero secret leakage")
    public void testVaultStorageAndRedaction() {
        AccountCredentialsVault vault = new AccountCredentialsVault("test_master_secret_2026");
        vault.storeCredentials("local_acc_test_1", "1", "5551234567", "SecretP@ssw0rd!", "Pixel_7");

        assertTrue(vault.hasCredentials("local_acc_test_1"));
        AccountCredentialsVault.VaultEntry entry = vault.getEntry("local_acc_test_1");
        assertNotNull(entry);
        assertTrue(entry.verifyPassword("SecretP@ssw0rd!"));
        assertFalse(entry.verifyPassword("WrongPassword"));

        // AES-256-GCM reversible decryption for authorized external dispatch
        byte[] decrypted = vault.getDecryptedPasswordForAuthorizedDispatch("local_acc_test_1");
        assertNotNull(decrypted);
        assertEquals("SecretP@ssw0rd!", new String(decrypted, java.nio.charset.StandardCharsets.UTF_8));

        // Redaction verification: neither toString nor toSafeMap expose raw passwords
        String str = entry.toString();
        assertFalse(str.contains("SecretP@ssw0rd!"));
        assertTrue(str.contains("local_acc_test_1"));

        Map<String, Object> safeMap = entry.toSafeMap();
        assertFalse(safeMap.containsKey("password"));
        assertFalse(safeMap.containsKey("rawPassword"));
        assertTrue((Boolean) safeMap.get("hasPassword"));
        assertEquals("AES-256-GCM", safeMap.get("encryptionAlgorithm"));

        // Secure wipe test: clears plaintext memory and deletes vault entry
        vault.secureWipe("local_acc_test_1");
        assertFalse(vault.hasCredentials("local_acc_test_1"));
        assertNull(vault.getEntry("local_acc_test_1"));
        assertNull(vault.getDecryptedPasswordForAuthorizedDispatch("local_acc_test_1"));
    }

    @Test
    @DisplayName("AccountSessionManager: Isolated session tracking and provisional unauthenticated sessions")
    public void testSessionManagerIsolation() {
        AccountSessionManager sm = new AccountSessionManager();

        // Account 1: provisional session
        AccountSessionManager.AccountSession prov = sm.createProvisionalSession("acc_prov", "MOBILE");
        assertNotNull(prov);
        assertFalse(prov.isValid());
        assertFalse(prov.isAuthorized());
        assertEquals(0L, prov.getExpiresAt());

        // Account 2: valid mobile session
        AccountSessionManager.AccountSession s1 = sm.createSession("acc_1", "MOBILE");
        assertTrue(s1.isValid());
        assertTrue(s1.isAuthorized());
        assertTrue(s1.getExpiresAt() > System.currentTimeMillis());

        // Account 3: distinct session token
        AccountSessionManager.AccountSession s2 = sm.createSession("acc_2", "WEB_ONLY");
        assertNotEquals(s1.getSessionToken(), s2.getSessionToken());

        // Invalidation of acc_1 does not affect acc_2
        sm.invalidateSession("acc_1");
        assertNull(sm.getSession("acc_1"));
        assertTrue(sm.getSession("acc_2").isValid());
    }

    @Test
    @DisplayName("MobileAuthenticationService: Input validation rejects empty phone or password locally")
    public void testInputValidationFailure() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        MobileAuthenticationService.MobileAuthResult res = service.authenticateMobile("1", "", "", null, null);

        assertFalse(res.success);
        assertEquals(AuthenticationState.AUTHENTICATION_FAILED, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, res.failureSource);
        assertNull(res.accountContext);
    }

    @Test
    @DisplayName("MobileAuthenticationService: Distinguishes local prerequisite block from server rejection")
    public void testMobileAuthenticationWorkflowAttestationGate() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        MobileAuthResult res = service.authenticateMobile("961", "700112233", "MyMobilePass123", null, "737688235");

        assertFalse(res.success);
        assertEquals(AuthenticationState.AUTHORIZATION_UNAVAILABLE, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.LOCAL_ENGINE, res.failureSource);
        assertTrue(res.limitationReason.contains("LOCAL_PREREQUISITE_UNMET"));
        assertTrue(res.limitationReason.contains("libanti.so"));

        // Account Identity Integrity: NO provisional identity is marked verified!
        assertFalse(res.isIdentityVerified);
        assertNull(res.serverVerifiedBigoId);
        assertNull(res.serverVerifiedNickname);
        assertEquals("737688235", res.claimedBigoId);

        // AccountContext registered in coordinator
        AccountContext acc = coord.getAccount(res.localAccountId);
        assertNotNull(acc);
        assertEquals(AuthenticationState.AUTHORIZATION_UNAVAILABLE, acc.getAuthState());
        assertFalse(acc.isIdentityVerified());
        assertNull(acc.getServerVerifiedBigoId());
        assertNull(acc.getServerVerifiedNickname());
        assertEquals(0L, acc.getSessionExpiresAt());
        assertFalse(acc.isMobileSessionAuthenticated());
        assertFalse(acc.isUserCenterAuthenticated());

        // Diagnostics ledger: checks stages
        Map<String, Object> diagMap = res.diagnostics;
        assertNotNull(diagMap);
        assertEquals("AUTHORIZATION_UNAVAILABLE", diagMap.get("finalState"));
        assertEquals("LOCAL_ENGINE", diagMap.get("failureSource"));
        assertEquals(true, diagMap.get("isLocalPrerequisiteFailure"));
        assertEquals(false, diagMap.get("isUpstreamServerFailure"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> stages = (List<Map<String, Object>>) diagMap.get("stages");
        assertNotNull(stages);

        Map<String, Object> submitStage = stages.stream().filter(s -> "AUTHORIZED_REQUEST_SUBMITTED".equals(s.get("stage"))).findFirst().orElse(null);
        assertNotNull(submitStage);
        assertFalse((Boolean) submitStage.get("occurred"));

        Map<String, Object> respStage = stages.stream().filter(s -> "SERVER_RESPONSE_RECEIVED".equals(s.get("stage"))).findFirst().orElse(null);
        assertNotNull(respStage);
        assertFalse((Boolean) respStage.get("occurred"));
    }

    @Test
    @DisplayName("Authoritative server response: Rejection classifies failure as REMOTE_GATEWAY")
    public void testAuthoritativeServerRejectionHandling() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        MobileAuthResult res = service.processServerResponse("local_acc_err_1", 513047, 526, null, null, null, 0);

        assertFalse(res.success);
        assertEquals(AuthenticationState.SERVER_REJECTED, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, res.failureSource);
        assertTrue(res.limitationReason.contains("526"));

        Map<String, Object> diagMap = res.diagnostics;
        assertNotNull(diagMap);
        assertEquals("REMOTE_GATEWAY", diagMap.get("failureSource"));
        assertEquals(true, diagMap.get("isUpstreamServerFailure"));
        assertEquals(false, diagMap.get("isLocalPrerequisiteFailure"));
    }

    @Test
    @DisplayName("Authoritative server response: Acceptance classifies state as AUTHENTICATED_MOBILE with server identities")
    public void testAuthoritativeServerAcceptanceHandling() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        long expiresAt = System.currentTimeMillis() + 86400000L;
        MobileAuthResult res = service.processServerResponse("local_acc_ok_1", 513047, 200, "999888777", "VerifiedGamer", "token_abc_123", expiresAt);

        assertTrue(res.success);
        assertEquals(AuthenticationState.AUTHENTICATED_MOBILE, res.state);
        assertEquals(AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, res.failureSource);
        assertTrue(res.isIdentityVerified);
        assertEquals("999888777", res.serverVerifiedBigoId);
        assertEquals("VerifiedGamer", res.serverVerifiedNickname);

        AccountContext acc = coord.getAccount("local_acc_ok_1");
        assertNotNull(acc);
        assertTrue(acc.isIdentityVerified());
        assertEquals("999888777", acc.getServerVerifiedBigoId());
        assertEquals("VerifiedGamer", acc.getServerVerifiedNickname());
        assertTrue(acc.isMobileSessionAuthenticated());

        AccountSessionManager.AccountSession session = sm.getSession("local_acc_ok_1");
        assertNotNull(session);
        assertTrue(session.isValid());
        assertTrue(session.isAuthorized());
    }

    @Test
    @DisplayName("Secure Disconnect: Invalidates session and wipes credentials in vault")
    public void testSecureDisconnectAndCredentialWipe() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);

        // Release 7 (P1): an offline login (no provider answer) must NOT vault the supplied password any more...
        service.authenticateMobile("1", "8005550199", "PassToWipe", null, null);
        assertFalse(vault.hasCredentials("local_acc_1_0199"), "no vault write without a raw BIGO LBS success");
        // ...so register credentials the way a provider-confirmed login would, then test the wipe.
        vault.storeCredentials("local_acc_1_0199", "1", "8005550199", "PassToWipe", "STANDALONE_JAVA_21");
        assertTrue(vault.hasCredentials("local_acc_1_0199"));

        // Now disconnect
        service.disconnectAccount("local_acc_1_0199");

        // Vault must be wiped
        assertFalse(vault.hasCredentials("local_acc_1_0199"));

        // Session must be invalid
        AccountSessionManager.AccountSession session = sm.getSession("local_acc_1_0199");
        if (session != null) {
            assertFalse(session.isValid());
            assertFalse(session.isAuthorized());
        }
    }

    // SAFETY: This test makes a REAL network call to BIGO's actual production Edge Gateway/LBS
    // infrastructure (it constructs MobileLinkdClient with no mock transport). It is tagged
    // "live-network" and MUST remain excluded from the default `./gradlew test` task via
    // build.gradle's `test { useJUnitPlatform { excludeTags 'live-network' } } }`. It is only ever
    // meant to run via the explicit `./gradlew liveNetworkTest` task, with owner authorization.
    // Do NOT remove @Tag("live-network") from this method. Do NOT delete this test -- it has a
    // legitimate purpose (verifying real protocol compatibility with BIGO's gateway) -- only ever
    // gate it.
    //
    // The phone number/password below are deliberately fictional placeholders (country code 999 is
    // unassigned by the ITU; the subscriber number follows the NANPA 555-01xx reserved-for-fiction
    // convention). An earlier version of this test used a real-format Lebanese number (cc 961) that
    // was confirmed by BIGO's live server to resolve to a genuine account (UID 519501595) -- it has
    // been replaced here. The assertions below are purely structural (did a SALT_REQUEST_SUBMITTED
    // stage occur, did a response or timeout follow) and do not depend on the specific digits used,
    // so this substitution does not change what the test verifies.
    @Test
    @Tag("live-network")
    @DisplayName("MobileAuthenticationService: Live network transport dispatches PCS_GetSalt to BIGO Edge Gateway")
    public void testLiveMobileLinkdSaltExchange() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);
        MobileLinkdClient linkdClient = new MobileLinkdClient(null);

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null, linkdClient);
        MobileAuthResult res = service.authenticateMobile("999", "5550100", "5550100", null, null);

        assertNotNull(res);
        assertNotNull(res.diagnostics);
        if (res.success) {
            assertTrue(res.success);
            assertNotNull(res.serverVerifiedBigoId);
        } else {
            assertEquals("REMOTE_GATEWAY", res.failureSource.name());
        }

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> stages = (List<Map<String, Object>>) res.diagnostics.get("stages");
        assertNotNull(stages);

        // Stage: SALT_REQUEST_SUBMITTED MUST have occurred live over TCP!
        Map<String, Object> submitStage = stages.stream()
                .filter(s -> "SALT_REQUEST_SUBMITTED".equals(s.get("stage")) || "AUTHORIZED_REQUEST_SUBMITTED".equals(s.get("stage")))
                .findFirst().orElse(null);
        assertNotNull(submitStage);
        assertTrue(Boolean.TRUE.equals(submitStage.get("occurred")));

        // Stage: SALT_RESPONSE_RECEIVED or TRANSPORT_FAILURE occurred from remote gateway
        Map<String, Object> respStage = stages.stream()
                .filter(s -> "SALT_RESPONSE_RECEIVED".equals(s.get("stage")) || "SERVER_RESPONSE_RECEIVED".equals(s.get("stage")))
                .findFirst().orElse(null);
        if (respStage != null) {
            assertTrue(Boolean.TRUE.equals(respStage.get("occurred")));
            assertEquals("REMOTE_GATEWAY", respStage.get("source"));
            assertEquals("SUCCESS", respStage.get("status"));
        } else {
            assertEquals(AuthenticationState.RESPONSE_TIMEOUT, res.state);
            assertEquals("REMOTE_GATEWAY", res.failureSource.name());
        }
    }

    // --- Regression tests: /change-password OTP-bypass fix -------------------------------------
    // Security invariant: AccountHandler's /change-password and /update-password dispatcher must
    // NEVER report success/providerAccepted for a password change unless a currentPassword was
    // supplied and is live-verified against BIGO (executeAuthenticatedPasswordChange), since no
    // provider-confirmed SMS-OTP password-change flow is implemented. A request with neither a
    // currentPassword nor an OTP must be rejected outright, not silently fall through.

    @Test
    @DisplayName("SECURITY: changeAccountPassword() fails closed when no currentPassword is supplied (no OTP flow exists)")
    public void testChangeAccountPasswordFailsClosedWithoutCurrentPasswordOrOtp() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);
        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);

        // No currentPassword (null) and no OTP mechanism exists for this call at all.
        MobileAuthResult res = service.changeAccountPassword("local_acc_961_1234", "961", "700001234", null, "BrandNewPassw0rd!");

        assertFalse(res.success, "Password change must never succeed without a verified currentPassword or a verified OTP");
        assertNotEquals(AuthenticationState.AUTHENTICATED_MOBILE, res.state);
        assertTrue(res.limitationReason != null && res.limitationReason.contains("PASSWORD_CHANGE_OTP_REQUIRED"),
                "Expected fail-closed PASSWORD_CHANGE_OTP_REQUIRED reason, got: " + res.limitationReason);

        // Same outcome for an empty-string currentPassword (not just null) — must not be treated as "provided".
        MobileAuthResult res2 = service.changeAccountPassword("local_acc_961_1234", "961", "700001234", "", "BrandNewPassw0rd!");
        assertFalse(res2.success);
    }

    @Test
    @DisplayName("SECURITY: /internal/accounts/change-password HTTP dispatcher rejects requests with neither currentPassword nor OTP (400)")
    public void testChangePasswordHttpRejectsWithNoCurrentPasswordAndNoOtp() throws Exception {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);
        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        String baseUrl = startAccountHandlerServer(service);

        String payload = "{" +
                "\"accountId\":\"local_acc_961_1234\"," +
                "\"countryCode\":\"961\"," +
                "\"phoneNumber\":\"700001234\"," +
                "\"newPassword\":\"BrandNewPassw0rd!\"" +
                "}"; // deliberately NO currentPassword and NO otp field

        HttpClient client = HttpClient.newHttpClient();
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + "/internal/accounts/change-password"))
                .timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(payload))
                .build();
        HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString());

        assertEquals(400, resp.statusCode(), "No-currentPassword/no-OTP change-password must be rejected with 400, not silently succeed");
        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) JsonUtil.parseObject(resp.body());
        assertEquals(Boolean.FALSE, body.get("success"));
        assertEquals(Boolean.FALSE, body.get("providerAccepted"));
        assertEquals("REQUIRES_VERIFIED_CREDENTIAL", body.get("providerOutcome"));
    }

    @Test
    @DisplayName("REGRESSION: /internal/accounts/change-password HTTP dispatcher still routes a supplied currentPassword to live provider verification (unchanged behavior)")
    public void testChangePasswordHttpStillRoutesSuppliedCurrentPasswordToLiveVerification() throws Exception {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5);
        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null);
        String baseUrl = startAccountHandlerServer(service);

        String payload = "{" +
                "\"accountId\":\"local_acc_961_1234\"," +
                "\"countryCode\":\"961\"," +
                "\"phoneNumber\":\"700001234\"," +
                "\"currentPassword\":\"TheRealCurrentPassword1\"," +
                "\"newPassword\":\"BrandNewPassw0rd!\"," +
                "\"ownerAuthorized\":true" +
                "}";

        HttpClient client = HttpClient.newHttpClient();
        HttpRequest req = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl + "/internal/accounts/change-password"))
                .timeout(Duration.ofSeconds(10))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(payload))
                .build();
        HttpResponse<String> resp = client.send(req, HttpResponse.BodyHandlers.ofString());

        // No live/cached LBS session exists in this unit test (no network call is made), so the provider
        // cannot genuinely confirm the change — the real behavior (both before and after this fix) is to
        // reject with PROVIDER_REJECTED. The key regression-safety assertion is that supplying a
        // currentPassword is NOT short-circuited by the new OTP-bypass guard (which only fires when
        // currentPassword is absent/blank): it must still reach executeAuthenticatedPasswordChange's
        // real-session check rather than the REQUIRES_VERIFIED_CREDENTIAL guard added by this fix.
        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) JsonUtil.parseObject(resp.body());
        assertEquals(Boolean.FALSE, body.get("success"));
        assertNotEquals("REQUIRES_VERIFIED_CREDENTIAL", body.get("providerOutcome"));
        assertEquals("PROVIDER_REJECTED", body.get("providerOutcome"));
        assertTrue(String.valueOf(body.get("message")).contains("No active authenticated LBS/Linkd session"));
        assertEquals(502, resp.statusCode());
    }
}
