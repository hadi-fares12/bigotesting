package com.bigoplatform.accounts;

/**
 * Rigorous authentication lifecycle enum for BIGO LIVE accounts.
 *
 * Implements distinct, non-conflated statuses:
 * - CONNECTION_FAILED: TCP connect failed (network unreachable, connection refused)
 * - CONNECTION_TIMEOUT: TCP connection attempt timed out
 * - REMOTE_CONNECTION_CLOSED: Peer closed socket prematurely
 * - RESPONSE_TIMEOUT: Socket read timed out waiting for server bytes
 * - INVALID_RESPONSE: Malformed, truncated, or unexpected URI response
 * - SERVER_REJECTED: Authoritative error response code from server
 * - VERIFICATION_REQUIRED: SMS OTP or device challenge required
 * - AUTHORIZATION_UNAVAILABLE: Local engine prerequisites unmet
 * - AUTHENTICATED_MOBILE: Authoritative server acceptance (code 200/0)
 */
public enum AuthenticationState {
    NOT_AUTHENTICATED("Not Authenticated", "No session credentials submitted or stored"),
    PROVIDER_LOGIN_STARTED("Provider Login Started", "User redirected to official provider or BIGO Open Platform OAuth authorization screen"),
    AUTHENTICATING("Authenticating", "Authentication request is actively in progress"),
    AUTHENTICATION_IN_PROGRESS("Authentication In Progress", "Handshake or credential verification underway"),
    GOOGLE_IDENTITY_VERIFIED("Google Identity Verified", "Google OAuth identity verified locally; BIGO server federation not yet authorized"),
    GOOGLE_AUTHENTICATED("Google Authenticated", "Google account identity verified; independent BIGO session still required"),
    PROVIDER_AUTHENTICATED("Provider Authenticated", "External identity provider verified; independent BIGO session still required"),
    BIGO_AUTHORIZATION_PENDING("BIGO Authorization Pending", "External identity verified; awaiting authorized BIGO server session issuance"),
    BIGO_IDENTITY_VERIFIED("BIGO Identity Verified", "Genuine BIGO account identity confirmed via BIGO Open Platform OAuth (not a mobile Linkd session)"),
    LIMITED_API_ACCESS("Limited API Access", "Authorized for BIGO Open Platform HTTP APIs only; mobile LBS/Linkd socket access not granted"),
    BIGO_SESSION_AUTHENTICATED("BIGO Session Authenticated", "Genuine BIGO account UID and independent mobile LBS/Linkd session authenticated"),
    BIGO_AUTHENTICATED("BIGO Authenticated", "Genuine BIGO account UID and independent session authorized by BIGO servers"),
    AUTHORIZATION_REQUIRED("Authorization Required", "BIGO Open Platform client_id, app approval, redirect URI, or RSA/ECDSA key configuration required"),
    ACCOUNT_LOCKED("Account Locked", "Account temporarily locked or restricted by BIGO security controls (e.g. error 423)"),
    UNSUPPORTED_PROVIDER("Unsupported Provider", "Selected identity provider requires official mobile app SDK/attestation unavailable on desktop"),
    UNSUPPORTED("Unsupported", "Login method or region is not supported on this platform"),
    FAILED("Failed", "Authentication attempt failed"),
    CONNECTION_FAILED("Connection Failed", "Unable to establish TCP connection to gateway"),
    CONNECTION_TIMEOUT("Connection Timeout", "TCP connection attempt timed out"),
    REMOTE_CONNECTION_CLOSED("Remote Connection Closed", "Remote server closed TCP connection prematurely"),
    RESPONSE_TIMEOUT("Response Timeout", "Timed out waiting for upstream server response"),
    INVALID_RESPONSE("Invalid Response", "Server returned malformed, truncated, or unparseable response"),
    SERVER_REJECTED("Server Rejected", "Upstream server returned authoritative error rejection"),
    VERIFICATION_REQUIRED("Verification Required", "SMS PIN, device approval, or CAPTCHA challenge required"),
    BLOCKED_BY_EXTERNAL_AUTHORIZATION("Blocked By External Authorization", "Operation requires physical device TEE hardware attestation (libanti.so) unavailable to this environment"),
    AUTHORIZATION_UNAVAILABLE("Authorization Unavailable", "Mobile service prerequisites unmet in current environment"),
    LBS_AUTHENTICATED("LBS Authenticated", "Authentic upstream LBS credentials accepted; UID and session ticket issued"),
    LINKD_NOT_ESTABLISHED("Linkd Not Established", "LBS authentication accepted; Linkd gateway assigned but no TCP session established"),
    LINKD_CONNECTING("Linkd Connecting", "TCP connection attempt to assigned Linkd gateway in progress"),
    LINKD_CONNECTED("Linkd Connected", "TCP connection to Linkd gateway established; session handshake pending"),
    LINKD_AUTHENTICATED("Linkd Authenticated", "Authentic upstream Linkd IM session established and verified"),
    LINKD_AUTHENTICATION_FAILED("Linkd Authentication Failed", "Linkd session handshake or authentication was rejected by upstream gateway"),
    DIRECTORY_AUTHORIZATION_REQUIRED("Directory Authorization Required", "Global Fan Lottery directory requires an authenticated mobile Linkd session"),
    DIRECTORY_AUTHORIZED("Directory Authorized", "Upstream permission granted to retrieve global Fan Lottery directory"),
    PARTICIPATION_NOT_AUTHORIZED("Participation Not Authorized", "Lottery draw participation requires an active room draw and authenticated session"),
    PARTICIPATION_AUTHORIZED("Participation Authorized", "Upstream permission confirmed to enter active room Fan Lottery"),
    PARTICIPATION_CONFIRMED("Participation Confirmed", "Authoritative server confirmation received for room lottery participation"),
    AUTHENTICATED_MOBILE("Authenticated (Mobile)", "Authentic upstream mobile Linkd session accepted"),
    AUTHENTICATED_WEB_ONLY("Authenticated (Web Only)", "Official Web UserCenter session verified (ta.bigo.tv)"),
    SESSION_EXPIRED("Session Expired", "Previous session timestamp expired; re-authentication required"),
    AUTHENTICATION_FAILED("Authentication Failed", "General authentication failure"),
    PROVIDER_NOT_CONFIGURED("Provider Not Configured", "Client credentials, registered App ID, or redirect URI have not been configured for this provider"),
    PROVIDER_AUTH_REQUIRED("Provider Auth Required", "Interactive user authorization or hardware TEE token required from identity provider"),
    PROVIDER_AUTH_FAILED("Provider Auth Failed", "Identity provider declined credentials or authorization challenge failed"),
    PROVIDER_NOT_SUPPORTED_ON_PLATFORM("Provider Not Supported On Platform", "Provider relies on platform-exclusive services (e.g., Huawei HMS, Apple Keychain, Google Play Services) unavailable on Windows desktop"),
    BIGO_FEDERATION_UNAVAILABLE("BIGO Federation Unavailable", "BIGO LBS does not offer desktop federation for this provider; requires mobile app binding"),
    BIGO_AUTH_REJECTED("BIGO Auth Rejected", "BIGO LBS rejected provider identity token with error code (e.g. 400/401/403)"),
    ACCOUNT_IDENTITY_MISMATCH("Account Identity Mismatch", "Authenticated provider identity does not match the bound BIGO account UID"),
    AUTHORIZATION_CANCELLED("Authorization Cancelled", "User cancelled provider authorization dialog or authorization request timed out"),

    /**
     * V130: The upstream gateway rejected the submitted password credential (resCode 401).
     * The account's previously issued session token was still valid, so the mobile session
     * was restored from cache. <b>The password itself was NOT verified.</b>
     */
    PASSWORD_REJECTED("Password Rejected", "Upstream rejected the password credential (401); the mobile session was restored from a cached session token instead"),

    /**
     * V130: No live credential exchange took place; the mobile session was re-established
     * from a previously issued, still-valid LBS/Linkd session token.
     */
    SESSION_RESTORED("Session Restored", "Mobile session re-established from a cached LBS/Linkd session token; no credential was verified upstream"),

    /**
     * V130: The residential proxy provider refused the HTTP CONNECT tunnel for the upstream
     * gateway and the direct fallback is disabled. No packet reached BIGO.
     */
    FAILED_PROXY_BLOCK("Failed (Proxy Blocked)", "The residential proxy provider refused the tunnel to the upstream gateway and direct fallback is disabled");

    public static final AuthenticationState WEB_AUTHENTICATED = AUTHENTICATED_WEB_ONLY;
    public static final AuthenticationState UPSTREAM_VERIFIED = LINKD_AUTHENTICATED;
    public static final AuthenticationState AUTH_REQUIRED = PROVIDER_AUTH_REQUIRED;
    public static final AuthenticationState EXPIRED = SESSION_EXPIRED;

    private final String displayName;
    private final String description;

    AuthenticationState(String displayName, String description) {
        this.displayName = displayName;
        this.description = description;
    }

    public String getDisplayName() {
        return displayName;
    }

    public String getDescription() {
        return description;
    }

    public boolean isAuthorized() {
        return this == BIGO_SESSION_AUTHENTICATED ||
               this == BIGO_AUTHENTICATED ||
               this == LBS_AUTHENTICATED ||
               this == LINKD_AUTHENTICATED ||
               this == UPSTREAM_VERIFIED ||
               this == DIRECTORY_AUTHORIZED ||
               this == PARTICIPATION_AUTHORIZED ||
               this == PARTICIPATION_CONFIRMED ||
               this == AUTHENTICATED_MOBILE ||
               this == AUTHENTICATED_WEB_ONLY ||
               this == WEB_AUTHENTICATED ||
               // V130: a session restored from a cached token is still an authorized,
               // usable upstream session (the credential itself was not verified).
               this == PASSWORD_REJECTED ||
               this == SESSION_RESTORED;
    }

    public boolean isMobileAuthorized() {
        return this == BIGO_SESSION_AUTHENTICATED ||
               this == BIGO_AUTHENTICATED ||
               this == LBS_AUTHENTICATED ||
               this == LINKD_AUTHENTICATED ||
               this == UPSTREAM_VERIFIED ||
               this == DIRECTORY_AUTHORIZED ||
               this == PARTICIPATION_AUTHORIZED ||
               this == PARTICIPATION_CONFIRMED ||
               this == AUTHENTICATED_MOBILE ||
               // V130: session-only outcomes still carry a live mobile session.
               this == PASSWORD_REJECTED ||
               this == SESSION_RESTORED;
    }

    public boolean isLbsAuthenticated() {
        return this == BIGO_SESSION_AUTHENTICATED ||
               this == BIGO_AUTHENTICATED ||
               this == LBS_AUTHENTICATED ||
               this == LINKD_AUTHENTICATED ||
               this == UPSTREAM_VERIFIED ||
               this == DIRECTORY_AUTHORIZED ||
               this == PARTICIPATION_AUTHORIZED ||
               this == PARTICIPATION_CONFIRMED ||
               this == AUTHENTICATED_MOBILE ||
               // V130: session-only outcomes still carry a live LBS/Linkd session.
               this == PASSWORD_REJECTED ||
               this == SESSION_RESTORED;
    }

    public boolean isLinkdAuthenticated() {
        return this == BIGO_SESSION_AUTHENTICATED ||
               this == BIGO_AUTHENTICATED ||
               this == LINKD_AUTHENTICATED ||
               this == UPSTREAM_VERIFIED ||
               this == DIRECTORY_AUTHORIZED ||
               this == PARTICIPATION_AUTHORIZED ||
               this == PARTICIPATION_CONFIRMED;
    }

    public boolean isNetworkError() {
        return this == CONNECTION_FAILED ||
               this == CONNECTION_TIMEOUT ||
               this == REMOTE_CONNECTION_CLOSED ||
               this == RESPONSE_TIMEOUT ||
               this == INVALID_RESPONSE ||
               this == LINKD_AUTHENTICATION_FAILED;
    }

    public boolean isTerminalFailure() {
        return this == AUTHENTICATION_FAILED ||
               this == FAILED ||
               this == AUTHORIZATION_UNAVAILABLE ||
               this == BLOCKED_BY_EXTERNAL_AUTHORIZATION ||
               this == SERVER_REJECTED ||
               this == ACCOUNT_LOCKED ||
               this == UNSUPPORTED_PROVIDER ||
               this == UNSUPPORTED ||
               this == LINKD_AUTHENTICATION_FAILED;
    }

    public boolean isFailure() {
        // V130: PASSWORD_REJECTED and SESSION_RESTORED describe a *credential* outcome, not a
        // session failure. The mobile session may still be live and usable, so they must not be
        // treated as failures here (AccountContext uses isFailure() to gate the session
        // booleans). FAILED_PROXY_BLOCK IS a failure - nothing reached upstream.
        if (this == PASSWORD_REJECTED || this == SESSION_RESTORED) {
            return false;
        }
        return isNetworkError() || isTerminalFailure() || this == SESSION_EXPIRED;
    }

    /**
     * V130: True when the state describes a live, usable upstream session even though the
     * submitted credential may not have been verified.
     */
    public boolean isSessionOnlyOutcome() {
        return this == PASSWORD_REJECTED || this == SESSION_RESTORED;
    }
}
