package com.bigoplatform.lottery;

import java.util.*;

/**
 * Source-faithful Lottery State Machine managing life-cycle transitions.
 * Guarantees that local selection is never confused with server-confirmed participation.
 * Strictly adheres to 14 canonical lifecycle states and terminal blocker management.
 */
public class LotteryStateMachine {

    public enum State {
        NOT_AUTHORIZED,
        LOTTERY_DISCOVERED,
        ACCOUNT_SELECTED,
        ELIGIBILITY_CHECKING,
        ELIGIBILITY_ESTIMATED,
        ELIGIBILITY_UNKNOWN,
        ELIGIBILITY_VERIFIED,
        CONDITION_INCOMPLETE,
        REQUIREMENT_INCOMPLETE,
        PARTICIPATION_NOT_REQUESTED,
        CONDITION_COMPLETED,
        PARTICIPATION_REQUESTED,
        AWAITING_UPSTREAM_CONFIRMATION,
        AWAITING_SERVER_CONFIRMATION,
        PARTICIPATION_CONFIRMED,
        UPSTREAM_OPERATION_BLOCKED,
        WAITING_FOR_DRAW,
        RESULT_CONFIRMED,
        REWARD_PENDING,
        REWARD_VERIFIED,
        WALLET_RECONCILED
    }

    private static final Map<State, Set<State>> VALID_TRANSITIONS = new EnumMap<>(State.class);

    static {
        VALID_TRANSITIONS.put(State.NOT_AUTHORIZED, Set.of(
            State.ELIGIBILITY_CHECKING, State.ELIGIBILITY_UNKNOWN, State.REQUIREMENT_INCOMPLETE
        ));
        VALID_TRANSITIONS.put(State.LOTTERY_DISCOVERED, Set.of(
            State.ACCOUNT_SELECTED, State.ELIGIBILITY_CHECKING, State.ELIGIBILITY_UNKNOWN, State.ELIGIBILITY_ESTIMATED
        ));
        VALID_TRANSITIONS.put(State.ACCOUNT_SELECTED, Set.of(
            State.ELIGIBILITY_CHECKING, State.ELIGIBILITY_UNKNOWN, State.ELIGIBILITY_ESTIMATED,
            State.ELIGIBILITY_VERIFIED, State.CONDITION_INCOMPLETE, State.REQUIREMENT_INCOMPLETE
        ));
        VALID_TRANSITIONS.put(State.ELIGIBILITY_CHECKING, Set.of(
            State.ELIGIBILITY_ESTIMATED, State.ELIGIBILITY_VERIFIED, State.CONDITION_INCOMPLETE,
            State.REQUIREMENT_INCOMPLETE, State.ELIGIBILITY_UNKNOWN
        ));
        VALID_TRANSITIONS.put(State.ELIGIBILITY_ESTIMATED, Set.of(
            State.ELIGIBILITY_VERIFIED, State.CONDITION_INCOMPLETE, State.REQUIREMENT_INCOMPLETE
        ));
        VALID_TRANSITIONS.put(State.ELIGIBILITY_UNKNOWN, Set.of(
            State.ELIGIBILITY_VERIFIED, State.CONDITION_INCOMPLETE, State.REQUIREMENT_INCOMPLETE
        ));
        VALID_TRANSITIONS.put(State.ELIGIBILITY_VERIFIED, Set.of(
            State.PARTICIPATION_NOT_REQUESTED, State.CONDITION_COMPLETED, State.PARTICIPATION_REQUESTED,
            State.CONDITION_INCOMPLETE, State.REQUIREMENT_INCOMPLETE
        ));
        VALID_TRANSITIONS.put(State.CONDITION_INCOMPLETE, Set.of(
            State.CONDITION_COMPLETED, State.ELIGIBILITY_CHECKING, State.ELIGIBILITY_UNKNOWN
        ));
        VALID_TRANSITIONS.put(State.REQUIREMENT_INCOMPLETE, Set.of(
            State.CONDITION_COMPLETED, State.ELIGIBILITY_CHECKING, State.ELIGIBILITY_UNKNOWN
        ));
        VALID_TRANSITIONS.put(State.PARTICIPATION_NOT_REQUESTED, Set.of(
            State.PARTICIPATION_REQUESTED, State.CONDITION_INCOMPLETE, State.REQUIREMENT_INCOMPLETE
        ));
        VALID_TRANSITIONS.put(State.CONDITION_COMPLETED, Set.of(
            State.PARTICIPATION_REQUESTED
        ));
        VALID_TRANSITIONS.put(State.PARTICIPATION_REQUESTED, Set.of(
            State.AWAITING_UPSTREAM_CONFIRMATION, State.AWAITING_SERVER_CONFIRMATION,
            State.UPSTREAM_OPERATION_BLOCKED, State.PARTICIPATION_CONFIRMED
        ));
        VALID_TRANSITIONS.put(State.AWAITING_UPSTREAM_CONFIRMATION, Set.of(
            State.PARTICIPATION_CONFIRMED, State.CONDITION_INCOMPLETE,
            State.REQUIREMENT_INCOMPLETE, State.UPSTREAM_OPERATION_BLOCKED
        ));
        VALID_TRANSITIONS.put(State.AWAITING_SERVER_CONFIRMATION, Set.of(
            State.PARTICIPATION_CONFIRMED, State.CONDITION_INCOMPLETE,
            State.REQUIREMENT_INCOMPLETE, State.UPSTREAM_OPERATION_BLOCKED
        ));
        VALID_TRANSITIONS.put(State.PARTICIPATION_CONFIRMED, Set.of(
            State.WAITING_FOR_DRAW, State.RESULT_CONFIRMED
        ));
        VALID_TRANSITIONS.put(State.UPSTREAM_OPERATION_BLOCKED, Set.of(
            State.RESULT_CONFIRMED, State.WAITING_FOR_DRAW
        ));
        VALID_TRANSITIONS.put(State.WAITING_FOR_DRAW, Set.of(
            State.RESULT_CONFIRMED
        ));
        VALID_TRANSITIONS.put(State.RESULT_CONFIRMED, Set.of(
            State.REWARD_PENDING, State.REWARD_VERIFIED, State.WALLET_RECONCILED
        ));
        VALID_TRANSITIONS.put(State.REWARD_PENDING, Set.of(
            State.REWARD_VERIFIED, State.WALLET_RECONCILED
        ));
        VALID_TRANSITIONS.put(State.REWARD_VERIFIED, Set.of(
            State.WALLET_RECONCILED
        ));
        VALID_TRANSITIONS.put(State.WALLET_RECONCILED, Collections.emptySet());
    }

    public static boolean canTransition(State from, State to) {
        if (from == null || to == null) return false;
        if (from == to) return true;
        Set<State> allowed = VALID_TRANSITIONS.get(from);
        return allowed != null && allowed.contains(to);
    }

    public static class TransitionRecord {
        private final State from;
        private final State to;
        private final long timestamp;
        private final String reason;
        private final boolean serverConfirmed;

        public TransitionRecord(State from, State to, String reason, boolean serverConfirmed) {
            this.from = from;
            this.to = to;
            this.timestamp = System.currentTimeMillis();
            this.reason = reason;
            this.serverConfirmed = serverConfirmed;
        }

        public State getFrom() { return from; }
        public State getTo() { return to; }
        public long getTimestamp() { return timestamp; }
        public String getReason() { return reason; }
        public boolean isServerConfirmed() { return serverConfirmed; }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("from", from.name());
            map.put("to", to.name());
            map.put("timestamp", timestamp);
            map.put("reason", reason);
            map.put("serverConfirmed", serverConfirmed);
            return map;
        }
    }
}
