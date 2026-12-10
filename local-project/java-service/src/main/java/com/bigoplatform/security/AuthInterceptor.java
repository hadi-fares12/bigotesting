package com.bigoplatform.security;

import com.bigoplatform.config.AppConfig;
import com.sun.net.httpserver.HttpExchange;

public class AuthInterceptor {
    private final AppConfig config;

    public AuthInterceptor(AppConfig config) {
        this.config = config;
    }

    public boolean isAuthorized(HttpExchange exchange) {
        // Internal health check does not strictly require secret to facilitate local load balancer / monitoring checks
        String path = exchange.getRequestURI().getPath();
        if ("/internal/health".equals(path)) {
            return true;
        }

        // Check Header: X-Internal-Secret
        String authHeader = exchange.getRequestHeaders().getFirst("X-Internal-Secret");
        if (authHeader != null && authHeader.equals(config.getInternalSecret())) {
            return true;
        }

        // Check Authorization Bearer
        String bearer = exchange.getRequestHeaders().getFirst("Authorization");
        if (bearer != null && bearer.startsWith("Bearer ") && bearer.substring(7).trim().equals(config.getInternalSecret())) {
            return true;
        }

        // Check Query param
        String query = exchange.getRequestURI().getQuery();
        if (query != null && query.contains("secret=" + config.getInternalSecret())) {
            return true;
        }

        return false;
    }
}
