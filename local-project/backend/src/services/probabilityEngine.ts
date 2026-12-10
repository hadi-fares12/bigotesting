import { GreedyChoice, GameRecommendation, ModelValidationMetrics } from '../types';

export class ProbabilityEngine {
  private static readonly Z_95 = 1.96; // 95% Confidence Interval z-score
  private static readonly EPSILON = 1e-15; // Numeric stability constant for Log-Loss

  // Verified Greedy Game choice configurations and published gross multipliers (8 Fruit & Meat Targets)
  public static readonly CHOICES_CONFIG: Array<{
    id: number;
    label: string;
    category: 'FRUIT' | 'MEAT';
    iconEmoji: string;
    description: string;
    tier: 'COMMON' | 'MEDIUM' | 'RARE' | 'LEGENDARY';
    grossMultiplier: number;
  }> = [
    { id: 1, label: 'Watermelon (Fruit)', category: 'FRUIT', iconEmoji: '🍉', description: 'Sweet Watermelon (5x payout)', tier: 'COMMON', grossMultiplier: 5 },
    { id: 2, label: 'Orange / Papaya (Fruit)', category: 'FRUIT', iconEmoji: '🍊', description: 'Fresh Citrus Orange (5x payout)', tier: 'COMMON', grossMultiplier: 5 },
    { id: 3, label: 'Apple (Fruit)', category: 'FRUIT', iconEmoji: '🍎', description: 'Crisp Red Apple (5x payout)', tier: 'COMMON', grossMultiplier: 5 },
    { id: 4, label: 'Banana / Mango (Fruit)', category: 'FRUIT', iconEmoji: '🍌', description: 'Ripe Tropical Banana (5x payout)', tier: 'COMMON', grossMultiplier: 5 },
    { id: 5, label: 'Chicken Drumstick (Meat)', category: 'MEAT', iconEmoji: '🍗', description: 'Golden Roast Drumstick (10x payout)', tier: 'MEDIUM', grossMultiplier: 10 },
    { id: 6, label: 'Grilled Shrimp (Meat)', category: 'MEAT', iconEmoji: '🦐', description: 'Grilled King Prawn (15x payout)', tier: 'MEDIUM', grossMultiplier: 15 },
    { id: 7, label: 'Beef Steak (Meat)', category: 'MEAT', iconEmoji: '🥩', description: 'Prime T-Bone Beef Steak (25x payout)', tier: 'RARE', grossMultiplier: 25 },
    { id: 8, label: 'Roast Lamb (Meat Feast)', category: 'MEAT', iconEmoji: '🍖', description: 'Royal Roast Lamb Feast (45x payout)', tier: 'LEGENDARY', grossMultiplier: 45 },
  ];

  /**
   * Evaluates empirical and Bayesian probability distribution across targets.
   */
  public static evaluateChoices(historicalOutcomes: number[]): GreedyChoice[] {
    const totalRounds = historicalOutcomes.length;
    const hitCounts = new Map<number, number>();

    for (const choice of this.CHOICES_CONFIG) {
      hitCounts.set(choice.id, 0);
    }

    for (const outcome of historicalOutcomes) {
      if (hitCounts.has(outcome)) {
        hitCounts.set(outcome, (hitCounts.get(outcome) || 0) + 1);
      }
    }

    // Prior parameters for Dirichlet conjugate distribution (uniform Laplace smoothing alpha=1)
    const priorAlpha = 1.0;
    const sumAlpha = this.CHOICES_CONFIG.length * priorAlpha;

    return this.CHOICES_CONFIG.map(cfg => {
      const hits = hitCounts.get(cfg.id) || 0;
      const pObserved = totalRounds > 0 ? hits / totalRounds : 0;
      const breakEven = 1 / cfg.grossMultiplier;

      // Expected return per unit staked: E[R] = p * M - 1
      const expectedReturn = totalRounds > 0 ? (pObserved * cfg.grossMultiplier) - 1 : -breakEven;

      // Bayesian posterior mean: (hits + alpha) / (N + sumAlpha)
      const posteriorMean = (hits + priorAlpha) / (totalRounds + sumAlpha);

      // Wilson Score interval for binomial proportion
      const { lower, upper } = this.calculateWilsonScore(hits, totalRounds, this.Z_95);

      return {
        id: cfg.id,
        label: cfg.label,
        category: cfg.category,
        iconEmoji: cfg.iconEmoji,
        description: cfg.description,
        tier: cfg.tier,
        grossMultiplier: cfg.grossMultiplier,
        observedHits: hits,
        totalRounds,
        observedFrequency: Math.round(pObserved * 10000) / 100,
        breakEvenProbability: Math.round(breakEven * 10000) / 100,
        expectedReturnRate: Math.round(expectedReturn * 10000) / 100,
        confidenceLower: Math.round(lower * 10000) / 100,
        confidenceUpper: Math.round(upper * 10000) / 100,
        bayesianPosteriorProb: Math.round(posteriorMean * 10000) / 100,
      };
    });
  }

  /**
   * Builds the 1st-Order Markov Transition Matrix P(S_t | S_{t-1})
   */
  public static computeMarkovTransitions(outcomes: number[]): Record<number, Record<number, number>> {
    const matrix: Record<number, Record<number, number>> = {};
    for (const i of this.CHOICES_CONFIG) {
      matrix[i.id] = {};
      for (const j of this.CHOICES_CONFIG) {
        matrix[i.id][j.id] = 0;
      }
    }

    if (outcomes.length < 2) return matrix;

    for (let t = 0; t < outcomes.length - 1; t++) {
      const from = outcomes[t];
      const to = outcomes[t + 1];
      if (matrix[from] && matrix[from][to] !== undefined) {
        matrix[from][to] += 1;
      }
    }

    // Normalize rows to probabilities
    for (const fromId in matrix) {
      const row = matrix[fromId];
      const rowTotal = Object.values(row).reduce((a, b) => a + b, 0);
      if (rowTotal > 0) {
        for (const toId in row) {
          row[toId] = Math.round((row[toId] / rowTotal) * 10000) / 100;
        }
      }
    }

    return matrix;
  }

  /**
   * Chronological Train/Test Holdout Validation (Zero Look-Ahead Leakage)
   */
  public static validatePredictiveModel(outcomes: number[], trainRatio = 0.7): ModelValidationMetrics {
    const N = outcomes.length;
    if (N < 20) {
      return {
        totalRoundsEvaluated: N,
        trainSampleSize: 0,
        testSampleSize: 0,
        topChoiceAccuracy: 0,
        randomBaselineAccuracy: 12.5,
        brierScore: 0.875,
        logLoss: 2.079,
        isOverfittingDetected: false,
        statisticalConclusion: 'INSUFFICIENT DATA',
        validationMethod: 'Chronological Holdout (N < 20 insufficient for train/test split)',
        summary: 'Dataset too small for train/test partition. Statistical validation requires at least 20 chronological rounds.',
      };
    }

    const trainSplitIndex = Math.floor(N * trainRatio);
    const trainData = outcomes.slice(0, trainSplitIndex);
    const testData = outcomes.slice(trainSplitIndex);

    // Train probabilities based strictly on trainData
    const trainChoices = this.evaluateChoices(trainData);
    const trainProbabilities = new Map<number, number>();
    for (const c of trainChoices) {
      trainProbabilities.set(c.id, Math.max(0.001, c.bayesianPosteriorProb / 100));
    }

    // Evaluate on unseen testData
    let correctPredictions = 0;
    let sumBrier = 0;
    let sumLogLoss = 0;

    const highestProbChoice = [...trainChoices].sort((a, b) => b.bayesianPosteriorProb - a.bayesianPosteriorProb)[0];

    for (const actualOutcome of testData) {
      if (actualOutcome === highestProbChoice.id) {
        correctPredictions += 1;
      }

      // Compute multi-class Brier score & Log-loss across all 8 classes
      for (const cfg of this.CHOICES_CONFIG) {
        const predP = trainProbabilities.get(cfg.id) || 0.125;
        const actualY = actualOutcome === cfg.id ? 1.0 : 0.0;
        sumBrier += Math.pow(predP - actualY, 2);
        if (actualY === 1.0) {
          sumLogLoss += -Math.log(Math.max(predP, this.EPSILON));
        }
      }
    }

    const testN = testData.length;
    const topChoiceAccuracy = Math.round((correctPredictions / testN) * 10000) / 100;
    const brierScore = Math.round((sumBrier / testN) * 10000) / 10000;
    const logLoss = Math.round((sumLogLoss / testN) * 10000) / 10000;
    const randomBaselineAccuracy = 12.5; // 1 in 8 uniform chance

    // Overfitting occurs when empirical training accuracy fails to translate to holdout test accuracy
    const isOverfitting = topChoiceAccuracy <= randomBaselineAccuracy;

    let conclusion: 'SUPPORTED STATISTICAL ADVANTAGE' | 'NO VERIFIED ADVANTAGE' | 'INSUFFICIENT DATA' = 'NO VERIFIED ADVANTAGE';
    if (testN < 15) {
      conclusion = 'INSUFFICIENT DATA';
    } else if (topChoiceAccuracy > randomBaselineAccuracy && !isOverfitting) {
      conclusion = 'SUPPORTED STATISTICAL ADVANTAGE';
    } else {
      conclusion = 'NO VERIFIED ADVANTAGE';
    }

    return {
      totalRoundsEvaluated: N,
      trainSampleSize: trainData.length,
      testSampleSize: testN,
      topChoiceAccuracy,
      randomBaselineAccuracy,
      brierScore,
      logLoss,
      isOverfittingDetected: isOverfitting,
      statisticalConclusion: conclusion,
      validationMethod: `Strict Chronological Split (${Math.round(trainRatio * 100)}% Train / ${Math.round((1 - trainRatio) * 100)}% Test) with Zero Look-Ahead`,
      summary: isOverfitting
        ? 'Empirical patterns observed in training phase completely dissolved under unseen test data, confirming random regression to the mean.'
        : `Holdout accuracy is ${topChoiceAccuracy}% vs random baseline of ${randomBaselineAccuracy}%. Brier Score: ${brierScore}.`,
    };
  }

  /**
   * Generates a mathematically rigorous tri-state recommendation.
   */
  public static generateRecommendation(choices: GreedyChoice[], totalRounds: number): GameRecommendation {
    if (totalRounds < 30) {
      return {
        status: 'INSUFFICIENT DATA',
        reason: `Only ${totalRounds} verified rounds recorded. Minimum 30 rounds required for central limit theorem statistical confidence.`,
        houseEdgeEstimate: 0,
        statisticalConfidence: 'LOW (N < 30)',
        recommendedChoice: null,
        disclaimer: 'Statistical analysis requires verified out-of-sample data. Predictions cannot overcome server-side RNG.',
      };
    }

    // Calculate aggregate theoretical house edge: sum(1/M) - 1.0
    const sumInverseMultipliers = choices.reduce((acc, c) => acc + (1 / c.grossMultiplier), 0);
    const estimatedHouseMargin = Math.max(0, Math.round((sumInverseMultipliers - 1.0) * 10000) / 100);

    // Filter choices where 95% Wilson confidence lower bound exceeds break-even
    const statisticallyAdvantaged = choices.filter(c => (c.confidenceLower / 100) > (c.breakEvenProbability / 100));

    if (statisticallyAdvantaged.length === 0) {
      return {
        status: 'NO VERIFIED ADVANTAGE',
        reason: `All target return rates reside within standard negative expectation bounds (Calculated House Edge: ${estimatedHouseMargin}%). No mathematical edge exists.`,
        houseEdgeEstimate: estimatedHouseMargin,
        statisticalConfidence: totalRounds > 100 ? 'HIGH (N > 100)' : 'MODERATE (30 <= N <= 100)',
        recommendedChoice: null,
        disclaimer: 'The game design enforces server-authoritative payouts. No persistent edge or sequence predictor exists in client code.',
      };
    }

    const candidate = [...statisticallyAdvantaged].sort((a, b) => b.expectedReturnRate - a.expectedReturnRate)[0];
    return {
      status: 'SUPPORTED STATISTICAL ADVANTAGE',
      reason: `Historical sample demonstrates frequency variance for '${candidate.label}' (${candidate.observedFrequency}% vs break-even ${candidate.breakEvenProbability}%). Subject to regression to the mean.`,
      houseEdgeEstimate: estimatedHouseMargin,
      statisticalConfidence: 'SHORT-TERM ANOMALY DETECTED',
      recommendedChoice: candidate.label,
      disclaimer: 'Past frequency does not alter future independent server-generated RNG trials. House edge remains mathematically persistent.',
    };
  }

  private static calculateWilsonScore(hits: number, total: number, z: number): { lower: number; upper: number } {
    if (total === 0) return { lower: 0, upper: 0 };
    const p = hits / total;
    const denominator = 1 + (z * z) / total;
    const center = p + (z * z) / (2 * total);
    const margin = z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total));

    const lower = Math.max(0, (center - margin) / denominator);
    const upper = Math.min(1, (center + margin) / denominator);
    return { lower, upper };
  }
}
