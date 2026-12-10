package com.bigoplatform.accounts;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * V115 Cryptographic State & PKCE Code Verifier Registry.
 * 
 * Generates and validates OAuth 2.0 state tokens and PKCE S256 code challenges.
 * Prevents CSRF attacks, replay attacks, and token interception.
 */
public final class OAuthStateRegistry {

    public static final class PendingOAuthSession {
        public final String stateToken;
        public final String providerId;
        public final String codeVerifier;
        public final String codeChallenge;
        public final String redirectUri;
        public final Instant createdAt;
        public final Instant expiresAt;

        public PendingOAuthSession(
                String stateToken,
                String providerId,
                String codeVerifier,
                String codeChallenge,
                String redirectUri,
                Instant createdAt,
                Instant expiresAt) {
            this.stateToken = stateToken;
            this.providerId = providerId;
            this.codeVerifier = codeVerifier;
            this.codeChallenge = codeChallenge;
            this.redirectUri = redirectUri;
            this.createdAt = createdAt;
            this.expiresAt = expiresAt;
        }

        public boolean isExpired() {
            return Instant.now().isAfter(expiresAt);
        }
    }

    private static final SecureRandom random = new SecureRandom();
    private static final Map<String, PendingOAuthSession> sessions = new ConcurrentHashMap<>();

    private OAuthStateRegistry() {}

    public static PendingOAuthSession createSession(String providerId, String redirectUri) {
        cleanExpired();
        byte[] stateBytes = new byte[24];
        random.nextBytes(stateBytes);
        String state = Base64.getUrlEncoder().withoutPadding().encodeToString(stateBytes);

        byte[] verifierBytes = new byte[32];
        random.nextBytes(verifierBytes);
        String codeVerifier = Base64.getUrlEncoder().withoutPadding().encodeToString(verifierBytes);
        String codeChallenge = computeS256Challenge(codeVerifier);

        Instant now = Instant.now();
        Instant expiresAt = now.plusSeconds(600); // 10 minutes

        PendingOAuthSession session = new PendingOAuthSession(
                state, providerId, codeVerifier, codeChallenge, redirectUri, now, expiresAt
        );
        sessions.put(state, session);
        return session;
    }

    public static PendingOAuthSession consumeSession(String stateToken) {
        if (stateToken == null || stateToken.isBlank()) return null;
        cleanExpired();
        PendingOAuthSession s = sessions.remove(stateToken.trim());
        if (s != null && s.isExpired()) {
            return null;
        }
        return s;
    }

    public static String computeS256Challenge(String verifier) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (Exception e) {
            throw new RuntimeException("SHA-256 not available", e);
        }
    }

    private static void cleanExpired() {
        Instant now = Instant.now();
        sessions.entrySet().removeIf(e -> now.isAfter(e.getValue().expiresAt));
    }
}
