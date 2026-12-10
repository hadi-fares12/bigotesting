package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryGetRafflePopupRes
 * URI: 336367
 * Binary layout matches Android ByteBuffer marshall/unmarshall order:
 * z(seqId), y(resCode), x(cond), w(giftId), v(prize), a(prizeNum), b(prizePersonNum),
 * c(drawCountdown), d(sponsor), e(roomId), f(nickName), g(icon), h(actId), i(content),
 * k(selfDefinePrize), o(condFinish Map<String,Byte>), q(meetCondNum), r(refuseParticipateType),
 * s(isInBlackList), t(link), A(endLotteryCountdown), B(joinType), C(remindGetAwardUrl).
 */
public class PCS_RoomLotteryGetRafflePopupRes {
    public static final int URI = 336367;

    private int seqId = 0;                  // z
    private int resCode = 0;                // y
    private int cond = 0;                   // x (1=send gift, 2=share room, 3=send passkey/comment, 4=follow)
    private int giftId = 0;                 // w
    private int prize = 0;                  // v (1=Beans, 2=Diamonds, 3=SelfDefinePrize)
    private int prizeNum = 0;               // a
    private int prizePersonNum = 0;         // b
    private int drawCountdown = 0;          // c
    private int sponsor = 0;                // d
    private long roomId = 0L;               // e
    private String nickName = "";           // f
    private String icon = "";               // g
    private String actId = "";              // h
    private String content = "";            // i
    private String selfDefinePrize = "";    // k
    private Map<String, Byte> condFinish = new LinkedHashMap<>(); // o
    private int meetCondNum = 0;            // k
    private int refuseParticipateType = 0;  // l
    private int isInBlackList = 0;          // m
    private String link = "";               // t
    private int endLotteryCountdown = 0;    // A
    private int joinType = 0;               // B
    private String remindGetAwardUrl = "";  // C

    public PCS_RoomLotteryGetRafflePopupRes() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        writer.writeInt(this.cond);
        writer.writeInt(this.giftId);
        writer.writeInt(this.prize);
        writer.writeInt(this.prizeNum);
        writer.writeInt(this.prizePersonNum);
        writer.writeInt(this.drawCountdown);
        writer.writeInt(this.sponsor);
        writer.writeLong(this.roomId);
        writer.writeString(this.nickName);
        writer.writeString(this.icon);
        writer.writeString(this.actId);
        writer.writeString(this.content);
        writer.writeString(this.selfDefinePrize);
        writer.writeMapStringByte(this.condFinish);
        writer.writeInt(this.meetCondNum);
        writer.writeInt(this.refuseParticipateType);
        writer.writeInt(this.isInBlackList);
        writer.writeString(this.link);
        writer.writeInt(this.endLotteryCountdown);
        writer.writeInt(this.joinType);
        writer.writeString(this.remindGetAwardUrl);
        return writer.toByteArray();
    }

    public static PCS_RoomLotteryGetRafflePopupRes unmarshall(YYBufferReader reader) {
        PCS_RoomLotteryGetRafflePopupRes res = new PCS_RoomLotteryGetRafflePopupRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.cond = reader.readInt();
        res.giftId = reader.readInt();
        res.prize = reader.readInt();
        res.prizeNum = reader.readInt();
        res.prizePersonNum = reader.readInt();
        res.drawCountdown = reader.readInt();
        res.sponsor = reader.readInt();
        res.roomId = reader.readLong();
        res.nickName = reader.readString();
        res.icon = reader.readString();
        res.actId = reader.readString();
        res.content = reader.readString();
        res.selfDefinePrize = reader.readString();
        res.condFinish = reader.readMapStringByte();
        if (reader.hasRemaining()) res.meetCondNum = reader.readInt();
        if (reader.hasRemaining()) res.refuseParticipateType = reader.readInt();
        if (reader.hasRemaining()) res.isInBlackList = reader.readInt();
        if (reader.hasRemaining()) res.link = reader.readString();
        if (reader.hasRemaining()) res.endLotteryCountdown = reader.readInt();
        if (reader.hasRemaining()) res.joinType = reader.readInt();
        if (reader.hasRemaining()) res.remindGetAwardUrl = reader.readString();
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("cond", cond);
        map.put("giftId", giftId);
        map.put("prize", prize);
        map.put("prizeNum", prizeNum);
        map.put("prizePersonNum", prizePersonNum);
        map.put("drawCountdown", drawCountdown);
        map.put("sponsor", sponsor);
        map.put("roomId", String.valueOf(roomId));
        map.put("nickName", nickName);
        map.put("icon", icon);
        map.put("actId", actId);
        map.put("content", content);
        map.put("selfDefinePrize", selfDefinePrize);
        Map<String, Integer> condMap = new LinkedHashMap<>();
        if (condFinish != null) {
            for (Map.Entry<String, Byte> e : condFinish.entrySet()) {
                condMap.put(e.getKey(), e.getValue() != null ? (int) e.getValue() : 0);
            }
        }
        map.put("condFinish", condMap);
        map.put("meetCondNum", meetCondNum);
        map.put("refuseParticipateType", (int) refuseParticipateType);
        map.put("isInBlackList", isInBlackList != 0);
        map.put("link", link);
        map.put("endLotteryCountdown", endLotteryCountdown);
        map.put("joinType", joinType);
        map.put("remindGetAwardUrl", remindGetAwardUrl);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public int getCond() { return cond; }
    public void setCond(int cond) { this.cond = cond; }
    public int getGiftId() { return giftId; }
    public void setGiftId(int giftId) { this.giftId = giftId; }
    public int getPrize() { return prize; }
    public void setPrize(int prize) { this.prize = prize; }
    public int getPrizeNum() { return prizeNum; }
    public void setPrizeNum(int prizeNum) { this.prizeNum = prizeNum; }
    public int getPrizePersonNum() { return prizePersonNum; }
    public void setPrizePersonNum(int prizePersonNum) { this.prizePersonNum = prizePersonNum; }
    public int getDrawCountdown() { return drawCountdown; }
    public void setDrawCountdown(int drawCountdown) { this.drawCountdown = drawCountdown; }
    public int getSponsor() { return sponsor; }
    public void setSponsor(int sponsor) { this.sponsor = sponsor; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public String getNickName() { return nickName; }
    public void setNickName(String nickName) { this.nickName = nickName != null ? nickName : ""; }
    public String getIcon() { return icon; }
    public void setIcon(String icon) { this.icon = icon != null ? icon : ""; }
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId != null ? actId : ""; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content != null ? content : ""; }
    public String getSelfDefinePrize() { return selfDefinePrize; }
    public void setSelfDefinePrize(String selfDefinePrize) { this.selfDefinePrize = selfDefinePrize != null ? selfDefinePrize : ""; }
    public Map<String, Byte> getCondFinish() { return condFinish; }
    public void setCondFinish(Map<String, Byte> condFinish) { this.condFinish = condFinish != null ? condFinish : new LinkedHashMap<>(); }
    public int getMeetCondNum() { return meetCondNum; }
    public void setMeetCondNum(int meetCondNum) { this.meetCondNum = meetCondNum; }
    public int getRefuseParticipateType() { return refuseParticipateType; }
    public void setRefuseParticipateType(int refuseParticipateType) { this.refuseParticipateType = refuseParticipateType; }
    public void setRefuseParticipateType(byte refuseParticipateType) { this.refuseParticipateType = refuseParticipateType; }
    public int getIsInBlackList() { return isInBlackList; }
    public void setIsInBlackList(int isInBlackList) { this.isInBlackList = isInBlackList; }
    public String getLink() { return link; }
    public void setLink(String link) { this.link = link != null ? link : ""; }
    public int getEndLotteryCountdown() { return endLotteryCountdown; }
    public void setEndLotteryCountdown(int endLotteryCountdown) { this.endLotteryCountdown = endLotteryCountdown; }
    public int getJoinType() { return joinType; }
    public void setJoinType(int joinType) { this.joinType = joinType; }
    public String getRemindGetAwardUrl() { return remindGetAwardUrl; }
    public void setRemindGetAwardUrl(String remindGetAwardUrl) { this.remindGetAwardUrl = remindGetAwardUrl != null ? remindGetAwardUrl : ""; }
}
