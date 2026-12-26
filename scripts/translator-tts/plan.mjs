import { createHash } from "node:crypto";
import { timing } from "../translator-stt/evaluation.mjs";

export const corpusHash = "fb06d170f830fbb9c33d7c7f49d41dbf2abf16decd7741303163b8c86e80a38f";
export const mini = "gpt-realtime-2.1-mini";
export const full = "gpt-realtime-2.1";
export const prices = {
  [mini]: { textIn: 0.60, audioOut: 20, textOut: 2.40 },
  [full]: { textIn: 4, audioOut: 64, textOut: 24 },
};
const modelCases = ["sw-01", "sw-02", "sw-03", "sw-04", "sw-05", "sw-06", "sw-07", "sw-08", "de-01", "de-02", "de-03", "de-04"];
const probes = ["sw-02", "sw-07", "sw-08", "de-04"];
export const maxOutputTokens = 1536;
export const digest = (data) => createHash("sha256").update(data).digest("hex");

export function validateCorpus(raw) {
  if (digest(raw) !== corpusHash) throw new Error("corpus_fingerprint_mismatch");
  const data = JSON.parse(raw);
  if (data.version !== "q5-tts-corpus-v1" || data.cases.length !== 36) throw new Error("invalid_corpus");
  return data.cases;
}

export function makePlan(cases, stage) {
  let selections;
  let variants;
  switch (stage) {
    case "model":
      selections = modelCases;
      variants = [[mini, "alloy", 1], [full, "alloy", 1]];
      break;
    case "voice":
      selections = probes;
      variants = [[mini, "alloy", 1], [mini, "marin", 1]];
      break;
    case "tempo":
      selections = probes;
      variants = [[mini, "alloy", 1], [mini, "alloy", 0.85], [mini, "alloy", 1.15]];
      break;
    case "confirmation":
      selections = cases.filter((item) => item.split === "confirmation").map(({ id }) => id);
      variants = [[mini, "alloy", 1], [full, "alloy", 1]];
      break;
    default:
      throw new Error("invalid_stage");
  }
  return selections.flatMap((id, index) => {
    const item = cases.find((c) => c.id === id);
    if (!item || item.split !== (stage === "confirmation" ? stage : "development")) throw new Error("invalid_split");
    const instructions = `Speak the supplied text verbatim in natural ${item.language === "sw" ? "Tanzanian Kiswahili" : "German"}. Use a warm, calm, conversational delivery, clear articulation, natural stress, melodic intonation and appropriate pauses. Do not add, omit, translate or explain anything.`;
    return variants.map((_, offset) => {
      const [model, voice, speed] = variants[(index + offset) % variants.length];
      const inputLimit = Buffer.byteLength(item.text + instructions) + 4096;
      const job = { id, model, voice, speed, text: item.text, instructions, maxTokens: maxOutputTokens, inputLimit };
      return { ...job, key: digest(JSON.stringify(job)),
        reserveUsd: (inputLimit * prices[model].textIn * 1.25 + maxOutputTokens * prices[model].audioOut) / 1e6 };
    });
  });
}

export function pcmMetrics(pcm) {
  if (!Buffer.isBuffer(pcm) || pcm.length < 2 || pcm.length % 2) throw new Error("invalid_pcm");
  const samples = pcm.length / 2;
  let peak = 0, clips = 0, squares = 0, silentRun = 0, longestSilence = 0;
  for (let index = 0; index < pcm.length; index += 2) {
    const level = Math.abs(pcm.readInt16LE(index));
    peak = Math.max(peak, level);
    if (level >= 32767) clips++;
    squares += level * level;
    silentRun = level <= 33 ? silentRun + 1 : 0;
    longestSilence = Math.max(longestSilence, silentRun);
  }
  return { format: "WAV PCM16 mono", sampleRate: 24000, durationMs: samples / 24, peak, clips,
    rms: Math.sqrt(squares / samples), longestLowLevelMs: longestSilence / 24 };
}

export function measuredCost(job, usage) {
  const input = usage?.input_tokens;
  const output = usage?.output_tokens;
  const audio = usage?.output_token_details?.audio_tokens;
  const valid = (n) => Number.isSafeInteger(n) && n >= 0;
  const exceeded = (valid(input) && input > job.inputLimit) || (valid(output) && output > job.maxTokens);
  if (!valid(input) || !valid(output) || !valid(audio) || audio > output) return { estimatedUsd: null, exceeded };
  const rates = prices[job.model];
  return { estimatedUsd: (input * rates.textIn + audio * rates.audioOut + (output - audio) * rates.textOut) / 1e6, exceeded };
}

export function estimatedPlanCost(jobs) {
  // A planning scenario for neutral speech. OpenAI documents 20 output
  // audio tokens/second. The word rate and text token allowance are estimates.
  return [150, 110].map((wordsPerMinute) => jobs.reduce((total, job) => {
    const words = job.text.trim().split(/\s+/u).length;
    const input = Math.ceil(Buffer.byteLength(job.text + job.instructions) / 3) + 64;
    const rate = prices[job.model];
    return total + (input * rate.textIn + words * 2 * rate.textOut +
      words * 1200 / (wordsPerMinute * job.speed) * rate.audioOut) / 1e6;
  }, 0));
}

export function summarize(rows) {
  return Object.fromEntries([...new Set(rows.map((r) => r.model + "/" + r.voice + "/" + r.speed))].map((key) => {
    const group = rows.filter((r) => r.model + "/" + r.voice + "/" + r.speed === key);
    const ok = group.filter((r) => r.status === "completed");
    const costs = group.filter((r) => r.estimatedUsd != null && !r.reused);
    return [key, { attempts: group.length, completed: ok.length, reused: ok.filter((r) => r.reused).length,
      errors: group.length - ok.length, errorRate: 1 - ok.length / group.length,
      firstAudioMs: timing(ok.map((r) => r.firstAudioMs)), completeMs: timing(ok.map((r) => r.completeMs)),
      durationMs: timing(ok.map((r) => r.metrics.durationMs)), generationToAudioRatio: timing(ok.map((r) => r.ratio)),
      measuredCostCount: costs.length, estimatedUsd: costs.length ? costs.reduce((n,r) => n+r.estimatedUsd, 0) : null }];
  }));
}
