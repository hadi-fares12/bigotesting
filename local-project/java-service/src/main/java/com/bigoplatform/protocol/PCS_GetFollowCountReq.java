package com.bigoplatform.protocol;

/**
 * Aligned with sg.bigo.live.protocol.UserAndRoomInfo.PCS_GetFollowCountReq (URI 847901)
 * and PCS_GetFollowCountRes (URI 848157).
 * Retrieves authentic Fans (follower) and Following counts for a BIGO UID over Linkd.
 */
public class PCS_GetFollowCountReq {
    public static final int REQ_URI = 847901;
    public static final int RES_URI = 848157;

    private final int appId = 60;
    private final int seqId;
    private final int uid;
    private final byte option = 0;
    private final long reserve = 0L;

    public PCS_GetFollowCountReq(int seqId, int uid) {
        this.seqId = seqId;
        this.uid = uid;
    }

    public byte[] toFramedPacket() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(appId);
        writer.writeInt(seqId);
        writer.writeInt(uid);
        writer.writeByte(option);
        writer.writeLong(reserve);
        return YYBufferWriter.framePacket(REQ_URI, writer.toByteArray());
    }

    public static class FollowCountRes {
        public int appId;
        public int seqId;
        public int uid;
        public int fansCount;
        public int followCount;
        public byte option;
        public int resCode;

        public boolean isSuccess() {
            return resCode == 0 || resCode == 200;
        }
    }

    public static FollowCountRes unmarshallRes(YYBufferReader reader) {
        FollowCountRes res = new FollowCountRes();
        if (reader.remaining() >= 25) {
            res.appId = reader.readInt();
            res.seqId = reader.readInt();
            res.uid = reader.readInt();
            res.fansCount = reader.readInt();
            res.followCount = reader.readInt();
            res.option = reader.readByte();
            res.resCode = reader.readInt();
        }
        return res;
    }
}
