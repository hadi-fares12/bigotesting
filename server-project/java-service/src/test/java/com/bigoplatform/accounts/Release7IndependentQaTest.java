package com.bigoplatform.accounts;

import com.bigoplatform.api.AccountHandler;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpContext;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpPrincipal;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.*;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 7 independent QA (offline, TEST_ONLY, no sockets): negative tests written by the QA integrator.
 *
 * <ul>
 *   <li>QA-R7-1: only a PARSED PCS_LoginLbsRes counts as a raw provider answer. A PCS_GetSaltRes 200 followed by a
 *       login timeout was reported as rawLbsResCode=200 (false provider confirmation in the Node evidence store).</li>
 *   <li>QA-R7-2: the vault is written only after a raw LBS 200 (a resCode 0 "success" never vaults).</li>
 *   <li>QA-R7-3: the owner-recovery routes never return the unmasked phone (nested account map, failure texts).</li>
 *   <li>spoofing: the owner routes need ownerInitiated=true AND the internal secret; the bot's /sms-login path can
 *       never clear the latch even when it sends interactive/ownerInitiated flags.</li>
 * </ul>
 * Fixtures only (unassigned country code 997).
 */
public class Release7IndependentQaTest {

    static final String CC = "997";
    static final String PHONE = "55517002";
    static final String ACC = "local_acc_997_7002";

    private Path tmp;
    private boolean dataDirExisted;
    private int transportsBefore;

    @BeforeEach
    void setUp() throws Exception {
        tmp = Files.createTempDirectory("r7-qa-test-");
        dataDirExisted = new File("data").exists();
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        transportsBefore = LbsCooldownCircuitBreakerTest.TRANSPORTS_CREATED.get();
        CredentialRejectionLatch.resetTestSharedForTests();
        AccountPolicyGuard.resetCacheForTests();
    }

    @AfterEach
    void tearDown() throws Exception {
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        CredentialRejectionLatch.resetTestSharedForTests();
        AccountPolicyGuard.resetCacheForTests();
        File data = new File("data");
        File backups = new File(data, "session_backups");
        for (File dir : new File[] { data, backups }) {
            File[] mine = dir.listFiles((d, n) -> n.startsWith("lbs_session_local_acc_997_"));
            if (mine != null) for (File f : mine) Files.deleteIfExists(f.toPath());
        }
        if (!dataDirExisted) {
            String[] b = backups.list();
            if (b != null && b.length == 0) backups.delete();
            String[] d = data.list();
            if (d != null && d.length == 0) data.delete();
        }
        try (var s = Files.walk(tmp)) {
            s.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        }
        assertEquals(transportsBefore, LbsCooldownCircuitBreakerTest.TRANSPORTS_CREATED.get(),
                "No LinkdTransport (socket) may ever be created by these tests");
    }

    private static void pace() {
        try { LbsCooldownCircuitBreakerTest.resetStaticPacer(); } catch (Exception e) { throw new RuntimeException(e); }
    }

    private MobileAuthenticationService service(MobileLinkdClient client, AccountCoordinator coord, CredentialRejectionLatch latch) {
        MobileAuthenticationService svc = new MobileAuthenticationService(new AccountCredentialsVault(null, tmp.toFile()), null, null, coord, null, client);
        svc.setLbsLoginCircuitBreaker(new LbsLoginCircuitBreaker(null));
        svc.setCredentialRejectionLatch(latch != null ? latch : new CredentialRejectionLatch(null));
        if (coord != null) coord.setMobileAuthService(svc);
        return svc;
    }

    /** Password-login stub returning one fixed raw network result. */
    static class FixedLoginStub extends Release7CredentialTruthTest.Release7Stub {
        final MobileLinkdClient.MobileAuthNetworkResult fixed;
        FixedLoginStub(MobileLinkdClient.MobileAuthNetworkResult fixed) { super(); this.fixed = fixed; }
        @Override
        public MobileAuthNetworkResult executeMobileLogin(String cleanCc, String cleanPhone, String password, String deviceId,
                                                          AuthenticationDiagnostics.AccountAuthReport report) {
            lbsLoginCalls.incrementAndGet();
            return fixed;
        }
    }

    private static MobileLinkdClient.MobileAuthNetworkResult raw(int responseUri, int resCode, AuthenticationState state, boolean success) {
        MobileLinkdClient.MobileAuthNetworkResult r = new MobileLinkdClient.MobileAuthNetworkResult();
        r.requestSubmitted = true;
        r.responseReceived = responseUri != 0;
        r.responseUri = responseUri;
        r.resCode = resCode;
        r.state = state;
        r.failureSource = "REMOTE_GATEWAY";
        r.isSuccess = success;
        if (success) {
            r.verifiedUid = 424244;
            r.userId = CC + PHONE;
        } else {
            r.failureReason = "stub " + state + " for phone " + CC + PHONE;
        }
        return r;
    }

    // ------------------------------------------------------------------------------------------ QA-R7-1 / QA-R7-2

    @Test
    @DisplayName("QA-R7-1: only a parsed PCS_LoginLbsRes (or a salt rejection) is a raw provider code; transport failures are not")
    void rawProviderCodeOnlyFromParsedAnswers() {
        int lbs = MobileLinkdClient.URI_PCS_LOGIN_LBS_RES;
        int salt = MobileLinkdClient.URI_PCS_GET_SALT_RES;
        assertEquals(Integer.valueOf(401), MobileAuthenticationService.rawProviderLbsCode(raw(lbs, 401, AuthenticationState.SERVER_REJECTED, false)));
        assertEquals(Integer.valueOf(200), MobileAuthenticationService.rawProviderLbsCode(raw(lbs, 200, AuthenticationState.LBS_AUTHENTICATED, true)));
        assertEquals(Integer.valueOf(466), MobileAuthenticationService.rawProviderLbsCode(raw(lbs, 466, AuthenticationState.SERVER_REJECTED, false)));
        assertEquals(Integer.valueOf(404), MobileAuthenticationService.rawProviderLbsCode(raw(salt, 404, AuthenticationState.SERVER_REJECTED, false)),
                "a salt-stage provider rejection is a provider answer");
        assertNull(MobileAuthenticationService.rawProviderLbsCode(raw(salt, 200, AuthenticationState.RESPONSE_TIMEOUT, false)),
                "salt 200 followed by a login timeout is NOT an LBS 200");
        assertNull(MobileAuthenticationService.rawProviderLbsCode(raw(0, -1, AuthenticationState.REMOTE_CONNECTION_CLOSED, false)));
        assertNull(MobileAuthenticationService.rawProviderLbsCode(raw(0, -1, AuthenticationState.CONNECTION_FAILED, false)));
        assertNull(MobileAuthenticationService.rawProviderLbsCode(raw(lbs, 0, AuthenticationState.INVALID_RESPONSE, false)));
        MobileLinkdClient.MobileAuthNetworkResult suppressed = raw(lbs, 466, AuthenticationState.SERVER_REJECTED, false);
        suppressed.lbsLoginSuppressed = true;
        assertNull(MobileAuthenticationService.rawProviderLbsCode(suppressed));
        assertTrue(MobileAuthenticationService.isCachedFallbackEligible(raw(0, -1, AuthenticationState.RESPONSE_TIMEOUT, false)),
                "a transport failure (no provider answer) may use the cached-session fallback, as designed");
        assertFalse(MobileAuthenticationService.isCachedFallbackEligible(raw(lbs, 401, AuthenticationState.SERVER_REJECTED, false)));
        assertFalse(MobileAuthenticationService.isCachedFallbackEligible(raw(salt, 404, AuthenticationState.SERVER_REJECTED, false)));
    }

    @Test
    @DisplayName("QA-R7-1: salt 200 + LBS login timeout is never reported as rawLbsResCode 200, never vaults, keeps the latch")
    void saltOkThenLoginTimeoutIsNotA200() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        FixedLoginStub stub = new FixedLoginStub(raw(MobileLinkdClient.URI_PCS_GET_SALT_RES, 200, AuthenticationState.RESPONSE_TIMEOUT, false));
        MobileAuthenticationService svc = service(stub, null, latch);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");

        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "candidate-fixture", null, null, true);
        assertFalse(r.success);
        assertNull(r.rawLbsResCode, "no LBS answer: rawLbsResCode must be null, never the salt code");
        assertNull(r.toMap().get("rawLbsResCode"));
        assertNull(r.toMap().get("lbsResponseUri"));
        assertFalse(r.credentialVaultWritten);
        assertFalse(r.credentialLatchCleared);
        assertTrue(latch.isLatched(ACC));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));
    }

    @Test
    @DisplayName("QA-R7-2: a resCode 0 'success' never writes the vault and never clears the latch (owner: raw LBS 200 only)")
    void resCodeZeroNeverVaults() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        FixedLoginStub stub = new FixedLoginStub(raw(MobileLinkdClient.URI_PCS_LOGIN_LBS_RES, 0, AuthenticationState.LBS_AUTHENTICATED, true));
        MobileAuthenticationService svc = service(stub, null, latch);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");

        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "candidate-fixture", null, null, true);
        assertEquals(Integer.valueOf(0), r.rawLbsResCode);
        assertFalse(r.credentialVaultWritten, "vault only after a raw 200");
        assertTrue(latch.isLatched(ACC), "latch only cleared by a raw 200");
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));
    }

    // ------------------------------------------------------------------------------------------ QA-R7-3 secret leakage

    @Test
    @DisplayName("QA-R7-3: owner SMS login / password verify return only whitelisted fields, never the unmasked phone")
    void ownerResultsNeverLeakPhone() {
        AccountCoordinator coord = new AccountCoordinator(5, null);
        Release7CredentialTruthTest.Release7Stub stub = new Release7CredentialTruthTest.Release7Stub(401) {
            @Override
            public MobileAuthNetworkResult verifySmsPinCodeAndLogin(String cleanCc, String cleanPhone, String pinCode, byte businessType,
                                                                    int securityUid, String payPassword, String deviceId,
                                                                    AuthenticationDiagnostics.AccountAuthReport report) {
                MobileAuthNetworkResult r = super.verifySmsPinCodeAndLogin(cleanCc, cleanPhone, pinCode, businessType, securityUid,
                        payPassword, deviceId, report);
                // provider failure texts in MobileLinkdClient can carry the full phone (e.g. the empty-salt message)
                r.failureReason = "Rejected (code 453) for phone +" + cleanCc + cleanPhone;
                return r;
            }

            @Override
            public SmsPinRequestResult requestSmsPinCode(String cleanCc, String cleanPhone, byte businessType, int securityUid, String deviceId) {
                SmsPinRequestResult r = super.requestSmsPinCode(cleanCc, cleanPhone, businessType, securityUid, deviceId);
                r.message = "PGetPINCodeRes 409 for +" + cleanCc + " " + cleanPhone;
                return r;
            }
        };
        stub.smsResCode = 453;
        stub.pinResCode = 409;
        MobileAuthenticationService svc = service(stub, coord, null);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");

        Map<String, Object> otpReq = svc.ownerRecoveryRequestOtp(ACC, 7, 0);
        assertFalse(String.valueOf(otpReq).contains(PHONE), "unmasked phone in the request-otp message");
        assertEquals(409, ((Number) otpReq.get("resCode")).intValue());
        pace();
        Map<String, Object> sms = svc.ownerRecoverySmsLogin(ACC, "246810", 7, 0);
        pace();
        Map<String, Object> pwd = svc.ownerVerifyPassword(ACC, "typo-fixture");
        for (Map<String, Object> out : List.of(sms, pwd)) {
            String text = String.valueOf(out);
            assertFalse(text.contains(PHONE), "unmasked phone in owner result: keys=" + out.keySet());
            assertFalse(text.contains("246810") || text.contains("typo-fixture") || text.contains("known-good-fixture"));
            assertFalse(out.containsKey("account"), "nested account map (userSuppliedPhone) must not be returned");
            assertFalse(out.containsKey("diagnostics"));
            assertFalse(out.containsKey("userSuppliedPhone"));
            assertTrue(String.valueOf(out.get("maskedPhone")).contains("****"));
            assertTrue(out.containsKey("rawLbsResCode"));
        }
        assertEquals(453, ((Number) sms.get("rawLbsResCode")).intValue());
        assertEquals(401, ((Number) pwd.get("rawLbsResCode")).intValue());
    }

    // ------------------------------------------------------------------------------------------ spoofing / authorization

    @Test
    @DisplayName("spoofing: owner routes refuse without the internal secret, without ownerInitiated=true, or with a non-string id")
    void ownerRoutesRequireSecretAndOwnerFlag() throws Exception {
        AccountCoordinator coord = new AccountCoordinator(5, null);
        Release7CredentialTruthTest.Release7Stub stub = new Release7CredentialTruthTest.Release7Stub(200);
        stub.linkdAuthenticates = true;
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        MobileAuthenticationService svc = service(stub, coord, latch);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");
        AccountHandler h = new AccountHandler(new AuthInterceptor(new AppConfig()), coord, svc);

        for (String path : new String[] { "/internal/accounts/owner-recovery-request-otp", "/internal/accounts/owner-recovery-sms-login",
                "/internal/accounts/owner-password-verify" }) {
            String base = "{\"accountId\":\"" + ACC + "\",\"pinCode\":\"123456\",\"password\":\"pw-fixture-1\"";
            MockExchange noSecret = new MockExchange("POST", path, base + ",\"ownerInitiated\":true}");
            h.handle(noSecret);
            assertEquals(401, noSecret.code, "no internal secret: " + path);
            for (String flag : new String[] { "", ",\"ownerInitiated\":false", ",\"ownerInitiated\":\"yes\"", ",\"ownerInitiated\":1",
                    ",\"interactive\":true" }) {
                MockExchange ex = call(h, path, base + flag + "}");
                assertEquals(400, ex.code, path + " with flag '" + flag + "'");
                assertTrue(ex.body().contains("OWNER_INITIATED_SINGLE_ACCOUNT_REQUIRED"));
            }
            MockExchange list = call(h, path, "{\"accountId\":[\"" + ACC + "\",\"local_acc_997_7003\"],\"ownerInitiated\":true}");
            assertEquals(400, list.code, "an id list is never accepted");
        }
        assertEquals(0, stub.pinRequests.get());
        assertEquals(0, stub.smsLoginCalls.get());
        assertEquals(0, stub.lbsLoginCalls.get());
        assertTrue(latch.isLatched(ACC));
    }

    @Test
    @DisplayName("spoofing: the bot's /sms-login path never clears the latch, even with interactive/ownerInitiated in the body")
    void botSmsLoginCannotClearLatch() throws Exception {
        AccountCoordinator coord = new AccountCoordinator(5, null);
        Release7CredentialTruthTest.Release7Stub stub = new Release7CredentialTruthTest.Release7Stub();
        stub.linkdAuthenticates = true;
        stub.smsResCode = 200;
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        MobileAuthenticationService svc = service(stub, coord, latch);
        AccountHandler h = new AccountHandler(new AuthInterceptor(new AppConfig()), coord, svc);

        MockExchange ex = call(h, "/internal/accounts/sms-login", "{\"countryCode\":\"" + CC + "\",\"phoneNumber\":\"" + PHONE
                + "\",\"pinCode\":\"123456\",\"businessType\":7,\"interactive\":true,\"ownerInitiated\":true}");
        assertEquals(1, stub.smsLoginCalls.get());
        assertTrue(latch.isLatched(ACC), "only the owner route (Node admin session + CSRF + typed confirmation) may clear it");
        Map<String, Object> body = JsonUtil.parseObject(ex.body());
        assertNotEquals(Boolean.TRUE, body.get("credentialLatchCleared"));
        assertFalse(svc.getCredentialsVault().hasCredentials(ACC), "an SMS login never writes a password");
    }

    // ------------------------------------------------------------------------------------------ mock HTTP exchange

    private static MockExchange call(AccountHandler h, String path, String body) throws IOException {
        MockExchange ex = new MockExchange("POST", path, body);
        ex.getRequestHeaders().set("X-Internal-Secret", new AppConfig().getInternalSecret());
        h.handle(ex);
        return ex;
    }

    private static class MockExchange extends HttpExchange {
        private final String method;
        private final URI uri;
        private final ByteArrayInputStream requestBody;
        private final ByteArrayOutputStream responseBody = new ByteArrayOutputStream();
        private final Headers requestHeaders = new Headers();
        private final Headers responseHeaders = new Headers();
        int code = -1;

        MockExchange(String method, String uriString, String body) {
            this.method = method;
            this.uri = URI.create(uriString);
            this.requestBody = new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
            this.requestHeaders.set("Content-Type", "application/json");
        }

        String body() { return responseBody.toString(StandardCharsets.UTF_8); }

        @Override public Headers getRequestHeaders() { return requestHeaders; }
        @Override public Headers getResponseHeaders() { return responseHeaders; }
        @Override public URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public InputStream getRequestBody() { return requestBody; }
        @Override public OutputStream getResponseBody() { return responseBody; }
        @Override public void sendResponseHeaders(int rCode, long responseLength) { this.code = rCode; }
        @Override public InetSocketAddress getRemoteAddress() { return new InetSocketAddress("127.0.0.1", 12345); }
        @Override public int getResponseCode() { return code; }
        @Override public InetSocketAddress getLocalAddress() { return new InetSocketAddress("127.0.0.1", 8082); }
        @Override public String getProtocol() { return "HTTP/1.1"; }
        @Override public Object getAttribute(String name) { return null; }
        @Override public void setAttribute(String name, Object value) {}
        @Override public void setStreams(InputStream i, OutputStream o) {}
        @Override public HttpPrincipal getPrincipal() { return null; }
    }
}
