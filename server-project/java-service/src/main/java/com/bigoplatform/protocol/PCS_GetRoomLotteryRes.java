package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PCS_GetRoomLotteryRes
 * URI: 571119
 */
public class PCS_GetRoomLotteryRes {
    public static final int URI = 571119;

    private int seqId = 0;
    private int resCode = 0;

    public PCS_GetRoomLotteryRes() {}

    public PCS_GetRoomLotteryRes(int seqId, int resCode) {
        this.seqId = seqId;
        this.resCode = resCode;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_GetRoomLotteryRes unmarshall(YYBufferReader reader) {
        PCS_GetRoomLotteryRes res = new PCS_GetRoomLotteryRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
}
