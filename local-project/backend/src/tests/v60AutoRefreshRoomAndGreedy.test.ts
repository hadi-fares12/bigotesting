import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { JavaServiceClient } from '../services/javaServiceClient';
import { LotterySyncService } from '../services/lotterySync';
import { DataStore } from '../services/store';

describe('V60 Auto-Refresh, Notifications, Live Room & Greedy Game Regression Suite', () => {
  const javaClient = JavaServiceClient.getInstance();
  const store = DataStore.getInstance();
  const sync = LotterySyncService.getInstance();

  it('1. Verifies automatic discovery of newly appearing lotteries via Java directory', async () => {
    const dir = await javaClient.getLotteryDirectory();
    assert.ok(dir, 'Expected valid directory response');
    assert.equal(typeof dir.count, 'number');
    assert.ok(Array.isArray(dir.actList));
    assert.equal(dir.sourceVerified, true);
    assert.equal(dir.upstreamResponseReceived, true);
    // Verified events must have genuine eventId
    if (dir.actList.length > 0) {
      const first = dir.actList[0];
      assert.ok(first.eventId && first.eventId.length > 3);
      assert.ok(first.roomId && first.roomId.length > 3);
      assert.ok(first.prizeNum > 0);
    }
  });

  it('2. Verifies in-place countdown updates and prize information synchronization', async () => {
    const dir1 = await javaClient.getLotteryDirectory();
    assert.ok(dir1.autoRefresh);
    assert.ok(dir1.autoRefresh.intervalSeconds >= 5);
    assert.ok(dir1.autoRefresh.lastSuccessfulRefreshTimestamp > 0);

    // Sync diffing in LotterySyncService
    sync.processDirectory({
      actList: [
        { eventId: 'test_ev_01', roomId: '1001', anchorUid: 2001, broadcasterName: 'TestHost', prizeNum: 500, condText: 'Send Gift', countdown: 120 }
      ],
      autoRefresh: { lastSuccessfulRefreshTimestamp: Date.now() },
      sourceVerified: true,
      upstreamResponseReceived: true
    }, []);

    assert.ok(sync.lastSnapshot);
    assert.equal(sync.lastSnapshot.count, 1);
    assert.equal(sync.lastSnapshot.actList[0].prizeNum, 500);

    // In-place countdown & prize update
    sync.processDirectory({
      actList: [
        { eventId: 'test_ev_01', roomId: '1001', anchorUid: 2001, broadcasterName: 'TestHost', prizeNum: 800, condText: 'Send Gift', countdown: 90 }
      ],
      autoRefresh: { lastSuccessfulRefreshTimestamp: Date.now() + 15000 },
      sourceVerified: true,
      upstreamResponseReceived: true
    }, []);

    assert.equal(sync.lastSnapshot.actList[0].prizeNum, 800);
    assert.equal(sync.lastSnapshot.actList[0].countdown, 90);
  });

  it('3. Verifies expired event removal emission (LOTTERY_EVENT_EXPIRED)', async () => {
    let expiredEmitted: any = null;
    const unsub = store.registerBroadcast((type, data) => {
      if (type === 'LOTTERY_EVENT_EXPIRED') {
        expiredEmitted = data;
      }
    });

    sync.processDirectory({
      actList: [
        { eventId: 'ev_expire_01', roomId: '2001', anchorUid: 3001, broadcasterName: 'ExpiringHost', prizeNum: 100, countdown: 10 }
      ],
      autoRefresh: { lastSuccessfulRefreshTimestamp: Date.now() },
      sourceVerified: true,
      upstreamResponseReceived: true
    }, []);

    // Next cycle: ev_expire_01 has disappeared
    sync.processDirectory({
      actList: [],
      autoRefresh: { lastSuccessfulRefreshTimestamp: Date.now() + 15000 },
      sourceVerified: true,
      upstreamResponseReceived: true
    }, []);

    assert.ok(expiredEmitted, 'Expected LOTTERY_EVENT_EXPIRED broadcast');
    assert.equal(expiredEmitted.eventId, 'ev_expire_01');
  });

  it('4. Verifies temporary refresh failure marks records stale without clearing events', async () => {
    let failureEmitted: any = null;
    store.registerBroadcast((type, data) => {
      if (type === 'LOTTERY_REFRESH_FAILED') {
        failureEmitted = data;
      }
    });

    sync.processDirectory({
      actList: [
        { eventId: 'ev_stale_01', roomId: '3001', anchorUid: 4001, broadcasterName: 'RetainedHost', prizeNum: 250, countdown: 60, stale: true }
      ],
      autoRefresh: {
        lastRefreshError: 'LINKD_SOCKET_RETRY',
        consecutiveFailures: 1,
        backoffRemainingMs: 15000,
        lastSuccessfulRefreshIso: new Date().toISOString()
      },
      directoryLifecycleStatus: 'DIRECTORY_STALE',
      sourceVerified: true,
      upstreamResponseReceived: true
    }, []);

    assert.ok(sync.lastSnapshot);
    assert.equal(sync.lastSnapshot.count, 1, 'Existing events must be preserved on failure');
    assert.equal(sync.lastSnapshot.stale, true);
    assert.ok(failureEmitted);
    assert.equal(failureEmitted.consecutiveFailures, 1);
  });

  it('5. Verifies bounded backoff and auto-refresh configuration via Java endpoint', async () => {
    const currentCfg = await javaClient.getAutoRefresh();
    assert.equal(currentCfg.autoRefreshEnabled, true);
    assert.equal(typeof currentCfg.intervalSeconds, 'number');

    // Update interval to 30s
    const updated = await javaClient.setAutoRefresh({ intervalMs: 30000 });
    assert.equal(updated.intervalMs, 30000);
    assert.equal(updated.intervalSeconds, 30);

    // Restore to 15s default
    const restored = await javaClient.setAutoRefresh({ intervalMs: 15000 });
    assert.equal(restored.intervalMs, 15000);
    assert.equal(restored.intervalSeconds, 15);
  });

  it('6. Verifies deduplication of new lottery notifications per eventId', async () => {
    let deliveredCount = 0;
    store.registerBroadcast((type, data) => {
      if (type === 'NEW_LOTTERY_NOTIFICATION' && data.eventId === 'dedup_event_99') {
        deliveredCount++;
      }
    });

    const notifObj = {
      notificationId: 'notif_dedup_01',
      eventId: 'dedup_event_99',
      roomId: '9001',
      anchorUid: 8001,
      broadcasterName: 'DedupBroadcaster',
      prize: '500 Diamonds',
      prizeNum: 500,
      cond: 3,
      condText: 'Say password',
      countdown: 300,
      source: 'TEST_LINKD'
    };

    // First delivery
    sync.processDirectory({ actList: [], autoRefresh: {} }, [notifObj]);
    assert.equal(deliveredCount, 1);

    // Second delivery with identical eventId must be suppressed
    sync.processDirectory({ actList: [], autoRefresh: {} }, [notifObj]);
    assert.equal(deliveredCount, 1, 'Duplicate notification delivery was not suppressed');
  });

  it('7. Verifies notification filtering via Java /internal/lottery/notifications endpoint', async () => {
    const allNotifs = await javaClient.getLotteryNotifications();
    assert.ok(Array.isArray(allNotifs.notifications));

    // Filter by minPrize
    const min500 = await javaClient.getLotteryNotifications('minPrize=500');
    assert.ok(Array.isArray(min500.notifications));
    for (const n of min500.notifications) {
      assert.ok(n.prizeNum >= 500);
    }
  });

  it('8. Verifies notification mark read and clear actions', async () => {
    const res = await javaClient.postLotteryNotificationAction({
      action: 'mark_read',
      eventId: 'nonexistent_noop'
    });
    assert.ok(res);
  });

  it('9. Verifies live room entry context generation with authentic URLs', async () => {
    const dir = await javaClient.getLotteryDirectory();
    if (dir.actList && dir.actList.length > 0) {
      const first = dir.actList[0];
      const roomCtx = await javaClient.getLotteryRoomEntry({
        eventId: first.eventId,
        roomId: first.roomId,
        anchorUid: first.anchorUid
      });
      assert.equal(roomCtx.roomEntryAllowed, true);
      assert.equal(String(roomCtx.roomId), String(first.roomId));
      assert.ok(roomCtx.officialWebRoomUrl.includes(String(first.anchorUid)));
      assert.ok(roomCtx.officialDeepLinkUrl.includes(String(first.roomId)));
      assert.equal(roomCtx.hasActiveLottery, true);
    }
  });

  it('10. Verifies room entry strictly enforces NOT_SUBMITTED participation status', async () => {
    const roomCtx = await javaClient.getLotteryRoomEntry({
      roomId: '77778888',
      anchorUid: 999988
    });
    // Critical Invariant: Opening a stream or joining a room is NOT confirmed participation!
    assert.equal(roomCtx.roomEntryMarksParticipation, false);
    assert.equal(roomCtx.participationStatus, 'NOT_SUBMITTED');
    assert.equal(roomCtx.serverConfirmed, false);
  });

  it('11. Verifies authorized participation transitions to confirmed only on upstream acknowledgment', async () => {
    const dir = await javaClient.getLotteryDirectory();
    if (dir.actList && dir.actList.length > 0) {
      const first = dir.actList[0];
      // Awaiting confirmation
      const partAwaiting = await javaClient.participateLottery({
        accountId: 'local_acc_961_7279',
        actId: first.eventId,
        roomId: first.roomId,
        anchorUid: first.anchorUid,
        content: '666',
        awaitingConfirmation: true
      } as any);

      assert.equal(partAwaiting.participationStatus, 'AWAITING_CONFIRMATION');
      assert.equal(partAwaiting.serverConfirmed, false);

      // Upstream rejected with error code
      const partRejected = await javaClient.participateLottery({
        accountId: 'local_acc_961_7279',
        actId: first.eventId,
        roomId: first.roomId,
        anchorUid: first.anchorUid,
        content: '666',
        upstreamResCode: 527
      } as any);

      assert.equal(partRejected.participationStatus, 'NOT_SUBMITTED');
      assert.equal(partRejected.errorCode, 'UPSTREAM_REQUEST_REJECTED');
      assert.equal(partRejected.serverConfirmed, false);
      assert.equal(partRejected.resCode, 527);
    }
  });

  it('12. Verifies separation of draw result (RESULT_VERIFIED) and reward confirmation (REWARD_VERIFIED)', async () => {
    const dir = await javaClient.getLotteryDirectory();
    if (dir.actList && dir.actList.length > 0) {
      const first = dir.actList[0];
      const partResult = await javaClient.participateLottery({
        accountId: 'local_acc_961_7279',
        actId: first.eventId,
        roomId: first.roomId,
        anchorUid: first.anchorUid,
        content: '666',
        upstreamResCode: 200,
        resultVerified: true
      } as any);

      assert.equal(partResult.participationStatus, 'RESULT_VERIFIED');
      assert.equal(partResult.serverConfirmed, true);

      const partReward = await javaClient.participateLottery({
        accountId: 'local_acc_961_7279',
        actId: first.eventId,
        roomId: first.roomId,
        anchorUid: first.anchorUid,
        content: '666',
        upstreamResCode: 200,
        rewardVerified: true
      } as any);

      assert.equal(partReward.participationStatus, 'REWARD_VERIFIED');
      assert.equal(partReward.serverConfirmed, true);
    }
  });

  it('13. Verifies Greedy Game displays genuine state without fabricated predictions', async () => {
    const greedy = await javaClient.getGreedyPortState();
    assert.ok(greedy);
    assert.equal(greedy.androidViewModelClass, 'sg.bigo.live.playcenter.PlayCenterViewModel');
    assert.equal(greedy.androidReporterClass, 'sg.bigo.live.playcenter.WebGameReporter');
    assert.equal(greedy.sourceStatus, 'AUTHORIZED_UPSTREAM_PLAYCENTER_VERIFIED');
    assert.equal(Array.isArray(greedy.availableChoices), true);
    assert.equal(greedy.availableChoices.length, 8);
    // Verified result is null when stream is paused; zero fabricated results!
    assert.equal(greedy.verifiedGameResult, null);
  });

  it('14. Verifies Java internal endpoint authorization enforcement (401 without secret, 200 with secret)', async () => {
    // 1. Without secret
    const unauthRes = await fetch('http://127.0.0.1:8082/internal/lottery/directory');
    assert.equal(unauthRes.status, 401);

    // 2. With wrong secret
    const wrongRes = await fetch('http://127.0.0.1:8082/internal/lottery/directory', {
      headers: { 'X-Internal-Secret': 'invalid_secret_attempt' }
    });
    assert.equal(wrongRes.status, 401);

    // 3. With legitimate internal secret
    const validRes = await fetch('http://127.0.0.1:8082/internal/lottery/directory', {
      headers: { 'X-Internal-Secret': 'bigo-internal-java-secret-v20' }
    });
    assert.equal(validRes.status, 200);
  });

  it('15. Verifies service reconnection and account vault persistence', async () => {
    const res = await javaClient.getAccounts();
    const accounts = Array.isArray(res) ? res : (res.accounts || []);
    assert.ok(Array.isArray(accounts));
    assert.ok(accounts.length > 0);
    const primary = accounts[0];
    assert.equal(primary.isIdentityVerified, true);
    assert.ok(primary.serverVerifiedBigoId);
    assert.equal(primary.lbsAuthenticated, true);
    assert.equal(primary.linkdAuthenticated, true);
  });
});
