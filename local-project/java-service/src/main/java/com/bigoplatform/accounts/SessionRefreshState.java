package com.bigoplatform.accounts;

/**
 * V118 Authoritative Session Refresh Lifecycle Enum.
 *
 * Implements strict, un-conflated lifecycle states across all authentication providers.
 * Strictly guarantees that sessions are never artificially prolonged via synthetic timestamp increments.
 */
public enum SessionRefreshState {
    ACTIVE("Active", "Session is valid, active, and upstream-verified"),
    REFRESH_SCHEDULED("Refresh Scheduled", "Session approaches expiration; background renewal scheduled"),
    REFRESH_IN_PROGRESS("Refresh In Progress", "Authoritative upstream credential exchange is currently in flight"),
    REFRESH_VERIFIED("Refresh Verified", "Upstream server accepted renewed credentials and granted a fresh session ticket"),
    TEMPORARY_NETWORK_ERROR("Temporary Network Error", "Transient socket or gateway error; bounded exponential retry active"),
    REAUTH_REQUIRED("Reauth Required", "Upstream credentials rejected, expired, or require user interaction (e.g. QR scan or SMS OTP)"),
    SESSION_EXPIRED("Session Expired", "Upstream session validity duration elapsed; session is invalidated"),
    SESSION_REVOKED("Session Revoked", "Session was explicitly invalidated by server or user sign-out"),
    REFRESH_UNSUPPORTED("Refresh Unsupported", "Session mechanism (e.g. Web QR) does not permit background automated renewal"),
    FAILED("Failed", "Terminal authentication renewal failure");

    private final String displayName;
    private final String description;

    SessionRefreshState(String displayName, String description) {
        this.displayName = displayName;
        this.description = description;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getDescription() {
        return description;
    }

    public boolean isHealthy() {
        return this == ACTIVE || this == REFRESH_VERIFIED;
    }

    public boolean requiresInteraction() {
        return this == REAUTH_REQUIRED || this == SESSION_EXPIRED || this == SESSION_REVOKED || this == FAILED;
    }
}
