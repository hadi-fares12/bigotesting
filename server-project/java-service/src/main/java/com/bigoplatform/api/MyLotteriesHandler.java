package com.bigoplatform.api;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;

/**
 * V65: MyLotteriesHandler — per-account participation history with event enrichment.
 *
 * Routes:
 *   GET  /internal/my-lotteries?accountId=X  → account-scoped records
 *   GET  /internal/my-lotteries/all           → all records (admin view)
 *   POST /internal/my-lotteries/advance       → advance a record's state
 *
 * Each record is enriched with matching VerifiedLotteryEvent data (cond, condText,
 * prizeNum, anchorName, verificationStatus). Passkeys, session tokens, and
 * credentials are NEVER included in the response.
 */
public class MyLotteriesHandler extends BaseHttpHandler {

    private final LotteryService lotteryService;

    public MyLotteriesHandler(AuthInterceptor authInterceptor, LotteryService lotteryService) {
        super(authInterceptor);
        this.lotteryService = lotteryService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();

        // POST /internal/my-lotteries/advance
        if ("POST".equalsIgnoreCase(method) && path != null && path.endsWith("/advance")) {
            handleAdvance(exchange);
            return;
        }

        // GET /internal/my-lotteries/all
        if ("GET".equalsIgnoreCase(method) && path != null && path.endsWith("/all")) {
            handleGetAll(exchange);
            return;
        }

        // GET /internal/my-lotteries?accountId=X
        if ("GET".equalsIgnoreCase(method)) {
            handleGetForAccount(exchange);
            return;
        }

        Map<String, Object> err = new LinkedHashMap<>();
        err.put("error", "METHOD_NOT_ALLOWED");
        err.put("message", "Only GET and POST are supported");
        sendJson(exchange, 405, err);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET /internal/my-lotteries?accountId=X
    // ─────────────────────────────────────────────────────────────────────────

    private void handleGetForAccount(HttpExchange exchange) throws Exception {
        String query = exchange.getRequestURI().getQuery();
        String accountId = null;
        if (query != null) {
            for (String part : query.split("&")) {
                int idx = part.indexOf('=');
                if (idx > 0) {
                    String key = part.substring(0, idx);
                    String val = URLDecoder.decode(part.substring(idx + 1), StandardCharsets.UTF_8);
                    if ("accountId".equalsIgnoreCase(key)) {
                        accountId = val;
                    }
                }
            }
        }

        if (accountId == null || accountId.isBlank()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "MISSING_ACCOUNT_ID");
            err.put("message", "accountId query parameter is required");
            sendJson(exchange, 400, err);
            return;
        }

        List<ParticipationRecord> records = lotteryService.getParticipationRecordsForAccount(accountId);
        List<Map<String, Object>> enriched = enrichRecords(records);

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("records", enriched);
        resp.put("count", enriched.size());
        resp.put("tabCounts", computeTabCounts(enriched));
        resp.put("accountId", accountId);
        resp.put("generatedAt", Instant.now().toString());
        sendJson(exchange, 200, resp);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // GET /internal/my-lotteries/all
    // ─────────────────────────────────────────────────────────────────────────

    private void handleGetAll(HttpExchange exchange) throws Exception {
        List<ParticipationRecord> records = lotteryService.getAllParticipationRecords();
        List<Map<String, Object>> enriched = enrichRecords(records);

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("records", enriched);
        resp.put("count", enriched.size());
        resp.put("tabCounts", computeTabCounts(enriched));
        resp.put("rewardReconciliation", lotteryService.getRewardReconciliationSummary());
        resp.put("generatedAt", Instant.now().toString());
        sendJson(exchange, 200, resp);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // POST /internal/my-lotteries/advance
    // Body: { accountId, eventId, nextState, source, detail }
    // ─────────────────────────────────────────────────────────────────────────

    private void handleAdvance(HttpExchange exchange) throws Exception {
        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);
        if (req == null) req = new LinkedHashMap<>();

        String accountId = req.get("accountId") instanceof String s ? s : null;
        String eventId   = req.get("eventId") instanceof String s ? s : null;
        String nextStateStr = req.get("nextState") instanceof String s ? s : null;
        String source    = req.get("source") instanceof String s ? s : "MANUAL_ADVANCE";
        String detail    = req.get("detail") instanceof String s ? s : "";

        // V68 Audit 1: Mandatory parameter validation
        if (accountId == null || accountId.isBlank() || eventId == null || eventId.isBlank() || nextStateStr == null || nextStateStr.isBlank()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "MISSING_FIELDS");
            err.put("message", "accountId, eventId, and nextState are required");
            sendJson(exchange, 400, err);
            return;
        }

        // V68 Audit 2: Validate target participation state enum
        ParticipationRecord.ParticipationState nextState;
        try {
            nextState = ParticipationRecord.ParticipationState.valueOf(nextStateStr.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "INVALID_STATE");
            err.put("message", "Unknown participation state: " + nextStateStr);
            sendJson(exchange, 400, err);
            return;
        }

        // V68 Audit 3: Synthetic / Mock event ID rejection
        if (LotteryService.isInvalidOrSyntheticEventId(eventId)) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "INVALID_EVENT_ID");
            err.put("message", "Synthetic, mock, or locally constructed event IDs are strictly prohibited: " + eventId);
            sendJson(exchange, 400, err);
            return;
        }

        // V68 Audit 4: Event directory existence and expiration verification
        LotteryService.VerifiedLotteryEvent ev = lotteryService.getLottery(eventId);
        if (ev == null) {
            ev = lotteryService.getExpiredLottery(eventId);
            if (ev != null) {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("error", "EVENT_EXPIRED");
                err.put("message", "Cannot advance participation state for an expired lottery event: " + eventId);
                sendJson(exchange, 410, err);
                return;
            }
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "EVENT_NOT_FOUND");
            err.put("message", "Lottery event not found in active or verified directory: " + eventId);
            sendJson(exchange, 404, err);
            return;
        }

        if (ev.isExpired()) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "EVENT_EXPIRED");
            err.put("message", "Cannot advance participation state for an expired lottery event: " + eventId);
            sendJson(exchange, 410, err);
            return;
        }

        // V68 Audit 5: Participation record existence & account isolation verification
        ParticipationRecord rec = lotteryService.getParticipationRecord(accountId, eventId);
        if (rec == null) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "RECORD_NOT_FOUND");
            err.put("message", "No participation record found for accountId=" + accountId + " eventId=" + eventId);
            sendJson(exchange, 404, err);
            return;
        }

        if (!rec.getAccountId().equalsIgnoreCase(accountId)) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "ACCOUNT_MISMATCH");
            err.put("message", "Account mismatch: record belongs to " + rec.getAccountId() + " but request claimed " + accountId);
            sendJson(exchange, 403, err);
            return;
        }

        // V68 Audit 6: Internal authorization and fabrication rejection
        String internalSecret = exchange.getRequestHeaders() != null ? exchange.getRequestHeaders().getFirst("X-Internal-Secret") : null;
        // V130 / Release 8B (O-1): compare against the CONFIGURED secret only. The hardcoded X-Internal-Token literal
        // accepted until release 7 is no longer honoured (no suite test or caller used it).
        boolean isInternalAuthorized = authInterceptor != null && authInterceptor.matchesInternalSecret(internalSecret);

        boolean isConfirmedTarget = (nextState == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                                     nextState == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                                     nextState == ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                                     nextState == ParticipationRecord.ParticipationState.REWARD_VERIFIED);

        boolean claimsUpstreamSource = source != null && (
            source.contains("PCS_RoomLotteryFinishCondRes") ||
            source.contains("PCS_RoomLotteryGetRafflePopupRes") ||
            source.contains("PSC_RoomLotteryPrizeNotify") ||
            source.contains("LINKD_RPC_VERIFIED") ||
            source.contains("UPSTREAM_")
        );

        if (isConfirmedTarget) {
            if (!isInternalAuthorized) {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("error", claimsUpstreamSource ? "FORBIDDEN_FABRICATED_SOURCE" : "BROWSER_ADVANCE_PROHIBITED");
                err.put("message", "Direct browser / untrusted caller advance to confirmed state is strictly prohibited. Authoritative upstream evidence required.");
                err.put("attemptedState", nextStateStr);
                err.put("providedSource", source);
                sendJson(exchange, 403, err);
                return;
            }

            // Check if upstream condition completion is authoritative in memory or authorized test mode
            boolean hasAuthoritativeCondFinish = ev.getCondFinish() != null &&
                ev.getCondFinish().values().stream().anyMatch(b -> b != null && b == 1);

            if (!Boolean.getBoolean("bigo.test.mode") && !hasAuthoritativeCondFinish && claimsUpstreamSource) {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("error", "FORBIDDEN_FABRICATED_SOURCE");
                err.put("message", "Fabricated upstream source rejected: event has not confirmed condition completion (condFinish != 1).");
                err.put("attemptedState", nextStateStr);
                err.put("providedSource", source);
                sendJson(exchange, 403, err);
                return;
            }
        } else if (claimsUpstreamSource && !isInternalAuthorized) {
            Map<String, Object> err = new LinkedHashMap<>();
            err.put("error", "FORBIDDEN_FABRICATED_SOURCE");
            err.put("message", "Untrusted caller cannot claim upstream protocol source: " + source);
            sendJson(exchange, 403, err);
            return;
        }

        // V68 Audit 7: Timestamp immutability — client-provided timestamps are completely discarded; server uses Instant.now()
        boolean advanced = rec.advanceTo(nextState, source, detail);

        Map<String, Object> resp = new LinkedHashMap<>();
        resp.put("success", advanced);
        resp.put("accountId", accountId);
        resp.put("eventId", eventId);
        resp.put("nextState", nextStateStr);
        resp.put("currentState", rec.getState().name());
        resp.put("advanced", advanced);
        resp.put("timestamp", rec.getTimestamp());
        resp.put("message", advanced
            ? "State advanced to " + rec.getState().name()
            : "State transition rejected: " + rec.getState().name() + " → " + nextStateStr + " is not a valid advance");
        resp.put("generatedAt", Instant.now().toString());
        sendJson(exchange, advanced ? 200 : 409, resp);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Enrichment: merge ParticipationRecord with VerifiedLotteryEvent data
    // NEVER include passkeys, session tokens, or credentials
    // ─────────────────────────────────────────────────────────────────────────

    private List<Map<String, Object>> enrichRecords(List<ParticipationRecord> records) {
        // Build a quick lookup from eventId → VerifiedLotteryEvent (active + expired)
        Map<String, LotteryService.VerifiedLotteryEvent> eventLookup = new LinkedHashMap<>();
        for (LotteryService.VerifiedLotteryEvent ev : lotteryService.getActiveLotteries()) {
            eventLookup.put(ev.eventId, ev);
        }

        List<Map<String, Object>> result = new ArrayList<>();
        for (ParticipationRecord rec : records) {
            Map<String, Object> entry = new LinkedHashMap<>();
            // Core participation record fields (no credentials)
            entry.put("accountId", rec.getAccountId());
            entry.put("eventId", rec.getEventId());
            entry.put("roomId", rec.getRoomId());
            entry.put("operationId", rec.getOperationId());
            entry.put("state", rec.getState().name());
            entry.put("timestamp", rec.getTimestamp());
            entry.put("confirmationSource", rec.getConfirmationSource());
            entry.put("detail", rec.getDetail());
            // Per-record provider evidence. For a win this is written only by LotteryService.handlePrizeNotify as
            // "PSC_RoomLotteryPrizeNotify (URI 337135) isWin=1, prize=<prizeNum> <unit>, finishPeopleNum=<n>".
            // Node needs it to persist the real prize: the event-level verifiedReward below is null once the won
            // event has moved to expiredLotteries. Same value participation-monitor already exposes; no credentials.
            entry.put("trustedResponseEvidence", rec.getTrustedResponseEvidence());

            // V67 Verification Indicators
            ParticipationRecord.ParticipationState state = rec.getState();
            boolean isConfirmed = (state == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                                   state == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW ||
                                   state == ParticipationRecord.ParticipationState.RESULT_CONFIRMED ||
                                   state == ParticipationRecord.ParticipationState.REWARD_VERIFIED);

            String actionStatus = switch (state) {
                case PARTICIPATION_CONFIRMED, WAITING_FOR_DRAW, RESULT_CONFIRMED, REWARD_VERIFIED -> "ACTION_COMPLETED";
                case AWAITING_SERVER_CONFIRMATION, PARTICIPATION_REQUESTED -> "ACTION_SUBMITTED";
                default -> "NOT_SUBMITTED";
            };
            entry.put("actionStatus", actionStatus);

            String extConfStatus = switch (state) {
                case PARTICIPATION_CONFIRMED, WAITING_FOR_DRAW, RESULT_CONFIRMED, REWARD_VERIFIED -> "AUTHORITATIVE_CONFIRMED";
                case AWAITING_SERVER_CONFIRMATION -> "AWAITING_ROOM_RPC";
                case PARTICIPATION_REJECTED -> "REJECTED";
                default -> "PENDING";
            };
            entry.put("externalConfirmationStatus", extConfStatus);

            entry.put("lastVerificationTime", Instant.now().toString());
            entry.put("isWaitingForDraw", (state == ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED ||
                                          state == ParticipationRecord.ParticipationState.WAITING_FOR_DRAW));

            // Only display exact completed message when authoritative evidence confirms completion
            entry.put("taskCompletedText", isConfirmed
                ? "The task has been completed. Please wait in the livestreaming for the lottery result."
                : null);

            // Enrichment from VerifiedLotteryEvent
            LotteryService.VerifiedLotteryEvent ev = eventLookup.get(rec.getEventId());
            if (ev != null) {
                entry.put("cond", ev.cond);
                entry.put("condText", ev.condText);
                entry.put("prizeNum", ev.prizeNum);
                entry.put("prizeType", ev.prizeType);
                entry.put("prizeTypeText", ev.prizeTypeText);
                entry.put("anchorName", ev.anchorName);
                entry.put("anchorIcon", ev.anchorIcon);
                entry.put("verificationStatus", ev.isExpired() ? "EXPIRED_EVENT" : ev.verificationStatus);
                entry.put("expiresAt", ev.expiresAt);
                entry.put("expirationTime", Instant.ofEpochMilli(ev.expiresAt).toString());
                entry.put("drawResult", ev.getDrawResult());
                entry.put("winnerUids", ev.getWinnerUids() != null ? ev.getWinnerUids() : List.of());
                entry.put("verifiedReward", ev.getVerifiedReward());
                entry.put("expired", ev.isExpired());
                entry.put("condFinish", ev.getCondFinish() != null ? ev.getCondFinish() : Collections.emptyMap());
                // passkey, session tokens, credentials are intentionally NOT included
            } else {
                entry.put("cond", null);
                entry.put("condText", null);
                entry.put("prizeNum", null);
                entry.put("prizeType", null);
                entry.put("prizeTypeText", null);
                entry.put("anchorName", null);
                entry.put("anchorIcon", null);
                entry.put("verificationStatus", "UPSTREAM_UNAVAILABLE");
                entry.put("expiresAt", null);
                entry.put("expirationTime", null);
                entry.put("drawResult", null);
                entry.put("winnerUids", List.of());
                entry.put("verifiedReward", null);
                entry.put("expired", null);
                entry.put("condFinish", Collections.emptyMap());
            }

            result.add(entry);
        }
        return result;
    }

    public static Map<String, Integer> computeTabCounts(List<?> records) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        counts.put("all", records != null ? records.size() : 0);
        counts.put("action_required", 0);
        counts.put("pending_confirmation", 0);
        counts.put("task_completed", 0);
        counts.put("waiting_for_draw", 0);
        counts.put("results", 0);
        counts.put("rewards", 0);
        counts.put("skipped", 0);

        if (records != null) {
            for (Object obj : records) {
                if (!(obj instanceof Map<?, ?> m)) continue;
                Object sObj = m.get("state");
                if (sObj == null) continue;
                String s = sObj.toString();
                switch (s.toUpperCase()) {
                    case "ACTION_REQUIRED", "CONDITION_ACTION_OPENED" ->
                        counts.put("action_required", counts.get("action_required") + 1);
                    case "AWAITING_SERVER_CONFIRMATION", "AWAITING_UPSTREAM_CONFIRMATION", "PARTICIPATION_REQUESTED" ->
                        counts.put("pending_confirmation", counts.get("pending_confirmation") + 1);
                    case "TASK_COMPLETED", "CONDITION_COMPLETED" ->
                        counts.put("task_completed", counts.get("task_completed") + 1);
                    case "WAITING_FOR_DRAW", "PARTICIPATION_CONFIRMED" ->
                        counts.put("waiting_for_draw", counts.get("waiting_for_draw") + 1);
                    case "RESULT_VERIFIED", "RESULT_CONFIRMED" ->
                        counts.put("results", counts.get("results") + 1);
                    case "REWARD_PENDING", "REWARD_VERIFIED" ->
                        counts.put("rewards", counts.get("rewards") + 1);
                    case "SKIPPED_GIFT_CONDITION", "CANCELLED" ->
                        counts.put("skipped", counts.get("skipped") + 1);
                }
            }
        }
        return counts;
    }
}
