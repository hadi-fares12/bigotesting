package com.bigoplatform.protocol;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Aligned with com.yy.sdk.protocol.userinfo.PCS_AppGetUserInfoReq (URI 595485)
 * Dispatched to query comprehensive user details over authenticated Linkd TCP socket.
 */
public class PCS_AppGetUserInfoReq {
    public static final int URI = 595485;

    private int myUid;
    private int appId = 60;
    private int seqId;
    private final List<Integer> uids = new ArrayList<>();
    private final List<String> userInfoColumns = new ArrayList<>();
    private String languageCode = "en";
    private int scene = 0;
    private final Map<String, String> ext = new LinkedHashMap<>();

    public PCS_AppGetUserInfoReq(int seqId, int myUid) {
        this.seqId = seqId;
        this.myUid = myUid;
        this.uids.add(myUid);
        // Official UserInfoStruct.java / dky.y columns
        this.userInfoColumns.add("yyuid");
        this.userInfoColumns.add("user_name");
        this.userInfoColumns.add("pd_bigo_id");
        this.userInfoColumns.add("bind_status");
        this.userInfoColumns.add("nick_name");
        this.userInfoColumns.add("data1");
        this.userInfoColumns.add("data2");
        this.userInfoColumns.add("data3");
        this.userInfoColumns.add("data4");
        this.userInfoColumns.add("data5");
        this.userInfoColumns.add("data6");
        this.userInfoColumns.add("avatar");
        this.userInfoColumns.add("user_cover");
        this.userInfoColumns.add("user_level");
        this.userInfoColumns.add("wealth_level");
        this.userInfoColumns.add("grade");
        this.userInfoColumns.add("gender");
        this.userInfoColumns.add("signature");
        this.userInfoColumns.add("loc");
        this.userInfoColumns.add("ht_code");
        this.userInfoColumns.add("user_country");
        this.userInfoColumns.add("country");
        this.userInfoColumns.add("registertime");
        this.userInfoColumns.add("cert_ok");
        this.userInfoColumns.add("cert_result");
        this.userInfoColumns.add("avatar_deck");
        this.userInfoColumns.add("telphone");
        this.userInfoColumns.add("current_phone");
        this.userInfoColumns.add("email");
        this.userInfoColumns.add("beans");
        this.userInfoColumns.add("diamonds");
    }

    public byte[] toFramedPacket() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(myUid);
        writer.writeInt(appId);
        writer.writeInt(seqId);
        writer.writeList(uids, (w, uid) -> w.writeInt(uid));
        writer.writeList(userInfoColumns, (w, col) -> w.writeString(col));
        writer.writeString(languageCode != null ? languageCode : "en");
        writer.writeInt(scene);
        writer.writeMapStringString(ext);
        return YYBufferWriter.framePacket(URI, writer.toByteArray());
    }

    public int getMyUid() { return myUid; }
    public int getSeqId() { return seqId; }
}
