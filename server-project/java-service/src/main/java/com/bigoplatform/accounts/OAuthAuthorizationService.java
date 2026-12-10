package com.bigoplatform.accounts;

import com.bigoplatform.util.JsonUtil;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.logging.Logger;

/**
 * V115 Complete OAuth 2.0 PKCE, Token Exchange & Identity Federation Service.
 *
 * Implements genuine authorization-code flow with PKCE, Google Account Chooser,
 * token exchange, cryptographic state validation, and BIGO application federation.
 */
public final class OAuthAuthorizationService {
    private static final Logger logger = Logger.getLogger(OAuthAuthorizationService.class.getName());

    private static final HttpClient httpClient = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private final MobileAuthenticationService mobileAuthService;
    private final AccountCoordinator accountCoordinator;

    public OAuthAuthorizationService(MobileAuthenticationService mobileAuthService, AccountCoordinator accountCoordinator) {
        this.mobileAuthService = mobileAuthService;
        this.accountCoordinator = accountCoordinator;
    }

    /**
     * Builds official OAuth 2.0 authorization URL with state, redirect_uri, and PKCE.
     */
    public Map<String, Object> initiateAuthorization(String providerId, String clientRedirectUri) {
        OAuthProviderConfig.ProviderSpec spec = OAuthProviderConfig.getSpec(providerId);
        if (spec == null) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "UNSUPPORTED");
            err.put("providerId", providerId);
            err.put("message", "Unsupported or unknown OAuth provider: " + providerId);
            return err;
        }

        String effectiveRedirect = (clientRedirectUri != null && !clientRedirectUri.isBlank())
                ? clientRedirectUri.trim()
                : "http://localhost:3001/api/auth/oauth/callback";

        if (!spec.isClientConfigured()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "CONFIG_REQUIRED");
            err.put("providerId", spec.providerId);
            err.put("displayName", spec.displayName);
            err.put("isClientConfigured", false);
            err.put("message", spec.displayName + " browser OAuth requires a registered client ID in " + spec.envClientIdKey + " with " + effectiveRedirect + " in authorized redirect URIs. For existing " + spec.displayName + "-linked BIGO accounts, scan the Official BIGO QR Code (Tab 4) or submit your authentic token below.");
            return err;
        }

        OAuthStateRegistry.PendingOAuthSession session = OAuthStateRegistry.createSession(spec.providerId, effectiveRedirect);

        StringBuilder url = new StringBuilder(spec.authEndpoint);
        url.append("?response_type=code");
        url.append("&client_id=").append(urlEncode(spec.getEffectiveClientId()));
        url.append("&redirect_uri=").append(urlEncode(effectiveRedirect));
        url.append("&scope=").append(urlEncode(spec.scopes));
        url.append("&state=").append(urlEncode(session.stateToken));

        if (spec.requiresPkce) {
            url.append("&code_challenge=").append(urlEncode(session.codeChallenge));
            url.append("&code_challenge_method=S256");
        }

        for (Map.Entry<String, String> entry : spec.extraAuthParams.entrySet()) {
            url.append("&").append(urlEncode(entry.getKey())).append("=").append(urlEncode(entry.getValue()));
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("success", true);
        res.put("status", "AUTHORIZING");
        res.put("providerId", spec.providerId);
        res.put("displayName", spec.displayName);
        res.put("authorizationUrl", url.toString());
        res.put("state", session.stateToken);
        res.put("requiresPkce", spec.requiresPkce);
        res.put("redirectUri", effectiveRedirect);
        res.put("isClientConfigured", spec.isClientConfigured());
        res.put("promptExperience", spec.providerId.equals("google") ? "Google Account Chooser (prompt=select_account)" : "Official Consent Screen");
        return res;
    }

    /**
     * Handles authorization callback: validates state, exchanges code for tokens,
     * validates identity, and attempts BIGO LBS application authorization.
     */
    public Map<String, Object> handleCallback(String providerId, Map<String, Object> params) {
        String state = String.valueOf(params.getOrDefault("state", "")).trim();
        String code = String.valueOf(params.getOrDefault("code", "")).trim();
        String error = String.valueOf(params.getOrDefault("error", "")).trim();
        String errorDesc = String.valueOf(params.getOrDefault("error_description", "")).trim();

        if (!error.isEmpty()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "FAILED");
            err.put("providerId", providerId);
            err.put("error", error);
            err.put("message", "User declined authorization or provider rejected request: " + (errorDesc.isEmpty() ? error : errorDesc));
            return err;
        }

        OAuthStateRegistry.PendingOAuthSession session = OAuthStateRegistry.consumeSession(state);
        if (session == null) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "FAILED");
            err.put("providerId", providerId);
            err.put("errorKey", "INVALID_OR_EXPIRED_STATE");
            err.put("message", "OAuth state token is invalid, expired, or already consumed. Please initiate login again.");
            return err;
        }

        OAuthProviderConfig.ProviderSpec spec = OAuthProviderConfig.getSpec(providerId);
        if (spec == null) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "UNSUPPORTED");
            err.put("providerId", providerId);
            err.put("message", "Provider configuration missing for: " + providerId);
            return err;
        }

        // 1. Exchange authorization code for tokens
        Map<String, Object> tokenResponse = exchangeCodeForToken(spec, code, session.codeVerifier, session.redirectUri);
        if (!Boolean.TRUE.equals(tokenResponse.get("success"))) {
            return tokenResponse;
        }

        String accessToken = (String) tokenResponse.get("access_token");
        String idToken = (String) tokenResponse.get("id_token");
        String tokenToVerify = (idToken != null && !idToken.isBlank()) ? idToken : accessToken;

        // 2. Extract and validate user profile from token or userinfo endpoint.
        // SEC-OIDC-001: claims are only trusted as "verified" when the id_token's JWS signature,
        // issuer, audience and expiry have been genuinely checked against the provider's real JWKS.
        ProfileExtractionResult extraction = extractUserProfile(spec, idToken, accessToken);
        Map<String, Object> userProfile = extraction.profile;

        String providerUserId = String.valueOf(userProfile.getOrDefault("id", userProfile.getOrDefault("sub", "")));
        String email = String.valueOf(userProfile.getOrDefault("email", ""));
        String name = String.valueOf(userProfile.getOrDefault("name", email.contains("@") ? email.substring(0, email.indexOf('@')) : providerId + "_user"));
        String avatar = String.valueOf(userProfile.getOrDefault("picture", userProfile.getOrDefault("avatar", "")));

        // 3. Attempt BIGO application authorization via MobileAuthenticationService
        Map<String, Object> appAuthResult = new LinkedHashMap<>();
        boolean bigoAuthorized = false;
        String bigoUid = null;
        String localAccountId = null;
        Integer upstreamResCode = null;

        if (mobileAuthService != null && tokenToVerify != null && !tokenToVerify.isBlank()) {
            MobileAuthenticationService.MobileAuthResult lbsRes = mobileAuthService.authenticateThirdPartySocial(
                    providerId, tokenToVerify, name, session.redirectUri, null
            );

            if (lbsRes.success) {
                bigoAuthorized = true;
                bigoUid = lbsRes.serverVerifiedBigoId;
                localAccountId = lbsRes.localAccountId;
                if (accountCoordinator != null && lbsRes.accountContext != null) {
                    accountCoordinator.registerAccount(lbsRes.accountContext);
                }
                appAuthResult.put("status", "AVAILABLE");
                appAuthResult.put("message", "BIGO LBS accepted " + spec.displayName + " authorization. UID: " + bigoUid);
            } else {
                upstreamResCode = lbsRes.accountContext != null ? lbsRes.accountContext.getLatestAttemptResCode() : 401;
                appAuthResult.put("status", "APPLICATION_AUTH_PENDING");
                appAuthResult.put("upstreamResCode", upstreamResCode);
                appAuthResult.put("message", lbsRes.message != null ? lbsRes.message : "BIGO LBS rejected third-party token.");
            }
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("success", true);
        result.put("status", bigoAuthorized ? "AVAILABLE" : "PROVIDER_AUTHENTICATED");
        result.put("providerId", providerId);
        result.put("displayName", spec.displayName);
        Map<String, Object> providerIdentity = new LinkedHashMap<>();
        providerIdentity.put("providerId", providerId);
        providerIdentity.put("providerUserId", providerUserId);
        providerIdentity.put("email", email);
        providerIdentity.put("name", name);
        providerIdentity.put("avatar", avatar);
        // SEC-OIDC-001: "verified" now reflects genuine cryptographic/live-server proof only —
        // either a signature-verified id_token (idTokenCryptographicallyVerified) or a live call to
        // the provider's own userinfo endpoint using the access token it issued (userInfoApiConfirmed).
        // It is never set to true merely because an id_token's payload could be base64-decoded.
        providerIdentity.put("verified", extraction.idTokenCryptographicallyVerified || extraction.userInfoApiConfirmed);
        providerIdentity.put("idTokenCryptographicallyVerified", extraction.idTokenCryptographicallyVerified);
        providerIdentity.put("userInfoApiConfirmed", extraction.userInfoApiConfirmed);
        if (extraction.idTokenVerificationFailureReason != null) {
            providerIdentity.put("idTokenVerificationFailureReason", extraction.idTokenVerificationFailureReason);
        }
        result.put("providerIdentity", providerIdentity);
        result.put("applicationAuth", appAuthResult);
        result.put("bigoAuthorized", bigoAuthorized);
        result.put("verifiedBigoUid", bigoUid);
        result.put("localAccountId", localAccountId);
        result.put("grantedCapabilities", bigoAuthorized
                ? Map.of("profile", "AVAILABLE", "wallet", "AVAILABLE", "room_entry", "AVAILABLE", "chat", "AVAILABLE", "lottery", "AVAILABLE")
                : Map.of("provider_identity", "AVAILABLE", "application_session", "PENDING_APP_FEDERATION")
        );
        result.put("sessionVerified", bigoAuthorized);
        result.put("timestamp", java.time.Instant.now().toString());

        return result;
    }

    private Map<String, Object> exchangeCodeForToken(OAuthProviderConfig.ProviderSpec spec, String code, String verifier, String redirectUri) {
        try {
            StringBuilder body = new StringBuilder();
            body.append("grant_type=authorization_code");
            body.append("&code=").append(urlEncode(code));
            body.append("&redirect_uri=").append(urlEncode(redirectUri));
            body.append("&client_id=").append(urlEncode(spec.getEffectiveClientId()));

            String secret = spec.getEffectiveClientSecret();
            if (!secret.isBlank()) {
                body.append("&client_secret=").append(urlEncode(secret));
            }
            if (spec.requiresPkce && verifier != null) {
                body.append("&code_verifier=").append(urlEncode(verifier));
            }

            HttpRequest.Builder reqBuilder = HttpRequest.newBuilder()
                    .uri(URI.create(spec.tokenEndpoint))
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .header("Accept", "application/json")
                    .timeout(Duration.ofSeconds(10))
                    .POST(HttpRequest.BodyPublishers.ofString(body.toString()));

            HttpResponse<String> resp = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                Map<String, Object> data = JsonUtil.parseObject(resp.body());
                if (data == null) data = new LinkedHashMap<>();
                data.put("success", true);
                return data;
            } else {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("success", false);
                err.put("status", "FAILED");
                err.put("statusCode", resp.statusCode());
                err.put("providerId", spec.providerId);
                err.put("message", "Token exchange endpoint rejected request (HTTP " + resp.statusCode() + "): " + resp.body());
                return err;
            }
        } catch (Exception e) {
            logger.warning("[OAuthAuthorizationService] Token exchange failed for " + spec.providerId + ": " + e.getMessage());
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("success", false);
            err.put("status", "FAILED");
            err.put("providerId", spec.providerId);
            err.put("message", "Network error communicating with token endpoint: " + e.getMessage());
            return err;
        }
    }

    /** Result of extracting a provider identity profile, carrying honest verification provenance. */
    static final class ProfileExtractionResult {
        final Map<String, Object> profile;
        final boolean idTokenCryptographicallyVerified;
        final boolean userInfoApiConfirmed;
        final String idTokenVerificationFailureReason;

        ProfileExtractionResult(Map<String, Object> profile, boolean idTokenCryptographicallyVerified,
                                 boolean userInfoApiConfirmed, String idTokenVerificationFailureReason) {
            this.profile = profile;
            this.idTokenCryptographicallyVerified = idTokenCryptographicallyVerified;
            this.userInfoApiConfirmed = userInfoApiConfirmed;
            this.idTokenVerificationFailureReason = idTokenVerificationFailureReason;
        }
    }

    /**
     * SEC-OIDC-001 (fixed): previously this method base64-decoded the id_token payload and trusted
     * its claims outright, with no signature/issuer/audience/expiry check — a forged or tampered
     * id_token's claims would be accepted as genuine. It now performs real, fail-closed OIDC
     * verification via {@link OidcIdTokenVerifier} against the provider's real JWKS before trusting
     * ANY claim out of the id_token. If verification is unavailable (provider has no registered
     * OIDC issuer/JWKS — i.e. CONFIGURATION_REQUIRED) or fails for any reason, the id_token's claims
     * are discarded entirely; the method falls back only to a genuine live call to the provider's own
     * userinfo endpoint using the access token it issued, which is an independent, real verification
     * channel (not a local decode).
     */
    private ProfileExtractionResult extractUserProfile(OAuthProviderConfig.ProviderSpec spec, String idToken, String accessToken) {
        Map<String, Object> profile = new LinkedHashMap<>();
        boolean idTokenVerified = false;
        String idTokenFailureReason = null;

        if (idToken != null && idToken.split("\\.").length == 3) {
            if (!spec.isOidcVerifiable()) {
                idTokenFailureReason = "CONFIGURATION_REQUIRED: no registered OIDC issuer/JWKS for provider '" + spec.providerId + "' — id_token claims discarded, not trusted.";
                logger.warning("[OAuthAuthorizationService] " + idTokenFailureReason);
            } else {
                OidcIdTokenVerifier.VerificationResult vr = OidcIdTokenVerifier.verifyRemote(
                        idToken, spec.oidcIssuer, spec.oidcJwksUri, spec.getEffectiveClientId());
                if (vr.valid) {
                    idTokenVerified = true;
                    try {
                        profile.putAll(vr.claims.toJSONObject());
                    } catch (Exception e) {
                        // Should not happen once verification succeeded, but never let a serialization
                        // issue silently fall back to the raw unverified payload.
                        logger.warning("[OAuthAuthorizationService] Failed to materialize verified claims: " + e.getMessage());
                    }
                } else {
                    idTokenFailureReason = vr.failureReason;
                    logger.warning("[OAuthAuthorizationService] id_token verification FAILED for provider " + spec.providerId + ": " + vr.failureReason + " — claims discarded (fail-closed).");
                }
            }
        }

        // Independent live-server confirmation channel: query the provider's own userinfo endpoint
        // using the access token it issued. This is a genuine real-time authentication proof (the
        // provider's server itself authenticates the bearer token), not a local, unverified decode.
        boolean userInfoConfirmed = false;
        if (!spec.userInfoEndpoint.isBlank() && accessToken != null && !accessToken.isBlank()) {
            try {
                HttpRequest req = HttpRequest.newBuilder()
                        .uri(URI.create(spec.userInfoEndpoint))
                        .header("Authorization", "Bearer " + accessToken)
                        .header("Accept", "application/json")
                        .timeout(Duration.ofSeconds(6))
                        .GET()
                        .build();

                HttpResponse<String> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                if (resp.statusCode() == 200) {
                    Map<String, Object> info = JsonUtil.parseObject(resp.body());
                    if (info != null) {
                        profile.putAll(info);
                        userInfoConfirmed = true;
                    }
                }
            } catch (Exception e) {
                logger.warning("[OAuthAuthorizationService] Userinfo query failed for " + spec.providerId + ": " + e.getMessage());
            }
        }

        return new ProfileExtractionResult(profile, idTokenVerified, userInfoConfirmed, idTokenFailureReason);
    }

    private static String urlEncode(String s) {
        if (s == null) return "";
        return URLEncoder.encode(s, StandardCharsets.UTF_8);
    }
}
