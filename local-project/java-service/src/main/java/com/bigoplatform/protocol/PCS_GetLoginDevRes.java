package com.bigoplatform.protocol;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Direct Java 21 port of sg.bigo.live.login.devicemgr.proto.PCS_GetLoginDevRes & DeviceInfo
 * URI: 26089
 */
public class PCS_GetLoginDevRes {
    public static final int URI = 26089;

    public static class DeviceInfo {
        private String devId = "";     // z
        private int devType = 0;       // y
        private int cliType = 0;       // x
        private String devName = "";   // w
        private int linkStatus = 0;    // v
        private long loginTime = 0L;   // u
        private String extra = "";     // a

        public DeviceInfo() {}

        public DeviceInfo(String devId, int devType, int cliType, String devName, int linkStatus, long loginTime, String extra) {
            this.devId = devId != null ? devId : "";
            this.devType = devType;
            this.cliType = cliType;
            this.devName = devName != null ? devName : "";
            this.linkStatus = linkStatus;
            this.loginTime = loginTime;
            this.extra = extra != null ? extra : "";
        }

        public void marshall(YYBufferWriter writer) {
            writer.writeString(this.devId);
            writer.writeInt(this.devType);
            writer.writeInt(this.cliType);
            writer.writeString(this.devName);
            writer.writeInt(this.linkStatus);
            writer.writeLong(this.loginTime);
            writer.writeString(this.extra);
        }

        public static DeviceInfo unmarshall(YYBufferReader reader) {
            DeviceInfo info = new DeviceInfo();
            info.devId = reader.readString();
            info.devType = reader.readInt();
            info.cliType = reader.readInt();
            info.devName = reader.readString();
            info.linkStatus = reader.readInt();
            info.loginTime = reader.readLong();
            info.extra = reader.readString();
            return info;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("devId", devId);
            map.put("devType", devType);
            map.put("cliType", cliType);
            map.put("devName", devName);
            map.put("linkStatus", linkStatus);
            map.put("loginTime", loginTime);
            map.put("extra", extra);
            return map;
        }

        public String getDevId() { return devId; }
        public int getDevType() { return devType; }
        public int getCliType() { return cliType; }
        public String getDevName() { return devName; }
        public int getLinkStatus() { return linkStatus; }
        public long getLoginTime() { return loginTime; }
        public String getExtra() { return extra; }
    }

    private int seqId = 0;                              // z
    private int resCode = 0;                            // y
    private List<DeviceInfo> devList = new ArrayList<>(); // x

    public PCS_GetLoginDevRes() {}

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.resCode);
        writer.writeList(this.devList, (w, dev) -> dev.marshall(w));
        return writer.toByteArray();
    }

    public static PCS_GetLoginDevRes unmarshall(YYBufferReader reader) {
        PCS_GetLoginDevRes res = new PCS_GetLoginDevRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.devList = reader.readList(DeviceInfo::unmarshall);
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("uri", URI);
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        List<Map<String, Object>> list = new ArrayList<>();
        for (DeviceInfo d : devList) list.add(d.toMap());
        map.put("devList", list);
        return map;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public List<DeviceInfo> getDevList() { return devList; }
    public void setDevList(List<DeviceInfo> devList) { this.devList = devList != null ? devList : new ArrayList<>(); }
}
