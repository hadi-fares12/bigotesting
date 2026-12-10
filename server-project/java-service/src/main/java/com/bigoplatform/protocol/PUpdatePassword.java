package com.bigoplatform.protocol;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Faithfully mirrors com.yy.sdk.protocol.userinfo.PUpdatePassword
 * URI: 51997 (0xCB1D), Transport: Authenticated Linkd
 *
 * Wire layout (Little-Endian):
 * 1. z (appId): int32 (60)
 * 2. y (seqId): int32
 * 3. x (oldPasswdMd5): byte[] (lowercase hex ASCII of PwEncryptUtil.encrypt(oldMd5, salt))
 * 4. w (passwdMd5): byte[] (lowercase hex ASCII of PwEncryptUtil.encrypt(newMd5, newSalt))
 * 5. v (newSalt): byte[] (raw new_salt from PCS_GetSaltRes)
 * 6. u (reserved): int64 (0L)
 * 7. a (clientInfo): Map<String, String>
 */
public class PUpdatePassword {
    public static final int URI = 51997;
    public static final int BIGO_APP_ID = 60;

    public final int appId;
    public final int seqId;
    public final byte[] oldPasswdMd5;
    public final byte[] passwdMd5;
    public final byte[] newSalt;
    public final long reserved;
    public final Map<String, String> clientInfo;

    public PUpdatePassword(
            int seqId,
            byte[] oldPasswdMd5,
            byte[] passwdMd5,
            byte[] newSalt,
            Map<String, String> clientInfo) {
        this.appId = BIGO_APP_ID;
        this.seqId = seqId;
        this.oldPasswdMd5 = oldPasswdMd5 != null ? oldPasswdMd5 : new byte[0];
        this.passwdMd5 = passwdMd5 != null ? passwdMd5 : new byte[0];
        this.newSalt = newSalt != null ? newSalt : new byte[0];
        this.reserved = 0L;
        this.clientInfo = clientInfo != null ? new LinkedHashMap<>(clientInfo) : new LinkedHashMap<>();
    }

    public byte[] marshall() {
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(appId);
        w.writeInt(seqId);
        w.writeByteArray(oldPasswdMd5);
        w.writeByteArray(passwdMd5);
        w.writeByteArray(newSalt);
        w.writeLong(reserved);
        w.writeMapStringString(clientInfo);
        return w.toByteArray();
    }

    public byte[] toFramedPacket() {
        return YYBufferWriter.framePacket(URI, marshall());
    }
}
