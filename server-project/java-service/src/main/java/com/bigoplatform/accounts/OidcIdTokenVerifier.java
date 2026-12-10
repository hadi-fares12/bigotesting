package com.bigoplatform.accounts;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.source.JWKSource;
import com.nimbusds.jose.jwk.source.JWKSourceBuilder;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jose.proc.JWSVerificationKeySelector;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.proc.DefaultJWTProcessor;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.Date;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Logger;

/**
 * SEC-OIDC-001: Fail-closed OIDC / JWS id_token verification.
 *
 * Replaces unauthenticated base64 payload decoding of third-party id_tokens
 * (Google / Apple / LINE) with genuine cryptographic verification:
 *   - JWS signature verification against the provider's real JWKS (cached, per
 *     provider, auto-refreshing on unknown key id).
 *   - Issuer (iss) exact match against the provider's real, published issuer.
 *   - Audience (aud) containment check against the registered client id, when
 *     an expected audience is supplied (callers that do not yet have a
 *     genuine audience to pin — e.g. a native mobile OAuth client id that is
 *     not present anywhere in this backend's configuration — must pass
 *     {@code null} and are expected to rely on the separate, authoritative
 *     BIGO LBS server-side check for that dimension; this class never invents
 *     or assumes an audience value).
 *   - Expiry (exp) and not-before (nbf), with a small clock-skew allowance.
 *
 * On ANY failure (bad signature, wrong issuer, wrong audience, expired,
 * malformed token, network/JWKS fetch error, unsupported algorithm such as
 * "none") this class returns a failed VerificationResult. Callers MUST treat
 * a failed result as "claims are untrusted" and must not fall back to the
 * raw, unverified payload.
 */
public final class OidcIdTokenVerifier {

    private static final Logger logger = Logger.getLogger(OidcIdTokenVerifier.class.getName());

    /** Allowed JWS algorithms. Deliberately excludes "none" and HMAC (HS*) to avoid
     *  key-confusion / algorithm-downgrade attacks against an asymmetric-keyed provider. */
    private static final Set<JWSAlgorithm> ALLOWED_ALGORITHMS = Set.of(JWSAlgorithm.RS256, JWSAlgorithm.ES256);

    /** Allowed clock skew (seconds) when checking exp/nbf against local time. */
    private static final long CLOCK_SKEW_SECONDS = 60;

    private static final ConcurrentHashMap<String, JWKSource<SecurityContext>> remoteJwkSourceCache = new ConcurrentHashMap<>();

    private OidcIdTokenVerifier() {}

    public static final class VerificationResult {
        public final boolean valid;
        public final JWTClaimsSet claims;
        public final String failureReason;

        private VerificationResult(boolean valid, JWTClaimsSet claims, String failureReason) {
            this.valid = valid;
            this.claims = claims;
            this.failureReason = failureReason;
        }

        static VerificationResult ok(JWTClaimsSet claims) {
            return new VerificationResult(true, claims, null);
        }

        static VerificationResult fail(String reason) {
            return new VerificationResult(false, null, reason);
        }
    }

    /**
     * Verifies a token against a provider's real, remote JWKS endpoint (live production use).
     */
    public static VerificationResult verifyRemote(String idToken, String expectedIssuer, String jwksUri, String expectedAudience) {
        JWKSource<SecurityContext> source;
        try {
            source = remoteJwkSourceCache.computeIfAbsent(jwksUri, OidcIdTokenVerifier::buildRemoteSource);
        } catch (Exception e) {
            logger.warning("[OidcIdTokenVerifier] Failed to initialize JWKS source for " + jwksUri + ": " + e.getMessage());
            return VerificationResult.fail("JWKS_SOURCE_UNAVAILABLE: " + e.getMessage());
        }
        return verify(idToken, expectedIssuer, expectedAudience, source);
    }

    /**
     * Verifies a token against an arbitrary {@link JWKSource}. This seam exists so tests can
     * supply a locally generated, self-signed JWKSet instead of ever touching a real provider.
     */
    public static VerificationResult verify(String idToken, String expectedIssuer, String expectedAudience, JWKSource<SecurityContext> jwkSource) {
        if (idToken == null || idToken.isBlank()) {
            return VerificationResult.fail("EMPTY_TOKEN");
        }
        if (jwkSource == null) {
            return VerificationResult.fail("NO_JWKS_SOURCE_CONFIGURED");
        }
        try {
            DefaultJWTProcessor<SecurityContext> processor = new DefaultJWTProcessor<>();
            JWSVerificationKeySelector<SecurityContext> keySelector =
                    new JWSVerificationKeySelector<>(ALLOWED_ALGORITHMS, jwkSource);
            processor.setJWSKeySelector(keySelector);
            // No JWTClaimsSetVerifier is registered: exp/nbf/iss/aud are checked explicitly below so
            // behaviour is identical and fully auditable across nimbus-jose-jwt versions.
            processor.setJWTClaimsSetVerifier((claims, context) -> { /* intentionally no-op; see explicit checks below */ });

            JWTClaimsSet claims = processor.process(idToken, null);

            long now = System.currentTimeMillis();

            Date exp = claims.getExpirationTime();
            if (exp == null) {
                return VerificationResult.fail("MISSING_EXP");
            }
            if (now - CLOCK_SKEW_SECONDS * 1000L > exp.getTime()) {
                return VerificationResult.fail("TOKEN_EXPIRED");
            }

            Date nbf = claims.getNotBeforeTime();
            if (nbf != null && now + CLOCK_SKEW_SECONDS * 1000L < nbf.getTime()) {
                return VerificationResult.fail("TOKEN_NOT_YET_VALID");
            }

            Date iat = claims.getIssueTime();
            if (iat != null && now + CLOCK_SKEW_SECONDS * 1000L < iat.getTime()) {
                return VerificationResult.fail("TOKEN_ISSUED_IN_FUTURE");
            }

            String iss = claims.getIssuer();
            if (expectedIssuer != null && !expectedIssuer.isBlank()) {
                if (iss == null || !normalizeIssuer(iss).equals(normalizeIssuer(expectedIssuer))) {
                    return VerificationResult.fail("ISSUER_MISMATCH: got='" + iss + "' expected='" + expectedIssuer + "'");
                }
            }

            if (expectedAudience != null && !expectedAudience.isBlank()) {
                List<String> aud = claims.getAudience();
                if (aud == null || !aud.contains(expectedAudience)) {
                    return VerificationResult.fail("AUDIENCE_MISMATCH: got=" + aud + " expected='" + expectedAudience + "'");
                }
            }

            if (claims.getSubject() == null || claims.getSubject().isBlank()) {
                return VerificationResult.fail("MISSING_SUBJECT");
            }

            return VerificationResult.ok(claims);
        } catch (Exception e) {
            // Fail closed on ANY exception: bad signature, unknown kid, malformed token,
            // unsupported/forbidden algorithm (incl. "none"), JWKS fetch error, etc.
            logger.warning("[OidcIdTokenVerifier] id_token verification failed: " + e.getClass().getSimpleName() + ": " + e.getMessage());
            return VerificationResult.fail(e.getClass().getSimpleName() + ": " + e.getMessage());
        }
    }

    private static String normalizeIssuer(String s) {
        String t = s.trim();
        if (t.endsWith("/")) t = t.substring(0, t.length() - 1);
        return t.toLowerCase(java.util.Locale.ROOT);
    }

    private static JWKSource<SecurityContext> buildRemoteSource(String jwksUri) {
        try {
            URL url = new URL(jwksUri);
            return JWKSourceBuilder.create(url).retrying(true).build();
        } catch (MalformedURLException e) {
            throw new IllegalArgumentException("Invalid JWKS URI: " + jwksUri, e);
        }
    }
}
