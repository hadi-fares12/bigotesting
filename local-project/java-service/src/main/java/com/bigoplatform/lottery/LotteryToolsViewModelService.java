package com.bigoplatform.lottery;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.protocol.*;

import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Java 21 Application Port of Android Fan Group Lottery ViewModels & Dialog Controllers:
 * - sg.bigo.live.lotterytools.LotteryToolsListViewModel (e6l.java / LotteryToolsListViewModel$takeAward$1.java)
 * - sg.bigo.live.lotterytools.dialog.LotteryToolsListDialog
 * - sg.bigo.live.lotterytools.dialog.LotteryToolsJoinLotteryDialog (LotteryJoinCondView + LotteryToolsButtonView)
 * - sg.bigo.live.lotterytools.dialog.LotteryToolsRewardDialog
 *
 * Strictly zero Android framework dependencies (no android.view.View / androidx.fragment.app.Fragment).
 * Preserves 4-tier provenance classification:
 * - IMPLEMENTED_LOCALLY
 * - OFFLINE_TESTED
 * - AUTHORIZED_UPSTREAM_VERIFIED
 * - EXTERNAL_AUTHORIZATION_UNAVAILABLE
 */
public class LotteryToolsViewModelService {

    public enum ProvenanceTier {
        IMPLEMENTED_LOCALLY,
        OFFLINE_TESTED,
        AUTHORIZED_UPSTREAM_VERIFIED,
        EXTERNAL_AUTHORIZATION_UNAVAILABLE
    }

    private final LotteryService lotteryService;
    private final AccountCoordinator accountCoordinator;
    private final AtomicInteger seqGenerator = new AtomicInteger(70000);

    // Mirrors LotteryToolsListViewModel observable LiveData streams (C/f1212B, E/F, G/f1213H, J/L, M)
    private volatile boolean buttonVisible = false;
    private volatile String webUrl = "https://activity.bigo.tv/live/act/lottery_tools/rule.html";
    private volatile int activeCountdownSec = 0;

    // Keyed by actId -> decoded PCS_RoomLotteryGetRafflePopupRes state
    private final Map<String, RafflePopupViewState> rafflePopups = new ConcurrentHashMap<>();
    // Keyed by actId -> LotteryToolsRewardDialog state
    private final Map<String, RewardDialogViewState> rewardDialogs = new ConcurrentHashMap<>();
    // Keyed by actId -> no-cond lottery end notifications (URI 573167)
    private final Map<String, PSC_NoCondRoomLotteryEndNfy> noCondEndNotifications = new ConcurrentHashMap<>();

    public record RafflePopupViewState(
        PCS_RoomLotteryGetRafflePopupRes rawPopup,
        String joinCondViewLabel,
        boolean conditionCompleted,
        String buttonViewState,
        String buttonViewText,
        ProvenanceTier provenanceTier,
        long updatedAtEpochMs
    ) {
        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("androidComponent", "sg.bigo.live.lotterytools.dialog.LotteryToolsJoinLotteryDialog");
            map.put("condViewComponent", "sg.bigo.live.lotterytools.view.LotteryJoinCondView");
            map.put("buttonViewComponent", "sg.bigo.live.lotterytools.view.LotteryToolsButtonView");
            map.put("popup", rawPopup.toMap());
            map.put("joinCondViewLabel", joinCondViewLabel);
            map.put("conditionCompleted", conditionCompleted);
            map.put("buttonViewState", buttonViewState);
            map.put("buttonViewText", buttonViewText);
            map.put("provenanceTier", provenanceTier.name());
            map.put("updatedAtEpochMs", updatedAtEpochMs);
            return map;
        }
    }

    public record RewardDialogViewState(
        String actId,
        int dialogMode,      // 1 = WON_REWARD, 2 = MISSED_DRAW, 3 = NOT_DRAWN
        int prizeType,       // 1 = Beans, 2 = Diamonds, 3 = SelfDefinePrize
        int prizeAmount,
        String selfDefinePrize,
        int participantCount,
        String sponsorNickname,
        String sponsorIcon,
        boolean awardClaimed,
        int takeAwardResCode,
        ProvenanceTier provenanceTier,
        long timestampEpochMs
    ) {
        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("androidComponent", "sg.bigo.live.lotterytools.dialog.LotteryToolsRewardDialog");
            map.put("actId", actId);
            map.put("dialogMode", dialogMode);
            map.put("dialogModeLabel", switch (dialogMode) {
                case 1 -> "WON_REWARD";
                case 2 -> "MISSED_DRAW";
                case 3 -> "NOT_DRAWN";
                default -> "UNKNOWN";
            });
            map.put("prizeType", prizeType);
            map.put("prizeTypeName", switch (prizeType) {
                case 1 -> "Beans";
                case 2 -> "Diamonds";
                case 3 -> "SelfDefinePrize";
                default -> "Unknown";
            });
            map.put("prizeAmount", prizeAmount);
            map.put("selfDefinePrize", selfDefinePrize);
            map.put("participantCount", participantCount);
            map.put("sponsorNickname", sponsorNickname);
            map.put("sponsorIcon", sponsorIcon);
            map.put("awardClaimed", awardClaimed);
            map.put("takeAwardResCode", takeAwardResCode);
            map.put("provenanceTier", provenanceTier.name());
            map.put("timestampEpochMs", timestampEpochMs);
            return map;
        }
    }

    public LotteryToolsViewModelService(LotteryService lotteryService, AccountCoordinator accountCoordinator) {
        this.lotteryService = lotteryService;
        this.accountCoordinator = accountCoordinator;
    }

    /**
     * Mirrors LotteryToolsListViewModel.p(int uid) in e6l.java:
     * Updates observable directory state from PCS_RoomLotteryGetActListRes (URI 479983).
     */
    public Map<String, Object> onActListResponse(PCS_RoomLotteryGetActListRes res, boolean fromUpstreamAuthorizedLinkd) {
        if (res != null && (res.getResCode() == 0 || res.getResCode() == 200)) {
            this.buttonVisible = res.getButtonVisible() == 1;
            if (res.getWebUrl() != null && !res.getWebUrl().isBlank()) {
                this.webUrl = res.getWebUrl();
            }
            if (fromUpstreamAuthorizedLinkd) {
                lotteryService.ingestDirectoryResponse(res, "AUTHORIZED_UPSTREAM_LINKD_479983");
            }
        }
        return getViewModelState();
    }

    /**
     * Mirrors LotteryToolsJoinLotteryDialog + LotteryJoinCondView + LotteryToolsButtonView
     * when PCS_RoomLotteryGetRafflePopupRes (URI 336367) is received.
     */
    public RafflePopupViewState ingestRafflePopupResponse(PCS_RoomLotteryGetRafflePopupRes res, boolean fromUpstreamAuthorized) {
        String condLabel = switch (res.getCond()) {
            case 1 -> "Send Required Gift (giftId=" + res.getGiftId() + ")";
            case 2 -> "Share Livestream Room";
            case 3 -> "Send Passkey in Room Chat: " + (res.getContent().isBlank() ? "(any)" : res.getContent());
            case 4 -> "Available after countdown";
            default -> "No Condition Required";
        };

        boolean condDone = res.getCond() == 0;
        if (!condDone && res.getCondFinish() != null && !res.getCondFinish().isEmpty()) {
            condDone = res.getCondFinish().values().stream().allMatch(v -> v != null && v == 1);
        }

        String btnState;
        String btnText;
        if (res.getIsInBlackList() != 0) {
            btnState = "BLACKLISTED";
            btnText = "Restricted by Broadcaster";
        } else if (res.getRefuseParticipateType() != 0) {
            btnState = "REFUSED_BY_CONDITION";
            btnText = "Not Eligible (refuseType=" + res.getRefuseParticipateType() + ")";
        } else if (res.getDrawCountdown() <= 0 && res.getEndLotteryCountdown() <= 0) {
            btnState = "ENDED";
            btnText = "Lottery Ended";
        } else if (condDone) {
            btnState = "AWAITING_DRAW";
            btnText = "Condition Met - Waiting for Draw (" + res.getDrawCountdown() + "s)";
        } else {
            btnState = "ACTION_REQUIRED";
            btnText = switch (res.getCond()) {
                case 1 -> "Send Gift & Join";
                case 2 -> "Share Room & Join";
                case 3 -> "Send Passkey & Join";
                case 4 -> res.getDrawCountdown() > 0 ? ("Receive (" + res.getDrawCountdown() + "s)") : "Receive";
                default -> "Join Lottery";
            };
        }

        this.activeCountdownSec = Math.max(res.getDrawCountdown(), res.getEndLotteryCountdown());
        ProvenanceTier tier = fromUpstreamAuthorized
                ? ProvenanceTier.AUTHORIZED_UPSTREAM_VERIFIED
                : ProvenanceTier.OFFLINE_TESTED;

        RafflePopupViewState state = new RafflePopupViewState(
                res,
                condLabel,
                condDone,
                btnState,
                btnText,
                tier,
                System.currentTimeMillis()
        );
        String key = (res.getActId() != null && !res.getActId().isBlank())
                ? res.getActId()
                : "room_" + res.getRoomId();
        rafflePopups.put(key, state);
        return state;
    }

    /**
     * Mirrors LotteryToolsListViewModel$takeAward$1.java:
     * Sends PCS_GetRoomLotteryReq (URI 337391) -> evaluates PCS_GetRoomLotteryRes (URI 337647).
     * ResCode 0 or 200 -> true (award claimed).
     * ResError 201 or 500 -> false (rejected/expired).
     */
    public RewardDialogViewState evaluateTakeAwardResponse(
            String actId,
            int dialogMode,
            int prizeType,
            int prizeAmount,
            String selfDefinePrize,
            int participantCount,
            String sponsorNickname,
            String sponsorIcon,
            int resCode,
            boolean fromUpstreamAuthorized
    ) {
        boolean claimed = (resCode == 0 || resCode == 200) && dialogMode == 1;
        ProvenanceTier tier = fromUpstreamAuthorized
                ? ProvenanceTier.AUTHORIZED_UPSTREAM_VERIFIED
                : ProvenanceTier.OFFLINE_TESTED;

        RewardDialogViewState rewardState = new RewardDialogViewState(
                actId != null ? actId : "",
                dialogMode,
                prizeType,
                prizeAmount,
                selfDefinePrize != null ? selfDefinePrize : "",
                participantCount,
                sponsorNickname != null ? sponsorNickname : "",
                sponsorIcon != null ? sponsorIcon : "",
                claimed,
                resCode,
                tier,
                System.currentTimeMillis()
        );
        if (actId != null && !actId.isBlank()) {
            rewardDialogs.put(actId, rewardState);
        }
        return rewardState;
    }

    /**
     * Mirrors PSC_NoCondRoomLotteryEndNfy (URI 573167) handling.
     */
    public Map<String, Object> onNoCondLotteryEndNotify(PSC_NoCondRoomLotteryEndNfy nfy, boolean fromUpstreamAuthorized) {
        if (nfy != null && nfy.getActId() != null && !nfy.getActId().isBlank()) {
            noCondEndNotifications.put(nfy.getActId(), nfy);
        }
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("notification", nfy != null ? nfy.toMap() : Map.of());
        res.put("provenanceTier", (fromUpstreamAuthorized
                ? ProvenanceTier.AUTHORIZED_UPSTREAM_VERIFIED
                : ProvenanceTier.OFFLINE_TESTED).name());
        return res;
    }

    /**
     * Builds a binary PCS_RoomLotteryGetRafflePopupReq (URI 336111) packet.
     */
    public PCS_RoomLotteryGetRafflePopupReq buildRafflePopupRequest(int anchorUid, long roomId, int roomType) {
        return new PCS_RoomLotteryGetRafflePopupReq(
                seqGenerator.incrementAndGet(),
                anchorUid,
                roomId,
                2,
                roomType
        );
    }

    /**
     * Returns the complete Java-first ViewModel state for React presentation.
     */
    public Map<String, Object> getViewModelState() {
        boolean hasLinkd = false;
        boolean hasLbs = false;
        for (AccountContext ctx : accountCoordinator.getAllAccounts()) {
            if (ctx.isLinkdAuthenticated()) hasLinkd = true;
            if (ctx.isLbsAuthenticated()) {
                hasLbs = true;
            }
        }

        List<LotteryService.VerifiedLotteryEvent> activeEvents = lotteryService.getActiveLotteries();
        List<Map<String, Object>> actListMaps = new ArrayList<>();
        for (LotteryService.VerifiedLotteryEvent evt : activeEvents) {
            actListMaps.add(evt.toMap());
        }

        ProvenanceTier liveDiscoveryTier;
        if (!activeEvents.isEmpty()) {
            liveDiscoveryTier = ProvenanceTier.AUTHORIZED_UPSTREAM_VERIFIED;
        } else if (hasLinkd) {
            liveDiscoveryTier = ProvenanceTier.AUTHORIZED_UPSTREAM_VERIFIED;
        } else {
            liveDiscoveryTier = ProvenanceTier.EXTERNAL_AUTHORIZATION_UNAVAILABLE;
        }

        Map<String, Object> vm = new LinkedHashMap<>();
        vm.put("androidViewModelClass", "sg.bigo.live.lotterytools.LotteryToolsListViewModel");
        vm.put("androidDialogClasses", List.of(
                "sg.bigo.live.lotterytools.dialog.LotteryToolsListDialog",
                "sg.bigo.live.lotterytools.dialog.LotteryToolsJoinLotteryDialog",
                "sg.bigo.live.lotterytools.dialog.LotteryToolsRewardDialog"
        ));
        vm.put("supportedProtocols", List.of(
                Map.of("class", "PCS_RoomLotteryGetActListReq", "uri", 479727, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_RoomLotteryGetActListRes", "uri", 479983, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_RoomLotteryGetRafflePopupReq", "uri", 336111, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_RoomLotteryGetRafflePopupRes", "uri", 336367, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_RoomLotteryFinishCondReq", "uri", 336623, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_RoomLotteryFinishCondRes", "uri", 336879, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_GetRoomLotteryReq", "uri", 337391, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PCS_GetRoomLotteryRes", "uri", 337647, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PSC_RoomLotteryStartNotify", "uri", 335855, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PSC_RoomLotteryPrizeNotify", "uri", 337135, "tier", ProvenanceTier.OFFLINE_TESTED.name()),
                Map.of("class", "PSC_NoCondRoomLotteryEndNfy", "uri", 573167, "tier", ProvenanceTier.OFFLINE_TESTED.name())
        ));
        vm.put("actList", actListMaps);
        vm.put("actListCount", actListMaps.size());
        vm.put("buttonVisible", buttonVisible);
        vm.put("webUrl", webUrl);
        vm.put("activeCountdownSec", activeCountdownSec);
        vm.put("directoryLifecycleState", lotteryService.getDirectoryState().name());
        vm.put("lbsAuthenticated", hasLbs);
        vm.put("linkdAuthorized", hasLinkd);
        vm.put("liveDiscoveryProvenanceTier", liveDiscoveryTier.name());
        vm.put("localImplementationProvenanceTier", ProvenanceTier.OFFLINE_TESTED.name());

        List<Map<String, Object>> popupList = new ArrayList<>();
        for (RafflePopupViewState p : rafflePopups.values()) {
            popupList.add(p.toMap());
        }
        vm.put("rafflePopups", popupList);

        List<Map<String, Object>> rewardList = new ArrayList<>();
        for (RewardDialogViewState r : rewardDialogs.values()) {
            rewardList.add(r.toMap());
        }
        vm.put("rewardDialogs", rewardList);

        List<Map<String, Object>> noCondList = new ArrayList<>();
        for (PSC_NoCondRoomLotteryEndNfy n : noCondEndNotifications.values()) {
            noCondList.add(n.toMap());
        }
        vm.put("noCondEndNotifications", noCondList);

        return vm;
    }
}
