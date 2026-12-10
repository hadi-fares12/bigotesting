package org.junit.jupiter.api;

import java.util.Objects;

public final class Assertions {
    private Assertions() {}

    public static void assertEquals(Object expected, Object actual) {
        if (expected instanceof Number && actual instanceof Number) {
            if (((Number) expected).longValue() == ((Number) actual).longValue()) {
                return;
            }
        }
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError("Expected [" + expected + "] but was [" + actual + "]");
        }
    }

    public static void assertNotEquals(Object unexpected, Object actual) {
        if (Objects.equals(unexpected, actual)) {
            throw new AssertionError("Expected value to be different from [" + unexpected + "]");
        }
    }

    public static void assertEquals(double expected, double actual, double delta) {
        if (Math.abs(expected - actual) > delta) {
            throw new AssertionError("Expected [" + expected + "] but was [" + actual + "] with delta " + delta);
        }
    }

    public static void assertTrue(boolean condition) {
        assertTrue(condition, "Expected condition to be true, but was false");
    }

    public static void assertTrue(boolean condition, String message) {
        if (!condition) {
            throw new AssertionError(message != null ? message : "Expected condition to be true, but was false");
        }
    }

    public static void assertFalse(boolean condition) {
        assertFalse(condition, "Expected condition to be false, but was true");
    }

    public static void assertFalse(boolean condition, String message) {
        if (condition) {
            throw new AssertionError(message != null ? message : "Expected condition to be false, but was true");
        }
    }

    public static void assertNotNull(Object obj) {
        assertNotNull(obj, "Expected object to be non-null, but was null");
    }

    public static void assertNotNull(Object obj, String message) {
        if (obj == null) {
            throw new AssertionError(message != null ? message : "Expected object to be non-null, but was null");
        }
    }

    public static void fail(String message) {
        throw new AssertionError(message != null ? message : "Test failed");
    }

    public static void assertNull(Object obj) {
        assertNull(obj, "Expected object to be null, but was [" + obj + "]");
    }

    public static void assertNull(Object obj, String message) {
        if (obj != null) {
            throw new AssertionError(message != null ? message : "Expected object to be null, but was [" + obj + "]");
        }
    }

    public static void assertEquals(Object expected, Object actual, String message) {
        if (expected instanceof Number && actual instanceof Number) {
            if (((Number) expected).longValue() == ((Number) actual).longValue()) {
                return;
            }
        }
        if (!Objects.equals(expected, actual)) {
            throw new AssertionError(message != null ? message : ("Expected [" + expected + "] but was [" + actual + "]"));
        }
    }

    public static void assertDoesNotThrow(Executable executable) {
        try {
            executable.execute();
        } catch (Throwable t) {
            throw new AssertionError("Expected no exception, but caught: " + t.getMessage(), t);
        }
    }

    public static <T extends Throwable> T assertThrows(Class<T> expectedType, Executable executable) {
        try {
            executable.execute();
        } catch (Throwable t) {
            if (expectedType.isInstance(t)) {
                return expectedType.cast(t);
            }
            throw new AssertionError("Expected " + expectedType.getName() + " but caught " + t.getClass().getName());
        }
        throw new AssertionError("Expected " + expectedType.getName() + " to be thrown, but nothing was thrown");
    }

    @FunctionalInterface
    public interface Executable {
        void execute() throws Throwable;
    }
}
