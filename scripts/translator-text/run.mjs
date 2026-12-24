import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, mkdir, mkdtemp, open, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { createOpenAITranslatorGateway } from "../../src/lib/translator/server/openai.ts";
import { buildAutoInterpreterPrompt, buildInterpreterPrompt } from "../../src/lib/translator/server/prompt.ts";
import { TRANSLATION_MODEL } from "../../src/lib/translator/server/models.ts";
import {
  SEMANTIC_INTEGRITY_INSTRUCTIONS, TRANSLATION_QUALITY_CONTRACT, TRANSLATION_STRATEGIES,
} from "../../src/lib/translator/server/semanticQuality.ts";
import { isEssenceSummaryEligible, validateEssenceSummary } from "../../src/lib/translator/essenceSummary.ts";
import { checkClock, scoreRun, technicalMetrics, validateCorpus } from "./evaluation.mjs";
import { checkpoint, readJson, writePrivate } from "./checkpoint.mjs";
import { focusedCaseIds, focusedInstructions, focusedStrategy, historicalCases, selectFocusedCases } from "./focused-development.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const corpusUrl = new URL("./corpus.v1.json", import.meta.url);
const hash = (text) => createHash("sha256").update(text).digest("hex");
const variants = Object.keys(TRANSLATION_STRATEGIES);
const reportVersion = "q4-text-report-v3";
const benchmarkModel = "gpt-5.6-terra";
const responseStatuses = new Set(["completed", "failed", "in_progress", "cancelled", "queued", "incomplete"]);
const frozenCorpusHash = "842a0ea21cf54c931f89445f259d32aba0529d5b39e017655d1fbf92beded391";
const referenceReviewIds = [
  "q4-004", "q4-005", "q4-036", "q4-046", "q4-053", "q4-061", "q4-062", "q4-063",
  "q4-064", "q4-065", "q4-066", "q4-067", "q4-068", "q4-070", "q4-074", "q4-079",
];

export function instructionsFor(strategy, baseline, pair) {
  if (strategy === "candidateB") return focusedInstructions(pair);
  return strategy === "candidate"
    ? baseline.replace("Preserve names, numbers, dates, prices, times, addresses, and factual details exactly.",
      "Preserve names, numbers, dates, prices, times, addresses, and factual details by meaning.")
      + "\n" + SEMANTIC_INTEGRITY_INSTRUCTIONS
    : baseline;
}

function planRequest(pair, strategy, baseline) {
  const instructions = instructionsFor(strategy, baseline, pair);
  const inputBytes = Buffer.byteLength(pair.item.source + instructions, "utf8");
  return {
    strategy, promptHash: hash(instructions), outputLimit: pair.summaryEligible ? 2400 : 1200,
    inputBytes, reservedInputTokens: inputBytes + 4096,
  };
}

/**
 * @param {typeof import("./corpus.v1.json").cases} cases
 * @param {string} split
 * @param {number} maxRequests
 */
export function planPairs(cases, split, maxRequests) {
  const selected = split === "all" ? cases : cases.filter((item) => item.split === split);
  return selected.slice(0, Math.floor(maxRequests / 2)).map((item, index) => {
    const direction = {
      sourceLanguage: item.sourceLanguage, targetLanguage: item.sourceLanguage === "sw" ? "de" : "sw",
    };
    const summaryEligible = isEssenceSummaryEligible({ text: item.source });
    const baseline = item.mode === "auto" ? buildAutoInterpreterPrompt(summaryEligible) :
      buildInterpreterPrompt(direction, summaryEligible);
    // Alternate dispatch order. Blind slot identifiers have independent randomness.
    const order = index % 2 ? [...variants].reverse() : variants;
    const pair = { item, direction, summaryEligible };
    return { ...pair, requests: order.map((strategy) => planRequest(pair, strategy, baseline)) };
  });
}

export function planFocusedDevelopment(cases) {
  const selected = selectFocusedCases(cases);
  const historical = planPairs(selected, "development", selected.length * 2);
  const planned = historical.map((pair) => ({ ...pair, requests: [planRequest(pair, "candidateB", "")] }));
  return { planned, historical };
}

export function estimateCost(input, output, rates) {
  return (input * rates.input + output * rates.output) / 1_000_000;
}

function reservation(request, rates) {
  return estimateCost(request.reservedInputTokens, request.outputLimit,
    { ...rates, input: rates.reserveInput ?? rates.input });
}

function planTotals(pairs, rates) {
  const totals = {
    plannedCases: pairs.length,
    plannedPairs: pairs.filter((pair) => pair.requests.length === 2).length,
    plannedRequests: pairs.reduce((sum, pair) => sum + pair.requests.length, 0),
    reservedInputTokens: 0, reservedOutputTokens: 0,
    expectedInputTokens: [0, 0], expectedOutputTokens: [0, 0],
    estimatedReservationUsd: rates ? 0 : null,
  };
  for (const pair of pairs) {
    const outputBytes = Buffer.byteLength(pair.item.reference, "utf8");
    for (const request of pair.requests) {
      totals.reservedInputTokens += request.reservedInputTokens;
      totals.reservedOutputTokens += request.outputLimit;
      // A planning range from UTF-8 size, with extra allowance for schemas and summaries.
      totals.expectedInputTokens[0] += Math.ceil(request.inputBytes / 4) + 32;
      totals.expectedInputTokens[1] += Math.ceil(request.inputBytes / 3) + 64 +
        (pair.item.mode === "auto" || pair.summaryEligible ? 128 : 0);
      totals.expectedOutputTokens[0] += Math.ceil(outputBytes / 4);
      totals.expectedOutputTokens[1] += Math.ceil(outputBytes / 2) + 16 + (pair.summaryEligible ? 96 : 0);
      if (rates) totals.estimatedReservationUsd += reservation(request, rates);
    }
  }
  return {
    ...totals,
    expectedUsd: rates ? totals.expectedInputTokens.map((input, i) =>
      estimateCost(input, totals.expectedOutputTokens[i], rates)) : null,
  };
}

async function translate(gateway, pair) {
  const { item, direction, summaryEligible } = pair;
  let result;
  if (item.mode === "auto") {
    result = await gateway.autoTranslate(item.source, { summaryEligible });
  } else if (summaryEligible) {
    result = await gateway.translateWithSummary(item.source, direction);
  } else {
    result = { translatedText: await gateway.translate(item.source, direction) };
  }
  const translatedText = result.translatedText?.trim() ?? "";
  if ("sourceLanguage" in result && result.sourceLanguage !== direction.sourceLanguage) {
    return { outcome: "wrong_direction", translatedText };
  }
  if (!translatedText) return { outcome: "empty_output", translatedText };
  const summaryOutcome = summaryEligible ? validateEssenceSummary({
    sourceText: item.source, translatedText, summary: result.essenceSummary ?? null,
  }).outcome : "not_eligible";
  return { outcome: "completed", translatedText, summaryOutcome };
}

export async function runPairs(pairs, config, execute, runId = randomUUID()) {
  const rows = [];
  const entries = {};
  let reservedUsd = 0;
  let stopReason = null;
  const failures = new Map();
  for (const pair of pairs) {
    const pairReservation = pair.requests.reduce((sum, request) => sum + reservation(request, config.rates), 0);
    if (reservedUsd + pairReservation > config.budgetUsd) {
      stopReason = "estimated_budget";
      break;
    }
    reservedUsd += pairReservation;
    for (const request of pair.requests) {
      const { item } = pair;
      const result = await execute(pair, request, config, rows.length);
      const { translatedText, slot = randomUUID(), ...metrics } = result;
      rows.push({
        ...metrics, slot, caseId: item.id, strategy: request.strategy, promptHash: request.promptHash,
        direction: `${item.sourceLanguage}->${pair.direction.targetLanguage}`, mode: item.mode,
        summaryEligible: pair.summaryEligible, outputLimit: request.outputLimit,
        split: item.split, category: item.category, factCount: item.facts.length,
        sourceQuality: item.category === "noisy" ? "synthetic_stt_noise" : "clean",
        clock: checkClock(item, translatedText),
      });
      entries[slot] = {
        caseId: item.id, source: item.source, sourceLanguage: item.sourceLanguage,
        reference: item.reference, referenceStatus: item.referenceStatus, facts: item.facts,
        ...(config.referenceNotes?.[item.id] ? { referenceNote: config.referenceNotes[item.id] } : {}),
        translatedText, outcome: result.outcome,
      };
      if (result.reservationExceeded) {
        stopReason = "usage_exceeded_estimate";
        break;
      }
      if (result.failure) {
        const { phase, category, httpStatus } = result.failure;
        const signature = JSON.stringify([phase, category, httpStatus]);
        const count = (failures.get(signature) ?? 0) + 1;
        failures.set(signature, count);
        if (result.failure.requestEvidence === "not_dispatched" ||
            (httpStatus >= 400 && httpStatus < 500 && httpStatus !== 408)) {
          stopReason = `non_retryable_${category}`;
        } else if (count >= 2) {
          stopReason = `repeated_${category}`;
        }
        if (stopReason) break;
      }
    }
    if (stopReason) break;
  }
  if (!stopReason && rows.some((row) => row.outcome !== "completed")) stopReason = "failed_attempts";
  return {
    runId, rows, entries, reservedUsd, stopReason,
    complete: !stopReason && rows.length === pairs.reduce((sum, pair) => sum + pair.requests.length, 0),
  };
}

function httpFailureCategory(status) {
  if (status === 401) return "http_authentication";
  if (status === 403) return "http_permission";
  if (status === 404) return "http_not_found";
  if (status === 429) return "http_rate_or_quota_limit";
  if (status >= 400 && status < 500) return "http_client_error";
  return "http_server_error";
}

// Dependencies are bound outside the journal callback. Its fourth argument is an attempt index.
export function createProviderExecutor(apiKey, { createGateway = createOpenAITranslatorGateway, fetchImpl = globalThis.fetch } = {}) {
  return (pair, request, config) => executeProvider(pair, request, config, { apiKey, createGateway, fetchImpl });
}

async function executeProvider(pair, request, config, { apiKey, createGateway, fetchImpl }) {
  const started = performance.now();
  const signal = AbortSignal.timeout(config.timeoutMs);
  let providerModel = null;
  let usage = null;
  let status = null;
  let responseId = null;
  let outcome = "provider_error";
  let translatedText = "";
  let summaryOutcome = null;
  let phase = "client_initialization";
  let requestEvidence = "not_dispatched";
  let httpStatus = null;
  let failureCategory = null;
  try {
    const gateway = createGateway(apiKey, {
      signal,
      onTranslationDispatchStarted: () => { phase = "sdk_request"; },
      benchmark: {
        fetch: async (input, init) => {
          phase = "http_request";
          requestEvidence = "unconfirmed";
          const response = await fetchImpl(input, init);
          httpStatus = response.status;
          requestEvidence = "http_response_received";
          phase = "provider_response";
          return response;
        },
        instructions: (baseline) => {
          const instructions = instructionsFor(request.strategy, baseline, pair);
          if (hash(instructions) !== request.promptHash) throw new Error("Unexpected benchmark prompt");
          return instructions;
        },
        onResponse: (response) => {
          phase = "response_validation";
          providerModel = typeof response.model === "string" && /^[\w.-]{1,120}$/.test(response.model)
            ? response.model : null;
          responseId = typeof response.id === "string" && /^resp_[\w-]{1,120}$/.test(response.id) ? response.id : null;
          status = responseStatuses.has(response.status) ? response.status : null;
          const inputTokens = response.usage?.input_tokens;
          const outputTokens = response.usage?.output_tokens;
          const cachedInputTokens = response.usage?.input_tokens_details?.cached_tokens;
          const validTokens = (value) => Number.isSafeInteger(value) && value >= 0;
          if (validTokens(inputTokens) && validTokens(outputTokens)) {
            usage = {
              inputTokens, outputTokens,
              cachedInputTokens: validTokens(cachedInputTokens) ? cachedInputTokens : null,
            };
          }
        },
      },
    });
    phase = "request_preparation";
    const result = await translate(gateway, pair);
    outcome = result.outcome;
    translatedText = result.translatedText;
    summaryOutcome = result.summaryOutcome ?? null;
  } catch {
    if (signal.aborted) {
      outcome = "timeout";
      failureCategory = "timeout";
    } else if (httpStatus >= 400) {
      failureCategory = httpFailureCategory(httpStatus);
    } else {
      failureCategory = {
        client_initialization: "gateway_initialization",
        request_preparation: "request_configuration",
        sdk_request: "sdk_request_failed",
        http_request: "transport_error",
        provider_response: "response_decode",
        response_validation: "invalid_output",
      }[phase];
    }
  }
  if (status && status !== "completed") {
    outcome = "provider_incomplete";
    failureCategory = "provider_incomplete";
  } else if (outcome === "completed" && (!status || !providerModel || !responseId || !usage)) {
    outcome = "provider_metadata_incomplete";
  }
  const reservationExceeded = Boolean(usage &&
    (usage.inputTokens > request.reservedInputTokens || usage.outputTokens > request.outputLimit));
  return {
    outcome, translatedText, summaryOutcome, elapsedMs: Math.round((performance.now() - started) * 1000) / 1000,
    providerModel, responseId, providerStatus: status ?? null, usage, reservationExceeded,
    requestEvidence,
    failure: outcome === "completed" ? null : { phase, category: failureCategory ?? outcome, httpStatus, requestEvidence },
    estimatedUsd: usage ? estimateCost(usage.inputTokens, usage.outputTokens, config.rates) : null,
  };
}

function preflightError(code) {
  return new Error("Local benchmark preflight failed", { cause: code });
}

export async function resolveBenchmarkKey(env, envLocal) {
  if (env.VERCEL || (env.OPENAI_BASE_URL && env.OPENAI_BASE_URL !== "https://api.openai.com/v1") ||
      env.OPENAI_ADMIN_KEY || env.OPENAI_CUSTOM_HEADERS ||
      [env.OPENAI_ORG_ID, env.OPENAI_PROJECT_ID].some((value) => value && !/^[!-~]{1,512}$/.test(value))) {
    throw preflightError("provider_environment_invalid");
  }
  let apiKey = env.OPENAI_API_KEY;
  let source = "environment";
  if (!apiKey && envLocal) {
    source = "env_local";
    try {
      const file = await open(envLocal, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await file.stat();
        if (!stat.isFile() || stat.size > 1024 * 1024) throw preflightError("env_local_unreadable");
        const buffer = Buffer.alloc(stat.size + 1);
        const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
        if (bytesRead !== stat.size) throw preflightError("env_local_unreadable");
        apiKey = parseEnv(buffer.toString("utf8", 0, bytesRead)).OPENAI_API_KEY;
      } finally {
        await file.close();
      }
    } catch {
      throw preflightError("env_local_unreadable");
    }
  }
  if (!apiKey || !/^[!-~]{1,512}$/.test(apiKey)) throw preflightError("openai_key_missing_or_invalid");
  if (typeof globalThis.fetch !== "function") throw preflightError("node_fetch_unavailable");
  return { apiKey, source };
}

export async function verifyLocalRequests(pairs, config, apiKey) {
  const checked = new Set();
  for (const pair of pairs) {
    for (const request of pair.requests) {
      const shape = [pair.item.mode, pair.direction.sourceLanguage, pair.summaryEligible, request.strategy].join(":");
      if (checked.has(shape)) continue;
      let intercepted = 0;
      let matches = false;
      const execute = createProviderExecutor(apiKey, {
        fetchImpl: async (input, init) => {
          intercepted++;
          const outbound = new Request(input, init);
          const payload = await outbound.json();
          const needsSchema = pair.item.mode === "auto" || pair.summaryEligible;
          matches = outbound.url === "https://api.openai.com/v1/responses" && outbound.method === "POST" &&
            outbound.headers.get("authorization") === `Bearer ${apiKey}` &&
            payload.model === TRANSLATION_MODEL && payload.input === pair.item.source &&
            typeof payload.instructions === "string" && hash(payload.instructions) === request.promptHash &&
            payload.reasoning?.effort === "none" && payload.store === false &&
            payload.max_output_tokens === request.outputLimit &&
            (needsSchema ? payload.text?.format?.type === "json_schema" && payload.text.format.strict === true : !payload.text) &&
            !("conversation" in payload || "previous_response_id" in payload);
          return new Response(null, { status: 503 });
        },
      });
      const result = await execute(pair, request, config);
      if (!matches || intercepted !== 1 || result.failure?.httpStatus !== 503) {
        throw preflightError("local_request_verification_failed");
      }
      checked.add(shape);
    }
  }
  return checked.size;
}

function number(raw, name, min, max, integer = false) {
  const value = Number(raw);
  if (!raw?.trim() || !Number.isFinite(value) || value < min || value > max ||
    (integer && !Number.isInteger(value))) throw new Error(`Invalid --${name}`);
  return value;
}

async function createRunDirectory() {
  const privateRoot = join(root, ".translator-text-benchmark");
  await mkdir(privateRoot, { recursive: true, mode: 0o700 });
  if (await realpath(privateRoot) !== join(await realpath(root), ".translator-text-benchmark")) {
    throw new Error("Benchmark artifact root must be a local directory");
  }
  const directory = await mkdtemp(join(privateRoot, "run-"));
  await chmod(directory, 0o700);
  return directory;
}

async function resumeDirectory(path) {
  const resolved = await realpath(path);
  const privateRoot = join(await realpath(root), ".translator-text-benchmark");
  if (dirname(resolved) !== privateRoot) throw new Error("Resume requires a private run directory");
  return resolved;
}

async function implementationHashes() {
  const server = "src/lib/translator/server/";
  const files = [
    "package.json", "package-lock.json", "vitest.config.ts",
    "scripts/benchmark-translator-text.mjs", "scripts/translator-text/run.mjs", "scripts/translator-stt/evaluation.mjs",
    "scripts/translator-text/checkpoint.mjs", "scripts/translator-text/evaluation.mjs", "scripts/translator-text/focused-development.mjs",
    "src/lib/translator/essenceSummary.ts", ...["models", "openai", "prompt", "semanticQuality"].map((name) =>
      server + name + ".ts"),
  ];
  return Object.fromEntries(await Promise.all(files.map(async (file) => [file, hash(await readFile(join(root, file)))])));
}

async function readReferenceReview(path, corpusHash) {
  const raw = await readFile(path, "utf8");
  const review = JSON.parse(raw);
  if (review.corpusHash !== corpusHash || typeof review.reviewer !== "string" || !review.reviewer.trim() ||
      Object.keys(review.notes ?? {}).length !== referenceReviewIds.length ||
      !referenceReviewIds.every((id) => Object.hasOwn(review.notes, id) &&
        typeof review.notes[id] === "string" && review.notes[id].trim())) {
    throw new Error("Invalid reference review for frozen corpus");
  }
  return { referenceReviewHash: hash(raw), referenceNotes: review.notes };
}

async function saveRun(directory, report, entries) {
  const write = async (name, value) => {
    const tempPath = join(directory, `.${name}-${randomUUID()}`);
    await writePrivate(tempPath, value);
    await rename(tempPath, join(directory, name));
  };
  await write("private-run.json", report);
  const sortedSlots = Object.keys(entries).sort();
  await write("blind-review.json", {
    runId: report.runId, entries: Object.fromEntries(sortedSlots.map((slot) => [slot, entries[slot]])),
  });
  await write("review-template.json", {
    runId: report.runId, reviewer: "", entries: Object.fromEntries(sortedSlots
      .filter((slot) => entries[slot].outcome === "completed").map((slot) => [slot, {
        verdict: "unclear", scores: null, facts: entries[slot].facts.map(() => "unclear"), note: "",
      }])),
  });
}

export async function main() {
  const { values } = parseArgs({ options: {
    split: { type: "string", default: "development" }, requests: { type: "string" },
    "timeout-ms": { type: "string", default: "25000" }, "budget-usd": { type: "string" },
    "input-usd-per-million": { type: "string" }, "output-usd-per-million": { type: "string" },
    "reserve-input-usd-per-million": { type: "string" }, "resume": { type: "string" },
    "reference-review": { type: "string" },
    "focused-development": { type: "boolean" }, "historical-run": { type: "string" },
    preflight: { type: "boolean" }, "use-env-local": { type: "boolean" },
    execute: { type: "boolean" }, "accept-provider-cost": { type: "boolean" },
    "score-run": { type: "string" }, "review-one": { type: "string" }, "review-two": { type: "string" },
  } });
  const focused = values["focused-development"];
  if (values["score-run"]) {
    const path = await realpath(values["score-run"]);
    const privateRoot = join(await realpath(root), ".translator-text-benchmark");
    if (!path.startsWith(privateRoot + "/") || values.execute || values.preflight || focused ||
        !values["review-one"] || !values["review-two"]) {
      throw new Error("Scoring requires a local private run and two reviews");
    }
    const [firstRaw, secondRaw] = await Promise.all([readFile(values["review-one"], "utf8"), readFile(values["review-two"], "utf8")]);
    const reviews = [JSON.parse(firstRaw), JSON.parse(secondRaw)];
    const run = await readJson(path);
    if (run.comparison === "focused_development_historical") throw preflightError("focused_development_not_release_scoring");
    const scored = scoreRun(run, ...reviews);
    Object.assign(scored.provenance, { reviewHashes: [hash(firstRaw), hash(secondRaw)] });
    const output = join(dirname(path), `scored-${randomUUID()}.json`);
    await writeFile(output, JSON.stringify(scored, null, 2) + "\n", { mode: 0o600, flag: "wx" });
    process.stdout.write(output + "\n");
    return;
  }

  const raw = await readFile(corpusUrl, "utf8");
  const corpus = JSON.parse(raw);
  const cases = validateCorpus(corpus);
  if (TRANSLATION_MODEL !== benchmarkModel) throw preflightError("unexpected_translation_model");
  if (!["development", "holdout", "all"].includes(values.split)) throw new Error("Invalid --split");
  const limit = number(values.requests ?? (focused ? String(focusedCaseIds.length) : "176"), "requests", 2, 176, true);
  if (focused && (values.split !== "development" || limit !== focusedCaseIds.length || !values["historical-run"])) {
    throw preflightError("focused_development_plan");
  }
  if (!focused && (limit % 2 || values["historical-run"])) throw new Error("Paired request limit or history option is invalid");
  const timeoutMs = number(values["timeout-ms"], "timeout-ms", 1_000, 60_000, true);
  const focusedPlan = focused ? planFocusedDevelopment(cases) : null;
  const pairs = focusedPlan?.planned ?? planPairs(cases, values.split, limit);
  const corpusHash = hash(raw);
  if (corpusHash !== frozenCorpusHash) throw new Error("Frozen corpus fingerprint changed");
  const metadata = {
    reportVersion, contract: TRANSLATION_QUALITY_CONTRACT,
    strategies: focused ? { candidateB: focusedStrategy } : TRANSLATION_STRATEGIES,
    ...(focused ? { comparison: "focused_development_historical" } : {}),
    requestedModel: TRANSLATION_MODEL, corpus: corpus.version, corpusHash,
    split: values.split, timeoutMs, context: "current_turn_only",
    fullHoldout: pairs.filter(({ item }) => item.split === "holdout").length === 24,
    nodeVersion: process.version, implementation: await implementationHashes(),
  };
  const hasRates = ["input-usd-per-million", "output-usd-per-million", "reserve-input-usd-per-million"]
    .some((key) => values[key] !== undefined);
  const rates = hasRates ? {
    input: number(values["input-usd-per-million"], "input-usd-per-million", 0.001, 1000),
    output: number(values["output-usd-per-million"], "output-usd-per-million", 0.001, 1000),
  } : null;
  if (values["reserve-input-usd-per-million"] !== undefined) {
    rates.reserveInput = number(values["reserve-input-usd-per-million"], "reserve-input-usd-per-million", rates.input, 1000);
  }
  const totals = planTotals(pairs, rates);
  const budgetUsd = values["budget-usd"] === undefined ? null :
    number(values["budget-usd"], "budget-usd", 0.001, values.split === "all" ? 6 : 100);
  const reference = values["reference-review"] ? await readReferenceReview(values["reference-review"], corpusHash) : {};
  if (focusedPlan) {
    if (!reference.referenceReviewHash) throw preflightError("focused_development_plan");
    const directory = await resumeDirectory(values["historical-run"]);
    const [historyRaw, reviewRaw, historicalScore] = await Promise.all([
      readFile(join(directory, "private-run.json")), readFile(join(directory, "imported-chatgpt-review.json")),
      readJson(join(directory, "explorative-ein-reviewer-auswertung.json")),
    ]);
    const reviewHash = hash(reviewRaw);
    const history = JSON.parse(historyRaw);
    if (historicalScore.classification !== "provisional_single_ai_reviewer" ||
        historicalScore.provenance?.runId !== history.runId || historicalScore.provenance?.reviewSha256 !== reviewHash) {
      throw preflightError("focused_development_history");
    }
    metadata.history = {
      runId: history.runId, reportHash: hash(historyRaw), reviewHash, reviewerCount: 1,
      cases: historicalCases(focusedPlan.historical, history, JSON.parse(reviewRaw), {
        corpusHash, model: TRANSLATION_MODEL, strategies: TRANSLATION_STRATEGIES, ...reference,
      }),
      expectedWithSameEstimator: Object.fromEntries(variants.map((strategy) => [
        strategy, planTotals(focusedPlan.historical.map((pair) => ({
          ...pair, requests: pair.requests.filter((request) => request.strategy === strategy),
        })), rates),
      ])),
    };
  }
  if (values.preflight && (values.execute || values.resume || values["accept-provider-cost"])) {
    throw preflightError("conflicting_modes");
  }
  if (!values.execute && !values.preflight) {
    if (values.resume) throw new Error("Resume requires authorized execution");
    if (focused) process.env.NODE_ENV = "production";
    const counts = Object.fromEntries(["development", "holdout"].map((split) =>
      [split, cases.filter((item) => item.split === split).length]));
    process.stdout.write(JSON.stringify({
      ...metadata, dryRun: true, counts, ...totals, rates, budgetUsd,
      ...(focused ? {
        selectedCases: pairs.map(({ item }) => item.id),
        checkedLocalRequestShapes: await verifyLocalRequests(pairs, { timeoutMs, rates }, "offline-focused-check"),
      } : {}),
      referenceReviewHash: reference.referenceReviewHash,
      bySplit: Object.fromEntries(["development", "holdout"].map((split) =>
        [split, planTotals(pairs.filter(({ item }) => item.split === split), rates)])),
      providerRequests: 0, budgetFits: rates && budgetUsd !== null ? totals.estimatedReservationUsd <= budgetUsd : null,
    }, null, 2) + "\n");
    return;
  }

  if ((values.execute && !values["accept-provider-cost"]) || !rates || budgetUsd === null) {
    throw preflightError("authorization_or_limits_missing");
  }
  if (totals.estimatedReservationUsd > budgetUsd) throw preflightError("planned_budget_exceeded");
  if (values.split === "all" && (pairs.length !== cases.length || !reference.referenceReviewHash ||
      !rates.reserveInput || rates.reserveInput < rates.input * 1.25)) {
    throw preflightError("full_comparison_requirements");
  }
  const recordedConfig = { timeoutMs, budgetUsd, rates, referenceReviewHash: reference.referenceReviewHash };
  const config = { ...recordedConfig, referenceNotes: reference.referenceNotes };
  const planHash = hash(JSON.stringify({ metadata, config, pairs: pairs.map(({ item, requests }) => [item.id, requests]) }));
  const resumedDirectory = values.resume ? await resumeDirectory(values.resume) : null;
  const previous = resumedDirectory ? await readJson(join(resumedDirectory, "manifest.json")) : null;
  if (previous && previous.planHash !== planHash) throw preflightError("resume_plan_mismatch");
  const { apiKey, source } = await resolveBenchmarkKey(process.env,
    values["use-env-local"] ? join(root, ".env.local") : undefined);
  process.env.NODE_ENV = "production";
  const checkedRequestShapes = await verifyLocalRequests(pairs, config, apiKey);
  const localPreflight = { checkedRequestShapes, credentialSource: source, providerRequests: 0 };
  if (values.preflight) {
    process.stdout.write(JSON.stringify({ localPreflight, requestedModel: TRANSLATION_MODEL, ...totals, budgetUsd }, null, 2) + "\n");
    return;
  }
  const directory = resumedDirectory ?? await createRunDirectory();
  const manifest = previous ?? {
    planHash, runId: randomUUID(), startedAt: new Date().toISOString(), ...metadata, ...totals, localPreflight,
  };
  if (!previous) await writePrivate(join(directory, "manifest.json"), manifest);
  const controller = new AbortController();
  const interrupt = () => controller.abort();
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", interrupt);
  process.stderr.write(`Lokaler Lauf ${directory}\n`);
  let entries, result;
  try {
    const execute = createProviderExecutor(apiKey);
    ({ entries, ...result } = await runPairs(pairs, config, checkpoint(directory, execute, controller.signal), manifest.runId));
  } finally {
    process.off("SIGINT", interrupt);
    process.off("SIGTERM", interrupt);
  }
  const metrics = Object.fromEntries(Object.keys(metadata.strategies).map((strategy) =>
    [strategy, technicalMetrics(result.rows.filter((row) => row.strategy === strategy))]));
  await saveRun(directory, { ...manifest, ...recordedConfig, ...result, metrics }, entries);
  process.stdout.write(JSON.stringify({
    directory, metrics, stopReason: result.stopReason, lastAttemptFailure: result.rows.findLast((row) => row.failure)?.failure ?? null,
  }, null, 2) + "\n");
  if (!result.complete || result.rows.some((row) => row.outcome !== "completed")) process.exitCode = 1;
}
