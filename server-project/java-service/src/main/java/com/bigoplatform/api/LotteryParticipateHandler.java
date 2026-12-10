package com.bigoplatform.api;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.ParticipationRecord;
import com.bigoplatform.protocol.PCS_RoomLotteryFinishCondReq;
import com.bigoplatform.security.AuthInterceptor;
import com.bigoplatform.util.JsonUtil;
import com.sun.net.httpserver.HttpExchange;

import java.util.*;

/**
 * V57.1 Authoritative Lottery Participation Handler.
 * 1. Rejects nonexistent, expired, or locally constructed lottery event IDs before creating any participation request.
 * 2. Requires a valid, current event record from an authorized source.
 * 3. Separates local validation errors (INVALID_EVENT_ID, EVENT_NOT_FOUND, EVENT_EXPIRED),
 *    authorization gate errors (LINKD_AUTHORIZATION_UNAVAILABLE),
 *    and upstream errors/confirmations (UPSTREAM_REQUEST_REJECTED, UPSTREAM_CONFIRMATION_RECEIVED).
 * 4. Only assigns a server response code (resCode) when actually received from the external service.
 */
public class LotteryParticipateHandler extends BaseHttpHandler {
    private final AccountCoordinator coordinator;
    private final LotteryService lotteryService;
    private final com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService;

    public LotteryParticipateHandler(AuthInterceptor authInterceptor, AccountCoordinator coordinator) {
        this(authInterceptor, coordinator, null, null);
    }

    public LotteryParticipateHandler(AuthInterceptor authInterceptor, AccountCoordinator coordinator, LotteryService lotteryService) {
        this(authInterceptor, coordinator, lotteryService, null);
    }

    public LotteryParticipateHandler(AuthInterceptor authInterceptor, AccountCoordinator coordinator, LotteryService lotteryService, com.bigoplatform.accounts.MobileAuthenticationService mobileAuthService) {
        super(authInterceptor);
        this.coordinator = coordinator;
        this.lotteryService = lotteryService;
        this.mobileAuthService = mobileAuthService;
    }

    @Override
    protected void handleRequest(HttpExchange exchange) throws Exception {
        if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
            sendJson(exchange, 405, Map.of("error", "METHOD_NOT_ALLOWED"));
            return;
        }

        String body = readRequestBody(exchange);
        Map<String, Object> parsed = JsonUtil.parseObject(body);
        Map<String, Object> req = new LinkedHashMap<>(parsed != null ? parsed : Collections.emptyMap());
        // Release 8a (defects 1/2): over HTTP the caller can never supply the provider's answer. These keys used to let
        // any caller record PARTICIPATION_CONFIRMED / RESULT_VERIFIED / REWARD_VERIFIED without a single packet sent.
        // Only a PCS_RoomLotteryFinishCondRes decoded inside evaluateAndExecuteParticipation can confirm.
        boolean forgedFieldsIgnored = false;
        for (String k : CLIENT_FORGEABLE_KEYS) {
            if (req.remove(k) != null) forgedFieldsIgnored = true;
        }
        String accountId = req.get("accountId") != null ? String.valueOf(req.get("accountId")) : null;
        if (mobileAuthService != null) {
            String gate = ProviderDispatchGate.blockReason(lotteryService, null, mobileAuthService, accountId);
            if (gate != null) {
                Map<String, Object> refused = ProviderDispatchGate.refusal(gate,
                        req.get("actId") != null ? String.valueOf(req.get("actId")) : (req.get("eventId") != null ? String.valueOf(req.get("eventId")) : null),
                        accountId);
                if (forgedFieldsIgnored) refused.put("clientSuppliedResultIgnored", true);
                sendJson(exchange, 423, refused);
                return;
            }
        }
        Map<String, Object> result = evaluateAndExecuteParticipation(req);
        if (forgedFieldsIgnored && result != null) {
            result = new LinkedHashMap<>(result);
            result.put("clientSuppliedResultIgnored", true);
        }
        sendJson(exchange, 200, result);
    }

    /** Release 8a: request keys that describe a provider answer; never accepted from an HTTP caller. */
    static final List<String> CLIENT_FORGEABLE_KEYS = List.of(
            "upstreamResCode", "upstreamSeqId", "awaitingConfirmation", "resultVerified", "rewardVerified");

    public Map<String, Object> evaluateAndExecuteParticipation(Map<String, Object> req) {
        if (req == null) {
            req = Collections.emptyMap();
        }
        String accountId = req.get("accountId") != null ? String.valueOf(req.get("accountId")) : null;
        String actId = req.get("actId") != null ? String.valueOf(req.get("actId")) : (req.get("eventId") != null ? String.valueOf(req.get("eventId")) : null);
        int anchorUid = req.get("anchorUid") instanceof Number n ? n.intValue() : 0;
        long roomId = 0L;
        if (req.get("roomId") instanceof Number n) {
            roomId = n.longValue();
        } else if (req.get("roomId") != null) {
            try {
                roomId = Long.parseLong(String.valueOf(req.get("roomId")).trim());
            } catch (NumberFormatException ignored) {
                roomId = -1L;
            }
        }
        String content = req.get("content") != null ? String.valueOf(req.get("content")) : "666";

        // 1. Validate Event ID, Room ID, Broadcaster UID, Expiration, and Provenance
        if (lotteryService != null) {
            LotteryService.EventValidationResult validation = lotteryService.validateEventForParticipation(
                actId,
                roomId > 0 ? roomId : null,
                anchorUid > 0 ? anchorUid : null
            );

            if (!validation.valid) {
                return buildRejectedResponse(
                    accountId,
                    actId,
                    roomId > 0 ? String.valueOf(roomId) : null,
                    anchorUid > 0 ? anchorUid : null,
                    validation.errorCode,
                    "LOCAL_VALIDATION",
                    validation.message,
                    null,
                    null
                );
            }

            LotteryService.VerifiedLotteryEvent verifiedEvent = validation.event;
            roomId = verifiedEvent.roomId;
            anchorUid = verifiedEvent.anchorUid;
            actId = verifiedEvent.eventId;
        } else if (LotteryService.isInvalidOrSyntheticEventId(actId) || roomId <= 0) {
            return buildRejectedResponse(
                accountId,
                actId,
                roomId > 0 ? String.valueOf(roomId) : null,
                anchorUid > 0 ? anchorUid : null,
                "INVALID_EVENT_ID",
                "LOCAL_VALIDATION",
                "Invalid or missing lottery event ID or room ID. Constructing an event ID from a room ID is prohibited.",
                null,
                null
            );
        }

        // 2. Check Account and Linkd Authorization
        AccountContext acc = (coordinator != null && accountId != null) ? coordinator.getAccount(accountId) : null;
        boolean isLinkdAuthorized = acc != null && acc.isLinkdAuthenticated() && acc.isSessionValid();

        if (!isLinkdAuthorized) {
            return buildRejectedResponse(
                accountId,
                actId,
                String.valueOf(roomId),
                anchorUid,
                "LINKD_AUTHORIZATION_UNAVAILABLE",
                "AUTHORIZATION_GATE",
                "Direct upstream participation RPC (PCS_RoomLotteryFinishCondReq URI 336623) was not transmitted: mobile Linkd session is required (code 527: LINKD_LOGIN_FAIL_INVALID_COOKIE). Re-authenticate via Phone login.",
                null,
                null
            );
        }

        // 3. Serialize source-faithful PCS_RoomLotteryFinishCondReq only after event and Linkd session are verified
        int generatedSeqId = (int) (System.currentTimeMillis() & 0x7FFFFFFF);
        PCS_RoomLotteryFinishCondReq protoReq = new PCS_RoomLotteryFinishCondReq(
            generatedSeqId,
            anchorUid,
            roomId,
            (byte) 0,
            content,
            actId
        );
        byte[] packet = protoReq.toFramedPacket();

        // 4. Evaluate whether an external server response code was actually received
        Integer upstreamResCode = req.get("upstreamResCode") instanceof Number n ? n.intValue() : null;
        Integer upstreamSeqId = req.get("upstreamSeqId") instanceof Number n ? n.intValue() : null;
        boolean awaitingConfirmation = Boolean.TRUE.equals(req.get("awaitingConfirmation"));
        Boolean rewardVerified = req.get("rewardVerified") instanceof Boolean b ? b : null;
        Boolean resultVerified = req.get("resultVerified") instanceof Boolean b ? b : null;

        if (awaitingConfirmation && upstreamResCode == null) {
            if (lotteryService != null && accountId != null) {
                ParticipationRecord rec = lotteryService.getParticipationRecord(accountId, actId);
                if (rec == null) {
                    rec = ParticipationRecord.initialUnentered(accountId, actId, String.valueOf(roomId));
                    lotteryService.recordParticipation(rec);
                }
                rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT_DISPATCH", "PCS_RoomLotteryFinishCondReq dispatched");
                rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD_GATEWAY", "In-flight uplink awaiting URI 336879");
            }
            Map<String, Object> awaiting = new LinkedHashMap<>();
            awaiting.put("success", false);
            awaiting.put("accountId", accountId);
            awaiting.put("actId", actId);
            awaiting.put("roomId", String.valueOf(roomId));
            awaiting.put("anchorUid", anchorUid);
            awaiting.put("errorCode", "AWAITING_CONFIRMATION");
            awaiting.put("statusClassification", "AWAITING_CONFIRMATION");
            awaiting.put("errorSource", null);
            awaiting.put("participationStatus", "AWAITING_CONFIRMATION");
            awaiting.put("state", "AWAITING_CONFIRMATION");
            awaiting.put("nextState", "PARTICIPATION_CONFIRMED");
            awaiting.put("serverConfirmed", false);
            awaiting.put("queuedLocally", false);
            awaiting.put("awaitingResult", false);
            awaiting.put("nextButtonState", "AWAITING_CONFIRMATION");
            awaiting.put("resCode", null);
            awaiting.put("seqId", generatedSeqId);
            awaiting.put("marshalledUri", PCS_RoomLotteryFinishCondReq.URI);
            awaiting.put("framedPacketSize", packet.length);
            awaiting.put("framedPacketBase64", Base64.getEncoder().encodeToString(packet));
            awaiting.put("message", "Participation request dispatched; awaiting upstream server acknowledgment (PCS_RoomLotteryFinishCondRes URI 336879).");
            return awaiting;
        }

        if (upstreamResCode == null && mobileAuthService != null && accountId != null) {
            boolean joinedRoom = false;
            try {
                // 1. Enter room to establish persistent audience Linkd socket and record presence
                var enterRes = mobileAuthService.enterLiveRoom(accountId, roomId, anchorUid);
                if (enterRes != null && enterRes.joinVerified) {
                    joinedRoom = true;
                    if (lotteryService != null) {
                        lotteryService.recordAccountRoomPresence(accountId, roomId, anchorUid, actId, "LINKD_LIVE_SOCKET");
                    }
                } else if (enterRes != null && enterRes.resCode > 0) {
                    upstreamResCode = enterRes.resCode;
                }
            } catch (Exception ignored) {}
            // Release 8a: a failed join without a provider resCode stays "no provider answer" (upstreamResCode == null,
            // reported as not transmitted below). It used to be turned into a made-up resCode 403 rejection.

            if (joinedRoom) {
            // 2. Broadcast passkey to live room chat if content provided
            if (content != null && !content.isBlank()) {
                try {
                    mobileAuthService.sendLiveChatMessage(accountId, roomId, content.trim(), anchorUid);
                } catch (Exception ignored) {}
            }

            // 3. Dispatch finish condition over authentic Linkd socket
            try {
                com.bigoplatform.accounts.MobileLinkdClient.FinishConditionDispatchResult netRes =
                        mobileAuthService.dispatchFinishCondition(accountId, protoReq);
                if (netRes != null && netRes.requestTransmitted && netRes.response != null) {
                    upstreamResCode = netRes.response.getResCode();
                    upstreamSeqId = netRes.response.getSeqId();
                }
            } catch (Exception ignored) {}
            }
        }

        if (upstreamResCode == null) {
            Map<String, Object> notTransmitted = buildRejectedResponse(
                accountId,
                actId,
                String.valueOf(roomId),
                anchorUid,
                "LINKD_AUTHORIZATION_UNAVAILABLE",
                "AUTHORIZATION_GATE",
                "Participation packet serialized for verified event, but upstream Linkd transport did not return a server confirmation.",
                null,
                null
            );
            notTransmitted.put("marshalledUri", PCS_RoomLotteryFinishCondReq.URI);
            notTransmitted.put("framedPacketSize", packet.length);
            notTransmitted.put("framedPacketBase64", Base64.getEncoder().encodeToString(packet));
            return notTransmitted;
        }

        if (upstreamResCode != 0 && upstreamResCode != 200) {
            if (lotteryService != null && accountId != null) {
                ParticipationRecord rec = lotteryService.getParticipationRecord(accountId, actId);
                if (rec == null) {
                    rec = ParticipationRecord.initialUnentered(accountId, actId, String.valueOf(roomId));
                    lotteryService.recordParticipation(rec);
                }
                rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT_DISPATCH", "PCS_RoomLotteryFinishCondReq dispatched");
                rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REJECTED, "PCS_RoomLotteryFinishCondRes (URI 336879)", "Rejected with upstream resCode=" + upstreamResCode);
            }
            Map<String, Object> upstreamRejected = buildRejectedResponse(
                accountId,
                actId,
                String.valueOf(roomId),
                anchorUid,
                "UPSTREAM_REQUEST_REJECTED",
                "UPSTREAM_SERVER",
                "Upstream BIGO server rejected participation request with resCode=" + upstreamResCode + ".",
                upstreamResCode,
                upstreamSeqId != null ? upstreamSeqId : generatedSeqId
            );
            upstreamRejected.put("v60State", "PARTICIPATION_REJECTED");
            upstreamRejected.put("marshalledUri", PCS_RoomLotteryFinishCondReq.URI);
            upstreamRejected.put("framedPacketSize", packet.length);
            upstreamRejected.put("framedPacketBase64", Base64.getEncoder().encodeToString(packet));
            return upstreamRejected;
        }

        // 5. Upstream Confirmation Received (resCode == 0 or 200)
        String finalPartStatus = "PARTICIPATION_CONFIRMED";
        if (Boolean.TRUE.equals(rewardVerified)) {
            finalPartStatus = "REWARD_VERIFIED";
        } else if (Boolean.TRUE.equals(resultVerified)) {
            finalPartStatus = "RESULT_VERIFIED";
        }

        if (lotteryService != null && accountId != null) {
            ParticipationRecord rec = lotteryService.getParticipationRecord(accountId, actId);
            if (rec == null) {
                rec = ParticipationRecord.initialUnentered(accountId, actId, String.valueOf(roomId));
                lotteryService.recordParticipation(rec);
            }
            rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_REQUESTED, "CLIENT_DISPATCH", "PCS_RoomLotteryFinishCondReq dispatched");
            rec.advanceTo(ParticipationRecord.ParticipationState.AWAITING_SERVER_CONFIRMATION, "LINKD_GATEWAY", "In-flight uplink");
            rec.advanceTo(ParticipationRecord.ParticipationState.PARTICIPATION_CONFIRMED, "PCS_RoomLotteryFinishCondRes (URI 336879)", "Confirmed with upstream resCode=" + upstreamResCode);
            if (Boolean.TRUE.equals(resultVerified) || Boolean.TRUE.equals(rewardVerified)) {
                rec.advanceTo(ParticipationRecord.ParticipationState.WAITING_FOR_DRAW, "LINKD_GATEWAY", "Waiting for draw");
                rec.advanceTo(ParticipationRecord.ParticipationState.RESULT_CONFIRMED, "PSC_RoomLotteryPrizeNotify (URI 337135)", "Draw result verified");
            }
            if (Boolean.TRUE.equals(rewardVerified)) {
                rec.advanceTo(ParticipationRecord.ParticipationState.REWARD_VERIFIED, "PCS_RoomLotteryTakeAwardRes", "Reward verified");
            }
        }

        Map<String, Object> confirmed = new LinkedHashMap<>();
        confirmed.put("success", true);
        confirmed.put("accountId", accountId);
        confirmed.put("actId", actId);
        confirmed.put("roomId", String.valueOf(roomId));
        confirmed.put("anchorUid", anchorUid);
        confirmed.put("errorCode", "UPSTREAM_CONFIRMATION_RECEIVED");
        confirmed.put("statusClassification", "UPSTREAM_CONFIRMATION_RECEIVED");
        confirmed.put("errorSource", null);
        confirmed.put("participationStatus", finalPartStatus);
        confirmed.put("v60State", finalPartStatus);
        confirmed.put("state", "UPSTREAM_CONFIRMATION_RECEIVED");
        confirmed.put("nextState", Boolean.TRUE.equals(rewardVerified) ? "COMPLETED" : "WAITING_FOR_DRAW");
        confirmed.put("serverConfirmed", true);
        confirmed.put("queuedLocally", false);
        confirmed.put("awaitingResult", !Boolean.TRUE.equals(resultVerified) && !Boolean.TRUE.equals(rewardVerified));
        confirmed.put("nextButtonState", Boolean.TRUE.equals(rewardVerified) ? "REWARD_CLAIMED" : "AWAITING_DRAW_RESULT");
        confirmed.put("resCode", upstreamResCode);
        confirmed.put("seqId", upstreamSeqId != null ? upstreamSeqId : generatedSeqId);
        confirmed.put("marshalledUri", PCS_RoomLotteryFinishCondReq.URI);
        confirmed.put("framedPacketSize", packet.length);
        confirmed.put("framedPacketBase64", Base64.getEncoder().encodeToString(packet));
        confirmed.put("message", "Upstream server confirmed lottery participation (PCS_RoomLotteryFinishCondRes URI 336879 resCode=" + upstreamResCode + ").");

        return confirmed;
    }

    public static Map<String, Object> buildRejectedResponse(
        String accountId,
        String actId,
        String roomId,
        Integer anchorUid,
        String errorCode,
        String errorSource,
        String message,
        Integer upstreamResCode,
        Integer upstreamSeqId
    ) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("success", false);
        result.put("accountId", accountId);
        result.put("actId", actId);
        result.put("roomId", roomId);
        result.put("anchorUid", anchorUid);
        result.put("errorCode", errorCode);
        result.put("statusClassification", errorCode);
        result.put("errorSource", errorSource);
        result.put("participationStatus", "NOT_SUBMITTED");
        result.put("state", errorCode);
        result.put("nextState", "UNAVAILABLE");
        result.put("serverConfirmed", false);
        result.put("queuedLocally", false);
        result.put("awaitingResult", false);
        result.put("nextButtonState", "UNAVAILABLE");
        result.put("resCode", upstreamResCode);
        result.put("seqId", upstreamSeqId);
        result.put("message", message);
        return result;
    }
}
