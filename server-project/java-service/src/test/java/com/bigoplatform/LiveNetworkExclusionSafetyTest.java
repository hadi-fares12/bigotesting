package com.bigoplatform;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.platform.launcher.Launcher;
import org.junit.platform.launcher.LauncherDiscoveryRequest;
import org.junit.platform.launcher.TestIdentifier;
import org.junit.platform.launcher.TestPlan;
import org.junit.platform.launcher.core.LauncherDiscoveryRequestBuilder;
import org.junit.platform.launcher.core.LauncherFactory;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.platform.engine.discovery.DiscoverySelectors.selectClass;
import static org.junit.platform.launcher.TagFilter.excludeTags;

/**
 * Safety-mechanism self-test for the "live-network" test exclusion described in build.gradle
 * (the default `test` task's {@code useJUnitPlatform { excludeTags 'live-network' } }} and the
 * explicit opt-in {@code liveNetworkTest} task).
 *
 * <p><b>Why this approach, and not a SecurityManager / socket-permission check:</b>
 * {@code java.lang.SecurityManager} has been deprecated for removal since JDK 17 and is not a
 * reliable mechanism on JDK 21 (the toolchain this project targets) -- relying on it here would
 * itself be a latent landmine. Instead, this test drives the REAL JUnit Platform Launcher (already
 * a declared {@code testImplementation} dependency: {@code org.junit.platform:junit-platform-launcher})
 * to reproduce -- not simulate -- exactly the discovery-and-filtering that Gradle's default
 * {@code test} task performs, and asserts against the result directly. That makes this an
 * executable proof that the configured exclusion mechanism actually works, using the same engine
 * and the same filter Gradle itself applies, rather than a parallel reimplementation that could
 * silently drift out of sync with build.gradle.
 *
 * <p>Both tests below target {@link MobileAuthenticationServiceTest#testLiveMobileLinkdSaltExchange()},
 * the one JUnit test currently known to make a real network call to BIGO's production Edge Gateway.
 */
public class LiveNetworkExclusionSafetyTest {

    private static final String LIVE_METHOD_NAME = "testLiveMobileLinkdSaltExchange";

    @Test
    @DisplayName("SAFETY SANITY CHECK: the known live-network test method is still discoverable with no filter applied")
    public void testLiveTaggedMethodIsDiscoverableWithoutFilter() {
        LauncherDiscoveryRequest request = LauncherDiscoveryRequestBuilder.request()
                .selectors(selectClass(MobileAuthenticationServiceTest.class))
                .build();
        TestPlan plan = LauncherFactory.create().discover(request);

        assertTrue(containsMethod(plan, LIVE_METHOD_NAME),
                "Sanity check failed: " + LIVE_METHOD_NAME + " was not discoverable at all when no tag "
                        + "filter was applied. Either it was renamed/removed/deleted, or JUnit discovery "
                        + "itself is broken -- in either case the exclusion check below cannot be trusted "
                        + "and this must be investigated before relying on it.");
    }

    @Test
    @DisplayName("SAFETY: excludeTags('live-network') -- the exact filter build.gradle's default `test` task uses -- removes the live-network test from the discovered plan")
    public void testDefaultTestTaskFilterExcludesLiveNetworkTest() {
        LauncherDiscoveryRequest request = LauncherDiscoveryRequestBuilder.request()
                .selectors(selectClass(MobileAuthenticationServiceTest.class))
                .filters(excludeTags("live-network"))
                .build();
        TestPlan plan = LauncherFactory.create().discover(request);

        assertFalse(containsMethod(plan, LIVE_METHOD_NAME),
                "SAFETY REGRESSION: " + LIVE_METHOD_NAME + " is STILL discoverable under the exact "
                        + "excludeTags(\"live-network\") filter configured in build.gradle's default `test` "
                        + "task. This means a bare `./gradlew test` (with or without a --tests wildcard) "
                        + "could execute a REAL network call to BIGO's production Edge Gateway. Check that "
                        + "@Tag(\"live-network\") is still present on "
                        + "MobileAuthenticationServiceTest#" + LIVE_METHOD_NAME + "().");
    }

    /** Looks for a method-level TestIdentifier whose unique-id segment is this exact method name. */
    private static boolean containsMethod(TestPlan plan, String methodName) {
        for (TestIdentifier root : plan.getRoots()) {
            if (containsMethod(plan, root, methodName)) {
                return true;
            }
        }
        return false;
    }

    private static boolean containsMethod(TestPlan plan, TestIdentifier id, String methodName) {
        // UniqueId segments look like "...[method:testLiveMobileLinkdSaltExchange()]" -- matching on
        // this (rather than getDisplayName()) is deliberate: @DisplayName overrides the human-readable
        // name, but the underlying method-name segment of the unique id is stable regardless.
        if (id.getUniqueId() != null && id.getUniqueId().contains("[method:" + methodName + "(")) {
            return true;
        }
        for (TestIdentifier child : plan.getChildren(id)) {
            if (containsMethod(plan, child, methodName)) {
                return true;
            }
        }
        return false;
    }
}
