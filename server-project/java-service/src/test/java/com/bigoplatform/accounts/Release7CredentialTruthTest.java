package com.bigoplatform.accounts;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.lang.reflect.Field;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Release 7 (offline, TEST_ONLY, no sockets): truthful credential states and owner-initiated recovery.
 *
 * <ul>
 *   <li>a provider 401 is never turned into success through a cached session (P2);</li>
 *   <li>the vault is written only after a raw PCS_LoginLbsRes 200 for the supplied password (P1);</li>
 *   <li>the 401 latch is cleared only by an interactive owner login with raw LBS 200 (+ Linkd for SMS);</li>
 *   <li>owner OTP requests respect the 466 breaker, are never retried, and report provider rejections as such;</li>
 *   <li>a password change is CONFIRMED only by a fully parsed PUpdatePasswordRes (52253) with resCode 200 (P3);</li>
 *   <li>the automatic SMS-heal queue is empty (P4).</li>
 * </ul>
 * All phone numbers / passwords / codes below are fixtures (unassigned country code 997).
 */
public class Release7CredentialTruthTest {

    static final String CC = "997";
    static final String PHONE = "55517002";
    static final String ACC = "local_acc_997_7002";

    private Path tmp;
    private boolean dataDirExisted;
    private int transportsBefore;

    /** Stub with a Linkd-capable SMS login, a scripted PGetPINCode answer and a scripted PUpdatePassword answer. */
    static class Release7Stub extends LbsCooldownCircuitBreakerTest.StubLbsClient {
        final AtomicInteger pinRequests = new AtomicInteger();
        final AtomicInteger updatePasswordCalls = new AtomicInteger();
        volatile int smsResCode = 200;
        volatile int pinResCode = 200;
        volatile MobileLinkdClient.UpdatePasswordResult updateResult;

        Release7Stub(Integer... codes) { super(codes); }

        @Override
        public MobileAuthNetworkResult verifySmsPinCodeAndLogin(String cleanCc, String cleanPhone, String pinCode, byte businessType,
                                                                int securityUid, String payPassword, String deviceId,
                                                                AuthenticationDiagnostics.AccountAuthReport report) {
            smsLoginCalls.incrementAndGet();
            MobileAuthNetworkResult r = new MobileAuthNetworkResult();
            r.requestSubmitted = true;
            r.responseReceived = true;
            r.resCode = smsResCode;
            r.failureSource = "REMOTE_GATEWAY";
            r.responseUri = URI_PCS_LOGIN_LBS_RES; // QA-R7: a parsed PCS_LoginLbsRes, as the real client reports it
            if (smsResCode == 200 || smsResCode == 0) {
                r.isSuccess = true;
                r.state = AuthenticationState.LBS_AUTHENTICATED;
                r.verifiedUid = 424243;
                r.userId = CC + PHONE;
                r.sessionCookie = new byte[]{1, 2, 3};
                r.deviceId = "dev_fixture";
                r.linkdServers = new ArrayList<>(List.of(new LinkdServerAddress("127.0.0.1", 1, List.of(1))));
            } else {
                r.state = AuthenticationState.SERVER_REJECTED;
                r.failureReason = "stub resCode " + smsResCode;
            }
            return r;
        }

        @Override
        public SmsPinRequestResult requestSmsPinCode(String cleanCc, String cleanPhone, byte businessType, int securityUid, String deviceId) {
            pinRequests.incrementAndGet();
            SmsPinRequestResult r = new SmsPinRequestResult();
            r.resCode = pinResCode;
            r.providerRequestAccepted = pinResCode == 200 || pinResCode == 0;
            r.success = r.providerRequestAccepted;
            r.state = r.providerRequestAccepted ? AuthenticationState.LBS_AUTHENTICATED : AuthenticationState.SERVER_REJECTED;
            r.dispatchStatus = r.providerRequestAccepted ? "SMS_DISPATCH_CONFIRMED" : "FAILED";
            r.message = "stub PGetPINCodeRes " + pinResCode;
            return r;
        }

        @Override
        public UpdatePasswordResult executeUpdatePassword(List<LinkdServerAddress> linkdServers, int uid, String userId, byte[] sessionCookie,
                                                          byte[] serviceToken, byte[] securityToken, int clientIp, int proxySwitch,
                                                          int proxyTimestamp, String deviceId, String countryCode, String cleanCc,
                                                          String cleanPhone, String currentPassword, String newPassword) {
            updatePasswordCalls.incrementAndGet();
            return updateResult;
        }
    }

    @BeforeEach
    void setUp() throws Exception {
        tmp = Files.createTempDirectory("r7-truth-test-");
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

    private static void pace() {
        try { LbsCooldownCircuitBreakerTest.resetStaticPacer(); } catch (Exception e) { throw new RuntimeException(e); }
    }

    private AccountCredentialsVault vault() {
        return new AccountCredentialsVault(null, tmp.toFile());
    }

    private MobileAuthenticationService service(MobileLinkdClient client, CredentialRejectionLatch latch, LbsLoginCircuitBreaker breaker) {
        MobileAuthenticationService svc = new MobileAuthenticationService(vault(), null, null, null, null, client);
        svc.setLbsLoginCircuitBreaker(breaker != null ? breaker : new LbsLoginCircuitBreaker(null));
        svc.setCredentialRejectionLatch(latch != null ? latch : new CredentialRejectionLatch(null));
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

    // ------------------------------------------------------------------------------------------ P1 / P2

    @Test
    @DisplayName("P2: a provider 401 with a live cached session is never success and never uses the cached session")
    void provider401NeverBecomesSuccess() throws Exception {
        Release7Stub stub = new Release7Stub(401);
        stub.linkdAuthenticates = true; // the cached session WOULD work: it must not be used
        MobileAuthenticationService svc = service(stub, null, null);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");
        injectSession(svc, ACC, 778101);

        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "wrong-fixture", null, null, true);
        assertFalse(r.success, "401 must never be reported as success");
        assertEquals(Integer.valueOf(401), r.rawLbsResCode);
        assertFalse(r.viaCachedSession);
        assertFalse(r.credentialVaultWritten);
        assertEquals(0, stub.linkdCalls.get(), "no cached-session Linkd fallback after a 401");
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"), "known-good credential kept");
        Map<String, Object> m = r.toMap();
        assertEquals(401, ((Number) m.get("rawLbsResCode")).intValue());
        assertEquals(Boolean.FALSE, m.get("viaCachedSession"));
        assertFalse(String.valueOf(m).contains("wrong-fixture"), "the password never appears in the result");
    }

    @Test
    @DisplayName("P1: the supplied password is vaulted only after a raw LBS 200 for this login")
    void vaultNotWrittenBeforeProviderConfirmation() {
        Release7Stub s401 = new Release7Stub(401);
        MobileAuthenticationService svc = service(s401, null, null);
        MobileAuthenticationService.MobileAuthResult rejected = svc.authenticateMobile(CC, PHONE, "candidate-fixture", null, null, true);
        assertFalse(rejected.success);
        assertFalse(rejected.credentialVaultWritten);
        assertFalse(svc.getCredentialsVault().hasCredentials(ACC), "a rejected candidate is never vaulted");

        Release7Stub s200 = new Release7Stub(200);
        MobileAuthenticationService svc2 = service(s200, null, null);
        pace();
        MobileAuthenticationService.MobileAuthResult ok = svc2.authenticateMobile(CC, PHONE, "candidate-fixture", null, null, true);
        assertTrue(ok.success);
        assertEquals(Integer.valueOf(200), ok.rawLbsResCode);
        assertTrue(ok.credentialVaultWritten);
        assertTrue(svc2.getCredentialsVault().getEntry(ACC).verifyPassword("candidate-fixture"));
    }

    @Test
    @DisplayName("P2: a cached-session fallback (466) is labelled viaCachedSession, records raw 466 and vaults nothing")
    void fallbackOn466IsLabelled() throws Exception {
        Release7Stub s466 = new Release7Stub(466);
        s466.linkdAuthenticates = true;
        MobileAuthenticationService svc = service(s466, null, null);
        injectSession(svc, ACC, 778102);
        MobileAuthenticationService.MobileAuthResult r = svc.authenticateMobile(CC, PHONE, "unverified-fixture", null, null, true);
        assertEquals(Integer.valueOf(466), r.rawLbsResCode);
        assertFalse(r.credentialVaultWritten, "a fallback never verifies the password");
        assertFalse(svc.getCredentialsVault().hasCredentials(ACC));
        if (r.success) {
            assertTrue(r.viaCachedSession, "success after 466 can only come from the cached session and must say so");
        }
    }

    // ------------------------------------------------------------------------------------------ latch

    @Test
    @DisplayName("latch: cleared only by an interactive owner SMS login with raw LBS 200 AND a Linkd session")
    void latchClearedOnlyByInteractiveRaw200WithLinkd() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);

        // non-interactive SMS login with 200 + Linkd: stays latched
        latch.latch(ACC, 401, "seed");
        Release7Stub a = new Release7Stub();
        a.linkdAuthenticates = true;
        MobileAuthenticationService sa = service(a, latch, null);
        sa.authenticateMobileWithSms(CC, PHONE, "123456", (byte) 7, 0, null, null);
        assertTrue(latch.isLatched(ACC), "an automated / non-interactive SMS login never clears the latch");

        // interactive, LBS 200 but Linkd fails: stays latched
        Release7Stub b = new Release7Stub();
        b.linkdAuthenticates = false;
        MobileAuthenticationService sb = service(b, latch, null);
        pace();
        MobileAuthenticationService.MobileAuthResult rb = sb.authenticateMobileWithSms(CC, PHONE, "123456", (byte) 7, 0, null, null, true);
        assertFalse(rb.credentialLatchCleared);
        assertFalse(rb.linkdSessionEstablished);
        assertTrue(latch.isLatched(ACC), "LBS 200 without Linkd is not a completed login");

        // interactive, resCode 0 'success' (not a raw 200): stays latched
        Release7Stub c = new Release7Stub();
        c.smsResCode = 0;
        c.linkdAuthenticates = true;
        MobileAuthenticationService sc = service(c, latch, null);
        pace();
        MobileAuthenticationService.MobileAuthResult rc = sc.authenticateMobileWithSms(CC, PHONE, "123456", (byte) 7, 0, null, null, true);
        assertFalse(rc.credentialLatchCleared);
        assertTrue(latch.isLatched(ACC), "only a raw resCode 200 clears the latch");

        // interactive, wrong OTP (provider rejection): stays latched
        Release7Stub d = new Release7Stub();
        d.smsResCode = 453;
        MobileAuthenticationService sd = service(d, latch, null);
        pace();
        MobileAuthenticationService.MobileAuthResult rd = sd.authenticateMobileWithSms(CC, PHONE, "000000", (byte) 7, 0, null, null, true);
        assertFalse(rd.success);
        assertTrue(latch.isLatched(ACC));

        // interactive owner SMS login: raw 200 + Linkd -> cleared, through the latch's interactive-success API
        Release7Stub e = new Release7Stub();
        e.linkdAuthenticates = true;
        MobileAuthenticationService se = service(e, latch, null);
        pace();
        MobileAuthenticationService.MobileAuthResult re = se.authenticateMobileWithSms(CC, PHONE, "123456", (byte) 7, 0, null, null, true);
        assertTrue(re.success);
        assertEquals(Integer.valueOf(200), re.rawLbsResCode);
        assertTrue(re.linkdSessionEstablished);
        assertTrue(re.credentialLatchCleared);
        assertFalse(latch.isLatched(ACC));
        assertFalse(se.getCredentialsVault().hasCredentials(ACC), "an SMS login never writes a password");
    }

    // ------------------------------------------------------------------------------------------ owner recovery

    @Test
    @DisplayName("owner OTP request: suppressed locally while the 466 breaker is open (no network), provider 466 opens it, no retry")
    void ownerOtpRequestRespectsBreaker() {
        Release7Stub stub = new Release7Stub();
        LbsLoginCircuitBreaker breaker = new LbsLoginCircuitBreaker(null);
        MobileAuthenticationService svc = service(stub, null, breaker);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");

        // BIGO answers the PIN request with 466: reported as such, breaker opens
        stub.pinResCode = 466;
        Map<String, Object> first = svc.ownerRecoveryRequestOtp(ACC, 7, 0);
        assertEquals(1, stub.pinRequests.get());
        assertEquals(Boolean.FALSE, first.get("success"));
        assertEquals(466, ((Number) first.get("resCode")).intValue());
        assertEquals(Boolean.TRUE, first.get("providerResponded"));
        assertFalse(String.valueOf(first).contains(PHONE), "the phone number is never returned unmasked");

        // the next owner request is refused locally: no packet
        Map<String, Object> second = svc.ownerRecoveryRequestOtp(ACC, 7, 0);
        assertEquals(1, stub.pinRequests.get(), "no request while the breaker is open (no retry)");
        assertEquals(Boolean.TRUE, second.get("lbsLoginSuppressed"));
        assertEquals(Boolean.TRUE, second.get("noNetworkCall"));
        assertEquals(466, ((Number) second.get("resCode")).intValue());
    }

    @Test
    @DisplayName("owner OTP request: accepted / rejected (526) are reported exactly, delivery is never claimed")
    void ownerOtpRequestOutcomes() {
        Release7Stub stub = new Release7Stub();
        MobileAuthenticationService svc = service(stub, null, null);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");

        stub.pinResCode = 200;
        Map<String, Object> ok = svc.ownerRecoveryRequestOtp(ACC, 7, 0);
        assertEquals(Boolean.TRUE, ok.get("providerRequestAccepted"));
        assertEquals(Boolean.FALSE, ok.get("smsDeliveryConfirmed"));
        assertNotNull(ok.get("maskedPhone"));
        assertTrue(String.valueOf(ok.get("maskedPhone")).contains("****"));

        stub.pinResCode = 526;
        Map<String, Object> handoff = svc.ownerRecoveryRequestOtp(ACC, 7, 0);
        assertEquals(Boolean.FALSE, handoff.get("success"));
        assertEquals(526, ((Number) handoff.get("resCode")).intValue());
        assertEquals(2, stub.pinRequests.get(), "exactly one provider call per owner request");

        Map<String, Object> unknown = svc.ownerRecoveryRequestOtp("local_acc_997_0000", 7, 0);
        assertEquals("NO_PHONE_FOR_ACCOUNT", unknown.get("reason"));
        assertEquals(2, stub.pinRequests.get());
    }

    @Test
    @DisplayName("owner SMS login with a wrong OTP: one provider call, no retry, no vault write, latch kept")
    void ownerSmsLoginWrongOtp() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        Release7Stub stub = new Release7Stub();
        stub.smsResCode = 453;
        MobileAuthenticationService svc = service(stub, latch, null);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");
        Map<String, Object> r = svc.ownerRecoverySmsLogin(ACC, "111111", 7, 0);
        assertEquals(Boolean.FALSE, r.get("success"));
        assertEquals(1, stub.smsLoginCalls.get(), "no retry");
        assertTrue(latch.isLatched(ACC));
        assertFalse(String.valueOf(r).contains("111111"), "the OTP never appears in the result");
        assertFalse(String.valueOf(r).contains(PHONE));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));

        Map<String, Object> bad = svc.ownerRecoverySmsLogin(ACC, "12ab", 7, 0);
        assertEquals("INVALID_INPUT", bad.get("reason"));
        assertEquals(1, stub.smsLoginCalls.get());
    }

    @Test
    @DisplayName("owner password verify: a 401 keeps the known-good vault entry; a raw 200 vaults it and clears the latch")
    void ownerVerifyPassword() {
        CredentialRejectionLatch latch = new CredentialRejectionLatch(null);
        latch.latch(ACC, 401, "seed");
        Release7Stub stub = new Release7Stub(401, 200);
        MobileAuthenticationService svc = service(stub, latch, null);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");

        Map<String, Object> wrong = svc.ownerVerifyPassword(ACC, "typo-fixture");
        assertEquals(Boolean.FALSE, wrong.get("success"));
        assertEquals(401, ((Number) wrong.get("rawLbsResCode")).intValue());
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));
        assertTrue(latch.isLatched(ACC));

        pace();
        Map<String, Object> ok = svc.ownerVerifyPassword(ACC, "owner-new-fixture");
        assertEquals(Boolean.TRUE, ok.get("success"));
        assertEquals(200, ((Number) ok.get("rawLbsResCode")).intValue());
        assertEquals(Boolean.TRUE, ok.get("credentialVaultWritten"));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("owner-new-fixture"));
        assertFalse(latch.isLatched(ACC));
        assertFalse(String.valueOf(ok).contains("owner-new-fixture"));
        assertEquals(2, stub.lbsLoginCalls.get());
    }

    // ------------------------------------------------------------------------------------------ P3 / P4

    private static MobileLinkdClient.UpdatePasswordResult upd(boolean success, int resCode, int responseUri, boolean parsed, boolean dispatched) {
        MobileLinkdClient.UpdatePasswordResult u = new MobileLinkdClient.UpdatePasswordResult();
        u.success = success;
        u.resCode = resCode;
        u.responseUri = responseUri;
        u.parsedComplete = parsed;
        u.requestDispatched = dispatched;
        return u;
    }

    @Test
    @DisplayName("P3: PROVIDER_CHANGE_CONFIRMED only with a parsed PUpdatePasswordRes 52253 / 200; vault untouched otherwise")
    void passwordChangeConfirmationRule() throws Exception {
        Release7Stub stub = new Release7Stub();
        MobileAuthenticationService svc = service(stub, null, null);
        svc.getCredentialsVault().storeCredentials(ACC, CC, PHONE, "known-good-fixture", "STANDALONE_JAVA_21");
        injectSession(svc, ACC, 778103);

        stub.updateResult = upd(true, 200, 52253, false, true); // incomplete parse
        Map<String, Object> partial = svc.executeAuthenticatedPasswordChange(ACC, "known-good-fixture", "next-fixture-1", true);
        assertEquals(Boolean.FALSE, partial.get("providerAccepted"));
        assertEquals("PROVIDER_CHANGE_REJECTED", partial.get("passwordChangeState"));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));

        stub.updateResult = upd(false, -1, 0, false, true); // sent, no answer
        Map<String, Object> noAnswer = svc.executeAuthenticatedPasswordChange(ACC, "known-good-fixture", "next-fixture-2", true);
        assertEquals("PROVIDER_CHANGE_REQUESTED", noAnswer.get("passwordChangeState"));
        assertEquals("NO_RESPONSE", noAnswer.get("providerOutcome"));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));

        stub.updateResult = upd(false, 409, 52253, true, true); // provider rejection
        Map<String, Object> rejected = svc.executeAuthenticatedPasswordChange(ACC, "known-good-fixture", "next-fixture-3", true);
        assertEquals("PROVIDER_CHANGE_REJECTED", rejected.get("passwordChangeState"));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("known-good-fixture"));

        stub.updateResult = upd(true, 200, 52253, true, true);
        Map<String, Object> ok = svc.executeAuthenticatedPasswordChange(ACC, "known-good-fixture", "next-fixture-4", true);
        assertEquals(Boolean.TRUE, ok.get("providerAccepted"));
        assertEquals("PROVIDER_CHANGE_CONFIRMED", ok.get("passwordChangeState"));
        assertEquals(Boolean.FALSE, ok.get("newPasswordVerifiedByLogin"));
        assertEquals(Boolean.TRUE, ok.get("vaultSyncSucceeded"));
        assertTrue(svc.getCredentialsVault().getEntry(ACC).verifyPassword("next-fixture-4"));
        assertFalse(String.valueOf(ok).contains("next-fixture-4"));

        Map<String, Object> noOwner = svc.executeAuthenticatedPasswordChange(ACC, "next-fixture-4", "next-fixture-5", false);
        assertEquals("OWNER_AUTHORIZATION_REQUIRED", noOwner.get("reason"));
        assertEquals(4, stub.updatePasswordCalls.get(), "no dispatch without owner authorization");
    }

    @Test
    @DisplayName("P4: the automatic SMS-heal queue is always empty (no phone numbers exposed)")
    void smsHealQueueEmpty() {
        MobileAuthenticationService svc = service(new Release7Stub(), null, null);
        assertTrue(svc.getSmsHealQueue().isEmpty());
        assertEquals("OWNER_INTERACTIVE_RECOVERY_ONLY", MobileAuthenticationService.SMS_HEAL_QUEUE_DISABLED);
    }
}
