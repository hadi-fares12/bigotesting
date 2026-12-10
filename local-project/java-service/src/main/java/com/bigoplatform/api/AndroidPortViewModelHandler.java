package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.greedy.GreedyGamePortService;
import com.bigoplatform.lottery.LotteryToolsViewModelService;
import com.bigoplatform.protocol.*;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.security.UnidbgBridgeClient;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

/**
 * Exposes the Java 21 Android Application Port ViewModels over internal HTTP endpoints:
 * - GET /internal/app/state: Unified Account Login + LotteryToolsListViewModel + PlayCenterViewModel + Unidbg state
 * - GET/POST /internal/lottery/viewmodel: Fan Group Lottery ViewModel & Dialog states (URI 479983, 336367, 573167, takeAward)
 * - GET/POST /internal/greedy/state: PlayCenter & Greedy Game ViewModel state (URI 481007, 481263, 600047, 600303, WebGameReporter)
 */
public class AndroidPortViewModelHandler extends BaseHttpHandler {
    private final AccountCoordinator accountCoordinator;
    private final LotteryToolsViewModelService lotteryViewModel;
    private final GreedyGamePortService greedyService;
    private final UnidbgBridgeClient unidbgClient;

    public AndroidPortViewModelHandler(
            AuthInterceptor authInterceptor,
            AccountCoordinator accountCoordinator,
            LotteryToolsViewModelService lotteryViewModel,
            GreedyGamePortService greedyService,
            UnidbgBridgeClient unidbgClient
    ) {
        super(authInterceptor);
        this.accountCoordinator = accountCoordinator;
        this.lotteryViewModel = lotteryViewModel;
        this.greedyService = greedyService;
        this.unidbgClient = unidbgClient;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String path = exchange.getRequestURI().getPath();
        String method = exchange.getRequestMethod().toUpperCase(Locale.ROOT);

        if (path.endsWith("/lottery/viewmodel")) {
            if ("GET".equals(method)) {
                sendJson(exchange, 200, lotteryViewModel.getViewModelState());
                return;
            } else if ("POST".equals(method)) {
                handleLotteryViewModelPost(exchange);
                return;
            }
        } else if (path.endsWith("/greedy/state")) {
            if ("GET".equals(method)) {
                sendJson(exchange, 200, greedyService.getViewModelState());
                return;
            } else if ("POST".equals(method)) {
                handleGreedyStatePost(exchange);
                return;
            }
        } else if (path.endsWith("/app/state")) {
            sendJson(exchange, 200, buildUnifiedAppState());
            return;
        }

        sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
    }

    private void handleLotteryViewModelPost(HttpExchange exchange) throws Exception {
        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);
        String action = String.valueOf(req.getOrDefault("action", "INGEST_RAFFLE_POPUP"));

        switch (action) {
            case "INGEST_RAFFLE_POPUP" -> {
                String base64 = (String) req.get("payloadBase64");
                PCS_RoomLotteryGetRafflePopupRes popupRes;
                if (base64 != null && !base64.isBlank()) {
                    byte[] raw = Base64.getDecoder().decode(base64);
                    popupRes = PCS_RoomLotteryGetRafflePopupRes.unmarshall(new YYBufferReader(raw));
                } else {
                    popupRes = new PCS_RoomLotteryGetRafflePopupRes();
                    popupRes.setSeqId(asInt(req.get("seqId"), 1));
                    popupRes.setResCode(asInt(req.get("resCode"), 0));
                    popupRes.setCond(asInt(req.get("cond"), 1));
                    popupRes.setGiftId(asInt(req.get("giftId"), 101));
                    popupRes.setPrize(asInt(req.get("prize"), 1));
                    popupRes.setPrizeNum(asInt(req.get("prizeNum"), 100));
                    popupRes.setPrizePersonNum(asInt(req.get("prizePersonNum"), 5));
                    popupRes.setDrawCountdown(asInt(req.get("drawCountdown"), 60));
                    popupRes.setSponsor(asInt(req.get("sponsor"), 0));
                    popupRes.setRoomId(asLong(req.get("roomId"), 0L));
                    popupRes.setNickName(String.valueOf(req.getOrDefault("nickName", "")));
                    popupRes.setIcon(String.valueOf(req.getOrDefault("icon", "")));
                    popupRes.setActId(String.valueOf(req.getOrDefault("actId", "")));
                    popupRes.setContent(String.valueOf(req.getOrDefault("content", "")));
                    popupRes.setSelfDefinePrize(String.valueOf(req.getOrDefault("selfDefinePrize", "")));
                }
                boolean fromUpstream = Boolean.TRUE.equals(req.get("fromUpstreamAuthorized"));
                var state = lotteryViewModel.ingestRafflePopupResponse(popupRes, fromUpstream);
                sendJson(exchange, 200, Map.of("success", true, "rafflePopupState", state.toMap()));
            }
            case "EVALUATE_TAKE_AWARD" -> {
                String actId = String.valueOf(req.getOrDefault("actId", ""));
                int dialogMode = asInt(req.get("dialogMode"), 1);
                int prizeType = asInt(req.get("prizeType"), 1);
                int prizeAmount = asInt(req.get("prizeAmount"), 0);
                String selfDefinePrize = String.valueOf(req.getOrDefault("selfDefinePrize", ""));
                int participantCount = asInt(req.get("participantCount"), 0);
                String sponsorNickname = String.valueOf(req.getOrDefault("sponsorNickname", ""));
                String sponsorIcon = String.valueOf(req.getOrDefault("sponsorIcon", ""));
                int resCode = asInt(req.get("resCode"), 200);
                boolean fromUpstream = Boolean.TRUE.equals(req.get("fromUpstreamAuthorized"));

                var rewardState = lotteryViewModel.evaluateTakeAwardResponse(
                        actId, dialogMode, prizeType, prizeAmount, selfDefinePrize,
                        participantCount, sponsorNickname, sponsorIcon, resCode, fromUpstream
                );
                sendJson(exchange, 200, Map.of("success", true, "rewardDialogState", rewardState.toMap()));
            }
            case "INGEST_NO_COND_END_NFY" -> {
                PSC_NoCondRoomLotteryEndNfy nfy = new PSC_NoCondRoomLotteryEndNfy(
                        asInt(req.get("seqId"), 1),
                        asInt(req.get("resCode"), 0),
                        asInt(req.get("prizeType"), 1),
                        String.valueOf(req.getOrDefault("actId", ""))
                );
                boolean fromUpstream = Boolean.TRUE.equals(req.get("fromUpstreamAuthorized"));
                Map<String, Object> res = lotteryViewModel.onNoCondLotteryEndNotify(nfy, fromUpstream);
                sendJson(exchange, 200, Map.of("success", true, "noCondResult", res));
            }
            default -> sendJson(exchange, 400, Map.of("error", "UNKNOWN_ACTION", "action", action));
        }
    }

    private void handleGreedyStatePost(HttpExchange exchange) throws Exception {
        String body = readRequestBody(exchange);
        Map<String, Object> req = JsonUtil.parseObject(body);
        String action = String.valueOf(req.getOrDefault("action", "REPORT_GAME_ACTION"));

        switch (action) {
            case "REPORT_GAME_ACTION" -> {
                String gameId = String.valueOf(req.getOrDefault("gameId", "greedy_big_winner"));
                int enterType = asInt(req.get("enterType"), 1);
                String actionCode = String.valueOf(req.getOrDefault("actionCode", "0"));
                String activityId = String.valueOf(req.getOrDefault("activityId", "10001"));
                Map<String, Object> report = greedyService.recordGameAction(gameId, enterType, actionCode, activityId);
                sendJson(exchange, 200, Map.of("success", true, "report", report));
            }
            case "RECORD_ROUND_OUTCOME" -> {
                String roundId = String.valueOf(req.getOrDefault("roundId", ""));
                int winningTargetId = asInt(req.get("winningTargetId"), 1);
                int countdownSec = asInt(req.get("countdownSec"), 15);
                boolean fromUpstream = Boolean.TRUE.equals(req.get("fromUpstreamAuthorized"));
                Map<String, Object> outcome = greedyService.recordRoundOutcome(roundId, winningTargetId, countdownSec, fromUpstream);
                sendJson(exchange, 200, Map.of("success", true, "outcome", outcome, "state", greedyService.getViewModelState()));
            }
            case "INGEST_GAME_PROGRESS" -> {
                PCS_QryGameProgressRes progRes = new PCS_QryGameProgressRes();
                progRes.setSeqId(asInt(req.get("seqId"), 1));
                progRes.setResCode(asInt(req.get("resCode"), 0));
                progRes.setGameStatus(asInt(req.get("gameStatus"), 0));
                progRes.setEntranceFee(asInt(req.get("entryFee"), 0));
                progRes.setPlayersNum(asInt(req.get("playersNum"), 0));
                progRes.setTotalPrize(asInt(req.get("totalPrize"), 0));
                progRes.setLeftTime(asInt(req.get("leftTime"), 0));
                progRes.setMaxPlayersNum(asInt(req.get("maxPlayersNum"), 10));
                progRes.setAnchorUid(asInt(req.get("anchorUid"), 0));
                progRes.setRoundId(String.valueOf(req.getOrDefault("roundId", "")));
                boolean fromUpstream = Boolean.TRUE.equals(req.get("fromUpstreamAuthorized"));
                Map<String, Object> state = greedyService.ingestGameProgressResponse(progRes, fromUpstream);
                sendJson(exchange, 200, Map.of("success", true, "state", state));
            }
            default -> sendJson(exchange, 400, Map.of("error", "UNKNOWN_ACTION", "action", action));
        }
    }

    private Map<String, Object> buildUnifiedAppState() {
        List<Map<String, Object>> accounts = new ArrayList<>();
        boolean anyLbs = false;
        boolean anyLinkd = false;
        boolean anyWallet = false;

        for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
            accounts.add(ctx.toMap());
            if (ctx.isLbsAuthenticated()) {
                anyLbs = true;
            }
            if (ctx.isLinkdAuthenticated()) {
                anyLinkd = true;
            }
            if (ctx.isWalletAuthorized()) {
                anyWallet = true;
            }
        }

        Map<String, Object> accountLoginPort = new LinkedHashMap<>();
        accountLoginPort.put("androidComponents", List.of(
                "sg.bigo.live.login.loginstate.LoginStateProvider",
                "sg.bigo.live.login.devicemgr.DeviceManagerViewModel",
                "sg.bigo.live.login.accountAuth.weblogin.WebLoginFragment"
        ));
        accountLoginPort.put("supportedProtocols", List.of(
                Map.of("class", "PCS_GetLoginDevReq", "uri", PCS_GetLoginDevReq.URI, "tier", "OFFLINE_TESTED"),
                Map.of("class", "PCS_GetLoginDevRes", "uri", PCS_GetLoginDevRes.URI, "tier", "OFFLINE_TESTED")
        ));
        accountLoginPort.put("accounts", accounts);
        accountLoginPort.put("accountCount", accounts.size());
        accountLoginPort.put("lbsAuthenticated", anyLbs);
        accountLoginPort.put("linkdAuthorized", anyLinkd);
        accountLoginPort.put("walletAuthorized", anyWallet);
        accountLoginPort.put("provenanceTier", anyLbs ? "AUTHORIZED_UPSTREAM_VERIFIED" : "IMPLEMENTED_LOCALLY");
        accountLoginPort.put("linkdProvenanceTier", anyLinkd ? "AUTHORIZED_UPSTREAM_VERIFIED" : "EXTERNAL_AUTHORIZATION_UNAVAILABLE");

        boolean unidbgAvailable = unidbgClient != null && unidbgClient.isAvailable();
        Map<String, Object> unidbgState = new LinkedHashMap<>();
        unidbgState.put("available", unidbgAvailable);
        unidbgState.put("provenanceTier", unidbgAvailable ? "OFFLINE_TESTED" : "IMPLEMENTED_LOCALLY");
        unidbgState.put("libraries", List.of("libexchangekey.so", "libencrypt.so", "libc++_shared.so"));
        unidbgState.put("hardwareDeviceTokenSubstitute", false);

        Map<String, Object> provenanceSummary = new LinkedHashMap<>();
        provenanceSummary.put("IMPLEMENTED_LOCALLY", List.of(
                "Java 21 ViewModels (LotteryToolsViewModelService, GreedyGamePortService, MobileAuthenticationService)",
                "YYBufferReader/YYBufferWriter Little-Endian Binary Marshalling",
                "Multi-Account Isolation & Session Vault"
        ));
        provenanceSummary.put("OFFLINE_TESTED", List.of(
                "PCS_RoomLotteryGetActListReq/Res (479727/479983)",
                "PCS_RoomLotteryGetRafflePopupReq/Res (336111/336367)",
                "PSC_NoCondRoomLotteryEndNfy (573167)",
                "PCS_QryPlayCenterCfgV6Req/Res (481007/481263)",
                "PCS_EnterGameReportReq/Res (600047/600303)",
                "PCS_GetLoginDevReq/Res (25833/26089)",
                "Unidbg ARM32 JNI SignUtil & TcpNativeExchangeKeyImpl"
        ));
        provenanceSummary.put("AUTHORIZED_UPSTREAM_VERIFIED", List.of(
                "Account Profile Identity (UID 1150076687 / Bigo ID 1149880388 / Lv.1)",
                "LBS Credential Acceptance (code=200)",
                "Live Room WebSocket Stream Connectivity"
        ));
        provenanceSummary.put("EXTERNAL_AUTHORIZATION_UNAVAILABLE", List.of(
                "Linkd Service Cookie Authorization (blocked upstream by 527 without hardware token)",
                "Private Spendable Wallet Balance (UNAVAILABLE)",
                "Authenticated Linkd Directory 479727/479983 Live Dispatch",
                "Authenticated Linkd Participation 336623/337391 Live Submission"
        ));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("version", "V58.0-JAVA-ANDROID-PORT");
        out.put("architecture", "Java 21 Application Core -> Node.js Gateway -> React Thin Presentation");
        out.put("accountLoginPort", accountLoginPort);
        out.put("fanLotteryPort", lotteryViewModel.getViewModelState());
        out.put("greedyGamePort", greedyService.getViewModelState());
        out.put("unidbgBridge", unidbgState);
        out.put("provenanceClassification", provenanceSummary);
        out.put("timestamp", System.currentTimeMillis());
        return out;
    }

    private static int asInt(Object val, int def) {
        if (val instanceof Number n) return n.intValue();
        if (val != null) {
            try { return Integer.parseInt(String.valueOf(val)); } catch (Exception ignored) {}
        }
        return def;
    }

    private static long asLong(Object val, long def) {
        if (val instanceof Number n) return n.longValue();
        if (val != null) {
            try { return Long.parseLong(String.valueOf(val)); } catch (Exception ignored) {}
        }
        return def;
    }
}
