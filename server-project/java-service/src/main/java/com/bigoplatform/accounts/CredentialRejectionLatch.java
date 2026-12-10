package com.bigoplatform.accounts;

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
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.LongSupplier;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Persistent per-account credential-rejection latch (release 5).
 *
 * <p>Why: on 2026-12-09 BIGO answered 246 password logins across 71 accounts with LBS resCode 401 ("Invalid
 * Credentials"), because automated paths (AutoRenewal, Node autoRelogin -> /reconnect + /relogin, AutoHeal, vault
 * auto-relogin) kept re-sending the same rejected vault password after every LBS breaker close.
 *
 * <p>Contract (small on purpose; a later credential-recovery workstream builds on it):
 * <ul>
 *   <li>{@link #latch} is called only after a REAL provider answer: PCS_LoginLbs resCode 401 received from
 *       BIGO (failureSource REMOTE_GATEWAY). Never for a local refusal, a 466 or a transport error.</li>
 *   <li>While an account is latched, every AUTOMATED password login for it is refused locally, without a socket.
 *       {@link MobileAuthenticationService} enforces this; {@link AccountPolicyGuard} reports it.</li>
 *   <li>A latch is NOT a ban: status is {@link #STATUS} ("OWNER_ACTION_REQUIRED"), reason {@link #REASON}
 *       ("CREDENTIAL_REJECTED_BY_PROVIDER"). Nothing here writes BANNED, the permanent blacklist or any
 *       permanent restriction.</li>
 *   <li>{@link #clearAfterInteractiveProviderSuccess} is the ONLY way to clear it. Its single production caller is
 *       {@link MobileAuthenticationService#authenticateMobile(String, String, String, String, String, boolean)}
 *       with {@code interactive=true}, after BIGO returned a real LBS success for that same account. A local
 *       credential save, a vault update, a cached-token Linkd "success" or any automated path never clears it.</li>
 *   <li>Persistence: {@code data/credential_rejection_latch.json} (override: system property
 *       {@link #STATE_FILE_PROPERTY}); temp file in the same directory, fsync, atomic rename, owner-only (0600).
 *       Under {@code bigo.test.mode=true} the default is in memory.</li>
 *   <li>An unreadable state file is copied aside to {@code *.corrupt-<ms>} and every account id that can still
 *       be recognised in it stays latched (fail toward provider safety).</li>
 *   <li>Release 5 QA fix: because an unreadable file can have lost latched accounts that cannot be recognised any
 *       more, it also sets a persisted global fail-closed flag ({@link #isFailClosedAll()}): every AUTOMATED password
 *       login, for every account, is refused locally ({@link #STATE_UNREADABLE_MARKER}) until an operator reviews the
 *       {@code *.corrupt-*} copy and removes the flag from the state file with Java stopped. Healthy stored sessions
 *       (Linkd reuse, wallet/profile reads) and interactive owner logins are not affected. If the repaired state
 *       cannot be written, the damaged file stays in place so the next start fails closed again.</li>
 * </ul>
 * Contains no secrets: account id, timestamps, resCode and a source label only.
 */
public final class CredentialRejectionLatch {
    private static final Logger logger = Logger.getLogger(CredentialRejectionLatch.class.getName());

    public static final String STATUS = "OWNER_ACTION_REQUIRED";
    public static final String REASON = "CREDENTIAL_REJECTED_BY_PROVIDER";
    /** failureMarker / reason of a locally refused automated login. */
    public static final String REFUSAL_MARKER = "CREDENTIAL_REJECTED_LATCHED";
    /** failureMarker / reason of an automated login refused because the latch state file was unreadable (fail-closed). */
    public static final String STATE_UNREADABLE_MARKER = "CREDENTIAL_LATCH_STATE_UNREADABLE";
    public static final String DEFAULT_STATE_FILE_NAME = "credential_rejection_latch.json";
    public static final String STATE_FILE_PROPERTY = "bigo.credentialLatch.stateFile";
    static final int VERSION = 1;

    public enum LoadStatus { IN_MEMORY, MISSING, LOADED, CORRUPT_SALVAGED }

    /** One latched account. Immutable snapshot. */
    public static final class Entry {
        public final String accountId;
        public final long latchedAtMs;
        public final long lastRejectedAtMs;
        public final int rejectionCount;
        public final int resCode;
        public final String source;

        Entry(String accountId, long latchedAtMs, long lastRejectedAtMs, int rejectionCount, int resCode, String source) {
            this.accountId = accountId;
            this.latchedAtMs = latchedAtMs;
            this.lastRejectedAtMs = lastRejectedAtMs;
            this.rejectionCount = rejectionCount;
            this.resCode = resCode;
            this.source = source;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", accountId);
            m.put("status", STATUS);
            m.put("reason", REASON);
            m.put("resCode", resCode);
            m.put("latchedAtMs", latchedAtMs);
            m.put("latchedAt", latchedAtMs > 0 ? Instant.ofEpochMilli(latchedAtMs).toString() : null);
            m.put("lastRejectedAtMs", lastRejectedAtMs);
            m.put("lastRejectedAt", lastRejectedAtMs > 0 ? Instant.ofEpochMilli(lastRejectedAtMs).toString() : null);
            m.put("rejectionCount", rejectionCount);
            m.put("source", source);
            m.put("clearedBy", "Owner-initiated interactive login for this account with a real BIGO LBS success");
            return m;
        }
    }

    private static final Map<String, CredentialRejectionLatch> SHARED = new ConcurrentHashMap<>();
    private static volatile CredentialRejectionLatch testShared;

    private final File stateFile;
    private final LongSupplier clock;
    private final Map<String, Entry> entries = new TreeMap<>();
    /** Automated attempts refused since start (memory only: a refusal is not worth a disk write). */
    private final Map<String, Integer> refusedCounts = new ConcurrentHashMap<>();
    private LoadStatus loadStatus;
    /** QA fix: set (and persisted) when the state file was unreadable; refuses every automated password login. */
    private boolean failClosedAll = false;
    private String failClosedReason = null;
    private long failClosedSinceMs = 0L;

    public CredentialRejectionLatch(File stateFile) {
        this(stateFile, System::currentTimeMillis);
    }

    public CredentialRejectionLatch(File stateFile, LongSupplier clock) {
        this.stateFile = stateFile;
        this.clock = clock != null ? clock : System::currentTimeMillis;
        load();
    }

    /** {@code data/credential_rejection_latch.json}, the property override, or null (in memory) in test mode. */
    public static File defaultStateFile() {
        String override = System.getProperty(STATE_FILE_PROPERTY);
        if (override != null && !override.isBlank()) return new File(override.trim());
        if ("true".equalsIgnoreCase(System.getProperty("bigo.test.mode"))) return null;
        return new File("data", DEFAULT_STATE_FILE_NAME);
    }

    /**
     * Process-wide latch for {@link #defaultStateFile()} (one instance per file), shared by
     * MobileAuthenticationService, AccountPolicyGuard and AccountHandler. In test mode without an override this is
     * one process-wide in-memory instance (tests that use it must clear what they add).
     */
    public static CredentialRejectionLatch shared() {
        File f = defaultStateFile();
        if (f == null) {
            CredentialRejectionLatch t = testShared;
            if (t == null) {
                synchronized (CredentialRejectionLatch.class) {
                    if (testShared == null) testShared = new CredentialRejectionLatch(null);
                    t = testShared;
                }
            }
            return t;
        }
        return SHARED.computeIfAbsent(f.getAbsolutePath(), k -> new CredentialRejectionLatch(f));
    }

    /**
     * Default for a new MobileAuthenticationService: the shared latch in production; in test mode (no override) a
     * fresh in-memory latch so the many existing tests that provoke a 401 stay isolated from each other.
     */
    static CredentialRejectionLatch defaultForService() {
        return defaultStateFile() == null ? new CredentialRejectionLatch(null) : shared();
    }

    private static String norm(String accountId) {
        if (accountId == null) return null;
        String k = accountId.trim();
        return k.isEmpty() ? null : k;
    }

    public synchronized boolean isLatched(String accountId) {
        String k = norm(accountId);
        return k != null && entries.containsKey(k);
    }

    /**
     * QA fix: true while the latch state could not be read reliably. Every AUTOMATED password login for every account
     * must then be refused locally (latched accounts may have been lost from the unreadable file). Never cleared by
     * code: an operator removes {@code failClosedAll} from the state file with Java stopped, after reviewing the
     * {@code *.corrupt-*} copy.
     */
    public synchronized boolean isFailClosedAll() { return failClosedAll; }

    public synchronized String getFailClosedReason() { return failClosedReason; }

    public synchronized Entry get(String accountId) {
        String k = norm(accountId);
        return k == null ? null : entries.get(k);
    }

    /**
     * Records a REAL provider credential rejection (LBS 401 received from BIGO) for this account. Idempotent:
     * a repeated rejection only refreshes {@code lastRejectedAtMs} and the count. Returns whether it was persisted
     * (always false for an in-memory latch).
     */
    public synchronized boolean latch(String accountId, int resCode, String source) {
        String k = norm(accountId);
        if (k == null) return false;
        long now = clock.getAsLong();
        Entry prev = entries.get(k);
        Entry next = prev == null
                ? new Entry(k, now, now, 1, resCode, source)
                : new Entry(k, prev.latchedAtMs, now, prev.rejectionCount + 1, resCode, source);
        entries.put(k, next);
        if (prev == null) {
            logger.warning("[CredentialLatch] " + k + " latched: " + STATUS + " (" + REASON + ", resCode " + resCode
                    + ", source " + source + "). Automated password logins for this account are refused until an owner-initiated interactive login succeeds.");
        }
        return persist();
    }

    /** Notes a refused automated attempt (memory only, for the status view). */
    public void noteRefused(String accountId) {
        String k = norm(accountId);
        if (k != null) refusedCounts.merge(k, 1, Integer::sum);
    }

    /**
     * Clears the latch. Call ONLY after an owner-initiated, individual, interactive login for this account that BIGO
     * confirmed with a real LBS success (not a cached-token fallback, not a local save). Returns true if it was set.
     */
    public synchronized boolean clearAfterInteractiveProviderSuccess(String accountId, String source) {
        String k = norm(accountId);
        if (k == null || entries.remove(k) == null) return false;
        refusedCounts.remove(k);
        persist();
        logger.info("[CredentialLatch] " + k + " cleared after a real BIGO LBS success on an owner-initiated interactive login (" + source + ").");
        return true;
    }

    public synchronized List<Entry> list() {
        return new ArrayList<>(entries.values());
    }

    public File getStateFile() { return stateFile; }

    public synchronized LoadStatus getLoadStatus() { return loadStatus; }

    /** Read-only status view (no secrets). */
    public synchronized Map<String, Object> snapshot() {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("status", failClosedAll ? STATE_UNREADABLE_MARKER : (entries.isEmpty() ? "CLEAR" : STATUS));
        m.put("latchedCount", entries.size());
        m.put("loadStatus", loadStatus != null ? loadStatus.name() : null);
        m.put("persistent", stateFile != null);
        m.put("failClosedAll", failClosedAll);
        if (failClosedAll) {
            m.put("failClosedReason", failClosedReason);
            m.put("failClosedSince", failClosedSinceMs > 0 ? Instant.ofEpochMilli(failClosedSinceMs).toString() : null);
        }
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Entry e : entries.values()) rows.add(accountView(e));
        m.put("accounts", rows);
        return m;
    }

    /** Per-account read-only view; {@code latched=false} when the account has no latch. */
    public synchronized Map<String, Object> accountSnapshot(String accountId) {
        String k = norm(accountId);
        Entry e = k == null ? null : entries.get(k);
        if (e == null) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", k);
            m.put("latched", false);
            m.put("status", failClosedAll ? STATE_UNREADABLE_MARKER : "CLEAR");
            if (failClosedAll) m.put("automatedLoginsBlockedGlobally", true);
            return m;
        }
        Map<String, Object> v = accountView(e);
        if (failClosedAll) v.put("automatedLoginsBlockedGlobally", true);
        return v;
    }

    private Map<String, Object> accountView(Entry e) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("latched", true);
        m.putAll(e.toMap());
        m.put("refusedAutomatedAttemptsSinceStart", refusedCounts.getOrDefault(e.accountId, 0));
        return m;
    }

    // ------------------------------------------------------------------------------------------ persistence

    private static final Pattern ACCOUNT_ID_KEY = Pattern.compile("\"accountId\"\\s*:\\s*\"([^\"\\\\]{1,128})\"");
    /** QA fix: entry keys too ("<id>":{ ...), so an entry cut before its accountId field is still salvaged. */
    private static final Pattern ENTRY_KEY = Pattern.compile("\"([^\"\\\\]{1,128})\"\\s*:\\s*\\{");

    private void load() {
        if (stateFile == null) { loadStatus = LoadStatus.IN_MEMORY; return; }
        if (!stateFile.exists()) { loadStatus = LoadStatus.MISSING; return; }
        String raw = null;
        try {
            if (!stateFile.isFile()) throw new IOException("not a regular file");
            raw = Files.readString(stateFile.toPath(), StandardCharsets.UTF_8);
            if (!raw.trim().endsWith("}")) throw new IOException("truncated (no closing brace)");
            Map<String, Object> map = com.bigoplatform.util.JsonUtil.parseObject(raw);
            if (map == null) throw new IOException("not a JSON object");
            Object v = map.get("version");
            if (!(v instanceof Number n) || n.intValue() < 1 || n.intValue() > VERSION) throw new IOException("unsupported version");
            Object accounts = map.get("accounts");
            if (!(accounts instanceof Map<?, ?> am)) throw new IOException("accounts missing");
            for (Map.Entry<?, ?> me : am.entrySet()) {
                String k = norm(String.valueOf(me.getKey()));
                if (k == null || !(me.getValue() instanceof Map<?, ?> em)) throw new IOException("bad entry");
                entries.put(k, new Entry(k,
                        num(em.get("latchedAtMs")), num(em.get("lastRejectedAtMs")),
                        (int) Math.max(1, num(em.get("rejectionCount"))),
                        em.get("resCode") instanceof Number rc ? rc.intValue() : 401,
                        em.get("source") != null ? String.valueOf(em.get("source")) : "RESTORED"));
            }
            // QA fix: a persisted global fail-closed flag survives restarts until an operator removes it. Any value
            // other than an explicit false keeps it set (fail toward safety).
            if (map.containsKey("failClosedAll") && !Boolean.FALSE.equals(map.get("failClosedAll"))) {
                failClosedAll = true;
                failClosedReason = map.get("failClosedReason") != null ? String.valueOf(map.get("failClosedReason")) : "RESTORED";
                failClosedSinceMs = num(map.get("failClosedSinceMs"));
            }
            loadStatus = LoadStatus.LOADED;
            if (!entries.isEmpty()) {
                logger.warning("[CredentialLatch] Restored " + entries.size() + " latched account(s) (" + STATUS + "): " + entries.keySet());
            }
            if (failClosedAll) {
                logger.severe("[CredentialLatch] Latch state is FAIL-CLOSED (" + failClosedReason + "): every automated password "
                        + "login is refused until an operator reviews the *.corrupt-* copy and removes failClosedAll from "
                        + stateFile.getPath() + " with Java stopped.");
            }
        } catch (Exception e) {
            // Salvage every recognisable account id: they stay latched (provider safety first).
            entries.clear();
            long now = clock.getAsLong();
            if (raw != null) {
                Matcher mm = ACCOUNT_ID_KEY.matcher(raw);
                while (mm.find()) {
                    String k = norm(mm.group(1));
                    if (k != null) entries.putIfAbsent(k, new Entry(k, now, now, 1, 401, "SALVAGED_FROM_UNREADABLE_STATE"));
                }
                int accountsAt = raw.indexOf("\"accounts\"");
                if (accountsAt >= 0) {
                    Matcher km = ENTRY_KEY.matcher(raw);
                    km.region(accountsAt + "\"accounts\"".length(), raw.length());
                    while (km.find()) {
                        String k = norm(km.group(1));
                        if (k != null) entries.putIfAbsent(k, new Entry(k, now, now, 1, 401, "SALVAGED_FROM_UNREADABLE_STATE"));
                    }
                }
            }
            loadStatus = LoadStatus.CORRUPT_SALVAGED;
            // QA fix: accounts that could not be recognised may have been lost, so refuse EVERY automated password
            // login until an operator has reviewed the damaged file. Persisted below with the salvage.
            failClosedAll = true;
            failClosedReason = "STATE_FILE_UNREADABLE: " + e.getMessage();
            failClosedSinceMs = now;
            // QA fix: copy (not move) the evidence aside, then atomically replace the original with the salvaged,
            // fail-closed state. If either step fails the damaged file stays where it is, so the next start reads it
            // and fails closed again (a move followed by a failed write would have left NO file: an empty latch).
            boolean copied = false;
            boolean persisted = false;
            try {
                Path aside = stateFile.toPath().resolveSibling(stateFile.getName() + ".corrupt-" + now);
                Files.copy(stateFile.toPath(), aside, StandardCopyOption.COPY_ATTRIBUTES);
                copied = true;
            } catch (Exception ignored) { /* leave evidence in place */ }
            if (copied) persisted = persist();
            logger.log(Level.SEVERE, "[CredentialLatch] Unreadable latch state " + stateFile.getPath() + " (" + e.getMessage()
                    + "); copied aside=" + copied + ", repaired state persisted=" + persisted + "; " + entries.size()
                    + " account(s) salvaged and kept latched; FAIL-CLOSED: every automated password login is refused until an operator "
                    + "removes failClosedAll from the state file with Java stopped.");
        }
    }

    private static long num(Object o) {
        return o instanceof Number n ? n.longValue() : 0L;
    }

    private boolean persist() {
        if (stateFile == null) return false;
        Path tmp = null;
        try {
            File dir = stateFile.getAbsoluteFile().getParentFile();
            if (dir != null && !dir.exists()) dir.mkdirs();
            Map<String, Object> accounts = new LinkedHashMap<>();
            for (Entry e : entries.values()) accounts.put(e.accountId, e.toMap());
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("version", VERSION);
            m.put("updatedAt", Instant.ofEpochMilli(clock.getAsLong()).toString());
            if (failClosedAll) {
                m.put("failClosedAll", true);
                m.put("failClosedReason", failClosedReason);
                m.put("failClosedSinceMs", failClosedSinceMs);
            }
            m.put("accounts", accounts);
            byte[] bytes = com.bigoplatform.util.JsonUtil.stringify(m).getBytes(StandardCharsets.UTF_8);
            Path dirPath = dir != null ? dir.toPath() : Path.of(".");
            try {
                tmp = Files.createTempFile(dirPath, stateFile.getName() + ".", ".tmp",
                        PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            } catch (UnsupportedOperationException notPosix) {
                tmp = Files.createTempFile(dirPath, stateFile.getName() + ".", ".tmp");
            }
            try (FileChannel ch = FileChannel.open(tmp, StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING)) {
                ByteBuffer buf = ByteBuffer.wrap(bytes);
                while (buf.hasRemaining()) ch.write(buf);
                ch.force(true);
            }
            try {
                Files.move(tmp, stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException amnse) {
                Files.move(tmp, stateFile.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            tmp = null;
            try {
                Files.setPosixFilePermissions(stateFile.toPath(), PosixFilePermissions.fromString("rw-------"));
            } catch (UnsupportedOperationException | IOException ignored) { /* Windows */ }
            return true;
        } catch (Exception e) {
            logger.warning("[CredentialLatch] Failed to persist " + stateFile.getPath() + " (latch still enforced in memory): " + e.getMessage());
            return false;
        } finally {
            if (tmp != null) {
                try { Files.deleteIfExists(tmp); } catch (IOException ignored) {}
            }
        }
    }

    /** Test isolation only: empties the in-memory test-mode shared instance. */
    static void resetTestSharedForTests() {
        CredentialRejectionLatch t = testShared;
        if (t != null) {
            synchronized (t) { t.entries.clear(); t.failClosedAll = false; t.failClosedReason = null; t.failClosedSinceMs = 0L; }
            t.refusedCounts.clear();
        }
    }
}
