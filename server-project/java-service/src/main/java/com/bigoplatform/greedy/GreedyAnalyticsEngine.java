package com.bigoplatform.greedy;

import java.util.*;

/**
 * Statistical Analytics Engine for published Big Winner outcomes.
 * Uses Bayesian inference, Wilson score confidence intervals,
 * Markov transition matrices, and EV modeling.
 * Strictly maintains evidence-based estimations with no simulated outcomes.
 */
public class GreedyAnalyticsEngine {

    public static class AnalyticsResult {
        public final int totalRounds;
        public final Map<Integer, Integer> frequencies = new LinkedHashMap<>();
        public final Map<Integer, Double> empiricalProbabilities = new LinkedHashMap<>();
        public final Map<Integer, Double> bayesianProbabilities = new LinkedHashMap<>();
        public final Map<Integer, double[]> confidenceIntervals = new LinkedHashMap<>(); // [low, high]
        public final Map<Integer, Double> expectedValues = new LinkedHashMap<>();
        public final Map<String, Object> transitionMatrix = new LinkedHashMap<>();
        public final Integer topCandidate;
        public final String calibrationNotice;

        public AnalyticsResult(int totalRounds, Integer topCandidate, String calibrationNotice) {
            this.totalRounds = totalRounds;
            this.topCandidate = topCandidate;
            this.calibrationNotice = calibrationNotice;
        }

        public Map<String, Object> toMap() {
            Map<String, Object> map = new LinkedHashMap<>();
            map.put("totalRounds", totalRounds);
            map.put("topCandidate", topCandidate);
            map.put("calibrationNotice", calibrationNotice);
            map.put("frequencies", frequencies);
            map.put("empiricalProbabilities", empiricalProbabilities);
            map.put("bayesianProbabilities", bayesianProbabilities);
            
            Map<String, Object> ciMap = new LinkedHashMap<>();
            for (Map.Entry<Integer, double[]> entry : confidenceIntervals.entrySet()) {
                ciMap.put(String.valueOf(entry.getKey()), List.of(entry.getValue()[0], entry.getValue()[1]));
            }
            map.put("confidenceIntervals95", ciMap);
            map.put("expectedValues", expectedValues);
            map.put("transitionMatrix", transitionMatrix);
            return map;
        }
    }

    /**
     * Ingests a list of past winning target IDs (1..8) and computes statistical metrics.
     */
    public static AnalyticsResult analyzeHistoricalOutcomes(List<Integer> history) {
        if (history == null || history.isEmpty()) {
            return new AnalyticsResult(0, null, "No historical data available. Analysis requires published outcomes.");
        }

        int n = history.size();
        Map<Integer, Integer> freq = new LinkedHashMap<>();
        for (int i = 1; i <= 8; i++) {
            freq.put(i, 0);
        }

        for (int target : history) {
            if (target >= 1 && target <= 8) {
                freq.put(target, freq.get(target) + 1);
            }
        }

        AnalyticsResult result = new AnalyticsResult(n, null, "Estimates calibrated on " + n + " genuine published rounds.");
        result.frequencies.putAll(freq);

        // Bayesian prior weight (pseudo-counts from theoretical prob * alpha)
        double alpha = 8.0;
        double maxBayesianProb = -1.0;
        Integer bestTarget = null;

        for (BigWinnerConfig.GameTarget target : BigWinnerConfig.TARGETS) {
            int tid = target.id();
            int count = freq.getOrDefault(tid, 0);

            // Empirical prob
            double pEmp = (double) count / n;
            result.empiricalProbabilities.put(tid, round(pEmp, 4));

            // Bayesian posterior mean (Dirichlet-Multinomial)
            double priorCount = target.theoreticalProb() * alpha;
            double pBayes = (count + priorCount) / (n + alpha);
            result.bayesianProbabilities.put(tid, round(pBayes, 4));

            // 95% Wilson Score Interval
            double z = 1.96;
            double z2 = z * z;
            double denom = 1.0 + z2 / n;
            double center = (pEmp + z2 / (2.0 * n)) / denom;
            double margin = (z * Math.sqrt((pEmp * (1.0 - pEmp) + z2 / (4.0 * n)) / n)) / denom;
            double ciLow = Math.max(0.0, center - margin);
            double ciHigh = Math.min(1.0, center + margin);
            result.confidenceIntervals.put(tid, new double[]{ round(ciLow, 4), round(ciHigh, 4) });

            // Expected value: EV = p * multiplier - 1
            double ev = pBayes * target.multiplier() - 1.0;
            result.expectedValues.put(tid, round(ev, 4));

            if (pBayes > maxBayesianProb) {
                maxBayesianProb = pBayes;
                bestTarget = tid;
            }
        }

        // Markov 1st-order transition matrix
        Map<String, Map<String, Integer>> transCount = new LinkedHashMap<>();
        for (int i = 0; i < history.size() - 1; i++) {
            int current = history.get(i);
            int next = history.get(i + 1);
            if (current >= 1 && current <= 8 && next >= 1 && next <= 8) {
                String cKey = String.valueOf(current);
                String nKey = String.valueOf(next);
                transCount.computeIfAbsent(cKey, k -> new LinkedHashMap<>())
                          .merge(nKey, 1, Integer::sum);
            }
        }

        Map<String, Object> transProb = new LinkedHashMap<>();
        for (Map.Entry<String, Map<String, Integer>> entry : transCount.entrySet()) {
            int totalTransitions = entry.getValue().values().stream().mapToInt(Integer::intValue).sum();
            Map<String, Double> row = new LinkedHashMap<>();
            for (Map.Entry<String, Integer> targetEntry : entry.getValue().entrySet()) {
                row.put(targetEntry.getKey(), round((double) targetEntry.getValue() / totalTransitions, 4));
            }
            transProb.put(entry.getKey(), row);
        }
        result.transitionMatrix.putAll(transProb);

        return new AnalyticsResult(n, bestTarget, result.calibrationNotice) {{
            this.frequencies.putAll(result.frequencies);
            this.empiricalProbabilities.putAll(result.empiricalProbabilities);
            this.bayesianProbabilities.putAll(result.bayesianProbabilities);
            this.confidenceIntervals.putAll(result.confidenceIntervals);
            this.expectedValues.putAll(result.expectedValues);
            this.transitionMatrix.putAll(result.transitionMatrix);
        }};
    }

    private static double round(double val, int places) {
        double scale = Math.pow(10, places);
        return Math.round(val * scale) / scale;
    }
}
