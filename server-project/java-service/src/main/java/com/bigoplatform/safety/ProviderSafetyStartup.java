package com.bigoplatform.safety;

import com.bigoplatform.lottery.LotteryService;

import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.logging.Logger;

/**
 * Startup ordering for provider-safety state: the persisted operator emergency pause is re-applied to
 * {@link LotteryService} (through its existing public API) BEFORE the auto-participation scheduler is started,
 * so the scheduler's first tick can never run unpaused after a restart.
 */
public final class ProviderSafetyStartup {
    private static final Logger logger = Logger.getLogger(ProviderSafetyStartup.class.getName());

    private ProviderSafetyStartup() {}

    /**
     * Re-applies a persisted emergency pause. Never clears a pause: if the store says not paused (or the file is
     * missing) the lottery service is left as it is. If the state file exists but is unreadable / corrupt this FAILS
     * CLOSED: the pause is applied with reason {@link ProviderSafetyStateStore#FAIL_CLOSED_REASON} (SEVERE) and, once
     * the damaged file has been moved aside, persisted so a further restart stays paused. Never throws.
     *
     * @return true if a pause was applied (restored or fail-closed)
     */
    public static boolean restoreEmergencyPause(ProviderSafetyStateStore store, LotteryService lotteryService) {
        if (store == null || lotteryService == null) return false;
        try {
            if (store.getLoadStatus() == ProviderSafetyStateStore.LoadStatus.CORRUPT) {
                String reason = ProviderSafetyStateStore.FAIL_CLOSED_REASON;
                lotteryService.setEmergencyPause(true, reason);
                // Re-write a valid paused state only when the damaged file is safely kept as *.corrupt-*; if it could
                // not be moved it stays in place and the next start fails closed again.
                boolean persisted = store.isCorruptFileMovedAside() && store.recordEmergencyPause(true, reason);
                logger.severe("[ProviderSafety] Provider safety state file was unreadable: emergency pause ACTIVE (fail-closed, reason="
                        + reason + ", persisted=" + persisted + ") before the auto-participation scheduler start. "
                        + "Review the *.corrupt-* file, then clear only with POST /internal/lottery/emergency-pause {\"paused\":false}.");
                return true;
            }
            if (!store.isEmergencyPaused()) return false;
            String reason = store.getEmergencyPauseReason();
            if (reason == null || reason.isBlank()) reason = "RESTORED_OPERATOR_PAUSE";
            lotteryService.setEmergencyPause(true, reason);
            logger.warning("[ProviderSafety] Restored persisted operator emergency pause (reason=" + reason
                    + ") before the auto-participation scheduler start. Clear only with POST /internal/lottery/emergency-pause {\"paused\":false}.");
            return true;
        } catch (Exception e) {
            logger.severe("[ProviderSafety] Failed to restore emergency pause: " + e.getMessage());
            return false;
        }
    }

    /** Restores the emergency pause, then (and only then) schedules the auto-participation tick. */
    public static ScheduledFuture<?> restoreThenScheduleAutoParticipate(
            ProviderSafetyStateStore store,
            LotteryService lotteryService,
            ScheduledExecutorService scheduler,
            Runnable tick,
            long initialDelay,
            long delay,
            TimeUnit unit) {
        restoreEmergencyPause(store, lotteryService);
        return scheduler.scheduleWithFixedDelay(tick, initialDelay, delay, unit);
    }
}
