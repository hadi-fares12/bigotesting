package com.bigoplatform;

import com.bigoplatform.accounts.MobileLinkdClient;

/**
 * SAFETY: This is NOT a JUnit test (no @Test methods) and is never run by `./gradlew test`. It is a
 * manual CLI probe utility that makes REAL network calls to BIGO's actual production LBS
 * infrastructure. It requires an explicit opt-in environment variable before it will do anything.
 *
 * The email/hash fixture previously hardcoded here (a real-looking third-party Gmail address, not an
 * obvious placeholder, plus an MD5-looking hash) has been replaced with a fictional placeholder value
 * below. The real original value is NOT retained anywhere in this file, including in this comment --
 * see the coordinator's credential-rotation assessment for handling of the original value, which
 * should be treated as exposed PII/credential material wherever else it may appear (git history,
 * logs, backups, other source files).
 */
public class TestDirectGmailLogin {
    public static void main(String[] args) {
        if (!"yes".equals(System.getenv("ALLOW_LIVE_BIGO_NETWORK_CALLS"))) {
            System.err.println("REFUSING TO RUN: TestDirectGmailLogin makes REAL network calls to BIGO's");
            System.err.println("production LBS infrastructure.");
            System.err.println("Set ALLOW_LIVE_BIGO_NETWORK_CALLS=yes to proceed, only with explicit owner authorization.");
            System.exit(2);
            return;
        }
        System.out.println("=================================================");
        System.out.println("Testing Direct Java Login for: placeholder.test.account@example.invalid");
        System.out.println("=================================================");

        MobileLinkdClient client = new MobileLinkdClient(null);

        System.out.println("\n[Test 1] Dispatching PCS_LoginLbs with placeholder token...");
        MobileLinkdClient.MobileAuthNetworkResult res = client.executeGoogleMobileLogin(
                "placeholder.test.account@example.invalid",
                "00000000000000000000000000000000",
                null
        );

        System.out.println("\nResult from Live BIGO LBS Server:");
        System.out.println("  isSuccess: " + res.isSuccess);
        System.out.println("  state: " + res.state);
        System.out.println("  resCode: " + res.resCode);
        System.out.println("  verifiedUid: " + res.verifiedUid);
        System.out.println("  failureReason: " + res.failureReason);
        System.out.println("  failureSource: " + res.failureSource);
        System.out.println("  assignedLinkdServers: " + (res.linkdServers != null ? res.linkdServers.size() : 0));

        System.out.println("\n=================================================");
        System.out.println("EXPLANATION:");
        System.out.println("BIGO LBS server response code: " + res.resCode);
        if (res.resCode == 400 || res.resCode == 401 || res.resCode == 500) {
            System.out.println("BIGO upstream LBS strictly rejected 'placeholder.test.account@example.invalid' because it is a raw email string.");
            System.out.println("Google identity verification in BIGO APK requires a cryptographic ID token issued by Google Play Services or Google OAuth consent.");
        }
        System.out.println("=================================================");
    }
}
