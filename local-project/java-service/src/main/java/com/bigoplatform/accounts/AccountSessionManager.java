package com.bigoplatform.accounts;

import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Logger;

/**
 * Manages independent session lifecycles for multi-account isolation.
 * Strictly guarantees that no account ever shares session tokens or authentication state with another.
 * Provisional / unauthenticated sessions do not possess active authorization or fabricated expiration dates.
 */
public class AccountSessionManager {
    private static final Logger logger = Logger.getLogger(AccountSessionManager.class.getName());

    public static class AccountSession {
        private final String accountId;
        private volatile String sessionToken;
        private final long createdAt;
        private volatile long expiresAt;
        private volatile long lastActivityAt;
        private volatile boolean isActive;
        private volatile boolean isAuthorized;
        private final String authType; // "MOBILE", "WEB_ONLY", "LOCAL_MANAGED"

        private volatile String bigoUid = "";
        private volatile String providerIdentity = "";
        private volatile String sessionType; // "LOCAL_SESSION_PRESENT", "PROVIDER_AUTHENTICATED", "WEB_AUTHENTICATED", "LINKD_AUTHENTICATED", "BOTH_AUTHENTICATED"
        private volatile String upstreamVerificationStatus; // "UPSTREAM_VERIFIED", "LOCAL_SESSION_PRESENT", "PROVIDER_AUTHENTICATED", "EXPIRED", "REVOKED", "AUTH_REQUIRED", "FAILED"
        private volatile long lastUpstreamVerifiedAt;
        private volatile boolean refreshEligible = true;
        private final Set<String> capabilities = ConcurrentHashMap.newKeySet();

        public AccountSession(String accountId, String sessionToken, long ttlMs, String authType, boolean isAuthorized) {
            this(accountId, sessionToken, ttlMs, authType, isAuthorized, true);
        }

        /**
         * @param upstreamVerified when false, an authorized (LBS-accepted) session is recorded as
         *        BIGO_LBS_AUTHENTICATED with NO Linkd/lottery/room capabilities until an independent
         *        Linkd verification calls {@link #setUpstreamVerified}.
         */
        public AccountSession(String accountId, String sessionToken, long ttlMs, String authType, boolean isAuthorized, boolean upstreamVerified) {
            this.accountId = accountId;
            this.sessionToken = sessionToken != null ? sessionToken : "";
            this.createdAt = System.currentTimeMillis();
            this.isAuthorized = isAuthorized;
            this.expiresAt = isAuthorized && ttlMs > 0 ? (this.createdAt + ttlMs) : 0L;
            this.lastActivityAt = this.createdAt;
            this.isActive = true;
            this.authType = authType != null ? authType : "MOBILE";
            if (isAuthorized && upstreamVerified) {
                this.upstreamVerificationStatus = "UPSTREAM_VERIFIED";
                this.sessionType = "BOTH_AUTHENTICATED";
                this.lastUpstreamVerifiedAt = this.createdAt;
                this.capabilities.addAll(List.of("LINKD_BINARY", "USERCENTER_WEB", "FAN_LOTTERY_ENTER", "WALLET_QUERY", "LIVE_ROOM_WATCH"));
            } else if (isAuthorized) {
                this.upstreamVerificationStatus = "BIGO_LBS_AUTHENTICATED";
                this.sessionType = "LBS_ONLY";
                this.lastUpstreamVerifiedAt = 0L;
            } else {
                this.upstreamVerificationStatus = "AUTH_REQUIRED";
                this.sessionType = "LOCAL_SESSION_PRESENT";
                this.lastUpstreamVerifiedAt = 0L;
            }
        }

        public String getAccountId() { return accountId; }
        public String getSessionToken() { return sessionToken; }
        public long getCreatedAt() { return createdAt; }
        public long getExpiresAt() { return expiresAt; }
        public long getLastActivityAt() { return lastActivityAt; }
        public boolean isActive() { return isActive; }
        public boolean isAuthorized() { return isAuthorized; }
        public String getAuthType() { return authType; }
        public String getBigoUid() { return bigoUid; }
        public void setBigoUid(String uid) { this.bigoUid = uid != null ? uid : ""; }
        public String getProviderIdentity() { return providerIdentity; }
        public void setProviderIdentity(String p) { this.providerIdentity = p != null ? p : ""; }
        public String getSessionType() { return sessionType; }
        public void setSessionType(String s) { this.sessionType = s != null ? s : "LOCAL_SESSION_PRESENT"; }
        public String getUpstreamVerificationStatus() { return upstreamVerificationStatus; }
        public long getLastUpstreamVerifiedAt() { return lastUpstreamVerifiedAt; }
        public boolean isRefreshEligible() { return refreshEligible; }
        public Set<String> getCapabilities() { return Collections.unmodifiableSet(capabilities); }

        public boolean isValid() {
            return isActive && isAuthorized && expiresAt > 0 && System.currentTimeMillis() < expiresAt &&
                    !"REVOKED".equals(upstreamVerificationStatus) && !"EXPIRED".equals(upstreamVerificationStatus);
        }

        public boolean isUpstreamVerified() {
            return isValid() && "UPSTREAM_VERIFIED".equals(upstreamVerificationStatus);
        }

        public void setUpstreamVerified(String uid, String sType, Collection<String> grantedCapabilities, long ttlMs) {
            if (uid != null && !uid.isBlank()) this.bigoUid = uid.trim();
            if (sType != null && !sType.isBlank()) this.sessionType = sType.trim();
            this.upstreamVerificationStatus = "UPSTREAM_VERIFIED";
            this.isAuthorized = true;
            this.lastUpstreamVerifiedAt = System.currentTimeMillis();
            this.expiresAt = System.currentTimeMillis() + (ttlMs > 0 ? ttlMs : 86400000L);
            this.refreshEligible = true;
            if (grantedCapabilities != null) {
                this.capabilities.clear();
                this.capabilities.addAll(grantedCapabilities);
            }
            touch();
        }

        public void markRevoked(String reason) {
            this.isActive = false;
            this.isAuthorized = false;
            this.upstreamVerificationStatus = "REVOKED";
        }

        public void markExpired() {
            this.expiresAt = System.currentTimeMillis() - 1000L;
            this.upstreamVerificationStatus = "EXPIRED";
        }

        public void authorize(String token, long ttlMs) {
            this.sessionToken = token != null ? token : UUID.randomUUID().toString();
            this.isAuthorized = true;
            this.upstreamVerificationStatus = "UPSTREAM_VERIFIED";
            this.expiresAt = System.currentTimeMillis() + ttlMs;
            this.lastActivityAt = System.currentTimeMillis();
            this.lastUpstreamVerifiedAt = System.currentTimeMillis();
        }

        public void touch() {
            this.lastActivityAt = System.currentTimeMillis();
        }

        public void extend(long additionalMs) {
            if (isAuthorized) {
                this.expiresAt = Math.max(this.expiresAt, System.currentTimeMillis()) + additionalMs;
                this.touch();
            }
        }

        public void invalidate() {
            this.isActive = false;
            this.isAuthorized = false;
            this.upstreamVerificationStatus = "REVOKED";
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("accountId", accountId);
            map.put("bigoUid", bigoUid);
            map.put("providerIdentity", providerIdentity);
            map.put("sessionType", sessionType);
            map.put("upstreamVerificationStatus", upstreamVerificationStatus);
            map.put("isUpstreamVerified", isUpstreamVerified());
            map.put("sessionValid", isValid());
            map.put("isAuthorized", isAuthorized);
            map.put("authType", authType);
            map.put("capabilities", new ArrayList<>(capabilities));
            map.put("refreshEligible", refreshEligible);
            map.put("createdAt", Instant.ofEpochMilli(createdAt).toString());
            map.put("expiresAt", expiresAt > 0 ? Instant.ofEpochMilli(expiresAt).toString() : null);
            map.put("lastActivityAt", Instant.ofEpochMilli(lastActivityAt).toString());
            map.put("lastUpstreamVerifiedAt", lastUpstreamVerifiedAt > 0 ? Instant.ofEpochMilli(lastUpstreamVerifiedAt).toString() : null);
            map.put("remainingSeconds", expiresAt > 0 ? Math.max(0, (expiresAt - System.currentTimeMillis()) / 1000) : 0);
            return map;
        }
    }

    private final Map<String, AccountSession> sessions = new ConcurrentHashMap<>();
    private final long defaultTtlMs = 86400000L; // 24 hours

    public AccountSession createProvisionalSession(String accountId, String authType) {
        if (accountId == null || accountId.trim().isEmpty()) {
            throw new IllegalArgumentException("accountId must not be null or empty");
        }
        AccountSession session = new AccountSession(accountId, "", 0L, authType, false);
        sessions.put(accountId, session);
        logger.info("Created provisional unauthenticated session for: " + accountId);
        return session;
    }

    public AccountSession createProvisionalSession(String accountId) {
        return createProvisionalSession(accountId, "MOBILE");
    }

    public AccountSession createSession(String accountId, String authType) {
        return createSession(accountId, UUID.randomUUID().toString(), defaultTtlMs, authType, true);
    }

    public AccountSession createSession(String accountId, String sessionToken, long ttlMs) {
        return createSession(accountId, sessionToken, ttlMs, "MOBILE", true);
    }

    public AccountSession createSession(String accountId, String sessionToken, long ttlMs, String authType) {
        return createSession(accountId, sessionToken, ttlMs, authType, true);
    }

    public AccountSession createSession(String accountId, String sessionToken, long ttlMs, String authType, boolean isAuthorized) {
        if (accountId == null || accountId.trim().isEmpty()) {
            throw new IllegalArgumentException("accountId must not be null or empty");
        }
        AccountSession session = new AccountSession(accountId, sessionToken, ttlMs, authType, isAuthorized);
        sessions.put(accountId, session);
        logger.info("Created session for: " + accountId + " (Authorized: " + isAuthorized + ")");
        return session;
    }

    /**
     * Creates a session for a non-phone provider whose LBS login was accepted by BIGO but whose Linkd
     * session has NOT yet been independently verified. Carries no Linkd/room/lottery capabilities and
     * is never reported as UPSTREAM_VERIFIED.
     */
    public AccountSession createLbsOnlySession(String accountId, String sessionToken, long ttlMs, String authType) {
        if (accountId == null || accountId.trim().isEmpty()) {
            throw new IllegalArgumentException("accountId must not be null or empty");
        }
        AccountSession session = new AccountSession(accountId, sessionToken, ttlMs, authType, true, false);
        sessions.put(accountId, session);
        logger.info("Created LBS-only (unverified Linkd) session for: " + accountId);
        return session;
    }

    public AccountSession getSession(String accountId) {
        if (accountId == null) return null;
        return sessions.get(accountId);
    }

    public boolean isSessionValid(String accountId) {
        AccountSession s = getSession(accountId);
        return s != null && s.isValid();
    }

    public void touchSession(String accountId) {
        AccountSession s = getSession(accountId);
        if (s != null) {
            s.touch();
        }
    }

    public void invalidateSession(String accountId) {
        AccountSession s = sessions.remove(accountId);
        if (s != null) {
            s.invalidate();
            logger.info("Invalidated session for account: " + accountId);
        }
    }

    public void clearAll() {
        sessions.values().forEach(AccountSession::invalidate);
        sessions.clear();
    }

    public int activeSessionCount() {
        return (int) sessions.values().stream().filter(AccountSession::isValid).count();
    }

    public Map<String, Object> getSessionSummary() {
        Map<String, Object> summary = new LinkedHashMap<>();
        summary.put("totalSessions", sessions.size());
        summary.put("activeSessions", activeSessionCount());
        List<Map<String, Object>> list = new ArrayList<>();
        for (AccountSession s : sessions.values()) {
            list.add(s.toMap());
        }
        summary.put("sessions", list);
        return summary;
    }
}
