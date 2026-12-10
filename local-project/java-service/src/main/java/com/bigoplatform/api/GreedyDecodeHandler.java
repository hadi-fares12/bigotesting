package com.bigoplatform.api;

import com.bigoplatform.protocol.EntranceInfoV6;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;

public class GreedyDecodeHandler extends BaseHttpHandler {

    public GreedyDecodeHandler(AuthInterceptor authInterceptor) {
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

        String base64Payload = (String) req.get("payloadBase64");
        if (base64Payload == null || base64Payload.isEmpty()) {
            sendJson(exchange, 400, Map.of("error", "MISSING_PAYLOAD", "message", "payloadBase64 required"));
            return;
        }

        byte[] rawBytes = Base64.getDecoder().decode(base64Payload);
        YYBufferReader reader = new YYBufferReader(rawBytes);

        String model = (String) req.getOrDefault("model", "EntranceInfoV6");
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("model", model);

        switch (model) {
            case "PCS_QryPlayCenterCfgV6Req" -> {
                com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Req cfgReq =
                        com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Req.unmarshall(reader);
                res.put("decoded", cfgReq.toMap());
            }
            case "PCS_QryPlayCenterCfgV6Res" -> {
                com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res cfgRes =
                        com.bigoplatform.protocol.PCS_QryPlayCenterCfgV6Res.unmarshall(reader);
                res.put("decoded", cfgRes.toMap());
            }
            case "PCS_EnterGameReportReq" -> {
                com.bigoplatform.protocol.PCS_EnterGameReportReq enterReq =
                        com.bigoplatform.protocol.PCS_EnterGameReportReq.unmarshall(reader);
                res.put("decoded", enterReq.toMap());
            }
            case "PCS_EnterGameReportRes" -> {
                com.bigoplatform.protocol.PCS_EnterGameReportRes enterRes =
                        com.bigoplatform.protocol.PCS_EnterGameReportRes.unmarshall(reader);
                res.put("decoded", enterRes.toMap());
            }
            default -> {
                EntranceInfoV6 entrance = EntranceInfoV6.unmarshall(reader);
                res.put("decoded", entrance.toMap());
            }
        }

        res.put("success", true);
        sendJson(exchange, 200, res);
    }
}
