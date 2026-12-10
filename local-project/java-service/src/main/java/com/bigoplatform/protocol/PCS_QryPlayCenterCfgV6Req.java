package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.protocol.room.playcenter.PCS_QryPlayCenterCfgV6Req
 * URI: 481007
 * Binary layout:
 * seqId(int), uid(int), roleType(byte), version(int=33), flag(byte), roomtype(short),
 * anchorUid(int), isPrivate(byte), cliVer(int), plat(int), ABFlag(byte),
 * clientVersion(String), others(Map<String, String>)
 */
public class PCS_QryPlayCenterCfgV6Req {
    public static final int URI = 481007;

    private int seqId = 0;
    private int uid = 0;
    private byte roleType = 0;
    private int version = 33;
    private byte flag = 0;
    private short roomtype = 0;
    private int anchorUid = 0;
    private byte isPrivate = 0;
    private int cliVer = 2956;
    private int plat = 0; // 0 = Android
    private byte abFlag = 0;
    private String clientVersion = "6.55.2";
    private Map<String, String> others = new LinkedHashMap<>();

    public PCS_QryPlayCenterCfgV6Req() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.uid);
        writer.writeByte(this.roleType);
        writer.writeInt(this.version);
        writer.writeByte(this.flag);
        writer.writeShort(this.roomtype);
        writer.writeInt(this.anchorUid);
        writer.writeByte(this.isPrivate);
        writer.writeInt(this.cliVer);
        writer.writeInt(this.plat);
        writer.writeByte(this.abFlag);
        writer.writeString(this.clientVersion);
        writer.writeMapStringString(this.others);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    /**
     * Exact binary layout matching decompiled sg.bigo.live.protocol.room.playcenter.PCS_QryPlayCenterCfgV6Req:
     * z(seqId:int), y(uid:int), x(roleType:int), w(version:int=33), v(flag:int), u(roomtype:int),
     * a(anchorUid:int), b(isPrivate:byte), c(cliVer:String), d(plat:byte), e(ABFlag:int),
     * f(clientVersion:int), g(others:Map<String, String>)
     */
    public byte[] marshallAuthentic() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.uid);
        writer.writeInt((int) this.roleType);
        writer.writeInt(this.version);
        writer.writeInt((int) this.flag);
        writer.writeInt((int) this.roomtype);
        writer.writeInt(this.anchorUid);
        writer.writeByte(this.isPrivate);
        writer.writeString(this.clientVersion != null && !this.clientVersion.isBlank() ? this.clientVersion : "6.55.2");
        writer.writeByte((byte) this.plat);
        writer.writeInt((int) this.abFlag);
        writer.writeInt(this.cliVer > 0 ? this.cliVer : 6616);
        writer.writeMapStringString(this.others);
        return writer.toByteArray();
    }

    public byte[] toAuthenticFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshallAuthentic());
    }

    public static PCS_QryPlayCenterCfgV6Req unmarshall(YYBufferReader reader) {
        PCS_QryPlayCenterCfgV6Req req = new PCS_QryPlayCenterCfgV6Req();
        req.seqId = reader.readInt();
        req.uid = reader.readInt();
        req.roleType = reader.readByte();
        req.version = reader.readInt();
        req.flag = reader.readByte();
        req.roomtype = reader.readShort();
        req.anchorUid = reader.readInt();
        req.isPrivate = reader.readByte();
        req.cliVer = reader.readInt();
        req.plat = reader.readInt();
        req.abFlag = reader.readByte();
        req.clientVersion = reader.readString();
        if (reader.hasRemaining()) {
            req.others = reader.readMapStringString();
        }
        return req;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("uid", uid);
        map.put("roleType", (int) roleType);
        map.put("version", version);
        map.put("flag", (int) flag);
        map.put("roomtype", (int) roomtype);
        map.put("anchorUid", anchorUid);
        map.put("isPrivate", (int) isPrivate);
        map.put("cliVer", cliVer);
        map.put("plat", plat);
        map.put("abFlag", (int) abFlag);
        map.put("clientVersion", clientVersion);
        map.put("others", others);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getUid() { return uid; }
    public void setUid(int uid) { this.uid = uid; }
    public byte getRoleType() { return roleType; }
    public void setRoleType(byte roleType) { this.roleType = roleType; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
    public byte getFlag() { return flag; }
    public void setFlag(byte flag) { this.flag = flag; }
    public short getRoomtype() { return roomtype; }
    public void setRoomtype(short roomtype) { this.roomtype = roomtype; }
    public int getAnchorUid() { return anchorUid; }
    public void setAnchorUid(int anchorUid) { this.anchorUid = anchorUid; }
    public byte getIsPrivate() { return isPrivate; }
    public void setIsPrivate(byte isPrivate) { this.isPrivate = isPrivate; }
    public int getCliVer() { return cliVer; }
    public void setCliVer(int cliVer) { this.cliVer = cliVer; }
    public int getPlat() { return plat; }
    public void setPlat(int plat) { this.plat = plat; }
    public byte getAbFlag() { return abFlag; }
    public void setAbFlag(byte abFlag) { this.abFlag = abFlag; }
    public String getClientVersion() { return clientVersion; }
    public void setClientVersion(String clientVersion) { this.clientVersion = clientVersion != null ? clientVersion : ""; }
    public Map<String, String> getOthers() { return others; }
    public void setOthers(Map<String, String> others) { this.others = others != null ? others : new LinkedHashMap<>(); }
}
