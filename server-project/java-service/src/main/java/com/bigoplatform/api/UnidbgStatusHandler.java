package com.bigoplatform.api;

import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.security.BigoAntiTamperService;
import com.bigoplatform.security.UnidbgBridgeClient;
import com.sun.net.httpserver.HttpExchange;

import java.util.LinkedHashMap;
import java.util.Map;

public class UnidbgStatusHandler extends BaseHttpHandler {
    private final UnidbgBridgeClient unidbgClient;

    public UnidbgStatusHandler(AuthInterceptor authInterceptor, UnidbgBridgeClient unidbgClient) {
        super(authInterceptor);
        this.unidbgClient = unidbgClient;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        boolean available = unidbgClient.isAvailable();
        Map<String, Object> status = available ? unidbgClient.getStatus() : null;
        Map<String, Object> antiDiag = BigoAntiTamperService.getInstance().getDiagnostics();
        boolean embeddedReady = Boolean.TRUE.equals(antiDiag.get("embeddedLibantiLoaded"));

        Map<String, Object> res = new LinkedHashMap<>();
        res.put("service", "bigo-java-service");
        res.put("unidbgBridgeAvailable", available);
        res.put("embeddedLibantiAvailable", embeddedReady);
        res.put("nativeSigningReady", available || embeddedReady);
        res.put("unidbgBridgeUrl", "http://127.0.0.1:9092");
        res.put("embeddedAntiTamper", antiDiag);
        res.put("nativeLibraries", Map.of(
            "libanti", "libanti.so (ARM32 / v6.55.2, embedded Unidbg)",
            "libexchangekey", "libexchangekey.so (ARM32 / v6.55.2)",
            "libencrypt", "libencrypt.so (ARM32 / v6.55.2)",
            "libcpp_shared", "libc++_shared.so"
        ));
        res.put("nativeCapabilities", Map.of(
            "tcpKeyExchange", "TcpNativeExchangeKeyImpl (ECDH v2 URI 78340 / RSA v0 URI 77316)",
            "webSigning", "SignUtil.signWeb([B)[B (Version 5)",
            "passwordEncryption", "PwEncryptUtil.encrypt"
        ));
        if (status != null) {
            res.put("unidbgDetails", status);
        }

        sendJson(exchange, 200, res);
    }
}
