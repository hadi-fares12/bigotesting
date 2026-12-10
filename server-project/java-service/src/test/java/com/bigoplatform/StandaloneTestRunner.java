package com.bigoplatform;

import com.bigoplatform.lottery.V46LotteryWatchlistAndAlertsTest;
import com.bigoplatform.lottery.V52WatchlistIntegrityTest;
import com.bigoplatform.lottery.V53KnownRoomVerificationTest;
import org.junit.jupiter.api.Tag;

import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.List;

/**
 * SAFETY NOTE: This runner bypasses Gradle/JUnit Platform entirely (it reflects over @Test /
 * "test"-prefixed methods and invokes them directly), so build.gradle's
 * `test { useJUnitPlatform { excludeTags 'live-network' } } }` exclusion does NOT apply to it on its
 * own. This runner therefore re-implements the same exclusion locally (see isLiveNetworkTagged
 * below) so that running this class directly (e.g. from an IDE "Run main()", or
 * `java -cp ... com.bigoplatform.StandaloneTestRunner`) can never make a real network call to BIGO's
 * production infrastructure by accident, consistent with build.gradle's default `test` task.
 */
public class StandaloneTestRunner {

    public static void main(String[] args) {
        System.out.println("=================================================");
        System.out.println(" BIGO Java Microservice Test Suite (Java 21)");
        System.out.println("=================================================");

        List<Class<?>> testClasses = List.of(
            YYProtoTest.class,
            LotteryStateMachineTest.class,
            GreedyAnalyticsTest.class,
            AccountCoordinatorTest.class,
            UnidbgBridgeTest.class,
            ErrorHandlingAndBoundaryTest.class,
            MobileAuthenticationServiceTest.class,
            TransportDiagnosticsAndIsolationTest.class,
            V35DiagnosticAndDirectoryIntegrityTest.class,
            V36StateSeparationAndLinkdTest.class,
            V37SessionStabilityAndTransportTest.class,
            V38StateConsistencyTest.class,
            V39CompleteSystemVerificationTest.class,
            V41DirectoryAndParticipationTest.class,
            V42DirectoryInvestigationTest.class,
            V44OperationalVerificationTest.class,
            V45OperationalVerificationTest.class,
            V46LotteryWatchlistAndAlertsTest.class,
            V52WatchlistIntegrityTest.class,
            V53KnownRoomVerificationTest.class,
            V54NativeCompatibilityAndAuthenticationTest.class,
            V55WalletVerificationTest.class,
            V56AccountProfileAndLotteryTest.class,
            V57EventDetectionAndDiagnosticsTest.class,
            V57_1ParticipationAndCoverageTest.class,
            V58JavaAndroidPortTest.class,
            V60AutoRefreshRoomAndGreedyTest.class,
            V61InRoomLotteryTest.class,
            V62ConditionWorkflowTest.class,
            V63ConditionVerificationTest.class,
            V64FinalAcceptanceTest.class,
            V65ParticipationAndMyLotteriesTest.class,
            V66ParticipationConfirmationTest.class,
            V67ParticipationConfirmationTest.class,
            V68SecurityAndParticipationTest.class,
            V70RewardIntegrityAndRoomStateTest.class,
            V102SocialAuthenticationTest.class
        );

        int total = 0;
        int passed = 0;
        int failed = 0;
        int skipped = 0;
        List<String> failures = new ArrayList<>();

        for (Class<?> clazz : testClasses) {
            System.out.println("\nRunning " + clazz.getSimpleName() + "...");
            for (Method m : clazz.getDeclaredMethods()) {
                if (m.isAnnotationPresent(org.junit.jupiter.api.Test.class) || m.getName().startsWith("test")) {
                    if (isLiveNetworkTagged(m, clazz)) {
                        skipped++;
                        System.out.println("  [SKIP-LIVE-NETWORK] " + m.getName()
                                + " -- tagged live-network; excluded from StandaloneTestRunner by policy."
                                + " Run `./gradlew liveNetworkTest` explicitly (with owner authorization) instead.");
                        continue;
                    }
                    total++;
                    try {
                        Object instance = clazz.getDeclaredConstructor().newInstance();
                        m.invoke(instance);
                        passed++;
                        System.out.println("  [PASS] " + m.getName());
                    } catch (Exception e) {
                        Throwable cause = e.getCause() != null ? e.getCause() : e;
                        String causeName = cause.getClass().getSimpleName();
                        if (causeName.contains("TestAborted") || causeName.contains("Skipped") || causeName.contains("AssumptionViolated")) {
                            skipped++;
                            System.out.println("  [SKIP] " + m.getName() + " -> " + cause.getMessage());
                        } else {
                            failed++;
                            System.err.println("  [FAIL] " + m.getName() + ": " + cause.getMessage());
                            failures.add(clazz.getSimpleName() + "." + m.getName() + " -> " + cause.getMessage());
                        }
                    }
                }
            }
        }

        System.out.println("\n-------------------------------------------------");
        System.out.println("Results: " + passed + " passed, " + skipped + " skipped, " + failed + " failed, " + total + " total.");
        System.out.println("-------------------------------------------------");

        if (failed > 0) {
            System.err.println("FAILURES:");
            for (String f : failures) {
                System.err.println(" - " + f);
            }
            System.exit(1);
        } else {
            System.out.println("ALL TESTS PASSED WITH 100% SUCCESS!");
            System.exit(0);
        }
    }

    /** Mirrors build.gradle's `excludeTags 'live-network'` for this non-Gradle reflection-based runner. */
    private static boolean isLiveNetworkTagged(Method m, Class<?> clazz) {
        Tag methodTag = m.getAnnotation(Tag.class);
        if (methodTag != null && "live-network".equals(methodTag.value())) {
            return true;
        }
        Tag classTag = clazz.getAnnotation(Tag.class);
        return classTag != null && "live-network".equals(classTag.value());
    }
}
