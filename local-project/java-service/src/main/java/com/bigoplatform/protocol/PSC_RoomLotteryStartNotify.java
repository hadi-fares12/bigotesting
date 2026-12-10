package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PSC_RoomLotteryStartNotify
 * URI: 335855
 */
public class PSC_RoomLotteryStartNotify {
    public static final int URI = 335855;

    private int seqId = 0;
    private int drawCountdown = 0;
    private long roomId = 0L;
    private String actId = "";

    public PSC_RoomLotteryStartNotify() {}

    public PSC_RoomLotteryStartNotify(int seqId, int drawCountdown, long roomId, String actId) {
        this.seqId = seqId;
        this.drawCountdown = drawCountdown;
        this.roomId = roomId;
        this.actId = actId != null ? actId : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.drawCountdown);
        writer.writeLong(this.roomId);
        writer.writeString(this.actId);
        return writer.toByteArray();
    }

    public static PSC_RoomLotteryStartNotify unmarshall(YYBufferReader reader) {
        PSC_RoomLotteryStartNotify notify = new PSC_RoomLotteryStartNotify();
        notify.seqId = reader.readInt();
        notify.drawCountdown = reader.readInt();
        notify.roomId = reader.readLong();
        notify.actId = reader.readString();
        return notify;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("drawCountdown", drawCountdown);
        map.put("roomId", String.valueOf(roomId));
        map.put("actId", actId);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getDrawCountdown() { return drawCountdown; }
    public void setDrawCountdown(int drawCountdown) { this.drawCountdown = drawCountdown; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId; }
}
