package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.component.bigwinner.protocol.PCS_QryGameProgressReq
 * URI: 500463
 * Binary layout:
 * z (seqId: int), y (anchorUid: int)
 */
public class PCS_QryGameProgressReq {
    public static final int URI = 500463;

    private int seqId;
    private int anchorUid;

    public PCS_QryGameProgressReq() {}

    public PCS_QryGameProgressReq(int seqId, int anchorUid) {
        this.seqId = seqId;
        this.anchorUid = anchorUid;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.anchorUid);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_QryGameProgressReq unmarshall(YYBufferReader reader) {
        PCS_QryGameProgressReq req = new PCS_QryGameProgressReq();
        req.seqId = reader.readInt();
        req.anchorUid = reader.readInt();
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("anchorUid", anchorUid);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getAnchorUid() { return anchorUid; }
    public void setAnchorUid(int anchorUid) { this.anchorUid = anchorUid; }
}
