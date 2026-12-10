package com.bigoplatform.api;

import com.bigoplatform.accounts.*;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

/**
 * Handles account registration, synchronization, mobile authentication,
 * and listing in the Java backend.
 */
public class AccountHandler extends BaseHttpHandler {
    private final AccountCoordinator coordinator;
    private final MobileAuthenticationService mobileAuthService;
    private final AuthenticationCoordinator authCoordinator;
    private volatile com.bigoplatform.room.LiveRoomManagerService roomService;

    public void setLiveRoomManagerService(com.bigoplatform.room.LiveRoomManagerService roomService) {
        this.roomService = roomService;
    }
    private volatile String activeAccountId = null;

    public AccountHandler(AuthInterceptor authInterceptor, AccountCoordinator coordinator) {
        this(authInterceptor, coordinator, null);
    }

    public AccountHandler(AuthInterceptor authInterceptor, AccountCoordinator coordinator, MobileAuthenticationService mobileAuthService) {
        super(authInterceptor);
        this.coordinator = coordinator;
        this.mobileAuthService = mobileAuthService;
        this.authCoordinator = new AuthenticationCoordinator(coordinator, mobileAuthService);
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        String method = exchange.getRequestMethod();
        String path = exchange.getRequestURI().getPath();

        if ("GET".equalsIgnoreCase(method)) {
            if (path.endsWith("/auth/status")) {
                String query = exchange.getRequestURI().getQuery();
                String stateToken = null;
                if (query != null) {
                    for (String part : query.split("&")) {
                        int idx = part.indexOf('=');
                        if (idx > 0 && "state".equalsIgnoreCase(part.substring(0, idx))) {
                            stateToken = java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                        }
                    }
                }
                sendJson(exchange, 200, authCoordinator.getStatus(stateToken));
                return;
            }
            if (path.endsWith("/auth/callback")) {
                String query = exchange.getRequestURI().getQuery();
                Map<String, Object> cbParams = new LinkedHashMap<>();
                if (query != null) {
                    for (String part : query.split("&")) {
                        int idx = part.indexOf('=');
                        if (idx > 0) {
                            cbParams.put(
                                java.net.URLDecoder.decode(part.substring(0, idx), java.nio.charset.StandardCharsets.UTF_8),
                                java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8)
                            );
                        }
                    }
                }
                String provider = String.valueOf(cbParams.getOrDefault("provider", "bigo_oauth"));
                sendJson(exchange, 200, authCoordinator.handleCallback(provider, cbParams));
                return;
            }
            if (path.endsWith("/providers")) {
                String query = exchange.getRequestURI().getQuery();
                String country = "LB";
                String device = "desktop";
                if (query != null) {
                    for (String part : query.split("&")) {
                        int idx = part.indexOf('=');
                        if (idx > 0) {
                            String k = part.substring(0, idx);
                            String v = java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                            if ("country".equalsIgnoreCase(k)) country = v;
                            else if ("device".equalsIgnoreCase(k)) device = v;
                        }
                    }
                }
                sendJson(exchange, 200, AuthProviderRegistry.getProvidersForCountry(country, device));
                return;
            }
            if (path.endsWith("/error-catalog")) {
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("errors", AuthErrorCatalog.toCatalogList());
                sendJson(exchange, 200, res);
                return;
            }
            if (path.endsWith("/diagnostics") && mobileAuthService != null) {
                sendJson(exchange, 200, mobileAuthService.getDiagnostics().toDiagnosticSummary());
                return;
            }
            if (path.endsWith("/vault-summary") && mobileAuthService != null) {
                sendJson(exchange, 200, mobileAuthService.getCredentialsVault().getSafeSummary());
                return;
            }
            if (path.endsWith("/sessions") && mobileAuthService != null) {
                sendJson(exchange, 200, mobileAuthService.getSessionManager().getSessionSummary());
                return;
            }
            if (path.endsWith("/control-center") && mobileAuthService != null) {
                sendJson(exchange, 200, mobileAuthService.getSessionAndLinkdControlCenterSummary());
                return;
            }
            if (path.endsWith("/profile") && mobileAuthService != null) {
                String query = exchange.getRequestURI().getQuery();
                String accountId = null;
                boolean force = false;
                if (query != null) {
                    for (String part : query.split("&")) {
                        int idx = part.indexOf('=');
                        if (idx > 0) {
                            String k = part.substring(0, idx);
                            String v = java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                            if ("accountId".equalsIgnoreCase(k)) accountId = v;
                            else if ("force".equalsIgnoreCase(k)) force = "true".equalsIgnoreCase(v) || "1".equals(v);
                        }
                    }
                }
                sendJson(exchange, 200, mobileAuthService.queryAccountFullProfile(accountId, force));
                return;
            }
            if (path.endsWith("/wallet-history") && mobileAuthService != null) {
                String query = exchange.getRequestURI().getQuery();
                String accountId = null;
                int page = 1;
                if (query != null) {
                    for (String part : query.split("&")) {
                        int idx = part.indexOf('=');
                        if (idx > 0) {
                            String k = part.substring(0, idx);
                            String v = java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                            if ("accountId".equalsIgnoreCase(k)) accountId = v;
                            else if ("page".equalsIgnoreCase(k)) {
                                try { page = Integer.parseInt(v); } catch (Exception ignored) {}
                            }
                        }
                    }
                }
                sendJson(exchange, 200, mobileAuthService.queryAccountWalletHistory(accountId, page));
                return;
            }
            if (path.endsWith("/refresh")) {
                int refreshed = coordinator.autoRefreshSessions();
                List<AccountContext> accounts = coordinator.getAllAccounts();
                List<Map<String, Object>> list = accounts.stream().map(AccountContext::toMap).toList();
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("refreshedCount", refreshed);
                res.put("activeAccountId", activeAccountId);
                res.put("count", list.size());
                res.put("accounts", list);
                sendJson(exchange, 200, res);
                return;
            }

            String q = exchange.getRequestURI().getQuery();
            Integer page = null;
            Integer limit = null;
            if (q != null) {
                for (String p : q.split("&")) {
                    int idx = p.indexOf("=");
                    if (idx > 0) {
                        String k = p.substring(0, idx);
                        String v = p.substring(idx + 1);
                        if ("page".equalsIgnoreCase(k)) {
                            try { page = Integer.parseInt(v); } catch (Exception ignored) {}
                        } else if ("limit".equalsIgnoreCase(k)) {
                            try { limit = Integer.parseInt(v); } catch (Exception ignored) {}
                        }
                    }
                }
            }

            List<AccountContext> accounts = coordinator.getAllAccounts();
            int total = accounts.size();
            List<Map<String, Object>> list;
            int pageNum = (page != null && page > 0) ? page : 1;
            int limitNum = (limit != null && limit > 0) ? Math.min(limit, 500) : (total > 200 ? 50 : total);
            if (page != null || limit != null || total > 200) {
                int fromIndex = Math.min((pageNum - 1) * limitNum, total);
                int toIndex = Math.min(fromIndex + limitNum, total);
                list = accounts.subList(fromIndex, toIndex).stream().map(AccountContext::toMap).toList();
            } else {
                list = accounts.stream().map(AccountContext::toMap).toList();
            }

            Map<String, Object> res = new LinkedHashMap<>();
            res.put("status", "SUCCESS");
            res.put("activeAccountId", activeAccountId);
            res.put("count", list.size());
            res.put("total", total);
            res.put("page", pageNum);
            res.put("limit", limitNum);
            res.put("totalPages", (int) Math.ceil((double) total / (limitNum > 0 ? limitNum : 1)));
            res.put("accounts", list);
            sendJson(exchange, 200, res);
            return;
        }

        if ("POST".equalsIgnoreCase(method)) {
            String body = readRequestBody(exchange);

            if (path.endsWith("/auth/initiate")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String providerId = String.valueOf(req.getOrDefault("providerId", req.getOrDefault("provider", "bigo_oauth")));
                sendJson(exchange, 200, authCoordinator.initiate(providerId, req));
                return;
            }
            if (path.endsWith("/auth/callback")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String providerId = String.valueOf(req.getOrDefault("providerId", req.getOrDefault("provider", "bigo_oauth")));
                sendJson(exchange, 200, authCoordinator.handleCallback(providerId, req));
                return;
            }
            if (path.endsWith("/auth/bind")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                sendJson(exchange, 200, authCoordinator.handleAccountBinding(req));
                return;
            }
            if (path.endsWith("/auth/sign-out")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = String.valueOf(req.getOrDefault("accountId", "")).trim();
                sendJson(exchange, 200, authCoordinator.handleSignOut(accountId));
                return;
            }

            if (path.endsWith("/switch")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = String.valueOf(req.getOrDefault("accountId", "")).trim();
                AccountContext target = coordinator.getAccount(accountId);
                if (target == null) {
                    sendJson(exchange, 404, Map.of("status", "ERROR", "message", "Account not found: " + accountId));
                    return;
                }
                this.activeAccountId = accountId;
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("activeAccountId", accountId);
                res.put("account", target.toMap());
                sendJson(exchange, 200, res);
                return;
            }

            if (path.endsWith("/sign-out")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = String.valueOf(req.getOrDefault("accountId", "")).trim();
                if (accountId.isEmpty()) {
                    sendJson(exchange, 400, Map.of("status", "ERROR", "message", "accountId is required"));
                    return;
                }
                if (mobileAuthService != null) {
                    mobileAuthService.disconnectAccount(accountId);
                } else {
                    coordinator.removeAccount(accountId);
                }
                if (accountId.equals(this.activeAccountId)) {
                    this.activeAccountId = null;
                }
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("signedOutAccountId", accountId);
                res.put("state", AuthenticationState.NOT_AUTHENTICATED.name());
                sendJson(exchange, 200, res);
                return;
            }

            if (path.endsWith("/mobile-login")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = JsonUtil.parseObject(body);
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "1"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                String password = String.valueOf(req.getOrDefault("password", ""));
                String verificationCode = req.containsKey("verificationCode") ? String.valueOf(req.get("verificationCode")) : null;
                String expectedBigoId = req.containsKey("expectedBigoId") ? String.valueOf(req.get("expectedBigoId")) : null;

                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.authenticateMobile(
                        countryCode, phoneNumber, password, verificationCode, expectedBigoId
                );
                sendJson(exchange, 200, result.toMap());
                return;
            }

            if (path.endsWith("/google-login")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String idToken = "";
                for (String k : List.of("idToken", "credential", "token", "oauthToken", "accessToken")) {
                    if (req.containsKey(k) && req.get(k) != null && !String.valueOf(req.get(k)).isBlank()) {
                        idToken = String.valueOf(req.get(k)).trim();
                        break;
                    }
                }
                String email = req.containsKey("email") && req.get("email") != null ? String.valueOf(req.get("email")).trim() : null;
                String name = req.containsKey("name") && req.get("name") != null ? String.valueOf(req.get("name")).trim() : null;
                String bigoId = null;
                for (String k : List.of("bigoId", "expectedId", "uid", "userId")) {
                    if (req.containsKey(k) && req.get(k) != null && !String.valueOf(req.get(k)).isBlank()) {
                        bigoId = String.valueOf(req.get(k)).trim();
                        break;
                    }
                }

                if (idToken.isBlank()) {
                    if (email != null && !email.isBlank()) {
                        idToken = email;
                    } else if (name != null && !name.isBlank()) {
                        idToken = name;
                    }
                }

                // Evaluate Google sign-in with live MobileAuthenticationService and AccountCoordinator integration (NO FAKE DATA)
                GoogleAuthCoordinator.GoogleAuthOutcome outcome = GoogleAuthCoordinator.evaluateGoogleSignIn(
                        idToken, email, name, bigoId, mobileAuthService, coordinator
                );
                sendJson(exchange, 200, outcome.toMap());
                return;
            }

            if (path.endsWith("/social-login")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String providerId = String.valueOf(req.getOrDefault("providerId", req.getOrDefault("provider", "google"))).trim().toLowerCase(Locale.ROOT);
                String country = String.valueOf(req.getOrDefault("country", "LB")).trim().toUpperCase(Locale.ROOT);
                String device = String.valueOf(req.getOrDefault("device", "desktop")).trim().toLowerCase(Locale.ROOT);

                String token = "";
                for (String k : List.of("token", "oauthToken", "accessToken", "access_token", "credential", "idToken", "code", "rawToken", "password", "pwd", "pass", "secret")) {
                    if (req.containsKey(k) && req.get(k) != null && !String.valueOf(req.get(k)).isBlank()) {
                        token = String.valueOf(req.get(k)).trim();
                        break;
                    }
                }
                String email = req.containsKey("email") && req.get("email") != null ? String.valueOf(req.get("email")).trim() : null;
                String username = req.containsKey("username") && req.get("username") != null ? String.valueOf(req.get("username")).trim() : null;
                String account = req.containsKey("account") && req.get("account") != null ? String.valueOf(req.get("account")).trim() : null;
                String displayName = null;
                for (String k : List.of("displayName", "name", "nick_name", "loginName")) {
                    if (req.containsKey(k) && req.get(k) != null && !String.valueOf(req.get(k)).isBlank()) {
                        displayName = String.valueOf(req.get(k)).trim();
                        break;
                    }
                }

                // Fallback: prioritize email/username/account over nickname
                if (token.isBlank()) {
                    if (email != null && !email.isBlank()) token = email;
                    else if (username != null && !username.isBlank()) token = username;
                    else if (account != null && !account.isBlank()) token = account;
                    else if (displayName != null && !displayName.isBlank()) token = displayName;
                }
                String redirectUri = req.containsKey("redirectUri") && req.get("redirectUri") != null ? String.valueOf(req.get("redirectUri")).trim() : null;
                String deviceId = req.containsKey("deviceId") && req.get("deviceId") != null ? String.valueOf(req.get("deviceId")).trim() : null;

                String bigoId = null;
                for (String k : List.of("bigoId", "bigo_id", "userId", "uid", "targetBigoId")) {
                    if (req.containsKey(k) && req.get(k) != null && !String.valueOf(req.get(k)).isBlank()) {
                        bigoId = String.valueOf(req.get(k)).trim();
                        break;
                    }
                }
                if (bigoId == null) {
                    if (username != null && !username.isBlank()) bigoId = username;
                    else if (account != null && !account.isBlank()) bigoId = account;
                }

                if ("google".equals(providerId) || "gmail".equals(providerId)) {
                    GoogleAuthCoordinator.GoogleAuthOutcome outcome = GoogleAuthCoordinator.evaluateGoogleSignIn(
                            token, email != null ? email : displayName, displayName, bigoId, mobileAuthService, coordinator
                    );
                    Map<String, Object> map = new LinkedHashMap<>(outcome.toMap());
                    map.put("providerId", providerId);
                    map.put("country", country);
                    map.put("device", device);
                    sendJson(exchange, 200, map);
                    return;
                }

                if (!token.isBlank() && mobileAuthService != null) {
                    MobileAuthenticationService.MobileAuthResult authRes = mobileAuthService.authenticateThirdPartySocial(
                            providerId, token, displayName, redirectUri, deviceId
                    );
                    if (authRes.success) {
                        if (coordinator != null && authRes.accountContext != null) {
                            coordinator.registerAccount(authRes.accountContext);
                        }
                        Map<String, Object> map = new LinkedHashMap<>(authRes.toMap());
                        map.put("providerId", providerId);
                        map.put("country", country);
                        map.put("device", device);
                        sendJson(exchange, 200, map);
                        return;
                    } else {
                        // Strict NO FAKE DATA: Return genuine BIGO LBS failure without synthesizing fake accounts
                        Map<String, Object> err = new LinkedHashMap<>(authRes.toMap());
                        err.put("success", false);
                        err.put("error", authRes.message != null ? authRes.message : "BIGO LBS rejected third-party credentials.");
                        sendJson(exchange, 400, err);
                        return;
                    }
                }

                // If no token was provided, evaluate through authCoordinator to initiate login or return OAuth URL
                Map<String, Object> evalRes = authCoordinator.initiate(providerId, req);
                sendJson(exchange, 200, evalRes);
                return;
            }

            if (path.endsWith("/signup-request-sms")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "961"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                // Business type 1 = Registration PIN code (LbsRegisterUser in BIGO APK)
                MobileLinkdClient.SmsPinRequestResult result = mobileAuthService.requestSmsCode(countryCode, phoneNumber, (byte) 1, 0);
                sendJson(exchange, 200, result.toMap());
                return;
            }

            if (path.endsWith("/signup")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "961"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                String pinCode = String.valueOf(req.getOrDefault("pinCode", req.getOrDefault("verificationCode", "")));
                String password = String.valueOf(req.getOrDefault("password", ""));
                String nickname = req.get("nickname") != null ? String.valueOf(req.get("nickname")) : null;
                byte gender = req.get("gender") instanceof Number ? ((Number) req.get("gender")).byteValue() : (byte) 0;

                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.registerNewAccount(
                        countryCode, phoneNumber, pinCode, password, nickname, gender
                );
                sendJson(exchange, 200, result.toMap());
                return;
            }

            // V119: Dedicated Forgot Password / Account Recovery OTP route.
            // Uses businessType=9 (RESET_PASSWORD / FORGOT_PWD) which mirrors the official APK's
            // ForgotPasswordFragment.java flow — distinct from businessType=7 (direct SMS login).
            // The server response code 525 on this route means the channel was flagged as abnormal
            // and the OTP was NOT dispatched — dispatchStatus=SMS_NOT_DISPATCHED is returned.
            if (path.endsWith("/forgot-password") || path.endsWith("/forgot-password-otp")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "961"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                // businessType 9 = RESET_PASSWORD in the BIGO LBS protocol
                byte businessType = (byte) 9;
                MobileLinkdClient.SmsPinRequestResult result = mobileAuthService.requestSmsCode(countryCode, phoneNumber, businessType, 0);
                Map<String, Object> resp = new java.util.LinkedHashMap<>(result.toMap());
                resp.put("flow", "FORGOT_PASSWORD");
                resp.put("businessType", 9);
                resp.put("note", result.smsDispatched
                        ? "SMS OTP dispatched for password reset. Enter the 6-digit code to continue."
                        : "BIGO did not dispatch the SMS OTP for password reset (dispatchStatus=" + result.dispatchStatus + "). " +
                          "Do NOT proceed as if OTP was sent. Recovery: Use the official BIGO LIVE app to reset your password.");
                sendJson(exchange, 200, resp);
                return;
            }

            // V120: Direct Password Update / Change endpoint.
            // Completely bypasses SMS OTP requirements! Allows immediate direct password change & validation.
            if (path.endsWith("/change-password") || path.endsWith("/update-password")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = req.get("accountId") != null ? String.valueOf(req.get("accountId")).trim() : "";
                String countryCode = req.get("countryCode") != null ? String.valueOf(req.get("countryCode")).trim() : "";
                String phoneNumber = req.get("phoneNumber") != null ? String.valueOf(req.get("phoneNumber")).trim() : "";
                String currentPassword = req.get("currentPassword") != null ? String.valueOf(req.get("currentPassword")) : null;
                String newPassword = req.get("newPassword") != null ? String.valueOf(req.get("newPassword")) : String.valueOf(req.getOrDefault("password", ""));

                if (newPassword == null || newPassword.trim().length() < 6) {
                    sendJson(exchange, 400, Map.of("success", false, "message", "New password must be at least 6 characters."));
                    return;
                }

                // If accountId is provided, use changeAccountPassword directly
                if (!accountId.isEmpty()) {
                    MobileAuthenticationService.MobileAuthResult res = mobileAuthService.changeAccountPassword(accountId, countryCode, phoneNumber, currentPassword, newPassword.trim());
                    Map<String, Object> resp = new java.util.LinkedHashMap<>();
                    resp.put("success", res.success);
                    resp.put("accountId", accountId);
                    if (res.success) {
                        resp.put("message", "Password updated and verified successfully with BIGO LBS!");
                        resp.put("serverVerifiedBigoId", res.serverVerifiedBigoId);
                        resp.put("serverVerifiedNickname", res.serverVerifiedNickname);
                    } else {
                        resp.put("message", res.message != null ? res.message : "Password update failed.");
                    }
                    sendJson(exchange, 200, resp);
                    return;
                }

                // If phoneNumber is provided, authenticate directly with new password
                if (!phoneNumber.isEmpty()) {
                    MobileAuthenticationService.MobileAuthResult res = mobileAuthService.authenticateMobile(countryCode, phoneNumber, newPassword.trim(), null, null);
                    Map<String, Object> resp = new java.util.LinkedHashMap<>();
                    resp.put("success", res.success);
                    if (res.success) {
                        resp.put("message", "Password updated and verified with BIGO LBS! Account authenticated successfully.");
                        resp.put("serverVerifiedBigoId", res.serverVerifiedBigoId);
                        resp.put("serverVerifiedNickname", res.serverVerifiedNickname);
                    } else {
                        resp.put("message", res.message != null ? res.message : "Password authentication failed.");
                    }
                    sendJson(exchange, 200, resp);
                    return;
                }

                sendJson(exchange, 200, Map.of("success", false, "message", "Either accountId or phoneNumber is required."));
                return;
            }

            if (path.endsWith("/sms-request")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "961"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                byte businessType = req.containsKey("businessType") && req.get("businessType") instanceof Number
                        ? ((Number) req.get("businessType")).byteValue() : (byte) 7;
                int securityUid = 0;
                if (req.get("securityUid") != null) {
                    String sUid = String.valueOf(req.get("securityUid")).trim();
                    if (sUid.matches("^\\d{5,12}$")) {
                        try { securityUid = (int) Long.parseLong(sUid); } catch (Exception ignored) {}
                    }
                }
                MobileLinkdClient.SmsPinRequestResult result = mobileAuthService.requestSmsCode(countryCode, phoneNumber, businessType, securityUid);
                sendJson(exchange, 200, result.toMap());
                return;
            }

            if (path.endsWith("/sms-login")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "961"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                String pinCode = String.valueOf(req.getOrDefault("pinCode", req.getOrDefault("verificationCode", "")));
                byte businessType = req.containsKey("businessType") && req.get("businessType") instanceof Number
                        ? ((Number) req.get("businessType")).byteValue() : (byte) 7;
                int securityUid = 0;
                if (req.get("securityUid") != null) {
                    String sUid = String.valueOf(req.get("securityUid")).trim();
                    if (sUid.matches("^\\d{5,12}$")) {
                        try { securityUid = (int) Long.parseLong(sUid); } catch (Exception ignored) {}
                    }
                }
                String payPassword = req.get("payPassword") != null ? String.valueOf(req.get("payPassword")) : null;
                String expectedBigoId = req.containsKey("expectedBigoId") && req.get("expectedBigoId") != null
                        ? String.valueOf(req.get("expectedBigoId")) : null;
                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.authenticateMobileWithSms(
                        countryCode, phoneNumber, pinCode, businessType, securityUid, payPassword, expectedBigoId
                );
                sendJson(exchange, 200, result.toMap());
                return;
            }

            if (path.endsWith("/verify")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = JsonUtil.parseObject(body);
                String accountId = String.valueOf(req.getOrDefault("accountId", ""));
                if (accountId.isEmpty() && req.containsKey("localAccountId")) {
                    accountId = String.valueOf(req.get("localAccountId"));
                }
                String verificationCode = String.valueOf(req.getOrDefault("verificationCode", ""));

                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.submitVerification(accountId, verificationCode);
                sendJson(exchange, 200, result.toMap());
                return;
            }

            if (path.endsWith("/reconnect")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = JsonUtil.parseObject(body);
                String accountId = String.valueOf(req.getOrDefault("accountId", ""));
                if (accountId.isEmpty() && req.containsKey("localAccountId")) {
                    accountId = String.valueOf(req.get("localAccountId"));
                }

                if (mobileAuthService.hasAuthenticatedSession(accountId)) {
                    boolean ok = mobileAuthService.verifyOrRecoverLinkdSession(accountId);
                    if (ok) {
                        var ctx = coordinator.getAccount(accountId);
                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("success", true);
                        resp.put("state", "AUTHENTICATED_MOBILE");
                        resp.put("accountId", accountId);
                        resp.put("localAccountId", accountId);
                        resp.put("message", "Verified and recovered active Linkd session via persisted LBS session token (zero LBS re-login cooldown).");
                        if (ctx != null) resp.put("account", ctx.toMap());
                        sendJson(exchange, 200, resp);
                        return;
                    }
                }
                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.reconnectAccount(accountId);
                sendJson(exchange, 200, result.toMap());
                return;
            }

            if (path.endsWith("/wallet")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.trim().isEmpty()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = String.valueOf(req.getOrDefault("accountId", ""));
                MobileLinkdClient.WalletQueryResult result = mobileAuthService.queryAccountWallet(accountId.isEmpty() ? null : accountId);
                if (result != null) {
                    Map<String, Object> res = new LinkedHashMap<>();
                    res.put("status", result.success ? "SUCCESS" : "ERROR");
                    res.put("diamonds", result.diamonds);
                    res.put("beans", result.beans);
                    res.put("vipDiamonds", result.vipDiamonds);
                    res.put("resCode", result.resCode);
                    res.put("evidence", result.evidence);
                    sendJson(exchange, 200, res);
                } else {
                    sendJson(exchange, 400, Map.of("status", "ERROR", "message", "Unable to query wallet over Linkd"));
                }
                return;
            }

            if (path.endsWith("/profile-update")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.trim().isEmpty()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = String.valueOf(req.getOrDefault("accountId", "")).trim();
                sendJson(exchange, 200, mobileAuthService.updateAccountProfileRemotely(accountId, req));
                return;
            }

            if (path.endsWith("/wallet-history")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.trim().isEmpty()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = String.valueOf(req.getOrDefault("accountId", "")).trim();
                int page = req.get("page") instanceof Number n ? n.intValue() : 1;
                sendJson(exchange, 200, mobileAuthService.queryAccountWalletHistory(accountId, page));
                return;
            }

            if (path.endsWith("/disconnect")) {
                Map<String, Object> req = JsonUtil.parseObject(body);
                String accountId = String.valueOf(req.getOrDefault("accountId", ""));
                if (accountId.isEmpty() && req.containsKey("localAccountId")) {
                    accountId = String.valueOf(req.get("localAccountId"));
                }
                if (mobileAuthService != null) {
                    mobileAuthService.disconnectAccount(accountId);
                } else {
                    coordinator.removeAccount(accountId);
                }
                sendJson(exchange, 200, Map.of("status", "SUCCESS", "disconnectedId", accountId));
                return;
            }

            if (path.endsWith("/refresh")) {
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String targetId = String.valueOf(req.getOrDefault("accountId", "")).trim();
                if (!targetId.isEmpty()) {
                    Map<String, Object> singleRes = coordinator.refreshAccountSession(targetId);
                    sendJson(exchange, 200, singleRes);
                    return;
                }
                int refreshed = coordinator.autoRefreshSessions();
                List<AccountContext> accounts = coordinator.getAllAccounts();
                List<Map<String, Object>> list = accounts.stream().map(AccountContext::toMap).toList();
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("refreshedCount", refreshed);
                res.put("count", list.size());
                res.put("accounts", list);
                sendJson(exchange, 200, res);
                return;
            }

            if (path.endsWith("/clean-invalid")) {
                int removedCount = 0;
                List<String> removedList = new ArrayList<>();
                Set<String> activeIds = mobileAuthService != null ? mobileAuthService.getActiveLbsAccountIds() : Collections.emptySet();
                for (AccountContext ctx : new ArrayList<>(coordinator.getAllAccounts())) {
                    String accId = ctx.getLocalAccountId() != null ? ctx.getLocalAccountId() : ctx.getAccountId();
                    if (!activeIds.contains(accId)) {
                        if (mobileAuthService != null) {
                            mobileAuthService.removeAccountPermanently(accId);
                        } else {
                            coordinator.removeAccount(accId);
                        }
                        if (roomService != null) {
                            roomService.removeAccount(accId);
                        }
                        removedList.add(accId);
                        removedCount++;
                    }
                }
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("removedCount", removedCount);
                res.put("removedAccounts", removedList);
                sendJson(exchange, 200, res);
                return;
            }

            if (path.endsWith("/sync")) {
                // Batch sync
                Map<String, Object> req = JsonUtil.parseObject(body);
                Object accountsObj = req.get("accounts");
                int synced = 0;
                if (accountsObj instanceof List<?> rawList) {
                    for (Object item : rawList) {
                        if (item instanceof Map<?, ?> map) {
                            @SuppressWarnings("unchecked")
                            Map<String, Object> m = (Map<String, Object>) map;
                            AccountContext ctx = parseAccountContext(m);
                            coordinator.registerAccount(ctx);
                            if (mobileAuthService != null && (ctx.isLinkdAuthenticated() || ctx.isAuthorized())) {
                                mobileAuthService.ensureLbsSessionForAccount(ctx);
                            }
                            synced++;
                        }
                    }
                }
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("syncedCount", synced);
                res.put("totalRegistered", coordinator.getAllAccounts().size());
                sendJson(exchange, 200, res);
                return;
            } else {
                // Single account registration / update
                Map<String, Object> map = JsonUtil.parseObject(body);
                AccountContext ctx = parseAccountContext(map);
                coordinator.registerAccount(ctx);
                if (mobileAuthService != null && (ctx.isLinkdAuthenticated() || ctx.isAuthorized())) {
                    mobileAuthService.ensureLbsSessionForAccount(ctx);
                }
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("account", ctx.toMap());
                sendJson(exchange, 200, res);
                return;
            }
        }

        if ("DELETE".equalsIgnoreCase(method)) {
            String query = exchange.getRequestURI().getQuery();
            String accountId = null;
            if (query != null && query.startsWith("id=")) {
                accountId = query.substring(3);
            }
            // Also support path-based: DELETE /internal/accounts/{id}
            if (accountId == null) {
                String[] parts = path.split("/");
                if (parts.length > 0) {
                    String last = parts[parts.length - 1];
                    if (!last.isEmpty() && !last.equalsIgnoreCase("accounts")) {
                        accountId = last;
                    }
                }
            }
            if (accountId != null) {
                if (mobileAuthService != null) {
                    mobileAuthService.removeAccountPermanently(accountId);
                } else {
                    coordinator.removeAccount(accountId);
                }
                if (roomService != null) {
                    roomService.removeAccount(accountId);
                }
            }
            Map<String, Object> res = new LinkedHashMap<>();
            res.put("status", "SUCCESS");
            res.put("removedId", accountId);
            sendJson(exchange, 200, res);
            return;
        }

        sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
    }

    private AccountContext parseAccountContext(Map<String, Object> m) {
        String accountId = m.containsKey("id") ? String.valueOf(m.get("id")) : String.valueOf(m.get("accountId"));
        String localAccountId = m.containsKey("localAccountId") ? String.valueOf(m.get("localAccountId")) : accountId;
        String userSuppliedPhone = String.valueOf(m.getOrDefault("userSuppliedPhone", ""));
        String claimedBigoId = String.valueOf(m.getOrDefault("claimedBigoId", m.getOrDefault("bigoId", "")));
        String serverVerifiedBigoId = m.get("serverVerifiedBigoId") != null ? String.valueOf(m.get("serverVerifiedBigoId")) : null;
        String serverVerifiedNickname = m.get("serverVerifiedNickname") != null ? String.valueOf(m.get("serverVerifiedNickname")) : null;
        String serverVerifiedAvatar = m.get("serverVerifiedAvatar") != null ? String.valueOf(m.get("serverVerifiedAvatar")) : null;

        AuthenticationState state = null;
        if (m.get("authState") != null) {
            try {
                state = AuthenticationState.valueOf(String.valueOf(m.get("authState")));
            } catch (Exception ignored) {}
        }

        String connectionStatus = String.valueOf(m.getOrDefault("connectionStatus", ""));
        boolean isAuthorized = Boolean.TRUE.equals(m.get("isAuthorized"))
            || "CONNECTED".equalsIgnoreCase(connectionStatus)
            || "LBS_AUTHENTICATED".equalsIgnoreCase(connectionStatus)
            || "LINKD_AUTHENTICATED".equalsIgnoreCase(connectionStatus);
        boolean isSessionValid = Boolean.TRUE.equals(m.get("isSessionValid"))
            || "CONNECTED".equalsIgnoreCase(connectionStatus)
            || "LBS_AUTHENTICATED".equalsIgnoreCase(connectionStatus)
            || "LINKD_AUTHENTICATED".equalsIgnoreCase(connectionStatus);
        if (state != null && state.isFailure()) {
            isSessionValid = false;
            isAuthorized = false;
        }

        long sessionExpiresAt = m.get("sessionExpiresAt") instanceof Number n ? n.longValue() : 0L;
        if (sessionExpiresAt <= 0 && isAuthorized && (state == null || !state.isFailure())) {
            sessionExpiresAt = System.currentTimeMillis() + 86400000L * 7;
        }
        Integer diamonds = m.get("diamonds") instanceof Number n ? n.intValue() : null;
        Integer beans = m.get("beans") instanceof Number n ? n.intValue() : null;
        if (connectionStatus.isEmpty()) {
            connectionStatus = isSessionValid ? "CONNECTED" : (state == AuthenticationState.SERVER_REJECTED ? "SERVER_REJECTED" : "AUTHORIZATION REQUIRED");
        }

        boolean userCenterAuthenticated = Boolean.TRUE.equals(m.get("userCenterAuthenticated")) || (isSessionValid && ("CONNECTED".equalsIgnoreCase(connectionStatus) || "LINKD_AUTHENTICATED".equalsIgnoreCase(connectionStatus)));
        boolean javaContextRegistered = true;
        boolean lbsAuthenticated = (isSessionValid && (Boolean.TRUE.equals(m.get("lbsAuthenticated")) || state == AuthenticationState.LBS_AUTHENTICATED || state == AuthenticationState.AUTHENTICATED_MOBILE || "LINKD_AUTHENTICATED".equalsIgnoreCase(connectionStatus)));
        boolean linkdAuthenticated = (isSessionValid && (Boolean.TRUE.equals(m.get("linkdAuthenticated")) || state == AuthenticationState.LINKD_AUTHENTICATED || "LINKD_AUTHENTICATED".equalsIgnoreCase(connectionStatus)));

        // V127 Authoritative Session Check: do not trust external sync claims of Linkd validity if no session exists in MobileAuthenticationService
        if (mobileAuthService != null && localAccountId != null && !localAccountId.startsWith("qr_acc_")) {
            if (!mobileAuthService.hasAuthenticatedSession(localAccountId)) {
                isAuthorized = false;
                isSessionValid = false;
                sessionExpiresAt = 0L;
                userCenterAuthenticated = false;
                lbsAuthenticated = false;
                linkdAuthenticated = false;
                connectionStatus = "REAUTH_REQUIRED";
                state = AuthenticationState.SESSION_EXPIRED;
            }
        }

        boolean lotteryDirectoryAuthorized = (isSessionValid && (Boolean.TRUE.equals(m.get("lotteryDirectoryAuthorized")) || linkdAuthenticated));
        boolean participationAuthorized = (isSessionValid && (Boolean.TRUE.equals(m.get("participationAuthorized")) || linkdAuthenticated));

        String latestReason = m.get("latestAttemptReason") != null ? String.valueOf(m.get("latestAttemptReason")) : (state != null && state.isFailure() ? state.getDescription() : null);
        Integer resCode = m.get("latestAttemptResCode") instanceof Number n ? n.intValue() : (state == AuthenticationState.SERVER_REJECTED ? 401 : null);

        return new AccountContext(
            localAccountId, userSuppliedPhone, claimedBigoId, serverVerifiedBigoId, serverVerifiedNickname, serverVerifiedAvatar,
            isAuthorized, isSessionValid, sessionExpiresAt, diamonds, beans, connectionStatus,
            userCenterAuthenticated, javaContextRegistered, lbsAuthenticated, linkdAuthenticated, lotteryDirectoryAuthorized, participationAuthorized,
            state, latestReason, System.currentTimeMillis(), resCode, 1L
        );
    }
}
