package com.bigoplatform.network;

/**
 * Standard factory producing real TCP socket transports.
 */
public class SocketLinkdTransportFactory implements LinkdTransportFactory {
    @Override
    public LinkdTransport createTransport() {
        return new SocketLinkdTransport();
    }
}
