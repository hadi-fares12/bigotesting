package com.bigoplatform.protocol;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryGetActListRes
 * URI: 479983
 */
public class PCS_RoomLotteryGetActListRes {
    public static final int URI = 479983;

    private int seqId = 0;
    private int resCode = 0;
    private String webUrl = "";
    private int userInBlackList = 0;
    private int anchorInBlackWhiteList = 0;
    private List<RoomLotteryActMember> actList = new ArrayList<>();
    private int buttonVisible = 0;

    public PCS_RoomLotteryGetActListRes() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        writer.writeString(this.webUrl);
        writer.writeInt(this.userInBlackList);
        writer.writeInt(this.anchorInBlackWhiteList);
        writer.writeList(this.actList, (w, member) -> member.marshall(w));
        writer.writeInt(this.buttonVisible);
        return writer.toByteArray();
    }

    public static PCS_RoomLotteryGetActListRes unmarshall(YYBufferReader reader) {
        PCS_RoomLotteryGetActListRes res = new PCS_RoomLotteryGetActListRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.webUrl = reader.readString();
        res.userInBlackList = reader.readInt();
        res.anchorInBlackWhiteList = reader.readInt();
        res.actList = reader.readList(RoomLotteryActMember::unmarshall);
        res.buttonVisible = reader.readInt();
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("webUrl", webUrl);
        map.put("userInBlackList", userInBlackList != 0);
        map.put("anchorInBlackWhiteList", anchorInBlackWhiteList);
        List<Map<String, Object>> list = new ArrayList<>();
        for (RoomLotteryActMember m : actList) {
            list.add(m.toMap());
        }
        map.put("actList", list);
        map.put("buttonVisible", buttonVisible != 0);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public String getWebUrl() { return webUrl; }
    public void setWebUrl(String webUrl) { this.webUrl = webUrl; }
    public int getUserInBlackList() { return userInBlackList; }
    public void setUserInBlackList(int userInBlackList) { this.userInBlackList = userInBlackList; }
    public int getAnchorInBlackWhiteList() { return anchorInBlackWhiteList; }
    public void setAnchorInBlackWhiteList(int anchorInBlackWhiteList) { this.anchorInBlackWhiteList = anchorInBlackWhiteList; }
    public List<RoomLotteryActMember> getActList() { return actList; }
    public void setActList(List<RoomLotteryActMember> actList) { this.actList = actList; }
    public int getButtonVisible() { return buttonVisible; }
    public void setButtonVisible(int buttonVisible) { this.buttonVisible = buttonVisible; }
}
