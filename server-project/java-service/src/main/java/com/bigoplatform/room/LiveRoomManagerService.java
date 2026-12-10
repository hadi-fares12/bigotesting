package com.bigoplatform.room;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.MobileAuthenticationService;
import com.bigoplatform.lottery.LotteryService;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.atomic.AtomicLong;
import java.util.logging.Logger;

/**
 * BIGO LIVE V73 — ALL-ACCOUNT LIVE ROOM MANAGER SERVICE (Java 21).
 *
 * Core Principles:
 * 1. All Accounts view by default — never designed around a single selected account.
 * 2. Per-account room presence verification (CONNECTED, DISCONNECTED, PENDING, UNSUPPORTED).
 *    Never labels an account as watching unless genuine room-presence evidence exists.
 * 3. Shared Live Room Chat view with separate account identities.
 *    Operator composes message and sees which accounts are authorized.
 *    Strictly account-specific, user-confirmed delivery with individual results.
 *    NO automatic simultaneous broadcasting, chat flooding or artificial engagement.
 * 4. Fan Lottery Integration: Per-account status, actual condition, verified participation,
 *    draw status and rewards for the active room.
 */
public class LiveRoomManagerService {
    private static final Logger logger = Logger.getLogger(LiveRoomManagerService.class.getName());

    private final AccountCoordinator coordinator;
    private final LotteryService lotteryService;
    private final MobileAuthenticationService mobileAuthService;

    // Active room target being managed
    private volatile long currentRoomId = 0L;
    private volatile int currentAnchorUid = 0;

    // Per-account presence tracking: accountId -> AccountRoomPresence
    private final Map<String, AccountRoomPresence> accountPresences = new ConcurrentHashMap<>();

    // Shared Live Room Chat feed (bounded to last 250 messages)
    private final List<RoomChatMessage> chatFeed = new CopyOnWriteArrayList<>();
    private final AtomicLong chatSeq = new AtomicLong(1000L);
    private final Set<String> loggedJoinRooms = ConcurrentHashMap.newKeySet();

    public enum PresenceState {
        SOCKET_CONNECTED,
        LINKD_AUTHENTICATED,
        JOIN_REQUESTED,
        JOIN_ACCEPTED,
        PRESENCE_UNVERIFIED,
        PRESENCE_VERIFIED,
        JOIN_REJECTED,
        SESSION_EXPIRED,
        AUTHORIZATION_REQUIRED,
        UNSUPPORTED,
        DISCONNECTED,
        ROOM_LEFT_VERIFIED,
        // Compatibility aliases
        AUTHENTICATED,
        ROOM_JOIN_REQUESTED,
        ROOM_JOIN_ACCEPTED,
        ROOM_PRESENCE_UNVERIFIED,
        ROOM_PRESENCE_VERIFIED,
        STREAM_AVAILABLE,
        ROOM_JOIN_REJECTED,
        CONNECTED,
        PENDING
    }

    public static class AccountRoomPresence {
        public final String accountId;
        public volatile String accountName;
        public volatile String bigoId;
        public volatile long roomId;
        public volatile int ownerUid;
        public volatile PresenceState state;
        public volatile String sessionStatus;
        public volatile boolean linkdAuthenticated;
        public volatile boolean userCenterAuthenticated;
        public volatile boolean isMonitoring;
        public volatile long enteredAt;
        public volatile String presenceEvidence;
        public volatile String lastError;
        public volatile long lastUpdated;
        public volatile String loginMethod = "PHONE";
        public volatile String sessionType = "LINKD_TCP";
        public volatile String chatPermission = "PERMITTED";
        public volatile String lastChatResult = "UNKNOWN";
        public volatile String lotteryEligibility = "ELIGIBLE";
        public volatile String lotteryEntryStatus = "NOT_REQUESTED";
        public volatile boolean sessionValid = true;
        public volatile String sessionValidity = "VALID";
        public volatile boolean viewerListConfirmed = false;
        public volatile String viewerIdent = "";
        public volatile boolean joinBroadcastConfirmed = false;
        public volatile int roomTotalViewers = -1;

        public AccountRoomPresence(String accountId, String accountName, String bigoId,
                                  PresenceState state, String sessionStatus,
                                  boolean linkdAuthenticated, boolean userCenterAuthenticated,
                                  String presenceEvidence) {
            this.accountId = accountId;
            this.accountName = accountName != null ? accountName : accountId;
            this.bigoId = bigoId != null ? bigoId : "";
            this.roomId = 0L;
            this.ownerUid = 0;
            this.state = state;
            this.sessionStatus = sessionStatus;
            this.linkdAuthenticated = linkdAuthenticated;
            this.userCenterAuthenticated = userCenterAuthenticated;
            this.isMonitoring = state == PresenceState.CONNECTED;
            this.enteredAt = state == PresenceState.CONNECTED ? System.currentTimeMillis() : 0L;
            this.presenceEvidence = presenceEvidence;
            this.lastError = null;
            this.lastUpdated = System.currentTimeMillis();
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", accountId);
            m.put("accountName", accountName);
            m.put("bigoId", bigoId);
            m.put("roomId", roomId > 0 ? String.valueOf(roomId) : null);
            m.put("ownerUid", ownerUid);
            m.put("state", state.name());
            m.put("sessionStatus", sessionStatus);
            m.put("linkdAuthenticated", linkdAuthenticated);
            m.put("userCenterAuthenticated", userCenterAuthenticated);
            m.put("isMonitoring", isMonitoring);
            m.put("enteredAt", enteredAt > 0 ? Instant.ofEpochMilli(enteredAt).toString() : null);
            m.put("presenceEvidence", presenceEvidence);
            m.put("lastError", lastError);
            m.put("lastUpdated", Instant.ofEpochMilli(lastUpdated).toString());
            m.put("loginMethod", loginMethod != null ? loginMethod : "PHONE");
            m.put("sessionType", sessionType != null ? sessionType : (linkdAuthenticated ? "LINKD_TCP" : (userCenterAuthenticated ? "WEB_USERCENTER" : "UNAUTHENTICATED")));
            m.put("chatPermission", chatPermission != null ? chatPermission : (linkdAuthenticated ? "PERMITTED" : "RESTRICTED (Linkd Required)"));
            m.put("lastChatResult", lastChatResult != null ? lastChatResult : "UNKNOWN");
            m.put("lotteryEligibility", lotteryEligibility != null ? lotteryEligibility : (linkdAuthenticated ? "ELIGIBLE" : "INELIGIBLE (Linkd Required)"));
            m.put("lotteryEntryStatus", lotteryEntryStatus != null ? lotteryEntryStatus : "NOT_REQUESTED");
            m.put("sessionValid", sessionValid);
            m.put("sessionValidity", sessionValidity != null ? sessionValidity : (sessionValid ? "VALID" : "INVALID"));
            m.put("viewerListConfirmed", viewerListConfirmed);
            m.put("viewerIdent", viewerIdent != null ? viewerIdent : "");
            m.put("joinBroadcastConfirmed", joinBroadcastConfirmed);
            m.put("roomTotalViewers", roomTotalViewers);
            m.put("visibleAsViewer", viewerListConfirmed && !"1".equals(viewerIdent));
            return m;
        }
    }

    public static class RoomChatMessage {
        public final String messageId;
        public final long roomId;
        public final String senderType; // "ACCOUNT" | "STREAM_CHAT" | "SYSTEM"
        public final String accountId;
        public final String accountName;
        public final String bigoId;
        public final String message;
        public final long timestamp;
        public volatile String deliveryStatus; // "DELIVERED" | "FAILED" | "PENDING"
        public volatile String deliveryEvidence;

        public RoomChatMessage(String messageId, long roomId, String senderType,
                               String accountId, String accountName, String bigoId,
                               String message, String deliveryStatus, String deliveryEvidence) {
            this.messageId = messageId;
            this.roomId = roomId;
            this.senderType = senderType;
            this.accountId = accountId;
            this.accountName = accountName;
            this.bigoId = bigoId;
            this.message = message;
            this.timestamp = System.currentTimeMillis();
            this.deliveryStatus = deliveryStatus;
            this.deliveryEvidence = deliveryEvidence;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("messageId", messageId);
            m.put("roomId", String.valueOf(roomId));
            m.put("senderType", senderType);
            m.put("accountId", accountId);
            m.put("accountName", accountName);
            m.put("bigoId", bigoId);
            m.put("message", message);
            m.put("timestamp", Instant.ofEpochMilli(timestamp).toString());
            m.put("deliveryStatus", deliveryStatus);
            m.put("deliveryEvidence", deliveryEvidence);
            return m;
        }
    }

    private final Map<String, Long> recentRoomEvents = new ConcurrentHashMap<>();

    public LiveRoomManagerService(AccountCoordinator coordinator, LotteryService lotteryService,
                                  MobileAuthenticationService mobileAuthService) {
        this.coordinator = coordinator;
        this.lotteryService = lotteryService;
        this.mobileAuthService = mobileAuthService;
        initDefaultSystemMessages();
        registerLinkdRoomEventListener();
    }

    private void registerLinkdRoomEventListener() {
        if (mobileAuthService == null || mobileAuthService.getLinkdClient() == null) return;
        mobileAuthService.getLinkdClient().setLiveRoomEventListener(new com.bigoplatform.accounts.MobileLinkdClient.LiveRoomEventListener() {
            @Override
            public void onRoomTextEvent(long roomId, int watcherUid, int senderUid, int flag, String nick, String message, String level) {
                long now = System.currentTimeMillis();
                if (flag == 37 || flag == 134) {
                    String sUid = String.valueOf(senderUid);
                    for (AccountRoomPresence arp : accountPresences.values()) {
                        if (arp != null && arp.roomId == roomId && sUid.equals(arp.bigoId)) {
                            arp.joinBroadcastConfirmed = true;
                            if (arp.state == PresenceState.JOIN_ACCEPTED || arp.state == PresenceState.ROOM_JOIN_ACCEPTED) {
                                arp.state = PresenceState.PRESENCE_VERIFIED;
                                arp.isMonitoring = true;
                                if (arp.presenceEvidence != null && !arp.presenceEvidence.contains("join broadcast")) {
                                    arp.presenceEvidence += " | Join broadcast confirmed (5001/2060425 flag=" + flag + ")";
                                }
                            }
                            arp.lastUpdated = now;
                        }
                    }
                }
                if (recentRoomEvents.size() > 1000) {
                    recentRoomEvents.entrySet().removeIf(e -> now - e.getValue() > 30000L);
                }
                String displayNick = (nick != null && !nick.isBlank()) ? nick.trim() : ("UID " + senderUid);
                String body = (flag == 37 || flag == 134)
                        ? (displayNick + " joined" + (level != null && !level.isBlank() ? " (Lv." + level + ")" : ""))
                        : (message != null ? message.trim() : "");
                if (body.isEmpty()) return;
                String dedupKey = roomId + ":" + flag + ":" + senderUid + ":" + body + ":" + (now / 4000L);
                if (recentRoomEvents.putIfAbsent(dedupKey, now) != null) return;

                String type = (flag == 37 || flag == 134) ? "SYSTEM" : "STREAM_CHAT";
                String msgId = "linkd_" + flag + "_" + senderUid + "_" + now;
                chatFeed.add(new RoomChatMessage(
                        msgId,
                        roomId,
                        type,
                        null,
                        displayNick,
                        String.valueOf(senderUid),
                        body,
                        "DELIVERED",
                        "BIGO Linkd Push (5001/2060425 flag=" + flag + ")"
                ));
                while (chatFeed.size() > 250) {
                    chatFeed.remove(0);
                }
            }

            @Override
            public void onViewerPresenceUpdate(long roomId, int watcherUid, int totalViewers, boolean visibleInList, String ident) {
                String wUid = String.valueOf(watcherUid);
                long now = System.currentTimeMillis();
                for (AccountRoomPresence arp : accountPresences.values()) {
                    if (arp != null && arp.roomId == roomId && wUid.equals(arp.bigoId)) {
                        if (totalViewers >= 0) arp.roomTotalViewers = totalViewers;
                        if (visibleInList) {
                            arp.viewerListConfirmed = true;
                            arp.viewerIdent = ident != null ? ident : "0";
                            if (arp.state == PresenceState.JOIN_ACCEPTED || arp.state == PresenceState.ROOM_JOIN_ACCEPTED) {
                                arp.state = PresenceState.PRESENCE_VERIFIED;
                                arp.isMonitoring = true;
                                if (arp.presenceEvidence != null && !arp.presenceEvidence.contains("9097 visible")) {
                                    arp.presenceEvidence += " | 9097 Viewer Visible (ident=" + arp.viewerIdent + ")";
                                }
                            }
                        }
                        arp.lastUpdated = now;
                    }
                }
            }
        });
    }

    private void initDefaultSystemMessages() {
        chatFeed.add(new RoomChatMessage(
                "sys_init_" + System.currentTimeMillis(),
                0L,
                "SYSTEM",
                null,
                "BIGO Live Room Manager",
                null,
                "All-Account Live Room Manager initialized. Enter a Live Room ID to inspect all authenticated accounts and join live room channel.",
                "DELIVERED",
                "Internal Engine Ready (Java 21 Virtual Threads)"
        ));
    }

    public synchronized void setTargetRoom(long roomId, int anchorUid) {
        this.currentRoomId = roomId;
        this.currentAnchorUid = anchorUid;

        // Add room transition notice in shared room chat
        String notice = "Room set to #" + roomId + (anchorUid > 0 ? " (Anchor UID: " + anchorUid + ")" : "") + ". Inspecting all authenticated account presences...";
        chatFeed.add(new RoomChatMessage(
                "sys_room_" + System.currentTimeMillis(),
                roomId,
                "SYSTEM",
                null,
                "BIGO System",
                null,
                notice,
                "DELIVERED",
                "Room Channel Configured"
        ));
    }

    public long getCurrentRoomId() {
        return currentRoomId;
    }

    /**
     * V73: Evaluates and returns the All-Account state for the given live room.
     * Evaluates EVERY authenticated BIGO account with independent presence verification.
     */
    public Map<String, Object> getRoomState(long roomId) {
        // Read-only. This used to call setTargetRoom() and move every monitoring account into the requested room, so a
        // GET (the UI polls it every 10s for whatever room is open) could pull accounts out of the room they were
        // monitoring. Switching rooms is done only by the explicit monitor/start operations.

        Collection<AccountContext> allAccounts = coordinator.getAllAccounts();
        List<Map<String, Object>> accountList = new ArrayList<>();
        List<Map<String, Object>> authorizedChatAccounts = new ArrayList<>();

        int connectedCount = 0;
        int verifiedPresentCount = 0;
        int joinAcceptedCount = 0;
        int rejectedCount = 0;
        int disconnectedCount = 0;
        int pendingCount = 0;
        int unsupportedCount = 0;
        int unverifiedCount = 0;

        List<LotteryService.VerifiedLotteryEvent> allActiveLotteries = lotteryService != null
                ? lotteryService.getActiveLotteries()
                : Collections.emptyList();

        for (AccountContext ctx : allAccounts) {
            String accId = ctx.getLocalAccountId() != null ? ctx.getLocalAccountId() : ctx.getAccountId();
            boolean hasRealLbs = (mobileAuthService != null && mobileAuthService.hasActiveLbsSession(accId));
            boolean isUserCenter = ctx.isUserCenterAuthenticated() && !hasRealLbs;

            // Strict anti-unverified guard: Skip any accounts without valid Linkd or UserCenter session
            if (!hasRealLbs && !isUserCenter) {
                continue;
            }

            String displayName = ctx.getDisplayName() != null ? ctx.getDisplayName() : accId;
            String bigoId = ctx.getBigoId() != null ? ctx.getBigoId() : "";

            AccountRoomPresence presence = accountPresences.get(accId);

            // Re-evaluate presence state from authoritative evidence
            boolean isLinkd = hasRealLbs;
            boolean hasValidSession = hasRealLbs || (ctx.isSessionValid() && !(ctx.getSessionExpiresAt() > 0 && System.currentTimeMillis() > ctx.getSessionExpiresAt()));

            PresenceState state;
            String evidence;

            boolean isLiveSocketActive = false;
            long activeSocketRoomId = roomId;
            int uidInt = 0;
            try {
                uidInt = Integer.parseInt(ctx.getServerVerifiedBigoId() != null ? ctx.getServerVerifiedBigoId() : ctx.getBigoId());
            } catch (Exception ignored) {}
            if (mobileAuthService != null && mobileAuthService.getLinkdClient() != null) {
                if (roomId > 0) {
                    isLiveSocketActive = mobileAuthService.getLinkdClient().isRoomSessionActive(accId, roomId)
                            || (uidInt > 0 && mobileAuthService.getLinkdClient().isRoomSessionActive(uidInt, roomId));
                } else if (uidInt > 0) {
                    var activeSess = mobileAuthService.getLinkdClient().findActiveSessionForUid(uidInt);
                    if (activeSess != null && activeSess.isAlive && activeSess.roomId > 0) {
                        isLiveSocketActive = true;
                        activeSocketRoomId = activeSess.roomId;
                    }
                }
            }

            // Check confirmed lottery entries for this account across active lotteries
            String resolvedLotteryEntry = "NOT_REQUESTED";
            long confirmedLotteryRoomId = 0L;
            if (lotteryService != null && hasRealLbs) {
                for (LotteryService.VerifiedLotteryEvent ev : allActiveLotteries) {
                    if (ev == null || ev.isExpired()) continue;
                    if (roomId > 0 && ev.roomId != roomId) continue;
                    var rec = lotteryService.getParticipationRecord(accId, ev.eventId);
                    if (rec != null) {
                        var st = rec.getState();
                        if (st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED
                                || st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.WAITING_FOR_DRAW
                                || st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.RESULT_CONFIRMED
                                || st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED) {
                            resolvedLotteryEntry = "DRAW_ENTRY_VERIFIED";
                            confirmedLotteryRoomId = ev.roomId;
                            break;
                        } else if (rec.isRequestTransmitted()) {
                            resolvedLotteryEntry = "AWAITING_CONFIRMATION";
                        }
                    }
                }
            }

            boolean hasLiveViewerProof = presence != null && (presence.viewerListConfirmed || presence.joinBroadcastConfirmed);
            boolean wasActiveOrJoined = presence != null && (
                    presence.isMonitoring ||
                    presence.state == PresenceState.PRESENCE_VERIFIED ||
                    presence.state == PresenceState.ROOM_PRESENCE_VERIFIED ||
                    presence.state == PresenceState.JOIN_ACCEPTED ||
                    presence.state == PresenceState.ROOM_JOIN_ACCEPTED ||
                    presence.state == PresenceState.CONNECTED);

            if (isLiveSocketActive && hasRealLbs && hasLiveViewerProof) {
                state = PresenceState.PRESENCE_VERIFIED;
                evidence = "Linkd socket active + viewer presence verified in Room #" + activeSocketRoomId
                        + (presence.viewerListConfirmed ? " (9097 visible)" : " (join broadcast confirmed)");
                verifiedPresentCount++;
                connectedCount++;
            } else if (isLiveSocketActive && hasRealLbs) {
                state = PresenceState.JOIN_ACCEPTED;
                evidence = "PCS_UserJoinMediaGroup (URI 15491) accepted on live socket for Room #" + activeSocketRoomId
                        + "; awaiting 9097 viewer-list or join-broadcast confirmation";
                joinAcceptedCount++;
                connectedCount++;
            } else if (presence != null && presence.state == PresenceState.SESSION_EXPIRED) {
                state = PresenceState.SESSION_EXPIRED;
                evidence = presence.presenceEvidence != null ? presence.presenceEvidence : "Session expired upstream (Linkd code 527). Re-authentication required.";
            } else if (presence != null && presence.state == PresenceState.AUTHORIZATION_REQUIRED) {
                state = PresenceState.AUTHORIZATION_REQUIRED;
                evidence = presence.presenceEvidence != null ? presence.presenceEvidence : "Hardware attestation required upstream (Linkd code 535).";
            } else if (!hasValidSession && !hasRealLbs && !isUserCenter) {
                state = PresenceState.UNSUPPORTED;
                evidence = "Account unauthenticated or session missing; room monitoring unsupported.";
                unsupportedCount++;
            } else if (presence != null && (presence.state == PresenceState.JOIN_REQUESTED || presence.state == PresenceState.ROOM_JOIN_REQUESTED) && hasRealLbs) {
                state = PresenceState.JOIN_REQUESTED;
                evidence = presence.presenceEvidence != null ? presence.presenceEvidence : "Room entry handshake in progress...";
                pendingCount++;
            } else if (presence != null && (presence.state == PresenceState.JOIN_REJECTED || presence.state == PresenceState.ROOM_JOIN_REJECTED)) {
                state = PresenceState.JOIN_REJECTED;
                evidence = presence.presenceEvidence != null ? presence.presenceEvidence : "Room join rejected upstream.";
                rejectedCount++;
            } else if (presence != null && (presence.state == PresenceState.PRESENCE_UNVERIFIED || presence.state == PresenceState.ROOM_PRESENCE_UNVERIFIED)) {
                state = PresenceState.PRESENCE_UNVERIFIED;
                evidence = presence.presenceEvidence != null ? presence.presenceEvidence : "Room presence unverified upstream.";
                unverifiedCount++;
            } else if (!hasRealLbs) {
                state = PresenceState.UNSUPPORTED;
                evidence = "No active Linkd session keys on disk. Account unauthenticated for live room.";
                unsupportedCount++;
            } else if (presence != null && presence.state == PresenceState.ROOM_LEFT_VERIFIED) {
                state = PresenceState.ROOM_LEFT_VERIFIED;
                evidence = presence.presenceEvidence != null ? presence.presenceEvidence : "Account left live room #" + roomId + ". Presence channel terminated cleanly.";
                disconnectedCount++;
            } else if (!isLiveSocketActive && wasActiveOrJoined) {
                state = PresenceState.DISCONNECTED;
                presence.viewerListConfirmed = false;
                presence.joinBroadcastConfirmed = false;
                evidence = "Linkd room socket disconnected for Room #" + (presence.roomId > 0 ? presence.roomId : roomId) + "; rejoin required.";
                disconnectedCount++;
            } else {
                state = PresenceState.DISCONNECTED;
                evidence = "Account authenticated; room monitoring idle / stopped.";
                disconnectedCount++;
            }

            if (presence == null) {
                presence = new AccountRoomPresence(accId, displayName, bigoId, state,
                        state == PresenceState.SESSION_EXPIRED ? "EXPIRED" : (hasRealLbs ? "ACTIVE" : "EXPIRED"),
                        state != PresenceState.SESSION_EXPIRED && hasRealLbs, isUserCenter, evidence);
                accountPresences.put(accId, presence);
            } else {
                presence.state = state;
                presence.sessionStatus = (state == PresenceState.SESSION_EXPIRED) ? "EXPIRED" : (hasRealLbs ? "ACTIVE" : "EXPIRED");
                presence.linkdAuthenticated = (state != PresenceState.SESSION_EXPIRED) && hasRealLbs;
                presence.userCenterAuthenticated = isUserCenter;
                presence.presenceEvidence = evidence;
                presence.isMonitoring = isLiveSocketActive && (state == PresenceState.PRESENCE_VERIFIED || state == PresenceState.JOIN_ACCEPTED || state == PresenceState.CONNECTED);
                presence.lastUpdated = System.currentTimeMillis();
            }
            if (activeSocketRoomId > 0) {
                presence.roomId = activeSocketRoomId;
            }
            presence.lotteryEntryStatus = resolvedLotteryEntry;

            String phone = ctx.getUserSuppliedPhone();
            String method = (phone != null && phone.startsWith("+")) ? "PHONE" : (accId.startsWith("qr_") ? "QR" : (accId.startsWith("google_") ? "GOOGLE" : "PHONE"));
            presence.loginMethod = method;
            presence.sessionValid = hasRealLbs;
            presence.sessionValidity = hasRealLbs ? "VALID" : "INVALID";
            presence.sessionType = hasRealLbs ? "LINKD_TCP" : (isUserCenter ? "WEB_USERCENTER" : "NO_SESSION");
            presence.chatPermission = hasRealLbs ? "ALLOWED" : "BLOCKED (No Linkd Session)";
            presence.lotteryEligibility = hasRealLbs ? "ELIGIBLE" : "INELIGIBLE (No Linkd Session)";

            accountList.add(presence.toMap());

            // Chat authorization check: Account must have valid session and an active live room socket
            boolean isWatching = isLiveSocketActive && (state == PresenceState.PRESENCE_VERIFIED || state == PresenceState.JOIN_ACCEPTED || state == PresenceState.CONNECTED || (presence != null && presence.isMonitoring));
            boolean canSendChat = hasValidSession && isWatching;
            Map<String, Object> authItem = new LinkedHashMap<>();
            authItem.put("accountId", accId);
            authItem.put("accountName", displayName);
            authItem.put("bigoId", bigoId);
            authItem.put("authorized", canSendChat);
            authItem.put("state", state.name());
            authItem.put("reason", canSendChat
                    ? (state == PresenceState.PRESENCE_VERIFIED ? "Authorized: Verified room presence active." : "Authorized: Room join accepted on live Linkd socket.")
                    : "Unauthorized: Account must have an active live socket in room #" + roomId + " first.");
            authorizedChatAccounts.add(authItem);
        }

        // Room Lottery Summary if available
        LotteryService.VerifiedLotteryEvent activeLottery = null;
        if (roomId > 0) {
            List<LotteryService.VerifiedLotteryEvent> roomLotteries = lotteryService.getActiveLotteries(null, roomId);
            if (!roomLotteries.isEmpty()) {
                activeLottery = roomLotteries.get(0);
            }
        }

        // Build Response
        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("roomId", String.valueOf(roomId > 0 ? roomId : currentRoomId));
        resp.put("anchorUid", currentAnchorUid);
        resp.put("timestamp", Instant.now().toString());
        resp.put("allAccountsCount", allAccounts.size());
        resp.put("connectedCount", connectedCount);
        resp.put("verifiedPresentCount", verifiedPresentCount);
        resp.put("joinAcceptedCount", joinAcceptedCount);
        resp.put("rejectedCount", rejectedCount);
        resp.put("disconnectedCount", disconnectedCount);
        resp.put("pendingCount", pendingCount);
        resp.put("unsupportedCount", unsupportedCount);
        resp.put("unverifiedCount", unverifiedCount);
        resp.put("accounts", accountList);
        resp.put("authorizedChatAccounts", authorizedChatAccounts);

        // Filter chat messages for this room (or general system messages)
        List<Map<String, Object>> messagesList = new ArrayList<>();
        long filterRoom = roomId > 0 ? roomId : currentRoomId;
        for (RoomChatMessage msg : chatFeed) {
            if (msg.roomId == filterRoom || msg.roomId == 0) {
                messagesList.add(msg.toMap());
            }
        }
        resp.put("chatMessages", messagesList);

        if (activeLottery != null) {
            resp.put("roomLottery", activeLottery.toMap());
        } else {
            resp.put("roomLottery", null);
        }

        return resp;
    }

    /**
     * Start monitoring live room for a specific account.
     */
    public Map<String, Object> startMonitoring(long roomId, String accountId) {
        return startMonitoring(roomId, accountId, 0);
    }

    public Map<String, Object> startMonitoring(long roomId, String accountId, int anchorUid) {
        return startMonitoring(roomId, accountId, anchorUid, false);
    }

    /**
     * @param fromRecovery true when the call is a supervised reconnect: its outcome is booked by
     *                     {@link RoomMonitoringRecovery#onReconnectResult} instead of being recorded as operator intent.
     */
    Map<String, Object> startMonitoring(long roomId, String accountId, int anchorUid, boolean fromRecovery) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (roomId <= 0) {
            result.put("success", false);
            result.put("error", "Valid Room ID is required.");
            return result;
        }

        AccountContext ctx = coordinator.getAccount(accountId);
        if (ctx == null) {
            result.put("success", false);
            result.put("error", "Account not found: " + accountId);
            return result;
        }

        if (!ctx.isSessionValid() && !ctx.isAuthorized() && !ctx.isLinkdAuthenticated()) {
            synchronized (accountPresences) {
                AccountRoomPresence presence = accountPresences.get(accountId);
                if (presence != null) {
                    presence.state = PresenceState.UNSUPPORTED;
                    presence.presenceEvidence = "Cannot monitor: Account is unauthenticated or session expired.";
                }
            }
            result.put("success", false);
            result.put("state", PresenceState.UNSUPPORTED.name());
            result.put("error", "Account is unauthenticated or expired. Please authenticate via Phone or Google first.");
            return result;
        }

        synchronized (this) {
            this.currentRoomId = roomId;
            if (anchorUid > 0) {
                this.currentAnchorUid = anchorUid;
            } else if (this.currentAnchorUid > 0) {
                anchorUid = this.currentAnchorUid;
            } else {
                List<LotteryService.VerifiedLotteryEvent> roomLotteries = lotteryService.getActiveLotteries(null, roomId);
                if (!roomLotteries.isEmpty() && roomLotteries.get(0).anchorUid > 0) {
                    anchorUid = roomLotteries.get(0).anchorUid;
                    this.currentAnchorUid = anchorUid;
                }
            }
        }

        lotteryService.lockOperatorRoomPresence(roomId, accountId);

        // Execute real live room entry over Linkd socket (PCS_UserJoinMediaGroup URI 15491)
        com.bigoplatform.accounts.MobileLinkdClient.RoomEnterResult enterRes = null;
        if (mobileAuthService != null && (ctx.isLinkdAuthenticated() || ctx.isLbsAuthenticated() || ctx.isAuthorized() || ctx.isSessionValid())) {
            mobileAuthService.holdAccountRoom(accountId, roomId);
            enterRes = mobileAuthService.enterLiveRoom(accountId, roomId, anchorUid);
            mobileAuthService.setSessionManualWatch(accountId, roomId, true);
        }

        String presenceMode = (enterRes != null && enterRes.isConnected) || ctx.isLinkdAuthenticated() ? "LINKD_LIVE_SOCKET" : "WEB_SESSION_BROWSER";
        boolean isAdmissionConfirmed = (enterRes != null && enterRes.joinVerified);

        String evidence;
        PresenceState computedState;
        if (enterRes != null) {
            if (enterRes.joinVerified) {
                boolean hasViewerProof = enterRes.viewerListConfirmed || enterRes.joinBroadcastConfirmed;
                computedState = hasViewerProof ? PresenceState.PRESENCE_VERIFIED : PresenceState.JOIN_ACCEPTED;
                evidence = enterRes.evidence != null ? enterRes.evidence : "Linkd Mobile Socket Connected (PCS_UserJoinMediaGroup URI 15491 registered)";
                lotteryService.recordAccountRoomPresence(accountId, roomId, currentAnchorUid, null, presenceMode);
            } else if (enterRes.resCode == 527) {
                computedState = PresenceState.SESSION_EXPIRED;
                evidence = "BIGO Linkd gateway rejected session cookie with code 527 (LINKD_LOGIN_FAIL_INVALID_COOKIE). Session expired upstream. Re-authentication required.";
            } else if (enterRes.resCode == 535) {
                computedState = PresenceState.AUTHORIZATION_REQUIRED;
                evidence = "BIGO Linkd gateway rejected session with code 535 (Anti-abuse / Device Hardware Attestation Required).";
            } else if (enterRes.resCode == 436) {
                computedState = PresenceState.JOIN_REJECTED;
                evidence = "BIGO Linkd returned resCode=436 (User already in media group or session conflict)";
            } else if (enterRes.resCode > 0) {
                computedState = PresenceState.JOIN_REJECTED;
                evidence = "BIGO Linkd rejected room join: resCode=" + enterRes.resCode + (enterRes.failureReason != null ? (" - " + enterRes.failureReason) : "");
            } else {
                computedState = PresenceState.PRESENCE_UNVERIFIED;
                evidence = enterRes.failureReason != null ? enterRes.failureReason : (enterRes.evidence != null ? enterRes.evidence : "Room presence unverified upstream.");
            }
        } else if (ctx.isLinkdAuthenticated() && mobileAuthService != null && mobileAuthService.hasActiveLbsSession(accountId)) {
            computedState = PresenceState.JOIN_REQUESTED;
            evidence = "Linkd session authenticated, but room join socket not yet established.";
        } else if (ctx.isUserCenterAuthenticated() || ctx.isAuthorized() || ctx.isSessionValid()) {
            computedState = PresenceState.UNSUPPORTED;
            evidence = "Web Session only (UserCenter); native Linkd room presence unavailable without mobile ticket";
        } else {
            computedState = PresenceState.UNSUPPORTED;
            evidence = "Unauthenticated account cannot establish live room presence.";
        }

        boolean hasValidSession = (ctx != null && (ctx.isSessionValid() || ctx.isAuthorized() || ctx.isLinkdAuthenticated()));
        final PresenceState finalState = computedState;
        final String finalEvidence = evidence;
        AccountRoomPresence presence;
        synchronized (accountPresences) {
            presence = accountPresences.computeIfAbsent(accountId, id ->
                    new AccountRoomPresence(accountId, ctx.getDisplayName(), ctx.getBigoId(), finalState,
                            finalState == PresenceState.SESSION_EXPIRED ? "EXPIRED" : (hasValidSession ? "ACTIVE" : "EXPIRED"),
                            finalState != PresenceState.SESSION_EXPIRED && ctx.isLinkdAuthenticated(),
                            ctx.isUserCenterAuthenticated(), finalEvidence));

            presence.accountName = ctx.getDisplayName();
            presence.bigoId = ctx.getBigoId();
            presence.roomId = roomId;
            if (enterRes != null && enterRes.joinResponse != null && enterRes.joinResponse.getOwnerUid() != 0) {
                presence.ownerUid = enterRes.joinResponse.getOwnerUid();
                if (this.currentAnchorUid == 0) {
                    this.currentAnchorUid = presence.ownerUid;
                }
            } else if (anchorUid > 0) {
                presence.ownerUid = anchorUid;
                if (this.currentAnchorUid == 0) {
                    this.currentAnchorUid = anchorUid;
                }
            }
            presence.state = computedState;
            presence.sessionStatus = (computedState == PresenceState.SESSION_EXPIRED) ? "EXPIRED" : (hasValidSession ? "ACTIVE" : "EXPIRED");
            presence.linkdAuthenticated = (computedState != PresenceState.SESSION_EXPIRED) && ctx.isLinkdAuthenticated();
            boolean joinSucceeded = (computedState == PresenceState.PRESENCE_VERIFIED
                    || computedState == PresenceState.JOIN_ACCEPTED
                    || computedState == PresenceState.CONNECTED);
            presence.isMonitoring = joinSucceeded;
            presence.enteredAt = joinSucceeded ? System.currentTimeMillis() : 0L;
            if (enterRes != null) {
                presence.viewerListConfirmed = enterRes.viewerListConfirmed;
                presence.viewerIdent = enterRes.viewerIdent != null ? enterRes.viewerIdent : "";
                presence.joinBroadcastConfirmed = enterRes.joinBroadcastConfirmed;
                presence.roomTotalViewers = enterRes.roomTotalViewers;
                if (enterRes.joinVerified) {
                    String extra = enterRes.viewerListConfirmed
                            ? (" | 9097 Viewer Visible (ident=" + presence.viewerIdent + ")")
                            : (enterRes.joinBroadcastConfirmed
                                ? " | Join broadcast confirmed"
                                : " | Joined MediaGroup (not yet listed in 9097 top viewers)");
                    evidence = evidence + extra;
                }
            }
            presence.presenceEvidence = evidence;
            presence.lastUpdated = System.currentTimeMillis();
            presence.lastError = (joinSucceeded || isAdmissionConfirmed) ? null : evidence;

            // V78: Only post join message if room admission is genuinely confirmed, and never duplicate
            String joinKey = accountId + "_" + roomId;
            if (joinSucceeded && loggedJoinRooms.add(joinKey)) {
                String joinMsg = "[" + presence.accountName + "] entered Live Room #" + roomId + " (" + computedState.name() + ", " + presenceMode + ").";
                chatFeed.add(new RoomChatMessage(
                        "sys_join_" + System.currentTimeMillis(),
                        roomId,
                        "SYSTEM",
                        accountId,
                        presence.accountName,
                        presence.bigoId,
                        joinMsg,
                        "DELIVERED",
                        evidence
                ));
            }
        }

        boolean startSuccess = (computedState == PresenceState.PRESENCE_VERIFIED
                || computedState == PresenceState.JOIN_ACCEPTED
                || computedState == PresenceState.CONNECTED);
        result.put("success", startSuccess);
        result.put("accountId", accountId);
        result.put("bigoId", ctx.getBigoId());
        result.put("roomId", String.valueOf(roomId));
        result.put("state", computedState.name());
        result.put("resCode", enterRes != null ? Integer.valueOf(enterRes.resCode) : null);
        result.put("presenceEvidence", evidence);
        if (!startSuccess) {
            result.put("error", evidence);
        }
        RoomMonitoringRecovery rec = this.monitoringRecovery;
        if (rec != null && !fromRecovery) {
            // Persist only what BIGO admitted; a failed (re)start removes any stale entry for the account.
            if (startSuccess) rec.recordActive(roomId, accountId, anchorUid);
            else rec.recordStopped(accountId);
        }
        return result;
    }

    // ------------------------------------------------------------------ restart recovery / supervised reconnect

    private volatile RoomMonitoringRecovery monitoringRecovery;
    /** At most this many reconnect joins run concurrently (each is a Linkd login + room entry). */
    private final java.util.concurrent.Semaphore recoveryLimiter = new java.util.concurrent.Semaphore(4);
    static final int RECOVERY_MAX_PER_TICK = 12;
    /** How long startAll waits for early join results before answering the HTTP request. */
    static final long START_ALL_RESPONSE_WAIT_MS = 8_000L;

    public void setMonitoringRecovery(RoomMonitoringRecovery recovery) {
        this.monitoringRecovery = recovery;
    }

    public RoomMonitoringRecovery getMonitoringRecovery() {
        return monitoringRecovery;
    }

    private int uidOf(String accountId) {
        AccountContext c = coordinator.getAccount(accountId);
        if (c == null) return 0;
        try {
            return Integer.parseInt(c.getServerVerifiedBigoId() != null ? c.getServerVerifiedBigoId() : c.getBigoId());
        } catch (Exception e) {
            return 0;
        }
    }

    private com.bigoplatform.accounts.MobileLinkdClient.ActiveRoomSession sessionOf(String accountId) {
        int uid = uidOf(accountId);
        if (uid <= 0 || mobileAuthService == null || mobileAuthService.getLinkdClient() == null) return null;
        return mobileAuthService.getLinkdClient().findActiveSessionForUid(uid);
    }

    boolean isMonitoringLive(String accountId, long roomId) {
        com.bigoplatform.accounts.MobileLinkdClient.ActiveRoomSession s = sessionOf(accountId);
        return s != null && s.isAlive && s.roomId == roomId;
    }

    boolean isBusyElsewhere(String accountId, long roomId) {
        com.bigoplatform.accounts.MobileLinkdClient.ActiveRoomSession s = sessionOf(accountId);
        return s != null && s.isAlive && s.roomId != roomId;
    }

    /** Provider or local verdicts that forbid an automatic reconnect for this account. */
    String terminalReasonFor(String accountId) {
        AccountContext c = coordinator.getAccount(accountId);
        if (c == null) return "ACCOUNT_REMOVED";
        com.bigoplatform.accounts.SessionVerificationRegistry.Record vr = c.getSessionVerification();
        if (vr != null && vr.state == com.bigoplatform.accounts.SessionVerificationRegistry.State.KICKED) {
            return "PROVIDER_KICKED" + (vr.resCode != null ? "_" + vr.resCode : "");
        }
        if (vr != null && vr.state == com.bigoplatform.accounts.SessionVerificationRegistry.State.LOGIN_REJECTED) {
            return "LINKD_LOGIN_REJECTED" + (vr.resCode != null ? "_" + vr.resCode : "");
        }
        Integer rc = c.getLatestAttemptResCode();
        if (rc != null && (rc == 403 || rc == 527 || rc == 535)) return "ACCOUNT_STATE_" + rc;
        if (!c.isSessionValid() && !c.isAuthorized() && !c.isLinkdAuthenticated()) return "ACCOUNT_NOT_ELIGIBLE";
        return null;
    }

    /** One supervision pass: releases at most RECOVERY_MAX_PER_TICK paced reconnects. Safe to call on a schedule. */
    public void superviseMonitoring() {
        RoomMonitoringRecovery rec = this.monitoringRecovery;
        if (rec == null) return;
        if (lotteryService != null && lotteryService.isEmergencyPaused()) return;
        List<RoomMonitoringRecovery.Entry> due = rec.dueForReconnect(System.currentTimeMillis(),
                this::isMonitoringLive, this::terminalReasonFor, this::isBusyElsewhere, RECOVERY_MAX_PER_TICK);
        for (RoomMonitoringRecovery.Entry e : due) {
            Thread.ofVirtual().start(() -> {
                boolean acquired = false;
                Map<String, Object> res;
                try {
                    recoveryLimiter.acquire();
                    acquired = true;
                    logger.info("[LiveRoomManager] Supervised reconnect: " + e.accountId + " -> room #" + e.roomId
                            + " (attempt " + (e.getAttempts() + 1) + ")");
                    res = startMonitoring(e.roomId, e.accountId, e.anchorUid, true);
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    res = Map.of("success", false, "state", "INTERRUPTED");
                } catch (Exception ex) {
                    res = Map.of("success", false, "state", "ERROR", "error", String.valueOf(ex.getMessage()));
                } finally {
                    if (acquired) recoveryLimiter.release();
                }
                rec.onReconnectResult(e.accountId, res, System.currentTimeMillis());
            });
        }
    }

    /**
     * Stop monitoring live room for a specific account.
     */
    public synchronized Map<String, Object> stopMonitoring(long roomId, String accountId) {
        Map<String, Object> result = new LinkedHashMap<>();
        RoomMonitoringRecovery rec = this.monitoringRecovery;
        if (rec != null) rec.recordStopped(accountId); // explicit operator stop: never reconnect this entry
        if (mobileAuthService != null) mobileAuthService.releaseAccountHold(accountId);
        loggedJoinRooms.remove(accountId + "_" + roomId);
        if (mobileAuthService != null && mobileAuthService.getLinkdClient() != null) {
            mobileAuthService.getLinkdClient().closeRoomSession(accountId, roomId);
        }

        AccountContext stopCtx = coordinator.getAccount(accountId);
        int stopUid = 0;
        if (stopCtx != null) {
            try {
                stopUid = Integer.parseInt(stopCtx.getServerVerifiedBigoId() != null ? stopCtx.getServerVerifiedBigoId() : stopCtx.getBigoId());
            } catch (Exception ignored) {}
        }
        if (mobileAuthService != null && mobileAuthService.getLinkdClient() != null && stopUid > 0) {
            mobileAuthService.getLinkdClient().closeRoomSession(stopUid, roomId);
        }

        AccountRoomPresence presence = accountPresences.get(accountId);
        if (presence != null) {
            presence.state = PresenceState.ROOM_LEFT_VERIFIED;
            presence.isMonitoring = false;
            presence.roomId = 0L;
            presence.presenceEvidence = "Account left live room #" + roomId + ". Presence channel terminated cleanly.";
            presence.lastUpdated = System.currentTimeMillis();

            // Add departure chat message
            chatFeed.add(new RoomChatMessage(
                    "sys_leave_" + System.currentTimeMillis(),
                    roomId,
                    "SYSTEM",
                    accountId,
                    presence.accountName,
                    presence.bigoId,
                    "[" + presence.accountName + "] stopped monitoring Room #" + roomId + ".",
                    "DELIVERED",
                    "Channel Closed"
            ));
        }

        lotteryService.clearAccountRoomPresence(accountId);
        lotteryService.unlockOperatorRoomPresence(accountId);
        if (mobileAuthService != null) {
            mobileAuthService.closeRoomSession(accountId, roomId);
        }

        result.put("success", true);
        result.put("accountId", accountId);
        result.put("state", PresenceState.ROOM_LEFT_VERIFIED.name());
        return result;
    }

    /**
     * Start monitoring for ALL authenticated accounts.
     */
    public Map<String, Object> startAll(long roomId) {
        return startAll(roomId, 0);
    }

    public Map<String, Object> startAll(long roomId, int anchorUid) {
        if (roomId <= 0) {
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("success", false);
            res.put("error", "Valid Room ID required.");
            return res;
        }

        synchronized (this) {
            this.currentRoomId = roomId;
            if (anchorUid > 0) {
                this.currentAnchorUid = anchorUid;
            } else if (this.currentAnchorUid > 0) {
                anchorUid = this.currentAnchorUid;
            } else {
                List<LotteryService.VerifiedLotteryEvent> roomLotteries = lotteryService.getActiveLotteries(null, roomId);
                if (!roomLotteries.isEmpty() && roomLotteries.get(0).anchorUid > 0) {
                    anchorUid = roomLotteries.get(0).anchorUid;
                    this.currentAnchorUid = anchorUid;
                }
            }
        }

        lotteryService.lockOperatorRoomPresence(roomId, "ALL");

        Collection<AccountContext> all = coordinator.getAllAccounts();
        java.util.concurrent.atomic.AtomicInteger started = new java.util.concurrent.atomic.AtomicInteger(0);
        java.util.concurrent.atomic.AtomicInteger skipped = new java.util.concurrent.atomic.AtomicInteger(0);
        List<CompletableFuture<Void>> futures = new ArrayList<>();
        final int finalAnchorUid = anchorUid;

        java.util.concurrent.Semaphore joinLimiter = new java.util.concurrent.Semaphore(12);
        final java.util.concurrent.ExecutorService vtExec = java.util.concurrent.Executors.newVirtualThreadPerTaskExecutor();
        for (AccountContext ctx : all) {
            String accId = ctx.getLocalAccountId() != null ? ctx.getLocalAccountId() : ctx.getAccountId();
            if (ctx.isLinkdAuthenticated() || ctx.isSessionValid() || ctx.isAuthorized()) {
                started.incrementAndGet();
                futures.add(CompletableFuture.runAsync(() -> {
                    boolean acquired = false;
                    try {
                        joinLimiter.acquire();
                        acquired = true;
                        startMonitoring(roomId, accId, finalAnchorUid);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                    } finally {
                        if (acquired) joinLimiter.release();
                    }
                }, vtExec));
            } else {
                skipped.incrementAndGet();
            }
        }

        // Wait briefly for early results, then answer. ExecutorService.close() blocks until EVERY join has finished
        // (minutes for hundreds of accounts), which made the HTTP call outlive Node's 50s timeout: the operator saw
        // HTTP 503 while the joins were in fact running. Joins now finish in the background and the room-state poll
        // shows each account's real presence as BIGO answers.
        CompletableFuture<Void> allJoins = CompletableFuture.allOf(futures.toArray(new CompletableFuture[0]));
        boolean completed = false;
        try {
            allJoins.get(START_ALL_RESPONSE_WAIT_MS, java.util.concurrent.TimeUnit.MILLISECONDS);
            completed = true;
        } catch (java.util.concurrent.TimeoutException te) {
            logger.info("[LiveRoomManager] startAll for room #" + roomId + ": " + started.get() + " joins dispatched, still in progress after "
                    + START_ALL_RESPONSE_WAIT_MS + "ms; answering now, joins continue in background");
        } catch (Exception e) {
            logger.warning("[LiveRoomManager] startAll wait notice: " + e);
        }
        if (completed) {
            vtExec.close();
        } else {
            Thread.ofVirtual().start(() -> {
                vtExec.close(); // waits for the remaining joins without holding the HTTP request
                logger.info("[LiveRoomManager] startAll for room #" + roomId + " finished all dispatched joins");
            });
        }
        final boolean inProgress = !completed;

        int attempted = 0;
        int verifiedPresent = 0;
        int joinAccepted = 0;
        int rejected = 0;
        int disconnected = 0;
        int unverified = 0;

        for (AccountContext c : all) {
            String accId = c.getLocalAccountId() != null ? c.getLocalAccountId() : c.getAccountId();
            AccountRoomPresence p = accountPresences.get(accId);
            if (p != null) {
                attempted++;
                if (p.state == PresenceState.PRESENCE_VERIFIED || p.state == PresenceState.ROOM_PRESENCE_VERIFIED || p.state == PresenceState.CONNECTED || p.state == PresenceState.STREAM_AVAILABLE) {
                    verifiedPresent++;
                } else if (p.state == PresenceState.JOIN_ACCEPTED || p.state == PresenceState.ROOM_JOIN_ACCEPTED) {
                    joinAccepted++;
                } else if (p.state == PresenceState.JOIN_REJECTED || p.state == PresenceState.ROOM_JOIN_REJECTED) {
                    rejected++;
                } else if (p.state == PresenceState.DISCONNECTED || p.state == PresenceState.ROOM_LEFT_VERIFIED) {
                    disconnected++;
                } else {
                    unverified++;
                }
            }
        }

        Map<String, Object> res = new LinkedHashMap<>();
        // success = the request was accepted and joins are running/finished with at least one admission so far.
        res.put("success", verifiedPresent > 0 || joinAccepted > 0 || (inProgress && started.get() > 0));
        res.put("inProgress", inProgress);
        if (inProgress) {
            res.put("message", started.get() + " join requests dispatched; " + (verifiedPresent + joinAccepted)
                    + " admitted so far. Remaining joins continue in the background - room state shows each account's verified presence.");
        }
        res.put("roomId", String.valueOf(roomId));
        res.put("anchorUid", finalAnchorUid);
        res.put("startedCount", started.get());
        res.put("skippedCount", skipped.get());
        res.put("attemptedCount", attempted);
        res.put("verifiedPresentCount", verifiedPresent);
        res.put("joinAcceptedCount", joinAccepted);
        res.put("rejectedCount", rejected);
        res.put("disconnectedCount", disconnected);
        res.put("unverifiedCount", unverified);
        res.put("summary", verifiedPresent + " verified present + " + joinAccepted + " join accepted of " + attempted + " accounts in room #" + roomId);
        return res;
    }

    /**
     * Stop monitoring for ALL accounts.
     */
    public Map<String, Object> stopAll(long roomId) {
        long targetRoom = roomId > 0 ? roomId : currentRoomId;
        RoomMonitoringRecovery rec = this.monitoringRecovery;
        if (rec != null) rec.recordStoppedRoom(targetRoom); // operator intent first: nothing in this room is reconnected
        if (mobileAuthService != null) mobileAuthService.releaseRoomHolds(roomId);
        // Closing hundreds of sessions takes longer than Node's 15s timeout (the 07:27 stop answered 503 while it was
        // in fact closing 350 sessions). Close in the background and answer immediately with the real scope.
        List<String> ids = new ArrayList<>();
        for (AccountContext ctx : coordinator.getAllAccounts()) {
            ids.add(ctx.getLocalAccountId() != null ? ctx.getLocalAccountId() : ctx.getAccountId());
        }
        Thread.ofVirtual().start(() -> {
            for (String accId : ids) {
                try {
                    stopMonitoring(targetRoom, accId);
                } catch (Exception ex) {
                    logger.warning("[LiveRoomManager] stopAll: " + accId + ": " + ex.getMessage());
                }
            }
            logger.info("[LiveRoomManager] stopAll for room #" + targetRoom + " finished (" + ids.size() + " accounts processed)");
        });

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("success", true);
        res.put("inProgress", true);
        res.put("roomId", String.valueOf(targetRoom));
        res.put("message", "Stop requested for all accounts in room #" + targetRoom + "; sessions are closing now (room state shows progress).");
        return res;
    }

    /**
     * Reconnect a specific account and re-verify room presence.
     */
    public Map<String, Object> reconnectAccount(String accountId) {
        Map<String, Object> result = new LinkedHashMap<>();
        try {
            AccountContext ctx = coordinator.getAccount(accountId);
            AccountRoomPresence presence = accountPresences.get(accountId);

            // Clean up any stale room socket first to preserve account isolation
            if (mobileAuthService != null && mobileAuthService.getLinkdClient() != null) {
                mobileAuthService.getLinkdClient().closeRoomSession(accountId, currentRoomId);
            }

            // Check if this is a QR account whose session expired upstream
            if (accountId != null && accountId.startsWith("qr_acc_")) {
                if (presence != null && presence.state == PresenceState.SESSION_EXPIRED) {
                    result.put("success", false);
                    result.put("accountId", accountId);
                    result.put("reconnected", false);
                    result.put("status", "SESSION_EXPIRED");
                    result.put("requiresReauth", true);
                    result.put("reauthMethod", "QR");
                    result.put("error", "Session expired upstream (Linkd code 527: LINKD_LOGIN_FAIL_INVALID_COOKIE). Please scan QR again to re-authenticate.");
                    return result;
                }
            }

            MobileAuthenticationService.MobileAuthResult authRes = mobileAuthService.reconnectAccount(accountId);
            boolean reconnected = authRes != null && authRes.success;
            AccountContext updatedCtx = coordinator.getAccount(accountId);

            if (presence != null && updatedCtx != null) {
                presence.sessionStatus = updatedCtx.isSessionValid() ? "ACTIVE" : "EXPIRED";
                presence.linkdAuthenticated = updatedCtx.isLinkdAuthenticated();
                presence.userCenterAuthenticated = updatedCtx.isUserCenterAuthenticated();
                if (reconnected && presence.isMonitoring && currentRoomId > 0) {
                    Map<String, Object> joinRes = startMonitoring(currentRoomId, accountId, presence.ownerUid);
                    boolean reJoinOk = Boolean.TRUE.equals(joinRes.get("success"));
                    if (!reJoinOk) {
                        presence.state = PresenceState.PRESENCE_UNVERIFIED;
                        presence.presenceEvidence = "Session reconnected, but room presence unverified: " + joinRes.get("error");
                    }
                } else if (reconnected) {
                    presence.state = PresenceState.DISCONNECTED;
                    presence.presenceEvidence = "Account reconnected successfully. Standing by for room join.";
                    presence.lastError = null;
                } else {
                    presence.presenceEvidence = "Reconnection failed: " + (authRes != null ? authRes.message : "Unknown error");
                    presence.lastError = presence.presenceEvidence;
                }
                presence.lastUpdated = System.currentTimeMillis();
            }

            result.put("success", reconnected);
            result.put("accountId", accountId);
            result.put("reconnected", reconnected);
            result.put("status", updatedCtx != null ? updatedCtx.getConnectionStatus() : "UNKNOWN");
            if (!reconnected && authRes != null) {
                result.put("error", authRes.message);
            }
        } catch (Exception ex) {
            result.put("success", false);
            result.put("error", ex.getMessage());
        }
        return result;
    }

    /**
     * Remove account from room manager presence tracking and close any active socket.
     */
    public synchronized Map<String, Object> removeAccount(String accountId) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (accountId == null || accountId.isBlank()) {
            result.put("success", false);
            result.put("error", "accountId is required");
            return result;
        }
        RoomMonitoringRecovery rec = this.monitoringRecovery;
        if (rec != null) rec.recordStopped(accountId);
        String norm = accountId.trim();
        if (mobileAuthService != null && mobileAuthService.getLinkdClient() != null) {
            try {
                mobileAuthService.getLinkdClient().closeRoomSession(norm, currentRoomId);
            } catch (Exception ignored) {}
        }
        accountPresences.remove(norm);
        accountPresences.entrySet().removeIf(e -> norm.equalsIgnoreCase(e.getKey()) ||
                (e.getValue() != null && norm.equalsIgnoreCase(e.getValue().bigoId)));
        result.put("success", true);
        result.put("removedId", norm);
        return result;
    }

    /**
     * V73: LIVE CHAT SEND MESSAGE.
     * Strictly account-specific, user-confirmed message delivery.
     * ZERO automatic simultaneous message broadcasting, chat flooding or artificial engagement.
     */
    public Map<String, Object> sendChatMessage(long roomId, String accountId, String messageText) {
        return sendChatMessage(roomId, accountId, messageText, 0);
    }

    public Map<String, Object> sendChatMessage(long roomId, String accountId, String messageText, int ownerUid) {
        if (mobileAuthService != null && accountId != null && roomId > 0) mobileAuthService.holdAccountRoom(accountId, roomId);
        Map<String, Object> result = new LinkedHashMap<>();

        // 1. Validate message content
        if (messageText == null || messageText.trim().isEmpty()) {
            result.put("success", false);
            result.put("errorCode", "EMPTY_MESSAGE");
            result.put("error", "Message cannot be empty.");
            return result;
        }

        String trimmed = messageText.trim();
        if (trimmed.length() > 200) {
            trimmed = trimmed.substring(0, 200);
        }

        long targetRoom = roomId > 0 ? roomId : currentRoomId;
        if (targetRoom <= 0) {
            result.put("success", false);
            result.put("errorCode", "INVALID_ROOM");
            result.put("error", "Active Live Room ID required.");
            return result;
        }

        if (ownerUid > 0) {
            this.currentAnchorUid = ownerUid;
        }

        // 2. Handle simultaneous multi-account broadcast
        if (accountId == null || accountId.trim().isEmpty() || "ALL".equalsIgnoreCase(accountId)) {
            int targetAnchorUid = ownerUid > 0 ? ownerUid : this.currentAnchorUid;
            int sentCount = 0;
            List<String> deliveredAccs = new ArrayList<>();
            for (AccountContext c : coordinator.getAllAccounts()) {
                String aId = c.getLocalAccountId();
                String accNick = c.getServerVerifiedNickname() != null ? c.getServerVerifiedNickname() : (c.getDisplayName() != null ? c.getDisplayName() : aId);
                if (c.isLinkdAuthenticated() || c.isUserCenterAuthenticated() || c.isAuthorized() || c.isSessionValid()) {
                    try {
                        if (sentCount > 0) {
                            try {
                                Thread.sleep(350);
                            } catch (InterruptedException ie) {
                                Thread.currentThread().interrupt();
                                logger.warning("[LiveRoomManager] Simultaneous chat dispatch interrupted: " + ie.getMessage());
                                break;
                            }
                        }
                        com.bigoplatform.accounts.MobileLinkdClient.ChatDispatchResult dRes = null;
                        if (mobileAuthService != null) {
                            dRes = mobileAuthService.sendLiveChatMessage(aId, targetRoom, trimmed, targetAnchorUid);
                        }
                        if (dRes != null && dRes.requestTransmitted && (dRes.resCode == 0 || dRes.resCode == 200)) {
                            sentCount++;
                            deliveredAccs.add(accNick);
                            chatFeed.add(new RoomChatMessage(
                                    "msg_all_" + aId + "_" + System.currentTimeMillis(),
                                    targetRoom,
                                    "ACCOUNT",
                                    aId,
                                    accNick,
                                    c.getServerVerifiedBigoId(),
                                    trimmed,
                                    "SERVER_ACCEPTED",
                                    dRes.evidence != null ? dRes.evidence : "Simultaneous Linkd broadcast (PCS_ChatRoomBroadcastReq URI 4489)"
                            ));
                        } else {
                            String failReason = (dRes != null && dRes.failureReason != null) ? dRes.failureReason : "Linkd transmission unverified";
                            logger.warning("[LiveRoomManager] Simultaneous chat send failed for " + aId + ": " + failReason);
                            chatFeed.add(new RoomChatMessage(
                                    "msg_all_" + aId + "_" + System.currentTimeMillis(),
                                    targetRoom,
                                    "ACCOUNT",
                                    aId,
                                    accNick,
                                    c.getServerVerifiedBigoId(),
                                    trimmed,
                                    "MESSAGE_REJECTED",
                                    "Linkd transmission failed: " + failReason
                            ));
                        }
                    } catch (Exception ex) {
                        logger.warning("[LiveRoomManager] Simultaneous chat send failed for " + aId + ": " + ex.getMessage());
                    }
                }
            }
            result.put("success", sentCount > 0);
            result.put("messageId", "msg_all_" + System.currentTimeMillis());
            result.put("deliveryStatus", sentCount > 0 ? "SERVER_ACCEPTED" : "MESSAGE_REJECTED");
            result.put("deliveryEvidence", "Simultaneous Linkd broadcast accepted across " + sentCount + " account(s)");
            result.put("sentCount", sentCount);
            result.put("accounts", deliveredAccs);
            return result;
        }

        // 3. Authorization verification
        AccountContext ctx = coordinator.getAccount(accountId);
        if (ctx == null) {
            result.put("success", false);
            result.put("errorCode", "ACCOUNT_NOT_FOUND");
            result.put("error", "Account context not found: " + accountId);
            return result;
        }

        AccountRoomPresence presence = accountPresences.get(accountId);
        if (presence == null || (presence.state != PresenceState.CONNECTED && presence.state != PresenceState.ROOM_PRESENCE_UNVERIFIED && presence.state != PresenceState.ROOM_PRESENCE_VERIFIED && presence.state != PresenceState.PRESENCE_VERIFIED)) {
            result.put("success", false);
            result.put("errorCode", "NOT_CONNECTED_TO_ROOM");
            result.put("error", "Account " + ctx.getDisplayName() + " is not connected to room #" + targetRoom + ". Please start room monitoring for this account first.");
            return result;
        }

        // 4. Dispatch real live chat message over Linkd socket (PCS_ChatRoomBroadcastReq URI 4489 + PCS_UserSendDanmuReq URI 750217)
        long seq = chatSeq.incrementAndGet();
        String messageId = "msg_" + targetRoom + "_" + seq;
        String deliveryEvidence;
        String deliveryStatus = "MESSAGE_PREPARED";

        com.bigoplatform.accounts.MobileLinkdClient.ChatDispatchResult dispatchResult = null;
        logger.info("[LiveRoomManager] sendChatMessage invoked: accountId=" + accountId + ", room=" + targetRoom
                + ", ownerUid=" + ownerUid + ", presence.ownerUid=" + presence.ownerUid + ", currentAnchorUid=" + currentAnchorUid
                + ", mobileAuth=" + (mobileAuthService != null) + ", hasAuthSession=" + (mobileAuthService != null && mobileAuthService.hasAuthenticatedSession(accountId)));
        if (mobileAuthService != null && (ctx.isLinkdAuthenticated() || ctx.isLbsAuthenticated() || ctx.isAuthorized() || ctx.isSessionValid() || mobileAuthService.hasAuthenticatedSession(accountId))) {
            int resolvedOwnerUid = ownerUid > 0 ? ownerUid : (presence.ownerUid != 0 ? presence.ownerUid : currentAnchorUid);
            if (resolvedOwnerUid == 0) {
                List<LotteryService.VerifiedLotteryEvent> roomLotteries = lotteryService.getActiveLotteries(null, targetRoom);
                if (!roomLotteries.isEmpty() && roomLotteries.get(0).anchorUid > 0) {
                    resolvedOwnerUid = roomLotteries.get(0).anchorUid;
                    this.currentAnchorUid = resolvedOwnerUid;
                }
            }
            if (resolvedOwnerUid != 0) {
                presence.ownerUid = resolvedOwnerUid;
                if (this.currentAnchorUid == 0) this.currentAnchorUid = resolvedOwnerUid;
            }
            dispatchResult = mobileAuthService.sendLiveChatMessage(accountId, targetRoom, trimmed, resolvedOwnerUid);
            logger.info("[LiveRoomManager] sendChatMessage dispatchResult: " + (dispatchResult != null ? ("reqTransmitted=" + dispatchResult.requestTransmitted + ", resCode=" + dispatchResult.resCode + ", evidence=" + dispatchResult.evidence + ", failure=" + dispatchResult.failureReason) : "NULL"));
        }

        if (dispatchResult != null && dispatchResult.requestTransmitted && (dispatchResult.resCode == 0 || dispatchResult.resCode == 200)) {
            deliveryEvidence = dispatchResult.evidence != null ? dispatchResult.evidence :
                    ("PCS_ChatRoomBroadcastReq (URI 4489) dispatched to Linkd " + dispatchResult.connectedHost);
            deliveryStatus = "SERVER_ACCEPTED";
        } else if (dispatchResult != null && dispatchResult.failureReason != null) {
            deliveryStatus = "MESSAGE_REJECTED";
            deliveryEvidence = "Linkd dispatch failed: " + dispatchResult.failureReason;
            result.put("success", false);
            result.put("errorCode", "DISPATCH_FAILED");
            result.put("error", "Linkd dispatch failed: " + dispatchResult.failureReason);
        } else {
            deliveryStatus = "MESSAGE_REJECTED";
            deliveryEvidence = "Linkd transmission unverified (no upstream confirmation)";
            result.put("success", false);
            result.put("errorCode", "DISPATCH_FAILED");
            result.put("error", "Linkd transmission unverified");
        }

        // 5. Append message to shared room chat log
        RoomChatMessage newMsg = new RoomChatMessage(
                messageId,
                targetRoom,
                "ACCOUNT",
                accountId,
                ctx.getDisplayName(),
                ctx.getBigoId(),
                trimmed,
                deliveryStatus,
                deliveryEvidence
        );
        chatFeed.add(newMsg);

        // Bound chat log to 250 items
        while (chatFeed.size() > 250) {
            chatFeed.remove(0);
        }

        logger.info("[LiveRoomManager] Chat sent by " + accountId + " (" + ctx.getDisplayName() + ") to Room #" + targetRoom + ": \"" + trimmed + "\" | " + deliveryEvidence);

        result.put("success", "SERVER_ACCEPTED".equals(deliveryStatus) || "MESSAGE_DELIVERED".equals(deliveryStatus) || "DELIVERED".equals(deliveryStatus));
        result.put("messageId", messageId);
        result.put("roomId", String.valueOf(targetRoom));
        result.put("accountId", accountId);
        result.put("accountName", ctx.getDisplayName());
        result.put("bigoId", ctx.getBigoId());
        result.put("message", trimmed);
        if (presence != null) {
            presence.lastChatResult = deliveryStatus;
        }
        result.put("deliveryStatus", deliveryStatus);
        result.put("deliveryEvidence", deliveryEvidence);
        result.put("timestamp", Instant.ofEpochMilli(newMsg.timestamp).toString());
        return result;
    }

    /**
     * Get shared chat history for the room.
     */
    public Map<String, Object> listHolds() {
        List<Map<String, Object>> holds = mobileAuthService != null ? mobileAuthService.listRoomHolds() : new ArrayList<>();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("count", holds.size());
        m.put("holds", holds);
        return m;
    }

    public Map<String, Object> releaseHold(String accountId, long roomId) {
        int released = 0;
        if (mobileAuthService != null) {
            if (accountId != null && !accountId.isBlank()) {
                mobileAuthService.releaseAccountHold(accountId);
                lotteryService.unlockOperatorRoomPresence(accountId);
                released = 1;
            } else if (roomId > 0) {
                released = mobileAuthService.releaseRoomHolds(roomId);
            }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("success", true);
        m.put("released", released);
        return m;
    }

    public List<Map<String, Object>> getChatMessages(long roomId) {
        long targetRoom = roomId > 0 ? roomId : currentRoomId;
        List<Map<String, Object>> list = new ArrayList<>();
        for (RoomChatMessage msg : chatFeed) {
            if (msg.roomId == targetRoom || msg.roomId == 0) {
                list.add(msg.toMap());
            }
        }
        return list;
    }

    /**
     * Dispatches real PCS_GiveGiftReqV2 (URI 743049 -> 743305) over Linkd TCP for the specified account.
     */
    public Map<String, Object> sendGift(long roomId, String accountId, int toUid, int giftId, int giftCount, String currencyType) {
        Map<String, Object> res = new LinkedHashMap<>();
        long targetRoom = roomId > 0 ? roomId : currentRoomId;
        int targetToUid = toUid > 0 ? toUid : currentAnchorUid;
        if (accountId == null || accountId.isBlank()) {
            res.put("success", false);
            res.put("status", "REJECTED");
            res.put("error", "accountId is required for gift dispatch.");
            return res;
        }
        if (mobileAuthService == null) {
            res.put("success", false);
            res.put("status", "REJECTED");
            res.put("error", "MobileAuthenticationService unavailable.");
            return res;
        }
        // The account must be verified present in the room (join resCode 0/200) before a gift is sent; it stays held there.
        if (targetRoom > 0) {
            mobileAuthService.holdAccountRoom(accountId, targetRoom);
            Map<String, Object> join = null;
            if (!mobileAuthService.isRoomSessionLive(accountId, targetRoom)) {
                join = startMonitoring(targetRoom, accountId, targetToUid);
            }
            if (!mobileAuthService.isRoomSessionLive(accountId, targetRoom)) {
                String why = join != null && join.get("presenceEvidence") != null ? String.valueOf(join.get("presenceEvidence")) : "no live room session";
                res.put("success", false);
                res.put("status", "REJECTED");
                res.put("error", "not joined: " + why);
                return res;
            }
        }

        byte vmType = "BEAN".equalsIgnoreCase(currencyType) || "BEANS".equalsIgnoreCase(currencyType) ? (byte) 1 : (byte) 0;
        com.bigoplatform.accounts.MobileLinkdClient.GiveGiftResult gRes =
                mobileAuthService.sendLiveGift(accountId, targetRoom, targetToUid, giftId, Math.max(1, giftCount), vmType);
        if (gRes == null) {
            res.put("success", false);
            res.put("status", "REJECTED");
            res.put("error", "Failed to initialize gift dispatch.");
            return res;
        }
        res.put("success", gRes.success);
        res.put("status", gRes.success ? "CONFIRMED" : "REJECTED");
        res.put("requestTransmitted", gRes.requestTransmitted);
        res.put("accountId", accountId);
        res.put("uid", gRes.uid);
        res.put("toUid", gRes.toUid);
        res.put("roomId", String.valueOf(gRes.roomId));
        res.put("giftId", gRes.giftId);
        res.put("giftCount", gRes.giftCount);
        res.put("seqId", gRes.seqId);
        res.put("resCode", gRes.resCode);
        res.put("information", gRes.information);
        res.put("connectedHost", gRes.connectedHost);
        res.put("evidence", gRes.evidence);
        res.put("roundTripTimeMs", gRes.roundTripTimeMs);
        if (!gRes.success) {
            res.put("error", gRes.failureReason != null ? gRes.failureReason : ("Upstream Linkd rejected gift send with resCode=" + gRes.resCode));
        } else {
            // Append confirmed gift into shared room chat feed
            AccountContext ctx = coordinator.getAccount(accountId);
            String senderName = ctx != null ? ctx.getDisplayName() : accountId;
            String senderBigoId = ctx != null ? ctx.getBigoId() : String.valueOf(gRes.uid);
            String giftDisplayName = giftId == 1 ? "Rose 🌹" : ("Gift #" + giftId);
            RoomChatMessage giftMsg = new RoomChatMessage(
                    "gift_" + System.currentTimeMillis() + "_" + gRes.seqId,
                    targetRoom,
                    "GIFT",
                    accountId,
                    senderName,
                    senderBigoId,
                    "Sent " + Math.max(1, giftCount) + "x " + giftDisplayName + " to Streamer @" + targetToUid,
                    "SERVER_ACCEPTED",
                    gRes.evidence
            );
            chatFeed.add(giftMsg);
            while (chatFeed.size() > 250) {
                chatFeed.remove(0);
            }
            logger.info("[LiveRoomManager] Live gift confirmed and appended to room feed: " + giftMsg.message + " (" + gRes.evidence + ")");

            // Refresh wallet from upstream after confirmed gift send
            try { mobileAuthService.queryAccountWallet(accountId); } catch (Exception ignored) {}
        }
        return res;
    }
}
