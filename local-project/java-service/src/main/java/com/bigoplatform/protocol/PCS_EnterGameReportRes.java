package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.playcenter.proto.PCS_EnterGameReportRes
 * URI: 600303
 * Binary layout: z(seqId: int), y(resCode: int)
 */
public class PCS_EnterGameReportRes {
    public static final int URI = 600303;

    private int seqId = 0;   // z
    private int resCode = 0; // y

    public PCS_EnterGameReportRes() {}

    public PCS_EnterGameReportRes(int seqId, int resCode) {
        this.seqId = seqId;
        this.resCode = resCode;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        return writer.toByteArray();
    }

    public static PCS_EnterGameReportRes unmarshall(YYBufferReader reader) {
        PCS_EnterGameReportRes res = new PCS_EnterGameReportRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
}
