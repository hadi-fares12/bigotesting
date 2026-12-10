package com.bigoplatform.network;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/**
 * Release 4 (QA F4): loading ProxyConfig in a test JVM must not start the LebaneseProxyHealthMonitor thread,
 * which calls a third-party IP-echo host. Uses only APIs that existed before the fix.
 */
class ProxyMonitorTestModeTest {

    @Test
    void loadingProxyConfigInTestModeStartsNoHealthMonitorThread() throws Exception {
        assertTrue(Boolean.getBoolean("bigo.test.mode"), "the Gradle test task must set bigo.test.mode=true");
        ProxyConfig.isProxyEnabled(); // forces class initialization
        Thread.sleep(200);
        boolean running = Thread.getAllStackTraces().keySet().stream()
                .anyMatch(t -> "LebaneseProxyHealthMonitor".equals(t.getName()) && t.isAlive());
        assertFalse(running, "proxy health monitor thread must not run in tests");
    }
}
