package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryFinishCondReq
 * URI: 336623
 */
public class PCS_RoomLotteryFinishCondReq {
    public static final int URI = 336623;

    private int seqId = 0;
    private int anchorUid = 0;
    private long roomId = 0L;
    private byte shareRoom = 0;
    private String content = "";
    private String actId = "";

    public PCS_RoomLotteryFinishCondReq() {}

    public PCS_RoomLotteryFinishCondReq(int seqId, int anchorUid, long roomId, byte shareRoom, String content, String actId) {
        this.seqId = seqId;
        this.anchorUid = anchorUid;
        this.roomId = roomId;
        this.shareRoom = shareRoom;
        this.content = content != null ? content : "";
        this.actId = actId != null ? actId : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.anchorUid);
        writer.writeLong(this.roomId);
        writer.writeByte(this.shareRoom);
        writer.writeString(this.content);
        writer.writeString(this.actId);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_RoomLotteryFinishCondReq unmarshall(YYBufferReader reader) {
        PCS_RoomLotteryFinishCondReq req = new PCS_RoomLotteryFinishCondReq();
        req.seqId = reader.readInt();
        req.anchorUid = reader.readInt();
        req.roomId = reader.readLong();
        req.shareRoom = reader.readByte();
        req.content = reader.readString();
        req.actId = reader.readString();
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("anchorUid", anchorUid);
        map.put("roomId", String.valueOf(roomId));
        map.put("shareRoom", shareRoom);
        map.put("content", content);
        map.put("actId", actId);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getAnchorUid() { return anchorUid; }
    public void setAnchorUid(int anchorUid) { this.anchorUid = anchorUid; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public byte getShareRoom() { return shareRoom; }
    public void setShareRoom(byte shareRoom) { this.shareRoom = shareRoom; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId; }
}
