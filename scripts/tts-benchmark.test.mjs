import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ComparisonError } from "../src/lib/translator/server/realtimeAudio.mjs";
import { writeJson } from "./translator-stt/run.mjs";
import { corpusHash, makePlan, pcmMetrics, validateCorpus, measuredCost } from "./translator-tts/plan.mjs";
import { executeJobs, preflight } from "./translator-tts/run.mjs";
import { makeReviewServer } from "./translator-tts/review.mjs";
import { makeAzurePlan, makeFocusedPlan, verifyFocusedReference } from "./translator-tts/focused-voice-tempo.mjs";

const corpus = validateCorpus(readFileSync(new URL("./translator-tts/corpus.v1.json", import.meta.url)));
const modelPlan = makePlan(corpus, "model");
const signal = new AbortController().signal;
const manifest = { runId: "test-run", stage: "model", budgetUsd: 2, timeoutMs: 1000, maxRequests: 24, jobs: modelPlan.slice(0, 2),
  corpusHash: "fixture-corpus", protocolHash: "fixture-protocol", referenceReviewHash: "fixture-review" };
const stub = (job) => ({ pcm: Buffer.from([1, 2, 3, 4]), firstAudioMs: 1, reportedModel: job.model,
  usage: { input_tokens: 100, output_tokens: 25, output_token_details: { audio_tokens: 20 } } });

async function withDir(action) {
  const dir = await mkdtemp(join(tmpdir(), "q5-tts-test-"));
  try { await action(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

test("focused Mini study keeps four archived controls and changes one factor per request", async () => {
  const { referenceJobs, newJobs, jobs } = makeFocusedPlan(corpus);
  const productSpeed = readFileSync(new URL("../src/lib/translator/speechSpeed.ts", import.meta.url), "utf8")
    .match(/export const DEFAULT_SPEECH_SPEED = (\d+(?:\.\d+)?);/)[1];
  assert.deepEqual(referenceJobs.map(({ id }) => id), ["sw-02", "sw-04", "sw-07", "sw-08"]);
  assert.equal(newJobs.length, 8);
  assert.equal(new Set(jobs.map(({ key }) => key)).size, 12);
  for (const control of referenceJobs) {
    assert.deepEqual(control, modelPlan.find(({ key }) => key === control.key));
    assert.equal(control.voice, "alloy");
    assert.equal(control.speed, 1);
    const [voice, tempo] = newJobs.filter(({ id }) => id === control.id);
    assert.deepEqual(voice, { ...control, key: voice.key, voice: "marin" });
    assert.deepEqual(tempo, { ...control, key: tempo.key, speed: Number(productSpeed) });
  }
  await preflight(jobs);
});

test("focused Mini study rejects missing or incompatible archive controls", () => withDir(async (dir) => {
  const { referenceJobs } = makeFocusedPlan(corpus);
  const provenance = { stage: "model", corpusHash, protocolHash: "fixture-protocol", referenceReviewHash: "fixture-review" };
  const verify = () => verifyFocusedReference(dir, referenceJobs, provenance.protocolHash, provenance.referenceReviewHash);
  assert.throws(verify, /reference_run_mismatch/);
  writeJson(dir, "report.json", { ...provenance, rows: [] });
  assert.throws(verify, /required_control_audio_missing/);
  const oldManifest = { ...manifest, ...provenance, jobs: referenceJobs };
  const report = await executeJobs(dir, oldManifest, "test-key", signal, { synthesize: stub });
  writeJson(dir, "report.json", { ...provenance, rows: report.rows });
  assert.doesNotThrow(verify);
  writeJson(dir, "report.json", { ...provenance, rows: report.rows.map((row) => ({ ...row, audioHash: "tampered" })) });
  assert.throws(verify, /audio_hash_mismatch/);
}));

test("offline Azure plan uses both Tanzanian voices on identical development text at default tempo", () => {
  const { jobs, characters, estimatedStandardUsd } = makeAzurePlan(corpus);
  const { referenceJobs } = makeFocusedPlan(corpus);
  assert.equal(jobs.length, 8);
  assert.equal(characters, 638);
  assert.equal(estimatedStandardUsd, 0.00957);
  for (const { id, text } of referenceJobs) {
    const variants = jobs.filter((job) => job.id === id);
    assert.deepEqual(variants.map(({ voice }) => voice), ["sw-TZ-RehemaNeural", "sw-TZ-DaudiNeural"]);
    for (const { ssml, voice } of variants) {
      assert.ok(ssml.includes(`xml:lang="sw-TZ"><voice name="${voice}">${text}</voice></speak>`));
    }
  }
});

test("German Azure plan is exactly eight default-tempo jobs including de-04", () => {
  const { jobs, characters } = makeAzurePlan(corpus, "de");
  const ids = ["de-01", "de-02", "de-03", "de-04"];
  assert.deepEqual(jobs.map(({ id }) => id), ids.flatMap((id) => [id, id]));
  assert.equal(characters, 634);
  for (const id of ids) {
    const target = corpus.find((item) => item.id === id);
    assert.equal(target.split, "development");
    const pair = jobs.filter((job) => job.id === id);
    assert.deepEqual(pair.map((job) => job.voice), ["de-DE-ConradNeural", "de-DE-KatjaNeural"]);
    assert.ok(pair.every((job) => job.ssml.includes(target.text) && !job.ssml.includes("<prosody")));
  }
});

test("frozen corpus and stages give identical texts, controlled factors and isolated confirmation", async () => {
  assert.equal(corpus.filter((c) => c.language === "sw").length, 24);
  const model = makePlan(corpus, "model");
  assert.equal(model.length, 24);
  for (let index = 0; index < model.length; index += 2) {
    assert.equal(model[index].text, model[index+1].text);
    assert.equal(model[index].instructions, model[index+1].instructions);
    assert.equal(model[index].voice, model[index+1].voice);
    assert.equal(model[index].speed, 1);
    assert.notEqual(model[index].model, model[index+1].model);
  }
  const normalKey = model.find((job) => job.id === "sw-02" && job.model.endsWith("-mini")).key;
  assert.ok(makePlan(corpus,"voice").some((job) => job.key === normalKey));
  assert.ok(makePlan(corpus,"tempo").some((job) => job.key === normalKey));
  assert.ok(makePlan(corpus,"confirmation").every((job) => corpus.find((c) => c.id === job.id).split === "confirmation"));
  await preflight(model);
  await preflight(makePlan(corpus, "tempo"));
});

test("PCM measurements report clipping and duration without assigning pronunciation quality", () => {
  const pcm = Buffer.alloc(6);
  pcm.writeInt16LE(-32768, 0); pcm.writeInt16LE(32767, 2);
  const metrics = pcmMetrics(pcm);
  assert.equal(metrics.sampleRate, 24000);
  assert.equal(metrics.clips, 2);
  assert.equal(metrics.peak, 32768);
  assert.equal(metrics.durationMs, 3 / 24);
  assert.equal(measuredCost(modelPlan[0], { output_tokens: 99999 }).exceeded, true);
  assert.equal(measuredCost(modelPlan[0], null).estimatedUsd, null);
});

test("budget and journal prevent sends when exhausted or when an intent has no result", async () => {
  await withDir(async (dir) => {
    const never = () => assert.fail("provider must not be called");
    const limited = await executeJobs(dir, { ...manifest, budgetUsd: 0.001 }, "fixture", signal, { synthesize: never });
    assert.equal(limited.providerAttempts, 0);
    assert.equal(limited.stopReason, "budget_or_request_limit");
    writeJson(dir, manifest.jobs[0].key + ".intent.json", { key: manifest.jobs[0].key });
    const incomplete = await executeJobs(dir, manifest, "fixture", signal, { synthesize: never });
    assert.equal(incomplete.stopReason, "uncertain_dispatch");
  });
});

test("completed audio is reused from the verified journal or from a compatible earlier stage", async () => {
  await withDir(async (dir) => {
    const first = await executeJobs(dir, manifest, "fixture", signal, { synthesize: stub });
    assert.equal(first.providerAttempts, 2);
    const opts = { synthesize: () => assert.fail("audio already available") };
    assert.deepEqual(await executeJobs(dir, manifest, "fixture", signal, opts), first);
    writeJson(dir, "report.json", first);
    await withDir(async (newDir) => {
      const reused = await executeJobs(newDir, manifest, "fixture", signal, { ...opts, referenceDirectory: dir });
      assert.equal(reused.providerAttempts, 0);
      assert.ok(reused.rows.every((row) => row.reused));
    });
  });
});

test("provider rejection and repeated same-model failures stop without retries", async () => {
  await withDir(async (dir) => {
    const result = await executeJobs(dir, manifest, "fixture", signal, {
      synthesize: () => { throw new ComparisonError("websocket_error", { handshakeStatus: 401, errorType: "sensitive-upstream-detail" }); },
    });
    assert.equal(result.stopReason, "provider_rejected");
    assert.equal(result.providerAttempts, 1);
    assert.doesNotMatch(JSON.stringify(result), /sensitive-upstream-detail/);
  });
  await withDir(async (dir) => {
    const jobs = modelPlan.filter((j) => j.model.endsWith("-mini")).slice(0, 3);
    const result = await executeJobs(dir, { ...manifest, jobs }, "fixture", signal, {
      synthesize: () => { throw new ComparisonError("incomplete_audio"); },
    });
    assert.equal(result.stopReason, "systematic_failure");
    assert.equal(result.providerAttempts, 2);
  });
});

test("blind HTTP routes allow WAV seeking and keep private reports outside the served set", async () => {
  await withDir(async (dir) => {
    const report = await executeJobs(dir, manifest, "fixture", signal, { synthesize: stub });
    const server = makeReviewServer(dir, report, corpus);
    function request(url, range) {
      const response = { writeHead(status, headers) { this.status = status; this.headers = headers; return this; },
        end(body) { this.body = body; } };
      server.emit("request", { url, method: "GET", socket: { localPort: 4179 }, headers: { host: "127.0.0.1:4179", range } }, response);
      return response;
    }
    const result = request("/manifest.json");
    assert.equal(result.status, 200);
    const blind = JSON.parse(result.body);
    assert.equal(blind.clips.length, 2);
    assert.doesNotMatch(String(result.body), /gpt-|alloy|estimatedUsd/);
    const audio = request(`/audio/${blind.clips[0].slot}.wav`, "bytes=0-1");
    assert.equal(audio.status, 206);
    assert.equal(String(audio.body), "RI");
    assert.equal(request("/report.json").status, 404);
    assert.equal(request("/review-private.json").status, 404);
  });
});
