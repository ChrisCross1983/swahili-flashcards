import { isSpeechVoice } from "@/lib/translator/speechConfig";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import type { TranslationLanguage } from "@/lib/translator/types";
import { getTranslatorPipelineErrorCode } from "@/lib/translator/server/errors";
import { createOpenAISpeechGateway } from "@/lib/translator/server/openai";
import {
  generateTranslatorSpeech,
  MAX_SPEECH_TEXT_LENGTH,
} from "@/lib/translator/server/speech";
import { isValidSpeechSpeed } from "@/lib/translator/speechSpeed";
import { speechRouteProfile } from "@/lib/translator/server/speechProvider";
import { AzureSpeechFailure, createAzureSpeechGateway } from "@/lib/translator/server/azureSpeech";
import {
  serverTimingHeader,
  SPEECH_TIMING_HEADER,
  TRANSLATOR_CORRELATION_HEADER,
  validCorrelationId,
} from "@/lib/translator/performanceHeaders";
import {
  getSpeechServerDiagnostics,
  setSpeechServerDiagnostics,
  updateSpeechServerDiagnostics,
} from "@/lib/translator/server/speechDiagnostics";
import {
  otherPreOpenAiTiming,
  roundedServerTiming,
  ServerStageTimings,
} from "@/lib/translator/server/preOpenAiTimings";

export const maxDuration = 60;
export const runtime = "nodejs";

type TtsPreOpenAiStage =
  | "auth"
  | "authClientPreparation"
  | "authUserLookup"
  | "bodyRead"
  | "jsonParse"
  | "validation"
  | "normalization"
  | "openAiClientPreparation"
  | "instructionPreparation";

function errorResponse(status: number, code: string, error: string) {
  return NextResponse.json({ error, code }, { status, headers: { "Cache-Control": "private, no-store" } });
}

function parseLanguage(value: unknown): TranslationLanguage | null {
  return value === "de" || value === "sw" ? value : null;
}

export async function GET(request: Request) {
  const { user, response } = await requireUser();
  if (response) {
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
  const correlationId = validCorrelationId(
    new URL(request.url).searchParams.get("correlationId"),
  );
  if (!correlationId) return errorResponse(400, "invalid_request", "Ungültige Anfrage.");
  const diagnostics = getSpeechServerDiagnostics(JSON.stringify([user.id, correlationId]));
  if (!diagnostics) return errorResponse(404, "not_found", "Diagnostik nicht verfügbar.");
  return NextResponse.json(diagnostics, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(request: Request) {
  const requestReceivedMono = performance.now();
  const requestReceivedAt = new Date().toISOString();
  const stages = new ServerStageTimings<TtsPreOpenAiStage>();
  const correlationId = validCorrelationId(
    request.headers.get(TRANSLATOR_CORRELATION_HEADER),
  );
  stages.start("auth");
  const { user, response } = await requireUser({
    onClientPreparationStarted: () => {
      stages.start("authClientPreparation");
    },
    onClientPreparationCompleted: () => {
      stages.complete("authClientPreparation");
    },
    onUserLookupStarted: () => {
      stages.start("authUserLookup");
    },
    onUserLookupCompleted: () => {
      stages.complete("authUserLookup");
    },
  });
  stages.complete("auth");
  if (response) {
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }

  let bodyText: string;
  stages.start("bodyRead");
  try {
    bodyText = await request.text();
  } catch {
    stages.complete("bodyRead");
    return errorResponse(400, "invalid_request", "Ungültige Anfrage.");
  }
  stages.complete("bodyRead");
  let body: unknown;
  stages.start("jsonParse");
  try {
    body = JSON.parse(bodyText);
  } catch {
    stages.complete("jsonParse");
    return errorResponse(400, "invalid_request", "Ungültige Anfrage.");
  }
  stages.complete("jsonParse");

  stages.start("normalization");
  const payload = body && typeof body === "object"
    ? body as Record<string, unknown>
    : null;
  const text = typeof payload?.text === "string" ? payload.text.trim() : "";
  const language = parseLanguage(payload?.language);
  const speed = payload?.speed;
  const voice = payload?.voice === undefined ? "alloy" : payload.voice;
  if (!isSpeechVoice(voice)) return errorResponse(400, "invalid_voice", "Ungültige Stimme.");
  stages.complete("normalization");
  stages.start("validation");
  if (!body || typeof body !== "object") {
    stages.complete("validation");
    return errorResponse(400, "invalid_request", "Ungültige Anfrage.");
  }

  if (!text) {
    stages.complete("validation");
    return errorResponse(400, "invalid_text", "Text für die Sprachausgabe fehlt.");
  }
  if (!language) {
    stages.complete("validation");
    return errorResponse(400, "invalid_language", "Ungültige Sprache.");
  }
  if (!isValidSpeechSpeed(speed)) {
    stages.complete("validation");
    return errorResponse(400, "invalid_speed", "Ungültiges Sprechtempo.");
  }
  if (text.length > MAX_SPEECH_TEXT_LENGTH) {
    stages.complete("validation");
    return errorResponse(413, "text_too_long", "Der Text ist zu lang.");
  }
  stages.complete("validation");

  // Older callers (including experimental Live V2) may still assemble WAV parts.
  // Only clients presenting the current negotiated profile receive Preview MP3.
  const profile = speechRouteProfile(language, payload?.speechProfile === undefined
    ? { ...process.env, TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT: "raw-24khz-16bit-mono-pcm", TRANSLATOR_CLASSIC_AUDIO_FORMAT: "raw-24khz-16bit-mono-pcm" }
    : process.env);
  const isAzure = profile.provider === "azure";
  if (payload?.speechProfile !== undefined && payload.speechProfile !== profile.cacheProfile) {
    return errorResponse(409, "speech_profile_changed", "Bitte lade die Seite für die aktuelle Sprachausgabe neu.");
  }
  if (isAzure && !profile.valid) return errorResponse(503, "service_unavailable", "Die Sprachausgabe ist derzeit nicht verfügbar.");

  try {
    const parsingDoneAt = new Date().toISOString();
    const serviceEnteredAt = new Date().toISOString();
    const providerStart: { mono: number | null; at: string | null } = {
      mono: null,
      at: null,
    };
    stages.start("openAiClientPreparation");
    const onSpeechRequestStarted = () => {
      providerStart.mono = performance.now();
      providerStart.at = new Date().toISOString();
    };
    const gateway = isAzure
      ? createAzureSpeechGateway({ voice: profile.getVoice(voice), model: profile.model, format: profile.format, onSpeechRequestStarted })
      : createOpenAISpeechGateway(undefined, {
          voice,
          onInstructionPreparationStarted: () => {
            stages.start("instructionPreparation");
          },
          onInstructionPreparationCompleted: () => {
            stages.complete("instructionPreparation");
          },
          onSpeechRequestStarted,
        });
    const openAiClientReadyAt = stages.complete("openAiClientPreparation");
    const upstream = await generateTranslatorSpeech(
      text,
      language,
      speed,
      gateway,
      request.signal,
    );
    const providerStartedMono = providerStart.mono;
    const providerStartedAt = providerStart.at;
    if (providerStartedMono === null || providerStartedAt === null) {
      throw new Error("Speech gateway did not report request start");
    }
    const providerResponseReadyMono = performance.now();
    const upstreamHeadersAt = new Date().toISOString();
    const preOpenAiMs = providerStartedMono - requestReceivedMono;
    const ttsStageDurations = {
      ttsAuthMs: stages.duration("auth"),
      ttsBodyReadMs: stages.duration("bodyRead"),
      ttsJsonParseMs: stages.duration("jsonParse"),
      ttsValidationMs: stages.duration("validation"),
      ttsNormalizationMs: stages.duration("normalization"),
      ttsInstructionPreparationMs: stages.duration("instructionPreparation"),
      ttsOpenAiClientPreparationMs: stages.duration("openAiClientPreparation"),
    };
    const ttsOtherPreOpenAiMs = otherPreOpenAiTiming(
      preOpenAiMs,
      Object.values(ttsStageDurations),
    );
    const preOpenAiDiagnostics = {
      ttsRouteReceivedAt: requestReceivedAt,
      ttsAuthStartedAt: stages.startedAt("auth"),
      ttsAuthCompletedAt: stages.completedAt("auth"),
      ttsAuthClientPreparationStartedAt:
        stages.startedAt("authClientPreparation"),
      ttsAuthClientPreparationCompletedAt:
        stages.completedAt("authClientPreparation"),
      ttsAuthUserLookupStartedAt: stages.startedAt("authUserLookup"),
      ttsAuthUserLookupCompletedAt: stages.completedAt("authUserLookup"),
      ttsBodyReadStartedAt: stages.startedAt("bodyRead"),
      ttsBodyReadCompletedAt: stages.completedAt("bodyRead"),
      ttsJsonParseStartedAt: stages.startedAt("jsonParse"),
      ttsJsonParseCompletedAt: stages.completedAt("jsonParse"),
      ttsValidationStartedAt: stages.startedAt("validation"),
      ttsValidationCompletedAt: stages.completedAt("validation"),
      ttsInputNormalizationStartedAt: stages.startedAt("normalization"),
      ttsInputNormalizationCompletedAt: stages.completedAt("normalization"),
      ttsServiceEnteredAt: serviceEnteredAt,
      ttsInstructionPreparationStartedAt:
        stages.startedAt("instructionPreparation"),
      ttsInstructionPreparationCompletedAt:
        stages.completedAt("instructionPreparation"),
      ttsOpenAiClientReadyAt: isAzure ? null : openAiClientReadyAt,
      ttsAuthMs: roundedServerTiming(ttsStageDurations.ttsAuthMs),
      ttsAuthClientPreparationMs: roundedServerTiming(
        stages.duration("authClientPreparation"),
      ),
      ttsAuthUserLookupMs: roundedServerTiming(
        stages.duration("authUserLookup"),
      ),
      ttsBodyReadMs: roundedServerTiming(ttsStageDurations.ttsBodyReadMs),
      ttsJsonParseMs: roundedServerTiming(ttsStageDurations.ttsJsonParseMs),
      ttsValidationMs: roundedServerTiming(ttsStageDurations.ttsValidationMs),
      ttsNormalizationMs: roundedServerTiming(
        ttsStageDurations.ttsNormalizationMs,
      ),
      ttsInstructionPreparationMs: roundedServerTiming(
        ttsStageDurations.ttsInstructionPreparationMs,
      ),
      ttsOpenAiClientPreparationMs: roundedServerTiming(
        ttsStageDurations.ttsOpenAiClientPreparationMs,
      ),
      ttsOtherPreOpenAiMs: roundedServerTiming(ttsOtherPreOpenAiMs),
    };
    const correlation = correlationId ?? `tts-server-${Date.now()}`;
    const diagnosticsKey = JSON.stringify([user.id, correlation]);
    setSpeechServerDiagnostics(diagnosticsKey, {
      ttsRequestCorrelationId: correlation,
      ttsServerRequestReceivedAt: requestReceivedAt,
      ttsServerParsingDoneAt: parsingDoneAt,
      ttsOpenAiRequestStartedAt: isAzure ? null : providerStartedAt,
      ttsProviderRequestStartedAt: providerStartedAt,
      ...preOpenAiDiagnostics,
      ttsOpenAiFirstByteAt: null,
      ttsOpenAiCompletedAt: null,
      ttsServerFirstByteSentAt: null,
      ttsServerCompletedAt: null,
      ttsServerPreOpenAiMs: isAzure ? null : Math.round(preOpenAiMs),
      ttsOpenAiTimeToFirstByteMs: null,
      ttsOpenAiTotalMs: null,
      ttsServerStreamingOverheadMs: null,
      status: "streaming",
    });
    const synthesis = JSON.parse(upstream.headers.get("X-Synthesis-Metadata") ?? "{}");
    const azureProviderResponseReadyMs = synthesis.ttsProviderResponseReadyMs;
    const providerResponseReadyMs = isAzure && typeof azureProviderResponseReadyMs === "number" &&
      Number.isFinite(azureProviderResponseReadyMs) && azureProviderResponseReadyMs >= 0
      ? azureProviderResponseReadyMs
      : Math.round(providerResponseReadyMono - providerStartedMono);
    const reader = upstream.body!.getReader();
    let firstByteSeen = false;
    const stream = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const chunk = await reader.read();
          if (chunk.done) {
            const providerCompletedMono = performance.now();
            const providerCompletedAt = new Date().toISOString();
            const serverCompletedMono = performance.now();
            const serverCompletedAt = new Date().toISOString();
            updateSpeechServerDiagnostics(diagnosticsKey, {
              ttsOpenAiCompletedAt: isAzure ? null : synthesis.ttsGenerationMs === undefined ? providerCompletedAt : upstreamHeadersAt,
              ttsServerCompletedAt: serverCompletedAt,
              ttsOpenAiTotalMs: isAzure ? null : synthesis.ttsGenerationMs ?? Math.round(
                providerCompletedMono - providerStartedMono,
              ),
              ttsServerStreamingOverheadMs: Math.round(
                serverCompletedMono - providerCompletedMono,
              ),
              status: "completed",
            });
            controller.close();
            return;
          }
          if (!firstByteSeen && chunk.value.byteLength > 0) {
            firstByteSeen = true;
            const firstByteAt = new Date().toISOString();
            updateSpeechServerDiagnostics(diagnosticsKey, {
              ttsOpenAiFirstByteAt: isAzure ? null : synthesis.ttsOpenAiTimeToFirstByteMs === undefined ? firstByteAt : new Date(Date.parse(providerStartedAt) + synthesis.ttsOpenAiTimeToFirstByteMs).toISOString(),
              ttsServerFirstByteSentAt: firstByteAt,
              ttsOpenAiTimeToFirstByteMs: isAzure ? null : synthesis.ttsOpenAiTimeToFirstByteMs ?? Math.round(
                performance.now() - providerStartedMono,
              ),
            });
          }
          controller.enqueue(chunk.value);
        } catch (error) {
          updateSpeechServerDiagnostics(diagnosticsKey, { status: "failed" });
          controller.error(error);
        }
      },
      async cancel(reason) {
        updateSpeechServerDiagnostics(diagnosticsKey, { status: "failed" });
        await reader.cancel(reason).catch(() => undefined);
      },
    });
    const timing = {
      ttsProvider: profile.provider, ttsRequestedModel: profile.model, ttsVoice: voice, ttsSpeed: speed,
      ...synthesis,
      ttsRequestCorrelationId: correlation,
      ttsServerRequestReceivedAt: requestReceivedAt,
      ttsServerParsingDoneAt: parsingDoneAt,
      ttsOpenAiRequestStartedAt: isAzure ? null : providerStartedAt,
      ttsProviderRequestStartedAt: providerStartedAt,
      ttsOpenAiResponseHeadersAt: isAzure ? null : upstreamHeadersAt,
      ttsServerPreOpenAiMs: isAzure ? null : Math.round(preOpenAiMs),
      ttsServerPreProviderMs: Math.round(preOpenAiMs),
      ttsProviderResponseReadyMs: providerResponseReadyMs,
      ttsServerResponseReadyMs: Math.round(performance.now() - requestReceivedMono),
      ...preOpenAiDiagnostics,
    };
    const serverTiming = serverTimingHeader({
      "app-pre": preOpenAiMs,
      [isAzure ? "azure-response" : "openai-headers"]: performance.now() - providerStartedMono,
      total: performance.now() - requestReceivedMono,
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("Content-Type") ?? "audio/mpeg",
        ...(isAzure && upstream.headers.has("Content-Length") ? { "Content-Length": upstream.headers.get("Content-Length")! } : {}),
        "Cache-Control": "private, no-store",
        "X-Translator-Speech-Model": profile.model,
        [TRANSLATOR_CORRELATION_HEADER]: correlation,
        [SPEECH_TIMING_HEADER]: JSON.stringify(timing),
        ...(serverTiming ? { "Server-Timing": serverTiming } : {}),
      },
    });
  } catch (error) {
    if (error instanceof AzureSpeechFailure) {
      if (error.reason !== "abort") {
        console.warn("[translator] azure speech failed", { reason: error.reason, status: error.upstreamStatus });
      }
      const status = { quota: 429, timeout: 504, abort: 499, request: 400, unavailable: 502 }[error.reason];
      const failure = errorResponse(status, `speech_${error.reason}`, "Die Sprachausgabe konnte nicht erstellt werden.");
      failure.headers.set(SPEECH_TIMING_HEADER, JSON.stringify({
        ttsProvider: profile.provider, ttsFormat: isAzure ? profile.format : undefined,
        ttsServerResponseReadyMs: Math.round(performance.now() - requestReceivedMono),
        ttsProviderHttpStatus: error.upstreamStatus,
        ttsProviderFailurePhase: error.observations.phase,
        ttsProviderReceivedBytes: error.observations.bytesReceived,
        ttsProviderTimeToFirstByteMs: error.observations.firstAudioMs,
        ttsProviderFailureElapsedMs: error.observations.elapsedMs,
      }));
      return failure;
    }
    const code = getTranslatorPipelineErrorCode(error) ?? "speech_failed";
    console.error("[translator] speech request failed", { code });

    if (code === "configuration") {
      return errorResponse(
        503,
        "service_unavailable",
        "Die Sprachausgabe ist derzeit nicht verfügbar.",
      );
    }
    return errorResponse(
      502,
      "speech_failed",
      "Die Sprachausgabe konnte nicht erstellt werden.",
    );
  }
}
