package com.bigoplatform;

import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.LotteryStateMachine;
import com.bigoplatform.protocol.RoomLotteryActMember;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

public class LotteryStateMachineTest {

    @Test
    @DisplayName("Valid state transitions follow strict life-cycle sequence")
    public void testValidTransitions() {
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.LOTTERY_DISCOVERED,
            LotteryStateMachine.State.ACCOUNT_SELECTED
        ));
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.ACCOUNT_SELECTED,
            LotteryStateMachine.State.ELIGIBILITY_VERIFIED
        ));
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.ELIGIBILITY_VERIFIED,
            LotteryStateMachine.State.PARTICIPATION_REQUESTED
        ));
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.PARTICIPATION_REQUESTED,
            LotteryStateMachine.State.AWAITING_SERVER_CONFIRMATION
        ));
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.AWAITING_SERVER_CONFIRMATION,
            LotteryStateMachine.State.PARTICIPATION_CONFIRMED
        ));
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.PARTICIPATION_CONFIRMED,
            LotteryStateMachine.State.WAITING_FOR_DRAW
        ));
        assertTrue(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.WAITING_FOR_DRAW,
            LotteryStateMachine.State.RESULT_CONFIRMED
        ));
    }

    @Test
    @DisplayName("Prohibited transitions prevent synthetic jumping directly to reward")
    public void testProhibitedTransitions() {
        assertFalse(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.LOTTERY_DISCOVERED,
            LotteryStateMachine.State.WALLET_RECONCILED
        ));
        assertFalse(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.ACCOUNT_SELECTED,
            LotteryStateMachine.State.PARTICIPATION_CONFIRMED
        ));
        assertFalse(LotteryStateMachine.canTransition(
            LotteryStateMachine.State.PARTICIPATION_REQUESTED,
            LotteryStateMachine.State.WALLET_RECONCILED
        ));
    }

    @Test
    @DisplayName("Eligibility evaluation correctly enforces condition requirements")
    public void testEligibilityEvaluation() {
        LotteryService service = new LotteryService();
        RoomLotteryActMember member = new RoomLotteryActMember(
            "icon.png", 999, "BroadcasterX", 12345L, 1, 1, 100 // cond 1 = send gift
        );
        service.ingestDirectoryResponse(new com.bigoplatform.protocol.PCS_RoomLotteryGetActListRes() {{
            getActList().add(member);
        }}, "TEST");

        String eventId = "act_12345_999_1_1_100";

        // Account with no session
        Map<String, Object> evalNoSession = service.evaluateEligibility("acc1", eventId, false, false, false, 50);
        assertEquals(LotteryStateMachine.State.ELIGIBILITY_UNKNOWN.name(), evalNoSession.get("state"));
        assertFalse((Boolean) evalNoSession.get("isEligible"));

        // Account with insufficient balance for gift condition
        Map<String, Object> evalNoDiamonds = service.evaluateEligibility("acc2", eventId, true, false, false, 0);
        assertEquals(LotteryStateMachine.State.CONDITION_INCOMPLETE.name(), evalNoDiamonds.get("state"));
        assertFalse((Boolean) evalNoDiamonds.get("isEligible"));

        // Account with sufficient balance
        Map<String, Object> evalEligible = service.evaluateEligibility("acc3", eventId, true, false, false, 10);
        assertEquals(LotteryStateMachine.State.ELIGIBILITY_VERIFIED.name(), evalEligible.get("state"));
        assertTrue((Boolean) evalEligible.get("isEligible"));
    }
}
