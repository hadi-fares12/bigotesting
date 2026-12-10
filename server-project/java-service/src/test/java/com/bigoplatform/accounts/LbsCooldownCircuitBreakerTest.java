package com.bigoplatform.accounts;

import com.bigoplatform.network.LinkdTransport;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.io.IOException;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Offline regression tests for the global LBS 466 circuit breaker (TEST_ONLY, no sockets).
 *
 * <p>Production incident (2026-12-08): BIGO answered every PCS_LoginLbs with resCode 466 for hours while the
 * AutoRenewalEngine, Node autoRelogin and AutoHeal kept firing an LBS login roughly every 31s, re-arming the
 * cooldown. These tests stub the {@link MobileLinkdClient} LBS/Linkd methods (same subclass-stub technique as
 * {@link RoomJoinRejectionLoggingTest}) and give the client a transport factory that counts and refuses every
 * transport, so any accidental real network path fails loudly instead of reaching a host.
 */
public class LbsCooldownCircuitBreakerTest {

    static final String CC = "999";            // unassigned country code: fixture only
    static final String PHONE = "55510000";    // fixture only
    static final String ACCOUNT = "local_acc_999_0000";

    /** Counts transports created; never connects anywhere. */
    static final AtomicInteger TRANSPORTS_CREATED = new AtomicInteger();

    static LinkdTransport refusingTransport() {
        TRANSPORTS_CREATED.incrementAndGet();
        return new LinkdTransport() {
            @Override public void connect(String host, int port, int timeoutMs) throws IOException { throw new IOException("offline test: sockets forbidden"); }
            @Override public void write(byte[] data) throws IOException { throw new IOException("offline test"); }
            @Override public int read(byte[] buf, int off, int len) throws IOException { throw new IOException("offline test"); }
            @Override public void setReadTimeout(int ms) {}
            @Override public boolean isConnected() { return false; }
            @Override public String getRemoteAddress() { return "offline:0"; }
            @Override public void close() {}
        };
    }

    /** LBS stub: scripted PCS_LoginLbs results, counted; Linkd stub for the cached-token fallback. */
    static class StubLbsClient extends MobileLinkdClient {
        final AtomicInteger lbsLoginCalls = new AtomicInteger();
        final AtomicInteger smsLoginCalls = new AtomicInteger();
        final AtomicInteger linkdCalls = new AtomicInteger();
        final List<Integer> script = new ArrayList<>();
        volatile boolean linkdAuthenticates = false;

        StubLbsClient(Integer... codes) {
            super(null, LbsCooldownCircuitBreakerTest::refusingTransport);
            for (Integer c : codes) script.add(c);
        }

        private MobileAuthNetworkResult next() {
            int code = script.isEmpty() ? 466 : (script.size() == 1 ? script.get(0) : script.remove(0));
            MobileAuthNetworkResult r = new MobileAuthNetworkResult();
            r.requestSubmitted = true;
            r.responseReceived = true;
            r.resCode = code;
            r.failureSource = "REMOTE_GATEWAY";
            // QA-R7: a scripted code models a parsed PCS_LoginLbsRes (URI 512513), as the real client reports it.
            r.responseUri = MobileLinkdClient.URI_PCS_LOGIN_LBS_RES;
            if (code == 200) {
                r.isSuccess = true;
                r.state = AuthenticationState.LBS_AUTHENTICATED;
                r.verifiedUid = 424242;
                r.userId = CC + PHONE;
                // empty linkdServers: keeps authenticateMobile off the Linkd/disk-persist branch
            } else {
                r.state = AuthenticationState.SERVER_REJECTED;
                r.failureReason = code == 466 ? "Temporary Cooldown Active (466): stub" : ("stub resCode " + code);
            }
            return r;
        }

        @Override
        public MobileAuthNetworkResult executeMobileLogin(String cleanCc, String cleanPhone, String password, String deviceId,
                                                          AuthenticationDiagnostics.AccountAuthReport report) {
            lbsLoginCalls.incrementAndGet();
            return next();
        }

        @Override
        public MobileAuthNetworkResult verifySmsPinCodeAndLogin(String cleanCc, String cleanPhone, String pinCode, byte businessType,
                                                                int securityUid, String payPassword, String deviceId,
                                                                AuthenticationDiagnostics.AccountAuthReport report) {
            smsLoginCalls.incrementAndGet();
            return next();
        }

        @Override
        public LinkdSessionResult executeLinkdSession(List<LinkdServerAddress> linkdServers, int uid, String userName, byte[] sessionCookie,
                                                      byte[] serviceToken, byte[] securityToken, int clientIp, short proxySwitch, int proxyTimestamp,
                                                      String deviceId, String countryCode, AuthenticationDiagnostics.AccountAuthReport report) {
            linkdCalls.incrementAndGet();
            LinkdSessionResult r = new LinkdSessionResult();
            r.isConnected = linkdAuthenticates;
            r.isAuthenticated = linkdAuthenticates;
            r.resCode = linkdAuthenticates ? 200 : -1;
            r.connectedHost = "stub-linkd:0";
            r.failureReason = linkdAuthenticates ? null : "stub linkd failure";
            return r;
        }

        @Override
        public void destroyActiveSession(String accountId) { /* no sockets in tests */ }
    }

    private Path tmp;
    private final AtomicLong now = new AtomicLong(1_800_000_000_000L);
    private boolean dataDirExisted;

    @BeforeEach
    void setUp() throws Exception {
        tmp = Files.createTempDirectory("lbs-breaker-test-");
        TRANSPORTS_CREATED.set(0);
        dataDirExisted = new File("data").exists();
        resetStaticPacer();
        System.clearProperty(LbsLoginCircuitBreaker.STATE_FILE_PROPERTY);
    }

    @AfterEach
    void tearDown() throws Exception {
        System.clearProperty(LbsLoginCircuitBreaker.STATE_FILE_PROPERTY);
        resetStaticPacer();
        // The cached-token fallback success path persists lbs_session_<id>.json into ./data (production code);
        // remove exactly what this test created so no test residue is left in the working tree.
        File data = new File("data");
        Files.deleteIfExists(new File(data, "lbs_session_" + ACCOUNT + ".json").toPath());
        Files.deleteIfExists(new File(new File(data, "session_backups"), "lbs_session_" + ACCOUNT + ".json").toPath());
        if (!dataDirExisted) {
            File backups = new File(data, "session_backups");
            String[] b = backups.list();
            if (b != null && b.length == 0) backups.delete();
            String[] d = data.list();
            if (d != null && d.length == 0) data.delete();
        }
        try (var s = Files.walk(tmp)) {
            s.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        }
        assertEquals(0, TRANSPORTS_CREATED.get(), "No LinkdTransport (socket) may ever be created by these tests");
    }

    /** The static pacer (3s spacing, 30s pause after a 466) is real-time; reset it so tests stay fast. */
    static void resetStaticPacer() throws Exception {
        for (String name : new String[]{"nextLbsLoginSlotMs", "lbsThrottlePauseUntilMs"}) {
            Field f = MobileAuthenticationService.class.getDeclaredField(name);
            f.setAccessible(true);
            f.setLong(null, 0L);
        }
    }

    private AccountCredentialsVault vault() {
        return new AccountCredentialsVault(null, tmp.toFile());
    }

    private MobileAuthenticationService service(StubLbsClient client, LbsLoginCircuitBreaker breaker) {
        MobileAuthenticationService svc = new MobileAuthenticationService(vault(), null, null, null, null, client);
        if (breaker != null) svc.setLbsLoginCircuitBreaker(breaker);
        return svc;
    }

    private LbsLoginCircuitBreaker clockedBreaker(File stateFile) {
        return new LbsLoginCircuitBreaker(stateFile, now::get);
    }

    @SuppressWarnings("unchecked")
    private void injectCachedSession(MobileAuthenticationService svc, String accountId) throws Exception {
        Field f = MobileAuthenticationService.class.getDeclaredField("cachedLbsSessions");
        f.setAccessible(true);
        Map<String, MobileLinkdClient.MobileAuthNetworkResult> m = (Map<String, MobileLinkdClient.MobileAuthNetworkResult>) f.get(svc);
        MobileLinkdClient.MobileAuthNetworkResult s = new MobileLinkdClient.MobileAuthNetworkResult();
        s.isSuccess = true;
        s.resCode = 200;
        s.state = AuthenticationState.LBS_AUTHENTICATED;
        s.verifiedUid = 515151;
        s.userId = CC + PHONE;
        s.sessionCookie = new byte[]{1, 2, 3};
        s.deviceId = "dev_" + accountId;
        s.linkdServers = new ArrayList<>(List.of(new MobileLinkdClient.LinkdServerAddress("127.0.0.1", 1, List.of(1))));
        m.put(accountId, s);
    }

    // ---------------------------------------------------------------------------------------------

    @Test
    @DisplayName("(a) a real LBS 466 opens the breaker for at least 5 minutes")
    void a_real466OpensBreaker() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        MobileAuthenticationService svc = service(client, breaker);

        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);

        assertEquals(1, client.lbsLoginCalls.get());
        assertFalse(r.success);
        assertEquals(466, r.resCode);
        assertFalse(r.lbsLoginSuppressed, "the first 466 is BIGO's own, not a suppression");
        assertTrue(breaker.isOpen());
        assertEquals(1, breaker.getConsecutive466());
        assertEquals(now.get() + 5 * 60_000L, breaker.getOpenUntilMs());
        assertEquals(breaker.getOpenUntilMs(), r.lbsCooldownUntilMs, "the until-timestamp is reported to callers");
        assertEquals(breaker.getOpenUntilMs(), ((Number) r.toMap().get("lbsCooldownUntilMs")).longValue());
    }

    @Test
    @DisplayName("(b) while open, a login makes zero transport calls, does not wait, and returns 466 + suppression marker")
    void b_openBreakerSuppressesWithoutTransport() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        MobileAuthenticationService svc = service(client, breaker);
        svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertEquals(1, client.lbsLoginCalls.get());

        long t0 = System.nanoTime();
        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        long elapsedMs = (System.nanoTime() - t0) / 1_000_000L;

        assertEquals(1, client.lbsLoginCalls.get(), "no PCS_LoginLbs may be sent while the breaker is open");
        assertFalse(r.success);
        assertEquals(466, r.resCode, "same resCode as BIGO's 466 so existing 466 branches run unchanged");
        assertEquals(AuthenticationState.SERVER_REJECTED, r.state, "same canonical state as a real 466");
        assertTrue(r.lbsLoginSuppressed);
        assertTrue(r.limitationReason.startsWith(LbsLoginCircuitBreaker.SUPPRESSED_MARKER), r.limitationReason);
        assertTrue(r.message.contains("466"), "AutoHeal/Node detect 466 from the message text");
        Map<String, Object> map = r.toMap();
        assertEquals(LbsLoginCircuitBreaker.SUPPRESSED_MARKER, map.get("failureMarker"));
        assertEquals(Boolean.TRUE, map.get("lbsLoginSuppressed"));
        assertEquals(breaker.getOpenUntilMs(), ((Number) map.get("lbsCooldownUntilMs")).longValue());
        assertTrue(elapsedMs < 2_000L, "a suppressed login must fail fast (took " + elapsedMs + "ms)");
        assertEquals(1, breaker.getConsecutive466(), "suppressed attempts do not escalate the cooldown");

        // SMS login is an LBS login too
        MobileAuthenticationService.MobileAuthResult sms = svc.authenticateMobileWithSms(CC, PHONE, "123456", (byte) 7, null);
        assertEquals(0, client.smsLoginCalls.get());
        assertEquals(466, sms.resCode);
        assertTrue(sms.lbsLoginSuppressed);
    }

    @Test
    @DisplayName("(c) each 466 after the breaker reopens doubles the cooldown, capped at 60 minutes")
    void c_consecutive466sDoubleUpToCap() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        MobileAuthenticationService svc = service(client, breaker);

        long[] expectedMinutes = {5, 10, 20, 40, 60, 60};
        for (int i = 0; i < expectedMinutes.length; i++) {
            try { resetStaticPacer(); } catch (Exception e) { throw new RuntimeException(e); }
            long start = now.get();
            svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
            assertEquals(i + 1, client.lbsLoginCalls.get(), "exactly one real (probe) login per expired window");
            assertEquals(start + expectedMinutes[i] * 60_000L, breaker.getOpenUntilMs(), "cooldown #" + (i + 1));
            // one minute before expiry: still suppressed
            now.set(breaker.getOpenUntilMs() - 60_000L);
            svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
            assertEquals(i + 1, client.lbsLoginCalls.get(), "suppressed inside window #" + (i + 1));
            now.set(breaker.getOpenUntilMs() + 1);
        }
        assertEquals(6, breaker.getConsecutive466());
    }

    @Test
    @DisplayName("(c2) a 466 from a login already in flight when the breaker opened does not escalate")
    void c2_inFlight466DoesNotEscalate() {
        LbsLoginCircuitBreaker b = clockedBreaker(null);
        LbsLoginCircuitBreaker.Permit p1 = b.tryAcquire();
        LbsLoginCircuitBreaker.Permit p2 = b.tryAcquire();
        assertTrue(p1.allowed && p2.allowed);
        b.recordOutcome(p1, false, 466, "t1");
        long until = b.getOpenUntilMs();
        b.recordOutcome(p2, false, 466, "t2");
        assertEquals(until, b.getOpenUntilMs());
        assertEquals(1, b.getConsecutive466());
    }

    @Test
    @DisplayName("(d) release 5: a 401 probe is spaced; a real LBS success decays (1 -> 0 closes) the breaker")
    void d_successResets() throws Exception {
        File state = tmp.resolve("breaker.json").toFile();
        StubLbsClient client = new StubLbsClient(466, 401, 200);
        LbsLoginCircuitBreaker breaker = clockedBreaker(state);
        MobileAuthenticationService svc = service(client, breaker);

        svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null); // 466
        assertTrue(breaker.isOpen());
        now.addAndGet(5 * 60_000L + 1);
        resetStaticPacer();
        svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null); // half-open probe -> 401
        assertEquals(2, client.lbsLoginCalls.get());
        assertEquals(1, breaker.getConsecutive466(), "a 401 is not a success: count is kept");
        assertFalse(breaker.isOpen());
        assertTrue(breaker.isRefusingLogins(), "release 5: the 401 probe starts a probe-spacing window");
        assertEquals(now.get() + LbsLoginCircuitBreaker.PROBE_SPACING_MS, breaker.getNextProbeAtMs());
        // release 5: that real 401 also latched the account; an automated login is refused without any packet
        resetStaticPacer();
        MobileAuthenticationService.MobileAuthResult latched = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertEquals(2, client.lbsLoginCalls.get());
        assertTrue(latched.credentialRejectedLatched);
        // inside the spacing window even the owner's interactive login is refused by the breaker
        MobileAuthenticationService.MobileAuthResult spaced = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null, true);
        assertEquals(2, client.lbsLoginCalls.get(), "probe spacing: no second probe inside the window");
        assertTrue(spaced.lbsLoginSuppressed);
        assertEquals(breaker.getNextProbeAtMs(), spaced.lbsCooldownUntilMs, "spacing end is reported as the cooldown");
        now.addAndGet(LbsLoginCircuitBreaker.PROBE_SPACING_MS + 1);
        resetStaticPacer();
        MobileAuthenticationService.MobileAuthResult ok = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null, true); // 200
        assertTrue(ok.success);
        assertEquals(3, client.lbsLoginCalls.get());
        assertEquals(0, breaker.getConsecutive466());
        assertEquals(0L, breaker.getOpenUntilMs());
        Map<String, Object> persisted = com.bigoplatform.util.JsonUtil.parseObject(Files.readString(state.toPath(), StandardCharsets.UTF_8));
        assertEquals(0L, ((Number) persisted.get("openUntilMs")).longValue());
        assertEquals(0, ((Number) persisted.get("consecutive466")).intValue());
    }

    @Test
    @DisplayName("(e) state persists: a fresh service on the same state file starts open and sends nothing")
    void e_statePersistsAcrossRestart() throws Exception {
        File state = tmp.resolve("data").resolve(LbsLoginCircuitBreaker.DEFAULT_STATE_FILE_NAME).toFile();
        System.setProperty(LbsLoginCircuitBreaker.STATE_FILE_PROPERTY, state.getPath());

        StubLbsClient client1 = new StubLbsClient(466);
        MobileAuthenticationService svc1 = service(client1, null); // default breaker, from the system property
        assertEquals(state.getPath(), svc1.getLbsLoginCircuitBreaker().getStateFile().getPath());
        svc1.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertEquals(1, client1.lbsLoginCalls.get());
        long until = svc1.getLbsLoginCircuitBreaker().getOpenUntilMs();
        assertTrue(state.isFile(), "state written");
        assertFalse(new File(state.getParentFile(), state.getName() + ".tmp").exists(), "atomic write leaves no temp file");
        Map<String, Object> json = com.bigoplatform.util.JsonUtil.parseObject(Files.readString(state.toPath(), StandardCharsets.UTF_8));
        assertEquals(until, ((Number) json.get("openUntilMs")).longValue());
        assertEquals(1, ((Number) json.get("consecutive466")).intValue());

        // "restart": brand-new service and client
        StubLbsClient client2 = new StubLbsClient(200);
        MobileAuthenticationService svc2 = service(client2, null);
        assertTrue(svc2.getLbsLoginCircuitBreaker().isOpen(), "breaker must load open from disk");
        assertEquals(until, svc2.getLbsLoginCircuitBreaker().getOpenUntilMs());
        MobileAuthenticationService.MobileAuthResult r = svc2.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertEquals(0, client2.lbsLoginCalls.get(), "no LBS login right after a restart during a cooldown");
        assertTrue(r.lbsLoginSuppressed);
        assertEquals(466, r.resCode);
    }

    @Test
    @DisplayName("(e2) a seeded state file (deploy-time) is honoured, and an unreadable one fails safe (open)")
    void e2_seedAndCorruptFile() throws Exception {
        long t = System.currentTimeMillis();
        File seed = tmp.resolve("seed.json").toFile();
        Files.writeString(seed.toPath(), "{\"version\":1,\"openUntilMs\":" + (t + 30 * 60_000L) + ",\"consecutive466\":3}");
        LbsLoginCircuitBreaker b = new LbsLoginCircuitBreaker(seed);
        assertTrue(b.isOpen());
        assertEquals(3, b.getConsecutive466());

        Files.writeString(seed.toPath(), "{\"openUntilMs\":" + (t + 10L * 3600_000L) + ",\"consecutive466\":1}");
        LbsLoginCircuitBreaker capped = new LbsLoginCircuitBreaker(seed);
        assertTrue(capped.getOpenUntilMs() <= System.currentTimeMillis() + LbsLoginCircuitBreaker.MAX_COOLDOWN_MS, "never more than the 60m cap");

        Files.writeString(seed.toPath(), "not json");
        LbsLoginCircuitBreaker corrupt = new LbsLoginCircuitBreaker(seed);
        assertTrue(corrupt.isOpen(), "unreadable state must not allow an immediate LBS login");
    }

    @Test
    @DisplayName("(f) reloginExistingAccount stops iterating credentials at the first 466")
    void f_reloginLoopStopsOn466() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        MobileAuthenticationService svc = service(client, breaker);
        svc.getCredentialsVault().storeCredentials(ACCOUNT, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        Map<String, Object> out = svc.reloginExistingAccount(ACCOUNT, null, "supplied-pw-fixture");

        assertEquals(Boolean.FALSE, out.get("success"));
        assertEquals(1, client.lbsLoginCalls.get());
        assertEquals("VAULT", out.get("passwordSource"), "the SUPPLIED candidate must not be tried after a 466");
        assertEquals(466, out.get("resCode"));
        assertTrue(svc.getCredentialsVault().getEntry(ACCOUNT).verifyPassword("vault-pw-fixture"), "vault password restored");
    }

    @Test
    @DisplayName("(f2) reloginExistingAccount while the breaker is open: one suppressed attempt, zero LBS calls")
    void f2_reloginWhileOpen() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        breaker.recordOutcome(breaker.tryAcquire(), false, 466, "seed");
        MobileAuthenticationService svc = service(client, breaker);
        svc.getCredentialsVault().storeCredentials(ACCOUNT, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        Map<String, Object> out = svc.reloginExistingAccount(ACCOUNT, null, "supplied-pw-fixture");

        assertEquals(0, client.lbsLoginCalls.get());
        assertEquals("VAULT", out.get("passwordSource"));
        assertEquals(Boolean.TRUE, out.get("lbsLoginSuppressed"));
        assertEquals(LbsLoginCircuitBreaker.SUPPRESSED_MARKER, out.get("failureMarker"));
    }

    @Test
    @DisplayName("(g) a cached-token fallback 'success' cannot stop the breaker from opening, nor reset it")
    void g_fallbackCannotHide466() throws Exception {
        StubLbsClient client = new StubLbsClient(466);
        client.linkdAuthenticates = true;
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        MobileAuthenticationService svc = service(client, breaker);
        injectCachedSession(svc, ACCOUNT);

        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);

        assertEquals(1, client.lbsLoginCalls.get());
        assertTrue(client.linkdCalls.get() >= 1, "the Linkd-only cached-token fallback still runs (behaviour unchanged)");
        assertTrue(r.success, "fallback success is reported exactly as before");
        assertTrue(breaker.isOpen(), "the LBS 466 itself opened the breaker before the fallback ran");
        assertEquals(1, breaker.getConsecutive466());

        // and the fallback success did not reset it: the next attempt is suppressed. Release 5: a locally suppressed
        // LBS login (no LBS answer at all) no longer runs the cached-token Linkd fallback (the 2026-12-09 Linkd flood).
        int linkdBefore = client.linkdCalls.get();
        MobileAuthenticationService.MobileAuthResult r2 = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertEquals(1, client.lbsLoginCalls.get());
        assertEquals(linkdBefore, client.linkdCalls.get(), "release 5: no Linkd connect after a local breaker suppression");
        assertFalse(r2.success);
        assertTrue(r2.lbsLoginSuppressed);
        assertTrue(breaker.isOpen());
    }

    @Test
    @DisplayName("(h) AutoHeal goes through the breaker: while open it returns before any login or socket reset")
    void h_autoHealRespectsBreaker() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        breaker.recordOutcome(breaker.tryAcquire(), false, 466, "seed");
        MobileAuthenticationService svc = service(client, breaker);
        svc.getCredentialsVault().storeCredentials(ACCOUNT, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        assertFalse(svc.autoHealStaleSession(ACCOUNT));
        assertEquals(0, client.lbsLoginCalls.get());
        assertEquals(0, svc.getAutoHealAttempts(), "AutoHeal must not even start an attempt");
    }

    @Test
    @DisplayName("(i) reconnectAccount (Java /internal/accounts/reconnect fallback) is suppressed while open")
    void i_reconnectAccountSuppressed() {
        StubLbsClient client = new StubLbsClient(466);
        LbsLoginCircuitBreaker breaker = clockedBreaker(null);
        breaker.recordOutcome(breaker.tryAcquire(), false, 466, "seed");
        MobileAuthenticationService svc = service(client, breaker);
        svc.getCredentialsVault().storeCredentials(ACCOUNT, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        MobileAuthenticationService.MobileAuthResult r = svc.reconnectAccount(ACCOUNT);
        assertEquals(0, client.lbsLoginCalls.get());
        assertEquals(466, r.resCode);
        assertTrue(r.lbsLoginSuppressed);
    }

    @Test
    @DisplayName("(j) half-open: after the window only one probe at a time is allowed")
    void j_halfOpenSingleProbe() {
        LbsLoginCircuitBreaker b = clockedBreaker(null);
        b.recordOutcome(b.tryAcquire(), false, 466, "seed");
        now.addAndGet(LbsLoginCircuitBreaker.BASE_COOLDOWN_MS + 1);
        LbsLoginCircuitBreaker.Permit probe = b.tryAcquire();
        assertTrue(probe.allowed && probe.probe);
        assertFalse(b.tryAcquire().allowed, "second concurrent login refused while the probe is in flight");
        b.recordOutcome(probe, true, 200, "probe");
        LbsLoginCircuitBreaker.Permit after = b.tryAcquire();
        assertTrue(after.allowed && !after.probe, "closed after a real success");
    }

    @Test
    @DisplayName("(k) release 5: half-open non-466 outcomes are spaced; 48 sequential 401 probes become 1 per window")
    void k_halfOpenNon466ProbesAreSpaced() {
        LbsLoginCircuitBreaker b = clockedBreaker(null);
        b.recordOutcome(b.tryAcquire(), false, 466, "seed");
        now.addAndGet(LbsLoginCircuitBreaker.BASE_COOLDOWN_MS + 1);
        int admitted = 0;
        long end = now.get() + 30 * 60_000L;
        while (now.get() < end) {
            LbsLoginCircuitBreaker.Permit p = b.tryAcquire();
            if (p.allowed) {
                admitted++;
                assertTrue(p.probe);
                b.recordOutcome(p, false, 401, "probe-401");
            } else {
                assertEquals("HALF_OPEN_PROBE_SPACING", p.reason);
                assertTrue(p.openUntilMs > now.get(), "the refusal carries the spacing end");
            }
            now.addAndGet(31_000L); // the production loop cadence
        }
        assertEquals(6, admitted, "30 minutes of 31s attempts: one probe per 5-minute window, not ~58");
        assertEquals(1, b.getConsecutive466(), "401 probes neither close nor escalate");
        assertFalse(b.isOpen());
        // transport errors (-1) count as a probe as well
        now.addAndGet(LbsLoginCircuitBreaker.PROBE_SPACING_MS + 1);
        LbsLoginCircuitBreaker.Permit p = b.tryAcquire();
        assertTrue(p.allowed);
        b.recordOutcome(p, false, -1, "transport");
        assertFalse(b.tryAcquire().allowed);
        // a 466 probe still reopens and escalates (10 min for #2) and clears the spacing
        now.addAndGet(LbsLoginCircuitBreaker.PROBE_SPACING_MS + 1);
        b.recordOutcome(b.tryAcquire(), false, 466, "probe-466");
        assertEquals(2, b.getConsecutive466());
        assertEquals(now.get() + 10 * 60_000L, b.getOpenUntilMs());
        assertEquals(0L, b.getNextProbeAtMs());
    }

    @Test
    @DisplayName("(l) release 5: one success halves consecutive466 instead of resetting it; the escalation survives")
    void l_successDecaysInsteadOfReset() throws Exception {
        File state = tmp.resolve("decay.json").toFile();
        LbsLoginCircuitBreaker b = clockedBreaker(state);
        for (int i = 0; i < 5; i++) { // build up 5 consecutive 466 windows
            now.set(Math.max(now.get(), b.getOpenUntilMs()) + 1);
            b.recordOutcome(b.tryAcquire(), false, 466, "seed");
        }
        assertEquals(5, b.getConsecutive466());
        now.set(b.getOpenUntilMs() + 1);
        b.recordOutcome(b.tryAcquire(), true, 200, "probe-ok");
        assertEquals(2, b.getConsecutive466(), "5 -> 2 (halved, rounded down), not 0");
        assertFalse(b.isOpen());
        assertTrue(b.tryAcquire().probe, "still half-open: the next login is a probe");
        // persisted
        Map<String, Object> persisted = com.bigoplatform.util.JsonUtil.parseObject(Files.readString(state.toPath(), StandardCharsets.UTF_8));
        assertEquals(2, ((Number) persisted.get("consecutive466")).intValue());
        // a 466 right after the lucky success escalates from 2 -> 3 (20 min), not back to 5 min
        LbsLoginCircuitBreaker b2 = new LbsLoginCircuitBreaker(state, now::get);
        b2.recordOutcome(b2.tryAcquire(), false, 466, "again");
        assertEquals(3, b2.getConsecutive466());
        assertEquals(now.get() + 20 * 60_000L, b2.getOpenUntilMs());
        // successes keep halving until closed
        now.set(b2.getOpenUntilMs() + 1);
        b2.recordOutcome(b2.tryAcquire(), true, 200, "ok1"); // 3 -> 1
        b2.recordOutcome(b2.tryAcquire(), true, 200, "ok2"); // 1 -> 0
        assertEquals(0, b2.getConsecutive466());
        LbsLoginCircuitBreaker.Permit closed = b2.tryAcquire();
        assertTrue(closed.allowed && !closed.probe, "closed once the count reaches 0");
    }

    @Test
    @DisplayName("(m) release 5: the probe-spacing window survives a restart (persisted, capped)")
    void m_spacingPersists() throws Exception {
        File state = tmp.resolve("spacing.json").toFile();
        LbsLoginCircuitBreaker b = clockedBreaker(state);
        b.recordOutcome(b.tryAcquire(), false, 466, "seed");
        now.addAndGet(LbsLoginCircuitBreaker.BASE_COOLDOWN_MS + 1);
        b.recordOutcome(b.tryAcquire(), false, 401, "probe-401");
        long next = b.getNextProbeAtMs();
        LbsLoginCircuitBreaker restarted = new LbsLoginCircuitBreaker(state, now::get);
        assertEquals(next, restarted.getNextProbeAtMs());
        assertFalse(restarted.tryAcquire().allowed);
    }
}
