package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.room.proto.PCS_CheckLoginLiveRoomRes
 * URI: 2061193
 *
 * Wire fields:
 * 1. z (int32): appId
 * 2. y (int32): seqId
 * 3. x (int64): gid (room id)
 * 4. w (int32): uid
 * 5. v (int32): resCode (0 or 200 = SUCCESS)
 * 6. u (String): errorDesc
 * 7. a (byte): pcMicLink
 * 8. b (byte): ssrcId
 * 9. c (byte): bitFlag
 * 10. d (Map<String, String>): reserve
 */
public class PCS_CheckLoginLiveRoomRes {
    public static final int URI = 2061193;

    private int appId = 0;
    private int seqId = 0;
    private long gid = 0L;
    private int uid = 0;
    private int resCode = -1;
    private String errorDesc = "";
    private byte pcMicLink = 0;
    private byte ssrcId = 0;
    private byte bitFlag = 0;
    private final Map<String, String> reserve = new LinkedHashMap<>();

    public PCS_CheckLoginLiveRoomRes() {}

    public static PCS_CheckLoginLiveRoomRes unmarshall(YYBufferReader reader) {
        PCS_CheckLoginLiveRoomRes res = new PCS_CheckLoginLiveRoomRes();
        try {
            res.appId = reader.readInt();
            res.seqId = reader.readInt();
            res.gid = reader.readLong();
            res.uid = reader.readInt();
            res.resCode = reader.readInt();
            res.errorDesc = reader.readString();
            if (reader.hasRemaining()) {
                res.pcMicLink = (byte) reader.readByte();
            }
            if (reader.hasRemaining()) {
                res.ssrcId = (byte) reader.readByte();
            }
            if (reader.hasRemaining()) {
                res.bitFlag = (byte) reader.readByte();
            }
        } catch (Exception ignored) {}
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("appId", appId);
        map.put("seqId", seqId);
        map.put("gid", String.valueOf(gid));
        map.put("uid", uid);
        map.put("resCode", resCode);
        map.put("errorDesc", errorDesc);
        map.put("pcMicLink", pcMicLink);
        map.put("ssrcId", ssrcId);
        map.put("bitFlag", bitFlag);
        map.put("reserve", reserve);
        return map;
    }

    // Getters and Setters
    public int getAppId() { return appId; }
    public void setAppId(int appId) { this.appId = appId; }
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public long getGid() { return gid; }
    public void setGid(long gid) { this.gid = gid; }
    public int getUid() { return uid; }
    public void setUid(int uid) { this.uid = uid; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public String getErrorDesc() { return errorDesc; }
    public void setErrorDesc(String errorDesc) { this.errorDesc = errorDesc; }
    public byte getPcMicLink() { return pcMicLink; }
    public void setPcMicLink(byte pcMicLink) { this.pcMicLink = pcMicLink; }
    public byte getSsrcId() { return ssrcId; }
    public void setSsrcId(byte ssrcId) { this.ssrcId = ssrcId; }
    public byte getBitFlag() { return bitFlag; }
    public void setBitFlag(byte bitFlag) { this.bitFlag = bitFlag; }
}
