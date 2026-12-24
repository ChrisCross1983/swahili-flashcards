import { describe, expect, it, vi } from "vitest";
import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import corpus from "../../../../../scripts/translator-text/corpus.v1.json";
import { checkpoint } from "../../../../../scripts/translator-text/checkpoint.mjs";
import { checkClock, scoreRun, validateCorpus } from "../../../../../scripts/translator-text/evaluation.mjs";
import { createProviderExecutor, planFocusedDevelopment, planPairs, resolveBenchmarkKey, runPairs, verifyLocalRequests } from "../../../../../scripts/translator-text/run.mjs";
import { focusedCaseIds, focusedInstructions } from "../../../../../scripts/translator-text/focused-development.mjs";
import type { createOpenAITranslatorGateway } from "../openai";

const cases = validateCorpus(corpus);
const rates = { input: 1, output: 2 };

describe("Q4 text benchmark", () => {
  it("freezes unique cases and separates held-out and deliberately noisy cases", () => {
    expect(cases).toHaveLength(88);
    expect(new Set(cases.map((item: { source: string }) => item.source)).size).toBe(88);
    const holdout = planPairs(cases, "holdout", 176);
    expect(holdout).toHaveLength(24);
    expect(holdout.every((pair) => pair.item.split === "holdout")).toBe(true);
    expect(new Set(holdout.map((pair) => pair.direction.sourceLanguage))).toEqual(new Set(["sw", "de"]));
    expect(holdout.some((pair) => pair.summaryEligible)).toBe(true);
    const development = planPairs(cases, "development", 176);
    expect(new Set([...development, ...holdout].map((pair) =>
      `${pair.item.mode}:${pair.summaryEligible}`))).toEqual(
      new Set(["fixed:false", "auto:false", "fixed:true", "auto:true"]),
    );
    expect(holdout.some((pair) => pair.item.category === "noisy")).toBe(true);
    expect(corpus.cases.filter((item) => item.category === "ambiguity")
      .every((item) => item.referenceStatus === "needs_regional_review")).toBe(true);
    expect(() => validateCorpus({ ...corpus, cases: [...cases, cases[0]] })).toThrow();
  });

  it("flags the field-observed wrong time and preserves evidence of competing values", () => {
    const item = corpus.cases[1];
    expect(checkClock(item, "Wir treffen uns um vier Uhr morgens.")).toMatchObject({
      expected: false, knownWrong: true,
    });
    expect(checkClock(item, "Wir treffen uns um zehn Uhr morgens.")).toMatchObject({
      expected: true, knownWrong: false,
    });
    expect(checkClock(item, "Nicht um 04:00, sondern um 10:00.")).toMatchObject({
      expected: true, knownWrong: true,
    });
    expect(checkClock(item, "Wir sehen uns vormittags.")).toMatchObject({
      expected: false, knownWrong: false,
    });
  });

  it("keeps explicit international-time checks advisory and leaves unresolved relations to reviewers", () => {
    const explicit = corpus.cases.find((item) => item.id === "q4-010")!;
    expect(checkClock(explicit, "Der Zeitplan zeigt 16:00.")).toMatchObject({ expected: false, knownWrong: true });
    expect(checkClock(explicit, "Im 24-Stunden-Format steht 10:00.")).toMatchObject({ expected: true, knownWrong: false });
    const relationship = corpus.cases.find((item) => item.id === "q4-009")!;
    expect(checkClock(relationship, "Warte hier bis 09:45 auf mich.")).toBeNull();
    const ambiguous = corpus.cases.find((item) => item.id === "q4-065")!;
    expect(checkClock(ambiguous, "Tutakutana saa moja jioni.")).toBeNull();
  });

  it("plans only one compact B request per selected development case", () => {
    const { planned, historical } = planFocusedDevelopment(cases);
    expect(planned.map(({ item }) => item.id)).toEqual(focusedCaseIds);
    expect(planned).toHaveLength(16);
    expect(planned.every(({ item }) => item.split === "development")).toBe(true);
    expect(new Set(planned.map(({ direction }) => direction.sourceLanguage))).toEqual(new Set(["de", "sw"]));
    expect(() => planFocusedDevelopment(cases.filter((item: { id: string }) => item.id !== "q4-062"))).toThrow();
    for (const [index, pair] of planned.entries()) {
      expect(pair.requests).toHaveLength(1);
      expect(pair.requests[0].strategy).toBe("candidateB");
      const { requests: oldRequests, ...oldPair } = historical[index];
      expect(pair).toMatchObject(oldPair);
      expect(pair.requests[0].outputLimit).toBe(oldRequests[0].outputLimit);
      expect(pair.requests[0].inputBytes).toBeLessThan(oldRequests.find((request) => request.strategy === "candidate")!.inputBytes);
    }
    const prompt = focusedInstructions(planned[0]);
    for (const rule of ["06:00 or 18:00", "10:00/11:00", "time point, deadline and duration",
      "actor, object and recipient", "preserve person, number and sequence", "dayparts, word senses and gender open"]) {
      expect(prompt).toContain(rule);
    }
  });

  it("verifies the focused request formats offline and accounts for its single-request journal", async () => {
    const { planned } = planFocusedDevelopment(cases);
    const externalFetch = vi.fn();
    vi.stubGlobal("fetch", externalFetch);
    try {
      await expect(verifyLocalRequests(planned, { rates, timeoutMs: 1000 }, "offline-test")).resolves.toBe(6);
      expect(externalFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
    const execute = vi.fn(async () => ({ outcome: "completed", translatedText: "Test" }));
    const refused = await runPairs(planned, { rates, budgetUsd: 0.001 }, execute);
    expect(refused).toMatchObject({ stopReason: "estimated_budget", complete: false });
    expect(execute).not.toHaveBeenCalled();
    const run = await runPairs(planned, { rates, budgetUsd: 0.50 }, execute);
    expect(execute).toHaveBeenCalledTimes(16);
    expect(run).toMatchObject({ complete: true, stopReason: null });
  });

  it("reserves a complete pair before dispatch and uses the same turn with distinct prompts", async () => {
    const [pair] = planPairs(cases, "holdout", 2);
    const execute = vi.fn(async (pairInput: ReturnType<typeof planPairs>[number]) => ({
      outcome: "completed", translatedText: pairInput.item.source, providerModel: "stub",
      elapsedMs: 40, usage: null, estimatedUsd: null,
    }));
    const rejected = await runPairs([pair], { rates, budgetUsd: 0.001 }, execute);
    expect(rejected).toMatchObject({ complete: false, stopReason: "estimated_budget", rows: [] });
    expect(execute).not.toHaveBeenCalled();
    const run = await runPairs([pair], { rates, budgetUsd: 1 }, execute);
    expect(execute).toHaveBeenCalledTimes(2);
    expect(execute.mock.calls[0][0]).toEqual(execute.mock.calls[1][0]);
    expect(run.complete).toBe(true);
    expect(run.rows[0].promptHash).not.toBe(run.rows[1].promptHash);
    expect(Object.values(run.entries).every((entry) => !("strategy" in entry))).toBe(true);
  });

  it("blocks critical errors despite perfect ratings and requires two matching reviews", async () => {
    const pairs = planPairs(cases, "all", 176);
    const run = await runPairs(pairs, { rates, budgetUsd: 10 }, async (_pair: unknown, _request: unknown, _config: unknown, index: number) => ({
      outcome: "completed", translatedText: "Synthetische Ausgabe", elapsedMs: 40,
      providerStatus: "completed", providerModel: "gpt-5.6-terra-test", responseId: `resp_${index}`,
      usage: { inputTokens: 350, outputTokens: 20, cachedInputTokens: 0 },
    }));
    const report = { ...run, split: "all", fullHoldout: true, requestedModel: "gpt-5.6-terra", referenceReviewHash: "stub" };
    const entries = Object.fromEntries(run.rows.map((row) => [row.slot, {
      verdict: "correct", facts: Array(row.factCount).fill("correct"),
      scores: { meaning: 4, criticalFacts: 4, completeness: 4, naturalness: row.strategy === "candidate" ? 4 : 3, regional: 4 },
    }]));
    const first = { runId: run.runId, reviewer: "eins", entries };
    const second = { ...first, reviewer: "zwei" };
    expect(scoreRun(report, first, second).criticalGate.eligibleForReleaseReview).toBe(true);
    const candidate = run.rows.find((row) => row.strategy === "candidate")!;
    const critical = {
      ...second, entries: {
        ...entries, [candidate.slot]: {
          ...entries[candidate.slot], verdict: "critical", note: "Uhrzeit falsch",
        },
      },
    };
    expect(scoreRun(report, first, critical).criticalGate).toMatchObject({
      eligibleForReleaseReview: false, criticalSlots: [candidate.slot],
    });
    expect(scoreRun(report, first, { ...second, entries: {} }).criticalGate.eligibleForReleaseReview).toBe(false);
    const slower = { ...report, rows: report.rows.map((row) =>
      row.strategy === "candidate" ? { ...row, elapsedMs: 301 } : row) };
    expect(scoreRun(slower, first, second).criticalGate.eligibleForReleaseReview).toBe(false);
    expect(() => scoreRun(report, first, first)).toThrow();
  });

  it("resumes recorded attempts and never redispatches an uncertain attempt", async () => {
    const directory = await mkdtemp(join(tmpdir(), "translator-text-test-"));
    try {
      const [pair] = planPairs(cases, "holdout", 2);
      const config = { rates, budgetUsd: 1 };
      const first = vi.fn(async () => ({ outcome: "completed", translatedText: "Test" }));
      const attempt = await checkpoint(directory, first)(pair, pair.requests[0], config, 0);
      const aborted = new AbortController();
      aborted.abort();
      await expect(checkpoint(directory, first, aborted.signal)(pair, pair.requests[1], config, 1)).rejects.toThrow();
      const interrupted = vi.fn(async () => { throw new Error("Simulierter Abbruch nach Dispatch"); });
      expect(await checkpoint(directory, interrupted)(pair, pair.requests[0], config, 0)).toEqual(attempt);
      await expect(checkpoint(directory, interrupted)(pair, pair.requests[1], config, 1)).rejects.toThrow("Simulierter Abbruch");
      await expect(checkpoint(directory, first)(pair, pair.requests[1], config, 1)).rejects.toThrow("Uncertain provider dispatch");
      await unlink(join(directory, "attempt-1.json"));
      await expect(checkpoint(directory, first)(pair, pair.requests[0], config, 0)).rejects.toThrow("Result has no matching intent");
      expect(first).toHaveBeenCalledTimes(1);
      expect(interrupted).toHaveBeenCalledTimes(1);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("records a provider timeout when the request signal expires", async () => {
    const [pair] = planPairs(cases, "holdout", 2);
    const createGateway = vi.fn<typeof createOpenAITranslatorGateway>((_key, options) => ({
      transcribe: vi.fn(),
      autoTranslate: vi.fn(),
      translate: () => new Promise<string>((_resolve, reject) => {
        const signal = options?.signal;
        if (!signal) throw new Error("Missing test abort signal");
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      }),
    }));
    const execute = createProviderExecutor("offline-test", { createGateway });
    const result = await execute(pair, pair.requests[0], { rates, timeoutMs: 10 });
    expect(result).toMatchObject({ outcome: "timeout", usage: null, estimatedUsd: null,
      requestEvidence: "not_dispatched", failure: { category: "timeout", httpStatus: null } });
    expect(createGateway).toHaveBeenCalledTimes(1);
  });

  it("reaches the SDK through the real journal and stops on the first HTTP authentication failure", async () => {
    const directory = await mkdtemp(join(tmpdir(), "translator-text-http-"));
    try {
      const pairs = planPairs(cases, "all", 176);
      const fetchImpl = vi.fn<typeof fetch>(async (input) => {
        expect(String(input)).toBe("https://api.openai.com/v1/responses");
        return Response.json({ error: { message: "secret-url-and-payload" } }, { status: 401 });
      });
      const execute = createProviderExecutor("offline-test", { fetchImpl });
      const config = { rates, budgetUsd: 10, timeoutMs: 1000 };
      const active = await runPairs(pairs, config, checkpoint(directory, execute));
      const resumed = await runPairs(pairs, config, checkpoint(directory, execute));
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(active).toMatchObject({ stopReason: "non_retryable_http_authentication", complete: false });
      expect(active.rows).toHaveLength(1);
      expect(active.rows[0]).toMatchObject({
        outcome: "provider_error",
        failure: { phase: "provider_response", category: "http_authentication", httpStatus: 401,
          requestEvidence: "http_response_received" },
      });
      expect(resumed.rows).toEqual(active.rows);
      expect(JSON.stringify(active)).not.toContain("secret-url-and-payload");
      expect(JSON.stringify(active)).not.toContain("offline-test");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("stops locally before fetch, or after two repeated errors with uncertain dispatch", async () => {
    const pairs = planPairs(cases, "all", 176);
    const config = { rates, budgetUsd: 10, timeoutMs: 1000 };
    const fetchImpl = vi.fn<typeof fetch>(async () => { throw new Error("sensitive transport detail"); });
    const localFailure = createProviderExecutor("offline-test", {
      fetchImpl,
      createGateway: () => { throw new Error("sensitive initialization detail"); },
    });
    const local = await runPairs(pairs, config, localFailure);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(local).toMatchObject({ complete: false, stopReason: "non_retryable_gateway_initialization" });
    expect(local.rows[0].failure).toEqual({ phase: "client_initialization", category: "gateway_initialization",
      httpStatus: null, requestEvidence: "not_dispatched" });
    const transport = await runPairs(pairs, config, createProviderExecutor("offline-test", { fetchImpl }));
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(transport).toMatchObject({ complete: false, stopReason: "repeated_transport_error" });
    expect(transport.rows[0].failure.requestEvidence).toBe("unconfirmed");
    expect(JSON.stringify([local, transport])).not.toContain("sensitive");
  });

  it("checks all SDK request shapes against an in-process stub before execution", async () => {
    const pairs = planPairs(cases, "all", 176);
    const externalFetch = vi.fn();
    vi.stubGlobal("fetch", externalFetch);
    try {
      await expect(verifyLocalRequests(pairs, { rates, timeoutMs: 1000 }, "offline-test")).resolves.toBe(12);
      expect(externalFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("loads only an explicitly selected local key and rejects unsafe runtime overrides", async () => {
    const directory = await mkdtemp(join(tmpdir(), "translator-text-env-"));
    try {
      const file = join(directory, ".env.local");
      await writeFile(file, 'OPENAI_API_KEY="offline-test"\nOPENAI_CUSTOM_HEADERS=not-imported\n');
      await expect(resolveBenchmarkKey({}, file)).resolves.toEqual({ apiKey: "offline-test", source: "env_local" });
      await expect(resolveBenchmarkKey({ OPENAI_API_KEY: "shell-key" }, file)).resolves.toMatchObject({ source: "environment" });
      await expect(resolveBenchmarkKey({})).rejects.toMatchObject({ cause: "openai_key_missing_or_invalid" });
      await expect(resolveBenchmarkKey({ OPENAI_API_KEY: "invalid\nkey" }, file))
        .rejects.toMatchObject({ cause: "openai_key_missing_or_invalid" });
      await expect(resolveBenchmarkKey({ OPENAI_API_KEY: "shell-key", OPENAI_CUSTOM_HEADERS: "secret" }))
        .rejects.toMatchObject({ cause: "provider_environment_invalid" });
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
