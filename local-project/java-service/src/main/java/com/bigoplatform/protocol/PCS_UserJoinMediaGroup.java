package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.room.proto.PCS_UserJoinMediaGroup
 * URI: 15491
 *
 * Official BIGO LIVE Audience Live Room Admission Protocol.
 * Registers the authenticated user UID in the live room audience seat list.
 *
 * Wire fields (marshalled via YYBufferWriter, Little Endian):
 * 1. z (int32): seqId
 * 2. y (int64): gid (Live Room ID)
 * 3. x (int32): reserver / flags (1 | 32 = audience, not relogin)
 * 4. w (String): clientVersion (e.g. "6.0.0")
 * 5. v (int32): clientType (1 = Android)
 * 6. u (int32): version (20)
 * 7. a (String): deviceId (32-char hex)
 * 8. b (String): secretKey ("")
 * 9. c (Map<String, String>): reserve map ("ro"="0", "entrance_type"="0", "entrance_mode"="0")
 */
public class PCS_UserJoinMediaGroup {
    public static final int URI = 15491;

    private int seqId = 0;
    private long gid = 0L;
    private int flag = 1 | 32; // Audience flag + not relogin
    private String clientVersion = "6.55.2";
    private int clientType = 0; // Android APK default is 0
    private int version = 20;
    private String deviceId = "";
    private String secretKey = "";
    private final Map<String, String> map = new LinkedHashMap<>();

    public PCS_UserJoinMediaGroup() {
        this.map.put("ro", "0");
        this.map.put("entrance_type", "0");
        this.map.put("entrance_mode", "0");
        this.map.put("a", "0");
    }

    public PCS_UserJoinMediaGroup(int seqId, long gid, String deviceId) {
        this();
        this.seqId = seqId;
        this.gid = gid;
        this.deviceId = (deviceId != null) ? deviceId : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeLong(this.gid);
        writer.writeInt(this.flag);
        writer.writeString(this.clientVersion);
        writer.writeInt(this.clientType);
        writer.writeInt(this.version);
        writer.writeString(this.deviceId);
        writer.writeString(this.secretKey);
        writer.writeMapStringString(this.map);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_UserJoinMediaGroup unmarshall(YYBufferReader reader) {
        PCS_UserJoinMediaGroup req = new PCS_UserJoinMediaGroup();
        req.seqId = reader.readInt();
        req.gid = reader.readLong();
        req.flag = reader.readInt();
        req.clientVersion = reader.readString();
        req.clientType = reader.readInt();
        req.version = reader.readInt();
        req.deviceId = reader.readString();
        req.secretKey = reader.readString();
        return req;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public long getGid() { return gid; }
    public void setGid(long gid) { this.gid = gid; }
    public int getFlag() { return flag; }
    public void setFlag(int flag) { this.flag = flag; }
    public String getClientVersion() { return clientVersion; }
    public void setClientVersion(String clientVersion) { this.clientVersion = clientVersion; }
    public int getClientType() { return clientType; }
    public void setClientType(int clientType) { this.clientType = clientType; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
    public String getDeviceId() { return deviceId; }
    public void setDeviceId(String deviceId) { this.deviceId = deviceId; }
    public String getSecretKey() { return secretKey; }
    public void setSecretKey(String secretKey) { this.secretKey = secretKey; }
    public Map<String, String> getMap() { return map; }
}
