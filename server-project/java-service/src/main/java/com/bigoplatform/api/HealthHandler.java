package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.config.AppConfig;
import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpExchange;

import java.lang.management.ManagementFactory;
import java.util.LinkedHashMap;
import java.util.Map;

public class HealthHandler extends BaseHttpHandler {
    private final AppConfig config;
    private final AccountCoordinator coordinator;
    private final long startTime = System.currentTimeMillis();

    public HealthHandler(AuthInterceptor authInterceptor, AppConfig config, AccountCoordinator coordinator) {
        super(authInterceptor);
        this.config = config;
        this.coordinator = coordinator;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        Map<String, Object> health = new LinkedHashMap<>();
        health.put("status", "UP");
        // Release 8B (defect 4): unauthenticated liveness checks get the status only. The full report (versions, memory,
        // threads, proxy summary, coordinator stats) needs the internal secret header, which the Node client sends.
        if (authInterceptor != null && !authInterceptor.hasValidSecretHeader(exchange)) {
            sendJson(exchange, 200, health);
            return;
        }
        health.put("service", config.getServiceName());
        health.put("version", config.getServiceVersion());
        health.put("uptimeMs", System.currentTimeMillis() - startTime);
        health.put("jvmVersion", System.getProperty("java.version"));
        health.put("jvmVendor", System.getProperty("java.vendor"));
        health.put("availableProcessors", Runtime.getRuntime().availableProcessors());
        health.put("freeMemoryMb", Runtime.getRuntime().freeMemory() / (1024 * 1024));
        health.put("totalMemoryMb", Runtime.getRuntime().totalMemory() / (1024 * 1024));
        health.put("threadCount", ManagementFactory.getThreadMXBean().getThreadCount());
        health.put("proxy", com.bigoplatform.network.ProxyConfig.getProxySummary());
        health.put("coordinator", coordinator.getCoordinatorStats());
        sendJson(exchange, 200, health);
    }
}
