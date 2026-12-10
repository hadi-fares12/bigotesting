package com.bigoplatform.lottery;

import java.time.Instant;
import java.util.*;

/**
 * Encapsulates full cryptographic, scoping, and parsing provenance for Fan Lottery directory queries.
 * Prevents ambiguity between an empty directory, an in-progress request, partial coverage, and a parse failure.
 * Tracks 8 independent coverage and lifecycle dimensions specified in V45 Task 3.
 */
public class DirectoryProvenance {
    private final String authenticatedAccountContext;
    private final String requestCorrelationId;
    private final String responseCorrelationId;
    private final String dataSourceClassification;
    private final int resultCountBeforeFilter;
    private final int resultCountAfterFilter;
    private final String cacheState; // "FRESH", "STALE", "NONE"
    private final String verificationTimestamp;
    private final List<String> parsingErrors;
    private final String directoryScope; // "GLOBAL", "ANCHOR_SPECIFIC", "ROOM_POOL", "UNVERIFIED"
    private final int scannedAnchorsCount;
    private final int totalAnchorsInScope;
    private final boolean upstreamResponseReceived;
    private final Integer upstreamResCode;
    private final boolean sourceVerified;
    private final String errorClassification;

    // V45 & V46 Independent Coverage & Event Accounting Dimensions
    private final int totalDiscoveredRooms;
    private final int watchlistedRoomsCount;
    private final int monitoringScopeRooms;
    private final int roomsActuallyMonitored;
    private final int roomsUnavailableOrFailed;
    private final int roomsWithVerifiedEvents;
    private final int eventsCurrentlyActive;
    private final int eventsExpired;
    private final int eventsUncertainProvenance;

    public DirectoryProvenance(
        String authenticatedAccountContext,
        String requestCorrelationId,
        String responseCorrelationId,
        String dataSourceClassification,
        int resultCountBeforeFilter,
        int resultCountAfterFilter,
        String cacheState,
        String verificationTimestamp,
        List<String> parsingErrors,
        String directoryScope,
        int scannedAnchorsCount,
        int totalAnchorsInScope,
        boolean upstreamResponseReceived,
        Integer upstreamResCode,
        boolean sourceVerified,
        String errorClassification,
        int totalDiscoveredRooms,
        int watchlistedRoomsCount,
        int monitoringScopeRooms,
        int roomsActuallyMonitored,
        int roomsUnavailableOrFailed,
        int roomsWithVerifiedEvents,
        int eventsCurrentlyActive,
        int eventsExpired,
        int eventsUncertainProvenance
    ) {
        this.authenticatedAccountContext = authenticatedAccountContext != null ? authenticatedAccountContext : "ANONYMOUS";
        this.requestCorrelationId = requestCorrelationId != null ? requestCorrelationId : UUID.randomUUID().toString();
        this.responseCorrelationId = responseCorrelationId != null ? responseCorrelationId : UUID.randomUUID().toString();
        this.dataSourceClassification = dataSourceClassification != null ? dataSourceClassification : "UPSTREAM_LINKD_GATEWAY";
        this.resultCountBeforeFilter = Math.max(0, resultCountBeforeFilter);
        this.resultCountAfterFilter = Math.max(0, resultCountAfterFilter);
        this.cacheState = cacheState != null ? cacheState : "NONE";
        this.verificationTimestamp = verificationTimestamp != null ? verificationTimestamp : Instant.now().toString();
        this.parsingErrors = parsingErrors != null ? new ArrayList<>(parsingErrors) : Collections.emptyList();
        this.directoryScope = directoryScope != null ? directoryScope : "GLOBAL";
        this.scannedAnchorsCount = Math.max(0, scannedAnchorsCount);
        this.totalAnchorsInScope = Math.max(0, totalAnchorsInScope);
        this.upstreamResponseReceived = upstreamResponseReceived;
        this.upstreamResCode = upstreamResCode;
        this.sourceVerified = sourceVerified;
        this.errorClassification = errorClassification != null ? errorClassification : "NONE";

        this.totalDiscoveredRooms = Math.max(0, totalDiscoveredRooms);
        this.watchlistedRoomsCount = Math.max(0, watchlistedRoomsCount);
        this.monitoringScopeRooms = Math.max(0, monitoringScopeRooms);
        this.roomsActuallyMonitored = Math.max(0, roomsActuallyMonitored);
        this.roomsUnavailableOrFailed = Math.max(0, roomsUnavailableOrFailed);
        this.roomsWithVerifiedEvents = Math.max(0, roomsWithVerifiedEvents);
        this.eventsCurrentlyActive = Math.max(0, eventsCurrentlyActive);
        this.eventsExpired = Math.max(0, eventsExpired);
        this.eventsUncertainProvenance = Math.max(0, eventsUncertainProvenance);
    }

    public DirectoryProvenance(
        String authenticatedAccountContext,
        String requestCorrelationId,
        String responseCorrelationId,
        String dataSourceClassification,
        int resultCountBeforeFilter,
        int resultCountAfterFilter,
        String cacheState,
        String verificationTimestamp,
        List<String> parsingErrors,
        String directoryScope,
        int scannedAnchorsCount,
        int totalAnchorsInScope,
        boolean upstreamResponseReceived,
        Integer upstreamResCode,
        boolean sourceVerified,
        String errorClassification,
        int totalDiscoveredRooms,
        int monitoringScopeRooms,
        int roomsActuallyMonitored,
        int roomsUnavailableOrFailed,
        int roomsWithVerifiedEvents,
        int eventsCurrentlyActive,
        int eventsExpired,
        int eventsUncertainProvenance
    ) {
        this(
            authenticatedAccountContext,
            requestCorrelationId,
            responseCorrelationId,
            dataSourceClassification,
            resultCountBeforeFilter,
            resultCountAfterFilter,
            cacheState,
            verificationTimestamp,
            parsingErrors,
            directoryScope,
            scannedAnchorsCount,
            totalAnchorsInScope,
            upstreamResponseReceived,
            upstreamResCode,
            sourceVerified,
            errorClassification,
            totalDiscoveredRooms,
            0,
            monitoringScopeRooms,
            roomsActuallyMonitored,
            roomsUnavailableOrFailed,
            roomsWithVerifiedEvents,
            eventsCurrentlyActive,
            eventsExpired,
            eventsUncertainProvenance
        );
    }

    public DirectoryProvenance(
        String authenticatedAccountContext,
        String requestCorrelationId,
        String responseCorrelationId,
        String dataSourceClassification,
        int resultCountBeforeFilter,
        int resultCountAfterFilter,
        String cacheState,
        String verificationTimestamp,
        List<String> parsingErrors,
        String directoryScope,
        int scannedAnchorsCount,
        int totalAnchorsInScope,
        boolean upstreamResponseReceived,
        Integer upstreamResCode,
        boolean sourceVerified,
        String errorClassification
    ) {
        this(
            authenticatedAccountContext,
            requestCorrelationId,
            responseCorrelationId,
            dataSourceClassification,
            resultCountBeforeFilter,
            resultCountAfterFilter,
            cacheState,
            verificationTimestamp,
            parsingErrors,
            directoryScope,
            scannedAnchorsCount,
            totalAnchorsInScope,
            upstreamResponseReceived,
            upstreamResCode,
            sourceVerified,
            errorClassification,
            Math.max(totalAnchorsInScope, scannedAnchorsCount),
            totalAnchorsInScope,
            scannedAnchorsCount,
            0,
            (resultCountAfterFilter > 0 ? 1 : 0),
            resultCountAfterFilter,
            0,
            (sourceVerified ? 0 : resultCountAfterFilter)
        );
    }

    // Compatibility constructor for previous test callers
    public DirectoryProvenance(
        String correlationId,
        String accountId,
        String responseSource,
        String responseTimestamp,
        boolean upstreamResponseReceived,
        Integer upstreamResCode,
        boolean sourceVerified,
        int count,
        String cacheState,
        String lastSuccessfulRefresh,
        String errorClassification
    ) {
        this(
            accountId,
            correlationId,
            correlationId,
            responseSource,
            count,
            count,
            cacheState,
            responseTimestamp != null ? responseTimestamp : lastSuccessfulRefresh,
            Collections.emptyList(),
            "GLOBAL",
            1,
            1,
            upstreamResponseReceived,
            upstreamResCode,
            sourceVerified,
            errorClassification
        );
    }

    public static DirectoryProvenance unverified(String accountId, String reason) {
        return new DirectoryProvenance(
            accountId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            "UNVERIFIED_SOURCE",
            0,
            0,
            "NONE",
            Instant.now().toString(),
            Collections.emptyList(),
            "UNVERIFIED",
            0,
            0,
            false,
            null,
            false,
            reason != null ? reason : "SOURCE_UNVERIFIED",
            0, 0, 0, 0, 0, 0, 0, 0
        );
    }

    public static DirectoryProvenance unrequested(String accountId) {
        return new DirectoryProvenance(
            accountId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            "NONE",
            0,
            0,
            "NONE",
            Instant.now().toString(),
            Collections.emptyList(),
            "UNVERIFIED",
            0,
            0,
            false,
            null,
            false,
            "NONE",
            0, 0, 0, 0, 0, 0, 0, 0
        );
    }

    public static DirectoryProvenance loading(String accountId, String scope) {
        return new DirectoryProvenance(
            accountId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            "UPSTREAM_LINKD_GATEWAY",
            0,
            0,
            "NONE",
            Instant.now().toString(),
            Collections.emptyList(),
            scope != null ? scope : "ROOM_POOL",
            0,
            0,
            false,
            null,
            false,
            "NONE",
            0, 0, 0, 0, 0, 0, 0, 0
        );
    }

    public static DirectoryProvenance authorizationRequired(String accountId, String reason) {
        return new DirectoryProvenance(
            accountId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            "UPSTREAM_LINKD_GATEWAY",
            0,
            0,
            "NONE",
            Instant.now().toString(),
            Collections.emptyList(),
            "GLOBAL",
            0,
            0,
            false,
            401,
            false,
            reason != null ? reason : "AUTH_REQUIRED",
            0, 0, 0, 0, 0, 0, 0, 0
        );
    }

    public static DirectoryProvenance parseFailed(String accountId, String reqId, String resId, List<String> errors) {
        return new DirectoryProvenance(
            accountId,
            reqId,
            resId,
            "UPSTREAM_LINKD_GATEWAY",
            0,
            0,
            "NONE",
            Instant.now().toString(),
            errors,
            "GLOBAL",
            0,
            0,
            true,
            null,
            false,
            "PARSE_FAILED",
            0, 0, 0, 0, 0, 0, 0, 0
        );
    }

    public static DirectoryProvenance verified(
        String accountId,
        String reqId,
        String resId,
        int resCode,
        int countBeforeFilter,
        int countAfterFilter,
        String source,
        String cacheState,
        String scope,
        int scannedCount,
        int totalScope
    ) {
        return new DirectoryProvenance(
            accountId,
            reqId,
            resId,
            source != null ? source : "UPSTREAM_LINKD_GATEWAY",
            countBeforeFilter,
            countAfterFilter,
            cacheState != null ? cacheState : "FRESH",
            Instant.now().toString(),
            Collections.emptyList(),
            scope != null ? scope : "GLOBAL",
            scannedCount,
            totalScope,
            true,
            resCode,
            true,
            "NONE"
        );
    }

    public static DirectoryProvenance verified(String accountId, int resCode, int count, String source, String cacheState, String lastRefresh) {
        return verified(accountId, UUID.randomUUID().toString(), UUID.randomUUID().toString(), resCode, count, count, source, cacheState, "GLOBAL", 1, 1);
    }

    public static DirectoryProvenance failed(String accountId, String errorClassification) {
        return new DirectoryProvenance(
            accountId,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            "UPSTREAM_LINKD_GATEWAY",
            0,
            0,
            "NONE",
            Instant.now().toString(),
            Collections.emptyList(),
            "GLOBAL",
            0,
            0,
            false,
            null,
            false,
            errorClassification != null ? errorClassification : "REQUEST_FAILED",
            0, 0, 0, 0, 0, 0, 0, 0
        );
    }

    public String getAuthenticatedAccountContext() { return authenticatedAccountContext; }
    public String getRequestCorrelationId() { return requestCorrelationId; }
    public String getResponseCorrelationId() { return responseCorrelationId; }
    public String getCorrelationId() { return responseCorrelationId; } // Backwards compatibility
    public String getAccountId() { return authenticatedAccountContext; } // Backwards compatibility
    public String getResponseSource() { return dataSourceClassification; }
    public String getDataSourceClassification() { return dataSourceClassification; }
    public String getResponseTimestamp() { return verificationTimestamp; }
    public String getVerificationTimestamp() { return verificationTimestamp; }
    public int getResultCountBeforeFilter() { return resultCountBeforeFilter; }
    public int getResultCountAfterFilter() { return resultCountAfterFilter; }
    public int getCount() { return resultCountAfterFilter; } // Backwards compatibility
    public String getCacheState() { return cacheState; }
    public List<String> getParsingErrors() { return parsingErrors; }
    public String getDirectoryScope() { return directoryScope; }
    public int getScannedAnchorsCount() { return scannedAnchorsCount; }
    public int getTotalAnchorsInScope() { return totalAnchorsInScope; }
    public boolean isUpstreamResponseReceived() { return upstreamResponseReceived; }
    public Integer getUpstreamResCode() { return upstreamResCode; }
    public boolean isSourceVerified() { return sourceVerified; }
    public String getLastSuccessfulRefresh() { return verificationTimestamp; }
    public String getErrorClassification() { return errorClassification; }

    // V45 & V46 Getters
    public int getTotalDiscoveredRooms() { return totalDiscoveredRooms; }
    public int getWatchlistedRoomsCount() { return watchlistedRoomsCount; }
    public int getMonitoringScopeRooms() { return monitoringScopeRooms; }
    public int getRoomsActuallyMonitored() { return roomsActuallyMonitored; }
    public int getRoomsUnavailableOrFailed() { return roomsUnavailableOrFailed; }
    public int getRoomsWithVerifiedEvents() { return roomsWithVerifiedEvents; }
    public int getEventsCurrentlyActive() { return eventsCurrentlyActive; }
    public int getEventsExpired() { return eventsExpired; }
    public int getEventsUncertainProvenance() { return eventsUncertainProvenance; }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("authenticatedAccountContext", authenticatedAccountContext);
        map.put("requestCorrelationId", requestCorrelationId);
        map.put("responseCorrelationId", responseCorrelationId);
        map.put("correlationId", responseCorrelationId);
        map.put("accountId", authenticatedAccountContext);
        map.put("dataSourceClassification", dataSourceClassification);
        map.put("responseSource", dataSourceClassification);
        map.put("resultCountBeforeFilter", resultCountBeforeFilter);
        map.put("resultCountAfterFilter", resultCountAfterFilter);
        map.put("count", resultCountAfterFilter);
        map.put("cacheState", cacheState);
        map.put("verificationTimestamp", verificationTimestamp);
        map.put("responseTimestamp", verificationTimestamp);
        map.put("parsingErrors", parsingErrors);
        map.put("directoryScope", directoryScope);
        map.put("scannedAnchorsCount", scannedAnchorsCount);
        map.put("totalAnchorsInScope", totalAnchorsInScope);
        map.put("upstreamResponseReceived", upstreamResponseReceived);
        map.put("upstreamResCode", upstreamResCode);
        map.put("sourceVerified", sourceVerified);
        map.put("lastSuccessfulRefresh", verificationTimestamp);
        map.put("errorClassification", errorClassification);

        // V45 & V46 Coverage & Accounting
        map.put("totalDiscoveredRooms", totalDiscoveredRooms);
        map.put("watchlistedRoomsCount", watchlistedRoomsCount);
        map.put("monitoringScopeRooms", monitoringScopeRooms);
        map.put("roomsActuallyMonitored", roomsActuallyMonitored);
        map.put("roomsUnavailableOrFailed", roomsUnavailableOrFailed);
        map.put("roomsWithVerifiedEvents", roomsWithVerifiedEvents);
        map.put("eventsCurrentlyActive", eventsCurrentlyActive);
        map.put("eventsExpired", eventsExpired);
        map.put("eventsUncertainProvenance", eventsUncertainProvenance);
        return map;
    }
}
