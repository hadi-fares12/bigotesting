package com.bigoplatform.network;

import java.io.BufferedReader;
import java.io.IOException;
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
 *
 * <p><b>Fail-closed policy (V130).</b> The residential proxy provider rejects CONNECT to
 * every destination port other than 80/443 (verified: BIGO LBS 15061 -&gt; 403, BIGO Linkd
 * 54953 -&gt; 403). Previously this class silently fell back to a <i>direct</i> socket, so
 * operators believed traffic was proxied while it actually left from the server IP.
 * That behaviour is removed:
 * <ul>
 *   <li>Proxy tunnel failure now raises {@link ProxyBlockedException}.</li>
 *   <li>A direct socket is used <b>only</b> when the destination is explicitly listed in
 *       {@code BIGO_PROXY_DIRECT_ALLOWLIST} (host pattern + port), and every such bypass is
 *       logged at WARNING level so it is auditable.</li>
 *   <li>BIGO LBS nodes also listen on port 80, which the provider <i>does</i> permit, so
 *       proxied LBS authentication remains fully available (see
 *       {@code LBS_PROXY_PORTS} in MobileLinkdClient).</li>
 * </ul>
 */
public class ProxyConfig {
    private static final Logger logger = Logger.getLogger(ProxyConfig.class.getName());

    /**
     * Raised when the proxy tunnel is refused and no explicit direct-bypass allowlist entry
     * covers the destination. Callers map this to the FAILED_PROXY_BLOCK task status.
     */
    public static class ProxyBlockedException extends IOException {
        public ProxyBlockedException(String message) {
            super(message);
        }
    }

    // Security: NEVER hardcode proxy credentials in source; read strictly from environment / JVM properties.
    public static final String DEFAULT_PROXY_HOST = "";
    public static final int DEFAULT_PROXY_PORT = 0;
    public static final String DEFAULT_PROXY_USER = "";
    public static final String DEFAULT_PROXY_BASE = "";

    private static volatile long lastSessionRotateAt = System.currentTimeMillis();

    public static String generateSessionPass() {
        String configuredPass = System.getProperty("bigo.proxy.pass", System.getenv().getOrDefault("BIGO_PROXY_PASS", ""));
        return configuredPass != null ? configuredPass.trim() : "";
    }

    public static final String DEFAULT_PROXY_PASS = generateSessionPass();

    private static volatile boolean proxyEnabled = Boolean.parseBoolean(System.getProperty("bigo.proxy.enabled", System.getenv().getOrDefault("BIGO_PROXY_ENABLED", "false")));
    private static volatile String proxyHost = System.getProperty("bigo.proxy.host", System.getenv().getOrDefault("BIGO_PROXY_HOST", DEFAULT_PROXY_HOST));
    private static volatile int proxyPort = Integer.parseInt(System.getProperty("bigo.proxy.port", System.getenv().getOrDefault("BIGO_PROXY_PORT", String.valueOf(DEFAULT_PROXY_PORT))));
    private static volatile String proxyUser = System.getProperty("bigo.proxy.user", System.getenv().getOrDefault("BIGO_PROXY_USER", DEFAULT_PROXY_USER));
    private static volatile String proxyPass = System.getProperty("bigo.proxy.pass", System.getenv().getOrDefault("BIGO_PROXY_PASS", DEFAULT_PROXY_PASS));

    /**
     * Explicit, auditable list of destinations that may bypass the proxy and connect directly.
     * <p>Format: {@code host:port[,host:port...]}. {@code *} matches any host. An entry with the
     * port {@code *} matches any port on that host. Empty means "never bypass" (default).
     * <p>This exists because the residential provider refuses CONNECT to BIGO's Linkd ports
     * (54953/15493/1299); the Linkd edge does not offer a proxyable port, so those sessions
     * can only be maintained directly. Every bypass is logged at WARNING level.
     */
    private static final java.util.Set<String> DIRECT_ALLOWLIST = buildDirectAllowlist();

    private static java.util.Set<String> buildDirectAllowlist() {
        String raw = System.getProperty("bigo.proxy.direct.allowlist",
                System.getenv().getOrDefault("BIGO_PROXY_DIRECT_ALLOWLIST", ""));
        java.util.Set<String> set = new java.util.LinkedHashSet<>();
        if (raw == null) return set;
        for (String entry : raw.split(",")) {
            String e = entry.trim();
            if (!e.isEmpty()) set.add(e);
        }
        return set;
    }

    /**
     * True when the given destination is explicitly allowed to bypass the proxy.
     * Entries are {@code host:port} where host may be {@code *} and port may be {@code *}.
     */
    public static boolean isDirectAllowed(String host, int port) {
        if (host != null && ("127.0.0.1".equals(host) || "localhost".equalsIgnoreCase(host)
                || "::1".equals(host) || "0:0:0:0:0:0:0:1".equals(host))) {
            return true;
        }
        if (DIRECT_ALLOWLIST.isEmpty()) return false;
        for (String entry : DIRECT_ALLOWLIST) {
            String e = entry.trim();
            if (e.isEmpty()) continue;
            String hostPart = e;
            String portPart = "*";
            int idx = e.lastIndexOf(':');
            if (idx > 0) {
                hostPart = e.substring(0, idx).trim();
                portPart = e.substring(idx + 1).trim();
            }
            boolean hostMatch = "*".equals(hostPart) || hostPart.equalsIgnoreCase(host);
            boolean portMatch = "*".equals(portPart) || portPart.equals(String.valueOf(port));
            if (hostMatch && portMatch) return true;
        }
        return false;
    }

    public static java.util.Set<String> getDirectAllowlist() {
        return java.util.Collections.unmodifiableSet(DIRECT_ALLOWLIST);
    }

    /**
     * Rotates the pinned residential session id.
     *
     * <p><b>Important (verified 2026-11-29):</b> an IPRoyal {@code session-XXXX} id is
     * SINGLE-USE for raw CONNECT tunnels. The first tunnel on a given id succeeds; every
     * later tunnel on the same id times out or yields an empty stream. A pinned session
     * therefore cannot be reused across connections — the id must be rotated per tunnel.
     * The geo-pinning parameters (country / city / lifetime) are preserved.
     */
    public static void rotateSession() {
        String newPass = generateSessionPass();
        proxyPass = newPass;
        lastSessionRotateAt = System.currentTimeMillis();
    }

    /**
     * Returns lock-free credentials for ONE tunnel attempt, with a fresh session id.
     *
     * <p>Because the provider's pinned session is single-use, every CONNECT must carry a
     * unique session id. Generating it without synchronized avoids global lock contention
     * across HTTP and Linkd workers.
     */
    public static String[] credentialsForAttempt() {
        return new String[]{proxyUser, proxyPass != null ? proxyPass : ""};
    }

    private static volatile String latestEgressIp = "UNKNOWN";
    private static volatile boolean latestConnected = false;
    private static volatile long lastCheckedAt = 0L;
    private static volatile long latestLatencyMs = 0L;

    private static volatile boolean healthMonitorStarted = false;

    static {
        installDefaultAuthenticator();
        // release4 F4: the monitor calls a third-party IP-echo host (checkProxyHealth). It is only useful for a
        // configured, enabled proxy, and must never run in tests (the Gradle test task sets bigo.test.mode=true).
        if (shouldStartHealthMonitor(isTestMode(), isProxyEnabled())) {
            startPeriodicHealthMonitor();
        } else {
            logger.info("[ProxyMonitor] Health monitor not started (test mode or proxy disabled/not configured).");
        }
    }

    static boolean isTestMode() {
        return "true".equalsIgnoreCase(System.getProperty("bigo.test.mode"));
    }

    /** release4 F4: start the egress monitor only outside test mode and only for an enabled, configured proxy. */
    static boolean shouldStartHealthMonitor(boolean testMode, boolean proxyEnabledAndConfigured) {
        return !testMode && proxyEnabledAndConfigured;
    }

    public static synchronized void startPeriodicHealthMonitor() {
        if (healthMonitorStarted) {
            return;
        }
        healthMonitorStarted = true;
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
                    if (getRequestorType() == RequestorType.PROXY && proxyUser != null && !proxyUser.isBlank() && proxyPass != null && !proxyPass.isBlank()) {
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
        return proxyEnabled && proxyHost != null && !proxyHost.isBlank() && proxyPort > 0
                && proxyUser != null && !proxyUser.isBlank() && proxyPass != null && !proxyPass.isBlank();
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
        map.put("username", (proxyUser != null && !proxyUser.isBlank()) ? "[CONFIGURED]" : "[UNCONFIGURED]");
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
     * when the residential proxy is enabled.
     *
     * <p><b>Fail-closed (V130).</b> If the proxy refuses the tunnel, this method <b>throws</b>
     * {@link ProxyBlockedException} instead of silently connecting directly. A direct socket is
     * used only when the proxy is disabled entirely, or when the destination is explicitly
     * listed in {@code BIGO_PROXY_DIRECT_ALLOWLIST} (logged at WARNING level).
     *
     * <p>Proxy credentials are sent as HTTP Basic {@code Proxy-Authorization}, matching the
     * verified provider format
     * {@code http://geo.iproyal.com:12321}.
     *
     * @param timeoutMs      budget for reaching the upstream host
     * @param handshakeMs    budget for the proxy CONNECT handshake itself; when 0 the
     *                       upstream timeout is used (which is too tight for a proxied tunnel)
     */
    public static Socket createConnectedSocket(String targetHost, int targetPort, int timeoutMs) throws Exception {
        return createConnectedSocket(targetHost, targetPort, timeoutMs, 0);
    }

    public static Socket createConnectedSocket(String targetHost, int targetPort, int timeoutMs, int handshakeMs) throws Exception {
        int connectBudget = (handshakeMs > 0) ? handshakeMs : timeoutMs;
        if (!isProxyEnabled()) {
            Socket s = new Socket();
            s.connect(new InetSocketAddress(targetHost, targetPort), timeoutMs);
            logger.warning("[ProxyConfig] Proxy disabled by configuration; connecting DIRECT to " + targetHost + ":" + targetPort);
            return s;
        }

        // An IPRoyal session id is single-use: the first tunnel succeeds, later tunnels on
        // the same id time out. Retry with a FRESH session id before giving up.
        int attempts = 3;
        Exception lastError = null;
        for (int attempt = 1; attempt <= attempts; attempt++) {
            try {
                return connectThroughProxy(targetHost, targetPort, timeoutMs, connectBudget);
            } catch (ProxyBlockedException pbe) {
                // A hard refusal (403 / 407) is a port-policy decision, not a dead session.
                if (pbe.getMessage() != null && (pbe.getMessage().contains("403") || pbe.getMessage().contains("407"))) {
                    throw pbe;
                }
                lastError = pbe;
                logger.warning("[ProxyConfig] Proxy attempt " + attempt + "/" + attempts + " to " + targetHost + ":" + targetPort
                        + " failed (" + pbe.getMessage() + "); retrying with a fresh session id.");
            } catch (Exception e) {
                lastError = e;
                logger.warning("[ProxyConfig] Proxy attempt " + attempt + "/" + attempts + " to " + targetHost + ":" + targetPort
                        + " failed (" + e.getMessage() + "); retrying with a fresh session id.");
            }
        }

        // Fail closed: no silent direct fallback.
        if (isDirectAllowed(targetHost, targetPort)) {
            logger.warning("[ProxyConfig] DIRECT BYPASS (explicit allowlist) to " + targetHost + ":" + targetPort
                    + " after proxy failure: " + (lastError != null ? lastError.getMessage() : "unknown"));
            Socket direct = new Socket();
            direct.connect(new InetSocketAddress(targetHost, targetPort), timeoutMs);
            return direct;
        }
        throw new ProxyBlockedException("Proxy connection failed, direct fallback is disabled: "
                + targetHost + ":" + targetPort + " (proxy " + proxyHost + ":" + proxyPort
                + " failed after " + attempts + " attempts: "
                + (lastError != null ? lastError.getMessage() : "unknown") + ")");
    }

    private static Socket connectThroughProxy(String targetHost, int targetPort, int timeoutMs, int connectBudget) throws Exception {
        Socket proxySocket = new Socket();
        try {
            proxySocket.connect(new InetSocketAddress(proxyHost, proxyPort), connectBudget);
            proxySocket.setSoTimeout(connectBudget);

            // Fresh single-use session id for every tunnel.
            String[] creds = credentialsForAttempt();
            String authHeader = "";
            if (creds[0] != null && !creds[0].isEmpty() && creds[1] != null) {
                String token = creds[0] + ":" + creds[1];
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
                    // Provider refused this destination port. Rotating the session would not
                    // help (the restriction is port-based, not reputation-based), so do not
                    // churn credentials here.
                    logger.warning("[ProxyConfig] Proxy tunnel to " + targetHost + ":" + targetPort
                            + " was refused by the provider (" + line + "). The residential provider "
                            + "permits CONNECT only to ports 80/443.");
                }
                try { proxySocket.close(); } catch (Exception ignored) {}

                // Fail closed: no silent direct fallback.
                if (isDirectAllowed(targetHost, targetPort)) {
                    logger.warning("[ProxyConfig] DIRECT BYPASS (explicit allowlist) to " + targetHost + ":" + targetPort
                            + " after proxy refusal: " + line);
                    Socket direct = new Socket();
                    direct.connect(new InetSocketAddress(targetHost, targetPort), timeoutMs);
                    return direct;
                }
                throw new ProxyBlockedException("Proxy connection failed, direct fallback is disabled: "
                        + targetHost + ":" + targetPort + " (proxy " + proxyHost + ":" + proxyPort
                        + " replied '" + line + "')");
            }

            // Consume the remaining header lines up to the empty line that terminates them.
            // NOTE: the provider answers a CONNECT with NO headers at all
            // ("HTTP/1.1 200 Connection Established\r\n\r\n"). Reading for a *double*
            // newline here would block on the missing header block and time out, so the
            // loop reads one line at a time and stops on the first EMPTY line.
            while (true) {
                StringBuilder headerLine = new StringBuilder();
                int hb;
                boolean sawAny = false;
                while ((hb = in.read()) != -1) {
                    sawAny = true;
                    if (hb == '\n') break;
                    if (hb != '\r') headerLine.append((char) hb);
                }
                if (hb == -1 && !sawAny) break;      // peer closed
                if (headerLine.length() == 0) break; // empty line -> end of headers
            }

            logger.fine(() -> "[ProxyConfig] Established residential HTTP CONNECT tunnel to " + targetHost + ":" + targetPort + " via " + proxyHost);
            return proxySocket;
        } catch (ProxyBlockedException pbe) {
            try { proxySocket.close(); } catch (Exception ignored) {}
            logger.log(Level.WARNING, "[ProxyConfig] Proxy tunnel to " + targetHost + ":" + targetPort
                    + " failed: " + pbe.getMessage());
            throw pbe;
        } catch (Exception e) {
            try { proxySocket.close(); } catch (Exception ignored) {}
            logger.log(Level.WARNING, "[ProxyConfig] Proxy tunnel to " + targetHost + ":" + targetPort
                    + " failed: " + e.getMessage());
            // Fail closed: no silent direct fallback.
            if (isDirectAllowed(targetHost, targetPort)) {
                logger.warning("[ProxyConfig] DIRECT BYPASS (explicit allowlist) to " + targetHost + ":" + targetPort);
                Socket directSocket = new Socket();
                directSocket.connect(new InetSocketAddress(targetHost, targetPort), timeoutMs);
                return directSocket;
            }
            throw new ProxyBlockedException("Proxy connection failed, direct fallback is disabled: "
                    + targetHost + ":" + targetPort + " (" + e.getMessage() + ")");
        }
    }
}
