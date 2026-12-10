package com.bigoplatform.protocol;

/**
 * Faithfully mirrors com.yy.sdk.protocol.userinfo.PUpdatePasswordRes
 * URI: 52253 (0xCC1D), Transport: Linkd
 *
 * Wire layout (Little-Endian, fixed 12 bytes):
 * 1. z (resCode): int32 (200 = success)
 * 2. y (reserved): int32
 * 3. x (seqId): int32
 */
public class PUpdatePasswordRes {
    public static final int URI = 52253;

    private int resCode = -1;
    private int reserved;
    private int seqId;
    private boolean parsedComplete;

    public static PUpdatePasswordRes unmarshall(YYBufferReader reader) {
        PUpdatePasswordRes res = new PUpdatePasswordRes();
        if (reader == null || reader.remaining() < 12) {
            return res;
        }
        res.resCode = reader.readInt();
        res.reserved = reader.readInt();
        res.seqId = reader.readInt();
        res.parsedComplete = true;
        return res;
    }

    public boolean isSuccess() {
        return parsedComplete && resCode == 200;
    }

    public int getResCode() { return resCode; }
    public int getReserved() { return reserved; }
    public int getSeqId() { return seqId; }
    public boolean isParsedComplete() { return parsedComplete; }
}
