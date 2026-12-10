package com.bigoplatform.accounts;

import com.bigoplatform.api.AccountHandler;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.Headers;
import com.sun.net.httpserver.HttpContext;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpPrincipal;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.*;
import java.lang.reflect.Field;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 5 (offline, TEST_ONLY, no sockets): credential-rejection latch, Linkd flood guards, and the two production
 * paths of 2026-12-09 (Path A: AutoRenewal + stale disk session; Path B: Node /reconnect + /relogin).
 *
 * <p>Uses {@link LbsCooldownCircuitBreakerTest.StubLbsClient}: scripted PCS_LoginLbs results and a stubbed Linkd
 * session, with a transport factory that counts and refuses every socket.
 */
public class Release5CredentialLatchTest {

    static final String CC = "997";            // unassigned country code: fixture only
    static final String PHONE = "55517001";    // fixture only
    static final String ACC = "local_acc_997_7001";
    static final int STALE_UID = 778001;       // fixture uid of the stale vaulted session

    private Path tmp;
    private boolean dataDirExisted;
    private int transportsBefore;

    @BeforeEach
    void setUp() throws Exception {
        tmp = Files.createTempDirectory("r5-latch-test-");
        dataDirExisted = new File("data").exists();
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        transportsBefore = LbsCooldownCircuitBreakerTest.TRANSPORTS_CREATED.get();
        CredentialRejectionLatch.resetTestSharedForTests();
        AccountPolicyGuard.resetCacheForTests();
    }

    @AfterEach
    void tearDown() throws Exception {
        LbsCooldownCircuitBreakerTest.resetStaticPacer();
        CredentialRejectionLatch.resetTestSharedForTests();
        System.clearProperty("bigo.quarantine.file");
        AccountPolicyGuard.resetCacheForTests();
        File data = new File("data");
        File backups = new File(data, "session_backups");
        for (File dir : new File[] { data, backups }) {
            File[] mine = dir.listFiles((d, n) -> n.startsWith("lbs_session_local_acc_997_"));
            if (mine != null) for (File f : mine) Files.deleteIfExists(f.toPath());
        }
        if (!dataDirExisted) {
            String[] b = backups.list();
            if (b != null && b.length == 0) backups.delete();
            String[] d = data.list();
            if (d != null && d.length == 0) data.delete();
        }
        try (var s = Files.walk(tmp)) {
            s.sorted(java.util.Comparator.reverseOrder()).forEach(p -> p.toFile().delete());
        }
        assertEquals(transportsBefore, LbsCooldownCircuitBreakerTest.TRANSPORTS_CREATED.get(),
                "No LinkdTransport (socket) may ever be created by these tests");
    }

    // ------------------------------------------------------------------------------------------ fixtures

    /** The static LBS pacer (3s spacing, 30s after a 466) is real time: reset before each dispatching login. */
    private static void pace() {
        try { LbsCooldownCircuitBreakerTest.resetStaticPacer(); } catch (Exception e) { throw new RuntimeException(e); }
    }

    private AccountCredentialsVault vault() {
        return new AccountCredentialsVault(null, tmp.toFile());
    }

    private MobileAuthenticationService service(LbsCooldownCircuitBreakerTest.StubLbsClient client, AccountCoordinator coord, CredentialRejectionLatch latch) {
        MobileAuthenticationService svc = new MobileAuthenticationService(vault(), null, null, coord, null, client);
        svc.setLbsLoginCircuitBreaker(new LbsLoginCircuitBreaker(null));
        if (latch != null) svc.setCredentialRejectionLatch(latch);
        if (coord != null) coord.setMobileAuthService(svc);
        return svc;
    }

    /** Writes the stale vaulted session exactly as saveSessionToDisk does (primary + session_backups copy). */
    private static void writeStaleDiskSession(String accountId, int uid) throws IOException {
        File data = new File("data");
        File backups = new File(data, "session_backups");
        backups.mkdirs();
        String json = "{\"verifiedUid\":" + uid + ",\"userId\":\"" + CC + PHONE + "\",\"deviceId\":\"dev_fixture\","
                + "\"serverTimestamp\":0,\"serverAppId\":0,\"clientIp\":0,\"proxySwitch\":0,\"proxyTimestamp\":0,"
                + "\"sessionCookie\":\"AQID\",\"serviceToken\":\"\",\"securityToken\":\"\","
                + "\"linkdServers\":[{\"ip\":\"127.0.0.1\",\"grpId\":1,\"ports\":[1]}],\"savedAt\":" + System.currentTimeMillis() + "}";
        Files.writeString(new File(data, "lbs_session_" + accountId + ".json").toPath(), json, StandardCharsets.UTF_8);
        Files.writeString(new File(backups, "lbs_session_" + accountId + ".json").toPath(), json, StandardCharsets.UTF_8);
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

    private static File[] invalidated(File dir, String accountId) {
        File[] f = dir.listFiles((d, n) -> n.startsWith("lbs_session_" + accountId + ".json.invalid-"));
        return f != null ? f : new File[0];
    }

    /**
     * One AccountCoordinator.autoRefreshSessions iteration for one account, lines 343-385 verbatim in logic (that
     * loop only runs outside test mode, so it is replayed here; refreshAccountSession is the real, unmodified code).
     */
    private static String autoRefreshTick(AccountCoordinator coord, MobileAuthenticationService svc, String accId) {
        AccountContext acc = coord.getAccount(accId);
        Integer lastRc = acc.getLatestAttemptResCode();
        if (lastRc != null && lastRc == 401 && !svc.hasAuthenticatedSession(accId)) {
            return "SKIPPED_401_WITHOUT_SESSION"; // AccountCoordinator:348
        }
        boolean verified = false;
        if (svc.hasAuthenticatedSession(accId)) {
            verified = svc.verifyOrRecoverLinkdSession(accId); // AccountCoordinator:363-364
        }
        if (verified) return "VERIFIED";
        if (svc.getCredentialsVault().hasCredentials(accId)) {
            coord.refreshAccountSession(accId); // AccountCoordinator:374 -> authenticateMobile
            return "REFRESHED";
        }
        return "NO_CREDENTIALS";
    }

    // ------------------------------------------------------------------------------------------ the latch itself

    @Test
    @DisplayName("latch: persists atomically, survives restart, is OWNER_ACTION_REQUIRED (never BANNED), clears only via the interactive-success API")
    void latchPersistenceAndWording() throws Exception {
        File f = tmp.resolve("data").resolve(CredentialRejectionLatch.DEFAULT_STATE_FILE_NAME).toFile();
        CredentialRejectionLatch l = new CredentialRejectionLatch(f);
        assertEquals(CredentialRejectionLatch.LoadStatus.MISSING, l.getLoadStatus());
        assertTrue(l.latch(ACC, 401, "AUTOMATED_LOGIN_LBS_401"));
        l.latch(ACC, 401, "AUTOMATED_LOGIN_LBS_401");
        assertEquals(2, l.get(ACC).rejectionCount);
        String raw = Files.readString(f.toPath(), StandardCharsets.UTF_8);
        assertTrue(raw.contains("OWNER_ACTION_REQUIRED") && raw.contains("CREDENTIAL_REJECTED_BY_PROVIDER"));
        assertFalse(raw.toUpperCase().contains("BANNED") || raw.toUpperCase().contains("BLACKLIST"), "a 401 is not a ban");
        String[] left = f.getParentFile().list((d, n) -> n.endsWith(".tmp"));
        assertEquals(0, left == null ? 0 : left.length, "atomic write leaves no temp file");

        CredentialRejectionLatch restarted = new CredentialRejectionLatch(f);
        assertEquals(CredentialRejectionLatch.LoadStatus.LOADED, restarted.getLoadStatus());
        assertTrue(restarted.isLatched(ACC));
        Map<String, Object> view = restarted.accountSnapshot(ACC);
        assertEquals("OWNER_ACTION_REQUIRED", view.get("status"));
        assertEquals("CREDENTIAL_REJECTED_BY_PROVIDER", view.get("reason"));
        assertEquals(Boolean.FALSE, restarted.accountSnapshot("local_acc_997_0000").get("latched"));

        assertTrue(restarted.clearAfterInteractiveProviderSuccess(ACC, "test"));
        assertFalse(new CredentialRejectionLatch(f).isLatched(ACC), "the clear is persisted");
    }

    @Test
    @DisplayName("latch: an unreadable state file is moved aside and every recognisable account stays latched")
    void corruptLatchFileFailsTowardSafety() throws Exception {
        File f = tmp.resolve("latch.json").toFile();
        Files.writeString(f.toPath(), "{\"version\":1,\"accounts\":{\"" + ACC + "\":{\"accountId\":\"" + ACC + "\",\"resCode\":401");
        CredentialRejectionLatch l = new CredentialRejectionLatch(f);
        assertEquals(CredentialRejectionLatch.LoadStatus.CORRUPT_SALVAGED, l.getLoadStatus());
        assertTrue(l.isLatched(ACC), "truncated file: the account stays latched");
        String[] aside = tmp.toFile().list((d, n) -> n.startsWith("latch.json.corrupt-"));
        assertEquals(1, aside.length);
        assertTrue(new CredentialRejectionLatch(f).isLatched(ACC), "salvage was re-persisted as a valid file");
    }

    @Test
    @DisplayName("a REAL provider 401 latches; local 466 suppression, real 466 and transport errors do not")
    void onlyRealProvider401Latches() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        LbsCooldownCircuitBreakerTest.StubLbsClient c466 = new LbsCooldownCircuitBreakerTest.StubLbsClient(466);
        MobileAuthenticationService s466 = service(c466, null, latch);
        s466.authenticateMobile(CC, PHONE, "pw-fixture", null, null);          // real 466
        s466.authenticateMobile(CC, PHONE, "pw-fixture", null, null);          // local suppression
        assertFalse(latch.isLatched(ACC));

        LbsCooldownCircuitBreakerTest.StubLbsClient cErr = new LbsCooldownCircuitBreakerTest.StubLbsClient(-1);
        MobileAuthenticationService sErr = service(cErr, null, latch);
        pace();
        sErr.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertFalse(latch.isLatched(ACC), "a transport error says nothing about the password");

        LbsCooldownCircuitBreakerTest.StubLbsClient c401 = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        MobileAuthenticationService s401 = service(c401, null, latch);
        pace();
        MobileAuthenticationService.MobileAuthResult first = s401.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertEquals(401, first.resCode);
        assertFalse(first.credentialRejectedLatched, "the first 401 is BIGO's own answer");
        assertTrue(latch.isLatched(ACC));
        assertEquals(1, c401.lbsLoginCalls.get());
    }

    @Test
    @DisplayName("latched: authenticateMobile / reconnectAccount / reloginExistingAccount / AutoHeal / vault auto-relogin send nothing")
    void latchedAccountIsRefusedOnEveryAutomatedPath() {
        LbsCooldownCircuitBreakerTest.StubLbsClient client = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        MobileAuthenticationService svc = service(client, null, latch);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");
        svc.authenticateMobile(CC, PHONE, "vault-pw-fixture", null, null); // real 401
        assertEquals(1, client.lbsLoginCalls.get());

        MobileAuthenticationService.MobileAuthResult a = svc.authenticateMobile(CC, PHONE, "vault-pw-fixture", null, null);
        assertFalse(a.success);
        assertEquals(401, a.resCode);
        assertTrue(a.credentialRejectedLatched);
        Map<String, Object> am = a.toMap();
        assertEquals(CredentialRejectionLatch.REFUSAL_MARKER, am.get("failureMarker"));
        assertEquals(Boolean.TRUE, am.get("ownerActionRequired"));
        assertEquals(Boolean.TRUE, am.get("noNetworkCall"));
        assertFalse(String.valueOf(am).toUpperCase().contains("BANNED"));

        MobileAuthenticationService.MobileAuthResult r = svc.reconnectAccount(ACC);
        assertEquals(401, r.resCode);
        assertTrue(r.credentialRejectedLatched);

        Map<String, Object> rel = svc.reloginExistingAccount(ACC, null, "supplied-pw-fixture");
        assertEquals(Boolean.FALSE, rel.get("success"));
        assertEquals(CredentialRejectionLatch.REFUSAL_MARKER, rel.get("failureMarker"));

        int healBefore = svc.getAutoHealAttempts();
        assertFalse(svc.autoHealStaleSession(ACC));
        assertEquals(healBefore, svc.getAutoHealAttempts(), "AutoHeal must not even start (no socket reset, no detach)");

        svc.ensureLbsSessionForAccountId(ACC); // vault Zero-SMS auto-relogin path
        assertFalse(svc.hasAuthenticatedSession(ACC));

        assertEquals(1, client.lbsLoginCalls.get(), "exactly one PCS_LoginLbs: the one BIGO answered 401");
        assertEquals(0, client.linkdCalls.get());
        assertTrue(latch.list().size() == 1 && latch.get(ACC).rejectionCount == 1, "local refusals never re-latch");
        assertEquals(3, ((Number) latch.accountSnapshot(ACC).get("refusedAutomatedAttemptsSinceStart")).intValue(),
                "authenticateMobile + reconnectAccount + reloginExistingAccount (AutoHeal / ensureLbs return before)");
    }

    @Test
    @DisplayName("interactive login: bypasses the latch; a 401 keeps it; only a real LBS success clears it (a cached-token fallback does not)")
    void interactiveLoginIsTheOnlyWayOut() throws Exception {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");

        // interactive, wrong password again -> one real dispatch, still latched
        LbsCooldownCircuitBreakerTest.StubLbsClient c401 = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        MobileAuthenticationService s1 = service(c401, null, latch);
        MobileAuthenticationService.MobileAuthResult wrong = s1.authenticateMobile(CC, PHONE, "typo-fixture", null, null, true);
        assertEquals(1, c401.lbsLoginCalls.get());
        assertEquals(401, wrong.resCode);
        assertTrue(latch.isLatched(ACC));
        assertEquals(2, latch.get(ACC).rejectionCount);

        // interactive, BIGO 466 + healthy cached session: the Linkd fallback may "succeed" but that is no LBS proof
        LbsCooldownCircuitBreakerTest.StubLbsClient c466 = new LbsCooldownCircuitBreakerTest.StubLbsClient(466);
        c466.linkdAuthenticates = true;
        MobileAuthenticationService s2 = service(c466, null, latch);
        injectSession(s2, ACC, 778011);
        pace();
        MobileAuthenticationService.MobileAuthResult viaFallback = s2.authenticateMobile(CC, PHONE, "new-pw-fixture", null, null, true);
        assertTrue(latch.isLatched(ACC), "a cached-token Linkd success must never clear the latch");
        assertEquals(0, c466.linkdCalls.get(), "and a latched account's cached tokens are not reused either");
        assertFalse(viaFallback.success);

        // a local credential save / vault update does not clear it
        s2.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "new-pw-fixture", "STANDALONE_JAVA_21");
        assertTrue(latch.isLatched(ACC));

        // interactive, BIGO accepts the new password (real LBS 200 for this account) -> cleared
        LbsCooldownCircuitBreakerTest.StubLbsClient c200 = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService s3 = service(c200, null, latch);
        pace();
        MobileAuthenticationService.MobileAuthResult ok = s3.authenticateMobile(CC, PHONE, "new-pw-fixture", null, null, true);
        assertTrue(ok.success);
        assertFalse(latch.isLatched(ACC));

        // and automated logins flow again
        pace();
        s3.authenticateMobile(CC, PHONE, "new-pw-fixture", null, null);
        assertEquals(2, c200.lbsLoginCalls.get());
    }

    @Test
    @DisplayName("an automated login can never clear the latch, even if it were to reach BIGO")
    void automatedSuccessNeverClears() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        LbsCooldownCircuitBreakerTest.StubLbsClient c200 = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService svc = service(c200, null, latch);
        svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        svc.reconnectAccount(ACC);
        svc.reloginExistingAccount(ACC, null, "pw-fixture");
        assertEquals(0, c200.lbsLoginCalls.get());
        assertTrue(latch.isLatched(ACC));
    }

    // ------------------------------------------------------------------------------------------ Path A / Path B

    @Test
    @DisplayName("PATH A: stale disk session + LBS 401 -> session set aside, line-348 guard holds, no second LBS dispatch (also after restart)")
    void pathA_staleDiskSessionPlus401() throws Exception {
        writeStaleDiskSession(ACC, STALE_UID);
        File latchFile = tmp.resolve("credential_rejection_latch.json").toFile();
        LbsCooldownCircuitBreakerTest.StubLbsClient client = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        AccountCoordinator coord = new AccountCoordinator(5, null);
        MobileAuthenticationService svc = service(client, coord, new CredentialRejectionLatch(latchFile));
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "rejected-vault-pw-fixture", "STANDALONE_JAVA_21");
        assertTrue(svc.hasCachedLbsSession(ACC), "fixture: the stale vaulted session was restored at startup");
        assertNotNull(coord.getAccount(ACC));

        // tick 1: stale tokens fail on Linkd, then the vault password gets BIGO's 401 (the one allowed dispatch)
        assertEquals("REFRESHED", autoRefreshTick(coord, svc, ACC));
        assertEquals(1, client.lbsLoginCalls.get());
        assertEquals(1, client.linkdCalls.get());
        assertEquals(401, coord.getAccount(ACC).getLatestAttemptResCode());
        assertFalse(new File("data", "lbs_session_" + ACC + ".json").exists(), "stale primary renamed");
        assertFalse(new File("data/session_backups", "lbs_session_" + ACC + ".json").exists(), "backup renamed too (else restored at restart)");
        assertEquals(1, invalidated(new File("data"), ACC).length, "renamed, never deleted");
        assertEquals(1, invalidated(new File("data/session_backups"), ACC).length);

        // ticks 2..48: the existing AccountCoordinator:348 guard now holds (before: hasAuthenticatedSession reloaded
        // the stale disk file, so every tick re-sent the rejected password after each breaker close)
        for (int i = 0; i < 47; i++) {
            LbsCooldownCircuitBreakerTest.resetStaticPacer();
            assertEquals("SKIPPED_401_WITHOUT_SESSION", autoRefreshTick(coord, svc, ACC), "tick " + (i + 2));
        }
        // even if the guard were bypassed, the latch refuses locally
        Map<String, Object> forced = coord.refreshAccountSession(ACC);
        assertEquals(Boolean.FALSE, forced.get("success"));
        assertFalse(svc.verifyOrRecoverLinkdSession(ACC));
        assertEquals(1, client.lbsLoginCalls.get(), "PATH A: exactly one LBS dispatch for the account");
        assertEquals(1, client.linkdCalls.get(), "no further Linkd connects either");

        // restart: new service on the same latch file, data/ as left behind
        LbsCooldownCircuitBreakerTest.StubLbsClient client2 = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        AccountCoordinator coord2 = new AccountCoordinator(5, null);
        MobileAuthenticationService svc2 = service(client2, coord2, new CredentialRejectionLatch(latchFile));
        svc2.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "rejected-vault-pw-fixture", "STANDALONE_JAVA_21");
        assertFalse(svc2.hasCachedLbsSession(ACC), "the set-aside session is not restored (primary nor backup)");
        assertFalse(svc2.hasAuthenticatedSession(ACC));
        assertEquals(401, svc2.reconnectAccount(ACC).resCode);
        svc2.authenticateMobile(CC, PHONE, "rejected-vault-pw-fixture", null, null);
        assertEquals(0, client2.lbsLoginCalls.get(), "after a restart: still zero dispatches");
        assertEquals(0, client2.linkdCalls.get());
    }

    @Test
    @DisplayName("PATH B: Node /reconnect (401) then /relogin (VAULT, SUPPLIED): 3 LBS dispatches become 1")
    void pathB_reconnectThenRelogin() {
        LbsCooldownCircuitBreakerTest.StubLbsClient client = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        MobileAuthenticationService svc = service(client, null, new CredentialRejectionLatch(null));
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        // Node step 1: /internal/accounts/reconnect -> (no session) -> reconnectAccount -> authenticateMobile
        assertFalse(svc.hasAuthenticatedSession(ACC));
        MobileAuthenticationService.MobileAuthResult rec = svc.reconnectAccount(ACC);
        assertEquals(401, rec.resCode);
        // Node step 2 (what the old autoRelogin did next): /internal/accounts/relogin with the vault password + SUPPLIED
        Map<String, Object> rel = svc.reloginExistingAccount(ACC, null, "supplied-pw-fixture");
        assertEquals(Boolean.FALSE, rel.get("success"));
        assertEquals(401, ((Number) rel.get("resCode")).intValue());

        assertEquals(1, client.lbsLoginCalls.get(), "PATH B: 1 LBS dispatch instead of 3");
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("vault-pw-fixture"), "vault untouched by the refused relogin");
    }

    @Test
    @DisplayName("automated relogin stops at the first 401 (no SUPPLIED retry); interactive relogin of a latched account uses only the supplied password")
    void reloginStopsAfterFirst401UnlessInteractive() {
        LbsCooldownCircuitBreakerTest.StubLbsClient client = new LbsCooldownCircuitBreakerTest.StubLbsClient(401, 200);
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        MobileAuthenticationService svc = service(client, null, latch);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "vault-pw-fixture", "STANDALONE_JAVA_21");

        Map<String, Object> auto = svc.reloginExistingAccount(ACC, null, "supplied-pw-fixture");
        assertEquals(1, client.lbsLoginCalls.get());
        assertEquals("VAULT", auto.get("passwordSource"), "the SUPPLIED candidate must not be tried after a VAULT 401");
        assertTrue(latch.isLatched(ACC));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("vault-pw-fixture"));

        Map<String, Object> noPw = svc.reloginExistingAccount(ACC, null, null, true);
        assertEquals("SUPPLIED_PASSWORD_REQUIRED", noPw.get("reason"));
        assertEquals(1, client.lbsLoginCalls.get());

        pace();
        Map<String, Object> inter = svc.reloginExistingAccount(ACC, null, "supplied-pw-fixture", true);
        assertEquals(2, client.lbsLoginCalls.get(), "exactly one dispatch: the supplied password, never the rejected vault one");
        assertEquals("SUPPLIED", inter.get("passwordSource"));
        assertEquals(Boolean.TRUE, inter.get("success"));
        assertFalse(latch.isLatched(ACC), "owner-initiated relogin confirmed by BIGO clears the latch");
    }

    // ------------------------------------------------------------------------------------------ Linkd flood

    @Test
    @DisplayName("suppressed LBS (breaker open) -> no cached-token Linkd fallback; a real 401 -> no fallback; a real 466 on a healthy session still falls back")
    void noLinkdFallbackAfterSuppressionOr401() throws Exception {
        // breaker open: zero LBS, zero Linkd
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(466);
        c.linkdAuthenticates = true;
        MobileAuthenticationService svc = service(c, null, new CredentialRejectionLatch(null));
        LbsLoginCircuitBreaker open = new LbsLoginCircuitBreaker(null);
        open.recordOutcome(open.tryAcquire(), false, 466, "seed");
        svc.setLbsLoginCircuitBreaker(open);
        injectSession(svc, ACC, 778021);
        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertTrue(r.lbsLoginSuppressed);
        assertFalse(r.success);
        assertEquals(0, c.lbsLoginCalls.get());
        assertEquals(0, c.linkdCalls.get(), "SUPPRESSED LBS: no Linkd fallback connect");

        // real 401 with cached tokens: no fallback
        LbsCooldownCircuitBreakerTest.StubLbsClient c401 = new LbsCooldownCircuitBreakerTest.StubLbsClient(401);
        c401.linkdAuthenticates = true;
        MobileAuthenticationService s401 = service(c401, null, new CredentialRejectionLatch(null));
        injectSession(s401, ACC, 778022);
        pace();
        MobileAuthenticationService.MobileAuthResult r401 = s401.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertFalse(r401.success);
        assertEquals(0, c401.linkdCalls.get(), "401: no Linkd fallback connect");
        assertFalse(s401.hasCachedLbsSession(ACC));

        // healthy session + real BIGO 466: the existing fallback keeps working (unchanged behaviour)
        LbsCooldownCircuitBreakerTest.StubLbsClient ok = new LbsCooldownCircuitBreakerTest.StubLbsClient(466);
        ok.linkdAuthenticates = true;
        MobileAuthenticationService sOk = service(ok, null, new CredentialRejectionLatch(null));
        injectSession(sOk, ACC, 778023);
        pace();
        MobileAuthenticationService.MobileAuthResult rOk = sOk.authenticateMobile(CC, PHONE, "pw-fixture", null, null);
        assertTrue(rOk.success);
        assertTrue(ok.linkdCalls.get() >= 1, "fallback Linkd login still runs (pre-existing flow, unchanged)");
    }

    @Test
    @DisplayName("verifyOrRecoverLinkdSession: no socket for KICKED / LOGIN_REJECTED uids or latched accounts; healthy sessions still verify")
    void verifyOrRecoverRefusesKickedAndLatched() throws Exception {
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        c.linkdAuthenticates = true;
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        MobileAuthenticationService svc = service(c, null, latch);

        injectSession(svc, "local_acc_997_7101", 778101);
        SessionVerificationRegistry.markFailure(778101, SessionVerificationRegistry.State.KICKED, 34839, "test", null);
        assertFalse(svc.verifyOrRecoverLinkdSession("local_acc_997_7101"));

        injectSession(svc, "local_acc_997_7102", 778102);
        SessionVerificationRegistry.markFailure(778102, SessionVerificationRegistry.State.LOGIN_REJECTED, 527, "test", null);
        assertFalse(svc.verifyOrRecoverLinkdSession("local_acc_997_7102"));

        injectSession(svc, "local_acc_997_7103", 778103);
        latch.latch("local_acc_997_7103", 401, "seed");
        assertFalse(svc.verifyOrRecoverLinkdSession("local_acc_997_7103"));
        assertEquals(0, c.linkdCalls.get(), "no Linkd connect for kicked / rejected / latched sessions");

        injectSession(svc, "local_acc_997_7104", 778104);
        SessionVerificationRegistry.markVerified(778104, "test", 200);
        assertTrue(svc.verifyOrRecoverLinkdSession("local_acc_997_7104"), "a genuinely healthy session keeps working");
        injectSession(svc, "local_acc_997_7105", 778105); // never observed (fresh uid) -> allowed
        assertTrue(svc.verifyOrRecoverLinkdSession("local_acc_997_7105"));
        assertEquals(2, c.linkdCalls.get());
    }

    @Test
    @DisplayName("a 34839 kick sets the stored session aside (renamed, not deleted); a kick right after our own fresh login does not; 1047 does not")
    void kickInvalidatesStoredSession() throws Exception {
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService svc = service(c, null, new CredentialRejectionLatch(null));
        String kicked = "local_acc_997_7201";
        writeStaleDiskSession(kicked, 778201);
        injectSession(svc, kicked, 778201);
        SessionVerificationRegistry.markFailure(778201, SessionVerificationRegistry.State.KICKED, 34839, "test", null);
        c.notifyProviderKick(778201, 34839, "test socket");
        assertFalse(svc.hasCachedLbsSession(kicked));
        assertFalse(new File("data", "lbs_session_" + kicked + ".json").exists());
        assertEquals(1, invalidated(new File("data"), kicked).length);
        assertEquals(1, invalidated(new File("data/session_backups"), kicked).length);

        String displaced = "local_acc_997_7202";
        writeStaleDiskSession(displaced, 778202);
        injectSession(svc, displaced, 778202);
        SessionVerificationRegistry.markVerified(778202, "fresh login", 200);
        SessionVerificationRegistry.markFailure(778202, SessionVerificationRegistry.State.KICKED, 34839, "old socket", null);
        c.notifyProviderKick(778202, 34839, "old socket");
        assertTrue(svc.hasCachedLbsSession(displaced), "displacement of our own older socket keeps the fresh session");
        assertTrue(new File("data", "lbs_session_" + displaced + ".json").exists());

        String imKick = "local_acc_997_7203";
        injectSession(svc, imKick, 778203);
        c.notifyProviderKick(778203, 1047, "im kick");
        assertTrue(svc.hasCachedLbsSession(imKick), "only 34839 sets the stored session aside");
        assertEquals(0, c.linkdCalls.get());
    }

    // ------------------------------------------------------------------------------------------ AccountPolicyGuard

    @Test
    @DisplayName("AccountPolicyGuard: automated auth blocked for quarantine KICKED and the latch; blacklist/BANNED unchanged; interactive blockReason unchanged")
    void policyGuardAutomatedAuth() throws Exception {
        File q = tmp.resolve("relogin_quarantine.json").toFile();
        Files.writeString(q.toPath(), "{\"local_acc_997_7301\":{\"quarantinedState\":\"KICKED\"},\"local_acc_997_7302\":{\"quarantinedState\":\"BANNED\"}}");
        System.setProperty("bigo.quarantine.file", q.getPath());
        AccountPolicyGuard.resetCacheForTests();

        assertEquals(AccountPolicyGuard.CODE_QUARANTINED_KICKED, AccountPolicyGuard.automatedAuthBlockCode("local_acc_997_7301"));
        assertNull(AccountPolicyGuard.blockReason("local_acc_997_7301"), "KICKED is not a ban: SMS / forgot-password stay open");
        assertFalse(AccountPolicyGuard.isBlacklistedOrBanned("local_acc_997_7301"));
        assertEquals(AccountPolicyGuard.CODE_BLACKLISTED_OR_BANNED, AccountPolicyGuard.automatedAuthBlockCode("local_acc_997_7302"));
        assertTrue(AccountPolicyGuard.isBlacklistedOrBanned("local_acc_997_7302"));

        CredentialRejectionLatch.shared().latch("local_acc_997_7303", 401, "seed");
        assertEquals(AccountPolicyGuard.CODE_CREDENTIAL_LATCHED, AccountPolicyGuard.automatedAuthBlockCode("local_acc_997_7303"));
        assertTrue(AccountPolicyGuard.automatedAuthBlockReason("local_acc_997_7303").contains("OWNER_ACTION_REQUIRED"));
        assertNull(AccountPolicyGuard.blockReason("local_acc_997_7303"), "a 401 is never reported as a ban");
        assertNull(AccountPolicyGuard.automatedAuthBlockCode("local_acc_997_7304"));

        // the KICKED quarantine stops automated LBS logins in Java too (previously only Node honoured it)
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService svc = service(c, null, new CredentialRejectionLatch(null));
        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, "55517301", "pw-fixture", null, null);
        assertFalse(r.success);
        assertEquals(AccountPolicyGuard.CODE_QUARANTINED_KICKED, r.toMap().get("failureMarker"));
        assertEquals(0, c.lbsLoginCalls.get());
        // the owner's interactive login is still possible
        assertTrue(svc.authenticateMobile(CC, "55517301", "pw-fixture", null, null, true).success);
        assertEquals(1, c.lbsLoginCalls.get());
    }

    // ------------------------------------------------------------------------------------------ HTTP surface

    @Test
    @DisplayName("HTTP: /mobile-login is automated unless {interactive:true}; GET /credential-latch is read-only")
    void httpSurface() throws Exception {
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(401, 200);
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        AccountCoordinator coord = new AccountCoordinator(5, null);
        MobileAuthenticationService svc = service(c, coord, latch);
        AccountHandler h = new AccountHandler(new AuthInterceptor(new AppConfig()), coord, svc);
        String body = "{\"countryCode\":\"" + CC + "\",\"phoneNumber\":\"" + PHONE + "\",\"password\":\"pw-fixture\"";

        Map<String, Object> first = JsonUtil.parseObject(call(h, "POST", "/internal/accounts/mobile-login", body + "}").body());
        assertEquals(401, ((Number) first.get("resCode")).intValue());
        assertTrue(latch.isLatched(ACC));

        Map<String, Object> again = JsonUtil.parseObject(call(h, "POST", "/internal/accounts/mobile-login", body + ",\"interactive\":\"yes\"}").body());
        assertEquals(CredentialRejectionLatch.REFUSAL_MARKER, again.get("failureMarker"), "only true/\"true\" counts as interactive");
        assertEquals(1, c.lbsLoginCalls.get());

        MockExchange view = call(h, "GET", "/internal/accounts/credential-latch?accountId=" + ACC, "");
        assertEquals(200, view.code);
        Map<String, Object> v = JsonUtil.parseObject(view.body());
        @SuppressWarnings("unchecked") Map<String, Object> acct = (Map<String, Object>) v.get("account");
        assertEquals(Boolean.TRUE, acct.get("latched"));
        assertEquals("OWNER_ACTION_REQUIRED", acct.get("status"));
        assertFalse(view.body().contains("pw-fixture") || view.body().contains(PHONE), "no secrets or phone numbers");
        Map<String, Object> all = JsonUtil.parseObject(call(h, "GET", "/internal/accounts/credential-latch", "").body());
        assertEquals(1, ((Number) all.get("latchedCount")).intValue());

        pace();
        Map<String, Object> inter = JsonUtil.parseObject(call(h, "POST", "/internal/accounts/mobile-login", body + ",\"interactive\":true}").body());
        assertEquals(Boolean.TRUE, inter.get("success"));
        assertFalse(latch.isLatched(ACC));
        assertEquals(2, c.lbsLoginCalls.get());
    }

    @Test
    @DisplayName("emergency pause: automated directory refresh skipped; Linkd logins omit GetActList unless it is the operator's manual refresh")
    void emergencyPauseStopsAutomatedDirectoryDiscovery() {
        LotteryService ls = new LotteryService();
        LbsCooldownCircuitBreakerTest.StubLbsClient c = new LbsCooldownCircuitBreakerTest.StubLbsClient(200);
        MobileAuthenticationService svc = new MobileAuthenticationService(vault(), null, null, null, null, c, ls);
        assertTrue(c.isDirectoryRequestAllowed());
        ls.setEmergencyPause(true, "TEST");
        assertFalse(c.isDirectoryRequestAllowed(), "every automated Linkd login skips PCS_RoomLotteryGetActListReq while paused");
        assertTrue(MobileLinkdClient.runAsOperatorDirectoryRequest(c::isDirectoryRequestAllowed), "the operator's manual refresh may send it");
        assertFalse(c.isDirectoryRequestAllowed(), "the operator scope does not leak");

        Map<String, Object> r = svc.refreshLiveDirectoryFromLinkd(false);
        assertEquals("OPERATOR_EMERGENCY_PAUSE", r.get("reason"));
        assertEquals(0, c.linkdCalls.get());
        ls.setEmergencyPause(false, "TEST");
        assertTrue(c.isDirectoryRequestAllowed());
    }

    // ------------------------------------------------------------------------------------------ mock HTTP exchange

    private static MockExchange call(AccountHandler h, String method, String path, String body) throws IOException {
        MockExchange ex = new MockExchange(method, path, body);
        ex.getRequestHeaders().set("X-Internal-Secret", new AppConfig().getInternalSecret());
        h.handle(ex);
        return ex;
    }

    private static class MockExchange extends HttpExchange {
        private final String method;
        private final URI uri;
        private final ByteArrayInputStream requestBody;
        private final ByteArrayOutputStream responseBody = new ByteArrayOutputStream();
        private final Headers requestHeaders = new Headers();
        private final Headers responseHeaders = new Headers();
        int code = -1;

        MockExchange(String method, String uriString, String body) {
            this.method = method;
            this.uri = URI.create(uriString);
            this.requestBody = new ByteArrayInputStream(body.getBytes(StandardCharsets.UTF_8));
            this.requestHeaders.set("Content-Type", "application/json");
        }

        String body() { return responseBody.toString(StandardCharsets.UTF_8); }

        @Override public Headers getRequestHeaders() { return requestHeaders; }
        @Override public Headers getResponseHeaders() { return responseHeaders; }
        @Override public URI getRequestURI() { return uri; }
        @Override public String getRequestMethod() { return method; }
        @Override public HttpContext getHttpContext() { return null; }
        @Override public void close() {}
        @Override public InputStream getRequestBody() { return requestBody; }
        @Override public OutputStream getResponseBody() { return responseBody; }
        @Override public void sendResponseHeaders(int rCode, long responseLength) { this.code = rCode; }
        @Override public InetSocketAddress getRemoteAddress() { return new InetSocketAddress("127.0.0.1", 12345); }
        @Override public int getResponseCode() { return code; }
        @Override public InetSocketAddress getLocalAddress() { return new InetSocketAddress("127.0.0.1", 8082); }
        @Override public String getProtocol() { return "HTTP/1.1"; }
        @Override public Object getAttribute(String name) { return null; }
        @Override public void setAttribute(String name, Object value) {}
        @Override public void setStreams(InputStream i, OutputStream o) {}
        @Override public HttpPrincipal getPrincipal() { return null; }
    }
}
