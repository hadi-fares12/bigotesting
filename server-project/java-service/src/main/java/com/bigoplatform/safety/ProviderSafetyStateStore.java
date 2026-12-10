package com.bigoplatform.safety;

import java.io.File;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.nio.file.attribute.PosixFilePermission;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.logging.Logger;

/**
 * Persistent store for provider-safety pauses that must survive a Java service restart.
 *
 * <p>Holds:
 * <ul>
 *   <li>the Lottery directory circuit ({@code directoryCircuitOpenUntilMs} + reason), opened when BIGO answers
 *       {@code userInBlackList=1} for more than one account within 24h;</li>
 *   <li>the per-account directory restrictions (accountId -&gt; epoch ms), expired entries pruned on every write;</li>
 *   <li>the recent {@code userInBlackList=1} event times (last 24h) that drive the circuit;</li>
 *   <li>the operator emergency pause ({@code emergencyPaused} + reason). Only an explicit operator
 *       {@code POST /internal/lottery/emergency-pause {"paused":false}} clears it.</li>
 * </ul>
 *
 * <p>File: {@code data/provider_safety_state.json} (override with {@code -Dbigo.providerSafety.stateFile}).
 * Writes go to a temp file in the same directory (owner-only 0600 where POSIX permissions exist), are fsynced and
 * then renamed over the target atomically, so a crash can never leave a partial state file.
 *
 * <p>Reads never throw. A missing file restores nothing (normal first boot). A file that exists but is unreadable /
 * corrupt FAILS CLOSED: no circuit or restriction value is taken from it, but the store reports the operator
 * emergency pause as ACTIVE with reason {@link #FAIL_CLOSED_REASON}; it is logged at SEVERE and moved aside to
 * {@code <name>.corrupt-<epochMs>} so it is kept for review and not silently overwritten. A corrupt file can never
 * clear a pause that is already active in memory.
 */
public final class ProviderSafetyStateStore {
    private static final Logger logger = Logger.getLogger(ProviderSafetyStateStore.class.getName());

    public static final String DEFAULT_STATE_FILE_NAME = "provider_safety_state.json";
    /** Optional override of the state file location (absolute or relative to the working directory). */
    public static final String STATE_FILE_PROPERTY = "bigo.providerSafety.stateFile";
    public static final int VERSION = 1;
    static final long BLACKLIST_EVENT_WINDOW_MS = 86_400_000L;
    /** Emergency-pause reason used when the state file exists but cannot be read / parsed (fail-closed). */
    public static final String FAIL_CLOSED_REASON = "STATE_FILE_UNREADABLE_FAIL_CLOSED";

    public enum LoadStatus { IN_MEMORY, MISSING, LOADED, CORRUPT }

    private static final Map<String, ProviderSafetyStateStore> SHARED = new ConcurrentHashMap<>();

    private final File stateFile;
    private final LongSupplier clock;
    private LoadStatus loadStatus;
    private String loadError;
    /** True when a corrupt state file was renamed to *.corrupt-* (so a new write cannot destroy the evidence). */
    private boolean corruptFileMovedAside;

    private long directoryCircuitOpenUntilMs = 0L;
    private String directoryCircuitReason = null;
    private final Map<String, Long> accountRestrictedUntil = new LinkedHashMap<>();
    private final List<Long> directoryBlacklistEventsMs = new ArrayList<>();
    private boolean emergencyPaused = false;
    private String emergencyPauseReason = null;
    private long updatedAtMs = 0L;

    /** Test hook: runs after the temp file is written and before the atomic rename. */
    volatile Runnable beforeRenameHook = null;

    public ProviderSafetyStateStore(File stateFile) {
        this(stateFile, System::currentTimeMillis);
    }

    public ProviderSafetyStateStore(File stateFile, LongSupplier clock) {
        this.stateFile = stateFile;
        this.clock = clock != null ? clock : System::currentTimeMillis;
        load();
    }

    /**
     * Production state file: {@code data/provider_safety_state.json} in the working directory. Under
     * {@code bigo.test.mode=true} the default is in-memory (null) so tests never write production data, unless
     * {@link #STATE_FILE_PROPERTY} names a file explicitly.
     */
    public static File defaultStateFile() {
        String override = System.getProperty(STATE_FILE_PROPERTY);
        if (override != null && !override.isBlank()) return new File(override.trim());
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode"))) return null;
        return new File("data", DEFAULT_STATE_FILE_NAME);
    }

    /**
     * The process-wide store for {@link #defaultStateFile()}: one instance per file so every writer
     * (MobileAuthenticationService, LotteryDirectoryHandler, Application) merges into the same state. When the
     * default is in-memory (test mode without override) a fresh, unshared instance is returned so tests stay isolated.
     */
    public static ProviderSafetyStateStore shared() {
        File f = defaultStateFile();
        if (f == null) return new ProviderSafetyStateStore(null);
        return SHARED.computeIfAbsent(f.getAbsolutePath(), k -> new ProviderSafetyStateStore(f));
    }

    // ---------------------------------------------------------------- directory circuit

    public synchronized long getDirectoryCircuitOpenUntilMs() { return directoryCircuitOpenUntilMs; }

    public synchronized String getDirectoryCircuitReason() { return directoryCircuitReason; }

    /** Opens or extends the circuit. Never shortens it. Returns whether the state file was written. */
    public synchronized boolean recordDirectoryCircuitOpen(long untilMs, String reason) {
        if (untilMs > directoryCircuitOpenUntilMs) {
            directoryCircuitOpenUntilMs = untilMs;
        }
        directoryCircuitReason = reason;
        return persist();
    }

    // ---------------------------------------------------------------- account restrictions

    /** Unexpired account restrictions (accountId -&gt; epoch ms). */
    public synchronized Map<String, Long> getActiveAccountRestrictions() {
        long now = clock.getAsLong();
        Map<String, Long> out = new LinkedHashMap<>();
        accountRestrictedUntil.forEach((acc, until) -> { if (until != null && until > now) out.put(acc, until); });
        return out;
    }

    /** Sets or extends one account restriction. Never shortens it. Returns whether the state file was written. */
    public synchronized boolean recordAccountRestriction(String accountId, long untilMs) {
        if (accountId == null || accountId.isBlank()) return false;
        Long prev = accountRestrictedUntil.get(accountId);
        if (prev == null || untilMs > prev) accountRestrictedUntil.put(accountId, untilMs);
        return persist();
    }

    // ---------------------------------------------------------------- blacklist events

    public synchronized List<Long> getRecentDirectoryBlacklistEvents() {
        long cutoff = clock.getAsLong() - BLACKLIST_EVENT_WINDOW_MS;
        List<Long> out = new ArrayList<>();
        for (Long t : directoryBlacklistEventsMs) if (t != null && t >= cutoff) out.add(t);
        return out;
    }

    /** Records an event in memory only; it is written with the next account-restriction / circuit write. */
    public synchronized void addDirectoryBlacklistEvent(long atMs) {
        directoryBlacklistEventsMs.add(atMs);
    }

    // ---------------------------------------------------------------- emergency pause

    public synchronized boolean isEmergencyPaused() { return emergencyPaused; }

    public synchronized String getEmergencyPauseReason() { return emergencyPauseReason; }

    /** Records the operator emergency pause. Returns whether the state file was written. */
    public synchronized boolean recordEmergencyPause(boolean paused, String reason) {
        emergencyPaused = paused;
        emergencyPauseReason = reason;
        return persist();
    }

    // ---------------------------------------------------------------- inspection

    public File getStateFile() { return stateFile; }

    public synchronized LoadStatus getLoadStatus() { return loadStatus; }

    /** Whether a corrupt state file was moved aside at load (only meaningful when {@link LoadStatus#CORRUPT}). */
    public synchronized boolean isCorruptFileMovedAside() { return corruptFileMovedAside; }

    public synchronized Map<String, Object> snapshot() {
        long now = clock.getAsLong();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("stateFile", stateFile != null ? stateFile.getPath() : null);
        m.put("loadStatus", loadStatus.name());
        if (loadError != null) m.put("loadError", loadError);
        m.put("directoryCircuitOpen", directoryCircuitOpenUntilMs > now);
        m.put("directoryCircuitOpenUntil", directoryCircuitOpenUntilMs > 0 ? Instant.ofEpochMilli(directoryCircuitOpenUntilMs).toString() : null);
        m.put("directoryCircuitReason", directoryCircuitReason);
        Map<String, Object> restricted = new LinkedHashMap<>();
        getActiveAccountRestrictions().forEach((a, u) -> restricted.put(a, Instant.ofEpochMilli(u).toString()));
        m.put("accountRestrictedUntil", restricted);
        m.put("emergencyPaused", emergencyPaused);
        m.put("emergencyPauseReason", emergencyPauseReason);
        m.put("updatedAt", updatedAtMs > 0 ? Instant.ofEpochMilli(updatedAtMs).toString() : null);
        return m;
    }

    // ---------------------------------------------------------------- IO

    private void load() {
        if (stateFile == null) { loadStatus = LoadStatus.IN_MEMORY; return; }
        if (!stateFile.exists()) {
            loadStatus = LoadStatus.MISSING;
            logger.info("[ProviderSafety] No provider safety state file at " + stateFile.getPath() + "; nothing to restore.");
            return;
        }
        long now = clock.getAsLong();
        try {
            if (!stateFile.isFile()) throw new IllegalStateException("state path exists but is not a regular file");
            String raw = Files.readString(stateFile.toPath(), StandardCharsets.UTF_8);
            // JsonUtil is lenient about a missing closing brace: require a complete object so a truncated file is CORRUPT.
            if (!raw.trim().endsWith("}")) throw new IllegalStateException("truncated (no closing brace)");
            Object parsed = com.bigoplatform.util.JsonUtil.parse(raw);
            if (!(parsed instanceof Map<?, ?> map)) throw new IllegalStateException("not a JSON object");
            if (!(map.get("version") instanceof Number v)) throw new IllegalStateException("missing version");
            if (v.intValue() > VERSION) throw new IllegalStateException("unsupported version " + v.intValue());

            // Parse everything into locals first: a half-valid file restores nothing.
            long circuitUntil = longField(map, "directoryCircuitOpenUntilMs");
            String circuitReason = map.get("directoryCircuitReason") instanceof String s ? s : null;
            Map<String, Long> restrictions = new LinkedHashMap<>();
            Object r = map.get("accountRestrictedUntil");
            if (r != null && !(r instanceof Map)) throw new IllegalStateException("accountRestrictedUntil is not an object");
            if (r instanceof Map<?, ?> rm) {
                for (Map.Entry<?, ?> e : rm.entrySet()) {
                    if (!(e.getValue() instanceof Number n)) throw new IllegalStateException("bad restriction value for " + e.getKey());
                    if (n.longValue() > now) restrictions.put(String.valueOf(e.getKey()), n.longValue());
                }
            }
            List<Long> events = new ArrayList<>();
            if (map.get("directoryBlacklistEventsMs") instanceof List<?> el) {
                for (Object o : el) if (o instanceof Number n && n.longValue() >= now - BLACKLIST_EVENT_WINDOW_MS) events.add(n.longValue());
            }
            Object ep = map.get("emergencyPaused");
            // Every file this store writes (and the release4 seed) carries emergencyPaused: absent means damaged.
            if (!(ep instanceof Boolean)) throw new IllegalStateException("emergencyPaused is missing or not a boolean");
            boolean paused = Boolean.TRUE.equals(ep);
            String pauseReason = map.get("emergencyPauseReason") instanceof String s ? s : null;

            if (circuitUntil > now) {
                directoryCircuitOpenUntilMs = circuitUntil;
                directoryCircuitReason = circuitReason;
            }
            accountRestrictedUntil.putAll(restrictions);
            directoryBlacklistEventsMs.addAll(events);
            emergencyPaused = paused;
            emergencyPauseReason = pauseReason;
            updatedAtMs = longField(map, "updatedAtMs");
            loadStatus = LoadStatus.LOADED;
            logger.info("[ProviderSafety] Loaded provider safety state from " + stateFile.getPath()
                    + ": directoryCircuit=" + (directoryCircuitOpenUntilMs > now ? "OPEN until " + Instant.ofEpochMilli(directoryCircuitOpenUntilMs) : "closed")
                    + ", restrictedAccounts=" + accountRestrictedUntil.size()
                    + ", emergencyPaused=" + emergencyPaused + ".");
        } catch (Exception e) {
            loadStatus = LoadStatus.CORRUPT;
            loadError = e.getClass().getSimpleName() + ": " + e.getMessage();
            // FAIL CLOSED: nothing is taken from the damaged file, but the operator emergency pause is reported ACTIVE.
            emergencyPaused = true;
            emergencyPauseReason = FAIL_CLOSED_REASON;
            File aside = new File(stateFile.getAbsoluteFile().getParentFile(), stateFile.getName() + ".corrupt-" + now);
            boolean moved = false;
            try {
                Files.move(stateFile.toPath(), aside.toPath(), StandardCopyOption.REPLACE_EXISTING);
                moved = true;
            } catch (Exception moveEx) {
                // keep going: fail closed either way
            }
            corruptFileMovedAside = moved;
            logger.severe("[ProviderSafety] Provider safety state file " + stateFile.getPath() + " is unreadable ("
                    + loadError + "); circuit/restrictions NOT restored; emergency pause FAILS CLOSED (reason="
                    + FAIL_CLOSED_REASON + ")."
                    + (moved ? " Moved aside to " + aside.getName() + " for review." : " Could not move it aside."));
        }
    }

    private static long longField(Map<?, ?> map, String key) {
        Object o = map.get(key);
        if (o == null) return 0L;
        if (o instanceof Number n) return n.longValue();
        throw new IllegalStateException(key + " is not a number");
    }

    private boolean persist() {
        long now = clock.getAsLong();
        // prune expired entries
        accountRestrictedUntil.values().removeIf(u -> u == null || u <= now);
        directoryBlacklistEventsMs.removeIf(t -> t == null || t < now - BLACKLIST_EVENT_WINDOW_MS);
        updatedAtMs = now;
        if (stateFile == null) return false;
        Path tmp = null;
        try {
            File dir = stateFile.getAbsoluteFile().getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("version", VERSION);
            m.put("directoryCircuitOpenUntilMs", directoryCircuitOpenUntilMs);
            m.put("directoryCircuitOpenUntil", directoryCircuitOpenUntilMs > 0 ? Instant.ofEpochMilli(directoryCircuitOpenUntilMs).toString() : null);
            m.put("directoryCircuitReason", directoryCircuitReason);
            m.put("accountRestrictedUntil", new LinkedHashMap<>(accountRestrictedUntil));
            m.put("directoryBlacklistEventsMs", new ArrayList<>(directoryBlacklistEventsMs));
            m.put("emergencyPaused", emergencyPaused);
            m.put("emergencyPauseReason", emergencyPauseReason);
            m.put("updatedAtMs", updatedAtMs);
            m.put("updatedAt", Instant.ofEpochMilli(updatedAtMs).toString());
            byte[] bytes = com.bigoplatform.util.JsonUtil.stringify(m).getBytes(StandardCharsets.UTF_8);

            tmp = createOwnerOnlyTemp(dir != null ? dir.toPath() : Path.of("."), stateFile.getName());
            try (FileChannel ch = FileChannel.open(tmp, StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING)) {
                ByteBuffer buf = ByteBuffer.wrap(bytes);
                while (buf.hasRemaining()) ch.write(buf);
                ch.force(true);
            }
            Runnable hook = beforeRenameHook;
            if (hook != null) hook.run();
            try {
                Files.move(tmp, stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException amnse) {
                Files.move(tmp, stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            tmp = null;
            restrictPermissions(stateFile.toPath());
            return true;
        } catch (Exception e) {
            logger.warning("[ProviderSafety] Failed to persist provider safety state to " + stateFile.getPath() + ": " + e.getMessage());
            return false;
        } finally {
            if (tmp != null) {
                try { Files.deleteIfExists(tmp); } catch (IOException ignored) {}
            }
        }
    }

    private static Path createOwnerOnlyTemp(Path dir, String baseName) throws IOException {
        try {
            Set<PosixFilePermission> perms = PosixFilePermissions.fromString("rw-------");
            return Files.createTempFile(dir, baseName + ".", ".tmp", PosixFilePermissions.asFileAttribute(perms));
        } catch (UnsupportedOperationException notPosix) {
            Path p = Files.createTempFile(dir, baseName + ".", ".tmp");
            File f = p.toFile();
            f.setReadable(false, false); f.setReadable(true, true);
            f.setWritable(false, false); f.setWritable(true, true);
            return p;
        }
    }

    private static void restrictPermissions(Path p) {
        try {
            Files.setPosixFilePermissions(p, PosixFilePermissions.fromString("rw-------"));
        } catch (UnsupportedOperationException | IOException ignored) {
            // not a POSIX file system (Windows): ACLs inherited from data/ apply
        }
    }

    /** Test helper: an unmodifiable view of the raw (unpruned) account map. */
    synchronized Map<String, Long> rawAccountRestrictions() {
        return Collections.unmodifiableMap(new LinkedHashMap<>(accountRestrictedUntil));
    }
}
