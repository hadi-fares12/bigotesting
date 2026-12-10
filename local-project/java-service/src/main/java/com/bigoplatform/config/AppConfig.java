package com.bigoplatform.config;

import java.io.InputStream;
import java.util.Properties;
import java.util.logging.Logger;

public class AppConfig {
    private static final Logger logger = Logger.getLogger(AppConfig.class.getName());

    private final int port;
    private final String internalSecret;
    private final int maxConcurrent;
    private final int rateLimitPerSecond;
    private final String serviceName;
    private final String serviceVersion;
    private final String unidbgBridgeUrl;

    public AppConfig() {
        Properties props = new Properties();
        try (InputStream is = getClass().getClassLoader().getResourceAsStream("application.properties")) {
            if (is != null) {
                props.load(is);
            }
        } catch (Exception e) {
            logger.warning("Could not load application.properties, using defaults: " + e.getMessage());
        }

        String envPort = System.getenv("JAVA_SERVICE_PORT");
        this.port = envPort != null ? Integer.parseInt(envPort) : Integer.parseInt(props.getProperty("server.port", "8082"));
        
        String envSecret = System.getenv("JAVA_INTERNAL_SECRET");
        this.internalSecret = envSecret != null ? envSecret : props.getProperty("internal.secret", "bigo-internal-java-secret-v20");
        
        this.maxConcurrent = Integer.parseInt(props.getProperty("coordinator.maxConcurrent", "5"));
        this.rateLimitPerSecond = Integer.parseInt(props.getProperty("coordinator.rateLimitPerSecond", "10"));
        this.serviceName = props.getProperty("service.name", "bigo-java-service");
        this.serviceVersion = props.getProperty("service.version", "1.0.0");
        
        String envUnidbg = System.getenv("UNIDBG_BRIDGE_URL");
        this.unidbgBridgeUrl = envUnidbg != null ? envUnidbg : props.getProperty("unidbg.bridge.url", "http://127.0.0.1:9092");
    }

    public int getPort() { return port; }
    public String getInternalSecret() { return internalSecret; }
    public int getMaxConcurrent() { return maxConcurrent; }
    public int getRateLimitPerSecond() { return rateLimitPerSecond; }
    public String getServiceName() { return serviceName; }
    public String getServiceVersion() { return serviceVersion; }
    public String getUnidbgBridgeUrl() { return unidbgBridgeUrl; }
}
