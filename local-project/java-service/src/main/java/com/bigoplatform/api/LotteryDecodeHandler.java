package com.bigoplatform.api;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.protocol.*;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

public class LotteryDecodeHandler extends BaseHttpHandler {
    private final LotteryService lotteryService;

    public LotteryDecodeHandler(AuthInterceptor authInterceptor, LotteryService lotteryService) {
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

        String model = (String) req.getOrDefault("model", "PCS_RoomLotteryGetActListRes");
        String base64Payload = (String) req.get("payloadBase64");
        String hexPayload = (String) req.get("payloadHex");

        byte[] rawBytes = null;
        if (base64Payload != null && !base64Payload.isEmpty()) {
            rawBytes = Base64.getDecoder().decode(base64Payload);
        } else if (hexPayload != null && !hexPayload.isEmpty()) {
            rawBytes = hexStringToByteArray(hexPayload);
        }

        Map<String, Object> response = new LinkedHashMap<>();

        if (rawBytes != null && rawBytes.length > 0) {
            YYBufferReader reader = new YYBufferReader(rawBytes);

            try {
                switch (model) {
                    case "PCS_RoomLotteryGetActListRes" -> {
                        PCS_RoomLotteryGetActListRes res = PCS_RoomLotteryGetActListRes.unmarshall(reader);
                        lotteryService.ingestDirectoryResponse(res, "DECODED_BINARY_PAYLOAD");
                        response.put("model", model);
                        response.put("decoded", res.toMap());
                    }
                    case "PSC_RoomLotteryPrizeNotify" -> {
                        PSC_RoomLotteryPrizeNotify notify = PSC_RoomLotteryPrizeNotify.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", notify.toMap());
                    }
                    case "PSC_RoomLotteryStartNotify" -> {
                        PSC_RoomLotteryStartNotify notify = PSC_RoomLotteryStartNotify.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", notify.toMap());
                    }
                    case "RoomLotteryActMember" -> {
                        RoomLotteryActMember member = RoomLotteryActMember.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", member.toMap());
                    }
                    case "PCS_GetRoomLotteryReq" -> {
                        PCS_GetRoomLotteryReq reqObj = PCS_GetRoomLotteryReq.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", reqObj.toMap());
                    }
                    case "PCS_GetRoomLotteryRes" -> {
                        PCS_GetRoomLotteryRes resObj = PCS_GetRoomLotteryRes.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", resObj.toMap());
                    }
                    case "PCS_RoomLotteryFinishCondReq" -> {
                        PCS_RoomLotteryFinishCondReq reqObj = PCS_RoomLotteryFinishCondReq.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", reqObj.toMap());
                    }
                    case "PCS_RoomLotteryFinishCondRes" -> {
                        PCS_RoomLotteryFinishCondRes resObj = PCS_RoomLotteryFinishCondRes.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", resObj.toMap());
                    }
                    case "LotteryToolsInfo" -> {
                        LotteryToolsInfo infoObj = LotteryToolsInfo.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", infoObj.toMap());
                    }
                    case "PCS_RoomLotteryGetRafflePopupReq" -> {
                        PCS_RoomLotteryGetRafflePopupReq reqObj = PCS_RoomLotteryGetRafflePopupReq.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", reqObj.toMap());
                    }
                    case "PCS_RoomLotteryGetRafflePopupRes" -> {
                        PCS_RoomLotteryGetRafflePopupRes resObj = PCS_RoomLotteryGetRafflePopupRes.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", resObj.toMap());
                    }
                    case "PSC_NoCondRoomLotteryEndNfy" -> {
                        PSC_NoCondRoomLotteryEndNfy nfyObj = PSC_NoCondRoomLotteryEndNfy.unmarshall(reader);
                        response.put("model", model);
                        response.put("decoded", nfyObj.toMap());
                    }
                    default -> {
                        sendJson(exchange, 400, Map.of("error", "UNKNOWN_MODEL", "model", model));
                        return;
                    }
                }
            } catch (Exception ex) {
                String errMsg = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
                lotteryService.recordParseFailure("ANONYMOUS", UUID.randomUUID().toString(), UUID.randomUUID().toString(), errMsg);
                Map<String, Object> errResponse = new LinkedHashMap<>();
                errResponse.put("error", "DIRECTORY_PARSE_FAILED");
                errResponse.put("directoryLifecycleStatus", "DIRECTORY_PARSE_FAILED");
                errResponse.put("message", "Binary protocol parsing failed on upstream payload: " + errMsg);
                errResponse.put("model", model);
                sendJson(exchange, 400, errResponse);
                return;
            }
        } else if (req.containsKey("jsonActList")) {
            // Direct ingestion of structured act-list items
            Object actListObj = req.get("jsonActList");
            if (actListObj instanceof List<?> list) {
                PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
                for (Object item : list) {
                    if (item instanceof Map<?, ?> rawMap) {
                        @SuppressWarnings("unchecked")
                        Map<String, Object> m = (Map<String, Object>) rawMap;
                        String anchorIcon = m.containsKey("anchorIcon") ? String.valueOf(m.get("anchorIcon")) : "";
                        String anchorName = m.containsKey("anchorName") ? String.valueOf(m.get("anchorName")) : "";
                        long roomId = m.get("roomId") instanceof Number n ? n.longValue() : Long.parseLong(String.valueOf(m.getOrDefault("roomId", "0")));
                        RoomLotteryActMember mem = new RoomLotteryActMember(
                            anchorIcon,
                            m.get("anchorUid") instanceof Number n ? n.intValue() : 0,
                            anchorName,
                            roomId,
                            m.get("cond") instanceof Number n ? n.intValue() : 0,
                            m.get("prizeType") instanceof Number n ? n.intValue() : 0,
                            m.get("prizeNum") instanceof Number n ? n.intValue() : 0
                        );
                        res.getActList().add(mem);
                    }
                }
                lotteryService.ingestDirectoryResponse(res, "STRUCTURED_ACT_LIST_INGEST");
                response.put("ingestedCount", res.getActList().size());
            }
        } else {
            // Return all active lotteries
            List<Map<String, Object>> active = new ArrayList<>();
            for (LotteryService.VerifiedLotteryEvent evt : lotteryService.getActiveLotteries()) {
                active.add(evt.toMap());
            }
            response.put("activeLotteries", active);
            response.put("count", active.size());
        }

        response.put("success", true);
        sendJson(exchange, 200, response);
    }

    private static byte[] hexStringToByteArray(String s) {
        s = s.replaceAll("[^0-9a-fA-F]", "");
        int len = s.length();
        byte[] data = new byte[len / 2];
        for (int i = 0; i < len; i += 2) {
            data[i / 2] = (byte) ((Character.digit(s.charAt(i), 16) << 4)
                                 + Character.digit(s.charAt(i+1), 16));
        }
        return data;
    }
}
