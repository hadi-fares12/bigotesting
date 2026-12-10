package com.bigoplatform.security;

import com.bigoplatform.util.JsonUtil;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.logging.Logger;

/**
 * Client for interacting with the local ARM32 Unidbg Native Bridge (port 9092).
 * Provides genuine JNI operations executed via libexchangekey.so and libencrypt.so:
 * - TCP Key Exchange (ECDH v2 / RSA v0) for Linkd protocol handshake
 * - Native packet encryption and decryption
 * - Web request signature generation (SignUtil.signWeb)
 * - Password encryption (PwEncryptUtil.encrypt)
 */
public class UnidbgBridgeClient {
    private static final Logger logger = Logger.getLogger(UnidbgBridgeClient.class.getName());

    private final String baseUrl;

    public UnidbgBridgeClient(String baseUrl) {
        this.baseUrl = baseUrl != null ? baseUrl.replaceAll("/+$", "") : "http://127.0.0.1:9092";
    }

    public boolean isAvailable() {
        try {
            Map<String, Object> health = getHealth();
            return health != null && Boolean.TRUE.equals(health.get("ok"));
        } catch (Exception e) {
            return false;
        }
    }

    public Map<String, Object> getHealth() {
        return getJson("/health");
    }

    public Map<String, Object> getStatus() {
        return getJson("/bigo/status");
    }

    public Map<String, Object> createTcpKeyExchanger(int protoVersion) {
        Map<String, Object> body = Map.of("protoVersion", String.valueOf(protoVersion));
        return postJson("/bigo/tcp-key/create", body);
    }

    public Map<String, Object> readTcpCryptKey(long ctx, byte[] serverResponse) {
        String dataB64 = Base64.getEncoder().encodeToString(serverResponse != null ? serverResponse : new byte[0]);
        Map<String, Object> body = Map.of("ctx", String.valueOf(ctx), "dataB64", dataB64);
        return postJson("/bigo/tcp-key/read", body);
    }

    public byte[] tcpEncrypt(long ctx, byte[] data) {
        String dataB64 = Base64.getEncoder().encodeToString(data != null ? data : new byte[0]);
        Map<String, Object> body = Map.of("ctx", String.valueOf(ctx), "dataB64", dataB64);
        Map<String, Object> res = postJson("/bigo/tcp-key/encrypt", body);
        if (res != null && res.get("dataB64") instanceof String encB64) {
            return Base64.getDecoder().decode(encB64);
        }
        return null;
    }

    public byte[] tcpDecrypt(long ctx, byte[] data) {
        String dataB64 = Base64.getEncoder().encodeToString(data != null ? data : new byte[0]);
        Map<String, Object> body = Map.of("ctx", String.valueOf(ctx), "dataB64", dataB64);
        Map<String, Object> res = postJson("/bigo/tcp-key/decrypt", body);
        if (res != null && res.get("dataB64") instanceof String decB64) {
            return Base64.getDecoder().decode(decB64);
        }
        return null;
    }

    public void deleteTcpKeyExchanger(long ctx) {
        Map<String, Object> body = Map.of("ctx", String.valueOf(ctx));
        postJson("/bigo/tcp-key/delete", body);
    }

    public byte[] signWeb(byte[] data) {
        String dataB64 = Base64.getEncoder().encodeToString(data != null ? data : new byte[0]);
        Map<String, Object> body = Map.of("dataB64", dataB64);
        Map<String, Object> res = postJson("/bigo/sign-web", body);
        if (res != null && res.get("signedB64") instanceof String sB64 && !sB64.isEmpty()) {
            return Base64.getDecoder().decode(sB64);
        }
        return null;
    }

    public byte[] pwEncrypt(byte[] data, byte[] key) {
        String dataB64 = Base64.getEncoder().encodeToString(data != null ? data : new byte[0]);
        String keyB64 = Base64.getEncoder().encodeToString(key != null ? key : new byte[0]);
        Map<String, Object> body = Map.of("dataB64", dataB64, "keyB64", keyB64);
        Map<String, Object> res = postJson("/bigo/pw-encrypt", body);
        if (res != null && res.get("encryptedB64") instanceof String encB64 && !encB64.isEmpty()) {
            return Base64.getDecoder().decode(encB64);
        }
        return null;
    }

    public String encryptPassword(String password) {
        if (password == null) return null;
        byte[] enc = pwEncrypt(password.getBytes(StandardCharsets.UTF_8), "bigo_salt_2026".getBytes(StandardCharsets.UTF_8));
        return enc != null ? Base64.getEncoder().encodeToString(enc) : null;
    }

    private Map<String, Object> getJson(String endpoint) {
        try {
            URL url = URI.create(baseUrl + endpoint).toURL();
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(5000);

            int status = conn.getResponseCode();
            if (status >= 200 && status < 300) {
                try (InputStream is = conn.getInputStream()) {
                    String body = new String(is.readAllBytes(), StandardCharsets.UTF_8);
                    return JsonUtil.parseObject(body);
                }
            } else {
                try (InputStream es = conn.getErrorStream()) {
                    if (es != null) {
                        String err = new String(es.readAllBytes(), StandardCharsets.UTF_8);
                        return JsonUtil.parseObject(err);
                    }
                }
            }
        } catch (Exception e) {
            logger.fine("Unidbg getJson error on " + endpoint + ": " + e.getMessage());
        }
        return null;
    }

    private Map<String, Object> postJson(String endpoint, Map<String, Object> payload) {
        try {
            URL url = URI.create(baseUrl + endpoint).toURL();
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setConnectTimeout(3000);
            conn.setReadTimeout(5000);

            String json = JsonUtil.stringify(payload);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(json.getBytes(StandardCharsets.UTF_8));
            }

            int status = conn.getResponseCode();
            if (status >= 200 && status < 300) {
                try (InputStream is = conn.getInputStream()) {
                    String body = new String(is.readAllBytes(), StandardCharsets.UTF_8);
                    return JsonUtil.parseObject(body);
                }
            } else {
                try (InputStream es = conn.getErrorStream()) {
                    if (es != null) {
                        String err = new String(es.readAllBytes(), StandardCharsets.UTF_8);
                        return JsonUtil.parseObject(err);
                    }
                }
            }
        } catch (Exception e) {
            logger.fine("Unidbg postJson error on " + endpoint + ": " + e.getMessage());
        }
        return null;
    }
}
