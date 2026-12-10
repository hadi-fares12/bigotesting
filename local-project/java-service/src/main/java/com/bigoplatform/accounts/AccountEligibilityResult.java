package com.bigoplatform.accounts;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Result model for individual account eligibility against a Fan Lottery event.
 * Complies with the 6 canonical states:
 * - ELIGIBLE_VERIFIED
 * - REQUIREMENT_INCOMPLETE
 * - SESSION_EXPIRED
 * - AUTHORIZATION_REQUIRED
 * - ELIGIBILITY_UNKNOWN
 * - NOT_ELIGIBLE
 */
public class AccountEligibilityResult {
    public final String accountId;
    public final String bigoId;
    public final String displayName;
    public final String actId;
    public final String roomId;
    public final String broadcasterId;
    public final String state;
    public final String reason;
    public final int condType;
    public final String condLabel;
    public final int requiredDiamonds;
    public final Integer accountDiamonds;
    public final boolean membershipRequired;
    public final boolean membershipVerified;
    public final boolean sessionValid;
    public final String sessionStatus;
    public final boolean serverConfirmed;
    public final String evaluatedAt;

    public AccountEligibilityResult(
        String accountId,
        String bigoId,
        String displayName,
        String actId,
        String roomId,
        String broadcasterId,
        String state,
        String reason,
        int condType,
        String condLabel,
        int requiredDiamonds,
        Integer accountDiamonds,
        boolean membershipRequired,
        boolean membershipVerified,
        boolean sessionValid,
        String sessionStatus,
        boolean serverConfirmed,
        String evaluatedAt
    ) {
        this.accountId = accountId;
        this.bigoId = bigoId;
        this.displayName = displayName;
        this.actId = actId;
        this.roomId = roomId;
        this.broadcasterId = broadcasterId;
        this.state = state;
        this.reason = reason;
        this.condType = condType;
        this.condLabel = condLabel;
        this.requiredDiamonds = requiredDiamonds;
        this.accountDiamonds = accountDiamonds;
        this.membershipRequired = membershipRequired;
        this.membershipVerified = membershipVerified;
        this.sessionValid = sessionValid;
        this.sessionStatus = sessionStatus;
        this.serverConfirmed = serverConfirmed;
        this.evaluatedAt = evaluatedAt;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("accountId", accountId);
        map.put("bigoId", bigoId);
        map.put("displayName", displayName);
        map.put("actId", actId);
        map.put("roomId", roomId);
        map.put("broadcasterId", broadcasterId);
        map.put("state", state);
        map.put("reason", reason);

        Map<String, Object> details = new LinkedHashMap<>();
        details.put("condType", condType);
        details.put("condLabel", condLabel);
        details.put("requiredDiamonds", requiredDiamonds);
        details.put("accountDiamonds", accountDiamonds);
        details.put("membershipRequired", membershipRequired);
        details.put("membershipVerified", membershipVerified);
        details.put("sessionValid", sessionValid);
        details.put("sessionStatus", sessionStatus);
        details.put("serverConfirmed", serverConfirmed);

        map.put("conditionDetails", details);
        map.put("evaluatedAt", evaluatedAt);
        return map;
    }
}
