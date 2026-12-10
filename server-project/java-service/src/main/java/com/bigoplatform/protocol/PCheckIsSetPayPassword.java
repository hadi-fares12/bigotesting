package com.bigoplatform.protocol;

/**
 * Faithfully mirrors sg.bigo.sdk.network.yymeet.proto.lbs.PCheckIsSetPayPassword
 * URI: 261121 (0x3FC01), Transport: LBS
 *
 * Wire layout (Little-Endian):
 * 1. z (appId): String (uint16 len + UTF-8)
 * 2. y (seqId): int32
 * 3. x (deviceId): String (uint16 len + UTF-8)
 * 4. w (uid): int32
 */
public class PCheckIsSetPayPassword {
    public static final int URI = 261121;
    public static final String DEFAULT_APP_ID = "a1d1e98f-9661-4dac-ba0e-6ddf408649f8";

    public final String appId;
    public final int seqId;
    public final String deviceId;
    public final int uid;

    public PCheckIsSetPayPassword(int seqId, String deviceId, int uid) {
        this(DEFAULT_APP_ID, seqId, deviceId, uid);
    }

    public PCheckIsSetPayPassword(String appId, int seqId, String deviceId, int uid) {
        this.appId = (appId != null && !appId.isEmpty()) ? appId : DEFAULT_APP_ID;
        this.seqId = seqId;
        this.deviceId = deviceId != null ? deviceId : "";
        this.uid = uid;
    }

    public byte[] marshall() {
        YYBufferWriter w = new YYBufferWriter();
        w.writeString(appId);
        w.writeInt(seqId);
        w.writeString(deviceId);
        w.writeInt(uid);
        return w.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }
}
