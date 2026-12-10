package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

public class EligibilityHandler extends BaseHttpHandler {
    private final LotteryService lotteryService;
    private final AccountCoordinator coordinator;

    public EligibilityHandler(AuthInterceptor authInterceptor, LotteryService lotteryService, AccountCoordinator coordinator) {
        super(authInterceptor);
        this.lotteryService = lotteryService;
        this.coordinator = coordinator;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);

        String eventId = (String) req.get("eventId");
        Object accountsObj = req.get("accounts");

        List<Map<String, Object>> evaluations = new ArrayList<>();

        if (accountsObj instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> rawMap) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> acc = (Map<String, Object>) rawMap;
                    String accountId = acc.containsKey("id") ? String.valueOf(acc.get("id")) : String.valueOf(acc.get("accountId"));
                    boolean hasSession = Boolean.TRUE.equals(acc.get("hasSession")) || acc.get("session") != null;
                    boolean isExpired = Boolean.TRUE.equals(acc.get("isExpired"));
                    boolean isFollower = Boolean.TRUE.equals(acc.get("isFollower"));
                    int diamonds = acc.get("diamonds") instanceof Number n ? n.intValue() : 0;

                    Map<String, Object> eval = lotteryService.evaluateEligibility(
                        accountId, eventId, hasSession, isExpired, isFollower, diamonds
                    );
                    evaluations.add(eval);
                }
            }
        } else if (req.containsKey("accountId")) {
            String accountId = (String) req.get("accountId");
            boolean hasSession = Boolean.TRUE.equals(req.get("hasSession"));
            boolean isExpired = Boolean.TRUE.equals(req.get("isExpired"));
            boolean isFollower = Boolean.TRUE.equals(req.get("isFollower"));
            int diamonds = req.get("diamonds") instanceof Number n ? n.intValue() : 0;

            Map<String, Object> eval = lotteryService.evaluateEligibility(
                accountId, eventId, hasSession, isExpired, isFollower, diamonds
            );
            evaluations.add(eval);
        }

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("eventId", eventId);
        res.put("evaluations", evaluations);
        res.put("count", evaluations.size());
        res.put("coordinatorStats", coordinator.getCoordinatorStats());
        sendJson(exchange, 200, res);
    }
}
