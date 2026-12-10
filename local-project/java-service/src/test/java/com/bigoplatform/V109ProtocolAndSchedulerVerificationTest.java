package com.bigoplatform;

import com.bigoplatform.family.FamilyService;
import com.bigoplatform.protocol.YYBufferReader;
import com.bigoplatform.protocol.YYBufferWriter;
import com.bigoplatform.protocol.YYProtocolException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

public class V109ProtocolAndSchedulerVerificationTest {

    @Test
    @DisplayName("F13: YYBufferWriter throws YYProtocolException when string length exceeds 65535 bytes")
    void testYYBufferWriterOversizedStringThrows() {
        YYBufferWriter writer = new YYBufferWriter();
        byte[] largeBytes = new byte[65536];
        java.util.Arrays.fill(largeBytes, (byte) 'a');
        String largeStr = new String(largeBytes, StandardCharsets.UTF_8);

        assertThrows(YYProtocolException.class, () -> writer.writeString(largeStr));
    }

    @Test
    @DisplayName("F13: YYBufferWriter throws YYProtocolException when byte array exceeds 65535 bytes")
    void testYYBufferWriterOversizedByteArrayThrows() {
        YYBufferWriter writer = new YYBufferWriter();
        byte[] largeBytes = new byte[65536];

        assertThrows(YYProtocolException.class, () -> writer.writeByteArray(largeBytes));
    }

    @Test
    @DisplayName("F14: YYBufferReader throws YYProtocolException on underflow when reading int")
    void testYYBufferReaderUnderflowIntThrows() {
        byte[] underflow = new byte[]{0x01, 0x02}; // only 2 bytes instead of 4
        YYBufferReader reader = new YYBufferReader(underflow);

        assertThrows(YYProtocolException.class, reader::readInt);
    }

    @Test
    @DisplayName("F14: YYBufferReader throws YYProtocolException when string length exceeds remaining bytes")
    void testYYBufferReaderUnderflowStringThrows() {
        // String length = 100 bytes, but payload only has 4 bytes
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeShort(100);
        writer.writeInt(1234);
        byte[] packet = writer.toByteArray();

        YYBufferReader reader = new YYBufferReader(packet);
        assertThrows(YYProtocolException.class, reader::readString);
    }

    @Test
    @DisplayName("F01 & F04: FamilyEntry preserves authentic counts without artificial 50-member floor or fake leader UID")
    void testFamilyEntryNoFabrication() {
        FamilyService.FamilyEntry entry = new FamilyService.FamilyEntry();
        entry.familyId = 12345;
        entry.familyName = "TestClan";
        entry.curMemberCnt = 3;
        entry.totalMemberCnt = 0; // unknown
        entry.leaderUid = 0;       // unknown

        Map<String, Object> map = entry.toMap();

        assertEquals(3, map.get("curMemberCnt"), "Current member count must be authentic (3)");
        assertEquals(-1, map.get("totalMemberCnt"), "Total member count must not be fabricated to 50 when unknown");
        assertEquals("UNAVAILABLE", map.get("totalMemberCntStatus"), "Total member count status must be UNAVAILABLE");
        @SuppressWarnings("unchecked")
        Map<String, Object> leader = (Map<String, Object>) map.get("leader");
        assertNotNull(leader, "Leader object should be present");
        assertEquals(-1, leader.get("uid"), "Leader UID must not be inferred from familyId");
        assertEquals("UNAVAILABLE", leader.get("status"), "Leader status must be UNAVAILABLE");
    }

    @Test
    @DisplayName("FramePacket format: 10-byte Little Endian header with uint32 totalLen, uint32 uri, uint16 reserve=200")
    void testFramePacketHeader() {
        byte[] payload = new byte[]{1, 2, 3, 4};
        byte[] framed = YYBufferWriter.framePacket(25881, payload);

        assertEquals(14, framed.length, "Framed packet should be 10 header bytes + 4 payload bytes = 14 bytes");
        YYBufferReader reader = new YYBufferReader(framed);
        int totalLen = reader.readInt();
        int uri = reader.readInt();
        short reserve = reader.readShort();

        assertEquals(14, totalLen);
        assertEquals(25881, uri);
        assertEquals((short) 200, reserve);
    }
}
