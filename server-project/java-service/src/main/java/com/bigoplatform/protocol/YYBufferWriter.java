package com.bigoplatform.protocol;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.Collection;

/**
 * Binary protocol writer for BIGO YYProto frames.
 * Uses Little-Endian byte order matching Android client network stack.
 * Enforces strict bounds checking to prevent buffer corruption.
 */
public class YYBufferWriter {
    public static final int MAX_SHORT_PAYLOAD_LENGTH = 65535;

    private final ByteArrayOutputStream baos = new ByteArrayOutputStream();

    public YYBufferWriter writeByte(int b) {
        baos.write(b & 0xFF);
        return this;
    }

    public YYBufferWriter writeShort(int s) {
        ByteBuffer buf = ByteBuffer.allocate(2).order(ByteOrder.LITTLE_ENDIAN);
        buf.putShort((short) (s & 0xFFFF));
        baos.writeBytes(buf.array());
        return this;
    }

    public YYBufferWriter writeInt(int i) {
        ByteBuffer buf = ByteBuffer.allocate(4).order(ByteOrder.LITTLE_ENDIAN);
        buf.putInt(i);
        baos.writeBytes(buf.array());
        return this;
    }

    public YYBufferWriter writeLong(long l) {
        ByteBuffer buf = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
        buf.putLong(l);
        baos.writeBytes(buf.array());
        return this;
    }

    /**
     * Writes a UTF-8 string prefixed with a 2-byte short length (d8h.K in Android source).
     * Enforces MAX_SHORT_PAYLOAD_LENGTH (65535 bytes).
     */
    public YYBufferWriter writeString(String s) {
        if (s == null || s.isEmpty()) {
            writeShort(0);
            return this;
        }
        byte[] bytes = s.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_SHORT_PAYLOAD_LENGTH) {
            throw new YYProtocolException("String byte length " + bytes.length + " exceeds maximum allowed 65535 bytes");
        }
        writeShort(bytes.length);
        baos.writeBytes(bytes);
        return this;
    }

    /**
     * Writes a byte array prefixed with a 2-byte short length (d8h.L in Android source).
     * Enforces MAX_SHORT_PAYLOAD_LENGTH (65535 bytes).
     */
    public YYBufferWriter writeByteArray(byte[] bytes) {
        if (bytes == null || bytes.length == 0) {
            writeShort(0);
            return this;
        }
        if (bytes.length > MAX_SHORT_PAYLOAD_LENGTH) {
            throw new YYProtocolException("Byte array length " + bytes.length + " exceeds maximum allowed 65535 bytes");
        }
        writeShort(bytes.length);
        baos.writeBytes(bytes);
        return this;
    }

    /**
     * Writes a list of elements prefixed by a 4-byte int length.
     */
    public <T> YYBufferWriter writeList(Collection<T> list, ElementWriter<T> writer) {
        if (list == null || list.isEmpty()) {
            writeInt(0);
            return this;
        }
        writeInt(list.size());
        for (T item : list) {
            writer.write(this, item);
        }
        return this;
    }

    /**
     * Writes a Map<String, Byte> prefixed by a 4-byte int length (d8h.G in Android source).
     */
    public YYBufferWriter writeMapStringByte(java.util.Map<String, Byte> map) {
        if (map == null || map.isEmpty()) {
            writeInt(0);
            return this;
        }
        writeInt(map.size());
        for (java.util.Map.Entry<String, Byte> entry : map.entrySet()) {
            writeString(entry.getKey());
            writeByte(entry.getValue() != null ? entry.getValue() : 0);
        }
        return this;
    }

    /**
     * Writes a Map<String, String> prefixed by a 4-byte int length (d8h.G in Android source).
     */
    public YYBufferWriter writeMapStringString(java.util.Map<String, String> map) {
        if (map == null || map.isEmpty()) {
            writeInt(0);
            return this;
        }
        writeInt(map.size());
        for (java.util.Map.Entry<String, String> entry : map.entrySet()) {
            writeString(entry.getKey());
            writeString(entry.getValue());
        }
        return this;
    }

    public byte[] toByteArray() {
        return baos.toByteArray();
    }

    /**
     * Encapsulates payload in a 10-byte standard YYProto frame:
     * [totalLen: 4B uint32 LE] [uri: 4B uint32 LE] [reserve: 2B uint16 LE (200)] [payload]
     */
    public static byte[] framePacket(int uri, byte[] payload) {
        int payloadLen = payload != null ? payload.length : 0;
        int totalLen = 10 + payloadLen;
        ByteBuffer frame = ByteBuffer.allocate(totalLen).order(ByteOrder.LITTLE_ENDIAN);
        frame.putInt(totalLen);
        frame.putInt(uri);
        frame.putShort((short) 200); // Standard YYProto reserve code
        if (payload != null && payload.length > 0) {
            frame.put(payload);
        }
        return frame.array();
    }

    @FunctionalInterface
    public interface ElementWriter<T> {
        void write(YYBufferWriter writer, T element);
    }
}
