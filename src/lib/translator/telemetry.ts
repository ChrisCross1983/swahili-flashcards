import { translatorOwnerNamespace } from "./browserOwnerScope";
import type { TranslatorBuildMetadata, TranslatorPlatformMetadata } from "@/lib/translator/diagnosticMetadata";
import type {
  TranslatorFailureCategory,
  TranslatorRecoveryAction,
} from "@/lib/translator/reliability";
import type { TranslationLanguage, TranslationMode, TranscriptionPath } from "@/lib/translator/types";
import type {
  TranslatorDiagnosticEvent,
  TranslatorDiagnosticEventKind,
  TranslatorDiagnosticEventOrigin,
} from "@/lib/translator/diagnosticEvents";
import type { TranslatorConsentSnapshot } from "@/lib/translator/turnConsent";
import type { SttRoutingDecision } from "@/lib/translator/sttRouting";

export type TranslatorTechnicalEvent = TranslatorBuildMetadata &
  TranslatorPlatformMetadata & {
    installationId: string;
    sessionId: string;
    turnId: string;
    timestamp: string;
    translatorMode: TranslationMode;
    sourceLanguage: TranslationLanguage | null;
    targetLanguage: TranslationLanguage | null;
    transcriptionPath: TranscriptionPath | null;
    transcriptionModel: string | null;
    translationModel: string;
    ttsModel: string;
    warmStart: boolean;
    realtimeConnectionReused: boolean;
    fallbackReason: string | null;
    microphoneAcquisitionAttemptId?: string | null;
    microphoneAcquisitionMs?: number | null;
    microphoneAcquisitionOutcome?: string | null;
    captureGeneration?: number | null;
    freshStreamRequested?: boolean;
    streamReused?: boolean;
    mediaRecorderChunkCount?: number | null;
    mediaRecorderTotalChunkBytes?: number | null;
    audioBlobSize?: number | null;
    pendingAudioPersisted?: boolean;
    pendingAudioSize?: number | null;
    pendingAudioDuration?: number | null;
    pendingAudioRetryAvailable?: boolean;
    pendingAudioRetryAttempt?: number | null;
    pendingAudioProcessingOutcome?: "success" | "failed" | "discarded" | null;
    pendingAudioRecoveredAfterReload?: boolean;
    audioSignalObserved?: boolean | null;
    realtimeTransportReady?: boolean;
    realtimeInputTrackGeneration?: number | null;
    realtimeFirstDeltaObserved?: boolean;
    realtimeFinalTranscriptReceived?: boolean;
    capturePathOutcome?: string | null;
    sttRoutingDecision?: SttRoutingDecision | null;
    semanticRescueAttempted?: boolean;
    semanticRescueSucceeded?: boolean;
    sameAudioComparisonAvailable?: boolean;
    transcriptScriptAnomalyDetected?: boolean;
    transcriptAnomalyDetected?: boolean;
    transcriptAnomalyReason?: string | null;
    transcriptWordCount?: number;
    transcriptUniqueWordCount?: number;
    transcriptUniqueWordRatio?: number;
    transcriptMaxRepeatedTokenRun?: number;
    transcriptDominantTokenRatio?: number;
    transcriptRepeatedPhraseDetected?: boolean;
    transcriptUnexpectedScriptDetected?: boolean;
    transcriptAudioSpeechMismatchDetected?: boolean;
    primaryFailureToRescueStartMs?: number | null;
    rescueTranscriptionMs?: number | null;
    rescueTranscriptToTranslationReadyMs?: number | null;
    semanticRescueTotalMs?: number | null;
    recordClickToRecordingStartedMs: number | null;
    stopToTranscriptFinalMs: number | null;
    transcriptFinalToTranslationVisibleMs: number | null;
    stopToPlaybackStartedMs: number | null;
    translationServerPreOpenAiMs: number | null;
    translationAuthMs: number | null;
    translationOpenAiTotalMs: number | null;
    ttsServerPreOpenAiMs: number | null;
    ttsAuthMs: number | null;
    ttsOpenAiTimeToFirstByteMs: number | null;
    ttsOpenAiTotalMs: number | null;
    status: "success" | "failure";
    failureCategory: TranslatorFailureCategory | null;
    httpStatus: number | null;
    apiErrorCode: string | null;
    errorStage: string | null;
    retryable: boolean;
    recoveryAction: TranslatorRecoveryAction;
    recoverySucceeded: boolean | null;
    eventOrigin: TranslatorDiagnosticEventOrigin | null;
    eventKind: TranslatorDiagnosticEventKind | null;
    qaScenarioId: string | null;
    diagnosticEvents: TranslatorDiagnosticEvent[];
    consentAtRecordingStart: TranslatorConsentSnapshot | null;
    consentAtTurnFinalization: TranslatorConsentSnapshot | null;
  };

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type TelemetryQueueOptions = {
  storage: StorageLike;
  ownerId: string;
  getEpoch: () => string;
  fetcher?: typeof fetch;
  isEnabled: () => boolean;
  schedule?: (callback: () => void) => void;
  maxEvents?: number;
  batchSize?: number;
};

const QUEUE_KEY = "translator-technical-telemetry-queue-v2";

export const REMOTE_TRANSLATOR_TELEMETRY_ENABLED =
  process.env.NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED === "true";

export class TranslatorTelemetryQueue {
  private controller: AbortController | null = null;
  private closed = false;
  private droppedEvents = 0;
  private readonly key: string | null;
  private readonly fetcher: typeof fetch;
  private readonly schedule: (callback: () => void) => void;
  private readonly maxEvents: number;
  private readonly batchSize: number;

  constructor(private readonly options: TelemetryQueueOptions) {
    this.key = translatorOwnerNamespace(QUEUE_KEY, options.ownerId);
    this.fetcher = options.fetcher ?? fetch;
    this.schedule = options.schedule ?? ((callback) => setTimeout(callback, 0));
    this.maxEvents = options.maxEvents ?? 100;
    this.batchSize = options.batchSize ?? 4;
  }

  private read(epoch: string): TranslatorTechnicalEvent[] {
    try {
      const value = JSON.parse(this.options.storage.getItem(this.key!) ?? "null");
      return value?.epoch === epoch && Array.isArray(value.events) ? value.events : [];
    } catch {
      return [];
    }
  }

  enqueue(event: TranslatorTechnicalEvent) {
    const epoch = this.options.getEpoch();
    if (!this.key || !epoch || this.closed || !this.options.isEnabled()) return false;
    const pending = [
      ...this.read(epoch).filter((current) =>
        current.sessionId !== event.sessionId || current.turnId !== event.turnId),
      event,
    ];
    this.droppedEvents += Math.max(0, pending.length - this.maxEvents);
    try {
      this.options.storage.setItem(this.key, JSON.stringify({ epoch, events: pending.slice(-this.maxEvents) }));
    } catch {
      return false;
    }
    this.schedule(() => void this.flush());
    return true;
  }

  dispose() {
    this.closed = true;
    this.controller?.abort();
  }

  abort() {
    this.controller?.abort();
  }

  disable() {
    this.abort();
    if (this.key) this.options.storage.removeItem(this.key);
  }

  pendingCount() {
    return this.key ? this.read(this.options.getEpoch()).length : 0;
  }

  getDroppedEventCount() {
    return this.droppedEvents;
  }

  async flush() {
    const epoch = this.options.getEpoch();
    if (!this.key || !epoch || this.closed || this.controller || !this.options.isEnabled()) return;
    const batch = this.read(epoch).slice(0, this.batchSize);
    if (batch.length === 0) return;
    const controller = new AbortController();
    this.controller = controller;
    try {
      const response = await this.fetcher("/api/translator/diagnostics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerId: this.options.ownerId, events: batch }),
        signal: controller.signal,
      });
      if (!response.ok || controller.signal.aborted || this.closed ||
        !this.options.isEnabled() || this.options.getEpoch() !== epoch) return;
      const acknowledged = new Set(batch.map((event) => JSON.stringify(event)));
      const remaining = this.read(epoch).filter((event) => !acknowledged.has(JSON.stringify(event)));
      if (remaining.length === 0) this.options.storage.removeItem(this.key);
      else this.options.storage.setItem(this.key, JSON.stringify({ epoch, events: remaining }));
    } catch {
      // A failed batch stays attached to this owner and consent generation.
    } finally {
      this.controller = null;
    }
  }
}
