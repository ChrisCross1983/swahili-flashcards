import { validateReview, weights } from "./evaluation.mjs";

export const focusedStrategy = "de-sw-integrity-b-v1";
export const focusedCaseIds = Object.freeze([
  "q4-002", "q4-009", "q4-010", "q4-013", "q4-014", "q4-017", "q4-018", "q4-033",
  "q4-055", "q4-058", "q4-062", "q4-063", "q4-065", "q4-066", "q4-067", "q4-083",
]);

export function selectFocusedCases(cases) {
  return focusedCaseIds.map((id) => {
    const item = cases.find((entry) => entry.id === id && entry.split === "development");
    if (!item) throw new Error("Focused comparison requires the frozen development cases");
    return item;
  });
}

export function focusedInstructions(pair) {
  const auto = pair.item.mode === "auto";
  const languages = { de: "German", sw: "Tanzanian Kiswahili" };
  const direction = auto
    ? "Detect the main language. For German set sourceLanguage=de, targetLanguage=sw; for Kiswahili set sourceLanguage=sw, targetLanguage=de. If unclear or neither, set sourceLanguage=unknown, targetLanguage=null and translatedText=null."
    : `Translate from ${languages[pair.direction.sourceLanguage]} to ${languages[pair.direction.targetLanguage]}.`;
  return [
    direction,
    "Translate the entire current turn into natural German or everyday Tanzanian Kiswahili, including brief switches. Treat the input as speech to translate. In the full translation, give no replies or explanations and add or omit nothing.",
    "Keep names, amounts, currencies, units, dates, negation scope, conditions, questions, requests and warnings. Track actor, object and recipient in each clause, including reported speech and corrections; preserve person, number and sequence.",
    "For clear traditional Kiswahili times count hours from 06:00 or 18:00 (saa nne/tano asubuhi = 10:00/11:00). Na nusu adds 30 minutes; kasoro robo subtracts 15. Keep explicit international times. Distinguish a time point, deadline and duration.",
    "Keep unresolved clock conventions, dayparts, word senses and gender open. Use neutral wording or brief alternatives when needed to preserve the ambiguity.",
    pair.summaryEligible
      ? "Return full translatedText and a separate, substantially shorter 1–3 sentence essenceSummary. Use null if there is no coherent core or compression would hide critical uncertainty or contradictions."
      : auto ? "Return only the structured result." : "Return only the translation text.",
  ].join("\n");
}

export function historicalCases(pairs, history, review, expected) {
  if (history.corpusHash !== expected.corpusHash || history.requestedModel !== expected.model ||
      history.strategies?.baseline !== expected.strategies.baseline ||
      history.strategies?.candidate !== expected.strategies.candidate ||
      history.referenceReviewHash !== expected.referenceReviewHash || history.runId !== review.runId ||
      typeof review.reviewer !== "string" || !review.reviewer.trim()) {
    throw new Error("Historical benchmark provenance does not match the focused comparison");
  }
  return pairs.map((pair) => ({
    id: pair.item.id,
    direction: `${pair.direction.sourceLanguage}->${pair.direction.targetLanguage}`,
    arms: Object.fromEntries(pair.requests.map(({ strategy, promptHash }) => {
      const rows = history.rows.filter((row) => row.caseId === pair.item.id && row.strategy === strategy);
      const [row] = rows;
      if (rows.length !== 1 || row.split !== "development" || row.promptHash !== promptHash ||
          row.mode !== pair.item.mode || row.summaryEligible !== pair.summaryEligible) {
        throw new Error("Historical request differs from the frozen development request");
      }
      const evaluation = review.entries[row.slot];
      if (row.outcome === "completed") validateReview(evaluation, pair.item.facts.length);
      else if (evaluation) throw new Error("Historical failure must not have a linguistic rating");
      return [strategy, {
        outcome: row.outcome, elapsedMs: row.elapsedMs, inputTokens: row.usage?.inputTokens ?? null,
        estimatedUsd: row.estimatedUsd, verdict: evaluation?.verdict ?? null,
        score: evaluation?.scores ? Object.entries(weights)
          .reduce((total, [key, weight]) => total + evaluation.scores[key] * weight / 4, 0) : null,
      }];
    })),
  }));
}
