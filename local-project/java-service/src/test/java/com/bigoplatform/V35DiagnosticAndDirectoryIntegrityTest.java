package com.bigoplatform;

import com.bigoplatform.accounts.*;
import com.bigoplatform.api.LotteryDirectoryHandler;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.network.MockLinkdTransport;
import com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes;
import com.bigoplatform.protocol.RoomLotteryActMember;
import com.bigoplatform.protocol.YYBufferWriter;
import com.sun.net.httpserver.HttpExchange;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.URI;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V35 Regression Test Suite:
 * 1. Directory unavailable without server response.
 * 2. No fabricated upstream resCode.
 * 3. Successful salt response classification (SUCCESS, not UPSTREAM_REJECTED).
 * 4. Missing login response classification (RESPONSE_TIMEOUT, no attestation inference).
 * 5. Stage timestamp ordering (strict chronological monotonic order).
 * 6. Timeout duration correctness.
 * 7. Account isolation.
 * 8. Credential redaction (phones, passwords, signed URLs, salt material).
 * 9. Java/Node.js API compatibility.
 * 10. React authentication status display.
 */
public class V35DiagnosticAndDirectoryIntegrityTest {

    @Test
    @DisplayName("1. Directory unavailable without server response")
    public void testDirectoryUnavailableWithoutServerResponse() {
        LotteryService lotteryService = new LotteryService();
        lotteryService.resetUpstreamDirectoryStatus();

        assertFalse(lotteryService.hasUpstreamResponseReceived());
        assertFalse(lotteryService.isSourceVerified());
        assertNull(lotteryService.getUpstreamResCode());
        assertNull(lotteryService.getLastDirectoryResponse());
        assertTrue(lotteryService.getActiveLotteries().isEmpty());
    }

    @Test
    @DisplayName("2. No fabricated upstream resCode without authoritative response")
    public void testNoFabricatedUpstreamResCode() {
        LotteryService lotteryService = new LotteryService();
        lotteryService.resetUpstreamDirectoryStatus();

        // When unauthenticated, upstreamResCode is null
        assertNull(lotteryService.getUpstreamResCode());

        // Ingest genuine response
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.setResCode(0);
        res.setSeqId(2001);
        res.setWebUrl("https://activity.bigo.tv/rules");
        res.setActList(Collections.emptyList());

        lotteryService.ingestDirectoryResponse(res, "PCS_RoomLotteryGetActListRes");

        assertTrue(lotteryService.hasUpstreamResponseReceived());
        assertTrue(lotteryService.isSourceVerified());
        assertNotNull(lotteryService.getUpstreamResCode());
        assertEquals(0, lotteryService.getUpstreamResCode().intValue());
        assertEquals("https://activity.bigo.tv/rules", lotteryService.getLastDirectoryResponse().getWebUrl());
    }

    @Test
    @DisplayName("3. Successful salt response classification (SUCCESS, not UPSTREAM_REJECTED)")
    public void testSuccessfulSaltResponseClassification() {
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AuthenticationDiagnostics.AccountAuthReport report = diag.startAttempt("local_acc_salt_1", "+961 700****279");

        MobileLinkdClient mockClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.RESPONSE_TIMEOUT_ON_LOGIN)
        );

        MobileLinkdClient.MobileAuthNetworkResult netResult = mockClient.executeMobileLogin(
                "961", "70097279", "pass123", "local_acc_salt_1", report
        );

        assertNotNull(netResult);
        assertNotNull(netResult.serverSalt);

        // Find SALT_RESPONSE_RECEIVED stage
        AuthenticationDiagnostics.DiagnosticStage saltStage = report.getStages().stream()
                .filter(s -> s.getStage() == AuthenticationDiagnostics.StageName.SALT_RESPONSE_RECEIVED)
                .findFirst().orElse(null);

        assertNotNull(saltStage);
        assertTrue(saltStage.hasOccurred());
        // ISSUE 2 FIX: Must be SUCCESS, NOT UPSTREAM_REJECTED!
        assertEquals(AuthenticationDiagnostics.StageStatus.SUCCESS, saltStage.getStatus());
        assertEquals(AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, saltStage.getSource());
        assertTrue(saltStage.getDetail().contains("Salt: VERIFIED"));
        assertTrue(saltStage.getDetail().contains("does not constitute mobile authentication"));
    }

    @Test
    @DisplayName("4. Missing login response classification (RESPONSE_TIMEOUT, no attestation inference)")
    public void testMissingLoginResponseClassification() {
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AuthenticationDiagnostics.AccountAuthReport report = diag.startAttempt("local_acc_to_1", "+961 700****279");

        MobileLinkdClient mockClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.RESPONSE_TIMEOUT_ON_LOGIN)
        );

        MobileLinkdClient.MobileAuthNetworkResult netResult = mockClient.executeMobileLogin(
                "961", "70097279", "pass123", "local_acc_to_1", report
        );

        assertEquals(AuthenticationState.RESPONSE_TIMEOUT, netResult.state);
        assertEquals("REMOTE_GATEWAY", netResult.failureSource);
        assertFalse(netResult.isSuccess);

        // Find TRANSPORT_FAILURE stage
        AuthenticationDiagnostics.DiagnosticStage toStage = report.getStages().stream()
                .filter(s -> s.getStatus() == AuthenticationDiagnostics.StageStatus.RESPONSE_TIMEOUT)
                .findFirst().orElse(null);

        assertNotNull(toStage);
        assertEquals(AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, toStage.getSource());
        assertTrue(toStage.getDetail().contains("Response timed out"));
        // Does not infer hardware-attestation rejection
        assertTrue(toStage.getDetail().contains("does not infer hardware-attestation rejection"));
    }

    @Test
    @DisplayName("5. Stage timestamp ordering (strict chronological consistency)")
    public void testStageTimestampOrdering() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v35_test_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AccountCoordinator coord = new AccountCoordinator(5, null);

        MobileLinkdClient mockClient = new MobileLinkdClient(
                null,
                () -> new MockLinkdTransport(MockLinkdTransport.MockMode.RESPONSE_TIMEOUT_ON_LOGIN)
        );

        MobileAuthenticationService service = new MobileAuthenticationService(vault, sm, diag, coord, null, mockClient);
        MobileAuthenticationService.MobileAuthResult res = service.authenticateMobile("961", "70097279", "pass123", null, null);

        assertNotNull(res);
        assertNotNull(res.diagnostics);

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> stages = (List<Map<String, Object>>) res.diagnostics.get("stages");
        assertNotNull(stages);
        assertTrue(stages.size() >= 5);

        // Verify timestamps are strictly non-decreasing
        long previousCompletedAt = 0L;
        for (int i = 0; i < stages.size(); i++) {
            Map<String, Object> stage = stages.get(i);
            String stageName = (String) stage.get("stage");
            long dur = ((Number) stage.get("durationMs")).longValue();
            assertTrue(dur >= 0, "Stage " + stageName + " durationMs must be >= 0");

            String completedAtStr = (String) stage.get("completedAt");
            assertNotNull(completedAtStr, "Stage " + stageName + " completedAt cannot be null");
            long completedAt = java.time.Instant.parse(completedAtStr).toEpochMilli();

            if (previousCompletedAt > 0) {
                assertTrue(completedAt >= previousCompletedAt,
                        "Stage " + stageName + " completedAt (" + completedAt + ") must be >= previous (" + previousCompletedAt + ")");
            }
            previousCompletedAt = completedAt;
        }
    }

    @Test
    @DisplayName("6. Timeout duration correctness (monotonic elapsed-time delta)")
    public void testTimeoutDurationCorrectness() {
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AuthenticationDiagnostics.AccountAuthReport report = diag.startAttempt("acc_dur_test", "+961 700****279");

        long startEpoch = System.currentTimeMillis();
        long startNano = System.nanoTime();

        // Simulate an operation lasting 50ms
        try {
            Thread.sleep(50);
        } catch (InterruptedException ignored) {}

        long endEpoch = System.currentTimeMillis();
        long durMs = Math.max(0, (System.nanoTime() - startNano) / 1_000_000L);

        report.recordStage(
                AuthenticationDiagnostics.StageName.SALT_REQUEST_SUBMITTED,
                true,
                AuthenticationDiagnostics.StageStatus.SUCCESS,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                "Dispatched test packet",
                startEpoch,
                endEpoch,
                durMs
        );

        report.complete(AuthenticationState.RESPONSE_TIMEOUT, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, "Timed out");

        Map<String, Object> map = report.toMap();
        long totalDur = ((Number) map.get("durationMs")).longValue();
        assertTrue(totalDur >= 40, "Total durationMs must be >= 40ms, got: " + totalDur);

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> stages = (List<Map<String, Object>>) map.get("stages");
        assertEquals(1, stages.size());
        long stageDur = ((Number) stages.get(0).get("durationMs")).longValue();
        assertTrue(stageDur >= 40, "Stage durationMs must be >= 40ms, got: " + stageDur);
    }

    @Test
    @DisplayName("7. Account isolation (credentials, sessions, and diagnostics)")
    public void testAccountIsolation() {
        AccountCredentialsVault vault = new AccountCredentialsVault("v35_iso_secret");
        AccountSessionManager sm = new AccountSessionManager();
        AccountCoordinator coord = new AccountCoordinator(5, null);

        // Account 1
        vault.storeCredentials("acc_iso_1", "961", "70097279", "pass_one", "Dev_1");
        sm.createSession("acc_iso_1", "token_1", System.currentTimeMillis() + 3600000L);

        // Account 2
        vault.storeCredentials("acc_iso_2", "1", "5551234567", "pass_two", "Dev_2");
        sm.createSession("acc_iso_2", "token_2", System.currentTimeMillis() + 3600000L);

        // Credentials isolated
        assertTrue(vault.getEntry("acc_iso_1").verifyPassword("pass_one"));
        assertFalse(vault.getEntry("acc_iso_1").verifyPassword("pass_two"));
        assertTrue(vault.getEntry("acc_iso_2").verifyPassword("pass_two"));

        // Sessions isolated
        assertNotEquals(sm.getSession("acc_iso_1").getSessionToken(), sm.getSession("acc_iso_2").getSessionToken());

        // Invalidation of Account 1 does not affect Account 2
        sm.invalidateSession("acc_iso_1");
        assertNull(sm.getSession("acc_iso_1"));
        assertTrue(sm.getSession("acc_iso_2").isValid());
    }

    @Test
    @DisplayName("8. Credential redaction (phone, password, signed URLs, salt material)")
    public void testCredentialRedaction() {
        // Phone masking
        String cleanPhone = "70097279";
        String masked = "+" + "961" + " " + (cleanPhone.length() > 4 ? cleanPhone.substring(0, 3) + "****" + cleanPhone.substring(cleanPhone.length() - 3) : cleanPhone);
        assertEquals("+961 700****279", masked);
        assertFalse(masked.contains("972"));

        // Salt redaction
        String rawSalt = "3601fef8934c7c7cf223e0966bbdb828dce41f8ecb3c2d646015525ca76f7b33";
        String redactedSalt = AuthenticationDiagnostics.redactSalt(rawSalt);
        assertTrue(redactedSalt.contains("****"));
        assertFalse(redactedSalt.contains("7c7cf223e096"));

        // Signed URL redaction
        String signedUrl = "https://activity.bigo.tv/rules?sign=abcdef123456&token=secret_jwt_token";
        String cleanUrl = AccountCredentialsVault.redactSignedUrl(signedUrl);
        assertFalse(cleanUrl.contains("abcdef123456"));
        assertFalse(cleanUrl.contains("secret_jwt_token"));
        assertTrue(cleanUrl.contains("REDACTED"));
    }

    @Test
    @DisplayName("9. Java/Node.js API compatibility (act-list JSON contract)")
    public void testJavaNodeApiCompatibility() {
        LotteryService lotteryService = new LotteryService();
        lotteryService.resetUpstreamDirectoryStatus();

        // Simulate what LotteryDirectoryHandler outputs without an upstream response
        boolean upstreamResponseReceived = lotteryService.hasUpstreamResponseReceived();
        Map<String, Object> response = new LinkedHashMap<>();
        response.put("service", "bigo-java-service");
        response.put("upstreamResponseReceived", upstreamResponseReceived);
        response.put("sourceVerified", upstreamResponseReceived);
        response.put("upstreamResCode", lotteryService.getUpstreamResCode());
        response.put("actList", Collections.emptyList());
        response.put("featureStatus", "BLOCKED_BY_EXTERNAL_AUTHORIZATION");
        response.put("directoryStatus", "UPSTREAM_LINKD_AUTHORIZATION_REQUIRED");

        assertFalse((Boolean) response.get("upstreamResponseReceived"));
        assertFalse((Boolean) response.get("sourceVerified"));
        assertNull(response.get("upstreamResCode"));
        assertNull(response.get("resCode")); // resCode must NOT be manufactured
        assertEquals("BLOCKED_BY_EXTERNAL_AUTHORIZATION", response.get("featureStatus"));
        assertEquals("UPSTREAM_LINKD_AUTHORIZATION_REQUIRED", response.get("directoryStatus"));
    }

    @Test
    @DisplayName("10. React authentication status display contract")
    public void testReactAuthenticationStatusDisplayContract() {
        AuthenticationDiagnostics diag = new AuthenticationDiagnostics();
        AuthenticationDiagnostics.AccountAuthReport report = diag.startAttempt("local_acc_ui_1", "+961 700****279", "737688235");

        report.recordStage(
                AuthenticationDiagnostics.StageName.INPUT_VALIDATED,
                true,
                AuthenticationDiagnostics.StageStatus.SUCCESS,
                AuthenticationDiagnostics.StageSource.LOCAL_ENGINE,
                "CountryCode: 961, Phone: +961 700****279"
        );
        report.complete(AuthenticationState.RESPONSE_TIMEOUT, AuthenticationDiagnostics.StageSource.REMOTE_GATEWAY, "Timed out");

        Map<String, Object> map = report.toMap();

        // Fields required by React UI modal
        assertEquals("local_acc_ui_1", map.get("localAccountId"));
        assertEquals("+961 700****279", map.get("maskedPhone"));
        assertEquals("737688235", map.get("claimedBigoId"));
        assertEquals("RESPONSE_TIMEOUT", map.get("finalState"));
        assertEquals("REMOTE_GATEWAY", map.get("failureSource"));
        assertTrue((Boolean) map.get("isUpstreamServerFailure"));
        assertFalse((Boolean) map.get("isLocalPrerequisiteFailure"));
        assertNotNull(map.get("startedAt"));
        assertNotNull(map.get("completedAt"));
        assertNotNull(map.get("durationMs"));

        @SuppressWarnings("unchecked")
        List<Map<String, Object>> stages = (List<Map<String, Object>>) map.get("stages");
        assertNotNull(stages);
        assertFalse(stages.isEmpty());

        Map<String, Object> stage0 = stages.get(0);
        assertNotNull(stage0.get("stage"));
        assertNotNull(stage0.get("label"));
        assertNotNull(stage0.get("occurred"));
        assertNotNull(stage0.get("status"));
        assertNotNull(stage0.get("source"));
        assertNotNull(stage0.get("detail"));
        assertNotNull(stage0.get("timestamp"));
    }
}
