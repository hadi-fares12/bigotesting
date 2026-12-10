package com.bigoplatform.api;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.WatchedRoom;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.io.IOException;
import java.util.*;

/**
 * REST HTTP Handler for "My Lottery Watchlist" and manual review operations.
 */
public class LotteryWatchlistHandler extends BaseHttpHandler {
    private final LotteryService lotteryService;

    public LotteryWatchlistHandler(AuthInterceptor authInterceptor, LotteryService lotteryService) {
        super(authInterceptor);
        this.lotteryService = lotteryService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String method = exchange.getRequestMethod();
        String path = exchange.getRequestURI().getPath();

        if ("GET".equalsIgnoreCase(method)) {
            List<WatchedRoom> list = lotteryService.getWatchlist();
            List<Map<String, Object>> mapped = list.stream().map(WatchedRoom::toMap).toList();
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("status", "SUCCESS");
            res.put("count", mapped.size());
            res.put("activeMonitoringCount", lotteryService.getWatchlistedRoomsCount());
            res.put("watchlist", mapped);
            sendJson(exchange, 200, res);
            return;
        }

        if ("POST".equalsIgnoreCase(method)) {
            String body = readRequestBody(exchange);
            Map<String, Object> req = JsonUtil.parseObject(body);

            if (path.endsWith("/manual-review")) {
                String eventId = String.valueOf(req.getOrDefault("eventId", ""));
                String notes = String.valueOf(req.getOrDefault("notes", "Manually reviewed by operator"));
                boolean success = lotteryService.markManuallyReviewed(eventId, notes);
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", success ? "SUCCESS" : "NOT_FOUND");
                res.put("eventId", eventId);
                res.put("operatorNotes", notes);
                sendJson(exchange, success ? 200 : 404, res);
                return;
            }

            if (path.endsWith("/toggle")) {
                String roomId = String.valueOf(req.getOrDefault("roomId", ""));
                String toggleType = String.valueOf(req.getOrDefault("type", "monitoring"));
                boolean enabled = Boolean.TRUE.equals(req.get("enabled"));

                boolean ok = false;
                if ("notifications".equalsIgnoreCase(toggleType)) {
                    ok = lotteryService.toggleWatchlistNotifications(roomId, enabled);
                } else {
                    ok = lotteryService.toggleWatchlistMonitoring(roomId, enabled);
                }
                WatchedRoom room = lotteryService.getWatchedRoom(roomId);
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", ok ? "SUCCESS" : "NOT_FOUND");
                res.put("roomId", roomId);
                res.put("type", toggleType);
                res.put("enabled", enabled);
                if (room != null) {
                    res.put("room", room.toMap());
                }
                sendJson(exchange, ok ? 200 : 404, res);
                return;
            }

            // Default POST: Add or update watched room
            String roomId = req.containsKey("roomId") ? String.valueOf(req.get("roomId")).trim() : "";
            String broadcasterId = req.containsKey("broadcasterId") ? String.valueOf(req.get("broadcasterId")).trim() : "";
            String broadcasterName = req.containsKey("broadcasterName") ? String.valueOf(req.get("broadcasterName")).trim() : "";

            if (broadcasterId.isEmpty() && !roomId.isEmpty()) {
                broadcasterId = roomId;
            } else if (roomId.isEmpty() && !broadcasterId.isEmpty()) {
                roomId = broadcasterId;
            } else if (roomId.isEmpty() && broadcasterId.isEmpty() && !broadcasterName.isEmpty()) {
                broadcasterId = broadcasterName;
                roomId = broadcasterName;
            }

            if (roomId.isEmpty() && broadcasterId.isEmpty()) {
                sendJson(exchange, 400, Map.of("error", "MISSING_IDENTIFIER", "message", "Either roomId or broadcasterId is required"));
                return;
            }

            // Strictly validate numeric identifiers and reject placeholders
            try {
                LotteryService.validateIdentifier(roomId, broadcasterId);
            } catch (IllegalArgumentException ex) {
                String code = ex.getMessage().contains("PLACEHOLDER") ? "PLACEHOLDER_IDENTIFIER_REJECTED" : "INVALID_NUMERIC_IDENTIFIER";
                String msg = ex.getMessage().contains(":") ? ex.getMessage().substring(ex.getMessage().indexOf(":") + 1).trim() : ex.getMessage();
                sendJson(exchange, 400, Map.of("error", code, "message", msg));
                return;
            }

            // Reject duplicate room additions
            if (lotteryService.getWatchedRoom(roomId) != null) {
                sendJson(exchange, 409, Map.of(
                    "error", "DUPLICATE_WATCHLIST_ENTRY",
                    "message", "Room " + roomId + " is already in the watchlist",
                    "roomId", roomId
                ));
                return;
            }

            String notes = req.containsKey("notes") ? String.valueOf(req.get("notes")) : "";

            WatchedRoom room = new WatchedRoom(roomId, broadcasterId, broadcasterName, notes);
            lotteryService.addWatchlistRoom(room);

            Map<String, Object> res = new LinkedHashMap<>();
            res.put("status", "SUCCESS");
            res.put("message", "Room added to My Lottery Watchlist");
            res.put("room", room.toMap());
            res.put("activeMonitoringCount", lotteryService.getWatchlistedRoomsCount());
            sendJson(exchange, 200, res);
            return;
        }

        if ("DELETE".equalsIgnoreCase(method)) {
            String query = exchange.getRequestURI().getQuery();
            String roomId = null;
            if (query != null) {
                for (String param : query.split("&")) {
                    if (param.startsWith("roomId=")) {
                        roomId = param.substring(7);
                        break;
                    } else if (param.startsWith("id=")) {
                        roomId = param.substring(3);
                        break;
                    }
                }
            }

            if (roomId == null || roomId.trim().isEmpty()) {
                sendJson(exchange, 400, Map.of("error", "MISSING_ROOM_ID"));
                return;
            }

            boolean removed = lotteryService.removeWatchlistRoom(roomId.trim());
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("status", removed ? "SUCCESS" : "NOT_FOUND");
            res.put("removedRoomId", roomId);
            res.put("activeMonitoringCount", lotteryService.getWatchlistedRoomsCount());
            sendJson(exchange, removed ? 200 : 404, res);
            return;
        }

        sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
    }
}
