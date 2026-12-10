package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.room.proto.PCS_UserJoinMediaGroupRes
 * URI: 15747
 *
 * Official BIGO LIVE Audience Live Room Admission Response.
 * Confirms audience admission to the live room.
 */
public class PCS_UserJoinMediaGroupRes {
    public static final int URI = 15747;

    private int seqId;
    private int resCode;
    private long gid;
    private int sid;
    private int flag;
    private int reserve;
    private byte ownerStatus;
    private int dirtyMicUid;
    private int ownerUid = 0;
    private String minClientVersion = "";
    private Map<String, String> other = new LinkedHashMap<>();
    private Map<String, String> serverReserve = new LinkedHashMap<>();

    public static PCS_UserJoinMediaGroupRes unmarshall(YYBufferReader reader) {
        PCS_UserJoinMediaGroupRes res = new PCS_UserJoinMediaGroupRes();
        if (reader.remaining() < 24) {
            return res;
        }
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.gid = reader.readLong();
        res.sid = reader.readInt();
        res.flag = reader.readInt();
        res.reserve = reader.readInt();

        if (reader.hasRemaining()) {
            res.ownerStatus = reader.readByte();
        }
        if (reader.hasRemaining() && reader.remaining() >= 4) {
            res.dirtyMicUid = reader.readInt();
        }
        // Parse ChannelInfo, minClientVersion, admins, micInfo (MicUserStatusTimeV2), other, and serverReserve
        try {
            if (reader.hasRemaining() && reader.remaining() >= 12) {
                reader.readLong(); // ChannelInfo.ts
                int chCount = reader.readInt();
                if (chCount >= 0 && chCount <= 128 && reader.remaining() >= chCount * 10) {
                    int fallbackUid = 0;
                    for (int i = 0; i < chCount; i++) {
                        int uid = reader.readInt();
                        int protoMicType = reader.readInt();
                        short chReserve = reader.readShort();
                        if (fallbackUid == 0 && uid != 0) fallbackUid = uid;
                        if (uid != 0 && ((chReserve & 1) == 1 || chCount == 1)) {
                            res.ownerUid = uid;
                        }
                    }
                    if (res.ownerUid == 0 && fallbackUid != 0) {
                        res.ownerUid = fallbackUid;
                    }
                }
                if (reader.hasRemaining()) {
                    res.minClientVersion = reader.readString();
                }
                if (reader.hasRemaining() && reader.remaining() >= 4) {
                    int adminCount = reader.readInt();
                    if (adminCount >= 0 && adminCount <= 500 && reader.remaining() >= adminCount * 4) {
                        for (int i = 0; i < adminCount; i++) {
                            reader.readInt();
                        }
                    }
                }
                if (reader.hasRemaining() && reader.remaining() >= 4) {
                    int micCount = reader.readInt();
                    if (micCount >= 0 && micCount <= 64 && reader.remaining() >= micCount * 24) {
                        for (int i = 0; i < micCount; i++) {
                            short micNum = reader.readShort();
                            int micUid = reader.readInt();
                            reader.readInt(); // reserve
                            reader.readByte(); // status
                            reader.readByte(); // protoMicType
                            reader.readLong(); // ts
                            reader.readInt(); // sessId
                            if (micUid != 0 && (micNum == 0 || res.ownerUid == 0)) {
                                res.ownerUid = micUid;
                            }
                        }
                    }
                }
                if (reader.hasRemaining() && reader.remaining() >= 4) {
                    res.other.putAll(reader.readMapStringString());
                }
                if (reader.hasRemaining() && reader.remaining() >= 4) {
                    res.serverReserve.putAll(reader.readMapStringString());
                }
                if (res.ownerUid == 0) {
                    String chUid = res.serverReserve.getOrDefault("sowner_uid",
                            res.other.getOrDefault("channel_uid",
                                    res.other.getOrDefault("compere_uid", res.serverReserve.get("owner_uid"))));
                    if (chUid != null && !chUid.isEmpty() && !"0".equals(chUid)) {
                        res.ownerUid = Integer.parseInt(chUid);
                    }
                }
            }
        } catch (Exception ignored) {
            // Optional tail parsing
        }
        return res;
    }

    public boolean isSuccess() {
        return resCode == 0 || resCode == 200;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public long getGid() { return gid; }
    public void setGid(long gid) { this.gid = gid; }
    public int getSid() { return sid; }
    public void setSid(int sid) { this.sid = sid; }
    public int getFlag() { return flag; }
    public void setFlag(int flag) { this.flag = flag; }
    public int getReserve() { return reserve; }
    public void setReserve(int reserve) { this.reserve = reserve; }
    public byte getOwnerStatus() { return ownerStatus; }
    public int getDirtyMicUid() { return dirtyMicUid; }
    public int getOwnerUid() { return ownerUid; }
    public void setOwnerUid(int ownerUid) { this.ownerUid = ownerUid; }
    public String getMinClientVersion() { return minClientVersion; }
    public Map<String, String> getOther() { return other; }
    public Map<String, String> getServerReserve() { return serverReserve; }

    @Override
    public String toString() {
        return "PCS_UserJoinMediaGroupRes{" +
                "seqId=" + (seqId & 0xFFFFFFFFL) +
                ", resCode=" + resCode +
                ", gid=" + gid +
                ", sid=" + (sid & 0xFFFFFFFFL) +
                ", flag=0x" + Integer.toHexString(flag) +
                ", reserve=" + reserve +
                '}';
    }
}
