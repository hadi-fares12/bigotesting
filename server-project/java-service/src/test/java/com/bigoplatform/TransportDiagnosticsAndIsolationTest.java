package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.network.MockLinkdTransport;
import com.bigoplatform.network.SocketLinkdTransport;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V33 Automated Test Suite:
 * - Transport error classification (TIMEOUT vs CLOSED vs REJECTED vs INVALID)
 * - Deterministic mock transport verification
 * - Multi-account state and session isolation
 * - Credential protection, signed URL redaction, and rotation flagging
 * - Bounded retry policies and zero fabricated identities
 */
public class TransportDiagnosticsAndIsolationTest {

    @Test
    public void testJavaTransportResponseTimeoutClassification() {
        MobileLinkdClient mockClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.RESPONSE_TIMEOUT_ON_LOGIN)
        );

        MobileLinkdClient.MobileAuthNetworkResult res = mockClient.executeMobileLogin("961", "55501234", "password123", "device_test_1");

        assertNotNull(res);
        assertFalse(res.isSuccess);
        assertEquals(AuthenticationState.RESPONSE_TIMEOUT, res.state);
        assertEquals("REMOTE_GATEWAY", res.failureSource);
        assertTrue(res.requestSubmitted);
        assertNotNull(res.serverSalt);
        assertTrue(res.failureReason.contains("read timeout"));
    }

    @Test
    public void testRemoteConnectionClosure() {
        MobileLinkdClient mockClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.REMOTE_CONNECTION_CLOSED_ON_LOGIN)
        );

        MobileLinkdClient.MobileAuthNetworkResult res = mockClient.executeMobileLogin("961", "55501234", "password123", "device_test_2");

        assertNotNull(res);
        assertFalse(res.isSuccess);
        assertEquals(AuthenticationState.REMOTE_CONNECTION_CLOSED, res.state);
        assertEquals("REMOTE_GATEWAY", res.failureSource);
        assertTrue(res.failureReason.contains("closed TCP connection"));
    }

    @Test
    public void testConnectionFailureAndTimeout() {
        // Test connection timeout
        MobileLinkdClient timeoutClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.CONNECTION_TIMEOUT)
        );
        MobileLinkdClient.MobileAuthNetworkResult timeoutRes = timeoutClient.executeMobileLogin("961", "55501234", "pwd", "device_3");
        assertEquals(AuthenticationState.CONNECTION_TIMEOUT, timeoutRes.state);
        assertEquals("LOCAL_ENGINE", timeoutRes.failureSource);

        // Test connection failed
        MobileLinkdClient failedClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.CONNECTION_FAILED)
        );
        MobileLinkdClient.MobileAuthNetworkResult failedRes = failedClient.executeMobileLogin("961", "55501234", "pwd", "device_4");
        assertEquals(AuthenticationState.CONNECTION_FAILED, failedRes.state);
        assertEquals("LOCAL_ENGINE", failedRes.failureSource);
    }

    @Test
    public void testMalformedAndInvalidResponses() {
        // Test truncated header
        MobileLinkdClient malformedClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.INVALID_RESPONSE_MALFORMED_HEADER)
        );
        MobileLinkdClient.MobileAuthNetworkResult malformedRes = malformedClient.executeMobileLogin("961", "55501234", "pwd", "device_5");
        assertEquals(AuthenticationState.INVALID_RESPONSE, malformedRes.state);

        // Test unexpected URI
        MobileLinkdClient uriClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.INVALID_RESPONSE_UNEXPECTED_URI)
        );
        MobileLinkdClient.MobileAuthNetworkResult uriRes = uriClient.executeMobileLogin("961", "55501234", "pwd", "device_6");
        assertEquals(AuthenticationState.INVALID_RESPONSE, uriRes.state);
        assertTrue(uriRes.failureReason.contains("unexpected URI"));
    }

    @Test
    public void testAuthoritativeServerRejection() {
        MobileLinkdClient rejectClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.SERVER_REJECTED, 403)
        );
        MobileLinkdClient.MobileAuthNetworkResult res = rejectClient.executeMobileLogin("961", "55501234", "wrongpwd", "device_7");

        assertNotNull(res);
        assertFalse(res.isSuccess);
        assertEquals(AuthenticationState.SERVER_REJECTED, res.state);
        assertEquals(403, res.resCode);
        assertEquals("REMOTE_GATEWAY", res.failureSource);
        assertTrue(res.failureReason.contains("403"));
    }

    @Test
    public void testInteractiveVerificationChallenge() {
        MobileLinkdClient challengeClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.VERIFICATION_REQUIRED)
        );
        MobileLinkdClient.MobileAuthNetworkResult res = challengeClient.executeMobileLogin("961", "55501234", "pwd", "device_8");

        assertNotNull(res);
        assertFalse(res.isSuccess);
        assertTrue(res.isChallengeRequired);
        assertEquals(AuthenticationState.VERIFICATION_REQUIRED, res.state);
        assertEquals(1001, res.resCode);
    }

    @Test
    public void testValidLocalFixtureResponse() {
        MobileLinkdClient successClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.SUCCESS)
        );
        MobileLinkdClient.MobileAuthNetworkResult res = successClient.executeMobileLogin("961", "55501234", "correctpwd", "device_ok");

        assertNotNull(res);
        assertTrue(res.isSuccess);
        assertEquals(AuthenticationState.LBS_AUTHENTICATED, res.state);
        assertEquals(99887766, res.verifiedUid);
        assertNotNull(res.sessionCookie);
        assertTrue(res.sessionCookie.length > 0);
    }

    @Test
    public void testSignedUrlRedaction() {
        String sensitiveUrl = "https://example.bigo.tv/api/upload?sign=secret_signature_12345&token=auth_token_abc&uid=123";
        String redacted = AccountCredentialsVault.redactSignedUrl(sensitiveUrl);

        assertNotNull(redacted);
        assertFalse(redacted.contains("secret_signature_12345"));
        assertFalse(redacted.contains("auth_token_abc"));
        assertTrue(redacted.contains("sign=[REDACTED]"));
        assertTrue(redacted.contains("token=[REDACTED]"));
        assertTrue(redacted.contains("uid=123")); // non-sensitive param preserved
    }

    @Test
    public void testCredentialRotationFlagging() {
        AccountCredentialsVault vault = new AccountCredentialsVault();
        vault.storeCredentials("acc_rot_1", "961", "55501234", "initial_password", "model_x");

        assertFalse(vault.isNeedsRotation("acc_rot_1"));

        vault.flagForRotation("acc_rot_1");
        assertTrue(vault.isNeedsRotation("acc_rot_1"));

        Map<String, Object> safeMap = vault.getEntry("acc_rot_1").toSafeMap();
        assertEquals(true, safeMap.get("needsRotation"));

        vault.secureWipe("acc_rot_1");
        assertFalse(vault.hasCredentials("acc_rot_1"));
    }

    @Test
    public void testMultiAccountStrictIsolation() {
        AccountSessionManager sm = new AccountSessionManager();
        AccountCredentialsVault vault = new AccountCredentialsVault();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();

        MobileLinkdClient successClient = new MobileLinkdClient(null, () -> new MockLinkdTransport(MockLinkdTransport.MockMode.SUCCESS));
        MobileLinkdClient failClient = new MobileLinkdClient(null, () -> new MockLinkdTransport(MockLinkdTransport.MockMode.SERVER_REJECTED, 401));

        MobileAuthenticationService authSuccess = new MobileAuthenticationService(vault, sm, diag, null, null, successClient);
        MobileAuthenticationService authFail = new MobileAuthenticationService(vault, sm, diag, null, null, failClient);

        // Authenticate Account 1 (Success)
        MobileAuthenticationService.MobileAuthResult res1 = authSuccess.authenticateMobile("1", "5551112222", "pwd1", null, "");
        assertTrue(res1.success);
        assertEquals(AuthenticationState.LBS_AUTHENTICATED, res1.state);
        assertTrue(sm.getSession("local_acc_1_2222").isValid());

        // Authenticate Account 2 (Rejection)
        MobileAuthenticationService.MobileAuthResult res2 = authFail.authenticateMobile("961", "55501234", "badpwd", null, "");
        assertFalse(res2.success);
        assertEquals(AuthenticationState.AUTHENTICATION_FAILED, res2.state);
        // Local id is derived from the last 4 digits of the (fictional) fixture number above.
        assertFalse(sm.getSession("local_acc_961_1234").isValid());

        // Verify Account 1 is completely unaffected by Account 2 failure
        assertTrue(sm.getSession("local_acc_1_2222").isValid());
    }

    @Test
    public void testSocketLifecycleAndCleanup() {
        SocketLinkdTransport transport = new SocketLinkdTransport();
        assertFalse(transport.isConnected());

        // Calling close on unopened socket must be safe (idempotent)
        try {
            transport.close();
        } catch (Exception e) {
            throw new AssertionError("Close should not throw: " + e.getMessage());
        }
        assertFalse(transport.isConnected());
    }

    @Test
    public void testRetryPolicyBounds() {
        AccountCoordinator.RetryPolicy policy = AccountCoordinator.RetryPolicy.DEFAULT;
        assertEquals(3, policy.maxRetries);
        assertEquals(1000L, policy.initialBackoffMs);

        Map<String, Object> map = policy.toMap();
        assertEquals(3, map.get("maxRetries"));
    }

    @Test
    public void testZeroFabricatedMobileIdentities() {
        AccountContext unverified = new AccountContext(
                "acc_unverified_1",
                "+961 555****234",
                "claimed_user_1",
                null,
                null,
                null,
                false,
                false,
                0L,
                0,
                0,
                "RESPONSE_TIMEOUT",
                false,
                true,
                false,
                false,
                false,
                AuthenticationState.RESPONSE_TIMEOUT
        );

        assertFalse(unverified.isIdentityVerified());
        assertNull(unverified.getServerVerifiedBigoId());
        assertNull(unverified.getServerVerifiedNickname());
        assertEquals(0L, unverified.getSessionExpiresAt());
        assertEquals(AuthenticationState.RESPONSE_TIMEOUT, unverified.getAuthState());
    }

    @Test
    public void testNoEmulatorDependency() {
        String os = System.getProperty("os.name");
        assertNotNull(os);
        assertFalse(os.toLowerCase().contains("android"));
        assertNull(System.getenv("ADB_SERVER_SOCKET"));
    }

    @Test
    public void testVaultPersistenceAcrossRestarts() throws Exception {
        java.io.File tempDir = java.nio.file.Files.createTempDirectory("vault_test_persist").toFile();
        try {
            // Instance 1: Store credentials
            AccountCredentialsVault vault1 = new AccountCredentialsVault(null, tempDir);
            vault1.storeCredentials("local_acc_persist_1", "961", "55501234", "my_secure_password_99", "pixel_8");
            assertEquals(1, vault1.size());

            // Instance 2 (Simulating service restart with same data directory)
            AccountCredentialsVault vault2 = new AccountCredentialsVault(null, tempDir);
            assertEquals(1, vault2.size());
            assertTrue(vault2.hasCredentials("local_acc_persist_1"));

            AccountCredentialsVault.VaultEntry entry = vault2.getEntry("local_acc_persist_1");
            assertNotNull(entry);
            assertTrue(entry.verifyPassword("my_secure_password_99"));
            assertFalse(entry.verifyPassword("wrong_password"));

            byte[] decrypted = vault2.getDecryptedPasswordForAuthorizedDispatch("local_acc_persist_1");
            assertNotNull(decrypted);
            assertEquals("my_secure_password_99", new String(decrypted, java.nio.charset.StandardCharsets.UTF_8));

            // Wipe credentials
            vault2.secureWipe("local_acc_persist_1");
            assertEquals(0, vault2.size());

            // Instance 3 (Post-wipe restart verification)
            AccountCredentialsVault vault3 = new AccountCredentialsVault(null, tempDir);
            assertEquals(0, vault3.size());
            assertFalse(vault3.hasCredentials("local_acc_persist_1"));
        } finally {
            // Cleanup temp dir
            java.io.File[] files = tempDir.listFiles();
            if (files != null) for (java.io.File f : files) f.delete();
            tempDir.delete();
        }
    }

    @Test
    public void testCoordinatorPersistenceAcrossRestarts() throws Exception {
        java.io.File tempFile = java.io.File.createTempFile("accounts_test", ".txt");
        try {
            // Instance 1: Register accounts
            AccountCoordinator coord1 = new AccountCoordinator(5, tempFile);
            AccountContext acc1 = new AccountContext(
                    "local_acc_c1", "+961 555****234", "claimed_c1",
                    "998811", "VerifiedNick1", null,
                    true, true, System.currentTimeMillis() + 86400000L,
                    50, 100, "CONNECTED",
                    false, true, true, true, false,
                    AuthenticationState.AUTHENTICATED_MOBILE
            );
            coord1.registerAccount(acc1);
            assertEquals(1, coord1.getAllAccounts().size());

            // Instance 2 (Simulate restart)
            AccountCoordinator coord2 = new AccountCoordinator(5, tempFile);
            assertEquals(1, coord2.getAllAccounts().size());
            AccountContext restored = coord2.getAccount("local_acc_c1");
            assertNotNull(restored);
            assertEquals("998811", restored.getServerVerifiedBigoId());
            assertEquals("VerifiedNick1", restored.getServerVerifiedNickname());
            assertTrue(restored.isIdentityVerified());
            assertTrue(restored.isAuthorized());
            assertEquals(50, restored.getDiamonds());
            assertEquals(100, restored.getBeans());
            assertEquals(AuthenticationState.AUTHENTICATED_MOBILE, restored.getAuthState());

            // Remove account
            coord2.removeAccount("local_acc_c1");
            assertEquals(0, coord2.getAllAccounts().size());

            // Instance 3 (Post-removal restart)
            AccountCoordinator coord3 = new AccountCoordinator(5, tempFile);
            assertEquals(0, coord3.getAllAccounts().size());
        } finally {
            tempFile.delete();
        }
    }
}
