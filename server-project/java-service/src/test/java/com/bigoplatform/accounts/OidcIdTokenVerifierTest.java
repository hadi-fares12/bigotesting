package com.bigoplatform.accounts;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.nimbusds.jose.proc.SecurityContext;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.Date;

import static org.junit.jupiter.api.Assertions.*;

/**
 * SEC-OIDC-001 fully-offline regression suite for {@link OidcIdTokenVerifier}.
 *
 * Generates its OWN test RSA keypair and signs its OWN test JWTs. Never contacts any
 * real OAuth/OIDC provider, never fetches a real JWKS endpoint. The mock JWKSource is
 * injected directly via {@link OidcIdTokenVerifier#verify(String, String, String, com.nimbusds.jose.jwk.source.JWKSource)}.
 */
public class OidcIdTokenVerifierTest {

    private static final String ISSUER = "https://accounts.google.com";
    private static final String AUDIENCE = "test-client-id.apps.googleusercontent.com";

    private static RSAKey rsaJwk;
    private static RSAKey otherRsaJwk; // a second, unrelated key — used to simulate a forged/tampered signature
    private static ImmutableJWKSet<SecurityContext> jwkSet;

    @BeforeAll
    static void setUp() throws Exception {
        rsaJwk = new RSAKeyGenerator(2048)
                .keyID("test-kid-1")
                .keyUse(KeyUse.SIGNATURE)
                .algorithm(JWSAlgorithm.RS256)
                .generate();
        otherRsaJwk = new RSAKeyGenerator(2048)
                .keyID("test-kid-1") // deliberately same kid, different key material -> simulates a forged signature
                .keyUse(KeyUse.SIGNATURE)
                .algorithm(JWSAlgorithm.RS256)
                .generate();

        jwkSet = new ImmutableJWKSet<>(new com.nimbusds.jose.jwk.JWKSet(rsaJwk.toPublicJWK()));
    }

    private String signToken(RSAKey signingKey, JWTClaimsSet claims) throws Exception {
        SignedJWT jwt = new SignedJWT(
                new JWSHeader.Builder(JWSAlgorithm.RS256).keyID(signingKey.getKeyID()).build(),
                claims
        );
        jwt.sign(new RSASSASigner(signingKey));
        return jwt.serialize();
    }

    private JWTClaimsSet.Builder validClaims() {
        long now = System.currentTimeMillis();
        return new JWTClaimsSet.Builder()
                .issuer(ISSUER)
                .audience(AUDIENCE)
                .subject("117834928374928374")
                .claim("email", "real.user@example.com")
                .claim("name", "Real User")
                .issueTime(new Date(now - 5_000))
                .expirationTime(new Date(now + 3_600_000))
                .notBeforeTime(new Date(now - 5_000));
    }

    // ---------------------------------------------------------------------
    // Positive case
    // ---------------------------------------------------------------------

    @Test
    public void validSelfSignedTokenVerifiesSuccessfully() throws Exception {
        String token = signToken(rsaJwk, validClaims().build());

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(token, ISSUER, AUDIENCE, jwkSet);

        assertTrue(result.valid, "Expected a genuinely signed, well-formed token to verify. Failure: " + result.failureReason);
        assertNotNull(result.claims);
        assertEquals("real.user@example.com", result.claims.getClaim("email"));
        assertEquals("117834928374928374", result.claims.getSubject());
    }

    // ---------------------------------------------------------------------
    // Adversarial cases — all MUST be rejected (fail closed)
    // ---------------------------------------------------------------------

    @Test
    public void tamperedPayloadIsRejected() throws Exception {
        String token = signToken(rsaJwk, validClaims().build());
        String[] parts = token.split("\\.");
        assertEquals(3, parts.length);

        // Forge a different subject/email into the payload while keeping the original signature.
        String forgedPayloadJson = new JWTClaimsSet.Builder()
                .issuer(ISSUER)
                .audience(AUDIENCE)
                .subject("ATTACKER_UID_000000")
                .claim("email", "victim@example.com")
                .claim("name", "Impersonated Victim")
                .issueTime(new Date())
                .expirationTime(new Date(System.currentTimeMillis() + 3_600_000))
                .build()
                .toString();
        String forgedPayloadB64 = java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString(forgedPayloadJson.getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String tamperedToken = parts[0] + "." + forgedPayloadB64 + "." + parts[2];

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(tamperedToken, ISSUER, AUDIENCE, jwkSet);

        assertFalse(result.valid, "A tampered id_token (payload rewritten, original signature reused) MUST be rejected.");
        assertNull(result.claims, "No claims must be trusted/returned from a rejected token.");
    }

    @Test
    public void tokenSignedByAttackerKeyIsRejected() throws Exception {
        // Simulates a fully forged token: attacker controls their own keypair and signs
        // arbitrary claims claiming to be a real user. The verifier only trusts the
        // provider's real (mock, in this test) JWKS, so this must be rejected.
        String forgedToken = signToken(otherRsaJwk, validClaims()
                .subject("ATTACKER_UID_111111")
                .claim("email", "victim2@example.com")
                .build());

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(forgedToken, ISSUER, AUDIENCE, jwkSet);

        assertFalse(result.valid, "A token signed by a key NOT present in the provider's JWKS MUST be rejected.");
        assertNull(result.claims);
    }

    @Test
    public void expiredTokenIsRejected() throws Exception {
        long now = System.currentTimeMillis();
        String token = signToken(rsaJwk, validClaims()
                .issueTime(new Date(now - 7_200_000))
                .expirationTime(new Date(now - 3_600_000)) // expired an hour ago
                .build());

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(token, ISSUER, AUDIENCE, jwkSet);

        assertFalse(result.valid, "An expired token MUST be rejected.");
        assertTrue(result.failureReason != null && result.failureReason.contains("EXPIRED"));
    }

    @Test
    public void wrongAudienceIsRejected() throws Exception {
        String token = signToken(rsaJwk, validClaims().audience("some-other-unrelated-client-id").build());

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(token, ISSUER, AUDIENCE, jwkSet);

        assertFalse(result.valid, "A token issued to a different audience/client MUST be rejected.");
        assertTrue(result.failureReason != null && result.failureReason.contains("AUDIENCE_MISMATCH"));
    }

    @Test
    public void wrongIssuerIsRejected() throws Exception {
        String token = signToken(rsaJwk, validClaims().issuer("https://evil-attacker-controlled-issuer.example").build());

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(token, ISSUER, AUDIENCE, jwkSet);

        assertFalse(result.valid, "A token from an unexpected issuer MUST be rejected.");
        assertTrue(result.failureReason != null && result.failureReason.contains("ISSUER_MISMATCH"));
    }

    @Test
    public void unsignedNoneAlgorithmTokenIsRejected() {
        // Classic "alg: none" / unsecured-JWT downgrade attack.
        String header = java.util.Base64.getUrlEncoder().withoutPadding()
                .encodeToString("{\"alg\":\"none\",\"typ\":\"JWT\"}".getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String payload = java.util.Base64.getUrlEncoder().withoutPadding().encodeToString(
                ("{\"iss\":\"" + ISSUER + "\",\"aud\":\"" + AUDIENCE + "\",\"sub\":\"forged\",\"exp\":"
                        + ((System.currentTimeMillis() / 1000) + 3600) + "}")
                        .getBytes(java.nio.charset.StandardCharsets.UTF_8));
        String noneAlgToken = header + "." + payload + ".";

        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(noneAlgToken, ISSUER, AUDIENCE, jwkSet);

        assertFalse(result.valid, "An unsigned 'alg: none' token MUST be rejected.");
        assertNull(result.claims);
    }

    @Test
    public void malformedTokenIsRejected() {
        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify("not.a.jwt.at.all", ISSUER, AUDIENCE, jwkSet);
        assertFalse(result.valid);
    }

    @Test
    public void emptyTokenIsRejected() {
        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify("", ISSUER, AUDIENCE, jwkSet);
        assertFalse(result.valid);
        assertEquals("EMPTY_TOKEN", result.failureReason);
    }

    @Test
    public void nullJwkSourceFailsClosed() throws Exception {
        String token = signToken(rsaJwk, validClaims().build());
        OidcIdTokenVerifier.VerificationResult result = OidcIdTokenVerifier.verify(token, ISSUER, AUDIENCE, null);
        assertFalse(result.valid, "Missing JWKS source (e.g. CONFIGURATION_REQUIRED provider) MUST fail closed, never trust claims.");
    }
}
