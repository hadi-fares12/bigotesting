package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Byte-accurate implementation of sg.bigo.live.protocol.payment.PCS_GiveGiftReqV2 (URI 743049)
 * and PCS_GiveGiftAckV2 (URI 743305), including SendGiftRiskControlInfo.
 */
public class PCS_GiveGiftReqV2 {
    public static final int REQ_URI = 743049;
    public static final int RES_URI = 743305;

    private final int appId = 60;
    private final int seqId;
    private final int fromUid;
    private final int toUid;
    private final int roomType;
    private final int vGiftTypeId;
    private final int vGiftCount;
    private final long roomId;
    private final String nickName;
    private final String headIconUrl;
    private final int continueCount;
    private final String toHeadIcon;
    private final Map<String, String> others = new LinkedHashMap<>();
    private final int version = 8;
    private final int platform = 1;
    private final byte vmType; // 0 = Diamond (PaymentVMType.DEFAULT), 1 = Bean (PaymentVMType.BEAN)
    private final String clientIpStr;
    private final int clientVersion = 6616;
    private final String deviceId;
    private final String securityPacketHex;

    public PCS_GiveGiftReqV2(
            int seqId,
            int fromUid,
            int toUid,
            long roomId,
            int vGiftTypeId,
            int vGiftCount,
            byte vmType,
            String nickName,
            String headIconUrl,
            String clientIpStr,
            String deviceId,
            String securityPacketHex
    ) {
        this.seqId = seqId;
        this.fromUid = fromUid;
        this.toUid = toUid;
        this.roomType = 0;
        this.vGiftTypeId = vGiftTypeId;
        this.vGiftCount = Math.max(1, vGiftCount);
        this.roomId = roomId;
        this.nickName = nickName != null ? nickName : "";
        this.headIconUrl = headIconUrl != null ? headIconUrl : "";
        this.continueCount = 1;
        this.toHeadIcon = "";
        this.vmType = vmType;
        this.clientIpStr = clientIpStr != null ? clientIpStr : "";
        this.deviceId = deviceId != null ? deviceId : "";
        this.securityPacketHex = securityPacketHex != null ? securityPacketHex : "";
        this.others.put("tid", fromUid + "_" + toUid + "_" + System.currentTimeMillis());
        this.others.put("client_version", "6616");
        this.others.put("room_type", "0");
        this.others.put("gtype", "0");
        this.others.put("room_uid", String.valueOf(toUid));
        this.others.put("combo_flag", String.valueOf(System.currentTimeMillis()));
    }

    public byte[] toFramedPacket() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(appId);           // z: appId (60)
        writer.writeInt(seqId);           // y: seqId
        writer.writeInt(fromUid);         // x: fromUid
        writer.writeInt(toUid);           // w: toUid
        writer.writeInt(roomType);        // v: type
        writer.writeInt(vGiftTypeId);     // u: vGiftTypeId
        writer.writeInt(vGiftCount);      // a: vGiftCount
        writer.writeLong(roomId);         // b: roomId
        writer.writeString(nickName);     // c: nickName
        writer.writeString(headIconUrl);  // d: headIconUrl
        writer.writeInt(continueCount);   // e: continueCount
        writer.writeString(toHeadIcon);   // f: to_head_icon
        writer.writeMapStringString(others); // g: others
        writer.writeInt(version);         // h: version (8)
        writer.writeByteArray(new byte[0]); // i: drawPoints (empty)
        writer.writeInt(0);               // j: CustomizeGiftAttrSelected list count = 0
        writer.writeInt(0);               // k: map count = 0
        writer.writeInt(0);               // l: followGiftInfo map count = 0
        writer.writeInt(platform);        // m: platform (1)
        writer.writeByte(vmType);         // n: vmType
        writer.writeByte(0);              // o
        writer.writeByte(0);              // p
        writer.writeByte(0);              // q

        // r: SendGiftRiskControlInfo
        writer.writeString(clientIpStr);       // z: clientIp
        writer.writeInt(clientVersion);        // y: clientVersion
        writer.writeString(deviceId);          // x: deviceid
        writer.writeString(securityPacketHex); // w: securityPacket
        writer.writeInt(1);                    // v: osType = 1 (Android)
        writer.writeInt(0);                    // u: others map count = 0

        // s: giftIds list count = 0
        writer.writeInt(0);

        return YYBufferWriter.framePacket(REQ_URI, writer.toByteArray());
    }

    public static class GiveGiftAckV2 {
        public int seqId;
        public int resCode = -1;
        public String information = "";
        public final Map<String, String> others = new LinkedHashMap<>();

        public boolean isSuccess() {
            return resCode == 0 || resCode == 200;
        }
    }

    public static GiveGiftAckV2 unmarshallAck(YYBufferReader reader) {
        GiveGiftAckV2 ack = new GiveGiftAckV2();
        if (reader.remaining() >= 8) {
            ack.seqId = reader.readInt();
            ack.resCode = reader.readInt();
            if (reader.hasRemaining()) {
                ack.information = reader.readString();
            }
            if (reader.hasRemaining()) {
                try {
                    Map<String, String> m = reader.readMapStringString();
                    if (m != null) ack.others.putAll(m);
                } catch (Exception ignored) {}
            }
        }
        return ack;
    }
}
