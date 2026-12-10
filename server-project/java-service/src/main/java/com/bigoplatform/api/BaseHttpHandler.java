package com.bigoplatform.api;

import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.logging.Logger;

public abstract class BaseHttpHandler implements HttpHandler {
    protected final Logger logger = Logger.getLogger(getClass().getName());
    protected final AuthInterceptor authInterceptor;

    public BaseHttpHandler(AuthInterceptor authInterceptor) {
        this.authInterceptor = authInterceptor;
    }

    @Override
    public void handle(HttpExchange exchange) throws IOException {
        boolean responded = false;
        try {
            // Set CORS headers for local inter-service / dev use
            exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
            exchange.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
            exchange.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Internal-Secret");

            if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
                exchange.sendResponseHeaders(204, -1);
                responded = true;
                return;
            }

            if (authInterceptor != null && !authInterceptor.isAuthorized(exchange)) {
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("error", "UNAUTHORIZED");
                err.put("message", "Missing or invalid X-Internal-Secret");
                sendJson(exchange, 401, err);
                responded = true;
                return;
            }

            try {
                handleRequest(exchange);
                responded = true;
            } catch (Exception e) {
                logger.severe("Handler error on " + exchange.getRequestURI() + ": " + e.getMessage() + "; exc: " + e.getClass().getName());
                Map<String, Object> err = new LinkedHashMap<>();
                err.put("error", "INTERNAL_SERVER_ERROR");
                err.put("message", e.getMessage());
                sendJson(exchange, 500, err);
                responded = true;
            }
        } finally {
            if (!responded) {
                try {
                    exchange.sendResponseHeaders(500, -1);
                } catch (Exception ignored) {}
            }
            try {
                exchange.close();
            } catch (Exception ignored) {}
        }
    }

    protected abstract void handleRequest(HttpExchange exchange) throws Exception;

    protected String readRequestBody(HttpExchange exchange) throws IOException {
        InputStream is = exchange.getRequestBody();
        if (is == null) return "";
        return new String(is.readAllBytes(), StandardCharsets.UTF_8);
    }

    protected void sendJson(HttpExchange exchange, int statusCode, Object body) throws IOException {
        String json = JsonUtil.stringify(body);
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.getResponseHeaders().set("Connection", "close");
        exchange.sendResponseHeaders(statusCode, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
            os.flush();
        }
    }
}
