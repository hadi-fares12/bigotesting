package com.bigoplatform.api;

import com.bigoplatform.greedy.GreedyAnalyticsEngine;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

public class GreedyAnalyticsHandler extends BaseHttpHandler {

    public GreedyAnalyticsHandler(AuthInterceptor authInterceptor) {
        super(authInterceptor);
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);

        Object historyObj = req.get("history");
        List<Integer> history = new ArrayList<>();

        if (historyObj instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Number n) {
                    history.add(n.intValue());
                } else if (item instanceof Map<?, ?> m) {
                    Object target = m.get("target");
                    if (target instanceof Number n) {
                        history.add(n.intValue());
                    }
                }
            }
        }

        GreedyAnalyticsEngine.AnalyticsResult result = GreedyAnalyticsEngine.analyzeHistoricalOutcomes(history);

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("success", true);
        res.put("analytics", result.toMap());
        sendJson(exchange, 200, res);
    }
}
