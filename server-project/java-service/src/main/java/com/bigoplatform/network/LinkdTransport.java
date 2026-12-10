package com.bigoplatform.network;

import java.io.IOException;

/**
 * Transport abstraction for BIGO Linkd and LBS binary socket connections.
 * Allows decoupling network I/O from protocol serialization and supports
 * deterministic local mock testing of all network failure modes without
 * repeatedly dispatching traffic to external services.
 */
public interface LinkdTransport extends AutoCloseable {

    /**
     * Connects to the specified remote host and port with a connect timeout deadline.
     */
    void connect(String host, int port, int timeoutMs) throws IOException;

    /**
     * Transmits raw bytes to the connected peer.
     */
    void write(byte[] data) throws IOException;

    /**
     * Reads up to length bytes from the peer into the destination buffer.
     * Returns the number of bytes read, or -1 if the connection was closed by the peer.
     */
    int read(byte[] buffer, int offset, int length) throws IOException;

    /**
     * Sets the socket read timeout in milliseconds.
     */
    void setReadTimeout(int timeoutMs) throws IOException;

    /**
     * Checks if the transport is currently connected.
     */
    boolean isConnected();

    /**
     * Returns the host:port representation of the remote peer.
     */
    String getRemoteAddress();

    /**
     * Closes the transport socket and releases all underlying system resources.
     */
    @Override
    void close();
}
