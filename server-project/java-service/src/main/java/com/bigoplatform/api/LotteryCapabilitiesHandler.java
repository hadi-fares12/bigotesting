package com.bigoplatform.api;

import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpExchange;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

public class LotteryCapabilitiesHandler extends BaseHttpHandler {

    public LotteryCapabilitiesHandler(AuthInterceptor authInterceptor) {
        super(authInterceptor);
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        Map<String, Object> caps = new LinkedHashMap<>();
        caps.put("service", "FanLotteryEngine");
        caps.put("protocolSupported", true);
        caps.put("supportedUris", List.of(
            Map.of("name", "PCS_RoomLotteryGetActListReq", "uri", 479727, "direction", "OUTBOUND"),
            Map.of("name", "PCS_RoomLotteryGetActListRes", "uri", 479983, "direction", "INBOUND"),
            Map.of("name", "PCS_RoomLotteryGetRafflePopupReq", "uri", 336111, "direction", "OUTBOUND"),
            Map.of("name", "PCS_RoomLotteryGetRafflePopupRes", "uri", 336367, "direction", "INBOUND"),
            Map.of("name", "PCS_RoomLotteryFinishCondReq", "uri", 336623, "direction", "OUTBOUND"),
            Map.of("name", "PCS_RoomLotteryFinishCondRes", "uri", 336879, "direction", "INBOUND"),
            Map.of("name", "PCS_GetRoomLotteryReq", "uri", 337391, "direction", "OUTBOUND"),
            Map.of("name", "PCS_GetRoomLotteryRes", "uri", 337647, "direction", "INBOUND"),
            Map.of("name", "PSC_RoomLotteryStartNotify", "uri", 335855, "direction", "PUSH_NOTIFY"),
            Map.of("name", "PSC_RoomLotteryPrizeNotify", "uri", 337135, "direction", "PUSH_NOTIFY"),
            Map.of("name", "PSC_NoCondRoomLotteryEndNfy", "uri", 573167, "direction", "PUSH_NOTIFY")
        ));
        caps.put("features", List.of(
            "BINARY_MARSHALLING",
            "BINARY_UNMARSHALLING",
            "STATE_MACHINE_VALIDATION",
            "BOUNDED_CONCURRENCY_COORDINATION",
            "DEDUPLICATION_EXPIRATION_PURGING",
            "WILSON_SCORE_INTERVALS"
        ));
        caps.put("emulatorRequired", false);
        caps.put("requiresUpstreamAuthForParticipation", true);
        sendJson(exchange, 200, caps);
    }
}
