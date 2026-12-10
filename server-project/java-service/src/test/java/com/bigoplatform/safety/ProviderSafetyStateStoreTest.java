package com.bigoplatform.safety;

import com.bigoplatform.lottery.LotteryService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

class ProviderSafetyStateStoreTest {
    private static final long H = 3_600_000L;

    @TempDir
    Path tmp;

    private final List<LogRecord> logs = new ArrayList<>();
    private final Handler capture = new Handler() {
        @Override public void publish(LogRecord r) { synchronized (logs) { logs.add(r); } }
        @Override public void flush() {}
        @Override public void close() {}
    };
    private final Logger storeLogger = Logger.getLogger(ProviderSafetyStateStore.class.getName());

    @BeforeEach
    void attach() { storeLogger.addHandler(capture); }

    @AfterEach
    void detach() { storeLogger.removeHandler(capture); }

    private File stateFile() { return tmp.resolve("data").resolve("provider_safety_state.json").toFile(); }

    @Test
    void roundTripRestoresCircuitRestrictionsAndEmergencyPause() {
        AtomicLong clock = new AtomicLong(1_000_000_000_000L);
        long t0 = clock.get();
        ProviderSafetyStateStore a = new ProviderSafetyStateStore(stateFile(), clock::get);
        assertEquals(ProviderSafetyStateStore.LoadStatus.MISSING, a.getLoadStatus());
        a.addDirectoryBlacklistEvent(t0);
        assertTrue(a.recordAccountRestriction("acc_a", t0 + 6 * H));
        assertTrue(a.recordAccountRestriction("acc_old", t0 + 1000));
        assertTrue(a.recordDirectoryCircuitOpen(t0 + 6 * H, "PROVIDER_LOTTERY_BLACKLIST_MULTIPLE_ACCOUNTS"));
        assertTrue(a.recordDirectoryCircuitOpen(t0 + 1 * H, "SHORTER"), "never shortens");
        assertTrue(a.recordEmergencyPause(true, "OPERATOR_USERINBLACKLIST"));
        assertTrue(stateFile().isFile());

        clock.addAndGet(2 * H); // "restart" two hours later
        ProviderSafetyStateStore b = new ProviderSafetyStateStore(stateFile(), clock::get);
        assertEquals(ProviderSafetyStateStore.LoadStatus.LOADED, b.getLoadStatus());
        assertEquals(t0 + 6 * H, b.getDirectoryCircuitOpenUntilMs());
        assertEquals("SHORTER", b.getDirectoryCircuitReason());
        assertEquals(Map.of("acc_a", t0 + 6 * H), b.getActiveAccountRestrictions());
        assertFalse(b.rawAccountRestrictions().containsKey("acc_old"), "expired entries are not restored");
        assertEquals(List.of(t0), b.getRecentDirectoryBlacklistEvents());
        assertTrue(b.isEmergencyPaused());
        assertEquals("OPERATOR_USERINBLACKLIST", b.getEmergencyPauseReason());

        // explicit operator clear persists false
        assertTrue(b.recordEmergencyPause(false, "OPERATOR_CLEARED"));
        ProviderSafetyStateStore c = new ProviderSafetyStateStore(stateFile(), clock::get);
        assertFalse(c.isEmergencyPaused());
        assertEquals(t0 + 6 * H, c.getDirectoryCircuitOpenUntilMs(), "clearing the pause keeps the circuit");
    }

    @Test
    void writesPruneExpiredRestrictions() throws Exception {
        AtomicLong clock = new AtomicLong(1_000_000_000_000L);
        ProviderSafetyStateStore a = new ProviderSafetyStateStore(stateFile(), clock::get);
        a.recordAccountRestriction("short", clock.get() + 1000);
        clock.addAndGet(5000);
        a.recordAccountRestriction("long", clock.get() + 6 * H);
        String raw = Files.readString(stateFile().toPath());
        assertFalse(raw.contains("\"short\""), raw);
        assertTrue(raw.contains("\"long\""), raw);
    }

    @Test
    void expiredCircuitIsNotRestored() {
        AtomicLong clock = new AtomicLong(1_000_000_000_000L);
        ProviderSafetyStateStore a = new ProviderSafetyStateStore(stateFile(), clock::get);
        a.recordDirectoryCircuitOpen(clock.get() + 6 * H, "X");
        a.recordAccountRestriction("acc", clock.get() + 6 * H);
        clock.addAndGet(6 * H + 1);
        ProviderSafetyStateStore b = new ProviderSafetyStateStore(stateFile(), clock::get);
        assertEquals(ProviderSafetyStateStore.LoadStatus.LOADED, b.getLoadStatus());
        assertEquals(0L, b.getDirectoryCircuitOpenUntilMs());
        assertTrue(b.getActiveAccountRestrictions().isEmpty());
    }

    @Test
    void corruptFileFailsClosedDoesNotCrashAndIsLogged() throws Exception {
        String[] corruptContents = {
                "{\"version\":1,\"emergencyPaused\":tr",                    // truncated
                "{\"version\":1,\"emergencyPaused\":false",                 // truncated (lenient parser would accept it)
                "{\"version\":1,\"directoryCircuitOpenUntilMs\":0}",         // emergencyPaused missing
                "not json at all \u0000\u0001",                               // garbage
                "[1,2,3]",                                                    // not an object
                "{\"emergencyPaused\":false}",                               // no version
                "{\"version\":1,\"emergencyPaused\":\"false\"}",             // wrong type
                "{\"version\":1,\"emergencyPaused\":false,\"accountRestrictedUntil\":{\"a\":\"x\"}}",  // wrong type
                "{\"version\":99,\"emergencyPaused\":false}",                // future version
                ""                                                            // empty
        };
        Logger startupLogger = Logger.getLogger(ProviderSafetyStartup.class.getName());
        startupLogger.addHandler(capture);
        try {
            for (String content : corruptContents) {
                File f = stateFile();
                f.getParentFile().mkdirs();
                try (Stream<Path> st = Files.list(f.getParentFile().toPath())) {
                    for (Path p : st.toList()) Files.delete(p);
                }
                Files.writeString(f.toPath(), content, StandardCharsets.UTF_8);
                synchronized (logs) { logs.clear(); }

                // fresh process: LotteryService starts unpaused with auto-participate enabled
                LotteryService ls = new LotteryService();
                assertFalse(ls.isEmergencyPaused());

                ProviderSafetyStateStore s = new ProviderSafetyStateStore(f); // must not throw
                assertEquals(ProviderSafetyStateStore.LoadStatus.CORRUPT, s.getLoadStatus(), "content: " + content);
                assertTrue(s.isEmergencyPaused(), "corrupt file fails closed: " + content);
                assertEquals(ProviderSafetyStateStore.FAIL_CLOSED_REASON, s.getEmergencyPauseReason());
                assertEquals(0L, s.getDirectoryCircuitOpenUntilMs());
                assertTrue(s.getActiveAccountRestrictions().isEmpty());
                assertFalse(f.exists(), "corrupt file is moved aside");
                assertTrue(s.isCorruptFileMovedAside());

                assertTrue(ProviderSafetyStartup.restoreEmergencyPause(s, ls));
                assertTrue(ls.isEmergencyPaused(), "a corrupt file must pause (fail closed): " + content);
                assertEquals("STATE_FILE_UNREADABLE_FAIL_CLOSED", ls.getEmergencyPauseReason());

                synchronized (logs) {
                    assertTrue(logs.stream().anyMatch(r -> r.getLevel() == Level.SEVERE
                                    && r.getLoggerName().equals(ProviderSafetyStateStore.class.getName())
                                    && r.getMessage().contains("unreadable")),
                            "corrupt file must be logged at SEVERE by the store: " + content);
                    assertTrue(logs.stream().anyMatch(r -> r.getLevel() == Level.SEVERE
                                    && r.getLoggerName().equals(ProviderSafetyStartup.class.getName())
                                    && r.getMessage().contains("STATE_FILE_UNREADABLE_FAIL_CLOSED")),
                            "fail-closed pause must be logged at SEVERE: " + content);
                }
                try (Stream<Path> st = Files.list(f.getParentFile().toPath())) {
                    assertTrue(st.anyMatch(p -> p.getFileName().toString().startsWith("provider_safety_state.json.corrupt-")));
                }

                // the fail-closed pause is persisted, so a further restart stays paused
                ProviderSafetyStateStore again = new ProviderSafetyStateStore(f);
                assertEquals(ProviderSafetyStateStore.LoadStatus.LOADED, again.getLoadStatus());
                assertTrue(again.isEmergencyPaused());
                assertEquals(ProviderSafetyStateStore.FAIL_CLOSED_REASON, again.getEmergencyPauseReason());
            }
        } finally {
            startupLogger.removeHandler(capture);
        }
    }

    @Test
    void corruptFileNeverReplacesAnInMemoryPauseWithAnUnpause() throws Exception {
        File f = stateFile();
        f.getParentFile().mkdirs();
        Files.writeString(f.toPath(), "garbage", StandardCharsets.UTF_8);
        LotteryService ls = new LotteryService();
        ls.setEmergencyPause(true, "ALREADY_PAUSED_IN_MEMORY");
        assertTrue(ProviderSafetyStartup.restoreEmergencyPause(new ProviderSafetyStateStore(f), ls));
        assertTrue(ls.isEmergencyPaused());
    }

    @Test
    void stateFilePathThatIsNotARegularFileFailsClosed() throws Exception {
        File f = stateFile();
        Files.createDirectories(f.toPath()); // a directory where the state file should be
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(f);
        assertEquals(ProviderSafetyStateStore.LoadStatus.CORRUPT, s.getLoadStatus());
        assertTrue(s.isEmergencyPaused());
        LotteryService ls = new LotteryService();
        assertTrue(ProviderSafetyStartup.restoreEmergencyPause(s, ls));
        assertTrue(ls.isEmergencyPaused());
        assertEquals(ProviderSafetyStateStore.FAIL_CLOSED_REASON, ls.getEmergencyPauseReason());
    }

    @Test
    void seedFileFormatLoadsAsPaused() throws Exception {
        File f = stateFile();
        f.getParentFile().mkdirs();
        // byte-identical to release4-safety/provider_safety_state.seed.json
        Files.writeString(f.toPath(), "{\"version\":1,\"directoryCircuitOpenUntilMs\":0,\"directoryCircuitReason\":null,"
                + "\"accountRestrictedUntil\":{},\"directoryBlacklistEventsMs\":[],\"emergencyPaused\":true,"
                + "\"emergencyPauseReason\":\"OPERATOR_PAUSE_CARRIED_INTO_RELEASE4\",\"updatedAtMs\":0}\n", StandardCharsets.UTF_8);
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(f);
        assertEquals(ProviderSafetyStateStore.LoadStatus.LOADED, s.getLoadStatus());
        LotteryService ls = new LotteryService();
        assertTrue(ProviderSafetyStartup.restoreEmergencyPause(s, ls));
        assertTrue(ls.isEmergencyPaused());
        assertEquals("OPERATOR_PAUSE_CARRIED_INTO_RELEASE4", ls.getEmergencyPauseReason());
    }

    @Test
    void missingFileRestoresNothing() {
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(stateFile());
        assertEquals(ProviderSafetyStateStore.LoadStatus.MISSING, s.getLoadStatus());
        LotteryService ls = new LotteryService();
        assertFalse(ProviderSafetyStartup.restoreEmergencyPause(s, ls));
        assertFalse(ls.isEmergencyPaused());
    }

    @Test
    void failedWriteLeavesPreviousFileIntactAndNoPartialOrTempFile() throws Exception {
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(stateFile());
        assertTrue(s.recordEmergencyPause(true, "FIRST"));
        String before = Files.readString(stateFile().toPath());

        s.beforeRenameHook = () -> { throw new RuntimeException("simulated crash before rename"); };
        assertFalse(s.recordEmergencyPause(false, "SECOND"));
        s.beforeRenameHook = null;

        assertEquals(before, Files.readString(stateFile().toPath()), "target untouched by a failed write");
        try (Stream<Path> st = Files.list(stateFile().getParentFile().toPath())) {
            List<String> names = st.map(p -> p.getFileName().toString()).toList();
            assertEquals(List.of("provider_safety_state.json"), names, "no temp/partial files left: " + names);
        }
        ProviderSafetyStateStore reread = new ProviderSafetyStateStore(stateFile());
        assertEquals(ProviderSafetyStateStore.LoadStatus.LOADED, reread.getLoadStatus());
        assertTrue(reread.isEmergencyPaused());
        assertEquals("FIRST", reread.getEmergencyPauseReason());
    }

    @Test
    void repeatedWritesAlwaysLeaveOneCompleteFile() throws Exception {
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(stateFile());
        long now = System.currentTimeMillis();
        for (int i = 0; i < 50; i++) {
            s.recordAccountRestriction("acc_" + i, now + 6 * H);
            ProviderSafetyStateStore r = new ProviderSafetyStateStore(stateFile());
            assertEquals(ProviderSafetyStateStore.LoadStatus.LOADED, r.getLoadStatus());
            assertEquals(i + 1, r.getActiveAccountRestrictions().size());
        }
        try (Stream<Path> st = Files.list(stateFile().getParentFile().toPath())) {
            assertEquals(1, st.count());
        }
    }

    @Test
    void stateFileIsOwnerOnlyOnPosix() throws Exception {
        assumeTrue(tmp.getFileSystem().supportedFileAttributeViews().contains("posix"), "POSIX permissions not supported here");
        ProviderSafetyStateStore s = new ProviderSafetyStateStore(stateFile());
        s.recordEmergencyPause(true, "X");
        assertEquals("rw-------", PosixFilePermissions.toString(Files.getPosixFilePermissions(stateFile().toPath())));
    }

    @Test
    void defaultIsInMemoryUnderTestModeUnlessOverridden() {
        String prev = System.getProperty(ProviderSafetyStateStore.STATE_FILE_PROPERTY);
        try {
            System.clearProperty(ProviderSafetyStateStore.STATE_FILE_PROPERTY);
            assertEquals("true", System.getProperty("bigo.test.mode"));
            assertNull(ProviderSafetyStateStore.defaultStateFile());
            ProviderSafetyStateStore a = ProviderSafetyStateStore.shared();
            ProviderSafetyStateStore b = ProviderSafetyStateStore.shared();
            assertTrue(a != b, "in-memory stores are not shared between test instances");
            assertFalse(a.recordEmergencyPause(true, "X"), "in-memory store writes no file");

            System.setProperty(ProviderSafetyStateStore.STATE_FILE_PROPERTY, stateFile().getPath());
            assertEquals(stateFile().getPath(), ProviderSafetyStateStore.defaultStateFile().getPath());
            assertTrue(ProviderSafetyStateStore.shared() == ProviderSafetyStateStore.shared());
        } finally {
            if (prev == null) System.clearProperty(ProviderSafetyStateStore.STATE_FILE_PROPERTY);
            else System.setProperty(ProviderSafetyStateStore.STATE_FILE_PROPERTY, prev);
        }
    }
}
