package com.bigoplatform.network;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.atomic.AtomicLong;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Standard TCP socket implementation of LinkdTransport.
 * Guarantees bounded connection deadlines, explicit read timeouts, thread safety,
 * atomic I/O accounting, and complete resource cleanup on failure.
 */
public class SocketLinkdTransport implements LinkdTransport {
    private static final Logger logger = Logger.getLogger(SocketLinkdTransport.class.getName());

    private Socket socket;
    private InputStream inputStream;
    private OutputStream outputStream;
    private volatile String remoteAddress = "";
    private volatile boolean isClosed = true;
    private volatile long connectedAtEpoch = 0L;
    private final AtomicLong bytesSent = new AtomicLong(0);
    private final AtomicLong bytesReceived = new AtomicLong(0);
    private final java.util.concurrent.locks.ReentrantLock readLock = new java.util.concurrent.locks.ReentrantLock();
    private final java.util.concurrent.locks.ReentrantLock writeLock = new java.util.concurrent.locks.ReentrantLock();
    private final java.util.concurrent.locks.ReentrantLock lifecycleLock = new java.util.concurrent.locks.ReentrantLock();

    @Override
    public void connect(String host, int port, int timeoutMs) throws IOException {
        lifecycleLock.lock();
        try {
            close(); // Clean up any previous socket or streams safely

            Socket s = null;
            try {
                this.remoteAddress = host + ":" + port;
                s = ProxyConfig.createConnectedSocket(host, port, timeoutMs);
                s.setSoTimeout(timeoutMs);
                s.setTcpNoDelay(true);
                s.setKeepAlive(true);

                this.socket = s;
                this.inputStream = s.getInputStream();
                this.outputStream = s.getOutputStream();
                this.isClosed = false;
                this.connectedAtEpoch = System.currentTimeMillis();
                logger.fine(() -> "Connected transport to " + remoteAddress + " (timeout=" + timeoutMs + "ms)");
            } catch (Exception e) {
                if (s != null && !s.isClosed()) {
                    try { s.close(); } catch (Exception ignored) {}
                }
                this.isClosed = true;
                this.socket = null;
                this.inputStream = null;
                this.outputStream = null;
                throw (e instanceof IOException ioe) ? ioe : new IOException("Connect failed: " + e.getMessage(), e);
            }
        } finally {
            lifecycleLock.unlock();
        }
    }

    @Override
    public void write(byte[] data) throws IOException {
        writeLock.lock();
        try {
            if (isClosed || outputStream == null) {
                throw new IOException("Transport is not connected or closed; cannot write bytes.");
            }
            outputStream.write(data);
            outputStream.flush();
            bytesSent.addAndGet(data.length);
        } finally {
            writeLock.unlock();
        }
    }

    @Override
    public int read(byte[] buffer, int offset, int length) throws IOException {
        readLock.lock();
        try {
            if (isClosed || inputStream == null) {
                throw new IOException("Transport is not connected or closed; cannot read bytes.");
            }
            int readBytes = inputStream.read(buffer, offset, length);
            if (readBytes > 0) {
                bytesReceived.addAndGet(readBytes);
            } else if (readBytes < 0) {
                // EOF detected: remote peer closed connection. Close socket to prevent TCP CLOSE-WAIT leak!
                close();
            }
            return readBytes;
        } finally {
            readLock.unlock();
        }
    }

    @Override
    public void setReadTimeout(int timeoutMs) throws IOException {
        readLock.lock();
        try {
            if (socket != null && !socket.isClosed()) {
                socket.setSoTimeout(timeoutMs);
            }
        } finally {
            readLock.unlock();
        }
    }

    @Override
    public boolean isConnected() {
        return !isClosed && socket != null && socket.isConnected() && !socket.isClosed();
    }

    @Override
    public String getRemoteAddress() {
        return remoteAddress;
    }

    public long getConnectedAtEpoch() {
        return connectedAtEpoch;
    }

    public long getBytesSent() {
        return bytesSent.get();
    }

    public long getBytesReceived() {
        return bytesReceived.get();
    }

    public void cancel() {
        close();
    }

    @Override
    public void close() {
        lifecycleLock.lock();
        try {
            isClosed = true;
            if (inputStream != null) {
                try { inputStream.close(); } catch (Exception ignored) {}
                inputStream = null;
            }
            if (outputStream != null) {
                try { outputStream.close(); } catch (Exception ignored) {}
                outputStream = null;
            }
            if (socket != null && !socket.isClosed()) {
                try { socket.close(); } catch (Exception ignored) {}
                socket = null;
            }
        } finally {
            lifecycleLock.unlock();
        }
    }
}
