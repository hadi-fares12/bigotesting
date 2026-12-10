package com.bigoplatform.safety;

import com.bigoplatform.lottery.LotteryService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.nio.file.Path;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class ProviderSafetyStartupTest {
    @TempDir
    Path tmp;

    private File stateFile() { return tmp.resolve("provider_safety_state.json").toFile(); }

    @Test
    void persistedEmergencyPauseIsRestoredBeforeTheSchedulersFirstTick() throws Exception {
        new ProviderSafetyStateStore(stateFile()).recordEmergencyPause(true, "OPERATOR_PROVIDER_BLACKLIST");

        // fresh process: new store, new LotteryService (which starts unpaused with auto-participate enabled)
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(stateFile());
        LotteryService ls = new LotteryService();
        assertFalse(ls.isEmergencyPaused());
        assertTrue(ls.isAutoParticipateEnabled());

        ScheduledExecutorService sched = Executors.newSingleThreadScheduledExecutor();
        CompletableFuture<Boolean> pausedAtFirstTick = new CompletableFuture<>();
        AtomicInteger sweeps = new AtomicInteger();
        try {
            ProviderSafetyStartup.restoreThenScheduleAutoParticipate(store, ls, sched, () -> {
                pausedAtFirstTick.complete(ls.isEmergencyPaused());
                // same gate as Application's tick
                if (ls.isEmergencyPaused() || !ls.isAutoParticipateEnabled()) return;
                sweeps.incrementAndGet();
            }, 0L, 10L, TimeUnit.MILLISECONDS);
            assertTrue(pausedAtFirstTick.get(5, TimeUnit.SECONDS), "first tick must already see the restored pause");
            Thread.sleep(100);
            assertEquals(0, sweeps.get(), "no participation sweep while restored pause is active");
        } finally {
            sched.shutdownNow();
        }
        assertEquals("OPERATOR_PROVIDER_BLACKLIST", ls.getEmergencyPauseReason());
    }

    @Test
    void corruptStateFileFailsClosedBeforeTheSchedulersFirstTick() throws Exception {
        java.nio.file.Files.writeString(stateFile().toPath(), "{\"version\":1,\"emergencyPaused\":fa");
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(stateFile());
        assertEquals(ProviderSafetyStateStore.LoadStatus.CORRUPT, store.getLoadStatus());
        LotteryService ls = new LotteryService();
        assertFalse(ls.isEmergencyPaused());

        ScheduledExecutorService sched = Executors.newSingleThreadScheduledExecutor();
        CompletableFuture<Boolean> pausedAtFirstTick = new CompletableFuture<>();
        AtomicInteger sweeps = new AtomicInteger();
        try {
            ProviderSafetyStartup.restoreThenScheduleAutoParticipate(store, ls, sched, () -> {
                pausedAtFirstTick.complete(ls.isEmergencyPaused());
                if (ls.isEmergencyPaused() || !ls.isAutoParticipateEnabled()) return;
                sweeps.incrementAndGet();
            }, 0L, 10L, TimeUnit.MILLISECONDS);
            assertTrue(pausedAtFirstTick.get(5, TimeUnit.SECONDS), "first tick must see the fail-closed pause");
            Thread.sleep(100);
            assertEquals(0, sweeps.get());
        } finally {
            sched.shutdownNow();
        }
        assertEquals("STATE_FILE_UNREADABLE_FAIL_CLOSED", ls.getEmergencyPauseReason());
    }

    @Test
    void missingStateFileDoesNotPause() {
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(stateFile());
        assertEquals(ProviderSafetyStateStore.LoadStatus.MISSING, store.getLoadStatus());
        LotteryService ls = new LotteryService();
        assertFalse(ProviderSafetyStartup.restoreEmergencyPause(store, ls));
        assertFalse(ls.isEmergencyPaused(), "first boot without a state file is not paused");
        assertFalse(stateFile().exists(), "restore does not create a file");
    }

    @Test
    void notPausedInStoreLeavesServiceUntouched() {
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(stateFile());
        store.recordEmergencyPause(false, "OPERATOR_CLEARED");
        LotteryService ls = new LotteryService();
        ls.setEmergencyPause(true, "IN_MEMORY");
        assertFalse(ProviderSafetyStartup.restoreEmergencyPause(store, ls));
        assertTrue(ls.isEmergencyPaused(), "restore never clears a pause");
    }

    @Test
    void nullArgumentsAreHarmless() {
        assertFalse(ProviderSafetyStartup.restoreEmergencyPause(null, new LotteryService()));
        assertFalse(ProviderSafetyStartup.restoreEmergencyPause(new ProviderSafetyStateStore(null), null));
    }
}
