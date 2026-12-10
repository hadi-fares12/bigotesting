package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.protocol.live.PCS_UserSendDanmuRes
 * URI: 750473
 *
 * Wire fields:
 * 1. z (int32): seqId
 * 2. y (int32): resCode (0 = success / delivered, non-zero = server error code)
 * 3. x (String): server status string / error message
 * 4. w (String): extra response string
 * 5. v (Map<String, String>): optional response map
 */
public class PCS_UserSendDanmuRes {
    public static final int URI = 750473;

    private int seqId = 0;
    private int resCode = -1;
    private String errorMsg = "";
    private String extraStr = "";
    private final Map<String, String> extraMap = new LinkedHashMap<>();

    public PCS_UserSendDanmuRes() {}

    public PCS_UserSendDanmuRes(int seqId, int resCode, String errorMsg) {
        this.seqId = seqId;
        this.resCode = resCode;
        this.errorMsg = errorMsg != null ? errorMsg : "";
    }

    public static PCS_UserSendDanmuRes unmarshall(YYBufferReader reader) {
        PCS_UserSendDanmuRes res = new PCS_UserSendDanmuRes();
        res.seqId = reader.readInt();
        res.resCode = reader.readInt();
        res.errorMsg = reader.readString();
        res.extraStr = reader.readString();
        return res;
    }

    public Map<String, Object> toMap() {
        Map<String, Object> map = new LinkedHashMap<>();
        map.put("seqId", seqId);
        map.put("resCode", resCode);
        map.put("errorMsg", errorMsg);
        map.put("extraStr", extraStr);
        map.put("extraMap", extraMap);
        return map;
    }

    // Getters and Setters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public String getErrorMsg() { return errorMsg; }
    public void setErrorMsg(String errorMsg) { this.errorMsg = errorMsg; }
    public String getExtraStr() { return extraStr; }
    public void setExtraStr(String extraStr) { this.extraStr = extraStr; }
    public Map<String, String> getExtraMap() { return extraMap; }
}
