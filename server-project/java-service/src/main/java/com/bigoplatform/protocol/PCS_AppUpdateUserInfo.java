package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Aligned with com.yy.sdk.protocol.userinfo.PCS_AppUpdateUserInfo (URI 518173)
 * and PCS_AppUpdateUserInfoRes (URI 518429).
 * Updates mutable BIGO user profile attributes (nick_name, data4 signature, data2 gender/bigUrl, loc, ht_code, data1, data5)
 * over the account's authenticated Linkd session.
 */
public class PCS_AppUpdateUserInfo {
    public static final int REQ_URI = 518173;
    public static final int RES_URI = 518429;

    private final int appId = 60;
    private final int uid;
    private final int seqId;
    private final Map<String, String> uinfos = new LinkedHashMap<>();
    private final Map<String, String> ext = new LinkedHashMap<>();

    public PCS_AppUpdateUserInfo(int seqId, int uid, Map<String, String> uinfos) {
        this.seqId = seqId;
        this.uid = uid;
        if (uinfos != null) {
            this.uinfos.putAll(uinfos);
        }
    }

    public byte[] toFramedPacket() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(appId);
        writer.writeInt(uid);
        writer.writeInt(seqId);
        writer.writeMapStringString(uinfos);
        writer.writeMapStringString(ext);
        return YYBufferWriter.framePacket(REQ_URI, writer.toByteArray());
    }

    public static class UpdateUserInfoRes {
        public int appId;
        public int uid;
        public int seqId;
        public int profileVersion;
        public int resCode = -1;
        public byte statusByte = -1;

        public boolean isSuccess() {
            return statusByte == 0 || resCode == 0 || resCode == 200;
        }
    }

    public static UpdateUserInfoRes unmarshallRes(YYBufferReader reader) {
        UpdateUserInfoRes res = new UpdateUserInfoRes();
        if (reader.remaining() >= 16) {
            res.appId = reader.readInt();
            res.uid = reader.readInt();
            res.seqId = reader.readInt();
            res.profileVersion = reader.readInt();
            if (reader.hasRemaining()) {
                res.statusByte = reader.readByte();
                res.resCode = res.statusByte & 0xFF;
            } else {
                res.resCode = res.profileVersion == 0 ? 0 : -1;
            }
        }
        return res;
    }
}
