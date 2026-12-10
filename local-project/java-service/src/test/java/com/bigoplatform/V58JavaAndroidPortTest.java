package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AuthenticationState;
import com.bigoplatform.greedy.GreedyGamePortService;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryToolsViewModelService;
import com.bigoplatform.protocol.*;

import java.util.List;
import java.util.Map;

/**
 * V58 Regression Suite: Java-First Android Application Port Verification
 * Tests:
 * 1. PCS_RoomLotteryGetRafflePopupReq (URI 336111) & PCS_RoomLotteryGetRafflePopupRes (URI 336367) binary round-trip
 * 2. PSC_NoCondRoomLotteryEndNfy (URI 573167) binary round-trip
 * 3. LotteryToolsViewModelService (LotteryToolsListViewModel, LotteryToolsJoinLotteryDialog, LotteryToolsRewardDialog)
 * 4. PCS_QryPlayCenterCfgV6Req (URI 481007) & PCS_QryPlayCenterCfgV6Res (URI 481263) + EntranceInfoV6 round-trip
 * 5. PCS_EnterGameReportReq (URI 600047), PCS_EnterGameReportRes (URI 600303) & WebGameReporter (015485901)
 * 6. GreedyGamePortService round outcome recording & provenance separation
 * 7. PCS_GetLoginDevReq (URI 25833) & PCS_GetLoginDevRes (URI 26089) + DeviceInfo binary round-trip
 * 8. V50-V57 Defect Regressions (Wallet UNAVAILABLE, LBS vs Linkd separation, Nonexistent Lottery Rejection)
 */
public class V58JavaAndroidPortTest {

    public void testRafflePopupReqAndResBinaryRoundTrip() {
        PCS_RoomLotteryGetRafflePopupReq req = new PCS_RoomLotteryGetRafflePopupReq(7001, 55667788, 7590297553874810040L, 2, 1);
        byte[] reqBytes = req.marshall();
        PCS_RoomLotteryGetRafflePopupReq decodedReq = PCS_RoomLotteryGetRafflePopupReq.unmarshall(new YYBufferReader(reqBytes));

        assert decodedReq.getSeqId() == 7001 : "Expected seqId 7001";
        assert decodedReq.getAnchorUid() == 55667788 : "Expected anchorUid 55667788";
        assert decodedReq.getRoomId() == 7590297553874810040L : "Expected roomId 7590297553874810040L";
        assert decodedReq.getVersion() == 2 : "Expected version 2";
        assert decodedReq.getRoomType() == 1 : "Expected roomType 1";

        PCS_RoomLotteryGetRafflePopupRes res = new PCS_RoomLotteryGetRafflePopupRes();
        res.setSeqId(7001);
        res.setResCode(200);
        res.setCond(3);
        res.setGiftId(105);
        res.setPrize(2);
        res.setPrizeNum(500);
        res.setPrizePersonNum(10);
        res.setDrawCountdown(120);
        res.setSponsor(55667788);
        res.setRoomId(7590297553874810040L);
        res.setNickName("AnchorStar");
        res.setIcon("https://esx.bigo.sg/live/icon.jpg");
        res.setActId("act_336367_real");
        res.setContent("LUCKY888");
        res.setSelfDefinePrize("");
        res.getCondFinish().put("follow", (byte) 1);
        res.getCondFinish().put("passkey", (byte) 0);
        res.setMeetCondNum(42);
        res.setRefuseParticipateType((byte) 0);
        res.setIsInBlackList(0);
        res.setLink("https://activity.bigo.tv/live/act/lottery");
        res.setEndLotteryCountdown(180);
        res.setJoinType(1);
        res.setRemindGetAwardUrl("https://activity.bigo.tv/award");

        byte[] resBytes = res.marshall();
        PCS_RoomLotteryGetRafflePopupRes decodedRes = PCS_RoomLotteryGetRafflePopupRes.unmarshall(new YYBufferReader(resBytes));

        assert decodedRes.getSeqId() == 7001 : "Expected seqId 7001";
        assert decodedRes.getResCode() == 200 : "Expected resCode 200";
        assert decodedRes.getCond() == 3 : "Expected cond 3";
        assert decodedRes.getPrize() == 2 : "Expected prize 2 (Diamonds)";
        assert decodedRes.getPrizeNum() == 500 : "Expected prizeNum 500";
        assert "act_336367_real".equals(decodedRes.getActId()) : "Expected actId act_336367_real";
        assert "LUCKY888".equals(decodedRes.getContent()) : "Expected content LUCKY888";
        assert decodedRes.getCondFinish().get("follow") == 1 : "Expected follow=1";
        assert decodedRes.getCondFinish().get("passkey") == 0 : "Expected passkey=0";
        assert decodedRes.getEndLotteryCountdown() == 180 : "Expected endLotteryCountdown 180";
    }

    public void testNoCondRoomLotteryEndNfyRoundTrip() {
        PSC_NoCondRoomLotteryEndNfy nfy = new PSC_NoCondRoomLotteryEndNfy(8812, 0, 1, "act_nocond_573167");
        byte[] bytes = nfy.marshall();
        PSC_NoCondRoomLotteryEndNfy decoded = PSC_NoCondRoomLotteryEndNfy.unmarshall(new YYBufferReader(bytes));

        assert decoded.getSeqId() == 8812 : "Expected seqId 8812";
        assert decoded.getResCode() == 0 : "Expected resCode 0";
        assert decoded.getPrizeType() == 1 : "Expected prizeType 1";
        assert "act_nocond_573167".equals(decoded.getActId()) : "Expected actId act_nocond_573167";
    }

    public void testLotteryToolsViewModelServiceDialogStatesAndTakeAward() {
        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(4);
        LotteryToolsViewModelService vmService = new LotteryToolsViewModelService(lotteryService, coordinator);

        PCS_RoomLotteryGetRafflePopupRes popup = new PCS_RoomLotteryGetRafflePopupRes();
        popup.setActId("act_join_test_1");
        popup.setRoomId(900100200L);
        popup.setCond(3);
        popup.setContent("WIN2026");
        popup.setDrawCountdown(90);
        popup.getCondFinish().put("passkey", (byte) 0);

        var popupState = vmService.ingestRafflePopupResponse(popup, false);
        assert !popupState.conditionCompleted() : "Condition should be incomplete when passkey=0";
        assert "ACTION_REQUIRED".equals(popupState.buttonViewState()) : "Expected ACTION_REQUIRED";
        assert popupState.provenanceTier() == LotteryToolsViewModelService.ProvenanceTier.OFFLINE_TESTED;

        // Complete condition
        popup.getCondFinish().put("passkey", (byte) 1);
        var completedState = vmService.ingestRafflePopupResponse(popup, false);
        assert completedState.conditionCompleted() : "Condition should be complete when passkey=1";
        assert "AWAITING_DRAW".equals(completedState.buttonViewState()) : "Expected AWAITING_DRAW";

        // Test LotteryToolsRewardDialog takeAward (resCode 200 vs 201/500)
        var wonDialog = vmService.evaluateTakeAwardResponse(
                "act_join_test_1", 1, 2, 250, "", 128, "HostA", "", 200, false
        );
        assert wonDialog.awardClaimed() : "ResCode 200 with mode 1 should mark awardClaimed=true";
        assert "Diamonds".equals(wonDialog.toMap().get("prizeTypeName")) : "PrizeType 2 should be Diamonds";

        var rejectedDialog = vmService.evaluateTakeAwardResponse(
                "act_join_test_2", 1, 1, 100, "", 64, "HostB", "", 201, false
        );
        assert !rejectedDialog.awardClaimed() : "ResError 201 should mark awardClaimed=false";
    }

    public void testPlayCenterAndEnterGameReportProtocols() {
        AccountCoordinator coordinator = new AccountCoordinator(4);
        GreedyGamePortService greedyService = new GreedyGamePortService(coordinator);

        PCS_QryPlayCenterCfgV6Req cfgReq = greedyService.buildPlayCenterConfigRequest(1150076687, 99887766, (short) 0);
        byte[] reqBytes = cfgReq.marshall();
        PCS_QryPlayCenterCfgV6Req decodedReq = PCS_QryPlayCenterCfgV6Req.unmarshall(new YYBufferReader(reqBytes));

        assert decodedReq.getUid() == 1150076687 : "Expected uid 1150076687";
        assert decodedReq.getVersion() == 33 : "Expected Android APK PlayCenter version 33";
        assert "US".equals(decodedReq.getOthers().get("country")) : "Expected country=US in others map";

        PCS_QryPlayCenterCfgV6Res cfgRes = new PCS_QryPlayCenterCfgV6Res();
        cfgRes.setSeqId(cfgReq.getSeqId());
        cfgRes.setResCode(200);
        cfgRes.getEntrances().add(new EntranceInfoV6(
                "https://icon.png",
                "https://activity.bigo.tv/live/act/greedy_game/index.html",
                10001,
                "Big Winner",
                1,
                "bigolive://web",
                1
        ));
        cfgRes.getExt().put("ab_group", "v6_port");

        byte[] resBytes = cfgRes.marshall();
        PCS_QryPlayCenterCfgV6Res decodedRes = PCS_QryPlayCenterCfgV6Res.unmarshall(new YYBufferReader(resBytes));
        assert decodedRes.getResCode() == 200 : "Expected resCode 200";
        assert decodedRes.getEntrances().size() == 1 : "Expected 1 EntranceInfoV6";
        assert decodedRes.getEntrances().get(0).getActivityId() == 10001 : "Expected activityId 10001";
        assert "v6_port".equals(decodedRes.getExt().get("ab_group")) : "Expected ab_group=v6_port";

        // Test PCS_EnterGameReportReq (URI 600047) & PCS_EnterGameReportRes (URI 600303)
        PCS_EnterGameReportReq enterReq = new PCS_EnterGameReportReq(9005, "greedy_10001", 1);
        PCS_EnterGameReportReq decEnterReq = PCS_EnterGameReportReq.unmarshall(new YYBufferReader(enterReq.marshall()));
        assert decEnterReq.getSeqId() == 9005 && "greedy_10001".equals(decEnterReq.getGameId());

        PCS_EnterGameReportRes enterRes = new PCS_EnterGameReportRes(9005, 0);
        PCS_EnterGameReportRes decEnterRes = PCS_EnterGameReportRes.unmarshall(new YYBufferReader(enterRes.marshall()));
        assert decEnterRes.getSeqId() == 9005 && decEnterRes.getResCode() == 0;

        // Test WebGameReporter action tracking + Greedy round provenance separation
        Map<String, Object> report = greedyService.recordGameAction("greedy_10001", 1, "0", "10001");
        assert "015485901".equals(report.get("reportId")) : "Expected WebGameReporter ID 015485901";
        assert "ACTION_OPEN_WEB_GAME".equals(report.get("actionLabel")) : "Expected ACTION_OPEN_WEB_GAME";

        Map<String, Object> roundOutcome = greedyService.recordRoundOutcome("round_v58_1", 8, 15, false);
        assert "777".equals(roundOutcome.get("targetName")) : "Target 8 should be 777";
        assert Integer.valueOf(45).equals(roundOutcome.get("multiplier")) : "Target 8 multiplier should be 45";
        assert "OFFLINE_TESTED_PAYLOAD".equals(roundOutcome.get("provenance")) : "Offline test must not claim AUTHORIZED_UPSTREAM_VERIFIED";
    }

    public void testLoginDeviceManagerProtocolsRoundTrip() {
        PCS_GetLoginDevReq req = new PCS_GetLoginDevReq(60, 4100, "dev_arm32_001");
        PCS_GetLoginDevReq decReq = PCS_GetLoginDevReq.unmarshall(new YYBufferReader(req.marshall()));
        assert decReq.getAppId() == 60 : "Expected appId 60";
        assert decReq.getSeqId() == 4100 : "Expected seqId 4100";
        assert "dev_arm32_001".equals(decReq.getDevId()) : "Expected devId dev_arm32_001";

        PCS_GetLoginDevRes res = new PCS_GetLoginDevRes();
        res.setSeqId(4100);
        res.setResCode(200);
        res.getDevList().add(new PCS_GetLoginDevRes.DeviceInfo(
                "dev_arm32_001", 1, 2, "SM-S908E", 1, 1731400000L, "{\"os\":\"Android 14\"}"
        ));
        PCS_GetLoginDevRes decRes = PCS_GetLoginDevRes.unmarshall(new YYBufferReader(res.marshall()));
        assert decRes.getResCode() == 200 : "Expected resCode 200";
        assert decRes.getDevList().size() == 1 : "Expected 1 device";
        assert "SM-S908E".equals(decRes.getDevList().get(0).getDevName()) : "Expected SM-S908E";
    }

    public void testV50ToV57DefectRegressions() {
        AccountContext ctx = new AccountContext(
                "acc_v58_reg",
                "+9610000000",
                "1150076687",
                "1150076687",
                "UserV58",
                "",
                true,
                true,
                System.currentTimeMillis() + 3600_000L,
                null,
                null,
                "LBS_AUTHENTICATED",
                false,
                true,
                true,
                false,
                false,
                false,
                AuthenticationState.LBS_AUTHENTICATED
        );

        Map<String, Object> accMap = ctx.toMap();
        assert accMap.get("beans") == null : "Unverified wallet beans must be null, never 0";
        assert accMap.get("diamonds") == null : "Unverified wallet diamonds must be null, never 0";
        assert "UNAVAILABLE".equals(accMap.get("beanWalletState")) : "Expected beanWalletState=UNAVAILABLE";
        assert "UNAVAILABLE".equals(accMap.get("diamondWalletState")) : "Expected diamondWalletState=UNAVAILABLE";
        assert !ctx.isLinkdAuthenticated() : "LBS-only account must not claim Linkd authentication";
        assert ctx.isLbsAuthenticated() : "LBS account should report isLbsAuthenticated=true";

        LotteryService lotteryService = new LotteryService();
        AccountCoordinator coordinator = new AccountCoordinator(4, null);
        com.bigoplatform.api.LotteryParticipateHandler handler =
                new com.bigoplatform.api.LotteryParticipateHandler(null, coordinator, lotteryService);
        Map<String, Object> partRes = handler.evaluateAndExecuteParticipation(Map.of(
                "accountId", "acc_v58_reg",
                "actId", "room_7590297553874810040",
                "roomId", 7590297553874810040L,
                "anchorUid", 55667788
        ));
        assert Boolean.FALSE.equals(partRes.get("success")) : "Synthetic room_ event ID must be rejected";
        assert "NOT_SUBMITTED".equals(partRes.get("participationStatus")) : "Expected NOT_SUBMITTED";
    }
}
