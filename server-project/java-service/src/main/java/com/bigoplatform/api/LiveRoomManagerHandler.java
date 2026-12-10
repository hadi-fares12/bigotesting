package com.bigoplatform.api;

import com.bigoplatform.room.LiveRoomManagerService;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * V73: HTTP REST Handler for All-Account Live Room Management and Live Room Chat.
 */
public class LiveRoomManagerHandler extends BaseHttpHandler {
    private final LiveRoomManagerService roomService;

    public LiveRoomManagerHandler(AuthInterceptor authInterceptor, LiveRoomManagerService roomService) {
        super(authInterceptor);
        this.roomService = roomService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String method = exchange.getRequestMethod().toUpperCase();
        String path = exchange.getRequestURI().getPath();

        if (path.endsWith("/state")) {
            long roomId = getLongQueryParam(exchange, "roomId", 0L);
            Map<String, Object> state = roomService.getRoomState(roomId);
            sendJson(exchange, 200, state);
            return;
        }

        if (path.endsWith("/monitor/start") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            long roomId = parseLong(body.get("roomId"), 0L);
            String accountId = body.get("accountId") != null ? String.valueOf(body.get("accountId")) : null;
            int anchorUid = parseInt(body.get("anchorUid") != null ? body.get("anchorUid") : body.get("ownerUid"), 0);

            if ("all".equalsIgnoreCase(accountId) || accountId == null || accountId.isBlank()) {
                Map<String, Object> res = roomService.startAll(roomId, anchorUid);
                sendJson(exchange, 200, res);
            } else {
                Map<String, Object> res = roomService.startMonitoring(roomId, accountId, anchorUid);
                sendJson(exchange, Boolean.TRUE.equals(res.get("success")) ? 200 : 400, res);
            }
            return;
        }

        if (path.endsWith("/monitor/stop") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            long roomId = parseLong(body.get("roomId"), 0L);
            String accountId = body.get("accountId") != null ? String.valueOf(body.get("accountId")) : null;

            if ("all".equalsIgnoreCase(accountId) || accountId == null || accountId.isBlank()) {
                Map<String, Object> res = roomService.stopAll(roomId);
                sendJson(exchange, 200, res);
            } else {
                Map<String, Object> res = roomService.stopMonitoring(roomId, accountId);
                sendJson(exchange, 200, res);
            }
            return;
        }

        if (path.endsWith("/monitor/start-all") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            long roomId = parseLong(body.get("roomId"), 0L);
            int anchorUid = parseInt(body.get("anchorUid") != null ? body.get("anchorUid") : body.get("ownerUid"), 0);
            Map<String, Object> res = roomService.startAll(roomId, anchorUid);
            sendJson(exchange, 200, res);
            return;
        }

        if (path.endsWith("/monitor/stop-all") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            long roomId = parseLong(body.get("roomId"), 0L);
            Map<String, Object> res = roomService.stopAll(roomId);
            sendJson(exchange, 200, res);
            return;
        }

        if (path.endsWith("/account/reconnect") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            String accountId = body.get("accountId") != null ? String.valueOf(body.get("accountId")) : null;
            if (accountId == null || accountId.isBlank()) {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("success", false);
                err.put("error", "accountId is required for reconnect.");
                sendJson(exchange, 400, err);
                return;
            }
            Map<String, Object> res = roomService.reconnectAccount(accountId);
            sendJson(exchange, 200, res);
            return;
        }

        if (path.endsWith("/chat/send") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            long roomId = parseLong(body.get("roomId"), 0L);
            String accountId = body.get("accountId") != null ? String.valueOf(body.get("accountId")) : null;
            String message = body.get("message") != null ? String.valueOf(body.get("message")) : null;
            int anchorUid = parseInt(body.get("anchorUid") != null ? body.get("anchorUid") : body.get("ownerUid"), 0);

            Map<String, Object> res = roomService.sendChatMessage(roomId, accountId, message, anchorUid);
            sendJson(exchange, 200, res);
            return;
        }

        if (path.endsWith("/gift/send") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            long roomId = parseLong(body.get("roomId"), 0L);
            String accountId = body.get("accountId") != null ? String.valueOf(body.get("accountId")) : null;
            int toUid = parseInt(body.get("toUid") != null ? body.get("toUid") : body.get("anchorUid"), 0);
            int giftId = parseInt(body.get("giftId"), 1);
            int giftCount = parseInt(body.get("quantity") != null ? body.get("quantity") : body.get("giftCount"), 1);
            String currencyType = body.get("currencyType") != null ? String.valueOf(body.get("currencyType")) : "DIAMOND";

            Map<String, Object> res = roomService.sendGift(roomId, accountId, toUid, giftId, giftCount, currencyType);
            sendJson(exchange, 200, res);
            return;
        }

        if (path.endsWith("/holds") && "GET".equals(method)) {
            sendJson(exchange, 200, roomService.listHolds());
            return;
        }

        if (path.endsWith("/release") && "POST".equals(method)) {
            Map<String, Object> body = parseJsonBody(exchange);
            String accountId = body.get("accountId") != null ? String.valueOf(body.get("accountId")) : null;
            long roomId = parseLong(body.get("roomId"), 0L);
            sendJson(exchange, 200, roomService.releaseHold(accountId, roomId));
            return;
        }

        if (path.endsWith("/chat/messages") && "GET".equals(method)) {
            long roomId = getLongQueryParam(exchange, "roomId", 0L);
            sendJson(exchange, 200, roomService.getChatMessages(roomId));
            return;
        }

        Map<String, Object> notFound = new LinkedHashMap<>();
        notFound.put("error", "NOT_FOUND");
        notFound.put("message", "Endpoint not found: " + path);
        sendJson(exchange, 404, notFound);
    }

    private Map<String, Object> parseJsonBody(HttpExchange exchange) {
        try {
            String raw = readRequestBody(exchange);
            if (raw == null || raw.isBlank()) return new HashMap<>();
            return JsonUtil.parseObject(raw);
        } catch (Exception ex) {
            return new HashMap<>();
        }
    }

    private long getLongQueryParam(HttpExchange exchange, String name, long defaultValue) {
        String q = exchange.getRequestURI().getRawQuery();
        if (q == null) return defaultValue;
        for (String param : q.split("&")) {
            String[] pair = param.split("=");
            if (pair.length == 2 && pair[0].equalsIgnoreCase(name)) {
                try {
                    return Long.parseLong(URLDecoder.decode(pair[1], StandardCharsets.UTF_8));
                } catch (Exception ignored) {}
            }
        }
        return defaultValue;
    }

    private int parseInt(Object val, int fallback) {
        if (val == null) return fallback;
        try {
            String s = String.valueOf(val).trim();
            if (s.contains(".") || s.contains("e") || s.contains("E")) {
                return new java.math.BigDecimal(s).toBigInteger().intValue();
            }
            return Integer.parseInt(s);
        } catch (Exception e) {
            if (val instanceof Number) return ((Number) val).intValue();
            return fallback;
        }
    }

    private long parseLong(Object val, long fallback) {
        if (val == null) return fallback;
        try {
            String s = String.valueOf(val).trim();
            if (s.contains(".") || s.contains("e") || s.contains("E")) {
                return new java.math.BigDecimal(s).toBigInteger().longValue();
            }
            return Long.parseLong(s);
        } catch (Exception e) {
            if (val instanceof Number) return ((Number) val).longValue();
            return fallback;
        }
    }
}
