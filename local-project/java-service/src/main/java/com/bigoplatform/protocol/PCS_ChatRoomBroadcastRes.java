package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors com.yy.sdk.protocol.chatroom.PCS_ChatRoomBroadcastRes
 * URI: 4745
 *
 * Wire fields:
 * 1. z (int32): uid
 * 2. y (int32): seqId
 * 3. x (int32): resCode (0 = DELIVERED TO STREAM)
 * 4. w (int32): interval
 * 5. v (Map<String, String>): reserve
 */
public class PCS_ChatRoomBroadcastRes {
    public static final int URI = 4745;

    private int uid = 0;
    private int seqId = 0;
    private int resCode = -1;
    private int interval = 0;
    private final Map<String, String> extra = new LinkedHashMap<>();

    public PCS_ChatRoomBroadcastRes() {}

    public static PCS_ChatRoomBroadcastRes unmarshall(YYBufferReader reader) {
        PCS_ChatRoomBroadcastRes res = new PCS_ChatRoomBroadcastRes();
        try {
            res.uid = reader.readInt();
            res.seqId = reader.readInt();
            if (reader.hasRemaining()) {
                res.resCode = reader.readInt();
            }
            if (reader.hasRemaining()) {
                res.interval = reader.readInt();
            }
            if (reader.hasRemaining()) {
                res.extra.putAll(reader.readMapStringString());
            }
        } catch (Exception ignored) {}
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uid", uid);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("interval", interval);
        map.put("extra", extra);
        return map;
    }

    // Getters and Setters
    public int getUid() { return uid; }
    public void setUid(int uid) { this.uid = uid; }
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public int getInterval() { return interval; }
    public void setInterval(int interval) { this.interval = interval; }
    public Map<String, String> getExtra() { return extra; }
}
