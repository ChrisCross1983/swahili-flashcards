import { CLASSIC_AUTO_LANGUAGE_DECISIONS } from "./classicAutoLanguage";

// Every export is a projection. Adding a runtime field cannot silently publish it.
const reportFields = [
  "reportVersion", "reportRevision", "appVersion", "buildVersion", "gitCommitSha",
  "environment", "frontendRuntimeEnvironment", "frontendOriginKind",
  "sessionId", "reportId", "startedAt", "endedAt", "exportedAt", "translatorMode",
  "transcriptionModel", "translationModel", "ttsModel", "ttsProvider", "ttsConfiguredModelDe", "ttsConfiguredModelSw",
  "ttsConfiguredProviderDe", "ttsConfiguredProviderSw", "ttsSpeed", "totalTurns",
  "successfulTurns", "failedTurns", "failureCount", "turnSilenceMs",
  "realtimeTurns", "fallbackTurns", "recordingStartAttempts", "recordingStartFailures",
  "medianUserPerceivedPostStopLatencyMs", "p90UserPerceivedPostStopLatencyMs",
  "diagnosticEventCount", "degradationCount", "preTurnIncidentCount",
] as const;

const turnFields = [
  "turnId", "attemptId", "createdAt", "status", "translatorMode", "sourceLanguage",
  "targetLanguage", "expectedLanguage", "detectedLanguage", "classificationSource",
  "languageMismatchResolution", "languageMismatchCorrectionMs", "languageMismatchDecisionMs",
  "timeIntegrityCheckMs", "timeIntegrityDecisionMs", "recoveryAudioRetained", "recordClickToMicReadyMs",
  "pendingAudioRetry", "processingKind", "userDecisionMs", "systemStopToPlaybackMs", "systemTranslationRequestMs", "freshStreamRequested", "streamReused",
  "transcriptionPath", "transcriptionModel", "translationModel", "ttsModel", "ttsSpeed",
  "transcriptionFallbackUsed", "fallbackReason", "errorStage", "errorCode", "httpStatus",
  "transcriptionGuardStatus", "originalTextLength", "translatedTextLength",
  "audioMimeType", "audioSize", "audioDurationMs", "ttsAudioDurationMs",
  "recordClickToRecordingStartedMs", "stopToTranscriptFinalMs", "stopToPlaybackStartedMs",
  "realtimeSetupMs", "realtimeConnectionReused", "realtimeFirstDeltaObserved", "warmStart",
  "transcriptionPathDecisionReason", "recordingStartedAt", "recordingStoppedAt", "firstTranscriptDeltaAt", "transcriptFinalAt",
  "transcriptFinalToTranslationVisibleMs", "speechEndToTranscriptFinalMs", "speechEndToLanguageResolvedMs",
  "speechEndToFirstTranslationMs", "speechEndToTranslationMs", "speechEndToFirstAudioMs",
  "audioFinalizationMs", "pendingAudioPersistenceMs", "translationClientHeadersMs", "translationClientDownloadMs", "serverTranscriptionMs", "serverTranslationMs",
  "serverTranslationTotalMs", "translationRequestMs", "translationAuthMs", "translationServerPreOpenAiMs",
  "translationClientPostResponseMs", "translationVisibleToTtsRequestStartMs",
  "ttsRequestMs", "ttsRequestToReadyMs", "ttsServerPreProviderMs", "ttsProviderResponseReadyMs",
  "ttsServerResponseReadyMs", "ttsClientHeadersMs", "ttsClientFirstByteMs",
  "ttsClientUnattributedHeadersMs", "ttsAudioEncodingMs", "ttsClientDownloadTotalMs",
  "ttsAuthMs", "ttsAudioPreparationMs", "ttsPlayCallToStartedMs", "ttsReadyToPlaybackStartedMs",
  "initialAutoplayMeasured", "initialAutoplayFromCache",
  "ttsGenerationMs", "ttsOutcome", "ttsGenerationOutcome", "ttsPlaybackCompletedAt",
  "ttsPlaybackInterruptedAt", "ttsPlaybackFromCache", "ttsProvider", "ttsVoice", "ttsAudioMimeType", "ttsAudioByteLength",
] as const;

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

function list(value: unknown) {
  return Array.isArray(value) ? value.map(object) : [];
}

function fields(value: unknown, keys: readonly string[]) {
  const input = object(value);
  return Object.fromEntries(keys.flatMap((key) => {
    const v = input[key];
    if (typeof v === "boolean" || v === null || typeof v === "number" && Number.isFinite(v) ||
      typeof v === "string" && /^[a-zA-Z0-9_:.+;/=,-]{1,180}$/.test(v) &&
      !/^(https?:|blob:|data:|sk-|eyJ)/i.test(v)) return [[key, v]];
    return [];
  }));
}

function consent(value: unknown) {
  const entry = object(value);
  return {
    speechSampleSharingEnabled: entry.speechSampleSharingEnabled === true,
    diagnosticsSharingEnabled: entry.diagnosticsSharingEnabled === true,
    qualityContentSharingEnabled: entry.qualityContentSharingEnabled === true,
    internalSpeechDiagnosticsEnabled: entry.internalSpeechDiagnosticsEnabled === true,
  };
}

function speech(value: unknown) {
  const source = object(value);
  return {
    ...fields(source, ["ttsProvider", "ttsRequestedModel", "ttsReportedModel", "ttsVoice",
      "ttsSpeed", "ttsFormat", "ttsAudioDurationMs", "ttsProviderTimeToFirstByteMs", "ttsGenerationMs"]),
    ttsUsage: fields(source.ttsUsage, ["estimatedInputCharacters", "input_tokens", "output_tokens", "total_tokens"]),
  };
}

export function projectTranslatorDiagnosticReport(report: unknown, contentTurns?: ReadonlySet<string>) {
  const source = object(report);
  const summary = object(source.executiveSummary);
  const latency = object(source.classicLatency);
  return {
    ...fields(source, reportFields),
    exportScope: contentTurns ? "selected_local_evidence" : "technical",
    ...(source.classicLatency ? { classicLatency: {
      ...fields(latency, ["failedTurns", "unmeasuredSuccessfulTurns"]),
      ...Object.fromEntries(["normalSystemPostStop", "recoverySystemPostStop", "normalSystemTranslation", "recoverySystemTranslation", "userDecision", "initialFreshCapture", "reusedCapture", "unknownCapture"].map(key =>
        [key, fields(latency[key], ["count", "average", "median", "p90", "min", "max"])])),
    } } : {}),
    ...(source.session ? { session: fields(source.session, reportFields) } : {}),
    executiveSummary: {
      ...fields(summary, ["overallHealth", "recordingStartAttempts", "recordingStartFailures", "preTurnIncidentCount"]),
      recordingStartOutcomeCounts: fields(summary.recordingStartOutcomeCounts,
        ["discarded", "recording_started", "failed", "timeout", "aborted"]),
    },
    recordingLifecycleEvents: list(source.recordingLifecycleEvents).map((entry) =>
      fields(entry, ["event", "phase", "at", "outcome", "code"])),
    connectionAttempts: list(source.connectionAttempts).map(attempt => fields(attempt, [
      "connectionAttemptId", "connectionId", "reason", "status", "startedAt", "endedAt", "totalSetupMs",
      "sessionRequestStartedAt", "sessionResponseAt", "sessionRouteMs", "sdpRequestStartedAt", "sdpResponseAt", "sdpMs",
      "dataChannelOpenedAt", "connectionReadyAt", "errorStage", "errorCode",
    ])),
    processingAttempts: list(source.processingAttempts).map((attempt) => {
      const stt = object(attempt.transcription);
      return {
        ...fields(attempt, ["attemptId", "previousAttemptId", "originalRecordingId", "sessionId",
          "turnId", "durationMs", "phase", "outcome", "errorCode"]),
        direction: fields(attempt.direction, ["sourceLanguage", "targetLanguage"]),
        localAudio: attempt.localAudio ? fields(attempt.localAudio, ["sizeBytes", "mimeType"]) : null,
        transcription: attempt.transcription ? {
          ...fields(stt, ["path", "recoveryReason", "recoveryOutcome", "blockedPrimaryReason"]),
          models: list(stt.models).map((model) => fields(model, ["requestedModel", "providerReportedModel"])),
          realtimeCommit: stt.realtimeCommit ? {
            ...fields(stt.realtimeCommit, ["itemId", "commitEventId", "sessionReportedModel"]),
            ...(["de", "sw"].includes(String(object(stt.realtimeCommit).requestedLanguageHint))
              ? {requestedLanguageHint: object(stt.realtimeCommit).requestedLanguageHint} : {}),
            clientTiming: fields(object(stt.realtimeCommit).clientTiming, [
              "inputEnabledAt", "inputDisabledAt", "commitSentAt", "commitAcknowledgedAt",
            ]),
          } : null,
          uploadPayload: stt.uploadPayload && contentTurns?.has(String(attempt.turnId))
            ? fields(stt.uploadPayload, ["scope", "sha256", "sizeBytes", "mimeType"]) : null,
        } : null,
      };
    }),
    turns: list(source.turns).map((turn) => {
      const include = typeof turn.turnId === "string" && contentTurns?.has(turn.turnId);
      const audio = include && turn.speechAudioEligibleForTurn === true;
      const synthesis = object(turn.speechSynthesis ?? turn.speechDiagnostics);
      return {
        ...fields(turn, turnFields),
        ...(["not_applicable", "verified", "ambiguous", "corrected", "unresolved_conflict"].some(status => status === turn.timeIntegrityStatus)
          ? { timeIntegrityStatus: turn.timeIntegrityStatus } : {}),
        ...(["cancelled", "override"].some(value => value === turn.timeIntegrityReviewDecision)
          ? { timeIntegrityReviewDecision: turn.timeIntegrityReviewDecision } : {}),
        ...(turn.ttsSkipReason === "time_integrity_review" ? { ttsSkipReason: turn.ttsSkipReason } : {}),
        ...(CLASSIC_AUTO_LANGUAGE_DECISIONS.some(decision => decision === turn.autoLanguageDecision)
          ? { autoLanguageDecision: turn.autoLanguageDecision } : {}),
        ...(Array.isArray(turn.providerDetectedLanguages) ? {
          providerDetectedLanguages: turn.providerDetectedLanguages.filter(
            (code: unknown) => typeof code === "string" && /^[a-z]{2,3}$/.test(code),
          ).slice(0, 10),
        } : {}),
        ...(turn.ttsFailureDiagnostics ? { ttsFailureDiagnostics: fields(turn.ttsFailureDiagnostics, [
          "phase", "correlationId", "httpStatus", "apiErrorCode", "requestMs", "headersMs", "firstByteMs",
          "downloadMs", "bytesReceived", "expectedBytes", "mime", "format", "providerReadyMs", "generationMs",
          "serverReadyMs", "providerHttpStatus", "mediaErrorCode", "providerPhase", "providerBytesReceived", "providerFirstByteMs", "providerElapsedMs",
        ]) } : {}),
        speechSynthesis: { ...speech(synthesis), ttsParts: list(synthesis.ttsParts).map(speech) },
        audioBlobAvailable: audio && turn.audioBlobAvailable === true,
        audioIncludedInDiagnosticBundle: audio && turn.audioIncludedInDiagnosticBundle === true,
        speechAudioEligibleForTurn: audio === true,
        ...(audio ? {
          consentAtRecordingStart: consent(turn.consentAtRecordingStart),
          consentAtTurnFinalization: consent(turn.consentAtTurnFinalization),
        } : {}),
        ...(include ? {
          originalText: typeof turn.originalText === "string" ? turn.originalText : null,
          translatedText: typeof turn.translatedText === "string" ? turn.translatedText : null,
        } : {}),
      };
    }),
  };
}
