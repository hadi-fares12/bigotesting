package com.bigoplatform.room;

import com.bigoplatform.util.JsonUtil;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Logger;

/**
 * Durable record of operator-requested room monitoring, and the bookkeeping for bounded, supervised reconnects.
 *
 * <p>Before this class, which account monitored which room lived only in memory: every Java restart (and every
 * transport drop) silently ended monitoring and nothing re-established it.
 *
 * <p>What is stored: only monitoring that BIGO actually accepted (PCS_UserJoinMediaGroupRes 0/200) after an operator
 * request. Accounts that were merely part of a "start all" request but were never admitted are not stored, so a
 * restart never turns into a join of every registered account.
 *
 * <p>Reconnect policy (the caller performs the join; this class decides who is due):
 * <ul>
 *   <li>entries whose session is live are healthy and reset their attempt counter;</li>
 *   <li>entries with a provider verdict (kick, 436/527/535 or any explicit join rejection, account not eligible) become
 *       terminal and are never retried automatically - the operator must start them again;</li>
 *   <li>other failures (transport, no answer) are retried with exponential backoff (1 min doubling to 30 min) and at
 *       most {@link #MAX_ATTEMPTS} times, then become terminal;</li>
 *   <li>at most {@code maxPerTick} reconnects are released per supervision tick.</li>
 * </ul>
 */
public final class RoomMonitoringRecovery {

    private static final Logger logger = Logger.getLogger(RoomMonitoringRecovery.class.getName());

    static final int MAX_ATTEMPTS = 8;
    static final long BASE_BACKOFF_MS = 60_000L;
    static final long MAX_BACKOFF_MS = 30 * 60_000L;

    public static final class Entry {
        public final String accountId;
        public final long roomId;
        public final int anchorUid;
        public final long since;
        int attempts;
        long nextAttemptAt;
        String terminalReason;
        String lastResult;
        long lastResultAt;
        boolean inFlight;

        Entry(String accountId, long roomId, int anchorUid, long since) {
            this.accountId = accountId;
            this.roomId = roomId;
            this.anchorUid = anchorUid;
            this.since = since;
        }

        public String getTerminalReason() { return terminalReason; }
        public int getAttempts() { return attempts; }

        Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("accountId", accountId);
            m.put("roomId", String.valueOf(roomId));
            m.put("anchorUid", anchorUid);
            m.put("since", since);
            m.put("attempts", attempts);
            m.put("nextAttemptAt", nextAttemptAt > 0 ? nextAttemptAt : null);
            m.put("terminalReason", terminalReason);
            m.put("lastResult", lastResult);
            m.put("lastResultAt", lastResultAt > 0 ? lastResultAt : null);
            return m;
        }
    }

    /** Is the account's room socket for this room alive right now? */
    public interface LiveCheck { boolean isLive(String accountId, long roomId); }
    /** Non-null when the account must not be reconnected automatically (provider verdict, removed, ...). */
    public interface TerminalCheck { String terminalReason(String accountId); }
    /** True while the account is legitimately busy in another flow (e.g. a lottery hold in another room). */
    public interface BusyCheck { boolean isBusyElsewhere(String accountId, long roomId); }

    private final File file;
    private final Map<String, Entry> entries = new ConcurrentHashMap<>();

    public RoomMonitoringRecovery(File file) {
        this.file = file;
    }

    // ---------------------------------------------------------------- operator intent

    public synchronized void recordActive(long roomId, String accountId, int anchorUid) {
        if (roomId <= 0 || accountId == null || accountId.isBlank()) return;
        Entry prev = entries.get(accountId);
        if (prev != null && prev.roomId == roomId && prev.terminalReason == null) {
            prev.attempts = 0;
            prev.nextAttemptAt = 0;
            prev.lastResult = "JOIN_ACCEPTED";
            prev.lastResultAt = System.currentTimeMillis();
            persist();
            return;
        }
        Entry e = new Entry(accountId, roomId, anchorUid, System.currentTimeMillis());
        e.lastResult = "JOIN_ACCEPTED";
        e.lastResultAt = e.since;
        entries.put(accountId, e);
        persist();
    }

    /** Operator stopped monitoring (or the account was removed / moved and the new join failed). */
    public synchronized void recordStopped(String accountId) {
        if (accountId != null && entries.remove(accountId) != null) persist();
    }

    public synchronized void recordStoppedRoom(long roomId) {
        boolean changed = entries.values().removeIf(e -> e.roomId == roomId);
        if (changed) persist();
    }

    // ---------------------------------------------------------------- supervision

    /**
     * Returns the entries that should be (re)joined now and marks them in flight. Healthy entries are reset,
     * entries with a terminal verdict are latched and skipped.
     */
    public synchronized List<Entry> dueForReconnect(long now, LiveCheck live, TerminalCheck terminal, BusyCheck busy, int maxPerTick) {
        List<Entry> due = new ArrayList<>();
        boolean changed = false;
        for (Entry e : entries.values()) {
            if (e.terminalReason != null || e.inFlight) continue;
            if (live.isLive(e.accountId, e.roomId)) {
                if (e.attempts != 0) { e.attempts = 0; e.nextAttemptAt = 0; changed = true; }
                continue;
            }
            String verdict = terminal.terminalReason(e.accountId);
            if (verdict != null) {
                e.terminalReason = verdict;
                e.lastResultAt = now;
                changed = true;
                logger.info("[RoomMonitoringRecovery] Not reconnecting " + e.accountId + " to room #" + e.roomId + ": " + verdict);
                continue;
            }
            if (busy != null && busy.isBusyElsewhere(e.accountId, e.roomId)) continue;
            if (e.nextAttemptAt > now) continue;
            if (due.size() >= maxPerTick) continue;
            e.inFlight = true;
            due.add(e);
        }
        if (changed) persist();
        return due;
    }

    /** Applies the outcome of a reconnect attempt made for {@code accountId}. */
    public synchronized void onReconnectResult(String accountId, Map<String, Object> res, long now) {
        Entry e = entries.get(accountId);
        if (e == null) return;
        e.inFlight = false;
        e.lastResultAt = now;
        boolean success = res != null && Boolean.TRUE.equals(res.get("success"));
        String state = res != null && res.get("state") != null ? String.valueOf(res.get("state")) : "NO_RESULT";
        Integer resCode = res != null && res.get("resCode") instanceof Number n ? n.intValue() : null;
        e.lastResult = state + (resCode != null ? " (resCode " + resCode + ")" : "");
        if (success) {
            e.attempts = 0;
            e.nextAttemptAt = 0;
        } else {
            String verdict = classifyTerminal(state, resCode);
            e.attempts++;
            if (verdict != null) {
                e.terminalReason = verdict;
            } else if (e.attempts >= MAX_ATTEMPTS) {
                e.terminalReason = "RECONNECT_ATTEMPTS_EXHAUSTED";
            } else {
                e.nextAttemptAt = now + backoffMs(e.attempts);
            }
        }
        persist();
    }

    /** Provider verdicts that must never be retried automatically. Null = transient, may retry. */
    static String classifyTerminal(String state, Integer resCode) {
        // 0 / 200 are BIGO acceptance codes, never a verdict. enterLiveRoom() can surface a 200 on a failed entry
        // when the first packet after PrepareLoginLinkd is not 512535 (header code copied into resCode); that is
        // transient, not a provider rejection, so it must stay retryable (bounded by MAX_ATTEMPTS / backoff).
        if (resCode != null && (resCode == 0 || resCode == 200)) return null;
        if (resCode != null) {
            if (resCode == 436) return "JOIN_RESTRICTED_436";
            if (resCode == 527) return "SESSION_EXPIRED_527";
            if (resCode == 535) return "ANTI_ABUSE_535";
            if (resCode == 34839 || resCode == 1047) return "PROVIDER_KICKED_" + resCode;
            if (resCode > 0) return "JOIN_REJECTED_" + resCode;
        }
        if ("SESSION_EXPIRED".equals(state)) return "SESSION_EXPIRED";
        if ("AUTHORIZATION_REQUIRED".equals(state)) return "AUTHORIZATION_REQUIRED";
        if ("UNSUPPORTED".equals(state)) return "ACCOUNT_NOT_ELIGIBLE";
        if ("JOIN_REJECTED".equals(state)) return "JOIN_REJECTED";
        return null;
    }

    static long backoffMs(int attempts) {
        long b = BASE_BACKOFF_MS << Math.min(10, Math.max(0, attempts - 1));
        return Math.min(MAX_BACKOFF_MS, b);
    }

    // ---------------------------------------------------------------- views / persistence

    public List<Map<String, Object>> snapshot() {
        List<Map<String, Object>> out = new ArrayList<>();
        synchronized (this) {
            for (Entry e : entries.values()) out.add(e.toMap());
        }
        return out;
    }

    public synchronized Map<String, Object> summary() {
        int healthyOrPending = 0, terminal = 0, inFlight = 0;
        Map<String, Integer> terminalReasons = new LinkedHashMap<>();
        Map<String, Integer> perRoom = new LinkedHashMap<>();
        for (Entry e : entries.values()) {
            perRoom.merge(String.valueOf(e.roomId), 1, Integer::sum);
            if (e.terminalReason != null) {
                terminal++;
                terminalReasons.merge(e.terminalReason, 1, Integer::sum);
            } else {
                healthyOrPending++;
                if (e.inFlight) inFlight++;
            }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("storedEntries", entries.size());
        m.put("activeOrRecovering", healthyOrPending);
        m.put("reconnectInFlight", inFlight);
        m.put("terminal", terminal);
        m.put("terminalReasons", terminalReasons);
        m.put("entriesPerRoom", perRoom);
        m.put("file", file.getPath());
        return m;
    }

    Collection<Entry> entriesView() {
        return entries.values();
    }

    public synchronized void load() {
        entries.clear();
        if (!file.exists()) return;
        try {
            Map<String, Object> root = JsonUtil.parseObject(Files.readString(file.toPath(), StandardCharsets.UTF_8));
            Object list = root != null ? root.get("entries") : null;
            if (!(list instanceof List<?> l)) return;
            for (Object o : l) {
                if (!(o instanceof Map<?, ?> m)) continue;
                String acc = m.get("accountId") != null ? String.valueOf(m.get("accountId")) : null;
                long roomId = parseLong(m.get("roomId"));
                int anchor = (int) parseLong(m.get("anchorUid"));
                long since = parseLong(m.get("since"));
                if (acc == null || roomId <= 0) continue;
                Entry e = new Entry(acc, roomId, anchor, since);
                e.attempts = (int) parseLong(m.get("attempts"));
                e.terminalReason = m.get("terminalReason") != null ? String.valueOf(m.get("terminalReason")) : null;
                e.lastResult = m.get("lastResult") != null ? String.valueOf(m.get("lastResult")) : null;
                e.lastResultAt = parseLong(m.get("lastResultAt"));
                // nextAttemptAt is not restored: after a restart there is no session to wait for.
                entries.put(acc, e);
            }
            logger.info("[RoomMonitoringRecovery] Loaded " + entries.size() + " operator monitoring entries from " + file.getPath());
        } catch (Exception ex) {
            logger.warning("[RoomMonitoringRecovery] Could not read " + file.getPath() + ": " + ex.getMessage());
        }
    }

    private void persist() {
        try {
            Map<String, Object> root = new LinkedHashMap<>();
            root.put("version", 1);
            root.put("updatedAt", System.currentTimeMillis());
            List<Map<String, Object>> list = new ArrayList<>();
            for (Entry e : entries.values()) list.add(e.toMap());
            root.put("entries", list);
            File parent = file.getAbsoluteFile().getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            File tmp = new File(file.getPath() + ".tmp");
            Files.writeString(tmp.toPath(), JsonUtil.stringify(root), StandardCharsets.UTF_8);
            Files.move(tmp.toPath(), file.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (Exception ex) {
            logger.warning("[RoomMonitoringRecovery] Could not persist " + file.getPath() + ": " + ex.getMessage());
        }
    }

    private static long parseLong(Object o) {
        if (o instanceof Number n) return n.longValue();
        if (o == null) return 0L;
        try { return Long.parseLong(String.valueOf(o)); } catch (NumberFormatException e) { return 0L; }
    }
}
