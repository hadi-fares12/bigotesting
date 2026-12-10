package com.bigoplatform;

import com.bigoplatform.accounts.*;
import org.junit.jupiter.api.Test;

import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V102 Complete Verification Suite for All 15 Authentication Adapters.
 * Validates interface compliance, APK class mappings, wire auth types,
 * canonical error categories, and zero-fake account isolation.
 */
public class V102SocialAuthenticationTest {

    private AuthenticationCoordinator createCoordinator() {
        AccountCoordinator ac = new AccountCoordinator(100);
        return new AuthenticationCoordinator(ac, null);
    }

    @Test
    public void test01_All15AdaptersRegisteredAndDistinct() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> status = authCoordinator.getStatus(null);
        assertNotNull(status);
        assertEquals("SUCCESS", status.get("status"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> adapters = (List<Map<String, Object>>) status.get("adapters");
        assertNotNull(adapters);

        Set<String> providerIds = new HashSet<>();
        for (Map<String, Object> a : adapters) {
            String pid = String.valueOf(a.get("providerId"));
            providerIds.add(pid);
        }

        List<String> required = List.of(
                "phone_password", "phone_sms", "qr_login",
                "google", "facebook", "apple", "twitter", "vk",
                "line", "kakaotalk", "snapchat", "telegram", "yandex", "huawei",
                "bigo_oauth"
        );

        for (String req : required) {
            assertTrue(providerIds.contains(req), "Expected provider to be registered: " + req);
        }
    }

    @Test
    public void test02_PhonePasswordRequiresCredentials() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("phone_password", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
    }

    @Test
    public void test03_PhoneSmsPinRequest() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("phone_sms", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
    }

    @Test
    public void test04_OfficialQrLoginInitiation() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("qr_login", Collections.emptyMap());
        assertTrue((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_LOGIN_STARTED.name(), res.get("state"));
        assertNotNull(res.get("qrSessionId"));
        assertEquals("https://www.bigo.tv/", res.get("officialWebLoginUrl"));
    }

    @Test
    public void test05_GoogleAdapterMapsToSscAndType145() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("google", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
        assertTrue(String.valueOf(res.get("officialApkClass")).contains("ssc"));
        assertTrue(String.valueOf(res.get("wireAuthType")).contains("145"));
        assertNull(res.get("verifiedBigoUid"));
    }

    @Test
    public void test06_FacebookAdapterMapsToTy9AndType144() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("facebook", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
        assertTrue(String.valueOf(res.get("officialApkClass")).contains("ty9"));
        assertTrue(String.valueOf(res.get("wireAuthType")).contains("144"));
        assertNull(res.get("verifiedBigoUid"));
    }

    @Test
    public void test07_AppleAdapterMapsToAppleType160() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("apple", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
        assertTrue(String.valueOf(res.get("officialApkClass")).contains("APPLE"));
        assertTrue(String.valueOf(res.get("wireAuthType")).contains("160"));
        assertNull(res.get("verifiedBigoUid"));
    }

    @Test
    public void test08_VkAdapterMapsToPa1AndVkid() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("vk", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
        assertTrue(String.valueOf(res.get("officialApkClass")).contains("pa1"));
        assertTrue(String.valueOf(res.get("wireAuthType")).contains("148"));
    }

    @Test
    public void test09_TwitterAdapterMapsToPa1TwitterAuthToken() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("twitter", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertTrue(String.valueOf(res.get("officialApkClass")).contains("pa1"));
        assertTrue(String.valueOf(res.get("wireAuthType")).contains("tw_"));
    }

    @Test
    public void test10_RegionalAdaptersLineAndKakao() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> resLine = authCoordinator.initiate("line", Collections.emptyMap());
        assertFalse((Boolean) resLine.get("success"));
        assertEquals("regional", resLine.get("category"));

        Map<String, Object> resKakao = authCoordinator.initiate("kakaotalk", Collections.emptyMap());
        assertFalse((Boolean) resKakao.get("success"));
        assertEquals("regional", resKakao.get("category"));
    }

    @Test
    public void test11_BigoOpenPlatformOAuthUnconfigured() {
        AuthenticationCoordinator authCoordinator = createCoordinator();
        Map<String, Object> res = authCoordinator.initiate("bigo_oauth", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_NOT_CONFIGURED.name(), res.get("state"));
        assertEquals("PROVIDER_NOT_CONFIGURED", res.get("errorKey"));
        assertNotNull(res.get("stateToken"));
    }

    @Test
    public void test12_CanonicalErrorCatalogGuidance() {
        AuthErrorCatalog.ErrorGuidance g441 = AuthErrorCatalog.resolveByKey("PROVIDER_AUTH_REQUIRED");
        assertNotNull(g441);
        assertEquals(441, g441.code);
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED, g441.canonicalState);

        AuthErrorCatalog.ErrorGuidance g440 = AuthErrorCatalog.resolveByKey("PROVIDER_NOT_CONFIGURED");
        assertNotNull(g440);
        assertEquals(440, g440.code);
        assertEquals(AuthenticationState.PROVIDER_NOT_CONFIGURED, g440.canonicalState);

        AuthErrorCatalog.ErrorGuidance g445 = AuthErrorCatalog.resolveByKey("BIGO_AUTH_REJECTED");
        assertNotNull(g445);
        assertEquals(445, g445.code);
        assertEquals(AuthenticationState.BIGO_AUTH_REJECTED, g445.canonicalState);
    }

    @Test
    public void test13_AccountIsolationAndNoCrossContamination() {
        AccountCoordinator ac = new AccountCoordinator(100);
        AccountContext accA = new AccountContext(
                "acc_phone_1", "+961 70000001", "519501595", "519501595",
                "Alpha User", "http://avatar1", true, true,
                System.currentTimeMillis() + 3600_000L, 50, 100,
                "CONNECTED", true, true, true, true, true, true,
                AuthenticationState.BIGO_SESSION_AUTHENTICATED, "Authenticated",
                System.currentTimeMillis(), 200, 1L
        );

        AccountContext accB = new AccountContext(
                "acc_phone_2", "+961 70000002", "699051722", "699051722",
                "Beta User", "http://avatar2", true, true,
                System.currentTimeMillis() + 3600_000L, 0, 500,
                "CONNECTED", true, true, true, true, true, true,
                AuthenticationState.BIGO_SESSION_AUTHENTICATED, "Authenticated",
                System.currentTimeMillis(), 200, 1L
        );

        ac.registerAccount(accA);
        ac.registerAccount(accB);

        assertEquals(2, ac.getAllAccounts().size());
        assertEquals("519501595", ac.getAccount("acc_phone_1").getServerVerifiedBigoId());
        assertEquals("699051722", ac.getAccount("acc_phone_2").getServerVerifiedBigoId());
        assertEquals(Integer.valueOf(50), ac.getAccount("acc_phone_1").getDiamonds());
        assertEquals(Integer.valueOf(0), ac.getAccount("acc_phone_2").getDiamonds());
        assertEquals(Integer.valueOf(100), ac.getAccount("acc_phone_1").getBeans());
        assertEquals(Integer.valueOf(500), ac.getAccount("acc_phone_2").getBeans());
    }

    @Test
    public void test14_AccountSessionManagerUpstreamValidationStates() {
        AccountSessionManager asm = new AccountSessionManager();

        // 1. Provisional session: NOT upstream verified
        AccountSessionManager.AccountSession prov = asm.createProvisionalSession("acc_unauth", "GOOGLE");
        assertFalse(prov.isValid());
        assertFalse(prov.isUpstreamVerified());
        assertEquals("LOCAL_SESSION_PRESENT", prov.getSessionType());
        assertEquals("AUTH_REQUIRED", prov.getUpstreamVerificationStatus());

        // 2. Upstream verified session
        AccountSessionManager.AccountSession auth = asm.createSession("acc_auth", "token_123", 3600_000L, "MOBILE", true);
        auth.setUpstreamVerified("519501595", "BOTH_AUTHENTICATED", List.of("LINKD_BINARY", "USERCENTER_WEB"), 3600_000L);
        assertTrue(auth.isValid());
        assertTrue(auth.isUpstreamVerified());
        assertEquals("519501595", auth.getBigoUid());
        assertEquals("BOTH_AUTHENTICATED", auth.getSessionType());
        assertTrue(auth.getCapabilities().contains("LINKD_BINARY"));
        assertTrue(auth.getCapabilities().contains("USERCENTER_WEB"));

        // 3. Revocation
        auth.markRevoked("Logged out on mobile");
        assertFalse(auth.isValid());
        assertFalse(auth.isUpstreamVerified());
        assertEquals("REVOKED", auth.getUpstreamVerificationStatus());
    }

    @Test
    public void test15_QrLoginRejectsLocalUuidAsBigoAuth() {
        AuthenticationCoordinator coordinator = createCoordinator();
        Map<String, Object> initiated = coordinator.initiate("qr_login", Collections.emptyMap());
        assertTrue((Boolean) initiated.get("success"));
        String qrSessionId = (String) initiated.get("qrSessionId");
        assertNotNull(qrSessionId);

        // Submitting raw local UUID to handleAuthorizationResult must return false with PROVIDER_AUTH_REQUIRED
        Map<String, Object> res = coordinator.handleCallback("qr_login", Map.of("qrSessionId", qrSessionId));
        assertFalse((Boolean) res.get("success"), "Local QR session ID cannot claim successful BIGO auth");
        assertEquals(AuthenticationState.PROVIDER_AUTH_REQUIRED.name(), res.get("state"));
        assertEquals("PROVIDER_AUTH_REQUIRED", res.get("errorKey"));
    }

    @Test
    public void test16_UnconfiguredAdapterDoesNotClaimProviderAuthorization() {
        AuthenticationCoordinator coordinator = createCoordinator();
        Map<String, Object> res = coordinator.initiate("bigo_oauth", Collections.emptyMap());
        assertFalse((Boolean) res.get("success"));
        assertEquals(AuthenticationState.PROVIDER_NOT_CONFIGURED.name(), res.get("state"));
        assertEquals("PROVIDER_NOT_CONFIGURED", res.get("errorKey"));

        // Registration in adapter catalog does NOT imply authorization
        Map<String, Object> status = coordinator.getStatus(null);
        assertNotNull(status.get("openPlatformConfig"));
    }
}
