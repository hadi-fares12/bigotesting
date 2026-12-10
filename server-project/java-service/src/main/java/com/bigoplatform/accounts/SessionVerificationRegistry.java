package com.bigoplatform.accounts;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Process-local record of what BIGO actually confirmed about each account session since this JVM started.
 *
 * <p>Why this exists: on startup the service restores every vaulted LBS session from disk. A restored session is a
 * credential that <em>was</em> accepted by BIGO when it was saved; it is not evidence that BIGO accepts it now.
 * Before this registry existed, restored accounts were displayed as "AUTHENTICATED_VERIFIED / CONNECTED_VERIFIED"
 * with a heartbeat timestamp of "now", although no Linkd login had happened since the restart.
 *
 * <p>Rules:
 * <ul>
 *   <li>A restored session starts as {@link State#RESTORED_UNVERIFIED}.</li>
 *   <li>It becomes {@link State#VERIFIED} only on real provider evidence: PCS_LoginLinkdRes (URI 513047) with
 *       loginCode 200, a PrepareLoginLinkd reply (URI 512535) with rCode 200, a BIGO-accepted room join
 *       (URI 15747 resCode 0/200) or traffic received on a live, logged-in room socket.</li>
 *   <li>Provider kicks and rejections are recorded as they were observed and are never upgraded automatically.</li>
 * </ul>
 * Keyed by BIGO uid (decimal string), which is what {@link AccountContext#getServerVerifiedBigoId()} holds.
 * This registry only describes state; it does not gate any operation.
 */
public final class SessionVerificationRegistry {

    public enum State {
        /** Vaulted session loaded at startup; BIGO has not confirmed it since this process started. */
        RESTORED_UNVERIFIED,
        /** BIGO confirmed the session (see class doc for what counts as confirmation). */
        VERIFIED,
        /** BIGO pushed PCS_GlobalKick / PCS_ImKick (URI 34839 / 1047) on this uid's socket. */
        KICKED,
        /** BIGO answered the Linkd login with a non-200 code. */
        LOGIN_REJECTED,
        /** The socket was logged in but PCS_LoginLinkdRes never arrived before the deadline. */
        LOGIN_ACK_TIMEOUT
    }

    public static final class Record {
        public final State state;
        public final long at;
        public final Integer resCode;
        public final String source;
        public final String detail;
        public final long lastVerifiedAt;
        public final long restoredAt;

        Record(State state, long at, Integer resCode, String source, String detail, long lastVerifiedAt, long restoredAt) {
            this.state = state;
            this.at = at;
            this.resCode = resCode;
            this.source = source;
            this.detail = detail;
            this.lastVerifiedAt = lastVerifiedAt;
            this.restoredAt = restoredAt;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("state", state.name());
            m.put("observedAt", at);
            m.put("resCode", resCode);
            m.put("source", source);
            m.put("detail", detail);
            m.put("lastVerifiedAt", lastVerifiedAt > 0 ? lastVerifiedAt : null);
            m.put("restoredAt", restoredAt > 0 ? restoredAt : null);
            return m;
        }
    }

    /** Minimum spacing between "alive" refreshes for the same uid (avoids a map write per received packet). */
    private static final long TOUCH_INTERVAL_MS = 30_000L;

    private static final Map<String, Record> RECORDS = new ConcurrentHashMap<>();

    private SessionVerificationRegistry() {}

    private static String key(Object uid) {
        if (uid == null) return null;
        String k = String.valueOf(uid).trim();
        return (k.isEmpty() || "0".equals(k)) ? null : k;
    }

    /** Called when a vaulted session is loaded at startup. Never overwrites evidence gathered in this process. */
    public static void markRestored(Object uid, long savedAt) {
        String k = key(uid);
        if (k == null) return;
        long now = System.currentTimeMillis();
        RECORDS.putIfAbsent(k, new Record(State.RESTORED_UNVERIFIED, now, null, "VAULT_RESTORE",
                "Vaulted LBS session restored from disk" + (savedAt > 0 ? " (saved " + java.time.Instant.ofEpochMilli(savedAt) + ")" : "")
                        + "; not re-verified with BIGO since restart",
                0L, now));
    }

    public static void markVerified(Object uid, String source, Integer resCode) {
        String k = key(uid);
        if (k == null) return;
        long now = System.currentTimeMillis();
        RECORDS.compute(k, (kk, prev) -> new Record(State.VERIFIED, now, resCode, source, null, now,
                prev != null ? prev.restoredAt : 0L));
    }

    public static void markFailure(Object uid, State state, Integer resCode, String source, String detail) {
        String k = key(uid);
        if (k == null || state == State.VERIFIED) return;
        long now = System.currentTimeMillis();
        RECORDS.compute(k, (kk, prev) -> new Record(state, now, resCode, source, detail,
                prev != null ? prev.lastVerifiedAt : 0L, prev != null ? prev.restoredAt : 0L));
    }

    /**
     * Traffic arrived on a live, logged-in room socket for this uid. Refreshes the "last confirmed" time of an
     * already VERIFIED uid, and upgrades a RESTORED_UNVERIFIED uid (the socket could not carry room traffic otherwise).
     * Does not resurrect KICKED / LOGIN_REJECTED records.
     */
    public static void touchAlive(Object uid, String source) {
        String k = key(uid);
        if (k == null) return;
        long now = System.currentTimeMillis();
        Record cur = RECORDS.get(k);
        if (cur != null && cur.state == State.VERIFIED && now - cur.lastVerifiedAt < TOUCH_INTERVAL_MS) return;
        RECORDS.compute(k, (kk, prev) -> {
            // Never resurrect KICKED or LOGIN_REJECTED records via passive room traffic; only an explicit fresh login clears them.
            if (prev != null && (prev.state == State.KICKED || prev.state == State.LOGIN_REJECTED)) {
                return prev;
            }
            return new Record(State.VERIFIED, now, prev != null ? prev.resCode : null, source, null, now,
                    prev != null ? prev.restoredAt : 0L);
        });
    }

    public static Record get(Object uid) {
        String k = key(uid);
        return k == null ? null : RECORDS.get(k);
    }

    public static boolean isRestoredUnverified(Object uid) {
        Record r = get(uid);
        return r != null && r.state == State.RESTORED_UNVERIFIED;
    }

    /** Count of uids per state (uids that have never been restored nor observed are not included). */
    public static Map<String, Integer> distribution() {
        Map<String, Integer> out = new TreeMap<>();
        for (State s : State.values()) out.put(s.name(), 0);
        for (Record r : RECORDS.values()) out.merge(r.state.name(), 1, Integer::sum);
        return out;
    }

    /** Test isolation only. */
    static void clearForTests() {
        RECORDS.clear();
    }
}
