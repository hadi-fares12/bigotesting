package com.bigoplatform.accounts;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Isolated context for each connected BIGO account.
 * Secrets/passwords are never stored or logged here.
 * 
 * V38 Canonical Architecture: Strict separation of four independent concerns:
 * 1. Historical Identity:
 *    - localAccountId
 *    - userSuppliedPhone
 *    - claimedBigoId
 *    - serverVerifiedBigoId (preserved once authoritatively confirmed)
 *    - serverVerifiedNickname
 *    - serverVerifiedAvatar
 *    - isIdentityVerified
 *    - historicalAuthSuccess
 * 2. Latest Attempt:
 *    - latestAttemptState (e.g. SERVER_REJECTED, LBS_AUTHENTICATED, etc.)
 *    - latestAttemptReason
 *    - latestAttemptAt
 *    - latestAttemptResCode
 * 3. Active Session Validity:
 *    - isAuthorized
 *    - isSessionValid (strictly false if unauthenticated, rejected, or expired)
 *    - sessionExpiresAt (0 when unauthenticated; no fabricated external timestamps)
 * 4. Active Service Authorizations:
 *    - lbsAuthenticated
 *    - linkdAuthenticated
 *    - userCenterAuthenticated
 *    - lotteryDirectoryAuthorized
 *    - participationAuthorized
 * 
 * All status strings and booleans are derived dynamically from this canonical state,
 * eliminating contradictory combinations.
 */
public class AccountContext {
    // 1. Historical Identity
    private final String localAccountId;
    private final String userSuppliedPhone;
    private final String claimedBigoId;
    private final String serverVerifiedBigoId;
    private final String serverVerifiedNickname;
    private final String serverVerifiedAvatar;
    private final boolean isIdentityVerified;
    private final boolean historicalAuthSuccess;

    // 2. Active Session Validity & Balances
    private final boolean isAuthorized;
    private final boolean isSessionValid;
    private final long sessionExpiresAt;
    private final Integer diamonds;
    private final Integer beans;
    private final String connectionStatus;

    // 3. Active Upstream Service Authorizations
    private final boolean userCenterAuthenticated;
    private final boolean javaContextRegistered;
    private final boolean lbsAuthenticated;
    private final boolean linkdAuthenticated;
    private final boolean lotteryDirectoryAuthorized;
    private final boolean participationAuthorized;

    // 4. Latest Authentication Attempt (Audit & Attempt State)
    private final AuthenticationState latestAttemptState;
    private final AuthenticationState explicitAuthState;
    private final String latestAttemptReason;
    private final long latestAttemptAt;
    private final Integer latestAttemptResCode;
    private final long version;

    public AccountContext(String accountId, String bigoId, String nickname, String avatarUrl, boolean isAuthorized, boolean isSessionValid, long sessionExpiresAt, Integer diamonds, Integer beans) {
        this(accountId, bigoId, nickname, avatarUrl, isAuthorized, isSessionValid, sessionExpiresAt, diamonds, beans,
             isSessionValid ? "CONNECTED" : (isAuthorized ? "SESSION EXPIRED" : "AUTHORIZATION REQUIRED"));
    }

    public AccountContext(String accountId, String bigoId, String nickname, String avatarUrl, boolean isAuthorized, boolean isSessionValid, long sessionExpiresAt, Integer diamonds, Integer beans, String connectionStatus) {
        this(accountId, bigoId, nickname, avatarUrl, isAuthorized, isSessionValid, sessionExpiresAt, diamonds, beans, connectionStatus,
             isSessionValid, // userCenterAuthenticated
             true,           // javaContextRegistered
             false,          // mobileSessionAuthenticated
             false,          // lotteryDirectoryAuthorized
             false           // participationAuthorized
        );
    }

    public AccountContext(
            String accountId,
            String bigoId,
            String nickname,
            String avatarUrl,
            boolean isAuthorized,
            boolean isSessionValid,
            long sessionExpiresAt,
            Integer diamonds,
            Integer beans,
            String connectionStatus,
            boolean userCenterAuthenticated,
            boolean javaContextRegistered,
            boolean mobileSessionAuthenticated,
            boolean lotteryDirectoryAuthorized,
            boolean participationAuthorized) {
        this(
            accountId,
            "", // userSuppliedPhone
            bigoId, // claimedBigoId
            (userCenterAuthenticated || mobileSessionAuthenticated) ? bigoId : null, // serverVerifiedBigoId
            (userCenterAuthenticated || mobileSessionAuthenticated) ? nickname : null, // serverVerifiedNickname
            (userCenterAuthenticated || mobileSessionAuthenticated) ? avatarUrl : null, // serverVerifiedAvatar
            isAuthorized,
            isSessionValid,
            sessionExpiresAt,
            diamonds,
            beans,
            connectionStatus,
            userCenterAuthenticated,
            javaContextRegistered,
            mobileSessionAuthenticated,
            lotteryDirectoryAuthorized,
            participationAuthorized,
            null
        );
    }

    public AccountContext(
            String localAccountId,
            String userSuppliedPhone,
            String claimedBigoId,
            String serverVerifiedBigoId,
            String serverVerifiedNickname,
            String serverVerifiedAvatar,
            boolean isAuthorized,
            boolean isSessionValid,
            long sessionExpiresAt,
            Integer diamonds,
            Integer beans,
            String connectionStatus,
            boolean userCenterAuthenticated,
            boolean javaContextRegistered,
            boolean mobileSessionAuthenticated,
            boolean lotteryDirectoryAuthorized,
            boolean participationAuthorized,
            AuthenticationState explicitAuthState) {
        this(
            localAccountId,
            userSuppliedPhone,
            claimedBigoId,
            serverVerifiedBigoId,
            serverVerifiedNickname,
            serverVerifiedAvatar,
            isAuthorized,
            isSessionValid,
            sessionExpiresAt,
            diamonds,
            beans,
            connectionStatus,
            userCenterAuthenticated,
            javaContextRegistered,
            // If explicitAuthState is a failure, mobile session is NOT authenticated
            // V130: PASSWORD_REJECTED / SESSION_RESTORED are session-only outcomes, not
            // failures (see AuthenticationState.isFailure()), so the live session survives.
            (explicitAuthState == null || !explicitAuthState.isFailure()) && (explicitAuthState == AuthenticationState.LBS_AUTHENTICATED || explicitAuthState == AuthenticationState.LINKD_AUTHENTICATED || explicitAuthState == AuthenticationState.AUTHENTICATED_MOBILE || explicitAuthState == AuthenticationState.PASSWORD_REJECTED || explicitAuthState == AuthenticationState.SESSION_RESTORED || mobileSessionAuthenticated),
            (explicitAuthState == null || !explicitAuthState.isFailure()) && (explicitAuthState == AuthenticationState.LINKD_AUTHENTICATED || explicitAuthState == AuthenticationState.AUTHENTICATED_MOBILE || explicitAuthState == AuthenticationState.PASSWORD_REJECTED || explicitAuthState == AuthenticationState.SESSION_RESTORED),
            lotteryDirectoryAuthorized,
            participationAuthorized,
            explicitAuthState
        );
    }

    public AccountContext(
            String localAccountId,
            String userSuppliedPhone,
            String claimedBigoId,
            String serverVerifiedBigoId,
            String serverVerifiedNickname,
            String serverVerifiedAvatar,
            boolean isAuthorized,
            boolean isSessionValid,
            long sessionExpiresAt,
            Integer diamonds,
            Integer beans,
            String connectionStatus,
            boolean userCenterAuthenticated,
            boolean javaContextRegistered,
            boolean lbsAuthenticated,
            boolean linkdAuthenticated,
            boolean lotteryDirectoryAuthorized,
            boolean participationAuthorized,
            AuthenticationState explicitAuthState) {
        this(
            localAccountId,
            userSuppliedPhone,
            claimedBigoId,
            serverVerifiedBigoId,
            serverVerifiedNickname,
            serverVerifiedAvatar,
            isAuthorized,
            isSessionValid,
            sessionExpiresAt,
            diamonds,
            beans,
            connectionStatus,
            userCenterAuthenticated,
            javaContextRegistered,
            lbsAuthenticated,
            linkdAuthenticated,
            lotteryDirectoryAuthorized,
            participationAuthorized,
            explicitAuthState,
            explicitAuthState != null && explicitAuthState.isFailure() ? explicitAuthState.getDescription() : null,
            System.currentTimeMillis(),
            (explicitAuthState == AuthenticationState.SERVER_REJECTED ? 401 : null),
            1L
        );
    }

    public AccountContext(
            String localAccountId,
            String userSuppliedPhone,
            String claimedBigoId,
            String serverVerifiedBigoId,
            String serverVerifiedNickname,
            String serverVerifiedAvatar,
            boolean isAuthorized,
            boolean isSessionValid,
            long sessionExpiresAt,
            Integer diamonds,
            Integer beans,
            String connectionStatus,
            boolean userCenterAuthenticated,
            boolean javaContextRegistered,
            boolean lbsAuthenticated,
            boolean linkdAuthenticated,
            boolean lotteryDirectoryAuthorized,
            boolean participationAuthorized,
            AuthenticationState latestAttemptState,
            String latestAttemptReason,
            long latestAttemptAt,
            Integer latestAttemptResCode,
            long version) {

        this.localAccountId = localAccountId != null ? localAccountId : "";
        this.userSuppliedPhone = userSuppliedPhone != null ? userSuppliedPhone : "";
        this.claimedBigoId = claimedBigoId != null ? claimedBigoId : "";
        this.serverVerifiedBigoId = (serverVerifiedBigoId != null && !serverVerifiedBigoId.trim().isEmpty()) ? serverVerifiedBigoId : null;
        this.serverVerifiedNickname = (serverVerifiedNickname != null && !serverVerifiedNickname.trim().isEmpty()) ? serverVerifiedNickname : null;
        this.serverVerifiedAvatar = (serverVerifiedAvatar != null && !serverVerifiedAvatar.trim().isEmpty()) ? serverVerifiedAvatar : null;
        this.isIdentityVerified = (this.serverVerifiedBigoId != null);
        this.historicalAuthSuccess = this.isIdentityVerified;

        this.explicitAuthState = latestAttemptState;
        this.latestAttemptState = latestAttemptState;
        this.latestAttemptReason = latestAttemptReason;
        this.latestAttemptAt = latestAttemptAt > 0 ? latestAttemptAt : System.currentTimeMillis();
        this.latestAttemptResCode = latestAttemptResCode;
        this.version = version > 0 ? version : 1L;

        // V38 Invariant: If latest attempt is a failure and no valid session was explicitly preserved, session is invalid
        boolean effectiveSessionValid = isSessionValid && (sessionExpiresAt <= 0 || System.currentTimeMillis() < sessionExpiresAt);
        if (latestAttemptState != null && latestAttemptState.isFailure()) {
            // A rejected attempt does not permit active session validity unless caller explicitly preserved an active valid session
            if (!isSessionValid) {
                effectiveSessionValid = false;
            }
        }

        this.isAuthorized = effectiveSessionValid && isAuthorized;
        this.isSessionValid = effectiveSessionValid;
        this.sessionExpiresAt = effectiveSessionValid ? Math.max(0L, sessionExpiresAt) : 0L;
        // V55.2 Explicit 3-state wallet verification:
        // Preserves verified null when no wallet response exists; never defaults to zero
        this.diamonds = diamonds != null ? Math.max(0, diamonds) : null;
        this.beans = beans != null ? Math.max(0, beans) : null;

        // Active service authorizations require active valid session
        if (effectiveSessionValid) {
            this.userCenterAuthenticated = userCenterAuthenticated;
            this.lbsAuthenticated = lbsAuthenticated || linkdAuthenticated;
            this.linkdAuthenticated = linkdAuthenticated;
            this.lotteryDirectoryAuthorized = lotteryDirectoryAuthorized;
            this.participationAuthorized = participationAuthorized;
        } else {
            this.userCenterAuthenticated = false;
            this.lbsAuthenticated = false;
            this.linkdAuthenticated = false;
            this.lotteryDirectoryAuthorized = false;
            this.participationAuthorized = false;
        }

        this.javaContextRegistered = javaContextRegistered;

        // Determine derived connection status
        if (connectionStatus != null && !connectionStatus.isEmpty() && !"CONNECTED".equalsIgnoreCase(connectionStatus) && !"AUTHORIZATION REQUIRED".equalsIgnoreCase(connectionStatus)) {
            this.connectionStatus = connectionStatus;
        } else if (effectiveSessionValid) {
            this.connectionStatus = linkdAuthenticated ? "LINKD_AUTHENTICATED" : (lbsAuthenticated ? "LBS_AUTHENTICATED" : "CONNECTED");
        } else if (latestAttemptState == AuthenticationState.SERVER_REJECTED) {
            this.connectionStatus = "SERVER_REJECTED";
        } else if (latestAttemptState == AuthenticationState.SESSION_EXPIRED || (sessionExpiresAt > 0 && System.currentTimeMillis() >= sessionExpiresAt)) {
            this.connectionStatus = "SESSION_EXPIRED";
        } else {
            this.connectionStatus = "AUTHORIZATION REQUIRED";
        }
    }

    public String getLocalAccountId() { return localAccountId; }
    public String getAccountId() { return localAccountId; }
    public String getUserSuppliedPhone() { return userSuppliedPhone; }
    public String getClaimedBigoId() { return claimedBigoId; }
    public String getServerVerifiedBigoId() { return serverVerifiedBigoId; }
    public String getServerVerifiedNickname() { return serverVerifiedNickname; }
    public String getServerVerifiedAvatar() { return serverVerifiedAvatar; }
    public boolean isIdentityVerified() { return isIdentityVerified; }
    public boolean hasHistoricalAuthSuccess() { return historicalAuthSuccess; }

    public String getBigoId() {
        return isIdentityVerified ? serverVerifiedBigoId : claimedBigoId;
    }

    public String getNickname() {
        return isIdentityVerified && serverVerifiedNickname != null ? serverVerifiedNickname : "";
    }

    public String getDisplayName() {
        if (isIdentityVerified && serverVerifiedNickname != null && !serverVerifiedNickname.isEmpty()) {
            return serverVerifiedNickname;
        }
        if (claimedBigoId != null && !claimedBigoId.isEmpty()) {
            return "@" + claimedBigoId + " (Provisional)";
        }
        return "Unverified Account (" + (userSuppliedPhone.isEmpty() ? localAccountId : userSuppliedPhone) + ")";
    }

    public String getAvatarUrl() {
        return isIdentityVerified && serverVerifiedAvatar != null ? serverVerifiedAvatar : "";
    }

    public String getCountry() {
        if (userSuppliedPhone != null && userSuppliedPhone.startsWith("+961")) {
            return "LB";
        }
        return "UNKNOWN";
    }

    public int getAccountLevel() {
        return 1;
    }

    public long getProfileUpdatedAt() {
        return latestAttemptAt > 0 ? latestAttemptAt : System.currentTimeMillis();
    }

    public boolean isAuthorized() { return isAuthorized; }
    public boolean isSessionValid() { return isSessionValid && (sessionExpiresAt <= 0 || System.currentTimeMillis() < sessionExpiresAt); }
    public long getSessionExpiresAt() { return sessionExpiresAt; }


    public String getConnectionStatus() {
        SessionVerificationRegistry.Record vr = getSessionVerification();
        if (vr != null) {
            if (vr.state == SessionVerificationRegistry.State.RESTORED_UNVERIFIED) return "SESSION_RESTORED_UNVERIFIED";
            if (vr.state == SessionVerificationRegistry.State.KICKED
                    || vr.state == SessionVerificationRegistry.State.LOGIN_REJECTED
                    || vr.state == SessionVerificationRegistry.State.LOGIN_ACK_TIMEOUT) {
                return "DISCONNECTED_BY_PROVIDER";
            }
        }
        return connectionStatus;
    }

    /**
     * Mobile connection status derived strictly from current canonical state.
     * Can NEVER return MOBILE_AUTHENTICATED or LBS_AUTHENTICATED if lbsAuthenticated/linkdAuthenticated are false.
     */
    public String getMobileConnectionStatus() {
        if (isSessionValid()) {
            if (linkdAuthenticated) return "MOBILE_AUTHENTICATED";
            if (lbsAuthenticated) return "LBS_AUTHENTICATED";
        }
        if (latestAttemptState == AuthenticationState.VERIFICATION_REQUIRED || (latestAttemptResCode != null && latestAttemptResCode == 421)) {
            return "SECOND_AUTH_REQUIRED";
        }
        if (latestAttemptState == AuthenticationState.SERVER_REJECTED) {
            return "SERVER_REJECTED";
        }
        if (latestAttemptState == AuthenticationState.SESSION_EXPIRED || (sessionExpiresAt > 0 && System.currentTimeMillis() >= sessionExpiresAt)) {
            return "SESSION_EXPIRED";
        }
        if (latestAttemptState == AuthenticationState.AUTHENTICATION_FAILED) {
            return "AUTHENTICATION_FAILED";
        }
        return "UNATTESTED_TEE_REQUIRED";
    }

    public String getWebConnectionStatus() {
        return (userCenterAuthenticated && isSessionValid()) ? "WEB_USERCENTER_AUTHENTICATED" : "UNAUTHENTICATED";
    }

    /**
     * Authoritative authState:
     * Reflects active session state if valid, or latest attempt failure if unauthenticated/rejected.
     */
    public AuthenticationState getAuthState() {
        if (isSessionValid()) {
            if (explicitAuthState != null && explicitAuthState.isAuthorized()) return explicitAuthState;
            if (linkdAuthenticated) return AuthenticationState.LINKD_AUTHENTICATED;
            if (lbsAuthenticated) return AuthenticationState.LBS_AUTHENTICATED;
            if (userCenterAuthenticated) return AuthenticationState.AUTHENTICATED_WEB_ONLY;
            return AuthenticationState.AUTHENTICATED_MOBILE;
        }
        if (sessionExpiresAt > 0 && System.currentTimeMillis() >= sessionExpiresAt) {
            return AuthenticationState.SESSION_EXPIRED;
        }
        if (latestAttemptState != null) {
            return latestAttemptState;
        }
        if (explicitAuthState != null) {
            return explicitAuthState;
        }
        return AuthenticationState.NOT_AUTHENTICATED;
    }

    public boolean isUserCenterAuthenticated() { return userCenterAuthenticated && isSessionValid(); }
    public boolean isJavaContextRegistered() { return javaContextRegistered; }
    public boolean isLbsAuthenticated() { return lbsAuthenticated && isSessionValid(); }
    /**
     * Internal GATING check only: has the provider affirmatively disproven this session (kick, rejected
     * login, or an unacknowledged login attempt)? This deliberately excludes RESTORED_UNVERIFIED -
     * a vaulted session nobody has re-checked with BIGO yet is an absence of evidence, not negative evidence,
     * and must NOT flip capability flags such as isLinkdAuthenticated()/isLotteryDirectoryAuthorized()/
     * isParticipationAuthorized() to false. Those flags gate whether the Node AutoRelogin worker
     * (backend/src/services/autoRelogin.ts: needsRelogin() -> `if (!j.linkdAuthenticated) return true;`)
     * attempts a real re-login against BIGO; flipping them for every RESTORED_UNVERIFIED account on
     * restart would trigger a bulk re-login storm against BIGO for accounts whose vaulted sessions are
     * most likely still perfectly valid. The honest "not re-verified since restart" distinction belongs
     * only in the user-facing/DISPLAY paths (getConnectionStatus, getAuthenticationSessionStatus,
     * getLinkdConnectionStatus, getDrawParticipationStatus, getLinkdGatewayStatus, toMap's evidence
     * fields), which all consult SessionVerificationRegistry directly and already report
     * RESTORED_UNVERIFIED/SESSION_RESTORED_UNVERIFIED/NOT_CONNECTED_SINCE_RESTART rather than VERIFIED
     * or CONNECTED_VERIFIED - see SessionIntegrityRegressionTest.
     */
    private boolean isLinkdDisprovenByRegistry() {
        SessionVerificationRegistry.Record r = getSessionVerification();
        if (r == null) return false;
        return r.state == SessionVerificationRegistry.State.KICKED
                || r.state == SessionVerificationRegistry.State.LOGIN_REJECTED
                || r.state == SessionVerificationRegistry.State.LOGIN_ACK_TIMEOUT;
    }

    public boolean isLinkdAuthenticated() { return linkdAuthenticated && isSessionValid() && !isLinkdDisprovenByRegistry(); }
    public boolean isMobileSessionAuthenticated() { return (lbsAuthenticated || isLinkdAuthenticated()) && isSessionValid(); }
    public boolean isLotteryDirectoryAuthorized() { return lotteryDirectoryAuthorized && isSessionValid() && !isLinkdDisprovenByRegistry(); }
    public boolean isParticipationAuthorized() { return participationAuthorized && isSessionValid() && !isLinkdDisprovenByRegistry(); }

    /** Provider evidence gathered in this process for this account's uid (null = none recorded). */
    public SessionVerificationRegistry.Record getSessionVerification() {
        String uid = (serverVerifiedBigoId != null && !serverVerifiedBigoId.isBlank()) ? serverVerifiedBigoId : claimedBigoId;
        return SessionVerificationRegistry.get(uid);
    }

    private boolean isRestoredUnverified() {
        SessionVerificationRegistry.Record r = getSessionVerification();
        return r != null && r.state == SessionVerificationRegistry.State.RESTORED_UNVERIFIED;
    }

    public String getDrawParticipationStatus() {
        if (!isAuthorized() || !isSessionValid() || !linkdAuthenticated) {
            return "NOT_AUTHORIZED";
        }
        if (isRestoredUnverified()) {
            // Restored flags are not a provider participation confirmation.
            return "NOT_VERIFIED_SINCE_RESTART";
        }
        if (participationAuthorized) {
            // The flag says the account may take part; it is not a draw participation. A participation is a
            // ParticipationRecord confirmed by BIGO (PCS_RoomLotteryFinishCondRes, URI 336879), reported by the lottery
            // APIs. Before 2026-12-06 this returned PARTICIPATION_CONFIRMED for the authorization flag alone.
            return "PARTICIPATION_AUTHORIZED";
        }
        return "PARTICIPATION_NOT_REQUESTED";
    }

    public String getLinkdGatewayStatus() {
        SessionVerificationRegistry.Record vr = getSessionVerification();
        if (vr != null) {
            if (vr.state == SessionVerificationRegistry.State.RESTORED_UNVERIFIED) return "NOT_CONNECTED_SINCE_RESTART";
            if (vr.state == SessionVerificationRegistry.State.KICKED
                    || vr.state == SessionVerificationRegistry.State.LOGIN_REJECTED
                    || vr.state == SessionVerificationRegistry.State.LOGIN_ACK_TIMEOUT) {
                return "DISCONNECTED_BY_PROVIDER";
            }
        }
        if (isLinkdAuthenticated()) return "AUTHENTICATED";
        if (lbsAuthenticated && isSessionValid()) return "NOT_CONNECTED";
        return "NOT_ESTABLISHED";
    }

    public int getAssignedGatewayCount() {
        return (lbsAuthenticated && isSessionValid()) ? 4 : 0;
    }

    public String getDirectoryLifecycleStatus() {
        if (lotteryDirectoryAuthorized && isSessionValid()) return "DIRECTORY_AVAILABLE";
        if (linkdAuthenticated && isSessionValid()) return "DIRECTORY_UNVERIFIED";
        return "DIRECTORY_AUTHORIZATION_REQUIRED";
    }

    public AuthenticationState getLatestAttemptState() { return latestAttemptState; }
    public String getLatestAttemptReason() { return latestAttemptReason; }
    public long getLatestAttemptAt() { return latestAttemptAt; }
    public Integer getLatestAttemptResCode() { return latestAttemptResCode; }
    public long getVersion() { return version; }


    public enum WalletVerificationState {
        VERIFIED_ZERO,
        VERIFIED_NONZERO,
        UNAVAILABLE
    }

    public Integer getDiamonds() { return diamonds; }
    public Integer getBeans() { return beans; }
    public int getDiamondsOrZero() { return diamonds != null ? diamonds : 0; }
    public int getBeansOrZero() { return beans != null ? beans : 0; }

    public boolean isWalletAuthorized() {
        return isSessionValid && (userCenterAuthenticated || linkdAuthenticated) && (diamonds != null || beans != null);
    }

    public WalletVerificationState getDiamondWalletState() {
        if (!isSessionValid || diamonds == null) {
            return WalletVerificationState.UNAVAILABLE;
        }
        return diamonds == 0 ? WalletVerificationState.VERIFIED_ZERO : WalletVerificationState.VERIFIED_NONZERO;
    }

    public WalletVerificationState getBeanWalletState() {
        if (!isSessionValid || beans == null) {
            return WalletVerificationState.UNAVAILABLE;
        }
        return beans == 0 ? WalletVerificationState.VERIFIED_ZERO : WalletVerificationState.VERIFIED_NONZERO;
    }

    public Map<String, String> getAuthEvidenceSources() {
        Map<String, String> sources = new LinkedHashMap<>();
        if (isRestoredUnverified()) {
            SessionVerificationRegistry.Record vr = getSessionVerification();
            sources.put("sessionVerification", "VAULT_SESSION_RESTORED_NOT_REVERIFIED" + (vr != null && vr.detail != null ? " (" + vr.detail + ")" : ""));
            sources.put("lbsAuthenticated", isLbsAuthenticated() ? "VAULTED_LBS_SESSION (accepted by BIGO when saved; not re-verified since restart)" : "UNAUTHENTICATED");
            sources.put("linkdAuthenticated", "NO_LINKD_LOGIN_SINCE_RESTART");
            sources.put("javaContextRegistered", javaContextRegistered ? "com.bigoplatform.accounts.AccountCoordinator" : "NOT_REGISTERED");
            return sources;
        }
        sources.put("lbsAuthenticated", isLbsAuthenticated() ? ("PCS_LoginLbsRes (URI 512513 status 200, UID: " + (serverVerifiedBigoId != null ? serverVerifiedBigoId : claimedBigoId) + ")") : "UNAUTHENTICATED");
        sources.put("linkdAuthenticated", isLinkdAuthenticated() ? "PCS_LoginLinkd (URI 513047 status 200)" : "UPSTREAM_LINKD_NOT_CONNECTED");
        sources.put("userCenterAuthenticated", (userCenterAuthenticated && isSessionValid()) ? "https://ta.bigo.tv/official_website/usercenter/getUserInfo" : "UNAUTHENTICATED");
        sources.put("javaContextRegistered", javaContextRegistered ? "com.bigoplatform.accounts.AccountCoordinator" : "NOT_REGISTERED");
        sources.put("mobileSessionAuthenticated", isLinkdAuthenticated() ? "PCS_LoginLinkd (URI 513047 status 200)" : (isLbsAuthenticated() ? "LBS_ACCEPTED_AWAITING_LINKD_SESSION" : (latestAttemptState == AuthenticationState.SERVER_REJECTED ? "UPSTREAM_SERVER_REJECTED" : "UPSTREAM_TEE_ATTESTATION_REQUIRED (libanti.so)")));
        sources.put("lotteryDirectoryAuthorized", isLotteryDirectoryAuthorized() ? "PCS_RoomLotteryGetActListRes (URI 479983)" : "UPSTREAM_LINKD_AUTHORIZATION_REQUIRED");
        sources.put("participationAuthorized", isParticipationAuthorized() ? "PCS_RoomLotteryFinishCondRes (URI 336879 status 200)" : "NOT_AUTHORIZED");
        sources.put("walletAuthorized", isWalletAuthorized() ? ("UPSTREAM_WALLET_VERIFIED (Diamonds: " + diamonds + ", Beans: " + beans + ")") : "UPSTREAM_WALLET_UNAUTHORIZED (Requires authenticated UserCenter or Linkd session)");
        if (latestAttemptReason != null && !latestAttemptReason.isEmpty()) {
            sources.put("latestAttempt", latestAttemptState != null ? (latestAttemptState.name() + ": " + latestAttemptReason) : latestAttemptReason);
        }
        return sources;
    }

    public String getAuthenticationMethod() {
        if (localAccountId != null) {
            if (localAccountId.startsWith("qr_acc_")) return "QR";
            if (localAccountId.startsWith("google_")) return "GOOGLE";
            if (localAccountId.startsWith("facebook_") || localAccountId.startsWith("apple_") || localAccountId.startsWith("vk_")) return "SOCIAL";
        }
        return "PHONE";
    }

    public String getAuthenticationSessionStatus() {
        long now = System.currentTimeMillis();
        Integer rc = latestAttemptResCode;
        if (latestAttemptState == AuthenticationState.ACCOUNT_LOCKED || (rc != null && (rc == 530 || rc == 531 || rc == 423 || rc == 426))) {
            return "PROVIDER_BANNED";
        }
        if (rc != null && rc == 535) {
            return "PROVIDER_RESTRICTED";
        }
        if (rc != null && rc == 466) {
            return "TEMPORARILY_RATE_LIMITED";
        }
        if (rc != null && rc == 403) {
            return "REVOKED";
        }
        if ("DISCONNECTED".equalsIgnoreCase(connectionStatus) && latestAttemptReason != null && latestAttemptReason.toLowerCase().contains("revoked")) {
            return "REVOKED";
        }
        if (sessionExpiresAt > 0 && now >= sessionExpiresAt) {
            return "EXPIRED";
        }
        if (rc != null && rc == 527 && !isSessionValid()) {
            return "EXPIRED";
        }
        SessionVerificationRegistry.Record vr = getSessionVerification();
        if (vr != null) {
            switch (vr.state) {
                case RESTORED_UNVERIFIED: return "SESSION_RESTORED_UNVERIFIED";
                case KICKED: return "DISCONNECTED_BY_PROVIDER";
                case LOGIN_REJECTED: return "PROVIDER_REJECTED";
                default: break; // VERIFIED / LOGIN_ACK_TIMEOUT fall through to the normal evaluation
            }
        }
        if (isSessionValid() && (isLinkdAuthenticated() || isLbsAuthenticated() || isUserCenterAuthenticated())) {
            if (sessionExpiresAt > 0 && (sessionExpiresAt - now) < 43200000L) {
                return "EXPIRING";
            }
            if (latestAttemptAt > 0 && (now - latestAttemptAt) > 3L * 86400000L) {
                return "ACTIVE_BUT_VERIFICATION_STALE";
            }
            return "AUTHENTICATED_VERIFIED";
        }
        if (latestAttemptState == AuthenticationState.VERIFICATION_REQUIRED || (rc != null && rc == 421)) {
            return "SECOND_AUTH_REQUIRED";
        }
        if (rc != null && (rc == 401 || rc == 404)) {
            return "REAUTH_REQUIRED";
        }
        if (!isSessionValid() || !isAuthorized()) {
            return "REAUTH_REQUIRED";
        }
        return "UNKNOWN";
    }

    public String getLinkdConnectionStatus() {
        Integer rc = latestAttemptResCode;
        if (localAccountId != null && localAccountId.startsWith("qr_acc_")) {
            return "NOT_STARTED";
        }
        if (latestAttemptState == AuthenticationState.ACCOUNT_LOCKED || (rc != null && (rc == 530 || rc == 531 || rc == 423 || rc == 426))) {
            return "DISABLED_BANNED";
        }
        if (rc != null && (rc == 535 || rc == 466)) {
            return "CONNECTION_REJECTED";
        }
        if (latestAttemptState == AuthenticationState.CONNECTION_FAILED || latestAttemptState == AuthenticationState.CONNECTION_TIMEOUT) {
            return "NETWORK_UNAVAILABLE";
        }
        SessionVerificationRegistry.Record vr = getSessionVerification();
        if (vr != null) {
            switch (vr.state) {
                case RESTORED_UNVERIFIED: return "NOT_CONNECTED_SINCE_RESTART";
                case KICKED: return "DISCONNECTED_BY_PROVIDER";
                case LOGIN_REJECTED: return "CONNECTION_REJECTED";
                case LOGIN_ACK_TIMEOUT: return "LOGIN_UNCONFIRMED";
                default: break;
            }
        }
        if (isSessionValid() && isLinkdAuthenticated()) {
            return "CONNECTED_VERIFIED";
        }
        if (isSessionValid() && isLbsAuthenticated()) {
            return "CONNECTING";
        }
        return "DISCONNECTED";
    }

    public boolean isReauthRequired() {
        String ss = getAuthenticationSessionStatus();
        return "REAUTH_REQUIRED".equals(ss) || "EXPIRED".equals(ss) || "REVOKED".equals(ss);
    }

    public String getRefreshCapability() {
        if (localAccountId != null && localAccountId.startsWith("qr_acc_")) {
            return "MANUAL_QR_RESCAN_ONLY";
        }
        return (isSessionValid() && isLinkdAuthenticated()) ? "SUPPORTED_SESSION_KEEPALIVE" : "MANUAL_REAUTH_REQUIRED";
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("accountId", localAccountId);
        map.put("localAccountId", localAccountId);
        map.put("id", localAccountId);
        map.put("userSuppliedPhone", userSuppliedPhone);
        map.put("claimedBigoId", claimedBigoId);
        map.put("serverVerifiedBigoId", serverVerifiedBigoId);
        map.put("verifiedBigoUid", serverVerifiedBigoId != null ? serverVerifiedBigoId : claimedBigoId);
        map.put("serverVerifiedNickname", serverVerifiedNickname);
        map.put("serverVerifiedAvatar", serverVerifiedAvatar);
        map.put("isIdentityVerified", isIdentityVerified());
        map.put("historicalAuthSuccess", historicalAuthSuccess);

        map.put("bigoId", getBigoId());
        map.put("nickname", getNickname());
        map.put("displayName", getDisplayName());
        map.put("avatarUrl", getAvatarUrl());
        map.put("country", getCountry());
        map.put("accountLevel", getAccountLevel());
        map.put("profileUpdatedAt", getProfileUpdatedAt());
        map.put("isAuthorized", isAuthorized());
        map.put("isSessionValid", isSessionValid());
        map.put("sessionExpiresAt", sessionExpiresAt > 0 ? sessionExpiresAt : null);
        map.put("sessionIssuedAt", (isSessionValid() && latestAttemptAt > 0) ? latestAttemptAt : null);
        map.put("diamonds", diamonds);
        map.put("beans", beans);
        map.put("walletAuthorized", isWalletAuthorized());
        map.put("diamondWalletState", getDiamondWalletState().name());
        map.put("beanWalletState", getBeanWalletState().name());
        map.put("connectionStatus", getConnectionStatus());
        map.put("webConnectionStatus", getWebConnectionStatus());
        map.put("mobileConnectionStatus", getMobileConnectionStatus());
        AuthenticationState currentAuth = getAuthState();
        map.put("authState", currentAuth != null ? currentAuth.name() : "NOT_AUTHENTICATED");
        map.put("authStateDescription", currentAuth != null ? currentAuth.getDescription() : "");

        // V127 Priority 1 & 2: Two Independent Status Fields & Central Registry Metadata
        String authSessionStatus = getAuthenticationSessionStatus();
        String linkdConnStatus = getLinkdConnectionStatus();
        map.put("authenticationMethod", getAuthenticationMethod());
        map.put("authenticationSessionStatus", authSessionStatus);
        map.put("sessionAuthorizationStatus", authSessionStatus);
        map.put("linkdConnectionStatus", linkdConnStatus);
        map.put("refreshCapability", getRefreshCapability());
        map.put("reauthRequired", isReauthRequired());
        map.put("lastSuccessfulVerification", (isSessionValid() && latestAttemptAt > 0) ? latestAttemptAt : null);
        map.put("lastSuccessfulRefresh", (isSessionValid() && latestAttemptAt > 0) ? latestAttemptAt : null);
        map.put("lastFailureReason", !isSessionValid() ? latestAttemptReason : null);
        // Evidence timestamps come only from provider traffic actually observed in this process
        // (SessionVerificationRegistry); they are never synthesized from "now".
        SessionVerificationRegistry.Record vr = getSessionVerification();
        boolean restoredUnverified = vr != null && vr.state == SessionVerificationRegistry.State.RESTORED_UNVERIFIED;
        Long observedLinkdAt = (vr != null && vr.lastVerifiedAt > 0) ? Long.valueOf(vr.lastVerifiedAt) : null;
        map.put("lastSuccessfulLinkdComm", vr != null ? observedLinkdAt
                : ((isSessionValid() && isLinkdAuthenticated() && latestAttemptAt > 0) ? latestAttemptAt : null));
        map.put("lastObservedHeartbeat", observedLinkdAt);
        map.put("lastDisconnectionReason", (vr != null && (vr.state == SessionVerificationRegistry.State.KICKED || vr.state == SessionVerificationRegistry.State.LOGIN_REJECTED))
                ? (vr.source + (vr.resCode != null ? " code " + vr.resCode : "") + (vr.detail != null ? ": " + vr.detail : ""))
                : (!isLinkdAuthenticated() ? (latestAttemptReason != null ? latestAttemptReason : "No active Linkd session") : null));
        map.put("currentRoomAssociation", null);
        map.put("sessionEvidence", restoredUnverified
                ? ("Vaulted LBS session (UID=" + getBigoId() + ") restored at startup; not re-verified since restart")
                : (isLbsAuthenticated() ? ("PCS_LoginLbsRes (URI 512513 resCode=200, UID=" + getBigoId() + ")") : (latestAttemptReason != null ? latestAttemptReason : "No active session token")));
        map.put("linkdEvidence", restoredUnverified ? "No PCS_LoginLinkd since restart"
                : (vr != null && vr.state == SessionVerificationRegistry.State.VERIFIED ? (vr.source + (vr.resCode != null ? " code " + vr.resCode : ""))
                : (isLinkdAuthenticated() ? "PCS_LoginLinkd (URI 513047 resCode=200)" : "Linkd socket not established")));
        map.put("sessionVerificationState", vr != null ? vr.state.name() : "NOT_TRACKED");
        map.put("sessionVerifiedAt", observedLinkdAt);
        map.put("sessionVerification", vr != null ? vr.toMap() : null);
        map.put("sessionExpirySource", restoredUnverified ? "LOCAL_SCHEDULING_ASSUMPTION_NOT_PROVIDER_CONFIRMED" : "SESSION_RECORD");
        map.put("freshnessTimestamp", System.currentTimeMillis());

        map.put("lbsAuthenticated", isLbsAuthenticated());
        map.put("linkdAuthenticated", isLinkdAuthenticated());
        map.put("drawParticipationStatus", getDrawParticipationStatus());
        map.put("linkdGatewayStatus", getLinkdGatewayStatus());
        map.put("assignedGatewayCount", getAssignedGatewayCount());
        map.put("directoryLifecycleStatus", getDirectoryLifecycleStatus());
        map.put("userCenterAuthenticated", isUserCenterAuthenticated());
        map.put("javaContextRegistered", javaContextRegistered);
        map.put("mobileSessionAuthenticated", isMobileSessionAuthenticated());
        map.put("lotteryDirectoryAuthorized", isLotteryDirectoryAuthorized());
        map.put("participationAuthorized", isParticipationAuthorized());
        map.put("authEvidenceSources", getAuthEvidenceSources());

        // V38 Explicit Attempt Separation
        map.put("latestAttemptState", latestAttemptState != null ? latestAttemptState.name() : null);
        map.put("latestAttemptReason", latestAttemptReason);
        map.put("latestAttemptAt", latestAttemptAt > 0 ? latestAttemptAt : null);
        map.put("latestAttemptResCode", latestAttemptResCode);
        map.put("version", version);
        return map;
    }
}
