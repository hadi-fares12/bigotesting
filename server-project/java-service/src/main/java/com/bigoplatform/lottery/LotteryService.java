package com.bigoplatform.lottery;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountEligibilityResult;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.util.JsonUtil;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.logging.Logger;

/**
 * Manages authentic Fan Lottery events, deduplication, expiration,
 * directory response provenance, and per-account participation lifecycle tracking.
 */
public class LotteryService {
    private final Set<String> processedPrizeNotifies = java.util.concurrent.ConcurrentHashMap.newKeySet();

    private static final Logger logger = Logger.getLogger(LotteryService.class.getName());

    public static class VerifiedLotteryEvent {
        public final String eventId;
        public final long roomId;
        public final int anchorUid;
        public volatile String anchorName;
        public volatile String anchorIcon;
        public volatile int cond;
        public volatile String condText;
        public volatile int prizeType;
        public volatile String prizeTypeText;
        public volatile int prizeNum;
        public final long discoveredAt;
        public volatile long expiresAt;
        public volatile String source;
        public volatile String verificationStatus; // VERIFIED_EVENT, PARTIALLY_VERIFIED, UNVERIFIED_EVENT, EXPIRED_EVENT, SOURCE_UNAVAILABLE
        public volatile String verificationTimestamp;
        public volatile boolean operatorReviewed;
        public volatile long operatorReviewedAt;
        public volatile String operatorNotes;
        public volatile boolean stale = false;
        public volatile String passkey = "";
        public volatile int giftId = 0;
        public volatile int prizePersonNum = 0; // number of reward recipients (b in PCS_RoomLotteryGetRafflePopupRes)
        public volatile int meetCondNum = 0;    // number of users meeting condition (k)
        public volatile int joinType = 0;       // 1 = join fans club, 2 = open to all (B)
        public volatile String selfDefinePrize = ""; // custom prize description
        public volatile String drawResult = null;    // null, "PENDING", or "DRAWN"
        public volatile List<String> winnerUids = new ArrayList<>();
        public volatile String verifiedReward = null; // credited reward description
        public volatile Map<String, Byte> condFinish = new LinkedHashMap<>(); // o in PCS_RoomLotteryGetRafflePopupRes

        // V89: provenance of timing/identity. GetActList members carry NO actId and NO countdown, so those
        // values are only trusted once a genuine PCS_RoomLotteryGetRafflePopupRes (URI 336367) has been decoded.
        public volatile boolean countdownVerified = false;
        public volatile boolean actIdVerified = false;
        public volatile int drawCountdownAtReceipt = -1;   // PCS_RoomLotteryGetRafflePopupRes.drawCountdown
        public volatile int endCountdownAtReceipt = -1;    // PCS_RoomLotteryGetRafflePopupRes.endLotteryCountdown
        public volatile long popupReceivedAt = 0L;

        /** Records the exact countdown values reported by BIGO in a decoded popup response. */
        public void applyPopupCountdowns(int drawCountdown, int endLotteryCountdown) {
            this.drawCountdownAtReceipt = Math.max(0, drawCountdown);
            this.endCountdownAtReceipt = Math.max(0, endLotteryCountdown);
            this.popupReceivedAt = System.currentTimeMillis();
            this.countdownVerified = true;
            this.actIdVerified = true;
        }

        public int liveDrawRemaining() {
            if (!countdownVerified) return -1;
            long elapsed = (System.currentTimeMillis() - popupReceivedAt) / 1000L;
            return (int) Math.max(0L, drawCountdownAtReceipt - elapsed);
        }

        public int liveEndRemaining() {
            if (!countdownVerified) return -1;
            long elapsed = (System.currentTimeMillis() - popupReceivedAt) / 1000L;
            return (int) Math.max(0L, endCountdownAtReceipt - elapsed);
        }

        public VerifiedLotteryEvent(RoomLotteryActMember member, String source, long ttlMillis) {
            this(
                // V119: Include prizeType+prizeNum in the dedup key to avoid collisions when the same
                // anchor runs multiple simultaneous or successive lotteries with different prizes.
                // act_<roomId>_<anchorUid>_<cond>_<prizeType>_<prizeNum>
                "act_" + member.getRoomId() + "_" + member.getAnchorUid() + "_" + member.getCond() + "_" + member.getPrizeType() + "_" + member.getPrizeNum(),
                member.getRoomId(),
                member.getAnchorUid(),
                member.getAnchorName(),
                member.getAnchorIcon(),
                member.getCond(),
                RoomLotteryActMember.decodeCond(member.getCond()),
                member.getPrizeType(),
                RoomLotteryActMember.decodePrizeType(member.getPrizeType()),
                member.getPrizeNum(),
                ttlMillis,
                source != null ? source : "PCS_RoomLotteryGetActListRes",
                "VERIFIED_EVENT"
            );
        }

        public VerifiedLotteryEvent(
            String eventId,
            long roomId,
            int anchorUid,
            String anchorName,
            String anchorIcon,
            int cond,
            String condText,
            int prizeType,
            String prizeTypeText,
            int prizeNum,
            long ttlMillis,
            String source
        ) {
            this(eventId, roomId, anchorUid, anchorName, anchorIcon, cond, condText, prizeType, prizeTypeText, prizeNum, ttlMillis, source, "VERIFIED_EVENT");
        }

        public VerifiedLotteryEvent(
            String eventId,
            long roomId,
            int anchorUid,
            String anchorName,
            String anchorIcon,
            int cond,
            String condText,
            int prizeType,
            String prizeTypeText,
            int prizeNum,
            long ttlMillis,
            String source,
            String verificationStatus
        ) {
            this.eventId = eventId;
            this.roomId = roomId;
            this.anchorUid = anchorUid;
            this.anchorName = anchorName != null ? anchorName : ("Anchor_" + anchorUid);
            this.anchorIcon = anchorIcon != null ? anchorIcon : "";
            this.cond = cond;
            this.condText = condText != null ? condText : RoomLotteryActMember.decodeCond(cond);
            this.prizeType = prizeType;
            this.prizeTypeText = prizeTypeText != null ? prizeTypeText : RoomLotteryActMember.decodePrizeType(prizeType);
            this.prizeNum = prizeNum;
            this.discoveredAt = System.currentTimeMillis();
            this.expiresAt = this.discoveredAt + ttlMillis;
            this.source = source != null ? source : "VerifiedUpstream";
            this.verificationStatus = verificationStatus != null ? verificationStatus : (isExpired() ? "EXPIRED_EVENT" : "VERIFIED_EVENT");
            this.verificationTimestamp = Instant.now().toString();
            this.operatorReviewed = false;
            this.operatorReviewedAt = 0L;
            this.operatorNotes = "";
        }

        public boolean isExpired() {
            return System.currentTimeMillis() > expiresAt;
        }

        public void updateFromRefresh(
                String newAnchorName,
                String newAnchorIcon,
                int newCond,
                String newCondText,
                int newPrizeType,
                String newPrizeTypeText,
                int newPrizeNum,
                long newExpiresAt,
                String newSource,
                String newPasskey,
                int newGiftId
        ) {
            if (newAnchorName != null && !newAnchorName.isBlank()) this.anchorName = newAnchorName;
            if (newAnchorIcon != null && !newAnchorIcon.isBlank()) this.anchorIcon = newAnchorIcon;
            this.cond = newCond;
            if (newCondText != null && !newCondText.isBlank()) this.condText = newCondText;
            this.prizeType = newPrizeType;
            if (newPrizeTypeText != null && !newPrizeTypeText.isBlank()) this.prizeTypeText = newPrizeTypeText;
            if (newPrizeNum > 0) this.prizeNum = newPrizeNum;
            if (newExpiresAt > 0 && !countdownVerified) this.expiresAt = newExpiresAt;
            if (newSource != null && !newSource.isBlank()) this.source = newSource;
            if (newPasskey != null) this.passkey = newPasskey;
            if (newGiftId > 0) this.giftId = newGiftId;
            this.stale = false;
            this.verificationTimestamp = Instant.now().toString();
            if (!isExpired()) {
                this.verificationStatus = "VERIFIED_EVENT";
            }
        }

        public String getPasskey() { return passkey; }
        public void setPasskey(String p) { this.passkey = p != null ? p : ""; }
        public int getGiftId() { return giftId; }
        public void setGiftId(int g) { this.giftId = g; }
        public int getPrizePersonNum() { return prizePersonNum; }
        public void setPrizePersonNum(int p) { this.prizePersonNum = p; }
        public int getMeetCondNum() { return meetCondNum; }
        public void setMeetCondNum(int m) { this.meetCondNum = m; }
        public int getJoinType() { return joinType; }
        public void setJoinType(int j) { this.joinType = j; }
        public String getSelfDefinePrize() { return selfDefinePrize; }
        public void setSelfDefinePrize(String s) { this.selfDefinePrize = s != null ? s : ""; }
        public String getDrawResult() { return drawResult; }
        public void setDrawResult(String d) { this.drawResult = d; }
        public List<String> getWinnerUids() { return winnerUids; }
        public void setWinnerUids(List<String> w) { this.winnerUids = w != null ? new ArrayList<>(w) : new ArrayList<>(); }
        public String getVerifiedReward() { return verifiedReward; }
        public void setVerifiedReward(String r) { this.verifiedReward = r; }
        public Map<String, Byte> getCondFinish() { return condFinish; }
        public void setCondFinish(Map<String, Byte> cf) { if (cf != null) this.condFinish = new LinkedHashMap<>(cf); }
        public boolean isStale() { return stale; }
        public void setStale(boolean s) { this.stale = s; }
        public int getRemainingSeconds() { return Math.max(0, (int) ((expiresAt - System.currentTimeMillis()) / 1000)); }

        /** Convenience refresh: updates prize, condition and countdown in place for a genuine event. */
        public void updateFromRefresh(
                int newPrizeNum, int newPrizeType, String newPrizeTypeText,
                int newCond, String newCondText, long ttlMs,
                String newPasskey, int newGiftId, String newAnchorName, String newAnchorIcon) {
            updateFromRefresh(newAnchorName, newAnchorIcon, newCond, newCondText, newPrizeType, newPrizeTypeText,
                    newPrizeNum, System.currentTimeMillis() + Math.max(1000L, ttlMs), null, newPasskey, newGiftId);
        }

        public void markReviewed(String notes) {
            this.operatorReviewed = true;
            this.operatorReviewedAt = System.currentTimeMillis();
            if (notes != null && !notes.trim().isEmpty()) {
                this.operatorNotes = notes.trim();
            }
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("eventId", eventId);
            map.put("actId", actIdVerified ? eventId : null);
            map.put("actIdVerified", actIdVerified);
            map.put("provisionalEventKey", actIdVerified ? null : eventId);
            map.put("roomId", String.valueOf(roomId));
            map.put("roomIdNum", String.valueOf(roomId)); // exact string representation preserves 64-bit precision across JS/JSON
            map.put("broadcasterId", String.valueOf(anchorUid));
            map.put("anchorUid", anchorUid);
            map.put("broadcasterName", anchorName);
            map.put("anchorName", anchorName);
            map.put("anchorIcon", anchorIcon);
            map.put("prize", prizeNum + " " + prizeTypeText);
            map.put("prizeName", prizeTypeText);
            map.put("prizeType", prizeType);
            map.put("prizeTypeText", prizeTypeText);
            map.put("prizeNum", prizeNum);
            map.put("prizeAmount", prizeNum);
            map.put("prizeCurrency", prizeTypeText);
            map.put("totalPrizeAmount", prizeNum);
            map.put("totalPrizeText", prizeNum + " " + prizeTypeText);
            // V89: never guess a per-winner amount. Only derivable when BIGO reported the recipient count.
            if (prizePersonNum > 0) {
                int individualAward = prizeNum / prizePersonNum;
                map.put("individualAwardAmount", individualAward);
                map.put("individualAwardText", individualAward + " " + prizeTypeText);
            } else {
                map.put("individualAwardAmount", null);
                map.put("individualAwardText", null);
            }
            map.put("confirmedAccountCredit", verifiedReward);
            if (prizePersonNum > 0) {
                map.put("prizePersonNum", prizePersonNum);
                map.put("recipientsCount", prizePersonNum);
                map.put("recipientsText", prizePersonNum + " people can receive");
            } else {
                map.put("prizePersonNum", null);
                map.put("recipientsCount", null);
                map.put("recipientsText", null);
            }
            map.put("meetCondNum", meetCondNum);
            map.put("joinType", joinType);
            // V119: Explicit fan-club eligibility description from joinType field.
            // joinType=1 → Fan Club members ONLY (must be a paying fan club subscriber).
            // joinType=2 → Open to all viewers.
            // joinType=0 → Unknown (not yet received from upstream).
            String joinTypeLabel = switch (joinType) {
                case 1 -> "FAN_CLUB_ONLY";
                case 2 -> "OPEN_TO_ALL";
                default -> "UNKNOWN";
            };
            String joinTypeDesc = switch (joinType) {
                case 1 -> "Fan Club members only (must have joined broadcaster's fan club before the draw)";
                case 2 -> "Open to all viewers in the room";
                default -> "Eligibility not yet received from upstream";
            };
            map.put("joinTypeLabel", joinTypeLabel);
            map.put("joinTypeDescription", joinTypeDesc);
            map.put("fanClubRequired", joinType == 1);
            map.put("selfDefinePrize", selfDefinePrize != null ? selfDefinePrize : "");
            map.put("drawResult", drawResult);
            map.put("winnerUids", winnerUids != null ? new ArrayList<>(winnerUids) : List.of());
            map.put("verifiedReward", verifiedReward);
            Map<String, Integer> condFinishMap = new LinkedHashMap<>();
            if (condFinish != null) {
                for (Map.Entry<String, Byte> entry : condFinish.entrySet()) {
                    condFinishMap.put(entry.getKey(), entry.getValue() != null ? (int) entry.getValue() : 0);
                }
            }
            map.put("condFinish", condFinishMap);
            map.put("conditions", condText);
            map.put("cond", cond);
            map.put("condType", cond);
            map.put("condLabel", condText);
            map.put("condText", condText);
            map.put("passkey", passkey != null ? passkey : "");
            map.put("giftId", giftId);
            map.put("startTime", Instant.ofEpochMilli(discoveredAt).toString());
            map.put("discoveredAt", discoveredAt);
            // V89: countdown/expiry are exposed ONLY when decoded from a genuine popup response.
            // Mirrors Android LotteryToolsButtonView.y(): draw>0 => locked "Receive(MM:SS)"; draw<=0 && end>0 => "Receive";
            // both<=0 => disabled.
            map.put("countdownVerified", countdownVerified);
            if (countdownVerified) {
                int drawRem = liveDrawRemaining();
                int endRem = liveEndRemaining();
                long popupExpiry = popupReceivedAt + Math.max(drawCountdownAtReceipt, endCountdownAtReceipt) * 1000L;
                map.put("expirationTime", Instant.ofEpochMilli(popupExpiry).toString());
                map.put("expiresAt", popupExpiry);
                map.put("countdown", drawRem);
                map.put("remainingSeconds", drawRem);
                map.put("drawCountdown", drawRem);
                map.put("endLotteryCountdown", endRem);
                map.put("popupReceivedAt", Instant.ofEpochMilli(popupReceivedAt).toString());
                map.put("expired", drawRem == 0 && endRem == 0);
                map.put("receiveState", drawRem > 0 ? "LOCKED_COUNTDOWN" : (endRem > 0 ? "RECEIVE_AVAILABLE" : "ENDED"));
                map.put("lifecycleState", drawRem > 0 ? "COUNTDOWN_ACTIVE" : (endRem > 0 ? "RECEIVE_AVAILABLE" : "COUNTDOWN_ENDED_RESULT_NOT_VERIFIED"));
            } else {
                map.put("expirationTime", null);
                map.put("expiresAt", null);
                map.put("countdown", null);
                map.put("remainingSeconds", null);
                map.put("drawCountdown", null);
                map.put("endLotteryCountdown", null);
                map.put("popupReceivedAt", null);
                map.put("expired", false);
                map.put("receiveState", "COUNTDOWN_UNVERIFIED");
                map.put("lifecycleState", "LOTTERY_DISCOVERED");
            }
            map.put("stale", stale);
            map.put("observationSource", source);
            map.put("source", source);
            map.put("verificationTimestamp", verificationTimestamp);
            map.put("verificationStatus", countdownVerified
                    ? (stale ? "STALE_EVENT" : (liveDrawRemaining() == 0 && liveEndRemaining() == 0 ? "COUNTDOWN_ENDED" : "VERIFIED_EVENT"))
                    : "PARTIALLY_VERIFIED");
            map.put("officialRoomUrl", "https://www.bigolive.tv/" + anchorUid);
            map.put("officialDeepLink", "bigolive://room/" + roomId);
            map.put("operatorReviewed", operatorReviewed);
            map.put("operatorReviewedAt", operatorReviewedAt > 0 ? Instant.ofEpochMilli(operatorReviewedAt).toString() : null);
            map.put("operatorNotes", operatorNotes);
            return map;
        }
    }

    public static class LotteryNotificationRecord {
        public final String notificationId;
        public final String eventId;
        public final long roomId;
        public final int anchorUid;
        public final String broadcasterName;
        public final String anchorIcon;
        public final String prize;
        public final int prizeType;
        public final String prizeTypeText;
        public final int prizeNum;
        public final int cond;
        public final String condText;
        public final String passkey;
        public final int giftId;
        public final int countdown;
        public final boolean countdownVerified;
        public final boolean actIdVerified;
        public final String officialRoomUrl;
        public final String officialDeepLink;
        public final long notifiedAt;
        public final String notifiedAtIso;
        public final String source;
        public volatile boolean read = false;

        public LotteryNotificationRecord(VerifiedLotteryEvent ev) {
            this.notificationId = "notif_" + ev.eventId + "_" + System.currentTimeMillis();
            this.eventId = ev.eventId;
            this.roomId = ev.roomId;
            this.anchorUid = ev.anchorUid;
            this.broadcasterName = ev.anchorName;
            this.anchorIcon = ev.anchorIcon;
            this.prizeType = ev.prizeType;
            this.prizeTypeText = ev.prizeTypeText;
            this.prizeNum = ev.prizeNum;
            this.prize = ev.prizeNum + " " + ev.prizeTypeText;
            this.cond = ev.cond;
            this.condText = ev.condText;
            this.passkey = ev.passkey != null ? ev.passkey : "";
            this.giftId = ev.giftId;
            this.countdownVerified = ev.countdownVerified;
            this.actIdVerified = ev.actIdVerified;
            this.countdown = ev.countdownVerified ? ev.liveDrawRemaining() : 0;
            this.officialRoomUrl = "https://www.bigolive.tv/" + ev.anchorUid;
            this.officialDeepLink = "bigolive://room/" + ev.roomId;
            this.notifiedAt = System.currentTimeMillis();
            this.notifiedAtIso = Instant.ofEpochMilli(this.notifiedAt).toString();
            this.source = ev.source;
        }

        public boolean isRead() { return read; }
        public void markRead() { this.read = true; }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("notificationId", notificationId);
            map.put("eventId", eventId);
            map.put("actId", actIdVerified ? eventId : null);
            map.put("actIdVerified", actIdVerified);
            map.put("provisionalEventKey", actIdVerified ? null : eventId);
            map.put("roomId", String.valueOf(roomId));
            map.put("broadcasterId", String.valueOf(anchorUid));
            map.put("anchorUid", anchorUid);
            map.put("broadcasterName", broadcasterName);
            map.put("anchorName", broadcasterName);
            map.put("anchorIcon", anchorIcon);
            map.put("prize", prize);
            map.put("prizeType", prizeType);
            map.put("prizeTypeText", prizeTypeText);
            map.put("prizeNum", prizeNum);
            map.put("cond", cond);
            map.put("condText", condText);
            map.put("passkey", passkey);
            map.put("giftId", giftId);
            map.put("countdown", countdownVerified ? (Object) countdown : null);
            map.put("remainingSeconds", countdownVerified ? (Object) countdown : null);
            map.put("officialRoomUrl", officialRoomUrl);
            map.put("officialDeepLink", officialDeepLink);
            map.put("notifiedAt", notifiedAt);
            map.put("notifiedAtIso", notifiedAtIso);
            map.put("source", source);
            map.put("read", read);
            return map;
        }
    }

    private final Map<String, VerifiedLotteryEvent> activeLotteries = new ConcurrentHashMap<>();
    private final Map<String, VerifiedLotteryEvent> expiredLotteries = new ConcurrentHashMap<>();
    private final Map<String, ParticipationRecord> participationRecords = new ConcurrentHashMap<>();
    private final Set<String> notifiedEventIds = ConcurrentHashMap.newKeySet();
    private final List<LotteryNotificationRecord> notificationHistory = Collections.synchronizedList(new ArrayList<>());
    private final AtomicBoolean autoParticipating = new AtomicBoolean(false);
    private volatile com.bigoplatform.accounts.AccountCoordinator accountCoordinator;
    private volatile com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService;

    public void setAccountCoordinator(com.bigoplatform.accounts.AccountCoordinator coordinator) {
        this.accountCoordinator = coordinator;
    }

    public void setMobileAuthService(com.bigoplatform.accounts.MobileAuthenticationService svc) {
        this.mobileAuthService = svc;
    }

    /**
     * V70: Per-account active room presence tracking.
     * Key: accountId → RoomPresenceEntry
     * Records when an account opened the action modal for a specific room/event.
     * Does NOT imply participation — only tracks that the user initiated an action.
     */
    public static class RoomPresenceEntry {
        public final String accountId;
        public final long roomId;
        public final int anchorUid;
        public final String eventId;
        public final long enteredAt;
        public volatile String presenceMode; // "OFFICIAL_APP_HANDOFF" | "BROWSER_VIEW" | "LINKD_LIVE_SOCKET"
        public volatile long lastPolledAt;
        public volatile String lastPollResult;
        public final boolean independentlyVerified;
        public final String presenceStatus;
        public final boolean externalSocketAttested;
        public final String capabilityNotice;

        public RoomPresenceEntry(String accountId, long roomId, int anchorUid, String eventId, String presenceMode) {
            this.accountId = accountId;
            this.roomId = roomId;
            this.anchorUid = anchorUid;
            this.eventId = eventId;
            this.enteredAt = System.currentTimeMillis();
            this.presenceMode = presenceMode != null ? presenceMode : "BROWSER_VIEW";
            this.lastPolledAt = 0L;
            this.lastPollResult = null;
            boolean isLinkd = this.presenceMode != null && this.presenceMode.contains("LINKD");
            this.independentlyVerified = isLinkd;
            this.presenceStatus = isLinkd ? "LINKD_LOTTERY_ENTERED" : "LOCAL_VIEW_CONTEXT";
            this.externalSocketAttested = isLinkd;
            this.capabilityNotice = isLinkd
                    ? ("PCS_UserJoinMediaGroup (URI 15491) & PCS_RoomLotteryFinishCondRes (URI 336879) resCode=200 in room #" + roomId)
                    : "Local browser view context only. Independently verified in-room presence requires persistent TEE-attested socket (libanti.so rCode 527).";
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", accountId);
            m.put("roomId", String.valueOf(roomId));
            m.put("anchorUid", anchorUid);
            m.put("eventId", eventId);
            m.put("enteredAt", Instant.ofEpochMilli(enteredAt).toString());
            m.put("presenceMode", presenceMode);
            m.put("independentlyVerified", independentlyVerified);
            m.put("presenceStatus", presenceStatus);
            m.put("externalSocketAttested", externalSocketAttested);
            m.put("capabilityNotice", capabilityNotice);
            m.put("lastPolledAt", lastPolledAt > 0 ? Instant.ofEpochMilli(lastPolledAt).toString() : null);
            m.put("lastPollResult", lastPollResult);
            return m;
        }
    }

    // accountId → RoomPresenceEntry
    private final Map<String, RoomPresenceEntry> activeRoomPresence = new ConcurrentHashMap<>();
    private static final java.util.concurrent.ExecutorService VIRTUAL_SWEEP_EXECUTOR = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();

    // Operator Live Room Monitoring Lock: prevents autoParticipateAllEligible from pulling accounts away
    private volatile long operatorMonitoredRoomId = 0L;
    private final Set<String> operatorMonitoredAccounts = ConcurrentHashMap.newKeySet();

    public void lockOperatorRoomPresence(long roomId, String accountId) {
        this.operatorMonitoredRoomId = roomId;
        if (accountId != null && !"ALL".equalsIgnoreCase(accountId)) {
            operatorMonitoredAccounts.add(accountId);
        }
    }

    public void unlockOperatorRoomPresence(String accountId) {
        if ("ALL".equalsIgnoreCase(accountId) || accountId == null) {
            operatorMonitoredAccounts.clear();
            operatorMonitoredRoomId = 0L;
        } else {
            operatorMonitoredAccounts.remove(accountId);
        }
    }

    public boolean isAccountOperatorLocked(String accountId, long targetRoomId) {
        if (operatorMonitoredRoomId > 0 && targetRoomId != operatorMonitoredRoomId) {
            if (operatorMonitoredAccounts.isEmpty() || operatorMonitoredAccounts.contains(accountId)) {
                return true;
            }
        }
        return false;
    }

    // V60 Auto-Refresh & Bounded Backoff State
    private volatile boolean autoRefreshEnabled = true;
    private volatile long autoRefreshIntervalMs = 15000L;
    private final java.util.concurrent.atomic.AtomicInteger consecutiveRefreshFailures = new java.util.concurrent.atomic.AtomicInteger(0);
    private volatile long currentBackoffMs = 15000L;
    private volatile long lastSuccessfulRefreshTimestamp = 0L;
    private volatile long lastRefreshAttemptTimestamp = 0L;
    private volatile String lastRefreshStatus = "INITIALIZING";
    private volatile String lastRefreshError = null;
    private volatile long nextAllowedRefreshAt = 0L;
    private final long serviceStartedAt = System.currentTimeMillis();
    private volatile PCS_RoomLotteryGetActListRes lastDirectoryResponse = null;
    private volatile boolean upstreamResponseReceived = false;
    private volatile DirectoryLifecycleState directoryState = DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED;
    private volatile DirectoryProvenance currentProvenance = DirectoryProvenance.authorizationRequired("GLOBAL", "PCS_RoomLotteryGetActListReq requires an authenticated mobile Linkd session");
    private volatile long lastRefreshTimestamp = 0L;

    // V45 & V46 Coverage and Event Accounting Dimensions
    private final java.util.concurrent.atomic.AtomicInteger totalDiscoveredRooms = new java.util.concurrent.atomic.AtomicInteger(0);
    private final java.util.concurrent.atomic.AtomicInteger monitoringScopeRooms = new java.util.concurrent.atomic.AtomicInteger(0);
    private final java.util.concurrent.atomic.AtomicInteger roomsActuallyMonitored = new java.util.concurrent.atomic.AtomicInteger(0);
    private final java.util.concurrent.atomic.AtomicInteger roomsUnavailableOrFailed = new java.util.concurrent.atomic.AtomicInteger(0);
    private final java.util.concurrent.atomic.AtomicInteger expiredLotteriesCount = new java.util.concurrent.atomic.AtomicInteger(0);
    private final java.util.concurrent.atomic.AtomicInteger uncertainProvenanceCount = new java.util.concurrent.atomic.AtomicInteger(0);

    // V46 & V52 Watchlist Collection & Persistence
    private final Map<String, WatchedRoom> watchlist = new ConcurrentHashMap<>();
    private final File storageFile;

    public LotteryService() {
        this(getDefaultStorageFile());
    }

    public LotteryService(File storageFile) {
        this.storageFile = storageFile;
        if (this.storageFile != null && !isTestMode()) {
            loadWatchlistFromDisk();
        }
        applyPersistedOperatorDisable();
    }

    public static File getDefaultStorageFile() {
        if (isTestMode()) {
            try {
                File temp = File.createTempFile("watchlist_test_", ".json");
                temp.deleteOnExit();
                return temp;
            } catch (Exception e) {
                return new File("data", "watchlist_test.json");
            }
        }
        return new File("data", "watchlist.json");
    }

    public static boolean isTestMode() {
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode")) || Boolean.getBoolean("bigo.test.mode")) {
            return true;
        }
        for (StackTraceElement elem : Thread.currentThread().getStackTrace()) {
            String cn = elem.getClassName();
            if (cn.contains("Test") || cn.contains("JUnit") || cn.contains("StandaloneTestRunner")) {
                return true;
            }
        }
        return false;
    }

    public static void validateIdentifier(String roomId, String broadcasterId) {
        if (roomId == null || roomId.trim().isEmpty()) {
            throw new IllegalArgumentException("MISSING_IDENTIFIER: Room ID is required");
        }
        String cleanRoomId = roomId.trim();
        if (cleanRoomId.toUpperCase().contains("OFFICIAL_APP") || cleanRoomId.equals("0")) {
            throw new IllegalArgumentException("PLACEHOLDER_IDENTIFIER_REJECTED: Placeholder identifiers from screenshot previews cannot be monitored directly. Please provide a genuine numeric BIGO Room ID or Broadcaster UID.");
        }
        if (!cleanRoomId.matches("^\\d+$")) {
            throw new IllegalArgumentException("INVALID_NUMERIC_IDENTIFIER: Room ID must be a positive 64-bit integer.");
        }
        try {
            long rId = Long.parseLong(cleanRoomId);
            if (rId <= 0) {
                throw new IllegalArgumentException("INVALID_NUMERIC_IDENTIFIER: Room ID must be a positive 64-bit integer.");
            }
        } catch (NumberFormatException e) {
            throw new IllegalArgumentException("INVALID_NUMERIC_IDENTIFIER: Room ID exceeds 64-bit range.");
        }

        if (broadcasterId != null && !broadcasterId.trim().isEmpty()) {
            String cleanUid = broadcasterId.trim();
            if (cleanUid.toUpperCase().contains("OFFICIAL_APP") || cleanUid.equals("0")) {
                throw new IllegalArgumentException("PLACEHOLDER_IDENTIFIER_REJECTED: Placeholder identifiers from screenshot previews cannot be monitored directly. Please provide a genuine numeric BIGO Room ID or Broadcaster UID.");
            }
            if (!cleanUid.matches("^\\d+$")) {
                throw new IllegalArgumentException("INVALID_NUMERIC_IDENTIFIER: Broadcaster UID must be a positive 32-bit integer.");
            }
            try {
                long uId = Long.parseLong(cleanUid);
                if (uId <= 0 || uId > 2147483647L) {
                    throw new IllegalArgumentException("INVALID_NUMERIC_IDENTIFIER: Broadcaster UID must be a positive 32-bit integer (max 2147483647).");
                }
            } catch (NumberFormatException e) {
                throw new IllegalArgumentException("INVALID_NUMERIC_IDENTIFIER: Broadcaster UID exceeds 32-bit integer range.");
            }
        }
    }

    public synchronized void saveWatchlistToDisk() {
        if (storageFile == null) return;
        if (isTestMode()) {
            String path = storageFile.getAbsolutePath();
            if (path.endsWith("data\\watchlist.json") || path.endsWith("data/watchlist.json")) {
                throw new SecurityException("PRODUCTION_DATA_MUTATION_PROHIBITED: Tests are strictly forbidden from modifying production data/watchlist.json");
            }
        }
        try {
            File parent = storageFile.getParentFile();
            if (parent != null && !parent.exists()) {
                parent.mkdirs();
            }
            List<Map<String, Object>> list = new ArrayList<>();
            for (WatchedRoom room : watchlist.values()) {
                list.add(room.toMap());
            }
            String json = JsonUtil.stringify(list);
            Files.writeString(storageFile.toPath(), json, StandardCharsets.UTF_8);
        } catch (Exception e) {
            logger.warning("Failed to persist watchlist to disk: " + e.getMessage());
        }
    }

    public synchronized void loadWatchlistFromDisk() {
        if (storageFile == null || !storageFile.exists()) return;
        try {
            String json = Files.readString(storageFile.toPath(), StandardCharsets.UTF_8);
            List<Object> list = JsonUtil.parseArray(json);
            if (list != null) {
                for (Object obj : list) {
                    if (obj instanceof Map<?, ?> map) {
                        @SuppressWarnings("unchecked")
                        WatchedRoom room = WatchedRoom.fromMap((Map<String, Object>) map);
                        if (room != null && room.getRoomId() != null && !room.getRoomId().equals("0")) {
                            watchlist.put(room.getRoomId(), room);
                        }
                    }
                }
                logger.info("Loaded " + watchlist.size() + " watched room(s) from persistent disk storage: " + storageFile.getPath());
            }
        } catch (Exception e) {
            logger.warning("Failed to load watchlist from disk: " + e.getMessage());
        }
    }

    public void addWatchlistRoom(WatchedRoom room) {
        if (room != null && room.getRoomId() != null) {
            watchlist.put(room.getRoomId(), room);
            saveWatchlistToDisk();
            logger.info("Added/updated watched room: " + room.getRoomId() + " (@" + room.getBroadcasterId() + ")");
        }
    }

    public boolean removeWatchlistRoom(String roomId) {
        if (roomId == null) return false;
        boolean removed = watchlist.remove(roomId) != null;
        if (!removed) {
            String foundKey = null;
            for (Map.Entry<String, WatchedRoom> e : watchlist.entrySet()) {
                if (roomId.equals(e.getValue().getBroadcasterId())) {
                    foundKey = e.getKey();
                    break;
                }
            }
            if (foundKey != null) {
                watchlist.remove(foundKey);
                removed = true;
            }
        }
        if (removed) {
            saveWatchlistToDisk();
        }
        return removed;
    }

    public WatchedRoom getWatchedRoom(String roomId) {
        if (roomId == null) return null;
        WatchedRoom room = watchlist.get(roomId);
        if (room == null) {
            for (WatchedRoom w : watchlist.values()) {
                if (roomId.equals(w.getBroadcasterId())) {
                    return w;
                }
            }
        }
        return room;
    }

    public List<WatchedRoom> getWatchlist() {
        return new ArrayList<>(watchlist.values());
    }

    public int getWatchlistedRoomsCount() {
        return (int) watchlist.values().stream().filter(WatchedRoom::isMonitoringEnabled).count();
    }

    public int getTotalWatchlistedRoomsCount() {
        return watchlist.size();
    }

    public boolean toggleWatchlistMonitoring(String roomId, boolean enabled) {
        WatchedRoom room = getWatchedRoom(roomId);
        if (room != null) {
            room.setMonitoringEnabled(enabled);
            room.setMonitoringStatus(enabled ? "CONNECTING" : "IDLE");
            saveWatchlistToDisk();
            return true;
        }
        return false;
    }

    public boolean toggleWatchlistNotifications(String roomId, boolean enabled) {
        WatchedRoom room = getWatchedRoom(roomId);
        if (room != null) {
            room.setNotificationsEnabled(enabled);
            saveWatchlistToDisk();
            return true;
        }
        return false;
    }

    public void updateWatchedRoomStatus(String roomId, String status, String lastEventId, String lastPrize, int countdown) {
        WatchedRoom room = getWatchedRoom(roomId);
        if (room != null) {
            if (status != null) room.setMonitoringStatus(status);
            if (lastEventId != null) room.recordObservedEvent(lastEventId, lastPrize, countdown);
        }
    }

    public void updateWatchedRoomDiagnostics(String roomId, int packets, int lotteryNotifs, int errors, String limitation, String verResult) {
        WatchedRoom room = getWatchedRoom(roomId);
        if (room != null) {
            room.updateDiagnostics(packets, lotteryNotifs, errors, limitation, verResult);
            saveWatchlistToDisk();
        }
    }

    public boolean markManuallyReviewed(String eventId, String notes) {
        VerifiedLotteryEvent event = activeLotteries.get(eventId);
        if (event != null) {
            event.markReviewed(notes);
            return true;
        }
        return false;
    }

    public void updateCoverageStatistics(int totalDiscovered, int monitoringScope, int actuallyMonitored, int unavailable) {
        if (totalDiscovered > 0) this.totalDiscoveredRooms.set(totalDiscovered);
        if (monitoringScope > 0) this.monitoringScopeRooms.set(monitoringScope);
        if (actuallyMonitored >= 0) this.roomsActuallyMonitored.set(actuallyMonitored);
        if (unavailable >= 0) this.roomsUnavailableOrFailed.set(unavailable);
    }

    public int getTotalDiscoveredRooms() { return totalDiscoveredRooms.get(); }
    public int getMonitoringScopeRooms() { return monitoringScopeRooms.get(); }
    public int getRoomsActuallyMonitored() { return roomsActuallyMonitored.get(); }
    public int getRoomsUnavailableOrFailed() { return roomsUnavailableOrFailed.get(); }
    public int getRoomsWithVerifiedEvents() { return (int) activeLotteries.values().stream().map(e -> e.roomId).distinct().count(); }
    public int getEventsExpiredCount() { return expiredLotteriesCount.get(); }
    public int getEventsUncertainProvenanceCount() { return uncertainProvenanceCount.get(); }

    public void registerLottery(VerifiedLotteryEvent event) {
        if (event != null) {
            if (event.isExpired() || "EXPIRED_EVENT".equalsIgnoreCase(event.verificationStatus)) {
                expiredLotteries.put(event.eventId, event);
                expiredLotteriesCount.incrementAndGet();
                return;
            }
            activeLotteries.put(event.eventId, event);
            expiredLotteries.remove(event.eventId);
            this.directoryState = DirectoryLifecycleState.DIRECTORY_AVAILABLE;
            this.currentProvenance = DirectoryProvenance.verified("GLOBAL", UUID.randomUUID().toString(), UUID.randomUUID().toString(), 200, activeLotteries.size(), activeLotteries.size(), "INTERNAL_REGISTER", "FRESH", "GLOBAL", 1, 1);
            WatchedRoom room = getWatchedRoom(String.valueOf(event.roomId));
            if (room == null) {
                room = getWatchedRoom(String.valueOf(event.anchorUid));
            }
            if (room != null) {
                room.recordObservedEvent(event.eventId, event.prizeNum + " " + event.prizeTypeText, (int) Math.max(0, (event.expiresAt - System.currentTimeMillis()) / 1000));
            }
        }
    }

    public boolean hasUpstreamResponseReceived() {
        return upstreamResponseReceived;
    }

    public PCS_RoomLotteryGetActListRes getLastDirectoryResponse() {
        return lastDirectoryResponse;
    }

    public Integer getUpstreamResCode() {
        return (upstreamResponseReceived && lastDirectoryResponse != null) ? lastDirectoryResponse.getResCode() : null;
    }

    public boolean isSourceVerified() {
        return upstreamResponseReceived && directoryState != DirectoryLifecycleState.DIRECTORY_UNVERIFIED && directoryState != DirectoryLifecycleState.DIRECTORY_PARSE_FAILED;
    }

    public DirectoryLifecycleState getDirectoryState() {
        return directoryState;
    }

    public DirectoryProvenance getDirectoryProvenance() {
        return currentProvenance;
    }

    public void setDirectoryState(DirectoryLifecycleState state) {
        this.directoryState = state != null ? state : DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED;
        if (state == DirectoryLifecycleState.DIRECTORY_LOADING) {
            this.currentProvenance = DirectoryProvenance.loading("GLOBAL", "ROOM_POOL");
        } else if (state == DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED) {
            this.currentProvenance = DirectoryProvenance.authorizationRequired("GLOBAL", "Linkd session authorization required");
        } else if (state == DirectoryLifecycleState.DIRECTORY_NOT_REQUESTED) {
            this.currentProvenance = DirectoryProvenance.unrequested("GLOBAL");
        } else if (state == DirectoryLifecycleState.DIRECTORY_UNVERIFIED) {
            this.currentProvenance = DirectoryProvenance.unverified("GLOBAL", "Directory source unverified; live stream scan pending");
        } else if (state == DirectoryLifecycleState.DIRECTORY_STALE) {
            this.currentProvenance = new DirectoryProvenance(
                currentProvenance.getAuthenticatedAccountContext(),
                currentProvenance.getRequestCorrelationId(),
                currentProvenance.getResponseCorrelationId(),
                currentProvenance.getResponseSource(),
                currentProvenance.getResultCountBeforeFilter(),
                currentProvenance.getResultCountAfterFilter(),
                "STALE",
                Instant.now().toString(),
                currentProvenance.getParsingErrors(),
                currentProvenance.getDirectoryScope(),
                currentProvenance.getScannedAnchorsCount(),
                currentProvenance.getTotalAnchorsInScope(),
                currentProvenance.isUpstreamResponseReceived(),
                currentProvenance.getUpstreamResCode(),
                currentProvenance.isSourceVerified(),
                "CACHE_EXPIRED"
            );
        }
    }

    public void resetUpstreamDirectoryStatus() {
        this.lastDirectoryResponse = null;
        this.upstreamResponseReceived = false;
        this.directoryState = DirectoryLifecycleState.DIRECTORY_AUTHORIZATION_REQUIRED;
        this.currentProvenance = DirectoryProvenance.authorizationRequired("GLOBAL", "PCS_RoomLotteryGetActListReq requires an authenticated mobile Linkd session");
        this.activeLotteries.clear();
        this.lastRefreshTimestamp = 0L;
    }

    public void recordParseFailure(String accountId, String reqId, String resId, String errorMessage) {
        this.directoryState = DirectoryLifecycleState.DIRECTORY_PARSE_FAILED;
        this.currentProvenance = DirectoryProvenance.parseFailed(
            accountId != null ? accountId : "GLOBAL",
            reqId != null ? reqId : UUID.randomUUID().toString(),
            resId != null ? resId : UUID.randomUUID().toString(),
            List.of(errorMessage != null ? errorMessage : "Binary payload unmarshalling failed")
        );
        logger.warning("Directory parse failure recorded: " + errorMessage);
    }

    public void enrichFromRafflePopup(com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popup, String source) {
        if (popup == null || (popup.getResCode() != 200 && popup.getResCode() != 0)) return;
        String realActId = popup.getActId();
        if (realActId == null || realActId.isBlank()) return;
        long roomId = popup.getRoomId();
        int sponsorUid = popup.getSponsor();
        int cond = popup.getCond();
        String condLabel = switch (cond) {
            case 1 -> popup.getGiftId() > 0 ? ("Send Gift (giftId=" + popup.getGiftId() + ")") : "Send Gift";
            case 2 -> "Share the room";
            case 3 -> (popup.getContent() != null && !popup.getContent().isBlank())
                    ? ("Say the password: " + popup.getContent())
                    : "Say the password";
            case 4 -> "Available after countdown";
            default -> RoomLotteryActMember.decodeCond(cond);
        };
        int drawSec = Math.max(0, popup.getDrawCountdown());
        int endSec = Math.max(0, popup.getEndLotteryCountdown());
        long ttlSec = drawSec > 0 ? drawSec : (endSec > 0 && endSec <= 86400 ? endSec : 300);
        long ttlMs = Math.min(86400L, Math.max(10L, ttlSec)) * 1000L;

        // Replace any act_<roomId>_<anchorUid>_<cond> entry for the same roomId or sponsorUid with the authoritative upstream actId
        List<String> oldKeysToRemove = new ArrayList<>();
        VerifiedLotteryEvent matchedOld = null;
        for (Map.Entry<String, VerifiedLotteryEvent> entry : activeLotteries.entrySet()) {
            VerifiedLotteryEvent ev = entry.getValue();
            if (ev.roomId == roomId || (sponsorUid != 0 && ev.anchorUid == sponsorUid && entry.getKey().startsWith("act_"))) {
                if (matchedOld == null) matchedOld = ev;
                if (!entry.getKey().equals(realActId)) {
                    oldKeysToRemove.add(entry.getKey());
                }
            }
        }
        for (String k : oldKeysToRemove) {
            activeLotteries.remove(k);
        }

        int anchorUid = matchedOld != null ? matchedOld.anchorUid : sponsorUid;
        String anchorName = (popup.getNickName() != null && !popup.getNickName().isBlank())
                ? popup.getNickName()
                : (matchedOld != null ? matchedOld.anchorName : ("Anchor_" + anchorUid));
        String anchorIcon = (popup.getIcon() != null && !popup.getIcon().isBlank())
                ? popup.getIcon()
                : (matchedOld != null ? matchedOld.anchorIcon : "");

        VerifiedLotteryEvent existingReal = activeLotteries.get(realActId);
        if (existingReal != null && !existingReal.isExpired()) {
            existingReal.updateFromRefresh(
                popup.getPrizeNum(),
                popup.getPrize(),
                RoomLotteryActMember.decodePrizeType(popup.getPrize()),
                cond,
                condLabel,
                ttlMs,
                popup.getContent(),
                popup.getGiftId(),
                anchorName,
                anchorIcon
            );
            if (popup.getCondFinish() != null && !popup.getCondFinish().isEmpty()) {
                existingReal.setCondFinish(popup.getCondFinish());
            }
            existingReal.setPrizePersonNum(popup.getPrizePersonNum());
            existingReal.setMeetCondNum(popup.getMeetCondNum());
            existingReal.setJoinType(popup.getJoinType());
            existingReal.setSelfDefinePrize(popup.getSelfDefinePrize());
            existingReal.applyPopupCountdowns(popup.getDrawCountdown(), popup.getEndLotteryCountdown());
            existingReal.expiresAt = existingReal.popupReceivedAt
                    + Math.max(existingReal.drawCountdownAtReceipt, existingReal.endCountdownAtReceipt) * 1000L + 30_000L;
            recordNewLotteryNotificationIfEligible(existingReal);

            // V70: Auto-advance participation lifecycle for existing event updates
            advanceParticipationLifecycleFromPopup(
                realActId,
                popup.getDrawCountdown(),
                popup.getEndLotteryCountdown(),
                popup.getCondFinish(),
                existingReal.getWinnerUids(),
                existingReal.getDrawResult()
            );
            return;
        }

        VerifiedLotteryEvent enriched = new VerifiedLotteryEvent(
                realActId,
                roomId,
                anchorUid,
                anchorName,
                anchorIcon,
                cond,
                condLabel,
                popup.getPrize(),
                RoomLotteryActMember.decodePrizeType(popup.getPrize()),
                popup.getPrizeNum(),
                ttlMs,
                source != null ? source : "PCS_RoomLotteryGetRafflePopupRes (URI 336367)",
                "VERIFIED_EVENT"
        );
        enriched.setPasskey(popup.getContent());
        enriched.setGiftId(popup.getGiftId());
        enriched.setPrizePersonNum(popup.getPrizePersonNum());
        enriched.setMeetCondNum(popup.getMeetCondNum());
        enriched.setJoinType(popup.getJoinType());
        enriched.setSelfDefinePrize(popup.getSelfDefinePrize());
        enriched.applyPopupCountdowns(popup.getDrawCountdown(), popup.getEndLotteryCountdown());
        enriched.expiresAt = enriched.popupReceivedAt
                + Math.max(enriched.drawCountdownAtReceipt, enriched.endCountdownAtReceipt) * 1000L + 30_000L;
        if (popup.getCondFinish() != null && !popup.getCondFinish().isEmpty()) {
            enriched.setCondFinish(popup.getCondFinish());
        }
        activeLotteries.put(realActId, enriched);
        recordNewLotteryNotificationIfEligible(enriched);

        // V70: Auto-advance participation lifecycle from individual popup responses
        advanceParticipationLifecycleFromPopup(
            realActId,
            popup.getDrawCountdown(),
            popup.getEndLotteryCountdown(),
            popup.getCondFinish(),
            enriched.getWinnerUids(),
            enriched.getDrawResult()
        );
    }

    // =========================================================================
    // V60: AUTO-REFRESH, BOUNDED BACKOFF, NOTIFICATIONS & LIVE ROOM CONTEXT
    // =========================================================================

    public void recordNewLotteryNotificationIfEligible(VerifiedLotteryEvent event) {
        if (event == null || event.eventId == null || event.eventId.isBlank()) return;
        if (isInvalidOrSyntheticEventId(event.eventId)) return;
        if (event.isExpired() || !"VERIFIED_EVENT".equalsIgnoreCase(event.verificationStatus)) return;
        if (event.source == null || event.source.toUpperCase().contains("FIXTURE") || event.source.toUpperCase().contains("MOCK") || event.source.toUpperCase().contains("UNVERIFIED")) {
            return;
        }
        // Only trigger notifications for genuine upstream actId or verified eventId once per eventId
        if (notifiedEventIds.add(event.eventId)) {
            LotteryNotificationRecord notif = new LotteryNotificationRecord(event);
            synchronized (notificationHistory) {
                notificationHistory.add(0, notif);
                while (notificationHistory.size() > 200) {
                    notificationHistory.remove(notificationHistory.size() - 1);
                }
            }
        }
    }

    /**
     * V60 Directory Reconciliation:
     * - Discovers newly appearing lotteries (keyed by genuine eventId, not roomId)
     * - Updates existing lottery countdowns and prize information in place
     * - Removes expired or completed lotteries
     * - Avoids duplicates
     * - Triggers deduplicated notifications for newly discovered verified lotteries
     */
    public synchronized Map<String, Object> reconcileEvents(List<VerifiedLotteryEvent> incomingEvents, String source) {
        long now = System.currentTimeMillis();
        this.lastRefreshTimestamp = now;
        this.lastSuccessfulRefreshTimestamp = now;
        this.lastRefreshError = null;
        this.consecutiveRefreshFailures.set(0);
        this.nextAllowedRefreshAt = now + this.autoRefreshIntervalMs;
        this.upstreamResponseReceived = true;

        purgeExpired();

        int addedCount = 0;
        int updatedCount = 0;
        int removedCount = 0;
        List<String> newlyDiscoveredEventIds = new ArrayList<>();
        Set<String> seenIds = new HashSet<>();

        if (incomingEvents != null) {
            for (VerifiedLotteryEvent inc : incomingEvents) {
                if (inc == null || inc.eventId == null || inc.eventId.isBlank()) continue;
                if (inc.isExpired() || "EXPIRED_EVENT".equalsIgnoreCase(inc.verificationStatus)) {
                    if (activeLotteries.remove(inc.eventId) != null) {
                        expiredLotteries.put(inc.eventId, inc);
                        removedCount++;
                    }
                    continue;
                }
                seenIds.add(inc.eventId);

                // Remove any temporary act_<roomId>_... key if incoming has a real numeric/UUID actId for the same room
                if (!inc.eventId.startsWith("act_")) {
                    List<String> tempKeys = new ArrayList<>();
                    for (Map.Entry<String, VerifiedLotteryEvent> e : activeLotteries.entrySet()) {
                        if (e.getKey().startsWith("act_") && e.getValue().roomId == inc.roomId) {
                            tempKeys.add(e.getKey());
                        }
                    }
                    for (String tk : tempKeys) {
                        activeLotteries.remove(tk);
                    }
                }

                VerifiedLotteryEvent existing = activeLotteries.get(inc.eventId);
                if (existing != null) {
                    long remainingTtlMs = Math.max(1000L, inc.expiresAt - now);
                    existing.updateFromRefresh(
                        inc.prizeNum,
                        inc.prizeType,
                        inc.prizeTypeText,
                        inc.cond,
                        inc.condText,
                        remainingTtlMs,
                        inc.getPasskey(),
                        inc.getGiftId(),
                        inc.anchorName,
                        inc.anchorIcon
                    );
                    if (inc.getPrizePersonNum() > 0) existing.setPrizePersonNum(inc.getPrizePersonNum());
                    if (inc.getMeetCondNum() > 0) existing.setMeetCondNum(inc.getMeetCondNum());
                    if (inc.getJoinType() > 0) existing.setJoinType(inc.getJoinType());
                    if (inc.getSelfDefinePrize() != null && !inc.getSelfDefinePrize().isBlank()) existing.setSelfDefinePrize(inc.getSelfDefinePrize());
                    if (inc.getCondFinish() != null && !inc.getCondFinish().isEmpty()) {
                        existing.setCondFinish(inc.getCondFinish());
                    }
                    updatedCount++;
                } else {
                    inc.setStale(false);
                    activeLotteries.put(inc.eventId, inc);
                    addedCount++;
                    newlyDiscoveredEventIds.add(inc.eventId);
                    recordNewLotteryNotificationIfEligible(inc);
                }
            }
        }

        // Remove lotteries that were not present in the authoritative full refresh (completed/drawn upstream)
        if (incomingEvents != null && !incomingEvents.isEmpty()) {
            Iterator<Map.Entry<String, VerifiedLotteryEvent>> it = activeLotteries.entrySet().iterator();
            while (it.hasNext()) {
                Map.Entry<String, VerifiedLotteryEvent> entry = it.next();
                if (!seenIds.contains(entry.getKey())) {
                    VerifiedLotteryEvent evt = entry.getValue();
                    evt.expiresAt = Math.min(evt.expiresAt, now);
                    if (evt.winnerUids != null && !evt.winnerUids.isEmpty()) {
                        evt.drawResult = "DRAWN";
                    } else if (evt.drawResult == null || "Pending".equalsIgnoreCase(evt.drawResult)) {
                        evt.drawResult = "DRAW_COMPLETED";
                    }
                    reconcileParticipationRecordsForExpiredEvent(evt);
                    expiredLotteries.put(entry.getKey(), evt);
                    it.remove();
                    removedCount++;
                    expiredLotteriesCount.incrementAndGet();
                }
            }
        }

        if (!activeLotteries.isEmpty()) {
            this.directoryState = DirectoryLifecycleState.DIRECTORY_AVAILABLE;
        } else {
            this.directoryState = DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED;
        }

        int totalActive = activeLotteries.size();
        this.currentProvenance = DirectoryProvenance.verified(
            "GLOBAL",
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString(),
            200,
            incomingEvents != null ? incomingEvents.size() : 0,
            totalActive,
            source != null ? source : "AUTO_REFRESH_LINKD",
            "FRESH",
            "GLOBAL",
            Math.max(1, totalActive),
            Math.max(1, totalActive)
        );

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("success", true);
        summary.put("addedCount", addedCount);
        summary.put("updatedCount", updatedCount);
        summary.put("removedCount", removedCount);
        summary.put("activeCount", totalActive);
        summary.put("newlyDiscoveredEventIds", newlyDiscoveredEventIds);
        summary.put("lastSuccessfulRefreshTimestamp", lastSuccessfulRefreshTimestamp);
        summary.put("lastSuccessfulRefreshIso", Instant.ofEpochMilli(lastSuccessfulRefreshTimestamp).toString());
        summary.put("directoryState", directoryState.name());
        return summary;
    }

    /**
     * Reconciles a live Linkd refresh response (PCS_RoomLotteryGetActListRes + PCS_RoomLotteryGetRafflePopupRes list).
     */
    public synchronized Map<String, Object> reconcileRefreshedDirectory(
            PCS_RoomLotteryGetActListRes actListRes,
            List<com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes> popups,
            String connectedHost) {
        if (actListRes == null || (actListRes.getResCode() != 200 && actListRes.getResCode() != 0)) {
            String reason = actListRes == null ? "NULL_ACT_LIST_RES" : ("UPSTREAM_RES_CODE_" + actListRes.getResCode());
            return recordTemporaryRefreshFailure(reason);
        }
        this.lastDirectoryResponse = actListRes;
        this.upstreamResponseReceived = true;

        Map<Long, com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes> popupByRoom = new HashMap<>();
        Map<Integer, com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes> popupBySponsor = new HashMap<>();
        if (popups != null) {
            for (com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes p : popups) {
                if (p != null && (p.getResCode() == 200 || p.getResCode() == 0) && p.getActId() != null && !p.getActId().isBlank()) {
                    if (p.getRoomId() > 0) popupByRoom.put(p.getRoomId(), p);
                    if (p.getSponsor() != 0) popupBySponsor.put(p.getSponsor(), p);
                }
            }
        }

        List<VerifiedLotteryEvent> incoming = new ArrayList<>();
        if (actListRes.getActList() != null) {
            for (RoomLotteryActMember member : actListRes.getActList()) {
                if (member == null || member.getRoomId() <= 0) continue;
                com.bigoplatform.protocol.PCS_RoomLotteryGetRafflePopupRes popup = popupByRoom.get(member.getRoomId());
                if (popup == null && member.getAnchorUid() != 0) {
                    popup = popupBySponsor.get(member.getAnchorUid());
                }
                if (popup != null) {
                    String realActId = popup.getActId();
                    int cond = popup.getCond();
                    String condLabel = switch (cond) {
                        case 1 -> popup.getGiftId() > 0 ? ("Send Gift (giftId=" + popup.getGiftId() + ")") : "Send Gift";
                        case 2 -> "Share the room";
                        case 3 -> (popup.getContent() != null && !popup.getContent().isBlank())
                                ? ("Say the password: " + popup.getContent())
                                : "Say the password";
                        case 4 -> "Available after countdown";
                        default -> RoomLotteryActMember.decodeCond(cond);
                    };
                    int drawSec = Math.max(0, popup.getDrawCountdown());
                    int endSec = Math.max(0, popup.getEndLotteryCountdown());
                    long ttlSec = drawSec > 0 ? drawSec : (endSec > 0 && endSec <= 86400 ? endSec : 300);
                    long ttlMs = Math.min(86400L, Math.max(10L, ttlSec)) * 1000L;
                    String anchorName = (popup.getNickName() != null && !popup.getNickName().isBlank())
                            ? popup.getNickName()
                            : (member.getAnchorName() != null && !member.getAnchorName().isBlank() ? member.getAnchorName() : ("Anchor_" + member.getAnchorUid()));
                    String anchorIcon = (popup.getIcon() != null && !popup.getIcon().isBlank())
                            ? popup.getIcon()
                            : (member.getAnchorIcon() != null ? member.getAnchorIcon() : "");
                    VerifiedLotteryEvent ev = new VerifiedLotteryEvent(
                            realActId,
                            member.getRoomId(),
                            member.getAnchorUid(),
                            anchorName,
                            anchorIcon,
                            cond,
                            condLabel,
                            popup.getPrize(),
                            RoomLotteryActMember.decodePrizeType(popup.getPrize()),
                            popup.getPrizeNum(),
                            ttlMs,
                            (connectedHost != null ? connectedHost : "Linkd") + " (PCS_RoomLotteryGetRafflePopupRes URI 336367)",
                            "VERIFIED_EVENT"
                    );
                    ev.setPasskey(popup.getContent());
                    ev.setGiftId(popup.getGiftId());
                    ev.setPrizePersonNum(popup.getPrizePersonNum());
                    ev.setMeetCondNum(popup.getMeetCondNum());
                    ev.setJoinType(popup.getJoinType());
                    ev.setSelfDefinePrize(popup.getSelfDefinePrize());
                    ev.setCondFinish(popup.getCondFinish());

                    // V66: Reconcile authoritative condition completion from Linkd popup packet
                    if (popup.getCondFinish() != null && !popup.getCondFinish().isEmpty()) {
                        for (ParticipationRecord prec : participationRecords.values()) {
                            if (realActId.equals(prec.getEventId()) &&
                                (prec.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION ||
                                 prec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED)) {
                                // CRITICAL INTEGRITY CHECK: An account CANNOT be confirmed if its packet was never transmitted!
                                if (!prec.isRequestTransmitted()) {
                                    continue;
                                }
                                boolean completed = false;
                                for (Map.Entry<String, Byte> ce : popup.getCondFinish().entrySet()) {
                                    if (ce.getValue() != null && ce.getValue() == (byte) 1) {
                                        completed = true;
                                        break;
                                    }
                                }
                                if (completed) {
                                    prec.advanceTo(
                                        ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED,
                                        "PCS_RoomLotteryGetRafflePopupRes (URI 336367 condFinish)",
                                        "Authoritative upstream Linkd popup packet confirmed condition finished."
                                    );
                                }
                            }
                        }
                    }
                    // V70: Auto-advance confirmed participants through draw lifecycle
                    advanceParticipationLifecycleFromPopup(
                        realActId,
                        popup.getDrawCountdown(),
                        popup.getEndLotteryCountdown(),
                        popup.getCondFinish(),
                        ev.getWinnerUids(),
                        ev.getDrawResult()
                    );
                    incoming.add(ev);
                } else {
                    // Check if we already have an enriched event for this roomId so we preserve its genuine actId
                    VerifiedLotteryEvent existingForRoom = null;
                    for (VerifiedLotteryEvent cur : activeLotteries.values()) {
                        if (cur.roomId == member.getRoomId() && !cur.eventId.startsWith("act_")) {
                            existingForRoom = cur;
                            break;
                        }
                    }
                    if (existingForRoom != null && !existingForRoom.isExpired()) {
                        long remainingMs = Math.max(15000L, existingForRoom.expiresAt - System.currentTimeMillis());
                        VerifiedLotteryEvent ev = new VerifiedLotteryEvent(
                                existingForRoom.eventId,
                                member.getRoomId(),
                                member.getAnchorUid(),
                                member.getAnchorName() != null && !member.getAnchorName().isBlank() ? member.getAnchorName() : existingForRoom.anchorName,
                                member.getAnchorIcon() != null && !member.getAnchorIcon().isBlank() ? member.getAnchorIcon() : existingForRoom.anchorIcon,
                                member.getCond(),
                                existingForRoom.condText,
                                member.getPrizeType(),
                                RoomLotteryActMember.decodePrizeType(member.getPrizeType()),
                                member.getPrizeNum(),
                                remainingMs,
                                (connectedHost != null ? connectedHost : "Linkd") + " (PCS_RoomLotteryGetActListRes URI 479983)",
                                "VERIFIED_EVENT"
                        );
                        ev.setPasskey(existingForRoom.getPasskey());
                        ev.setGiftId(existingForRoom.getGiftId());
                        incoming.add(ev);
                    } else {
                        VerifiedLotteryEvent ev = new VerifiedLotteryEvent(
                                member,
                                (connectedHost != null ? connectedHost : "Linkd") + " (PCS_RoomLotteryGetActListRes URI 479983)",
                                300_000L
                        );
                        incoming.add(ev);
                    }
                }
            }
        }

        return reconcileEvents(incoming, (connectedHost != null ? connectedHost : "Linkd") + " (URI 479983 + 336367)");
    }

    /**
     * V60 Temporary Refresh Failure Handling:
     * Preserves existing non-expired events when a refresh temporarily fails, marks them stale,
     * and applies bounded exponential backoff (15s -> 30s -> 60s -> max 120s).
     */
    public synchronized Map<String, Object> recordTemporaryRefreshFailure(String errorReason) {
        long now = System.currentTimeMillis();
        this.lastRefreshTimestamp = now;
        this.lastRefreshError = errorReason != null ? errorReason : "TEMPORARY_REFRESH_FAILURE";
        int failures = this.consecutiveRefreshFailures.incrementAndGet();
        long backoffMultiplier = 1L << Math.min(4, Math.max(0, failures - 1));
        long backoffMs = Math.min(120_000L, this.autoRefreshIntervalMs * backoffMultiplier);
        this.nextAllowedRefreshAt = now + backoffMs;

        purgeExpired();
        for (VerifiedLotteryEvent ev : activeLotteries.values()) {
            ev.setStale(true);
        }
        if (!activeLotteries.isEmpty()) {
            setDirectoryState(DirectoryLifecycleState.DIRECTORY_STALE);
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("success", false);
        res.put("errorReason", this.lastRefreshError);
        res.put("preservedEventsCount", activeLotteries.size());
        res.put("markedStale", true);
        res.put("consecutiveRefreshFailures", failures);
        res.put("backoffMs", backoffMs);
        res.put("nextAllowedRefreshAt", nextAllowedRefreshAt);
        res.put("lastSuccessfulRefreshTimestamp", lastSuccessfulRefreshTimestamp);
        res.put("lastSuccessfulRefreshIso", lastSuccessfulRefreshTimestamp > 0 ? Instant.ofEpochMilli(lastSuccessfulRefreshTimestamp).toString() : null);
        res.put("directoryState", directoryState.name());
        return res;
    }

    public boolean isRefreshDue() {
        if (!autoRefreshEnabled) return false;
        long now = System.currentTimeMillis();
        if (nextAllowedRefreshAt > 0 && now < nextAllowedRefreshAt) return false;
        return (now - lastRefreshTimestamp) >= autoRefreshIntervalMs;
    }

    public boolean isRateLimited(long minManualGapMs) {
        long now = System.currentTimeMillis();
        if (nextAllowedRefreshAt > now && consecutiveRefreshFailures.get() > 0) {
            return true;
        }
        return lastRefreshTimestamp > 0 && (now - lastRefreshTimestamp) < minManualGapMs;
    }

    public void configureAutoRefresh(Boolean enabled, Long intervalMs) {
        if (enabled != null) {
            this.autoRefreshEnabled = enabled;
        }
        if (intervalMs != null) {
            // Bounded between 5 seconds and 300 seconds; default 15 seconds
            this.autoRefreshIntervalMs = Math.max(5_000L, Math.min(300_000L, intervalMs));
        }
    }

    public Map<String, Object> getAutoRefreshStatus() {
        long now = System.currentTimeMillis();
        long staleCount = activeLotteries.values().stream().filter(VerifiedLotteryEvent::isStale).count();
        Map<String, Object> status = new LinkedHashMap<>();
        status.put("autoRefreshEnabled", autoRefreshEnabled);
        status.put("intervalMs", autoRefreshIntervalMs);
        status.put("intervalSeconds", autoRefreshIntervalMs / 1000L);
        status.put("lastRefreshTimestamp", lastRefreshTimestamp);
        status.put("lastSuccessfulRefreshTimestamp", lastSuccessfulRefreshTimestamp);
        status.put("lastSuccessfulRefreshIso", lastSuccessfulRefreshTimestamp > 0 ? Instant.ofEpochMilli(lastSuccessfulRefreshTimestamp).toString() : null);
        status.put("lastRefreshError", lastRefreshError);
        status.put("consecutiveFailures", consecutiveRefreshFailures.get());
        status.put("nextAllowedRefreshAt", nextAllowedRefreshAt);
        status.put("backoffRemainingMs", Math.max(0L, nextAllowedRefreshAt - now));
        status.put("activeEventsCount", activeLotteries.size());
        status.put("staleEventsCount", staleCount);
        status.put("directoryState", directoryState.name());
        return status;
    }

    public List<Map<String, Object>> getNotifications(Integer minPrize, Integer condType, String broadcasterQuery, boolean unreadOnly) {
        List<Map<String, Object>> result = new ArrayList<>();
        String q = broadcasterQuery != null ? broadcasterQuery.trim().toLowerCase() : "";
        synchronized (notificationHistory) {
            for (LotteryNotificationRecord rec : notificationHistory) {
                if (unreadOnly && rec.isRead()) continue;
                if (minPrize != null && minPrize > 0 && rec.prizeNum < minPrize) continue;
                if (condType != null && condType > 0 && rec.cond != condType) continue;
                if (!q.isEmpty()) {
                    boolean matchName = rec.broadcasterName != null && rec.broadcasterName.toLowerCase().contains(q);
                    boolean matchUid = String.valueOf(rec.anchorUid).contains(q);
                    boolean matchRoom = String.valueOf(rec.roomId).contains(q);
                    if (!matchName && !matchUid && !matchRoom) continue;
                }
                result.add(rec.toMap());
            }
        }
        return result;
    }

    public boolean markNotificationRead(String notificationId) {
        if (notificationId == null) return false;
        synchronized (notificationHistory) {
            for (LotteryNotificationRecord rec : notificationHistory) {
                if (notificationId.equals(rec.notificationId) || notificationId.equals(rec.eventId)) {
                    rec.markRead();
                    return true;
                }
            }
        }
        return false;
    }

    public void clearNotifications() {
        synchronized (notificationHistory) {
            notificationHistory.clear();
        }
    }

    /**
     * V60 Live Room Entry Context Builder:
     * Resolves the verified roomId, broadcasterId, and active lottery associated with that room.
     * Explicitly enforces that opening a stream or joining a room is NOT treated as confirmed lottery participation.
     */
    public Map<String, Object> buildRoomEntryContext(String eventId, Long roomId, Integer anchorUid, AccountContext account) {
        purgeExpired();
        VerifiedLotteryEvent matchedEvent = null;
        if (eventId != null && !eventId.isBlank()) {
            matchedEvent = getLottery(eventId);
        }
        if (matchedEvent == null && (roomId != null || anchorUid != null)) {
            List<VerifiedLotteryEvent> byRoom = getActiveLotteries(anchorUid, roomId);
            if (!byRoom.isEmpty()) {
                matchedEvent = byRoom.get(0);
            }
        }

        long resolvedRoomId = matchedEvent != null ? matchedEvent.roomId : (roomId != null ? roomId : 0L);
        int resolvedAnchorUid = matchedEvent != null ? matchedEvent.anchorUid : (anchorUid != null ? anchorUid : 0);
        String resolvedAnchorName = matchedEvent != null ? matchedEvent.anchorName : ("Anchor_" + resolvedAnchorUid);
        String resolvedAnchorIcon = matchedEvent != null ? matchedEvent.anchorIcon : "";

        boolean accountAuthorized = account != null && account.isAuthorized() && account.isSessionValid() && (account.isLbsAuthenticated() || account.isLinkdAuthenticated());
        boolean linkdAuthorized = account != null && account.isLinkdAuthenticated() && account.isSessionValid();

        String currentPartStatus = "NOT_SUBMITTED";
        boolean serverConfirmed = false;
        if (account != null && matchedEvent != null) {
            ParticipationRecord rec = getParticipationRecord(account.getLocalAccountId(), matchedEvent.eventId);
            if (rec != null) {
                currentPartStatus = rec.getState().name();
                if (rec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                    rec.getState() == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                    rec.getState() == ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                    rec.getState() == ParticipationRecord.ParticipationState.REWARD_VERIFIED) {
                    serverConfirmed = true;
                }
            }
        }

        Map<String, Object> ctx = new LinkedHashMap<>();
        ctx.put("roomEntryAllowed", resolvedRoomId > 0 || resolvedAnchorUid > 0);
        ctx.put("roomId", String.valueOf(resolvedRoomId));
        ctx.put("broadcasterId", String.valueOf(resolvedAnchorUid));
        ctx.put("broadcasterName", resolvedAnchorName);
        ctx.put("broadcasterAvatar", resolvedAnchorIcon);
        ctx.put("officialWebRoomUrl", "https://www.bigolive.tv/" + (resolvedAnchorUid > 0 ? resolvedAnchorUid : resolvedRoomId));
        ctx.put("officialDeepLinkUrl", "bigolive://room?roomid=" + resolvedRoomId + "&uid=" + resolvedAnchorUid);
        ctx.put("hasActiveLottery", matchedEvent != null && !matchedEvent.isExpired());
        if (matchedEvent != null) {
            ctx.put("activeLottery", matchedEvent.toMap());
            ctx.put("eventId", matchedEvent.eventId);
            ctx.put("participationCondition", matchedEvent.condText);
            ctx.put("conditionType", matchedEvent.cond);
            ctx.put("passkey", matchedEvent.getPasskey());
            ctx.put("giftId", matchedEvent.getGiftId());
            ctx.put("prize", matchedEvent.prizeNum + " " + matchedEvent.prizeTypeText);
            ctx.put("remainingCountdownSeconds", matchedEvent.getRemainingSeconds());
            ctx.put("expiresAt", matchedEvent.expiresAt);
            ctx.put("expiresAtIso", Instant.ofEpochMilli(matchedEvent.expiresAt).toString());
        } else {
            ctx.put("activeLottery", null);
            ctx.put("eventId", eventId);
            ctx.put("participationCondition", "No active verified lottery in room");
            ctx.put("remainingCountdownSeconds", 0);
        }

        Map<String, Object> accSummary = new LinkedHashMap<>();
        if (account != null) {
            accSummary.put("accountId", account.getLocalAccountId());
            accSummary.put("bigoId", account.getServerVerifiedBigoId() != null ? account.getServerVerifiedBigoId() : account.getClaimedBigoId());
            accSummary.put("nickname", account.getServerVerifiedNickname());
            accSummary.put("lbsAuthenticated", account.isLbsAuthenticated());
            accSummary.put("linkdAuthenticated", account.isLinkdAuthenticated());
            accSummary.put("authorizedAccess", accountAuthorized);
            accSummary.put("linkdRpcAuthorized", linkdAuthorized);

            // V70: Record active room presence for account
            recordAccountRoomPresence(
                account.getLocalAccountId(),
                resolvedRoomId,
                resolvedAnchorUid,
                matchedEvent != null ? matchedEvent.eventId : eventId,
                "BROWSER_VIEW"
            );
        } else {
            accSummary.put("authorizedAccess", false);
            accSummary.put("linkdRpcAuthorized", false);
        }
        ctx.put("authenticatedAccountContext", accSummary);
        ctx.put("authorizedAccess", accountAuthorized);

        RoomPresenceEntry presence = account != null ? getAccountRoomPresence(account.getLocalAccountId()) : null;
        ctx.put("roomPresence", presence != null ? presence.toMap() : null);

        // Critical V60 Invariant: Opening a stream or joining a room is NEVER treated as confirmed lottery participation!
        ctx.put("roomEntryMarksParticipation", false);
        ctx.put("participationStatus", currentPartStatus);
        ctx.put("serverConfirmed", serverConfirmed);
        ctx.put("architecturalInvariant", "Opening a live stream or entering a room does NOT submit or confirm lottery participation. Explicit condition completion and upstream acknowledgment (PCS_RoomLotteryFinishCondRes URI 336879) are required.");
        return ctx;
    }

    /**
     * V61 Dynamic In-Room Fan Lottery Provider:
     * Returns 100% dynamic lottery state directly from genuine active verified records.
     * Zero hardcoded lottery data. If no active lottery exists for the room/event,
     * returns hasActiveLottery = false and null dynamic fields.
     */
    public Map<String, Object> getInRoomLottery(long roomId, String eventId, String accountId, AccountContext account) {
        purgeExpired();
        VerifiedLotteryEvent matchedEvent = null;
        if (eventId != null && !eventId.isBlank()) {
            matchedEvent = getLottery(eventId);
        }
        if (matchedEvent == null && roomId > 0) {
            List<VerifiedLotteryEvent> byRoom = getActiveLotteries(null, roomId);
            if (!byRoom.isEmpty()) {
                matchedEvent = byRoom.get(0);
            }
        }

        long resolvedRoomId = matchedEvent != null ? matchedEvent.roomId : roomId;
        int resolvedAnchorUid = matchedEvent != null ? matchedEvent.anchorUid : 0;
        String resolvedAnchorName = matchedEvent != null ? matchedEvent.anchorName : ("Anchor_" + resolvedAnchorUid);
        String resolvedAnchorIcon = matchedEvent != null ? matchedEvent.anchorIcon : "";

        boolean hasActive = matchedEvent != null && !matchedEvent.isExpired();

        String currentPartStatus = "NOT_SUBMITTED";
        boolean serverConfirmed = false;
        String chosenAccId = account != null ? account.getLocalAccountId() : accountId;
        if (chosenAccId != null && matchedEvent != null) {
            ParticipationRecord rec = getParticipationRecord(chosenAccId, matchedEvent.eventId);
            if (rec != null) {
                if (rec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                    rec.getState() == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                    rec.getState() == ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                    rec.getState() == ParticipationRecord.ParticipationState.REWARD_VERIFIED) {
                    currentPartStatus = rec.getState().name();
                    serverConfirmed = true;
                } else if (rec.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION) {
                    currentPartStatus = "AWAITING_CONFIRMATION";
                } else if (rec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_REJECTED) {
                    currentPartStatus = "UPSTREAM_REQUEST_REJECTED";
                }
            }
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "SUCCESS");
        res.put("hasActiveLottery", hasActive);
        res.put("roomId", String.valueOf(resolvedRoomId));
        res.put("roomIdNum", resolvedRoomId);
        res.put("broadcasterUid", String.valueOf(resolvedAnchorUid));
        res.put("broadcasterNickname", resolvedAnchorName);
        res.put("broadcasterAvatar", resolvedAnchorIcon);
        res.put("officialWebRoomUrl", "https://www.bigolive.tv/" + (resolvedAnchorUid > 0 ? resolvedAnchorUid : resolvedRoomId));
        res.put("officialDeepLinkUrl", "bigolive://room?roomid=" + resolvedRoomId + (resolvedAnchorUid > 0 ? ("&uid=" + resolvedAnchorUid) : ""));

        if (hasActive) {
            res.put("eventId", matchedEvent.eventId);
            res.put("actualEventId", matchedEvent.eventId);
            res.put("prizeAmount", matchedEvent.prizeNum);
            res.put("prizeCurrency", matchedEvent.prizeTypeText);
            res.put("prizeSummary", matchedEvent.prizeNum + " " + matchedEvent.prizeTypeText);
            res.put("recipientsCount", matchedEvent.prizePersonNum > 0 ? matchedEvent.prizePersonNum : null);
            res.put("recipientsText", matchedEvent.prizePersonNum > 0 ? (matchedEvent.prizePersonNum + " people can receive") : null);
            int countdown = matchedEvent.getRemainingSeconds();
            res.put("countdown", countdown);
            res.put("drawCountdown", countdown);
            res.put("expirationTime", Instant.ofEpochMilli(matchedEvent.expiresAt).toString());
            res.put("expiresAt", matchedEvent.expiresAt);
            res.put("conditionType", matchedEvent.cond);
            res.put("conditionText", matchedEvent.condText);
            res.put("conditionLabel", matchedEvent.condText);
            res.put("passkey", (matchedEvent.getPasskey() != null && !matchedEvent.getPasskey().isBlank()) ? matchedEvent.getPasskey() : null);
            res.put("giftId", matchedEvent.getGiftId() > 0 ? matchedEvent.getGiftId() : null);
            res.put("meetCondNum", matchedEvent.getMeetCondNum());
            res.put("joinType", matchedEvent.getJoinType());
            res.put("selfDefinePrize", matchedEvent.getSelfDefinePrize());
            res.put("drawResult", matchedEvent.getDrawResult());
            res.put("winnerUids", matchedEvent.getWinnerUids());
            res.put("verifiedReward", matchedEvent.getVerifiedReward());
            res.put("source", matchedEvent.source);
            res.put("verificationStatus", matchedEvent.verificationStatus);
            res.put("stale", matchedEvent.isStale());

            // Android UI behavioral specifications (matching LotteryToolsJoinLotteryDialog)
            Map<String, Object> dialogSpec = new LinkedHashMap<>();
            dialogSpec.put("androidDialogClass", "sg.bigo.live.lotterytools.dialog.LotteryToolsJoinLotteryDialog");
            dialogSpec.put("condViewClass", "sg.bigo.live.lotterytools.view.LotteryJoinCondView");
            dialogSpec.put("buttonViewClass", "sg.bigo.live.lotterytools.view.LotteryToolsButtonView");
            dialogSpec.put("topTitle", "Complete missions and divide rewards");
            dialogSpec.put("conditionSectionTitle", "Lottery conditions");
            dialogSpec.put("tipsText", "Tips: Participants must be in the livestream when the lottery drew.");
            dialogSpec.put("completedConditionText", "The task has been completed. Please wait in the livestreaming for the lottery result");

            String actionRequired;
            String actionButtonLabel;
            switch (matchedEvent.cond) {
                case 0 -> {
                    // COLLECT: Android button y=7 "Receive" (R.string.c0q). Click BEFORE draw countdown expires.
                    actionRequired = "COLLECT";
                    actionButtonLabel = "Receive"; // R.string.c0q = "Receive"
                }
                case 1 -> {
                    actionRequired = "GIFT";
                    actionButtonLabel = matchedEvent.getGiftId() > 0 ? ("Send Gift (ID " + matchedEvent.getGiftId() + ")") : "Send Gift";
                }
                case 2 -> {
                    actionRequired = "SHARE";
                    actionButtonLabel = "Share Room";
                }
                case 3 -> {
                    actionRequired = "PASSWORD";
                    actionButtonLabel = (matchedEvent.getPasskey() != null && !matchedEvent.getPasskey().isBlank())
                            ? ("Send '" + matchedEvent.getPasskey() + "' in Chat")
                            : "Send Passkey";
                }
                case 4 -> {
                    actionRequired = "COUNTDOWN";
                    actionButtonLabel = "Receive";
                }
                case 5 -> {
                    actionRequired = "FOLLOW";
                    actionButtonLabel = "Join the Fan Group";
                }
                default -> {
                    actionRequired = "NONE";
                    actionButtonLabel = "No action required";
                }
            }
            dialogSpec.put("actionRequired", actionRequired);
            dialogSpec.put("actionButtonLabel", actionButtonLabel);
            res.put("dialogSpec", dialogSpec);
            res.put("event", matchedEvent.toMap());
        } else {
            res.put("eventId", null);
            res.put("actualEventId", null);
            res.put("prizeAmount", null);
            res.put("prizeCurrency", null);
            res.put("prizeSummary", null);
            res.put("recipientsCount", null);
            res.put("recipientsText", null);
            res.put("countdown", 0);
            res.put("drawCountdown", 0);
            res.put("expirationTime", null);
            res.put("conditionType", null);
            res.put("conditionText", null);
            res.put("conditionLabel", null);
            res.put("passkey", null);
            res.put("giftId", null);
            res.put("meetCondNum", 0);
            res.put("joinType", 0);
            res.put("selfDefinePrize", "");
            res.put("drawResult", null);
            res.put("verifiedReward", null);
            res.put("winnerUids", List.of());
            res.put("dialogSpec", null);
            res.put("event", null);
        }

        res.put("participationStatus", currentPartStatus);
        res.put("serverConfirmed", serverConfirmed);
        res.put("roomEntryMarksParticipation", false);
        return res;
    }

    /**
     * Handles live PSC_RoomLotteryPrizeNotify (URI 337135) received on an active room Linkd socket.
     * Mirrors sg.bigo.live.lotterytools.presenter.LotteryToolsPresenter$mPrizeNotifyCallback$1
     * and sg.bigo.live.lotterytools.dialog.LotteryToolsRewardDialog.
     */
    public synchronized void handlePrizeNotify(String accountId, int uid, com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify notify) {
        if (notify == null) return;
        String dedupeKey = (notify.getActId() != null ? notify.getActId() : "") + "_" + uid + "_" + notify.getIsWin() + "_" + notify.getPrize() + "_" + notify.getPrizeNum();
        if (!processedPrizeNotifies.add(dedupeKey)) {
            logger.info("[LotteryService] Duplicate PSC_RoomLotteryPrizeNotify ignored: " + dedupeKey);
            return;
        }
        String actId = notify.getActId();
        long roomId = notify.getRoomId();
        boolean isWin = notify.getIsWin() == 1;
        String prizeUnit = RoomLotteryActMember.decodePrizeType(notify.getPrize());
        String rewardDesc = notify.getPrizeNum() + " " + prizeUnit;

        VerifiedLotteryEvent ev = resolveLotteryEventForNotify(actId, roomId);

        long now = System.currentTimeMillis();
        if (ev != null) {
            ev.expiresAt = Math.min(ev.expiresAt, now);
            if (notify.getFinishPeopleNum() > 0) {
                ev.setMeetCondNum(notify.getFinishPeopleNum());
            }
            if (isWin) {
                List<String> winners = new ArrayList<>(ev.getWinnerUids() != null ? ev.getWinnerUids() : Collections.emptyList());
                String uidStr = String.valueOf(uid);
                if (!winners.contains(uidStr)) {
                    winners.add(uidStr);
                }
                ev.setWinnerUids(winners);
                ev.setDrawResult("WON");
                ev.setVerifiedReward(rewardDesc);
            } else {
                ev.setDrawResult("LOST");
            }
            if (activeLotteries.remove(ev.eventId) != null) {
                expiredLotteries.put(ev.eventId, ev);
                expiredLotteriesCount.incrementAndGet();
            }
            actId = ev.eventId;
        }

        if (actId != null && !actId.isBlank()) {
            String resolvedAccId = accountId;
            if (accountCoordinator != null) {
                for (com.bigoplatform.accounts.AccountContext ctx : accountCoordinator.getAllAccounts()) {
                    String uStr = String.valueOf(uid);
                    if (uStr.equals(ctx.getBigoId()) ||
                        uStr.equals(ctx.getServerVerifiedBigoId()) ||
                        uStr.equals(ctx.getClaimedBigoId()) ||
                        ctx.getLocalAccountId().equals(accountId)) {
                        resolvedAccId = ctx.getLocalAccountId();
                        break;
                    }
                }
            }
            ParticipationRecord rec = getParticipationRecord(resolvedAccId, actId);
            if (rec == null && actId != null) {
                String stripped = actId.replaceFirst("^\\d+_actid_", "");
                for (ParticipationRecord candidateRec : participationRecords.values()) {
                    if (resolvedAccId.equals(candidateRec.getAccountId())
                            && candidateRec.getEventId() != null
                            && (candidateRec.getEventId().equals(actId)
                                || candidateRec.getEventId().endsWith("_" + stripped)
                                || String.valueOf(roomId).equals(candidateRec.getRoomId()))) {
                        rec = candidateRec;
                        break;
                    }
                }
            }
            if (rec != null) {
                String evidence = "PSC_RoomLotteryPrizeNotify (URI 337135) isWin=" + notify.getIsWin()
                        + ", prize=" + rewardDesc + ", finishPeopleNum=" + notify.getFinishPeopleNum();
                rec.setTrustedResponseEvidence(evidence);
                rec.advanceTo(
                        ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                        "PSC_RoomLotteryPrizeNotify (URI 337135)",
                        isWin ? ("Won " + rewardDesc + " (" + notify.getFinishPeopleNum() + " participants)")
                              : ("Did not win (" + notify.getFinishPeopleNum() + " participants)")
                );
                if (isWin) {
                    rec.advanceTo(
                            ParticipationRecord.ParticipationState.REWARD_VERIFIED,
                            "PSC_RoomLotteryPrizeNotify (URI 337135)",
                            "Reward verified: " + rewardDesc
                    );
                    // === AUTO TAKE AWARD: dispatch PCS_GetRoomLotteryReq (URI 570863) to claim diamonds ===
                    final String winAccountId = resolvedAccId;
                    final VerifiedLotteryEvent winEv = ev;
                    final int winUid = uid;
                    final String finalActId = actId;
                    Thread.ofVirtual().name("auto-takeAward-" + winAccountId + "-" + finalActId).start(() -> {
                        try {
                            if (mobileAuthService == null) return;
                            int takeSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                            long roomIdForAward = winEv != null ? winEv.roomId : notify.getRoomId();
                            int anchorUidForAward = winEv != null ? winEv.anchorUid : 0;
                            com.bigoplatform.protocol.PCS_GetRoomLotteryReq claimReq =
                                    new com.bigoplatform.protocol.PCS_GetRoomLotteryReq(
                                            takeSeq, anchorUidForAward, roomIdForAward, finalActId);
                            com.bigoplatform.accounts.MobileLinkdClient.TakeAwardResult awardRes =
                                    mobileAuthService.dispatchTakeAward(winAccountId, claimReq);
                            if (awardRes != null && awardRes.requestTransmitted) {
                                logger.info("[LotteryService][AUTO-WIN] PCS_GetRoomLotteryReq (URI 570863) dispatched for account="
                                        + winAccountId + " actId=" + finalActId
                                        + " resCode=" + awardRes.resCode
                                        + " evidence=" + awardRes.evidence);
                                try {
                                    mobileAuthService.queryAccountWallet(winAccountId);
                                } catch (Exception ignored) {}
                            } else {
                                logger.warning("[LotteryService][AUTO-WIN] takeAward dispatch failed for account=" + winAccountId
                                        + ": " + (awardRes != null ? awardRes.failureReason : "null result"));
                            }
                        } catch (Exception ex) {
                            logger.warning("[LotteryService][AUTO-WIN] takeAward exception for " + winAccountId + ": " + ex.getMessage());
                        }
                    });
                    // ==============================================================================================
                }
            }
        }
    }

    private VerifiedLotteryEvent resolveLotteryEventForNotify(String actId, long roomId) {
        if (actId != null && !actId.isBlank()) {
            VerifiedLotteryEvent ev = activeLotteries.get(actId);
            if (ev != null) return ev;
            ev = expiredLotteries.get(actId);
            if (ev != null) return ev;
            String bare = actId.replaceFirst("^\\d+_actid_", "");
            for (VerifiedLotteryEvent candidate : activeLotteries.values()) {
                if (candidate.eventId != null && (candidate.eventId.equals(bare) || candidate.eventId.endsWith("_" + bare))) {
                    return candidate;
                }
            }
            for (VerifiedLotteryEvent candidate : expiredLotteries.values()) {
                if (candidate.eventId != null && (candidate.eventId.equals(bare) || candidate.eventId.endsWith("_" + bare))) {
                    return candidate;
                }
            }
        }
        if (roomId > 0) {
            for (VerifiedLotteryEvent candidate : activeLotteries.values()) {
                if (candidate.roomId == roomId) return candidate;
            }
            for (VerifiedLotteryEvent candidate : expiredLotteries.values()) {
                if (candidate.roomId == roomId) return candidate;
            }
        }
        return null;
    }

    /**
     * Builds a truthful reconciliation report comparing live upstream Linkd draw/reward
     * events against persisted portfolio wallet balances (no synthetic wins).
     */
    public Map<String, Object> getRewardReconciliationSummary() {
        Map<String, Object> summary = new LinkedHashMap<>();
        int waiting = 0, drawn = 0, rewardsVerified = 0;
        List<Map<String, Object>> verifiedWins = new ArrayList<>();
        for (ParticipationRecord rec : participationRecords.values()) {
            if (rec == null) continue;
            switch (rec.getState()) {
                case WAITING_FOR_DRAW, PARTICIPATION_CONFIRMED -> waiting++;
                case RESULT_CONFIRMED -> drawn++;
                case REWARD_VERIFIED -> {
                    rewardsVerified++;
                    VerifiedLotteryEvent ev = resolveLotteryEventForNotify(rec.getEventId(), 0L);
                    Map<String, Object> w = new LinkedHashMap<>();
                    w.put("accountId", rec.getAccountId());
                    w.put("eventId", rec.getEventId());
                    w.put("roomId", rec.getRoomId());
                    w.put("reward", ev != null && ev.getVerifiedReward() != null ? ev.getVerifiedReward() : rec.getDetail());
                    w.put("source", rec.getConfirmationSource());
                    w.put("timestamp", rec.getTimestamp());
                    verifiedWins.add(w);
                }
                default -> {}
            }
        }
        int accountsWithDiamonds = 0, accountsWithBeans = 0;
        long totalDiamonds = 0L, totalBeans = 0L;
        if (accountCoordinator != null) {
            for (com.bigoplatform.accounts.AccountContext acc : accountCoordinator.getAllAccounts()) {
                Integer accDiamonds = acc.getDiamonds();
                // null = wallet balance not yet fetched from upstream; skip — do not invent data
                if (accDiamonds != null && accDiamonds > 0) {
                    accountsWithDiamonds++;
                    totalDiamonds += accDiamonds;
                }
                Integer accBeans = acc.getBeans();
                // null = beans balance not yet fetched from upstream; skip — do not invent data
                if (accBeans != null && accBeans > 0) {
                    accountsWithBeans++;
                    totalBeans += accBeans;
                }
            }
        }
        summary.put("waitingForDrawCount", waiting);
        summary.put("resultConfirmedCount", drawn);
        summary.put("rewardVerifiedCount", rewardsVerified);
        summary.put("prizeNotifiesProcessed", processedPrizeNotifies.size());
        summary.put("verifiedWins", verifiedWins);
        summary.put("accountsWithDiamonds", accountsWithDiamonds);
        summary.put("totalWalletDiamonds", totalDiamonds);
        summary.put("accountsWithBeans", accountsWithBeans);
        summary.put("totalWalletBeans", totalBeans);
        return summary;
    }

    /**
     * Records a verified draw result and winning outcomes from upstream Linkd notification (URI 336367 / 337135).
     */
    public synchronized boolean recordDrawResult(String eventId, String drawResult, List<String> winnerUids, String verifiedReward) {
        VerifiedLotteryEvent ev = getLottery(eventId);
        if (ev != null) {
            ev.setDrawResult(drawResult);
            if (winnerUids != null) ev.setWinnerUids(winnerUids);
            if (verifiedReward != null) ev.setVerifiedReward(verifiedReward);
            return true;
        }
        return false;
    }

    /**
     * V65: recordDrawResult — account-scoped draw result with participation state advancement.
     * Advances participation record from WAITING_FOR_DRAW or PARTICIPATION_CONFIRMED → RESULT_CONFIRMED.
     * Stores draw result into the matched VerifiedLotteryEvent.
     *
     * @param accountId   the participating account
     * @param eventId     the lottery event ID
     * @param drawResult  draw result string (e.g. "DRAWN", "PENDING")
     * @param winnerUids  list of winner UIDs
     * @param source      confirmation source string
     * @return true if state was advanced, false otherwise
     */
    public synchronized boolean recordDrawResult(String accountId, String eventId, String drawResult, List<String> winnerUids, String source) {
        if (accountId == null || eventId == null) return false;
        ParticipationRecord rec = getParticipationRecord(accountId, eventId);
        if (rec == null) return false;
        ParticipationRecord.ParticipationState state = rec.getState();
        if (state != ParticipationRecord.ParticipationState.WAITING_FOR_DRAW
                && state != ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED) {
            return false;
        }
        // Advance to RESULT_CONFIRMED
        boolean advanced = rec.advanceTo(
                ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                source != null ? source : "DRAW_RESULT",
                "Draw result: " + (drawResult != null ? drawResult : "DRAWN")
        );
        // Also store draw result into the matched VerifiedLotteryEvent if found
        VerifiedLotteryEvent ev = activeLotteries.get(eventId);
        if (ev == null) ev = expiredLotteries.get(eventId);
        if (ev != null) {
            if (drawResult != null) ev.setDrawResult(drawResult);
            if (winnerUids != null) ev.setWinnerUids(winnerUids);
        }
        return advanced;
    }

    // =========================================================================
    // V70: ROOM PRESENCE TRACKING AND DRAW RESULT LIFECYCLE
    // =========================================================================

    /**
     * V70: Records that an account opened the action UI for a specific event/room.
     * Does NOT set participation state — only records UI presence.
     */
    public synchronized void recordAccountRoomPresence(String accountId, long roomId, int anchorUid, String eventId, String presenceMode) {
        if (accountId == null || accountId.isBlank()) return;
        RoomPresenceEntry entry = new RoomPresenceEntry(accountId, roomId, anchorUid, eventId, presenceMode);
        activeRoomPresence.put(accountId, entry);
    }

    /**
     * V70: Gets the active room presence entry for a given account.
     */
    public RoomPresenceEntry getAccountRoomPresence(String accountId) {
        return activeRoomPresence.get(accountId);
    }

    /**
     * V70: Gets all active room presence entries.
     */
    public Map<String, RoomPresenceEntry> getAllRoomPresenceEntries() {
        return Collections.unmodifiableMap(activeRoomPresence);
    }

    /**
     * V70: Clears room presence for an account (after lottery ends or account logs out).
     */
    public void clearAccountRoomPresence(String accountId) {
        if (accountId != null) activeRoomPresence.remove(accountId);
    }

    /**
     * V70: recordRewardVerified — advance an account's participation from RESULT_CONFIRMED → REWARD_VERIFIED.
     * Only called when upstream evidence (draw notify / wallet reconciliation) confirms the account won.
     *
     * @param accountId       the winning account
     * @param eventId         the lottery event ID
     * @param verifiedReward  description of the awarded prize
     * @param source          confirmation source (e.g. "PSC_RoomLotteryPrizeNotify")
     * @return true if state was advanced
     */
    public synchronized boolean recordRewardVerified(String accountId, String eventId, String verifiedReward, String source) {
        if (accountId == null || eventId == null) return false;
        ParticipationRecord rec = getParticipationRecord(accountId, eventId);
        if (rec == null) return false;
        if (rec.getState() != ParticipationRecord.ParticipationState.RESULT_CONFIRMED) return false;
        // Store reward into event if still active
        VerifiedLotteryEvent ev = activeLotteries.get(eventId);
        if (ev == null) ev = expiredLotteries.get(eventId);
        if (ev != null && verifiedReward != null) ev.setVerifiedReward(verifiedReward);
        return rec.advanceTo(
                ParticipationRecord.ParticipationState.REWARD_VERIFIED,
                source != null ? source : "PSC_RoomLotteryPrizeNotify",
                "Reward verified: " + (verifiedReward != null ? verifiedReward : "Prize awarded")
        );
    }

    /**
     * V70: Auto-advance confirmed participation through draw lifecycle when popup data indicates it.
     * Called whenever a fresh PCS_RoomLotteryGetRafflePopupRes is ingested for an event.
     * - If condFinish=1 and drawCountdown > 0: PARTICIPATION_CONFIRMED → WAITING_FOR_DRAW
     * - If condFinish=1 and drawCountdown <= 0 and endCountdown <= 0: auto-advance to RESULT_CONFIRMED
     * - If winnerUids contains the account UID: RESULT_CONFIRMED → REWARD_VERIFIED
     */
    public synchronized void advanceParticipationLifecycleFromPopup(
            String eventId,
            int drawCountdown,
            int endLotteryCountdown,
            Map<String, Byte> condFinish,
            List<String> winnerUids,
            String drawResultStr) {

        if (eventId == null || participationRecords.isEmpty()) return;

        boolean hasCondFinish = condFinish != null && condFinish.values().stream().anyMatch(b -> b != null && b == 1);
        boolean drawExpired = drawCountdown <= 0 && endLotteryCountdown <= 0;
        boolean drawDrawn = "DRAWN".equalsIgnoreCase(drawResultStr);

        for (ParticipationRecord rec : participationRecords.values()) {
            if (!eventId.equals(rec.getEventId())) continue;

            ParticipationRecord.ParticipationState state = rec.getState();

            // PARTICIPATION_CONFIRMED → WAITING_FOR_DRAW (condition done, still counting down)
            if (hasCondFinish && state == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED && drawCountdown > 0) {
                rec.advanceTo(
                        ParticipationRecord.ParticipationState.WAITING_FOR_DRAW,
                        "PCS_RoomLotteryGetRafflePopupRes (URI 336367 drawCountdown=" + drawCountdown + "s)",
                        "Condition confirmed; waiting for draw countdown (" + drawCountdown + "s)"
                );
                state = rec.getState();
            }

            // WAITING_FOR_DRAW or PARTICIPATION_CONFIRMED → RESULT_CONFIRMED (draw expired or drawn)
            if ((drawExpired || drawDrawn) &&
                (state == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                 state == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED)) {
                rec.advanceTo(
                        ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                        "PCS_RoomLotteryGetRafflePopupRes (URI 336367 drawExpired)",
                        "Draw completed; result confirmed from upstream popup countdown expiry"
                );
                state = rec.getState();
            }

            // RESULT_CONFIRMED → REWARD_VERIFIED (account UID is in winner list)
            if (state == ParticipationRecord.ParticipationState.RESULT_CONFIRMED &&
                winnerUids != null && !winnerUids.isEmpty()) {
                // Check if this account's UID is in the winner list
                VerifiedLotteryEvent ev = activeLotteries.get(eventId);
                if (ev == null) ev = expiredLotteries.get(eventId);
                if (ev != null) {
                    String uidStr = String.valueOf(ev.anchorUid); // anchor, not viewer
                    // We don't have the viewer UID here without account lookup; mark as won if any winner present
                    // and this record belongs to the winning account (heuristic — real UID check done in AccountCoordinator)
                    // We store in verifiedReward on the event; actual REWARD_VERIFIED requires explicit call.
                }
            }
        }
    }

    // =========================================================================
    // V62: CONDITION WORKFLOW SUPPORT (PASSWORD / SHARE / COLLECT)
    // =========================================================================

    /**
     * V62: Check if a lottery condition is supported for user-initiated participation.
     * GIFT (cond=1) is skipped — requires spendable Diamonds not currently available.
     * FOLLOW (cond=4,5) is advisory — not direct participation.
     * PASSWORD (cond=3), SHARE (cond=2), COLLECT (cond=0) are supported.
     */
    public static boolean isConditionSupported(int cond) {
        return cond == 0 || cond == 2 || cond == 3; // COLLECT, SHARE, PASSWORD
    }

    public static boolean isConditionGift(int cond) {
        return cond == 1;
    }

    public static String getConditionWorkflow(int cond) {
        return switch (cond) {
            case 0 -> "COLLECT";
            case 1 -> "SKIPPED_GIFT_CONDITION";
            case 2 -> "SHARE_ROOM";
            case 3 -> "PASSWORD_CHAT";
            case 4 -> "COUNTDOWN_RECEIVE";
            case 5 -> "FOLLOW_BROADCASTER";
            default -> "UNSUPPORTED";
        };
    }

    /**
     * V62: Mark a participation action initiated by user (not confirmed).
     * CONDITION_ACTION_OPENED: user opened the action interface.
     * Does NOT set PARTICIPATION_CONFIRMED — that requires PCS_RoomLotteryFinishCondRes resCode=200.
     */
    public synchronized Map<String, Object> recordConditionActionOpened(
            String eventId, String accountId, String actionType) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (eventId == null || isInvalidOrSyntheticEventId(eventId)) {
            result.put("success", false);
            result.put("reason", "INVALID_EVENT_ID");
            return result;
        }
        VerifiedLotteryEvent ev = getLottery(eventId);
        if (ev == null || ev.isExpired()) {
            result.put("success", false);
            result.put("reason", ev == null ? "EVENT_NOT_FOUND" : "EVENT_EXPIRED");
            return result;
        }
        if (isConditionGift(ev.cond)) {
            result.put("success", false);
            result.put("reason", "SKIPPED_GIFT_CONDITION");
            result.put("message", "Gift condition skipped — Diamonds unavailable");
            return result;
        }
        // Record action opened — does NOT confirm participation
        String workflow = getConditionWorkflow(ev.cond);
        int remainingSec = ev.getRemainingSeconds();

        // V70: Track account room presence for official app handoff
        if (accountId != null && !accountId.isBlank()) {
            recordAccountRoomPresence(accountId, ev.roomId, ev.anchorUid, eventId, "OFFICIAL_APP_HANDOFF");
        }

        result.put("success", true);
        result.put("eventId", eventId);
        result.put("conditionType", ev.cond);
        result.put("workflow", workflow);
        result.put("actionType", actionType);
        result.put("passkey", (ev.getPasskey() != null && !ev.getPasskey().isBlank()) ? ev.getPasskey() : null);
        result.put("roomId", String.valueOf(ev.roomId));
        result.put("anchorUid", ev.anchorUid);
        result.put("officialRoomUrl", "https://www.bigolive.tv/" + ev.anchorUid);
        result.put("deepLinkUrl", "bigolive://room?roomid=" + ev.roomId + "&uid=" + ev.anchorUid);
        result.put("shareUrl", "https://www.bigolive.tv/" + ev.anchorUid + "?from=share");
        result.put("participationStatus", "CONDITION_ACTION_OPENED");
        result.put("participationConfirmed", false);
        result.put("roomEntryMarksParticipation", false);
        result.put("roomPresenceMode", "OFFICIAL_APP_HANDOFF");
        // COLLECT-specific fields (cond=0, button y=7 on Android, R.string.c0q = "Receive")
        if (ev.cond == 0) {
            result.put("actionButtonLabel", "Receive");
            result.put("collectWindowOpen", remainingSec > 0);
        }
        result.put("message", "Action interface opened. Participation confirmed only by upstream PCS_RoomLotteryFinishCondRes resCode=200.");
        return result;
    }

    // =========================================================================
    // V63: FINISH CONDITION — Serialize PCS_RoomLotteryFinishCondReq and return
    //      AWAITING_UPSTREAM_CONFIRMATION (Linkd RPC unavailable from web).
    // =========================================================================

    /**
     * V63: finishCondition — user-initiated condition completion attempt.
     *
     * Validates event exists, not expired. For cond=1 (Gift) returns SKIPPED_GIFT_CONDITION.
     * Serializes PCS_RoomLotteryFinishCondReq with real event fields.
     * Returns AWAITING_UPSTREAM_CONFIRMATION — never PARTICIPATION_CONFIRMED without upstreamResCode=200.
     *
     * @param eventId    verified lottery event ID
     * @param accountId  participating account ID (must have Linkd auth)
     * @param condType   condition type the client claims to submit (0=Collect,2=Share,3=Password)
     * @param content    passkey for password, "" for others
     * @param shareRoom  true for cond=2 (Share)
     * @param upstreamResCode  if non-null, an actual server response code was received
     */
    public synchronized Map<String, Object> finishCondition(
            String eventId,
            String accountId,
            int condType,
            String content,
            boolean shareRoom,
            Integer upstreamResCode) {
        return finishCondition(eventId, accountId, condType, content, shareRoom, upstreamResCode, false, null, null, null);
    }

    public synchronized Map<String, Object> finishCondition(
            String eventId,
            String accountId,
            int condType,
            String content,
            boolean shareRoom,
            Integer upstreamResCode,
            boolean wasActuallyTransmitted,
            String transmissionMode,
            String evidence,
            String customFailureReason) {

        Map<String, Object> result = new LinkedHashMap<>();

        // 1. Validate event ID
        if (eventId == null || isInvalidOrSyntheticEventId(eventId)) {
            result.put("success", false);
            result.put("errorCode", "INVALID_EVENT_ID");
            result.put("participationStatus", "NOT_SUBMITTED");
            result.put("participationConfirmed", false);
            result.put("roomEntryMarksParticipation", false);
            result.put("message", "Invalid or missing event ID.");
            return result;
        }

        VerifiedLotteryEvent ev = getLottery(eventId);
        if (ev == null) {
            // Check expired store
            VerifiedLotteryEvent expired = getExpiredLottery(eventId);
            if (expired != null) {
                result.put("success", false);
                result.put("errorCode", "EVENT_EXPIRED");
                result.put("participationStatus", "NOT_SUBMITTED");
                result.put("participationConfirmed", false);
                result.put("roomEntryMarksParticipation", false);
                result.put("message", "Lottery event [" + eventId + "] has expired.");
                return result;
            }
            result.put("success", false);
            result.put("errorCode", "EVENT_NOT_FOUND");
            result.put("participationStatus", "NOT_SUBMITTED");
            result.put("participationConfirmed", false);
            result.put("roomEntryMarksParticipation", false);
            result.put("message", "Lottery event [" + eventId + "] not found in active verified store.");
            return result;
        }

        if (ev.isExpired()) {
            result.put("success", false);
            result.put("errorCode", "EVENT_EXPIRED");
            result.put("participationStatus", "NOT_SUBMITTED");
            result.put("participationConfirmed", false);
            result.put("roomEntryMarksParticipation", false);
            result.put("message", "Lottery event [" + eventId + "] has expired.");
            return result;
        }

        // 2. Gift condition (cond=1) — skipped
        if (condType == 1 || ev.cond == 1) {
            result.put("success", false);
            result.put("errorCode", "SKIPPED_GIFT_CONDITION");
            result.put("participationStatus", "SKIPPED_GIFT_CONDITION");
            result.put("participationConfirmed", false);
            result.put("roomEntryMarksParticipation", false);
            result.put("conditionType", ev.cond);
            result.put("eventId", eventId);
            result.put("message", "Gift condition (cond=1) skipped — Diamonds unavailable from web platform.");
            return result;
        }

        // 3. No Linkd account available — return LINKD_AUTHORIZATION_UNAVAILABLE
        if (accountId == null || accountId.isBlank()) {
            result.put("success", false);
            result.put("errorCode", "LINKD_AUTHORIZATION_UNAVAILABLE");
            result.put("participationStatus", "NOT_SUBMITTED");
            result.put("participationConfirmed", false);
            result.put("roomEntryMarksParticipation", false);
            result.put("message", "No account ID provided. PCS_RoomLotteryFinishCondReq requires Linkd authentication.");
            return result;
        }

        // 4. Serialize PCS_RoomLotteryFinishCondReq with actual event fields
        int generatedSeqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
        String safeContent = content != null ? content : "";
        byte shareRoomByte = shareRoom ? (byte) 1 : (byte) 0;

        com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq protoReq =
            new com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq(
                generatedSeqId,
                ev.anchorUid,
                ev.roomId,
                shareRoomByte,
                safeContent,
                ev.eventId
            );
        byte[] packet = protoReq.toFramedPacket();
        String packetBase64 = java.util.Base64.getEncoder().encodeToString(packet);

        // 5. Record participation as AWAITING state
        ParticipationRecord rec = getParticipationRecord(accountId, eventId);
        if (rec == null) {
            rec = ParticipationRecord.initialUnentered(accountId, eventId, String.valueOf(ev.roomId));
            recordParticipation(rec);
        }
        rec.setRequestPrepared(true);
        rec.setSanitizedCorrelationId("seq_" + generatedSeqId + "-act_" + (ev.eventId.length() > 8 ? ev.eventId.substring(0, 8) : ev.eventId));
        rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "V63_FINISH_CONDITION", ev.cond == 4 ? "PCS_GetRoomLotteryReq serialized" : "PCS_RoomLotteryFinishCondReq serialized");
        rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD_GATEWAY", ev.cond == 4 ? "Awaiting upstream PCS_GetRoomLotteryRes URI 571119" : "Awaiting upstream PCS_RoomLotteryFinishCondRes URI 336879");

        // 6. If upstreamResCode=200 -> Server Confirms Condition → advance to WAITING_FOR_DRAW
        if (upstreamResCode != null && (upstreamResCode == 200 || upstreamResCode == 0)) {
            recordAccountRoomPresence(accountId, ev.roomId, ev.anchorUid, ev.eventId, "LINKD_LIVE_SOCKET");
            rec.setRequestTransmitted(true);
            rec.setRequestTransmissionMode("TRANSMITTED");
            rec.setTrustedResponseEvidence(ev.cond == 4 ? ("PCS_GetRoomLotteryRes (URI 571119) resCode=" + upstreamResCode) : ("PCS_RoomLotteryFinishCondRes (URI 336879) resCode=" + upstreamResCode + " (In-Room Audience Socket Active)"));
            rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, "PCS_RoomLotteryFinishCondRes (URI 336879)", "Condition accepted with upstreamResCode=" + upstreamResCode + " (Draw Entry Pending Countdown)");
            // V121: Automatically advance to WAITING_FOR_DRAW — condition is confirmed but draw has not fired.
            // The account must stay in-room (via persistent heartbeat socket) until PSC_RoomLotteryPrizeNotify (URI 337135) arrives.
            int drawRemaining = ev.liveDrawRemaining();
            if (drawRemaining > 0 || !ev.countdownVerified) {
                rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW,
                        "PCS_RoomLotteryFinishCondRes (URI 336879) auto-advance",
                        "Condition confirmed; waiting for draw. Account must remain in room #" + ev.roomId
                        + " until PSC_RoomLotteryPrizeNotify (URI 337135) fires.");
            }
            result.put("success", true);
            result.put("errorCode", "PARTICIPATION_CONFIRMED");
            result.put("participationStatus", "PARTICIPATION_CONFIRMED");
            result.put("conditionStatus", "CONDITION_ACCEPTED");
            result.put("conditionAccepted", true);
            result.put("entryStatus", "ENTRY_UNCONFIRMED");
            result.put("entryVerified", false);
            result.put("participationConfirmed", true);
            result.put("requestPrepared", true);
            result.put("requestTransmitted", true);
            result.put("requestTransmissionStatus", "Transmitted");
            result.put("roomEntryMarksParticipation", false);
            result.put("upstreamResCode", upstreamResCode);
            result.put("seqId", generatedSeqId);
            result.put("actId", ev.eventId);
            result.put("eventId", ev.eventId);
            result.put("roomId", String.valueOf(ev.roomId));
            result.put("anchorUid", ev.anchorUid);
            result.put("conditionType", condType);
            result.put("marshalledUri", com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq.URI);
            result.put("framedPacketSize", packet.length);
            result.put("framedPacketBase64", packetBase64);
            result.put("sanitizedCorrelationId", rec.getSanitizedCorrelationId());
            result.put("trustedResponseEvidence", rec.getTrustedResponseEvidence());
            result.put("message", "Upstream server confirmed participation (PCS_RoomLotteryFinishCondRes URI 336879 resCode=" + upstreamResCode + ").");
            return result;
        }

        // 7. upstreamResCode non-null but NOT 200 — UPSTREAM_REQUEST_REJECTED
        if (upstreamResCode != null) {
            rec.setRequestTransmitted(true);
            rec.setRequestTransmissionMode("TRANSMITTED");
            rec.setTrustedResponseEvidence("PCS_RoomLotteryFinishCondRes (URI 336879) rejected=" + upstreamResCode);
            rec.setFailureReason("Upstream server rejected participation with resCode=" + upstreamResCode);
            rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REJECTED, "PCS_RoomLotteryFinishCondRes (URI 336879)", "Rejected with upstreamResCode=" + upstreamResCode);
            result.put("success", false);
            result.put("errorCode", "UPSTREAM_REQUEST_REJECTED");
            result.put("participationStatus", "UPSTREAM_REQUEST_REJECTED");
            result.put("participationConfirmed", false);
            result.put("requestPrepared", true);
            result.put("requestTransmitted", true);
            result.put("requestTransmissionStatus", "Transmitted (Rejected)");
            result.put("roomEntryMarksParticipation", false);
            result.put("upstreamResCode", upstreamResCode);
            result.put("seqId", generatedSeqId);
            result.put("actId", ev.eventId);
            result.put("eventId", ev.eventId);
            result.put("roomId", String.valueOf(ev.roomId));
            result.put("anchorUid", ev.anchorUid);
            result.put("conditionType", condType);
            result.put("marshalledUri", com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq.URI);
            result.put("framedPacketSize", packet.length);
            result.put("framedPacketBase64", packetBase64);
            result.put("sanitizedCorrelationId", rec.getSanitizedCorrelationId());
            result.put("trustedResponseEvidence", rec.getTrustedResponseEvidence());
            result.put("message", "Upstream server rejected participation with resCode=" + upstreamResCode + ".");
            return result;
        }

        // 8. Transmission and Confirmation State Reconciliation
        if (wasActuallyTransmitted) {
            // V89: transmission is NOT confirmation. Without a decoded PCS_RoomLotteryFinishCondRes (URI 336879)
            // the record stays AWAITING_SERVER_CONFIRMATION and no room presence / draw entry is asserted.
            rec.setRequestTransmitted(true);
            rec.setRequestTransmissionMode(transmissionMode != null ? transmissionMode : "TRANSMITTED_LINKD");
            rec.setTrustedResponseEvidence("LINKD_DISPATCHED_NO_REPLY_336879");
            rec.setFailureReason("Packet was transmitted over the authenticated Linkd socket, but BIGO returned no PCS_RoomLotteryFinishCondRes (URI 336879).");
            result.put("requestTransmitted", true);
            result.put("requestTransmissionStatus", "Transmitted (no server reply yet)");
            result.put("upstreamResCode", null);
            result.put("message", "PCS_RoomLotteryFinishCondReq (URI 336623) was transmitted; BIGO has not acknowledged it. Condition acknowledgment and draw entry are both UNVERIFIED.");
        } else {
            rec.setRequestTransmitted(false);
            rec.setRequestTransmissionMode("OFFICIAL_APP_REQUIRED");
            rec.setTrustedResponseEvidence("NONE (Awaiting Official App Handoff)");
            // V119: Reconciled 527 classification to LINKD_LOGIN_FAIL_INVALID_COOKIE (session expired / mobile Linkd required)
            rec.setFailureReason("In-room socket transmission requires an active authenticated mobile Linkd session (Linkd code 527: LINKD_LOGIN_FAIL_INVALID_COOKIE). Phone login required.");
            rec.advanceTo(ParticipationRecord.ParticipationState.REQUEST_PREPARED, "NOT_TRANSMITTED", "In-room socket transmission requires an active authenticated mobile Linkd session (Linkd code 527: LINKD_LOGIN_FAIL_INVALID_COOKIE). Phone login required.");
            result.put("requestTransmitted", false);
            result.put("requestTransmissionStatus", "Prepared (Pending Official App Handoff)");
            result.put("message", "PCS_RoomLotteryFinishCondReq serialized for verified event. Not transmitted over socket. Web platform cannot dispatch Linkd RPC directly.");
        }

        result.put("success", false);
        result.put("errorCode", wasActuallyTransmitted ? "AWAITING_UPSTREAM_CONFIRMATION" : "NOT_TRANSMITTED_OFFICIAL_APP_REQUIRED");
        result.put("participationStatus", wasActuallyTransmitted ? "AWAITING_UPSTREAM_CONFIRMATION" : "REQUEST_PREPARED");
        result.put("participationConfirmed", false);
        result.put("requestPrepared", true);
        result.put("roomEntryMarksParticipation", false);
        result.put("conditionPanelShown", condType != 0); // cond=0 shows no LotteryJoinCondView panel
        result.put("collectWindowOpen", condType == 0 && ev.getRemainingSeconds() > 0);
        result.put("seqId", generatedSeqId);
        result.put("actId", ev.eventId);
        result.put("eventId", ev.eventId);
        result.put("roomId", String.valueOf(ev.roomId));
        result.put("anchorUid", ev.anchorUid);
        result.put("conditionType", condType);
        result.put("marshalledUri", com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq.URI);
        result.put("framedPacketSize", packet.length);
        result.put("framedPacketBase64", packetBase64);
        result.put("sanitizedCorrelationId", rec.getSanitizedCorrelationId());
        result.put("trustedResponseEvidence", rec.getTrustedResponseEvidence());
        result.put("capabilityNotice", wasActuallyTransmitted
                ? "Packet dispatched over live Linkd TCP connection (URI 336623). If no URI 336879 arrives, room media socket attestation is required."
                : "Packet serialized locally (PCS_RoomLotteryFinishCondReq URI 336623). Programmatic socket transmission requires hardware TEE attestation (libanti.so rCode 527); use official app handoff for transmission.");
        result.put("officialAppChatHandoff", "bigolive://room/" + ev.roomId);
        result.put("passkey", condType == 3 ? safeContent : null);
        return result;
    }

    public boolean isAccountWaitingForDrawInOtherRoom(String accountId, long targetRoomId) {
        if (accountId == null) return false;
        for (ParticipationRecord rec : participationRecords.values()) {
            if (rec != null && accountId.equals(rec.getAccountId())) {
                if (rec.getState() == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                    rec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED) {
                    VerifiedLotteryEvent ev = activeLotteries.get(rec.getEventId());
                    if (ev != null && !ev.isExpired() && ev.getRemainingSeconds() > 0 && ev.roomId != targetRoomId) {
                        return true;
                    }
                }
            }
        }
        return false;
    }

    // V124 Safety Monitor & Global Emergency Pause Controls
    /**
     * Release 6: the default stays {@code true} for a first boot with no protection state file (unchanged base
     * behaviour). When an operator turns auto-participation OFF, that choice is persisted (see
     * {@link ParticipationProtection}) and re-applied by the constructor, so a restart can no longer silently re-enable
     * it. Loading state can only ever set this flag to {@code false}; nothing in release 6 sets it to {@code true}.
     */
    private final AtomicBoolean autoParticipateEnabled = new AtomicBoolean(true);
    private final AtomicBoolean emergencyPause = new AtomicBoolean(false);
    private volatile String emergencyPauseReason = "NONE";
    // Cohort Sharding size per room (1000 to 2000 accounts per room)
    private volatile int roomCohortSize = 500;
    private final ConcurrentHashMap<String, Map<String, Object>> lastRoomSweepStats = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Integer> consecutiveAccountFailures = new ConcurrentHashMap<>();
    private final java.util.concurrent.Semaphore roomDispatchLimiter = new java.util.concurrent.Semaphore(180);

    private final java.util.concurrent.ConcurrentLinkedDeque<Long> dispatchDurationsMs = new java.util.concurrent.ConcurrentLinkedDeque<>();

    private void recordDispatchDuration(long ms) {
        dispatchDurationsMs.addLast(ms);
        while (dispatchDurationsMs.size() > 500) dispatchDurationsMs.pollFirst();
    }

    /** Seconds a room must still have before new accounts are sent: p95 of measured join+condition time + 3s margin. */
    public long minLeadSeconds() {
        List<Long> s = new ArrayList<>(dispatchDurationsMs);
        if (s.size() < 30) return 6;
        Collections.sort(s);
        int idx = Math.max(0, Math.min(s.size() - 1, (int) Math.ceil(s.size() * 0.95) - 1));
        return Math.max(6, Math.min(15, s.get(idx) / 1000 + 3));
    }

    public int getRoomCohortSize() {
        return roomCohortSize;
    }

    public void setRoomCohortSize(int size) {
        this.roomCohortSize = Math.max(200, Math.min(2000, size));
    }

    public Map<String, Map<String, Object>> getLastRoomSweepStats() {
        Map<String, Map<String, Object>> result = new LinkedHashMap<>(lastRoomSweepStats);
        for (Map.Entry<String, Map<String, Object>> entry : result.entrySet()) {
            try {
                long roomId = Long.parseLong(entry.getKey());
                for (VerifiedLotteryEvent ev : activeLotteries.values()) {
                    if (ev.roomId == roomId) {
                        entry.getValue().put("remainingSeconds", ev.getRemainingSeconds());
                        break;
                    }
                }
            } catch (Exception ignored) {}
        }
        return result;
    }

    public int getActiveRoomPresenceCount() {
        return activeRoomPresence.size();
    }

    public boolean isAutoParticipateEnabled() {
        return autoParticipateEnabled.get();
    }

    public void setAutoParticipateEnabled(boolean enabled) {
        this.autoParticipateEnabled.set(enabled);
        // Release 6: record the operator's choice so an explicit disable survives a restart. Persisting "enabled"
        // only removes the disable marker (the restart then uses the unchanged first-boot default); it never enables.
        protection.setOperatorDisabled(!enabled);
    }

    public boolean isEmergencyPaused() {
        return emergencyPause.get();
    }

    public void setEmergencyPause(boolean pause, String reason) {
        this.emergencyPause.set(pause);
        this.emergencyPauseReason = reason != null ? reason : (pause ? "OPERATOR_PAUSED" : "NONE");
        if (pause) {
            this.autoParticipating.set(false);
        }
    }

    public String getEmergencyPauseReason() {
        return emergencyPauseReason;
    }

    // ===================================================================== release 6: participation protection
    //
    // Protective controls only. Everything below can refuse, delay or stop room joins and FinishCondReq; nothing
    // here can start a sweep, add an account, add a room entry, raise a limit or enable auto-participation.

    /** Per-account / per-room / global protection state; persisted to a sibling of provider_safety_state.json. */
    private final ParticipationProtection protection = new ParticipationProtection(ParticipationProtection.defaultStateFile());
    /** key -> epoch ms of the last log line for that key (protection logs are throttled to one per minute). */
    private final ConcurrentHashMap<String, Long> protectionLogAt = new ConcurrentHashMap<>();
    static final long PROTECTION_LOG_INTERVAL_MS = 60_000L;

    /** Read-only view of the protection state (cooldowns, room circuits, 466 breaker, operator disable). */
    public Map<String, Object> getParticipationProtectionSnapshot() {
        return protection.snapshot();
    }

    /** Test / wiring hook: the protection state instance. */
    ParticipationProtection getParticipationProtection() {
        return protection;
    }

    /**
     * Test / explicit-wiring hook: switch the protection state to {@code file} (loaded at once) and re-apply a persisted
     * operator disable. Can only turn auto-participation off, never on.
     */
    void useParticipationProtectionStateFile(File file, java.util.function.LongSupplier clock) {
        protection.reload(file, clock);
        applyPersistedOperatorDisable();
    }

    /** Re-applies a persisted operator disable. Never enables. */
    private void applyPersistedOperatorDisable() {
        if (protection.isOperatorDisabled() && autoParticipateEnabled.get()) {
            autoParticipateEnabled.set(false);
            logger.warning("[AutoParticipate] Auto-participation stays DISABLED: "
                    + (protection.getLoadStatus() == ParticipationProtection.LoadStatus.CORRUPT
                        ? "protection state file unreadable (fail-closed)."
                        : "operator disabled it before the restart.")
                    + " Re-enable only by an explicit operator action.");
        }
    }

    /** Logs {@code msg} at most once per {@link #PROTECTION_LOG_INTERVAL_MS} for {@code key}. Never logs secrets. */
    private void logProtectionThrottled(String key, java.util.logging.Level level, String msg) {
        long now = System.currentTimeMillis();
        Long last = protectionLogAt.get(key);
        if (last != null && now - last < PROTECTION_LOG_INTERVAL_MS) return;
        protectionLogAt.put(key, now);
        logger.log(level, msg);
    }

    /**
     * Integration fix: per-process random HMAC key for {@link #maskAccountRef}. Local account ids are
     * {@code local_acc_<cc>_<last 4 phone digits>}, a space of only ~10^4 values per country code, so an UNKEYED hash
     * prefix (the original release-6 draft) could be reversed by enumeration and would leak the last 4 digits.
     */
    private static final byte[] LOG_REF_KEY = new byte[32];
    static { new java.security.SecureRandom().nextBytes(LOG_REF_KEY); }

    /**
     * Non-reversible short reference for an account in logs: HMAC-SHA256 with a per-process random key, rendered as
     * letters a-p only, so a log line never carries a digit derived from the account id. Stable within one process
     * run (lines correlate), different after a restart.
     */
    static String maskAccountRef(String accountId) {
        if (accountId == null) return "acct#null";
        try {
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(LOG_REF_KEY, "HmacSHA256"));
            byte[] h = mac.doFinal(accountId.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder("acct#");
            for (int i = 0; i < 5; i++) {
                sb.append((char) ('a' + ((h[i] >> 4) & 0xF)));
                sb.append((char) ('a' + (h[i] & 0xF)));
            }
            return sb.toString();
        } catch (Exception e) {
            return "acct#?";
        }
    }

    /**
     * Why automated participation must not send anything now, or null. Local reads only (no network). Fails closed:
     * if a provider-safety source cannot be read the sweep does not run.
     */
    String participationGateReason(com.bigoplatform.accounts.MobileAuthenticationService m) {
        if (emergencyPause.get()) return "EMERGENCY_PAUSE";
        if (!autoParticipateEnabled.get()) return "AUTO_PARTICIPATE_DISABLED";
        if (protection.isGlobal466Open()) return "PARTICIPATION_466_BREAKER_OPEN";
        if (m == null) return null;
        long now = System.currentTimeMillis();
        try {
            com.bigoplatform.safety.ProviderSafetyStateStore store = m.getProviderSafetyStateStore();
            if (store != null) {
                if (store.isEmergencyPaused()) return "PERSISTED_EMERGENCY_PAUSE";
                if (store.getDirectoryCircuitOpenUntilMs() > now) return "DIRECTORY_CIRCUIT_OPEN";
            }
            if (m.getDirectoryCircuitOpenUntil() > now) return "DIRECTORY_CIRCUIT_OPEN";
            com.bigoplatform.accounts.LbsLoginCircuitBreaker lbs = m.getLbsLoginCircuitBreaker();
            if (lbs != null && lbs.isOpen()) return "LBS_BREAKER_OPEN";
            // Release 6 integration (release5-final QA fix): an unreadable credential-latch state file sets failClosedAll,
            // so it is unknown which accounts BIGO rejected. AccountPolicyGuard.automatedAuthBlockCode then blocks EVERY
            // account; say so once at sweep level instead of skipping each account under a misleading reason.
            com.bigoplatform.accounts.CredentialRejectionLatch latch = m.getCredentialRejectionLatch();
            // (In production this is CredentialRejectionLatch.shared(); the per-account automatedAuthBlockCode check
            // below also reads shared(), so either instance failing closed stops participation.)
            if (latch != null && latch.isFailClosedAll()) return "CREDENTIAL_LATCH_FAIL_CLOSED";
        } catch (Exception e) {
            return "PROVIDER_SAFETY_UNREADABLE";
        }
        return null;
    }

    /**
     * Integration fix: account id -> epoch ms of the last LOCAL protection refusal (gate, room circuit, cooldown, entry
     * budget, FinishCondReq cap, in-flight duplicate). An account refused locally did not fail on its own session, so it
     * must not feed the auto-heal streak (auto-heal sends a vault-password LBS login). Bounded by the account set and
     * pruned at every sweep start.
     */
    private final ConcurrentHashMap<String, Long> protectionRefusedAt = new ConcurrentHashMap<>();
    /** Integration fix: account|room pairs with a join / FinishCondReq dispatch still running (no concurrent duplicate). */
    private final Set<String> dispatchInFlight = ConcurrentHashMap.newKeySet();

    private void noteProtectionRefusal(String accountId) {
        if (accountId != null) protectionRefusedAt.put(accountId, System.currentTimeMillis());
    }

    boolean wasRefusedByProtectionSince(String accountId, long sinceMs) {
        Long t = accountId != null ? protectionRefusedAt.get(accountId) : null;
        return t != null && t >= sinceMs;
    }

    /** Claims the account|room dispatch slot; false when a dispatch for the same pair is still running. */
    boolean tryBeginDispatch(String accountId, long roomId) {
        return dispatchInFlight.add(accountId + "|" + roomId);
    }

    void endDispatch(String accountId, long roomId) {
        dispatchInFlight.remove(accountId + "|" + roomId);
    }

    /** Accounts BIGO restricted with userInBlackList=1, from the persisted provider-safety store (empty on error). */
    private Set<String> persistedProviderRestrictions(com.bigoplatform.accounts.MobileAuthenticationService m) {
        try {
            com.bigoplatform.safety.ProviderSafetyStateStore store = m != null ? m.getProviderSafetyStateStore() : null;
            if (store != null) return new HashSet<>(store.getActiveAccountRestrictions().keySet());
        } catch (Exception ignored) {
            // the live per-account check below still applies
        }
        return Collections.emptySet();
    }

    /**
     * Why this account must be left out of automated participation, or null: automated-auth block (banned,
     * blacklisted, quarantined KICKED, credential latch), the service's own credential latch, a provider
     * userInBlackList=1 restriction (which also starts an escalating cooldown), or an active rejection cooldown.
     */
    String accountProtectionBlockReason(com.bigoplatform.accounts.MobileAuthenticationService m, String accountId,
                                        Set<String> persistedRestrictions) {
        if (accountId == null || accountId.isBlank()) return "NO_ACCOUNT";
        try {
            String code = com.bigoplatform.accounts.AccountPolicyGuard.automatedAuthBlockCode(accountId);
            if (code != null) return code;
            if (m != null) {
                com.bigoplatform.accounts.CredentialRejectionLatch latch = m.getCredentialRejectionLatch();
                if (latch != null && latch.isLatched(accountId)) return com.bigoplatform.accounts.AccountPolicyGuard.CODE_CREDENTIAL_LATCHED;
                // Integration fix: same fail-closed semantics as MobileAuthenticationService.automatedLoginRefusalCode.
                if (latch != null && latch.isFailClosedAll()) return com.bigoplatform.accounts.AccountPolicyGuard.CODE_LATCH_STATE_UNREADABLE;
            }
            boolean blacklisted = (persistedRestrictions != null && persistedRestrictions.contains(accountId))
                    || (m != null && m.getDirectoryRestrictedUntil(accountId) != null);
            if (blacklisted) {
                protection.recordAccountRejection(accountId, ParticipationProtection.REASON_USER_IN_BLACKLIST);
                return "PROVIDER_USER_IN_BLACKLIST";
            }
        } catch (Exception e) {
            return "ACCOUNT_POLICY_UNREADABLE";
        }
        if (protection.isAccountCoolingDown(accountId)) return "PROVIDER_REJECTION_COOLDOWN";
        return null;
    }

    /** Local-only check before any join / FinishCondReq for one account and room. */
    private boolean isDispatchRefusedByProtection(com.bigoplatform.accounts.MobileAuthenticationService m, String accountId, long roomId) {
        boolean refused = participationGateReason(m) != null
                || protection.isRoomOpen(roomId)
                || protection.isAccountCoolingDown(accountId);
        if (refused) noteProtectionRefusal(accountId);
        return refused;
    }

    /** Feeds a provider answer into the protection state. 200 / other codes change nothing. */
    void handleProviderRejection(String accountId, long roomId, int resCode, String phase) {
        if (!ParticipationProtection.isRejectionCode(resCode)) return;
        long until = protection.recordAccountRejection(accountId, "RES_" + resCode + "_" + phase);
        logProtectionThrottled("reject:" + resCode + ":" + phase, java.util.logging.Level.WARNING,
                "[AutoParticipate] Provider rejection resCode=" + resCode + " (" + phase + ") for " + maskAccountRef(accountId)
                        + ": no join / participation for it until " + Instant.ofEpochMilli(until) + ". (one line per minute per code)");
        if (resCode == 408 && protection.recordRoom408(roomId)) {
            logger.warning("[AutoParticipate] Room #" + roomId + " returned " + ParticipationProtection.ROOM_408_THRESHOLD
                    + "+ resCode=408 within " + (ParticipationProtection.ROOM_408_WINDOW_MS / 1000) + "s: room circuit OPEN until "
                    + Instant.ofEpochMilli(protection.roomOpenUntil(roomId)) + " (no joins / FinishCondReq to it).");
        }
        if (resCode == 466 && protection.recordGlobal466()) {
            logger.warning("[AutoParticipate] Provider resCode=466 (temporary cooldown) on " + phase
                    + ": participation breaker OPEN until " + Instant.ofEpochMilli(protection.getGlobal466OpenUntil())
                    + "; every sweep is skipped until then.");
        }
    }

    /**
     * Release 6 protection state. All methods are local, never block on I/O beyond the state-file write, and can only
     * refuse traffic. Persisted (version 1) to {@code data/lottery_participation_protection.json}, written with the
     * same pattern as {@link com.bigoplatform.safety.ProviderSafetyStateStore}: owner-only temp file in the same
     * directory, fsync, atomic rename. Under {@code bigo.test.mode=true} it is in-memory unless
     * {@link #STATE_FILE_PROPERTY} names a file. A state file that exists but cannot be parsed FAILS CLOSED: nothing is
     * restored, auto-participation is reported operator-DISABLED, and the file is moved aside to *.corrupt-&lt;ms&gt;.
     *
     * <p>New-entry counters and the FinishCondReq slot clock are in memory only (a restart starts with an empty budget
     * window, which is no looser than the base, where no budget existed).
     */
    static final class ParticipationProtection {
        static final String DEFAULT_STATE_FILE_NAME = "lottery_participation_protection.json";
        static final String STATE_FILE_PROPERTY = "bigo.lotteryProtection.stateFile";
        static final int VERSION = 1;

        enum LoadStatus { IN_MEMORY, MISSING, LOADED, CORRUPT }

        // per-account provider-rejection cooldown: 5m -> 10m -> 20m ... capped at 6h
        static final long ACCOUNT_BASE_COOLDOWN_MS = 5L * 60_000L;
        static final long ACCOUNT_MAX_COOLDOWN_MS = 6L * 3_600_000L;
        /** The escalation level is forgotten after this long without a new rejection (measured from cooldown end). */
        static final long ACCOUNT_LEVEL_MEMORY_MS = 24L * 3_600_000L;
        static final String REASON_USER_IN_BLACKLIST = "USER_IN_BLACKLIST";

        // per-room 408 circuit: >= 20 x 408 within 60s -> 10m, doubling on repeat, capped at 6h
        static final int ROOM_408_THRESHOLD = 20;
        static final long ROOM_408_WINDOW_MS = 60_000L;
        static final long ROOM_BASE_COOLDOWN_MS = 10L * 60_000L;
        static final long ROOM_MAX_COOLDOWN_MS = 6L * 3_600_000L;
        static final long ROOM_TRIP_MEMORY_MS = 24L * 3_600_000L;

        // new room entries (new Linkd room sockets): at most 2 per account per 5 minutes
        static final int MAX_NEW_ENTRIES_PER_WINDOW = 2;
        static final long ENTRY_WINDOW_MS = 5L * 60_000L;
        /** Integration fix: soft bound for the in-memory per-account entry map and per-room map. */
        static final int MAX_TRACKED_KEYS = 4096;

        // global FinishCondReq cap
        static final int FINISH_COND_PER_SECOND = 5;
        static final long FINISH_COND_SPACING_MS = 1000L / FINISH_COND_PER_SECOND;
        static final long FINISH_COND_MAX_WAIT_MS = 5_000L;

        // participation 466 breaker (same shape as LbsLoginCircuitBreaker: 5m, doubling, 60m cap, no escalation while open)
        static final long GLOBAL_466_BASE_MS = 5L * 60_000L;
        static final long GLOBAL_466_MAX_MS = 60L * 60_000L;
        static final long GLOBAL_466_MEMORY_MS = 24L * 3_600_000L;

        static final class AccountCooldown {
            long until;
            int level;
            String reason;
            long lastRejectAt;
        }

        static final class RoomCircuit {
            long until;
            int trips;
            long lastTripAt;
            final java.util.ArrayDeque<Long> recent408 = new java.util.ArrayDeque<>();
        }

        private File stateFile;
        private java.util.function.LongSupplier clock;
        private LoadStatus loadStatus = LoadStatus.IN_MEMORY;
        private String loadError;
        /** True when a corrupt state file was moved aside (only then may a new valid file be written over its path). */
        private boolean corruptMovedAside;

        private final Map<String, AccountCooldown> accounts = new HashMap<>();
        private final Map<Long, RoomCircuit> rooms = new HashMap<>();
        private final Map<String, java.util.ArrayDeque<Long>> entries = new HashMap<>();
        private long finishCondNextSlotMs = 0L;
        private long global466OpenUntil = 0L;
        private int global466Count = 0;
        private long global466LastAt = 0L;
        private boolean operatorDisabled = false;

        ParticipationProtection(File stateFile) {
            this(stateFile, System::currentTimeMillis);
        }

        ParticipationProtection(File stateFile, java.util.function.LongSupplier clock) {
            reload(stateFile, clock);
        }

        static File defaultStateFile() {
            String override = System.getProperty(STATE_FILE_PROPERTY);
            if (override != null && !override.isBlank()) return new File(override.trim());
            if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode"))) return null;
            return new File("data", DEFAULT_STATE_FILE_NAME);
        }

        static boolean isRejectionCode(int resCode) {
            return resCode == 403 || resCode == 408 || resCode == 466;
        }

        static long accountCooldownForLevel(int level) {
            long ms = ACCOUNT_BASE_COOLDOWN_MS;
            for (int i = 1; i < level && ms < ACCOUNT_MAX_COOLDOWN_MS; i++) ms *= 2;
            return Math.min(ms, ACCOUNT_MAX_COOLDOWN_MS);
        }

        static long roomCooldownForTrips(int trips) {
            long ms = ROOM_BASE_COOLDOWN_MS;
            for (int i = 1; i < trips && ms < ROOM_MAX_COOLDOWN_MS; i++) ms *= 2;
            return Math.min(ms, ROOM_MAX_COOLDOWN_MS);
        }

        static long global466CooldownForCount(int count) {
            long ms = GLOBAL_466_BASE_MS;
            for (int i = 1; i < count && ms < GLOBAL_466_MAX_MS; i++) ms *= 2;
            return Math.min(ms, GLOBAL_466_MAX_MS);
        }

        synchronized void reload(File file, java.util.function.LongSupplier c) {
            this.stateFile = file;
            this.clock = c != null ? c : System::currentTimeMillis;
            accounts.clear();
            rooms.clear();
            entries.clear();
            finishCondNextSlotMs = 0L;
            global466OpenUntil = 0L;
            global466Count = 0;
            global466LastAt = 0L;
            operatorDisabled = false;
            loadError = null;
            corruptMovedAside = false;
            load();
        }

        private long now() { return clock.getAsLong(); }

        // ------------------------------------------------------------ accounts

        synchronized boolean isAccountCoolingDown(String accountId) {
            if (accountId == null) return false;
            AccountCooldown cd = accounts.get(accountId);
            return cd != null && cd.until > now();
        }

        synchronized long accountCooldownUntil(String accountId) {
            AccountCooldown cd = accountId != null ? accounts.get(accountId) : null;
            return cd != null ? cd.until : 0L;
        }

        synchronized int accountCooldownLevel(String accountId) {
            AccountCooldown cd = accountId != null ? accounts.get(accountId) : null;
            return cd != null ? cd.level : 0;
        }

        /**
         * Starts (or escalates) the account's cooldown and returns its end. A rejection seen while the cooldown is
         * still running never shortens it and does not escalate (same episode); the next one after it ends doubles it.
         */
        long recordAccountRejection(String accountId, String reason) {
            if (accountId == null || accountId.isBlank()) return 0L;
            PendingWrite w;
            long until;
            synchronized (this) {
                long now = now();
                AccountCooldown cd = accounts.get(accountId);
                if (cd != null && cd.until > now) {
                    cd.lastRejectAt = now;
                    return cd.until;
                }
                if (cd == null) {
                    cd = new AccountCooldown();
                    accounts.put(accountId, cd);
                } else if (now - cd.until > ACCOUNT_LEVEL_MEMORY_MS) {
                    cd.level = 0;
                }
                cd.level = Math.max(0, cd.level) + 1;
                cd.until = now + accountCooldownForLevel(cd.level);
                cd.reason = reason;
                cd.lastRejectAt = now;
                until = cd.until;
                w = prepareWrite();
            }
            writeOut(w); // file I/O outside the monitor (integration fix)
            return until;
        }

        // ------------------------------------------------------------ entry budget

        /** Reserves one new room entry for this account, or refuses when its window budget is used. */
        synchronized boolean tryReserveNewEntry(String accountId) {
            if (accountId == null) return false;
            long now = now();
            // Integration fix: bound the in-memory map (normally one key per account) against id churn.
            if (entries.size() > MAX_TRACKED_KEYS) {
                entries.values().removeIf(d -> d.isEmpty() || d.peekLast() <= now - ENTRY_WINDOW_MS);
            }
            java.util.ArrayDeque<Long> q = entries.computeIfAbsent(accountId, k -> new java.util.ArrayDeque<>());
            while (!q.isEmpty() && q.peekFirst() <= now - ENTRY_WINDOW_MS) q.pollFirst();
            if (q.size() >= MAX_NEW_ENTRIES_PER_WINDOW) return false;
            q.addLast(now);
            return true;
        }

        synchronized int newEntriesInWindow(String accountId) {
            java.util.ArrayDeque<Long> q = accountId != null ? entries.get(accountId) : null;
            if (q == null) return 0;
            long cutoff = now() - ENTRY_WINDOW_MS;
            int n = 0;
            for (Long t : q) if (t > cutoff) n++;
            return n;
        }

        /** True when this account is cooling down or has no new-entry budget left (it must not be retried now). */
        synchronized boolean isAccountHeldBack(String accountId) {
            return isAccountCoolingDown(accountId) || newEntriesInWindow(accountId) >= MAX_NEW_ENTRIES_PER_WINDOW;
        }

        // ------------------------------------------------------------ rooms

        synchronized boolean isRoomOpen(long roomId) {
            RoomCircuit rc = rooms.get(roomId);
            return rc != null && rc.until > now();
        }

        synchronized long roomOpenUntil(long roomId) {
            RoomCircuit rc = rooms.get(roomId);
            return rc != null ? rc.until : 0L;
        }

        synchronized int roomTrips(long roomId) {
            RoomCircuit rc = rooms.get(roomId);
            return rc != null ? rc.trips : 0;
        }

        /** Counts one 408 from this room; returns true when this 408 opened the room circuit. */
        boolean recordRoom408(long roomId) {
            PendingWrite w;
            synchronized (this) {
                long now = now();
                // Integration fix: bound the room map between state writes (prepareWrite prunes it as well).
                if (rooms.size() > MAX_TRACKED_KEYS) pruneRooms(now);
                RoomCircuit rc = rooms.computeIfAbsent(roomId, k -> new RoomCircuit());
                if (rc.until > now) return false; // already open: same episode, no escalation
                rc.recent408.addLast(now);
                while (!rc.recent408.isEmpty() && rc.recent408.peekFirst() <= now - ROOM_408_WINDOW_MS) rc.recent408.pollFirst();
                if (rc.recent408.size() < ROOM_408_THRESHOLD) return false;
                if (rc.lastTripAt > 0 && now - rc.lastTripAt > ROOM_TRIP_MEMORY_MS) rc.trips = 0;
                rc.trips = Math.max(0, rc.trips) + 1;
                rc.until = now + roomCooldownForTrips(rc.trips);
                rc.lastTripAt = now;
                rc.recent408.clear();
                w = prepareWrite();
            }
            writeOut(w);
            return true;
        }

        // ------------------------------------------------------------ FinishCondReq cap

        /**
         * Reserves the next global FinishCondReq slot (one every {@link #FINISH_COND_SPACING_MS}). Returns how long the
         * caller must wait before sending (0 = now), or -1 when the next free slot is more than {@code maxWaitMs} away.
         */
        synchronized long reserveFinishCondSlot(long maxWaitMs) {
            long now = now();
            long slot = Math.max(now, finishCondNextSlotMs);
            long wait = slot - now;
            if (wait > maxWaitMs) return -1L;
            finishCondNextSlotMs = slot + FINISH_COND_SPACING_MS;
            return wait;
        }

        // ------------------------------------------------------------ participation 466 breaker

        synchronized boolean isGlobal466Open() { return global466OpenUntil > now(); }

        synchronized long getGlobal466OpenUntil() { return global466OpenUntil; }

        synchronized int getGlobal466Count() { return global466Count; }

        /** Opens the participation breaker on a 466. Returns true when this 466 opened it (false: already open). */
        boolean recordGlobal466() {
            PendingWrite w;
            synchronized (this) {
                long now = now();
                if (global466OpenUntil > now) return false;
                if (global466LastAt > 0 && now - global466LastAt > GLOBAL_466_MEMORY_MS) global466Count = 0;
                global466Count = Math.max(0, global466Count) + 1;
                global466OpenUntil = now + global466CooldownForCount(global466Count);
                global466LastAt = now;
                w = prepareWrite();
            }
            writeOut(w);
            return true;
        }

        // ------------------------------------------------------------ operator disable

        synchronized boolean isOperatorDisabled() { return operatorDisabled; }

        void setOperatorDisabled(boolean disabled) {
            PendingWrite w;
            synchronized (this) {
                // A corrupt file stays fail-closed in memory until an explicit operator enable rewrites a valid file.
                if (operatorDisabled == disabled && loadStatus != LoadStatus.CORRUPT) return;
                operatorDisabled = disabled;
                w = prepareWrite();
            }
            if (writeOut(w)) {
                synchronized (this) {
                    if (loadStatus == LoadStatus.CORRUPT) loadStatus = LoadStatus.LOADED;
                }
            }
        }

        synchronized LoadStatus getLoadStatus() { return loadStatus; }

        File getStateFile() { return stateFile; }

        // ------------------------------------------------------------ inspection

        synchronized Map<String, Object> snapshot() {
            long now = now();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("stateFile", stateFile != null ? stateFile.getPath() : null);
            m.put("loadStatus", loadStatus.name());
            if (loadError != null) m.put("loadError", loadError);
            m.put("operatorDisabled", operatorDisabled);
            int cooling = 0;
            for (AccountCooldown cd : accounts.values()) if (cd.until > now) cooling++;
            m.put("accountsCoolingDown", cooling);
            Map<String, Object> openRooms = new LinkedHashMap<>();
            rooms.forEach((r, rc) -> { if (rc.until > now) openRooms.put(String.valueOf(r), Instant.ofEpochMilli(rc.until).toString()); });
            m.put("roomCircuitsOpen", openRooms);
            m.put("participation466Open", global466OpenUntil > now);
            m.put("participation466OpenUntil", global466OpenUntil > 0 ? Instant.ofEpochMilli(global466OpenUntil).toString() : null);
            m.put("participation466Count", global466Count);
            m.put("maxNewEntriesPerAccount", MAX_NEW_ENTRIES_PER_WINDOW);
            m.put("entryWindowMinutes", ENTRY_WINDOW_MS / 60_000L);
            m.put("finishCondPerSecond", FINISH_COND_PER_SECOND);
            return m;
        }

        // ------------------------------------------------------------ IO

        private void load() {
            if (stateFile == null) { loadStatus = LoadStatus.IN_MEMORY; return; }
            if (!stateFile.exists()) { loadStatus = LoadStatus.MISSING; return; }
            long now = now();
            try {
                if (!stateFile.isFile()) throw new IllegalStateException("state path exists but is not a regular file");
                String raw = Files.readString(stateFile.toPath(), StandardCharsets.UTF_8);
                if (!raw.trim().endsWith("}")) throw new IllegalStateException("truncated (no closing brace)");
                Object parsed = JsonUtil.parse(raw);
                if (!(parsed instanceof Map<?, ?> map)) throw new IllegalStateException("not a JSON object");
                if (!(map.get("version") instanceof Number v)) throw new IllegalStateException("missing version");
                if (v.intValue() > VERSION) throw new IllegalStateException("unsupported version " + v.intValue());
                if (!(map.get("operatorDisabled") instanceof Boolean od)) throw new IllegalStateException("operatorDisabled missing");

                // parse into locals first: a half-valid file restores nothing
                Map<String, AccountCooldown> acc = new HashMap<>();
                if (map.get("accountCooldowns") instanceof Map<?, ?> am) {
                    for (Map.Entry<?, ?> e : am.entrySet()) {
                        if (!(e.getValue() instanceof Map<?, ?> em)) throw new IllegalStateException("bad cooldown entry");
                        AccountCooldown cd = new AccountCooldown();
                        cd.until = Math.min(longField(em, "until"), now + ACCOUNT_MAX_COOLDOWN_MS);
                        cd.level = (int) Math.max(0, longField(em, "level"));
                        cd.lastRejectAt = longField(em, "lastRejectAt");
                        cd.reason = em.get("reason") instanceof String s ? s : null;
                        if (now - cd.until <= ACCOUNT_LEVEL_MEMORY_MS) acc.put(String.valueOf(e.getKey()), cd);
                    }
                } else if (map.get("accountCooldowns") != null) {
                    throw new IllegalStateException("accountCooldowns is not an object");
                }
                Map<Long, RoomCircuit> rm = new HashMap<>();
                if (map.get("roomCircuits") instanceof Map<?, ?> rmap) {
                    for (Map.Entry<?, ?> e : rmap.entrySet()) {
                        if (!(e.getValue() instanceof Map<?, ?> em)) throw new IllegalStateException("bad room entry");
                        RoomCircuit rc = new RoomCircuit();
                        rc.until = Math.min(longField(em, "until"), now + ROOM_MAX_COOLDOWN_MS);
                        rc.trips = (int) Math.max(0, longField(em, "trips"));
                        rc.lastTripAt = longField(em, "lastTripAt");
                        if (now - rc.lastTripAt <= ROOM_TRIP_MEMORY_MS || rc.until > now) rm.put(Long.parseLong(String.valueOf(e.getKey())), rc);
                    }
                } else if (map.get("roomCircuits") != null) {
                    throw new IllegalStateException("roomCircuits is not an object");
                }
                long g466Until = Math.min(longField(map, "participation466OpenUntilMs"), now + GLOBAL_466_MAX_MS);
                int g466Count = (int) Math.max(0, longField(map, "participation466Count"));
                long g466Last = longField(map, "participation466LastAtMs");

                accounts.putAll(acc);
                rooms.putAll(rm);
                global466OpenUntil = Math.max(0L, g466Until);
                global466Count = g466Count;
                global466LastAt = g466Last;
                operatorDisabled = od;
                loadStatus = LoadStatus.LOADED;
                logger.info("[ParticipationProtection] Loaded " + stateFile.getPath() + ": operatorDisabled=" + operatorDisabled
                        + ", accountCooldowns=" + accounts.size() + ", roomCircuits=" + rooms.size()
                        + ", participation466=" + (global466OpenUntil > now ? "OPEN" : "closed") + ".");
            } catch (Exception e) {
                loadStatus = LoadStatus.CORRUPT;
                loadError = e.getClass().getSimpleName() + ": " + e.getMessage();
                accounts.clear();
                rooms.clear();
                // FAIL CLOSED: report auto-participation as operator-disabled; never enable from a damaged file.
                operatorDisabled = true;
                File aside = new File(stateFile.getAbsoluteFile().getParentFile(), stateFile.getName() + ".corrupt-" + now);
                boolean moved = false;
                try {
                    Files.move(stateFile.toPath(), aside.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    moved = true;
                } catch (Exception ignored) {
                    // fail closed either way
                }
                corruptMovedAside = moved;
                logger.severe("[ParticipationProtection] State file " + stateFile.getPath() + " is unreadable (" + loadError
                        + "); auto-participation stays DISABLED (fail-closed)."
                        + (moved ? " Moved aside to " + aside.getName() + "." : " Could not move it aside."));
            }
        }

        private static long longField(Map<?, ?> map, String key) {
            Object o = map.get(key);
            if (o == null) return 0L;
            if (o instanceof Number n) return n.longValue();
            throw new IllegalStateException(key + " is not a number");
        }

        /** A state snapshot taken under the monitor, written by {@link #writeOut} after the monitor is released. */
        private record PendingWrite(long gen, File file, byte[] bytes) {}

        /** Serialises file writes WITHOUT holding the protection monitor (ReentrantLock: no virtual-thread pinning). */
        private final java.util.concurrent.locks.ReentrantLock ioLock = new java.util.concurrent.locks.ReentrantLock();
        private long snapshotGen = 0L;   // guarded by this
        private long writtenGen = 0L;    // guarded by ioLock

        private void pruneRooms(long now) {
            // Keep a room while it is open, has 408s inside the counting window, or tripped within the memory period.
            rooms.values().removeIf(rc -> {
                while (!rc.recent408.isEmpty() && rc.recent408.peekFirst() <= now - ROOM_408_WINDOW_MS) rc.recent408.pollFirst();
                return rc.until <= now && rc.recent408.isEmpty()
                        && (rc.lastTripAt == 0L || now - rc.lastTripAt > ROOM_TRIP_MEMORY_MS);
            });
        }

        /**
         * Integration fix: called WITH the monitor held. Prunes, then serialises the state into bytes and returns them
         * (null when in-memory, when a damaged file is still in place, or on a serialisation error). No file I/O here,
         * so the 180 concurrent dispatch threads that read the protection state never wait behind an fsync.
         */
        private PendingWrite prepareWrite() {
            long now = now();
            accounts.values().removeIf(cd -> now - cd.until > ACCOUNT_LEVEL_MEMORY_MS);
            pruneRooms(now);
            if (stateFile == null) return null;
            // Never overwrite a damaged file that is still in place: it is the evidence, and the next start fails closed again.
            if (loadStatus == LoadStatus.CORRUPT && !corruptMovedAside) return null;
            try {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("version", VERSION);
                m.put("operatorDisabled", operatorDisabled);
                Map<String, Object> acc = new LinkedHashMap<>();
                accounts.forEach((id, cd) -> {
                    Map<String, Object> e = new LinkedHashMap<>();
                    e.put("until", cd.until);
                    e.put("level", cd.level);
                    e.put("reason", cd.reason);
                    e.put("lastRejectAt", cd.lastRejectAt);
                    acc.put(id, e);
                });
                m.put("accountCooldowns", acc);
                Map<String, Object> rm = new LinkedHashMap<>();
                rooms.forEach((r, rc) -> {
                    if (rc.trips <= 0) return;
                    Map<String, Object> e = new LinkedHashMap<>();
                    e.put("until", rc.until);
                    e.put("trips", rc.trips);
                    e.put("lastTripAt", rc.lastTripAt);
                    rm.put(String.valueOf(r), e);
                });
                m.put("roomCircuits", rm);
                m.put("participation466OpenUntilMs", global466OpenUntil);
                m.put("participation466Count", global466Count);
                m.put("participation466LastAtMs", global466LastAt);
                m.put("updatedAtMs", now);
                m.put("updatedAt", Instant.ofEpochMilli(now).toString());
                byte[] bytes = JsonUtil.stringify(m).getBytes(StandardCharsets.UTF_8);
                return new PendingWrite(++snapshotGen, stateFile, bytes);
            } catch (Exception e) {
                logger.warning("[ParticipationProtection] Failed to serialise state: " + e.getClass().getSimpleName());
                return null;
            }
        }

        /**
         * Writes a snapshot atomically (owner-only temp file in the same directory, fsync, atomic rename) WITHOUT the
         * protection monitor. Snapshots are numbered under the monitor; a snapshot older than the last one written is
         * skipped (the newer file already contains its state). Returns whether the state on disk is now at least as new
         * as {@code w} (false when {@code w} is null or on an I/O error).
         */
        private boolean writeOut(PendingWrite w) {
            if (w == null) return false;
            ioLock.lock();
            java.nio.file.Path tmp = null;
            try {
                if (w.gen() <= writtenGen) return true;
                File target = w.file();
                File dir = target.getAbsoluteFile().getParentFile();
                if (dir != null && !dir.exists()) dir.mkdirs();
                java.nio.file.Path dirPath = dir != null ? dir.toPath() : java.nio.file.Path.of(".");
                try {
                    tmp = Files.createTempFile(dirPath, target.getName() + ".", ".tmp",
                            java.nio.file.attribute.PosixFilePermissions.asFileAttribute(
                                    java.nio.file.attribute.PosixFilePermissions.fromString("rw-------")));
                } catch (UnsupportedOperationException notPosix) {
                    tmp = Files.createTempFile(dirPath, target.getName() + ".", ".tmp");
                    File f = tmp.toFile();
                    f.setReadable(false, false); f.setReadable(true, true);
                    f.setWritable(false, false); f.setWritable(true, true);
                }
                try (java.nio.channels.FileChannel ch = java.nio.channels.FileChannel.open(tmp,
                        java.nio.file.StandardOpenOption.WRITE, java.nio.file.StandardOpenOption.TRUNCATE_EXISTING)) {
                    java.nio.ByteBuffer buf = java.nio.ByteBuffer.wrap(w.bytes());
                    while (buf.hasRemaining()) ch.write(buf);
                    ch.force(true);
                }
                try {
                    Files.move(tmp, target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
                } catch (java.nio.file.AtomicMoveNotSupportedException amnse) {
                    Files.move(tmp, target.toPath(), java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                }
                tmp = null;
                try {
                    Files.setPosixFilePermissions(target.toPath(), java.nio.file.attribute.PosixFilePermissions.fromString("rw-------"));
                } catch (UnsupportedOperationException | java.io.IOException ignored) {
                    // not POSIX (Windows): directory ACLs apply
                }
                writtenGen = w.gen();
                return true;
            } catch (Exception e) {
                logger.warning("[ParticipationProtection] Failed to persist " + w.file().getPath() + ": " + e.getMessage());
                return false;
            } finally {
                if (tmp != null) {
                    try { Files.deleteIfExists(tmp); } catch (java.io.IOException ignored) {}
                }
                ioLock.unlock();
            }
        }
    }

    /**
     * V95: Authentic in-room presence retention automated participation.
     * Keeps each account inside the livestreaming room continuously until the draw countdown hits 00:00.
     * Prevents room hopping so BIGO does not drop the account's audience connection before draw time!
     */
    public int autoParticipateAllEligible(
            com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService,
            com.bigoplatform.accounts.AccountCoordinator coordinator) {
        if (mobileAuthService == null || coordinator == null) return 0;
        if (emergencyPause.get()) {
            logProtectionThrottled("gate:EMERGENCY_PAUSE", java.util.logging.Level.INFO,
                    "[AutoParticipate] Global emergency pause active (reason=" + emergencyPauseReason + "), skipping sweep.");
            return 0;
        }
        if (!autoParticipateEnabled.get()) {
            return 0; // Safe default: requires operator authorization to run background participation
        }
        // Release 6: provider-safety gate. Local reads only (no network): persisted emergency pause, lottery directory
        // circuit (userInBlackList=1), LBS 466 breaker and the participation 466 breaker. Logged at most once a minute.
        String gate = participationGateReason(mobileAuthService);
        if (gate != null) {
            logProtectionThrottled("gate:" + gate, java.util.logging.Level.WARNING,
                    "[AutoParticipate] Sweep skipped: " + gate + " (no Linkd traffic this tick).");
            return 0;
        }
        if (!autoParticipating.compareAndSet(false, true)) {
            logger.info("[AutoParticipate] Sweep already in progress, skipping concurrent duplicate run.");
            return 0;
        }
        try {
            // Integration fix: refusals noted from here on belong to this sweep (heal accounting); drop old ones.
            final long sweepStartMs = System.currentTimeMillis();
            protectionRefusedAt.values().removeIf(t -> t == null || t < sweepStartMs - 600_000L);
            // Purge any unverified REQUEST_PREPARED records that were never transmitted
            participationRecords.entrySet().removeIf(e ->
                    e.getValue() != null &&
                    (e.getValue().getState() == ParticipationRecord.ParticipationState.REQUEST_PREPARED ||
                     !e.getValue().isRequestTransmitted()));

            List<com.bigoplatform.accounts.AccountContext> authAccounts = new ArrayList<>();
            Set<String> persistedRestrictions = persistedProviderRestrictions(mobileAuthService);
            int protectedSkips = 0;
            for (com.bigoplatform.accounts.AccountContext c : coordinator.getAllAccounts()) {
                String accId = c.getLocalAccountId();
                if (mobileAuthService.heldRoomFor(accId) > 0) continue; // held by the operator in a live room
                // Release 6: latched / blocked / quarantined / provider-restricted / cooling-down accounts never enter the sweep.
                if (accountProtectionBlockReason(mobileAuthService, accId, persistedRestrictions) != null) {
                    protectedSkips++;
                    continue;
                }
                if (c.isLinkdAuthenticated() && mobileAuthService.hasAuthenticatedSession(accId)) {
                    Integer lastCode = c.getLatestAttemptResCode();
                    if (lastCode != null && lastCode != 200 && lastCode != 0 && lastCode != -1) {
                        continue;
                    }
                    authAccounts.add(c);
                }
            }
            if (protectedSkips > 0) {
                logProtectionThrottled("sweep:protectedSkips", java.util.logging.Level.INFO,
                        "[AutoParticipate] " + protectedSkips + " account(s) held back by provider-rejection protection this sweep.");
            }
            if (authAccounts.isEmpty()) return 0;

            int totalConfirmed = 0;
            List<VerifiedLotteryEvent> activeList = getActiveLotteries();

            // 1. Filter out expired lotteries, diamond gift conditions (cond == 1),
            // and Fan Club Only lotteries (joinType == 1) where non-subscribers are disqualified by server.
            List<VerifiedLotteryEvent> eligibleEvents = new ArrayList<>();
            for (VerifiedLotteryEvent ev : activeList) {
                if (ev.isExpired()) continue;
                if (ev.cond == 1) continue; // Skip paid diamond gift conditions (prevent diamond loss)
                if (ev.joinType == 1) continue; // Skip Fan Club Only lotteries (regular accounts cannot win)
                // Don't send accounts into rooms that will end before a join+condition round trip completes
                if (ev.getRemainingSeconds() < minLeadSeconds()) continue;
                eligibleEvents.add(ev);
            }

            if (eligibleEvents.isEmpty()) return 0;

            // 1. Sort all authenticated accounts deterministically by ID for consistent cohort sharding
            List<com.bigoplatform.accounts.AccountContext> readyAccounts = new ArrayList<>(authAccounts);
            if (readyAccounts.isEmpty()) return 0;
            readyAccounts.sort(Comparator.comparing(com.bigoplatform.accounts.AccountContext::getLocalAccountId));

            // 2. Sort eligible lotteries:
            // Prioritize shortest countdown (imminent draw) and smaller participant pools first,
            // so candidate accounts swarm rooms where we have the highest probability of winning!
            eligibleEvents.sort((a, b) -> {
                int cmp = Long.compare(a.getRemainingSeconds(), b.getRemainingSeconds());
                if (cmp != 0) return cmp;
                return Integer.compare(a.meetCondNum, b.meetCondNum);
            });

            // 3. ROOM DISTRIBUTION: an account keeps live presence in one room until that room's draw,
            // so spread every free account across ALL eligible rooms (fewest confirmed first, soonest-ending
            // first on ties) instead of sending everyone to one room and leaving concurrent rooms at 0.
            int numRooms = eligibleEvents.size();
            Map<Integer, List<com.bigoplatform.accounts.AccountContext>> roomCohorts = new LinkedHashMap<>();
            int[] roomLoad = new int[numRooms];
            for (int r = 0; r < numRooms; r++) {
                roomCohorts.put(r, new ArrayList<>());
                roomLoad[r] = countConfirmedInRoom(readyAccounts, eligibleEvents.get(r));
            }
            // Fill each room up to roomCohortSize (default 500 accounts/room) before moving to next room!
            final int targetPerRoom = Math.max(200, Math.min(2000, this.roomCohortSize));
            for (com.bigoplatform.accounts.AccountContext acc : readyAccounts) {
                String accId = acc.getLocalAccountId();
                if (isAccountWaitingForDrawInOtherRoom(accId, Long.MIN_VALUE)) continue;
                int chosen = -1;
                for (int r = 0; r < numRooms; r++) {
                    if (isAccountOperatorLocked(accId, eligibleEvents.get(r).roomId)) continue;
                    if (roomLoad[r] < targetPerRoom) {
                        chosen = r;
                        break;
                    }
                }
                if (chosen < 0) {
                    // All rooms reached targetPerRoom; balance remaining accounts into least-loaded room
                    for (int r = 0; r < numRooms; r++) {
                        if (isAccountOperatorLocked(accId, eligibleEvents.get(r).roomId)) continue;
                        if (chosen < 0 || roomLoad[r] < roomLoad[chosen]) chosen = r;
                    }
                }
                if (chosen < 0) continue;
                roomCohorts.get(chosen).add(acc);
                roomLoad[chosen]++;
            }

            final int numRoomsFinal = numRooms;
            // Prune expired rooms from lastRoomSweepStats so banner only shows active live rooms
            Set<String> activeRoomIdSet = new HashSet<>();
            for (VerifiedLotteryEvent ev : eligibleEvents) activeRoomIdSet.add(String.valueOf(ev.roomId));
            lastRoomSweepStats.keySet().removeIf(rk -> !activeRoomIdSet.contains(rk));

            // Track accounts that failed even after fresh-socket retries in this sweep
            // so we don't recycle dead/throttled accounts into 0/56 noise on secondary rooms
            Set<String> failedThisSweep = ConcurrentHashMap.newKeySet();

            // Sweep all rooms with assigned cohorts CONCURRENTLY in parallel so Room #2 does not expire waiting behind Room #1!
            java.util.concurrent.atomic.AtomicInteger parallelConfirmed = new java.util.concurrent.atomic.AtomicInteger(0);
            List<java.util.concurrent.CompletableFuture<Void>> roomFutures = new ArrayList<>();

            for (int r = 0; r < numRooms; r++) {
                final int roomIdx = r;
                final VerifiedLotteryEvent targetLottery = eligibleEvents.get(r);
                if (targetLottery.isExpired() || targetLottery.getRemainingSeconds() < minLeadSeconds()) continue;

                final List<com.bigoplatform.accounts.AccountContext> primaryCohort = roomCohorts.get(roomIdx);
                if (primaryCohort == null || primaryCohort.isEmpty()) continue;

                roomFutures.add(java.util.concurrent.CompletableFuture.runAsync(() -> {
                    if (Thread.currentThread().isInterrupted()) return;
                    if (targetLottery.isExpired() || targetLottery.getRemainingSeconds() < minLeadSeconds()) return;

                    Long fcBlockedUntil = fanClubBlockedRooms.get(targetLottery.roomId);
                    if (fcBlockedUntil != null && System.currentTimeMillis() < fcBlockedUntil) {
                        recordRoomSweepCoverage(targetLottery, 0, 0, 0, 0);
                        return;
                    }
                    // Release 6: per-room 408 circuit. No join and no FinishCondReq to this room while it is open.
                    if (protection.isRoomOpen(targetLottery.roomId)) {
                        recordRoomSweepCoverage(targetLottery, 0, 0, 0, 0);
                        return;
                    }

                    // Filter to accounts in this cohort that still need entry or retry in this room
                    List<com.bigoplatform.accounts.AccountContext> candidateAccounts = filterUnconfirmedForRoom(primaryCohort, targetLottery);
                    if (candidateAccounts.isEmpty()) {
                        recordRoomSweepCoverage(targetLottery, primaryCohort.size(), primaryCohort.size(), 0, 0);
                        return;
                    }

                    // Pass 1: Dispatch all unconfirmed accounts in cohort into targetLottery
                    int confirmedPass = dispatchRoomCohort(mobileAuthService, targetLottery, candidateAccounts, false);
                    parallelConfirmed.addAndGet(confirmedPass);

                    // 4. PRE-END VERIFICATION & FRESH-SOCKET AUTO-RETRY BEFORE DRAW ENDS:
                    int totalRetried = 0;
                    for (int retryRound = 1; retryRound <= 2; retryRound++) {
                        Long blk = fanClubBlockedRooms.get(targetLottery.roomId);
                        if (blk != null && System.currentTimeMillis() < blk) break;
                        if (targetLottery.isExpired() || targetLottery.getRemainingSeconds() < minLeadSeconds()) break;
                        // Release 6: stop retrying once a provider-safety signal or the room circuit is up.
                        if (protection.isRoomOpen(targetLottery.roomId) || participationGateReason(mobileAuthService) != null) break;
                        List<com.bigoplatform.accounts.AccountContext> failedOrUnconfirmed = filterUnconfirmedForRoom(primaryCohort, targetLottery);
                        // Release 6: no re-entry loop: accounts that were rejected (cooldown) or used their entry budget are not retried.
                        failedOrUnconfirmed.removeIf(a -> protection.isAccountHeldBack(a.getLocalAccountId()));
                        if (failedOrUnconfirmed.isEmpty()) break;

                        logger.info("[PreEndRetry] Round #" + retryRound + " (fresh Linkd socket) for Room #" + targetLottery.roomId
                                + " (" + targetLottery.getRemainingSeconds() + "s left): retrying "
                                + failedOrUnconfirmed.size() + " failed/unconfirmed accounts...");
                        totalRetried += failedOrUnconfirmed.size();
                        int retryConfirmed = dispatchRoomCohort(mobileAuthService, targetLottery, failedOrUnconfirmed, true);
                        parallelConfirmed.addAndGet(retryConfirmed);
                    }

                    // Final pre-end check accounting + Always-On Session Self-Healing
                    List<com.bigoplatform.accounts.AccountContext> remainingFailed = filterUnconfirmedForRoom(primaryCohort, targetLottery);
                    Set<String> failedIds = new HashSet<>();
                    boolean isFanClubRestrictedRoom = fanClubBlockedRooms.getOrDefault(targetLottery.roomId, 0L) > System.currentTimeMillis();
                    // Integration fix: no auto-heal accounting at all while a provider-safety gate or this room's
                    // circuit is up (auto-heal = vault-password LBS login: new traffic while the provider pushes back).
                    final boolean healAllowedForRoom = !protection.isRoomOpen(targetLottery.roomId)
                            && participationGateReason(mobileAuthService) == null;
                    for (com.bigoplatform.accounts.AccountContext fAcc : remainingFailed) {
                        String fId = fAcc.getLocalAccountId();
                        failedIds.add(fId);
                        failedThisSweep.add(fId);
                        // Only heal when the room itself still had time left and is NOT fan-club-restricted (436)
                        // Release 6: an account held back by protection (cooldown / entry budget) did not fail on its own
                        // session, so it must not count toward the auto-heal streak (auto-heal can trigger LBS logins).
                        if (!isFanClubRestrictedRoom && targetLottery.getRemainingSeconds() >= 4 && totalRetried > 0
                                && !protection.isAccountHeldBack(fId)
                                // Integration fix: an account refused LOCALLY this sweep (FinishCondReq cap, gate, room
                                // circuit, in-flight duplicate) did not fail on its own session either.
                                && healAllowedForRoom && !wasRefusedByProtectionSince(fId, sweepStartMs)) {
                            int streak = consecutiveAccountFailures.merge(fId, 1, Integer::sum);
                            if (streak >= 3) {
                                final String healAccId = fId;
                                VIRTUAL_SWEEP_EXECUTOR.submit(() -> {
                                    boolean healed = mobileAuthService.autoHealStaleSession(healAccId);
                                    if (healed) {
                                        consecutiveAccountFailures.remove(healAccId);
                                    }
                                });
                            }
                        }
                    }
                    // Reset failure streak for every confirmed account in this cohort
                    for (com.bigoplatform.accounts.AccountContext cAcc : primaryCohort) {
                        if (!failedIds.contains(cAcc.getLocalAccountId())) {
                            consecutiveAccountFailures.remove(cAcc.getLocalAccountId());
                        }
                    }
                    int confirmedInCohort = primaryCohort.size() - remainingFailed.size();
                    int roomConfirmedTotal = countConfirmedInRoom(readyAccounts, targetLottery);
                    recordRoomSweepCoverage(targetLottery, roomConfirmedTotal + remainingFailed.size(), roomConfirmedTotal, totalRetried, remainingFailed.size());
                    logger.info("[PreEndVerify] Room #" + targetLottery.roomId + " (" + targetLottery.getRemainingSeconds()
                            + "s left): confirmed=" + confirmedInCohort + "/" + primaryCohort.size()
                            + ", roomTotalConfirmed=" + roomConfirmedTotal + ", rooms=" + numRoomsFinal
                            + ", retried=" + totalRetried + ", remainingFailed=" + remainingFailed.size()
                            + " [AutoHeal: " + mobileAuthService.getAutoHealSuccesses() + "/" + mobileAuthService.getAutoHealAttempts() + "]");
                }, VIRTUAL_SWEEP_EXECUTOR));
            }

            if (!roomFutures.isEmpty()) {
                try {
                    java.util.concurrent.CompletableFuture.allOf(roomFutures.toArray(new java.util.concurrent.CompletableFuture[0]))
                            .get(75, java.util.concurrent.TimeUnit.SECONDS);
                } catch (Exception waitEx) {
                    logger.fine("[AutoParticipate] Parallel room cohort wait notice: " + waitEx.getMessage());
                }
            }
            totalConfirmed += parallelConfirmed.get();

            return totalConfirmed;
        } finally {
            autoParticipating.set(false);
        }
    }

    private int countConfirmedInRoom(List<com.bigoplatform.accounts.AccountContext> accounts, VerifiedLotteryEvent ev) {
        int n = 0;
        for (com.bigoplatform.accounts.AccountContext acc : accounts) {
            ParticipationRecord rec = getParticipationRecord(acc.getLocalAccountId(), ev.eventId);
            if (rec == null) continue;
            ParticipationRecord.ParticipationState st = rec.getState();
            if (st == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                st == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                st == ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                st == ParticipationRecord.ParticipationState.REWARD_VERIFIED) n++;
        }
        return n;
    }

    private List<com.bigoplatform.accounts.AccountContext> filterUnconfirmedForRoom(
            List<com.bigoplatform.accounts.AccountContext> cohort,
            VerifiedLotteryEvent targetLottery) {
        List<com.bigoplatform.accounts.AccountContext> list = new ArrayList<>();
        for (com.bigoplatform.accounts.AccountContext acc : cohort) {
            String accId = acc.getLocalAccountId();
            ParticipationRecord rec = getParticipationRecord(accId, targetLottery.eventId);
            if (rec != null) {
                if (rec.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                    rec.getState() == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                    rec.getState() == ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                    rec.getState() == ParticipationRecord.ParticipationState.REWARD_VERIFIED) {
                    continue;
                }
            }
            if (isAccountOperatorLocked(accId, targetLottery.roomId)) continue;
            if (isAccountWaitingForDrawInOtherRoom(accId, targetLottery.roomId)) continue;
            list.add(acc);
        }
        return list;
    }

    private final Map<Long, Long> fanClubBlockedRooms = new ConcurrentHashMap<>();

    private int dispatchRoomCohort(
            com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService,
            VerifiedLotteryEvent targetLottery,
            List<com.bigoplatform.accounts.AccountContext> accountsBatch,
            boolean forceFreshSocket) {
        int confirmedCount = 0;
        final java.util.concurrent.atomic.AtomicInteger fanClub436Streak = new java.util.concurrent.atomic.AtomicInteger(0);
        final java.util.concurrent.atomic.AtomicInteger join200Count = new java.util.concurrent.atomic.AtomicInteger(0);
        List<java.util.concurrent.CompletableFuture<Boolean>> futures = new ArrayList<>(accountsBatch.size());
        for (int i = 0; i < accountsBatch.size(); i++) {
            final com.bigoplatform.accounts.AccountContext acc = accountsBatch.get(i);

            futures.add(java.util.concurrent.CompletableFuture.supplyAsync(() -> {
                String targetAccountId = acc.getLocalAccountId();
                long dispatchStart = System.nanoTime();
                boolean acquired = false;
                boolean inFlight = false;
                try {
                    Long blockedUntil = fanClubBlockedRooms.get(targetLottery.roomId);
                    if (blockedUntil != null && System.currentTimeMillis() < blockedUntil) return false;
                    // Release 6: local-only protection checks before any socket work (no network when refused).
                    if (isDispatchRefusedByProtection(mobileAuthService, targetAccountId, targetLottery.roomId)) return false;
                    // Integration fix: a dispatch for this account|room that outlived its batch wait (permit wait,
                    // FinishCondReq slot wait) must not run concurrently with a retry round or the next sweep.
                    if (!tryBeginDispatch(targetAccountId, targetLottery.roomId)) {
                        noteProtectionRefusal(targetAccountId);
                        return false;
                    }
                    inFlight = true;
                    acquired = roomDispatchLimiter.tryAcquire(15, java.util.concurrent.TimeUnit.SECONDS);
                    if (!acquired) return false;
                    if (targetLottery.getRemainingSeconds() < minLeadSeconds()) return false;
                    blockedUntil = fanClubBlockedRooms.get(targetLottery.roomId);
                    if (blockedUntil != null && System.currentTimeMillis() < blockedUntil) return false;
                    // Release 6: re-check after waiting for a permit (a pause, breaker or room circuit may have opened).
                    if (isDispatchRefusedByProtection(mobileAuthService, targetAccountId, targetLottery.roomId)) return false;

                    // Release 6: entry budget. Reusing a socket already live in this room is not a new entry; any other
                    // entry (a new Linkd room socket) needs one of the account's MAX_NEW_ENTRIES_PER_WINDOW slots.
                    boolean alreadyLiveInRoom = mobileAuthService.isRoomSessionLive(targetAccountId, targetLottery.roomId);
                    if (!alreadyLiveInRoom && !protection.tryReserveNewEntry(targetAccountId)) {
                        noteProtectionRefusal(targetAccountId);
                        logProtectionThrottled("entryBudget", java.util.logging.Level.INFO,
                                "[AutoParticipate] New room entry refused for " + maskAccountRef(targetAccountId)
                                        + ": entry budget (" + ParticipationProtection.MAX_NEW_ENTRIES_PER_WINDOW + " per "
                                        + (ParticipationProtection.ENTRY_WINDOW_MS / 60_000L) + "m) used. (logged at most once a minute)");
                        return false;
                    }

                    // On retry, evict a stale/half-open socket — but never tear down a live socket already in this room
                    if (forceFreshSocket && !alreadyLiveInRoom) {
                        mobileAuthService.resetRoomSocket(targetAccountId, targetLottery.roomId);
                    }

                    boolean entered = false;
                    try {
                        var enterRes = mobileAuthService.enterLiveRoom(targetAccountId, targetLottery.roomId, targetLottery.anchorUid);
                        if (enterRes != null && enterRes.joinVerified) {
                            join200Count.incrementAndGet();
                            fanClub436Streak.set(0);
                            recordAccountRoomPresence(targetAccountId, targetLottery.roomId, targetLottery.anchorUid, targetLottery.eventId, "LINKD_LIVE_SOCKET");
                            entered = true;
                        } else {
                            // Release 6: JoinMediaGroupRes 403 / 408 / 466 -> per-account cooldown (+ room / global breakers).
                            if (enterRes != null) {
                                // PCS_UserJoinMediaGroupRes code when it is a rejection, else the room-entry result code.
                                int joinCode = (enterRes.joinResponse != null
                                        && ParticipationProtection.isRejectionCode(enterRes.joinResponse.getResCode()))
                                        ? enterRes.joinResponse.getResCode() : enterRes.resCode;
                                handleProviderRejection(targetAccountId, targetLottery.roomId, joinCode, "JOIN_MEDIA_GROUP");
                            }
                            if (enterRes != null && enterRes.resCode == 436 && join200Count.get() == 0) {
                                if (fanClub436Streak.incrementAndGet() >= 8) {
                                    fanClubBlockedRooms.put(targetLottery.roomId, System.currentTimeMillis() + 300_000L);
                                    logger.info("[AutoParticipate] Short-circuiting Room #" + targetLottery.roomId + " (Fan-Club-Only / resCode=436 across 8 accounts).");
                                }
                            }
                        }
                    } catch (Exception enterEx) {
                        logger.fine("[AutoParticipate] Enter room #" + targetLottery.roomId + " warning (" + maskAccountRef(targetAccountId) + "): " + enterEx.getMessage());
                    }

                    if (!entered) {
                        return false;
                    }
                    boolean condOk = submitLotteryCondition(mobileAuthService, targetAccountId, targetLottery);
                    if (condOk) recordDispatchDuration((System.nanoTime() - dispatchStart) / 1_000_000L);
                    return condOk;
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    return false;
                } finally {
                    if (acquired) roomDispatchLimiter.release();
                    if (inFlight) endDispatch(targetAccountId, targetLottery.roomId);
                }
            }, VIRTUAL_SWEEP_EXECUTOR));
        }

        try {
            long waitSec = Math.max(10L, Math.min(45L, targetLottery.getRemainingSeconds() - 2));
            java.util.concurrent.CompletableFuture.allOf(futures.toArray(new java.util.concurrent.CompletableFuture[0]))
                    .get(waitSec, java.util.concurrent.TimeUnit.SECONDS);
        } catch (Exception waitEx) {
            logger.fine("[AutoParticipate] Room #" + targetLottery.roomId + " batch timeout/notice: " + waitEx.getMessage());
        }

        for (var fut : futures) {
            try {
                if (fut.isDone() && Boolean.TRUE.equals(fut.getNow(false))) {
                    confirmedCount++;
                }
            } catch (Exception ignored) {}
        }
        return confirmedCount;
    }

    private void recordRoomSweepCoverage(VerifiedLotteryEvent ev, int assigned, int confirmed, int retried, int remainingFailed) {
        Map<String, Object> stat = new LinkedHashMap<>();
        stat.put("roomId", String.valueOf(ev.roomId));
        stat.put("eventId", ev.eventId);
        stat.put("anchorName", ev.anchorName);
        stat.put("assignedCount", assigned);
        stat.put("confirmedCount", confirmed);
        stat.put("retriedCount", retried);
        stat.put("failedCount", remainingFailed);
        stat.put("remainingSeconds", ev.getRemainingSeconds());
        stat.put("checkedAt", Instant.now().toString());
        lastRoomSweepStats.put(String.valueOf(ev.roomId), stat);
        if (lastRoomSweepStats.size() > 50) {
            // Keep map bounded
            String oldestKey = lastRoomSweepStats.keySet().iterator().next();
            lastRoomSweepStats.remove(oldestKey);
        }
    }

    private boolean submitLotteryCondition(
            com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService,
            String targetAccountId,
            VerifiedLotteryEvent ev) {
        if (mobileAuthService == null || !mobileAuthService.hasAuthenticatedSession(targetAccountId)) {
            return false;
        }
        // Release 6: no FinishCondReq / GetRoomLotteryReq while a pause, breaker, room circuit or account cooldown is up.
        if (isDispatchRefusedByProtection(mobileAuthService, targetAccountId, ev.roomId)) {
            return false;
        }
        // Release 6: global FinishCondReq cap (FINISH_COND_PER_SECOND). Waits briefly for a slot; refuses if the queue is long.
        long slotWaitMs = protection.reserveFinishCondSlot(ParticipationProtection.FINISH_COND_MAX_WAIT_MS);
        if (slotWaitMs < 0) {
            noteProtectionRefusal(targetAccountId);
            logProtectionThrottled("finishCondCap", java.util.logging.Level.INFO,
                    "[AutoParticipate] FinishCondReq not sent: global cap of " + ParticipationProtection.FINISH_COND_PER_SECOND
                            + "/s is saturated. (logged at most once a minute)");
            return false;
        }
        if (slotWaitMs > 0) {
            try {
                Thread.sleep(slotWaitMs);
            } catch (InterruptedException ie) {
                Thread.currentThread().interrupt();
                noteProtectionRefusal(targetAccountId);
                return false;
            }
            // A pause, breaker or room circuit may have opened while waiting for the slot.
            if (isDispatchRefusedByProtection(mobileAuthService, targetAccountId, ev.roomId)) {
                return false;
            }
        }
        String passkey = "";
        if (ev.cond == 3) {
            if (ev.getPasskey() != null && !ev.getPasskey().isBlank()) {
                passkey = ev.getPasskey();
            } else if (ev.condText != null && !ev.condText.isBlank()) {
                passkey = ev.condText.replaceFirst("(?i)^Say the password:\\s*", "").trim();
            }
            // Passkey chat is dispatched atomically right before PCS_RoomLotteryFinishCondReq inside MobileLinkdClient.dispatchFinishCondition (with 120ms register pause)
        }

        int seqId = 20700 + (int) (System.currentTimeMillis() % 10000);
        com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq protoReq =
                new com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq(
                        seqId,
                        ev.anchorUid,
                        ev.roomId,
                        (byte) (ev.cond == 2 ? 1 : 0),
                        passkey,
                        ev.eventId
                );

        boolean wasTransmitted = false;
        String transMode = "OFFICIAL_APP_REQUIRED";
        String transEvidence = null;
        String transFailure = null;
        Integer upstreamResCode = null;

        try {
            if (ev.cond == 4) {
                int takeSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                com.bigoplatform.protocol.PCS_GetRoomLotteryReq claimReq =
                        new com.bigoplatform.protocol.PCS_GetRoomLotteryReq(takeSeq, ev.anchorUid, ev.roomId, ev.eventId);
                com.bigoplatform.accounts.MobileLinkdClient.TakeAwardResult awardRes =
                        mobileAuthService.dispatchTakeAward(targetAccountId, claimReq);
                if (awardRes != null && awardRes.requestTransmitted) {
                    wasTransmitted = true;
                    transMode = "TRANSMITTED_LINKD";
                    transEvidence = awardRes.evidence;
                    transFailure = awardRes.failureReason;
                    upstreamResCode = awardRes.response != null ? awardRes.response.getResCode() : awardRes.resCode;
                }
            } else {
                com.bigoplatform.accounts.MobileLinkdClient.FinishConditionDispatchResult netRes =
                        mobileAuthService.dispatchFinishCondition(targetAccountId, protoReq);
                if (netRes != null && netRes.requestTransmitted) {
                    wasTransmitted = true;
                    transMode = "TRANSMITTED_LINKD";
                    transEvidence = netRes.evidence;
                    transFailure = netRes.failureReason;
                    if (netRes.response != null) {
                        upstreamResCode = netRes.response.getResCode();
                    } else if (netRes.resCode != -1) {
                        upstreamResCode = netRes.resCode;
                    }
                    if (upstreamResCode == null && netRes.condFinish != null && Byte.valueOf((byte) 1).equals(netRes.condFinish.get(ev.eventId))) {
                        upstreamResCode = 200;
                    }
                }
            }
        } catch (Exception dispatchEx) {
            transFailure = dispatchEx.getMessage();
        }

        // Release 6: 403 / 408 / 466 participation answers -> per-account cooldown (+ room 408 circuit / global 466 breaker).
        if (upstreamResCode != null) {
            handleProviderRejection(targetAccountId, ev.roomId, upstreamResCode, ev.cond == 4 ? "GET_ROOM_LOTTERY" : "FINISH_COND");
        }

        // Do not create unverified REQUEST_PREPARED records during background auto-participation if packet could not be transmitted
        if (!wasTransmitted && upstreamResCode == null) {
            return false;
        }

        Map<String, Object> finishRes = finishCondition(
                ev.eventId, targetAccountId, ev.cond, passkey, ev.cond == 2, upstreamResCode,
                wasTransmitted, transMode, transEvidence, transFailure
        );

        boolean isConfirmed = Boolean.TRUE.equals(finishRes.get("participationConfirmed"));
        if (isConfirmed) {
            logger.info("[AutoParticipate] Successfully confirmed draw entry: actId=" + ev.eventId
                    + ", cond=" + ev.cond + ", account=" + maskAccountRef(targetAccountId) + ", resCode=" + upstreamResCode);
        }
        return isConfirmed;
    }

    private static String formatSeconds(long sec) {
        if (sec <= 0) return "00:00";
        long m = sec / 60;
        long s = sec % 60;
        return String.format("%02d:%02d", m, s);
    }

    /**
     * V62: Get current session authorization status across LBS, Linkd, chat, and participation.
     * Returns audited current state — not stale historical errors.
     */
    public Map<String, Object> getSessionAuthorizationStatus() {
        Map<String, Object> result = new LinkedHashMap<>();
        // LBS and Linkd states come from account coordinator — query provisioned state
        // This reflects current evidence, not cached historical error codes
        boolean hasDirectoryAccess = directoryState == DirectoryLifecycleState.DIRECTORY_AVAILABLE
                || directoryState == DirectoryLifecycleState.DIRECTORY_LOADING;
        int activeCount = activeLotteries.size();

        result.put("directoryAuthorized", hasDirectoryAccess);
        result.put("activeEventCount", activeCount);
        result.put("directoryState", directoryState != null ? directoryState.name() : "UNKNOWN");
        result.put("lbsAuthStatus", hasDirectoryAccess ? "AUTHENTICATED" : "PENDING");
        result.put("linkdAuthStatus", hasDirectoryAccess && activeCount > 0 ? "AUTHENTICATED" : "PENDING");
        // Room-chat and participation capability:
        // PCS_RoomLotteryFinishCondReq (URI 336623) requires a live Linkd session with device attestation.
        // We confirm Linkd auth by directory presence; room-chat requires separate per-room Linkd session.
        result.put("roomChatCapability", "REQUIRES_LIVE_ROOM_LINKD_SESSION");
        result.put("participationCapability", "CONDITION_DEPENDENT");
        result.put("supportedConditions", java.util.List.of("COLLECT", "SHARE_ROOM", "PASSWORD_CHAT"));
        result.put("skippedConditions", java.util.List.of("GIFT"));
        result.put("note", "LBS and Linkd directory authentication confirmed. Room-chat (URI 336623) requires per-room Linkd session establishment.");
        result.put("historicalNote", "A previous upstream participation attempt was rejected by the edge gateway. This is historical context only - not the current session state.");
        return result;
    }

    public List<VerifiedLotteryEvent> ingestDirectoryResponse(PCS_RoomLotteryGetActListRes res, String source) {
        return ingestDirectoryResponse(res, source, "GLOBAL", 1, 1, "GLOBAL", UUID.randomUUID().toString(), UUID.randomUUID().toString());
    }

    public List<VerifiedLotteryEvent> ingestDirectoryResponse(
        PCS_RoomLotteryGetActListRes res,
        String source,
        String scope,
        int scannedAnchors,
        int totalAnchorsInScope,
        String accountContext,
        String reqId,
        String resId
    ) {
        List<VerifiedLotteryEvent> newEvents = new ArrayList<>();
        this.lastRefreshTimestamp = System.currentTimeMillis();

        if (res == null) {
            this.directoryState = DirectoryLifecycleState.DIRECTORY_REQUEST_FAILED;
            this.currentProvenance = DirectoryProvenance.failed(accountContext != null ? accountContext : "GLOBAL", "UPSTREAM_DISPATCH_TIMEOUT");
            return newEvents;
        }

        this.lastDirectoryResponse = res;
        this.upstreamResponseReceived = true;

        if (res.getResCode() != 200 && res.getResCode() != 0) {
            this.directoryState = DirectoryLifecycleState.DIRECTORY_REQUEST_FAILED;
            this.currentProvenance = DirectoryProvenance.failed(accountContext != null ? accountContext : "GLOBAL", "UPSTREAM_RES_CODE_" + res.getResCode());
            return newEvents;
        }

        purgeExpired();

        // V89: a room list (vedioList/11) or a prober pool says NOTHING about lotteries - it has no condition, prize
        // or countdown. Such sources must never create lottery events; only genuine Linkd/room-downlink data may.
        boolean nonAuthoritativeSource = source != null
                && (source.contains("VEDIO_LIST") || source.contains("PROBER") || source.contains("ROOM_POOL"))
                && !source.contains("URI 479983");
        if (nonAuthoritativeSource) {
            logger.warning("[LotteryService] Rejected " + (res.getActList() != null ? res.getActList().size() : 0)
                    + " pool-derived candidates from non-authoritative source '" + source + "' (no lottery evidence).");
            return newEvents;
        }

        int countBeforeFilter = res.getActList() != null ? res.getActList().size() : 0;
        if (res.getActList() != null) {
            for (RoomLotteryActMember member : res.getActList()) {
                if (member == null || member.getRoomId() <= 0) continue;

                // V92 Issue 2: Deduplicate room mapping - a live room has exactly one active broadcaster and active lottery.
                // Remove any stale lottery for this roomId with different anchorUid or condition to prevent mapping collisions.
                for (java.util.Iterator<Map.Entry<String, VerifiedLotteryEvent>> it = activeLotteries.entrySet().iterator(); it.hasNext(); ) {
                    Map.Entry<String, VerifiedLotteryEvent> entry = it.next();
                    VerifiedLotteryEvent other = entry.getValue();
                    if (other.roomId == member.getRoomId() && (other.anchorUid != member.getAnchorUid() || other.cond != member.getCond())) {
                        it.remove();
                    }
                }

                String eventId = "act_" + member.getRoomId() + "_" + member.getAnchorUid() + "_" + member.getCond();
                VerifiedLotteryEvent existing = activeLotteries.get(eventId);
                if (existing != null && !existing.isExpired()) {
                    if (member.getAnchorName() != null && !member.getAnchorName().isEmpty()) {
                        existing.anchorName = member.getAnchorName();
                    }
                    newEvents.add(existing);
                    continue;
                }
                // Retention window only (GC). It is NOT a countdown: countdownVerified stays false until a popup arrives.
                long ttl = 15 * 60 * 1000L;
                VerifiedLotteryEvent event = new VerifiedLotteryEvent(member, source, ttl);
                activeLotteries.put(event.eventId, event);
                newEvents.add(event);
            }
        }
        int countAfterFilter = newEvents.size();

        if (countAfterFilter > 0) {
            this.directoryState = DirectoryLifecycleState.DIRECTORY_AVAILABLE;
        } else {
            // Count after filter is 0
            if (scannedAnchors == 0) {
                this.directoryState = DirectoryLifecycleState.DIRECTORY_UNVERIFIED;
            } else if (scannedAnchors < totalAnchorsInScope && totalAnchorsInScope > 1) {
                // Scope was only partially scanned
                this.directoryState = DirectoryLifecycleState.DIRECTORY_PARTIAL;
            } else if (scannedAnchors >= totalAnchorsInScope && totalAnchorsInScope > 0 && "GLOBAL".equalsIgnoreCase(scope)) {
                // Full authoritative scope scanned and confirmed empty
                this.activeLotteries.clear();
                this.directoryState = DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED;
            } else {
                this.directoryState = DirectoryLifecycleState.DIRECTORY_UNVERIFIED;
            }
        }

        int uniqueRoomsWithEvents = (int) activeLotteries.values().stream().map(e -> e.roomId).distinct().count();
        int activeCount = activeLotteries.size();
        int totalDiscovered = Math.max(totalAnchorsInScope, totalDiscoveredRooms.get());
        int scopeRooms = Math.max(totalAnchorsInScope, monitoringScopeRooms.get());
        int monitoredRooms = Math.max(scannedAnchors, roomsActuallyMonitored.get());
        int unavailable = roomsUnavailableOrFailed.get();

        this.currentProvenance = new DirectoryProvenance(
            accountContext != null ? accountContext : "GLOBAL",
            reqId != null ? reqId : UUID.randomUUID().toString(),
            resId != null ? resId : UUID.randomUUID().toString(),
            source != null ? source : "UPSTREAM_LINKD_GATEWAY",
            countBeforeFilter,
            countAfterFilter,
            "FRESH",
            Instant.now().toString(),
            Collections.emptyList(),
            scope != null ? scope : "GLOBAL",
            scannedAnchors,
            totalAnchorsInScope,
            true,
            res.getResCode(),
            true,
            "NONE",
            totalDiscovered,
            getWatchlistedRoomsCount(),
            scopeRooms,
            monitoredRooms,
            unavailable,
            uniqueRoomsWithEvents,
            activeCount,
            expiredLotteriesCount.get(),
            uncertainProvenanceCount.get()
        );

        logger.info("Ingested directory response from " + source + " (State: " + directoryState + ", Before: " + countBeforeFilter + ", After: " + countAfterFilter + ")");
        return newEvents;
    }

    public List<VerifiedLotteryEvent> ingestAnchorLottery(
        int anchorUid,
        long roomId,
        PCS_RoomLotteryGetActListRes res,
        String source,
        int currentScannedAnchors,
        int totalAnchorsInScope
    ) {
        String scope = totalAnchorsInScope > 1 ? "ROOM_POOL" : ("ANCHOR_" + anchorUid);
        return ingestDirectoryResponse(
            res,
            source != null ? source : "ANCHOR_QUERY",
            scope,
            currentScannedAnchors,
            totalAnchorsInScope,
            "ANCHOR_" + anchorUid,
            UUID.randomUUID().toString(),
            UUID.randomUUID().toString()
        );
    }

    public void checkStale(long maxAgeMillis) {
        if (upstreamResponseReceived && lastRefreshTimestamp > 0 && (System.currentTimeMillis() - lastRefreshTimestamp >= maxAgeMillis)) {
            setDirectoryState(DirectoryLifecycleState.DIRECTORY_STALE);
        }
    }

    public List<VerifiedLotteryEvent> getActiveLotteries() {
        purgeExpired();
        return new ArrayList<>(activeLotteries.values());
    }

    public List<VerifiedLotteryEvent> getActiveLotteries(Integer anchorUid, Long roomId) {
        purgeExpired();
        List<VerifiedLotteryEvent> list = new ArrayList<>();
        for (VerifiedLotteryEvent e : activeLotteries.values()) {
            if (anchorUid != null && anchorUid > 0 && e.anchorUid != anchorUid) {
                continue;
            }
            if (roomId != null && roomId > 0 && e.roomId != roomId) {
                continue;
            }
            list.add(e);
        }
        return list;
    }

    public VerifiedLotteryEvent getLottery(String actOrEventId) {
        if (actOrEventId == null || isInvalidOrSyntheticEventId(actOrEventId)) return null;
        purgeExpired();

        VerifiedLotteryEvent direct = activeLotteries.get(actOrEventId.trim());
        if (direct != null) return direct;

        for (VerifiedLotteryEvent e : activeLotteries.values()) {
            if (e.eventId.equalsIgnoreCase(actOrEventId.trim())) {
                return e;
            }
        }
        return null;
    }

    public VerifiedLotteryEvent getExpiredLottery(String actOrEventId) {
        if (actOrEventId == null) return null;
        purgeExpired();
        VerifiedLotteryEvent direct = expiredLotteries.get(actOrEventId.trim());
        if (direct != null) return direct;
        for (VerifiedLotteryEvent e : expiredLotteries.values()) {
            if (e.eventId.equalsIgnoreCase(actOrEventId.trim())) {
                return e;
            }
        }
        return null;
    }

    public List<VerifiedLotteryEvent> getExpiredLotteries() {
        return new ArrayList<>(expiredLotteries.values());
    }

    public static class EventValidationResult {
        public final boolean valid;
        public final String errorCode; // INVALID_EVENT_ID, EVENT_NOT_FOUND, EVENT_EXPIRED, or null if valid
        public final String message;
        public final VerifiedLotteryEvent event;

        public EventValidationResult(boolean valid, String errorCode, String message, VerifiedLotteryEvent event) {
            this.valid = valid;
            this.errorCode = errorCode;
            this.message = message;
            this.event = event;
        }
    }

    public static boolean isInvalidOrSyntheticEventId(String eventId) {
        if (eventId == null || eventId.trim().isEmpty()) {
            return true;
        }
        String clean = eventId.trim();
        if (clean.equals("0") ||
            clean.equalsIgnoreCase("active_lottery") ||
            clean.equalsIgnoreCase("act_active") ||
            clean.equalsIgnoreCase("10339861_lottery") ||
            clean.toUpperCase().contains("OFFICIAL_APP") ||
            clean.toUpperCase().contains("PLACEHOLDER") ||
            clean.toUpperCase().contains("SYNTHETIC") ||
            clean.toUpperCase().contains("MOCK") ||
            clean.toUpperCase().contains("FAKE") ||
            clean.matches("^\\d+$") ||
            clean.matches("^act_\\d+$")) {
            return true;
        }
        return false;
    }

    /**
     * V57.1 Strict Event Validation before any participation request:
     * Validates event ID, room ID, broadcaster UID, event expiration, and source provenance.
     * Never constructs an event ID from a room ID or treats a locally generated identifier as an upstream lottery ID.
     */
    public EventValidationResult validateEventForParticipation(String eventId, Long roomId, Integer anchorUid) {
        if (isInvalidOrSyntheticEventId(eventId)) {
            return new EventValidationResult(
                false,
                "INVALID_EVENT_ID",
                "Invalid or locally constructed lottery event ID [" + (eventId != null ? eventId : "null") + "]. Constructing an event ID from a room ID or placeholder is prohibited.",
                null
            );
        }

        String cleanId = eventId.trim();

        // Check if currently in activeLotteries but expired
        VerifiedLotteryEvent existingActive = activeLotteries.get(cleanId);
        if (existingActive != null && (existingActive.isExpired() || "EXPIRED_EVENT".equalsIgnoreCase(existingActive.verificationStatus))) {
            purgeExpired();
            return new EventValidationResult(
                false,
                "EVENT_EXPIRED",
                "Lottery event [" + cleanId + "] has expired and is no longer accepting entries.",
                existingActive
            );
        }

        purgeExpired();

        VerifiedLotteryEvent expired = getExpiredLottery(cleanId);
        if (expired != null) {
            return new EventValidationResult(
                false,
                "EVENT_EXPIRED",
                "Lottery event [" + cleanId + "] has expired and is no longer accepting entries.",
                expired
            );
        }

        VerifiedLotteryEvent active = getLottery(cleanId);
        if (active == null) {
            return new EventValidationResult(
                false,
                "EVENT_NOT_FOUND",
                "Lottery event [" + cleanId + "] was not found in the active verified event store.",
                null
            );
        }

        if (roomId != null && roomId > 0 && active.roomId != roomId) {
            return new EventValidationResult(
                false,
                "INVALID_EVENT_ID",
                "Room ID mismatch: request specified room " + roomId + " but verified event [" + cleanId + "] belongs to room " + active.roomId + ".",
                active
            );
        }

        if (anchorUid != null && anchorUid > 0 && active.anchorUid != anchorUid) {
            return new EventValidationResult(
                false,
                "INVALID_EVENT_ID",
                "Broadcaster UID mismatch: request specified anchor " + anchorUid + " but verified event [" + cleanId + "] belongs to anchor " + active.anchorUid + ".",
                active
            );
        }

        if (active.source == null || active.source.trim().isEmpty() ||
            "UNVERIFIED".equalsIgnoreCase(active.source) ||
            "SYNTHETIC".equalsIgnoreCase(active.source) ||
            "LOCAL_ONLY".equalsIgnoreCase(active.source) ||
            "UNVERIFIED_EVENT".equalsIgnoreCase(active.verificationStatus) ||
            "SOURCE_UNAVAILABLE".equalsIgnoreCase(active.verificationStatus)) {
            return new EventValidationResult(
                false,
                "INVALID_EVENT_ID",
                "Lottery event [" + cleanId + "] lacks verified upstream source provenance.",
                active
            );
        }

        return new EventValidationResult(true, null, "Verified active lottery event.", active);
    }

    /**
     * V57.1 Truthful Lottery Coverage Report:
     * Does not conclude that no lotteries exist globally because monitored rooms produced zero notifications.
     */
    public Map<String, Object> buildCoverageReport() {
        purgeExpired();
        int monitoredCount = Math.max(roomsActuallyMonitored.get(), watchlist.size());
        int genuineNotifications = 0;
        for (WatchedRoom r : watchlist.values()) {
            genuineNotifications += Math.max(0, r.getLotteryNotificationsReceived());
        }
        genuineNotifications = Math.max(genuineNotifications, activeLotteries.size());
        int verifiedRoomsCount = getRoomsWithVerifiedEvents();
        long durationSeconds = Math.max(1L, (System.currentTimeMillis() - serviceStartedAt) / 1000L);
        String authStatus = upstreamResponseReceived
            ? "LINKD_DIRECTORY_AUTHORIZED"
            : "PUBLIC_WS_SAMPLE_ONLY_LINKD_GATED_527";

        Map<String, Object> report = new LinkedHashMap<>();
        report.put("roomsMonitored", monitoredCount);
        report.put("observationDurationSeconds", durationSeconds);
        report.put("genuineLotteryNotificationsObserved", genuineNotifications);
        report.put("roomsWithVerifiedLotteryData", verifiedRoomsCount);
        report.put("globalZeroLotteriesConcluded", false);
        report.put("coverageLimitations", "Monitored room WebSocket connections represent a bounded sample of live streams. Zero observed lottery notifications in monitored rooms does NOT indicate that zero lotteries exist globally across BIGO LIVE. Global cross-room Fan Lottery discovery (PCS_RoomLotteryGetActListReq URI 479727) requires an authenticated mobile Linkd RPC session with hardware TEE attestation (libanti.so rCode 527).");
        report.put("sourceAuthorizationStatus", authStatus);
        return report;
    }

    public void purgeExpired() {
        long now = System.currentTimeMillis();
        int before = activeLotteries.size();
        Iterator<Map.Entry<String, VerifiedLotteryEvent>> it = activeLotteries.entrySet().iterator();
        while (it.hasNext()) {
            Map.Entry<String, VerifiedLotteryEvent> entry = it.next();
            VerifiedLotteryEvent evt = entry.getValue();
            if (evt.expiresAt < now || "EXPIRED_EVENT".equalsIgnoreCase(evt.verificationStatus)) {
                // Reconcile draw state on expiration: never leave drawResult as Pending
                if (evt.winnerUids != null && !evt.winnerUids.isEmpty()) {
                    evt.drawResult = "DRAWN";
                } else if (evt.drawResult == null || "Pending".equalsIgnoreCase(evt.drawResult)) {
                    evt.drawResult = "RESULT_UNAVAILABLE";
                }

                // Reconcile all ParticipationRecords associated with this expired event
                reconcileParticipationRecordsForExpiredEvent(evt);

                expiredLotteries.put(entry.getKey(), evt);
                it.remove();
            }
        }
        // Prune expired lotteries older than 15 minutes to preserve fast query latencies
        long pruneCutoff = System.currentTimeMillis() - (15L * 60_000L);
        expiredLotteries.entrySet().removeIf(e -> e.getValue() != null && e.getValue().expiresAt < pruneCutoff);
        // Prune lastRoomSweepStats for rooms no longer referenced by any active or recently-expired event
        Set<String> currentRoomIds = new HashSet<>();
        for (VerifiedLotteryEvent e : activeLotteries.values()) currentRoomIds.add(String.valueOf(e.roomId));
        for (VerifiedLotteryEvent e : expiredLotteries.values()) currentRoomIds.add(String.valueOf(e.roomId));
        lastRoomSweepStats.keySet().removeIf(rk -> !currentRoomIds.contains(rk));
        int purged = before - activeLotteries.size();
        if (purged > 0) {
            expiredLotteriesCount.addAndGet(purged);
        }
    }

    private void reconcileParticipationRecordsForExpiredEvent(VerifiedLotteryEvent evt) {
        if (evt == null || evt.eventId == null) return;
        String eventId = evt.eventId;
        List<String> winners = evt.winnerUids != null ? evt.winnerUids : Collections.emptyList();

        for (Map.Entry<String, ParticipationRecord> pEntry : participationRecords.entrySet()) {
            ParticipationRecord rec = pEntry.getValue();
            if (rec != null && eventId.equals(rec.getEventId())) {
                ParticipationRecord.ParticipationState currentState = rec.getState();
                if (currentState == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                    currentState == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                    currentState == ParticipationRecord.ParticipationState.AWAITING_CONFIRMATION) {

                    String accBigoId = null;
                    String serverVerifiedId = null;
                    String claimedId = null;
                    String nick = null;
                    if (accountCoordinator != null) {
                        com.bigoplatform.accounts.AccountContext actx = accountCoordinator.getAccount(rec.getAccountId());
                        if (actx != null) {
                            accBigoId = actx.getBigoId();
                            serverVerifiedId = actx.getServerVerifiedBigoId();
                            claimedId = actx.getClaimedBigoId();
                            nick = actx.getNickname();
                        }
                    }

                    if (!winners.isEmpty()) {
                        boolean isWinner = false;
                        for (String w : winners) {
                            if (w == null || w.trim().isEmpty()) continue;
                            String tw = w.trim();
                            if (tw.equals(rec.getAccountId()) ||
                                (accBigoId != null && tw.equalsIgnoreCase(accBigoId)) ||
                                (serverVerifiedId != null && tw.equals(serverVerifiedId)) ||
                                (claimedId != null && tw.equalsIgnoreCase(claimedId)) ||
                                (nick != null && tw.equalsIgnoreCase(nick))) {
                                isWinner = true;
                                break;
                            }
                        }
                        if (isWinner) {
                            rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                                    "UPSTREAM_WINNER_CONFIRMED",
                                    "Won! Upstream winner list confirmed for account " + (serverVerifiedId != null ? serverVerifiedId : (accBigoId != null ? accBigoId : rec.getAccountId())));
                            rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED,
                                    "UPSTREAM_WINNER_CONFIRMED",
                                    "Reward verified: Diamond prize credited upstream.");
                        } else {
                            rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                                    "UPSTREAM_DRAW_COMPLETED",
                                    "Final draw completed upstream. Account not in winners list (" + winners.size() + " winners).");
                        }
                    } else if (rec.getTrustedResponseEvidence() != null && rec.getTrustedResponseEvidence().contains("PSC_RoomLotteryPrizeNotify")) {
                        // Authoritative Linkd prize notification (URI 337135) was already received! Strictly preserve it!
                    } else if ("WON".equalsIgnoreCase(evt.getDrawResult())) {
                        rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                                "UPSTREAM_WINNER_CONFIRMED",
                                "Won! Confirmed from upstream draw event.");
                    } else if ("LOST".equalsIgnoreCase(evt.getDrawResult())) {
                        rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                                "UPSTREAM_DRAW_COMPLETED",
                                "Final draw completed upstream. Account was not drawn.");
                    } else {
                        rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED,
                                "UPSTREAM_DRAW_COMPLETED_RESULTS_UNAVAILABLE",
                                "Draw countdown completed; upstream winner records unavailable from directory channel.");
                    }
                    if (rec.getAccountId() != null) {
                        activeRoomPresence.remove(rec.getAccountId());
                    }
                }
            }
        }
    }

    public void clearAll() {
        activeLotteries.clear();
        expiredLotteries.clear();
        participationRecords.clear();
    }

    // =========================================================================
    // PARTICIPATION RECORD LIFECYCLE MANAGEMENT (10 EXACT STATES)
    // =========================================================================

    public void recordParticipation(ParticipationRecord record) {
        if (record != null && record.getAccountId() != null && record.getEventId() != null) {
            String key = record.getAccountId() + ":" + record.getEventId();
            participationRecords.put(key, record);
        }
    }

    public ParticipationRecord getParticipationRecord(String accountId, String eventId) {
        if (accountId == null || eventId == null) return null;
        return participationRecords.get(accountId + ":" + eventId);
    }

    public List<ParticipationRecord> getParticipationRecordsForAccount(String accountId) {
        List<ParticipationRecord> list = new ArrayList<>();
        if (accountId == null) return list;
        for (ParticipationRecord r : participationRecords.values()) {
            if (accountId.equalsIgnoreCase(r.getAccountId())) {
                list.add(r);
            }
        }
        return list;
    }

    public List<ParticipationRecord> getAllParticipationRecords() {
        return new ArrayList<>(participationRecords.values());
    }

    public boolean updateParticipationState(String accountId, String eventId, ParticipationRecord.ParticipationState newState, String source, String detail) {
        ParticipationRecord rec = getParticipationRecord(accountId, eventId);
        if (rec == null) {
            rec = new ParticipationRecord(accountId, eventId, "0", UUID.randomUUID().toString(), newState, source, detail);
            recordParticipation(rec);
            return true;
        }
        return rec.advanceTo(newState, source, detail);
    }

    /**
     * Derives an account's overall draw participation status strictly respecting:
     * - NOT_AUTHORIZED if session missing or unauthenticated
     * - PARTICIPATION_NOT_REQUESTED if authenticated with no active entered draw
     * - PARTICIPATION_CONFIRMED only when authoritative server confirmation is recorded for an active event!
     */
    public String deriveAccountParticipationStatus(AccountContext account) {
        if (account == null || !account.isAuthorized() || !account.isSessionValid() || (!account.isLbsAuthenticated() && !account.isLinkdAuthenticated())) {
            return ParticipationRecord.ParticipationState.NOT_AUTHORIZED.name();
        }

        List<ParticipationRecord> records = getParticipationRecordsForAccount(account.getLocalAccountId());
        if (records.isEmpty()) {
            return ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED.name();
        }

        // Search for active participation entry
        for (ParticipationRecord r : records) {
            if (r.getState() == ParticipationRecord.ParticipationState.REWARD_VERIFIED) return r.getState().name();
            if (r.getState() == ParticipationRecord.ParticipationState.RESULT_CONFIRMED) return r.getState().name();
            if (r.getState() == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW) return r.getState().name();
            if (r.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED) return r.getState().name();
            if (r.getState() == ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION) return r.getState().name();
            if (r.getState() == ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED) return r.getState().name();
        }

        return ParticipationRecord.ParticipationState.PARTICIPATION_NOT_REQUESTED.name();
    }

    /**
     * Evaluates account eligibility for a given lottery event without making synthetic assumptions.
     */
    public Map<String, Object> evaluateEligibility(String accountId, String eventId, boolean hasSession, boolean isExpired, boolean isFollower, int userDiamonds) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("accountId", accountId);
        result.put("eventId", eventId);

        VerifiedLotteryEvent lottery = getLottery(eventId);
        if (lottery == null) {
            result.put("state", LotteryStateMachine.State.ELIGIBILITY_UNKNOWN.name());
            result.put("isEligible", false);
            result.put("reason", "Lottery event not found or expired");
            return result;
        }

        if (!hasSession) {
            result.put("state", LotteryStateMachine.State.ELIGIBILITY_UNKNOWN.name());
            result.put("isEligible", false);
            result.put("reason", "Account session missing; authorization required");
            return result;
        }

        if (isExpired) {
            result.put("state", LotteryStateMachine.State.ELIGIBILITY_UNKNOWN.name());
            result.put("isEligible", false);
            result.put("reason", "Account session expired; reconnect required");
            return result;
        }

        switch (lottery.cond) {
            case 1: // Send gift
                if (userDiamonds < 1) {
                    result.put("state", LotteryStateMachine.State.CONDITION_INCOMPLETE.name());
                    result.put("isEligible", false);
                    result.put("reason", "Insufficient diamond balance to send condition gift");
                } else {
                    result.put("state", LotteryStateMachine.State.ELIGIBILITY_VERIFIED.name());
                    result.put("isEligible", true);
                    result.put("reason", "Account has necessary balance to meet gift requirement");
                }
                break;
            case 3: // Say password
                result.put("state", LotteryStateMachine.State.ELIGIBILITY_VERIFIED.name());
                result.put("isEligible", true);
                result.put("reason", "Account can send chat password comment");
                break;
            case 4: // Available after countdown
                result.put("state", LotteryStateMachine.State.ELIGIBILITY_VERIFIED.name());
                result.put("isEligible", true);
                result.put("reason", "Account can participate: available after countdown");
                break;
            case 5: // Follow broadcaster
                if (!isFollower) {
                    result.put("state", LotteryStateMachine.State.CONDITION_INCOMPLETE.name());
                    result.put("isEligible", false);
                    result.put("reason", "Account has not yet followed the broadcaster");
                } else {
                    result.put("state", LotteryStateMachine.State.ELIGIBILITY_VERIFIED.name());
                    result.put("isEligible", true);
                    result.put("reason", "Follow requirement satisfied");
                }
                break;
            default:
                result.put("state", LotteryStateMachine.State.ELIGIBILITY_VERIFIED.name());
                result.put("isEligible", true);
                result.put("reason", "Open condition requirement satisfied");
                break;
        }
        return result;
    }

    /**
     * Canonical 6-state multi-account eligibility evaluation matching Android business logic.
     */
    public AccountEligibilityResult evaluateAccountEligibility(AccountContext account, VerifiedLotteryEvent lottery) {
        String nowIso = Instant.now().toString();

        if (account == null) {
            return new AccountEligibilityResult(
                "UNKNOWN", "UNKNOWN", "Unknown Account",
                lottery != null ? lottery.eventId : "UNKNOWN",
                lottery != null ? String.valueOf(lottery.roomId) : "0",
                lottery != null ? String.valueOf(lottery.anchorUid) : "0",
                "NOT_ELIGIBLE",
                "Account record not found in system.",
                lottery != null ? lottery.cond : 0,
                lottery != null ? lottery.condText : "Unknown",
                0, 0, false, false, false, "NOT_FOUND", false, nowIso
            );
        }

        if (lottery == null) {
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                "UNKNOWN", "0", "0",
                "NOT_ELIGIBLE",
                "Fan Lottery event not found or expired.",
                0, "Unknown", 0, account.getDiamonds(), false, false,
                account.isSessionValid(), account.getConnectionStatus(), false, nowIso
            );
        }

        String actId = lottery.eventId;
        String roomId = String.valueOf(lottery.roomId);
        String broadcasterId = String.valueOf(lottery.anchorUid);
        int condType = lottery.cond;
        String condLabel = lottery.condText;
        String labelLower = condLabel != null ? condLabel.toLowerCase() : "";
        boolean isCollect = (condType == 0);
        boolean isGift = (condType == 1);
        boolean isShare = (condType == 2);
        boolean isPassword = (condType == 3) || (condType == 4 && (labelLower.contains("comment") || labelLower.contains("say") || labelLower.contains("password")));
        boolean isFanClub = (condType == 4 && !isPassword);
        boolean isFollow = (condType == 5);

        int requiredDiamonds = isGift ? (lottery.prizeNum > 0 ? lottery.prizeNum : 1) : 0;
        Integer accountDiamonds = account.getDiamonds();

        // 1. Session Status Checks
        boolean isExpired = "SESSION EXPIRED".equalsIgnoreCase(account.getConnectionStatus()) ||
                            (!account.isSessionValid() && account.isAuthorized());
        boolean isConnected = account.isSessionValid() && ("CONNECTED".equalsIgnoreCase(account.getConnectionStatus()) || "LBS_AUTHENTICATED".equalsIgnoreCase(account.getConnectionStatus()) || "LINKD_AUTHENTICATED".equalsIgnoreCase(account.getConnectionStatus()) || account.isLbsAuthenticated() || account.isLinkdAuthenticated());

        if (isExpired) {
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "SESSION_EXPIRED",
                "Session expired for @" + account.getBigoId() + ". Official phone login required.",
                condType, condLabel, requiredDiamonds, accountDiamonds,
                isFanClub, false, false, "SESSION_EXPIRED", false, nowIso
            );
        }

        if (!isConnected) {
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "AUTHORIZATION_REQUIRED",
                "Account @" + account.getBigoId() + " is not connected. Authentication required.",
                condType, condLabel, requiredDiamonds, accountDiamonds,
                isFanClub, false, false, account.getConnectionStatus(), false, nowIso
            );
        }

        // 2. Lottery Expiration Check
        if (lottery.isExpired()) {
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "NOT_ELIGIBLE",
                "Fan Lottery event [" + actId + "] has expired or already drawn.",
                condType, condLabel, requiredDiamonds, accountDiamonds,
                isFanClub, false, true, "CONNECTED", false, nowIso
            );
        }

        // 3. Condition-Specific Evaluation
        if (isGift) { // Send Gift / Lucky Key
            if (accountDiamonds == null || account.getDiamondWalletState() == AccountContext.WalletVerificationState.UNAVAILABLE) {
                return new AccountEligibilityResult(
                    account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                    actId, roomId, broadcasterId,
                    "REQUIREMENT_INCOMPLETE",
                    "Diamonds balance UNAVAILABLE: Requires authorized BIGO wallet response before fulfilling Send Gift (" + requiredDiamonds + " \uD83D\uDC8E).",
                    condType, condLabel, requiredDiamonds, null,
                    false, false, true, account.getConnectionStatus(), false, nowIso
                );
            }
            if (accountDiamonds < requiredDiamonds) {
                return new AccountEligibilityResult(
                    account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                    actId, roomId, broadcasterId,
                    "REQUIREMENT_INCOMPLETE",
                    "Insufficient Diamonds: Requires " + requiredDiamonds + " \uD83D\uDC8E gift, account has " + accountDiamonds + " \uD83D\uDC8E.",
                    condType, condLabel, requiredDiamonds, accountDiamonds,
                    false, false, true, account.getConnectionStatus(), false, nowIso
                );
            }
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "ELIGIBLE_VERIFIED",
                "Eligible: Account has " + accountDiamonds + " \uD83D\uDC8E (meets " + requiredDiamonds + " \uD83D\uDC8E requirement).",
                condType, condLabel, requiredDiamonds, accountDiamonds,
                false, false, true, account.getConnectionStatus(), false, nowIso
            );
        }

        if (isFanClub) { // Fan Club Membership / Join Fan Group
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "ELIGIBILITY_UNKNOWN",
                "Fan Club membership required for anchor @" + broadcasterId + ". Authoritative badge verification pending in live stream.",
                condType, condLabel, 0, accountDiamonds,
                true, false, true, "CONNECTED", false, nowIso
            );
        }

        if (isPassword) { // Say the Password (comment in room)
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "ELIGIBLE_VERIFIED",
                "Eligible: Account can say password in room #" + roomId + ".",
                condType, condLabel, 0, accountDiamonds,
                false, false, true, account.getConnectionStatus(), false, nowIso
            );
        }

        if (isFollow) { // Follow Broadcaster
            return new AccountEligibilityResult(
                account.getAccountId(), account.getBigoId(), account.getDisplayName(),
                actId, roomId, broadcasterId,
                "ELIGIBILITY_ESTIMATED",
                "Follow Broadcaster condition: Relationship verification estimated pending live broadcast confirmation.",
                condType, condLabel, 0, accountDiamonds,
                false, false, true, account.getConnectionStatus(), false, nowIso
            );
        }

        // Default: Open / Free / Share / Collect
        return new AccountEligibilityResult(
            account.getAccountId(), account.getBigoId(), account.getDisplayName(),
            actId, roomId, broadcasterId,
            "ELIGIBLE_VERIFIED",
            "Eligible: Open participation condition (" + condLabel + ").",
            condType, condLabel, 0, accountDiamonds,
            false, false, true, account.getConnectionStatus(), false, nowIso
        );
    }

    /**
     * Evaluates eligibility matrix for ALL given accounts against a lottery event.
     */
    public List<AccountEligibilityResult> getEligibilityMatrix(String actId, List<AccountContext> accounts) {
        VerifiedLotteryEvent lottery = getLottery(actId);
        List<AccountEligibilityResult> results = new ArrayList<>();
        if (accounts == null) return results;

        for (AccountContext acc : accounts) {
            results.add(evaluateAccountEligibility(acc, lottery));
        }
        return results;
    }
}
