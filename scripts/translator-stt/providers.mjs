import OpenAI, { toFile } from "openai";
import WebSocket from "ws";
import { setTimeout as sleep } from "node:timers/promises";
import { reportedTranscriptionModel } from "../../src/lib/translator/transcriptionProvenance.ts";
import { maxTranscriptLength } from "./evaluation.mjs";

export const candidateVersion = "openai-stt-2026-12-18-v1";
export const chunkBytes = 4800;
export const candidates = Object.freeze({
  "gpt-transcribe": { transport: "upload", model: "gpt-transcribe", minute: 0.0045 },
  "gpt-4o-mini-transcribe": { transport: "upload", model: "gpt-4o-mini-transcribe",
    minute: 0.003, tokens: [3, 1.25, 5] },
  "gpt-4o-transcribe": { transport: "upload", model: "gpt-4o-transcribe",
    minute: 0.006, tokens: [6, 2.5, 10] },
  "whisper-1": { transport: "upload", model: "whisper-1", minute: 0.006 },
  "gpt-live-transcribe": { transport: "ws-pcm24", model: "gpt-live-transcribe", minute: 0.017 },
  "gpt-transcribe-ws": { transport: "ws-pcm24", model: "gpt-transcribe", minute: 0.0045 },
});

class AdapterFailure extends Error {
  constructor(outcome) {
    super(outcome);
    this.outcome = outcome;
  }
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function safeUsage(usage) {
  if (usage?.type === "duration" || usage?.type === "seconds") {
    return { type: "duration", seconds: finite(usage.seconds) };
  }
  if (usage?.type === "tokens") {
    return { type: "tokens", inputTokens: finite(usage.input_tokens),
      audioTokens: finite(usage.input_token_details?.audio_tokens),
      textTokens: finite(usage.input_token_details?.text_tokens),
      outputTokens: finite(usage.output_tokens), totalTokens: finite(usage.total_tokens) };
  }
  return null;
}

export function estimateCost(candidate, durationMs) {
  return candidate.minute * durationMs / 60_000;
}

export function reserveCost(candidate, durationMs) {
  const durationMicros = candidate.minute * Math.max(1, Math.ceil(durationMs / 60_000)) * 1_000_000;
  // Account for the documented context and output limits on token-billed candidates.
  if (!candidate.tokens) return Math.ceil(durationMicros);
  const [audio, text, output] = candidate.tokens;
  return Math.ceil(Math.max(durationMicros, 16_000 * Math.max(audio, text) + 2_000 * output));
}

export function costFor(candidate, durationMs, usage) {
  if (candidate.tokens && usage?.type === "tokens" && usage.audioTokens !== null &&
    usage.textTokens !== null && usage.outputTokens !== null) {
    const [audio, text, output] = candidate.tokens;
    return { costUsd: (audio * usage.audioTokens + text * usage.textTokens +
      output * usage.outputTokens) / 1_000_000, costBasis: "provider_tokens_estimate" };
  }
  if (!candidate.tokens && usage?.type === "duration" && usage.seconds !== null) {
    return { costUsd: estimateCost(candidate, usage.seconds * 1000), costBasis: "provider_duration_estimate" };
  }
  return { costUsd: estimateCost(candidate, durationMs), costBasis: "decoded_duration_estimate" };
}

function transcriptResult(text) {
  if (typeof text !== "string" || text.length > maxTranscriptLength) return { outcome: "invalid_response" };
  return { transcript: text, outcome: /[\p{L}\p{N}]/u.test(text) ? "completed" : "no_transcript" };
}

export function createProvider(apiKey, {
  fetcher = globalThis.fetch,
  connect = (url, options) => new WebSocket(url, options),
  now = () => performance.now(),
  wait = sleep,
} = {}) {
  const client = new OpenAI({
    apiKey, baseURL: "https://api.openai.com/v1", logLevel: "off", maxRetries: 0,
    fetch: (url, options) => fetcher(url, { ...options, redirect: "error" }),
  });
  async function upload(candidate, sample, signal) {
    const file = await toFile(sample.bytes, `recording.${sample.extension}`, { type: sample.mimeType });
    signal.throwIfAborted();
    const started = now();
    const response = await client.audio.transcriptions.create({ file, model: candidate.model },
      { signal, maxRetries: 0 });
    return { ...transcriptResult(response.text), usage: safeUsage(response.usage),
      providerReportedModel: reportedTranscriptionModel(response.model),
      timing: { requestMs: now() - started, transcriptionMs: null, finalizationMs: null } };
  }

  function realtime(candidate, sample, outerSignal) {
    const started = now();
    const stop = new AbortController();
    const signal = AbortSignal.any([outerSignal, stop.signal]);
    return new Promise((resolve, reject) => {
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      const ws = connect("wss://api.openai.com/v1/realtime?intent=transcription", {
        headers: { Authorization: `Bearer ${apiKey}` },
        followRedirects: false, maxPayload: 256 * 1024, perMessageDeflate: false,
      });
      let settled = false;
      let configured = false;
      let sessionReportedModel = null;
      let replayStarted = null;
      let maxLateMs = 0;
      let commitAt = null;
      let ackAt = null;
      let itemId = null;
      let sent = 0;
      let chunks = 0;
      const observed = new Map();
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        outerSignal.removeEventListener("abort", onAbort);
        stop.abort();
        ws.terminate();
        if (error) reject(error);
        else resolve(value);
      };
      const onAbort = () => finish(outerSignal.reason);
      outerSignal.addEventListener("abort", onAbort, { once: true });
      const send = (event) => {
        signal.throwIfAborted();
        if (ws.bufferedAmount > chunkBytes * 8) throw new AdapterFailure("ws_backpressure");
        ws.send(JSON.stringify(event));
      };
      const pump = async () => {
        if (!sample.pcm || sample.pcm.length < 4800) throw new AdapterFailure("replay_too_short");
        replayStarted = now();
        while (sent < sample.pcm.length) {
          const plannedAt = replayStarted + sent / 48;
          const delay = plannedAt - now();
          if (delay > 0) await wait(delay, undefined, { signal });
          maxLateMs = Math.max(maxLateMs, now() - plannedAt);
          if (maxLateMs >= 100) throw new AdapterFailure("replay_schedule_missed");
          const chunk = sample.pcm.subarray(sent, sent + chunkBytes);
          send({ type: "input_audio_buffer.append", audio: chunk.toString("base64") });
          sent += chunk.length;
          chunks++;
        }
        const remaining = replayStarted + sample.pcm.length / 48 - now();
        if (remaining > 0) await wait(remaining, undefined, { signal });
        signal.throwIfAborted();
        commitAt = now();
        send({ type: "input_audio_buffer.commit" });
      };
      const complete = () => {
        const observation = observed.get(itemId);
        if (!observation?.final || commitAt === null) return;
        const { final, firstDeltaAt, finalAt, finalBeforeCommit } = observation;
        if (finalBeforeCommit) throw new AdapterFailure("final_before_commit");
        if (final.type.endsWith(".failed")) throw new AdapterFailure("transcription_failed");
        finish(null, { ...transcriptResult(final.transcript), usage: safeUsage(final.usage), sessionReportedModel,
          providerReportedModel: reportedTranscriptionModel(final.model),
          transportEvidence: { itemId, pcmBytesSent: sent, chunks, maxScheduleLateMs: maxLateMs,
            finalBeforeAck: finalAt < ackAt,
            firstDeltaFromReplayMs: firstDeltaAt === null ? null : firstDeltaAt - replayStarted },
          timing: { requestMs: Math.max(finalAt, ackAt) - started,
            replayMs: commitAt - replayStarted, commitAckMs: ackAt - commitAt,
            firstDeltaMs: firstDeltaAt === null ? null : firstDeltaAt - replayStarted,
            finalizationMs: Math.max(finalAt, ackAt) - commitAt,
            transcriptionMs: candidate.model === "gpt-transcribe" ? Math.max(finalAt, ackAt) - commitAt : null } });
      };
      ws.on("error", () => finish(new AdapterFailure("network_error")));
      ws.on("close", () => finish(new AdapterFailure("ws_closed")));
      ws.on("unexpected-response", (_request, response) => {
        response.destroy();
        finish(new AdapterFailure(statusOutcome(response.statusCode)));
      });
      ws.on("open", () => {
        try {
          send({ type: "session.update", session: { type: "transcription", audio: { input: {
            format: { type: "audio/pcm", rate: 24000 }, transcription: { model: candidate.model },
            turn_detection: null, noise_reduction: null,
          } } } });
        } catch (error) {
          finish(error);
        }
      });
      ws.on("message", (data) => {
        if (settled) return;
        try {
          const event = JSON.parse(data.toString());
          if (event.type === "error") throw new AdapterFailure(providerCodeOutcome(event.error?.code));
          if (event.type === "session.updated" && !configured) {
            const input = event.session?.audio?.input;
            sessionReportedModel = reportedTranscriptionModel(input?.transcription?.model);
            if (sessionReportedModel !== candidate.model) throw new AdapterFailure("unexpected_session_model");
            if (input.turn_detection != null || input.noise_reduction != null ||
              (input.format && (input.format.type !== "audio/pcm" || input.format.rate !== 24000))) {
              throw new AdapterFailure("unexpected_session_audio_configuration");
            }
            configured = true;
            void pump().catch((error) => finish(error));
          }
          if (event.type === "input_audio_buffer.committed" && itemId === null) {
            if (commitAt === null) throw new AdapterFailure("unexpected_commit");
            if (typeof event.item_id !== "string" || !event.item_id || event.item_id.length > 256) {
              throw new AdapterFailure("invalid_ack");
            }
            itemId = event.item_id;
            ackAt = now();
            complete();
          }
          if (event.type === "conversation.item.input_audio_transcription.delta" ||
            event.type === "conversation.item.input_audio_transcription.completed" ||
            event.type === "conversation.item.input_audio_transcription.failed") {
            if (replayStarted === null || event.content_index !== 0 || typeof event.item_id !== "string" ||
              !event.item_id || event.item_id.length > 256 || (itemId && event.item_id !== itemId)) return;
            const observation = observed.get(event.item_id) ?? { firstDeltaAt: null, final: null };
            if (event.type.endsWith(".delta")) observation.firstDeltaAt ??= now();
            else if (!observation.final) {
              observation.final = event;
              observation.finalAt = now();
              observation.finalBeforeCommit = commitAt === null;
            }
            observed.set(event.item_id, observation);
            if (observed.size > 64) throw new AdapterFailure("too_many_realtime_items");
            if (itemId) complete();
          }
        } catch (error) {
          finish(error);
        }
      });
    });
  }
  return async (candidate, sample, signal) => {
    try {
      return await (candidate.transport === "upload"
        ? upload(candidate, sample, signal) : realtime(candidate, sample, signal));
    } catch (error) {
      return { outcome: signal.aborted ? "timeout" :
        error instanceof AdapterFailure ? error.outcome : statusOutcome(error?.status) };
    }
  };
}

function statusOutcome(status) {
  if (status === 401 || status === 403 || status === 404) return "access_or_model_unavailable";
  if (status === 429) return "rate_limited";
  if (status === 408) return "timeout";
  if (Number.isInteger(status)) return "http_error";
  return "network_or_protocol_error";
}

function providerCodeOutcome(code) {
  if (["model_not_found", "insufficient_permissions", "invalid_api_key"].includes(code)) {
    return "access_or_model_unavailable";
  }
  if (code === "rate_limit_exceeded") return "rate_limited";
  return "realtime_provider_error";
}
