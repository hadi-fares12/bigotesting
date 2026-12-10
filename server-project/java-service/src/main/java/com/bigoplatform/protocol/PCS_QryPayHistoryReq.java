package com.bigoplatform.protocol;

/**
 * Aligned with sg.bigo.live.protocol.payment.PCS_QryPayHistoryReq (URI 181231)
 * and PCS_QryPayHistoryRes (URI 181487).
 * Queries BIGO payment/recharge diamond history over authenticated Linkd TCP socket.
 */
public class PCS_QryPayHistoryReq {
    public static final int REQ_URI = 181231;
    public static final int RES_URI = 181487;

    private final int seqId;
    private final int appId = 60;
    private final String token;
    private final int qryType; // 1 = Google Play, 2 = Other channels
    private final int page;

    public PCS_QryPayHistoryReq(int seqId, String token, int qryType, int page) {
        this.seqId = seqId;
        this.token = token != null ? token : "";
        this.qryType = qryType;
        this.page = page;
    }

    public byte[] toFramedPacket() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(seqId);
        writer.writeInt(appId);
        writer.writeString(token);
        writer.writeInt(qryType);
        writer.writeInt(page);
        return YYBufferWriter.framePacket(REQ_URI, writer.toByteArray());
    }

    public static class QryPayHistoryRes {
        public int seqId;
        public int resCode = -1;
        public String resBody = "";

        public boolean isSuccess() {
            return resCode == 0 || resCode == 200;
        }
    }

    public static QryPayHistoryRes unmarshallRes(YYBufferReader reader) {
        QryPayHistoryRes res = new QryPayHistoryRes();
        if (reader.remaining() >= 8) {
            res.seqId = reader.readInt();
            res.resCode = reader.readInt();
            if (reader.hasRemaining()) {
                res.resBody = reader.readString();
            }
        }
        return res;
    }
}
