import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { privateDirectory, locked, readJson, writeJson } from "./translator-stt/run.mjs";
import { readBoundedFile } from "./translator-stt/import.mjs";
import { corpusHash, digest, estimatedPlanCost, makePlan, validateCorpus } from "./translator-tts/plan.mjs";
import { executeJobs, preflight } from "./translator-tts/run.mjs";
import { makeReviewServer } from "./translator-tts/review.mjs";
import { controls, makeAzurePlan, makeFocusedPlan, verifyFocusedReference } from "./translator-tts/focused-voice-tempo.mjs";
import { azureRegion, runAzureStudy } from "./translator-tts/azure.mjs";

const root = fileURLToPath(new URL("../.tts-comparison/", import.meta.url));
const corpusFile = new URL("./translator-tts/corpus.v1.json", import.meta.url);
const cases = validateCorpus(readFileSync(corpusFile));

function count(value, min, max) {
  if (typeof value !== "string" || !/^\d+$/.test(value) || Number(value) < min || Number(value) > max) {
    throw new Error("invalid_integer_option");
  }
  return Number(value);
}

function budget(value) {
  if (value == null) return null;
  if (!/^\d{1,2}(?:\.\d{1,6})?$/.test(value) || Number(value) <= 0 || Number(value) > 25) throw new Error("invalid_budget");
  return Number(value);
}

function localRun(name) {
  if (!/^q5-[a-z0-9][a-z0-9-]{0,47}$/.test(name ?? "")) throw new Error("invalid_local_run_name");
  return join(privateDirectory(root), name);
}

const protocolHash = digest(Buffer.concat([
  readFileSync(new URL("./translator-tts/plan.mjs", import.meta.url)),
  readFileSync(new URL("./translator-tts/run.mjs", import.meta.url)),
  readFileSync(new URL("../src/lib/translator/server/realtimeAudio.mjs", import.meta.url)),
]));

async function main() {
  const { values: opt } = parseArgs({ options: {
    stage: { type: "string", default: "model" }, run: { type: "string" },
    "reference-run": { type: "string" }, "reference-review": { type: "string" },
    "max-requests": { type: "string" }, "budget-usd": { type: "string" },
    "timeout-ms": { type: "string", default: "35000" },
    "azure-f0": { type: "boolean" },
    execute: { type: "boolean" }, "accept-provider-cost": { type: "boolean" },
    review: { type: "boolean" }, port: { type: "string", default: "4179" },
  } });
  if (opt.review) {
    if (opt.execute || opt["accept-provider-cost"]) throw new Error("conflicting_modes");
    const dir = localRun(opt.run);
    const report = readJson(dir, "report.json");
    if (!report || report.corpusHash !== corpusHash) throw new Error("review_run_not_available");
    const server = await locked(dir, () => makeReviewServer(dir, report, cases));
    const port = count(opt.port, 1024, 65535);
    server.on("error", () => { console.error("Lokaler Review-Port nicht verfügbar."); process.exitCode = 1; });
    server.listen(port, "127.0.0.1", () => console.log(`http://127.0.0.1:${port}/`));
    return;
  }
  if (Boolean(opt.execute) !== Boolean(opt["accept-provider-cost"])) throw new Error("separate_provider_cost_acceptance_required");
  const azureStage = /^azure-(sw|de)-(plan|f0)$/.exec(opt.stage);
  const azureLanguage = azureStage?.[1];
  if (azureStage?.[2] === "plan") {
    if (opt.execute) throw new Error("azure_plan_is_offline_only");
    const { jobs, characters } = makeAzurePlan(cases, azureLanguage);
    console.log(JSON.stringify({ dryRun: true, stage: opt.stage, corpusHash, region: azureRegion, providerRequests: 0,
      plannedRequests: jobs.length, characters, estimatedF0Usd: 0,
      cases: [...new Set(jobs.map((job) => job.id))], voices: [...new Set(jobs.map((job) => job.voice))],
    }, null, 2));
    return;
  }
  if (azureStage?.[2] === "f0") {
    if (!opt.execute || !opt["azure-f0"] || process.env.VERCEL) throw new Error("azure_f0_live_confirmation_required");
    const key = process.env.AZURE_SPEECH_KEY;
    if (process.env.AZURE_SPEECH_REGION !== azureRegion || !key || !/^[!-~]{16,512}$/.test(key)) {
      throw new Error("azure_local_configuration_invalid");
    }
    const reference = localRun("q5-modell-fortsetzung");
    const review = readBoundedFile(join(root, "q5b-zieltext-review.json"), 64 * 1024);
    const referenceJobs = controls(cases, azureLanguage);
    const plan = makeAzurePlan(cases, azureLanguage);
    const directory = privateDirectory(localRun(azureLanguage === "de" ? "q5-azure-de-f0" : "q5-azure-f0"));
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    process.once("SIGTERM", cancel);
    try {
      const report = await runAzureStudy(directory, reference, referenceJobs, plan,
        { protocolHash, referenceReviewHash: digest(review), language: azureLanguage }, key, controller.signal);
      console.log(JSON.stringify({ providerAttempts: report.providerAttempts, stopReason: report.stopReason,
        azure: report.azure, summary: report.summary }, null, 2));
      if (report.rows.length !== 12 || report.rows.some((row) => row.status !== "completed")) process.exitCode = 1;
    } finally {
      process.off("SIGINT", cancel);
      process.off("SIGTERM", cancel);
    }
    return;
  }
  const focused = opt.stage === "mini-voice-tempo-sw" ? makeFocusedPlan(cases) : null;
  const jobs = focused?.jobs ?? makePlan(cases, opt.stage);
  const newJobs = focused?.newJobs ?? jobs;
  const requestLimit = focused ? newJobs.length : 36;
  const maxRequests = opt["max-requests"] == null ? newJobs.length : count(opt["max-requests"], 1, requestLimit);
  const budgetUsd = budget(opt["budget-usd"]);
  const timeoutMs = count(opt["timeout-ms"], 1000, 55000);
  const referenceDirectory = opt["reference-run"] ? localRun(opt["reference-run"]) : null;
  if (focused && (!referenceDirectory || !opt["reference-review"])) throw new Error("focused_control_and_review_required");
  const reviewBytes = opt.execute || focused
    ? opt["reference-review"] && readBoundedFile(opt["reference-review"], 64 * 1024)
    : null;
  if ((opt.execute || focused) && !reviewBytes) throw new Error("live_limits_or_review_missing");
  if (reviewBytes) {
    const review = JSON.parse(reviewBytes);
    if (review.corpusHash !== corpusHash || typeof review.reviewer !== "string" || !review.reviewer.trim() ||
        !Array.isArray(review.confirmedCases) || !jobs.every((job) => review.confirmedCases.includes(job.id))) {
      throw new Error("selected_texts_require_linguistic_confirmation");
    }
  }
  if (focused) verifyFocusedReference(referenceDirectory, focused.referenceJobs, protocolHash, digest(reviewBytes));
  await preflight(jobs);
  const conservativeReservationUsd = newJobs.reduce((sum, job) => sum + job.reserveUsd, 0);
  const fits = budgetUsd == null ? null : newJobs.length <= maxRequests && conservativeReservationUsd <= budgetUsd + 1e-9;
  if (!opt.execute) {
    console.log(JSON.stringify({ dryRun: true, stage: opt.stage, corpusHash, providerRequests: 0, plannedRequests: newJobs.length,
      localPreflightRequests: jobs.length, maxRequests, budgetUsd, conservativeReservationUsd,
      expectedUsdAt150And110WordsPerMinute: estimatedPlanCost(newJobs),
      ...(focused ? { verifiedReusableClips: focused.referenceJobs.length, fitsWithReuse: fits } : { fitsWithoutReuse: fits }),
      cases: [...new Set(jobs.map((job) => job.id))],
    }, null, 2));
    return;
  }

  if (budgetUsd == null || opt["max-requests"] == null) throw new Error("live_limits_or_review_missing");
  if (focused && !fits) throw new Error("focused_plan_exceeds_budget_or_request_limit");
  const key = process.env.OPENAI_API_KEY;
  if (!key || !/^[!-~]{1,512}$/.test(key)) throw new Error("openai_key_missing_or_invalid");
  if (process.env.VERCEL) throw new Error("local_execution_required");
  const dir = privateDirectory(localRun(opt.run));
  if (referenceDirectory === dir) throw new Error("reference_run_must_differ");
  if (referenceDirectory) {
    if (!existsSync(referenceDirectory)) throw new Error("reference_run_mismatch");
    privateDirectory(referenceDirectory);
  }
  const identity = { stage: opt.stage, corpusHash, protocolHash, referenceReviewHash: digest(reviewBytes), jobs,
    maxRequests, budgetUsd, timeoutMs, referenceRun: opt["reference-run"] ?? null };
  const planHash = digest(JSON.stringify(identity));
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    const run = () => locked(dir, async () => {
      const existing = readJson(dir, "manifest.json");
      if (existing && existing.planHash !== planHash) throw new Error("resume_plan_mismatch");
      const manifest = existing ?? { ...identity, planHash, runId: randomUUID() };
      if (!existing) writeJson(dir, "manifest.json", manifest);
      const result = await executeJobs(dir, manifest, key, controller.signal, { referenceDirectory });
      writeJson(dir, "report.json", result);
      console.log(JSON.stringify({ directory: dir, providerAttempts: result.providerAttempts, reservedUsd: result.reservedUsd,
        stopReason: result.stopReason, summary: result.summary }, null, 2));
      if (result.stopReason || result.rows.some((row) => row.status !== "completed")) process.exitCode = 1;
    });
    if (focused) {
      await locked(referenceDirectory, async () => {
        verifyFocusedReference(referenceDirectory, focused.referenceJobs, protocolHash, identity.referenceReviewHash);
        await run();
      });
    } else {
      await run();
    }
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}

main().catch((error) => {
  const reason = /^[a-z][a-z0-9_]{2,80}$/.test(error.message) ? error.message : "invalid_configuration_or_local_io";
  console.error("TTS-Benchmark abgebrochen (" + reason + ").");
  process.exitCode = 1;
});
