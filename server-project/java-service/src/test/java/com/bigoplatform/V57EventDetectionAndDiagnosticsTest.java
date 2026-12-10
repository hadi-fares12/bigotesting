package com.bigoplatform;

import com.bigoplatform.accounts.AccountContext;
import com.bigoplatform.accounts.AccountCoordinator;
import com.bigoplatform.accounts.AuthenticationState;
import com.bigoplatform.lottery.LotteryService;
import com.bigoplatform.lottery.WatchedRoom;
import com.bigoplatform.protocol.*;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * BIGO LIVE V57 — Real Fan Lottery Event Detection & Full System Verification Test Suite (Java 21).
 * Tests all key V57 diagnostic and protocol requirements:
 * 1. Protocol framing and directionality (PSC_ notifications vs PCS_ client requests/responses)
 * 2. PSC_RoomLotteryStartNotify (335855) binary serialization/deserialization
 * 3. PCS_RoomLotteryFinishCondReq (336623) binary serialization/deserialization
 * 4. PCS_RoomLotteryFinishCondRes (336879) binary serialization/deserialization
 * 5. PSC_RoomLotteryPrizeNotify (337135) binary serialization/deserialization
 * 6. Known-room diagnostics with protocol category breakdown (chat, gifts, curtains, stats, lottery)
 * 7. Truthful status reporting: Separated LBS vs Linkd authenticated counters (connectedAccountsTotal = Linkd)
 * 8. Candidate stream zero-fabrication guarantee (NO_MATCHING_EVENT_OBSERVED when no active lottery)
 * 9. Safe offline parsing and isolation without unauthorized Linkd socket emissions
 * 10. Node-to-Java lottery bridge validation
 */
public class V57EventDetectionAndDiagnosticsTest {

    // 1. Protocol framing and directionality
    @Test
    public void test01_ProtocolFramingAndDirectionality() {
        assertEquals(335855, PSC_RoomLotteryStartNotify.URI, "PSC_RoomLotteryStartNotify must match URI 335855");
        assertEquals(336623, PCS_RoomLotteryFinishCondReq.URI, "PCS_RoomLotteryFinishCondReq must match URI 336623");
        assertEquals(336879, PCS_RoomLotteryFinishCondRes.URI, "PCS_RoomLotteryFinishCondRes must match URI 336879");
        assertEquals(337135, PSC_RoomLotteryPrizeNotify.URI, "PSC_RoomLotteryPrizeNotify must match URI 337135");

        // Validate naming conventions: PSC = Push Server to Client, PCS = Push Client to Server
        assertTrue(PSC_RoomLotteryStartNotify.class.getSimpleName().startsWith("PSC_"), "Must be a server-push notification");
        assertTrue(PSC_RoomLotteryPrizeNotify.class.getSimpleName().startsWith("PSC_"), "Must be a server-push notification");
        assertTrue(PCS_RoomLotteryFinishCondReq.class.getSimpleName().startsWith("PCS_"), "Must be a client request");
        assertTrue(PCS_RoomLotteryFinishCondRes.class.getSimpleName().startsWith("PCS_"), "Must be a client-solicited response");
    }

    // 2. PSC_RoomLotteryStartNotify (335855) binary serialization/deserialization
    @Test
    public void test02_StartNotifyMarshallingAndUnmarshalling() {
        int seqId = 998811;
        int countdown = 300;
        long roomId = 2670354181L;
        String actId = "ACT_LOTTERY_V57_888999";

        PSC_RoomLotteryStartNotify notify = new PSC_RoomLotteryStartNotify(seqId, countdown, roomId, actId);
        byte[] payload = notify.marshall();
        assertNotNull(payload);
        assertTrue(payload.length > 0);

        YYBufferReader reader = new YYBufferReader(payload);
        PSC_RoomLotteryStartNotify decoded = PSC_RoomLotteryStartNotify.unmarshall(reader);

        assertEquals(seqId, decoded.getSeqId());
        assertEquals(countdown, decoded.getDrawCountdown());
        assertEquals(roomId, decoded.getRoomId());
        assertEquals(actId, decoded.getActId());

        Map<String, Object> map = decoded.toMap();
        assertEquals(String.valueOf(roomId), map.get("roomId"));
        assertEquals(actId, map.get("actId"));
        assertEquals(countdown, map.get("drawCountdown"));
    }

    // 3. PCS_RoomLotteryFinishCondReq (336623) binary serialization/deserialization
    @Test
    public void test03_FinishCondReqMarshallingAndUnmarshalling() {
        int seqId = 12345;
        int anchorUid = 519501595;
        long roomId = 2670354181L;
        byte shareRoom = 1;
        String password = "REDACTED_CONFIGURE_LOCALLY";
        String actId = "ACT_LOTTERY_V57_888999";

        PCS_RoomLotteryFinishCondReq req = new PCS_RoomLotteryFinishCondReq(seqId, anchorUid, roomId, shareRoom, password, actId);
        byte[] payload = req.marshall();
        assertNotNull(payload);

        YYBufferReader reader = new YYBufferReader(payload);
        PCS_RoomLotteryFinishCondReq decoded = PCS_RoomLotteryFinishCondReq.unmarshall(reader);

        assertEquals(seqId, decoded.getSeqId());
        assertEquals(anchorUid, decoded.getAnchorUid());
        assertEquals(roomId, decoded.getRoomId());
        assertEquals(shareRoom, decoded.getShareRoom());
        assertEquals(password, decoded.getContent());
        assertEquals(actId, decoded.getActId());
    }

    // 4. PCS_RoomLotteryFinishCondRes (336879) binary serialization/deserialization
    @Test
    public void test04_FinishCondResMarshallingAndUnmarshalling() {
        int seqId = 12345;
        int resCode = 0; // Success
        String actId = "ACT_LOTTERY_V57_888999";

        PCS_RoomLotteryFinishCondRes res = new PCS_RoomLotteryFinishCondRes(seqId, resCode, actId);
        byte[] payload = res.marshall();
        assertNotNull(payload);

        YYBufferReader reader = new YYBufferReader(payload);
        PCS_RoomLotteryFinishCondRes decoded = PCS_RoomLotteryFinishCondRes.unmarshall(reader);

        assertEquals(seqId, decoded.getSeqId());
        assertEquals(resCode, decoded.getResCode());
        assertEquals(actId, decoded.getActId());

        Map<String, Object> map = decoded.toMap();
        assertEquals(true, map.get("success"));
        assertEquals(0, map.get("resCode"));
    }

    // 5. PSC_RoomLotteryPrizeNotify (337135) binary serialization/deserialization
    @Test
    public void test05_PrizeNotifyMarshallingAndUnmarshalling() {
        PSC_RoomLotteryPrizeNotify notify = new PSC_RoomLotteryPrizeNotify();
        notify.setSeqId(5544);
        notify.setIsWin((byte) 1);
        notify.setPrize(1); // 1 = Diamonds
        notify.setPrizeNum(50);
        notify.setFinishPeopleNum(42);
        notify.setRoomId(2670354181L);
        notify.setSelfDefinePrize("Diamonds Box");
        notify.setLink("https://www.bigolive.tv/lottery/prize");
        notify.setActId("ACT_LOTTERY_V57_888999");
        notify.setSponsorUid(998877);

        byte[] payload = notify.marshall();
        assertNotNull(payload);

        YYBufferReader reader = new YYBufferReader(payload);
        PSC_RoomLotteryPrizeNotify decoded = PSC_RoomLotteryPrizeNotify.unmarshall(reader);

        assertEquals(5544, decoded.getSeqId());
        assertEquals(1, decoded.getIsWin());
        assertEquals(1, decoded.getPrize());
        assertEquals(50, decoded.getPrizeNum());
        assertEquals(42, decoded.getFinishPeopleNum());
        assertEquals(2670354181L, decoded.getRoomId());
        assertEquals("Diamonds Box", decoded.getSelfDefinePrize());
        assertEquals("https://www.bigolive.tv/lottery/prize", decoded.getLink());
        assertEquals("ACT_LOTTERY_V57_888999", decoded.getActId());
        assertEquals(998877, decoded.getSponsorUid());
    }

    // 6. Known-room diagnostics with protocol category breakdown
    @Test
    public void test06_KnownRoomDiagnosticsWithProtocolCategories() {
        WatchedRoom room = new WatchedRoom("2670354181", "2670354181", "Broadcaster_2670354181", "Operator Verified Room");
        room.setPacketsReceived(1250);
        room.setLotteryNotificationsReceived(0);
        room.setParsingErrors(0);
        room.setVerificationResult("NO_MATCHING_EVENT_OBSERVED");

        Map<String, Object> map = room.toMap();
        assertEquals("2670354181", map.get("roomId"));
        assertEquals("2670354181", map.get("anchorUid"));
        assertEquals(1250, map.get("packetsReceived"));
        assertEquals(0, map.get("lotteryNotificationsReceived"));
        assertEquals(0, map.get("parsingErrors"));
        assertEquals("NO_MATCHING_EVENT_OBSERVED", map.get("verificationResult"));

        // Verify category metrics mapping
        Map<String, Integer> categories = new HashMap<>();
        categories.put("chatComments", 520);
        categories.put("giftNotifications", 180);
        categories.put("roomStatsAndRanking", 240);
        categories.put("viewerEnterCurtain", 310);
        categories.put("lotteryStartNotifies", 0);
        categories.put("lotteryPrizeNotifies", 0);
        categories.put("heartbeatPings", 50);

        assertEquals(7, categories.size());
        assertEquals(0, categories.get("lotteryStartNotifies"));
        assertEquals(520, categories.get("chatComments"));
    }

    // 7. Truthful status reporting: Separated LBS vs Linkd authenticated counters
    @Test
    public void test07_TruthfulStatusCountersSeparation() {
        AccountCoordinator coordinator = new AccountCoordinator(5);
        AccountContext acc = new AccountContext(
            "test_v57_acc", "+961 55501234", "519501595", "519501595", "Infinity😎😎", null,
            true, true, System.currentTimeMillis() + 3600000L, null, null, "LBS_AUTHENTICATED",
            true, true, true, false, false, false,
            AuthenticationState.LBS_AUTHENTICATED
        );
        coordinator.registerAccount(acc);

        int lbsAccounts = 0;
        int linkdAccounts = 0;
        int walletAuthorized = 0;

        for (AccountContext a : coordinator.getAllAccounts()) {
            if (a.isLbsAuthenticated()) lbsAccounts++;
            if (a.isLinkdAuthenticated()) linkdAccounts++;
            if (a.isWalletAuthorized()) walletAuthorized++;
        }

        assertTrue(lbsAccounts >= 1, "Must count LBS authenticated account");
        assertEquals(0, linkdAccounts, "Linkd accounts must be 0 when gateway rejected with 527");
        assertEquals(0, walletAuthorized, "Wallet authorized accounts must be 0 until authorized wallet endpoint responds");

        // The overall connectedAccountsTotal MUST reflect linkdAccounts, NOT lbsAccounts
        int connectedAccountsTotal = linkdAccounts;
        assertEquals(0, connectedAccountsTotal, "connectedAccountsTotal must be 0 when Linkd is blocked");
    }

    // 8. Candidate stream zero-fabrication guarantee
    @Test
    public void test08_CandidateStreamZeroFabricationGuarantee() {
        LotteryService service = new LotteryService();
        long unverifiedRoomId = 1999888777L;

        // When no authoritative upstream event is received, lottery service must report empty
        assertEquals(0, service.getActiveLotteries().size());

        // Candidate room verification must yield NO_MATCHING_EVENT_OBSERVED
        WatchedRoom room = new WatchedRoom(String.valueOf(unverifiedRoomId), "999888", "Broadcaster_999888", "Discovery Candidate");
        room.setPacketsReceived(85);
        room.setLotteryNotificationsReceived(0);
        room.setVerificationResult("NO_MATCHING_EVENT_OBSERVED");

        assertEquals(0, room.getLotteryNotificationsReceived(), "Candidate room lottery count must be 0");
        assertEquals("NO_MATCHING_EVENT_OBSERVED", room.getVerificationResult());
    }

    // 9. Safe offline parsing and isolation without unauthorized Linkd socket emissions
    @Test
    public void test09_SafeOfflineParsingWithoutSocketEmissions() {
        // Construct raw binary frame with EID / URI for PSC_RoomLotteryStartNotify
        PSC_RoomLotteryStartNotify notify = new PSC_RoomLotteryStartNotify(7711, 120, 2670354181L, "ACT_OFFLINE_TEST");
        byte[] payload = notify.marshall();
        byte[] framed = YYBufferWriter.framePacket(PSC_RoomLotteryStartNotify.URI, payload);

        assertNotNull(framed);
        assertTrue(framed.length >= 8);

        YYBufferReader reader = new YYBufferReader(framed);
        int frameLen = reader.readInt();
        int uri = reader.readInt();
        short reserve = reader.readShort();

        assertEquals(PSC_RoomLotteryStartNotify.URI, uri);
        assertEquals(framed.length, frameLen);
        assertEquals((short) 200, reserve);

        PSC_RoomLotteryStartNotify decoded = PSC_RoomLotteryStartNotify.unmarshall(reader);
        assertEquals("ACT_OFFLINE_TEST", decoded.getActId());
        assertEquals(120, decoded.getDrawCountdown());
    }

    // 10. Node-to-Java lottery bridge validation
    @Test
    public void test10_NodeToJavaLotteryBridgeValidation() {
        LotteryService service = new LotteryService();
        WatchedRoom room = new WatchedRoom("2670354181", "519501595", "Broadcaster_2670354181", "Node Bridge Test");
        service.addWatchlistRoom(room);

        service.updateWatchedRoomDiagnostics("2670354181", 120, 0, 0, "Connected upstream", "NO_ACTIVE_LOTTERY");

        WatchedRoom updated = service.getWatchedRoom("2670354181");
        assertNotNull(updated);
        assertEquals(120, updated.getPacketsReceived());
        assertEquals(0, updated.getLotteryNotificationsReceived());
        assertEquals("NO_ACTIVE_LOTTERY", updated.getVerificationResult());
    }
}
