package com.bigoplatform.protocol;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Binary protocol reader for BIGO YYProto frames.
 * Uses Little-Endian byte order matching Android client network stack.
 * Enforces strict bounds checking and throws YYProtocolException on underflow.
 */
public class YYBufferReader {
    private final ByteBuffer buffer;

    public YYBufferReader(byte[] bytes) {
        if (bytes == null) {
            this.buffer = ByteBuffer.allocate(0).order(ByteOrder.LITTLE_ENDIAN);
        } else {
            this.buffer = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        }
    }

    public YYBufferReader(ByteBuffer buffer) {
        if (buffer == null) {
            this.buffer = ByteBuffer.allocate(0).order(ByteOrder.LITTLE_ENDIAN);
        } else {
            this.buffer = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN);
        }
    }

    private void checkRemaining(int required) {
        if (buffer.remaining() < required) {
            throw new YYProtocolException("Buffer underflow: required " + required + " bytes at offset "
                    + buffer.position() + ", but only " + buffer.remaining() + " remaining (capacity=" + buffer.capacity() + ")");
        }
    }

    public byte readByte() {
        checkRemaining(1);
        return buffer.get();
    }

    public short readShort() {
        checkRemaining(2);
        return buffer.getShort();
    }

    public int readInt() {
        checkRemaining(4);
        return buffer.getInt();
    }

    public int readRemainingIntOrDefault(int defaultValue) {
        return buffer.remaining() >= 4 ? buffer.getInt() : defaultValue;
    }

    public long readLong() {
        checkRemaining(8);
        return buffer.getLong();
    }

    /**
     * Reads a UTF-8 string prefixed with a 2-byte unsigned short length (d8h.X in Android source).
     */
    public String readString() {
        if (!buffer.hasRemaining()) return "";
        checkRemaining(2);
        int len = buffer.getShort() & 0xFFFF;
        if (len == 0) return "";
        checkRemaining(len);
        byte[] bytes = new byte[len];
        buffer.get(bytes);
        return new String(bytes, StandardCharsets.UTF_8);
    }

    /**
     * Reads a byte array prefixed with a 2-byte unsigned short length (d8h.W in Android source).
     */
    public byte[] readByteArray() {
        if (!buffer.hasRemaining()) return new byte[0];
        checkRemaining(2);
        int len = buffer.getShort() & 0xFFFF;
        if (len == 0) return new byte[0];
        checkRemaining(len);
        byte[] arr = new byte[len];
        buffer.get(arr);
        return arr;
    }

    /**
     * Reads a list of elements prefixed by a 4-byte int length.
     */
    public <T> List<T> readList(ElementReader<T> reader) {
        checkRemaining(4);
        int count = readInt();
        if (count < 0 || count > 50000) {
            throw new YYProtocolException("Invalid list count in YYBuffer: " + count);
        }
        List<T> list = new ArrayList<>(Math.min(count, 1000));
        for (int i = 0; i < count; i++) {
            list.add(reader.read(this));
        }
        return list;
    }

    /**
     * Reads a Map<String, Byte> prefixed by a 4-byte int length (d8h.V in Android source).
     */
    public java.util.Map<String, Byte> readMapStringByte() {
        if (!buffer.hasRemaining()) return new java.util.LinkedHashMap<>();
        checkRemaining(4);
        int count = readInt();
        if (count < 0 || count > 50000) {
            throw new YYProtocolException("Invalid map count in YYBuffer: " + count);
        }
        java.util.Map<String, Byte> map = new java.util.LinkedHashMap<>();
        for (int i = 0; i < count; i++) {
            String key = readString();
            byte val = readByte();
            map.put(key, val);
        }
        return map;
    }

    /**
     * Reads a Map<String, String> prefixed by a 4-byte int length (d8h.V in Android source).
     */
    public java.util.Map<String, String> readMapStringString() {
        if (!buffer.hasRemaining()) return new java.util.LinkedHashMap<>();
        checkRemaining(4);
        int count = readInt();
        if (count < 0 || count > 50000) {
            throw new YYProtocolException("Invalid map count in YYBuffer: " + count);
        }
        java.util.Map<String, String> map = new java.util.LinkedHashMap<>();
        for (int i = 0; i < count; i++) {
            String key = readString();
            String val = readString();
            map.put(key, val);
        }
        return map;
    }

    public boolean hasRemaining() {
        return buffer.hasRemaining();
    }

    public int remaining() {
        return buffer.remaining();
    }

    public int position() {
        return buffer.position();
    }

    @FunctionalInterface
    public interface ElementReader<T> {
        T read(YYBufferReader reader);
    }
}
