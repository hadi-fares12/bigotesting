package com.bigoplatform;

import com.bigoplatform.accounts.MobileLinkdClient;

public class TestDirectGmailLogin {
    public static void main(String[] args) {
        System.out.println("=================================================");
        System.out.println("Testing Direct Java Login for: admin@example.invalid");
        System.out.println("=================================================");

        MobileLinkdClient client = new MobileLinkdClient(null);

        System.out.println("\n[Test 1] Dispatching PCS_LoginLbs with 'admin@example.invalid' as token...");
        MobileLinkdClient.MobileAuthNetworkResult res = client.executeGoogleMobileLogin(
                "admin@example.invalid",
                "69c709ca8bc4eba9f4cb69b94af0f115",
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
            System.out.println("BIGO upstream LBS strictly rejected 'admin@example.invalid' because it is a raw email string.");
            System.out.println("Google identity verification in BIGO APK requires a cryptographic ID token issued by Google Play Services or Google OAuth consent.");
        }
        System.out.println("=================================================");
    }
}
