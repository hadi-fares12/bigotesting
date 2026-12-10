package com.bigoplatform.lottery;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Represents a user-specified live room / broadcaster in "My Lottery Watchlist".
 * Prioritized in the permitted event monitoring workflow.
 */
public class WatchedRoom {
    private final String roomId;
    private final String broadcasterId;
    private final String broadcasterName;
    private final String notes;
    private volatile boolean monitoringEnabled;
    private volatile boolean notificationsEnabled;
    private volatile String monitoringStatus; // "MONITORING", "CONNECTING", "IDLE", "OFFLINE", "FAILED"
    private volatile String lastObservedEventId;
    private volatile String lastObservedPrize;
    private volatile int lastObservedCountdown;
    private volatile long lastObservedAt;
    private final long addedAt;
    private volatile int packetsReceived;
    private volatile int lotteryNotificationsReceived;
    private volatile int parsingErrors;
    private volatile String monitoringLimitation;
    private volatile String verificationResult;

    public WatchedRoom(String roomId, String broadcasterId, String broadcasterName, String notes) {
        this(
            roomId != null && !roomId.trim().isEmpty() ? roomId.trim() : (broadcasterId != null ? broadcasterId.trim() : "0"),
            broadcasterId != null && !broadcasterId.trim().isEmpty() ? broadcasterId.trim() : (roomId != null ? roomId.trim() : "0"),
            broadcasterName != null && !broadcasterName.trim().isEmpty() ? broadcasterName.trim() : ("Anchor_" + (broadcasterId != null ? broadcasterId : roomId)),
            notes != null ? notes.trim() : "",
            true, // monitoringEnabled by default
            true, // notificationsEnabled by default
            "CONNECTING",
            null,
            null,
            0,
            0L,
            System.currentTimeMillis()
        );
    }

    public WatchedRoom(
        String roomId,
        String broadcasterId,
        String broadcasterName,
        String notes,
        boolean monitoringEnabled,
        boolean notificationsEnabled,
        String monitoringStatus,
        String lastObservedEventId,
        String lastObservedPrize,
        int lastObservedCountdown,
        long lastObservedAt,
        long addedAt
    ) {
        this.roomId = roomId != null ? roomId : "0";
        this.broadcasterId = broadcasterId != null ? broadcasterId : "0";
        this.broadcasterName = broadcasterName != null ? broadcasterName : ("Anchor_" + this.broadcasterId);
        this.notes = notes != null ? notes : "";
        this.monitoringEnabled = monitoringEnabled;
        this.notificationsEnabled = notificationsEnabled;
        this.monitoringStatus = monitoringStatus != null ? monitoringStatus : "IDLE";
        this.lastObservedEventId = lastObservedEventId;
        this.lastObservedPrize = lastObservedPrize;
        this.lastObservedCountdown = lastObservedCountdown;
        this.lastObservedAt = lastObservedAt;
        this.addedAt = addedAt > 0 ? addedAt : System.currentTimeMillis();
        this.packetsReceived = 0;
        this.lotteryNotificationsReceived = 0;
        this.parsingErrors = 0;
        this.monitoringLimitation = "Mobile Linkd TCP RPC (PCS_RoomLotteryGetActListReq) is gated by TEE hardware attestation (libanti.so). Monitoring active over public WebSocket.";
        this.verificationResult = "PENDING_OBSERVATION";
    }

    public static WatchedRoom fromMap(Map<String, Object> map) {
        if (map == null) return null;
        String roomId = String.valueOf(map.getOrDefault("roomId", "0"));
        String broadcasterId = String.valueOf(map.getOrDefault("broadcasterId", "0"));
        String broadcasterName = String.valueOf(map.getOrDefault("broadcasterName", "Anchor_" + broadcasterId));
        String notes = String.valueOf(map.getOrDefault("notes", ""));
        boolean monitoringEnabled = Boolean.TRUE.equals(map.get("monitoringEnabled"));
        boolean notificationsEnabled = Boolean.TRUE.equals(map.get("notificationsEnabled"));
        String monitoringStatus = String.valueOf(map.getOrDefault("monitoringStatus", "IDLE"));
        String lastObservedEventId = map.get("lastObservedEventId") != null ? String.valueOf(map.get("lastObservedEventId")) : null;
        String lastObservedPrize = map.get("lastObservedPrize") != null ? String.valueOf(map.get("lastObservedPrize")) : null;
        int lastObservedCountdown = 0;
        if (map.get("lastObservedCountdown") instanceof Number n) {
            lastObservedCountdown = n.intValue();
        }
        long lastObservedAt = 0L;
        if (map.get("lastObservedAtTimestamp") instanceof Number n) {
            lastObservedAt = n.longValue();
        }
        long addedAt = System.currentTimeMillis();
        if (map.get("addedAtTimestamp") instanceof Number n) {
            addedAt = n.longValue();
        }
        WatchedRoom room = new WatchedRoom(
            roomId, broadcasterId, broadcasterName, notes,
            monitoringEnabled, notificationsEnabled, monitoringStatus,
            lastObservedEventId, lastObservedPrize, lastObservedCountdown,
            lastObservedAt, addedAt
        );
        if (map.get("packetsReceived") instanceof Number n) {
            room.setPacketsReceived(n.intValue());
        }
        if (map.get("lotteryNotificationsReceived") instanceof Number n) {
            room.setLotteryNotificationsReceived(n.intValue());
        }
        if (map.get("parsingErrors") instanceof Number n) {
            room.setParsingErrors(n.intValue());
        }
        if (map.containsKey("monitoringLimitation")) {
            room.setMonitoringLimitation(String.valueOf(map.get("monitoringLimitation")));
        }
        if (map.containsKey("verificationResult")) {
            room.setVerificationResult(String.valueOf(map.get("verificationResult")));
        }
        return room;
    }

    public String getRoomId() { return roomId; }
    public String getBroadcasterId() { return broadcasterId; }
    public String getBroadcasterName() { return broadcasterName; }
    public String getNotes() { return notes; }
    public boolean isMonitoringEnabled() { return monitoringEnabled; }
    public void setMonitoringEnabled(boolean monitoringEnabled) { this.monitoringEnabled = monitoringEnabled; }
    public boolean isNotificationsEnabled() { return notificationsEnabled; }
    public void setNotificationsEnabled(boolean notificationsEnabled) { this.notificationsEnabled = notificationsEnabled; }
    public String getMonitoringStatus() { return monitoringStatus; }
    public void setMonitoringStatus(String monitoringStatus) { this.monitoringStatus = monitoringStatus; }
    public String getLastObservedEventId() { return lastObservedEventId; }
    public String getLastObservedPrize() { return lastObservedPrize; }
    public int getLastObservedCountdown() { return lastObservedCountdown; }
    public long getLastObservedAt() { return lastObservedAt; }
    public long getAddedAt() { return addedAt; }

    public String getOfficialRoomUrl() {
        return "https://www.bigolive.tv/" + (broadcasterId != null && !broadcasterId.isEmpty() ? broadcasterId : roomId);
    }

    public String getOfficialDeepLink() {
        return "bigolive://room/" + roomId;
    }

    public void recordObservedEvent(String eventId, String prize, int countdown) {
        this.lastObservedEventId = eventId;
        this.lastObservedPrize = prize;
        this.lastObservedCountdown = countdown;
        this.lastObservedAt = System.currentTimeMillis();
        this.monitoringStatus = "MONITORING";
    }

    public int getPacketsReceived() { return packetsReceived; }
    public void setPacketsReceived(int packetsReceived) { this.packetsReceived = packetsReceived; }
    public int getLotteryNotificationsReceived() { return lotteryNotificationsReceived; }
    public void setLotteryNotificationsReceived(int count) { this.lotteryNotificationsReceived = count; }
    public int getParsingErrors() { return parsingErrors; }
    public void setParsingErrors(int errors) { this.parsingErrors = errors; }
    public String getMonitoringLimitation() { return monitoringLimitation; }
    public void setMonitoringLimitation(String limitation) { this.monitoringLimitation = limitation; }
    public String getVerificationResult() { return verificationResult; }
    public void setVerificationResult(String result) { this.verificationResult = result; }

    public void updateDiagnostics(int packets, int lotteryNotifs, int errors, String limitation, String verResult) {
        this.packetsReceived = packets;
        this.lotteryNotificationsReceived = lotteryNotifs;
        this.parsingErrors = errors;
        if (limitation != null) this.monitoringLimitation = limitation;
        if (verResult != null) this.verificationResult = verResult;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("roomId", roomId);
        map.put("broadcasterId", broadcasterId);
        map.put("anchorUid", broadcasterId);
        map.put("broadcasterName", broadcasterName);
        map.put("notes", notes);
        map.put("monitoringEnabled", monitoringEnabled);
        map.put("notificationsEnabled", notificationsEnabled);
        map.put("monitoringStatus", monitoringStatus);
        map.put("lastObservedEventId", lastObservedEventId);
        map.put("lastObservedPrize", lastObservedPrize);
        map.put("lastObservedCountdown", lastObservedCountdown);
        map.put("lastObservedAt", lastObservedAt > 0 ? Instant.ofEpochMilli(lastObservedAt).toString() : null);
        map.put("lastObservedAtTimestamp", lastObservedAt);
        map.put("packetsReceived", packetsReceived);
        map.put("lotteryNotificationsReceived", lotteryNotificationsReceived);
        map.put("parsingErrors", parsingErrors);
        map.put("monitoringLimitation", monitoringLimitation != null ? monitoringLimitation : "Authorized WebSocket stream (wss://wss.bigolive.tv/live/official/web)");
        map.put("sourceProvenance", "Authorized WebSocket stream (wss://wss.bigolive.tv/live/official/web) + Mobile Linkd Gateway (URI 479727)");
        map.put("verificationResult", verificationResult != null ? verificationResult : "NO_MATCHING_EVENT_OBSERVED");
        map.put("officialRoomUrl", getOfficialRoomUrl());
        map.put("officialDeepLink", getOfficialDeepLink());
        map.put("addedAt", Instant.ofEpochMilli(addedAt).toString());
        map.put("addedAtTimestamp", addedAt);
        return map;
    }
}
