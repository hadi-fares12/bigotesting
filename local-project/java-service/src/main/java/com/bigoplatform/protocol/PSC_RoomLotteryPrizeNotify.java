package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PSC_RoomLotteryPrizeNotify
 * URI: 337135
 */
public class PSC_RoomLotteryPrizeNotify {
    public static final int URI = 337135;

    private int seqId = 0;
    private byte isWin = 0; // 1 = won, 0 = lost
    private int prize = 0; // prize type (1=diamonds, 2=beans, 3=item)
    private int prizeNum = 0; // quantity
    private int finishPeopleNum = 0;
    private long roomId = 0L;
    private String selfDefinePrize = "";
    private String link = "";
    private String actId = "";
    private int sponsorUid = 0;

    public PSC_RoomLotteryPrizeNotify() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeByte(this.isWin);
        writer.writeInt(this.prize);
        writer.writeInt(this.prizeNum);
        writer.writeInt(this.finishPeopleNum);
        writer.writeLong(this.roomId);
        writer.writeString(this.selfDefinePrize);
        writer.writeString(this.link);
        writer.writeString(this.actId);
        writer.writeInt(this.sponsorUid);
        return writer.toByteArray();
    }

    public static PSC_RoomLotteryPrizeNotify unmarshall(YYBufferReader reader) {
        PSC_RoomLotteryPrizeNotify notify = new PSC_RoomLotteryPrizeNotify();
        notify.seqId = reader.readInt();
        notify.isWin = reader.readByte();
        notify.prize = reader.readInt();
        notify.prizeNum = reader.readInt();
        notify.finishPeopleNum = reader.readInt();
        notify.roomId = reader.readLong();
        notify.selfDefinePrize = reader.readString();
        notify.link = reader.readString();
        notify.actId = reader.readString();
        notify.sponsorUid = reader.readInt();
        return notify;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("isWin", isWin == 1);
        map.put("prizeType", prize);
        map.put("prizeNum", prizeNum);
        map.put("finishPeopleNum", finishPeopleNum);
        map.put("roomId", String.valueOf(roomId));
        map.put("selfDefinePrize", selfDefinePrize);
        map.put("link", link);
        map.put("actId", actId);
        map.put("sponsorUid", sponsorUid);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public byte getIsWin() { return isWin; }
    public void setIsWin(byte isWin) { this.isWin = isWin; }
    public int getPrize() { return prize; }
    public void setPrize(int prize) { this.prize = prize; }
    public int getPrizeNum() { return prizeNum; }
    public void setPrizeNum(int prizeNum) { this.prizeNum = prizeNum; }
    public int getFinishPeopleNum() { return finishPeopleNum; }
    public void setFinishPeopleNum(int finishPeopleNum) { this.finishPeopleNum = finishPeopleNum; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public String getSelfDefinePrize() { return selfDefinePrize; }
    public void setSelfDefinePrize(String selfDefinePrize) { this.selfDefinePrize = selfDefinePrize; }
    public String getLink() { return link; }
    public void setLink(String link) { this.link = link; }
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId; }
    public int getSponsorUid() { return sponsorUid; }
    public void setSponsorUid(int sponsorUid) { this.sponsorUid = sponsorUid; }
}
