import { azureFormat, azureRegion, azureSpeechSsml, synthesizeAzureAudio, type AzureAudioFormat } from "./azureSpeechRest.mjs";
import { ComparisonError, wav } from "./realtimeAudio.mjs";
import { TranslatorPipelineError } from "./errors";
import type { TranslatorSpeechGateway } from "./speech";

export class AzureSpeechFailure extends TranslatorPipelineError {
  constructor(readonly reason: "quota" | "timeout" | "abort" | "request" | "unavailable",
    readonly upstreamStatus: number | null = null,
    readonly observations: { phase?: string | null; bytesReceived?: number; firstAudioMs?: number; elapsedMs?: number } = {}) {
    super("speech_failed", "Azure speech failed");
  }
}

export function azureSpeechConfigured(env = process.env) {
  return Boolean(env.AZURE_SPEECH_KEY && /^[!-~]{16,512}$/.test(env.AZURE_SPEECH_KEY) &&
    env.AZURE_SPEECH_REGION === azureRegion && env.TRANSLATOR_TTS_DISABLED !== "true");
}

export function createAzureSpeechGateway(options: {
  voice: string;
  model: string;
  format?: AzureAudioFormat;
  onSpeechRequestStarted: () => void;
}, env = process.env): TranslatorSpeechGateway {
  const key = env.AZURE_SPEECH_KEY;
  if (!key || !azureSpeechConfigured(env)) {
    throw new TranslatorPipelineError("configuration", "Azure speech unavailable");
  }
  return {
    async synthesize(text, language, speed, signal) {
      const deadline = AbortSignal.timeout(35_000);
      const active = signal ? AbortSignal.any([deadline, signal]) : deadline;
      try {
        active.throwIfAborted();
        const ssml = azureSpeechSsml(text, language, options.voice, speed);
        const started = performance.now();
        options.onSpeechRequestStarted();
        const format = options.format ?? azureFormat;
        const result = await synthesizeAzureAudio({ format, key, ssml, signal: active, maxBytes: 4_200_000 });
        active.throwIfAborted();
        const encodingStarted = performance.now();
        const pcm = format === azureFormat;
        const audio = pcm ? wav(result.audio, 4_200_000) : new Uint8Array(result.audio);
        const encodingMs = Math.round(performance.now() - encodingStarted);
        return new Response(audio, { headers: {
          "Content-Type": pcm ? "audio/wav" : "audio/mpeg",
          "Content-Length": String(audio.byteLength),
          "X-Synthesis-Metadata": JSON.stringify({
            ttsProvider: "azure", ttsRequestedModel: options.model, ttsReportedModel: null,
            ttsVoice: options.voice, ttsSpeed: speed, ttsFormat: format,
            ...(pcm ? { ttsAudioDurationMs: result.audio.length / 48 } : {}), ttsGenerationMs: Math.round(performance.now() - started),
            ttsProviderTimeToFirstByteMs: Math.round(result.firstAudioMs), ttsProviderResponseReadyMs: result.providerResponseReadyMs,
            ttsAudioEncodingMs: encodingMs,
            ttsUsage: { estimatedInputCharacters: [...text].length },
          }),
        } });
      } catch (error) {
        const details = error instanceof ComparisonError ? error.diagnostics : {};
        const status = details.handshakeStatus ?? null;
        const observations = { phase: details.phase, bytesReceived: details.bytesReceived, firstAudioMs: details.firstAudioMs, elapsedMs: details.elapsedMs };
        if (signal?.aborted) throw new AzureSpeechFailure("abort", status, observations);
        if (deadline.aborted) throw new AzureSpeechFailure("timeout", status, observations);
        if (status === 429) throw new AzureSpeechFailure("quota", status, observations);
        if (error instanceof Error && error.message === "invalid_azure_speech_text") throw new AzureSpeechFailure("request");
        throw new AzureSpeechFailure("unavailable", status, observations);
      }
    },
  };
}
