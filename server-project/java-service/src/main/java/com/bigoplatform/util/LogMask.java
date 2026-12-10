package com.bigoplatform.util;

/**
 * Release 8B: masking for values that may be a phone number (or a phone used as a userId / userName) before they
 * reach a log line, a diagnostics stage or a failure message. Last-2 mask: only the final two digits survive.
 *
 * Examples: "9975550012378" -> "***78", "+997 5550 130017" -> "***17", null -> "null", "" -> "".
 * Values with fewer than 6 digits (a short local id) are fully masked as "***".
 */
public final class LogMask {
    private LogMask() {}

    public static String maskId(Object value) {
        if (value == null) return "null";
        String s = String.valueOf(value).trim();
        if (s.isEmpty()) return "";
        if (s.indexOf('@') > 0) {
            String name = s.substring(0, s.indexOf('@'));
            return (name.isEmpty() ? "" : name.substring(0, 1)) + "***" + s.substring(s.indexOf('@'));
        }
        StringBuilder digits = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c >= '0' && c <= '9') digits.append(c);
        }
        if (digits.length() < 6) return "***";
        return "***" + digits.substring(digits.length() - 2);
    }
}
