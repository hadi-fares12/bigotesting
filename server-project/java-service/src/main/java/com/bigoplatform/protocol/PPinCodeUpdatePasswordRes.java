package com.bigoplatform.protocol;

/**
 * Faithfully mirrors sg.bigo.sdk.network.yymeet.proto.lbs.PPinCodeUpdatePasswordRes
 * URI: 512001 (0x7D001), Transport: LBS
 *
 * Wire layout (Little-Endian, fixed 20 bytes):
 * 1. z (resCode): int32 (200 = success)
 * 2. reserved1: int32
 * 3. y (seqId): int32
 * 4. reserved2: int64
 */
public class PPinCodeUpdatePasswordRes {
    public static final int URI = 512001;

    private int resCode = -1;
    private int seqId;
    private boolean parsedComplete;

    public static PPinCodeUpdatePasswordRes unmarshall(YYBufferReader reader) {
        PPinCodeUpdatePasswordRes res = new PPinCodeUpdatePasswordRes();
        if (reader == null || reader.remaining() < 20) {
            return res;
        }
        res.resCode = reader.readInt();
        reader.readInt(); // reserved
        res.seqId = reader.readInt();
        reader.readLong(); // reserved
        res.parsedComplete = true;
        return res;
    }

    public boolean isSuccess() {
        return parsedComplete && resCode == 200;
    }

    public int getResCode() { return resCode; }
    public int getSeqId() { return seqId; }
    public boolean isParsedComplete() { return parsedComplete; }
}
