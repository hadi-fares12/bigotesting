package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.RoomLotteryActMember
 * from the decompiled Android APK.
 */
public class RoomLotteryActMember {
    private String anchorIcon = "";
    private int anchorUid = 0;
    private String anchorName = "";
    private long roomId = 0L;
    private int cond = 0;
    private int prizeType = 0;
    private int prizeNum = 0;

    public RoomLotteryActMember() {}

    public RoomLotteryActMember(String anchorIcon, int anchorUid, String anchorName, long roomId, int cond, int prizeType, int prizeNum) {
        this.anchorIcon = anchorIcon != null ? anchorIcon : "";
        this.anchorUid = anchorUid;
        this.anchorName = anchorName != null ? anchorName : "";
        this.roomId = roomId;
        this.cond = cond;
        this.prizeType = prizeType;
        this.prizeNum = prizeNum;
    }

    public void marshall(YYBufferWriter writer) {
        writer.writeString(this.anchorIcon);
        writer.writeInt(this.anchorUid);
        writer.writeString(this.anchorName);
        writer.writeLong(this.roomId);
        writer.writeInt(this.cond);
        writer.writeInt(this.prizeType);
        writer.writeInt(this.prizeNum);
    }

    public static RoomLotteryActMember unmarshall(YYBufferReader reader) {
        RoomLotteryActMember member = new RoomLotteryActMember();
        member.anchorIcon = reader.readString();
        member.anchorUid = reader.readInt();
        member.anchorName = reader.readString();
        member.roomId = reader.readLong();
        member.cond = reader.readInt();
        member.prizeType = reader.readInt();
        member.prizeNum = reader.readInt();
        return member;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("anchorIcon", anchorIcon);
        map.put("anchorUid", anchorUid);
        map.put("anchorName", anchorName);
        map.put("roomId", String.valueOf(roomId)); // 64-bit safety as string
        map.put("roomIdNum", String.valueOf(roomId)); // String format preserves 64-bit precision across JSON/JS
        map.put("cond", cond);
        map.put("condText", decodeCond(cond));
        map.put("prizeType", prizeType);
        map.put("prizeTypeText", decodePrizeType(prizeType));
        map.put("prizeNum", prizeNum);
        return map;
    }

    /**
     * V62/V90 CORRECTED condition decoding — mapped from Android APK sg.bigo.live.lotterytools:
     *   cond=0 → Collect (Receive before draw — LotteryToolsButtonView y=7, R.string.c0q="Receive")
     *   cond=1 → Send Gift (ctl_send_gift — SKIPPED, requires Diamonds)
     *   cond=2 → Share the room (ctl_share_live_room — R.string.d_8, button onClick case 3)
     *   cond=3 → Say the password (ctl_send_password — R.string.d_7, button onClick case 4)
     *   cond=4 → Available after countdown (ctl_cond_none — R.string.d_o, button onClick case 7 "Receive")
     *   cond=5 → Follow broadcaster
     *
     * Note: Fan Club requirement is handled independently via joinType == 1, not cond == 4.
     */
    public static String decodeCond(int cond) {
        return switch (cond) {
            case 0 -> "Collect";
            case 1 -> "Send Gift";
            case 2 -> "Share the room";
            case 3 -> "Say the password";
            case 4 -> "Available after countdown";
            case 5 -> "Follow broadcaster";
            default -> "Requirement #" + cond;
        };
    }

    /**
     * Canonical workflow type for the Java→Node.js→React pipeline.
     */
    public static String decodeCondType(int cond) {
        return switch (cond) {
            case 0 -> "COLLECT";
            case 1 -> "GIFT";
            case 2 -> "SHARE";
            case 3 -> "PASSWORD";
            case 4 -> "COUNTDOWN";
            case 5 -> "FOLLOW";
            default -> "UNKNOWN";
        };
    }

    public static String decodePrizeType(int prizeType) {
        return switch (prizeType) {
            case 1 -> "Diamonds";
            case 2 -> "Beans";
            case 3 -> "Physical / Custom Prize";
            case 4 -> "Gift Box";
            default -> "Prize Type #" + prizeType;
        };
    }

    // Getters and Setters
    public String getAnchorIcon() { return anchorIcon; }
    public void setAnchorIcon(String anchorIcon) { this.anchorIcon = anchorIcon; }

    public int getAnchorUid() { return anchorUid; }
    public void setAnchorUid(int anchorUid) { this.anchorUid = anchorUid; }

    public String getAnchorName() { return anchorName; }
    public void setAnchorName(String anchorName) { this.anchorName = anchorName; }

    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }

    public int getCond() { return cond; }
    public void setCond(int cond) { this.cond = cond; }

    public int getPrizeType() { return prizeType; }
    public void setPrizeType(int prizeType) { this.prizeType = prizeType; }

    public int getPrizeNum() { return prizeNum; }
    public void setPrizeNum(int prizeNum) { this.prizeNum = prizeNum; }
}
