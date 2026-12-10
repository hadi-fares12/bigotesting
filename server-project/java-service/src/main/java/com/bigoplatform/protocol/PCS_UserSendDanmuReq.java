package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.protocol.live.PCS_UserSendDanmuReq
 * URI: 750217
 *
 * Wire fields (marshalled via YYBufferWriter):
 * 1. z (int32): appId (default 60 for BIGO LIVE)
 * 2. y (int32): seqId
 * 3. x (int32): senderUid (the authenticated BIGO user UID!)
 * 4. w (int64): roomId (Live Room ID)
 * 5. v (String): message text (d8h.K)
 * 6. u (String): sender nickname / user identifier (d8h.K)
 * 7. a (String): sender avatar url or empty string (d8h.K)
 * 8. b (Map<String, String>): extra headers (d8h.J) e.g. {"ver": "1"}
 */
public class PCS_UserSendDanmuReq {
    public static final int URI = 750217;

    private int appId = 60;
    private int seqId = 0;
    private int senderUid = 0;
    private long roomId = 0L;
    private int ownerUid = 0;
    private String messageText = "";
    private String userName = "";
    private String userUrl = "";
    private final Map<String, String> extra = new LinkedHashMap<>();

    public PCS_UserSendDanmuReq() {
        this.extra.put("ver", "1");
    }

    public PCS_UserSendDanmuReq(int seqId, int senderUid, long roomId, String messageText, String userName) {
        this();
        this.seqId = seqId;
        this.senderUid = senderUid;
        this.roomId = roomId;
        this.messageText = messageText != null ? messageText : "";
        this.userName = userName != null ? userName : "";
        this.userUrl = "";
    }

    public PCS_UserSendDanmuReq(int appId, int seqId, int senderUid, long roomId, String messageText, String userName, String userUrl) {
        this();
        this.appId = appId;
        this.seqId = seqId;
        this.senderUid = senderUid;
        this.roomId = roomId;
        this.messageText = messageText != null ? messageText : "";
        this.userName = userName != null ? userName : "";
        this.userUrl = userUrl != null ? userUrl : "";
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.appId);
        writer.writeInt(this.seqId);
        writer.writeInt(this.senderUid);
        writer.writeLong(this.roomId);
        writer.writeString(this.messageText);
        writer.writeString(this.userName);
        writer.writeString(this.userUrl);
        writer.writeMapStringString(this.extra);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_UserSendDanmuReq unmarshall(YYBufferReader reader) {
        PCS_UserSendDanmuReq req = new PCS_UserSendDanmuReq();
        req.appId = reader.readInt();
        req.seqId = reader.readInt();
        req.senderUid = reader.readInt();
        req.roomId = reader.readLong();
        req.messageText = reader.readString();
        req.userName = reader.readString();
        req.userUrl = reader.readString();
        if (reader.hasRemaining()) {
            req.extra.putAll(reader.readMapStringString());
        }
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("appId", appId);
        map.put("seqId", seqId);
        map.put("senderUid", senderUid);
        map.put("roomId", String.valueOf(roomId));
        map.put("messageText", messageText);
        map.put("userName", userName);
        map.put("userUrl", userUrl);
        map.put("extra", extra);
        return map;
    }

    // Getters and Setters
    public int getAppId() { return appId; }
    public void setAppId(int appId) { this.appId = appId; }
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getSenderUid() { return senderUid; }
    public void setSenderUid(int senderUid) { this.senderUid = senderUid; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public int getOwnerUid() { return ownerUid; }
    public void setOwnerUid(int ownerUid) { this.ownerUid = ownerUid; }
    public String getMessageText() { return messageText; }
    public void setMessageText(String messageText) { this.messageText = messageText; }
    public String getUserName() { return userName; }
    public void setUserName(String userName) { this.userName = userName; }
    public String getUserUrl() { return userUrl; }
    public void setUserUrl(String userUrl) { this.userUrl = userUrl; }
    public Map<String, String> getExtra() { return extra; }
}
