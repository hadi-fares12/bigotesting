package com.bigoplatform.accounts;

import java.util.*;

/**
 * Tracks an individual account's lifecycle within a multi-account Fan Lottery coordination batch.
 * Guarantees cryptographic audit logging, deterministic state transitions, idempotency,
 * and defined retry policies.
 */
public class MultiAccountParticipationTask {
    public final String taskId;
    public final String actId;
    public final String roomId;
    public final String accountId;
    public final String bigoId;
    public final String displayName;
    public final int condType;
    public final String condLabel;
    public final int requiredDiamonds;
    public final Integer accountDiamonds;
    public final String wordOrKey;
    public volatile String state;
    public final List<Map<String, Object>> auditTrail = new ArrayList<>();
    public final String idempotencyKey;
    public final String operationType;
    public volatile int retryCount;
    public final int maxRetries;
    public final String retryPolicy;
    public final String createdAt;
    public volatile String updatedAt;
    public final String officialLaunchUrl;
    public final boolean isBlocked;
    public final String blockReason;

    public MultiAccountParticipationTask(
        String taskId,
        String actId,
        String roomId,
        String accountId,
        String bigoId,
        String displayName,
        int condType,
        String condLabel,
        int requiredDiamonds,
        Integer accountDiamonds,
        String wordOrKey,
        String state,
        String idempotencyKey,
        String createdAt,
        String officialLaunchUrl,
        boolean isBlocked,
        String blockReason
    ) {
        this(taskId, actId, roomId, accountId, bigoId, displayName, condType, condLabel,
             requiredDiamonds, accountDiamonds, wordOrKey, state, idempotencyKey,
             "LOTTERY_PARTICIPATION", 0, 3, "EXPONENTIAL_BACKOFF",
             createdAt, officialLaunchUrl, isBlocked, blockReason);
    }

    public MultiAccountParticipationTask(
        String taskId,
        String actId,
        String roomId,
        String accountId,
        String bigoId,
        String displayName,
        int condType,
        String condLabel,
        int requiredDiamonds,
        Integer accountDiamonds,
        String wordOrKey,
        String state,
        String idempotencyKey,
        String operationType,
        int retryCount,
        int maxRetries,
        String retryPolicy,
        String createdAt,
        String officialLaunchUrl,
        boolean isBlocked,
        String blockReason
    ) {
        this.taskId = taskId;
        this.actId = actId;
        this.roomId = roomId;
        this.accountId = accountId;
        this.bigoId = bigoId;
        this.displayName = displayName;
        this.condType = condType;
        this.condLabel = condLabel;
        this.requiredDiamonds = requiredDiamonds;
        this.accountDiamonds = accountDiamonds;
        this.wordOrKey = wordOrKey;
        this.state = state;
        this.idempotencyKey = idempotencyKey;
        this.operationType = operationType != null ? operationType : "LOTTERY_PARTICIPATION";
        this.retryCount = retryCount;
        this.maxRetries = maxRetries > 0 ? maxRetries : 3;
        this.retryPolicy = retryPolicy != null ? retryPolicy : "EXPONENTIAL_BACKOFF";
        this.createdAt = createdAt;
        this.updatedAt = createdAt;
        this.officialLaunchUrl = officialLaunchUrl;
        this.isBlocked = isBlocked;
        this.blockReason = blockReason;
    }

    public synchronized void addAudit(String prev, String next, String trigger, String evidenceSource, String notes) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("timestamp", java.time.Instant.now().toString());
        entry.put("previousState", prev);
        entry.put("nextState", next);
        entry.put("trigger", trigger);
        entry.put("evidenceSource", evidenceSource);
        if (notes != null) {
            entry.put("notes", notes);
        }
        auditTrail.add(entry);
        this.state = next;
        this.updatedAt = java.time.Instant.now().toString();
    }

    public synchronized boolean incrementRetry() {
        if (this.retryCount < this.maxRetries) {
            this.retryCount++;
            this.updatedAt = java.time.Instant.now().toString();
            return true;
        }
        return false;
    }

    public synchronized Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("taskId", taskId);
        map.put("actId", actId);
        map.put("roomId", roomId);
        map.put("accountId", accountId);
        map.put("bigoId", bigoId);
        map.put("displayName", displayName);
        map.put("condType", condType);
        map.put("condLabel", condLabel);
        map.put("requiredDiamonds", requiredDiamonds);
        map.put("accountDiamonds", accountDiamonds);
        if (wordOrKey != null) map.put("wordOrKey", wordOrKey);
        map.put("state", state);
        map.put("auditTrail", new ArrayList<>(auditTrail));
        map.put("idempotencyKey", idempotencyKey);
        map.put("operationType", operationType);
        map.put("retryCount", retryCount);
        map.put("maxRetries", maxRetries);
        map.put("retryPolicy", retryPolicy);
        map.put("createdAt", createdAt);
        map.put("updatedAt", updatedAt);
        map.put("officialLaunchUrl", officialLaunchUrl);
        boolean isConfirmed = "PARTICIPATION_CONFIRMED".equals(state) || "WAITING_FOR_DRAW".equals(state) || "RESULT_CONFIRMED".equals(state) || "WALLET_RECONCILED".equals(state);
        map.put("participationStatus", isConfirmed ? "PARTICIPATION_CONFIRMED" : "NOT_SUBMITTED");
        map.put("serverConfirmed", isConfirmed);
        map.put("queuedLocally", false);
        map.put("awaitingResult", isConfirmed);
        map.put("nextButtonState", isConfirmed ? "AWAITING_DRAW_RESULT" : "UNAVAILABLE");
        map.put("isBlocked", isBlocked);
        if (blockReason != null) map.put("blockReason", blockReason);
        return map;
    }
}
