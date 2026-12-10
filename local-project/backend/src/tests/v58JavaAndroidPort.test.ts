import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JavaServiceClient } from '../services/javaServiceClient';
import { DataStore } from '../services/store';

describe('V58 Java-First Android Application Port End-to-End Suite', () => {
  const javaClient = JavaServiceClient.getInstance();
  const store = DataStore.getInstance();

  it('1. Verifies Java 21 unified Android Port app-state (/internal/app/state) and 4-tier provenance classification', async () => {
    const appState = await javaClient.getAndroidPortAppState();
    assert.equal(appState.version, 'V58.0-JAVA-ANDROID-PORT');
    assert.ok(appState.accountLoginPort, 'Expected accountLoginPort');
    assert.ok(appState.fanLotteryPort, 'Expected fanLotteryPort');
    assert.ok(appState.greedyGamePort, 'Expected greedyGamePort');
    assert.ok(appState.provenanceClassification, 'Expected provenanceClassification');

    const tiers = Object.keys(appState.provenanceClassification);
    assert.ok(tiers.includes('IMPLEMENTED_LOCALLY'));
    assert.ok(tiers.includes('OFFLINE_TESTED'));
    assert.ok(tiers.includes('AUTHORIZED_UPSTREAM_VERIFIED'));
    assert.ok(tiers.includes('EXTERNAL_AUTHORIZATION_UNAVAILABLE'));
  });

  it('2. Verifies Java 21 LotteryToolsViewModelService (/internal/lottery/viewmodel) & RafflePopup (URI 336367)', async () => {
    const vmBefore = await javaClient.getLotteryViewModelState();
    assert.equal(vmBefore.androidViewModelClass, 'sg.bigo.live.lotterytools.LotteryToolsListViewModel');
    assert.equal(vmBefore.localImplementationProvenanceTier, 'OFFLINE_TESTED');

    const popupRes = await javaClient.postLotteryViewModelAction({
      action: 'INGEST_RAFFLE_POPUP',
      actId: 'act_v58_node_test_1',
      roomId: 7590297553874810040,
      cond: 3,
      content: 'BIGOV58',
      prize: 2,
      prizeNum: 500,
      drawCountdown: 120,
      fromUpstreamAuthorized: false
    });
    assert.equal(popupRes.success, true);
    assert.equal(popupRes.rafflePopupState.provenanceTier, 'OFFLINE_TESTED');
    assert.equal(popupRes.rafflePopupState.buttonViewState, 'ACTION_REQUIRED');
  });

  it('3. Verifies Java 21 LotteryToolsRewardDialog takeAward evaluation (ResCode 200 vs 201)', async () => {
    const winRes = await javaClient.postLotteryViewModelAction({
      action: 'EVALUATE_TAKE_AWARD',
      actId: 'act_v58_award_win',
      dialogMode: 1,
      prizeType: 2,
      prizeAmount: 300,
      participantCount: 95,
      sponsorNickname: 'HostV58',
      resCode: 200,
      fromUpstreamAuthorized: false
    });
    assert.equal(winRes.success, true);
    assert.equal(winRes.rewardDialogState.awardClaimed, true);
    assert.equal(winRes.rewardDialogState.dialogModeLabel, 'WON_REWARD');
    assert.equal(winRes.rewardDialogState.prizeTypeName, 'Diamonds');
    assert.equal(winRes.rewardDialogState.provenanceTier, 'OFFLINE_TESTED');

    const rejectRes = await javaClient.postLotteryViewModelAction({
      action: 'EVALUATE_TAKE_AWARD',
      actId: 'act_v58_award_reject',
      dialogMode: 1,
      prizeType: 1,
      prizeAmount: 100,
      participantCount: 50,
      sponsorNickname: 'HostV58',
      resCode: 201,
      fromUpstreamAuthorized: false
    });
    assert.equal(rejectRes.rewardDialogState.awardClaimed, false);
  });

  it('4. Verifies Java 21 GreedyGamePortService (/internal/greedy/state), PlayCenter V6, and WebGameReporter (015485901)', async () => {
    const greedyState = await javaClient.getGreedyPortState();
    assert.equal(greedyState.androidViewModelClass, 'sg.bigo.live.playcenter.PlayCenterViewModel');
    assert.equal(greedyState.androidReporterClass, 'sg.bigo.live.playcenter.WebGameReporter');
    assert.equal(greedyState.analyticsProvenance, 'LOCAL_STATISTICAL_CALCULATION');

    const reportRes = await javaClient.postGreedyPortAction({
      action: 'REPORT_GAME_ACTION',
      gameId: 'greedy_10001',
      enterType: 1,
      actionCode: '0',
      activityId: '10001'
    });
    assert.equal(reportRes.success, true);
    assert.equal(reportRes.report.reportId, '015485901');
    assert.equal(reportRes.report.actionLabel, 'ACTION_OPEN_WEB_GAME');

    const outcomeRes = await javaClient.postGreedyPortAction({
      action: 'RECORD_ROUND_OUTCOME',
      roundId: 'round_v58_node_1',
      winningTargetId: 7,
      countdownSec: 15,
      fromUpstreamAuthorized: false
    });
    assert.equal(outcomeRes.success, true);
    assert.equal(outcomeRes.outcome.targetName, 'Crown');
    assert.equal(outcomeRes.outcome.multiplier, 25);
    assert.equal(outcomeRes.outcome.provenance, 'OFFLINE_TESTED_PAYLOAD');
    assert.equal(outcomeRes.outcome.upstreamVerified, false);
  });

  it('5. Verifies V50-V57 Defect Regressions in Node Store (Wallet UNAVAILABLE, Nonexistent Event Rejection, Coverage Honesty)', async () => {
    const partResult = await store.executeValidatedParticipation({
      actId: 'room_7590297553874810040',
      roomId: '7590297553874810040',
      anchorUid: '55667788',
      accountIds: ['local_acc_961_7279']
    });
    assert.equal(partResult.success, false);
    assert.equal(partResult.participationStatus, 'NOT_SUBMITTED');
    assert.equal(partResult.serverConfirmed, false);
    assert.equal(partResult.nextButtonState, 'UNAVAILABLE');
  });
});
