package org.junit.jupiter.api;

public final class Assumptions {
    private Assumptions() {}

    public static void assumeTrue(boolean condition, String message) {
        if (!condition) {
            throw new TestAbortedException(message != null ? message : "Assumption failed");
        }
    }

    public static void assumeTrue(boolean condition) {
        assumeTrue(condition, "Assumption failed");
    }
}
