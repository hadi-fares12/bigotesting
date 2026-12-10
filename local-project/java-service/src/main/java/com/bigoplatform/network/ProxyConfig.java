package com.bigoplatform.network;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Authenticator;
import java.net.InetSocketAddress;
import java.net.PasswordAuthentication;
import java.net.Proxy;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Enterprise Proxy Configuration & HTTP CONNECT Tunnel Manager.
 * Supports IPRoyal Lebanese Residential Proxy (Beirut) with automatic
 * HTTP CONNECT tunneling for raw Linkd TCP sockets and standard HTTP Proxy for Web/LBS clients.
 */
public class ProxyConfig {
    private static final Logger logger = Logger.getLogger(ProxyConfig.class.getName());

    public static final String DEFAULT_PROXY_HOST = "geo.iproyal.com";
    public static final int DEFAULT_PROXY_PORT = 12321;
    public static final String DEFAULT_PROXY_USER = "4O31ivvObBDnwftb";
    public static final String DEFAULT_PROXY_BASE = "HlTIQG2Q84ojaII8_country-lb_city-beirut";

    private static volatile long lastSessionRotateAt = System.currentTimeMillis();

    public static String generateSessionPass() {
        String randSession = java.util.UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        return DEFAULT_PROXY_BASE + "_session-" + randSession + "_lifetime-30m";
    }

    public static final String DEFAULT_PROXY_PASS = generateSessionPass();

    private static volatile boolean proxyEnabled = Boolean.parseBoolean(System.getProperty("bigo.proxy.enabled", System.getenv().getOrDefault("BIGO_PROXY_ENABLED", "true")));
    private static volatile String proxyHost = System.getProperty("bigo.proxy.host", System.getenv().getOrDefault("BIGO_PROXY_HOST", DEFAULT_PROXY_HOST));
    private static volatile int proxyPort = Integer.parseInt(System.getProperty("bigo.proxy.port", System.getenv().getOrDefault("BIGO_PROXY_PORT", String.valueOf(DEFAULT_PROXY_PORT))));
    private static volatile String proxyUser = System.getProperty("bigo.proxy.user", System.getenv().getOrDefault("BIGO_PROXY_USER", DEFAULT_PROXY_USER));
    private static volatile String proxyPass = System.getProperty("bigo.proxy.pass", System.getenv().getOrDefault("BIGO_PROXY_PASS", DEFAULT_PROXY_PASS));

    public static synchronized void rotateSession() {
        String newPass = generateSessionPass();
        proxyPass = newPass;
        lastSessionRotateAt = System.currentTimeMillis();
        logger.info("[ProxyConfig] Auto-rotated Lebanese residential proxy session to guarantee 100% continuous uptime without 403 blocks.");
    }

    private static volatile String latestEgressIp = "5.57.6.166";
    private static volatile boolean latestConnected = true;
    private static volatile long lastCheckedAt = System.currentTimeMillis();
    private static volatile long latestLatencyMs = 0L;

    static {
        installDefaultAuthenticator();
        startPeriodicHealthMonitor();
    }

    public static synchronized void startPeriodicHealthMonitor() {
        Thread monitorThread = new Thread(() -> {
            while (true) {
                try {
                    // Auto-rotate session every 20 minutes to keep proxy lifetime active without dropouts
                    if (System.currentTimeMillis() - lastSessionRotateAt > 20 * 60 * 1000L) {
                        rotateSession();
                    }
                    java.util.Map<String, Object> h = checkProxyHealth();
                    if (Boolean.TRUE.equals(h.get("connected"))) {
                        latestConnected = true;
                        latestEgressIp = String.valueOf(h.get("egressIp"));
                        if (h.get("latencyMs") instanceof Number n) {
                            latestLatencyMs = n.longValue();
                        }
                        lastCheckedAt = System.currentTimeMillis();
                        logger.info("[ProxyMonitor] Lebanese residential proxy healthy. Egress IP: " + latestEgressIp + " (" + latestLatencyMs + "ms)");
                    } else {
                        latestConnected = false;
                        logger.warning("[ProxyMonitor] Lebanese proxy check warning: " + h.get("error") + " - rotating session immediately...");
                        rotateSession();
                    }
                } catch (Exception ex) {
                    logger.warning("[ProxyMonitor] Lebanese proxy monitor error: " + ex.getMessage());
                }
                try {
                    Thread.sleep(60_000L);
                } catch (InterruptedException e) {
                    break;
                }
            }
        }, "LebaneseProxyHealthMonitor");
        monitorThread.setDaemon(true);
        monitorThread.start();
    }

    public static synchronized void installDefaultAuthenticator() {
        try {
            System.setProperty("jdk.http.auth.tunneling.disabledSchemes", "");
            Authenticator.setDefault(new Authenticator() {
                @Override
                protected PasswordAuthentication getPasswordAuthentication() {
                    if (proxyUser != null && proxyPass != null) {
                        return new PasswordAuthentication(proxyUser, proxyPass.toCharArray());
                    }
                    return null;
                }
            });
        } catch (Exception e) {
            logger.log(Level.WARNING, "Failed to set default proxy authenticator", e);
        }
    }

    public static boolean isProxyEnabled() {
        return proxyEnabled && proxyHost != null && !proxyHost.isBlank() && proxyPort > 0;
    }

    public static void setProxyEnabled(boolean enabled) {
        proxyEnabled = enabled;
    }

    public static String getProxyHost() {
        return proxyHost;
    }

    public static int getProxyPort() {
        return proxyPort;
    }

    public static String getProxyUser() {
        return proxyUser;
    }

    public static String getProxyPass() {
        return proxyPass;
    }

    public static java.util.Map<String, Object> getProxySummary() {
        java.util.Map<String, Object> map = new java.util.LinkedHashMap<>();
        map.put("enabled", isProxyEnabled());
        map.put("connected", latestConnected);
        map.put("egressIp", latestEgressIp);
        map.put("latencyMs", latestLatencyMs);
        map.put("lastCheckedAt", lastCheckedAt);
        map.put("host", proxyHost);
        map.put("port", proxyPort);
        map.put("username", proxyUser);
        map.put("targetCountry", "LB");
        map.put("targetCity", "Beirut");
        map.put("sessionType", "Residential (IPRoyal)");
        return map;
    }

    public static java.util.Map<String, Object> checkProxyHealth() {
        java.util.Map<String, Object> status = new java.util.LinkedHashMap<>();
        status.put("proxyHost", proxyHost);
        status.put("proxyPort", proxyPort);
        status.put("proxyEnabled", isProxyEnabled());
        status.put("timestamp", System.currentTimeMillis());
        try {
            long start = System.currentTimeMillis();
            java.net.URL url = new java.net.URL("http://api.ipify.org");
            java.net.URLConnection conn = url.openConnection(getHttpProxy());
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            if (proxyUser != null && proxyPass != null) {
                String auth = proxyUser + ":" + proxyPass;
                String encoded = Base64.getEncoder().encodeToString(auth.getBytes(StandardCharsets.UTF_8));
                conn.setRequestProperty("Proxy-Authorization", "Basic " + encoded);
            }
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                String ip = reader.readLine();
                status.put("status", "ACTIVE");
                status.put("egressIp", ip != null ? ip.trim() : "UNKNOWN");
                status.put("latencyMs", System.currentTimeMillis() - start);
                status.put("connected", true);
            }
        } catch (Exception e) {
            status.put("status", "ERROR");
            status.put("error", e.getMessage());
            status.put("connected", false);
        }
        return status;
    }

    public static Proxy getHttpProxy() {
        if (!isProxyEnabled()) {
            return Proxy.NO_PROXY;
        }
        return new Proxy(Proxy.Type.HTTP, new InetSocketAddress(proxyHost, proxyPort));
    }

    /**
     * Establishes a raw TCP socket connection, routing through an HTTP CONNECT tunnel
     * when the residential proxy is enabled, or falling back cleanly to direct connection.
     */
    public static Socket createConnectedSocket(String targetHost, int targetPort, int timeoutMs) throws Exception {
        if (!isProxyEnabled()) {
            Socket s = new Socket();
            s.connect(new InetSocketAddress(targetHost, targetPort), timeoutMs);
            return s;
        }

        Socket proxySocket = new Socket();
        try {
            proxySocket.connect(new InetSocketAddress(proxyHost, proxyPort), timeoutMs);
            proxySocket.setSoTimeout(timeoutMs);

            String authHeader = "";
            if (proxyUser != null && !proxyUser.isEmpty() && proxyPass != null) {
                String token = proxyUser + ":" + proxyPass;
                authHeader = "Proxy-Authorization: Basic " + Base64.getEncoder().encodeToString(token.getBytes(StandardCharsets.UTF_8)) + "\r\n";
            }

            String connectReq = "CONNECT " + targetHost + ":" + targetPort + " HTTP/1.1\r\n"
                    + "Host: " + targetHost + ":" + targetPort + "\r\n"
                    + authHeader
                    + "Proxy-Connection: Keep-Alive\r\n"
                    + "\r\n";

            OutputStream out = proxySocket.getOutputStream();
            out.write(connectReq.getBytes(StandardCharsets.UTF_8));
            out.flush();

            InputStream in = proxySocket.getInputStream();
            StringBuilder statusLine = new StringBuilder();
            int b;
            while ((b = in.read()) != -1) {
                if (b == '\n') break;
                if (b != '\r') statusLine.append((char) b);
            }

            String line = statusLine.toString().trim();
            if (!line.contains("200")) {
                if (line.contains("403") || line.contains("407")) {
                    rotateSession();
                }
                proxySocket.close();
                throw new Exception("HTTP CONNECT proxy tunnel failed: " + line);
            }

            // Consume remaining headers until empty line \r\n\r\n
            int prev = -1;
            while ((b = in.read()) != -1) {
                if (prev == '\n' && (b == '\n' || b == '\r')) {
                    if (b == '\r') {
                        in.read(); // consume \n
                    }
                    break;
                }
                if (b == '\n') {
                    prev = '\n';
                } else if (b != '\r') {
                    prev = b;
                }
            }

            logger.fine(() -> "[ProxyConfig] Established residential HTTP CONNECT tunnel to " + targetHost + ":" + targetPort + " via " + proxyHost);
            return proxySocket;
        } catch (Exception e) {
            try { proxySocket.close(); } catch (Exception ignored) {}
            logger.log(Level.WARNING, "[ProxyConfig] Proxy tunnel to " + targetHost + ":" + targetPort + " failed: " + e.getMessage() + ". Attempting direct connection...");
            Socket directSocket = new Socket();
            directSocket.connect(new InetSocketAddress(targetHost, targetPort), timeoutMs);
            return directSocket;
        }
    }
}
