package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.room.proto.PCS_CheckLoginLiveRoom
 * URI: 2060937
 *
 * Wire fields (marshalled via YYBufferWriter, Little Endian):
 * 1. z (int32): appId (default 60 for BIGO LIVE)
 * 2. y (int32): seqId
 * 3. x (int64): gid (Live Room ID)
 * 4. w (int32): uid (User ID)
 * 5. v (String): language (e.g. "en")
 * 6. u (int32): flag (1)
 * 7. a (String): deviceId (32-char hex)
 * 8. b (int32): version (4)
 * 9. c (String): countryCode (e.g. "LB")
 * 10. d (Map<String, String>): reserve
 */
public class PCS_CheckLoginLiveRoom {
    public static final int URI = 2060937;

    private int appId = 60;
    private int seqId = 0;
    private long gid = 0L;
    private int uid = 0;
    private String language = "en";
    private int flag = 1;
    private String deviceId = "";
    private int version = 4;
    private String countryCode = "LB";
    private final Map<String, String> reserve = new LinkedHashMap<>();

    public PCS_CheckLoginLiveRoom() {}

    public PCS_CheckLoginLiveRoom(int seqId, long gid, int uid, String deviceId, String countryCode) {
        this.appId = 60;
        this.seqId = seqId;
        this.gid = gid;
        this.uid = uid;
        this.language = "en";
        this.flag = 1;
        this.deviceId = (deviceId != null) ? deviceId : "";
        this.version = 4;
        this.countryCode = (countryCode != null && !countryCode.isEmpty()) ? countryCode : "LB";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.appId);
        writer.writeInt(this.seqId);
        writer.writeLong(this.gid);
        writer.writeInt(this.uid);
        writer.writeString(this.language);
        writer.writeInt(this.flag);
        writer.writeString(this.deviceId);
        writer.writeInt(this.version);
        writer.writeString(this.countryCode);
        writer.writeMapStringString(this.reserve);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_CheckLoginLiveRoom unmarshall(YYBufferReader reader) {
        PCS_CheckLoginLiveRoom req = new PCS_CheckLoginLiveRoom();
        req.appId = reader.readInt();
        req.seqId = reader.readInt();
        req.gid = reader.readLong();
        req.uid = reader.readInt();
        req.language = reader.readString();
        req.flag = reader.readInt();
        req.deviceId = reader.readString();
        req.version = reader.readInt();
        req.countryCode = reader.readString();
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("appId", appId);
        map.put("seqId", seqId);
        map.put("gid", String.valueOf(gid));
        map.put("uid", uid);
        map.put("language", language);
        map.put("flag", flag);
        map.put("deviceId", deviceId);
        map.put("version", version);
        map.put("countryCode", countryCode);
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
    public String getLanguage() { return language; }
    public void setLanguage(String language) { this.language = language; }
    public int getFlag() { return flag; }
    public void setFlag(int flag) { this.flag = flag; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
    public String getCountryCode() { return countryCode; }
    public void setCountryCode(String countryCode) { this.countryCode = countryCode; }
    public Map<String, String> getReserve() { return reserve; }
}
