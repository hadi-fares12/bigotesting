package com.bigoplatform.accounts;

import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.logging.Logger;

/**
 * Dedicated coordinator for Google / Gmail authentication requests.
 *
 * Strictly enforces architectural truth and security boundaries:
 * 1. Never manufactures a BIGO UID from a Google email address or sub claim.
 * 2. Never marks a Google-verified profile as BIGO_AUTHENTICATED without genuine BIGO server authorization.
 * 3. Never reuses another account's BIGO session or counterfeits Android APK signing/OAuth authority.
 * 4. Clearly distinguishes GOOGLE_IDENTITY_VERIFIED / BIGO_AUTHORIZATION_PENDING / UNSUPPORTED_PROVIDER
 *    from genuine BIGO_AUTHENTICATED sessions.
 */
public final class GoogleAuthCoordinator {
    private static final Logger logger = Logger.getLogger(GoogleAuthCoordinator.class.getName());

    public static final class GoogleAuthOutcome {
        public final boolean success;
        public final AuthenticationState state;
        public final boolean googleIdentityVerified;
        public final boolean bigoAuthorized;
        public final String verifiedEmail;
        public final String verifiedName;
        public final String verifiedBigoUid;
        public final String message;
        public final String limitationReason;
        public final List<String> linkingSteps;
        public final Integer upstreamResCode;
        public final String localAccountId;
        public final Map<String, Object> account;

        public GoogleAuthOutcome(
                boolean success,
                AuthenticationState state,
                boolean googleIdentityVerified,
                boolean bigoAuthorized,
                String verifiedEmail,
                String verifiedName,
                String verifiedBigoUid,
                String message,
                String limitationReason,
                List<String> linkingSteps,
                Integer upstreamResCode) {
            this(success, state, googleIdentityVerified, bigoAuthorized, verifiedEmail, verifiedName, verifiedBigoUid, message, limitationReason, linkingSteps, upstreamResCode, null, null);
        }

        public GoogleAuthOutcome(
                boolean success,
                AuthenticationState state,
                boolean googleIdentityVerified,
                boolean bigoAuthorized,
                String verifiedEmail,
                String verifiedName,
                String verifiedBigoUid,
                String message,
                String limitationReason,
                List<String> linkingSteps,
                Integer upstreamResCode,
                String localAccountId,
                Map<String, Object> account) {
            this.success = success;
            this.state = state;
            this.googleIdentityVerified = googleIdentityVerified;
            this.bigoAuthorized = bigoAuthorized;
            this.verifiedEmail = verifiedEmail;
            this.verifiedName = verifiedName;
            this.verifiedBigoUid = verifiedBigoUid;
            this.message = message;
            this.limitationReason = limitationReason;
            this.linkingSteps = linkingSteps;
            this.upstreamResCode = upstreamResCode;
            this.localAccountId = localAccountId;
            this.account = account;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("success", success);
            m.put("state", state.name());
            m.put("stateDisplayName", state.getDisplayName());
            m.put("stateDescription", state.getDescription());
            m.put("googleIdentityVerified", googleIdentityVerified);
            m.put("bigoAuthorized", bigoAuthorized);
            m.put("verifiedEmail", verifiedEmail);
            m.put("verifiedName", verifiedName);
            m.put("verifiedBigoUid", verifiedBigoUid);
            m.put("message", message);
            m.put("limitationReason", limitationReason);
            m.put("linkingSteps", linkingSteps);
            m.put("upstreamResCode", upstreamResCode);
            m.put("requiresOfficialAppLinking", !bigoAuthorized);
            if (localAccountId != null) m.put("localAccountId", localAccountId);
            if (account != null) m.put("account", account);
            return m;
        }
    }

    private static final List<String> OFFICIAL_LINKING_STEPS = List.of(
            "Open the official BIGO LIVE app on your phone while signed into your Google/Gmail BIGO account.",
            "Go to Profile (Me) -> Settings -> Account Management -> Connect / Link Phone Number.",
            "Link your phone number and set a BIGO account password.",
            "Return to this dashboard and sign in via Phone Number & Password for an independent, genuine Java 21 Linkd session."
    );

    private GoogleAuthCoordinator() {}

    /**
     * Evaluates a Google sign-in attempt honestly without faking BIGO authorization or bypassing Play Services.
     * Note: Does NOT register a fake or unverified account into AccountCoordinator.
     */
    public static GoogleAuthOutcome evaluateGoogleSignIn(
            String googleIdToken,
            String expectedEmail,
            String expectedName) {
        return evaluateGoogleSignIn(googleIdToken, expectedEmail, expectedName, null, null);
    }

    public static GoogleAuthOutcome evaluateGoogleSignIn(
            String googleIdToken,
            String expectedEmail,
            String expectedName,
            MobileAuthenticationService mobileAuthService) {
        return evaluateGoogleSignIn(googleIdToken, expectedEmail, expectedName, mobileAuthService, null);
    }

    /**
     * Evaluates a Google sign-in attempt honestly and registers the authenticated account into AccountCoordinator.
     * When MobileAuthenticationService is provided and a token is supplied, executes genuine PCS_LoginLbs (URI 512257)
     * with authType=1, userType=145 (Google) against live BIGO LBS gateways.
     */
    public static GoogleAuthOutcome evaluateGoogleSignIn(
            String googleIdToken,
            String expectedEmail,
            String expectedName,
            MobileAuthenticationService mobileAuthService,
            AccountCoordinator accountCoordinator) {
        return evaluateGoogleSignIn(googleIdToken, expectedEmail, expectedName, null, mobileAuthService, accountCoordinator);
    }

    /**
     * Queries BIGO's official OUserCenter/getUserInfoStudio endpoint for public studio data (UID, Bean count, nickname, avatar).
     * Endpoint: GET https://ta.bigo.tv/official_website/OUserCenter/getUserInfoStudio?bigoId={bigoId}
     */
    public static Map<String, Object> fetchOfficialStudioProfile(String bigoId) {
        if (bigoId == null || bigoId.isBlank()) return null;
        String cleanId = bigoId.trim().replace("@", "");
        try {
            java.net.URL url = java.net.URI.create("https://ta.bigo.tv/official_website/OUserCenter/getUserInfoStudio?bigoId=" + java.net.URLEncoder.encode(cleanId, StandardCharsets.UTF_8)).toURL();
            java.net.HttpURLConnection conn = (java.net.HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36");
            conn.setRequestProperty("Accept", "application/json, text/plain, */*");
            conn.setRequestProperty("Referer", "https://www.bigo.tv/");
            conn.setRequestProperty("Origin", "https://www.bigo.tv");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);

            if (conn.getResponseCode() == 200) {
                try (java.io.InputStream is = conn.getInputStream()) {
                    String json = new String(is.readAllBytes(), StandardCharsets.UTF_8);
                    Map<String, Object> resp = com.bigoplatform.util.JsonUtil.parseObject(json);
                    if (resp != null && Integer.valueOf(0).equals(resp.get("code")) && resp.get("data") instanceof Map<?, ?> dataMap) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> d = (Map<String, Object>) dataMap;
                        return d;
                    }
                }
            }
        } catch (Exception ex) {
            logger.warning("[GoogleAuthCoordinator] Failed to query studio profile for " + cleanId + ": " + ex.getMessage());
        }
        return null;
    }

    /**
     * Evaluates a Google sign-in attempt honestly and registers the authenticated account into AccountCoordinator.
     * When MobileAuthenticationService is provided and a token is supplied, executes genuine PCS_LoginLbs (URI 512257)
     * with authType=1, userType=145 (Google) against live BIGO LBS gateways.
     */
    public static GoogleAuthOutcome evaluateGoogleSignIn(
            String googleIdToken,
            String expectedEmail,
            String expectedName,
            String bigoId,
            MobileAuthenticationService mobileAuthService,
            AccountCoordinator accountCoordinator) {

        logger.info("[GoogleAuthCoordinator] Evaluating Google sign-in request (strict NO-FAKE-UID, genuine BIGO live server verification).");

        String tokenToUse = (googleIdToken != null && !googleIdToken.isBlank()) ? googleIdToken.trim() : (expectedEmail != null ? expectedEmail.trim() : (expectedName != null ? expectedName.trim() : ""));

        // Case 1: No OAuth token or account identifier supplied
        if (tokenToUse.isBlank() && (bigoId == null || bigoId.isBlank())) {
            return new GoogleAuthOutcome(
                    false,
                    AuthenticationState.UNSUPPORTED_PROVIDER,
                    false,
                    false,
                    expectedEmail,
                    expectedName,
                    null,
                    "Please select your Google / Gmail account or enter your account address to sign in directly via BIGO LBS.",
                    "Select your Google account from the account picker or enter your email.",
                    OFFICIAL_LINKING_STEPS,
                    null
            );
        }

        // Case 2: Inspect JWT claims if provided, or derive email/name from account handle.
        //
        // SEC-OIDC-001 (fixed): this previously base64-decoded the JWT payload and trusted its
        // "email"/"name"/"aud" claims outright with no signature check — a forged/tampered token
        // could make decodedEmail/decodedName (later surfaced as "verifiedEmail"/"verifiedName")
        // claim to be any identity. It now cryptographically verifies the token against Google's
        // real, published JWKS (issuer https://accounts.google.com) before trusting ANY claim from
        // it. Only claims from a signature-, issuer- and expiry-verified token are used.
        //
        // Audience (aud) pinning is intentionally NOT enforced here: this native flow's genuine
        // expected audience is BIGO's own Android/Google-Play-Services OAuth client id, which is not
        // present anywhere in this backend's source/config (it lives only in BIGO's signed APK /
        // Google Cloud console, outside this codebase) — per policy this class must never invent or
        // guess that value. The authoritative audience check for this path remains where it already
        // was: BIGO's own LBS server (PCS_LoginLbs), which rejects tokens issued to the wrong client
        // (see SERVER_REJECTED branch below). CONFIGURATION_REQUIRED: if the owner registers the
        // genuine native client id (e.g. via a GOOGLE_ANDROID_CLIENT_ID env var), local aud pinning
        // can be added here as a defense-in-depth layer in addition to the BIGO-side check.
        String decodedEmail = expectedEmail;
        String decodedName = expectedName;
        String decodedAud = null;
        boolean idTokenCryptographicallyVerified = false;
        String idTokenVerificationFailureReason = null;
        String[] parts = tokenToUse.split("\\.");
        if (parts.length == 3) {
            OAuthProviderConfig.ProviderSpec googleSpec = OAuthProviderConfig.getSpec("google");
            if (googleSpec == null || !googleSpec.isOidcVerifiable()) {
                idTokenVerificationFailureReason = "CONFIGURATION_REQUIRED: no registered Google OIDC issuer/JWKS — token claims discarded, not trusted.";
                logger.warning("[GoogleAuthCoordinator] " + idTokenVerificationFailureReason);
            } else {
                OidcIdTokenVerifier.VerificationResult vr = OidcIdTokenVerifier.verifyRemote(
                        tokenToUse, googleSpec.oidcIssuer, googleSpec.oidcJwksUri, null /* see note above */);
                if (vr.valid) {
                    idTokenCryptographicallyVerified = true;
                    Object emailClaim = vr.claims.getClaim("email");
                    Object nameClaim = vr.claims.getClaim("name");
                    List<String> aud = vr.claims.getAudience();
                    if (emailClaim != null) decodedEmail = String.valueOf(emailClaim);
                    if (nameClaim != null) decodedName = String.valueOf(nameClaim);
                    if (aud != null && !aud.isEmpty()) decodedAud = aud.get(0);
                } else {
                    idTokenVerificationFailureReason = vr.failureReason;
                    logger.warning("[GoogleAuthCoordinator] id_token verification FAILED: " + vr.failureReason + " — claims discarded (fail-closed); not treating this identity as Google-verified.");
                }
            }
        }

        if ((decodedEmail == null || decodedEmail.isBlank()) && tokenToUse.contains("@")) {
            decodedEmail = tokenToUse;
        }
        if (decodedName == null || decodedName.isBlank()) {
            decodedName = (decodedEmail != null && decodedEmail.contains("@")) ? decodedEmail.substring(0, decodedEmail.indexOf('@')) : (decodedEmail != null ? decodedEmail : "Google_User");
        }

        // Strict V106 Native Java Authentication Rule:
        // Never inherit or borrow an existing BIGO account's Linkd session based on matching email addresses.
        // Only a genuine Google OAuth ID Token accepted by BIGO LBS (PCS_LoginLbs URI 512257, authType=1, userType=145)
        // can create or authenticate a Google BIGO session.
        boolean isRealOAuthToken = tokenToUse.startsWith("ya29.")
                || tokenToUse.startsWith("gg_")
                || (tokenToUse.split("\\.").length == 3 && !tokenToUse.contains("@"));
        if (mobileAuthService != null && isRealOAuthToken) {
            String nameToUse = decodedName != null && !decodedName.isBlank() ? decodedName : (decodedEmail != null ? decodedEmail : "Google_User");
            MobileAuthenticationService.MobileAuthResult lbsRes = mobileAuthService.authenticateThirdPartySocial(
                    "google", tokenToUse, nameToUse, null, null
            );

            Integer resCode = lbsRes.accountContext != null ? lbsRes.accountContext.getLatestAttemptResCode() : null;

            if (lbsRes.success) {
                if (accountCoordinator != null && lbsRes.accountContext != null) {
                    accountCoordinator.registerAccount(lbsRes.accountContext);
                }
                return new GoogleAuthOutcome(
                        true,
                        AuthenticationState.AUTHENTICATED_MOBILE,
                        // googleIdentityVerified: true here is justified by bigoAuthorized=true — BIGO's own
                        // LBS server independently, authoritatively validated this Google identity server-side
                        // (in addition to, or even if, our own local signature check above did not run/pass).
                        true,
                        true,
                        decodedEmail,
                        lbsRes.serverVerifiedNickname != null ? lbsRes.serverVerifiedNickname : nameToUse,
                        lbsRes.serverVerifiedBigoId,
                        "Google OAuth session authenticated successfully via genuine BIGO LBS & Linkd (UID: " + lbsRes.serverVerifiedBigoId + ").",
                        null,
                        Collections.emptyList(),
                        resCode,
                        lbsRes.localAccountId,
                        lbsRes.accountContext != null ? lbsRes.accountContext.toMap() : null
                );
            } else {
                String errMsg = lbsRes.message != null ? lbsRes.message : "BIGO LBS rejected Google OAuth token.";
                // SEC-OIDC-001: BIGO rejected this token, so "googleIdentityVerified" must now reflect
                // ONLY our own local cryptographic verification (idTokenCryptographicallyVerified) — it is
                // no longer hardcoded to true, which would have falsely claimed a rejected/possibly-forged
                // token's decoded claims were genuine.
                return new GoogleAuthOutcome(
                        false,
                        AuthenticationState.SERVER_REJECTED,
                        idTokenCryptographicallyVerified,
                        false,
                        decodedEmail,
                        nameToUse,
                        null,
                        errMsg + (idTokenVerificationFailureReason != null ? " [local id_token check: " + idTokenVerificationFailureReason + "]" : ""),
                        "BIGO LBS authentication failed (resCode=" + (resCode != null ? resCode : "unknown") + "). BIGO LBS validates that the Google ID token audience (aud) was issued to BIGO's signed Android Play Services OAuth client.",
                        OFFICIAL_LINKING_STEPS,
                        resCode
                );
            }
        }

        // Honest result when no signed Google Play Services ID Token is present:
        // Never manufacture fake UIDs, never open web OAuth popups, and never borrow another session by email matching.
        return new GoogleAuthOutcome(
                false,
                AuthenticationState.PROVIDER_AUTH_REQUIRED,
                false,
                false,
                decodedEmail,
                decodedName,
                null,
                "Native Google login on BIGO LBS (PCS_LoginLbs URI 512257, authType=1, userType=145, prefix=gg_) requires an RSA-256 Google Play Services ID Token issued to BIGO's Android package (sg.bigo.live). Email matching or browser OAuth popups are not native BIGO authentication.",
                "Requires Android Google Play Services ID Token bound to sg.bigo.live signing certificate, or link a phone number in the official BIGO app to sign in via Phone + Password.",
                OFFICIAL_LINKING_STEPS,
                401
        );
    }
}
