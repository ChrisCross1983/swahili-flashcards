import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { crc32 } from "node:zlib";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createTranslatorDiagnosticBundle } from "../../src/lib/translator/diagnosticBundle.ts";
import { makeDiagnosticReview } from "../review-translator-evidence.mjs";
import { importBundles, parseDiagnosticArchive, sha256 } from "./import.mjs";
import { emptyReference, normalize, referenceSchema, scoreResult, summarize, validateReferences } from "./evaluation.mjs";
import { candidates, createProvider, costFor } from "./providers.mjs";
import { executePlan, exportReport, makePlan, planTotals, locked, readJson, writeJson } from "./run.mjs";

function temporary(t) {
  const directory = mkdtempSync(join(tmpdir(), "stt-test-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function wav(marker = 12) {
  const bytes = Buffer.alloc(44 + 9600);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(24000, 24);
  bytes.writeUInt32LE(48000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(bytes.length - 44, 40);
  bytes.writeInt16LE(marker, 48);
  return bytes;
}

async function archive({ bytes = wav(), durationMs = 200, mime = "audio/wav",
  reportId = "report-1", turnId = "turn-1", consent = true } = {}) {
  const bundle = await createTranslatorDiagnosticBundle({
    report: { sessionId: "session-1", reportId,
      turns: [{ turnId, attemptId: "attempt-1", originalText: "SYNTHETIC_GUESS",
        speechAudioEligibleForTurn: true, audioMimeType: mime, audioSize: bytes.length,
        consentAtRecordingStart: { speechSampleSharingEnabled: consent },
        consentAtTurnFinalization: { speechSampleSharingEnabled: true } }],
      processingAttempts: [{ attemptId: "attempt-1", sessionId: "session-1",
        turnId, originalRecordingId: `original-${turnId}` }] },
    audioFiles: [{ turnId, durationMs, consentEligible: true, blob: new Blob([bytes], { type: mime }) }],
    includeAudio: true,
  });
  return Buffer.from(await bundle.arrayBuffer());
}

function replaceMember(original, match, transform) {
  const zip = Buffer.from(original);
  const oldEnd = zip.length - 22;
  let central = zip.readUInt32LE(oldEnd + 16);
  while (central < oldEnd) {
    const size = zip.readUInt16LE(central + 28);
    const name = zip.toString("utf8", central + 46, central + 46 + size);
    const local = zip.readUInt32LE(central + 42);
    if (name === match) {
      const start = local + 30 + size;
      const length = zip.readUInt32LE(local + 22);
      const old = zip.subarray(start, start + length);
      const replacement = transform(Buffer.from(old));
      assert.equal(replacement.length, old.length);
      replacement.copy(zip, start);
      zip.writeUInt32LE(crc32(replacement), local + 14);
      zip.writeUInt32LE(crc32(replacement), central + 16);
      return zip;
    }
    central += 46 + size;
  }
  throw new Error("test_member_missing");
}

const salt = Buffer.alloc(32, 1);

test("imports an actual Classic ZIP, verifies the original, decodes WAV duration and deduplicates snapshots", async (t) => {
  const dir = temporary(t);
  const first = join(dir, "first.zip");
  const second = join(dir, "second.zip");
  writeFileSync(first, await archive());
  writeFileSync(second, await archive({ reportId: "report-2" }));
  const corpus = importBundles([first, second], salt, undefined, true);
  assert.equal(corpus.samples.length, 1);
  assert.equal(corpus.duplicateCount, 1);
  const sample = corpus.samples[0];
  assert.equal(sample.durationMs, 200);
  assert.equal(sample.audioSha256, sha256(wav()));
  assert.equal(sample.pcmSha256, sha256(wav().subarray(44)));
  assert.equal(sample.provenance.length, 2);
  assert.deepEqual(emptyReference(sample).text, "");
  assert.equal(emptyReference(sample).language, "unknown");
  assert.notEqual(sample.sampleId, importBundles([first], Buffer.alloc(32, 2)).samples[0].sampleId);
});

test("validates extended evidence without turning TTS into an STT sample", async (t) => {
  const turnId = "turn-evidence";
  const attemptId = "attempt-evidence";
  const consent = { speechSampleSharingEnabled: true };
  const mic = wav(12), output = wav(24);
  const id = "test-asset";
  const event = { turnId, attemptId, playbackId: "test-playback", assetId: id, at: new Date().toISOString(),
    segment: 1, segmentCount: 1, fromCache: false };
  const bundle = await createTranslatorDiagnosticBundle({
    report: { sessionId: "session-evidence", reportId: "report-evidence",
      turns: [{ turnId, attemptId, originalText: "Synthetisches Original", translatedText: "Synthese & <Beispiel>",
        speechAudioEligibleForTurn: true, consentAtRecordingStart: consent, consentAtTurnFinalization: consent }],
      processingAttempts: [{ sessionId: "session-evidence", turnId, attemptId, originalRecordingId: "mic-1" }] },
    includeAudio: true,
    audioFiles: [{ turnId, consentEligible: true, blob: new Blob([mic], { type: "audio/wav" }) }],
    speechEvidence: { expiresAt: Date.now() + 10_000, omittedEvents: 0, omittedFiles: 0,
      assets: [{ id, turnId, attemptId, segment: 1, segmentCount: 1, inputTextLength: 17,
        provider: "azure", model: "fixture", speed: 1, blob: new Blob([output], { type: "audio/wav" }), sha256: sha256(output),
        voice: "de-DE-KatjaNeural", reportedModel: null, durationMs: null, parts: [] }],
      events: ["generated", "attached", "playing", "ended", "completed"].map((kind) => ({ ...event, kind })) },
  });
  const bytes = Buffer.from(await bundle.arrayBuffer());
  const { manifest } = parseDiagnosticArchive(bytes);
  assert.equal(manifest.tts.assets[0].sha256, sha256(output));
  assert.equal(manifest.tts.assets[0].durationMs, 200);
  assert.equal(manifest.tts.playback[0].fullyLinkedCompletion, true);
  const filename = join(temporary(t), "evidence.zip");
  writeFileSync(filename, bytes);
  const imported = importBundles([filename], salt);
  assert.deepEqual(imported.samples.map((sample) => sample.audioSha256), [sha256(mic)]);
  const changed = replaceMember(bytes, "tts/test-asset.wav", (buffer) => { buffer[80] ^= 1; return buffer; });
  assert.throws(() => parseDiagnosticArchive(changed), /tts_asset_integrity/);
  const server = makeDiagnosticReview(bytes);
  let html;
  server.emit("request", { method: "GET", url: "/", headers: { host: "127.0.0.1:4184" }, socket: { localPort: 4184 } }, {
    writeHead(status, headers) {
      assert.equal(status, 200);
      assert.match(headers["Content-Security-Policy"], /default-src 'self'/);
      return this;
    },
    end(body) { html = String(body); },
  });
  assert.match(html, /Synthese &amp; &lt;Beispiel&gt;/);
  assert.match(html, /Browser-Abschluss vollständig zugeordnet/);
  server.close();
});

test("rejects consent, audio duration, association, format, ZIP traversal and expanded-size violations", async (t) => {
  const filename = join(temporary(t), "reject.zip");
  const original = await archive();
  const traversal = Buffer.from(original);
  traversal.fill("..//report.", 30, 41);
  const oversize = Buffer.from(original);
  oversize.writeUInt32LE(0xffffffff, 22);
  const unsupportedMime = ["report.json", "manifest.json"].reduce((bundle, name) =>
    replaceMember(bundle, name, (b) => Buffer.from(b.toString().replaceAll("audio/wav", "audio/aac"))), original);
  for (const [bytes, reason] of [
    [await archive({ consent: false }), /audio_consent/],
    [await archive({ durationMs: 3001 }), /audio_duration_mismatch/],
    [await archive({ mime: "audio/mpeg" }), /audio_format/],
    [unsupportedMime, /audio_mime/],
    [replaceMember(original, "manifest.json", (b) => Buffer.from(b.toString()
      .replace('"attempt-1"', '"attempt-2"'))), /audio_association/],
    [replaceMember(original, "manifest.json", (b) => Buffer.from(b.toString()
      .replace("5.2.7", "9.0.0"))), /unsupported_bundle_version/],
    [replaceMember(original, "audio/turn-1.wav", (b) => { b[80] ^= 1; return b; }), /audio_hash/],
    [traversal, /zip_local_entry/],
    [oversize, /zip_local_entry/],
  ]) {
    writeFileSync(filename, bytes);
    assert.throws(() => importBundles([filename], salt), reason);
  }
  const bothNames = Buffer.from(original);
  const firstCentral = bothNames.readUInt32LE(bothNames.length - 22 + 16);
  bothNames.write("../payload.", 30);
  bothNames.write("../payload.", firstCentral + 46);
  writeFileSync(filename, bothNames);
  assert.throws(() => importBundles([filename], salt), /zip_entry_name/);
  const compressed = Buffer.from(original);
  compressed.writeUInt16LE(8, firstCentral + 10);
  writeFileSync(filename, compressed);
  assert.throws(() => importBundles([filename], salt), /zip_entry/);
  const corrupt = Buffer.from(original);
  corrupt[50] ^= 1;
  writeFileSync(filename, corrupt);
  assert.throws(() => importBundles([filename], salt), /zip_crc/);
  const alias = join(temporary(t), "alias.zip");
  symlinkSync(filename, alias);
  assert.throws(() => importBundles([alias], salt), /read_or_parse/);
});

function confirmed(sample, overrides = {}) {
  return { ...emptyReference(sample), language: "de", text: "Fünfzehntausend Schilling, bitte.",
    status: "confirmed", ...overrides };
}

const sampleId = "a".repeat(32);
const fact = { id: "amount", kind: "money", status: "confirmed", evidence: "Synthetische Annotation",
  accepted: ["15.000 Schilling", "fünfzehntausend Schilling"] };
const recorded = (transcript) => ({ transcript, outcome: "completed" });

test("computes WER, CER, normalized exact match, edit types and repetition without hiding numerals", () => {
  const reference = confirmed({ sampleId, audioSha256: sha256(wav()) },
    { text: "Eins zwei drei vier" });
  const result = scoreResult(reference, recorded("Eins NULL vier extra extra"));
  assert.deepEqual(result.words, { distance: 4, deletions: 0, insertions: 1, substitutions: 3 });
  assert.equal(result.wer, 1);
  assert.ok(result.cer > 0);
  assert.equal(scoreResult(reference, recorded("EINS, zwei drei vier!")).exact, true);
  assert.equal(scoreResult({ ...reference, text: "mwambie", language: "sw" }, recorded("mwambiee")).cer, 1 / 7);
  assert.equal(scoreResult(reference, recorded("ndiyo ".repeat(40))).repetition.longestTokenRun, 40);
  assert.notEqual(normalize("Zahle -15,00 €", "de"), normalize("Zahle 15,00 €", "de"));
  assert.notEqual(normalize("saa nne asubuhi", "sw"), normalize("saa tatu asubuhi", "sw"));
});

test("keeps facts independent, checks equivalents, requires adjudication and excludes uncertain samples", () => {
  const ref = confirmed({ sampleId, audioSha256: sha256(wav()) }, { status: "draft", facts: [fact] });
  const equivalent = scoreResult(ref, recorded("15000 Schilling."), { amount: "correct" });
  assert.equal(equivalent.wer, null);
  assert.equal(equivalent.facts[0].lexicalMatch, true);
  assert.equal(equivalent.facts[0].verdict, "correct");
  for (const text of ["50.000 Schilling", "115.000 Schilling", "15,000 Schilling", "−15000 Schilling"]) {
    assert.equal(scoreResult(ref, recorded(text)).facts[0].lexicalMatch, false, text);
  }
  assert.equal(scoreResult(ref, recorded("Nicht 15.000 Schilling")).facts[0].verdict, "needs_review");
  assert.equal(scoreResult({ ...ref, status: "uncertain" }, recorded("15.000 Schilling")).facts.length, 0);
  const sw = { ...ref, language: "sw", facts: [{ ...fact, kind: "time", accepted: ["saa nne asubuhi"] }] };
  assert.equal(scoreResult(sw, recorded("saa tatu asubuhi"), { amount: "incorrect" }).facts[0].lexicalMatch, false);
  assert.equal(scoreResult(sw, { outcome: "timeout" }).facts[0].verdict, "no_result");
  assert.throws(() => validateReferences({ schema: referenceSchema,
    references: [{ ...ref, status: "confirmed", language: "unknown" }] }), /reference_entry/);
});

test("upload adapter uses exact original bytes, fixed endpoint and no retries or context hints", async () => {
  const sample = { bytes: wav(), extension: "wav", mimeType: "audio/wav" };
  let requests = 0;
  const provider = createProvider("test-not-a-real-key", {
    fetcher: async (url, init) => {
      if (String(url) === "data:,") return new Response(); // SDK FormData feature detection.
      requests++;
      assert.equal(String(url), "https://api.openai.com/v1/audio/transcriptions");
      assert.equal(init.redirect, "error");
      const form = init.body;
      const file = form.get("file");
      assert.equal(file.name, "recording.wav");
      assert.deepEqual(Buffer.from(await file.arrayBuffer()), sample.bytes);
      assert.equal(form.get("model"), "gpt-4o-mini-transcribe");
      assert.equal(form.has("language") || form.has("prompt"), false);
      if (requests === 2) return Response.json({ error: { message: "private and secret" } }, { status: 500 });
      return Response.json({ text: "  Ein Test.  ", model: "model-snapshot", usage: { type: "tokens",
        input_tokens: 10, input_token_details: { audio_tokens: 10, text_tokens: 0 }, output_tokens: 4 } });
    },
  });
  const model = candidates["gpt-4o-mini-transcribe"];
  const first = await provider(model, sample, AbortSignal.timeout(1000));
  assert.equal(first.transcript, "  Ein Test.  ");
  assert.equal(first.providerReportedModel, "model-snapshot");
  assert.equal(costFor(model, 200, first.usage).costBasis, "provider_tokens_estimate");
  assert.deepEqual(await provider(model, sample, AbortSignal.timeout(1000)), { outcome: "http_error" });
  assert.equal(requests, 2);
});

test("WebSocket sends all PCM, observes pacing, binds early final to ack and handles timeout", async () => {
  const pcm = wav().subarray(44);
  const sent = [];
  let timestamp = 0;
  let terminated = 0;
  const connect = (url, options) => {
    assert.equal(url, "wss://api.openai.com/v1/realtime?intent=transcription");
    assert.equal(options.followRedirects, false);
    const ws = new EventEmitter();
    ws.bufferedAmount = 0;
    ws.terminate = () => { terminated++; };
    const emit = (event) => ws.emit("message", Buffer.from(JSON.stringify(event)));
    ws.send = (text) => {
      const command = JSON.parse(text);
      sent.push({ command, at: timestamp });
      if (command.type === "session.update") {
        assert.equal(command.session.audio.input.turn_detection, null);
        queueMicrotask(() => emit({ type: "session.updated", session: command.session }));
      }
      if (command.type === "input_audio_buffer.commit") {
        const final = { type: "conversation.item.input_audio_transcription.completed", content_index: 0 };
        emit({ ...final, item_id: "unrelated", transcript: "unrelated" });
        emit({ ...final, item_id: "committed", transcript: "saa nne" });
        timestamp += 5;
        emit({ type: "input_audio_buffer.committed", item_id: "committed" });
      }
    };
    queueMicrotask(() => ws.emit("open"));
    return ws;
  };
  const provider = createProvider("test-key", {
    connect, now: () => timestamp, wait: async (ms) => { timestamp += ms; },
  });
  const candidate = candidates["gpt-live-transcribe"];
  const result = await provider(candidate, { pcm }, AbortSignal.timeout(1000));
  assert.equal(result.transcript, "saa nne");
  assert.equal(result.transportEvidence.finalBeforeAck, true);
  const appends = sent.filter(({ command }) => command.type.endsWith(".append"));
  assert.deepEqual(Buffer.concat(appends.map(({ command }) => Buffer.from(command.audio, "base64"))), pcm);
  assert.deepEqual(appends.map(({ at }) => at), [0, 100]);
  assert.equal(sent.at(-1).at, 200);
  assert.equal(result.timing.commitAckMs, 5);
  assert.equal(terminated, 1);
  const controller = new AbortController();
  const pending = createProvider("test-key", { connect: () => Object.assign(new EventEmitter(),
    { terminate: () => { terminated++; } }) })(candidate, { pcm }, controller.signal);
  controller.abort();
  assert.deepEqual(await pending, { outcome: "timeout" });
  assert.equal(terminated, 2);
});

test("enforces cost, limits and parallelism and resumes durable reservations without retries", async (t) => {
  const directory = temporary(t);
  const bytes = wav();
  const sample = { sampleId, audioSha256: sha256(bytes), bytes, extension: "wav",
    mimeType: "audio/wav", durationMs: 200 };
  const selection = [{ sample, reference: confirmed(sample, { facts: [fact] }) }];
  const ids = ["gpt-transcribe", "gpt-4o-mini-transcribe", "whisper-1"];
  const settings = { maxRequests: 3, budgetMicros: 75_000, parallel: 2, timeoutMs: 1000 };
  const plan = makePlan(selection, ids, settings);
  assert.equal(planTotals(plan).requests, 3);
  assert.equal(new Set(plan.jobs.map((job) => job.input.sha256)).size, 1);
  let active = 0;
  let max = 0;
  let called = 0;
  const provider = async (choice, input) => {
    assert.strictEqual(input.bytes, bytes);
    called++;
    max = Math.max(max, ++active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return choice.model === "whisper-1" ? { outcome: "timeout" } :
      { ...recorded("15.000 Schilling"), timing: { requestMs: 27 } };
  };
  await assert.rejects(executePlan(directory, makePlan(selection, ids, { ...settings, maxRequests: 2 }),
    [sample], provider), /request_limit/);
  await assert.rejects(executePlan(directory, makePlan(selection, ids, { ...settings, budgetMicros: 0 }),
    [sample], provider), /budget_limit/);
  assert.equal(called, 0);
  const journal = await executePlan(directory, plan, [sample], provider);
  assert.equal(max, 2);
  const report = exportReport(directory, journal);
  assert.equal(report.rows.length, 3);
  assert.equal(summarize(report.rows).failureRate, 1 / 3);
  assert.equal(summarize(report.rows).facts.needs_review, 2);
  assert.equal(report.paired.find((row) => row.second === "whisper-1").bothScored, 0);
  const judgment = readJson(directory, "fact-review.json");
  judgment.verdicts[plan.jobs[0].key].amount = "correct";
  writeJson(directory, "fact-review.json", judgment);
  assert.equal(exportReport(directory, journal).rows[0].score.facts[0].verdict, "correct");
  assert.equal(statSync(join(directory, "result.json")).mode & 0o777, 0o600);
  assert.ok(!readFileSync(join(directory, "report.md"), "utf8").includes("15.000 Schilling"));
  const file = readJson(directory, "journal.json");
  file.attempted[plan.jobs[0].key] = { outcome: "reserved" };
  writeJson(directory, "journal.json", file);
  const resumed = await executePlan(directory, plan, [sample], provider);
  assert.equal(resumed.attempted[plan.jobs[0].key].outcome, "interrupted");
  assert.equal(called, 3);
  await assert.rejects(executePlan(directory, makePlan(selection, ids, { ...settings, timeoutMs: 700 }),
    [sample], provider), /resume_plan_changed/);
  await locked(directory, () => assert.rejects(locked(directory, () => {}), /workspace_locked/));
});

test("CLI import, review and dry-run use no network, no key and no transcript logs", async (t) => {
  const directory = temporary(t);
  const zip = join(directory, "input.zip");
  writeFileSync(zip, await archive());
  const workspace = `test-${randomBytes(8).toString("hex")}`;
  const privatePath = join(".translator-stt-benchmark", workspace);
  t.after(() => rmSync(privatePath, { recursive: true, force: true }));
  const noNetwork = join(directory, "no-network.mjs");
  const networkMarker = join(directory, "network-attempted");
  writeFileSync(noNetwork, `import { writeFileSync } from "node:fs";
    globalThis.fetch = () => { writeFileSync(${JSON.stringify(networkMarker)}, "unexpected"); throw Error("unexpected network"); };`);
  const run = (...args) => spawnSync(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
    "--experimental-strip-types", "--import", noNetwork, "scripts/benchmark-translator-stt.mjs", ...args,
    "--workspace", workspace, "--bundle", zip], { encoding: "utf8", env: { ...process.env, OPENAI_API_KEY: "synthetic-secret" } });
  const review = run("--review");
  assert.equal(review.status, 0, review.stderr);
  assert.equal(JSON.parse(review.stdout).reviewFiles, 1);
  const draft = readJson(privatePath, "references.json");
  assert.equal(draft.references[0].text, "");
  assert.equal(draft.references[0].status, "draft");
  assert.equal(run("--live").status, 1);
  const dryResult = run("--dry-run");
  assert.equal(dryResult.status, 0, dryResult.stderr);
  assert.equal(JSON.parse(dryResult.stdout).hypotheticalIfReviewed.requests, 2);
  assert.equal(JSON.parse(dryResult.stdout).selectedEligible.requests, 0);
  assert.equal(JSON.parse(dryResult.stdout).providerCalls, 0);
  writeJson(privatePath, "references.json", { ...draft, references: [
    { ...draft.references[0], text: "synthetic-private-reference", status: "confirmed", language: "de" },
  ] });
  const reviewed = run("--dry-run", "--max-requests", "2", "--budget-usd", "0.08");
  assert.equal(reviewed.status, 0, reviewed.stderr);
  assert.equal(JSON.parse(reviewed.stdout).selectedEligible.requests, 2);
  assert.equal(JSON.parse(reviewed.stdout).withinBudget, true);
  assert.equal(run("--live", "--authorize-openai", "--run", "budget", "--max-requests", "2",
    "--budget-usd", "0").status, 1);
  assert.doesNotMatch(review.stdout + review.stderr + reviewed.stdout + reviewed.stderr,
    /SYNTHETIC_GUESS|synthetic-secret|synthetic-private-reference/);
  assert.throws(() => statSync(networkMarker), { code: "ENOENT" });
  assert.equal(statSync(privatePath).mode & 0o777, 0o700);
});

test("decodes synthetic WebM and seekable M4A reproducibly with FFmpeg when installed", async (t) => {
  for (const command of ["ffmpeg", "ffprobe"]) {
    if (spawnSync(command, ["-version"], { timeout: 2000 }).status !== 0) {
      t.skip(`${command} unavailable`);
      return;
    }
  }
  const directory = temporary(t);
  const input = join(directory, "test.wav");
  writeFileSync(input, wav());
  for (const [extension, codec, mime] of [["webm", "libopus", "audio/webm"], ["m4a", "aac", "audio/mp4"]]) {
    const file = join(directory, `compressed.${extension}`);
    const encoded = spawnSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-i", input, "-c:a", codec, file],
      { timeout: 5000 });
    assert.equal(encoded.status, 0, encoded.stderr?.toString());
    const zip = join(directory, `${extension}.zip`);
    const raw = readFileSync(file);
    writeFileSync(zip, await archive({ bytes: raw, mime }));
    const first = importBundles([zip], salt, undefined, true).samples[0];
    const second = importBundles([zip], salt, undefined, true).samples[0];
    assert.equal(first.audioSha256, sha256(raw));
    assert.equal(first.pcmSha256, second.pcmSha256);
    assert.ok(first.durationMs >= 150 && first.durationMs <= 300);
  }
});

test("upload timeout aborts the HTTP request without a provider retry", async () => {
  let transmissions = 0;
  // Keep the mock transport alive while waiting for the real, unref'ed deadline.
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const provider = createProvider("test-key", {
      fetcher: async (url, init) => {
        if (String(url) === "data:,") return new Response();
        transmissions++;
        return new Promise((_resolve, reject) => {
          if (init.signal.aborted) reject(init.signal.reason);
          else init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
        });
      },
    });
    const result = await provider(candidates["gpt-transcribe"],
      { bytes: wav(), extension: "wav", mimeType: "audio/wav" }, AbortSignal.timeout(100));
    assert.deepEqual(result, { outcome: "timeout" });
    assert.equal(transmissions, 1);
  } finally {
    clearTimeout(keepAlive);
  }
});

test("observed usage above the reservation stops further dispatch and remains reportable", async (t) => {
  const directory = temporary(t);
  const bytes = wav();
  const sample = { sampleId, audioSha256: sha256(bytes), bytes, extension: "wav",
    mimeType: "audio/wav", durationMs: 200 };
  const ids = ["gpt-transcribe", "gpt-4o-mini-transcribe"];
  const plan = makePlan([{ sample, reference: confirmed(sample) }], ids,
    { maxRequests: 2, budgetMicros: 62_500, parallel: 1, timeoutMs: 1000 });
  let calls = 0;
  const journal = await executePlan(directory, plan, [sample], async () => {
    calls++;
    return { ...recorded("test transcript"), usage: { type: "duration", seconds: 6000 },
      timing: { requestMs: 10 } };
  });
  assert.equal(calls, 1);
  assert.equal(journal.stopReason, "budget_after_usage");
  assert.equal(exportReport(directory, journal).rows[1].outcome, "not_attempted");
});
