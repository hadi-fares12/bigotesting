package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.protocol.live.PCS_TextChatReq
 * URI: 2060425
 *
 * Wire fields (marshalled via YYBufferWriter, Little Endian):
 * 1. z (int32): seqId
 * 2. y (int32): uid
 * 3. x (int32): level (e.g. 1)
 * 4. w (int32): 0
 * 5. v (int32): timestamp (0 or unix seconds)
 * 6. u (int32): flag (0)
 * 7. a (String): content (the message string)
 * 8. b (Map<String, String>): others (e.g. {"beanGrade": "0"})
 * 9. c (int32): 0
 * 10. d (int32): wealthLevel (e.g. 1)
 */
public class PCS_TextChatReq {
    public static final int URI = 2060425;

    private int seqId = 0;
    private int uid = 0;
    private int level = 1;
    private int w = 0;
    private int timestamp = 0;
    private int flag = 1; // 1 = normal public live chat message (sg.bigo.live.room.controllers.chat.z)
    private String content = "";
    private final Map<String, String> others = new LinkedHashMap<>();
    private int c = 0;
    private int wealthLevel = 1;

    public PCS_TextChatReq() {
        this.others.put("beanGrade", "0");
        this.others.put("labelTag", "0");
        this.others.put("roomLabelTag", "0");
        this.others.put("acLabelTag", "0");
        this.others.put("adur", "0");
        this.others.put("is_rv", "0");
        this.others.put("fMember", "0");
        this.others.put("bal", "0");
        this.others.put("balance_shield", "0");
        this.others.put("silenced", "0");
        this.others.put("nbshare", "0");
        this.others.put("free_solitaire_gift", "0");
    }

    public PCS_TextChatReq(int seqId, int uid, String content) {
        this(seqId, uid, String.valueOf(uid), content);
    }

    public PCS_TextChatReq(int seqId, int uid, String nickname, String messageText) {
        this(seqId, uid, nickname, messageText, 0);
    }

    public PCS_TextChatReq(int seqId, int uid, String nickname, String messageText, int ownerUid) {
        this();
        this.seqId = seqId;
        this.uid = uid;
        this.timestamp = 0;
        this.flag = 1;
        this.c = ownerUid;
        this.content = buildChatJsonContent(nickname, messageText);
    }

    /**
     * Faithfully mirrors sg.bigo.live.room.controllers.chat.z.F1(hmk)
     * Builds {"n":"<nickname>","m":"<messageText>","a":"0","b":"0"}
     */
    public static String buildChatJsonContent(String nickname, String messageText) {
        String safeMsg = messageText != null ? messageText.trim() : "";
        // If caller already passed a JSON object string starting with {"n": or {"m":, preserve it
        if (safeMsg.startsWith("{") && safeMsg.endsWith("}") && safeMsg.contains("\"m\"")) {
            return safeMsg;
        }
        String safeNick = (nickname != null && !nickname.trim().isEmpty()) ? nickname.trim() : "User";
        return "{\"n\":\"" + escapeJson(safeNick) + "\",\"m\":\"" + escapeJson(safeMsg) + "\",\"a\":\"0\",\"b\":\"0\"}";
    }

    private static String escapeJson(String s) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            switch (ch) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default: sb.append(ch); break;
            }
        }
        return sb.toString();
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.uid);
        writer.writeInt(this.level);
        writer.writeInt(this.w);
        writer.writeInt(this.timestamp);
        writer.writeInt(this.flag);
        writer.writeString(this.content);
        writer.writeMapStringString(this.others);
        writer.writeInt(this.c);
        writer.writeInt(this.wealthLevel);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_TextChatReq unmarshall(YYBufferReader reader) {
        PCS_TextChatReq req = new PCS_TextChatReq();
        req.seqId = reader.readInt();
        req.uid = reader.readInt();
        req.level = reader.readInt();
        req.w = reader.readInt();
        req.timestamp = reader.readInt();
        req.flag = reader.readInt();
        req.content = reader.readString();
        if (reader.hasRemaining()) {
            Map<String, String> map = reader.readMapStringString();
            req.others.clear();
            req.others.putAll(map);
        }
        if (reader.hasRemaining()) {
            req.c = reader.readInt();
        }
        if (reader.hasRemaining()) {
            req.wealthLevel = reader.readInt();
        }
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("uid", uid);
        map.put("level", level);
        map.put("content", content);
        map.put("others", others);
        map.put("wealthLevel", wealthLevel);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getUid() { return uid; }
    public void setUid(int uid) { this.uid = uid; }
    public int getLevel() { return level; }
    public void setLevel(int level) { this.level = level; }
    public int getTimestamp() { return timestamp; }
    public void setTimestamp(int timestamp) { this.timestamp = timestamp; }
    public int getFlag() { return flag; }
    public void setFlag(int flag) { this.flag = flag; }
    public String getContent() { return content; }
    public void setContent(String content) { this.content = content; }
    public Map<String, String> getOthers() { return others; }
    public int getOwnerUid() { return c; }
    public void setOwnerUid(int ownerUid) { this.c = ownerUid; }
    public int getWealthLevel() { return wealthLevel; }
    public void setWealthLevel(int wealthLevel) { this.wealthLevel = wealthLevel; }
}
