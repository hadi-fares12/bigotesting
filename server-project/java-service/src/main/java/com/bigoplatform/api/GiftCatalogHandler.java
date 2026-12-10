package com.bigoplatform.api;

import com.bigoplatform.accounts.MobileAuthenticationService;
import com.bigoplatform.security.AuthInterceptor;
import com.sun.net.httpserver.HttpExchange;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.Map;

/**
 * Exposes GET /internal/gifts/catalog?accountId=... backed by genuine Linkd RPCs
 * (PCS_GetGiftListV10Req 289261 -> PCS_GetGiftInfoReq 324333).
 */
public class GiftCatalogHandler extends BaseHttpHandler {
    private final MobileAuthenticationService mobileAuthService;

    public GiftCatalogHandler(AuthInterceptor authInterceptor, MobileAuthenticationService mobileAuthService) {
        super(authInterceptor);
        this.mobileAuthService = mobileAuthService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJson(exchange, 405, Map.of("success", false, "error", "METHOD_NOT_ALLOWED"));
            return;
        }
        String accountId = null;
        String query = exchange.getRequestURI().getQuery();
        if (query != null) {
            for (String part : query.split("&")) {
                int idx = part.indexOf('=');
                if (idx > 0) {
                    String k = part.substring(0, idx);
                    String v = URLDecoder.decode(part.substring(idx + 1), StandardCharsets.UTF_8);
                    if ("accountId".equalsIgnoreCase(k)) {
                        accountId = v;
                        break;
                    }
                }
            }
        }
        sendJson(exchange, 200, mobileAuthService.queryGiftCatalog(accountId));
    }
}
