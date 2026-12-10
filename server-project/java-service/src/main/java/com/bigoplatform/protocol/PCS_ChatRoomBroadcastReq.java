package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors com.yy.sdk.protocol.chatroom.PCS_ChatRoomBroadcastReq
 * URI: 4489
 *
 * Wire fields (marshalled via YYBufferWriter, Little Endian):
 * 1. z (int32): uid
 * 2. y (int32): seqId
 * 3. x (int64): roomId
 * 4. w (byte): includeSelf (0 or 1)
 * 5. v (int32): oriUri (e.g. 2060425 for PCS_TextChatReq)
 * 6. u (byte[]): payload (marshalled payload bytes)
 */
public class PCS_ChatRoomBroadcastReq {
    public static final int URI = 4489;

    private int uid = 0;
    private int seqId = 0;
    private long roomId = 0L;
    private boolean includeSelf = false;
    private int oriUri = PCS_TextChatReq.URI; // 2060425
    private byte[] payload = new byte[0];

    public PCS_ChatRoomBroadcastReq() {}

    public PCS_ChatRoomBroadcastReq(int uid, int seqId, long roomId, boolean includeSelf, int oriUri, byte[] payload) {
        this.uid = uid;
        this.seqId = seqId;
        this.roomId = roomId;
        this.includeSelf = includeSelf;
        this.oriUri = oriUri;
        this.payload = (payload != null) ? payload : new byte[0];
    }

    public static PCS_ChatRoomBroadcastReq wrapTextChat(int uid, int seqId, long roomId, PCS_TextChatReq textReq) {
        byte[] payloadBytes = textReq.marshall();
        return new PCS_ChatRoomBroadcastReq(uid, seqId, roomId, false, PCS_TextChatReq.URI, payloadBytes);
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.uid);
        writer.writeInt(this.seqId);
        writer.writeLong(this.roomId);
        writer.writeByte(this.includeSelf ? 1 : 0);
        writer.writeInt(this.oriUri);
        writer.writeByteArray(this.payload);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_ChatRoomBroadcastReq unmarshall(YYBufferReader reader) {
        PCS_ChatRoomBroadcastReq req = new PCS_ChatRoomBroadcastReq();
        req.uid = reader.readInt();
        req.seqId = reader.readInt();
        req.roomId = reader.readLong();
        req.includeSelf = (reader.readByte() == 1);
        req.oriUri = reader.readInt();
        req.payload = reader.readByteArray();
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uid", uid);
        map.put("seqId", seqId);
        map.put("roomId", String.valueOf(roomId));
        map.put("includeSelf", includeSelf);
        map.put("oriUri", oriUri);
        map.put("payloadLength", payload != null ? payload.length : 0);
        return map;
    }

    // Getters and Setters
    public int getUid() { return uid; }
    public void setUid(int uid) { this.uid = uid; }
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public long getRoomId() { return roomId; }
    public void setRoomId(long roomId) { this.roomId = roomId; }
    public boolean isIncludeSelf() { return includeSelf; }
    public void setIncludeSelf(boolean includeSelf) { this.includeSelf = includeSelf; }
    public int getOriUri() { return oriUri; }
    public void setOriUri(int oriUri) { this.oriUri = oriUri; }
    public byte[] getPayload() { return payload; }
    public void setPayload(byte[] payload) { this.payload = payload; }
}
