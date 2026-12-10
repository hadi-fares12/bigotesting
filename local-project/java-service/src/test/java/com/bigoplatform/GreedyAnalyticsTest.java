package com.bigoplatform;

import com.bigoplatform.greedy.GreedyAnalyticsEngine;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

public class GreedyAnalyticsTest {

    @Test
    @DisplayName("Empty history returns zero rounds and calibration notice")
    public void testEmptyHistory() {
        GreedyAnalyticsEngine.AnalyticsResult res = GreedyAnalyticsEngine.analyzeHistoricalOutcomes(List.of());
        assertEquals(0, res.totalRounds);
        assertNull(res.topCandidate);
        assertTrue(res.calibrationNotice.contains("requires published outcomes"));
    }

    @Test
    @DisplayName("Historical outcomes compute correct empirical and Bayesian probabilities")
    public void testProbabilitiesComputation() {
        // Feed 10 rounds: 1, 1, 1, 2, 2, 3, 4, 5, 6, 7
        List<Integer> history = List.of(1, 1, 1, 2, 2, 3, 4, 5, 6, 7);
        GreedyAnalyticsEngine.AnalyticsResult res = GreedyAnalyticsEngine.analyzeHistoricalOutcomes(history);

        assertEquals(10, res.totalRounds);
        assertEquals(3, res.frequencies.get(1));
        assertEquals(0.3, res.empiricalProbabilities.get(1), 0.001);

        // Bayesian probability for target 1 (Orange, 5x, theoretical 0.19)
        // With alpha=8.0, count=3, priorCount=8*0.19=1.52, denom=18 -> (3+1.52)/18 = 0.2511
        assertTrue(res.bayesianProbabilities.get(1) > 0.20);
        assertTrue(res.bayesianProbabilities.get(1) < 0.30);

        // Confidence interval exists and is bounded [0, 1]
        double[] ci1 = res.confidenceIntervals.get(1);
        assertNotNull(ci1);
        assertTrue(ci1[0] >= 0.0);
        assertTrue(ci1[1] <= 1.0);
        assertTrue(ci1[0] < ci1[1]);

        // Expected values are computed
        assertNotNull(res.expectedValues.get(1));
        assertNotNull(res.expectedValues.get(8)); // 777 has negative or positive EV based on probability
    }

    @Test
    @DisplayName("Markov transition matrix captures target sequence frequencies")
    public void testMarkovTransitions() {
        List<Integer> history = List.of(1, 2, 1, 2, 1, 3);
        GreedyAnalyticsEngine.AnalyticsResult res = GreedyAnalyticsEngine.analyzeHistoricalOutcomes(history);

        assertNotNull(res.transitionMatrix);
        // From target 1: went to 2 twice, went to 3 once -> 2/3 prob for target 2
        assertTrue(res.transitionMatrix.containsKey("1"));
    }
}
