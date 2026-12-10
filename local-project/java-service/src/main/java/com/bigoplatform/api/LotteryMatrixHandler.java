package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AccountEligibilityResult;
import com.bigoplatform.accounts.MultiAccountParticipationTask;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

/**
 * Handles multi-account Fan Lottery eligibility matrix evaluation,
 * coordinated participation dispatch, task advancement, and reward reconciliation.
 */
public class LotteryMatrixHandler extends BaseHttpHandler {
    private final LotteryService lotteryService;
    private final AccountCoordinator coordinator;

    public LotteryMatrixHandler(AuthInterceptor authInterceptor, LotteryService lotteryService, AccountCoordinator coordinator) {
        super(authInterceptor);
        this.lotteryService = lotteryService;
        this.coordinator = coordinator;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod();

        if (path.endsWith("/matrix")) {
            handleMatrix(exchange, method);
            return;
        }

        if (path.endsWith("/coordinate")) {
            handleCoordinate(exchange, method);
            return;
        }

        if (path.endsWith("/tasks")) {
            handleTasks(exchange, method);
            return;
        }

        if (path.endsWith("/advance")) {
            handleAdvance(exchange, method);
            return;
        }

        if (path.endsWith("/reconcile")) {
            handleReconcile(exchange, method);
            return;
        }

        if (path.endsWith("/prize/notify") || path.endsWith("/notify")) {
            handlePrizeNotify(exchange, method);
            return;
        }

        sendJson(exchange, 404, Map.of("error", "NOT_FOUND", "path", path));
    }

    private void handleMatrix(HttpExchange exchange, String method) throws Exception {
        String actId = null;
        List<AccountContext> accountsToEvaluate = null;

        if ("GET".equalsIgnoreCase(method)) {
            String query = exchange.getRequestURI().getQuery();
            if (query != null) {
                for (String param : query.split("&")) {
                    String[] pair = param.split("=");
                    if (pair.length == 2 && "actId".equalsIgnoreCase(pair[0])) {
                        actId = java.net.URLDecoder.decode(pair[1], java.nio.charset.StandardCharsets.UTF_8);
                    }
                }
            }
        } else if ("POST".equalsIgnoreCase(method)) {
            String body = readRequestBody(exchange);
            Map<String, Object> req = JsonUtil.parseObject(body);
            actId = (String) req.get("actId");
            if (req.containsKey("accounts") && req.get("accounts") instanceof List<?> list) {
                accountsToEvaluate = new ArrayList<>();
                for (Object item : list) {
                    if (item instanceof Map<?, ?> map) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> m = (Map<String, Object>) map;
                        String accountId = m.containsKey("id") ? String.valueOf(m.get("id")) : String.valueOf(m.get("accountId"));
                        String bigoId = String.valueOf(m.getOrDefault("bigoId", ""));
                        String nickname = String.valueOf(m.getOrDefault("nickname", m.getOrDefault("displayName", "")));
                        String avatarUrl = String.valueOf(m.getOrDefault("avatarUrl", ""));
                        boolean isAuthorized = Boolean.TRUE.equals(m.get("isAuthorized")) || "CONNECTED".equalsIgnoreCase(String.valueOf(m.get("connectionStatus")));
                        boolean isSessionValid = Boolean.TRUE.equals(m.get("isSessionValid")) || "CONNECTED".equalsIgnoreCase(String.valueOf(m.get("connectionStatus")));
                        long sessionExpiresAt = m.get("sessionExpiresAt") instanceof Number n ? n.longValue() : (System.currentTimeMillis() + 86400000L);
                        Integer diamonds = m.get("diamonds") instanceof Number n ? n.intValue() : null;
                        Integer beans = m.get("beans") instanceof Number n ? n.intValue() : null;
                        String connectionStatus = String.valueOf(m.getOrDefault("connectionStatus", isSessionValid ? "CONNECTED" : "AUTHORIZATION REQUIRED"));
                        accountsToEvaluate.add(new AccountContext(accountId, bigoId, nickname, avatarUrl, isAuthorized, isSessionValid, sessionExpiresAt, diamonds, beans, connectionStatus));
                    }
                }
            }
        } else {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        if (actId == null || actId.isEmpty()) {
            sendJson(exchange, 400, Map.of("error", "INVALID_ARGUMENTS", "message", "actId is required"));
            return;
        }

        if (accountsToEvaluate == null) {
            accountsToEvaluate = coordinator.getAllAccounts();
        }

        List<AccountEligibilityResult> matrix = lotteryService.getEligibilityMatrix(actId, accountsToEvaluate);
        List<Map<String, Object>> matrixMaps = matrix.stream().map(AccountEligibilityResult::toMap).toList();

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "SUCCESS");
        res.put("actId", actId);
        res.put("evaluatedCount", matrixMaps.size());
        res.put("matrix", matrixMaps);
        res.put("source", "Java 21 Microservice Engine");
        sendJson(exchange, 200, res);
    }

    private void handleCoordinate(HttpExchange exchange, String method) throws Exception {
        if (!"POST".equalsIgnoreCase(method)) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);
        String actId = (String) req.get("actId");
        Object accountIdsObj = req.get("accountIds");
        Integer condType = req.get("condType") instanceof Number n ? n.intValue() : null;
        String wordOrKey = (String) req.get("wordOrKey");
        Boolean hasPermittedUpstreamRoute = Boolean.TRUE.equals(req.get("hasPermittedUpstreamRoute"));

        List<String> accountIds = new ArrayList<>();
        if (accountIdsObj instanceof List<?> list) {
            for (Object id : list) {
                if (id != null) accountIds.add(String.valueOf(id));
            }
        }

        if (actId == null || accountIds.isEmpty()) {
            sendJson(exchange, 400, Map.of("error", "INVALID_ARGUMENTS", "message", "actId and non-empty accountIds are required."));
            return;
        }

        try {
            Map<String, Object> result = coordinator.coordinateAccounts(
                actId, accountIds, condType, wordOrKey, hasPermittedUpstreamRoute, lotteryService
            );
            sendJson(exchange, 200, result);
        } catch (IllegalArgumentException e) {
            sendJson(exchange, 400, Map.of("error", "COORDINATION_FAILED", "message", e.getMessage()));
        }
    }

    private void handleTasks(HttpExchange exchange, String method) throws Exception {
        if (!"GET".equalsIgnoreCase(method)) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String query = exchange.getRequestURI().getQuery();
        String actId = null;
        if (query != null) {
            for (String param : query.split("&")) {
                String[] pair = param.split("=");
                if (pair.length == 2 && "actId".equalsIgnoreCase(pair[0])) {
                    actId = java.net.URLDecoder.decode(pair[1], java.nio.charset.StandardCharsets.UTF_8);
                }
            }
        }

        List<MultiAccountParticipationTask> tasks = actId != null
            ? coordinator.getTasksForLottery(actId)
            : coordinator.getAllTasks();

        List<Map<String, Object>> taskMaps = tasks.stream().map(MultiAccountParticipationTask::toMap).toList();
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "SUCCESS");
        res.put("count", taskMaps.size());
        res.put("tasks", taskMaps);
        sendJson(exchange, 200, res);
    }

    private void handleAdvance(HttpExchange exchange, String method) throws Exception {
        if (!"POST".equalsIgnoreCase(method)) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);
        String taskId = (String) req.get("taskId");
        String nextState = (String) req.get("nextState");
        String evidenceSource = (String) req.get("evidenceSource");
        String notes = (String) req.get("notes");

        if (taskId == null || nextState == null) {
            sendJson(exchange, 400, Map.of("error", "INVALID_ARGUMENTS", "message", "taskId and nextState are required"));
            return;
        }

        MultiAccountParticipationTask updated = coordinator.advanceTaskState(taskId, nextState, evidenceSource, notes);
        if (updated == null) {
            sendJson(exchange, 404, Map.of("error", "TASK_NOT_FOUND", "message", "Task " + taskId + " not found."));
            return;
        }

        sendJson(exchange, 200, updated.toMap());
    }

    private void handleReconcile(HttpExchange exchange, String method) throws Exception {
        if (!"POST".equalsIgnoreCase(method)) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);
        String taskId = (String) req.get("taskId");
        int previousBalance = req.get("previousBalance") instanceof Number n ? n.intValue() : 0;
        int currentBalance = req.get("currentBalance") instanceof Number n ? n.intValue() : 0;

        if (taskId == null) {
            sendJson(exchange, 400, Map.of("error", "INVALID_ARGUMENTS", "message", "taskId is required"));
            return;
        }

        MultiAccountParticipationTask updated = coordinator.reconcileWalletReward(taskId, previousBalance, currentBalance);
        if (updated == null) {
            sendJson(exchange, 404, Map.of("error", "TASK_NOT_FOUND", "message", "Task " + taskId + " not found."));
            return;
        }

        sendJson(exchange, 200, updated.toMap());
    }

    private void handlePrizeNotify(HttpExchange exchange, String method) throws Exception {
        if (!"POST".equalsIgnoreCase(method)) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);

        com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify notify;
        String payloadBase64 = (String) req.get("payloadBase64");
        if (payloadBase64 != null && !payloadBase64.isEmpty()) {
            byte[] bytes = Base64.getDecoder().decode(payloadBase64);
            notify = com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.unmarshall(new com.bigoplatform.protocol.YYBufferReader(bytes));
        } else {
            notify = new com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify();
            if (req.containsKey("actId")) {
                int seqId = req.get("seqId") instanceof Number n ? n.intValue() : 1;
                byte isWin = req.get("isWin") instanceof Number n ? n.byteValue() : (Boolean.TRUE.equals(req.get("isWin")) ? (byte) 1 : (byte) 0);
                int prize = req.get("prizeType") instanceof Number n ? n.intValue() : (req.get("prize") instanceof Number n2 ? n2.intValue() : 1);
                int prizeNum = req.get("prizeNum") instanceof Number n ? n.intValue() : 10;
                long roomId = req.get("roomId") instanceof Number n ? n.longValue() : Long.parseLong(String.valueOf(req.getOrDefault("roomId", "0")));
                String actId = String.valueOf(req.get("actId"));
                int sponsorUid = req.get("sponsorUid") instanceof Number n ? n.intValue() : 0;

                com.bigoplatform.protocol.YYBufferWriter w = new com.bigoplatform.protocol.YYBufferWriter();
                w.writeInt(seqId);
                w.writeByte(isWin);
                w.writeInt(prize);
                w.writeInt(prizeNum);
                w.writeInt(1);
                w.writeLong(roomId);
                w.writeString("");
                w.writeString("");
                w.writeString(actId);
                w.writeInt(sponsorUid);
                notify = com.bigoplatform.protocol.PSC_RoomLotteryPrizeNotify.unmarshall(new com.bigoplatform.protocol.YYBufferReader(w.toByteArray()));
            }
        }

        Map<String, Object> outcome = coordinator.processPrizeNotification(notify);
        sendJson(exchange, 200, outcome);
    }
}
