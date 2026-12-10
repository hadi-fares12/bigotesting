package com.bigoplatform.network;

/**
 * Factory for creating LinkdTransport instances.
 */
@FunctionalInterface
public interface LinkdTransportFactory {
    LinkdTransport createTransport();
}
