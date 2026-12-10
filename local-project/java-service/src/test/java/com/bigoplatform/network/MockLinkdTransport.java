package com.bigoplatform.network;

import com.bigoplatform.protocol.YYBufferWriter;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * Deterministic Mock Transport for BIGO Linkd protocol verification.
 * Simulates all network behaviors without sending external traffic.
 */
public class MockLinkdTransport implements LinkdTransport {

    public enum MockMode {
        SUCCESS,
        CONNECTION_FAILED,
        CONNECTION_TIMEOUT,
        REMOTE_CONNECTION_CLOSED_EARLY,
        REMOTE_CONNECTION_CLOSED_ON_LOGIN,
        RESPONSE_TIMEOUT_ON_SALT,
        RESPONSE_TIMEOUT_ON_LOGIN,
        INVALID_RESPONSE_MALFORMED_HEADER,
        INVALID_RESPONSE_UNEXPECTED_URI,
        SERVER_REJECTED,
        VERIFICATION_REQUIRED
    }

    private final MockMode mode;
    private final int serverRejectCode;
    private boolean connected = false;
    private String remoteAddress = "127.0.0.1:8080";
    private int writeCount = 0;
    private final List<byte[]> writtenPackets = new ArrayList<>();
    private byte[] responseStreamBuffer = new byte[0];
    private int readOffset = 0;

    public MockLinkdTransport(MockMode mode) {
        this(mode, 403);
    }

    public MockLinkdTransport(MockMode mode, int serverRejectCode) {
        this.mode = mode;
        this.serverRejectCode = serverRejectCode;
    }

    @Override
    public void connect(String host, int port, int timeoutMs) throws IOException {
        if (mode == MockMode.CONNECTION_TIMEOUT) {
            throw new SocketTimeoutException("Mock connection timed out after " + timeoutMs + "ms");
        }
        if (mode == MockMode.CONNECTION_FAILED) {
            throw new ConnectException("Mock connection refused: " + host + ":" + port);
        }
        this.connected = true;
        this.remoteAddress = host + ":" + port;
    }

    @Override
    public void write(byte[] data) throws IOException {
        if (!connected) {
            throw new IOException("Socket not connected");
        }
        writeCount++;
        writtenPackets.add(data.clone());

        if (writeCount == 1) {
            // First write is PCS_GetSalt (URI 260609)
            handleSaltResponse();
        } else if (writeCount == 2) {
            // Second write is PCS_LoginLbs (URI 512257)
            handleLoginResponse();
        }
    }

    private void handleSaltResponse() throws IOException {
        if (mode == MockMode.REMOTE_CONNECTION_CLOSED_EARLY) {
            // Remote closed immediately
            responseStreamBuffer = new byte[0];
            readOffset = 0;
            return;
        }
        if (mode == MockMode.RESPONSE_TIMEOUT_ON_SALT) {
            throw new SocketTimeoutException("Mock read timed out waiting for PCS_GetSaltRes");
        }
        if (mode == MockMode.INVALID_RESPONSE_MALFORMED_HEADER) {
            // Return 10-byte header with invalid totalLen = 4 (< 10 minimum header length)
            responseStreamBuffer = new byte[] { 0, 0, 0, 4, 0, 0, 0, 0, 0, 0 };
            readOffset = 0;
            return;
        }

        // Return authentic PCS_GetSaltRes (URI 260865)
        byte[] saltBytes = "3601fef8934c7c7cf223e0966bbdb828dce41f8ecb3c2d646015525ca76f7b33".getBytes(StandardCharsets.UTF_8);
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(200); // resCode = 200
        w.writeString("a1d1e98f-9661-4dac-ba0e-6ddf408649f8"); // appId
        w.writeInt(1001); // seqId
        w.writeString("mock-device-id"); // deviceId
        w.writeByte(0); // reGenerate
        w.writeLong(96170097279L); // telNo
        w.writeInt(888999); // uid
        w.writeString("96170097279"); // userName
        w.writeByteArray(saltBytes); // serverSalt
        w.writeByteArray(new byte[0]); // newSalt

        byte[] body = w.toByteArray();
        responseStreamBuffer = YYBufferWriter.framePacket(260865, body);
        readOffset = 0;
    }

    private void handleLoginResponse() throws IOException {
        if (mode == MockMode.REMOTE_CONNECTION_CLOSED_ON_LOGIN) {
            // Remote closed immediately on login packet
            responseStreamBuffer = new byte[0];
            readOffset = 0;
            return;
        }
        if (mode == MockMode.RESPONSE_TIMEOUT_ON_LOGIN) {
            throw new SocketTimeoutException("Mock read timed out waiting for PCS_LoginLbsRes");
        }
        if (mode == MockMode.INVALID_RESPONSE_UNEXPECTED_URI) {
            // Return packet with unexpected URI 999999
            YYBufferWriter w = new YYBufferWriter();
            w.writeInt(200);
            byte[] body = w.toByteArray();
            responseStreamBuffer = YYBufferWriter.framePacket(999999, body);
            readOffset = 0;
            return;
        }

        int resCode = 200;
        if (mode == MockMode.SERVER_REJECTED) {
            resCode = serverRejectCode; // e.g. 403 or 101
        } else if (mode == MockMode.VERIFICATION_REQUIRED) {
            resCode = 1001; // SMS challenge
        }

        // Frame PCS_LoginLbsRes (URI 512513)
        YYBufferWriter w = new YYBufferWriter();
        w.writeInt(resCode); // resCode
        w.writeString("96170097279"); // userId
        w.writeInt(resCode == 200 ? 99887766 : 0); // uid
        w.writeByteArray(resCode == 200 ? "mock_session_cookie_v33".getBytes(StandardCharsets.UTF_8) : new byte[0]);

        byte[] body = w.toByteArray();
        responseStreamBuffer = YYBufferWriter.framePacket(512513, body);
        readOffset = 0;
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        if (!connected) {
            throw new IOException("Socket not connected");
        }
        if (readOffset >= responseStreamBuffer.length) {
            return -1; // EOF (connection closed by peer)
        }
        int available = responseStreamBuffer.length - readOffset;
        int toRead = Math.min(available, length);
        System.arraycopy(responseStreamBuffer, readOffset, buffer, offset, toRead);
        readOffset += toRead;
        return toRead;
    }

    @Override
    public void setReadTimeout(int timeoutMs) {
        // Mock accepts timeout configuration
    }

    @Override
    public boolean isConnected() {
        return connected;
    }

    @Override
    public String getRemoteAddress() {
        return remoteAddress;
    }

    @Override
    public void close() {
        connected = false;
        responseStreamBuffer = new byte[0];
        readOffset = 0;
    }

    public List<byte[]> getWrittenPackets() {
        return writtenPackets;
    }
}
