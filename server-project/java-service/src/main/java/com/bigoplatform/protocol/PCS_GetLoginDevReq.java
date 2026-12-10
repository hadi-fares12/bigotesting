package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.login.devicemgr.proto.PCS_GetLoginDevReq
 * URI: 25833
 * Binary layout: z(appId: int = 60), y(seqId: int), x(devId: String)
 */
public class PCS_GetLoginDevReq {
    public static final int URI = 25833;

    private int appId = 60;    // z
    private int seqId = 0;     // y
    private String devId = ""; // x

    public PCS_GetLoginDevReq() {}

    public PCS_GetLoginDevReq(int appId, int seqId, String devId) {
        this.appId = appId;
        this.seqId = seqId;
        this.devId = devId != null ? devId : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.appId);
        writer.writeInt(this.seqId);
        writer.writeString(this.devId);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_GetLoginDevReq unmarshall(YYBufferReader reader) {
        PCS_GetLoginDevReq req = new PCS_GetLoginDevReq();
        req.appId = reader.readInt();
        req.seqId = reader.readInt();
        req.devId = reader.readString();
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("appId", appId);
        map.put("seqId", seqId);
        map.put("devId", devId);
        return map;
    }

    public int getAppId() { return appId; }
    public void setAppId(int appId) { this.appId = appId; }
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public String getDevId() { return devId; }
    public void setDevId(String devId) { this.devId = devId != null ? devId : ""; }
}
