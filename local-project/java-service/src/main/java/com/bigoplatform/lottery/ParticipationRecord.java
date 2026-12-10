package com.bigoplatform.lottery;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Tracks an authentic lottery participation entry per tuple:
 * (Account ID, Event ID, Room ID, Operation ID, State, Timestamp, Confirmation Source).
 * Strictly guarantees that account authentication alone NEVER equates to PARTICIPATION_CONFIRMED.
 * V72: Differentiates local packet preparation (REQUEST_PREPARED) from actual socket
 * transmission (REQUEST_SENT) and external confirmation (AWAITING_CONFIRMATION / PARTICIPATION_CONFIRMED).
 */
public class ParticipationRecord {

    public enum ParticipationState {
        NOT_AUTHORIZED,
        ELIGIBILITY_UNKNOWN,
        ELIGIBILITY_VERIFIED,
        PARTICIPATION_NOT_REQUESTED,
        PARTICIPATION_REQUESTED,
        REQUEST_PREPARED,
        REQUEST_SENT,
        AWAITING_SERVER_CONFIRMATION,
        AWAITING_CONFIRMATION,
        PARTICIPATION_CONFIRMED,
        PARTICIPATION_REJECTED,
        UNSUPPORTED,
        WAITING_FOR_DRAW,
        RESULT_CONFIRMED,
        REWARD_VERIFIED,
        // V82 & V83 Explicit Lifecycle States
        LOTTERY_DISCOVERED,
        CONDITION_IDENTIFIED,
        CONDITION_NOT_STARTED,
        CONDITION_PREPARED,
        CONDITION_SENT,
        CONDITION_ACKNOWLEDGED,
        DRAW_ENTRY_VERIFIED,
        ELIGIBILITY_UNVERIFIED,
        DRAW_COMPLETED,
        WON,
        VERIFIED_WON,
        LOST,
        VERIFIED_LOST,
        RESULT_UNAVAILABLE,
        REWARD_CREDIT_VERIFIED,
        // V112 Unified Lifecycle States
        DISCOVERED,
        ELIGIBLE,
        INELIGIBLE,
        ROOM_PRESENCE_REQUIRED,
        ROOM_PRESENCE_VERIFIED,
        CONDITION_PENDING,
        CONDITION_ACCEPTED,
        ENTRY_VERIFIED,
        ENTRY_UNCONFIRMED,
        DRAW_PENDING,
        WIN_VERIFIED,
        NOT_SELECTED_VERIFIED,
        FAILED
    }

    private static final Map<ParticipationState, Set<ParticipationState>> ALLOWED_ADVANCES = Map.ofEntries(
        Map.entry(ParticipationState.NOT_AUTHORIZED, Set.of(ParticipationState.ELIGIBILITY_UNKNOWN, ParticipationState.ELIGIBILITY_VERIFIED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_NOT_STARTED, ParticipationState.LOTTERY_DISCOVERED)),
        Map.entry(ParticipationState.ELIGIBILITY_UNKNOWN, Set.of(ParticipationState.ELIGIBILITY_VERIFIED, ParticipationState.NOT_AUTHORIZED, ParticipationState.UNSUPPORTED, ParticipationState.ELIGIBILITY_UNVERIFIED, ParticipationState.CONDITION_IDENTIFIED)),
        Map.entry(ParticipationState.ELIGIBILITY_VERIFIED, Set.of(ParticipationState.PARTICIPATION_NOT_REQUESTED, ParticipationState.PARTICIPATION_REQUESTED, ParticipationState.REQUEST_PREPARED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_PREPARED, ParticipationState.CONDITION_IDENTIFIED)),
        Map.entry(ParticipationState.PARTICIPATION_NOT_REQUESTED, Set.of(ParticipationState.PARTICIPATION_REQUESTED, ParticipationState.REQUEST_PREPARED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_PREPARED)),
        Map.entry(ParticipationState.PARTICIPATION_REQUESTED, Set.of(ParticipationState.REQUEST_PREPARED, ParticipationState.REQUEST_SENT, ParticipationState.AWAITING_SERVER_CONFIRMATION, ParticipationState.AWAITING_CONFIRMATION, ParticipationState.PARTICIPATION_CONFIRMED, ParticipationState.PARTICIPATION_REJECTED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_SENT)),
        Map.entry(ParticipationState.REQUEST_PREPARED, Set.of(ParticipationState.REQUEST_SENT, ParticipationState.AWAITING_CONFIRMATION, ParticipationState.AWAITING_SERVER_CONFIRMATION, ParticipationState.PARTICIPATION_CONFIRMED, ParticipationState.PARTICIPATION_REJECTED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_SENT)),
        Map.entry(ParticipationState.REQUEST_SENT, Set.of(ParticipationState.AWAITING_CONFIRMATION, ParticipationState.AWAITING_SERVER_CONFIRMATION, ParticipationState.PARTICIPATION_CONFIRMED, ParticipationState.PARTICIPATION_REJECTED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_ACKNOWLEDGED)),
        Map.entry(ParticipationState.AWAITING_SERVER_CONFIRMATION, Set.of(ParticipationState.PARTICIPATION_CONFIRMED, ParticipationState.ELIGIBILITY_VERIFIED, ParticipationState.PARTICIPATION_REJECTED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_ACKNOWLEDGED)),
        Map.entry(ParticipationState.AWAITING_CONFIRMATION, Set.of(ParticipationState.PARTICIPATION_CONFIRMED, ParticipationState.ELIGIBILITY_VERIFIED, ParticipationState.PARTICIPATION_REJECTED, ParticipationState.UNSUPPORTED, ParticipationState.CONDITION_ACKNOWLEDGED)),
        Map.entry(ParticipationState.PARTICIPATION_CONFIRMED, Set.of(ParticipationState.WAITING_FOR_DRAW, ParticipationState.RESULT_CONFIRMED, ParticipationState.DRAW_ENTRY_VERIFIED, ParticipationState.ELIGIBILITY_UNVERIFIED, ParticipationState.DRAW_COMPLETED, ParticipationState.WON, ParticipationState.VERIFIED_WON, ParticipationState.LOST, ParticipationState.VERIFIED_LOST, ParticipationState.RESULT_UNAVAILABLE)),
        Map.entry(ParticipationState.WAITING_FOR_DRAW, Set.of(ParticipationState.RESULT_CONFIRMED, ParticipationState.DRAW_COMPLETED, ParticipationState.WON, ParticipationState.VERIFIED_WON, ParticipationState.LOST, ParticipationState.VERIFIED_LOST, ParticipationState.RESULT_UNAVAILABLE)),
        Map.entry(ParticipationState.RESULT_CONFIRMED, Set.of(ParticipationState.REWARD_VERIFIED, ParticipationState.REWARD_CREDIT_VERIFIED)),
        Map.entry(ParticipationState.PARTICIPATION_REJECTED, Set.of(ParticipationState.REQUEST_PREPARED, ParticipationState.PARTICIPATION_REQUESTED, ParticipationState.CONDITION_PREPARED)),
        Map.entry(ParticipationState.UNSUPPORTED, Set.of(ParticipationState.REQUEST_PREPARED, ParticipationState.PARTICIPATION_NOT_REQUESTED, ParticipationState.CONDITION_NOT_STARTED)),
        Map.entry(ParticipationState.REWARD_VERIFIED, Set.of(ParticipationState.REWARD_CREDIT_VERIFIED)),
        // V82 & V83 entries
        Map.entry(ParticipationState.LOTTERY_DISCOVERED, Set.of(ParticipationState.CONDITION_IDENTIFIED, ParticipationState.CONDITION_NOT_STARTED, ParticipationState.UNSUPPORTED)),
        Map.entry(ParticipationState.CONDITION_IDENTIFIED, Set.of(ParticipationState.CONDITION_PREPARED, ParticipationState.CONDITION_SENT, ParticipationState.UNSUPPORTED)),
        Map.entry(ParticipationState.CONDITION_NOT_STARTED, Set.of(ParticipationState.CONDITION_PREPARED, ParticipationState.UNSUPPORTED)),
        Map.entry(ParticipationState.CONDITION_PREPARED, Set.of(ParticipationState.CONDITION_SENT, ParticipationState.UNSUPPORTED)),
        Map.entry(ParticipationState.CONDITION_SENT, Set.of(ParticipationState.CONDITION_ACKNOWLEDGED, ParticipationState.PARTICIPATION_REJECTED)),
        Map.entry(ParticipationState.CONDITION_ACKNOWLEDGED, Set.of(ParticipationState.DRAW_ENTRY_VERIFIED, ParticipationState.ELIGIBILITY_UNVERIFIED, ParticipationState.DRAW_COMPLETED, ParticipationState.WON, ParticipationState.VERIFIED_WON, ParticipationState.LOST, ParticipationState.VERIFIED_LOST, ParticipationState.RESULT_UNAVAILABLE)),
        Map.entry(ParticipationState.DRAW_ENTRY_VERIFIED, Set.of(ParticipationState.DRAW_COMPLETED, ParticipationState.WON, ParticipationState.VERIFIED_WON, ParticipationState.LOST, ParticipationState.VERIFIED_LOST, ParticipationState.RESULT_UNAVAILABLE)),
        Map.entry(ParticipationState.ELIGIBILITY_UNVERIFIED, Set.of(ParticipationState.DRAW_COMPLETED, ParticipationState.WON, ParticipationState.VERIFIED_WON, ParticipationState.LOST, ParticipationState.VERIFIED_LOST, ParticipationState.RESULT_UNAVAILABLE)),
        Map.entry(ParticipationState.DRAW_COMPLETED, Set.of(ParticipationState.WON, ParticipationState.VERIFIED_WON, ParticipationState.LOST, ParticipationState.VERIFIED_LOST, ParticipationState.RESULT_UNAVAILABLE)),
        Map.entry(ParticipationState.WON, Set.of(ParticipationState.REWARD_CREDIT_VERIFIED)),
        Map.entry(ParticipationState.VERIFIED_WON, Set.of(ParticipationState.REWARD_CREDIT_VERIFIED)),
        Map.entry(ParticipationState.LOST, Set.of()),
        Map.entry(ParticipationState.VERIFIED_LOST, Set.of()),
        Map.entry(ParticipationState.RESULT_UNAVAILABLE, Set.of()),
        Map.entry(ParticipationState.REWARD_CREDIT_VERIFIED, Set.of())
    );

    private final String accountId;
    private final String eventId;
    private final String roomId;
    private final String operationId;
    private volatile ParticipationState state;
    private volatile String timestamp;
    private volatile String confirmationSource;
    private volatile String detail;

    // V72 Granular Request & Transmission Tracking
    private volatile boolean requestPrepared = false;
    private volatile boolean requestTransmitted = false;
    private volatile String requestTransmissionMode = "NONE"; // "NONE", "NOT_TRANSMITTED", "OFFICIAL_APP_REQUIRED", "TRANSMITTED", "UNSUPPORTED"
    private volatile String sanitizedCorrelationId = null;
    private volatile String trustedResponseEvidence = null;
    private volatile String failureReason = null;

    public ParticipationRecord(String accountId, String eventId, String roomId, String operationId, ParticipationState state, String confirmationSource, String detail) {
        this.accountId = accountId;
        this.eventId = eventId;
        this.roomId = roomId;
        this.operationId = operationId != null ? operationId : UUID.randomUUID().toString();
        this.state = state != null ? state : ParticipationState.PARTICIPATION_NOT_REQUESTED;
        this.timestamp = Instant.now().toString();
        this.confirmationSource = confirmationSource != null ? confirmationSource : "NONE";
        this.detail = detail != null ? detail : "";
        this.sanitizedCorrelationId = "op_" + (this.operationId.length() > 8 ? this.operationId.substring(0, 8) : this.operationId);
    }

    public static ParticipationRecord initialUnentered(String accountId, String eventId, String roomId) {
        return new ParticipationRecord(
            accountId,
            eventId,
            roomId,
            UUID.randomUUID().toString(),
            ParticipationState.PARTICIPATION_NOT_REQUESTED,
            "LOCAL_DEFAULT",
            "Account eligible/ready but participation not yet requested by user"
        );
    }

    public static ParticipationRecord unauthenticated(String accountId, String eventId, String roomId) {
        return new ParticipationRecord(
            accountId,
            eventId,
            roomId,
            UUID.randomUUID().toString(),
            ParticipationState.NOT_AUTHORIZED,
            "UPSTREAM_AUTH_GATEWAY",
            "Account has no active verified mobile Linkd session"
        );
    }

    public synchronized boolean advanceTo(ParticipationState nextState, String source, String newDetail) {
        if (nextState == null) return false;
        Set<ParticipationState> allowed = ALLOWED_ADVANCES.get(this.state);
        if (allowed == null || !allowed.contains(nextState)) {
            return false;
        }
        this.state = nextState;
        this.timestamp = Instant.now().toString();
        if (source != null) this.confirmationSource = source;
        if (newDetail != null) this.detail = newDetail;
        return true;
    }

    public String getAccountId() { return accountId; }
    public String getEventId() { return eventId; }
    public String getRoomId() { return roomId; }
    public String getOperationId() { return operationId; }
    public ParticipationState getState() { return state; }
    public String getTimestamp() { return timestamp; }
    public long getTimestampMillis() {
        try {
            return Instant.parse(timestamp).toEpochMilli();
        } catch (Exception e) {
            return 0L;
        }
    }
    public String getConfirmationSource() { return confirmationSource; }
    public String getDetail() { return detail; }

    public boolean isRequestPrepared() { return requestPrepared; }
    public void setRequestPrepared(boolean requestPrepared) { this.requestPrepared = requestPrepared; }

    public boolean isRequestTransmitted() { return requestTransmitted; }
    public void setRequestTransmitted(boolean requestTransmitted) { this.requestTransmitted = requestTransmitted; }

    public String getRequestTransmissionMode() { return requestTransmissionMode; }
    public void setRequestTransmissionMode(String mode) { this.requestTransmissionMode = mode; }

    public String getSanitizedCorrelationId() { return sanitizedCorrelationId; }
    public void setSanitizedCorrelationId(String id) { this.sanitizedCorrelationId = id; }

    public String getTrustedResponseEvidence() { return trustedResponseEvidence; }
    public void setTrustedResponseEvidence(String evidence) { this.trustedResponseEvidence = evidence; }

    public String getFailureReason() { return failureReason; }
    public void setFailureReason(String failureReason) { this.failureReason = failureReason; }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("accountId", accountId);
        map.put("eventId", eventId);
        map.put("actId", eventId);
        map.put("roomId", roomId);
        map.put("operationId", operationId);
        map.put("state", state.name());
        map.put("timestamp", timestamp);
        map.put("confirmationSource", confirmationSource);
        map.put("detail", detail);
        map.put("requestPrepared", requestPrepared);
        map.put("requestTransmitted", requestTransmitted);
        map.put("requestTransmissionMode", requestTransmissionMode);
        map.put("sanitizedCorrelationId", sanitizedCorrelationId != null ? sanitizedCorrelationId : operationId);
        map.put("trustedResponseEvidence", trustedResponseEvidence != null ? trustedResponseEvidence : confirmationSource);
        map.put("failureReason", failureReason);
        return map;
    }
}
