package com.bigoplatform.protocol;

import java.util.HashSet;
import java.util.Set;

/**
 * Faithfully mirrors sg.bigo.live.protocol.payment.PCS_GetUserMoneyV2Req
 * URI: 268524
 *
 * Official BIGO LIVE Native Wallet & Balance Protocol.
 * Requests virtual money balances (Diamonds, Beans, VIP Diamonds) over Linkd TCP socket.
 *
 * Wire fields:
 * 1. z (int32): appId (60)
 * 2. y (int32): seqId
 * 3. x (Set<Short>): vmTypes (1=Beans, 2=Diamonds, 10=VIP Diamonds)
 */
public class PCS_GetUserMoneyV2Req {
    public static final int URI = 268524;

    private int appId = 60;
    private int seqId = 0;
    private final Set<Short> vmTypes = new HashSet<>();

    public PCS_GetUserMoneyV2Req() {
        this.vmTypes.add((short) 1);  // Beans
        this.vmTypes.add((short) 2);  // Diamonds
        this.vmTypes.add((short) 10); // VIP Diamonds
    }

    public PCS_GetUserMoneyV2Req(int seqId) {
        this();
        this.seqId = seqId;
    }

    public byte[] marshall() {
        YYBufferWriter writer = new YYBufferWriter();
        writer.writeInt(this.appId);
        writer.writeInt(this.seqId);
        // Marshall Set<Short>: size followed by each short
        writer.writeInt(this.vmTypes.size());
        for (Short type : this.vmTypes) {
            writer.writeShort(type);
        }
        return writer.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }

    public int getAppId() { return appId; }
    public void setAppId(int appId) { this.appId = appId; }
    public int getSeqId() { return seqId; }
    public void setSeqId(int seqId) { this.seqId = seqId; }
    public Set<Short> getVmTypes() { return vmTypes; }
}
