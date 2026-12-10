package com.bigoplatform.greedy;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.protocol.*;

import java.util.*;
import java.util.concurrent.ConcurrentLinkedDeque;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Java 21 Application Port of Android PlayCenter & Greedy Game (Big Winner) Controllers:
 * - sg.bigo.live.playcenter.PlayCenterViewModel (fetchEntranceData -> PCS_QryPlayCenterCfgV6Req/Res)
 * - sg.bigo.live.protocol.room.playcenter.EntranceInfoV6
 * - sg.bigo.live.playcenter.proto.PCS_EnterGameReportReq (URI 600047) & PCS_EnterGameReportRes (URI 600303)
 * - sg.bigo.live.playcenter.WebGameReporter (reportId 015485901)
 * - Greedy Game 8-Target Wheel Round Lifecycle, Countdown & Statistical Analytics Engine
 *
 * Strictly distinguishes:
 * - IMPLEMENTED_LOCALLY
 * - OFFLINE_TESTED
 * - AUTHORIZED_UPSTREAM_VERIFIED
 * - EXTERNAL_AUTHORIZATION_UNAVAILABLE
 */
public class GreedyGamePortService {

    public enum RoundState {
        UPSTREAM_STREAM_UNAVAILABLE,
        BETTING_OPEN,
        BETTING_LOCKED,
        WHEEL_SPINNING,
        RESULT_SETTLED
    }

    public enum OutcomeProvenance {
        AUTHORIZED_UPSTREAM_VERIFIED,
        OFFLINE_TESTED_PAYLOAD,
        LOCAL_STATISTICAL_CALCULATION,
        EXTERNAL_AUTHORIZATION_UNAVAILABLE
    }

    public static final String WEB_GAME_REPORT_ID = "015485901";

    private final AccountCoordinator accountCoordinator;
    private final AtomicInteger seqGenerator = new AtomicInteger(90000);

    private volatile RoundState currentRoundState = RoundState.UPSTREAM_STREAM_UNAVAILABLE;
    private volatile int roundCountdownSec = 0;
    private volatile String currentRoundId = "";
    private volatile Integer lastWinningTargetId = null;
    private volatile OutcomeProvenance lastOutcomeProvenance = OutcomeProvenance.EXTERNAL_AUTHORIZATION_UNAVAILABLE;
    private volatile long lastSuccessfulUpdateEpochMs = 0L;
    private volatile boolean playCenterUpstreamVerified = false;
    private volatile boolean gameProgressUpstreamVerified = false;
    private volatile PCS_QryPlayCenterCfgV6Res lastPlayCenterCfgRes = null;
    private volatile PCS_QryGameProgressRes lastGameProgressRes = null;

    private final List<EntranceInfoV6> configuredEntrances = Collections.synchronizedList(new ArrayList<>());
    private final Deque<Map<String, Object>> roundHistory = new ConcurrentLinkedDeque<>();
    private final Deque<Map<String, Object>> webGameReports = new ConcurrentLinkedDeque<>();
    private final List<Integer> publishedTargetHistory = Collections.synchronizedList(new ArrayList<>());

    public GreedyGamePortService(AccountCoordinator accountCoordinator) {
        this.accountCoordinator = accountCoordinator;
        // Initialize default APK PlayCenter entrance definition for Big Winner / Greedy Game
        configuredEntrances.add(new EntranceInfoV6(
                "https://static-web.bigolive.tv/as/bigo-static/playcenter/greedy_icon.png",
                BigWinnerConfig.H5_ENTRY_URL,
                BigWinnerConfig.ACTIVITY_ID,
                BigWinnerConfig.GAME_NAME,
                1,
                "bigolive://web?url=" + BigWinnerConfig.H5_ENTRY_URL,
                1
        ));

        // Strictly zero fabricated seed outcomes or synthetic round tickers in V104 NO-FAKE mode.
    }

    /**
     * Mirrors PlayCenterViewModel$fetchEntranceData$1.java:
     * Builds PCS_QryPlayCenterCfgV6Req (URI 481007, version=33).
     */
    public PCS_QryPlayCenterCfgV6Req buildPlayCenterConfigRequest(int uid, int anchorUid, short roomType) {
        PCS_QryPlayCenterCfgV6Req req = new PCS_QryPlayCenterCfgV6Req();
        req.setSeqId(seqGenerator.incrementAndGet());
        req.setUid(uid);
        req.setRoleType((byte) 0);
        req.setVersion(33);
        req.setFlag((byte) 1);
        req.setRoomtype(roomType);
        req.setAnchorUid(anchorUid);
        req.setIsPrivate((byte) 0);
        req.setCliVer(2956);
        req.setPlat(0);
        req.setAbFlag((byte) 1);
        req.setClientVersion("6.55.2");
        req.getOthers().put("country", "US");
        req.getOthers().put("lang", "en");
        return req;
    }

    /**
     * Ingests a decoded PCS_QryPlayCenterCfgV6Res (URI 481263) response.
     */
    public Map<String, Object> ingestPlayCenterConfigResponse(PCS_QryPlayCenterCfgV6Res res, boolean fromUpstreamAuthorized) {
        if (res != null && (res.getResCode() == 0 || res.getResCode() == 200)) {
            this.lastPlayCenterCfgRes = res;
            if (fromUpstreamAuthorized) {
                this.playCenterUpstreamVerified = true;
                this.lastSuccessfulUpdateEpochMs = System.currentTimeMillis();
            }
            if (res.getEntrances() != null && !res.getEntrances().isEmpty()) {
                synchronized (configuredEntrances) {
                    configuredEntrances.clear();
                    configuredEntrances.addAll(res.getEntrances());
                }
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("response", res != null ? res.toMap() : Map.of());
        out.put("provenanceTier", fromUpstreamAuthorized ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED");
        return out;
    }

    /**
     * Ingests a decoded PCS_QryGameProgressRes (URI 500719) response from sg.bigo.live.component.bigwinner.BigWinnerViewModel.
     */
    public Map<String, Object> ingestGameProgressResponse(PCS_QryGameProgressRes res, boolean fromUpstreamAuthorized) {
        if (res != null) {
            this.lastGameProgressRes = res;
            if (fromUpstreamAuthorized && (res.getResCode() == 0 || res.getResCode() == 200)) {
                this.gameProgressUpstreamVerified = true;
                this.lastSuccessfulUpdateEpochMs = System.currentTimeMillis();
                if (res.getGameId() != null && !res.getGameId().isBlank()) {
                    this.currentRoundId = res.getGameId() + (res.getRound() > 0 ? ("_r" + res.getRound()) : "");
                }
                if (res.getSecondsLeft() > 0) {
                    this.roundCountdownSec = res.getSecondsLeft();
                }
                if (res.getGameStatus() == 1) {
                    this.currentRoundState = RoundState.BETTING_OPEN;
                } else if (res.getGameStatus() == 2) {
                    this.currentRoundState = RoundState.WHEEL_SPINNING;
                } else if (res.getGameStatus() == 3) {
                    this.currentRoundState = RoundState.RESULT_SETTLED;
                }
            }
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("response", res != null ? res.toMap() : Map.of());
        out.put("provenanceTier", fromUpstreamAuthorized ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED");
        return out;
    }

    /**
     * Mirrors PCS_EnterGameReportReq (URI 600047) + WebGameReporter (015485901).
     */
    public Map<String, Object> recordGameAction(String gameId, int enterType, String actionCode, String activityId) {
        PCS_EnterGameReportReq req = new PCS_EnterGameReportReq(
                seqGenerator.incrementAndGet(),
                gameId != null && !gameId.isBlank() ? gameId : "greedy_big_winner",
                enterType
        );
        byte[] framed = req.toFramedPacket();

        String actionLabel = switch (actionCode != null ? actionCode : "0") {
            case "0" -> "ACTION_OPEN_WEB_GAME";
            case "1" -> "ACTION_CLICK_CLOSE";
            case "2" -> "ACTION_CLICK_FULL_SCREEN";
            case "3" -> "ACTION_CLICK_DRAG";
            case "4" -> "ACTION_SWITCH_FLOAT_WINDOW";
            case "5" -> "ACTION_CLICK_FLOAT_WINDOW";
            default -> "ACTION_UNKNOWN";
        };

        Map<String, Object> report = new LinkedHashMap<>();
        report.put("reportId", WEB_GAME_REPORT_ID);
        report.put("androidReporterClass", "sg.bigo.live.playcenter.WebGameReporter");
        report.put("enterGameReportUri", PCS_EnterGameReportReq.URI);
        report.put("seqId", req.getSeqId());
        report.put("gameId", req.getGameId());
        report.put("type", req.getType());
        report.put("actionCode", actionCode != null ? actionCode : "0");
        report.put("actionLabel", actionLabel);
        report.put("activityId", activityId != null ? activityId : String.valueOf(BigWinnerConfig.ACTIVITY_ID));
        report.put("framedByteLength", framed.length);
        report.put("timestampEpochMs", System.currentTimeMillis());
        report.put("provenanceTier", "OFFLINE_TESTED");

        webGameReports.addFirst(report);
        while (webGameReports.size() > 50) {
            webGameReports.removeLast();
        }
        return report;
    }

    /**
     * Records a round state or settled outcome while strictly preserving provenance:
     * - Upstream authorized feed -> AUTHORIZED_UPSTREAM_VERIFIED
     * - Offline protocol decode test -> OFFLINE_TESTED_PAYLOAD
     */
    public Map<String, Object> recordRoundOutcome(
            String roundId,
            int winningTargetId,
            int countdownSec,
            boolean fromUpstreamAuthorized
    ) {
        BigWinnerConfig.GameTarget target = BigWinnerConfig.getTarget(winningTargetId);
        if (target == null) {
            throw new IllegalArgumentException("Invalid Greedy Game targetId (must be 1..8): " + winningTargetId);
        }

        OutcomeProvenance prov = fromUpstreamAuthorized
                ? OutcomeProvenance.AUTHORIZED_UPSTREAM_VERIFIED
                : OutcomeProvenance.OFFLINE_TESTED_PAYLOAD;

        this.currentRoundId = roundId != null && !roundId.isBlank() ? roundId : "round_" + System.currentTimeMillis();
        this.lastWinningTargetId = winningTargetId;
        this.roundCountdownSec = Math.max(0, countdownSec);
        this.currentRoundState = RoundState.RESULT_SETTLED;
        this.lastOutcomeProvenance = prov;

        publishedTargetHistory.add(winningTargetId);

        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("roundId", this.currentRoundId);
        entry.put("winningTargetId", winningTargetId);
        entry.put("targetName", target.name());
        entry.put("multiplier", target.multiplier());
        entry.put("provenance", prov.name());
        entry.put("upstreamVerified", fromUpstreamAuthorized);
        entry.put("settledAtEpochMs", System.currentTimeMillis());

        roundHistory.addFirst(entry);
        while (roundHistory.size() > 100) {
            roundHistory.removeLast();
        }
        return entry;
    }

    /**
     * Returns the complete Java-first PlayCenter & Greedy Game state for React presentation.
     */
    public Map<String, Object> getViewModelState() {
        boolean hasLinkd = false;
        for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
            if (ctx.isLinkdAuthenticated()) {
                hasLinkd = true;
                break;
            }
        }

        List<Map<String, Object>> entrancesList = new ArrayList<>();
        synchronized (configuredEntrances) {
            for (EntranceInfoV6 e : configuredEntrances) {
                entrancesList.add(e.toMap());
            }
        }

        List<Integer> histSnapshot;
        synchronized (publishedTargetHistory) {
            histSnapshot = new ArrayList<>(publishedTargetHistory);
        }
        GreedyAnalyticsEngine.AnalyticsResult analytics = GreedyAnalyticsEngine.analyzeHistoricalOutcomes(histSnapshot);

        List<Map<String, Object>> availableChoices = new ArrayList<>();
        for (BigWinnerConfig.GameTarget t : BigWinnerConfig.TARGETS) {
            availableChoices.add(t.toMap());
        }

        Map<String, Object> verifiedResult = null;
        for (Map<String, Object> h : roundHistory) {
            if (Boolean.TRUE.equals(h.get("upstreamVerified"))) {
                verifiedResult = h;
                break;
            }
        }

        String sourceStatus;
        if (playCenterUpstreamVerified || gameProgressUpstreamVerified) {
            sourceStatus = "AUTHORIZED_UPSTREAM_PLAYCENTER_VERIFIED";
        } else if (hasLinkd) {
            sourceStatus = "LINKD_AUTHORIZED_H5_WEBVIEW_SIGNWEB_REQUIRED";
        } else {
            sourceStatus = "EXTERNAL_AUTHORIZATION_UNAVAILABLE";
        }

        String lastUpdateIso = lastSuccessfulUpdateEpochMs > 0
                ? java.time.Instant.ofEpochMilli(lastSuccessfulUpdateEpochMs).toString()
                : null;

        Map<String, Object> state = new LinkedHashMap<>();
        state.put("androidViewModelClass", "sg.bigo.live.playcenter.PlayCenterViewModel");
        state.put("bigWinnerViewModelClass", "sg.bigo.live.component.bigwinner.BigWinnerViewModel");
        state.put("androidReporterClass", "sg.bigo.live.playcenter.WebGameReporter");
        state.put("supportedProtocols", List.of(
                Map.of("class", "PCS_QryPlayCenterCfgV6Req", "uri", PCS_QryPlayCenterCfgV6Req.URI, "tier", playCenterUpstreamVerified ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED"),
                Map.of("class", "PCS_QryPlayCenterCfgV6Res", "uri", PCS_QryPlayCenterCfgV6Res.URI, "tier", playCenterUpstreamVerified ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED"),
                Map.of("class", "EntranceInfoV6", "uri", 0, "tier", playCenterUpstreamVerified ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED"),
                Map.of("class", "PCS_QryGameProgressReq", "uri", PCS_QryGameProgressReq.URI, "tier", gameProgressUpstreamVerified ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED"),
                Map.of("class", "PCS_QryGameProgressRes", "uri", PCS_QryGameProgressRes.URI, "tier", gameProgressUpstreamVerified ? "AUTHORIZED_UPSTREAM_VERIFIED" : "OFFLINE_TESTED"),
                Map.of("class", "PCS_EnterGameReportReq", "uri", PCS_EnterGameReportReq.URI, "tier", "OFFLINE_TESTED"),
                Map.of("class", "PCS_EnterGameReportRes", "uri", PCS_EnterGameReportRes.URI, "tier", "OFFLINE_TESTED")
        ));
        state.put("gameMetadata", BigWinnerConfig.getGameMetadata());
        state.put("availableChoices", availableChoices);
        state.put("playCenterEntrances", entrancesList);
        state.put("playCenterUpstreamVerified", playCenterUpstreamVerified);
        state.put("gameProgressUpstreamVerified", gameProgressUpstreamVerified);
        state.put("bigWinnerProgress", lastGameProgressRes != null ? lastGameProgressRes.toMap() : null);
        state.put("roundState", currentRoundState.name());
        state.put("gameState", currentRoundState.name());
        state.put("roundCountdownSec", roundCountdownSec);
        state.put("countdown", roundCountdownSec);
        state.put("currentRoundId", currentRoundId != null && !currentRoundId.isBlank() ? currentRoundId : "AWAITING_ACTIVE_ROUND");
        state.put("lastWinningTargetId", lastWinningTargetId);
        state.put("verifiedGameResult", verifiedResult);
        state.put("lastOutcomeProvenance", lastOutcomeProvenance.name());
        state.put("linkdAuthorized", hasLinkd);
        state.put("sourceStatus", sourceStatus);
        state.put("lastSuccessfulUpdate", lastUpdateIso);
        state.put("lastSuccessfulUpdateEpochMs", lastSuccessfulUpdateEpochMs);
        state.put("liveFeedProvenanceTier", (playCenterUpstreamVerified || gameProgressUpstreamVerified || hasLinkd) ? "AUTHORIZED_UPSTREAM_VERIFIED" : "EXTERNAL_AUTHORIZATION_UNAVAILABLE");
        state.put("localEngineProvenanceTier", "OFFLINE_TESTED");
        state.put("roundHistory", new ArrayList<>(roundHistory));
        state.put("resultHistory", new ArrayList<>(roundHistory));
        state.put("webGameReports", new ArrayList<>(webGameReports));
        state.put("analytics", analytics.toMap());
        state.put("analyticsProvenance", "LOCAL_STATISTICAL_CALCULATION");

        return state;
    }
}
