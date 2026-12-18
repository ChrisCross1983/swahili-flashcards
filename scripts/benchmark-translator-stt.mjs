import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, parseEnv } from "node:util";
import { BenchmarkError, importBundles, importVersion, readBoundedFile, requireValid, sha256 } from "./translator-stt/import.mjs";
import { emptyReference, referenceSchema, validateReferences } from "./translator-stt/evaluation.mjs";
import { candidates, createProvider } from "./translator-stt/providers.mjs";
import { atomicWrite, canScore, executePlan, exportReport, locked, makePlan, planTotals,
  privateDirectory, readJson, selectSamples, writeJson } from "./translator-stt/run.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const options = {
  bundle: { type: "string", multiple: true },
  workspace: { type: "string", default: "exploration" },
  models: { type: "string", default: "gpt-transcribe,gpt-4o-mini-transcribe" },
  samples: { type: "string", default: "26" },
  sample: { type: "string", multiple: true },
  split: { type: "string" },
  run: { type: "string" },
  "budget-usd": { type: "string" },
  "max-requests": { type: "string" },
  "timeout-ms": { type: "string", default: "90000" },
  parallel: { type: "string", default: "1" },
  review: { type: "boolean" },
  report: { type: "boolean" },
  "dry-run": { type: "boolean" },
  live: { type: "boolean" },
  "authorize-openai": { type: "boolean" },
  help: { type: "boolean" },
};

function integer(value, min, max) {
  requireValid(typeof value === "string" && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) &&
    Number(value) >= min && Number(value) <= max, "numeric_option");
  return Number(value);
}

function safeLabel(value) {
  requireValid(typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,62}$/.test(value), "workspace_or_run_name");
  return value;
}

function readOptions() {
  let values;
  try {
    ({ values } = parseArgs({ options, strict: true }));
  } catch {
    throw new BenchmarkError("unknown_or_missing_option");
  }
  if (values.help) return values;
  const { live, report, review } = values;
  requireValid([live, report, review, values["dry-run"]].filter(Boolean).length <= 1, "conflicting_modes");
  requireValid(Boolean(live) === Boolean(values["authorize-openai"]), "live_authorization");
  requireValid(!live || (values.run && values["max-requests"] && values["budget-usd"]), "live_limits_required");
  requireValid(!report || (values.run && !values.bundle?.length), "report_requires_run");
  requireValid(!review || values.bundle?.length, "review_requires_bundles");
  requireValid(!values.bundle || values.bundle.length <= 8, "too_many_archives");
  safeLabel(values.workspace);
  if (values.run) safeLabel(values.run);
  const modelIds = values.models.split(",");
  requireValid(new Set(modelIds).size === modelIds.length &&
    modelIds.every((candidate) => Object.hasOwn(candidates, candidate)), "unknown_or_duplicate_model");
  requireValid(!values.split || ["exploration", "validation"].includes(values.split), "unknown_split");
  requireValid(!values.sample || values.sample.every((id) => /^[a-f0-9]{32}$/.test(id)), "sample_id");
  const amount = values["budget-usd"];
  requireValid(amount === undefined || /^\d{1,4}(?:\.\d{1,6})?$/.test(amount), "budget_format");
  const budgetMicros = amount === undefined ? null : Math.round(Number(amount) * 1_000_000);
  return { ...values, modelIds, budgetMicros,
    limit: integer(values.samples, 1, 256), parallel: integer(values.parallel, 1, 4),
    timeoutMs: integer(values["timeout-ms"], 100, 300_000),
    maxRequests: values["max-requests"] === undefined ? null : integer(values["max-requests"], 1, 1536) };
}

function getApiKey() {
  let key = process.env.OPENAI_API_KEY;
  if (!key) {
    try {
      key = parseEnv(readBoundedFile(join(root, ".env.local"), 1024 * 1024).toString("utf8")).OPENAI_API_KEY;
    } catch (error) {
      if (error.code !== "ENOENT") throw new BenchmarkError("local_environment_unreadable");
    }
  }
  requireValid(typeof key === "string" && /^[!-~]{1,512}$/.test(key), "openai_key_missing_or_invalid");
  return key;
}

async function main() {
  // Avoid creating world-readable files even if the caller's umask is permissive.
  process.umask(0o077);
  const config = readOptions();
  if (config.help) {
    console.log("Usage: npm run benchmark:translator:stt -- [--bundle /path/export.zip ...] [--review | --dry-run | --live --authorize-openai | --report] [--workspace NAME] [--run NAME] [--models ID,ID] [--samples N | --sample ID ...] [--split exploration|validation] [--max-requests N] [--budget-usd USD] [--timeout-ms MS] [--parallel N]");
    return;
  }
  if (!config.bundle?.length && !config.report) {
    requireValid(!config.live, "live_requires_bundles");
    console.log(JSON.stringify({ mode: "dry-run", archives: 0, samples: 0, providerCalls: 0 }));
    return;
  }
  const store = privateDirectory(join(root, ".translator-stt-benchmark"));
  const workspace = privateDirectory(join(store, config.workspace));
  await locked(workspace, async () => {
    if (config.report) {
      const run = join(privateDirectory(join(workspace, "runs")), config.run);
      const journal = readJson(privateDirectory(run), "journal.json", null);
      requireValid(journal, "run_not_found");
      const result = exportReport(run, journal);
      console.log(JSON.stringify({ mode: "report", rows: result.rows.length, providerCalls: 0 }));
      return;
    }
    const identity = readJson(workspace, "identity.json", null) ?? { salt: randomBytes(32).toString("hex") };
    requireValid(/^[a-f0-9]{64}$/.test(identity.salt), "workspace_identity");
    writeJson(workspace, "identity.json", identity);
    const wantsPcm = !config.review && config.modelIds.some((id) => candidates[id].transport === "ws-pcm24");
    const corpus = importBundles(config.bundle, Buffer.from(identity.salt, "hex"), undefined, wantsPcm);
    const refs = validateReferences(readJson(workspace, "references.json", { schema: referenceSchema, references: [] }));
    for (const sample of corpus.samples) {
      const ref = refs.get(sample.sampleId);
      requireValid(!ref || ref.audioSha256 === sample.audioSha256, "reference_audio_mismatch");
      if (!ref) refs.set(sample.sampleId, emptyReference(sample));
    }
    const referenceIndex = [...refs.values()].sort((a, b) => a.sampleId.localeCompare(b.sampleId));
    if (config.review) {
      const audio = privateDirectory(join(workspace, "review-audio"));
      const chosen = selectSamples(corpus.samples, refs, config.limit, config.sample ?? [], config.split, false);
      for (const { sample } of chosen) atomicWrite(audio, `${sample.sampleId}.${sample.extension}`, sample.bytes);
      writeJson(workspace, "references.json", { schema: referenceSchema, references: referenceIndex });
      writeJson(workspace, "import.json", { importVersion, bundles: corpus.bundles, duplicateCount: corpus.duplicateCount,
        samples: corpus.samples.map(({ bytes, provenance, ...sample }) => ({
          ...sample, sizeBytes: bytes.length, provenance,
        })) });
      console.log(JSON.stringify({ mode: "review", archives: corpus.bundles.length, samples: corpus.samples.length,
        duplicates: corpus.duplicateCount, reviewFiles: chosen.length, providerCalls: 0 }));
      return;
    }
    const explicit = config.sample ?? [];
    const pool = explicit.length && !config.live
      ? selectSamples(corpus.samples, refs, config.limit, explicit, config.split, false).map(({ sample }) => sample)
      : corpus.samples;
    const selection = selectSamples(pool, refs, config.limit, config.live ? explicit : [], config.split, true);
    const plan = makePlan(selection, config.modelIds, {
      maxRequests: config.maxRequests, budgetMicros: config.budgetMicros, parallel: config.parallel,
      timeoutMs: config.timeoutMs, split: config.split ?? null,
      archives: corpus.bundles.map(({ archiveSha256 }) => archiveSha256).sort(),
    });
    const totals = planTotals(plan);
    if (!config.live) {
      const allSelected = selectSamples(pool, refs, config.limit, explicit, config.split, false);
      const exploration = planTotals(makePlan(allSelected, config.modelIds, plan.settings));
      const coverage = Object.fromEntries(["draft", "confirmed", "uncertain"].map((status) =>
        [status, corpus.samples.filter(({ sampleId }) => refs.get(sampleId).status === status).length]));
      const preview = { mode: "dry-run", importVersion, archives: corpus.bundles.length,
        uniqueAudio: corpus.samples.length, duplicates: corpus.duplicateCount, coverage, providerCalls: 0,
        eligibleAudio: corpus.samples.filter(({ sampleId }) => canScore(refs.get(sampleId))).length,
        hypotheticalIfReviewed: exploration, selectedEligible: totals,
        withinRequestLimit: config.maxRequests === null ? null : totals.requests <= config.maxRequests,
        withinBudget: config.budgetMicros === null ? null : totals.reserveMicros <= config.budgetMicros };
      writeJson(workspace, "dry-run.json", preview);
      console.log(JSON.stringify(preview));
      return;
    }
    requireValid(totals.requests > 0 && totals.requests <= config.maxRequests, "request_limit_or_no_eligible_samples");
    requireValid(totals.reserveMicros <= config.budgetMicros, "budget_limit");
    const runs = privateDirectory(join(workspace, "runs"));
    const directory = privateDirectory(join(runs, config.run));
    const inputHashes = new Map(corpus.samples.map((sample) => [sample.sampleId, sample]));
    for (const job of plan.jobs) {
      const sample = inputHashes.get(job.sampleId);
      requireValid(job.input.sha256 === sha256(job.transport === "upload" ? sample.bytes : sample.pcm),
        "payload_changed");
    }
    requireValid(Buffer.byteLength(JSON.stringify(plan)) <= 16 * 1024 * 1024, "plan_size");
    const stop = new AbortController();
    const interrupt = () => stop.abort();
    process.once("SIGINT", interrupt);
    try {
      const journal = await executePlan(directory, plan, corpus.samples, createProvider(getApiKey()), stop.signal);
      const result = exportReport(directory, journal);
      console.log(JSON.stringify({ mode: "live", rows: result.rows.length,
        cumulativeReservedRequests: result.attempts, completed: result.rows.filter((row) => row.outcome === "completed").length }));
      if (stop.signal.aborted) process.exitCode = 130;
      else if (result.rows.some((row) => row.outcome !== "completed")) process.exitCode = 1;
    } finally {
      process.off("SIGINT", interrupt);
    }
  });
}

main().catch((error) => {
  // Only internal error codes reach the terminal. Provider bodies and input paths stay private.
  console.error(`STT benchmark: ${error instanceof BenchmarkError ? error.message : "local_io_or_internal_error"}`);
  process.exitCode = 1;
});
