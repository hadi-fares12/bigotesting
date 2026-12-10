package com.bigoplatform.lottery;

/**
 * Granular Fan Lottery directory lifecycle state.
 * Strictly distinguishes available events, partial directory coverage,
 * unverified stubs, parse failures, authorization barriers, and verified empty scopes.
 */
public enum DirectoryLifecycleState {
    DIRECTORY_AVAILABLE("Directory Available", "Active verified lottery events available in directory"),
    DIRECTORY_EMPTY_CONFIRMED("Directory Empty Confirmed", "The last upstream directory response (one account, URI 479983) contained no lottery rooms; not proof that none exist"),
    DIRECTORY_PARTIAL("Directory Partial", "Partial directory coverage; subset of live rooms or anchors scanned"),
    DIRECTORY_UNVERIFIED("Directory Unverified", "Directory data source unverified; live upstream response pending"),
    DIRECTORY_AUTHORIZATION_REQUIRED("Directory Authorization Required", "PCS_RoomLotteryGetActListReq requires an authenticated mobile Linkd session"),
    DIRECTORY_PARSE_FAILED("Directory Parse Failed", "Binary protocol parsing failed on upstream payload; zero-event response rejected"),
    DIRECTORY_REQUEST_FAILED("Directory Request Failed", "Upstream directory request failed or timed out"),
    DIRECTORY_NOT_REQUESTED("Directory Not Requested", "Directory query has not been initiated"),
    DIRECTORY_LOADING("Directory Loading", "Request dispatched to upstream directory gateway; awaiting response"),
    DIRECTORY_STALE("Directory Stale", "Cached directory response expired; refresh required");

    private final String displayName;
    private final String description;

    DirectoryLifecycleState(String displayName, String description) {
        this.displayName = displayName;
        this.description = description;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getDescription() {
        return description;
    }

    public boolean isAvailable() {
        return this == DIRECTORY_AVAILABLE;
    }

    public boolean isEmptyConfirmed() {
        return this == DIRECTORY_EMPTY_CONFIRMED;
    }

    public boolean isPartial() {
        return this == DIRECTORY_PARTIAL;
    }

    public boolean isUnverified() {
        return this == DIRECTORY_UNVERIFIED;
    }

    public boolean isAuthorizationRequired() {
        return this == DIRECTORY_AUTHORIZATION_REQUIRED;
    }

    public boolean isParseFailed() {
        return this == DIRECTORY_PARSE_FAILED;
    }

    public boolean isLoading() {
        return this == DIRECTORY_LOADING;
    }

    public boolean isStale() {
        return this == DIRECTORY_STALE;
    }
}
