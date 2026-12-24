import { transcriptEdits } from "../../src/lib/translator/transcriptEdits.ts";
import { analyzeTranscriptAnomaly } from "../../src/lib/translator/transcriptAnomaly.ts";
import { requireValid } from "./import.mjs";

export const referenceSchema = "translator-stt-reference-v1";
export const scoringVersion = "translator-stt-score-v1";
export const maxTranscriptLength = 4000;
const languages = ["de", "sw", "unknown"];
const referenceStatuses = ["draft", "confirmed", "uncertain"];
const speakers = ["native", "non-native", "unknown"];
const environments = ["quiet", "fan", "street", "other", "unknown"];
const factKinds = ["number", "money", "quantity", "time", "name", "place", "negation"];
const dimensions = ["language", "speaker", "environment", "environmentDetail", "device", "pronunciation",
  "register", "pace", "distance", "voiceLevel", "corpusSplit"];

export function emptyReference({ sampleId, audioSha256 }) {
  return { sampleId, audioSha256, referenceVersion: 1, text: "", status: "draft", language: "unknown",
    speaker: "unknown", speakerId: "unknown", environment: "unknown", environmentDetail: "unknown",
    device: "unknown", facts: [],
    pronunciation: [], register: "unknown", pace: "unknown", distance: "unknown", voiceLevel: "unknown",
    corpusSplit: "exploration" };
}

function shortText(value, maxLength) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= maxLength;
}

function validFact(fact, language) {
  return fact && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(fact.id) && factKinds.includes(fact.kind) &&
    referenceStatuses.includes(fact.status) && shortText(fact.evidence, 256) &&
    Array.isArray(fact.accepted) && fact.accepted.length <= 20 &&
    (fact.status !== "confirmed" || (fact.accepted.length > 0 && language !== "unknown")) &&
    fact.accepted.every((phrase) => shortText(phrase, 256) && Boolean(normalize(phrase, language)));
}

export function validateReferences(data) {
  requireValid(data?.schema === referenceSchema && Array.isArray(data.references) &&
    data.references.length <= 256, "reference_schema");
  const entries = new Map();
  for (const ref of data.references) {
    requireValid(ref && /^[a-f0-9]{32}$/.test(ref.sampleId) && !entries.has(ref.sampleId) &&
      /^[a-f0-9]{64}$/.test(ref.audioSha256) && Number.isSafeInteger(ref.referenceVersion) &&
      ref.referenceVersion > 0 && referenceStatuses.includes(ref.status) && languages.includes(ref.language) &&
      typeof ref.text === "string" && ref.text.length <= maxTranscriptLength &&
      (ref.status !== "confirmed" || (ref.language !== "unknown" && Boolean(normalize(ref.text, ref.language)))) &&
      speakers.includes(ref.speaker) && environments.includes(ref.environment) &&
      typeof ref.speakerId === "string" && /^[a-zA-Z0-9_-]{1,48}$/.test(ref.speakerId) &&
      ["environmentDetail", "device", "register", "pace", "distance", "voiceLevel"].every((key) => shortText(ref[key], 96)) &&
      ["exploration", "validation"].includes(ref.corpusSplit) && Array.isArray(ref.pronunciation) &&
      ref.pronunciation.length <= 20 && ref.pronunciation.every((tag) => shortText(tag, 96)) &&
      Array.isArray(ref.facts) && ref.facts.length <= 40 &&
      ref.facts.every((fact) => validFact(fact, ref.language)) &&
      new Set(ref.facts.map(({ id }) => id)).size === ref.facts.length, "reference_entry");
    entries.set(ref.sampleId, ref);
  }
  return entries;
}

export function normalize(text, language) {
  return text.normalize("NFC").toLocaleLowerCase(language === "de" ? "de" : "sw")
    .replace(/[’ʼ]/gu, "'")
    // Keep numeric signs, separators, ranges, and units. Do not equate different numbers.
    .match(/[+\-−]?\p{N}+(?:[.,:/\-–]\p{N}+)*(?:[%‰])?|[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*|[€$£%‰°+−]/gu)
    ?.join(" ") ?? "";
}

function factForm(text, language) {
  const normalized = normalize(text, language);
  const grouping = language === "de"
    ? /(?<![\p{L}\p{N}.,:/])([+-]?\d{1,3}(?:\.\d{3})+)(?=(?:,\d+)?(?:\s|$))/gu
    : /(?<![\p{L}\p{N}.,:/])([+-]?\d{1,3}(?:,\d{3})+)(?=(?:\.\d+)?(?:\s|$))/gu;
  return normalized.replace(grouping, (number) => number.replaceAll(language === "de" ? "." : ",", ""));
}

export function scoreResult(ref, result, reviews = {}) {
  const success = result.outcome === "completed";
  const hypothesis = success ? normalize(result.transcript, ref.language) : null;
  const reference = ref.status === "confirmed" ? normalize(ref.text, ref.language) : null;
  const words = reference && hypothesis !== null
    ? transcriptEdits(reference.split(" "), hypothesis ? hypothesis.split(" ") : []) : null;
  const refChars = reference ? Array.from(reference.replaceAll(" ", "")) : [];
  const chars = words ? transcriptEdits(refChars, Array.from(hypothesis.replaceAll(" ", ""))) : null;
  const facts = ref.status === "uncertain" ? [] : ref.facts.filter(({ status }) => status === "confirmed")
    .map(({ id, kind, accepted }) => {
      const form = success ? ` ${factForm(result.transcript, ref.language)} ` : "";
      const lexicalMatch = success && accepted.some((phrase) => form.includes(` ${factForm(phrase, ref.language)} `));
      return { id, kind, lexicalMatch, verdict: success ? (Object.hasOwn(reviews, id) ? reviews[id] : "needs_review") : "no_result" };
    });
  const anomaly = success ? analyzeTranscriptAnomaly({ transcript: result.transcript, autoMode: true }) : null;
  return {
    normalizedReference: reference, normalizedHypothesis: hypothesis, facts,
    words, referenceWords: reference ? reference.split(" ").length : null,
    chars, referenceChars: reference ? refChars.length : null,
    wer: words ? words.distance / reference.split(" ").length : null,
    cer: chars ? chars.distance / refChars.length : null,
    exact: reference ? (success ? reference === hypothesis : false) : null,
    repetition: anomaly ? { repeatedPhrase: anomaly.transcriptRepeatedPhraseDetected,
      longestTokenRun: anomaly.transcriptMaxRepeatedTokenRun, reason: anomaly.transcriptAnomalyReason } : null,
  };
}

function sum(items, field) {
  return items.reduce((total, item) => total + item[field], 0);
}

export function timing(values) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return { count: values.length,
    median: (sorted[Math.floor((values.length - 1) / 2)] + sorted[Math.floor(values.length / 2)]) / 2,
    p90: sorted[Math.ceil(sorted.length * 0.9) - 1] };
}

export function summarize(rows) {
  const n = rows.length;
  const scored = rows.filter(({ score }) => score.words);
  const completed = rows.filter(({ outcome }) => outcome === "completed").length;
  const confirmed = rows.filter(({ score }) => score.normalizedReference !== null).length;
  const facts = rows.flatMap(({ score }) => score.facts);
  const counted = Object.fromEntries(["correct", "incorrect", "needs_review", "no_result"]
    .map((verdict) => [verdict, facts.filter((fact) => fact.verdict === verdict).length]));
  const costs = rows.filter(({ costUsd }) => costUsd != null);
  const costUsd = costs.length ? sum(costs, "costUsd") : null;
  const minutes = sum(costs, "durationMs") / 60_000;
  return { n, confirmed, completed, scored: scored.length, failures: n - completed,
    failureRate: n ? (n - completed) / n : null, timeouts: rows.filter(({ outcome }) => outcome === "timeout").length,
    wer: scored.length ? sum(scored.map(({ score }) => score.words), "distance") /
      sum(scored.map(({ score }) => score), "referenceWords") : null,
    cer: scored.length ? sum(scored.map(({ score }) => score.chars), "distance") /
      sum(scored.map(({ score }) => score), "referenceChars") : null,
    exactRate: confirmed ? rows.filter(({ score }) => score.exact === true).length / confirmed : null,
    timeoutRate: n ? rows.filter(({ outcome }) => outcome === "timeout").length / n : null,
    repetitionFlags: rows.filter(({ score }) => score.repetition?.repeatedPhrase ||
      score.repetition?.reason === "extreme_token_repetition").length,
    wordEdits: Object.fromEntries(["deletions", "substitutions", "insertions"]
      .map((key) => [key, sum(scored.map(({ score }) => score.words), key)])),
    factKinds: Object.fromEntries(factKinds.map((kind) => [kind,
      Object.fromEntries(Object.keys(counted).map((verdict) => [verdict,
        facts.filter((fact) => fact.kind === kind && fact.verdict === verdict).length]))])),
    attemptElapsedMs: timing(rows.map(({ elapsedMs }) => elapsedMs).filter(Number.isFinite)),
    facts: counted,
    timings: Object.fromEntries(["requestMs", "transcriptionMs", "finalizationMs", "commitAckMs", "replayMs", "firstDeltaMs"]
      .map((key) => [key, timing(rows.filter((row) => row.outcome === "completed" &&
        Number.isFinite(row.timing?.[key])).map((row) => row.timing[key]))])),
    costUsd, costCoverage: costs.length, perAudioMinuteUsd: minutes ? costUsd / minutes : null,
    perSuccessfulUsd: completed && costs.length === n ? costUsd / completed : null,
    perRecordingUsd: costs.length === n && n ? costUsd / n : null,
  };
}

export function reportGroups(rows, candidates) {
  const groups = [];
  for (const [dimension, key] of [["all", null], ...dimensions.map((name) => [name, name])]) {
    const valuesFor = (row) => {
      const value = key ? row.reference[key] : "all";
      return Array.isArray(value) ? (value.length ? [...new Set(value)] : ["unknown"]) : [value];
    };
    const values = new Set(rows.flatMap(valuesFor));
    for (const value of values) {
      for (const candidate of candidates) {
        const subset = rows.filter((row) => row.candidate === candidate && valuesFor(row).includes(value));
        if (subset.length) groups.push({ dimension, value, candidate, ...summarize(subset) });
      }
    }
  }
  return groups;
}
