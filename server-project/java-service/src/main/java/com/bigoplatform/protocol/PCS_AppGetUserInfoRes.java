package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Aligned with com.yy.sdk.protocol.userinfo.PCS_AppGetUserInfoRes (URI 595741)
 * Decodes authentic user information returned by upstream Linkd gateway.
 */
public class PCS_AppGetUserInfoRes {
    public static final int URI = 595741;

    private int myUid;
    private int appId;
    private int seqId;
    private final Map<Integer, Map<String, String>> userInfos = new LinkedHashMap<>();
    private int resCode = 0;

    public static PCS_AppGetUserInfoRes unmarshall(YYBufferReader reader) {
        PCS_AppGetUserInfoRes res = new PCS_AppGetUserInfoRes();
        if (!reader.hasRemaining()) return res;

        res.myUid = reader.readInt();
        res.appId = reader.readInt();
        res.seqId = reader.readInt();

        // Map<Integer, AppUserInfoMap>
        if (reader.hasRemaining()) {
            int mapCount = reader.readInt();
            if (mapCount >= 0 && mapCount <= 1000) {
                for (int i = 0; i < mapCount && reader.hasRemaining(); i++) {
                    int uid = reader.readInt();
                    // AppUserInfoMap
                    int version = reader.readInt();
                    Map<String, String> data = reader.readMapStringString();
                    res.userInfos.put(uid, data);
                }
            }
        }

        if (reader.remaining() >= 4) {
            res.resCode = reader.readInt();
        }

        return res;
    }

    public int getMyUid() { return myUid; }
    public int getAppId() { return appId; }
    public int getSeqId() { return seqId; }
    public int getResCode() { return resCode; }
    public Map<Integer, Map<String, String>> getUserInfos() { return userInfos; }

    public Map<String, String> getUserInfo(int uid) {
        return userInfos.get(uid);
    }
}
