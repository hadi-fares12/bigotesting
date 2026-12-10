package com.bigoplatform.accounts;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.safety.ProviderSafetyStateStore;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 5 independent-QA fixes (offline, TEST_ONLY, no sockets):
 * <ol>
 *   <li>QA-1: an unreadable credential-latch file fails CLOSED for every automated password login, persistently,
 *       and never leaves the latch without a state file; healthy sessions and interactive logins still work.</li>
 *   <li>QA-2: only a raw PCS_LoginLbsRes 200 on an interactive login clears the latch (isSuccess also covers 0).</li>
 *   <li>QA-3: the emergency-pause gate for automated directory discovery also honours the persisted
 *       provider-safety pause, so it is closed before Application re-applies the pause at startup.</li>
 * </ol>
 */
public class Release5QaFixesTest {

    static final String CC = Release5CredentialLatchTest.CC;
    static final String PHONE = Release5CredentialLatchTest.PHONE;
    static final String ACC = Release5CredentialLatchTest.ACC;
    static final String OTHER = "local_acc_997_7999"; // fixture: never latched

    private Path tmp;
    private int transportsBefore;

    @BeforeEach
    void setUp() throws Exception {
        tmp = Files.createTempDirectory("r5-qa-test-");
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        transportsBefore = LbsCooldownCircuitBreakerTest.TRANSPORTS_CREATED.get();
        CredentialRejectionLatch.resetTestSharedForTests();
    }

    @AfterEach
    void tearDown() throws Exception {
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        CredentialRejectionLatch.resetTestSharedForTests();
        try (var s = Files.walk(tmp)) {
            s.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        }
        assertEquals(transportsBefore, LbsCooldownCircuitBreakerTest.TRANSPORTS_CREATED.get(),
                "No LinkdTransport (socket) may ever be created by these tests");
    }

    private MobileAuthenticationService service(LbsCooldownCircuitBreakerTest.StubLbsClient client, CredentialRejectionLatch latch) {
        MobileAuthenticationService svc = new MobileAuthenticationService(new AccountCredentialsVault(null, tmp.toFile()), null, null, null, null, client);
        svc.setLbsLoginCircuitBreaker(new LbsLoginCircuitBreaker(null));
        svc.setCredentialRejectionLatch(latch);
        return svc;
    }

    @SuppressWarnings("unchecked")
    private static void injectSession(MobileAuthenticationService svc, String accountId, int uid) throws Exception {
        Field f = MobileAuthenticationService.class.getDeclaredField("cachedLbsSessions");
        f.setAccessible(true);
        Map<String, MobileLinkdClient.MobileAuthNetworkResult> m = (Map<String, MobileLinkdClient.MobileAuthNetworkResult>) f.get(svc);
        MobileLinkdClient.MobileAuthNetworkResult s = new MobileLinkdClient.MobileAuthNetworkResult();
        s.isSuccess = true;
        s.resCode = 200;
        s.state = AuthenticationState.LBS_AUTHENTICATED;
        s.verifiedUid = uid;
        s.userId = CC + PHONE;
        s.sessionCookie = new byte[]{1, 2, 3};
        s.deviceId = "dev_" + accountId;
        s.linkdServers = new ArrayList<>(List.of(new MobileLinkdClient.LinkdServerAddress("127.0.0.1", 1, List.of(1))));
        m.put(accountId, s);
    }

    private String[] corruptCopies(String name) {
        String[] a = tmp.toFile().list((d, n) -> n.startsWith(name + ".corrupt-"));
        return a != null ? a : new String[0];
    }

    // ------------------------------------------------------------------------------------------ QA-1

    @Test
    @DisplayName("QA-1: a zero-byte latch file fails closed for ALL automated logins, persistently, with the evidence copied aside")
    void emptyLatchFileFailsClosedPersistently() throws Exception {
        File f = tmp.resolve("latch.json").toFile();
        Files.write(f.toPath(), new byte[0]);
        CredentialRejectionLatch l = new CredentialRejectionLatch(f);
        assertEquals(CredentialRejectionLatch.LoadStatus.CORRUPT_SALVAGED, l.getLoadStatus());
        assertTrue(l.isFailClosedAll(), "nothing recognisable: latched accounts may be lost -> fail closed");
        assertEquals(1, corruptCopies("latch.json").length, "the damaged file is kept for forensics");
        assertTrue(f.isFile(), "a repaired state file is in place (never a missing file = empty latch)");
        assertEquals(CredentialRejectionLatch.STATE_UNREADABLE_MARKER, l.snapshot().get("status"));
        assertEquals(Boolean.TRUE, l.accountSnapshot(OTHER).get("automatedLoginsBlockedGlobally"));
        String raw = Files.readString(f.toPath(), StandardCharsets.UTF_8);
        assertFalse(raw.toUpperCase().contains("BANNED") || raw.toUpperCase().contains("BLACKLIST"), "fail-closed is not a ban");

        CredentialRejectionLatch restarted = new CredentialRejectionLatch(f);
        assertEquals(CredentialRejectionLatch.LoadStatus.LOADED, restarted.getLoadStatus());
        assertTrue(restarted.isFailClosedAll(), "the fail-closed flag survives a restart");

        // an interactive success clears that account's own latch, never the global fail-closed flag
        restarted.latch(ACC, 401, "seed");
        assertTrue(restarted.clearAfterInteractiveProviderSuccess(ACC, "test"));
        assertTrue(new CredentialRejectionLatch(f).isFailClosedAll());

        // the documented operator action (Java stopped): remove failClosedAll from the file
        String cleaned = Files.readString(f.toPath(), StandardCharsets.UTF_8).replace("\"failClosedAll\":true", "\"failClosedAll\":false");
        Files.writeString(f.toPath(), cleaned, StandardCharsets.UTF_8);
        assertFalse(new CredentialRejectionLatch(f).isFailClosedAll());
    }

    @Test
    @DisplayName("QA-1: an entry cut before its accountId field is still salvaged from its key; any non-false failClosedAll stays set")
    void salvageUsesEntryKeysAndFlagIsSticky() throws Exception {
        File f = tmp.resolve("latch.json").toFile();
        Files.writeString(f.toPath(), "{\"version\":1,\"accounts\":{\"" + ACC + "\":{\"accountId\":\"" + ACC
                + "\",\"resCode\":401},\"" + OTHER + "\":{\"acc", StandardCharsets.UTF_8);
        CredentialRejectionLatch l = new CredentialRejectionLatch(f);
        assertTrue(l.isLatched(ACC));
        assertTrue(l.isLatched(OTHER), "salvaged from the entry key although its accountId field was cut off");
        assertFalse(l.isLatched("accounts"));
        assertTrue(l.isFailClosedAll());

        File g = tmp.resolve("odd.json").toFile();
        Files.writeString(g.toPath(), "{\"version\":1,\"failClosedAll\":\"yes\",\"accounts\":{}}", StandardCharsets.UTF_8);
        assertTrue(new CredentialRejectionLatch(g).isFailClosedAll(), "only an explicit false clears the flag");
    }

    @Test
    @DisplayName("QA-1: if the evidence cannot be copied aside, the damaged file stays in place and the next start fails closed again")
    void copyFailureLeavesDamagedFileInPlace() throws Exception {
        File f = tmp.resolve("latch.json").toFile();
        String damaged = "{\"version\":1,\"accounts\":{\"" + ACC + "\":{\"accountId\":\"" + ACC;
        Files.writeString(f.toPath(), damaged, StandardCharsets.UTF_8);
        long fixed = 1_800_000_000_000L;
        Files.writeString(tmp.resolve("latch.json.corrupt-" + fixed), "occupied", StandardCharsets.UTF_8); // copy target exists
        CredentialRejectionLatch l = new CredentialRejectionLatch(f, () -> fixed);
        assertTrue(l.isFailClosedAll());
        assertTrue(l.isLatched(ACC));
        assertEquals(damaged, Files.readString(f.toPath(), StandardCharsets.UTF_8), "not overwritten: evidence kept");
        CredentialRejectionLatch again = new CredentialRejectionLatch(f, () -> fixed + 1);
        assertEquals(CredentialRejectionLatch.LoadStatus.CORRUPT_SALVAGED, again.getLoadStatus());
        assertTrue(again.isFailClosedAll() && again.isLatched(ACC));
    }

    @Test
    @DisplayName("QA-1: while failing closed, automated logins for ANY account send nothing; interactive logins and healthy sessions still work")
    void failClosedBlocksAutomatedOnly() throws Exception {
        File f = tmp.resolve("latch.json").toFile();
        Files.writeString(f.toPath(), "garbage", StandardCharsets.UTF_8);
        CredentialRejectionLatch latch = new CredentialRejectionLatch(f);
        assertTrue(latch.isFailClosedAll());
        assertFalse(latch.isLatched(ACC));

        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        c.linkdAuthenticates = true;
        MobileAuthenticationService svc = service(c, latch);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        MobileAuthenticationService.MobileAuthResult a = svc.authenticateMobile(CC, PHONE, "vault-pw-fixture", null, null);
        assertFalse(a.success);
        assertEquals(403, a.resCode);
        Map<String, Object> am = a.toMap();
        assertEquals(CredentialRejectionLatch.STATE_UNREADABLE_MARKER, am.get("failureMarker"));
        assertEquals(Boolean.TRUE, am.get("noNetworkCall"));
        assertFalse(String.valueOf(am).toUpperCase().contains("BANNED"));
        assertEquals(CredentialRejectionLatch.STATE_UNREADABLE_MARKER, svc.reconnectAccount(ACC).automatedAuthBlockCode);
        assertEquals(Boolean.FALSE, svc.reloginExistingAccount(ACC, null, "supplied-pw-fixture").get("success"));
        assertFalse(svc.autoHealStaleSession(ACC));
        assertEquals(0, c.lbsLoginCalls.get(), "no PCS_LoginLbs from any automated path");

        // healthy stored session: Linkd reuse is NOT blocked by the global flag
        injectSession(svc, OTHER, 778901);
        SessionVerificationRegistry.markVerified(778901, "test", 200);
        assertNull(svc.linkdReuseRefusal(OTHER, svc.getCachedLbsSession(OTHER)));
        assertTrue(svc.verifyOrRecoverLinkdSession(OTHER), "a healthy session keeps working");
        assertEquals(0, c.lbsLoginCalls.get());

        // the owner's interactive login still goes out (one real dispatch)
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        MobileAuthenticationService.MobileAuthResult inter = svc.authenticateMobile(CC, PHONE, "owner-pw-fixture", null, null, true);
        assertTrue(inter.success);
        assertEquals(1, c.lbsLoginCalls.get());
        assertTrue(latch.isFailClosedAll(), "only the operator clears the global flag");
    }

    // ------------------------------------------------------------------------------------------ QA-2

    @Test
    @DisplayName("QA-2: an interactive LBS 'success' with resCode 0 does not clear the latch; a raw 200 does")
    void onlyRaw200Clears() throws Exception {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        LbsCooldownCircuitBreakerTest.StubLbsClient zero = new LbsCooldownCircuitBreakerTest.StubLbsClient(200) {
            @Override
            public MobileAuthNetworkResult executeMobileLogin(String cleanCc, String cleanPhone, String password, String deviceId,
                                                              AuthenticationDiagnostics.AccountAuthReport report) {
                MobileAuthNetworkResult r = super.executeMobileLogin(cleanCc, cleanPhone, password, deviceId, report);
                r.resCode = 0; // MobileLinkdClient treats 0 as success too
                return r;
            }
        };
        MobileAuthenticationService s0 = service(zero, latch);
        s0.authenticateMobile(CC, PHONE, "pw-fixture", null, null, true);
        assertEquals(1, zero.lbsLoginCalls.get());
        assertTrue(latch.isLatched(ACC), "resCode 0 is not the raw LBS 200 the latch contract requires");

        LbsCooldownCircuitBreakerTest.StubLbsClient ok = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService s200 = service(ok, latch);
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        assertTrue(s200.authenticateMobile(CC, PHONE, "pw-fixture", null, null, true).success);
        assertFalse(latch.isLatched(ACC));
    }

    // ------------------------------------------------------------------------------------------ QA-3

    @Test
    @DisplayName("QA-3: the persisted emergency pause closes the directory gate before LotteryService has it (startup window)")
    void persistedPauseClosesGateBeforeRestore() {
        LotteryService ls = new LotteryService(); // default: not paused, as right after construction in Application
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService svc = new MobileAuthenticationService(new AccountCredentialsVault(null, tmp.toFile()), null, null, null, null, c, ls);
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        store.recordEmergencyPause(true, "OPERATOR_TEST");
        svc.setProviderSafetyStateStore(store);
        assertFalse(ls.isEmergencyPaused());
        assertFalse(c.isDirectoryRequestAllowed(), "persisted pause: no GetActList on automated Linkd logins");
        assertEquals("OPERATOR_EMERGENCY_PAUSE", svc.refreshLiveDirectoryFromLinkd(false).get("reason"));
        assertTrue(MobileLinkdClient.runAsOperatorDirectoryRequest(c::isDirectoryRequestAllowed), "manual operator refresh still allowed");

        // the operator's explicit clear (LotteryDirectoryHandler updates both) lifts it
        ls.setEmergencyPause(false, "OPERATOR_CLEARED");
        store.recordEmergencyPause(false, "OPERATOR_CLEARED");
        assertTrue(c.isDirectoryRequestAllowed());
        assertEquals(0, c.linkdCalls.get());
        assertEquals(0, c.lbsLoginCalls.get());
    }

    @Test
    @DisplayName("QA-3: the gate is wired even without a LotteryService and fails closed if the pause state throws")
    void gateWiredWithoutLotteryServiceAndFailsClosed() {
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService svc = new MobileAuthenticationService(new AccountCredentialsVault(null, tmp.toFile()), null, null, null, null, c);
        assertTrue(c.isDirectoryRequestAllowed());
        ProviderSafetyStateStore store = new ProviderSafetyStateStore(null);
        store.recordEmergencyPause(true, "OPERATOR_TEST");
        svc.setProviderSafetyStateStore(store);
        assertFalse(c.isDirectoryRequestAllowed());
        c.setDirectoryDiscoveryBlocked(() -> { throw new IllegalStateException("unknown"); });
        assertFalse(c.isDirectoryRequestAllowed(), "unknown pause state -> no directory discovery");
    }
}
