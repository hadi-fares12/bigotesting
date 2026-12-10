package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryGetRafflePopupReq
 * URI: 336111
 */
public class PCS_RoomLotteryGetRafflePopupReq {
    public static final int URI = 336111;

    private int seqId = 0;        // z
    private int anchorUid = 0;    // y
    private long roomId = 0L;     // x
    private int version = 2;      // w (default 2 in Android APK)
    private int roomType = 1;     // v (APK v6.55.2 n5l.java:379-385 uses 1=normal, 2=multi, 8=multi-voice; never 0)

    public PCS_RoomLotteryGetRafflePopupReq() {}

    public PCS_RoomLotteryGetRafflePopupReq(int seqId, int anchorUid, long roomId) {
        this(seqId, anchorUid, roomId, 2, 1);
    }

    public PCS_RoomLotteryGetRafflePopupReq(int seqId, int anchorUid, long roomId, int version, int roomType) {
        this.seqId = seqId;
        this.anchorUid = anchorUid;
        this.roomId = roomId;
        this.version = version;
        this.roomType = roomType;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.anchorUid);
        writer.writeLong(this.roomId);
        writer.writeInt(this.version);
        writer.writeInt(this.roomType);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_RoomLotteryGetRafflePopupReq unmarshall(YYBufferReader reader) {
        PCS_RoomLotteryGetRafflePopupReq req = new PCS_RoomLotteryGetRafflePopupReq();
        req.seqId = reader.readInt();
        req.anchorUid = reader.readInt();
        req.roomId = reader.readLong();
        req.version = reader.readRemainingIntOrDefault(2);
        req.roomType = reader.readRemainingIntOrDefault(0);
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("anchorUid", anchorUid);
        map.put("roomId", String.valueOf(roomId));
        map.put("version", version);
        map.put("roomType", roomType);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getAnchorUid() { return anchorUid; }
    public void setAnchorUid(int anchorUid) { this.anchorUid = anchorUid; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
    public int getRoomType() { return roomType; }
    public void setRoomType(int roomType) { this.roomType = roomType; }
}
