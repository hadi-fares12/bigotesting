package com.bigoplatform.protocol;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Byte-for-byte mirror of sg.bigo.sdk.network.yymeet.proto.lbs.PGetPINCodeRes (URI 256257 / 0x3E901).
 * Transport: LBS. Progressive unmarshalling matches APK lines 48-99.
 */
public class PGetPINCodeRes {
    public static final int URI = 256257;

    private int resCode = -1;
    private String smsTemplate;
    private Short channelCode;
    private Integer seqId;
    private Long reqId;
    private String gateway;
    private Integer pincodeType;
    private String flashcallPrefix;
    private Integer requiredPincodeType;
    private String redirectUrl;
    private final Map<String, String> extInfo = new LinkedHashMap<>();
    private boolean headerParsed;

    public static PGetPINCodeRes unmarshall(YYBufferReader r) {
        PGetPINCodeRes res = new PGetPINCodeRes();
        if (r == null || r.remaining() < 4) return res;
        try {
            res.resCode = r.readInt();
            res.headerParsed = true;
            if (r.remaining() < 12) return res;
            r.readLong(); // skipped
            r.readInt();  // skipped

            if (r.remaining() > 0) {
                r.readShort();
                r.readString();
                r.readShort();
            }
            if (r.remaining() > 0) {
                res.smsTemplate = r.readString();
            }
            if (r.remaining() >= 2) {
                res.channelCode = r.readShort();
            }
            if (r.remaining() >= 4) {
                res.seqId = r.readInt();
            }
            if (r.remaining() > 0) {
                r.readString();
            }
            if (r.remaining() >= 4) {
                r.readInt();
            }
            if (r.remaining() >= 8) {
                res.reqId = r.readLong();
            }
            if (r.remaining() > 0) {
                res.gateway = r.readString();
            }
            if (r.remaining() >= 1) {
                r.readByte();
            }
            if (r.remaining() >= 4) {
                r.readInt();
            }
            if (r.remaining() >= 10) {
                res.pincodeType = r.readInt();
                res.flashcallPrefix = r.readString();
                if (r.remaining() >= 4) {
                    res.requiredPincodeType = r.readInt();
                }
            }
            if (r.remaining() >= 8) {
                r.readLong();
            }
            if (r.remaining() > 0) {
                r.readString();
            }
            if (r.remaining() > 0) {
                res.redirectUrl = r.readString();
            }
            if (r.remaining() >= 4) {
                Map<String, String> m = r.readMapStringString();
                if (m != null) res.extInfo.putAll(m);
            }
        } catch (Exception ignored) {
            // Progressive APK unmarshall catches BufferUnderflowException cleanly
        }
        return res;
    }

    /** True ONLY when BIGO LBS confirmed this request initiated a new SMS (resCode 200 or 0). Never true on 522. */
    public boolean isNewSmsInitiated() {
        return headerParsed && (resCode == 200 || resCode == 0);
    }

    /** Code 522 = cooldown active; this request did NOT initiate a new SMS (an earlier SMS may have been sent). */
    public boolean isCooldown522() {
        return headerParsed && resCode == 522;
    }

    public int getResCode() { return resCode; }
    public String getSmsTemplate() { return smsTemplate; }
    public Short getChannelCode() { return channelCode; }
    public Integer getSeqId() { return seqId; }
    public Long getReqId() { return reqId; }
    public String getGateway() { return gateway; }
    public Integer getPincodeType() { return pincodeType; }
    public String getFlashcallPrefix() { return flashcallPrefix; }
    public Integer getRequiredPincodeType() { return requiredPincodeType; }
    public String getRedirectUrl() { return redirectUrl; }
    public Map<String, String> getExtInfo() { return Collections.unmodifiableMap(extInfo); }
    public boolean isHeaderParsed() { return headerParsed; }
}
