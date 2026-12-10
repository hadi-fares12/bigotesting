package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors sg.bigo.live.protocol.payment.PCS_GetUserMoneyV2Ack
 * URI: 268780
 *
 * Official BIGO LIVE Native Wallet & Balance Response.
 * Contains user virtual money balances (Diamonds, Beans, VIP Diamonds).
 *
 * Wire fields:
 * 1. z (int32): seqId
 * 2. y (int32): resCode (0 or 200 = success)
 * 3. x (Map<Short, Long>): vmType2Count mapping:
 *    (short) 2  -> Diamonds
 *    (short) 1  -> Beans
 *    (short) 10 -> VIP Diamonds
 */
public class PCS_GetUserMoneyV2Ack {
    public static final int URI = 268780;

    private int seqId;
    private int resCode;
    private final Map<Short, Long> vmType2Count = new LinkedHashMap<>();
    private boolean parsedComplete = false;
    private int rawCount = -1;

    public static PCS_GetUserMoneyV2Ack unmarshall(YYBufferReader reader) {
        PCS_GetUserMoneyV2Ack ack = new PCS_GetUserMoneyV2Ack();
        if (reader.remaining() < 8) return ack;
        ack.seqId = reader.readInt();
        ack.resCode = reader.readInt();

        if (reader.hasRemaining() && reader.remaining() >= 4) {
            int count = reader.readInt();
            ack.rawCount = count;
            if (count == 0) {
                ack.parsedComplete = true;
            } else if (count > 0 && count < 1000) {
                int read = 0;
                for (int i = 0; i < count; i++) {
                    if (reader.remaining() < 10) break;
                    short type = (short) (reader.readShort() & 0xFFFF);
                    long amount = reader.readLong();
                    ack.vmType2Count.put(type, amount);
                    read++;
                }
                ack.parsedComplete = (read == count);
            }
        }
        return ack;
    }

    public boolean isSuccess() {
        return parsedComplete && (resCode == 0 || resCode == 200);
    }

    public boolean isParsedComplete() { return parsedComplete; }
    public int getRawCount() { return rawCount; }

    public long getDiamondAmount() {
        return vmType2Count.getOrDefault((short) 2, 0L);
    }

    public long getBeanAmount() {
        return vmType2Count.getOrDefault((short) 1, 0L);
    }

    public long getVipDiamondAmount() {
        return vmType2Count.getOrDefault((short) 10, 0L);
    }

    // Getters
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public int getResCode() { return resCode; }
    public void setResCode(int resCode) { this.resCode = resCode; }
    public Map<Short, Long> getVmType2Count() { return vmType2Count; }

    @Override
    public String toString() {
        return "PCS_GetUserMoneyV2Ack{" +
                "seqId=" + seqId +
                ", resCode=" + resCode +
                ", diamonds=" + getDiamondAmount() +
                ", beans=" + getBeanAmount() +
                ", vipDiamonds=" + getVipDiamondAmount() +
                '}';
    }
}
