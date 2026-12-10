package com.bigoplatform.protocol;

/**
 * Faithfully mirrors sg.bigo.live.lotterytools.protocol.PCS_RoomLotteryGetActListReq
 * URI: 479727
 */
public class PCS_RoomLotteryGetActListReq {
    public static final int URI = 479727;

    private int seqId = 0;
    private int anchorUid = 0;
    private int version = 2; // Default is 2 in Android source

    public PCS_RoomLotteryGetActListReq() {}

    public PCS_RoomLotteryGetActListReq(int seqId, int anchorUid) {
        this.seqId = seqId;
        this.anchorUid = anchorUid;
        this.version = 2;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.seqId);
        writer.writeInt(this.anchorUid);
        writer.writeInt(this.version);
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public static PCS_RoomLotteryGetActListReq unmarshall(YYBufferReader reader) {
        PCS_RoomLotteryGetActListReq req = new PCS_RoomLotteryGetActListReq();
        req.seqId = reader.readInt();
        req.anchorUid = reader.readInt();
        req.version = reader.readInt();
        return req;
    }

    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getAnchorUid() { return anchorUid; }
    public void setAnchorUid(int anchorUid) { this.anchorUid = anchorUid; }
    public int getVersion() { return version; }
    public void setVersion(int version) { this.version = version; }
}
