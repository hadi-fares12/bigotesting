package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryFinishCondRes
 * URI: 336879
 */
public class PCS_RoomLotteryFinishCondRes {
    public static final int URI = 336879;

    private int seqId = 0;
    private int resCode = 0;
    private String actId = "";

    public PCS_RoomLotteryFinishCondRes() {}

    public PCS_RoomLotteryFinishCondRes(int seqId, int resCode, String actId) {
        this.seqId = seqId;
        this.resCode = resCode;
        this.actId = actId != null ? actId : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        writer.writeString(this.actId);
        return writer.toByteArray();
    }

    public static PCS_RoomLotteryFinishCondRes unmarshall(YYBufferReader reader) {
        PCS_RoomLotteryFinishCondRes res = new PCS_RoomLotteryFinishCondRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.actId = reader.readString();
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("actId", actId);
        map.put("success", resCode == 0);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId; }
}
