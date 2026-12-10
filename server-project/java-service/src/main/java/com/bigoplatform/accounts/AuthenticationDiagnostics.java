package com.bigoplatform.accounts;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/**
 * Explicit authentication diagnostics ledger for BIGO LIVE mobile authentication.
 * Rigorously differentiates local prerequisite checks from network errors and authoritative remote server rejections.
 * Secrets, tokens, and raw credentials are NEVER logged.
 */
public class AuthenticationDiagnostics {

    public enum StageName {
        INPUT_VALIDATED("Input Validated", "Sanitization and format check of phone/password inputs"),
        CREDENTIALS_ACCEPTED_LOCALLY("Credentials Accepted Locally", "Credentials securely vaulted with AES-GCM encryption and PBKDF2"),
        AUTHENTICATION_PREPARED("Authentication Prepared", "Protocol payload and native password hashing via PwEncryptUtil (libencrypt.so)"),
        SALT_REQUEST_SUBMITTED("Salt Request Submitted", "Dispatched PCS_GetSalt (URI 260609) to upstream gateway"),
        SALT_RESPONSE_RECEIVED("Salt Response Received", "Binary salt response packet received from upstream gateway"),
        LOGIN_REQUEST_SUBMITTED("Login Request Submitted", "Dispatched PCS_LoginLbs (URI 512257) to upstream gateway"),
        LOGIN_RESPONSE_RECEIVED("Login Response Received", "Binary login response packet received from upstream gateway"),
        LBS_AUTHENTICATED("LBS Authenticated", "Authoritative LBS credentials accepted with status 200/0; UID and Linkd server list issued"),
        LINKD_AUTHENTICATED("Linkd Authenticated", "Authoritative IM Linkd session established and verified"),
        DIRECTORY_AUTHORIZED("Directory Authorized", "Upstream permission granted to retrieve global Fan Lottery directory"),
        PARTICIPATION_AUTHORIZED("Participation Authorized", "Upstream permission confirmed to enter active room Fan Lottery"),
        MOBILE_AUTHENTICATED("Mobile Authenticated", "Authoritative session accepted with status 200/0"),
        VERIFICATION_REQUIRED("Verification Required", "Upstream challenge (SMS OTP, slider CAPTCHA, or device confirmation) required"),
        AUTHENTICATION_REJECTED("Authentication Rejected", "Upstream server returned error code or rejected credentials"),
        TRANSPORT_FAILURE("Transport Failure", "Network transport error (timeout, closed connection, or connection failure)"),
        EXTERNAL_AUTHORIZATION_UNAVAILABLE("External Authorization Unavailable", "Local prerequisite unmet in standalone runtime"),
        AUTHORIZED_REQUEST_SUBMITTED("Authorized Request Submitted", "Packet dispatched to upstream LBS/Linkd gateway over authorized transport"),
        SERVER_RESPONSE_RECEIVED("Server Response Received", "Binary response packet received from upstream gateway");

        private final String label;
        private final String description;

        StageName(String label, String description) {
            this.label = label;
            this.description = description;
        }

        public String getLabel() { return label; }
        public String getDescription() { return description; }
    }

    public enum StageStatus {
        SUCCESS,
        FAILED,
        BLOCKED_LOCAL,
        UPSTREAM_REJECTED,
        CONNECTION_FAILED,
        CONNECTION_TIMEOUT,
        REMOTE_CONNECTION_CLOSED,
        RESPONSE_TIMEOUT,
        INVALID_RESPONSE,
        SERVER_REJECTED,
        SKIPPED,
        PENDING,
        /**
         * V130: The residential proxy provider refused the HTTP CONNECT tunnel for the
         * destination (it permits only ports 80/443), and the direct fallback is disabled.
         * No packet was dispatched upstream.
         */
        FAILED_PROXY_BLOCK
    }

    public enum StageSource {
        LOCAL_ENGINE,
        REMOTE_GATEWAY
    }

    public static String redactSalt(String salt) {
        if (salt == null || salt.trim().isEmpty()) {
            return "NONE";
        }
        String clean = salt.trim();
        if (clean.length() <= 8) {
            return "**** (redacted)";
        }
        return clean.substring(0, 4) + "****" + clean.substring(clean.length() - 4) + " (redacted " + clean.length() + " chars)";
    }

    public static class DiagnosticStage {
        private final StageName stage;
        private final boolean occurred;
        private final StageStatus status;
        private final StageSource source;
        private final String detail;
        private final long startEpochMs;
        private final long completedEpochMs;
        private final long durationMs;

        public DiagnosticStage(StageName stage, boolean occurred, StageStatus status, StageSource source, String detail) {
            this(stage, occurred, status, source, detail, System.currentTimeMillis(), System.currentTimeMillis(), 0L);
        }

        public DiagnosticStage(StageName stage, boolean occurred, StageStatus status, StageSource source, String detail,
                               long startEpochMs, long completedEpochMs, long durationMs) {
            this.stage = stage;
            this.occurred = occurred;
            this.status = status;
            this.source = source;
            this.detail = detail != null ? detail : "";
            this.startEpochMs = startEpochMs > 0 ? startEpochMs : System.currentTimeMillis();
            this.completedEpochMs = completedEpochMs >= this.startEpochMs ? completedEpochMs : this.startEpochMs;
            this.durationMs = Math.max(0, durationMs);
        }

        public StageName getStage() { return stage; }
        public boolean hasOccurred() { return occurred; }
        public StageStatus getStatus() { return status; }
        public StageSource getSource() { return source; }
        public String getDetail() { return detail; }
        public long getStartEpochMs() { return startEpochMs; }
        public long getCompletedEpochMs() { return completedEpochMs; }
        public long getDurationMs() { return durationMs; }
        public long getTimestamp() { return completedEpochMs; }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("stage", stage.name());
            map.put("label", stage.getLabel());
            map.put("occurred", occurred);
            map.put("status", status.name());
            map.put("source", source.name());
            map.put("detail", detail);
            map.put("startedAt", Instant.ofEpochMilli(startEpochMs).toString());
            map.put("completedAt", Instant.ofEpochMilli(completedEpochMs).toString());
            map.put("durationMs", durationMs);
            map.put("timestamp", Instant.ofEpochMilli(completedEpochMs).toString());
            return map;
        }
    }

    public static class AccountAuthReport {
        private final String localAccountId;
        private final String maskedPhone;
        private final String claimedBigoId;
        private final String attemptId;
        private final long startedAt;
        private final long startNano;
        private volatile long completedAt;
        private volatile long completedNano;
        private volatile long durationMs;
        private volatile AuthenticationState finalState;
        private volatile String limitationReason;
        private volatile StageSource failureSource;
        private final List<DiagnosticStage> stages = new CopyOnWriteArrayList<>();

        public AccountAuthReport(String localAccountId, String maskedPhone, String claimedBigoId, String attemptId) {
            this.localAccountId = localAccountId;
            this.maskedPhone = maskedPhone;
            this.claimedBigoId = claimedBigoId != null ? claimedBigoId : "";
            this.attemptId = attemptId;
            this.startedAt = System.currentTimeMillis();
            this.startNano = System.nanoTime();
            this.finalState = AuthenticationState.AUTHENTICATION_IN_PROGRESS;
            this.failureSource = StageSource.LOCAL_ENGINE;
        }

        public void recordStage(StageName stage, boolean occurred, StageStatus status, StageSource source, String detail) {
            stages.add(new DiagnosticStage(stage, occurred, status, source, detail));
        }

        public void recordStage(StageName stage, boolean occurred, StageStatus status, StageSource source, String detail,
                                long startEpochMs, long completedEpochMs, long stageDurationMs) {
            stages.add(new DiagnosticStage(stage, occurred, status, source, detail, startEpochMs, completedEpochMs, stageDurationMs));
        }

        public void complete(AuthenticationState state, StageSource source, String reason) {
            this.completedNano = System.nanoTime();
            this.completedAt = System.currentTimeMillis();
            this.durationMs = Math.max(0, (completedNano - startNano) / 1_000_000L);
            this.finalState = state;
            this.failureSource = source;
            this.limitationReason = reason;
        }

        public String getLocalAccountId() { return localAccountId; }
        public String getMaskedPhone() { return maskedPhone; }
        public String getClaimedBigoId() { return claimedBigoId; }
        public String getAttemptId() { return attemptId; }
        public AuthenticationState getFinalState() { return finalState; }
        public StageSource getFailureSource() { return failureSource; }
        public String getLimitationReason() { return limitationReason; }
        public List<DiagnosticStage> getStages() { return Collections.unmodifiableList(stages); }
        public long getStartedAt() { return startedAt; }
        public long getCompletedAt() { return completedAt; }
        public long getDurationMs() { return durationMs; }

        public boolean isUpstreamServerFailure() {
            return failureSource == StageSource.REMOTE_GATEWAY;
        }

        public boolean isLocalPrerequisiteFailure() {
            return failureSource == StageSource.LOCAL_ENGINE;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("localAccountId", localAccountId);
            map.put("maskedPhone", maskedPhone);
            map.put("claimedBigoId", claimedBigoId);
            map.put("attemptId", attemptId);
            map.put("finalState", finalState != null ? finalState.name() : "UNKNOWN");
            map.put("finalStateDescription", finalState != null ? finalState.getDescription() : "");
            map.put("failureSource", failureSource != null ? failureSource.name() : "LOCAL_ENGINE");
            map.put("isUpstreamServerFailure", isUpstreamServerFailure());
            map.put("isLocalPrerequisiteFailure", isLocalPrerequisiteFailure());
            map.put("limitationReason", limitationReason != null ? limitationReason : "None");
            map.put("startedAt", Instant.ofEpochMilli(startedAt).toString());
            map.put("completedAt", completedAt > 0 ? Instant.ofEpochMilli(completedAt).toString() : null);
            long dur = completedAt > 0 ? durationMs : Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);
            map.put("durationMs", dur);

            List<Map<String, Object>> stageList = new ArrayList<>();
            for (DiagnosticStage s : stages) {
                stageList.add(s.toMap());
            }
            map.put("stages", stageList);
            return map;
        }
    }

    private final Map<String, AccountAuthReport> latestReports = new ConcurrentHashMap<>();
    private final List<AccountAuthReport> history = new CopyOnWriteArrayList<>();
    private final int maxHistory = 100;

    public AccountAuthReport startAttempt(String localAccountId, String maskedPhone) {
        return startAttempt(localAccountId, maskedPhone, "");
    }

    public AccountAuthReport startAttempt(String localAccountId, String maskedPhone, String claimedBigoId) {
        String attemptId = "auth_att_" + System.currentTimeMillis() + "_" + UUID.randomUUID().toString().substring(0, 6);
        AccountAuthReport report = new AccountAuthReport(localAccountId, maskedPhone, claimedBigoId, attemptId);
        latestReports.put(localAccountId, report);
        history.add(report);
        if (history.size() > maxHistory) {
            history.remove(0);
        }
        return report;
    }

    public AccountAuthReport getLatestReport(String localAccountId) {
        return localAccountId != null ? latestReports.get(localAccountId) : null;
    }

    public List<AccountAuthReport> getAllReports() {
        return Collections.unmodifiableList(history);
    }

    public Map<String, Object> toDiagnosticSummary() {
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalAttempts", history.size());
        List<Map<String, Object>> list = new ArrayList<>();
        for (AccountAuthReport r : latestReports.values()) {
            list.add(r.toMap());
        }
        summary.put("activeReports", list);
        return summary;
    }
}
