package com.bigoplatform.accounts;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.LongSupplier;
import java.util.logging.Logger;

/**
 * Global, persistent circuit breaker for BIGO LBS logins (PCS_LoginLbs, URI 512257).
 *
 * <p>BIGO answers PCS_LoginLbs with resCode 466 ("Temporary Cooldown Active, wait at least 60 seconds")
 * when this server logs in too often. Retrying inside that window keeps the cooldown armed. This breaker:
 * <ul>
 *   <li>opens on any real LBS 466, for 5 min on the first one; each further 466 seen after the breaker has
 *       closed again doubles the window, capped at 60 min;</li>
 *   <li>while open, {@link #tryAcquire()} refuses every LBS login so that no socket is opened;</li>
 *   <li>once the window has passed, lets exactly one probe login through at a time ("half-open");</li>
 *   <li>release 5: a half-open probe that ends in anything other than a success or a 466 (e.g. a 401, a transport
 *       error) still counts as the probe and starts a probe-spacing window of {@link #PROBE_SPACING_MS}: no further
 *       LBS login until it passes (2026-12-09: about 48 sequential 401 probes got through an unspaced half-open);</li>
 *   <li>release 5: a genuine successful LBS login halves {@code consecutive466} (rounding down) instead of resetting
 *       it, so one lucky success no longer erases the escalation. The breaker is CLOSED again once the count reaches
 *       0. Cached-token or Linkd-only successes never count;</li>
 *   <li>persists {@code openUntilMs} and {@code consecutive466} atomically (temp file and then rename) so a
 *       restart during a cooldown does not fire an immediate LBS login.</li>
 * </ul>
 *
 * <p>Only resCode 466 trips the breaker. 429 (RATE_LIMIT_EXCEEDED in {@link AuthErrorCatalog}) is never
 * treated like 466 by any existing caller, and 453/456/522 are SMS-PIN request codes rather than LBS login
 * results, so they are deliberately left out.
 */
public final class LbsLoginCircuitBreaker {
    private static final Logger logger = Logger.getLogger(LbsLoginCircuitBreaker.class.getName());

    public static final String SUPPRESSED_MARKER = "LBS_LOGIN_SUPPRESSED_LOCAL_COOLDOWN";
    public static final String DEFAULT_STATE_FILE_NAME = "lbs_login_circuit_breaker.json";
    /** Optional override of the state file location (absolute or relative to the working directory). */
    public static final String STATE_FILE_PROPERTY = "bigo.lbsBreaker.stateFile";

    public static final long BASE_COOLDOWN_MS = 5L * 60_000L;
    public static final long MAX_COOLDOWN_MS = 60L * 60_000L;
    /** A probe that has been in flight this long is assumed lost (the LBS socket read timeout is far shorter). */
    static final long PROBE_STALE_MS = 2L * 60_000L;
    /** Release 5: minimum spacing between half-open probes after a probe that neither succeeded nor got a 466. */
    public static final long PROBE_SPACING_MS = 5L * 60_000L;

    /** Outcome of {@link #tryAcquire()}. */
    public static final class Permit {
        public final boolean allowed;
        public final boolean probe;
        public final long openUntilMs;
        public final int consecutive466;
        public final String reason;

        Permit(boolean allowed, boolean probe, long openUntilMs, int consecutive466, String reason) {
            this.allowed = allowed;
            this.probe = probe;
            this.openUntilMs = openUntilMs;
            this.consecutive466 = consecutive466;
            this.reason = reason;
        }
    }

    private final File stateFile;
    private final LongSupplier clock;
    private long openUntilMs = 0L;
    private int consecutive466 = 0;
    private long lastOpenedAtMs = 0L;
    private String lastSource = null;
    private long probeStartedAtMs = 0L;
    private boolean probeInFlight = false;
    /** Release 5: no half-open probe before this time (set after a non-466 probe failure). Persisted. */
    private long nextProbeAtMs = 0L;

    public LbsLoginCircuitBreaker(File stateFile) {
        this(stateFile, System::currentTimeMillis);
    }

    public LbsLoginCircuitBreaker(File stateFile, LongSupplier clock) {
        this.stateFile = stateFile;
        this.clock = clock != null ? clock : System::currentTimeMillis;
        load();
    }

    /**
     * The production state file: {@code data/lbs_login_circuit_breaker.json} in the working directory (the same
     * relative {@code data} directory as {@code accounts.txt} and {@code lbs_session_*.json}). Under
     * {@code bigo.test.mode=true} (set by the Gradle test task) the default is in-memory (null) so tests never
     * write production data, unless {@link #STATE_FILE_PROPERTY} names a file explicitly.
     */
    public static File defaultStateFile() {
        String override = System.getProperty(STATE_FILE_PROPERTY);
        if (override != null && !override.isBlank()) return new File(override.trim());
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode"))) return null;
        return new File("data", DEFAULT_STATE_FILE_NAME);
    }

    static long cooldownForCount(int count) {
        long ms = BASE_COOLDOWN_MS;
        for (int i = 1; i < count && ms < MAX_COOLDOWN_MS; i++) ms *= 2;
        return Math.min(ms, MAX_COOLDOWN_MS);
    }

    /**
     * Must be called (and must return allowed) before any PCS_LoginLbs is sent. Never blocks or sleeps.
     * Every allowed permit must be followed by exactly one {@link #recordOutcome} call.
     */
    public synchronized Permit tryAcquire() {
        long now = clock.getAsLong();
        if (now < openUntilMs) {
            return new Permit(false, false, openUntilMs, consecutive466, "OPEN");
        }
        if (consecutive466 > 0) {
            // Half-open: the cooldown has passed but no LBS login has succeeded yet. One probe at a time.
            if (probeInFlight && now - probeStartedAtMs < PROBE_STALE_MS) {
                return new Permit(false, false, openUntilMs, consecutive466, "HALF_OPEN_PROBE_IN_FLIGHT");
            }
            if (now < nextProbeAtMs) {
                // The last probe failed without a 466 (e.g. 401): spaced probe window, at most one probe per PROBE_SPACING_MS.
                return new Permit(false, false, nextProbeAtMs, consecutive466, "HALF_OPEN_PROBE_SPACING");
            }
            probeInFlight = true;
            probeStartedAtMs = now;
            return new Permit(true, true, openUntilMs, consecutive466, "HALF_OPEN_PROBE");
        }
        return new Permit(true, false, 0L, 0, "CLOSED");
    }

    /**
     * Records the raw LBS result of an allowed login. Must be given the PCS_LoginLbs result itself, never a
     * cached-token fallback result.
     */
    public synchronized void recordOutcome(Permit permit, boolean lbsSuccess, int resCode, String source) {
        boolean wasProbe = permit != null && permit.probe;
        if (wasProbe) {
            probeInFlight = false;
            probeStartedAtMs = 0L;
        }
        long now = clock.getAsLong();
        if (lbsSuccess) {
            if (consecutive466 != 0 || openUntilMs != 0L || nextProbeAtMs != 0L) {
                int before = consecutive466;
                consecutive466 = Math.max(0, consecutive466) / 2; // decay, not reset
                openUntilMs = 0L;
                nextProbeAtMs = 0L;
                lastSource = source;
                persist();
                logger.info("[LbsBreaker] Real LBS login success (" + source + "): 466 count decayed " + before + " -> " + consecutive466
                        + (consecutive466 == 0 ? " (breaker CLOSED)." : " (still HALF_OPEN: one probe at a time)."));
            }
            return;
        }
        if (!isCooldownCode(resCode)) {
            if (wasProbe && consecutive466 > 0 && now >= openUntilMs) {
                // Release 5: a non-466 probe outcome (401, transport error, ...) still used up the probe.
                nextProbeAtMs = now + PROBE_SPACING_MS;
                lastSource = source;
                persist();
                logger.warning("[LbsBreaker] Half-open probe (" + source + ") ended without success (resCode " + resCode
                        + "); next probe not before " + Instant.ofEpochMilli(nextProbeAtMs) + ".");
            }
            return;
        }
        if (now < openUntilMs) {
            // Another login that was already in flight when the breaker opened. Same cooldown episode: no escalation.
            logger.warning("[LbsBreaker] LBS 466 (" + source + ") while breaker already open until "
                    + Instant.ofEpochMilli(openUntilMs) + "; not escalating.");
            return;
        }
        consecutive466 = Math.max(0, consecutive466) + 1;
        long cooldown = cooldownForCount(consecutive466);
        openUntilMs = now + cooldown;
        nextProbeAtMs = 0L;
        lastOpenedAtMs = now;
        lastSource = source;
        persist();
        logger.warning("[LbsBreaker] BIGO LBS 466 (" + source + "): breaker OPEN for " + (cooldown / 60_000L)
                + "m until " + Instant.ofEpochMilli(openUntilMs) + " (consecutive 466 #" + consecutive466 + "). All LBS logins suppressed locally.");
    }

    public static boolean isCooldownCode(int resCode) {
        return resCode == 466;
    }

    public synchronized boolean isOpen() {
        return clock.getAsLong() < openUntilMs;
    }

    public synchronized long getOpenUntilMs() { return openUntilMs; }

    /** Release 5: epoch ms before which no half-open probe is admitted (0 when not spacing). */
    public synchronized long getNextProbeAtMs() { return nextProbeAtMs; }

    /**
     * Release 5: true when a {@link #tryAcquire()} now would be refused for timing reasons (open window, probe spacing
     * or a fresh probe in flight). Does not take a permit. Used by callers that must not even start side effects
     * (socket reset, session detach) when the login would be refused anyway.
     */
    public synchronized boolean isRefusingLogins() {
        long now = clock.getAsLong();
        if (now < openUntilMs) return true;
        if (consecutive466 <= 0) return false;
        if (probeInFlight && now - probeStartedAtMs < PROBE_STALE_MS) return true;
        return now < nextProbeAtMs;
    }

    public synchronized int getConsecutive466() { return consecutive466; }

    public File getStateFile() { return stateFile; }

    public synchronized Map<String, Object> snapshot() {
        Map<String, Object> m = new LinkedHashMap<>();
        long now = clock.getAsLong();
        m.put("open", now < openUntilMs);
        m.put("halfOpen", now >= openUntilMs && consecutive466 > 0);
        m.put("openUntilMs", openUntilMs);
        m.put("openUntil", openUntilMs > 0 ? Instant.ofEpochMilli(openUntilMs).toString() : null);
        m.put("consecutive466", consecutive466);
        m.put("nextProbeAtMs", nextProbeAtMs);
        m.put("nextProbeAt", nextProbeAtMs > 0 ? Instant.ofEpochMilli(nextProbeAtMs).toString() : null);
        m.put("stateFile", stateFile != null ? stateFile.getPath() : null);
        return m;
    }

    private void load() {
        if (stateFile == null || !stateFile.isFile()) return;
        long now = clock.getAsLong();
        try {
            String raw = Files.readString(stateFile.toPath(), StandardCharsets.UTF_8);
            Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(raw);
            if (map == null) throw new IllegalStateException("not a JSON object");
            long until = map.get("openUntilMs") instanceof Number n ? n.longValue() : 0L;
            int count = map.get("consecutive466") instanceof Number c ? c.intValue() : 0;
            long nextProbe = map.get("nextProbeAtMs") instanceof Number np ? np.longValue() : 0L;
            if (until > now + MAX_COOLDOWN_MS) until = now + MAX_COOLDOWN_MS; // never trust more than the cap
            if (nextProbe > now + PROBE_SPACING_MS) nextProbe = now + PROBE_SPACING_MS;
            this.nextProbeAtMs = Math.max(0L, nextProbe);
            this.openUntilMs = Math.max(0L, until);
            this.consecutive466 = Math.max(0, count);
            if (this.openUntilMs > now && this.consecutive466 == 0) this.consecutive466 = 1;
            logger.info("[LbsBreaker] Loaded LBS breaker state: "
                    + (this.openUntilMs > now ? ("OPEN until " + Instant.ofEpochMilli(this.openUntilMs)) : (this.consecutive466 > 0 ? "HALF_OPEN" : "CLOSED"))
                    + ", consecutive466=" + this.consecutive466 + ".");
        } catch (Exception e) {
            // Unreadable state: fail toward BIGO safety (one base cooldown) rather than firing logins at once.
            this.openUntilMs = now + BASE_COOLDOWN_MS;
            this.consecutive466 = Math.max(1, this.consecutive466);
            logger.warning("[LbsBreaker] Unreadable LBS breaker state file (" + e.getMessage() + "); opening for "
                    + (BASE_COOLDOWN_MS / 60_000L) + "m as a precaution.");
        }
    }

    private void persist() {
        if (stateFile == null) return;
        try {
            File dir = stateFile.getAbsoluteFile().getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("version", 1);
            m.put("openUntilMs", openUntilMs);
            m.put("openUntil", openUntilMs > 0 ? Instant.ofEpochMilli(openUntilMs).toString() : null);
            m.put("consecutive466", consecutive466);
            m.put("nextProbeAtMs", nextProbeAtMs);
            m.put("lastOpenedAtMs", lastOpenedAtMs);
            m.put("lastSource", lastSource);
            m.put("updatedAt", Instant.ofEpochMilli(clock.getAsLong()).toString());
            File tmp = new File(dir, stateFile.getName() + ".tmp");
            Files.writeString(tmp.toPath(), com.bigoplatform.util.JsonUtil.stringify(m), StandardCharsets.UTF_8);
            try {
                Files.move(tmp.toPath(), stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException amnse) {
                Files.move(tmp.toPath(), stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (Exception e) {
            logger.warning("[LbsBreaker] Failed to persist LBS breaker state: " + e.getMessage());
        }
    }
}
