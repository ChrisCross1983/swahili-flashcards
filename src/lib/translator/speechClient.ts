import { legacySpeech } from "./speechConfig";
import { speechParts, joinSpeechWav } from "./speechParts";
import type { TranslationLanguage } from "@/lib/translator/types";
import {
  createCorrelationId,
  parseTimingHeader,
  SPEECH_TIMING_HEADER,
  TRANSLATOR_CORRELATION_HEADER,
} from "@/lib/translator/performanceHeaders";
import {
  applyAuthFailureType,
  failureFromHttp,
  networkFailure,
  TranslatorOperationError,
  type TranslatorFailure,
} from "@/lib/translator/reliability";

const SPEECH_ERROR_MESSAGE = "Die Sprachausgabe konnte nicht erstellt werden.";
const SPEECH_READY_MESSAGE =
  "Audio ist bereit. Tippe einmal auf „Abspielen“ – es wird nicht neu erzeugt.";
const SPEECH_PLAYBACK_ERROR_MESSAGE = "Die Wiedergabe ist gerade nicht möglich.";

export type TranslatorSpeechFailureKind =
  | "generation"
  | "autoplay-blocked"
  | "playback";

export type TranslatorSpeechGenerationDiagnostics = {
  ttsParts?: TranslatorSpeechGenerationDiagnostics[];
  ttsProvider?: string;
  ttsFormat?: string;
  ttsProviderTimeToFirstByteMs?: number;
  ttsServerPreProviderMs?: number;
  ttsProviderResponseReadyMs?: number;
  ttsServerResponseReadyMs?: number;
  ttsClientHeadersMs?: number;
  ttsClientFirstByteMs?: number;
  ttsClientUnattributedHeadersMs?: number;
  ttsAudioEncodingMs?: number;
  ttsReportedModel?: string | null;
  ttsRequestedModel?: string;
  ttsVoice?: string;
  ttsSpeed?: number;
  ttsAudioDurationMs?: number;
  ttsUsage?: Record<string, unknown> | null;
  ttsModel: string;
  ttsGenerationMs: number;
  ttsRequestMs?: number;
  ttsRequestCorrelationId?: string;
  ttsClientRequestStartedAt?: string;
  ttsRouteReceivedAt?: string | null;
  ttsAuthStartedAt?: string | null;
  ttsAuthCompletedAt?: string | null;
  ttsAuthClientPreparationStartedAt?: string | null;
  ttsAuthClientPreparationCompletedAt?: string | null;
  ttsAuthUserLookupStartedAt?: string | null;
  ttsAuthUserLookupCompletedAt?: string | null;
  ttsBodyReadStartedAt?: string | null;
  ttsBodyReadCompletedAt?: string | null;
  ttsJsonParseStartedAt?: string | null;
  ttsJsonParseCompletedAt?: string | null;
  ttsValidationStartedAt?: string | null;
  ttsValidationCompletedAt?: string | null;
  ttsInputNormalizationStartedAt?: string | null;
  ttsInputNormalizationCompletedAt?: string | null;
  ttsServiceEnteredAt?: string | null;
  ttsInstructionPreparationStartedAt?: string | null;
  ttsInstructionPreparationCompletedAt?: string | null;
  ttsOpenAiClientReadyAt?: string | null;
  ttsServerRequestReceivedAt?: string;
  ttsServerParsingDoneAt?: string;
  ttsOpenAiRequestStartedAt?: string;
  ttsOpenAiFirstByteAt?: string | null;
  ttsOpenAiCompletedAt?: string | null;
  ttsServerFirstByteSentAt?: string | null;
  ttsServerCompletedAt?: string | null;
  ttsClientFirstByteAt?: string;
  ttsClientResponseCompletedAt?: string;
  ttsServerPreOpenAiMs?: number;
  ttsAuthMs?: number | null;
  ttsAuthClientPreparationMs?: number | null;
  ttsAuthUserLookupMs?: number | null;
  ttsBodyReadMs?: number | null;
  ttsJsonParseMs?: number | null;
  ttsValidationMs?: number | null;
  ttsNormalizationMs?: number | null;
  ttsInstructionPreparationMs?: number | null;
  ttsOpenAiClientPreparationMs?: number | null;
  ttsOtherPreOpenAiMs?: number | null;
  ttsOpenAiTimeToFirstByteMs?: number | null;
  ttsOpenAiTotalMs?: number | null;
  ttsServerStreamingOverheadMs?: number | null;
  ttsClientDownloadTotalMs?: number;
  ttsStreamingUsed?: boolean;
  streamingFallbackReason?: string;
  /** Metadata only: no TTS input text is persisted by this diagnostic. */
  ttsInputTextLength?: number;
  ttsAudioByteLength?: number;
  ttsAudioMimeType?: string | null;
};

export type TranslatorSpeechAsset = {
  audio: Blob;
  diagnostics: TranslatorSpeechGenerationDiagnostics;
  serverDiagnostics?: Promise<Partial<TranslatorSpeechGenerationDiagnostics> | null>;
};

export class TranslatorSpeechClientError extends TranslatorOperationError {
  constructor(
    failure = {
      ...networkFailure("tts"),
      message: SPEECH_ERROR_MESSAGE,
    },
  ) {
    super(failure);
    this.name = "TranslatorSpeechClientError";
  }
}

export function getSpeechErrorName(error: unknown) {
  if (!error || typeof error !== "object" || !("name" in error)) {
    return "UnknownError";
  }
  return typeof error.name === "string" ? error.name : "UnknownError";
}

export function isSpeechPlaybackBlockedError(error: unknown) {
  if (getSpeechErrorName(error) === "NotAllowedError") return true;
  if (!error || typeof error !== "object" || !("message" in error)) {
    return false;
  }
  const message =
    typeof error.message === "string" ? error.message.toLowerCase() : "";
  return (
    message.includes("autoplay") ||
    message.includes("user gesture") ||
    message.includes("user interaction") ||
    message.includes("user didn't interact") ||
    message.includes("not allowed by the user agent")
  );
}

export function getTranslatorSpeechFailure(
  error: unknown,
  automatic: boolean,
  speechReady?: boolean,
): { kind: TranslatorSpeechFailureKind; message: string } {
  if (error instanceof TranslatorSpeechClientError) {
    return {
      kind: "generation",
      message: error.failure.category === "AUTH"
        ? error.message
        : SPEECH_ERROR_MESSAGE,
    };
  }
  if (automatic && isSpeechPlaybackBlockedError(error)) {
    return { kind: "autoplay-blocked", message: SPEECH_READY_MESSAGE };
  }
  if (speechReady === false) {
    return { kind: "generation", message: SPEECH_ERROR_MESSAGE };
  }
  return { kind: "playback", message: SPEECH_PLAYBACK_ERROR_MESSAGE };
}

type RequestOptions = {
  voice?: import("./speechConfig").SpeechVoice;
  fetcher?: typeof fetch;
  speechProfile?: string;
  signal?: AbortSignal;
  correlationId?: string;
};

export async function requestTranslatorSpeech(
  text: string,
  language: TranslationLanguage,
  speed: number,
  options: RequestOptions = {},
): Promise<TranslatorSpeechAsset> {
  // MP3 uses one complete provider asset, avoiding WAV-only part assembly.
  if (options.speechProfile?.startsWith("azure-mp3:") || legacySpeech || text.length <= 650 || text.length > 4000) return requestSpeechPart(text, language, speed, options);
  const started = performance.now();
  const files: Blob[] = [];
  const reports: TranslatorSpeechGenerationDiagnostics[] = [];
  for (const part of speechParts(text)) {
    options.signal?.throwIfAborted();
    const result = await requestSpeechPart(part, language, speed, { ...options, correlationId: createCorrelationId("tts") });
    files.push(result.audio);
    reports.push(result.diagnostics);
  }
  const audio = await joinSpeechWav(files);
  return { audio, diagnostics: { ttsModel: reports[0].ttsModel, ttsParts: reports,
    ttsProvider: reports[0].ttsProvider, ttsRequestedModel: reports[0].ttsRequestedModel,
    ttsVoice: reports[0].ttsVoice, ttsSpeed: reports[0].ttsSpeed, ttsReportedModel: reports[0].ttsReportedModel,
    ttsProviderTimeToFirstByteMs: reports[0].ttsProviderTimeToFirstByteMs,
    ttsGenerationMs: reports.reduce((total, r) => total + r.ttsGenerationMs, 0),
    ttsRequestMs: Math.round(performance.now()-started), ttsInputTextLength: text.length,
    ttsAudioByteLength: audio.size, ttsAudioMimeType: audio.type } } satisfies TranslatorSpeechAsset;
}

async function requestSpeechPart(text: string, language: TranslationLanguage, speed: number, options: RequestOptions): Promise<TranslatorSpeechAsset> {
  const requestStartedAt = performance.now();
  const requestStartedIso = new Date().toISOString();
  const correlationId = options.correlationId ?? createCorrelationId("tts");
  const fetcher = options.fetcher ?? fetch;
  let response: Response;
  try {
    response = await fetcher("/api/translator/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [TRANSLATOR_CORRELATION_HEADER]: correlationId,
      },
      body: JSON.stringify({ text, language, speed, voice: options.voice, speechProfile: options.speechProfile }),
      signal: options.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new TranslatorSpeechClientError(networkFailure("tts"));
  }

  if (!response.ok) {
    let apiErrorCode: string | null = null;
    let authFailureType: TranslatorFailure["authFailureType"] = null;
    try {
      const errorBody = await response.clone().json();
      apiErrorCode = errorBody && typeof errorBody === "object" &&
        "code" in errorBody && typeof errorBody.code === "string"
        ? errorBody.code
        : null;
      authFailureType = errorBody && typeof errorBody === "object" &&
        "authFailureType" in errorBody &&
        typeof errorBody.authFailureType === "string" &&
        [
          "missing_session", "invalid_session", "auth_network_error",
          "auth_upstream_error", "unknown_auth_error",
        ].includes(errorBody.authFailureType)
        ? errorBody.authFailureType as TranslatorFailure["authFailureType"]
        : null;
    } catch {
      apiErrorCode = null;
    }
    const retryAfter = response.headers.get("Retry-After")?.trim();
    const retryAfterSeconds = retryAfter ? Number(retryAfter) : Number.NaN;
    throw new TranslatorSpeechClientError(applyAuthFailureType({
      ...failureFromHttp({
      status: response.status,
      apiErrorCode,
      stage: "tts",
      retryAfterMs: Number.isFinite(retryAfterSeconds) && retryAfterSeconds >= 0
        ? Math.min(5_000, Math.round(retryAfterSeconds * 1_000))
        : null,
      }),
    }, authFailureType));
  }

  const responseHeadersReceivedMono = performance.now();
  let audio: Blob;
  let firstByteAt: string | null = null;
  let firstByteMono: number | null = null;
  let streamingFallbackReason: string | undefined;
  try {
    if (!response.body) {
      streamingFallbackReason = "response_body_unavailable";
      audio = await response.blob();
    } else {
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        if (!firstByteAt && chunk.value.byteLength > 0) {
          firstByteAt = new Date().toISOString();
          firstByteMono = performance.now();
        }
        chunks.push(chunk.value);
      }
      audio = new Blob(chunks, {
        type: response.headers.get("content-type") || "audio/mpeg",
      });
    }
  } catch (error) {
    if (getSpeechErrorName(error) === "AbortError") throw error;
    throw new TranslatorSpeechClientError(networkFailure("tts"));
  }
  const declaredLength = response.headers.get("content-length");
  if (audio.size === 0 || (declaredLength !== null && !response.headers.has("content-encoding") &&
    Number(declaredLength) !== audio.size)) {
    throw new TranslatorSpeechClientError({
      ...failureFromHttp({
        status: 502,
        apiErrorCode: "empty_speech_audio",
        stage: "tts",
      }),
      category: "TTS",
      message: SPEECH_ERROR_MESSAGE,
      retryable: false,
    });
  }
  const responseCompletedAt = new Date().toISOString();
  const responseCompletedMono = performance.now();
  const ttsRequestMs = Math.round(responseCompletedMono - requestStartedAt);
  const ttsClientDownloadTotalMs = Math.round(
    responseCompletedMono - responseHeadersReceivedMono,
  );
  const generationHeader = Number(
    response.headers.get("X-Translator-Speech-Generation-Ms") ?? NaN,
  );
  const responseCorrelationId =
    response.headers.get(TRANSLATOR_CORRELATION_HEADER)?.trim() || correlationId;
  const headerDiagnostics = parseTimingHeader<TranslatorSpeechGenerationDiagnostics>(
    response.headers.get(SPEECH_TIMING_HEADER),
  );
  // Azure returns a fully generated audio with provider and server timings in the POST headers.
  // The client measures download completion itself; the extra authenticated GET is redundant.
  const bufferedAzure = headerDiagnostics?.ttsProvider === "azure" &&
    typeof headerDiagnostics.ttsServerResponseReadyMs === "number";
  const serverDiagnostics = bufferedAzure ? undefined : fetcher(
    `/api/translator/speech?correlationId=${encodeURIComponent(responseCorrelationId)}`,
    { method: "GET", signal: options.signal },
  ).then(async (diagnosticResponse) => {
    if (!diagnosticResponse.ok) return null;
    const value = await diagnosticResponse.json().catch(() => null);
    return value && typeof value === "object"
      ? value as Partial<TranslatorSpeechGenerationDiagnostics>
      : null;
  }).catch(() => null);
  return {
    audio,
    diagnostics: {
      ttsModel:
        response.headers.get("X-Translator-Speech-Model")?.trim() || "unknown",
      ttsGenerationMs:
        Number.isFinite(generationHeader) && generationHeader >= 0
          ? generationHeader
          : ttsRequestMs,
      ttsRequestMs,
      ...headerDiagnostics,
      ttsRequestCorrelationId: responseCorrelationId,
      ttsClientRequestStartedAt: requestStartedIso,
      ...(firstByteAt ? { ttsClientFirstByteAt: firstByteAt } : {}),
      ttsClientResponseCompletedAt: responseCompletedAt,
      ttsClientDownloadTotalMs,
      ttsClientHeadersMs: Math.round(responseHeadersReceivedMono - requestStartedAt),
      ...(firstByteMono === null ? {} : { ttsClientFirstByteMs: Math.round(firstByteMono - requestStartedAt) }),
      ...(typeof headerDiagnostics?.ttsServerResponseReadyMs === "number" &&
        responseHeadersReceivedMono - requestStartedAt >= headerDiagnostics.ttsServerResponseReadyMs ? {
          ttsClientUnattributedHeadersMs: Math.round(responseHeadersReceivedMono - requestStartedAt - headerDiagnostics.ttsServerResponseReadyMs),
        } : {}),
      ttsStreamingUsed: streamingFallbackReason === undefined,
      ttsInputTextLength: text.length,
      ttsAudioByteLength: audio.size,
      ttsAudioMimeType: audio.type || response.headers.get("content-type") || null,
      ...(streamingFallbackReason ? { streamingFallbackReason } : {}),
    },
    serverDiagnostics,
  } satisfies TranslatorSpeechAsset;
}

export function isSpeechAbortError(error: unknown) {
  return getSpeechErrorName(error) === "AbortError";
}
