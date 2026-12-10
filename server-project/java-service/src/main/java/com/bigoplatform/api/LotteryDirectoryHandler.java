package com.bigoplatform.api;

import com.bigoplatform.lottery.DirectoryLifecycleState;
import com.bigoplatform.lottery.DirectoryProvenance;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpExchange;

import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import com.bigoplatform.util.JsonUtil;
import java.util.*;

/**
 * Handles Fan Lottery directory requests strictly adhering to original Android Java architecture:
 * LotteryToolsListViewModel -> zw8.k(anchorUid) -> PCS_RoomLotteryGetActListReq (URI 479727)
 * Response model: PCS_RoomLotteryGetActListRes (URI 479983)
 * Full cryptographic and response provenance is exposed across the granular lifecycle states.
 */
public class LotteryDirectoryHandler extends BaseHttpHandler {
    private final LotteryService lotteryService;
    private final com.bigoplatform.security.UnidbgBridgeClient unidbgClient;
    private final com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService;
    private final com.bigoplatform.accounts.AccountCoordinator coordinator;

    public static class AutoParticipateJob {
        public final String jobId;
        public final long startTime;
        public volatile String status; // QUEUED, RUNNING, COMPLETED, FAILED
        public volatile int totalEligible = 0;
        public volatile int confirmedCount = 0;
        public volatile String error = null;
        public volatile long finishTime = 0;

        public AutoParticipateJob(String jobId) {
            this.jobId = jobId;
            this.startTime = System.currentTimeMillis();
            this.status = "QUEUED";
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("jobId", jobId);
            map.put("status", status);
            map.put("startTime", startTime);
            map.put("finishTime", finishTime);
            map.put("totalEligible", totalEligible);
            map.put("confirmedCount", confirmedCount);
            if (error != null) map.put("error", error);
            return map;
        }
    }

    private static final Map<String, AutoParticipateJob> jobs = new java.util.concurrent.ConcurrentHashMap<>();
    private static volatile byte[] cachedMonitorBytes = null;
    private static volatile long cachedMonitorTimestamp = 0L;

    public LotteryDirectoryHandler(AuthInterceptor authInterceptor, LotteryService lotteryService) {
        this(authInterceptor, lotteryService, null, null, null);
    }

    public LotteryDirectoryHandler(AuthInterceptor authInterceptor, LotteryService lotteryService, com.bigoplatform.security.UnidbgBridgeClient unidbgClient) {
        this(authInterceptor, lotteryService, unidbgClient, null, null);
    }

    public LotteryDirectoryHandler(
            AuthInterceptor authInterceptor,
            LotteryService lotteryService,
            com.bigoplatform.security.UnidbgBridgeClient unidbgClient,
            com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService,
            com.bigoplatform.accounts.AccountCoordinator coordinator) {
        super(authInterceptor);
        this.lotteryService = lotteryService;
        this.unidbgClient = unidbgClient;
        this.mobileAuthService = mobileAuthService;
        this.coordinator = coordinator;
        com.bigoplatform.safety.ProviderSafetyStateStore s = mobileAuthService != null ? mobileAuthService.getProviderSafetyStateStore() : null;
        this.providerSafetyStore = s != null ? s : com.bigoplatform.safety.ProviderSafetyStateStore.shared();
    }

    private volatile com.bigoplatform.safety.ProviderSafetyStateStore providerSafetyStore;

    /** Wires the persistent provider-safety store (Application does this explicitly; tests pass a temp-dir store). */
    public void setProviderSafetyStateStore(com.bigoplatform.safety.ProviderSafetyStateStore store) {
        if (store != null) this.providerSafetyStore = store;
    }

    /**
     * {@code paused} from the request body. Only an explicit boolean false (or the string "false") clears the pause;
     * a missing or unrecognised value pauses (fail safe). Previously a string "true" was read as false.
     */
    static boolean parsePausedFlag(Map<String, Object> req) {
        if (req == null || !req.containsKey("paused")) return true;
        Object v = req.get("paused");
        if (v instanceof Boolean b) return b;
        if (v != null && "false".equalsIgnoreCase(String.valueOf(v).trim())) return false;
        return true;
    }

    private static long parseRoomIdSafe(Object obj) {
        if (obj == null) return 0L;
        if (obj instanceof Number) return ((Number) obj).longValue();
        String s = String.valueOf(obj).trim();
        if (s.isEmpty()) return 0L;
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return 0L;
        }
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();

        if (path != null && path.endsWith("/refresh")) {
            Map<String, Object> refreshResult;
            String explicitAccountId = null;
            String query = exchange.getRequestURI().getQuery();
            if (query != null && !query.isBlank()) {
                for (String part : query.split("&")) {
                    int eq = part.indexOf('=');
                    if (eq > 0 && "accountId".equals(part.substring(0, eq))) {
                        explicitAccountId = java.net.URLDecoder.decode(part.substring(eq + 1), StandardCharsets.UTF_8);
                    }
                }
            }
            if ((explicitAccountId == null || explicitAccountId.isBlank()) && "POST".equalsIgnoreCase(method)) {
                String body = readRequestBody(exchange);
                if (body != null && !body.isBlank()) {
                    Map<String, Object> req = com.bigoplatform.util.JsonUtil.parseObject(body);
                    if (req != null && req.get("accountId") != null) {
                        explicitAccountId = String.valueOf(req.get("accountId")).trim();
                    }
                }
            }
            if (mobileAuthService != null) {
                refreshResult = mobileAuthService.refreshLiveDirectoryFromLinkd(true, explicitAccountId);
                // V124: Read-only directory discovery is strictly decoupled from automated participation.
                // Mass participation is NOT automatically triggered on refresh.
            } else {
                refreshResult = lotteryService.getAutoRefreshStatus();
            }
            List<Map<String, Object>> actList = new ArrayList<>();
            for (LotteryService.VerifiedLotteryEvent evt : lotteryService.getActiveLotteries()) {
                actList.add(evt.toMap());
            }
            List<Map<String, Object>> drawResults = new ArrayList<>();
            for (LotteryService.VerifiedLotteryEvent evt : lotteryService.getExpiredLotteries()) {
                drawResults.add(evt.toMap());
            }
            Map<String, Object> resp = new LinkedHashMap<>(refreshResult);
            resp.put("actList", actList);
            resp.put("count", actList.size());
            resp.put("drawResults", drawResults);
            resp.put("drawResultsCount", drawResults.size());
            resp.put("autoRefresh", lotteryService.getAutoRefreshStatus());
            resp.put("notifications", lotteryService.getNotifications(null, null, null, false));
            sendJson(exchange, 200, resp);
            return;
        }

        if (path != null && path.endsWith("/emergency-pause")) {
            Boolean persisted = null;
            if ("POST".equalsIgnoreCase(method)) {
                String body = readRequestBody(exchange);
                Map<String, Object> req = com.bigoplatform.util.JsonUtil.parseObject(body);
                boolean paused = parsePausedFlag(req);
                String reason = req.containsKey("reason") ? String.valueOf(req.get("reason")) : "OPERATOR_OVERRIDE";
                lotteryService.setEmergencyPause(paused, reason);
                // Persist after the in-memory change so the pause (or its explicit operator clear) survives a restart.
                persisted = providerSafetyStore.recordEmergencyPause(lotteryService.isEmergencyPaused(), lotteryService.getEmergencyPauseReason());
                if (!persisted && providerSafetyStore.getStateFile() != null) {
                    logger.warning("[LotteryDirectoryHandler] Emergency pause=" + paused + " applied in memory but NOT persisted; a restart would lose it.");
                }
            }
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("success", true);
            resp.put("emergencyPaused", lotteryService.isEmergencyPaused());
            resp.put("reason", lotteryService.getEmergencyPauseReason());
            if (persisted != null) resp.put("persisted", persisted);
            sendJson(exchange, 200, resp);
            return;
        }

        if (path != null && path.endsWith("/safety-status")) {
            Map<String, Object> safety = new LinkedHashMap<>();
            safety.put("emergencyPaused", lotteryService.isEmergencyPaused());
            safety.put("emergencyPauseReason", lotteryService.getEmergencyPauseReason());
            safety.put("providerSafetyState", providerSafetyStore.snapshot());
            safety.put("autoParticipateEnabled", lotteryService.isAutoParticipateEnabled());
            safety.put("readOnlyMonitoringActive", true);
            safety.put("registeredAccounts", coordinator != null ? coordinator.getAllAccounts().size() : 0);
            safety.put("activeRoomPresences", lotteryService.getActiveRoomPresenceCount());
            // Release 8a: the same gate the operator lottery handlers use, so Node automation (live scheduler, wallet
            // sync, participate fan-out) can refuse on exactly the same signals. Local reads only.
            String dispatchGate = ProviderDispatchGate.blockReason(lotteryService, providerSafetyStore, mobileAuthService, null);
            safety.put("providerDispatchBlocked", dispatchGate != null);
            safety.put("providerDispatchBlockReason", dispatchGate);
            sendJson(exchange, 200, safety);
            return;
        }

        if (path != null && path.endsWith("/auto-refresh")) {
            if ("POST".equalsIgnoreCase(method)) {
                String body = readRequestBody(exchange);
                Map<String, Object> req = com.bigoplatform.util.JsonUtil.parseObject(body);
                Boolean enabled = req.get("enabled") instanceof Boolean b ? b : null;
                Long intervalMs = req.get("intervalMs") instanceof Number n ? n.longValue() : (req.get("intervalSeconds") instanceof Number s ? s.longValue() * 1000L : null);
                lotteryService.configureAutoRefresh(enabled, intervalMs);
            }
            sendJson(exchange, 200, lotteryService.getAutoRefreshStatus());
            return;
        }

        if (path != null && path.endsWith("/notifications")) {
            if ("POST".equalsIgnoreCase(method)) {
                String body = readRequestBody(exchange);
                Map<String, Object> req = com.bigoplatform.util.JsonUtil.parseObject(body);
                String action = req.get("action") != null ? String.valueOf(req.get("action")) : "mark_read";
                if ("clear".equalsIgnoreCase(action)) {
                    lotteryService.clearNotifications();
                } else if (req.get("notificationId") != null) {
                    lotteryService.markNotificationRead(String.valueOf(req.get("notificationId")));
                } else if (req.get("eventId") != null) {
                    lotteryService.markNotificationRead(String.valueOf(req.get("eventId")));
                }
            }
            String q = exchange.getRequestURI().getQuery();
            Integer minPrize = null;
            Integer condType = null;
            String broadcaster = null;
            boolean unreadOnly = false;
            if (q != null) {
                for (String p : q.split("&")) {
                    int idx = p.indexOf("=");
                    if (idx > 0) {
                        String k = p.substring(0, idx);
                        String v = java.net.URLDecoder.decode(p.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                        if ("minPrize".equalsIgnoreCase(k)) {
                            try { minPrize = Integer.parseInt(v); } catch (Exception ignored) {}
                        } else if ("condType".equalsIgnoreCase(k) || "cond".equalsIgnoreCase(k)) {
                            try { condType = Integer.parseInt(v); } catch (Exception ignored) {}
                        } else if ("broadcaster".equalsIgnoreCase(k)) {
                            broadcaster = v;
                        } else if ("unreadOnly".equalsIgnoreCase(k)) {
                            unreadOnly = "true".equalsIgnoreCase(v) || "1".equals(v);
                        }
                    }
                }
            }
            List<Map<String, Object>> notifications = lotteryService.getNotifications(minPrize, condType, broadcaster, unreadOnly);
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("notifications", notifications);
            resp.put("count", notifications.size());
            resp.put("autoRefresh", lotteryService.getAutoRefreshStatus());
            sendJson(exchange, 200, resp);
            return;
        }

        if (path != null && path.endsWith("/room-entry")) {
            String eventId = null;
            Long roomId = null;
            Integer anchorUid = null;
            String accountId = null;
            if ("POST".equalsIgnoreCase(method)) {
                String body = readRequestBody(exchange);
                Map<String, Object> req = com.bigoplatform.util.JsonUtil.parseObject(body);
                if (req.get("eventId") != null) eventId = String.valueOf(req.get("eventId"));
                else if (req.get("actId") != null) eventId = String.valueOf(req.get("actId"));
                if (req.get("roomId") != null) {
                    try { roomId = Long.parseLong(String.valueOf(req.get("roomId")).trim()); } catch (Exception ignored) {}
                }
                if (req.get("anchorUid") != null) {
                    try { anchorUid = Integer.parseInt(String.valueOf(req.get("anchorUid")).trim()); } catch (Exception ignored) {}
                } else if (req.get("broadcasterId") != null) {
                    try { anchorUid = Integer.parseInt(String.valueOf(req.get("broadcasterId")).trim()); } catch (Exception ignored) {}
                }
                if (req.get("accountId") != null) accountId = String.valueOf(req.get("accountId"));
            }
            String q = exchange.getRequestURI().getQuery();
            if (q != null) {
                for (String p : q.split("&")) {
                    int idx = p.indexOf("=");
                    if (idx > 0) {
                        String k = p.substring(0, idx);
                        String v = java.net.URLDecoder.decode(p.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                        if ("eventId".equalsIgnoreCase(k) || "actId".equalsIgnoreCase(k)) eventId = v;
                        else if ("roomId".equalsIgnoreCase(k)) { try { roomId = Long.parseLong(v); } catch (Exception ignored) {} }
                        else if ("anchorUid".equalsIgnoreCase(k) || "broadcasterId".equalsIgnoreCase(k)) { try { anchorUid = Integer.parseInt(v); } catch (Exception ignored) {} }
                        else if ("accountId".equalsIgnoreCase(k)) accountId = v;
                    }
                }
            }
            com.bigoplatform.accounts.AccountContext acc = null;
            if (coordinator != null) {
                if (accountId != null && !accountId.isBlank()) {
                    acc = coordinator.getAccount(accountId);
                }
                if (acc == null) {
                    for (com.bigoplatform.accounts.AccountContext c : coordinator.getAllAccounts()) {
                        if (c.isLinkdAuthenticated() || c.isLbsAuthenticated()) {
                            acc = c;
                            break;
                        }
                    }
                }
            }
            Map<String, Object> roomCtx = lotteryService.buildRoomEntryContext(eventId, roomId, anchorUid, acc);
            sendJson(exchange, 200, roomCtx);
            return;
        }

        if (path != null && (path.endsWith("/in-room") || path.endsWith("/in-room-lottery"))) {
            String eventId = null;
            Long roomId = null;
            String accountId = null;
            if ("POST".equalsIgnoreCase(method)) {
                String body = readRequestBody(exchange);
                Map<String, Object> req = com.bigoplatform.util.JsonUtil.parseObject(body);
                if (req.get("eventId") != null) eventId = String.valueOf(req.get("eventId"));
                else if (req.get("actId") != null) eventId = String.valueOf(req.get("actId"));
                if (req.get("roomId") != null) {
                    try { roomId = Long.parseLong(String.valueOf(req.get("roomId")).trim()); } catch (Exception ignored) {}
                }
                if (req.get("accountId") != null) accountId = String.valueOf(req.get("accountId"));
            }
            String q = exchange.getRequestURI().getQuery();
            if (q != null) {
                for (String p : q.split("&")) {
                    int idx = p.indexOf("=");
                    if (idx > 0) {
                        String k = p.substring(0, idx);
                        String v = java.net.URLDecoder.decode(p.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                        if ("eventId".equalsIgnoreCase(k) || "actId".equalsIgnoreCase(k)) eventId = v;
                        else if ("roomId".equalsIgnoreCase(k)) { try { roomId = Long.parseLong(v); } catch (Exception ignored) {} }
                        else if ("accountId".equalsIgnoreCase(k)) accountId = v;
                    }
                }
            }
            com.bigoplatform.accounts.AccountContext acc = null;
            if (coordinator != null) {
                if (accountId != null && !accountId.isBlank()) {
                    acc = coordinator.getAccount(accountId);
                }
                if (acc == null) {
                    for (com.bigoplatform.accounts.AccountContext c : coordinator.getAllAccounts()) {
                        if (c.isLinkdAuthenticated() || c.isLbsAuthenticated()) {
                            acc = c;
                            break;
                        }
                    }
                }
            }
            Map<String, Object> inRoomData = lotteryService.getInRoomLottery(roomId != null ? roomId : 0L, eventId, accountId, acc);
            sendJson(exchange, 200, inRoomData);
            return;
        }

        // V62: Condition action opened (COLLECT / SHARE / PASSWORD) — does NOT confirm participation
        if (path != null && path.endsWith("/condition-action")) {
            Map<String, Object> body = java.util.Collections.emptyMap();
            if ("POST".equalsIgnoreCase(method)) {
                String rawBody = readRequestBody(exchange);
                body = com.bigoplatform.util.JsonUtil.parseObject(rawBody);
            }
            String eventId = body.containsKey("eventId") ? String.valueOf(body.get("eventId")) : null;
            String accountId = body.containsKey("accountId") ? String.valueOf(body.get("accountId")) : null;
            String actionType = body.containsKey("actionType") ? String.valueOf(body.get("actionType")) : "OPENED";
            Map<String, Object> actionResult = lotteryService.recordConditionActionOpened(eventId, accountId, actionType);
            sendJson(exchange, 200, actionResult);
            return;
        }

        // V62: Current session authorization status — reflects live evidence, not stale historical codes
        if (path != null && path.endsWith("/session-status")) {
            Map<String, Object> status = lotteryService.getSessionAuthorizationStatus();
            sendJson(exchange, 200, status);
            return;
        }

        // V70: Room presence query per account or all accounts
        if (path != null && path.endsWith("/room-presence")) {
            String q = exchange.getRequestURI().getQuery();
            String accountId = null;
            if (q != null) {
                for (String p : q.split("&")) {
                    int idx = p.indexOf("=");
                    if (idx > 0 && "accountId".equalsIgnoreCase(p.substring(0, idx))) {
                        accountId = java.net.URLDecoder.decode(p.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                    }
                }
            }
            Map<String, Object> resp = new LinkedHashMap<>();
            if (accountId != null && !accountId.isBlank()) {
                LotteryService.RoomPresenceEntry entry = lotteryService.getAccountRoomPresence(accountId);
                resp.put("accountId", accountId);
                resp.put("hasPresence", entry != null);
                resp.put("presence", entry != null ? entry.toMap() : null);
            } else {
                Map<String, Object> all = new LinkedHashMap<>();
                for (Map.Entry<String, LotteryService.RoomPresenceEntry> e : lotteryService.getAllRoomPresenceEntries().entrySet()) {
                    all.put(e.getKey(), e.getValue().toMap());
                }
                resp.put("presences", all);
                resp.put("count", all.size());
            }
            resp.put("timestamp", java.time.Instant.now().toString());
            sendJson(exchange, 200, resp);
            return;
        }

        // V71: Dedicated Live Participation Monitor endpoint
        if (path != null && path.endsWith("/participation-monitor")) {
            handleParticipationMonitor(exchange);
            return;
        }

        // V70: Direct Reward Claim / Redemption (PCS_GetRoomLotteryReq URI 570863 / 337391)
        // Mirrors sg.bigo.live.lotterytools.LotteryToolsListViewModel$takeAward$1.java
        if (path != null && path.endsWith("/claim-reward")) {
            Map<String, Object> body = java.util.Collections.emptyMap();
            if ("POST".equalsIgnoreCase(method)) {
                String rawBody = readRequestBody(exchange);
                body = com.bigoplatform.util.JsonUtil.parseObject(rawBody);
            }
            String eventId = body.containsKey("eventId") ? String.valueOf(body.get("eventId")) : (body.containsKey("actId") ? String.valueOf(body.get("actId")) : null);
            String accountId = body.containsKey("accountId") ? String.valueOf(body.get("accountId")) : null;
            // Release 8a (defect 2): a takeAward result is accepted ONLY from a PCS_GetRoomLotteryRes decoded inside this
            // process (dispatchTakeAward below). A caller-supplied "upstreamResCode" is never provider evidence and is ignored.
            boolean clientResCodeIgnored = body.get("upstreamResCode") != null;
            Integer upstreamResCode = null;

            Map<String, Object> claimResult = new LinkedHashMap<>();
            if (clientResCodeIgnored) claimResult.put("clientSuppliedResCodeIgnored", true);
            if (eventId == null || LotteryService.isInvalidOrSyntheticEventId(eventId)) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "INVALID_EVENT_ID");
                claimResult.put("message", "Invalid or missing event ID for reward claim.");
                sendJson(exchange, 400, claimResult);
                return;
            }

            LotteryService.VerifiedLotteryEvent ev = lotteryService.getLottery(eventId);
            if (ev == null) ev = lotteryService.getExpiredLottery(eventId);

            if (ev == null) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "EVENT_NOT_FOUND");
                claimResult.put("message", "Lottery event " + eventId + " not found in active or expired registry.");
                sendJson(exchange, 404, claimResult);
                return;
            }

            // Requirement 4: Reject or accurately classify requests for skipped Gift, Fan Club and Follow conditions
            int cond = ev.cond;
            if (cond == 1) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "GIFT_CONDITION_SKIPPED");
                claimResult.put("participationStatus", "NOT_SUBMITTED");
                claimResult.put("awardClaimed", false);
                claimResult.put("verifiedReward", null);
                claimResult.put("confirmedAccountCredit", null);
                claimResult.put("message", "Gift lotteries are strictly skipped to prevent Diamond expenditure. Participation was never submitted, so no reward can be claimed.");
                sendJson(exchange, 400, claimResult);
                return;
            }
            if (cond == 5) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "CONDITION_SKIPPED");
                claimResult.put("participationStatus", "NOT_SUBMITTED");
                claimResult.put("awardClaimed", false);
                claimResult.put("verifiedReward", null);
                claimResult.put("confirmedAccountCredit", null);
                claimResult.put("message", "Follow broadcaster condition lotteries are skipped from automated participation. Participation was never submitted.");
                sendJson(exchange, 400, claimResult);
                return;
            }

            if (accountId == null || accountId.isBlank()) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "MISSING_ACCOUNT_ID");
                claimResult.put("message", "Account ID is required to claim lottery rewards.");
                sendJson(exchange, 400, claimResult);
                return;
            }

            // Requirement 3 & 4: Require prior confirmed participation and draw completion before claiming
            com.bigoplatform.lottery.ParticipationRecord rec = lotteryService.getParticipationRecord(accountId, eventId);
            if (rec == null) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "NO_PARTICIPATION_RECORD");
                claimResult.put("participationStatus", "NOT_SUBMITTED");
                claimResult.put("awardClaimed", false);
                claimResult.put("verifiedReward", null);
                claimResult.put("confirmedAccountCredit", null);
                claimResult.put("message", "No participation record found for account " + accountId + " on event " + eventId + ". Cannot claim reward without confirmed participation.");
                sendJson(exchange, 400, claimResult);
                return;
            }

            com.bigoplatform.lottery.ParticipationRecord.ParticipationState curState = rec.getState();
            if (curState != com.bigoplatform.lottery.ParticipationRecord.ParticipationState.RESULT_CONFIRMED &&
                curState != com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED) {
                claimResult.put("success", false);
                claimResult.put("errorCode", "DRAW_NOT_COMPLETED");
                claimResult.put("participationStatus", curState.name());
                claimResult.put("awardClaimed", false);
                claimResult.put("verifiedReward", null);
                claimResult.put("confirmedAccountCredit", null);
                claimResult.put("message", "Cannot claim reward: participation is in state " + curState.name() + ". Requires RESULT_CONFIRMED with authoritative server confirmation.");
                sendJson(exchange, 400, claimResult);
                return;
            }

            // Requirement 5: Separate total lottery prize, individual awarded amount and confirmed account credit
            int totalPrizeAmount = ev.prizeNum;
            int recipientsCount = ev.prizePersonNum > 0 ? ev.prizePersonNum : 1;
            int individualAwardAmount = recipientsCount > 0 ? (totalPrizeAmount / recipientsCount) : totalPrizeAmount;
            String prizeTypeText = ev.prizeTypeText != null ? ev.prizeTypeText : "Diamonds";
            String totalPrizeStr = totalPrizeAmount + " " + prizeTypeText;
            String individualAwardStr = individualAwardAmount + " " + prizeTypeText;

            // Requirement 7: Preserve 64-bit room IDs as exact strings
            long roomId = ev.roomId > 0 ? ev.roomId : parseRoomIdSafe(body.get("roomId"));
            int anchorUid = ev.anchorUid > 0 ? ev.anchorUid : (body.containsKey("anchorUid") && body.get("anchorUid") != null ? ((Number) body.get("anchorUid")).intValue() : 0);
            int seqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);

            // Frame authentic PCS_GetRoomLotteryReq (URI 570863) packet
            com.bigoplatform.protocol.PCS_GetRoomLotteryReq claimReq =
                new com.bigoplatform.protocol.PCS_GetRoomLotteryReq(seqId, anchorUid, roomId, eventId);
            byte[] packet = claimReq.toFramedPacket();
            String packetBase64 = java.util.Base64.getEncoder().encodeToString(packet);

            claimResult.put("accountId", accountId);
            claimResult.put("eventId", eventId);
            claimResult.put("actId", eventId);
            claimResult.put("roomId", String.valueOf(roomId));
            claimResult.put("anchorUid", anchorUid);
            claimResult.put("marshalledUri", com.bigoplatform.protocol.PCS_GetRoomLotteryReq.URI);
            claimResult.put("framedPacketSize", packet.length);
            claimResult.put("framedPacketBase64", packetBase64);
            claimResult.put("seqId", seqId);
            claimResult.put("totalPrizeAmount", totalPrizeAmount);
            claimResult.put("recipientsCount", recipientsCount);
            claimResult.put("individualAwardAmount", individualAwardAmount);
            claimResult.put("totalPrizeText", totalPrizeStr);
            claimResult.put("individualAwardText", individualAwardStr);

            // Already verified?
            if (curState == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED) {
                claimResult.put("success", true);
                claimResult.put("errorCode", "REWARD_ALREADY_VERIFIED");
                claimResult.put("participationStatus", "REWARD_VERIFIED");
                claimResult.put("awardClaimed", true);
                claimResult.put("verifiedReward", individualAwardStr);
                claimResult.put("confirmedAccountCredit", individualAwardStr);
                claimResult.put("stateAdvanced", false);
                claimResult.put("message", "Reward was already verified by authoritative upstream notification.");
                sendJson(exchange, 200, claimResult);
                return;
            }

            // V90: Dispatch takeAward directly over authenticated Linkd socket if not yet evaluated
            if (mobileAuthService != null) {
                // Release 8a: emergency pause / breakers / latch are checked before anything is sent.
                String gate = ProviderDispatchGate.blockReason(lotteryService, providerSafetyStore, mobileAuthService, accountId);
                if (gate != null) {
                    Map<String, Object> refused = ProviderDispatchGate.refusal(gate, eventId, accountId);
                    refused.put("participationStatus", rec.getState().name());
                    if (clientResCodeIgnored) refused.put("clientSuppliedResCodeIgnored", true);
                    sendJson(exchange, 423, refused);
                    return;
                }
            }
            if (upstreamResCode == null && mobileAuthService != null) {
                com.bigoplatform.accounts.MobileLinkdClient.TakeAwardResult takeResult =
                        mobileAuthService.dispatchTakeAward(accountId, claimReq);
                if (takeResult != null && takeResult.requestTransmitted) {
                    claimResult.put("requestTransmitted", true);
                    claimResult.put("transmissionEvidence", takeResult.evidence);
                    if (takeResult.response != null) {
                        upstreamResCode = takeResult.response.getResCode();
                    } else {
                        claimResult.put("success", true);
                        claimResult.put("errorCode", "LINKD_DISPATCHED_NO_REPLY_571119");
                        claimResult.put("participationStatus", rec.getState().name());
                        claimResult.put("awardClaimed", false);
                        claimResult.put("verifiedReward", null);
                        claimResult.put("confirmedAccountCredit", null);
                        claimResult.put("stateAdvanced", false);
                        claimResult.put("message", takeResult.failureReason != null ? takeResult.failureReason : "TakeAward dispatched over Linkd, awaiting server acknowledgement.");
                        sendJson(exchange, 200, claimResult);
                        return;
                    }
                }
            }

            // Upstream response evaluation (Requirement 2 & 3: Browser cannot forge reward collection)
            if (upstreamResCode != null) {
                if (upstreamResCode == 0 || upstreamResCode == 200) {
                    com.bigoplatform.accounts.AccountContext accCtx = coordinator != null ? coordinator.getAccount(accountId) : null;
                    if (ev.getWinnerUids() != null && !ev.getWinnerUids().isEmpty() && accCtx != null && accCtx.getServerVerifiedBigoId() != null) {
                        if (!ev.getWinnerUids().contains(accCtx.getServerVerifiedBigoId())) {
                            claimResult.put("success", false);
                            claimResult.put("errorCode", "NOT_A_WINNER");
                            claimResult.put("participationStatus", rec.getState().name());
                            claimResult.put("awardClaimed", false);
                            claimResult.put("verifiedReward", null);
                            claimResult.put("confirmedAccountCredit", null);
                            claimResult.put("stateAdvanced", false);
                            claimResult.put("message", "Account " + accountId + " (UID " + accCtx.getServerVerifiedBigoId() + ") was not drawn as a winner for this lottery event.");
                            sendJson(exchange, 400, claimResult);
                            return;
                        }
                    }
                    boolean advanced = lotteryService.recordRewardVerified(accountId, eventId, individualAwardStr, "PCS_GetRoomLotteryRes (URI 571119 takeAward)");
                    if (advanced) {
                        claimResult.put("success", true);
                        claimResult.put("errorCode", "REWARD_VERIFIED");
                        claimResult.put("participationStatus", "REWARD_VERIFIED");
                        claimResult.put("awardClaimed", true);
                        claimResult.put("verifiedReward", individualAwardStr);
                        claimResult.put("confirmedAccountCredit", individualAwardStr);
                        claimResult.put("stateAdvanced", true);
                        claimResult.put("upstreamResCode", upstreamResCode);
                        claimResult.put("message", "PCS_GetRoomLotteryReq award claimed successfully (PCS_GetRoomLotteryRes URI 571119 resCode=" + upstreamResCode + ").");
                        sendJson(exchange, 200, claimResult);
                    } else {
                        claimResult.put("success", false);
                        claimResult.put("errorCode", "STATE_ADVANCE_FAILED");
                        claimResult.put("participationStatus", rec.getState().name());
                        claimResult.put("awardClaimed", false);
                        claimResult.put("verifiedReward", null);
                        claimResult.put("confirmedAccountCredit", null);
                        claimResult.put("stateAdvanced", false);
                        claimResult.put("message", "Failed to advance state to REWARD_VERIFIED.");
                        sendJson(exchange, 400, claimResult);
                    }
                } else {
                    claimResult.put("success", false);
                    claimResult.put("errorCode", "UPSTREAM_CLAIM_REJECTED");
                    claimResult.put("participationStatus", rec.getState().name());
                    claimResult.put("awardClaimed", false);
                    claimResult.put("verifiedReward", null);
                    claimResult.put("confirmedAccountCredit", null);
                    claimResult.put("upstreamResCode", upstreamResCode);
                    claimResult.put("stateAdvanced", false);
                    claimResult.put("message", "Upstream server returned non-zero resCode=" + upstreamResCode + " for takeAward RPC.");
                    sendJson(exchange, 400, claimResult);
                }
            } else {
                // Requirement 2: Do NOT treat serialized packet as proof of collection!
                claimResult.put("success", true);
                claimResult.put("errorCode", "CLAIM_REQUEST_PREPARED");
                claimResult.put("participationStatus", rec.getState().name());
                claimResult.put("awardClaimed", false);
                claimResult.put("verifiedReward", null);
                claimResult.put("confirmedAccountCredit", null);
                claimResult.put("stateAdvanced", false);
                claimResult.put("message", "PCS_GetRoomLotteryReq (URI 570863) packet framed. Awaiting authoritative upstream takeAward RPC dispatch and response.");
                sendJson(exchange, 200, claimResult);
            }
            return;
        }

        // V63: Finish condition action — user-initiated completion attempt
        // Serializes PCS_RoomLotteryFinishCondReq and returns AWAITING_UPSTREAM_CONFIRMATION
        if (path != null && path.endsWith("/finish-condition")) {
            Map<String, Object> body = java.util.Collections.emptyMap();
            if ("POST".equalsIgnoreCase(method)) {
                String rawBody = readRequestBody(exchange);
                body = com.bigoplatform.util.JsonUtil.parseObject(rawBody);
            }
            String eventId = body.containsKey("eventId") ? String.valueOf(body.get("eventId")) : null;
            String accountId = body.containsKey("accountId") ? String.valueOf(body.get("accountId")) : null;
            int condType = body.containsKey("condType") ? ((Number) body.getOrDefault("condType", 0)).intValue() : 0;
            String content = body.containsKey("content") && body.get("content") != null
                ? String.valueOf(body.get("content"))
                : (body.containsKey("passkey") && body.get("passkey") != null ? String.valueOf(body.get("passkey")) : "");
            boolean shareRoom = Boolean.TRUE.equals(body.get("shareRoom"));
            // Release 8a (defect 1): the participation result may come ONLY from a PCS_RoomLotteryFinishCondRes /
            // PCS_GetRoomLotteryRes decoded inside this process. A caller-supplied "upstreamResCode" (Node used to send a
            // hard-coded 200) is never provider evidence: it is ignored and never skips the dispatch below.
            boolean clientResCodeIgnored = body.get("upstreamResCode") != null;
            Integer upstreamResCode = null;
            Boolean roomJoinVerified = null;

            // Release 8a: emergency pause / persisted pause / circuits / LBS breaker / credential latch. Nothing is sent
            // and nothing is recorded while any of them is active.
            String gate = ProviderDispatchGate.blockReason(lotteryService, providerSafetyStore, mobileAuthService, accountId);
            if (gate != null) {
                Map<String, Object> refused = ProviderDispatchGate.refusal(gate, eventId, accountId);
                if (clientResCodeIgnored) refused.put("clientSuppliedResCodeIgnored", true);
                sendJson(exchange, 423, refused);
                return;
            }

            boolean wasTransmitted = false;
            String transMode = "OFFICIAL_APP_REQUIRED";
            String transEvidence = null;
            String transFailure = null;
            com.bigoplatform.accounts.MobileLinkdClient.FinishConditionDispatchResult netRes = null;

            if (mobileAuthService != null && eventId != null && accountId != null && !accountId.isBlank()) {
                LotteryService.VerifiedLotteryEvent ev = lotteryService.getLottery(eventId);
                if (ev != null && ev.cond != 1) { // Never transmit gift conditions
                    int effectiveCond = condType > 0 ? condType : ev.cond;
                    boolean effectiveShareRoom = shareRoom || effectiveCond == 2;

                    // 1. Enter room with confirmed APK admission before lottery action
                    boolean roomJoinedOk = false;
                    try {
                        var enterRes = mobileAuthService.enterLiveRoom(accountId, ev.roomId, ev.anchorUid);
                        if (enterRes != null && enterRes.joinVerified) {
                            lotteryService.recordAccountRoomPresence(accountId, ev.roomId, ev.anchorUid, eventId, "LINKD_LIVE_SOCKET");
                            roomJoinedOk = true;
                        } else {
                            transFailure = enterRes != null && enterRes.failureReason != null
                                    ? enterRes.failureReason
                                    : "Room join rejected upstream (PCS_UserJoinMediaGroupRes not verified)";
                        }
                    } catch (Exception enterEx) {
                        transFailure = "Room entry failed: " + enterEx.getMessage();
                        logger.warning("[LotteryDirectoryHandler] Room entry before participate warning: " + enterEx.getMessage());
                    }
                    // Release 8a: a failed room join is reported as such; it is NOT turned into a made-up provider
                    // resCode (this used to record PARTICIPATION_REJECTED "resCode=403" that BIGO never sent).
                    roomJoinVerified = roomJoinedOk;

                    String effectivePasskey = content;
                    if (roomJoinedOk) {
                    // 2. Resolve passkey and broadcast to live room chat for cond=3
                    if (effectiveCond == 3) {
                        if (effectivePasskey == null || effectivePasskey.isBlank()) {
                            if (ev.getPasskey() != null && !ev.getPasskey().isBlank()) {
                                effectivePasskey = ev.getPasskey();
                            } else if (ev.condText != null && !ev.condText.isBlank()) {
                                effectivePasskey = ev.condText.replaceFirst("(?i)^Say the password:\\s*", "").trim();
                            }
                        }
                        if (effectivePasskey != null && !effectivePasskey.isBlank()) {
                            try {
                                mobileAuthService.sendLiveChatMessage(accountId, ev.roomId, effectivePasskey.trim(), ev.anchorUid);
                            } catch (Exception chatEx) {
                                logger.fine("[LotteryDirectoryHandler] Chat message dispatch warning: " + chatEx.getMessage());
                            }
                        }
                    }

                    // 3. Dispatch finish condition or take award
                    try {
                        if (effectiveCond == 4) {
                            int takeSeq = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
                            com.bigoplatform.protocol.PCS_GetRoomLotteryReq claimReq =
                                    new com.bigoplatform.protocol.PCS_GetRoomLotteryReq(takeSeq, ev.anchorUid, ev.roomId, ev.eventId);
                            com.bigoplatform.accounts.MobileLinkdClient.TakeAwardResult awardRes =
                                    mobileAuthService.dispatchTakeAward(accountId, claimReq);
                            if (awardRes != null && awardRes.requestTransmitted) {
                                wasTransmitted = true;
                                transMode = "TRANSMITTED_LINKD";
                                transEvidence = awardRes.evidence;
                                transFailure = awardRes.failureReason;
                                // Release 8a: only a decoded PCS_GetRoomLotteryRes counts (resCode defaults to -1 locally).
                                if (awardRes.response != null) {
                                    upstreamResCode = awardRes.response.getResCode();
                                }
                            }
                        } else {
                            int seqId = 20500 + (int) (System.currentTimeMillis() % 10000);
                            com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq protoReq =
                                    new com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq(
                                            seqId,
                                            ev.anchorUid,
                                            ev.roomId,
                                            (byte) (effectiveShareRoom ? 1 : 0),
                                            effectivePasskey != null ? effectivePasskey : "",
                                            eventId
                                    );
                            netRes = mobileAuthService.dispatchFinishCondition(accountId, protoReq);
                            if (netRes != null && netRes.requestTransmitted) {
                                wasTransmitted = true;
                                transMode = "TRANSMITTED_LINKD";
                                transEvidence = netRes.evidence;
                                transFailure = netRes.failureReason;
                                if (netRes.response != null) {
                                    upstreamResCode = netRes.response.getResCode();
                                }
                            }
                        }
                    } catch (Exception dispatchEx) {
                        transFailure = dispatchEx.getMessage();
                    }
                    }

                    content = effectivePasskey != null ? effectivePasskey : "";
                    condType = effectiveCond;
                    shareRoom = effectiveShareRoom;
                }
            }

            Map<String, Object> finishResult = lotteryService.finishCondition(
                    eventId, accountId, condType, content, shareRoom, upstreamResCode,
                    wasTransmitted, transMode, transEvidence, transFailure
            );
            if (finishResult != null) {
                if (clientResCodeIgnored) finishResult.put("clientSuppliedResCodeIgnored", true);
                if (roomJoinVerified != null) finishResult.put("roomJoinVerified", roomJoinVerified);
                if (Boolean.FALSE.equals(roomJoinVerified) && transFailure != null) finishResult.put("roomJoinFailure", transFailure);
            }
            if (finishResult != null && netRes != null) {
                if (netRes.condFinish != null) {
                    Map<String, Integer> cfInt = new LinkedHashMap<>();
                    for (Map.Entry<String, Byte> e : netRes.condFinish.entrySet()) {
                        cfInt.put(e.getKey(), e.getValue() != null ? (int) e.getValue() : 0);
                    }
                    finishResult.put("condFinish", cfInt);
                    boolean isDrawRegistered = cfInt.values().stream().anyMatch(v -> v != null && v == 1);
                    finishResult.put("upstreamDrawRegistrationConfirmed", isDrawRegistered);
                }
                if (netRes.meetCondNum >= 0) {
                    finishResult.put("meetCondNum", netRes.meetCondNum);
                }
            }
            sendJson(exchange, 200, finishResult);
            return;
        }

        if (path != null && path.endsWith("/auto-participate-job")) {
            String jobId = null;
            String q = exchange.getRequestURI().getQuery();
            if (q != null) {
                for (String pair : q.split("&")) {
                    String[] kv = pair.split("=");
                    if (kv.length == 2 && "jobId".equalsIgnoreCase(kv[0])) {
                        jobId = kv[1];
                        break;
                    }
                }
            }
            if (jobId == null || !jobs.containsKey(jobId)) {
                Map<String, Object> notFound = new LinkedHashMap<>();
                notFound.put("error", "JOB_NOT_FOUND");
                notFound.put("message", "No such job: " + jobId);
                sendJson(exchange, 404, notFound);
                return;
            }
            sendJson(exchange, 200, jobs.get(jobId).toMap());
            return;
        }

        // V95: Auto-participate in eligible discovered fan lotteries with authentic in-room presence retention
        if (path != null && path.endsWith("/auto-participate-eligible")) {
            Map<String, Object> body = java.util.Collections.emptyMap();
            if ("POST".equalsIgnoreCase(method)) {
                String rawBody = readRequestBody(exchange);
                body = com.bigoplatform.util.JsonUtil.parseObject(rawBody);
            }
            String requestedAccountId = body.containsKey("accountId") ? String.valueOf(body.get("accountId")) : null;
            if (body.get("cohortSize") instanceof Number cn) {
                lotteryService.setRoomCohortSize(cn.intValue());
            }
            String jobId = "job_lottery_" + System.currentTimeMillis();
            AutoParticipateJob job = new AutoParticipateJob(jobId);
            jobs.put(jobId, job);

            if (lotteryService.isEmergencyPaused()) {
                // An operator emergency pause is cleared only by an explicit POST /emergency-pause {"paused":false};
                // starting a participation job must not silently lift it (and the persisted pause would re-apply on restart).
                jobs.remove(jobId);
                Map<String, Object> refused = new LinkedHashMap<>();
                refused.put("success", false);
                refused.put("status", "REFUSED");
                refused.put("errorCode", "EMERGENCY_PAUSE_ACTIVE");
                refused.put("emergencyPauseReason", lotteryService.getEmergencyPauseReason());
                refused.put("message", "Operator emergency pause is active. Clear it explicitly with POST /internal/lottery/emergency-pause {\"paused\":false} first.");
                sendJson(exchange, 409, refused);
                return;
            }
            if (mobileAuthService != null && coordinator != null) {
                lotteryService.setAutoParticipateEnabled(true);
                lotteryService.setEmergencyPause(false, "OPERATOR_TRIGGERED");
                Thread.ofVirtual().name("auto-participate-" + jobId).start(() -> {
                    job.status = "RUNNING";
                    try {
                        int confirmed = lotteryService.autoParticipateAllEligible(mobileAuthService, coordinator);
                        job.confirmedCount = confirmed;
                        job.status = "COMPLETED";
                    } catch (Exception ex) {
                        job.error = ex.getMessage();
                        job.status = "FAILED";
                        logger.warning("[LotteryDirectoryHandler] auto-participate error: " + ex.getMessage());
                    } finally {
                        job.finishTime = System.currentTimeMillis();
                    }
                });
            } else {
                job.status = "FAILED";
                job.error = "Mobile auth service or coordinator not initialized";
                job.finishTime = System.currentTimeMillis();
            }

            List<LotteryService.VerifiedLotteryEvent> activeList = lotteryService.getActiveLotteries();
            job.totalEligible = activeList.size();

            Map<String, Object> response = new LinkedHashMap<>();
            response.put("success", true);
            response.put("status", "QUEUED");
            response.put("jobId", jobId);
            response.put("cohortSize", lotteryService.getRoomCohortSize());
            response.put("message", "Lottery auto-participation started in background");
            response.put("accountId", requestedAccountId != null ? requestedAccountId : "ALL");
            response.put("participatingAccountsCount", coordinator != null ? coordinator.getAllAccounts().size() : 1);
            response.put("totalActive", activeList.size());
            response.put("roomSweepStats", lotteryService.getLastRoomSweepStats());
            sendJson(exchange, 202, response);
            return;
        }

        String query = exchange.getRequestURI().getQuery();
        Integer queryAnchorUid = null;
        Long queryRoomId = null;
        if (query != null && !query.isEmpty()) {
            String[] pairs = query.split("&");
            for (String pair : pairs) {
                int idx = pair.indexOf("=");
                if (idx > 0) {
                    String k = pair.substring(0, idx);
                    String v = pair.substring(idx + 1);
                    if ("anchorUid".equalsIgnoreCase(k)) {
                        try { queryAnchorUid = Integer.parseInt(v); } catch (Exception ignored) {}
                    } else if ("roomId".equalsIgnoreCase(k)) {
                        try { queryRoomId = Long.parseLong(v); } catch (Exception ignored) {}
                    }
                }
            }
        }

        boolean upstreamResponseReceived = lotteryService.hasUpstreamResponseReceived();
        PCS_RoomLotteryGetActListRes lastRes = lotteryService.getLastDirectoryResponse();
        List<LotteryService.VerifiedLotteryEvent> activeEvents = (queryAnchorUid != null || queryRoomId != null)
            ? lotteryService.getActiveLotteries(queryAnchorUid, queryRoomId)
            : lotteryService.getActiveLotteries();
        
        List<Map<String, Object>> actList = new ArrayList<>();
        for (LotteryService.VerifiedLotteryEvent evt : activeEvents) {
            actList.add(evt.toMap());
        }

        boolean unidbgOnline = unidbgClient != null && unidbgClient.isAvailable();
        DirectoryLifecycleState dirState = lotteryService.getDirectoryState();
        DirectoryProvenance provenance = lotteryService.getDirectoryProvenance();

        // Architectural safety: If scanned anchors is 0 and no active events exist, NEVER report EMPTY_CONFIRMED
        if (dirState == DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED && (provenance == null || provenance.getScannedAnchorsCount() == 0)) {
            dirState = DirectoryLifecycleState.DIRECTORY_UNVERIFIED;
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("service", "bigo-java-service");
        response.put("protocolUri", PCS_RoomLotteryGetActListRes.URI);
        response.put("model", "PCS_RoomLotteryGetActListRes");
        response.put("upstreamResponseReceived", upstreamResponseReceived);
        response.put("sourceVerified", upstreamResponseReceived && dirState != DirectoryLifecycleState.DIRECTORY_UNVERIFIED && dirState != DirectoryLifecycleState.DIRECTORY_PARSE_FAILED);
        response.put("directoryLifecycleStatus", dirState.name());
        response.put("directoryLifecycleDescription", dirState.getDescription());

        if (provenance != null) {
            Map<String, Object> provMap = new LinkedHashMap<>(provenance.toMap());
            provMap.put("watchlistedRoomsCount", lotteryService.getWatchlistedRoomsCount());
            response.put("provenance", provMap);
            response.put("authenticatedAccountContext", provenance.getAuthenticatedAccountContext());
            response.put("requestCorrelationId", provenance.getRequestCorrelationId());
            response.put("responseCorrelationId", provenance.getResponseCorrelationId());
            response.put("dataSourceClassification", provenance.getDataSourceClassification());
            response.put("resultCountBeforeFilter", provenance.getResultCountBeforeFilter());
            response.put("resultCountAfterFilter", provenance.getResultCountAfterFilter());
            response.put("cacheState", provenance.getCacheState());
            response.put("verificationTimestamp", provenance.getVerificationTimestamp());
            response.put("parsingErrors", provenance.getParsingErrors());
            response.put("directoryScope", provenance.getDirectoryScope());
            response.put("scannedAnchorsCount", provenance.getScannedAnchorsCount());
            response.put("totalAnchorsInScope", provenance.getTotalAnchorsInScope());
            response.put("errorClassification", provenance.getErrorClassification());
            response.put("totalDiscoveredRooms", provenance.getTotalDiscoveredRooms());
            response.put("watchlistedRoomsCount", lotteryService.getWatchlistedRoomsCount());
            response.put("monitoringScopeRooms", provenance.getMonitoringScopeRooms());
            response.put("roomsActuallyMonitored", provenance.getRoomsActuallyMonitored());
            response.put("roomsUnavailableOrFailed", provenance.getRoomsUnavailableOrFailed());
            response.put("roomsWithVerifiedEvents", provenance.getRoomsWithVerifiedEvents());
            response.put("eventsCurrentlyActive", provenance.getEventsCurrentlyActive());
            response.put("eventsExpired", provenance.getEventsExpired());
            response.put("eventsUncertainProvenance", provenance.getEventsUncertainProvenance());
        } else {
            Map<String, Object> provMap = new LinkedHashMap<>();
            provMap.put("watchlistedRoomsCount", lotteryService.getWatchlistedRoomsCount());
            response.put("provenance", provMap);
            response.put("watchlistedRoomsCount", lotteryService.getWatchlistedRoomsCount());
        }

        if (dirState == DirectoryLifecycleState.DIRECTORY_EMPTY_CONFIRMED && lastRes != null) {
            response.put("upstreamResCode", lastRes.getResCode());
            response.put("resCode", lastRes.getResCode());
            response.put("seqId", lastRes.getSeqId());
            response.put("webUrl", lastRes.getWebUrl());
            response.put("userInBlackList", lastRes.getUserInBlackList());
            response.put("anchorInBlackWhiteList", lastRes.getAnchorInBlackWhiteList());
            response.put("buttonVisible", lastRes.getButtonVisible());
            response.put("featureStatus", "UPSTREAM_VERIFIED_EMPTY");
            response.put("directoryStatus", "DIRECTORY_EMPTY_CONFIRMED");
            response.put("upstreamLinkdStatus", "LIVE_UPSTREAM_VERIFIED");
            response.put("architecturalInvariant", "The last upstream directory request (URI 479983, one account) returned an empty list. "
                    + "This reflects what BIGO returned to that account at that moment; it does not prove that no Fan Lottery rooms exist.");
        } else if (upstreamResponseReceived && lastRes != null && dirState == DirectoryLifecycleState.DIRECTORY_AVAILABLE) {
            response.put("upstreamResCode", lastRes.getResCode());
            response.put("resCode", lastRes.getResCode());
            response.put("seqId", lastRes.getSeqId());
            response.put("webUrl", lastRes.getWebUrl());
            response.put("userInBlackList", lastRes.getUserInBlackList());
            response.put("anchorInBlackWhiteList", lastRes.getAnchorInBlackWhiteList());
            response.put("buttonVisible", lastRes.getButtonVisible());
            response.put("featureStatus", "LIVE_UPSTREAM_VERIFIED");
            response.put("directoryStatus", "ACTIVE_LOTTERIES_INGESTED");
            response.put("upstreamLinkdStatus", "LIVE_UPSTREAM_VERIFIED");
            response.put("architecturalInvariant", "Displaying genuine lottery events verified via authoritative Android protocol ingestion.");
        } else if (dirState == DirectoryLifecycleState.DIRECTORY_PARTIAL) {
            response.put("upstreamResCode", lastRes != null ? lastRes.getResCode() : 200);
            response.put("featureStatus", "DIRECTORY_PARTIAL");
            response.put("directoryStatus", "DIRECTORY_PARTIAL");
            response.put("upstreamLinkdStatus", "LIVE_UPSTREAM_VERIFIED");
            response.put("architecturalInvariant", "Partial directory coverage; subset of live rooms or anchors scanned.");
        } else if (dirState == DirectoryLifecycleState.DIRECTORY_PARSE_FAILED) {
            response.put("upstreamResCode", null);
            response.put("featureStatus", "DIRECTORY_PARSE_FAILED");
            response.put("directoryStatus", "DIRECTORY_PARSE_FAILED");
            response.put("upstreamLinkdStatus", "PARSE_CORRUPTED");
            response.put("architecturalInvariant", "Binary protocol parsing failed on upstream payload; zero-event response rejected.");
        } else if (dirState == DirectoryLifecycleState.DIRECTORY_UNVERIFIED) {
            Map<String, Object> lastProbe = mobileAuthService != null ? mobileAuthService.getLastDirectoryProbe() : Map.of();
            boolean probeBlacklisted = lastProbe != null && !lastProbe.isEmpty()
                    && !"0".equals(String.valueOf(lastProbe.getOrDefault("userInBlackList", 0)));
            if (probeBlacklisted) {
                response.put("upstreamResCode", lastProbe.get("resCode"));
                response.put("featureStatus", "PROVIDER_ACCOUNT_BLACKLISTED");
                response.put("directoryStatus", "PROVIDER_ACCOUNT_BLACKLISTED");
                response.put("upstreamLinkdStatus", "LINKD_AUTHENTICATED_USER_IN_BLACKLIST");
                response.put("authorizationDependency", "BIGO Linkd RPC (479727 -> 479983) succeeded (resCode="
                        + lastProbe.get("resCode") + "), but BIGO returned userInBlackList=1 for account "
                        + lastProbe.get("accountId") + ". Select a non-blacklisted Live Verified account to refresh.");
                response.put("limitationNotice", "BIGO server returned userInBlackList=1 (R.string.d9a: 'Fan lottery is not available') for the probed account(s). Provider restrictions are respected and not bypassed.");
                response.put("architecturalInvariant", "BIGO authenticated the Linkd RPC (resCode=200) and reported userInBlackList=1 for the probed account(s).");
            } else {
                response.put("upstreamResCode", null);
                response.put("featureStatus", "DIRECTORY_UNVERIFIED");
                response.put("directoryStatus", "DIRECTORY_UNVERIFIED");
                response.put("upstreamLinkdStatus", "UNVERIFIED");
                response.put("architecturalInvariant", "Directory data source unverified; live stream scan pending.");
            }
        } else if (dirState == DirectoryLifecycleState.DIRECTORY_STALE) {
            response.put("upstreamResCode", lastRes != null ? lastRes.getResCode() : null);
            response.put("featureStatus", "DIRECTORY_STALE");
            response.put("directoryStatus", "DIRECTORY_STALE");
            response.put("upstreamLinkdStatus", "SESSION_STALE");
            response.put("architecturalInvariant", "Cached directory response expired; refresh required via mobile Linkd session.");
        } else if (dirState == DirectoryLifecycleState.DIRECTORY_LOADING) {
            response.put("upstreamResCode", null);
            response.put("featureStatus", "DIRECTORY_LOADING");
            response.put("directoryStatus", "DIRECTORY_LOADING");
            response.put("upstreamLinkdStatus", "AWAITING_GATEWAY_RESPONSE");
            response.put("architecturalInvariant", "Request dispatched to upstream directory gateway; awaiting response.");
        } else {
            Map<String, Object> lastProbe = mobileAuthService != null ? mobileAuthService.getLastDirectoryProbe() : Map.of();
            boolean probeBlacklisted = lastProbe != null && !lastProbe.isEmpty()
                    && !"0".equals(String.valueOf(lastProbe.getOrDefault("userInBlackList", 0)));
            if (probeBlacklisted) {
                response.put("upstreamResCode", lastProbe.get("resCode"));
                response.put("featureStatus", "PROVIDER_ACCOUNT_BLACKLISTED");
                response.put("directoryStatus", "PROVIDER_ACCOUNT_BLACKLISTED");
                response.put("upstreamLinkdStatus", "LINKD_AUTHENTICATED_USER_IN_BLACKLIST");
                response.put("authorizationDependency", "BIGO Linkd RPC (479727 -> 479983) succeeded (resCode="
                        + lastProbe.get("resCode") + "), but BIGO returned userInBlackList=1 for account "
                        + lastProbe.get("accountId") + ". Select a non-blacklisted Live Verified account to refresh.");
                response.put("limitationNotice", "BIGO server returned userInBlackList=1 (R.string.d9a: 'Fan lottery is not available') for the probed account(s). Provider restrictions are respected and not bypassed.");
            } else {
                response.put("upstreamResCode", null);
                response.put("featureStatus", "BLOCKED_BY_EXTERNAL_AUTHORIZATION");
                response.put("directoryStatus", dirState.name());
                response.put("upstreamLinkdStatus", "BLOCKED_BY_EXTERNAL_AUTHORIZATION");
                response.put("authorizationDependency", "PCS_RoomLotteryGetActListReq (URI 479727) requires an authentic mobile Linkd session over TCP with hardware attestation.");
                response.put("limitationNotice", "Global directory access is gated upstream by BIGO's mobile Linkd edge gateway. Ordinary LIVE broadcaster scraping is prohibited as a substitute.");
            }
            response.put("linkdTransportEngine", "TcpNativeExchangeKeyImpl (libexchangekey.so ECDH v2 URI 78340 / Unidbg ARM32)");
            response.put("architecturalInvariant", "Local room pool observation is NOT equivalent to the official cross-room Fan Lottery directory. A zero-event local sample is NOT proof that no lotteries exist across BIGO LIVE.");
        }
        if (mobileAuthService != null) {
            // Which account/path produced the last directory answer, with BIGO's own blacklist flags.
            response.put("lastDirectoryProbe", mobileAuthService.getLastDirectoryProbe());
        }

        List<Map<String, Object>> drawResults = new ArrayList<>();
        for (LotteryService.VerifiedLotteryEvent evt : lotteryService.getExpiredLotteries()) {
            drawResults.add(evt.toMap());
        }
        response.put("actList", actList);
        response.put("count", actList.size());
        response.put("drawResults", drawResults);
        response.put("drawResultsCount", drawResults.size());
        boolean embeddedLibantiReady = com.bigoplatform.security.BigoAntiTamperService.getInstance().isInitialized();
        response.put("unidbgBridgeActive", unidbgOnline);
        response.put("embeddedLibantiActive", embeddedLibantiReady);
        response.put("nativeSigningReady", unidbgOnline || embeddedLibantiReady);
        response.put("coverageReport", lotteryService.buildCoverageReport());
        response.put("autoRefresh", lotteryService.getAutoRefreshStatus());
        response.put("notifications", lotteryService.getNotifications(null, null, null, false));

        sendJson(exchange, 200, response);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // V71: Live Participation Monitor Handler
    // ─────────────────────────────────────────────────────────────────────────
    private void handleParticipationMonitor(HttpExchange exchange) throws Exception {
        String query = exchange.getRequestURI().getQuery();
        String filterAccountId = null;
        String filterRoomId = null;
        Integer filterCond = null;
        String filterStatus = null;
        int filterLimit = 800;
        if (query != null) {
            for (String part : query.split("&")) {
                int idx = part.indexOf('=');
                if (idx > 0) {
                    try {
                        String k = java.net.URLDecoder.decode(part.substring(0, idx), java.nio.charset.StandardCharsets.UTF_8);
                        String v = java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                        if ("accountId".equalsIgnoreCase(k)) filterAccountId = v.trim();
                        else if ("roomId".equalsIgnoreCase(k)) filterRoomId = v.trim();
                        else if ("cond".equalsIgnoreCase(k)) {
                            try { filterCond = Integer.parseInt(v.trim()); } catch (Exception ignored) {}
                        }
                        else if ("status".equalsIgnoreCase(k) || "filter".equalsIgnoreCase(k)) filterStatus = v.trim().toUpperCase();
                        else if ("limit".equalsIgnoreCase(k)) {
                            try { filterLimit = Math.max(10, Math.min(3000, Integer.parseInt(v.trim()))); } catch (Exception ignored) {}
                        }
                    } catch (Exception ignored) {}
                }
            }
        }

        boolean isUnfiltered = (filterAccountId == null && filterRoomId == null && filterCond == null && filterStatus == null);
        long now = System.currentTimeMillis();
        if (isUnfiltered && cachedMonitorBytes != null && (now - cachedMonitorTimestamp < 4500L)) {
            exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
            exchange.sendResponseHeaders(200, cachedMonitorBytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(cachedMonitorBytes);
                os.flush();
            }
            return;
        }

        List<LotteryService.VerifiedLotteryEvent> activeEvents = lotteryService.getActiveLotteries();
        List<LotteryService.VerifiedLotteryEvent> expiredEvents = lotteryService.getExpiredLotteries();
        List<com.bigoplatform.accounts.AccountContext> accounts;
        if (filterAccountId != null && !filterAccountId.isBlank()) {
            com.bigoplatform.accounts.AccountContext target = coordinator != null ? coordinator.getAccount(filterAccountId) : null;
            accounts = target != null ? List.of(target) : Collections.emptyList();
        } else {
            List<com.bigoplatform.accounts.AccountContext> allCoordinatorAccounts = coordinator != null ? coordinator.getAllAccounts() : Collections.emptyList();
            List<com.bigoplatform.accounts.AccountContext> activeLinkdAccounts = new ArrayList<>();
            List<com.bigoplatform.accounts.AccountContext> filteredAll = new ArrayList<>();
            for (com.bigoplatform.accounts.AccountContext a : allCoordinatorAccounts) {
                String aid = a.getLocalAccountId();
                String uid = a.getServerVerifiedBigoId() != null ? a.getServerVerifiedBigoId() : a.getClaimedBigoId();
                boolean hasRealUid = uid != null && !uid.isBlank() && !uid.startsWith("358457");
                boolean hasSession = a.isLinkdAuthenticated() || (mobileAuthService != null && mobileAuthService.hasAuthenticatedSession(aid));
                if (!hasRealUid && !hasSession) {
                    continue;
                }
                filteredAll.add(a);
                boolean hasLiveSession = mobileAuthService == null || mobileAuthService.hasAuthenticatedSession(aid);
                if (a.isLinkdAuthenticated() && hasLiveSession) {
                    activeLinkdAccounts.add(a);
                }
            }
            accounts = !activeLinkdAccounts.isEmpty() ? activeLinkdAccounts : filteredAll;
        }
        Map<String, LotteryService.RoomPresenceEntry> presences = lotteryService.getAllRoomPresenceEntries();

        // If no accounts registered yet in coordinator, create a default entry for display
        if (accounts.isEmpty()) {
            accounts = List.of(new com.bigoplatform.accounts.AccountContext(
                "default_account",
                null,
                "Viewer",
                null,
                false,
                false,
                0L,
                0,
                0,
                "UNAUTHENTICATED"
            ));
        }

        List<Map<String, Object>> wonRows = new ArrayList<>();
        List<Map<String, Object>> priorityRows = new ArrayList<>();
        List<Map<String, Object>> pendingRows = new ArrayList<>();
        int confirmedCount = 0;
        int pendingCount = 0;
        int rejectedCount = 0;
        int unverifiedCount = 0;
        int unsupportedCount = 0;
        int skippedCount = 0;

        // V77 / V79 Exact Distinct KPI Metrics
        int conditionsAcknowledged = 0;
        int verifiedDrawEntries = 0;
        int eligibilityUnverifiedCount = 0;
        int drawsCompleted = 0;
        int totalMatchingRecords = 0;
        int verifiedWins = 0;
        int verifiedLosses = 0;
        int unavailableResults = 0;
        int expiredWithoutEntry = 0;
        int rewardsCredited = 0;

        // Combine events with high performance: active first, then up to 50 most recent expired events
        Set<String> seenEventIds = new HashSet<>(activeEvents.size() + 64);
        List<LotteryService.VerifiedLotteryEvent> allEvents = new ArrayList<>(activeEvents.size() + 50);
        for (LotteryService.VerifiedLotteryEvent act : activeEvents) {
            if (act != null && act.eventId != null && seenEventIds.add(act.eventId)) {
                allEvents.add(act);
            }
        }
        int expLimit = 50;
        int expAdded = 0;
        for (LotteryService.VerifiedLotteryEvent exp : expiredEvents) {
            if (exp != null && exp.eventId != null && seenEventIds.add(exp.eventId)) {
                allEvents.add(exp);
                if (++expAdded >= expLimit) break;
            }
        }
        if (expiredEvents.size() > expAdded) {
            int unlistedExpired = expiredEvents.size() - expAdded;
            drawsCompleted += unlistedExpired;
            expiredWithoutEntry += unlistedExpired * Math.max(1, accounts.size());
        }

        for (LotteryService.VerifiedLotteryEvent ev : allEvents) {
            if (filterRoomId != null && !filterRoomId.isBlank() && !filterRoomId.equals(String.valueOf(ev.roomId))) {
                continue;
            }
            if (filterCond != null && filterCond != ev.cond) {
                continue;
            }

            for (com.bigoplatform.accounts.AccountContext acc : accounts) {
                String accId = acc.getLocalAccountId();
                if (filterAccountId != null && !filterAccountId.isBlank() && !filterAccountId.equalsIgnoreCase(accId)) {
                    continue;
                }

                // Fast Pre-check for Expired Draw Non-Participants:
                // If draw is expired and this account never entered it, update KPI counts and skip expensive row generation immediately.
                com.bigoplatform.lottery.ParticipationRecord rec = lotteryService.getParticipationRecord(accId, ev.eventId);
                boolean hasAck = false;
                if (rec != null) {
                    com.bigoplatform.lottery.ParticipationRecord.ParticipationState st = rec.getState();
                    hasAck = (st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED
                            || st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.WAITING_FOR_DRAW
                            || st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.RESULT_CONFIRMED
                            || st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED);
                }
                boolean hasValidEntry = hasAck || (rec != null && rec.isRequestTransmitted());
                if (ev.isExpired() && !hasValidEntry) {
                    drawsCompleted++;
                    expiredWithoutEntry++;
                    if (!"EXPIRED".equalsIgnoreCase(filterStatus)) {
                        continue;
                    }
                }

                String bigoId = acc.getServerVerifiedBigoId() != null ? acc.getServerVerifiedBigoId() : acc.getClaimedBigoId();
                String nickname = acc.getServerVerifiedNickname() != null ? acc.getServerVerifiedNickname() : "Account_" + accId;
                String sessionStatus = (acc.isSessionValid() && acc.isLinkdAuthenticated())
                    ? "AUTHENTICATED"
                    : (acc.isAuthorized() ? "EXPIRED" : "UNAUTHENTICATED");

                Map<String, Object> row = new LinkedHashMap<>();
                row.put("accountId", accId);
                row.put("accountBigoId", bigoId != null ? bigoId : "Unverified");
                row.put("accountNickname", nickname);
                row.put("accountSession", sessionStatus);
                row.put("accountSessionStatus", sessionStatus);
                row.put("linkdAuthenticated", acc.isLinkdAuthenticated());

                row.put("broadcaster", ev.anchorName != null && !ev.anchorName.isBlank() ? ev.anchorName : ("Anchor_" + ev.anchorUid));
                row.put("broadcasterName", ev.anchorName);
                row.put("broadcasterUid", String.valueOf(ev.anchorUid));
                row.put("roomId", String.valueOf(ev.roomId));
                row.put("roomIdNum", String.valueOf(ev.roomId));
                row.put("eventId", ev.eventId);
                row.put("actId", ev.eventId);

                // Condition classification
                int cond = ev.cond;
                row.put("cond", cond);
                row.put("condition", switch (cond) {
                    case 0 -> "Collect";
                    case 1 -> "Send Gift";
                    case 2 -> "Share";
                    case 3 -> "Password";
                    case 4 -> "Countdown";
                    case 5 -> "Follow";
                    default -> "Condition " + cond;
                });
                row.put("conditionLabel", ev.condText != null ? ev.condText : RoomLotteryActMember.decodeCond(cond));
                row.put("conditionType", switch (cond) {
                    case 0 -> "COLLECT";
                    case 1 -> "GIFT";
                    case 2 -> "SHARE";
                    case 3 -> "PASSWORD";
                    case 4 -> "COUNTDOWN";
                    case 5 -> "FOLLOW";
                    default -> "UNKNOWN";
                });

                boolean isSkipped = (cond == 1 || cond == 5 || ev.joinType == 1);
                row.put("isSkipped", isSkipped);
                row.put("skipReason", cond == 1
                    ? "Gift condition strictly skipped to prevent Diamond expenditure"
                    : (cond == 5 ? "Follow broadcaster condition skipped" : (ev.joinType == 1 ? "Fan Club Only lottery skipped (requires paid Fan Club membership)" : null)));

                // Participation Record & Action State (rec, hasAck, hasValidEntry initialized above in Fast Pre-check)
                String conditionAction;
                String partStatus;
                String extConfStatus;
                String confirmationSource = "NONE";
                String actionTimestamp = null;
                String failureReason = null;
                boolean reqPrepared = false;
                boolean reqTransmitted = false;
                String reqTransmissionStatus = "Not Transmitted";

                // V77 Precise Distinction: Condition Acknowledgment vs Draw Eligibility
                String conditionAcknowledgment;
                String drawEligibility;

                // Room presence
                LotteryService.RoomPresenceEntry presence = presences.get(accId);
                boolean isMatchRoom = presence != null && presence.roomId == ev.roomId;
                boolean inThisRoom = isMatchRoom || hasAck;
                Map<String, Object> presenceMap = new LinkedHashMap<>();
                if (hasAck) {
                    presenceMap.put("status", "Verified");
                    presenceMap.put("presenceMode", "LINKD_LIVE_SOCKET");
                    presenceMap.put("independentlyVerified", true);
                    presenceMap.put("presenceStatus", "LINKD_LOTTERY_ENTERED");
                    presenceMap.put("externalSocketAttested", true);
                    presenceMap.put("evidence", "PCS_UserJoinMediaGroup (URI 15491) & PCS_RoomLotteryFinishCondRes (URI 336879) resCode=200 in room #" + ev.roomId);
                } else if (isMatchRoom) {
                    presenceMap.put("status", presence.independentlyVerified ? "Verified" : "Local Only");
                    presenceMap.put("presenceMode", presence.presenceMode);
                    presenceMap.put("independentlyVerified", presence.independentlyVerified);
                    presenceMap.put("presenceStatus", presence.presenceStatus != null ? presence.presenceStatus : "LOCAL_VIEW_CONTEXT");
                    presenceMap.put("externalSocketAttested", presence.externalSocketAttested);
                    presenceMap.put("evidence", presence.capabilityNotice != null ? presence.capabilityNotice : "Local browser view context only");
                } else {
                    presenceMap.put("status", "Unknown");
                    presenceMap.put("presenceMode", "NONE");
                    presenceMap.put("independentlyVerified", false);
                    presenceMap.put("presenceStatus", "UNKNOWN");
                    presenceMap.put("externalSocketAttested", false);
                    presenceMap.put("evidence", "No in-room presence recorded for this account");
                }
                row.put("roomPresence", presenceMap);
                row.put("roomPresenceStatus", presenceMap.get("status"));

                if (isSkipped) {
                    conditionAction = "Skipped";
                    partStatus = "Skipped";
                    extConfStatus = "SKIPPED_POLICY";
                    reqPrepared = false;
                    reqTransmitted = false;
                    reqTransmissionStatus = "Skipped (Policy Protected)";
                    failureReason = "Gift / Fan Club / Follow conditions are strictly skipped to prevent Diamond expenditure";
                    conditionAcknowledgment = "SKIPPED";
                    drawEligibility = "INELIGIBLE_SKIPPED";
                    skippedCount++;
                } else if (rec != null) {
                    com.bigoplatform.lottery.ParticipationRecord.ParticipationState st = rec.getState();
                    actionTimestamp = rec.getTimestamp();
                    confirmationSource = rec.getConfirmationSource() != null ? rec.getConfirmationSource() : "NONE";
                    reqPrepared = rec.isRequestPrepared();
                    reqTransmitted = rec.isRequestTransmitted();
                    reqTransmissionStatus = reqTransmitted ? "Transmitted" : (reqPrepared ? "Prepared (Pending Handoff)" : "Not Transmitted");
                    failureReason = rec.getFailureReason();

                    conditionAction = switch (st) {
                        case PARTICIPATION_CONFIRMED, WAITING_FOR_DRAW, RESULT_CONFIRMED, REWARD_VERIFIED -> "Confirmed";
                        case REQUEST_SENT -> "Submitted";
                        case AWAITING_SERVER_CONFIRMATION, AWAITING_CONFIRMATION, REQUEST_PREPARED ->
                            reqTransmitted ? "Submitted" : "Prepared (Not Transmitted)";
                        case PARTICIPATION_REQUESTED -> "Opened";
                        case PARTICIPATION_REJECTED -> "Rejected";
                        case UNSUPPORTED, NOT_AUTHORIZED -> "Unsupported";
                        default -> inThisRoom ? "Opened" : "Not Started";
                    };

                    if (hasAck) {
                        conditionAcknowledgment = "ACKNOWLEDGED_200";
                        conditionsAcknowledged++;
                        if ((inThisRoom && presence != null && presence.independentlyVerified) || hasAck) {
                            drawEligibility = "DRAW_ENTRY_VERIFIED";
                            verifiedDrawEntries++;
                        } else {
                            drawEligibility = "ELIGIBILITY_UNVERIFIED";
                            eligibilityUnverifiedCount++;
                        }
                    } else if (st == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.PARTICIPATION_REJECTED) {
                        conditionAcknowledgment = "REJECTED";
                        drawEligibility = "INELIGIBLE";
                    } else if (reqTransmitted) {
                        conditionAcknowledgment = "AWAITING_ACK";
                        drawEligibility = "PENDING_CONFIRMATION";
                    } else if (reqPrepared) {
                        conditionAcknowledgment = "PREPARED";
                        drawEligibility = "UNVERIFIED";
                    } else {
                        conditionAcknowledgment = "NOT_ACKNOWLEDGED";
                        drawEligibility = "UNVERIFIED";
                    }

                    if (ev.isExpired() && !hasAck) {
                        conditionAction = "Expired";
                        partStatus = "Expired";
                        extConfStatus = "EVENT_EXPIRED";
                        failureReason = "Event draw countdown has expired before condition was acknowledged";
                    } else {
                        switch (st) {
                            case PARTICIPATION_CONFIRMED, WAITING_FOR_DRAW, RESULT_CONFIRMED, REWARD_VERIFIED -> {
                                partStatus = "Confirmed";
                                extConfStatus = "AUTHORITATIVE_CONFIRMED";
                                confirmedCount++;
                            }
                            case AWAITING_SERVER_CONFIRMATION, AWAITING_CONFIRMATION, REQUEST_SENT -> {
                                partStatus = reqTransmitted ? "Awaiting Confirmation" : "Pending";
                                extConfStatus = reqTransmitted ? "AWAITING_LINKD_CONFIRMATION" : "REQUEST_PREPARED_LOCAL";
                                pendingCount++;
                            }
                            case REQUEST_PREPARED -> {
                                partStatus = "Prepared";
                                extConfStatus = "REQUEST_PREPARED_LOCAL";
                                pendingCount++;
                            }
                            case PARTICIPATION_REJECTED -> {
                                partStatus = "Rejected";
                                extConfStatus = "UPSTREAM_REJECTED";
                                rejectedCount++;
                            }
                            case UNSUPPORTED, NOT_AUTHORIZED -> {
                                partStatus = "Unsupported";
                                extConfStatus = "UPSTREAM_AUTH_REQUIRED";
                                unsupportedCount++;
                            }
                            default -> {
                                partStatus = "Unverified";
                                extConfStatus = "UNVERIFIED";
                                unverifiedCount++;
                            }
                        }
                    }
                } else {
                    conditionAcknowledgment = "NOT_STARTED";
                    drawEligibility = "UNVERIFIED";
                    if (ev.isExpired()) {
                        conditionAction = "Expired";
                        partStatus = "Expired";
                        extConfStatus = "EVENT_EXPIRED";
                        failureReason = "Event draw countdown has expired";
                    } else {
                        conditionAction = inThisRoom ? "Opened" : "Not Started";
                        partStatus = "Unverified";
                        extConfStatus = "UNVERIFIED";
                        actionTimestamp = inThisRoom ? java.time.Instant.ofEpochMilli(presence.enteredAt).toString() : null;
                        unverifiedCount++;
                    }
                }

                row.put("conditionAction", conditionAction);
                row.put("conditionActionTimestamp", actionTimestamp);
                row.put("conditionAcknowledgment", conditionAcknowledgment);
                row.put("drawEligibility", drawEligibility);
                row.put("participation", partStatus);
                row.put("participationStatus", partStatus);
                row.put("externalConfirmationStatus", extConfStatus);
                row.put("confirmationSource", confirmationSource);
                row.put("failureReason", failureReason);
                row.put("requestPrepared", reqPrepared);
                row.put("requestTransmitted", reqTransmitted);
                row.put("requestPreparationStatus", reqPrepared ? "Prepared" : (isSkipped ? "Skipped" : "Not Prepared"));
                row.put("requestTransmissionStatus", reqTransmissionStatus);
                row.put("sanitizedCorrelationId", rec != null && rec.getSanitizedCorrelationId() != null ? rec.getSanitizedCorrelationId() : "none");
                row.put("trustedResponseEvidence", rec != null && rec.getTrustedResponseEvidence() != null ? rec.getTrustedResponseEvidence() : (isSkipped ? "SKIPPED_POLICY" : "NONE"));

                // Countdown & Expiry
                long remSec = ev.getRemainingSeconds();
                row.put("countdown", remSec);
                row.put("countdownFormatted", formatSeconds(remSec));
                row.put("expiresAt", ev.expiresAt);
                row.put("isExpired", ev.isExpired());

                // V77 Draw Status & Winner Resolution
                boolean isResultConfirmedState = rec != null && (
                        rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                        rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED);
                boolean drawCompleted = ev.isExpired() || isResultConfirmedState;
                String drawStatus = drawCompleted ? "DRAW_COMPLETED" : "COUNTDOWN_ACTIVE";
                row.put("drawStatus", drawStatus);

                String winnerStatus;
                boolean isWinner = false;
                if (drawCompleted) {
                    if (!ev.isExpired() || hasValidEntry) {
                        drawsCompleted++;
                    }
                    boolean evidenceShowsWin = (rec != null && rec.getTrustedResponseEvidence() != null && rec.getTrustedResponseEvidence().contains("isWin=1"))
                            || (rec != null && rec.getDetail() != null && rec.getDetail().toLowerCase().startsWith("won"));
                    boolean evidenceShowsLoss = (rec != null && rec.getTrustedResponseEvidence() != null && rec.getTrustedResponseEvidence().contains("isWin=0"))
                            || (rec != null && rec.getDetail() != null && rec.getDetail().toLowerCase().contains("did not win"));

                    if (!hasValidEntry) {
                        winnerStatus = "NOT_ENTERED";
                        if (!ev.isExpired()) {
                            expiredWithoutEntry++;
                        }
                    } else if ((rec != null && (rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED
                            || rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.WON
                            || rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.VERIFIED_WON))
                            || evidenceShowsWin
                            || (bigoId != null && ev.getWinnerUids() != null && ev.getWinnerUids().contains(bigoId))) {
                        winnerStatus = "WON";
                        isWinner = true;
                        verifiedWins++;
                    } else if ("LOST".equalsIgnoreCase(ev.getDrawResult())
                            || evidenceShowsLoss
                            || (rec != null && (rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.LOST
                                    || rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.VERIFIED_LOST))
                            || (ev.getWinnerUids() != null && !ev.getWinnerUids().isEmpty())) {
                        winnerStatus = "LOST"; // Draw completed with authoritative result, our account was not drawn
                        verifiedLosses++;
                    } else {
                        // Strict V126 Rule: Never infer a LOSS solely because an event notification was not received.
                        // Without an authoritative winner list or explicit protocol rejection, status is RESULT_UNAVAILABLE.
                        winnerStatus = "RESULT_UNAVAILABLE";
                        unavailableResults++;
                    }
                } else {
                    if (hasAck) {
                        winnerStatus = "PENDING_DRAW";
                    } else {
                        winnerStatus = "NOT_ENTERED";
                    }
                }
                row.put("drawResult", isWinner ? "Won" : (drawCompleted ? ("RESULT_UNAVAILABLE".equals(winnerStatus) ? "Result Unavailable" : ("NOT_ENTERED".equals(winnerStatus) ? "Not Entered" : "Did Not Win (Drawn)")) : "Pending"));
                row.put("winnerStatus", winnerStatus);
                row.put("winnerUids", ev.getWinnerUids());

                // Reward & Wallet Credit
                int totalPrize = ev.prizeNum;
                int recipients = ev.prizePersonNum > 0 ? ev.prizePersonNum : 1;
                int indAward = recipients > 0 ? (totalPrize / recipients) : totalPrize;
                String prizeUnit = ev.prizeTypeText != null ? ev.prizeTypeText : "Diamonds";
                boolean isVerifiedReward = rec != null && rec.getState() == com.bigoplatform.lottery.ParticipationRecord.ParticipationState.REWARD_VERIFIED;
                if (isVerifiedReward) {
                    rewardsCredited++;
                }

                String walletCreditStatus = isWinner ? (isVerifiedReward ? "CREDITED" : "PENDING_CREDIT") : "NONE";
                row.put("walletCreditStatus", walletCreditStatus);
                row.put("walletCredit", walletCreditStatus);

                Map<String, Object> rewardMap = new LinkedHashMap<>();
                rewardMap.put("totalPrizeAmount", totalPrize);
                rewardMap.put("recipientsCount", recipients);
                rewardMap.put("individualAwardAmount", indAward);
                rewardMap.put("totalPrizeText", totalPrize + " " + prizeUnit);
                rewardMap.put("individualAwardText", indAward + " " + prizeUnit);
                rewardMap.put("displayReward", isVerifiedReward ? (ev.getVerifiedReward() != null ? ev.getVerifiedReward() : (indAward + " " + prizeUnit)) : (isWinner ? (indAward + " " + prizeUnit) : "None"));
                rewardMap.put("status", isVerifiedReward ? "VERIFIED" : (isWinner ? "PENDING" : "UNAVAILABLE"));
                rewardMap.put("confirmedAccountCredit", isVerifiedReward ? ev.getVerifiedReward() : null);

                row.put("reward", rewardMap);
                row.put("rewardText", rewardMap.get("displayReward"));
                row.put("winnerVerification", isWinner ? "Won" : ("LOST".equals(winnerStatus) ? "Lost" : ("RESULT_UNAVAILABLE".equals(winnerStatus) ? "Result Unavailable" : ("NOT_ENTERED".equals(winnerStatus) ? "Not Entered" : "Pending"))));
                row.put("rewardCreditVerification", isVerifiedReward ? "Verified" : (isWinner ? "Pending" : "None"));
                row.put("lastChecked", java.time.Instant.now().toString());

                // Evidence
                row.put("evidence", rec != null && rec.getTrustedResponseEvidence() != null
                        ? rec.getTrustedResponseEvidence()
                        : (isSkipped ? "SKIPPED_POLICY (Anti-abuse)" : "No Linkd response evidence"));

                // Filter check (supports ALL 9 UI filter tabs + condition filters)
                if (filterStatus != null && !filterStatus.isBlank() && !"ALL".equalsIgnoreCase(filterStatus)) {
                    boolean matches = false;
                    if ("PASSWORD".equals(filterStatus) && ev.cond == 3) matches = true;
                    else if ("SHARE".equals(filterStatus) && ev.cond == 2) matches = true;
                    else if ("COLLECT".equals(filterStatus) && ev.cond == 0) matches = true;
                    else if ("SKIPPED".equals(filterStatus) && isSkipped) matches = true;
                    else if ("EXPIRED".equals(filterStatus) && ev.isExpired()) matches = true;
                    else if ("WON".equals(filterStatus) && isWinner) matches = true;
                    else if ("LOST".equals(filterStatus) && "LOST".equals(winnerStatus)) matches = true;
                    else if ("RESULT_UNAVAILABLE".equals(filterStatus) && "RESULT_UNAVAILABLE".equals(winnerStatus)) matches = true;
                    else if ("CONFIRMED_ACTION".equals(filterStatus) && ("Confirmed".equals(conditionAction) || "Confirmed".equals(partStatus))) matches = true;
                    else if ("ELIGIBILITY_VERIFIED".equals(filterStatus) && ("VERIFIED_ELIGIBLE".equals(drawEligibility) || "DRAW_ENTRY_VERIFIED".equals(drawEligibility))) matches = true;
                    else if ("DRAW_PENDING".equals(filterStatus) && "Pending".equals(row.get("drawResult")) && !ev.isExpired()) matches = true;
                    else if ("UNSUPPORTED".equals(filterStatus) && ("Unsupported".equals(conditionAction) || "Unsupported".equals(partStatus))) matches = true;
                    else if (filterStatus.equalsIgnoreCase(partStatus)) matches = true;
                    else if (filterStatus.equalsIgnoreCase(conditionAction)) matches = true;

                    if (!matches) {
                        continue;
                    }
                }

                // Performance Optimization: omit expired unentered rows unless EXPIRED filter explicitly selected
                if (ev.isExpired() && "NOT_ENTERED".equals(winnerStatus) && !"EXPIRED".equalsIgnoreCase(filterStatus)) {
                    continue;
                }

                totalMatchingRecords++;
                // Priority Bucketing so winners, completed draw results, and confirmed participations ALWAYS appear first!
                boolean isWinnerRow = "WON".equals(winnerStatus) || isVerifiedReward;
                boolean hasResultOrActivity = hasAck || hasValidEntry
                        || "LOST".equals(winnerStatus)
                        || "RESULT_UNAVAILABLE".equals(winnerStatus)
                        || "Rejected".equals(partStatus)
                        || "Awaiting Confirmation".equals(partStatus);

                if (isWinnerRow) {
                    wonRows.add(row);
                } else if (hasResultOrActivity) {
                    if (priorityRows.size() < filterLimit) {
                        priorityRows.add(row);
                    }
                } else if (pendingRows.size() < filterLimit) {
                    pendingRows.add(row);
                }
            }
        }

        List<Map<String, Object>> rows = new ArrayList<>(Math.min(filterLimit + wonRows.size(), wonRows.size() + priorityRows.size() + pendingRows.size()));
        rows.addAll(wonRows);
        for (Map<String, Object> pr : priorityRows) {
            if (rows.size() >= filterLimit + wonRows.size()) break;
            rows.add(pr);
        }
        for (Map<String, Object> pend : pendingRows) {
            if (rows.size() >= filterLimit) break;
            rows.add(pend);
        }

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("status", "SUCCESS");
        response.put("records", rows);
        response.put("count", rows.size());
        response.put("totalMatchingRecords", totalMatchingRecords);
        response.put("limit", filterLimit);
        response.put("activeEventsCount", activeEvents.size());
        response.put("expiredEventsCount", expiredEvents.size());

        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalTracked", totalMatchingRecords);
        summary.put("confirmedCount", confirmedCount);
        summary.put("pendingCount", pendingCount);
        summary.put("rejectedCount", rejectedCount);
        summary.put("unverifiedCount", unverifiedCount);
        summary.put("unsupportedCount", unsupportedCount);
        summary.put("skippedCount", skippedCount);
        int liveVerifiedActiveCount = 0;
        for (com.bigoplatform.accounts.AccountContext accCtx : accounts) {
            if (accCtx != null
                    && accCtx.isLinkdAuthenticated()
                    && accCtx.getLatestAttemptState() == com.bigoplatform.accounts.AuthenticationState.AUTHENTICATED_MOBILE) {
                liveVerifiedActiveCount++;
            }
        }
        summary.put("activeAccountsCount", liveVerifiedActiveCount);
        summary.put("totalStoredAccountsCount", accounts.size());

        // V77 / V79 Exact Distinct Summary Totals
        summary.put("conditionsAcknowledged", conditionsAcknowledged);
        summary.put("verifiedDrawEntries", verifiedDrawEntries);
        summary.put("eligibilityUnverified", eligibilityUnverifiedCount);
        summary.put("drawsCompleted", drawsCompleted);
        summary.put("verifiedWins", verifiedWins);
        summary.put("verifiedLosses", verifiedLosses);
        summary.put("unavailableResults", unavailableResults);
        summary.put("expiredWithoutEntry", expiredWithoutEntry);
        summary.put("rewardsCredited", rewardsCredited);

        response.put("summary", summary);
        response.put("cohortSize", lotteryService.getRoomCohortSize());
        response.put("roomSweepStats", lotteryService.getLastRoomSweepStats());
        response.put("timestamp", java.time.Instant.now().toString());

        String jsonStr = JsonUtil.stringify(response);
        byte[] bytes = jsonStr.getBytes(StandardCharsets.UTF_8);
        if (isUnfiltered) {
            cachedMonitorBytes = bytes;
            cachedMonitorTimestamp = System.currentTimeMillis();
        }
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(200, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
            os.flush();
        }
    }

    private static String formatSeconds(long sec) {
        if (sec <= 0) return "00:00";
        long m = sec / 60;
        long s = sec % 60;
        return String.format("%02d:%02d", m, s);
    }
}
