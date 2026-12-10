package com.bigoplatform.room;

import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.lottery.LotteryService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Restart recovery and supervised reconnect of operator room monitoring. Synthetic fixtures, temp files, no network.
 */
class RoomMonitoringRecoveryTest {

    @TempDir
    Path tmp;

    private RoomMonitoringRecovery store() {
        return new RoomMonitoringRecovery(new File(tmp.toFile(), "room_monitoring_state.json"));
    }

    @Test
    void acceptedMonitoringSurvivesARestart() {
        RoomMonitoringRecovery before = store();
        before.recordActive(7140722507702129034L, "acc_a", 0);
        before.recordActive(7140722507702129034L, "acc_b", 123);

        RoomMonitoringRecovery afterRestart = store();
        afterRestart.load();
        assertEquals(2, afterRestart.snapshot().size());
        assertEquals(2, afterRestart.summary().get("activeOrRecovering"));
    }

    @Test
    void operatorStopIsPersistedAndNeverReconnected() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "acc_a", 0);
        s.recordActive(1L, "acc_b", 0);
        s.recordActive(2L, "acc_c", 0);
        s.recordStopped("acc_a");
        s.recordStoppedRoom(2L);
        RoomMonitoringRecovery reloaded = store();
        reloaded.load();
        List<Map<String, Object>> left = reloaded.snapshot();
        assertEquals(1, left.size());
        assertEquals("acc_b", left.get(0).get("accountId"));
    }

    @Test
    void liveSessionsAreLeftAloneAndLostOnesAreReconnectedOnce() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "live", 0);
        s.recordActive(1L, "lost", 0);
        List<RoomMonitoringRecovery.Entry> due = s.dueForReconnect(10_000L,
                (acc, room) -> acc.equals("live"), acc -> null, (acc, room) -> false, 12);
        assertEquals(1, due.size());
        assertEquals("lost", due.get(0).accountId);
        // While the reconnect is in flight it is not released again (no duplicate logins / races); the healthy
        // session is still healthy and is not touched.
        assertTrue(s.dueForReconnect(10_001L, (acc, room) -> acc.equals("live"), a -> null, (a, r) -> false, 12).isEmpty());
        // Once the healthy one is lost too, only it is released - the in-flight one is still not duplicated.
        List<RoomMonitoringRecovery.Entry> second = s.dueForReconnect(10_002L, (a, r) -> false, a -> null, (a, r) -> false, 12);
        assertEquals(1, second.size());
        assertEquals("live", second.get(0).accountId);
    }

    @Test
    void providerRejectionIsTerminalAndNeverRetried() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "acc", 0);
        s.dueForReconnect(0L, (a, r) -> false, a -> null, (a, r) -> false, 12);
        s.onReconnectResult("acc", Map.of("success", false, "state", "JOIN_REJECTED", "resCode", 436), 1_000L);
        assertTrue(s.dueForReconnect(10_000_000L, (a, r) -> false, a -> null, (a, r) -> false, 12).isEmpty());
        assertEquals(Map.of("JOIN_RESTRICTED_436", 1), s.summary().get("terminalReasons"));
    }

    @Test
    void kickedOrRestrictedAccountIsLatchedTerminal() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "acc", 0);
        List<RoomMonitoringRecovery.Entry> due = s.dueForReconnect(0L, (a, r) -> false, a -> "PROVIDER_KICKED_34839", (a, r) -> false, 12);
        assertTrue(due.isEmpty());
        // Even if the verdict source later says nothing, the latched entry stays out of automatic reconnects.
        assertTrue(s.dueForReconnect(10_000_000L, (a, r) -> false, a -> null, (a, r) -> false, 12).isEmpty());
    }

    @Test
    void transientFailuresBackOffExponentiallyAndAreBounded() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "acc", 0);
        long now = 0L;
        for (int attempt = 1; attempt <= RoomMonitoringRecovery.MAX_ATTEMPTS; attempt++) {
            List<RoomMonitoringRecovery.Entry> due = s.dueForReconnect(now, (a, r) -> false, a -> null, (a, r) -> false, 12);
            assertEquals(1, due.size(), "attempt " + attempt + " must be released once its backoff elapsed");
            s.onReconnectResult("acc", Map.of("success", false, "state", "PRESENCE_UNVERIFIED"), now);
            if (attempt < RoomMonitoringRecovery.MAX_ATTEMPTS) {
                // not before the backoff
                assertTrue(s.dueForReconnect(now + RoomMonitoringRecovery.backoffMs(attempt) - 1, (a, r) -> false, a -> null, (a, r) -> false, 12).isEmpty());
                now += RoomMonitoringRecovery.backoffMs(attempt);
            }
        }
        assertTrue(s.dueForReconnect(Long.MAX_VALUE / 2, (a, r) -> false, a -> null, (a, r) -> false, 12).isEmpty());
        assertEquals(Map.of("RECONNECT_ATTEMPTS_EXHAUSTED", 1), s.summary().get("terminalReasons"));
        assertEquals(60_000L, RoomMonitoringRecovery.backoffMs(1));
        assertEquals(30 * 60_000L, RoomMonitoringRecovery.backoffMs(20));
    }

    @Test
    void reconnectReleaseIsRateLimitedPerTick() {
        RoomMonitoringRecovery s = store();
        for (int i = 0; i < 50; i++) s.recordActive(1L, "acc_" + i, 0);
        assertEquals(12, s.dueForReconnect(0L, (a, r) -> false, a -> null, (a, r) -> false, 12).size());
    }

    @Test
    void accountBusyInAnotherFlowIsNotDisplaced() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "acc", 0);
        assertTrue(s.dueForReconnect(0L, (a, r) -> false, a -> null, (a, r) -> true, 12).isEmpty());
    }

    @Test
    void successfulReconnectResetsAttempts() {
        RoomMonitoringRecovery s = store();
        s.recordActive(1L, "acc", 0);
        s.dueForReconnect(0L, (a, r) -> false, a -> null, (a, r) -> false, 12);
        s.onReconnectResult("acc", Map.of("success", false, "state", "PRESENCE_UNVERIFIED"), 0L);
        s.dueForReconnect(RoomMonitoringRecovery.backoffMs(1), (a, r) -> false, a -> null, (a, r) -> false, 12);
        s.onReconnectResult("acc", Map.of("success", true, "state", "JOIN_ACCEPTED", "resCode", 0), 1L);
        assertEquals(0, s.snapshot().get(0).get("attempts"));
        assertNull(s.snapshot().get(0).get("terminalReason"));
    }

    @Test
    void terminalClassificationMatchesProviderCodes() {
        assertEquals("SESSION_EXPIRED_527", RoomMonitoringRecovery.classifyTerminal("SESSION_EXPIRED", 527));
        assertEquals("ANTI_ABUSE_535", RoomMonitoringRecovery.classifyTerminal("AUTHORIZATION_REQUIRED", 535));
        assertEquals("PROVIDER_KICKED_34839", RoomMonitoringRecovery.classifyTerminal("JOIN_REJECTED", 34839));
        assertNull(RoomMonitoringRecovery.classifyTerminal("PRESENCE_UNVERIFIED", -1));
        assertNull(RoomMonitoringRecovery.classifyTerminal("PRESENCE_UNVERIFIED", null));
        // A 200/0 is an acceptance code: a failed entry that carries it was not rejected by BIGO and stays retryable.
        assertNull(RoomMonitoringRecovery.classifyTerminal("JOIN_REJECTED", 200));
        assertNull(RoomMonitoringRecovery.classifyTerminal("PRESENCE_UNVERIFIED", 0));
        // States reached without a provider code that cannot recover by themselves stay terminal.
        assertEquals("ACCOUNT_NOT_ELIGIBLE", RoomMonitoringRecovery.classifyTerminal("UNSUPPORTED", null));
    }

    // ---------------------------------------------------------------- LiveRoomManagerService behaviour

    @Test
    void readingRoomStateDoesNotSwitchTheTargetRoom() {
        LiveRoomManagerService svc = new LiveRoomManagerService(new AccountCoordinator(5), new LotteryService(), null);
        long before = svc.getCurrentRoomId();
        svc.getRoomState(7660923371964905373L);
        assertEquals(before, svc.getCurrentRoomId(), "a GET must not move monitoring accounts to another room");
    }

    @Test
    void stopAllRemovesPersistedIntentImmediatelyAndAnswersWithoutBlocking() {
        LiveRoomManagerService svc = new LiveRoomManagerService(new AccountCoordinator(5), new LotteryService(), null);
        RoomMonitoringRecovery s = store();
        s.recordActive(42L, "acc_a", 0);
        s.recordActive(43L, "acc_b", 0);
        svc.setMonitoringRecovery(s);
        Map<String, Object> res = svc.stopAll(42L);
        assertEquals(Boolean.TRUE, res.get("success"));
        assertEquals(Boolean.TRUE, res.get("inProgress"));
        assertEquals(1, s.snapshot().size());
        assertEquals("acc_b", s.snapshot().get(0).get("accountId"));
    }
}
