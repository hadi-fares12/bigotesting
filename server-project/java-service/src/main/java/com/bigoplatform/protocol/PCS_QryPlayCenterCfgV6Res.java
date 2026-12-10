package com.bigoplatform.protocol;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.protocol.room.playcenter.PCS_QryPlayCenterCfgV6Res
 * URI: 481263
 * Binary layout:
 * z(seqId: int), y(resCode: int), x(List<EntranceInfoV6>), w(List<EntranceInfoV6>), v(Map<String, String>)
 */
public class PCS_QryPlayCenterCfgV6Res {
    public static final int URI = 481263;

    private int seqId = 0;                                         // z
    private int resCode = 0;                                       // y
    private List<EntranceInfoV6> entrances = new ArrayList<>();    // x
    private List<EntranceInfoV6> subEntrances = new ArrayList<>(); // w (legacy)
    private String roomShowUrl = "";                               // w (authentic APK)
    private String roomLinkUrl = "";                               // v (authentic APK)
    private List<String> playCenterIcons = new ArrayList<>();      // u (authentic APK)
    private Map<String, String> ext = new LinkedHashMap<>();       // v (legacy)

    public PCS_QryPlayCenterCfgV6Res() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        writer.writeList(this.entrances, (w, item) -> item.marshall(w));
        writer.writeList(this.subEntrances, (w, item) -> item.marshall(w));
        writer.writeMapStringString(this.ext);
        return writer.toByteArray();
    }

    public static PCS_QryPlayCenterCfgV6Res unmarshall(YYBufferReader reader) {
        PCS_QryPlayCenterCfgV6Res res = new PCS_QryPlayCenterCfgV6Res();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.entrances = reader.readList(EntranceInfoV6::unmarshall);
        if (reader.hasRemaining()) {
            res.subEntrances = reader.readList(EntranceInfoV6::unmarshall);
        }
        if (reader.hasRemaining()) {
            res.ext = reader.readMapStringString();
        }
        return res;
    }

    /**
     * Exact binary unmarshaller matching decompiled sg.bigo.live.protocol.room.playcenter.PCS_QryPlayCenterCfgV6Res:
     * z(seqId:int), y(resCode:int), x(List<EntranceInfoV6>), w(roomShowUrl:String), v(roomLinkUrl:String), u(playCenterIcons:List<String>)
     */
    public static PCS_QryPlayCenterCfgV6Res unmarshallAuthentic(YYBufferReader reader) {
        PCS_QryPlayCenterCfgV6Res res = new PCS_QryPlayCenterCfgV6Res();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.entrances = reader.readList(EntranceInfoV6::unmarshall);
        if (reader.hasRemaining()) {
            try {
                res.roomShowUrl = reader.readString();
                if (reader.hasRemaining()) {
                    res.roomLinkUrl = reader.readString();
                }
                if (reader.hasRemaining()) {
                    res.playCenterIcons = reader.readList(YYBufferReader::readString);
                }
            } catch (Exception ignored) {}
        }
        return res;
    }

    public String getRoomShowUrl() { return roomShowUrl; }
    public void setRoomShowUrl(String roomShowUrl) { this.roomShowUrl = roomShowUrl != null ? roomShowUrl : ""; }
    public String getRoomLinkUrl() { return roomLinkUrl; }
    public void setRoomLinkUrl(String roomLinkUrl) { this.roomLinkUrl = roomLinkUrl != null ? roomLinkUrl : ""; }
    public List<String> getPlayCenterIcons() { return playCenterIcons; }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        List<Map<String, Object>> entList = new ArrayList<>();
        for (EntranceInfoV6 e : entrances) entList.add(e.toMap());
        List<Map<String, Object>> subList = new ArrayList<>();
        for (EntranceInfoV6 e : subEntrances) subList.add(e.toMap());
        map.put("entrances", entList);
        map.put("subEntrances", subList);
        map.put("ext", ext);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public List<EntranceInfoV6> getEntrances() { return entrances; }
    public void setEntrances(List<EntranceInfoV6> entrances) { this.entrances = entrances != null ? entrances : new ArrayList<>(); }
    public List<EntranceInfoV6> getSubEntrances() { return subEntrances; }
    public void setSubEntrances(List<EntranceInfoV6> subEntrances) { this.subEntrances = subEntrances != null ? subEntrances : new ArrayList<>(); }
    public Map<String, String> getExt() { return ext; }
    public void setExt(Map<String, String> ext) { this.ext = ext != null ? ext : new LinkedHashMap<>(); }
}
