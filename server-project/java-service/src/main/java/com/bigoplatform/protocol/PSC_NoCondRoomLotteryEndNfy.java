package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.lotterytools.protocol.PSC_NoCondRoomLotteryEndNfy
 * URI: 573167
 * Binary layout: z(seqId: int), y(resCode: int), x(prizeType: int), w(actId: String).
 */
public class PSC_NoCondRoomLotteryEndNfy {
    public static final int URI = 573167;

    private int seqId = 0;      // z
    private int resCode = 0;    // y
    private int prizeType = 0;  // x
    private String actId = "";  // w

    public PSC_NoCondRoomLotteryEndNfy() {}

    public PSC_NoCondRoomLotteryEndNfy(int seqId, int resCode, int prizeType, String actId) {
        this.seqId = seqId;
        this.resCode = resCode;
        this.prizeType = prizeType;
        this.actId = actId != null ? actId : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        writer.writeInt(this.prizeType);
        writer.writeString(this.actId);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PSC_NoCondRoomLotteryEndNfy unmarshall(YYBufferReader reader) {
        PSC_NoCondRoomLotteryEndNfy nfy = new PSC_NoCondRoomLotteryEndNfy();
        nfy.seqId = reader.readInt();
        nfy.resCode = reader.readInt();
        nfy.prizeType = reader.readInt();
        nfy.actId = reader.readString();
        return nfy;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("prizeType", prizeType);
        map.put("actId", actId);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public int getPrizeType() { return prizeType; }
    public void setPrizeType(int prizeType) { this.prizeType = prizeType; }
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId != null ? actId : ""; }
}
