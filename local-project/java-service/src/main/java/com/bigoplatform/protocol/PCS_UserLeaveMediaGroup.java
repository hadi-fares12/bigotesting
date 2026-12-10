package com.bigoplatform.protocol;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * Faithfully mirrors sg.bigo.live.room.proto.PCS_UserLeaveMediaGroup
 * URI: 16003
 *
 * Official BIGO LIVE Audience Live Room Departure Protocol.
 * Explicitly deregisters the user UID from the room's media group seat on the Linkd gateway,
 * preventing server-side resCode=436 (Already in room media group) and subsequent
 * resCode=408 (Not in room media group) when joining subsequent rooms or lotteries.
 *
 * Wire fields (Little Endian):
 * 1. z (int32): seqId
 * 2. y (int64): gid (room ID to leave)
 * 3. x (int16): flag (0)
 * 4. w (int64): jumpRoomId (next room ID, or 0)
 * Total body size: 22 bytes.
 */
public class PCS_UserLeaveMediaGroup {
    public static final int URI = 16003;

    private int seqId;
    private long gid;
    private short flag;
    private long jumpRoomId;

    public PCS_UserLeaveMediaGroup() {
        this.flag = 0;
        this.jumpRoomId = 0L;
    }

    public PCS_UserLeaveMediaGroup(int seqId, long gid, long jumpRoomId) {
        this.seqId = seqId;
        this.gid = gid;
        this.flag = 0;
        this.jumpRoomId = jumpRoomId;
    }

    public int getSeqId() {
        return seqId;
    }

    public void setSeqId(int seqId) {
        this.seqId = seqId;
    }

    public long getGid() {
        return gid;
    }

    public void setGid(long gid) {
        this.gid = gid;
    }

    public short getFlag() {
        return flag;
    }

    public void setFlag(short flag) {
        this.flag = flag;
    }

    public long getJumpRoomId() {
        return jumpRoomId;
    }

    public void setJumpRoomId(long jumpRoomId) {
        this.jumpRoomId = jumpRoomId;
    }

    public byte[] marshall() {
        ByteBuffer buf = ByteBuffer.allocate(22).order(ByteOrder.LITTLE_ENDIAN);
        buf.putInt(seqId);
        buf.putLong(gid);
        buf.putShort(flag);
        buf.putLong(jumpRoomId);
        return buf.array();
    }

    public byte[] toFramedPacket() {
        byte[] body = marshall();
        ByteBuffer buf = ByteBuffer.allocate(10 + body.length).order(ByteOrder.LITTLE_ENDIAN);
        buf.putInt(10 + body.length);
        buf.putInt(URI);
        buf.putShort((short) 0);
        buf.put(body);
        return buf.array();
    }
}
