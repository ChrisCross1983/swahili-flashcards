import { EventEmitter } from "node:events";
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { byteLimit, ComparisonError, realtime, wav } from "../../src/lib/translator/server/realtimeAudio.mjs";
import { readBoundedFile } from "../translator-stt/import.mjs";
import { atomicWrite, readJson, writeJson } from "../translator-stt/run.mjs";
import { digest, measuredCost, pcmMetrics, summarize } from "./plan.mjs";

export async function preflight(jobs) {
  for (const job of jobs) {
    const events = [];
    const socket = new EventEmitter();
    socket.send = (json) => events.push(JSON.parse(json));
    socket.terminate = () => {};
    const sample = realtime({ ...job, key: "offline-probe", signal: AbortSignal.timeout(1000) }, (url, options) => {
      if (url !== `wss://api.openai.com/v1/realtime?model=${job.model}` ||
          options.headers.Authorization !== "Bearer offline-probe") throw new Error("invalid_local_handshake");
      return socket;
    });
    for (const event of [{ type: "session.created", session: { model: job.model } }, { type: "session.updated" },
      { type: "response.output_audio.delta", delta: "AQI=" }, { type: "response.output_audio.done" },
      { type: "response.done", response: { status: "completed" } }]) socket.emit("message", JSON.stringify(event));
    const result = await sample;
    const [configuration, request] = events;
    const output = configuration?.session?.audio?.output;
    if (events.length !== 2 || output.voice !== job.voice || output.speed !== job.speed ||
        output.format.type !== "audio/pcm" || output.format.rate !== 24000 ||
        configuration.session.instructions !== job.instructions || request.response.max_output_tokens !== job.maxTokens ||
        request.response.conversation !== "none" || request.response.output_modalities.join() !== "audio" ||
        request.response.input[0].content[0].text !== job.text || result.pcm.length !== 2) {
      throw new Error("invalid_local_request_format");
    }
  }
}

function filePresent(path) {
  try { lstatSync(path); return true; }
  catch (error) { if (error.code !== "ENOENT") throw error; return false; }
}

export function member(directory, name, limit) {
  if (!/^[a-zA-Z0-9.-]+$/.test(name) || name.startsWith(".")) throw new Error("invalid_private_member");
  return readBoundedFile(join(directory, name), limit);
}

export function verifiedAudio(directory, row) {
  if (row.audioFile !== `${row.key}.wav` || !/^[a-f0-9]{64}$/.test(row.key)) throw new Error("invalid_audio_reference");
  const bytes = member(directory, row.audioFile, byteLimit + 44);
  if (digest(bytes) !== row.audioHash || bytes.length !== row.audioBytes) throw new Error("audio_hash_mismatch");
  return bytes;
}

function safeLabel(value) {
  return typeof value === "string" && /^[a-z0-9_.-]{1,80}$/i.test(value) ? value : null;
}

export async function executeJobs(directory, manifest, key, signal, { synthesize = realtime, referenceDirectory = null } = {}) {
  const rows = [];
  const failures = new Map();
  let reservedUsd = 0;
  let providerAttempts = 0;
  let stopReason = null;
  const previous = referenceDirectory ? readJson(referenceDirectory, "report.json") : null;
  if (referenceDirectory && (!previous || previous.corpusHash !== manifest.corpusHash ||
      previous.protocolHash !== manifest.protocolHash ||
      previous.referenceReviewHash !== manifest.referenceReviewHash)) throw new Error("reference_run_mismatch");

  for (const job of manifest.jobs) {
    if (signal.aborted) { stopReason = "interrupted"; break; }
    const { id, model, voice, speed } = job;
    const stem = job.key;
    const pending = filePresent(join(directory, stem + ".intent.json"));
    let result = readJson(directory, stem + ".result.json", null);
    if (result && (result.key !== stem || (!pending && !result.reused) || (pending && result.reused))) {
      throw new Error("journal_mismatch");
    }
    if (pending && readJson(directory, stem + ".intent.json")?.key !== stem) throw new Error("journal_mismatch");
    if (pending && !result) { stopReason = "uncertain_dispatch"; break; }
    if (!result) {
      const reused = previous?.rows.find((row) => row.key === stem && row.status === "completed");
      if (reused) {
        atomicWrite(directory, reused.audioFile, verifiedAudio(referenceDirectory, reused));
        result = { ...reused, reused: true };
      } else {
        if (filePresent(join(directory, stem + ".wav"))) throw new Error("orphaned_audio");
        if (providerAttempts === manifest.maxRequests || reservedUsd + job.reserveUsd > manifest.budgetUsd + 1e-9) {
          stopReason = "budget_or_request_limit";
          break;
        }
        writeJson(directory, stem + ".intent.json", { key: stem });
        const started = performance.now();
        const timeout = AbortSignal.timeout(manifest.timeoutMs);
        result = { id, model, voice, speed, key: stem, estimatedUsd: null };
        try {
          const response = await synthesize({ ...job, key, signal: AbortSignal.any([timeout, signal]) });
          const completeMs = performance.now() - started;
          const bytes = wav(response.pcm);
          const metrics = pcmMetrics(response.pcm);
          const audioFile = stem + ".wav";
          atomicWrite(directory, audioFile, bytes);
          const { estimatedUsd, exceeded } = measuredCost(job, response.usage);
          Object.assign(result, { status: "completed", reportedModel: safeLabel(response.reportedModel),
            firstAudioMs: response.firstAudioMs, completeMs, metrics, ratio: completeMs / metrics.durationMs,
            usage: response.usage, estimatedUsd, exceeded, audioFile, audioHash: digest(bytes), audioBytes: bytes.length });
        } catch (error) {
          const details = error instanceof ComparisonError ? error.diagnostics : {};
          const status = details.handshakeStatus;
          const reason = signal.aborted ? "aborted" : timeout.aborted ? "timeout" :
            error instanceof ComparisonError ? error.category : "local_or_transport_error";
          Object.assign(result, { status: "error", reason, phase: safeLabel(details.phase),
            attemptMs: performance.now() - started,
            providerCode: safeLabel(details.providerCode),
            httpStatus: Number.isInteger(status) && status >= 100 && status <= 599 ? status : null });
        }
      }
      writeJson(directory, stem + ".result.json", result);
    }
    if (result.status === "completed") verifiedAudio(directory, result);
    if (!result.reused) { reservedUsd += job.reserveUsd; providerAttempts++; }
    rows.push(result);
    if (result.exceeded) stopReason = "usage_exceeded_reservation";
    if (result.reportedModel && result.reportedModel !== model && !result.reportedModel.startsWith(model + "-")) {
      stopReason = "reported_model_mismatch";
    }
    if (result.status === "error") {
      const signature = JSON.stringify([result.model, result.reason, result.phase, result.providerCode, result.httpStatus]);
      const n = (failures.get(signature) ?? 0) + 1;
      failures.set(signature, n);
      if (result.reason === "aborted") stopReason = "interrupted";
      else if (result.httpStatus >= 400 && result.httpStatus <= 499 && result.httpStatus !== 408) stopReason = "provider_rejected";
      else if (result.reason === "local_or_transport_error") stopReason = "local_or_transport_error";
      else if (n >= 2) stopReason = "systematic_failure";
    }
    if (stopReason) break;
  }
  return { runId: manifest.runId, corpusHash: manifest.corpusHash, protocolHash: manifest.protocolHash,
    referenceReviewHash: manifest.referenceReviewHash, stage: manifest.stage, rows, reservedUsd, providerAttempts, stopReason,
    summary: summarize(rows) };
}
