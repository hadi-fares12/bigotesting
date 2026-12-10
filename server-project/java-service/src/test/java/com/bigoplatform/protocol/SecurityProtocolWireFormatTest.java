package com.bigoplatform.protocol;

import org.junit.jupiter.api.Test;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;
import static org.junit.jupiter.api.Assertions.*;

public class SecurityProtocolWireFormatTest {

    @Test
    void testPGetPINCodeResFullProgressiveDecodeAnd522Semantics() {
        // Full 18-field PGetPINCodeRes matching APK lines 48-99
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(525);             // z: resCode
        w.writeLong(1111L);          // skipped long
        w.writeInt(2222);            // skipped int
        w.writeShort((short) 1);     // skipped short
        w.writeString("skip1");      // skipped string
        w.writeShort((short) 2);     // skipped short
        w.writeString("SMS_TPL");    // y: sms_template
        w.writeShort((short) 7);     // x: channel_code
        w.writeInt(4242);            // w: seqId
        w.writeString("skip2");      // skipped string
        w.writeInt(3333);            // skipped int
        w.writeLong(999999L);        // v: reqid
        w.writeString("gw.bigo");    // u: gateway
        w.writeByte((byte) 1);       // skipped byte
        w.writeInt(4444);            // skipped int
        w.writeInt(2);               // a: pincode_type
        w.writeString("+44");        // b: flashcall_prefix
        w.writeInt(0);               // c: required_pincode_type (0 = SMS PIN_CODE)
        w.writeLong(5555L);          // skipped long
        w.writeString("skip3");      // skipped string
        w.writeString("https://bigo.tv/verify"); // d: redirect_url
        w.writeMapStringString(Map.of("reason", "channel_abnormal")); // e: ext_info

        PGetPINCodeRes res = PGetPINCodeRes.unmarshall(new YYBufferReader(w.toByteArray()));
        assertEquals(525, res.getResCode());
        assertFalse(res.isNewSmsInitiated());
        assertFalse(res.isCooldown522());
        assertEquals("SMS_TPL", res.getSmsTemplate());
        assertEquals(Short.valueOf((short) 7), res.getChannelCode());
        assertEquals(Integer.valueOf(4242), res.getSeqId());
        assertEquals(Long.valueOf(999999L), res.getReqId());
        assertEquals("gw.bigo", res.getGateway());
        assertEquals(Integer.valueOf(2), res.getPincodeType());
        assertEquals("+44", res.getFlashcallPrefix());
        assertEquals(Integer.valueOf(0), res.getRequiredPincodeType());
        assertEquals("https://bigo.tv/verify", res.getRedirectUrl());
        assertEquals("channel_abnormal", res.getExtInfo().get("reason"));

        // resCode=522: cooldown active -> MUST NOT report newSmsInitiated=true
        YYBufferWriter w522 = new YYBufferWriter();
        w522.writeInt(522);
        PGetPINCodeRes r522 = PGetPINCodeRes.unmarshall(new YYBufferReader(w522.toByteArray()));
        assertEquals(522, r522.getResCode());
        assertTrue(r522.isCooldown522());
        assertFalse(r522.isNewSmsInitiated());

        // resCode=200: new SMS initiated
        YYBufferWriter w200 = new YYBufferWriter();
        w200.writeInt(200);
        PGetPINCodeRes r200 = PGetPINCodeRes.unmarshall(new YYBufferReader(w200.toByteArray()));
        assertTrue(r200.isNewSmsInitiated());
        assertFalse(r200.isCooldown522());
    }

    @Test
    void testCheckIsSetPayPasswordMarshallAndUnmarshall() {
        PCheckIsSetPayPassword req = new PCheckIsSetPayPassword(42, "dev123", 882217919);
        YYBufferReader r = new YYBufferReader(req.marshall());
        assertEquals(PCheckIsSetPayPassword.DEFAULT_APP_ID, r.readString());
        assertEquals(42, r.readInt());
        assertEquals("dev123", r.readString());
        assertEquals(882217919, r.readInt());
        assertFalse(r.hasRemaining());

        YYBufferWriter rw = new YYBufferWriter();
        rw.writeInt(200); rw.writeInt(42); rw.writeInt(882217919); rw.writeByte((byte) 1);
        PCheckIsSetPayPasswordRes res = PCheckIsSetPayPasswordRes.unmarshall(new YYBufferReader(rw.toByteArray()));
        assertTrue(res.isSuccess());
        assertTrue(res.isPayPwdSet());
        assertFalse(PCheckIsSetPayPasswordRes.unmarshall(new YYBufferReader(new byte[4])).isSuccess());
    }

    @Test
    void testUpdatePasswordAndPinCodeUpdatePassword() {
        byte[] oldHex = "deadbeef".getBytes(StandardCharsets.UTF_8);
        byte[] newHex = "cafebabe".getBytes(StandardCharsets.UTF_8);
        byte[] salt = new byte[]{1, 2, 3, 4};
        PUpdatePassword req = new PUpdatePassword(99, oldHex, newHex, salt, Map.of("pkgName", "sg.bigo.live"));
        YYBufferReader r = new YYBufferReader(req.marshall());
        assertEquals(60, r.readInt());
        assertEquals(99, r.readInt());
        assertTrue(Arrays.equals(oldHex, r.readByteArray()));
        assertTrue(Arrays.equals(newHex, r.readByteArray()));
        assertTrue(Arrays.equals(salt, r.readByteArray()));
        assertEquals(0L, r.readLong());
        assertEquals("sg.bigo.live", r.readMapStringString().get("pkgName"));

        YYBufferWriter okUpd = new YYBufferWriter();
        okUpd.writeInt(200); okUpd.writeInt(0); okUpd.writeInt(99);
        assertTrue(PUpdatePasswordRes.unmarshall(new YYBufferReader(okUpd.toByteArray())).isSuccess());

        PPinCodeUpdatePassword pinReq = new PPinCodeUpdatePassword(
                77, 447453576569L, "123456", salt, "abcdef01", (byte) 9, "dev999", "4168",
                Map.of("deviceId", "dev999", "sdkVersion", "34"));
        YYBufferReader pr = new YYBufferReader(pinReq.marshall());
        assertEquals(60, pr.readInt());
        assertEquals(77, pr.readInt());
        assertEquals(447453576569L, pr.readLong());
        assertEquals("123456", pr.readString());
        assertTrue(Arrays.equals(salt, pr.readByteArray()));
        assertEquals("abcdef01", pr.readString());
        assertEquals((byte) 9, pr.readByte());
        assertEquals("dev999", pr.readString());
        assertEquals((byte) 2, pr.readByte());
        assertEquals("4168", pr.readString());
        assertEquals(0, pr.readInt());
        assertEquals("34", pr.readMapStringString().get("sdkVersion"));
        assertEquals((byte) 0, pr.readByte());
        assertEquals(0, pr.readInt());

        YYBufferWriter okPin = new YYBufferWriter();
        okPin.writeInt(200); okPin.writeInt(0); okPin.writeInt(77); okPin.writeLong(0L);
        assertTrue(PPinCodeUpdatePasswordRes.unmarshall(new YYBufferReader(okPin.toByteArray())).isSuccess());
        assertEquals(512001, PPinCodeUpdatePasswordRes.URI);
    }
}
