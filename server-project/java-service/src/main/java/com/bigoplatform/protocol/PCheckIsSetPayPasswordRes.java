package com.bigoplatform.protocol;

/**
 * Faithfully mirrors sg.bigo.sdk.network.yymeet.proto.lbs.PCheckIsSetPayPasswordRes
 * URI: 261377 (0x3FD01), Transport: LBS
 *
 * Wire layout (Little-Endian, fixed 13 bytes):
 * 1. z (resCode): int32 (200 = success)
 * 2. y (seqId): int32
 * 3. x (uid): int32
 * 4. w (isSet): byte (!= 0 -> true)
 */
public class PCheckIsSetPayPasswordRes {
    public static final int URI = 261377;

    private int resCode = -1;
    private int seqId;
    private int uid;
    private boolean payPwdSet;
    private boolean parsedComplete;

    public static PCheckIsSetPayPasswordRes unmarshall(YYBufferReader reader) {
        PCheckIsSetPayPasswordRes res = new PCheckIsSetPayPasswordRes();
        if (reader == null || reader.remaining() < 13) {
            return res;
        }
        res.resCode = reader.readInt();
        res.seqId = reader.readInt();
        res.uid = reader.readInt();
        res.payPwdSet = (reader.readByte() != 0);
        res.parsedComplete = true;
        return res;
    }

    public boolean isSuccess() {
        return parsedComplete && resCode == 200;
    }

    public int getResCode() { return resCode; }
    public int getSeqId() { return seqId; }
    public int getUid() { return uid; }
    public boolean isPayPwdSet() { return payPwdSet; }
    public boolean isParsedComplete() { return parsedComplete; }
}
