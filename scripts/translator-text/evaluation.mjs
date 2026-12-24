import { timing } from "../translator-stt/evaluation.mjs";

export const weights = Object.freeze({
  meaning: 30, criticalFacts: 25, completeness: 20, naturalness: 15, regional: 10,
});
export const verdicts = [
  "correct", "acceptable_variant", "minor", "major", "critical", "unclear",
];
export const categories = [
  "time", "money", "quantity", "negation", "mode", "names", "condition", "warning",
  "long", "regional", "ambiguity", "noisy", "switch", "invention", "context",
];

export function validateCorpus(corpus) {
  const cases = corpus?.cases;
  if (corpus?.version !== "q4-text-corpus-v1" || !Array.isArray(cases) || cases.length < 80) {
    throw new Error("Invalid corpus version or size");
  }
  const ids = new Set();
  const sources = new Set();
  for (const item of cases) {
    const source = item.source?.trim().normalize("NFC");
    if (!/^q4-\d{3}$/.test(item.id) || ids.has(item.id) || !source || sources.has(source) ||
      source !== item.source || source.length > 5000 || !["de", "sw"].includes(item.sourceLanguage) ||
      !["auto", "fixed"].includes(item.mode) || !["development", "holdout"].includes(item.split) ||
      !categories.includes(item.category) || !["synthetic", "needs_regional_review"].includes(item.referenceStatus) ||
      !item.reference?.trim() || !Array.isArray(item.facts) || !item.facts.length ||
      !item.facts.every((fact) => typeof fact === "string" && fact.trim())) {
      throw new Error("Invalid corpus entry");
    }
    if (item.clockEvidence && (item.sourceLanguage !== "sw" ||
      ![item.clockEvidence.expected, item.clockEvidence.knownWrong].every((time) => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) ||
      item.clockEvidence.expected === item.clockEvidence.knownWrong)) {
      throw new Error("Invalid clock evidence");
    }
    ids.add(item.id);
    sources.add(source);
  }
  for (const split of ["development", "holdout"]) {
    for (const language of ["de", "sw"]) {
      if (!cases.some((item) => item.split === split && item.sourceLanguage === language)) {
        throw new Error("Missing split or language");
      }
    }
  }
  if (!categories.every((category) => cases.some((item) => item.category === category))) {
    throw new Error("Missing category");
  }
  return cases;
}

export function checkClock(item, output) {
  if (!item.clockEvidence) return null;
  // Only explicit clock notation in selected German targets. Words, attribution
  // and the scope of negation remain reviewable even when a value is found.
  const times = [...output.matchAll(/(?<![\p{L}\p{N}:])([01]?\d|2[0-3]):([0-5]\d)(?![\p{L}\p{N}:])/gu)]
    .map(([, hours, minutes]) => `${hours.padStart(2, "0")}:${minutes}`);
  if (/\b(?:vier|4) uhr morgens\b/iu.test(output)) times.push("04:00");
  if (/\b(?:zehn|10) uhr morgens\b/iu.test(output)) times.push("10:00");
  const expected = times.includes(item.clockEvidence.expected);
  const knownWrong = times.includes(item.clockEvidence.knownWrong);
  return { expected, knownWrong, explicitTimes: times };
}

export function validateReview(review, factCount) {
  if (!review || !verdicts.includes(review.verdict) || !Array.isArray(review.facts) ||
    review.facts.length !== factCount ||
    !review.facts.every((fact) => ["correct", "critical", "unclear"].includes(fact)) ||
    (review.facts.includes("critical") && review.verdict !== "critical") ||
    (review.facts.includes("unclear") && !["critical", "major", "unclear"].includes(review.verdict))) {
    throw new Error("Invalid review verdict or critical facts");
  }
  if (review.verdict === "unclear" ? review.scores !== null :
    !Object.keys(weights).every((key) => Number.isInteger(review.scores?.[key]) &&
      review.scores[key] >= 0 && review.scores[key] <= 4)) {
    throw new Error("Expected dimension ratings between 0 and 4, or null for unclear");
  }
  if (!["correct", "acceptable_variant"].includes(review.verdict) && !review.note?.trim()) {
    throw new Error("Non-acceptance requires a review note");
  }
}

export function scoreRun(run, first, second) {
  if (!first?.reviewer?.trim() || !second?.reviewer?.trim() ||
    first.reviewer.trim() === second.reviewer.trim() ||
    first.runId !== run.runId || second.runId !== run.runId) {
    throw new Error("Two distinct reviewers must identify the same run");
  }
  const rows = run.rows.map((row) => {
    const reviews = [first, second].map(({ entries }) => entries?.[row.slot]);
    if (row.outcome !== "completed") return { ...row, reviewStatus: "no_result" };
    for (const review of reviews.filter(Boolean)) validateReview(review, row.factCount);
    const critical = reviews.some((review) => review?.verdict === "critical");
    if (reviews.some((review) => !review || review.verdict === "unclear" || review.facts.includes("unclear")) ||
      (row.clock?.knownWrong && reviews.some((review) => !review.note?.trim())) ||
      reviews[0].verdict !== reviews[1].verdict) {
      return { ...row, reviewStatus: critical ? "critical" : "needs_review" };
    }
    const dimensions = Object.fromEntries(Object.keys(weights).map((key) =>
      [key, (reviews[0].scores[key] + reviews[1].scores[key]) / 2]));
    const score = Object.entries(weights).reduce((total, [key, weight]) =>
      total + dimensions[key] * weight / 4, 0);
    return {
      ...row, reviewStatus: reviews[0].verdict, dimensions, score,
      factsConfirmed: reviews.every((review) => review.facts.every((fact) => fact === "correct")),
      maxRatingDisagreement: Math.max(...Object.keys(weights)
        .map((dimension) => Math.abs(reviews[0].scores[dimension] - reviews[1].scores[dimension]))),
    };
  });
  const groups = [];
  for (const strategy of ["baseline", "candidate"]) {
    const arm = rows.filter((row) => row.strategy === strategy);
    for (const key of ["all", "split", "direction", "splitDirection", "category", "sourceQuality", "mode"]) {
      const groupValue = (row) => key === "all" ? "all" : key === "splitDirection" ? `${row.split} ${row.direction}` : row[key];
      for (const value of new Set(arm.map(groupValue))) {
        const subset = arm.filter((row) => groupValue(row) === value);
        const scored = subset.filter((row) => row.score !== undefined);
        groups.push({
          strategy, key, value, ...technicalMetrics(subset),
          scored: scored.length,
          meanScore: mean(scored.map((row) => row.score)),
          dimensions: Object.fromEntries(Object.keys(weights).map((dimension) =>
            [dimension, mean(scored.map((row) => row.dimensions[dimension]))])),
          verdicts: Object.fromEntries([...verdicts, "needs_review", "no_result"].map((status) =>
            [status, subset.filter((row) => row.reviewStatus === status).length])),
        });
      }
    }
  }
  const candidate = rows.filter((row) => row.strategy === "candidate");
  const paired = new Map();
  for (const row of rows) {
    const pair = paired.get(row.caseId) ?? {};
    pair[row.strategy] = row;
    paired.set(row.caseId, pair);
  }
  const allPairs = [...paired.values()];
  const holdout = allPairs.filter((pair) => pair.candidate?.split === "holdout");
  function compare(subset) {
    const scored = subset.filter((pair) => pair.baseline?.score !== undefined && pair.candidate?.score !== undefined);
    const deltas = scored.map((pair) => pair.candidate.score - pair.baseline.score);
    return {
      paired: subset.length, scoredPairs: scored.length,
      meanPairedDelta: mean(deltas),
      improved: deltas.filter((delta) => delta > 0).length,
      unchanged: deltas.filter((delta) => delta === 0).length,
      worsened: deltas.filter((delta) => delta < 0).length,
      minDelta: deltas.length ? Math.min(...deltas) : null,
      maxDelta: deltas.length ? Math.max(...deltas) : null,
      largeRatingDisagreements: scored.filter(({ baseline, candidate }) =>
        Math.max(baseline.maxRatingDisagreement, candidate.maxRatingDisagreement) >= 2).length,
    };
  }
  const cells = [
    ["development", "de->sw", 29], ["development", "sw->de", 35],
    ["holdout", "de->sw", 9], ["holdout", "sw->de", 15],
  ].map(([split, direction, expected]) => ({
    split, direction, expected, ...compare(allPairs.filter(({ candidate }) =>
      candidate?.split === split && candidate.direction === direction)),
  }));
  const holdoutComparison = compare(holdout);
  const modelMismatches = [...paired.entries()].filter(([, pair]) =>
    !pair.baseline?.providerModel || pair.baseline.providerModel !== pair.candidate?.providerModel).map(([id]) => id);
  const providerModels = [...new Set(rows.map((row) => row.providerModel).filter(Boolean))];
  const technicalComparisons = ["development", "holdout"].map((split) => {
    const p90 = (strategy) => groups.find((group) =>
      group.strategy === strategy && group.key === "split" && group.value === split)?.latencyMs?.p90;
    const baselineP90Ms = p90("baseline");
    const candidateP90Ms = p90("candidate");
    return { split, baselineP90Ms, candidateP90Ms,
      pass: candidateP90Ms <= baselineP90Ms * 1.25 + 250 };
  });
  const technicalPass = run.complete === true && run.fullHoldout === true && run.split === "all" &&
    rows.length === 176 && allPairs.length === 88 && modelMismatches.length === 0 && providerModels.length === 1 &&
    providerModels.every((model) => model === run.requestedModel || model.startsWith(run.requestedModel + "-")) &&
    rows.every((row) => row.outcome === "completed" && row.providerStatus === "completed" &&
      row.responseId && row.usage && Number.isFinite(row.usage.inputTokens) && Number.isFinite(row.usage.outputTokens) &&
      Number.isFinite(row.elapsedMs) && !row.reservationExceeded) &&
    new Set(rows.map((row) => row.responseId)).size === 176 &&
    allPairs.every(({ candidate, baseline }) => candidate?.split === baseline?.split && candidate?.direction === baseline?.direction);
  const qualityPass = Boolean(run.referenceReviewHash) && cells.every((cell) =>
    cell.paired === cell.expected && cell.scoredPairs === cell.expected && cell.meanPairedDelta >= 0) &&
    holdoutComparison.meanPairedDelta >= 2 &&
    candidate.every((row) => row.factsConfirmed && ["correct", "acceptable_variant", "minor"].includes(row.reviewStatus));
  return {
    provenance: {
      runId: run.runId, corpus: run.corpus, corpusHash: run.corpusHash, planHash: run.planHash,
      requestedModel: run.requestedModel, referenceReviewHash: run.referenceReviewHash,
      reviewers: [first.reviewer, second.reviewer],
    },
    groups,
    development: compare(allPairs.filter((pair) => pair.candidate?.split === "development")),
    holdout: holdoutComparison,
    cells,
    technicalComparisons,
    criticalGate: {
      majorSlots: candidate.filter((row) => row.reviewStatus === "major").map((row) => row.slot),
      modelMismatches,
      providerModels,
      criticalSlots: candidate.filter((row) => row.reviewStatus === "critical").map((row) => row.slot),
      unresolvedSlots: rows.filter((row) => row.score === undefined).map((row) => row.slot),
      technicalPass,
      qualityPass,
      eligibleForReleaseReview: technicalPass && qualityPass && technicalComparisons.every(({ pass }) => pass),
    },
    rows,
  };
}

function mean(values) {
  return values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;
}

export function technicalMetrics(rows) {
  const succeeded = rows.filter((row) => row.outcome === "completed");
  const usage = rows.filter((row) => row.usage != null);
  const total = (select) => usage.length ? usage.reduce((sum, row) => sum + select(row), 0) : null;
  return {
    attempts: rows.length, completed: succeeded.length,
    failureRate: rows.length ? 1 - succeeded.length / rows.length : null,
    outcomes: Object.fromEntries([...new Set(rows.map((row) => row.outcome))]
      .map((outcome) => [outcome, rows.filter((row) => row.outcome === outcome).length])),
    requestEvidence: Object.fromEntries(["not_dispatched", "unconfirmed", "http_response_received", "unrecorded"]
      .map((evidence) => [evidence, rows.filter((row) => (row.requestEvidence ?? "unrecorded") === evidence).length])),
    timeouts: rows.filter((row) => row.outcome === "timeout").length,
    latencyMs: timing(succeeded.map((row) => row.elapsedMs)),
    attemptLatencyMs: timing(rows.map((row) => row.elapsedMs)),
    usageCoverage: usage.length,
    inputTokens: total((row) => row.usage.inputTokens),
    outputTokens: total((row) => row.usage.outputTokens),
    cachedInputTokens: total((row) => row.usage.cachedInputTokens),
    estimatedUsd: total((row) => row.estimatedUsd),
    observedBilledUsd: null,
  };
}
