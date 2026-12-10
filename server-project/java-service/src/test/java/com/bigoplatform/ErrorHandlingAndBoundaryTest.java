package com.bigoplatform;

import com.bigoplatform.protocol.*;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

public class ErrorHandlingAndBoundaryTest {

    @Test
    @DisplayName("Error response decoding for resCode 201 and 500 (ProtoException.ResError)")
    public void testErrorResCodeHandling() {
        PCS_RoomLotteryFinishCondRes error201 = new PCS_RoomLotteryFinishCondRes(101, 201, "act_err_201");
        assertFalse((Boolean) error201.toMap().get("success"));
        assertEquals(201, error201.getResCode());

        PCS_RoomLotteryFinishCondRes error500 = new PCS_RoomLotteryFinishCondRes(102, 500, "act_err_500");
        assertFalse((Boolean) error500.toMap().get("success"));
        assertEquals(500, error500.getResCode());

        PCS_GetRoomLotteryRes getError = new PCS_GetRoomLotteryRes(103, 201);
        assertEquals(201, getError.getResCode());
        assertEquals(103, getError.getSeqId());
    }

    @Test
    @DisplayName("Boundary: Maximum 64-bit unsigned room identifier handling")
    public void testMax64BitRoomIdBoundary() {
        long maxBoundaryRoomId = 0x7FFFFFFFFFFFFFFFL; // Long.MAX_VALUE
        RoomLotteryActMember member = new RoomLotteryActMember("icon.png", 999, "BroadcasterMax", maxBoundaryRoomId, 4, 1, 1000);
        
        YYBufferWriter writer = new YYBufferWriter();
        member.marshall(writer);
        byte[] bytes = writer.toByteArray();

        YYBufferReader reader = new YYBufferReader(bytes);
        RoomLotteryActMember decoded = RoomLotteryActMember.unmarshall(reader);

        assertEquals(maxBoundaryRoomId, decoded.getRoomId());
        assertEquals(String.valueOf(maxBoundaryRoomId), decoded.toMap().get("roomId"));
    }

    @Test
    @DisplayName("Malformed/truncated packet boundary safety")
    public void testTruncatedPacketSafety() {
        byte[] truncatedBytes = new byte[]{0x01, 0x02}; // Under 4 bytes
        YYBufferReader reader = new YYBufferReader(truncatedBytes);
        assertThrows(RuntimeException.class, reader::readInt);
    }

    @Test
    @DisplayName("Mobile Linkd authentication contracts: Web session does not grant Mobile Linkd session without TEE attestation")
    public void testMobileLinkdAuthenticationGatedByAttestation() {
        com.bigoplatform.accounts.AccountContext ctx = new com.bigoplatform.accounts.AccountContext(
            "test_acc_999", "999000", "StreamFan", "https://img.test/pic.png",
            true, true, System.currentTimeMillis() + 3600000L, 10, 50, "CONNECTED",
            true,  // userCenterAuthenticated
            true,  // javaContextRegistered
            false, // mobileSessionAuthenticated
            false, // lotteryDirectoryAuthorized
            false  // participationAuthorized
        );

        assertTrue(ctx.isUserCenterAuthenticated());
        assertTrue(ctx.isJavaContextRegistered());
        assertFalse(ctx.isMobileSessionAuthenticated());
        assertEquals("WEB_USERCENTER_AUTHENTICATED", ctx.getWebConnectionStatus());
        assertEquals("UNATTESTED_TEE_REQUIRED", ctx.getMobileConnectionStatus());
        assertFalse(ctx.isLotteryDirectoryAuthorized());
        assertFalse(ctx.isParticipationAuthorized());
    }
}
