package com.bigoplatform.protocol;

/**
 * Thrown when an error occurs during YY binary protocol encoding, decoding, framing, or RPC parsing.
 */
public class YYProtocolException extends RuntimeException {
    public YYProtocolException(String message) {
        super(message);
    }

    public YYProtocolException(String message, Throwable cause) {
        super(message, cause);
    }
}
