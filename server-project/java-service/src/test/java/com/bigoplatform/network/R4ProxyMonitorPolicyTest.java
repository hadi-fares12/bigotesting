package com.bigoplatform.network;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/** Release 4 (QA F4): start policy of the proxy health monitor. */
class R4ProxyMonitorPolicyTest {

    @Test
    void productionWithConfiguredProxyStillStartsTheMonitor() {
        assertTrue(ProxyConfig.shouldStartHealthMonitor(false, true));
    }

    @Test
    void testModeOrDisabledProxyNeverStartsTheMonitor() {
        assertFalse(ProxyConfig.shouldStartHealthMonitor(true, true));
        assertFalse(ProxyConfig.shouldStartHealthMonitor(true, false));
        assertFalse(ProxyConfig.shouldStartHealthMonitor(false, false));
    }

    @Test
    void gradleTestTaskSetsTestMode() {
        assertTrue(ProxyConfig.isTestMode());
    }
}
