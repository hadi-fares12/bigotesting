package com.bigoplatform;

import com.bigoplatform.protocol.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

public class YYProtoTest {

    @Test
    @DisplayName("RoomLotteryActMember marshalling and unmarshalling preserves 64-bit roomId")
    public void testRoomLotteryActMemberRoundTrip() {
        long largeRoomId = 9876543210987654L; // > 32-bit int
        RoomLotteryActMember original = new RoomLotteryActMember(
            "https://img.bigo.tv/icon.jpg",
            1234567,
            "StreamerStar",
            largeRoomId,
            2, // comment condition
            1, // diamonds
            100
        );

        YYBufferWriter writer = new YYBufferWriter();
        original.marshall(writer);
        byte[] bytes = writer.toByteArray();

        YYBufferReader reader = new YYBufferReader(bytes);
        RoomLotteryActMember decoded = RoomLotteryActMember.unmarshall(reader);

        assertEquals(original.getAnchorIcon(), decoded.getAnchorIcon());
        assertEquals(original.getAnchorUid(), decoded.getAnchorUid());
        assertEquals(original.getAnchorName(), decoded.getAnchorName());
        assertEquals(largeRoomId, decoded.getRoomId());
        assertEquals(original.getCond(), decoded.getCond());
        assertEquals(original.getPrizeType(), decoded.getPrizeType());
        assertEquals(original.getPrizeNum(), decoded.getPrizeNum());
    }

    @Test
    @DisplayName("PCS_RoomLotteryGetActListReq serializes to URI 479727 with 10-byte frame")
    public void testGetActListReqPacketFraming() {
        PCS_RoomLotteryGetActListReq req = new PCS_RoomLotteryGetActListReq(101, 777888);
        byte[] frame = req.toFramedPacket();

        assertNotNull(frame);
        assertTrue(frame.length >= 10);

        YYBufferReader frameReader = new YYBufferReader(frame);
        int totalLen = frameReader.readInt();
        int uri = frameReader.readInt();
        short reserve = frameReader.readShort();

        assertEquals(frame.length, totalLen);
        assertEquals(PCS_RoomLotteryGetActListReq.URI, uri);
        assertEquals(479727, uri);
        assertEquals(200, reserve);

        // Body unmarshall
        PCS_RoomLotteryGetActListReq decoded = PCS_RoomLotteryGetActListReq.unmarshall(frameReader);
        assertEquals(101, decoded.getSeqId());
        assertEquals(777888, decoded.getAnchorUid());
        assertEquals(2, decoded.getVersion());
    }

    @Test
    @DisplayName("PCS_RoomLotteryGetActListRes round-trip with multiple lottery members")
    public void testGetActListResRoundTrip() {
        PCS_RoomLotteryGetActListRes original = new PCS_RoomLotteryGetActListRes();
        original.setSeqId(202);
        original.setResCode(0);
        original.setWebUrl("https://activity.bigo.tv/lottery");
        original.setUserInBlackList(0);
        original.setAnchorInBlackWhiteList(1);
        original.setButtonVisible(1);
        original.setActList(List.of(
            new RoomLotteryActMember("icon1.png", 111, "Host1", 10001L, 2, 1, 50),
            new RoomLotteryActMember("icon2.png", 222, "Host2", 20002L, 4, 1, 200)
        ));

        byte[] bytes = original.marshall();
        YYBufferReader reader = new YYBufferReader(bytes);
        PCS_RoomLotteryGetActListRes decoded = PCS_RoomLotteryGetActListRes.unmarshall(reader);

        assertEquals(202, decoded.getSeqId());
        assertEquals(0, decoded.getResCode());
        assertEquals("https://activity.bigo.tv/lottery", decoded.getWebUrl());
        assertEquals(2, decoded.getActList().size());
        assertEquals("Host1", decoded.getActList().get(0).getAnchorName());
        assertEquals(10001L, decoded.getActList().get(0).getRoomId());
        assertEquals("Host2", decoded.getActList().get(1).getAnchorName());
        assertEquals(20002L, decoded.getActList().get(1).getRoomId());
    }

    @Test
    @DisplayName("PCS_RoomLotteryFinishCondReq (URI 336623) round-trip")
    public void testFinishCondReqRoundTrip() {
        PCS_RoomLotteryFinishCondReq req = new PCS_RoomLotteryFinishCondReq(
            303,
            555666,
            888999000L,
            (byte) 1,
            "Good luck!",
            "act_888999000_555666_2"
        );
        byte[] frame = req.toFramedPacket();

        YYBufferReader frameReader = new YYBufferReader(frame);
        int totalLen = frameReader.readInt();
        int uri = frameReader.readInt();
        short reserve = frameReader.readShort();

        assertEquals(PCS_RoomLotteryFinishCondReq.URI, uri);
        assertEquals(336623, uri);

        PCS_RoomLotteryFinishCondReq decoded = PCS_RoomLotteryFinishCondReq.unmarshall(frameReader);
        assertEquals(303, decoded.getSeqId());
        assertEquals(555666, decoded.getAnchorUid());
        assertEquals(888999000L, decoded.getRoomId());
        assertEquals("Good luck!", decoded.getContent());
        assertEquals("act_888999000_555666_2", decoded.getActId());
    }

    @Test
    @DisplayName("PSC_RoomLotteryPrizeNotify (URI 337135) round-trip")
    public void testPrizeNotifyRoundTrip() {
        PSC_RoomLotteryPrizeNotify notify = new PSC_RoomLotteryPrizeNotify();
        notify.setSeqId(404);
        notify.setIsWin((byte) 1);
        notify.setPrize(1); // diamonds
        notify.setPrizeNum(500);
        notify.setFinishPeopleNum(128);
        notify.setRoomId(999888777666L);
        notify.setSelfDefinePrize("");
        notify.setLink("https://bigo.tv");
        notify.setActId("act_999888777666_1");
        notify.setSponsorUid(777111);

        byte[] bytes = notify.marshall();
        YYBufferReader reader = new YYBufferReader(bytes);
        PSC_RoomLotteryPrizeNotify decoded = PSC_RoomLotteryPrizeNotify.unmarshall(reader);

        assertEquals(404, decoded.getSeqId());
        assertEquals((byte) 1, decoded.getIsWin());
        assertEquals(1, decoded.getPrize());
        assertEquals(500, decoded.getPrizeNum());
        assertEquals(999888777666L, decoded.getRoomId());
        assertEquals("act_999888777666_1", decoded.getActId());
        assertEquals(777111, decoded.getSponsorUid());
    }

    @Test
    @DisplayName("PCS_GetRoomLotteryReq (URI 570863) round-trip with 64-bit roomId")
    public void testGetRoomLotteryReqRoundTrip() {
        PCS_GetRoomLotteryReq req = new PCS_GetRoomLotteryReq(505, 123456, 9876543210123L, "act_room_987");
        byte[] frame = req.toFramedPacket();

        YYBufferReader frameReader = new YYBufferReader(frame);
        int totalLen = frameReader.readInt();
        int uri = frameReader.readInt();
        short reserve = frameReader.readShort();

        assertEquals(PCS_GetRoomLotteryReq.URI, uri);
        assertEquals(570863, uri);
        assertEquals(200, reserve);

        PCS_GetRoomLotteryReq decoded = PCS_GetRoomLotteryReq.unmarshall(frameReader);
        assertEquals(505, decoded.getSeqId());
        assertEquals(123456, decoded.getAnchorUid());
        assertEquals(9876543210123L, decoded.getRoomId());
        assertEquals("act_room_987", decoded.getActId());
    }

    @Test
    @DisplayName("PCS_GetRoomLotteryRes (URI 571119) round-trip")
    public void testGetRoomLotteryResRoundTrip() {
        PCS_GetRoomLotteryRes res = new PCS_GetRoomLotteryRes(606, 0);
        byte[] frame = res.toFramedPacket();

        YYBufferReader frameReader = new YYBufferReader(frame);
        int totalLen = frameReader.readInt();
        int uri = frameReader.readInt();
        short reserve = frameReader.readShort();

        assertEquals(PCS_GetRoomLotteryRes.URI, uri);
        assertEquals(571119, uri);

        PCS_GetRoomLotteryRes decoded = PCS_GetRoomLotteryRes.unmarshall(frameReader);
        assertEquals(606, decoded.getSeqId());
        assertEquals(0, decoded.getResCode());
    }

    @Test
    @DisplayName("LotteryToolsInfo round-trip with 64-bit roomId and complete state fields")
    public void testLotteryToolsInfoRoundTrip() {
        LotteryToolsInfo info = new LotteryToolsInfo();
        info.setActId("act_info_test_123");
        info.setRoomId(888777666555444L);
        info.setUserUid(998877);
        info.setUserNickName("StarBroadcaster");
        info.setUserIcon("https://img.bigo.tv/u.png");
        info.setCondType(4); // Password
        info.setContent("Good vibes only");
        info.setPrizeType(1); // Diamonds
        info.setPrizeNum(500);
        info.setPrizePersonNum(3);
        info.setDrawCountdown(180);
        info.setEndLotteryCountdown(300);
        info.setMeetCondPeopleNum(42);
        info.setRefuseParticipateType(0); // Able to join
        info.setSendPassFinishState((byte) 1);

        byte[] bytes = info.marshall();
        YYBufferReader reader = new YYBufferReader(bytes);
        LotteryToolsInfo decoded = LotteryToolsInfo.unmarshall(reader);

        assertEquals("act_info_test_123", decoded.getActId());
        assertEquals(888777666555444L, decoded.getRoomId());
        assertEquals(998877, decoded.getUserUid());
        assertEquals("StarBroadcaster", decoded.getUserNickName());
        assertEquals("https://img.bigo.tv/u.png", decoded.getUserIcon());
        assertEquals(4, decoded.getCondType());
        assertEquals("Good vibes only", decoded.getContent());
        assertEquals(1, decoded.getPrizeType());
        assertEquals(500, decoded.getPrizeNum());
        assertEquals(3, decoded.getPrizePersonNum());
        assertEquals(180, decoded.getDrawCountdown());
        assertEquals(300, decoded.getEndLotteryCountdown());
        assertEquals(42, decoded.getMeetCondPeopleNum());
        assertTrue(decoded.isAbleJoin());
        assertEquals((byte) 1, decoded.getSendPassFinishState());
    }
}
