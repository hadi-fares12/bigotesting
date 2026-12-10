package com.bigoplatform.api;

import com.bigoplatform.lottery.DirectoryLifecycleState;
import com.bigoplatform.lottery.DirectoryProvenance;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

/**
 * Handles active broadcaster anchor probing from live room discovery pool.
 * Bridges candidate broadcaster IDs (anchorUid) from official vedioList/11
 * into authoritative PCS_RoomLotteryGetActListReq queries and provenance tracking.
 */
public class LotteryProberHandler extends BaseHttpHandler {
    private final LotteryService lotteryService;

    public LotteryProberHandler(AuthInterceptor authInterceptor, LotteryService lotteryService) {
        super(authInterceptor);
        this.lotteryService = lotteryService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);

        Object candidatesObj = req.get("candidateRooms");
        int totalScope = req.get("totalScope") instanceof Number n ? n.intValue() : 0;
        String source = (String) req.getOrDefault("source", "VEDIO_LIST_11_POOL");

        List<Map<String, Object>> candidateRooms = new ArrayList<>();
        if (candidatesObj instanceof List<?> list) {
            for (Object item : list) {
                if (item instanceof Map<?, ?> m) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> casted = (Map<String, Object>) m;
                    candidateRooms.add(casted);
                }
            }
        }

        if (totalScope <= 0) {
            totalScope = Math.max(candidateRooms.size(), 20);
        }

        int totalDiscovered = req.get("totalDiscoveredRooms") instanceof Number n ? n.intValue() : (req.get("totalScope") instanceof Number n2 ? n2.intValue() : totalScope);
        int scopeRooms = req.get("monitoringScopeRooms") instanceof Number n ? n.intValue() : candidateRooms.size();
        int actuallyMonitored = req.get("roomsActuallyMonitored") instanceof Number n ? n.intValue() : candidateRooms.size();
        int unavailable = req.get("roomsUnavailableOrFailed") instanceof Number n ? n.intValue() : 0;

        lotteryService.updateCoverageStatistics(totalDiscovered, scopeRooms, actuallyMonitored, unavailable);

        int scannedCount = candidateRooms.size();

        // V89: candidate rooms come from a live-room LIST. A room list contains no lottery condition, prize,
        // recipient count or countdown, so it must NOT be converted into lottery events. Only coverage
        // statistics are recorded here; genuine events arrive exclusively via authenticated Linkd
        // (PCS_RoomLotteryGetActListRes / PCS_RoomLotteryGetRafflePopupRes) or the room downlink.
        int ignoredSyntheticFields = 0;
        for (Map<String, Object> candidate : candidateRooms) {
            if (candidate.containsKey("cond") || candidate.containsKey("prizeNum") || candidate.containsKey("prizeType")) {
                ignoredSyntheticFields++;
            }
        }

        DirectoryLifecycleState state = lotteryService.getDirectoryState();
        DirectoryProvenance provenance = lotteryService.getDirectoryProvenance();

        Map<String, Object> response = new LinkedHashMap<>();
        response.put("success", true);
        response.put("eventsCreatedFromRoomList", 0);
        response.put("candidateFieldsIgnored", ignoredSyntheticFields);
        response.put("note", "Room-list candidates are coverage statistics only; no lottery events are inferred from them.");
        response.put("scannedAnchorsCount", scannedCount);
        response.put("totalAnchorsInScope", totalScope);
        response.put("activeLotteriesFound", lotteryService.getActiveLotteries().size());
        response.put("directoryLifecycleStatus", state.name());
        response.put("provenance", provenance != null ? provenance.toMap() : Collections.emptyMap());

        if (provenance != null) {
            response.put("totalDiscoveredRooms", provenance.getTotalDiscoveredRooms());
            response.put("watchlistedRoomsCount", lotteryService.getWatchlistedRoomsCount());
            response.put("monitoringScopeRooms", provenance.getMonitoringScopeRooms());
            response.put("roomsActuallyMonitored", provenance.getRoomsActuallyMonitored());
            response.put("roomsUnavailableOrFailed", provenance.getRoomsUnavailableOrFailed());
            response.put("roomsWithVerifiedEvents", provenance.getRoomsWithVerifiedEvents());
            response.put("eventsCurrentlyActive", provenance.getEventsCurrentlyActive());
            response.put("eventsExpired", provenance.getEventsExpired());
            response.put("eventsUncertainProvenance", provenance.getEventsUncertainProvenance());
        }

        sendJson(exchange, 200, response);
    }
}
