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
            if (path.endsWith("/credential-latch") && mobileAuthService != null) {
                // Release 5: read-only credential-rejection latch view (no secrets). Optional ?accountId=<id>.
                CredentialRejectionLatch latch = mobileAuthService.getCredentialRejectionLatch();
                String latchAccountId = queryParam(exchange, "accountId");
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("success", true);
                if (latchAccountId != null && !latchAccountId.isBlank()) {
                    res.put("account", latch.accountSnapshot(latchAccountId));
                } else {
                    res.putAll(latch.snapshot());
                }
                sendJson(exchange, 200, res);
                return;
            }
            if (path.endsWith("/sms-heal-queue") && mobileAuthService != null) {
                // Release 7 (P4): the automatic SMS-AUTOHEAL feed is disabled. Always empty, never a phone number;
                // credential recovery is owner-initiated, one account at a time (/api/owner-recovery/:accountId/*).
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("success", true);
                res.put("count", 0);
                res.put("accounts", new ArrayList<>());
                res.put("disabled", MobileAuthenticationService.SMS_HEAL_QUEUE_DISABLED);
                sendJson(exchange, 200, res);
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
            if (path.endsWith("/paypwd-status") && mobileAuthService != null) {
                String query = exchange.getRequestURI().getQuery();
                String accountId = null;
                if (query != null) {
                    for (String part : query.split("&")) {
                        int idx = part.indexOf('=');
                        if (idx > 0 && "accountId".equalsIgnoreCase(part.substring(0, idx))) {
                            accountId = java.net.URLDecoder.decode(part.substring(idx + 1), java.nio.charset.StandardCharsets.UTF_8);
                        }
                    }
                }
                Map<String, Object> payRes = mobileAuthService.queryAccountPayPwdStatus(accountId);
                boolean ok = Boolean.TRUE.equals(payRes.get("providerAccepted"));
                sendJson(exchange, ok ? 200 : 502, payRes);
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
                Map<String, Object> prof = new LinkedHashMap<>(mobileAuthService.queryAccountFullProfile(accountId, force));
                Object rcObj = prof.get("resCode");
                int rcVal = (rcObj instanceof Number) ? ((Number) rcObj).intValue() : -1;
                boolean confirmed = "SUCCESS".equals(prof.get("status")) && Boolean.TRUE.equals(prof.get("linkdVerified")) && (rcVal == 200 || rcVal == 0);
                prof.put("providerOutcome", confirmed ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
                prof.put("providerAccepted", confirmed);
                prof.put("verifiedAtUtc", java.time.Instant.now().toString());
                sendJson(exchange, confirmed ? 200 : 502, prof);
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
            int limitNum = (limit != null && limit > 0) ? Math.min(limit, 10000) : total;
            if (page != null || limit != null) {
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

            // Release 7: owner-initiated, single-account credential recovery (called only by Node
            // /api/owner-recovery/:accountId/*, which requires an admin session and an explicit account confirmation).
            // Exactly one accountId per request; the phone is resolved here and never accepted or returned unmasked.
            if (path.endsWith("/owner-recovery-request-otp") || path.endsWith("/owner-recovery-sms-login")
                    || path.endsWith("/owner-password-verify")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                Object rawAccountId = req.get("accountId");
                String accountId = rawAccountId instanceof String s ? s.trim() : "";
                if (accountId.isEmpty() || !isInteractiveFlag(Map.of("interactive", String.valueOf(req.get("ownerInitiated"))))) {
                    Map<String, Object> bad = new LinkedHashMap<>();
                    bad.put("success", false);
                    bad.put("reason", "OWNER_INITIATED_SINGLE_ACCOUNT_REQUIRED");
                    bad.put("message", "Exactly one accountId (string) and ownerInitiated=true are required.");
                    sendJson(exchange, 400, bad);
                    return;
                }
                int businessType = req.get("businessType") instanceof Number n ? n.intValue() : 7;
                int securityUid = 0;
                if (req.get("securityUid") != null) {
                    String sUid = String.valueOf(req.get("securityUid")).trim();
                    if (sUid.matches("^\\d{5,12}$")) {
                        try { securityUid = (int) Long.parseLong(sUid); } catch (Exception ignored) {}
                    }
                }
                Map<String, Object> out;
                if (path.endsWith("/owner-recovery-request-otp")) {
                    out = mobileAuthService.ownerRecoveryRequestOtp(accountId, businessType, securityUid);
                } else if (path.endsWith("/owner-recovery-sms-login")) {
                    String otp = req.get("pinCode") != null ? String.valueOf(req.get("pinCode")) : null;
                    out = mobileAuthService.ownerRecoverySmsLogin(accountId, otp, businessType, securityUid);
                } else {
                    String pwd = req.get("password") != null ? String.valueOf(req.get("password")) : null;
                    out = mobileAuthService.ownerVerifyPassword(accountId, pwd);
                }
                String reason = out.get("reason") != null ? String.valueOf(out.get("reason")) : "";
                int status = "ACCOUNT_BLACKLISTED_OR_BANNED".equals(reason) ? 403
                        : ("INVALID_INPUT".equals(reason) || "INVALID_BUSINESS_TYPE".equals(reason)) ? 400
                        : "NO_PHONE_FOR_ACCOUNT".equals(reason) ? 404
                        : "OPERATION_IN_PROGRESS".equals(reason) ? 409
                        : 200; // provider outcomes (accepted or rejected) are returned with their resCode in the body
                sendJson(exchange, status, out);
                return;
            }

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

            if (path.endsWith("/relogin")) {
                if (mobileAuthService == null) {
                    sendJson(exchange, 503, Map.of("error", "MOBILE_AUTH_SERVICE_UNAVAILABLE"));
                    return;
                }
                Map<String, Object> req = (body != null && !body.isBlank()) ? JsonUtil.parseObject(body) : Collections.emptyMap();
                String accountId = req.get("accountId") != null ? String.valueOf(req.get("accountId")).trim() : "";
                String blockReason = com.bigoplatform.accounts.AccountPolicyGuard.blockReason(accountId);
                if (blockReason != null) {
                    Map<String, Object> blocked = new LinkedHashMap<>();
                    blocked.put("success", false);
                    blocked.put("decision", "PROVIDER_RESTRICTED");
                    blocked.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
                    blocked.put("message", blockReason);
                    sendJson(exchange, 403, blocked);
                    return;
                }
                String phoneNumber = req.get("phoneNumber") != null ? String.valueOf(req.get("phoneNumber")) : null;
                String password = req.get("password") != null ? String.valueOf(req.get("password")) : null;
                // Release 5: automated unless the caller explicitly flags an owner-initiated interactive relogin.
                sendJson(exchange, 200, mobileAuthService.reloginExistingAccount(accountId, phoneNumber, password, isInteractiveFlag(req)));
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

                // Release 5: only an explicit {"interactive": true} (Node operator routes /api/accounts/phone-login and
                // /api/accounts/mobile-login) may bypass, and on a real BIGO success clear, the credential latch.
                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.authenticateMobile(
                        countryCode, phoneNumber, password, verificationCode, expectedBigoId, isInteractiveFlag(req)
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
                Map<String, Object> sResp = new LinkedHashMap<>(result.toMap());
                boolean confirmed = result.success && (result.resCode == 200 || result.resCode == 0);
                sResp.put("providerOutcome", confirmed ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
                sResp.put("providerAccepted", confirmed);
                sResp.put("verifiedAtUtc", java.time.Instant.now().toString());
                sendJson(exchange, result.success ? 200 : 502, sResp);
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
                String accountId = req.get("accountId") != null ? String.valueOf(req.get("accountId")).trim() : "";
                String countryCode = String.valueOf(req.getOrDefault("countryCode", "961"));
                String phoneNumber = String.valueOf(req.getOrDefault("phoneNumber", ""));
                String cleanCc = countryCode.replaceAll("[^0-9]", "");
                String cleanPhone = phoneNumber.replaceAll("[^0-9]", "");
                String derivedId = (cleanPhone.length() >= 4) ? ("local_acc_" + cleanCc + "_" + cleanPhone.substring(cleanPhone.length() - 4)) : "";
                String fpBlock = !accountId.isEmpty() ? com.bigoplatform.accounts.AccountPolicyGuard.blockReason(accountId) : null;
                if (fpBlock == null && !derivedId.isEmpty()) fpBlock = com.bigoplatform.accounts.AccountPolicyGuard.blockReason(derivedId);
                if (fpBlock != null) {
                    Map<String, Object> blocked = new LinkedHashMap<>();
                    blocked.put("success", false);
                    blocked.put("providerOutcome", "PROVIDER_REJECTED");
                    blocked.put("providerAccepted", false);
                    blocked.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
                    blocked.put("message", fpBlock);
                    blocked.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, 403, blocked);
                    return;
                }
                byte businessType = (byte) 9;
                MobileLinkdClient.SmsPinRequestResult result = mobileAuthService.requestSmsCode(countryCode, phoneNumber, businessType, 0);
                Map<String, Object> resp = new java.util.LinkedHashMap<>(result.toMap());
                boolean confirmed = result.success && (result.resCode == 200 || result.resCode == 0);
                resp.put("flow", "FORGOT_PASSWORD");
                resp.put("businessType", 9);
                resp.put("providerOutcome", confirmed ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
                resp.put("providerAccepted", confirmed);
                resp.put("verifiedAtUtc", java.time.Instant.now().toString());
                // FIX: `result.smsDispatched` is intentionally NEVER set true anywhere in MobileLinkdClient
                // (handset delivery can never be independently confirmed), so keying this message off it
                // always produced the false "BIGO did not dispatch the SMS... do NOT proceed" text even on a
                // genuine PROVIDER_REQUEST_ACCEPTED success. Key off providerRequestAccepted instead, which is
                // only true when BIGO LBS genuinely accepted PGetPINCode and initiated a new SMS.
                resp.put("note", result.providerRequestAccepted
                        ? "BIGO accepted the password-reset SMS OTP request (delivery to handset is not independently confirmable). Enter the 6-digit code to continue."
                        : "BIGO did not dispatch the SMS OTP for password reset (dispatchStatus=" + result.dispatchStatus + "). " +
                          "Do NOT proceed as if OTP was sent. Recovery: Use the official BIGO LIVE app to reset your password.");
                sendJson(exchange, result.success ? 200 : 502, resp);
                return;
            }

            // V120: Direct Password Update / Change endpoint.
            // SECURITY INVARIANT (fixed): a password change must ALWAYS be backed by either
            // (a) a currentPassword that gets live-verified against BIGO via executeAuthenticatedPasswordChange,
            // or (b) a provider-confirmed SMS OTP (not implemented upstream yet; see
            // MobileAuthenticationService.changeAccountPassword, which fails closed with PASSWORD_CHANGE_OTP_REQUIRED).
            // It must never be reachable with NEITHER supplied. The old comment here ("Completely bypasses SMS
            // OTP requirements! Allows immediate direct password change & validation.") described a real historical
            // bug and is removed; the explicit guard below now rejects the no-currentPassword/no-OTP case directly
            // at the dispatcher instead of relying on changeAccountPassword's internal fallthrough to fail closed.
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

                boolean ownerAuthorized = Boolean.TRUE.equals(req.get("ownerAuthorized"))
                        || "true".equalsIgnoreCase(String.valueOf(req.get("ownerAuthorized")));
                if (!accountId.isEmpty() && currentPassword != null && !currentPassword.isBlank()) {
                    Map<String, Object> updRes = mobileAuthService.executeAuthenticatedPasswordChange(
                            accountId, currentPassword, newPassword.trim(), ownerAuthorized);
                    int status = Boolean.TRUE.equals(updRes.get("providerAccepted"))
                            ? 200
                            : ("OWNER_AUTHORIZATION_REQUIRED".equals(updRes.get("reason")) || "ACCOUNT_BLACKLISTED_OR_BANNED".equals(updRes.get("reason")) ? 403 : 502);
                    sendJson(exchange, status, updRes);
                    return;
                }

                // SECURITY GUARD: no verified currentPassword was supplied, and no provider-confirmed SMS OTP
                // flow exists for this endpoint today. Reject explicitly instead of falling through to any
                // path that could change account credentials without proof of ownership.
                if (!accountId.isEmpty()) {
                    Map<String, Object> resp = new java.util.LinkedHashMap<>();
                    resp.put("success", false);
                    resp.put("accountId", accountId);
                    resp.put("providerOutcome", "REQUIRES_VERIFIED_CREDENTIAL");
                    resp.put("providerAccepted", false);
                    resp.put("message", "Password change requires either a verified currentPassword (live-checked against BIGO) "
                            + "or a provider-confirmed SMS OTP. Neither was supplied for account " + accountId + ".");
                    resp.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, 400, resp);
                    return;
                }

                // Never claim upstream BIGO password change succeeded by merely calling authenticateMobile
                if (!phoneNumber.isEmpty()) {
                    Map<String, Object> resp = new java.util.LinkedHashMap<>();
                    resp.put("success", false);
                    resp.put("providerAccepted", false);
                    resp.put("providerOutcome", "NOT_SUPPORTED");
                    resp.put("status", "UNSUPPORTED_UPSTREAM_OPERATION");
                    resp.put("message", "Direct upstream BIGO password change by phone number is not supported via login probe. Use official BIGO LIVE app or authorized OTP password reset.");
                    resp.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, 501, resp);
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
                if (businessType != 7 && businessType != 8) {
                    Map<String, Object> badBt = new LinkedHashMap<>();
                    badBt.put("success", false);
                    badBt.put("providerOutcome", "NOT_TESTED");
                    badBt.put("error", "INVALID_BUSINESS_TYPE_FOR_ROUTE");
                    badBt.put("message", "/sms-request only accepts businessType=7 (LOGIN_SMS) or businessType=8 (SECOND_AUTH_421_SMS). Use /signup-request-sms for businessType=1 or /forgot-password for businessType=9.");
                    sendJson(exchange, 400, badBt);
                    return;
                }
                int securityUid = 0;
                if (req.get("securityUid") != null) {
                    String sUid = String.valueOf(req.get("securityUid")).trim();
                    if (sUid.matches("^\\d{5,12}$")) {
                        try { securityUid = (int) Long.parseLong(sUid); } catch (Exception ignored) {}
                    }
                }
                String reqAccId = req.get("accountId") != null ? String.valueOf(req.get("accountId")).trim() : "";
                String sCc = countryCode.replaceAll("[^0-9]", "");
                String sPh = phoneNumber.replaceAll("[^0-9]", "");
                String sDerived = (sPh.length() >= 4) ? ("local_acc_" + sCc + "_" + sPh.substring(sPh.length() - 4)) : "";
                String smsBlock = !reqAccId.isEmpty() ? com.bigoplatform.accounts.AccountPolicyGuard.blockReason(reqAccId) : null;
                if (smsBlock == null && !sDerived.isEmpty()) smsBlock = com.bigoplatform.accounts.AccountPolicyGuard.blockReason(sDerived);
                if (smsBlock != null) {
                    Map<String, Object> blocked = new LinkedHashMap<>();
                    blocked.put("success", false);
                    blocked.put("providerOutcome", "PROVIDER_REJECTED");
                    blocked.put("providerAccepted", false);
                    blocked.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
                    blocked.put("message", smsBlock);
                    blocked.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, 403, blocked);
                    return;
                }
                MobileLinkdClient.SmsPinRequestResult result = mobileAuthService.requestSmsCode(countryCode, phoneNumber, businessType, securityUid);
                Map<String, Object> sResp = new LinkedHashMap<>(result.toMap());
                boolean confirmed = result.success && (result.resCode == 200 || result.resCode == 0);
                sResp.put("providerOutcome", confirmed ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
                sResp.put("providerAccepted", confirmed);
                sResp.put("verifiedAtUtc", java.time.Instant.now().toString());
                sendJson(exchange, result.success ? 200 : 502, sResp);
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
                if (result != null && result.success && result.localAccountId != null) {
                    mobileAuthService.clearSmsHealNeeded(result.localAccountId);
                }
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
                String recBlockReason = com.bigoplatform.accounts.AccountPolicyGuard.blockReason(accountId);
                if (recBlockReason != null) {
                    Map<String, Object> blocked = new LinkedHashMap<>();
                    blocked.put("success", false);
                    blocked.put("providerOutcome", "PROVIDER_REJECTED");
                    blocked.put("providerAccepted", false);
                    blocked.put("decision", "PROVIDER_RESTRICTED");
                    blocked.put("reason", "ACCOUNT_BLACKLISTED_OR_BANNED");
                    blocked.put("message", recBlockReason);
                    blocked.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, 403, blocked);
                    return;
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
                        resp.put("providerOutcome", "PROVIDER_CONFIRMED");
                        resp.put("providerAccepted", true);
                        resp.put("verifiedAtUtc", java.time.Instant.now().toString());
                        resp.put("message", "Verified and recovered active Linkd session via persisted LBS session token (zero LBS re-login cooldown).");
                        if (ctx != null) resp.put("account", ctx.toMap());
                        sendJson(exchange, 200, resp);
                        return;
                    }
                }
                MobileAuthenticationService.MobileAuthResult result = mobileAuthService.reconnectAccount(accountId);
                Map<String, Object> recMap = new LinkedHashMap<>(result.toMap());
                recMap.put("providerOutcome", result.success ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
                recMap.put("providerAccepted", result.success);
                recMap.put("verifiedAtUtc", java.time.Instant.now().toString());
                sendJson(exchange, result.success ? 200 : 502, recMap);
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
                if (result != null && "EMERGENCY_PAUSE".equals(result.failureReason)) {
                    sendJson(exchange, 423, Map.of("status", "BLOCKED", "reason", "EMERGENCY_PAUSE",
                            "providerOutcome", "NOT_ATTEMPTED", "providerAccepted", false));
                    return;
                }
                if (result != null) {
                    boolean walletConfirmed = result.success && (result.resCode == 200 || result.resCode == 0);
                    Map<String, Object> res = new LinkedHashMap<>();
                    res.put("status", walletConfirmed ? "SUCCESS" : "ERROR");
                    res.put("providerOutcome", walletConfirmed ? "PROVIDER_CONFIRMED" : "PROVIDER_REJECTED");
                    res.put("providerAccepted", walletConfirmed);
                    res.put("diamonds", result.diamonds);
                    res.put("beans", result.beans);
                    res.put("vipDiamonds", result.vipDiamonds);
                    res.put("resCode", result.resCode);
                    res.put("evidence", result.evidence);
                    res.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, walletConfirmed ? 200 : 502, res);
                } else {
                    Map<String, Object> err = new LinkedHashMap<>();
                    err.put("status", "ERROR");
                    err.put("providerOutcome", "PROVIDER_REJECTED");
                    err.put("providerAccepted", false);
                    err.put("message", "Unable to query wallet over Linkd");
                    err.put("verifiedAtUtc", java.time.Instant.now().toString());
                    sendJson(exchange, 502, err);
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
                // R9.2: REPORT-ONLY. This endpoint previously removed every account without an
                // active LBS session permanently — while the emergency pause is active that is every
                // account. Deletion is a destructive data operation that requires separate owner
                // approval, so this now only reports candidates and never removes anything.
                List<String> candidateList = new ArrayList<>();
                Set<String> activeIds = mobileAuthService != null ? mobileAuthService.getActiveLbsAccountIds() : Collections.emptySet();
                for (AccountContext ctx : new ArrayList<>(coordinator.getAllAccounts())) {
                    String accId = ctx.getLocalAccountId() != null ? ctx.getLocalAccountId() : ctx.getAccountId();
                    if (!activeIds.contains(accId)) {
                        candidateList.add(accId);
                    }
                }
                Map<String, Object> res = new LinkedHashMap<>();
                res.put("status", "SUCCESS");
                res.put("mode", "REPORT_ONLY");
                res.put("removedCount", 0);
                res.put("removedAccounts", Collections.emptyList());
                res.put("candidateCount", candidateList.size());
                res.put("candidateAccounts", candidateList);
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

    /** Release 5: true only for a JSON boolean true or the string "true" in the "interactive" field. */
    public static boolean isInteractiveFlag(Map<String, Object> req) {
        if (req == null) return false;
        Object v = req.get("interactive");
        return Boolean.TRUE.equals(v) || (v instanceof String sv && "true".equalsIgnoreCase(sv.trim()));
    }

    private static String queryParam(HttpExchange exchange, String name) {
        String query = exchange.getRequestURI().getRawQuery();
        if (query == null || query.isBlank()) return null;
        for (String part : query.split("&")) {
            int eq = part.indexOf('=');
            if (eq > 0 && name.equals(part.substring(0, eq))) {
                return java.net.URLDecoder.decode(part.substring(eq + 1), java.nio.charset.StandardCharsets.UTF_8);
            }
        }
        return null;
    }
}
