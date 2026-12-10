package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountPolicyGuard;
import com.bigoplatform.accounts.CredentialRejectionLatch;
import com.bigoplatform.accounts.LbsLoginCircuitBreaker;
import com.bigoplatform.accounts.MobileAuthenticationService;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.safety.ProviderSafetyStateStore;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Release 8a: one place that decides whether an operator-initiated lottery handler (finish-condition, claim-reward,
 * participate) may send anything to the provider right now.
 *
 * <p>Local reads only, never a network call. Fails closed: if a safety source cannot be read, the answer is "blocked".
 * It mirrors the release-6 sweep gate (emergency pause, persisted pause, directory circuit, LBS breaker, credential
 * latch) for the handlers that the sweep gate does not cover, plus the per-account blacklist / kicked / latch check.
 * It can only refuse; it never enables anything.
 */
public final class ProviderDispatchGate {

    private ProviderDispatchGate() {}

    /** Why a provider dispatch for {@code accountId} must not happen now, or null when it may. */
    public static String blockReason(LotteryService lotteryService,
                                     ProviderSafetyStateStore providerSafetyStore,
                                     MobileAuthenticationService mobileAuthService,
                                     String accountId) {
        try {
            long now = System.currentTimeMillis();
            if (lotteryService != null && lotteryService.isEmergencyPaused()) return "EMERGENCY_PAUSE";
            // Release 8 integration QA: the release-6 participation 466 breaker ("466 = hard stop") lives in the
            // LotteryService protection state and is only reachable through its public read-only snapshot. 8A was written
            // before release 6 and did not consult it, so an operator finish-condition / claim-reward could join and
            // dispatch while it was open. An unreadable snapshot fails closed.
            if (lotteryService != null) {
                Map<String, Object> protection = lotteryService.getParticipationProtectionSnapshot();
                if (protection == null) return "PROVIDER_SAFETY_UNREADABLE";
                if (Boolean.TRUE.equals(protection.get("participation466Open"))) return "PARTICIPATION_466_BREAKER_OPEN";
            }
            // Release 8 integration QA: callers that pass no store (LotteryParticipateHandler) still get the per-account
            // provider restriction check, from the store MobileAuthenticationService owns.
            if (providerSafetyStore == null && mobileAuthService != null) {
                providerSafetyStore = mobileAuthService.getProviderSafetyStateStore();
            }
            if (providerSafetyStore != null) {
                if (providerSafetyStore.isEmergencyPaused()) return "PERSISTED_EMERGENCY_PAUSE";
                if (providerSafetyStore.getDirectoryCircuitOpenUntilMs() > now) return "DIRECTORY_CIRCUIT_OPEN";
                Long restrictedUntil = accountId != null ? providerSafetyStore.getActiveAccountRestrictions().get(accountId) : null;
                if (restrictedUntil != null && restrictedUntil > now) return "ACCOUNT_PROVIDER_RESTRICTED";
            }
            if (mobileAuthService != null) {
                ProviderSafetyStateStore masStore = mobileAuthService.getProviderSafetyStateStore();
                if (masStore != null && masStore != providerSafetyStore && masStore.isEmergencyPaused()) return "PERSISTED_EMERGENCY_PAUSE";
                if (mobileAuthService.getDirectoryCircuitOpenUntil() > now) return "DIRECTORY_CIRCUIT_OPEN";
                LbsLoginCircuitBreaker lbs = mobileAuthService.getLbsLoginCircuitBreaker();
                if (lbs != null && lbs.isOpen()) return "LBS_BREAKER_OPEN";
                CredentialRejectionLatch latch = mobileAuthService.getCredentialRejectionLatch();
                if (latch != null && latch.isFailClosedAll()) return "CREDENTIAL_LATCH_FAIL_CLOSED";
                if (latch != null && accountId != null && latch.isLatched(accountId)) return "CREDENTIAL_LATCHED";
            }
            if (accountId != null) {
                String code = AccountPolicyGuard.automatedAuthBlockCode(accountId);
                if (code != null) return code;
            }
            return null;
        } catch (Exception e) {
            return "PROVIDER_SAFETY_UNREADABLE";
        }
    }

    /** The refusal body sent when {@link #blockReason} is non-null. Nothing was sent and nothing was recorded. */
    public static Map<String, Object> refusal(String reason, String eventId, String accountId) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("success", false);
        m.put("errorCode", "BLOCKED_BY_PROVIDER_SAFETY");
        m.put("blockReason", reason);
        m.put("eventId", eventId);
        m.put("accountId", accountId);
        m.put("participationStatus", "NOT_SUBMITTED");
        m.put("participationConfirmed", false);
        m.put("requestTransmitted", false);
        m.put("awardClaimed", false);
        m.put("verifiedReward", null);
        m.put("upstreamResCode", null);
        m.put("noNetworkCall", true);
        m.put("message", "Nothing was sent to BIGO: provider-safety gate " + reason
                + " is active (emergency pause, circuit breaker or credential latch). Clear it explicitly first.");
        return m;
    }
}
