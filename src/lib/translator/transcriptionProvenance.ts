export type SttModelProvenance = {
  requestedModel: string;
  providerReportedModel: string | null;
};

export type RealtimeCommitEvidence = {
  itemId: string;
  commitEventId: string;
  sessionReportedModel: string | null;
  /** Confirmed session configuration, never a detected-language prediction. */
  requestedLanguageHint?: "de" | "sw";
  /** Browser control timestamps. They do not measure audio received by the provider. */
  clientTiming?: {
    inputEnabledAt: string | null;
    inputDisabledAt: string | null;
    commitSentAt: string;
    commitAcknowledgedAt: string | null;
  };
};

export function reportedTranscriptionModel(value: unknown): string | null {
  return typeof value === "string" && /^[a-zA-Z0-9._:-]{1,128}$/.test(value) ? value : null;
}

export type TranscriptionProvenance = {
  path: "audio_upload" | "realtime";
  realtimeCommit?: RealtimeCommitEvidence;
  // Exactly the file bytes given to the upload gateway. Never a hash of RTP.
  uploadPayload: { scope: "file_given_to_gateway"; sha256: string; sizeBytes: number; mimeType: string } | null;
  models: SttModelProvenance[];
  blockedPrimaryReason?: import("./transcriptAnomaly").TranscriptAnomalyReason;
  recoveryReason: "quality" | "provider_fallback" | "provider_model_access" | "provider_transcription_error" | null;
  recoveryOutcome: "accepted_unreviewed" | "unresolved" | null;
};

export type TranslatorProcessingAttempt = {
  attemptId: string;
  previousAttemptId: string | null;
  originalRecordingId: string;
  sessionId: string;
  turnId: string;
  durationMs: number | null;
  direction: import("./types").TranslationRequestDirection;
  localAudio: { sizeBytes: number; mimeType: string | null } | null;
  phase: "primary" | "semantic_rescue" | "quality_rescue";
  outcome: "success" | "failed";
  errorCode: string | null;
  transcription: TranscriptionProvenance | null;
  quality: import("./transcriptAnomaly").TranscriptAnomalyMetrics | null;
};
