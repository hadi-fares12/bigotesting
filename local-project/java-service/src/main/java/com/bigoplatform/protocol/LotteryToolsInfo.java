package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.LotteryToolsInfo
 * Represents the complete in-room Fan Lottery state model (Screenshot C).
 */
public class LotteryToolsInfo {
    public static final int ABLE_JOIN = 0;

    private String actId = "";
    private int condType = 0;
    private String content = "";
    private int drawCountdown = 0;
    private int endLotteryCountdown = 0;
    private String giftIcon = "";
    private int giftId = 0;
    private String giftName = "";
    private int isInBlackList = 0;
    private byte joinFansFinishState = 0;
    private int joinType = 0;
    private String link = "";
    private int meetCondPeopleNum = 0;
    private int prizeNum = 0;
    private int prizePersonNum = 1;
    private int prizeType = 1;
    private int refuseParticipateType = 0;
    private String remindGetAwardUrl = "";
    private long roomId = 0L;
    private String selfDefinePrize = "";
    private byte sendGiftFinishState = 0;
    private byte sendPassFinishState = 0;
    private byte shareRoomFinishState = 0;
    private int switchState = 1;
    private String userIcon = "";
    private String userNickName = "";
    private int userUid = 0;

    public LotteryToolsInfo() {}

    public static boolean isLegalActId(String str) {
        return str != null && !str.trim().isEmpty();
    }

    public boolean isAbleJoin() {
        return this.refuseParticipateType == ABLE_JOIN;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.condType);
        writer.writeInt(this.giftId);
        writer.writeInt(this.prizeType);
        writer.writeInt(this.prizeNum);
        writer.writeInt(this.prizePersonNum);
        writer.writeInt(this.drawCountdown);
        writer.writeInt(this.userUid);
        writer.writeLong(this.roomId);
        writer.writeString(this.userNickName);
        writer.writeString(this.userIcon);
        writer.writeString(this.actId);
        writer.writeString(this.content);
        writer.writeString(this.selfDefinePrize);
        writer.writeByte(this.joinFansFinishState);
        writer.writeByte(this.sendPassFinishState);
        writer.writeByte(this.shareRoomFinishState);
        writer.writeByte(this.sendGiftFinishState);
        writer.writeString(this.giftIcon);
        writer.writeString(this.giftName);
        writer.writeInt(this.meetCondPeopleNum);
        writer.writeInt(this.switchState);
        writer.writeInt(this.refuseParticipateType);
        writer.writeInt(this.joinType);
        writer.writeString(this.link);
        writer.writeInt(this.endLotteryCountdown);
        writer.writeString(this.remindGetAwardUrl);
        return writer.toByteArray();
    }

    public static LotteryToolsInfo unmarshall(YYBufferReader reader) {
        LotteryToolsInfo info = new LotteryToolsInfo();
        info.condType = reader.readInt();
        info.giftId = reader.readInt();
        info.prizeType = reader.readInt();
        info.prizeNum = reader.readInt();
        info.prizePersonNum = reader.readInt();
        info.drawCountdown = reader.readInt();
        info.userUid = reader.readInt();
        info.roomId = reader.readLong();
        info.userNickName = reader.readString();
        info.userIcon = reader.readString();
        info.actId = reader.readString();
        info.content = reader.readString();
        info.selfDefinePrize = reader.readString();
        info.joinFansFinishState = reader.readByte();
        info.sendPassFinishState = reader.readByte();
        info.shareRoomFinishState = reader.readByte();
        info.sendGiftFinishState = reader.readByte();
        info.giftIcon = reader.readString();
        info.giftName = reader.readString();
        info.meetCondPeopleNum = reader.readInt();
        info.switchState = reader.readInt();
        info.refuseParticipateType = reader.readInt();
        info.joinType = reader.readInt();
        info.link = reader.readString();
        info.endLotteryCountdown = reader.readInt();
        info.remindGetAwardUrl = reader.readString();
        return info;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("actId", actId);
        map.put("roomId", String.valueOf(roomId));
        map.put("userUid", userUid);
        map.put("userNickName", userNickName);
        map.put("userIcon", userIcon);
        map.put("condType", condType);
        map.put("content", content);
        map.put("giftId", giftId);
        map.put("giftName", giftName);
        map.put("giftIcon", giftIcon);
        map.put("prizeType", prizeType);
        map.put("prizeNum", prizeNum);
        map.put("prizePersonNum", prizePersonNum);
        map.put("drawCountdown", drawCountdown);
        map.put("endLotteryCountdown", endLotteryCountdown);
        map.put("meetCondPeopleNum", meetCondPeopleNum);
        map.put("isAbleJoin", isAbleJoin());
        map.put("joinFansFinishState", joinFansFinishState);
        map.put("sendPassFinishState", sendPassFinishState);
        map.put("shareRoomFinishState", shareRoomFinishState);
        map.put("sendGiftFinishState", sendGiftFinishState);
        map.put("switchState", switchState);
        map.put("refuseParticipateType", refuseParticipateType);
        map.put("joinType", joinType);
        map.put("link", link);
        map.put("remindGetAwardUrl", remindGetAwardUrl);
        return map;
    }

    // Getters and Setters
    public String getActId() { return actId; }
    public void setActId(String actId) { this.actId = actId; }
    public int getCondType() { return condType; }
    public void setCondType(int condType) { this.condType = condType; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public int getDrawCountdown() { return drawCountdown; }
    public void setDrawCountdown(int drawCountdown) { this.drawCountdown = drawCountdown; }
    public int getEndLotteryCountdown() { return endLotteryCountdown; }
    public void setEndLotteryCountdown(int endLotteryCountdown) { this.endLotteryCountdown = endLotteryCountdown; }
    public String getGiftIcon() { return giftIcon; }
    public void setGiftIcon(String giftIcon) { this.giftIcon = giftIcon; }
    public int getGiftId() { return giftId; }
    public void setGiftId(int giftId) { this.giftId = giftId; }
    public String getGiftName() { return giftName; }
    public void setGiftName(String giftName) { this.giftName = giftName; }
    public int getIsInBlackList() { return isInBlackList; }
    public void setIsInBlackList(int isInBlackList) { this.isInBlackList = isInBlackList; }
    public byte getJoinFansFinishState() { return joinFansFinishState; }
    public void setJoinFansFinishState(byte joinFansFinishState) { this.joinFansFinishState = joinFansFinishState; }
    public int getJoinType() { return joinType; }
    public void setJoinType(int joinType) { this.joinType = joinType; }
    public String getLink() { return link; }
    public void setLink(String link) { this.link = link; }
    public int getMeetCondPeopleNum() { return meetCondPeopleNum; }
    public void setMeetCondPeopleNum(int meetCondPeopleNum) { this.meetCondPeopleNum = meetCondPeopleNum; }
    public int getPrizeNum() { return prizeNum; }
    public void setPrizeNum(int prizeNum) { this.prizeNum = prizeNum; }
    public int getPrizePersonNum() { return prizePersonNum; }
    public void setPrizePersonNum(int prizePersonNum) { this.prizePersonNum = prizePersonNum; }
    public int getPrizeType() { return prizeType; }
    public void setPrizeType(int prizeType) { this.prizeType = prizeType; }
    public int getRefuseParticipateType() { return refuseParticipateType; }
    public void setRefuseParticipateType(int refuseParticipateType) { this.refuseParticipateType = refuseParticipateType; }
    public String getRemindGetAwardUrl() { return remindGetAwardUrl; }
    public void setRemindGetAwardUrl(String remindGetAwardUrl) { this.remindGetAwardUrl = remindGetAwardUrl; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public String getSelfDefinePrize() { return selfDefinePrize; }
    public void setSelfDefinePrize(String selfDefinePrize) { this.selfDefinePrize = selfDefinePrize; }
    public byte getSendGiftFinishState() { return sendGiftFinishState; }
    public void setSendGiftFinishState(byte sendGiftFinishState) { this.sendGiftFinishState = sendGiftFinishState; }
    public byte getSendPassFinishState() { return sendPassFinishState; }
    public void setSendPassFinishState(byte sendPassFinishState) { this.sendPassFinishState = sendPassFinishState; }
    public byte getShareRoomFinishState() { return shareRoomFinishState; }
    public void setShareRoomFinishState(byte shareRoomFinishState) { this.shareRoomFinishState = shareRoomFinishState; }
    public int getSwitchState() { return switchState; }
    public void setSwitchState(int switchState) { this.switchState = switchState; }
    public String getUserIcon() { return userIcon; }
    public void setUserIcon(String userIcon) { this.userIcon = userIcon; }
    public String getUserNickName() { return userNickName; }
    public void setUserNickName(String userNickName) { this.userNickName = userNickName; }
    public int getUserUid() { return userUid; }
    public void setUserUid(int userUid) { this.userUid = userUid; }
}
