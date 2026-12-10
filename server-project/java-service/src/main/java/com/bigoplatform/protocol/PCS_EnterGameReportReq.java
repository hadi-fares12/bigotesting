package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.playcenter.proto.PCS_EnterGameReportReq
 * URI: 600047
 * Binary layout: z(seqId: int), y(gameId: String), x(type: int)
 */
public class PCS_EnterGameReportReq {
    public static final int URI = 600047;

    private int seqId = 0;      // z
    private String gameId = ""; // y
    private int type = 0;       // x

    public PCS_EnterGameReportReq() {}

    public PCS_EnterGameReportReq(int seqId, String gameId, int type) {
        this.seqId = seqId;
        this.gameId = gameId != null ? gameId : "";
        this.type = type;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeString(this.gameId);
        writer.writeInt(this.type);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_EnterGameReportReq unmarshall(YYBufferReader reader) {
        PCS_EnterGameReportReq req = new PCS_EnterGameReportReq();
        req.seqId = reader.readInt();
        req.gameId = reader.readString();
        req.type = reader.readInt();
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("gameId", gameId);
        map.put("type", type);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public String getGameId() { return gameId; }
    public void setGameId(String gameId) { this.gameId = gameId != null ? gameId : ""; }
    public int getType() { return type; }
    public void setType(int type) { this.type = type; }
}
