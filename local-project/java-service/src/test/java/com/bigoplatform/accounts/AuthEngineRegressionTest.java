package com.bigoplatform.accounts;

import java.util.*;

/**
 * Automated unit & regression test suite for BIGO LIVE Java 21 Authentication Engine.
 * Verifies:
 * 1. Canonical AuthenticationState invariants (Google profile alone is NEVER authorized as BIGO_AUTHENTICATED).
 * 2. AuthProviderRegistry country-specific provider matrices (LB, AE, US, GB, JP, RU, KR).
 * 3. AuthErrorCatalog mappings (423 -> ACCOUNT_LOCKED, 420/421/422/526 -> VERIFICATION_REQUIRED, 527 -> BLOCKED_BY_EXTERNAL_AUTHORIZATION).
 * 4. GoogleAuthCoordinator strict no-fake-UID / no-session-sharing / honest state transitions.
 * 5. Multi-account isolation in AccountCoordinator.
 */
public class AuthEngineRegressionTest {
    private static int passed = 0;
    private static int failed = 0;

    private static void assertTrue(String name, boolean condition) {
        if (condition) {
            passed++;
            System.out.println("  [PASS] " + name);
        } else {
            failed++;
            System.err.println("  [FAIL] " + name);
        }
    }

    private static void assertEquals(String name, Object expected, Object actual) {
        boolean eq = Objects.equals(expected, actual);
        if (eq) {
            passed++;
            System.out.println("  [PASS] " + name);
        } else {
            failed++;
            System.err.println("  [FAIL] " + name + " | expected=" + expected + ", actual=" + actual);
        }
    }

    public static void main(String[] args) {
        System.out.println("=== BIGO LIVE Java 21 Authentication Engine Regression Suite ===");

        // 1. AuthenticationState invariants
        assertTrue("NOT_AUTHENTICATED is not authorized", !AuthenticationState.NOT_AUTHENTICATED.isAuthorized());
        assertTrue("AUTHENTICATING is not authorized", !AuthenticationState.AUTHENTICATING.isAuthorized());
        assertTrue("GOOGLE_IDENTITY_VERIFIED is NOT BIGO authorized", !AuthenticationState.GOOGLE_IDENTITY_VERIFIED.isAuthorized());
        assertTrue("GOOGLE_AUTHENTICATED is NOT BIGO authorized", !AuthenticationState.GOOGLE_AUTHENTICATED.isAuthorized());
        assertTrue("PROVIDER_AUTHENTICATED is NOT BIGO authorized", !AuthenticationState.PROVIDER_AUTHENTICATED.isAuthorized());
        assertTrue("BIGO_AUTHORIZATION_PENDING is NOT BIGO authorized", !AuthenticationState.BIGO_AUTHORIZATION_PENDING.isAuthorized());
        assertTrue("UNSUPPORTED_PROVIDER is terminal failure and not authorized", AuthenticationState.UNSUPPORTED_PROVIDER.isTerminalFailure() && !AuthenticationState.UNSUPPORTED_PROVIDER.isAuthorized());
        assertTrue("UNSUPPORTED is terminal failure and not authorized", AuthenticationState.UNSUPPORTED.isTerminalFailure() && !AuthenticationState.UNSUPPORTED.isAuthorized());
        assertTrue("FAILED is terminal failure and not authorized", AuthenticationState.FAILED.isTerminalFailure() && !AuthenticationState.FAILED.isAuthorized());
        assertTrue("ACCOUNT_LOCKED is terminal failure and not authorized", AuthenticationState.ACCOUNT_LOCKED.isTerminalFailure() && !AuthenticationState.ACCOUNT_LOCKED.isAuthorized());
        assertTrue("BIGO_AUTHENTICATED is authorized and Linkd authorized", AuthenticationState.BIGO_AUTHENTICATED.isAuthorized() && AuthenticationState.BIGO_AUTHENTICATED.isLinkdAuthenticated());
        assertTrue("AUTHENTICATED_MOBILE remains authorized (regression check)", AuthenticationState.AUTHENTICATED_MOBILE.isAuthorized());

        // 2. AuthProviderRegistry worldwide country coverage (V96)
        assertTrue("Worldwide country registry covers >= 190 ISO-3166 countries (actual=" + AuthProviderRegistry.getCountryCount() + ")", AuthProviderRegistry.getCountryCount() >= 190);
        assertTrue("Provider registry covers >= 18 providers (actual=" + AuthProviderRegistry.getProviderCount() + ")", AuthProviderRegistry.getProviderCount() >= 18);
        for (String iso : new String[]{"LB","AE","SA","EG","US","GB","RU","JP","KR","ID","TH","BR","FR","DE"}) {
            Map<String, Object> cRes = AuthProviderRegistry.getProvidersForCountry(iso, "desktop");
            @SuppressWarnings("unchecked")
            Map<String, Object> sc = (Map<String, Object>) cRes.get("selectedCountry");
            assertEquals("Priority country " + iso + " resolves accurately", iso, sc.get("iso2"));
        }
        Map<String, Object> lbIphone = AuthProviderRegistry.getProvidersForCountry("LB", "iphone");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> lbIphoneProviders = (List<Map<String, Object>>) lbIphone.get("providers");
        boolean flashCallOnIphone = lbIphoneProviders.stream().anyMatch(p -> "flash_call".equals(p.get("id")) && Boolean.TRUE.equals(p.get("availableOnDevice")));
        assertTrue("Flash Call (Android-only) is marked unavailable on iPhone preview", !flashCallOnIphone);
        boolean wechatExecutable = lbIphoneProviders.stream().anyMatch(p -> "wechat".equals(p.get("id")) && Boolean.TRUE.equals(p.get("javaExecutable")));
        assertTrue("WeChat (unobserved in global APK) is never marked executable", !wechatExecutable);

        // 2. AuthProviderRegistry country-specific coverage
        Map<String, Object> lb = AuthProviderRegistry.getProvidersForCountry("LB");
        @SuppressWarnings("unchecked")
        Map<String, Object> lbCountry = (Map<String, Object>) lb.get("selectedCountry");
        assertEquals("LB resolves dial code 961", "961", lbCountry.get("dialCode"));
        Map<String, Object> byDial = AuthProviderRegistry.getProvidersForCountry("+971");
        @SuppressWarnings("unchecked")
        Map<String, Object> aeCountry = (Map<String, Object>) byDial.get("selectedCountry");
        assertEquals("+971 resolves UAE (AE)", "AE", aeCountry.get("iso2"));

        Map<String, Object> jp = AuthProviderRegistry.getProvidersForCountry("JP");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> jpProviders = (List<Map<String, Object>>) jp.get("providers");
        boolean jpHasLine = jpProviders.stream().anyMatch(p -> "line".equals(p.get("id")) && Boolean.TRUE.equals(p.get("availableInCountry")));
        assertTrue("JP offers LINE in official regional list", jpHasLine);

        Map<String, Object> ru = AuthProviderRegistry.getProvidersForCountry("RU");
        @SuppressWarnings("unchecked")
        List<Map<String, Object>> ruProviders = (List<Map<String, Object>>) ru.get("providers");
        boolean ruHasVk = ruProviders.stream().anyMatch(p -> "vk".equals(p.get("id")) && Boolean.TRUE.equals(p.get("availableInCountry")));
        assertTrue("RU offers VKontakte in official regional list", ruHasVk);

        boolean googleMarkedDesktopExecutable = jpProviders.stream().anyMatch(p -> "google".equals(p.get("id")) && Boolean.TRUE.equals(p.get("javaExecutable")));
        assertTrue("Google is honestly marked non-executable on desktop (requires Play Services)", !googleMarkedDesktopExecutable);

        // 3. AuthErrorCatalog mappings
        AuthErrorCatalog.ErrorGuidance err423 = AuthErrorCatalog.resolve(423);
        assertEquals("Error 423 maps to ACCOUNT_LOCKED", AuthenticationState.ACCOUNT_LOCKED, err423.canonicalState);
        assertTrue("Error 423 guidance mentions multiple causes / official app unlock", err423.description.contains("423") && err423.recoveryGuidance.contains("official BIGO LIVE app"));

        AuthErrorCatalog.ErrorGuidance err421 = AuthErrorCatalog.resolve(421);
        assertEquals("Error 421 maps to VERIFICATION_REQUIRED", AuthenticationState.VERIFICATION_REQUIRED, err421.canonicalState);

        AuthErrorCatalog.ErrorGuidance err401 = AuthErrorCatalog.resolve(401);
        assertEquals("Error 401 maps to AUTHENTICATION_FAILED", AuthenticationState.AUTHENTICATION_FAILED, err401.canonicalState);

        AuthErrorCatalog.ErrorGuidance err527 = AuthErrorCatalog.resolve(527);
        assertEquals("Error 527 maps to BLOCKED_BY_EXTERNAL_AUTHORIZATION", AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION, err527.canonicalState);

        // 4. GoogleAuthCoordinator strict invariants
        GoogleAuthCoordinator.GoogleAuthOutcome emptyRes = GoogleAuthCoordinator.evaluateGoogleSignIn("", "admin@example.invalid", "Test");
        assertTrue("Empty Google token fails honestly", !emptyRes.success && !emptyRes.bigoAuthorized);
        assertEquals("Empty Google token returns UNSUPPORTED_PROVIDER", AuthenticationState.UNSUPPORTED_PROVIDER, emptyRes.state);
        assertTrue("Empty Google token never manufactures a BIGO UID", emptyRes.verifiedBigoUid == null);

        GoogleAuthCoordinator.GoogleAuthOutcome malformedRes = GoogleAuthCoordinator.evaluateGoogleSignIn("not-a-jwt", "admin@example.invalid", "Test");
        assertEquals("Malformed token returns AUTHENTICATION_FAILED", AuthenticationState.AUTHENTICATION_FAILED, malformedRes.state);
        assertTrue("Malformed token never manufactures a BIGO UID", malformedRes.verifiedBigoUid == null);

        String samplePayload = Base64.getUrlEncoder().withoutPadding().encodeToString(
                "{\"email\":\"admin@example.invalid\",\"name\":\"Demo User\",\"aud\":\"custom-web-client.apps.googleusercontent.com\"}".getBytes()
        );
        String fakeJwt = "eyJhbGciOiJSUzI1NiJ9." + samplePayload + ".sig";
        GoogleAuthCoordinator.GoogleAuthOutcome webJwtRes = GoogleAuthCoordinator.evaluateGoogleSignIn(fakeJwt, null, null);
        assertTrue("Web OAuth JWT does NOT fake BIGO authorization", !webJwtRes.success && !webJwtRes.bigoAuthorized);
        assertTrue("Web OAuth JWT recognizes Google identity", webJwtRes.googleIdentityVerified && "admin@example.invalid".equals(webJwtRes.verifiedEmail));
        assertEquals("Web OAuth JWT transitions to BIGO_AUTHORIZATION_PENDING", AuthenticationState.BIGO_AUTHORIZATION_PENDING, webJwtRes.state);
        assertTrue("Web OAuth JWT never manufactures a BIGO UID", webJwtRes.verifiedBigoUid == null);

        // 5. Account isolation check
        AccountContext acc1 = new AccountContext("acc_1", "519501595", "Alpha", null, true, true, System.currentTimeMillis() + 3600_000L, 0, 3);
        AccountContext acc2 = new AccountContext("acc_2", "699051722", "Beta", null, false, false, 0L, null, null);
        assertTrue("Account 1 and Account 2 maintain independent authorization state", acc1.isAuthorized() && !acc2.isAuthorized());
        assertTrue("Account 1 and Account 2 have distinct UIDs", !"519501595".equals(acc2.getClaimedBigoId()));

        // 6. V98 Unified AuthenticationCoordinator & BIGO Open Platform OAuth tests
        assertTrue("BIGO_IDENTITY_VERIFIED is NOT mobile Linkd authorized", !AuthenticationState.BIGO_IDENTITY_VERIFIED.isLinkdAuthenticated());
        assertTrue("LIMITED_API_ACCESS is NOT mobile Linkd authorized", !AuthenticationState.LIMITED_API_ACCESS.isLinkdAuthenticated());
        assertTrue("BIGO_SESSION_AUTHENTICATED IS mobile Linkd authorized", AuthenticationState.BIGO_SESSION_AUTHENTICATED.isLinkdAuthenticated());
        AuthenticationCoordinator authCoord = new AuthenticationCoordinator(null, null);
        Map<String, Object> openInit = authCoord.initiate("bigo_oauth", Map.of("country", "LB"));
        assertEquals("Unconfigured BIGO Open Platform returns AUTHORIZATION_REQUIRED", "AUTHORIZATION_REQUIRED", openInit.get("state"));
        assertEquals("Unconfigured BIGO Open Platform linkdAuthorized is false", false, openInit.get("linkdAuthorized"));
        Map<String, Object> badCb = authCoord.handleCallback("bigo_oauth", Map.of("code", "abc", "state", "invalid_csrf"));
        assertEquals("Invalid CSRF state rejected as FAILED", "FAILED", badCb.get("state"));
        Map<String, Object> igInit = authCoord.initiate("instagram", Map.of("country", "LB"));
        assertEquals("Instagram classified DEPRECATED_NO_ACTIVE_LOGIN", "DEPRECATED_NO_ACTIVE_LOGIN", igInit.get("authCapability"));
        Map<String, Object> bindRes = authCoord.handleAccountBinding(Map.of("accountId", "acc_1", "targetProvider", "phone_password"));
        assertEquals("Account binding returns AUTHORIZATION_REQUIRED guidance", "AUTHORIZATION_REQUIRED", bindRes.get("state"));

        // 7. V99 Profile, Follow Count, Profile Update & Payment History Protocol Wire Tests
        com.bigoplatform.protocol.PCS_AppGetUserInfoReq uReq = new com.bigoplatform.protocol.PCS_AppGetUserInfoReq(3001, 519501595);
        byte[] uPkt = uReq.toFramedPacket();
        assertTrue("PCS_AppGetUserInfoReq (URI 595485) frames comprehensive UserInfoStruct columns (> 250 bytes)", uPkt.length > 250);

        com.bigoplatform.protocol.PCS_GetFollowCountReq fReq = new com.bigoplatform.protocol.PCS_GetFollowCountReq(3002, 519501595);
        byte[] fPkt = fReq.toFramedPacket();
        assertEquals("PCS_GetFollowCountReq (URI 847901) frames 10-byte header + 21-byte body = 31 bytes", 31, fPkt.length);

        Map<String, String> updCols = new LinkedHashMap<>();
        updCols.put("nick_name", "Infinity");
        updCols.put("loc", "Beirut");
        updCols.put("ht_code", "LB");
        com.bigoplatform.protocol.PCS_AppUpdateUserInfo updReq = new com.bigoplatform.protocol.PCS_AppUpdateUserInfo(3003, 519501595, updCols);
        byte[] updPkt = updReq.toFramedPacket();
        assertTrue("PCS_AppUpdateUserInfo (URI 518173) frames mutable profile columns", updPkt.length > 40);

        com.bigoplatform.protocol.YYBufferWriter updResWriter = new com.bigoplatform.protocol.YYBufferWriter();
        updResWriter.writeInt(60);
        updResWriter.writeInt(519501595);
        updResWriter.writeInt(3003);
        updResWriter.writeInt(200);
        updResWriter.writeByte((byte) 0);
        com.bigoplatform.protocol.PCS_AppUpdateUserInfo.UpdateUserInfoRes parsedUpdRes =
                com.bigoplatform.protocol.PCS_AppUpdateUserInfo.unmarshallRes(new com.bigoplatform.protocol.YYBufferReader(updResWriter.toByteArray()));
        assertTrue("PCS_AppUpdateUserInfoRes (URI 518429) unmarshalls resCode=200 as success", parsedUpdRes.isSuccess() && parsedUpdRes.uid == 519501595);

        com.bigoplatform.protocol.PCS_QryPayHistoryReq payReq = new com.bigoplatform.protocol.PCS_QryPayHistoryReq(3004, "srv_tok", 1, 1);
        byte[] payPkt = payReq.toFramedPacket();
        assertTrue("PCS_QryPayHistoryReq (URI 181231) frames payment history query packet", payPkt.length > 20);

        System.out.println("=== SUMMARY: passed=" + passed + ", failed=" + failed + " ===");
        if (failed > 0) {
            System.exit(1);
        }
    }
}
