package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.protocol.room.playcenter.EntranceInfoV6
 * Represents game entrances including Big Winner (Greedy Game).
 */
public class EntranceInfoV6 {
    private String icon = "";
    private String linkUrl = "";
    private int activityId = 0;
    private String title = "";
    private int webShowType = 0;
    private String action = "";
    private int sortOrder = 0;

    public EntranceInfoV6() {}

    public EntranceInfoV6(String icon, String linkUrl, int activityId, String title, int webShowType, String action, int sortOrder) {
        this.icon = icon != null ? icon : "";
        this.linkUrl = linkUrl != null ? linkUrl : "";
        this.activityId = activityId;
        this.title = title != null ? title : "";
        this.webShowType = webShowType;
        this.action = action != null ? action : "";
        this.sortOrder = sortOrder;
    }

    public void marshall(YYBufferWriter writer) {
        writer.writeString(this.icon);
        writer.writeString(this.linkUrl);
        writer.writeInt(this.activityId);
        writer.writeString(this.title);
        writer.writeInt(this.webShowType);
        writer.writeString(this.action);
        writer.writeInt(this.sortOrder);
    }

    public static EntranceInfoV6 unmarshall(YYBufferReader reader) {
        EntranceInfoV6 info = new EntranceInfoV6();
        info.icon = reader.readString();
        info.linkUrl = reader.readString();
        info.activityId = reader.readInt();
        info.title = reader.readString();
        info.webShowType = reader.readInt();
        info.action = reader.readString();
        info.sortOrder = reader.readInt();
        return info;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("icon", icon);
        map.put("linkUrl", linkUrl);
        map.put("activityId", activityId);
        map.put("title", title);
        map.put("webShowType", webShowType);
        map.put("action", action);
        map.put("sortOrder", sortOrder);
        map.put("isBigWinner", activityId == 10001 || "Big Winner".equalsIgnoreCase(title) || linkUrl.contains("greedy"));
        return map;
    }

    // Getters and Setters
    public String getIcon() { return icon; }
    public void setIcon(String icon) { this.icon = icon; }
    public String getLinkUrl() { return linkUrl; }
    public void setLinkUrl(String linkUrl) { this.linkUrl = linkUrl; }
    public int getActivityId() { return activityId; }
    public void setActivityId(int activityId) { this.activityId = activityId; }
    public String getTitle() { return title; }
    public void setTitle(String title) { this.title = title; }
    public int getWebShowType() { return webShowType; }
    public void setWebShowType(int webShowType) { this.webShowType = webShowType; }
    public String getAction() { return action; }
    public void setAction(String action) { this.action = action; }
    public int getSortOrder() { return sortOrder; }
    public void setSortOrder(int sortOrder) { this.sortOrder = sortOrder; }
}
