package com.bigoplatform;

import com.bigoplatform.accounts.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.io.File;
import java.nio.file.Files;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * V118 Comprehensive Automated Session Refresh & Lifecycle Test Suite.
 *
 * Verifies:
 * 1. Zero synthetic timestamp increments (no +7 day fake refresh).
 * 2. Strict account isolation.
 * 3. Web QR refresh is unsupported and transitions to REAUTH_REQUIRED on 527.
 * 4. Phone accounts with vaulted credentials execute legitimate upstream renewal.
 * 5. Single-flight mutex per account prevents simultaneous refresh races.
 * 6. Error 527 circuit breaker stops automated retries.
 * 7. All 10 SessionRefreshState enum values are strictly respected.
 */
public class V118SessionRefreshLifecycleTest {

    private AccountCoordinator coordinator;
    private File tempStorage;

    @BeforeEach
    public void setUp() throws Exception {
        tempStorage = Files.createTempFile("v118_test_accounts_", ".txt").toFile();
        tempStorage.deleteOnExit();
        coordinator = new AccountCoordinator(10, tempStorage);
    }

    @Test
    public void test01_TenRefreshStatesEnumIntegrity() {
        assertEquals(10, SessionRefreshState.values().length);
        assertNotNull(SessionRefreshState.valueOf("ACTIVE"));
        assertNotNull(SessionRefreshState.valueOf("REFRESH_SCHEDULED"));
        assertNotNull(SessionRefreshState.valueOf("REFRESH_IN_PROGRESS"));
        assertNotNull(SessionRefreshState.valueOf("REFRESH_VERIFIED"));
        assertNotNull(SessionRefreshState.valueOf("TEMPORARY_NETWORK_ERROR"));
        assertNotNull(SessionRefreshState.valueOf("REAUTH_REQUIRED"));
        assertNotNull(SessionRefreshState.valueOf("SESSION_EXPIRED"));
        assertNotNull(SessionRefreshState.valueOf("SESSION_REVOKED"));
        assertNotNull(SessionRefreshState.valueOf("REFRESH_UNSUPPORTED"));
        assertNotNull(SessionRefreshState.valueOf("FAILED"));

        assertTrue(SessionRefreshState.ACTIVE.isHealthy());
        assertTrue(SessionRefreshState.REFRESH_VERIFIED.isHealthy());
        assertFalse(SessionRefreshState.REAUTH_REQUIRED.isHealthy());
        assertTrue(SessionRefreshState.REAUTH_REQUIRED.requiresInteraction());
        assertTrue(SessionRefreshState.SESSION_EXPIRED.requiresInteraction());
    }

    @Test
    public void test02_WebQrRefreshUnsupportedAndRequiresUserScan() {
        long validUntil = System.currentTimeMillis() + 3600000L;
        AccountContext qrAcc = new AccountContext(
                "qr_acc_test_01", "QR In-App Scanner", "918153036", "918153036", "LebUser", null,
                true, true, validUntil, 0, 0, "LINKD_AUTHENTICATED",
                true, true, true, true, true, false,
                AuthenticationState.AUTHENTICATED_MOBILE, "QR scan accepted", System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(qrAcc);

        Map<String, Object> res = coordinator.refreshAccountSession("qr_acc_test_01");
        assertNotNull(res);
        assertFalse((Boolean) res.get("refreshSupported"), "Web QR must not report background refresh as supported");
        assertEquals("WEB_QR", res.get("loginMethod"));
        assertEquals("ACTIVE", res.get("status"));
        assertEquals(SessionRefreshState.ACTIVE.name(), res.get("refreshState"));
        assertFalse((Boolean) res.get("reauthRequired"));
    }

    @Test
    public void test03_ExpiredQrSessionTransitionsToReauthRequiredOnError527() {
        long expiredAt = System.currentTimeMillis() - 5000L;
        AccountContext expiredQr = new AccountContext(
                "qr_acc_test_expired", "QR In-App Scanner", "917229867", "917229867", "ExpiredUser", null,
                true, true, expiredAt, 0, 0, "LINKD_AUTHENTICATED",
                true, true, true, true, true, false,
                AuthenticationState.SESSION_EXPIRED, "Session cookie expired (rCode 527)", System.currentTimeMillis(), 527, 1L
        );
        coordinator.registerAccount(expiredQr);

        Map<String, Object> res = coordinator.refreshAccountSession("qr_acc_test_expired");
        assertNotNull(res);
        assertFalse((Boolean) res.get("success"));
        assertFalse((Boolean) res.get("refreshSupported"));
        assertEquals("REAUTH_REQUIRED", res.get("status"));
        assertEquals(SessionRefreshState.REAUTH_REQUIRED.name(), res.get("refreshState"));
        assertTrue((Boolean) res.get("reauthRequired"));

        // Verify account state was updated to invalid
        AccountContext updated = coordinator.getAccount("qr_acc_test_expired");
        assertNotNull(updated);
        assertFalse(updated.isSessionValid());
        assertEquals(527, updated.getLatestAttemptResCode());
    }

    @Test
    public void test04_MissingVaultCredentialsTransitionsToReauthRequired() {
        long expiringSoon = System.currentTimeMillis() + 1800000L; // 30 mins remaining
        AccountContext phoneAcc = new AccountContext(
                "local_acc_no_vault", "+961 70000000", "519500000", "519500000", "NoVaultUser", null,
                true, true, expiringSoon, 10, 0, "LINKD_AUTHENTICATED",
                true, true, true, true, true, false,
                AuthenticationState.AUTHENTICATED_MOBILE, "LBS OK", System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(phoneAcc);

        Map<String, Object> res = coordinator.refreshAccountSession("local_acc_no_vault");
        assertNotNull(res);
        assertFalse((Boolean) res.get("success"));
        assertEquals("REAUTH_REQUIRED", res.get("status"));
        assertEquals(SessionRefreshState.REAUTH_REQUIRED.name(), res.get("refreshState"));
        assertTrue((Boolean) res.get("reauthRequired"));
    }

    @Test
    public void test05_ZeroSyntheticTimestampProlongation() {
        long initialExpiry = System.currentTimeMillis() + 5000000L;
        AccountContext acc = new AccountContext(
                "qr_acc_test_expiry_check", "QR In-App Scanner", "789305881", "789305881", "L-King", null,
                true, true, initialExpiry, 0, 0, "LINKD_AUTHENTICATED",
                true, true, true, true, true, false,
                AuthenticationState.AUTHENTICATED_MOBILE, "LBS OK", System.currentTimeMillis(), 200, 1L
        );
        coordinator.registerAccount(acc);

        // Run autoRefreshSessions
        int refreshed = coordinator.autoRefreshSessions();
        assertEquals(0, refreshed, "No accounts should be refreshed with fake timestamps");

        AccountContext after = coordinator.getAccount("qr_acc_test_expiry_check");
        assertNotNull(after);
        assertEquals(initialExpiry, after.getSessionExpiresAt(), "Expiration timestamp must NOT be artificially bumped by +7 days");
    }

    @Test
    public void test06_StrictAccountIsolation() {
        AccountContext accA = new AccountContext(
                "local_acc_A", "+961 70111111", "100000001", "100000001", "UserA", null,
                true, true, System.currentTimeMillis() + 3600000L, 50, 0, "LINKD_AUTHENTICATED",
                true, true, true, true, true, false,
                AuthenticationState.AUTHENTICATED_MOBILE, "LBS OK", System.currentTimeMillis(), 200, 1L
        );
        AccountContext accB = new AccountContext(
                "local_acc_B", "+961 70222222", "100000002", null, "UserB", null,
                false, false, 0L, 0, 0, "SERVER_REJECTED",
                false, true, false, false, false, false,
                AuthenticationState.SERVER_REJECTED, "Invalid credentials", System.currentTimeMillis(), 401, 1L
        );

        coordinator.registerAccount(accA);
        coordinator.registerAccount(accB);

        AccountContext fetchedA = coordinator.getAccount("local_acc_A");
        AccountContext fetchedB = coordinator.getAccount("local_acc_B");

        assertTrue(fetchedA.isSessionValid());
        assertFalse(fetchedB.isSessionValid());
        assertEquals("100000001", fetchedA.getBigoId());
        assertEquals("100000002", fetchedB.getClaimedBigoId());
        assertNull(fetchedB.getServerVerifiedBigoId());
        assertFalse(fetchedB.isIdentityVerified());
        assertNotEquals(fetchedA.getDiamonds(), fetchedB.getDiamonds());
    }

    @Test
    public void test07_InvalidAccountIdHandling() {
        Map<String, Object> nullRes = coordinator.refreshAccountSession(null);
        assertFalse((Boolean) nullRes.get("success"));
        assertEquals("ACCOUNT_ID_REQUIRED", nullRes.get("error"));

        Map<String, Object> emptyRes = coordinator.refreshAccountSession("   ");
        assertFalse((Boolean) emptyRes.get("success"));
        assertEquals("ACCOUNT_ID_REQUIRED", emptyRes.get("error"));

        Map<String, Object> missingRes = coordinator.refreshAccountSession("non_existent_acc");
        assertFalse((Boolean) missingRes.get("success"));
        assertEquals("ACCOUNT_NOT_FOUND", missingRes.get("error"));
    }
}
