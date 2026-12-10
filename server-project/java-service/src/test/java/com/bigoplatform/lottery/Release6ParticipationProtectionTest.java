package com.bigoplatform.lottery;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AccountCredentialsVault;
import com.bigoplatform.accounts.MobileAuthenticationService;
import com.bigoplatform.accounts.MobileLinkdClient;
import com.bigoplatform.safety.ProviderSafetyStateStore;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Function;
import java.util.logging.Handler;
import java.util.logging.LogRecord;
import java.util.logging.Logger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 6: protective participation controls in {@link LotteryService} (offline, no sockets).
 *
 * <p>The provider is a stub {@link MobileAuthenticationService} whose network methods (enterLiveRoom,
 * dispatchFinishCondition, dispatchTakeAward, resetRoomSocket, autoHealStaleSession) only count calls and return
 * canned results. Every fixture uses the unassigned country code 997 and synthetic uids/rooms.
 */
public class Release6ParticipationProtectionTest {

    private static final long ROOM = 9_970_001L;
    private Path tmp;

    @BeforeEach
    void setUp() throws Exception {
        tmp = Files.createTempDirectory("r6_protect_");
    }

    @AfterEach
    void tearDown() throws Exception {
        try (var s = Files.walk(tmp)) {
            s.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        }
    }

    // ============================================================================ fixtures

    /** Counts every provider-facing call. Returns canned results; never opens a socket. */
    static final class StubAuth extends MobileAuthenticationService {
        final AtomicInteger enterCalls = new AtomicInteger();
        final AtomicInteger finishCalls = new AtomicInteger();
        final AtomicInteger takeAwardCalls = new AtomicInteger();
        final AtomicInteger resetCalls = new AtomicInteger();
        final AtomicInteger healCalls = new AtomicInteger();
        final Map<String, AtomicInteger> enterByAccount = new ConcurrentHashMap<>();
        final List<Long> finishTimesMs = new CopyOnWriteArrayList<>();
        volatile Function<String, MobileLinkdClient.RoomEnterResult> enterAnswer = a -> joined();
        volatile Function<String, MobileLinkdClient.FinishConditionDispatchResult> finishAnswer = a -> null;

        StubAuth(AccountCoordinator coord, File vaultDir) {
            super(new AccountCredentialsVault(null, vaultDir), null, null, coord, null, null);
        }

        int totalNetworkCalls() {
            return enterCalls.get() + finishCalls.get() + takeAwardCalls.get() + resetCalls.get() + healCalls.get();
        }

        @Override public MobileLinkdClient.RoomEnterResult enterLiveRoom(String acc, long roomId, int ownerUid) {
            enterCalls.incrementAndGet();
            enterByAccount.computeIfAbsent(acc, k -> new AtomicInteger()).incrementAndGet();
            return enterAnswer.apply(acc);
        }
        @Override public MobileLinkdClient.FinishConditionDispatchResult dispatchFinishCondition(
                String acc, com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq req) {
            finishCalls.incrementAndGet();
            finishTimesMs.add(System.currentTimeMillis());
            return finishAnswer.apply(acc);
        }
        @Override public MobileLinkdClient.TakeAwardResult dispatchTakeAward(String acc, com.bigoplatform.protocol.PCS_GetRoomLotteryReq req) {
            takeAwardCalls.incrementAndGet();
            return null;
        }
        @Override public void resetRoomSocket(String acc, long roomId) { resetCalls.incrementAndGet(); }
        @Override public boolean autoHealStaleSession(String acc) { healCalls.incrementAndGet(); return false; }
        @Override public boolean hasAuthenticatedSession(String acc) { return true; }
        volatile boolean liveInRoom = false;
        @Override public boolean isRoomSessionLive(String acc, long roomId) { return liveInRoom; }
        @Override public long heldRoomFor(String acc) { return 0L; }
    }

    static MobileLinkdClient.RoomEnterResult joined() {
        MobileLinkdClient.RoomEnterResult r = new MobileLinkdClient.RoomEnterResult();
        r.requestTransmitted = true;
        r.resCode = 200;
        r.joinVerified = true;
        return r;
    }

    static MobileLinkdClient.RoomEnterResult rejectedJoin(int code) {
        MobileLinkdClient.RoomEnterResult r = new MobileLinkdClient.RoomEnterResult();
        r.requestTransmitted = true;
        r.resCode = code;
        r.joinVerified = false;
        return r;
    }

    static MobileLinkdClient.FinishConditionDispatchResult finishAnswered(int code) {
        MobileLinkdClient.FinishConditionDispatchResult r = new MobileLinkdClient.FinishConditionDispatchResult();
        r.isConnected = true;
        r.requestTransmitted = true;
        r.resCode = code;
        r.response = new com.bigoplatform.protocol.PCS_RoomLotteryFinishCondRes(1, code, "act_r6");
        return r;
    }

    /** Coordinator whose account list is fixed (no persistence, no refresher thread under test mode). */
    static final class FixedCoordinator extends AccountCoordinator {
        final List<AccountContext> list;
        FixedCoordinator(List<AccountContext> list) {
            super(5, null);
            this.list = list;
        }
        @Override public List<AccountContext> getAllAccounts() { return new ArrayList<>(list); }
    }

    static AccountContext linkdAccount(String id) {
        return new AccountContext(id, "", "", null, null, null, true, true, 0L, null, null, "CONNECTED",
                true, true, true, true, true, true, null, null, System.currentTimeMillis(), 200, 1L);
    }

    static List<AccountContext> accounts(int n) {
        List<AccountContext> out = new ArrayList<>();
        for (int i = 0; i < n; i++) out.add(linkdAccount(String.format("local_acc_997_%04d", 6000 + i)));
        return out;
    }

    static LotteryService serviceWithRoom(int cond) {
        LotteryService svc = new LotteryService(null);
        svc.registerLottery(new LotteryService.VerifiedLotteryEvent(
                "act_r6_" + cond, ROOM, 99_701, "R6", "", cond, null, 0, null, 1, 180_000L, "TEST"));
        return svc;
    }

    private StubAuth stub(List<AccountContext> accs) {
        return new StubAuth(new FixedCoordinator(accs), tmp.toFile());
    }

    // ============================================================================ 1. sweep gate (no network)

    @Test
    @DisplayName("Positive control: an ungated sweep does reach the stub provider")
    void ungatedSweepReachesProvider() {
        List<AccountContext> accs = accounts(2);
        StubAuth auth = stub(accs);
        LotteryService svc = serviceWithRoom(0);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertTrue(auth.enterCalls.get() > 0, "harness must be able to observe network calls");
    }

    @Test
    @DisplayName("Gate: persisted ProviderSafetyStateStore emergency pause -> 0, no network")
    void persistedEmergencyPauseGates() {
        List<AccountContext> accs = accounts(3);
        StubAuth auth = stub(accs);
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        store.recordEmergencyPause(true, "R6_TEST");
        auth.setProviderSafetyStateStore(store);
        LotteryService svc = serviceWithRoom(0);
        assertFalse(svc.isEmergencyPaused(), "in-memory flag is not set: the persisted store alone must gate");
        assertEquals(0, svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs)));
        assertEquals(0, auth.totalNetworkCalls());
        assertEquals("PERSISTED_EMERGENCY_PAUSE", svc.participationGateReason(auth));
    }

    @Test
    @DisplayName("Gate: in-memory emergency pause still returns 0 with no network")
    void inMemoryEmergencyPauseGates() {
        List<AccountContext> accs = accounts(2);
        StubAuth auth = stub(accs);
        LotteryService svc = serviceWithRoom(0);
        svc.setEmergencyPause(true, "R6_TEST");
        assertEquals(0, svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs)));
        assertEquals(0, auth.totalNetworkCalls());
    }

    @Test
    @DisplayName("Gate: lottery directory circuit open (userInBlackList=1) -> 0, no network")
    void directoryCircuitGates() {
        List<AccountContext> accs = accounts(3);
        StubAuth auth = stub(accs);
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        store.recordDirectoryCircuitOpen(System.currentTimeMillis() + 3_600_000L, "PROVIDER_LOTTERY_BLACKLIST_MULTIPLE_ACCOUNTS");
        auth.setProviderSafetyStateStore(store);
        LotteryService svc = serviceWithRoom(0);
        assertEquals(0, svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs)));
        assertEquals(0, auth.totalNetworkCalls());
        assertEquals("DIRECTORY_CIRCUIT_OPEN", svc.participationGateReason(auth));
    }

    @Test
    @DisplayName("Gate: LBS 466 breaker open -> 0, no network")
    void lbsBreakerGates() {
        List<AccountContext> accs = accounts(3);
        StubAuth auth = stub(accs);
        auth.getLbsLoginCircuitBreaker().recordOutcome(null, false, 466, "R6_TEST");
        assertTrue(auth.getLbsLoginCircuitBreaker().isOpen());
        LotteryService svc = serviceWithRoom(0);
        assertEquals(0, svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs)));
        assertEquals(0, auth.totalNetworkCalls());
        assertEquals("LBS_BREAKER_OPEN", svc.participationGateReason(auth));
    }

    @Test
    @DisplayName("Gate: skip reason is logged at most once per minute")
    void gateLogIsThrottled() {
        List<AccountContext> accs = accounts(1);
        StubAuth auth = stub(accs);
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        store.recordEmergencyPause(true, "R6_TEST");
        auth.setProviderSafetyStateStore(store);
        LotteryService svc = serviceWithRoom(0);
        Logger lg = Logger.getLogger(LotteryService.class.getName());
        List<LogRecord> seen = Collections.synchronizedList(new ArrayList<>());
        Handler h = new Handler() {
            @Override public void publish(LogRecord r) { seen.add(r); }
            @Override public void flush() {}
            @Override public void close() {}
        };
        lg.addHandler(h);
        try {
            for (int i = 0; i < 5; i++) svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        } finally {
            lg.removeHandler(h);
        }
        long skipped = seen.stream().filter(r -> r.getMessage() != null && r.getMessage().contains("Sweep skipped")).count();
        assertEquals(1, skipped, "five gated ticks inside one minute must log once");
    }

    // ============================================================================ 2. per-account rejection back-off

    @Test
    @DisplayName("JoinMediaGroupRes 403: one attempt, no retry rounds, 5m cooldown; next attempt only after it, then 10m")
    void join403BacksOffExponentially() {
        List<AccountContext> accs = accounts(1);
        String acc = accs.get(0).getLocalAccountId();
        StubAuth auth = stub(accs);
        auth.enterAnswer = a -> rejectedJoin(403);
        LotteryService svc = serviceWithRoom(0);
        AtomicLong clock = new AtomicLong(System.currentTimeMillis());
        svc.useParticipationProtectionStateFile(null, clock::get);
        LotteryService.ParticipationProtection p = svc.getParticipationProtection();

        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(1, auth.enterCalls.get(), "a 403 must not be followed by the two fresh-socket retry rounds");
        assertEquals(0, auth.resetCalls.get());
        assertEquals(0, auth.healCalls.get());
        assertEquals(clock.get() + 5 * 60_000L, p.accountCooldownUntil(acc));

        for (int i = 0; i < 4; i++) svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(1, auth.enterCalls.get(), "no re-entry while cooling down (was 9-12/min in production)");

        clock.addAndGet(5 * 60_000L + 1_000L);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(2, auth.enterCalls.get());
        assertEquals(2, p.accountCooldownLevel(acc));
        assertEquals(clock.get() + 10 * 60_000L, p.accountCooldownUntil(acc));
    }

    @Test
    @DisplayName("403 carried only in PCS_UserJoinMediaGroupRes (entry result code differs) still starts the cooldown")
    void join403InJoinResponseObject() {
        List<AccountContext> accs = accounts(1);
        String acc = accs.get(0).getLocalAccountId();
        StubAuth auth = stub(accs);
        auth.enterAnswer = a -> {
            MobileLinkdClient.RoomEnterResult r = rejectedJoin(200); // CheckLoginLiveRoom fine, media-group join refused
            com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes jr = new com.bigoplatform.protocol.PCS_UserJoinMediaGroupRes();
            jr.setResCode(403);
            r.joinResponse = jr;
            return r;
        };
        LotteryService svc = serviceWithRoom(0);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(1, auth.enterCalls.get());
        assertTrue(svc.getParticipationProtection().isAccountCoolingDown(acc));
    }

    @Test
    @DisplayName("Cooldown ladder 5m,10m,20m,... capped at 6h; no escalation inside an active cooldown")
    void cooldownLadder() {
        assertEquals(5 * 60_000L, LotteryService.ParticipationProtection.accountCooldownForLevel(1));
        assertEquals(10 * 60_000L, LotteryService.ParticipationProtection.accountCooldownForLevel(2));
        assertEquals(20 * 60_000L, LotteryService.ParticipationProtection.accountCooldownForLevel(3));
        assertEquals(6 * 3_600_000L, LotteryService.ParticipationProtection.accountCooldownForLevel(8));
        assertEquals(6 * 3_600_000L, LotteryService.ParticipationProtection.accountCooldownForLevel(50));

        AtomicLong clock = new AtomicLong(1_000_000_000L);
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(null, clock::get);
        long u1 = p.recordAccountRejection("local_acc_997_0001", "RES_408_FINISH_COND");
        long again = p.recordAccountRejection("local_acc_997_0001", "RES_408_FINISH_COND");
        assertEquals(u1, again, "a rejection inside the cooldown neither shortens nor escalates it");
        assertEquals(1, p.accountCooldownLevel("local_acc_997_0001"));
        for (int lvl = 2; lvl <= 10; lvl++) {
            clock.set(p.accountCooldownUntil("local_acc_997_0001") + 1);
            p.recordAccountRejection("local_acc_997_0001", "x");
        }
        assertEquals(clock.get() + 6 * 3_600_000L, p.accountCooldownUntil("local_acc_997_0001"), "capped at 6h");
        // forgotten after 24h of good behaviour
        clock.set(p.accountCooldownUntil("local_acc_997_0001") + 25 * 3_600_000L);
        p.recordAccountRejection("local_acc_997_0001", "x");
        assertEquals(1, p.accountCooldownLevel("local_acc_997_0001"));
    }

    @Test
    @DisplayName("Only 403/408/466 count as provider rejections")
    void rejectionCodes() {
        for (int c : new int[] { 403, 408, 466 }) assertTrue(LotteryService.ParticipationProtection.isRejectionCode(c));
        for (int c : new int[] { 0, 200, 436, 401, 527, -1 }) assertFalse(LotteryService.ParticipationProtection.isRejectionCode(c));
        LotteryService svc = new LotteryService(null);
        svc.handleProviderRejection("local_acc_997_0002", ROOM, 200, "FINISH_COND");
        assertFalse(svc.getParticipationProtection().isAccountCoolingDown("local_acc_997_0002"));
    }

    @Test
    @DisplayName("Participation 466: account cooldown + participation breaker opens; next sweep sends nothing")
    void finishCond466OpensGlobalBreaker() {
        List<AccountContext> accs = accounts(3);
        StubAuth auth = stub(accs);
        auth.finishAnswer = a -> finishAnswered(466);
        LotteryService svc = serviceWithRoom(0);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(1, auth.finishCalls.get(), "after the first 466 no further FinishCondReq may go out");
        assertTrue(svc.getParticipationProtection().isGlobal466Open());
        assertEquals("PARTICIPATION_466_BREAKER_OPEN", svc.participationGateReason(auth));
        int before = auth.totalNetworkCalls();
        assertEquals(0, svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs)));
        assertEquals(before, auth.totalNetworkCalls());
    }

    @Test
    @DisplayName("Participation 466 breaker: 5m, no escalation while open, doubles after, capped at 60m")
    void global466Ladder() {
        AtomicLong clock = new AtomicLong(2_000_000_000L);
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(null, clock::get);
        assertTrue(p.recordGlobal466());
        assertEquals(clock.get() + 5 * 60_000L, p.getGlobal466OpenUntil());
        assertFalse(p.recordGlobal466(), "same episode");
        assertEquals(1, p.getGlobal466Count());
        clock.set(p.getGlobal466OpenUntil() + 1);
        assertTrue(p.recordGlobal466());
        assertEquals(clock.get() + 10 * 60_000L, p.getGlobal466OpenUntil());
        for (int i = 0; i < 6; i++) { clock.set(p.getGlobal466OpenUntil() + 1); p.recordGlobal466(); }
        assertEquals(clock.get() + 60 * 60_000L, p.getGlobal466OpenUntil());
    }

    @Test
    @DisplayName("userInBlackList=1 restriction (persisted store): account skipped, cooldown started, others unaffected")
    void blacklistedAccountSkipped() {
        List<AccountContext> accs = accounts(2);
        String bad = accs.get(0).getLocalAccountId();
        String ok = accs.get(1).getLocalAccountId();
        StubAuth auth = stub(accs);
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        store.recordAccountRestriction(bad, System.currentTimeMillis() + 3_600_000L);
        auth.setProviderSafetyStateStore(store);
        LotteryService svc = serviceWithRoom(0);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertNull(auth.enterByAccount.get(bad));
        assertNotNull(auth.enterByAccount.get(ok));
        assertTrue(svc.getParticipationProtection().isAccountCoolingDown(bad));
    }

    @Test
    @DisplayName("Credential-latched account is never sent into a room")
    void latchedAccountSkipped() {
        List<AccountContext> accs = accounts(2);
        String latched = accs.get(0).getLocalAccountId();
        StubAuth auth = stub(accs);
        auth.getCredentialRejectionLatch().latch(latched, 401, "R6_TEST");
        LotteryService svc = serviceWithRoom(0);
        assertNotNull(svc.accountProtectionBlockReason(auth, latched, Collections.emptySet()));
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertNull(auth.enterByAccount.get(latched));
        assertNotNull(auth.enterByAccount.get(accs.get(1).getLocalAccountId()));
    }

    @Test
    @DisplayName("Quarantined KICKED account (AccountPolicyGuard.automatedAuthBlockCode) is never sent into a room")
    void quarantinedAccountSkipped() throws Exception {
        // ids not used by any other fixture: AccountPolicyGuard keeps a static cache
        String kicked = "local_acc_997_7701";
        List<AccountContext> accs = List.of(linkdAccount(kicked), linkdAccount("local_acc_997_7702"));
        File q = tmp.resolve("relogin_quarantine.json").toFile();
        Files.writeString(q.toPath(), "{\"" + kicked + "\":{\"quarantinedState\":\"KICKED\"}}", StandardCharsets.UTF_8);
        String prev = System.getProperty("bigo.quarantine.file");
        System.setProperty("bigo.quarantine.file", q.getAbsolutePath());
        try {
            StubAuth auth = stub(accs);
            LotteryService svc = serviceWithRoom(0);
            assertEquals("QUARANTINED_KICKED", svc.accountProtectionBlockReason(auth, kicked, Collections.emptySet()));
            svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
            assertNull(auth.enterByAccount.get(kicked));
        } finally {
            // Empty the quarantine file and make the guard re-read it (new mtime) before restoring the property,
            // so the static KICKED cache does not leak into other tests.
            Files.writeString(q.toPath(), "{}", StandardCharsets.UTF_8);
            q.setLastModified(System.currentTimeMillis() + 5_000L);
            assertFalse(com.bigoplatform.accounts.AccountPolicyGuard.isQuarantinedKicked(kicked));
            if (prev == null) System.clearProperty("bigo.quarantine.file"); else System.setProperty("bigo.quarantine.file", prev);
        }
    }

    // ============================================================================ 3. per-room 408 circuit

    @Test
    @DisplayName("Room circuit: 20x408 within 60s opens it for 10m; 19 or spread-out 408s do not; repeat trip = 20m")
    void room408Circuit() {
        AtomicLong clock = new AtomicLong(3_000_000_000L);
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(null, clock::get);
        for (int i = 0; i < 19; i++) assertFalse(p.recordRoom408(ROOM));
        assertFalse(p.isRoomOpen(ROOM));
        clock.addAndGet(61_000L); // the 19 fall out of the window
        for (int i = 0; i < 19; i++) assertFalse(p.recordRoom408(ROOM));
        assertTrue(p.recordRoom408(ROOM));
        assertTrue(p.isRoomOpen(ROOM));
        assertEquals(clock.get() + 10 * 60_000L, p.roomOpenUntil(ROOM));
        assertFalse(p.recordRoom408(ROOM), "408s while open do not escalate");
        clock.set(p.roomOpenUntil(ROOM) + 1);
        assertFalse(p.isRoomOpen(ROOM));
        for (int i = 0; i < 19; i++) p.recordRoom408(ROOM);
        assertTrue(p.recordRoom408(ROOM));
        assertEquals(clock.get() + 20 * 60_000L, p.roomOpenUntil(ROOM));
        assertEquals(6 * 3_600_000L, LotteryService.ParticipationProtection.roomCooldownForTrips(30));
    }

    @Test
    @DisplayName("Room 408 counter survives interleaved account-cooldown writes (persisted store)")
    void room408CounterSurvivesStateWrites() {
        File f = tmp.resolve("p.json").toFile();
        AtomicLong clock = new AtomicLong(System.currentTimeMillis());
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(f, clock::get);
        for (int i = 0; i < 19; i++) {
            p.recordAccountRejection(String.format("local_acc_997_%04d", 8000 + i), "RES_408_FINISH_COND");
            assertFalse(p.recordRoom408(ROOM));
        }
        p.recordAccountRejection("local_acc_997_8100", "RES_408_FINISH_COND");
        assertTrue(p.recordRoom408(ROOM), "the 20th 408 must trip even though every 408 also wrote an account cooldown");
    }

    @Test
    @DisplayName("FinishCondRes 408 burst: sends stop at the 20th 408, room circuit opens, rate stays <= 5/s")
    void finishCond408BurstStopsRoom() {
        List<AccountContext> accs = accounts(25);
        StubAuth auth = stub(accs);
        auth.finishAnswer = a -> finishAnswered(408);
        LotteryService svc = serviceWithRoom(0);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertTrue(svc.getParticipationProtection().isRoomOpen(ROOM),
                "room circuit must be open; enters=" + auth.enterCalls.get() + " finish=" + auth.finishCalls.get());
        assertTrue(auth.finishCalls.get() <= LotteryService.ParticipationProtection.ROOM_408_THRESHOLD,
                "FinishCondReq must stop once the room circuit opens, got " + auth.finishCalls.get());
        assertRateAtMost(auth.finishTimesMs, LotteryService.ParticipationProtection.FINISH_COND_PER_SECOND);

        int before = auth.totalNetworkCalls();
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accounts(30)));
        assertEquals(before, auth.totalNetworkCalls(), "no join / FinishCondReq into an open room");
    }

    private static void assertRateAtMost(List<Long> times, int perSecond) {
        List<Long> t = new ArrayList<>(times);
        Collections.sort(t);
        for (int i = 0; i + perSecond < t.size(); i++) {
            // perSecond+1 sends need at least ~1s between first and last (small tolerance for timer granularity)
            assertTrue(t.get(i + perSecond) - t.get(i) >= 950L,
                    "more than " + perSecond + " FinishCondReq within one second at index " + i);
        }
    }

    // ============================================================================ 4. rate caps

    @Test
    @DisplayName("Entry budget: at most 2 new room entries per account per 5 minutes, across retries and sweeps")
    void entryBudget() {
        List<AccountContext> accs = accounts(1);
        StubAuth auth = stub(accs);
        auth.finishAnswer = a -> null; // never confirmed: base code would retry with fresh sockets every round
        LotteryService svc = serviceWithRoom(0);
        AtomicLong clock = new AtomicLong(System.currentTimeMillis());
        svc.useParticipationProtectionStateFile(null, clock::get);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(2, auth.enterCalls.get(), "pass 1 + one retry; the second retry exceeds the budget");
        for (int i = 0; i < 3; i++) svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertEquals(2, auth.enterCalls.get(), "budget is per 5 minutes, not per sweep");
        assertEquals(0, auth.healCalls.get(), "budget-held accounts must not feed the auto-heal streak");
        clock.addAndGet(5 * 60_000L + 1);
        svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        assertTrue(auth.enterCalls.get() <= 4);
    }

    @Test
    @DisplayName("Entry budget unit: 2 allowed, 3rd refused, window slides")
    void entryBudgetUnit() {
        AtomicLong clock = new AtomicLong(4_000_000_000L);
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(null, clock::get);
        assertTrue(p.tryReserveNewEntry("a"));
        clock.addAndGet(60_000L);
        assertTrue(p.tryReserveNewEntry("a"));
        assertFalse(p.tryReserveNewEntry("a"));
        assertTrue(p.isAccountHeldBack("a"));
        assertTrue(p.tryReserveNewEntry("b"), "budget is per account");
        clock.addAndGet(4 * 60_000L + 1); // first entry leaves the window
        assertTrue(p.tryReserveNewEntry("a"));
        assertFalse(p.tryReserveNewEntry("a"));
    }

    @Test
    @DisplayName("FinishCondReq slots: one per 200ms globally; refuses when the queue is longer than max wait")
    void finishCondSlots() {
        AtomicLong clock = new AtomicLong(5_000_000_000L);
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(null, clock::get);
        long[] waits = new long[6];
        for (int i = 0; i < 6; i++) waits[i] = p.reserveFinishCondSlot(1_000L);
        assertEquals("[0, 200, 400, 600, 800, 1000]", java.util.Arrays.toString(waits));
        assertEquals(-1L, p.reserveFinishCondSlot(1_000L));
        clock.addAndGet(5_000L);
        assertEquals(0L, p.reserveFinishCondSlot(1_000L), "idle time is not banked into a burst");
        assertEquals(200L, p.reserveFinishCondSlot(1_000L));
    }

    @Test
    @DisplayName("Existing limits are not raised: 180-permit semaphore unchanged")
    void existingLimitsUnchanged() throws Exception {
        LotteryService svc = new LotteryService(null);
        var f = LotteryService.class.getDeclaredField("roomDispatchLimiter");
        f.setAccessible(true);
        assertEquals(180, ((java.util.concurrent.Semaphore) f.get(svc)).availablePermits());
        assertEquals(2, LotteryService.ParticipationProtection.MAX_NEW_ENTRIES_PER_WINDOW);
        assertEquals(5, LotteryService.ParticipationProtection.FINISH_COND_PER_SECOND);
    }

    // ============================================================================ 5. operator disable persists

    @Test
    @DisplayName("First boot without state keeps the default (enabled); an operator disable survives a restart")
    void operatorDisablePersists() {
        File f = tmp.resolve("lottery_participation_protection.json").toFile();
        LotteryService first = new LotteryService(null);
        first.useParticipationProtectionStateFile(f, null);
        assertTrue(first.isAutoParticipateEnabled(), "unchanged first-boot default");
        first.setAutoParticipateEnabled(false);
        assertTrue(f.isFile());

        LotteryService restarted = new LotteryService(null);
        restarted.useParticipationProtectionStateFile(f, null);
        assertFalse(restarted.isAutoParticipateEnabled(), "operator disable must survive the restart");

        restarted.setAutoParticipateEnabled(true); // explicit operator action (existing API)
        LotteryService again = new LotteryService(null);
        again.useParticipationProtectionStateFile(f, null);
        assertTrue(again.isAutoParticipateEnabled());
    }

    @Test
    @DisplayName("Loading state never enables: a file saying 'not disabled' leaves a disabled service disabled")
    void loadNeverEnables() throws Exception {
        File f = tmp.resolve("p.json").toFile();
        Files.writeString(f.toPath(), "{\"version\":1,\"operatorDisabled\":false}", StandardCharsets.UTF_8);
        LotteryService svc = new LotteryService(null);
        svc.setAutoParticipateEnabled(false);
        svc.useParticipationProtectionStateFile(f, null);
        assertFalse(svc.isAutoParticipateEnabled());
    }

    @Test
    @DisplayName("Corrupt protection file fails closed: auto-participation disabled, file moved aside")
    void corruptFileFailsClosed() throws Exception {
        File f = tmp.resolve("p.json").toFile();
        Files.writeString(f.toPath(), "{\"version\":1,\"operatorDisabled\":fal", StandardCharsets.UTF_8);
        LotteryService svc = new LotteryService(null);
        svc.useParticipationProtectionStateFile(f, null);
        assertFalse(svc.isAutoParticipateEnabled());
        assertEquals(LotteryService.ParticipationProtection.LoadStatus.CORRUPT, svc.getParticipationProtection().getLoadStatus());
        String[] aside = tmp.toFile().list((d, n) -> n.startsWith("p.json.corrupt-"));
        assertNotNull(aside);
        assertEquals(1, aside.length);
    }

    @Test
    @DisplayName("Cooldowns, room circuits and the 466 breaker survive a restart; no temp files left behind")
    void statePersistsAcrossRestart() throws Exception {
        File f = tmp.resolve("p.json").toFile();
        AtomicLong clock = new AtomicLong(System.currentTimeMillis());
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(f, clock::get);
        long until = p.recordAccountRejection("local_acc_997_0042", "RES_403_JOIN_MEDIA_GROUP");
        for (int i = 0; i < 20; i++) p.recordRoom408(ROOM);
        p.recordGlobal466();
        String raw = Files.readString(f.toPath(), StandardCharsets.UTF_8);
        assertFalse(raw.contains("password") || raw.contains("token"), "state file carries no secrets");

        LotteryService.ParticipationProtection q = new LotteryService.ParticipationProtection(f, clock::get);
        assertEquals(LotteryService.ParticipationProtection.LoadStatus.LOADED, q.getLoadStatus());
        assertTrue(q.isAccountCoolingDown("local_acc_997_0042"));
        assertEquals(until, q.accountCooldownUntil("local_acc_997_0042"));
        assertTrue(q.isRoomOpen(ROOM));
        assertTrue(q.isGlobal466Open());
        String[] temps = tmp.toFile().list((d, n) -> n.endsWith(".tmp"));
        assertNotNull(temps);
        assertEquals(0, temps.length);
    }

    // ============================================================================ 6. logging

    @Test
    @DisplayName("Log references never contain the account id (which embeds phone digits)")
    void maskedAccountRef() {
        String id = "local_acc_997_1234";
        String m = LotteryService.maskAccountRef(id);
        assertTrue(m.startsWith("acct#"));
        assertFalse(m.contains("1234"));
        assertFalse(m.contains("997"));
        assertEquals(m, LotteryService.maskAccountRef(id), "stable, so lines can be correlated");
    }

    // ============================================================================ 7. integration fixes (release6-final)

    @Test
    @DisplayName("Integration: masked refs carry no digit and are keyed (not an unsalted hash an attacker can enumerate)")
    void maskedRefHasNoDigitsAndIsKeyed() throws Exception {
        for (int i = 0; i < 10_000; i += 37) {
            String id = String.format("local_acc_997_%04d", i);
            String m = LotteryService.maskAccountRef(id);
            assertTrue(m.matches("acct#[a-p]{10}"), "letters only, got " + m);
        }
        // An unkeyed SHA-256 prefix (the original draft) is reproducible by anyone who can enumerate ids; the keyed ref is not.
        String id = "local_acc_997_1234";
        byte[] h = java.security.MessageDigest.getInstance("SHA-256").digest(id.getBytes(StandardCharsets.UTF_8));
        StringBuilder unkeyed = new StringBuilder("acct#");
        for (int i = 0; i < 5; i++) {
            unkeyed.append((char) ('a' + ((h[i] >> 4) & 0xF))).append((char) ('a' + (h[i] & 0xF)));
        }
        assertNotEquals(unkeyed.toString(), LotteryService.maskAccountRef(id));
    }

    @Test
    @DisplayName("Integration: accounts refused LOCALLY (FinishCondReq cap) never feed the auto-heal streak (no LBS login)")
    void localRefusalDoesNotFeedAutoHeal() throws Exception {
        List<AccountContext> accs = accounts(2);
        StubAuth auth = stub(accs);
        // Sockets stay live in the room, so the entry budget is never used and isAccountHeldBack stays false.
        auth.liveInRoom = true;
        LotteryService svc = serviceWithRoom(0);
        AtomicLong clock = new AtomicLong(System.currentTimeMillis());
        svc.useParticipationProtectionStateFile(null, clock::get);
        LotteryService.ParticipationProtection p = svc.getParticipationProtection();
        // Saturate the global FinishCondReq queue with a frozen protection clock: every send is refused locally.
        while (p.reserveFinishCondSlot(LotteryService.ParticipationProtection.FINISH_COND_MAX_WAIT_MS) >= 0) { /* fill */ }
        for (int i = 0; i < 5; i++) svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        Thread.sleep(300); // heals are submitted asynchronously
        assertEquals(0, auth.finishCalls.get(), "the cap refused every FinishCondReq");
        assertTrue(auth.enterCalls.get() > 0, "accounts did join (positive control)");
        assertEquals(0, auth.healCalls.get(), "a local refusal must not trigger auto-heal (vault-password LBS login)");
    }

    @Test
    @DisplayName("Integration: no auto-heal accounting while a provider-safety gate is up at the end of the room run")
    void noHealWhileGateUp() throws Exception {
        List<AccountContext> accs = accounts(2);
        StubAuth auth = stub(accs);
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        auth.setProviderSafetyStateStore(store);
        // Every FinishCondReq is answered but never confirms; the pause is switched on by the first answer.
        auth.finishAnswer = a -> { store.recordEmergencyPause(true, "R6_MID_SWEEP"); return null; };
        LotteryService svc = serviceWithRoom(0);
        for (int i = 0; i < 4; i++) svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs));
        Thread.sleep(300);
        assertEquals(0, auth.healCalls.get());
    }

    @Test
    @DisplayName("Integration: a still-running dispatch for the same account|room blocks a concurrent duplicate")
    void inFlightGuard() {
        LotteryService svc = new LotteryService(null);
        assertTrue(svc.tryBeginDispatch("local_acc_997_0100", ROOM));
        assertFalse(svc.tryBeginDispatch("local_acc_997_0100", ROOM), "duplicate refused while in flight");
        assertTrue(svc.tryBeginDispatch("local_acc_997_0100", ROOM + 1), "other room unaffected");
        svc.endDispatch("local_acc_997_0100", ROOM);
        assertTrue(svc.tryBeginDispatch("local_acc_997_0100", ROOM));
    }

    @Test
    @DisplayName("Integration: release5-final latch failClosedAll (unreadable latch file) stops the sweep, no network")
    void latchFailClosedAllStopsSweep() throws Exception {
        File latchFile = tmp.resolve("credential_rejection_latch.json").toFile();
        Files.writeString(latchFile.toPath(), "{ this is not json", StandardCharsets.UTF_8);
        String prev = System.getProperty(com.bigoplatform.accounts.CredentialRejectionLatch.STATE_FILE_PROPERTY);
        System.setProperty(com.bigoplatform.accounts.CredentialRejectionLatch.STATE_FILE_PROPERTY, latchFile.getAbsolutePath());
        try {
            List<AccountContext> accs = accounts(2);
            StubAuth auth = stub(accs); // its latch is the shared one for the overridden file
            assertTrue(auth.getCredentialRejectionLatch().isFailClosedAll(), "fixture: latch must be fail-closed");
            LotteryService svc = serviceWithRoom(0);
            assertEquals("CREDENTIAL_LATCH_FAIL_CLOSED", svc.participationGateReason(auth));
            assertEquals(com.bigoplatform.accounts.AccountPolicyGuard.CODE_LATCH_STATE_UNREADABLE,
                    svc.accountProtectionBlockReason(auth, accs.get(0).getLocalAccountId(), Collections.emptySet()));
            assertEquals(0, svc.autoParticipateAllEligible(auth, new FixedCoordinator(accs)));
            assertEquals(0, auth.totalNetworkCalls());
        } finally {
            if (prev == null) System.clearProperty(com.bigoplatform.accounts.CredentialRejectionLatch.STATE_FILE_PROPERTY);
            else System.setProperty(com.bigoplatform.accounts.CredentialRejectionLatch.STATE_FILE_PROPERTY, prev);
        }
    }

    @Test
    @DisplayName("Integration: concurrent rejections persist without fsync under the monitor; file = final state, no temp files")
    void concurrentRejectionsPersistConsistently() throws Exception {
        File f = tmp.resolve("p.json").toFile();
        LotteryService.ParticipationProtection p = new LotteryService.ParticipationProtection(f, System::currentTimeMillis);
        int n = 200;
        // Platform threads: under the QA SecurityManager (netblock policy) virtual threads have no file permission.
        java.util.concurrent.ExecutorService ex = java.util.concurrent.Executors.newFixedThreadPool(32);
        java.util.concurrent.CountDownLatch go = new java.util.concurrent.CountDownLatch(1);
        List<java.util.concurrent.Future<?>> fs = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            final String id = String.format("local_acc_997_%04d", 9000 + i);
            fs.add(ex.submit(() -> { go.await(); p.recordAccountRejection(id, "RES_408_FINISH_COND"); p.isRoomOpen(ROOM); return null; }));
        }
        go.countDown();
        for (var fu : fs) fu.get(30, java.util.concurrent.TimeUnit.SECONDS);
        ex.shutdown();
        LotteryService.ParticipationProtection q = new LotteryService.ParticipationProtection(f, System::currentTimeMillis);
        assertEquals(LotteryService.ParticipationProtection.LoadStatus.LOADED, q.getLoadStatus());
        for (int i = 0; i < n; i++) assertTrue(q.isAccountCoolingDown(String.format("local_acc_997_%04d", 9000 + i)), "lost write at " + i);
        String[] temps = tmp.toFile().list((d, nm) -> nm.endsWith(".tmp"));
        assertNotNull(temps);
        assertEquals(0, temps.length);
    }

    @Test
    @DisplayName("Integration: operator re-enable after a corrupt file that could be moved aside writes a valid file")
    void operatorEnableAfterCorruptWritesValidFile() throws Exception {
        File f = tmp.resolve("p.json").toFile();
        Files.writeString(f.toPath(), "garbage", StandardCharsets.UTF_8);
        LotteryService svc = new LotteryService(null);
        svc.useParticipationProtectionStateFile(f, null);
        assertFalse(svc.isAutoParticipateEnabled(), "fail-closed");
        svc.setAutoParticipateEnabled(true); // explicit operator action
        assertEquals(LotteryService.ParticipationProtection.LoadStatus.LOADED, svc.getParticipationProtection().getLoadStatus());
        LotteryService restarted = new LotteryService(null);
        restarted.useParticipationProtectionStateFile(f, null);
        assertEquals(LotteryService.ParticipationProtection.LoadStatus.LOADED, restarted.getParticipationProtection().getLoadStatus());
        assertTrue(restarted.isAutoParticipateEnabled());
    }
}
