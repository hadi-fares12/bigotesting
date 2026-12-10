package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.sdk.network.yymeet.proto.lbs.PPinCodeUpdatePassword
 * URI: 511745 (0x7CF01), Transport: LBS
 * Built in sg.bigo.sdk.network.yymeet.lbs.c (LbsUpdatePwd).
 *
 * Wire layout (Little-Endian):
 * 1.  z (appId): int32 (60)
 * 2.  y (seqId): int32
 * 3.  x (telNo): int64
 * 4.  w (pinCode): String
 * 5.  v (newSalt): byte[]
 * 6.  u (encryptedPasswdHex): String (lowercase hex of PwEncryptUtil.encrypt(md5, newSalt))
 * 7.  a (businessType): byte (9 = forgot password)
 * 8.  b (deviceId): String
 * 9.  c (platform): byte (2 = Android)
 * 10. d (appVersion): String
 * 11. e (pincodeType): int32 (0 = SMS PIN_CODE)
 * 12. f (clientInfo): Map<String, String>
 * 13. g (flashcallAnswerFlag): byte (0)
 * 14. h (flashcallAnswerTime): int32 (0)
 */
public class PPinCodeUpdatePassword {
    public static final int URI = 511745;
    public static final int BIGO_APP_ID = 60;

    public final int appId;
    public final int seqId;
    public final long telNo;
    public final String pinCode;
    public final byte[] newSalt;
    public final String encryptedPasswdHex;
    public final byte businessType;
    public final String deviceId;
    public final byte platform;
    public final String appVersion;
    public final int pincodeType;
    public final Map<String, String> clientInfo;
    public final byte flashcallAnswerFlag;
    public final int flashcallAnswerTime;

    public PPinCodeUpdatePassword(
            int seqId,
            long telNo,
            String pinCode,
            byte[] newSalt,
            String encryptedPasswdHex,
            byte businessType,
            String deviceId,
            String appVersion,
            Map<String, String> clientInfo) {
        this.appId = BIGO_APP_ID;
        this.seqId = seqId;
        this.telNo = telNo;
        this.pinCode = pinCode != null ? pinCode : "";
        this.newSalt = newSalt != null ? newSalt : new byte[0];
        this.encryptedPasswdHex = encryptedPasswdHex != null ? encryptedPasswdHex : "";
        this.businessType = businessType;
        this.deviceId = deviceId != null ? deviceId : "";
        this.platform = (byte) 2; // Android
        this.appVersion = appVersion != null ? appVersion : "4168";
        this.pincodeType = 0; // SMS PIN_CODE
        this.clientInfo = clientInfo != null ? new LinkedHashMap<>(clientInfo) : new LinkedHashMap<>();
        this.flashcallAnswerFlag = 0;
        this.flashcallAnswerTime = 0;
    }

    public byte[] marshall() {
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(appId);
        w.writeInt(seqId);
        w.writeLong(telNo);
        w.writeString(pinCode);
        w.writeByteArray(newSalt);
        w.writeString(encryptedPasswdHex);
        w.writeByte(businessType);
        w.writeString(deviceId);
        w.writeByte(platform);
        w.writeString(appVersion);
        w.writeInt(pincodeType);
        w.writeMapStringString(clientInfo);
        w.writeByte(flashcallAnswerFlag);
        w.writeInt(flashcallAnswerTime);
        return w.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }
}
