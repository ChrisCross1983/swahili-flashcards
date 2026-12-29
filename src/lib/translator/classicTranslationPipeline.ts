import {
  requestAudioTranslation,
  requestTextTranslation,
  TranslatorClientError,
} from "@/lib/translator/client";
import type { ClassicRealtimeTranscriptionResult } from "@/lib/translator/classicRealtimeTranscription";
import { analyzeTranscriptAnomaly, type TranscriptAnomalyMetrics } from "./transcriptAnomaly";
import type { TranslatorProcessingAttempt } from "./transcriptionProvenance";
import { LIVE_V2_CONFIG } from "./live/v2/config";
import type { TranslationRequestDirection, TranslationResult } from "@/lib/translator/types";
import { isUserAbort, TranslatorOperationError } from "@/lib/translator/reliability";
import type { RecordedAudioDiagnostics } from "@/lib/translator/recordedAudio";

export type SemanticRescueContext = {
  primaryTranscript: string;
  primaryModel: string;
  rescueTranscript: string | null;
  rescueModel: string | null;
  primaryFailure: TranslatorOperationError["failure"];
  rescueFailure: TranslatorOperationError["failure"] | null;
  primaryFailureToRescueStartMs: number;
  rescueTranscriptionMs: number | null;
  rescueTranscriptToTranslationReadyMs: number | null;
  semanticRescueTotalMs: number;
};

type Dependencies = {
  requestText?: typeof requestTextTranslation;
  requestAudio?: typeof requestAudioTranslation;
  wait?: (delayMs: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
};

function waitForRetry(delayMs: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException("Request aborted", "AbortError"));
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, delayMs);
    signal.addEventListener("abort", abort, { once: true });
  });
}

function isUnsupportedLanguage(error: unknown): error is TranslatorOperationError {
  return error instanceof TranslatorOperationError &&
    error.failure.apiErrorCode === "unsupported_language";
}

function metric(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function notify<T>(callback: ((context: T) => void) | undefined, context: T) {
  try {
    callback?.(context);
  } catch {
    // Diagnostics/UI hooks must never change translation outcome.
  }
}

function qualityFromDiagnostics(diagnostics: TranslationResult["diagnostics"]): TranscriptAnomalyMetrics | null {
  if (!diagnostics.transcriptionGuardStatus) return null;
  return {
    transcriptionGuardStatus: diagnostics.transcriptionGuardStatus,
    transcriptionLanguageReview: "unreviewed",
    transcriptionAudioEvidence: diagnostics.transcriptionAudioEvidence ?? "unavailable",
    transcriptAnomalyDetected: diagnostics.transcriptAnomalyDetected === true,
    transcriptAnomalyReason: diagnostics.transcriptAnomalyReason ?? null,
    transcriptWordCount: diagnostics.transcriptWordCount ?? 0,
    transcriptUniqueWordCount: diagnostics.transcriptUniqueWordCount ?? 0,
    transcriptUniqueWordRatio: diagnostics.transcriptUniqueWordRatio ?? 0,
    transcriptMaxRepeatedTokenRun: diagnostics.transcriptMaxRepeatedTokenRun ?? 0,
    transcriptDominantTokenRatio: diagnostics.transcriptDominantTokenRatio ?? 0,
    transcriptRepeatedPhraseDetected: diagnostics.transcriptRepeatedPhraseDetected === true,
    transcriptUnexpectedScriptDetected: diagnostics.transcriptUnexpectedScriptDetected === true,
    transcriptAudioSpeechMismatchDetected: diagnostics.transcriptAudioSpeechMismatchDetected === true,
  };
}

export async function requestClassicTranslation(
  input: {
    realtimeResult: ClassicRealtimeTranscriptionResult;
    transcriptionMs: number | undefined;
    /** Experimental Classic AUTO uses one upload attempt; user may retry explicitly. */
    singleUploadAuto?: boolean;
    getAudioBlob: () => Promise<Blob>;
    direction: TranslationRequestDirection;
    signal: AbortSignal;
    correlationId?: string;
    ownerId?: string;
    onAttemptCompleted?: (attempt: Pick<TranslatorProcessingAttempt,
      "attemptId" | "phase" | "outcome" | "errorCode" | "transcription" | "quality">) => void;
    onResponseCompleted?: (now: number) => void;
    recordedAudioDiagnostics?: RecordedAudioDiagnostics;
    simulatePrimaryUnsupportedLanguage?: boolean;
    onSemanticRescueStarted?: (context: Pick<SemanticRescueContext, "primaryTranscript" | "primaryFailure">) => void;
    onSemanticRescueSucceeded?: (context: SemanticRescueContext) => void;
    onSemanticRescueFailed?: (context: SemanticRescueContext) => void;
    onRetry?: (context: {
      attempt: number;
      reason: string;
      failure: TranslatorOperationError["failure"];
    }) => void;
  },
  dependencies: Dependencies = {},
): Promise<TranslationResult> {
  const requestText = dependencies.requestText ?? requestTextTranslation;
  const requestAudio = dependencies.requestAudio ?? requestAudioTranslation;
  const wait = dependencies.wait ?? waitForRetry;
  const now = dependencies.now ?? (() => performance.now());

  const attachRealtimeEvidence = (provenance: TranslatorProcessingAttempt["transcription"]) => {
    const evidence = input.realtimeResult.ok ? input.realtimeResult.realtimeCommit : undefined;
    if (!evidence || provenance?.path !== "realtime") return provenance;
    return {
      ...provenance,
      realtimeCommit: evidence,
      models: provenance.models.map((model) => ({ ...model, providerReportedModel: evidence.sessionReportedModel ?? model.providerReportedModel })),
    };
  };

  const attempt = async (phase: TranslatorProcessingAttempt["phase"], run: (id: string) => Promise<TranslationResult>) => {
    const attemptId = crypto.randomUUID();
    try {
      const result = await run(attemptId);
      input.signal.throwIfAborted();
      const transcription = attachRealtimeEvidence(result.diagnostics.transcriptionProvenance ?? null);
      notify(input.onAttemptCompleted, {
        attemptId, phase, outcome: "success", errorCode: null,
        transcription,
        quality: qualityFromDiagnostics(result.diagnostics),
      });
      result.diagnostics.processingAttemptId = attemptId;
      if (transcription) result.diagnostics.transcriptionProvenance = transcription;
      return result;
    } catch (error) {
      input.signal.throwIfAborted();
      notify(input.onAttemptCompleted, {
        attemptId, phase, outcome: "failed",
        errorCode: error instanceof TranslatorOperationError ? error.failure.apiErrorCode : null,
        transcription: attachRealtimeEvidence(error instanceof TranslatorClientError ? error.transcriptionProvenance : null),
        quality: error instanceof TranslatorClientError ? error.transcriptAnomaly : null,
      });
      throw error;
    }
  };

  const requestPrimary = (requestAttempt: number) => attempt("primary", async (attemptId) => {
    input.signal.throwIfAborted();
    if (!input.singleUploadAuto && input.realtimeResult.ok && input.transcriptionMs !== undefined) {
      const quality = analyzeTranscriptAnomaly({
        transcript: input.realtimeResult.authoritativeTranscript,
        autoMode: input.direction.sourceLanguage === "auto",
        durationMs: input.recordedAudioDiagnostics?.recordingDurationMs,
        audioQuality: input.recordedAudioDiagnostics?.audioQuality,
      });
      if (quality.transcriptionGuardStatus === "blocked") {
        throw new TranslatorClientError({
          category: "TRANSCRIPTION", healthStatus: "healthy",
          message: "Das Transkript war nicht zuverlässig genug für eine Übersetzung.",
          httpStatus: 422, apiErrorCode: "stt_transcript_implausible",
          retryable: false, retryAfterMs: null, authFailureType: null,
        }, null, quality, {
          path: "realtime", uploadPayload: null,
          models: [{ requestedModel: LIVE_V2_CONFIG.transcriptionModel, providerReportedModel: null }],
          recoveryReason: null, recoveryOutcome: null,
        });
      }
      if (input.simulatePrimaryUnsupportedLanguage) {
        throw new TranslatorClientError({
          category: "VALIDATION",
          message: "Ich konnte die Sprache nicht sicher erkennen. Bitte sprich den Satz noch einmal.",
          healthStatus: "healthy",
          httpStatus: 422,
          apiErrorCode: "unsupported_language",
          retryable: false,
          retryAfterMs: null,
          authFailureType: null,
        }, input.realtimeResult.authoritativeTranscript);
      }
      return requestText(input.realtimeResult.authoritativeTranscript, input.direction, input.transcriptionMs, {
        signal: input.signal,
        correlationId: input.correlationId,
        ownerId: input.ownerId,
        onResponseCompleted: input.onResponseCompleted,
        requestAttempt,
        attemptId,
        requestPhase: "primary",
        recordedAudioDiagnostics: input.recordedAudioDiagnostics,
      });
    }
    const audio = await input.getAudioBlob();
    input.signal.throwIfAborted();
    return requestAudio(audio, input.direction, {
      signal: input.signal,
      correlationId: input.correlationId,
      ownerId: input.ownerId,
      onResponseCompleted: input.onResponseCompleted,
      requestAttempt,
      attemptId,
      requestPhase: "primary",
      recordedAudioDiagnostics: input.recordedAudioDiagnostics,
    });
  });

  if (input.singleUploadAuto) return requestPrimary(0);

  let primaryError: unknown;
  try {
    const result = await requestPrimary(0);
    input.signal.throwIfAborted();
    return result;
  } catch (error) {
    primaryError = error;
  }
  input.signal.throwIfAborted();
  const primaryFailedAt = now();

  if (input.realtimeResult.ok && primaryError instanceof TranslatorOperationError &&
    primaryError.failure.apiErrorCode === "stt_transcript_implausible") {
    return attempt("quality_rescue", async (attemptId) => {
      const audio = await input.getAudioBlob();
      input.signal.throwIfAborted();
      const result = await requestAudio(audio, input.direction, {
        signal: input.signal,
        correlationId: input.correlationId,
        ownerId: input.ownerId,
        attemptId,
        onResponseCompleted: input.onResponseCompleted,
        requestPhase: "quality_rescue",
        recordedAudioDiagnostics: input.recordedAudioDiagnostics,
      });
      return {
        ...result,
        diagnostics: { ...result.diagnostics, transcriptionPath: "audio_upload_fallback" },
      };
    });
  }

  if (
    input.realtimeResult.ok &&
    input.transcriptionMs !== undefined &&
    !input.signal.aborted &&
    isUnsupportedLanguage(primaryError)
  ) {
    const rescueStartedAt = now();
    notify(input.onSemanticRescueStarted, {
      primaryTranscript: input.realtimeResult.authoritativeTranscript,
      primaryFailure: primaryError.failure,
    });
    try {
      // The audio client runs the existing V5.2 sanity check before fetch.
      // This call is intentionally not wrapped in generic HTTP retry.
      const audio = await input.getAudioBlob();
      input.signal.throwIfAborted();
      const rescueResult = await attempt("semantic_rescue", (attemptId) => requestAudio(audio, input.direction, {
        signal: input.signal,
        correlationId: input.correlationId,
        ownerId: input.ownerId,
        onResponseCompleted: input.onResponseCompleted,
        requestAttempt: 0,
        attemptId,
        requestPhase: "semantic_rescue",
        recordedAudioDiagnostics: input.recordedAudioDiagnostics,
      }));
      input.signal.throwIfAborted();
      const context: SemanticRescueContext = {
        primaryTranscript: input.realtimeResult.authoritativeTranscript,
        primaryModel: LIVE_V2_CONFIG.transcriptionModel,
        rescueTranscript: rescueResult.originalText,
        rescueModel: rescueResult.diagnostics.transcriptionModel,
        primaryFailure: primaryError.failure,
        rescueFailure: null,
        primaryFailureToRescueStartMs: Math.max(0, rescueStartedAt - primaryFailedAt),
        rescueTranscriptionMs: metric(rescueResult.diagnostics.transcriptionMs),
        rescueTranscriptToTranslationReadyMs: metric(
          rescueResult.diagnostics.autoTranslateMs ?? rescueResult.diagnostics.translationMs,
        ),
        semanticRescueTotalMs: Math.max(0, now() - rescueStartedAt),
      };
      notify(input.onSemanticRescueSucceeded, context);
      return {
        ...rescueResult,
        diagnostics: {
          ...rescueResult.diagnostics,
          transcriptionPath: "audio_upload_fallback",
          fallbackReason: "unsupported_language",
          sttRoutingDecision: "audio_rescue_semantic_failure",
          primaryTranscript: context.primaryTranscript,
          primaryTranscriptionPath: "realtime",
          primaryTranscriptionModel: context.primaryModel,
          rescueTranscript: context.rescueTranscript,
          rescueTranscriptionPath: "audio_upload_fallback",
          rescueTranscriptionModel: context.rescueModel,
          finalTranscript: rescueResult.originalText,
          finalTranscriptionPath: "audio_upload_fallback",
          finalTranscriptionModel: rescueResult.diagnostics.transcriptionModel,
          primaryFailureToRescueStartMs: context.primaryFailureToRescueStartMs,
          rescueTranscriptionMs: context.rescueTranscriptionMs,
          rescueTranscriptToTranslationReadyMs: context.rescueTranscriptToTranslationReadyMs,
          semanticRescueTotalMs: context.semanticRescueTotalMs,
        },
      };
    } catch (rescueError) {
      input.signal.throwIfAborted();
      notify(input.onSemanticRescueFailed, {
        primaryTranscript: input.realtimeResult.authoritativeTranscript,
        primaryModel: LIVE_V2_CONFIG.transcriptionModel,
        rescueTranscript: rescueError instanceof TranslatorClientError ? rescueError.recognizedTranscript : null,
        rescueModel: rescueError instanceof TranslatorClientError
          ? rescueError.transcriptionProvenance?.models.at(-1)?.requestedModel ?? null : null,
        primaryFailure: primaryError.failure,
        rescueFailure: rescueError instanceof TranslatorOperationError ? rescueError.failure : null,
        primaryFailureToRescueStartMs: Math.max(0, rescueStartedAt - primaryFailedAt),
        rescueTranscriptionMs: null,
        rescueTranscriptToTranslationReadyMs: null,
        semanticRescueTotalMs: Math.max(0, now() - rescueStartedAt),
      });
      throw rescueError;
    }
  }

  if (isUserAbort(primaryError) || !(primaryError instanceof TranslatorOperationError) || !primaryError.failure.retryable) {
    throw primaryError;
  }
  const recognizedTranscript = primaryError instanceof TranslatorClientError
    ? primaryError.recognizedTranscript
    : null;
  notify(input.onRetry, {
    attempt: 1,
    reason: primaryError.failure.apiErrorCode ?? primaryError.failure.category,
    failure: primaryError.failure,
  });
  await wait(primaryError.failure.retryAfterMs ?? 0, input.signal);
  try {
    const result = await requestPrimary(1);
    input.signal.throwIfAborted();
    return result;
  } catch (retryError) {
    input.signal.throwIfAborted();
    if (recognizedTranscript && retryError instanceof TranslatorClientError && !retryError.recognizedTranscript) {
      throw new TranslatorClientError(retryError.failure, recognizedTranscript, retryError.transcriptAnomaly, retryError.transcriptionProvenance);
    }
    throw retryError;
  }
}
