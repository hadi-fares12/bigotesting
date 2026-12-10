package com.bigoplatform.api;

import com.bigoplatform.greedy.BigWinnerConfig;
import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpExchange;

import java.util.Map;

public class GreedyCapabilitiesHandler extends BaseHttpHandler {

    public GreedyCapabilitiesHandler(AuthInterceptor authInterceptor) {
        super(authInterceptor);
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        Map<String, Object> metadata = BigWinnerConfig.getGameMetadata();
        metadata.put("service", "GreedyAnalyticsEngine");
        metadata.put("analyticsSupported", true);
        metadata.put("bayesianPriors", "Dirichlet(alpha=8.0)");
        metadata.put("confidenceInterval", "95% Wilson Score");
        metadata.put("transitionOrder", "1st-order Markov");
        metadata.put("supportedUris", java.util.List.of(
            Map.of("name", "PCS_QryPlayCenterCfgV6Req", "uri", 481007, "direction", "OUTBOUND"),
            Map.of("name", "PCS_QryPlayCenterCfgV6Res", "uri", 481263, "direction", "INBOUND"),
            Map.of("name", "PCS_EnterGameReportReq", "uri", 600047, "direction", "OUTBOUND"),
            Map.of("name", "PCS_EnterGameReportRes", "uri", 600303, "direction", "INBOUND")
        ));
        metadata.put("webGameReporterId", "015485901");
        sendJson(exchange, 200, metadata);
    }
}
