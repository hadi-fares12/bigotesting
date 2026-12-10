package com.bigoplatform.security;

import com.bigoplatform.config.AppConfig;
import com.sun.net.httpserver.HttpExchange;

public class AuthInterceptor {
    private final AppConfig config;

    public AuthInterceptor(AppConfig config) {
        this.config = config;
    }

    /**
     * V130: Exposes the configured internal secret so handlers can perform additional
     * constant-time style comparisons without hardcoding the value.
     */
    public String getInternalSecret() {
        return config != null ? config.getInternalSecret() : null;
    }

    /**
     * V130: True when the supplied value equals the configured internal secret (constant time).
     */
    public boolean matchesInternalSecret(String candidate) {
        String expected = getInternalSecret();
        if (expected == null || expected.isEmpty() || candidate == null) return false;
        return java.security.MessageDigest.isEqual(
                expected.getBytes(java.nio.charset.StandardCharsets.UTF_8),
                candidate.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    /** Release 8B: true when the request carries the internal secret in a header (X-Internal-Secret or Bearer). */
    public boolean hasValidSecretHeader(HttpExchange exchange) {
        if (exchange == null || exchange.getRequestHeaders() == null) return false;
        String authHeader = exchange.getRequestHeaders().getFirst("X-Internal-Secret");
        if (authHeader != null && matchesInternalSecret(authHeader)) {
            return true;
        }
        String bearer = exchange.getRequestHeaders().getFirst("Authorization");
        return bearer != null && bearer.startsWith("Bearer ") && matchesInternalSecret(bearer.substring(7).trim());
    }

    /**
     * Release 8B (defect 4):
     * - the secret is accepted in headers only. The old `?secret=` query-string form is gone: it put the secret in
     *   access logs, proxies and shell history, and its `contains` check also matched any longer value;
     * - every comparison is constant time;
     * - /internal/health stays reachable without the secret for local monitors, but HealthHandler answers such a
     *   call with {"status":"UP"} only (no counts, versions, proxy or coordinator data).
     */
    public boolean isAuthorized(HttpExchange exchange) {
        String path = exchange.getRequestURI().getPath();
        if ("/internal/health".equals(path)) {
            return true;
        }
        return hasValidSecretHeader(exchange);
    }
}
