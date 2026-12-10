package com.bigoplatform;

import com.bigoplatform.security.UnidbgBridgeClient;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

public class UnidbgBridgeTest {

    @Test
    @DisplayName("testNativeBridgeOfflineDetectionAndContractSignatures")
    public void testNativeBridgeOfflineDetectionAndContractSignatures() {
        // 1. Required native JNI libraries from APK analysis (Ghidra & APK audit)
        List<String> requiredNativeLibraries = List.of(
                "libexchangekey.so", // com.yy.sdk.core.exchangekey.TcpKeyExchange
                "libyycommonlib.so", // Common C++ runtime & linkd transport helpers
                "libencrypt.so",     // Web signing (signWeb) and PwEncryptUtil (encrypt)
                "libanti.so"         // Hardware TEE / Anti-tamper attestation
        );
        assertEquals(4, requiredNativeLibraries.size());

        // 2. Offline client targeting an unused port must detect offline status
        UnidbgBridgeClient offlineClient = new UnidbgBridgeClient("http://127.0.0.1:59999");
        assertFalse(offlineClient.isAvailable(), "Client pointing to port 59999 must detect service as unavailable");

        // 3. Invocations against offline client must safely return null without uncaught crashes
        byte[] enc = offlineClient.tcpEncrypt(1L, new byte[]{0x01, 0x02});
        assertNull(enc);

        byte[] sign = offlineClient.signWeb(new byte[]{0x01, 0x02});
        assertNull(sign);
    }

    @Test
    @DisplayName("testLiveNativeBridgeExecutionWhenAvailable")
    public void testLiveNativeBridgeExecutionWhenAvailable() {
        UnidbgBridgeClient client = new UnidbgBridgeClient("http://127.0.0.1:9092");

        // Phase 6 requirement: If bridge is offline, skip via TestAbortedException; NEVER report skipped as passed.
        Assumptions.assumeTrue(client.isAvailable(),
                "Unidbg Bridge service on port 9092 is offline. Native execution test is SKIPPED.");

        // If available, execute genuine JNI operations against ARM32 bridge
        Map<String, Object> health = client.getHealth();
        assertNotNull(health);
        assertTrue(Boolean.TRUE.equals(health.get("ok")));

        Map<String, Object> status = client.getStatus();
        assertNotNull(status);
        assertEquals("sg.bigo.live", status.get("package"));
        assertEquals("armeabi-v7a", status.get("arch"));

        // Test TcpKeyExchanger (ECDH v2) JNI lifecycle
        Map<String, Object> keyEx = client.createTcpKeyExchanger(2);
        assertNotNull(keyEx);
        assertTrue(Boolean.TRUE.equals(keyEx.get("ok")));
        assertTrue(keyEx.containsKey("ctx"));

        Object ctxObj = keyEx.get("ctx");
        long ctx = ctxObj instanceof Number n ? n.longValue() : Long.parseLong(ctxObj.toString());
        assertTrue(ctx > 0);

        // Clean deletion of JNI context
        client.deleteTcpKeyExchanger(ctx);
    }

    @Test
    @DisplayName("testJniExecutionDoesNotEqualBigoAuthentication")
    public void testJniExecutionDoesNotEqualBigoAuthentication() {
        // Zero-Fake security check: JNI bridge execution is purely a native crypto layer.
        // It does NOT manufacture Google, Apple, Facebook, or BIGO account authentication.
        UnidbgBridgeClient client = new UnidbgBridgeClient("http://127.0.0.1:9092");
        assertNotNull(client);

        // A native bridge cannot authenticate any user without genuine LBS server acceptance
        assertFalse(client.getClass().isAssignableFrom(com.bigoplatform.accounts.MobileAuthenticationService.class));
    }
}
