import { extractClockTimes, checkTimeIntegrity, requiresTimeReview } from "@/lib/translator/timeIntegrity";
import { createHash } from "node:crypto";
import type {
  TranslationDirection,
  TranslationDiagnostics,
  TranslationLanguage,
  TranslationRequestDirection,
  TranslationResult,
} from "@/lib/translator/types";
import type { SupportedAudioFormat } from "@/lib/translator/audioFormats";
import type { SafeSttModelBenchmarkCandidate } from "@/lib/translator/server/models";
import {
  getTranslatorPipelineErrorCode,
  TranslatorPipelineError,
} from "@/lib/translator/server/errors";
import { TRANSLATION_MODEL } from "@/lib/translator/server/models";
import { DEFAULT_UPLOAD_STT_POLICY, type UploadSttPolicy } from "@/lib/translator/server/sttPolicy";
import {
  isEssenceSummaryEligible,
  validateEssenceSummary,
} from "@/lib/translator/essenceSummary";
import type { SttModelProvenance, TranscriptionProvenance } from "@/lib/translator/transcriptionProvenance";
import { analyzeTranscriptAnomaly, type TranscriptAnomalyMetrics } from "@/lib/translator/transcriptAnomaly";
import type { TranslatorAudioQualityMetrics } from "@/lib/translator/audioQuality";

export type TranscriptionInput = {
  bytes: Uint8Array;
  fileName: string;
  extension: SupportedAudioFormat["extension"];
  originalMimeType: string;
  normalizedMimeType: string;
  language: TranslationLanguage | null;
  /** Internal QA only. Omitted on every product Safe-STT request. */
  benchmarkModel?: SafeSttModelBenchmarkCandidate;
  qualityAlternative?: boolean;
  onModelRequested?: (model: string) => void;
};

export type TranscriptionOutput = {
  text: string;
  detectedLanguage: TranslationLanguage | null;
  providerDetectedLanguages?: string[];
  model: string;
  fallbackUsed: boolean;
  unsupportedDetectedLanguage?: boolean;
  providerFallbackReason?: "model_access" | "transcription_error";
  models?: SttModelProvenance[];
};

export type AutoTranslationOutput =
  | {
      sourceLanguage: TranslationLanguage;
      targetLanguage: TranslationLanguage;
      translatedText: string;
      essenceSummary?: string | null;
    }
  | {
      sourceLanguage: "unknown";
      targetLanguage: null;
      translatedText: null;
      essenceSummary?: null;
    };

export type StructuredTranslationOutput = {
  translatedText: string;
  essenceSummary?: string | null;
};

export type TranslatorAiGateway = {
  uploadSttPolicy?: UploadSttPolicy;
  transcribe: (input: TranscriptionInput) => Promise<TranscriptionOutput>;
  autoTranslate: (
    text: string,
    options?: { summaryEligible: boolean },
  ) => Promise<AutoTranslationOutput>;
  translate: (
    text: string,
    direction: TranslationDirection,
  ) => Promise<string>;
  translateWithSummary?: (
    text: string,
    direction: TranslationDirection,
  ) => Promise<StructuredTranslationOutput>;
};

type TranslateRecordedAudioInput = {
  audio: Blob;
  format: SupportedAudioFormat;
  direction: TranslationRequestDirection;
  recordingDurationMs?: number | null;
  audioQuality?: TranslatorAudioQualityMetrics | null;
  requireClearTranscript?: boolean;
  signal?: AbortSignal;
};

export type SafeAudioTranscriptionInput = Pick<
  TranslateRecordedAudioInput,
  "audio" | "format" | "direction"
> & Pick<TranscriptionInput, "benchmarkModel">;

export type SafeAudioTranscriptionResult = {
  transcript: string;
  output: TranscriptionOutput;
  transcriptionMs: number;
  transcriptFinalAt: string;
};

export type AudioTranscriptionResult = {
  transcript: string;
  model: string;
  fallbackUsed: boolean;
  transcriptionMs: number;
  completedAt: string;
};

type TranslateAuthoritativeTextInput = {
  authoritativeTranscript: string;
  direction: TranslationRequestDirection;
  transcriptionModel: string;
  transcriptionMs: number;
  recordingDurationMs?: number | null;
  audioQuality?: TranslatorAudioQualityMetrics | null;
};

export type TranslationPipelineInstrumentation = {
  onAuthoritativeTextBranchEntered?: () => void;
  onRecordedAudioBranchEntered?: () => void;
  onSttStarted?: () => void;
  onSttCompleted?: () => void;
  onTranslationPreparationEntered?: () => void;
  onSummaryEligibilityDecisionCompleted?: () => void;
};

function containsSpeechText(text: string) {
  return /[\p{L}\p{N}]/u.test(text);
}

/**
 * Shared product/QA safe audio-STT core. The language policy is derived only
 * from the original request direction, never from a successful realtime turn.
 */
export async function transcribeSafeAudio(
  input: SafeAudioTranscriptionInput,
  gateway: TranslatorAiGateway,
): Promise<SafeAudioTranscriptionResult> {
  const prepared = await prepareAudio(input);
  const result = await runAudioTranscription(prepared, gateway);
  if (!containsSpeechText(result.transcript)) {
    throw new TranslatorPipelineError("no_speech", "No speech detected");
  }
  return result;
}

async function prepareAudio(input: SafeAudioTranscriptionInput): Promise<TranscriptionInput> {
  return {
    bytes: new Uint8Array(await input.audio.arrayBuffer()),
    fileName: `recording.${input.format.extension}`,
    extension: input.format.extension,
    originalMimeType: input.audio.type,
    normalizedMimeType: input.format.mimeType,
    language: input.direction.sourceLanguage === "auto" ? null : input.direction.sourceLanguage,
    ...(input.benchmarkModel ? { benchmarkModel: input.benchmarkModel } : {}),
  };
}

async function runAudioTranscription(
  input: TranscriptionInput,
  gateway: TranslatorAiGateway,
): Promise<SafeAudioTranscriptionResult> {
  const transcriptionStartedAt = Date.now();
  let output: TranscriptionOutput;
  try {
    output = await gateway.transcribe(input);
  } catch (error) {
    const code = getTranslatorPipelineErrorCode(error);
    if (code === "unsupported_language" ||
      (input.benchmarkModel && code === "configuration")) {
      throw error;
    }
    throw new TranslatorPipelineError(
      "transcription_failed",
      "Audio transcription failed",
    );
  }
  return {
    transcript: output.text.trim(),
    output,
    transcriptionMs: Date.now() - transcriptionStartedAt,
    transcriptFinalAt: new Date().toISOString(),
  };
}

async function translateTranscript(
  originalText: string,
  direction: TranslationRequestDirection,
  transcriptionOutput: TranscriptionOutput,
  transcriptionMs: number,
  startedAt: number,
  gateway: TranslatorAiGateway,
  transcriptFinalAt?: string,
  recordingDurationMs?: number | null,
  instrumentation: TranslationPipelineInstrumentation = {},
): Promise<TranslationResult> {
  instrumentation.onTranslationPreparationEntered?.();
  const translationStartedAt = Date.now();
  const isAuto = direction.sourceLanguage === "auto";
  let result: Omit<TranslationResult, "diagnostics">;
  const summaryEligible = isEssenceSummaryEligible({
    text: originalText,
    recordingDurationMs,
  });
  instrumentation.onSummaryEligibilityDecisionCompleted?.();
  let rawSummary: unknown = null;
  let summaryFallbackWithoutSummary = false;

  if (direction.sourceLanguage === "auto") {
    let autoResult: AutoTranslationOutput;
    try {
      autoResult = summaryEligible
        ? await gateway.autoTranslate(originalText, { summaryEligible: true })
        : await gateway.autoTranslate(originalText);
    } catch {
      throw new TranslatorPipelineError(
        "translation_failed",
        "Automatic translation failed",
        originalText,
      );
    }
    if (autoResult.sourceLanguage === "unknown") {
      throw new TranslatorPipelineError(
        "unsupported_language",
        "Detected language is not supported",
        originalText,
        null,
        null,
        {
          transcriptionModel: transcriptionOutput.model,
          translationModel: TRANSLATION_MODEL,
          transcriptionMs,
          autoTranslateMs: Date.now() - translationStartedAt,
          serverTranslationTotalMs: Date.now() - startedAt,
          transcriptionFallbackUsed: transcriptionOutput.fallbackUsed,
          detectedLanguage: null,
          ...(transcriptionOutput.providerDetectedLanguages !== undefined
            ? { providerDetectedLanguages: transcriptionOutput.providerDetectedLanguages } : {}),
        },
      );
    }
    if (!autoResult.translatedText.trim()) {
      throw new TranslatorPipelineError(
        "translation_failed",
        "Automatic translation returned empty output",
        originalText,
      );
    }
    result = {
      originalText,
      translatedText: autoResult.translatedText.trim(),
      sourceLanguage: autoResult.sourceLanguage,
      targetLanguage: autoResult.targetLanguage,
    };
    rawSummary = autoResult.essenceSummary;
  } else {
    const concreteDirection: TranslationDirection = direction;
    let translationOutput: string | StructuredTranslationOutput;
    try {
      if (summaryEligible && gateway.translateWithSummary) {
        translationOutput = await gateway.translateWithSummary(
          originalText,
          concreteDirection,
        );
      } else {
        summaryFallbackWithoutSummary = summaryEligible;
        translationOutput = await gateway.translate(originalText, concreteDirection);
      }
    } catch {
      throw new TranslatorPipelineError(
        "translation_failed",
        "Text translation failed",
        originalText,
      );
    }
    const translatedText = typeof translationOutput === "string"
      ? translationOutput.trim()
      : translationOutput.translatedText.trim();
    rawSummary = typeof translationOutput === "string"
      ? null
      : translationOutput.essenceSummary;
    if (!translatedText) {
      throw new TranslatorPipelineError(
        "translation_failed",
        "Translation returned empty output",
        originalText,
      );
    }
    result = {
      originalText,
      translatedText,
      sourceLanguage: concreteDirection.sourceLanguage,
      targetLanguage: concreteDirection.targetLanguage,
    };
  }

  const integrityStartedAt = performance.now();
  const timeIntegrity = checkTimeIntegrity(originalText, result.translatedText,
    extractClockTimes(originalText, result.sourceLanguage), result.targetLanguage);
  const timeIntegrityCheckMs = performance.now() - integrityStartedAt;
  result.translatedText = timeIntegrity.text;
  if (timeIntegrity.status === "corrected" || requiresTimeReview(timeIntegrity.status)) rawSummary = null;

  const summaryValidation = summaryFallbackWithoutSummary
    ? {
        valid: false,
        summary: null,
        warningCount: 0,
        contradictionDetected: false,
        compressionRatio: null,
        outcome: "fallback_without_summary" as const,
      }
    : summaryEligible
    ? validateEssenceSummary({
        sourceText: originalText,
        translatedText: result.translatedText,
        summary: rawSummary,
      })
    : {
        valid: false,
        summary: null,
        warningCount: 0,
        contradictionDetected: false,
        compressionRatio: null,
        outcome: "not_eligible" as const,
      };
  if (summaryValidation.summary) result.essenceSummary = summaryValidation.summary;

  const translationReadyAt = Date.now();
  const translationDurationMs = translationReadyAt - translationStartedAt;
  const serverTranslationTotalMs = translationReadyAt - startedAt;
  const diagnostics: TranslationDiagnostics = {
    transcriptionModel: transcriptionOutput.model,
    translationModel: TRANSLATION_MODEL,
    timeIntegrityStatus: timeIntegrity.status,
    timeIntegrityCheckMs,
    transcriptionMs,
    ...(isAuto
      ? { autoTranslateMs: translationDurationMs }
      : { translationMs: translationDurationMs }),
    serverTranslationTotalMs,
    transcriptionFallbackUsed: transcriptionOutput.fallbackUsed,
    ...(transcriptionOutput.providerDetectedLanguages !== undefined ? { providerDetectedLanguages: transcriptionOutput.providerDetectedLanguages } : {}),
    detectedLanguage: isAuto
      ? result.sourceLanguage
      : transcriptionOutput.detectedLanguage ?? result.sourceLanguage,
    ...(summaryEligible ? {
      summaryEligible: true,
      summaryGenerated: summaryValidation.valid,
      summaryLength: summaryValidation.summary?.length ?? 0,
      summaryCompressionRatio: summaryValidation.compressionRatio,
      summaryCriticalFactWarningCount: summaryValidation.warningCount,
      summaryContradictionDetected: summaryValidation.contradictionDetected,
      summaryGenerationOutcome: summaryValidation.outcome,
    } : {}),
    ...(transcriptFinalAt
      ? {
          transcriptFinalAt,
          translationStartedAt: new Date(translationStartedAt).toISOString(),
          translationReadyAt: new Date(translationReadyAt).toISOString(),
        }
      : {}),
  };

  if (process.env.NODE_ENV === "development") {
    console.info("[translator][turn performance][server]", {
      transcriptionModel: transcriptionOutput.model,
      transcriptionFallbackUsed: transcriptionOutput.fallbackUsed,
      transcriptionMs,
      ...(isAuto
        ? { autoTranslateMs: translationDurationMs }
        : { translationMs: translationDurationMs }),
      serverTranslationTotalMs,
    });
  }

  return { ...result, diagnostics };
}

function assertUsableTranscript(
  assessment: TranscriptAnomalyMetrics,
  provenance: TranscriptionProvenance,
  requireClear = false,
) {
  if (assessment.transcriptAnomalyReason === "empty_transcript" && !requireClear) {
    throw new TranslatorPipelineError("no_speech", "No speech detected", null, assessment, provenance);
  }
  if (assessment.transcriptionGuardStatus === "blocked" ||
    (requireClear && assessment.transcriptionGuardStatus === "suspect")) {
    throw new TranslatorPipelineError(
      "stt_transcript_implausible", "STT transcript is implausible", null, assessment, provenance,
    );
  }
}

function modelEvidence(result: SafeAudioTranscriptionResult): SttModelProvenance[] {
  return result.output.models ?? [{
    requestedModel: result.output.model,
    providerReportedModel: null,
  }];
}

export async function translateAuthoritativeText(
  input: TranslateAuthoritativeTextInput,
  gateway: TranslatorAiGateway,
  instrumentation: TranslationPipelineInstrumentation = {},
): Promise<TranslationResult> {
  instrumentation.onAuthoritativeTextBranchEntered?.();
  const startedAt = Date.now();
  const originalText = input.authoritativeTranscript.trim();
  const assessment = analyzeTranscriptAnomaly({
    transcript: originalText,
    autoMode: input.direction.sourceLanguage === "auto",
    durationMs: input.recordingDurationMs,
    audioQuality: input.audioQuality,
  });
  const provenance: TranscriptionProvenance = {
    path: "realtime", uploadPayload: null,
    models: [{ requestedModel: input.transcriptionModel, providerReportedModel: null }],
    recoveryReason: null, recoveryOutcome: null,
  };
  assertUsableTranscript(assessment, provenance);

  const result = await translateTranscript(
    originalText,
    input.direction,
    {
      text: originalText,
      detectedLanguage: input.direction.sourceLanguage === "auto" ? null : input.direction.sourceLanguage,
      model: input.transcriptionModel,
      fallbackUsed: false,
    },
    input.transcriptionMs,
    startedAt,
    gateway,
    undefined,
    input.recordingDurationMs,
    instrumentation,
  ).catch((error: unknown) => { throw withEvidence(error, assessment, provenance); });
  Object.assign(result.diagnostics, assessment, { transcriptionProvenance: provenance });
  return result;
}

function withEvidence(
  error: unknown,
  assessment: TranscriptAnomalyMetrics | null,
  provenance: TranscriptionProvenance,
) {
  return error instanceof TranslatorPipelineError
    ? new TranslatorPipelineError(error.code, error.message, error.recognizedTranscript, assessment, provenance, error.autoRecognitionDiagnostics)
    : error;
}

export async function translateRecordedAudio(
  input: TranslateRecordedAudioInput,
  gateway: TranslatorAiGateway,
  instrumentation: TranslationPipelineInstrumentation = {},
): Promise<TranslationResult> {
  instrumentation.onRecordedAudioBranchEntered?.();
  const startedAt = Date.now();
  instrumentation.onSttStarted?.();
  const prepared = await prepareAudio(input);
  input.signal?.throwIfAborted();
  const uploadSttPolicy = gateway.uploadSttPolicy ?? DEFAULT_UPLOAD_STT_POLICY;
  const provenance: TranscriptionProvenance = {
    path: "audio_upload",
    uploadPayload: {
      scope: "file_given_to_gateway",
      sha256: createHash("sha256").update(prepared.bytes).digest("hex"),
      sizeBytes: prepared.bytes.byteLength,
      mimeType: prepared.normalizedMimeType,
    },
    models: [{ requestedModel: uploadSttPolicy.primary, providerReportedModel: null }],
    recoveryReason: null,
    recoveryOutcome: null,
  };
  const attemptedModels: SttModelProvenance[] = [];
  let transcription = await runAudioTranscription({
    ...prepared,
    onModelRequested: (requestedModel) => attemptedModels.push({ requestedModel, providerReportedModel: null }),
  }, gateway).catch((error: unknown) => {
    if (attemptedModels.length) provenance.models = attemptedModels;
    if (attemptedModels.length > 1) {
      provenance.recoveryReason = "provider_fallback";
      provenance.recoveryOutcome = "unresolved";
    }
    throw withEvidence(error, null, provenance);
  });
  input.signal?.throwIfAborted();
  provenance.models = modelEvidence(transcription);
  const assess = (candidate: SafeAudioTranscriptionResult) => analyzeTranscriptAnomaly({
    transcript: candidate.transcript,
    autoMode: input.direction.sourceLanguage === "auto",
    durationMs: input.recordingDurationMs,
    unsupportedDetectedLanguage: candidate.output.unsupportedDetectedLanguage,
    audioQuality: input.audioQuality,
  });
  let assessment = assess(transcription);
  let requireClear = input.requireClearTranscript === true;
  if (transcription.output.fallbackUsed) {
    provenance.recoveryReason = transcription.output.providerFallbackReason === "model_access"
      ? "provider_model_access"
      : transcription.output.providerFallbackReason === "transcription_error"
        ? "provider_transcription_error" : "provider_fallback";
    provenance.recoveryOutcome = "unresolved";
  }
  if (assessment.transcriptionGuardStatus === "blocked" &&
    assessment.transcriptAnomalyReason !== "empty_transcript" &&
    !transcription.output.fallbackUsed &&
    transcription.output.model === uploadSttPolicy.primary && uploadSttPolicy.alternative) {
    requireClear = true;
    provenance.recoveryReason = "quality";
    provenance.blockedPrimaryReason = assessment.transcriptAnomalyReason ?? undefined;
    provenance.recoveryOutcome = "unresolved";
    provenance.models.push({ requestedModel: uploadSttPolicy.alternative, providerReportedModel: null });
    transcription = await runAudioTranscription({ ...prepared, qualityAlternative: true }, gateway)
      .catch(() => {
        input.signal?.throwIfAborted();
        throw new TranslatorPipelineError(
          "stt_transcript_implausible", "Alternative STT unavailable", null, assessment, provenance,
        );
      });
    input.signal?.throwIfAborted();
    provenance.models.splice(-1, 1, ...modelEvidence(transcription));
    assessment = assess(transcription);
  }
  instrumentation.onSttCompleted?.();
  assertUsableTranscript(assessment, provenance, requireClear);
  if (provenance.recoveryReason) provenance.recoveryOutcome = "accepted_unreviewed";

  const result = await translateTranscript(
    transcription.transcript,
    input.direction,
    transcription.output,
    Date.now() - startedAt,
    startedAt,
    gateway,
    transcription.transcriptFinalAt,
    input.recordingDurationMs,
    instrumentation,
  ).catch((error: unknown) => { throw withEvidence(error, assessment, provenance); });
  Object.assign(result.diagnostics, assessment, { transcriptionProvenance: provenance });
  return result;
}

/** Uses the established safe audio-STT gateway without starting a translation. */
export async function transcribeRecordedAudio(
  input: SafeAudioTranscriptionInput,
  gateway: TranslatorAiGateway,
): Promise<AudioTranscriptionResult> {
  const safeTranscription = await transcribeSafeAudio(input, gateway);
  return {
    transcript: safeTranscription.transcript,
    model: safeTranscription.output.model,
    fallbackUsed: safeTranscription.output.fallbackUsed,
    transcriptionMs: safeTranscription.transcriptionMs,
    completedAt: safeTranscription.transcriptFinalAt,
  };
}
