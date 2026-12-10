package com.bigoplatform.accounts;

import java.util.*;

/**
 * Authoritative error-code catalog for BIGO LIVE authentication (LBS, Linkd, Phone/SMS, and OAuth Federation).
 * Maps upstream server response codes to canonical AuthenticationState values, evidence-backed meanings,
 * and safe user recovery guidance without bypassing rate limits or security controls.
 */
public final class AuthErrorCatalog {

    public static final class ErrorGuidance {
        public final int code;
        public final String errorKey;
        public final AuthenticationState canonicalState;
        public final String title;
        public final String description;
        public final String recoveryGuidance;
        public final boolean retryable;
        public final int recommendedWaitSeconds;

        public ErrorGuidance(
                int code,
                String errorKey,
                AuthenticationState canonicalState,
                String title,
                String description,
                String recoveryGuidance,
                boolean retryable,
                int recommendedWaitSeconds) {
            this.code = code;
            this.errorKey = errorKey;
            this.canonicalState = canonicalState;
            this.title = title;
            this.description = description;
            this.recoveryGuidance = recoveryGuidance;
            this.retryable = retryable;
            this.recommendedWaitSeconds = recommendedWaitSeconds;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("code", code);
            m.put("errorKey", errorKey);
            m.put("canonicalState", canonicalState.name());
            m.put("title", title);
            m.put("description", description);
            m.put("recoveryGuidance", recoveryGuidance);
            m.put("retryable", retryable);
            m.put("recommendedWaitSeconds", recommendedWaitSeconds);
            return m;
        }
    }

    private static final Map<Integer, ErrorGuidance> CATALOG = new LinkedHashMap<>();

    static {
        register(new ErrorGuidance(
                300, "PROVIDER_REJECTED_UNKNOWN_REASON", AuthenticationState.SERVER_REJECTED,
                "Provider Rejected Request (300)",
                "BIGO LBS rejected the request with resCode=300 (provider-rejected; exact upstream reason is undocumented in the official APK, which falls back to generic operation failure). SMS/operation was NOT accepted.",
                "Do not auto-retry across phone numbers. Halt automated retries and review upstream eligibility or complete verification in the official BIGO LIVE mobile app.",
                false, 0
        ));
        register(new ErrorGuidance(
                400, "BAD_REQUEST_OR_UNTRUSTED_TOKEN", AuthenticationState.SERVER_REJECTED,
                "Request or Federation Token Rejected (400)",
                "Upstream BIGO LBS rejected the payload or external OAuth token (e.g., invalid/expired token or OAuth audience mismatch with BIGO's signed Android client).",
                "For Google-linked accounts, link a phone number and password in the official BIGO LIVE app under Settings -> Account Management, then sign in with Phone + Password.",
                false, 0
        ));
        register(new ErrorGuidance(
                401, "INVALID_CREDENTIALS", AuthenticationState.AUTHENTICATION_FAILED,
                "Invalid Credentials (401)",
                "The phone number/password combination or authentication digest was rejected by BIGO LBS.",
                "Double-check your country code, phone number format (without leading zero), and password. Use Password Recovery in the official BIGO app if forgotten.",
                true, 0
        ));
        register(new ErrorGuidance(
                402, "PHONE_NOT_REGISTERED", AuthenticationState.AUTHENTICATION_FAILED,
                "Phone Number Not Registered (402)",
                "BIGO LBS did not find an account registered to this country code and phone number.",
                "Verify the selected country dial code and phone number, or register/link this phone number inside the official BIGO LIVE mobile application.",
                false, 0
        ));
        register(new ErrorGuidance(
                403, "ACCESS_OR_REGION_RESTRICTED", AuthenticationState.SERVER_REJECTED,
                "Access or Account Restricted (403)",
                "BIGO server declined authentication due to account suspension, regional policy, or security restriction.",
                "Open the official BIGO LIVE app to review account standing or appeal any restriction.",
                false, 0
        ));
        register(new ErrorGuidance(
                405, "METHOD_NOT_ALLOWED_OR_SMS_FAILED", AuthenticationState.SERVER_REJECTED,
                "SMS or Login Operation Declined (405)",
                "The requested verification or SMS operation was declined by upstream BIGO servers.",
                "Wait before retrying or complete phone verification in the official BIGO LIVE app.",
                true, 60
        ));
        register(new ErrorGuidance(
                408, "UPSTREAM_TIMEOUT", AuthenticationState.RESPONSE_TIMEOUT,
                "Upstream Gateway Timeout (408)",
                "BIGO server did not finish processing the request within its allowed time window.",
                "Check network connectivity and retry after a few seconds.",
                true, 5
        ));
        register(new ErrorGuidance(
                409, "PHONE_ALREADY_LINKED", AuthenticationState.SERVER_REJECTED,
                "Phone Number Already Linked (409)",
                "This phone number is already associated with another BIGO account.",
                "Sign in directly using this phone number, or unlink it from the other account in the official BIGO app.",
                false, 0
        ));
        register(new ErrorGuidance(
                404, "USER_NOT_FOUND", AuthenticationState.AUTHENTICATION_FAILED,
                "User Does Not Exist (404)",
                "Official APK (bf3.java:338, R.string.d87): 'User does not exist'. No BIGO account is registered for this identifier.",
                "Verify the country code and phone number, or register inside the official BIGO LIVE app.",
                false, 0
        ));
        register(new ErrorGuidance(
                420, "MONTHLY_SIGNUP_LIMIT", AuthenticationState.SERVER_REJECTED,
                "Monthly Signup Restriction (420)",
                "Official APK (bf3.java:332, R.string.atk): 'The phone is signed up with a BIGO LIVE account this month and cannot be signed up repeatedly.'",
                "Use an existing account or wait until the monthly signup restriction clears.",
                false, 0
        ));
        register(new ErrorGuidance(
                421, "SECURITY_2FA_VERIFICATION_REQUIRED", AuthenticationState.VERIFICATION_REQUIRED,
                "2FA / Security Verification Required (421)",
                "Official APK (yymeet/lbs/w.java:332, CommonFillPhoneNumberActivity op 12): BIGO requires Security PIN / SMS 2FA verification for this login.",
                "Enter the SMS verification code sent to your security phone, or complete 2FA in the official BIGO LIVE app.",
                true, 60
        ));
        register(new ErrorGuidance(
                422, "INVALID_PHONE_FORMAT", AuthenticationState.AUTHENTICATION_FAILED,
                "Invalid Phone Number Format (422)",
                "Official APK (bf3.java:366, R.string.ate): 'Please enter correct phone number.'",
                "Enter only the local phone digits without leading zero or duplicate country code.",
                true, 0
        ));
        register(new ErrorGuidance(
                423, "ACCOUNT_LOCKED_OR_GENERIC_SERVER_LOCK", AuthenticationState.ACCOUNT_LOCKED,
                "Server Lock / Operation Refused (423)",
                "APK analysis confirms no explicit 'case 423' handler exists in sg.bigo.live.login or bf3.f() (falls back to R.string.at2 'Operation failed, please try again'). Upstream LBS/HTTP 423 may indicate temporary account lockout, security risk protection, or locked state — do not assume a single cause.",
                "Stop repeated login attempts immediately. Open the official BIGO LIVE app to verify account standing, check for security challenges, or reset your password before retrying.",
                false, 300
        ));
        register(new ErrorGuidance(
                426, "ACCOUNT_SCHEDULED_FOR_DELETION", AuthenticationState.ACCOUNT_LOCKED,
                "Account Scheduled for Deletion (426)",
                "Official APK (yymeet/lbs/w.java:340): Account is pending deletion (expect_delete_time returned by server).",
                "Open the official BIGO LIVE app to cancel deletion and restore the account.",
                false, 0
        ));
        register(new ErrorGuidance(
                521, "INVALID_SMS_CODE", AuthenticationState.VERIFICATION_REQUIRED,
                "Invalid Verification Code (521)",
                "Official APK (bf3.java:359, R.string.chy): 'Invalid code, please check and try again.'",
                "Re-check the SMS code digits and submit again.",
                true, 0
        ));
        register(new ErrorGuidance(
                524, "EXPIRED_SMS_CODE", AuthenticationState.VERIFICATION_REQUIRED,
                "Verification Code Expired (524)",
                "Official APK (bf3.java:362, R.string.es5): 'This verification code is expired, please resend.'",
                "Wait for cooldown and request a new verification code.",
                true, 60
        ));
        register(new ErrorGuidance(
                525, "VERIFICATION_ABNORMAL", AuthenticationState.AUTHENTICATION_FAILED,
                "Verification Channel Abnormal (525)",
                "Official APK (CommonFillPhoneNumberFragment.java:499, R.string.d7b): BIGO server flagged the verification request as abnormal (Verification is abnormal, recommend SMS verification for you). Upstream SMS OTP was not dispatched.",
                "Ensure phone number is correct and active. BIGO did not dispatch the SMS. Retry in a few minutes or verify the account in the official BIGO LIVE app.",
                false, 60
        ));
        register(new ErrorGuidance(
                531, "ACCOUNT_BANNED", AuthenticationState.ACCOUNT_LOCKED,
                "Account Banned (531)",
                "Official APK (bf3.java, remapped to 25 / R.string.f1u): Account is banned or suspended by BIGO.",
                "Contact BIGO LIVE support via the official app.",
                false, 0
        ));
        register(new ErrorGuidance(
                544, "CAPTCHA_REQUIRED", AuthenticationState.VERIFICATION_REQUIRED,
                "Interactive CAPTCHA Required (544/545)",
                "Official APK (CommonFillPhoneNumberFragment:1904): Upstream requires interactive CAPTCHA challenge.",
                "Complete the CAPTCHA verification inside the official BIGO LIVE app.",
                false, 0
        ));
        register(new ErrorGuidance(
                429, "RATE_LIMIT_EXCEEDED", AuthenticationState.SERVER_REJECTED,
                "Too Many Attempts / Rate Limited (429)",
                "Upstream BIGO rate limits were triggered due to frequent login or SMS requests.",
                "Respect the cooldown period and wait before attempting again.",
                true, 60
        ));
        register(new ErrorGuidance(
                453, "SMS_RESEND_RESTRICTED", AuthenticationState.SERVER_REJECTED,
                "SMS Resend Limit Reached (453)",
                "Daily or per-minute SMS OTP quota reached for this phone number or device.",
                "Wait for the SMS cooldown window to expire or sign in using Phone + Password instead.",
                true, 120
        ));
        register(new ErrorGuidance(
                466, "TEMPORARY_COOLDOWN", AuthenticationState.SERVER_REJECTED,
                "Temporary Cooldown Active (466)",
                "BIGO server enforced a temporary 60-second cooldown between authentication attempts.",
                "Wait at least 60 seconds before retrying.",
                true, 60
        ));
        register(new ErrorGuidance(
                526, "DEVICE_VERIFICATION_REQUIRED", AuthenticationState.VERIFICATION_REQUIRED,
                "New Device Verification Required (526)",
                "BIGO requires additional device verification before issuing a Linkd session.",
                "Approve the login or verify your account inside the official BIGO LIVE mobile application.",
                false, 0
        ));
        register(new ErrorGuidance(
                527, "ATTESTATION_OR_COOKIE_REJECTED", AuthenticationState.BLOCKED_BY_EXTERNAL_AUTHORIZATION,
                "Hardware Attestation or Session Validation Failed (527)",
                "Linkd gateway rejected session validation (rCode 527). Official mobile TEE attestation or a fresh LBS session cookie is required.",
                "Re-authenticate with Phone + Password to issue a fresh LBS session ticket; do not attempt to bypass attestation.",
                true, 10
        ));
        register(new ErrorGuidance(
                530, "ACCOUNT_BANNED_OR_SUSPENDED", AuthenticationState.ACCOUNT_LOCKED,
                "Account Suspended (530)",
                "Upstream BIGO server indicated this account is suspended or banned.",
                "Contact BIGO LIVE support via the official app.",
                false, 0
        ));
        register(new ErrorGuidance(
                440, "PROVIDER_NOT_CONFIGURED", AuthenticationState.PROVIDER_NOT_CONFIGURED,
                "Provider Not Configured (440)",
                "Client credentials, registered App ID, or redirect URI have not been configured for this provider.",
                "Configure official provider credentials or use Phone / QR authentication.",
                false, 0
        ));
        register(new ErrorGuidance(
                441, "PROVIDER_AUTH_REQUIRED", AuthenticationState.PROVIDER_AUTH_REQUIRED,
                "Provider Authorization Required (441)",
                "Interactive user authorization or hardware TEE token required from identity provider.",
                "Perform legitimate provider sign-in on an authorized platform or scan the official desktop QR code with your mobile app.",
                true, 0
        ));
        register(new ErrorGuidance(
                442, "PROVIDER_AUTH_FAILED", AuthenticationState.PROVIDER_AUTH_FAILED,
                "Provider Authorization Failed (442)",
                "Identity provider declined credentials or user authentication challenge failed.",
                "Verify your login credentials with the identity provider and retry.",
                true, 0
        ));
        register(new ErrorGuidance(
                443, "PROVIDER_NOT_SUPPORTED_ON_PLATFORM", AuthenticationState.PROVIDER_NOT_SUPPORTED_ON_PLATFORM,
                "Provider Not Supported on Current Platform (443)",
                "Provider relies on platform-exclusive services (e.g. Huawei HMS, Apple Keychain, Google Play Services) unavailable on Windows desktop.",
                "Use the official BIGO LIVE mobile application or sign in using Phone + Password / Desktop QR Code.",
                false, 0
        ));
        register(new ErrorGuidance(
                444, "BIGO_FEDERATION_UNAVAILABLE", AuthenticationState.BIGO_FEDERATION_UNAVAILABLE,
                "BIGO Federation Unavailable (444)",
                "BIGO LBS does not offer desktop federation for this third-party provider; requires mobile app binding.",
                "Link this provider to your phone number in the official BIGO LIVE app under Settings -> Account Management.",
                false, 0
        ));
        register(new ErrorGuidance(
                445, "BIGO_AUTH_REJECTED", AuthenticationState.BIGO_AUTH_REJECTED,
                "BIGO Upstream Authentication Rejected (445)",
                "BIGO LBS rejected provider identity token with error code (e.g. invalid/expired token or untrusted origin).",
                "Ensure token is fresh and signed by the legitimate provider for BIGO's registered client ID.",
                false, 0
        ));
        register(new ErrorGuidance(
                446, "ACCOUNT_IDENTITY_MISMATCH", AuthenticationState.ACCOUNT_IDENTITY_MISMATCH,
                "Account Identity Mismatch (446)",
                "Authenticated provider identity does not match the bound BIGO account UID.",
                "Sign in with the provider account specifically linked to this BIGO UID.",
                false, 0
        ));
        register(new ErrorGuidance(
                447, "AUTHORIZATION_CANCELLED", AuthenticationState.AUTHORIZATION_CANCELLED,
                "Authorization Cancelled (447)",
                "User cancelled provider authorization dialog or authorization request timed out.",
                "Restart the login process when ready.",
                true, 0
        ));
    }

    private static void register(ErrorGuidance g) {
        CATALOG.put(g.code, g);
    }

    public static ErrorGuidance resolve(int resCode) {
        ErrorGuidance known = CATALOG.get(resCode);
        if (known != null) {
            return known;
        }
        return new ErrorGuidance(
                resCode,
                "UPSTREAM_ERROR_" + resCode,
                AuthenticationState.SERVER_REJECTED,
                "Upstream Server Rejection (" + resCode + ")",
                "BIGO server returned error code " + resCode + ".",
                "Verify credentials and account standing in the official BIGO LIVE app.",
                false,
                0
        );
    }

    public static ErrorGuidance resolveByKey(String errorKey) {
        if (errorKey == null || errorKey.isBlank()) {
            return resolve(401);
        }
        for (ErrorGuidance g : CATALOG.values()) {
            if (errorKey.equalsIgnoreCase(g.errorKey)) {
                return g;
            }
        }
        return resolve(401);
    }

    public static List<Map<String, Object>> toCatalogList() {
        List<Map<String, Object>> list = new ArrayList<>();
        for (ErrorGuidance g : CATALOG.values()) {
            list.add(g.toMap());
        }
        return list;
    }

    private AuthErrorCatalog() {}
}
