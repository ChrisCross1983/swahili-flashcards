"use client";

import { allowAutomaticSpeech, expectedClockTimeText, requiresTimeReview } from "@/lib/translator/timeIntegrity";
import { speechFailureDiagnostics } from "@/lib/translator/speechFailureDiagnostics";
import { useSpeechPreferences } from "@/lib/translator/useSpeechPreferences";
import {
  assessClassicAutoLanguage,
  canReuseAutoTranscript,
  classicAutoReviewMessage,
  needsAutoTextCorrection,
  reusableUnknownAutoSource,
  type ClassicAutoLanguageDecision,
} from "@/lib/translator/classicAutoLanguage";
import { targetForSource } from "@/lib/translator/live/languageDetection";
import { SpeechVoiceSelect } from "./SpeechVoiceSelect";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import TranslationCard from "@/components/translator/TranslationCard";
import TranslationDirectionSelector from "@/components/translator/TranslationDirectionSelector";
import TranslatorBuildMarker from "@/components/translator/TranslatorBuildMarker";
import TurnFeedbackSheet, {
  type SavedTurnFeedback,
} from "@/components/translator/TurnFeedbackSheet";
import SpeechReviewPanel from "@/components/translator/SpeechReviewPanel";
import ProcessingIndicator, {
  type TranslatorProcessingStage,
} from "@/components/translator/ProcessingIndicator";
import {
  getTranslationRequestDirection,
  initialTranslatorState,
  translatorReducer,
} from "@/lib/translator/stateMachine";
import { getAudioRecorderErrorMessage } from "@/lib/translator/audioRecorder";
import type { TranslatorProcessingAttempt } from "@/lib/translator/transcriptionProvenance";
import type { RecordingLifecycleDiagnostic } from "@/lib/translator/diagnosticEvents";
import { useAudioRecorder } from "@/lib/translator/useAudioRecorder";
import {
  createTranslationEntry,
  requestTextTranslation,
  getLanguageMismatch,
  getTranslatorClientErrorMessage,
  TranslatorClientError,
} from "@/lib/translator/client";
import {
  enqueuePendingTranslatorFeedback,
  flushPendingTranslatorFeedback,
  removePendingTranslatorFeedback,
} from "@/lib/translator/feedbackRetry";
import { submitTranslatorFeedbackSubmission } from "@/lib/translator/feedbackClient";
import {
  createTranslatorFeedbackSubmission,
  type TranslatorFeedbackCategory,
  type TranslatorFeedbackRating,
} from "@/lib/translator/feedback";
import TranslatorAccountBoundary from "./TranslatorAccountBoundary";
import {
  getTranslatorSpeechFailure,
  isSpeechAbortError,
  type TranslatorSpeechFailureKind,
} from "@/lib/translator/speechClient";
import { useTranslatorSpeech } from "@/lib/translator/useTranslatorSpeech";
import type {
  TranslationDiagnostics,
  TranslationEntry,
  TranslationMode,
} from "@/lib/translator/types";
import { TranslatorTurnPerformance } from "@/lib/translator/turnPerformance";
import { REALTIME_TRANSCRIPTION_MODEL } from "@/lib/translator/server/models";
import { RealtimeTranscriptionClientV2 } from "@/lib/translator/live/v2/realtimeTranscriptionClient";
import {
  ClassicRealtimeSessionManager,
  type ClassicRealtimeTurnHandle,
} from "@/lib/translator/classicRealtimeSessionManager";
import {
  requestClassicTranslation,
  type SemanticRescueContext,
} from "@/lib/translator/classicTranslationPipeline";
import {
  buildClassicTranslatorReport,
  CLASSIC_TRANSLATOR_REPORT_REVISION,
  downloadClassicTranslatorReport,
  type ClassicTranslatorAudioMetadata,
  type ClassicTranslatorFailedTurn,
} from "@/lib/translator/classicReport";
import {
  formatSpeechSpeed,
  MAX_SPEECH_SPEED,
  MIN_SPEECH_SPEED,
  SPEECH_SPEED_STEP,
} from "@/lib/translator/speechSpeed";
import {
  classifyTranslatorFailure,
  isUserAbort,
  TranslatorOperationError,
  type TranslatorFailure,
  type TranslatorRecoveryAction,
} from "@/lib/translator/reliability";
import {
  createTranslatorSessionId,
  DEFAULT_TRANSLATOR_DIAGNOSTICS_SETTINGS,
  getOrCreateInstallationId,
  diagnosticsSettingsKey,
  loadTranslatorDiagnosticsSettings,
  saveTranslatorDiagnosticsSettings,
  type TranslatorDiagnosticsSettings,
} from "@/lib/translator/diagnosticsSettings";
import {
  detectTranslatorPlatform,
  getTranslatorBuildMetadata,
} from "@/lib/translator/diagnosticMetadata";
import {
  acceptSpeechQualityRecord,
  correctSpeechQualityRecord,
  createUnreviewedSpeechQualityRecord,
  reviewSameAudioComparison,
  type SameAudioBenchmarkComparison,
  type TranslatorSpeechQualitySample,
} from "@/lib/translator/speechQuality";
import {
  REMOTE_TRANSLATOR_TELEMETRY_ENABLED,
  TranslatorTelemetryQueue,
  type TranslatorTechnicalEvent,
} from "@/lib/translator/telemetry";
import { SpeechEvidenceJournal, type SpeechEvidenceObserver } from "@/lib/translator/speechEvidence";
import { projectTranslatorDiagnosticReport } from "@/lib/translator/diagnosticExportPolicy";
import {
  createTranslatorDiagnosticBundle,
  downloadTranslatorDiagnosticBundle,
  DIAGNOSTIC_EXPORT_CONFIRMATION,
  MAX_DIAGNOSTIC_AUDIO_BYTES,
} from "@/lib/translator/diagnosticBundle";
import {
  createTranslatorDiagnosticEvent,
  expectedFallbackKind,
  type TranslatorDiagnosticEvent,
  type TranslatorDiagnosticEventKind,
} from "@/lib/translator/diagnosticEvents";
import {
  prepareTranslatorConsentSettingChange,
  snapshotTranslatorConsent,
  speechAudioEligibleForTurn,
  type TranslatorConsentEvent,
  type TranslatorTurnConsent,
} from "@/lib/translator/turnConsent";
import {
  TranslatorAudioQualityMonitor,
  inferAudioSignalFromSuccessfulTranscription,
  UNAVAILABLE_AUDIO_QUALITY,
  type TranslatorAudioCaptureMetadata,
  type TranslatorAudioQualityMetrics,
} from "@/lib/translator/audioQuality";
import {
  INTERNAL_TRANSLATOR_QA_ENABLED,
  isClassicRealtimeEnabledForUserAgent,
} from "@/lib/translator/capturePolicy";
import {
  createBrowserTranslatorIncidentStore,
  type PersistedTranslatorIncident,
} from "@/lib/translator/incidentPersistence";
import {
  createBrowserPendingTranslatorAudioStore,
  isPendingTranslatorAudioExpired,
  pendingTranslatorAudioExpiresAt,
  type PendingTranslatorAudio,
} from "@/lib/translator/pendingAudioStore";
import {
  transcriptScriptAnomalyDetected,
  type SttCandidateComparison,
  type SttRoutingDecision,
} from "@/lib/translator/sttRouting";
import { SHARED_CONVERSATION_LABELS } from "@/lib/translator/sharedConversationLabels";
import {
  MAX_POST_CONVERSATION_REVIEW_CANDIDATES,
  countPendingPostConversationReviewCandidates,
  countReviewedPostConversationReviewCandidates,
  selectPostConversationReviewCandidates,
} from "@/lib/translator/reviewCandidates";
import { TranslatorTtsAttemptRegistry } from "@/lib/translator/ttsAttemptRegistry";
import { SameAudioBenchmarkRunner } from "@/lib/translator/sameAudioBenchmark";
import {
  applySameAudioGroundTruthToSafeSttModelBenchmark,
  reviewSafeSttModelBenchmark,
  SafeSttModelBenchmarkRunner,
  type SafeSttModelBenchmark,
} from "@/lib/translator/safeSttModelBenchmark";
import { DeferredBenchmarkQueue } from "@/lib/translator/deferredBenchmarkQueue";
import {
  RecordingStartDiagnosticsTracker,
  RecordingStartOperationTimeoutError,
  recordingStartOutcomeForError,
  withRecordingStartOperationWatchdog,
  type RecordingStartPhase,
  type RecordingStartRecorderSnapshot,
} from "@/lib/translator/recordingStartDiagnostics";

const QA_FAILURE_LABELS = {
  realtime: "Realtime-Ausfall",
  semantic: "Semantic-Rescue",
  translation: "Translation 503",
  tts: "TTS 503",
  network: "Netzwerkabbruch",
} as const;

function DiscardRecordingButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      className="btn btn-remove-subtle min-h-12 min-w-0 border border-soft px-2 touch-manipulation hover:translate-y-0 active:scale-[0.98]"
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className="h-5 w-5 shrink-0" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 6h18M9 6V3h6v3m4 0-1 15H6L5 6m5 4v7m4-7v7" />
      </svg>
      <span>
        {SHARED_CONVERSATION_LABELS.discardRecording.de}
        <span lang="sw" className="block text-xs font-medium">
          {SHARED_CONVERSATION_LABELS.discardRecording.sw}
        </span>
      </span>
    </button>
  );
}

export default function TranslatorView({ initialFeedbackOwnerId, speechProfiles, speechModels, dualSpeaker = false, directedRealtime = false }: {
  initialFeedbackOwnerId: string;
  dualSpeaker?: boolean;
  directedRealtime?: boolean;
  speechProfiles?: import("@/lib/translator/speechSpeed").SpeechCacheProfiles;
  speechModels?: import("@/lib/translator/speechSpeed").SpeechModelConfiguration;
}) {
  return (
    <TranslatorAccountBoundary initialOwnerId={initialFeedbackOwnerId}>
      {(ownerId, isCurrentOwner) => (
        <OwnedTranslatorView initialFeedbackOwnerId={ownerId} isCurrentOwner={isCurrentOwner} speechProfiles={speechProfiles} speechModels={speechModels} dualSpeaker={dualSpeaker} directedRealtime={directedRealtime} />
      )}
    </TranslatorAccountBoundary>
  );
}

function OwnedTranslatorView({
  initialFeedbackOwnerId,
  isCurrentOwner,
  speechProfiles,
  speechModels,
  dualSpeaker = false,
  directedRealtime = false,
}: {
  initialFeedbackOwnerId: string;
  isCurrentOwner: () => boolean;
  dualSpeaker?: boolean;
  directedRealtime?: boolean;
  speechProfiles?: import("@/lib/translator/speechSpeed").SpeechCacheProfiles;
  speechModels?: import("@/lib/translator/speechSpeed").SpeechModelConfiguration;
}) {
  const [state, dispatch] = useReducer(translatorReducer, initialTranslatorState);
  const [canDiscardProcessing, setCanDiscardProcessing] = useState(false);
  const startRecordingButtonRef = useRef<HTMLButtonElement>(null);
  const restoreRecordingFocusRef = useRef(false);
  const [speechFeedback, setSpeechFeedback] = useState<{
    kind: TranslatorSpeechFailureKind;
    message: string;
  } | null>(null);
  const { voice, setVoice, speed: speechSpeed, setSpeed: setSpeechSpeed } = useSpeechPreferences(initialFeedbackOwnerId, !!speechProfiles, dualSpeaker ? 0.9 : 1);
  const [feedbackEntryId, setFeedbackEntryId] = useState<string | null>(null);
  const [savedFeedbackIds, setSavedFeedbackIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [diagnosticsSettings, setDiagnosticsSettings] =
    useState<TranslatorDiagnosticsSettings>(
      DEFAULT_TRANSLATOR_DIAGNOSTICS_SETTINGS,
    );
  const diagnosticsSettingsRef = useRef(diagnosticsSettings);
  const [diagnosticPrivacyError, setDiagnosticPrivacyError] = useState<string | null>(null);
  const diagnosticStorageBlocked = useRef(false);
  const observedPrivacyEpochs = useRef({ evidence: "", telemetry: "" });
  const evidenceEpochByTurnRef = useRef(new Map<string, string>());
  const telemetryEpochByTurnRef = useRef(new Map<string, string>());
  const [qualityRevision, setQualityRevision] = useState(0);
  const [lastIncident, setLastIncident] =
    useState<PersistedTranslatorIncident | null>(null);
  const incidentStoreRef =
    useRef<ReturnType<typeof createBrowserTranslatorIncidentStore>>(null);
  const pendingAudioStoreRef =
    useRef<ReturnType<typeof createBrowserPendingTranslatorAudioStore>>(null);
  const [pendingAudio, setPendingAudio] = useState<PendingTranslatorAudio[]>([]);
  const [pendingAudioRecovered, setPendingAudioRecovered] = useState(false);
  const [discardPendingAudioId, setDiscardPendingAudioId] = useState<string | null>(null);
  const stopPendingAudioRef = useRef<(() => void) | null>(null);
  const processingAttemptsRef = useRef<TranslatorProcessingAttempt[]>([]);
  const pendingAudioPersistedByTurnRef = useRef(new Map<string, boolean>());
  const preTurnPersistenceChainRef = useRef<Promise<void>>(Promise.resolve());
  const [qaNextFailure, setQaNextFailure] = useState<
    "realtime" | "semantic" | "translation" | "tts" | "network" | null
  >(null);
  const [qaLastResult, setQaLastResult] = useState<string | null>(null);
  const [languageConflict, setLanguageConflict] = useState<{
    selected: "de" | "sw";
    detected: "de" | "sw";
    transcript: string;
    autoReview?: ClassicAutoLanguageDecision;
    timeReview?: boolean;
    timeReviewStatus?: TranslationDiagnostics["timeIntegrityStatus"];
    proposedTranslation?: string;
    choose: (alternative: boolean | null) => void;
  } | null>(null);
  const [processingPhase, setProcessingPhase] = useState<TranslatorProcessingStage>("translation");
  const [postConversationReviewOpen, setPostConversationReviewOpen] = useState(false);
  const reviewSectionRef = useRef<HTMLDivElement | null>(null);
  const buildMetadataRef = useRef(getTranslatorBuildMetadata());
  const sessionIdRef = useRef(createTranslatorSessionId());
  const installationIdRef = useRef<string | null>(null);
  const telemetryQueueRef = useRef<TranslatorTelemetryQueue | null>(null);
  const qualityByTurnRef = useRef(new Map<string, TranslatorSpeechQualitySample>());
  const audioBlobByTurnRef = useRef(new Map<string, Blob>());
  const speechEvidenceRef = useRef(new SpeechEvidenceJournal());
  const [speechEvidenceRevision, setSpeechEvidenceRevision] = useState(0);
  const diagnosticEventsByTurnRef = useRef(new Map<string, TranslatorDiagnosticEvent[]>());
  const consentByTurnRef = useRef(new Map<string, TranslatorTurnConsent>());
  const consentEventsRef = useRef<TranslatorConsentEvent[]>([]);
  const sttRoutingByTurnRef = useRef(new Map<string, SttRoutingDecision>());
  const sttComparisonsByTurnRef = useRef(new Map<string, SttCandidateComparison>());
  const sameAudioBenchmarksByTurnRef = useRef(
    new Map<string, SameAudioBenchmarkComparison>(),
  );
  const sameAudioEligibleTurnIdsRef = useRef(new Set<string>());
  const sameAudioBenchmarkRunnerRef = useRef(new SameAudioBenchmarkRunner());
  const safeSttModelBenchmarksByTurnRef = useRef(new Map<string, SafeSttModelBenchmark>());
  const safeSttModelBenchmarkRunnerRef = useRef(new SafeSttModelBenchmarkRunner());
  const deferredBenchmarkQueueRef = useRef(new DeferredBenchmarkQueue());
  const audioQualityMonitorRef = useRef<TranslatorAudioQualityMonitor | null>(null);
  const audioCaptureByTurnRef = useRef(new Map<string, {
    metadata: TranslatorAudioCaptureMetadata;
    metrics: TranslatorAudioQualityMetrics;
  }>());
  const [failedSpeechReviewTurnIds, setFailedSpeechReviewTurnIds] = useState<string[]>([]);
  const translationInFlightRef = useRef(false);
  const pendingProcessingTurnIdsRef = useRef(new Set<string>());
  const recordingStartInFlightRef = useRef(false);
  const recordingStartGenerationRef = useRef(0);
  const recordingStartTrackerRef = useRef(new RecordingStartDiagnosticsTracker());
  const playbackInFlightRef = useRef(false);
  const playbackResumeInFlightRef = useRef(false);
  const playbackRunIdRef = useRef(0);
  const ttsAttemptRegistryRef = useRef(new TranslatorTtsAttemptRegistry());
  const requestAbortRef = useRef<AbortController | null>(null);
  const turnPerformanceByEntryRef = useRef(
    new Map<string, TranslatorTurnPerformance>(),
  );
  const latestDiagnosticsByEntryRef = useRef(
    new Map<string, TranslationDiagnostics>(),
  );
  const pendingTranslationVisibleEntryIdRef = useRef<string | null>(null);
  const activeTurnPerformanceRef = useRef<TranslatorTurnPerformance | null>(
    null,
  );
  const realtimeManagerRef = useRef<ClassicRealtimeSessionManager | null>(null);
  const activeRealtimeTurnRef = useRef<ClassicRealtimeTurnHandle | null>(null);
  const mountedRef = useRef(true);
  const pendingRecordingWriteRef = useRef<Promise<unknown> | undefined>(undefined);
  const audioMonitorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordingLifecycleEventsRef = useRef<RecordingLifecycleDiagnostic[]>([]);
  const reportRecordingCleanupError = useCallback((
    resource: Extract<RecordingLifecycleDiagnostic, { event: "recording_cleanup_failed" }>["resource"],
  ) => {
    recordingLifecycleEventsRef.current.push({
      event: "recording_cleanup_failed",
      at: new Date().toISOString(),
      resource,
    });
  }, []);
  const {
    status: recorderStatus,
    acquireMicrophone,
    prepareRecording,
    startPreparedRecording,
    stopRecording,
    discardRecording,
    suspendMicrophone,
    releaseMicrophone,
    poisonCurrentStream,
    abortPendingAcquisition,
    getCaptureDiagnostics,
    getRecorderSnapshot,
    getMicrophoneAcquisitionState,
    hasPendingAcquisition,
    disposeRecorder,
    error: recorderError,
    clearError: clearRecorderError,
  } = useAudioRecorder(reportRecordingCleanupError);
  const {
    playTranslation,
    preparePlaybackForUserGesture,
    pausePlayback,
    resumePlayback,
    stopPlayback,
    hasCachedTranslation,
    clearCache,
  } = useTranslatorSpeech(voice, speechProfiles);
  const [playbackReady, setPlaybackReady] = useState(false);
  const [failedReportTurns, setFailedReportTurns] = useState<
    ClassicTranslatorFailedTurn[]
  >([]);
  const reportStartedAtRef = useRef(new Date().toISOString());
  const reportIdRef = useRef(
    globalThis.crypto?.randomUUID?.() ?? `report-${Date.now()}`,
  );
  const activeTurnCreatedAtRef = useRef<string | null>(null);
  const activeTurnModeRef = useRef<TranslationMode>("auto");
  const activeTurnIdRef = useRef<string | null>(null);
  const activeTurnStateBeforeRecordingRef = useRef<string | null>(null);
  const audioMetadataByTurnRef = useRef(
    new Map<string, ClassicTranslatorAudioMetadata>(),
  );
  const feedbackByTurnRef = useRef(new Map<string, SavedTurnFeedback>());
  const feedbackSyncInFlightRef = useRef(false);
  const feedbackOwnerIdRef = useRef<string | null>(initialFeedbackOwnerId);
  const feedbackOwnerGenerationRef = useRef(0);

  const markPendingFeedbackSynced = useCallback((entryId: string) => {
    const current = feedbackByTurnRef.current.get(entryId);
    if (!current || current.persistenceStatus === "synced") return;
    feedbackByTurnRef.current.set(entryId, { ...current, persistenceStatus: "synced" });
    setSavedFeedbackIds((ids) => new Set(ids).add(entryId));
    setQualityRevision((revision) => revision + 1);
  }, []);

  const flushPendingFeedback = useCallback((ownerId = feedbackOwnerIdRef.current) => {
    if (!ownerId || !isCurrentOwner() || feedbackSyncInFlightRef.current || typeof sessionStorage === "undefined") return;
    const ownerGeneration = feedbackOwnerGenerationRef.current;
    feedbackSyncInFlightRef.current = true;
    void flushPendingTranslatorFeedback({
      storage: sessionStorage,
      ownerId,
      submit: submitTranslatorFeedbackSubmission,
      onSynced: (entryId) => {
        if (
          feedbackOwnerIdRef.current === ownerId &&
          feedbackOwnerGenerationRef.current === ownerGeneration
        ) {
          markPendingFeedbackSynced(entryId);
        }
      },
      shouldContinue: () =>
        isCurrentOwner() && feedbackOwnerIdRef.current === ownerId &&
        feedbackOwnerGenerationRef.current === ownerGeneration,
    }).catch(() => undefined).finally(() => {
      feedbackSyncInFlightRef.current = false;
      const currentOwnerId = feedbackOwnerIdRef.current;
      if (
        currentOwnerId &&
        feedbackOwnerGenerationRef.current !== ownerGeneration
      ) {
        flushPendingFeedback(currentOwnerId);
      }
    });
  }, [isCurrentOwner, markPendingFeedbackSynced]);

  const readDiagnosticPrivacy = useCallback(() =>
    loadTranslatorDiagnosticsSettings(localStorage, initialFeedbackOwnerId), [initialFeedbackOwnerId]);
  const evidenceEpoch = useCallback(() =>
    diagnosticStorageBlocked.current ? "" : readDiagnosticPrivacy().evidenceEpoch, [readDiagnosticPrivacy]);
  const clearInMemoryEvidence = useCallback(() => {
    audioBlobByTurnRef.current.clear();
    speechEvidenceRef.current.clear();
    evidenceEpochByTurnRef.current.clear();
    sameAudioBenchmarkRunnerRef.current.reset();
    safeSttModelBenchmarkRunnerRef.current.reset();
    sameAudioBenchmarksByTurnRef.current.clear();
    safeSttModelBenchmarksByTurnRef.current.clear();
    sameAudioEligibleTurnIdsRef.current.clear();
    setLastIncident(null);
  }, []);

  const pruneDiagnosticIncidents = useCallback(async () => {
    try {
      await incidentStoreRef.current?.prune();
    } catch {
      if (isCurrentOwner()) setDiagnosticPrivacyError(
        "Diagnosedaten konnten lokal noch nicht vollständig bereinigt werden. Bitte erneut löschen.",
      );
    }
  }, [isCurrentOwner]);

  useEffect(() => {
    let active = true;
    const settings = readDiagnosticPrivacy();
    observedPrivacyEpochs.current = { evidence: settings.evidenceEpoch, telemetry: settings.telemetryEpoch };
    diagnosticsSettingsRef.current = settings;
    setDiagnosticsSettings(settings);
    installationIdRef.current = getOrCreateInstallationId(localStorage, initialFeedbackOwnerId);
    const incidents = createBrowserTranslatorIncidentStore(initialFeedbackOwnerId, evidenceEpoch);
    incidentStoreRef.current = incidents;
    pendingAudioStoreRef.current = createBrowserPendingTranslatorAudioStore(initialFeedbackOwnerId);
    const pendingStore = pendingAudioStoreRef.current;
    const cleanupFailed = () => {
      if (active && isCurrentOwner()) setDiagnosticPrivacyError(
        "Abgelaufene Aufnahmen konnten lokal noch nicht vollständig gelöscht werden. Sie sind nicht mehr verwendbar; die Löschung wird erneut versucht.",
      );
    };
    const prunePending = () => {
      if (!active || !isCurrentOwner()) return;
      setPendingAudio((current) => current.some((item) => isPendingTranslatorAudioExpired(item))
        ? current.filter((item) => !isPendingTranslatorAudioExpired(item)) : current);
      void pendingStore?.list(cleanupFailed).catch(cleanupFailed);
    };
    void pendingStore?.list(cleanupFailed).then((recordings) => {
      if (!active || !isCurrentOwner()) return;
      recordings.forEach((recording) => pendingAudioPersistedByTurnRef.current.set(recording.turnId, true));
      setPendingAudio(recordings);
      setPendingAudioRecovered(recordings.length > 0);
    }).catch(cleanupFailed);
    void incidents?.latest(sessionIdRef.current)
      .then((incident) => {
        if (active && isCurrentOwner() && (!incident || incidents.isCurrent(incident))) setLastIncident(incident);
      })
      .catch(() => void pruneDiagnosticIncidents());
    const queue = new TranslatorTelemetryQueue({
      storage: localStorage,
      ownerId: initialFeedbackOwnerId,
      getEpoch: () => readDiagnosticPrivacy().telemetryEpoch,
      isEnabled: () => active && isCurrentOwner() && !diagnosticStorageBlocked.current &&
        REMOTE_TRANSLATOR_TELEMETRY_ENABLED && readDiagnosticPrivacy().diagnosticsSharingEnabled,
    });
    telemetryQueueRef.current = queue;
    if (settings.diagnosticsSharingEnabled) void queue.flush();
    flushPendingFeedback(initialFeedbackOwnerId);
    const flushOnline = () => {
      void queue.flush();
      flushPendingFeedback();
    };
    const onPrivacyChanged = (event: StorageEvent) => {
      const key = diagnosticsSettingsKey(initialFeedbackOwnerId);
      if (event.key !== null && event.key !== key && !event.key.startsWith(`${key}:`)) return;
      if (!active || !isCurrentOwner()) return;
      const next = readDiagnosticPrivacy();
      diagnosticsSettingsRef.current = next;
      setDiagnosticsSettings(next);
      if (observedPrivacyEpochs.current.evidence !== next.evidenceEpoch) {
        clearInMemoryEvidence();
        void pruneDiagnosticIncidents();
      }
      if (observedPrivacyEpochs.current.telemetry !== next.telemetryEpoch || !next.diagnosticsSharingEnabled) {
        queue.abort();
      }
      observedPrivacyEpochs.current = { evidence: next.evidenceEpoch, telemetry: next.telemetryEpoch };
    };
    const expiryCheck = setInterval(() => {
      if (speechEvidenceRef.current.expire()) void pruneDiagnosticIncidents();
      prunePending();
    }, 60_000);
    const onPendingVisibility = () => { if (!document.hidden) prunePending(); };
    window.addEventListener("focus", prunePending);
    document.addEventListener("visibilitychange", onPendingVisibility);
    window.addEventListener("online", flushOnline);
    window.addEventListener("storage", onPrivacyChanged);
    return () => {
      active = false;
      queue.dispose();
      clearInterval(expiryCheck);
      window.removeEventListener("focus", prunePending);
      document.removeEventListener("visibilitychange", onPendingVisibility);
      window.removeEventListener("online", flushOnline);
      window.removeEventListener("storage", onPrivacyChanged);
      stopPendingAudioRef.current?.();
    };
  }, [clearInMemoryEvidence, evidenceEpoch, flushPendingFeedback, initialFeedbackOwnerId,
    isCurrentOwner, pruneDiagnosticIncidents, readDiagnosticPrivacy]);

  const updateDiagnosticsSetting = useCallback(<K extends keyof TranslatorDiagnosticsSettings>(
    key: K,
    value: TranslatorDiagnosticsSettings[K],
  ) => {
    if (!isCurrentOwner()) return;
    const current = readDiagnosticPrivacy();
    const change = prepareTranslatorConsentSettingChange(current, key, value);
    if (!change) return;
    try {
      const saved = saveTranslatorDiagnosticsSettings(localStorage, initialFeedbackOwnerId, { [key]: value });
      diagnosticStorageBlocked.current = false;
      diagnosticsSettingsRef.current = saved;
      observedPrivacyEpochs.current = { evidence: saved.evidenceEpoch, telemetry: saved.telemetryEpoch };
      setDiagnosticsSettings(saved);
      setDiagnosticPrivacyError(null);
      consentEventsRef.current.push(change.event);
      if (saved.evidenceEpoch !== current.evidenceEpoch) {
        clearInMemoryEvidence();
        void pruneDiagnosticIncidents();
      }
      if (key === "diagnosticsSharingEnabled" && value === false) telemetryQueueRef.current?.disable();
    } catch {
      diagnosticStorageBlocked.current = true;
      telemetryQueueRef.current?.abort();
      clearInMemoryEvidence();
      void pruneDiagnosticIncidents();
      setDiagnosticPrivacyError("Die Diagnoseeinstellung konnte nicht gespeichert werden. Die lokale Diagnose wurde gesperrt.");
    }
  }, [clearInMemoryEvidence, initialFeedbackOwnerId, isCurrentOwner, pruneDiagnosticIncidents, readDiagnosticPrivacy]);

  function handleDeleteDiagnosticEvidence() {
    if (!isCurrentOwner()) return;
    clearInMemoryEvidence();
    // Disable the opt-in as part of deleting, so ongoing captures cannot re-add evidence.
    try {
      const saved = saveTranslatorDiagnosticsSettings(localStorage, initialFeedbackOwnerId, {}, true);
      diagnosticStorageBlocked.current = false;
      diagnosticsSettingsRef.current = saved;
      observedPrivacyEpochs.current = { evidence: saved.evidenceEpoch, telemetry: saved.telemetryEpoch };
      setDiagnosticsSettings(saved);
      setDiagnosticPrivacyError(null);
    } catch {
      diagnosticStorageBlocked.current = true;
      setDiagnosticPrivacyError("Die Löschsperre konnte nicht gespeichert werden. Bitte erneut löschen.");
    }
    void pruneDiagnosticIncidents();
  }

  const isEvidenceTurn = useCallback((turnId: string) => {
    const consent = consentByTurnRef.current.get(turnId);
    const epoch = evidenceEpoch();
    return isCurrentOwner() && Boolean(epoch) && evidenceEpochByTurnRef.current.get(turnId) === epoch &&
      readDiagnosticPrivacy().speechSampleSharingEnabled && !!consent && speechAudioEligibleForTurn(consent);
  }, [evidenceEpoch, isCurrentOwner, readDiagnosticPrivacy]);

  const getRealtimeManager = useCallback(() => {
    if (realtimeManagerRef.current) return realtimeManagerRef.current;
    const manager = new ClassicRealtimeSessionManager({
      createTransport: (handlers, sourceLanguage) =>
        new RealtimeTranscriptionClientV2(handlers, sourceLanguage),
      directedSessions: directedRealtime,
      releaseMicrophone: () => {
        releaseMicrophone();
      },
      realtimeEnabled:
        typeof navigator !== "undefined" &&
        isClassicRealtimeEnabledForUserAgent(navigator.userAgent),
    });
    realtimeManagerRef.current = manager;
    return manager;
  }, [releaseMicrophone, directedRealtime]);

  const resetRecoverableResources = useCallback(() => {
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    activeRealtimeTurnRef.current = null;
    translationInFlightRef.current = false;
    recordingStartInFlightRef.current = false;
    abortPendingAcquisition();
    suspendMicrophone();
    clearRecorderError();
    if (recorderStatus === "error") disposeRecorder();
    audioQualityMonitorRef.current?.stop();
    audioQualityMonitorRef.current = null;
  }, [abortPendingAcquisition, clearRecorderError, disposeRecorder, recorderStatus, suspendMicrophone]);

  const rememberDiagnosticEvent = useCallback((
    turnId: string,
    failure: TranslatorFailure,
    errorStage: string,
    eventKind: TranslatorDiagnosticEventKind,
    action: TranslatorRecoveryAction,
    recoverySucceeded: boolean | null,
    endpoint: string | null,
    qaScenarioId: string | null = null,
  ) => {
    const event = createTranslatorDiagnosticEvent({
      eventOrigin: qaScenarioId ? "qa_simulation" : "organic_runtime",
      eventKind,
      category: failure.category,
      stage: errorStage,
      endpoint,
      httpStatus: failure.httpStatus,
      apiCode: failure.apiErrorCode,
      retryable: failure.retryable,
      recoveryAction: action,
      recoverySucceeded,
      qaScenarioId,
      authFailureType: failure.authFailureType,
    });
    const current = diagnosticEventsByTurnRef.current.get(turnId) ?? [];
    diagnosticEventsByTurnRef.current.set(turnId, [...current, event]);
    return event;
  }, []);

  const rememberLocalAudio = useCallback((turnId: string, audioBlob: Blob) => {
    if (!isEvidenceTurn(turnId) || audioBlob.size === 0 || audioBlob.size > MAX_DIAGNOSTIC_AUDIO_BYTES) return;
    audioBlobByTurnRef.current.set(turnId, audioBlob);
    while (audioBlobByTurnRef.current.size > 20 ||
      Array.from(audioBlobByTurnRef.current.values()).reduce((bytes, blob) => bytes + blob.size, 0) +
      speechEvidenceRef.current.byteLength > MAX_DIAGNOSTIC_AUDIO_BYTES) {
      const oldestTurnId = audioBlobByTurnRef.current.keys().next().value;
      if (typeof oldestTurnId !== "string") break;
      audioBlobByTurnRef.current.delete(oldestTurnId);
    }
    setQualityRevision((current) => current + 1);
  }, [isEvidenceTurn]);

  const updatePendingAudio = useCallback((recording: PendingTranslatorAudio) => {
    if (isPendingTranslatorAudioExpired(recording)) return;
    setPendingAudio((current) => [recording, ...current.filter((item) => item.turnId !== recording.turnId)]);
  }, []);

  useEffect(() => {
    if (!pendingAudio.length) return;
    const deadline = Math.min(...pendingAudio.map((recording) => pendingTranslatorAudioExpiresAt(recording)));
    const timer = setTimeout(() => {
      if (!isCurrentOwner()) return;
      setPendingAudio((current) => current.filter((recording) => !isPendingTranslatorAudioExpired(recording)));
      const cleanupFailed = () => {
        if (isCurrentOwner()) setDiagnosticPrivacyError("Abgelaufene Aufnahmen konnten lokal noch nicht vollständig gelöscht werden. Die Löschung wird erneut versucht.");
      };
      void pendingAudioStoreRef.current?.list(cleanupFailed).catch(cleanupFailed);
    }, Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [pendingAudio, isCurrentOwner]);

  const updatePersistedPendingAudio = useCallback(async (
    turnId: string,
    patch: Parameters<NonNullable<ReturnType<typeof createBrowserPendingTranslatorAudioStore>>["update"]>[1],
  ) => {
    const updated = await pendingAudioStoreRef.current?.update(turnId, patch);
    if (updated) updatePendingAudio(updated);
    return updated ?? null;
  }, [updatePendingAudio]);

  const removePersistedPendingAudio = useCallback(async (turnId: string) => {
    await pendingAudioStoreRef.current?.remove(turnId);
    pendingAudioPersistedByTurnRef.current.delete(turnId);
    setPendingAudio((current) => current.filter((item) => item.turnId !== turnId));
  }, []);

  const playPendingAudio = useCallback((recording: PendingTranslatorAudio) => {
    if (!isCurrentOwner() || isPendingTranslatorAudioExpired(recording)) return;
    stopPendingAudioRef.current?.();
    const url = URL.createObjectURL(recording.blob);
    const audio = new Audio(url);
    const release = () => {
      if (stopPendingAudioRef.current !== release) return;
      stopPendingAudioRef.current = null;
      clearTimeout(expiryTimer);
      audio.pause();
      audio.removeEventListener("ended", release);
      audio.removeEventListener("error", release);
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    const expiryTimer = setTimeout(release, Math.max(0, pendingTranslatorAudioExpiresAt(recording) - Date.now()));
    stopPendingAudioRef.current = release;
    audio.addEventListener("ended", release, { once: true });
    audio.addEventListener("error", release, { once: true });
    void audio.play().catch(release);
  }, [isCurrentOwner]);

  const finalizeTurnConsent = useCallback((turnId: string) => {
    const current = consentByTurnRef.current.get(turnId);
    if (!current) return null;
    const latest = readDiagnosticPrivacy();
    const allowEvidence = evidenceEpochByTurnRef.current.get(turnId) === evidenceEpoch() &&
      Boolean(evidenceEpoch()) && latest.speechSampleSharingEnabled;
    const finalized: TranslatorTurnConsent = {
      ...current,
      consentAtTurnFinalization: snapshotTranslatorConsent(
        { ...latest, speechSampleSharingEnabled: allowEvidence },
      ),
    };
    consentByTurnRef.current.set(turnId, finalized);
    return finalized;
  }, [evidenceEpoch, readDiagnosticPrivacy]);

  const createSpeechReviewCandidate = useCallback((input: {
    turnId: string;
    recognizedTranscript: string;
    sourceLanguage: TranslationEntry["sourceLanguage"] | null;
    transcriptionModel: string;
    transcriptionPath: NonNullable<TranslationDiagnostics["transcriptionPath"]>;
    consent: TranslatorTurnConsent;
  }) => {
    if (!input.recognizedTranscript.trim()) {
      return null;
    }
    const capture = audioCaptureByTurnRef.current.get(input.turnId);
    const comparison = sttComparisonsByTurnRef.current.get(input.turnId);
    const baseRecord = createUnreviewedSpeechQualityRecord({
      turnId: input.turnId,
      createdAt: activeTurnCreatedAtRef.current ?? new Date().toISOString(),
      recognizedTranscript: input.recognizedTranscript,
      sourceLanguage: input.sourceLanguage,
      transcriptionModel: input.transcriptionModel,
      transcriptionPath: input.transcriptionPath,
      appVersion: buildMetadataRef.current.appVersion,
      audioEligible: speechAudioEligibleForTurn(input.consent),
      consentAtRecordingStart: input.consent.consentAtRecordingStart,
      audioMetadata: capture?.metadata,
      audioQualityMetrics: capture?.metrics ?? UNAVAILABLE_AUDIO_QUALITY,
    });
    const record: TranslatorSpeechQualitySample = {
      ...baseRecord,
      primaryTranscriptAvailable: comparison !== undefined,
      rescueTranscriptAvailable: comparison?.rescue !== null && comparison !== undefined,
      benchmarkReadySameAudioSample: false,
    };
    qualityByTurnRef.current.set(input.turnId, record);
    setQualityRevision((current) => current + 1);
    return record;
  }, []);

  const enqueueTechnicalEvent = useCallback((input: {
    turnId: string;
    entry?: TranslationEntry;
    diagnostics?: Partial<TranslationDiagnostics>;
    failure?: TranslatorFailure | null;
    diagnosticEvent?: TranslatorDiagnosticEvent | null;
    errorStage?: string | null;
    recoveryAction?: TranslatorRecoveryAction;
    recoverySucceeded?: boolean | null;
    pendingAudio?: {
      persisted: boolean;
      size: number | null;
      duration: number | null;
      retryAvailable: boolean;
      retryAttempt: number | null;
      outcome: "success" | "failed" | "discarded" | null;
      recoveredAfterReload: boolean;
    };
  }) => {
    const installationId = installationIdRef.current;
    if (!installationId || !diagnosticsSettingsRef.current.diagnosticsSharingEnabled) return;
    const entry = input.entry;
    const d = entry?.diagnostics ?? input.diagnostics;
    const platform = detectTranslatorPlatform(navigator.userAgent);
    const finite = (value: unknown) =>
      typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
    const event: TranslatorTechnicalEvent = {
      installationId,
      sessionId: sessionIdRef.current,
      turnId: input.turnId,
      timestamp: new Date().toISOString(),
      ...buildMetadataRef.current,
      ...platform,
      translatorMode: entry
        ? entry.sourceWasDetected ? "auto" : entry.sourceLanguage === "de" ? "de-to-sw" : "sw-to-de"
        : activeTurnIdRef.current === input.turnId ? activeTurnModeRef.current : state.mode,
      sourceLanguage: entry?.sourceLanguage ?? null,
      targetLanguage: entry?.targetLanguage ?? null,
      transcriptionPath: d?.transcriptionPath ?? null,
      transcriptionModel: d?.transcriptionModel ?? null,
      translationModel: d?.translationModel ?? "gpt-5.6-terra",
      ttsModel: d?.ttsRequestedModel ?? d?.ttsModel ?? "not_requested",
      warmStart: d?.warmStart === true,
      realtimeConnectionReused: d?.realtimeConnectionReused === true,
      fallbackReason: d?.fallbackReason ?? null,
      microphoneAcquisitionAttemptId: d?.microphoneAcquisitionAttemptId ?? null,
      microphoneAcquisitionMs: finite(d?.microphoneAcquisitionMs),
      microphoneAcquisitionOutcome: d?.microphoneAcquisitionOutcome ?? null,
      captureGeneration: finite(d?.captureGeneration),
      freshStreamRequested: d?.freshStreamRequested === true,
      streamReused: d?.streamReused === true,
      mediaRecorderChunkCount: finite(d?.mediaRecorderChunkCount),
      mediaRecorderTotalChunkBytes: finite(d?.mediaRecorderTotalChunkBytes),
      audioBlobSize: finite(d?.audioBlobSize),
      pendingAudioPersisted: input.pendingAudio?.persisted === true,
      pendingAudioSize: finite(input.pendingAudio?.size),
      pendingAudioDuration: finite(input.pendingAudio?.duration),
      pendingAudioRetryAvailable: input.pendingAudio?.retryAvailable === true,
      pendingAudioRetryAttempt: finite(input.pendingAudio?.retryAttempt),
      pendingAudioProcessingOutcome: input.pendingAudio?.outcome ?? null,
      pendingAudioRecoveredAfterReload: input.pendingAudio?.recoveredAfterReload === true,
      audioSignalObserved:
        typeof d?.audioSignalObserved === "boolean" ? d.audioSignalObserved : null,
      realtimeTransportReady: d?.realtimeTransportReady === true,
      realtimeInputTrackGeneration: finite(d?.realtimeInputTrackGeneration),
      realtimeFirstDeltaObserved: d?.realtimeFirstDeltaObserved === true,
      realtimeFinalTranscriptReceived: d?.realtimeFinalTranscriptReceived === true,
      capturePathOutcome: d?.capturePathOutcome ?? null,
      sttRoutingDecision: d?.sttRoutingDecision ??
        sttRoutingByTurnRef.current.get(input.turnId) ?? null,
      semanticRescueAttempted: sttComparisonsByTurnRef.current.has(input.turnId),
      semanticRescueSucceeded:
        d?.sttRoutingDecision === "audio_rescue_semantic_failure" &&
        input.entry !== undefined,
      sameAudioComparisonAvailable: sttComparisonsByTurnRef.current.has(input.turnId),
      transcriptScriptAnomalyDetected: d?.transcriptScriptAnomalyDetected === true,
      transcriptAnomalyDetected: d?.transcriptAnomalyDetected === true,
      transcriptAnomalyReason: d?.transcriptAnomalyReason ?? null,
      transcriptWordCount: d?.transcriptWordCount,
      transcriptUniqueWordCount: d?.transcriptUniqueWordCount,
      transcriptUniqueWordRatio: d?.transcriptUniqueWordRatio,
      transcriptMaxRepeatedTokenRun: d?.transcriptMaxRepeatedTokenRun,
      transcriptDominantTokenRatio: d?.transcriptDominantTokenRatio,
      transcriptRepeatedPhraseDetected: d?.transcriptRepeatedPhraseDetected,
      transcriptUnexpectedScriptDetected: d?.transcriptUnexpectedScriptDetected,
      transcriptAudioSpeechMismatchDetected: d?.transcriptAudioSpeechMismatchDetected,
      primaryFailureToRescueStartMs: finite(d?.primaryFailureToRescueStartMs),
      rescueTranscriptionMs: finite(d?.rescueTranscriptionMs),
      rescueTranscriptToTranslationReadyMs: finite(
        d?.rescueTranscriptToTranslationReadyMs,
      ),
      semanticRescueTotalMs: finite(d?.semanticRescueTotalMs),
      recordClickToRecordingStartedMs: finite(d?.recordClickToRecordingStartedMs),
      stopToTranscriptFinalMs: finite(d?.stopToTranscriptFinalMs),
      transcriptFinalToTranslationVisibleMs: finite(d?.transcriptFinalToTranslationVisibleMs),
      stopToPlaybackStartedMs: finite(d?.stopToPlaybackStartedMs),
      translationServerPreOpenAiMs: finite(d?.translationServerPreOpenAiMs),
      translationAuthMs: finite(d?.translationAuthMs),
      translationOpenAiTotalMs: finite(d?.translationOpenAiTotalMs),
      ttsServerPreOpenAiMs: finite(d?.ttsServerPreOpenAiMs),
      ttsAuthMs: finite(d?.ttsAuthMs),
      ttsOpenAiTimeToFirstByteMs: finite(d?.ttsOpenAiTimeToFirstByteMs),
      ttsOpenAiTotalMs: finite(d?.ttsOpenAiTotalMs),
      status: input.diagnosticEvent?.eventKind === "failure" ? "failure" : "success",
      failureCategory:
        input.diagnosticEvent?.category ?? input.failure?.category ?? null,
      httpStatus: input.diagnosticEvent?.httpStatus ?? input.failure?.httpStatus ?? null,
      apiErrorCode: input.diagnosticEvent?.apiCode ?? input.failure?.apiErrorCode ?? null,
      errorStage: input.diagnosticEvent?.stage ?? input.errorStage ?? null,
      retryable: input.diagnosticEvent?.retryable ?? input.failure?.retryable ?? false,
      recoveryAction:
        input.diagnosticEvent?.recoveryAction ?? input.recoveryAction ?? "none",
      recoverySucceeded:
        input.diagnosticEvent?.recoverySucceeded ?? input.recoverySucceeded ?? null,
      eventOrigin: input.diagnosticEvent?.eventOrigin ?? null,
      eventKind: input.diagnosticEvent?.eventKind ?? null,
      qaScenarioId: input.diagnosticEvent?.qaScenarioId ?? null,
      diagnosticEvents: diagnosticEventsByTurnRef.current.get(input.turnId) ?? [],
      consentAtRecordingStart:
        consentByTurnRef.current.get(input.turnId)?.consentAtRecordingStart ?? null,
      consentAtTurnFinalization:
        consentByTurnRef.current.get(input.turnId)?.consentAtTurnFinalization ?? null,
    };
    if (telemetryEpochByTurnRef.current.get(input.turnId) === readDiagnosticPrivacy().telemetryEpoch &&
      event.consentAtRecordingStart?.diagnosticsSharingEnabled &&
      event.consentAtTurnFinalization?.diagnosticsSharingEnabled) telemetryQueueRef.current?.enqueue(event);
  }, [readDiagnosticPrivacy, state.mode]);

  const updateEntryDiagnostics = useCallback((
    entry: TranslationEntry,
    diagnostics: Partial<TranslationDiagnostics>,
    phase: string,
  ) => {
    latestDiagnosticsByEntryRef.current.set(entry.id, {
      ...entry.diagnostics,
      ...latestDiagnosticsByEntryRef.current.get(entry.id),
      ...diagnostics,
    } as TranslationDiagnostics);
    dispatch({
      type: "UPDATE_ENTRY_DIAGNOSTICS",
      entryId: entry.id,
      diagnostics,
    });
    if (process.env.NODE_ENV === "development") {
      console.info(
        `[translator][turn performance][client] ${JSON.stringify({
          phase,
          transcriptionModel: entry.diagnostics?.transcriptionModel,
          transcriptionFallbackUsed:
            entry.diagnostics?.transcriptionFallbackUsed,
          autoplayEnabled: entry.diagnostics?.autoplayEnabled,
          ...diagnostics,
        })}`,
      );
    }
  }, []);

  useEffect(() => {
    if (!recorderError || getRecorderSnapshot().error !== recorderError ||
        recordingStartInFlightRef.current || translationInFlightRef.current) return;
    const failure = classifyTranslatorFailure(new Error(recorderError), "recording");
    const turnId = activeTurnIdRef.current;
    const realtimeTurn = activeRealtimeTurnRef.current;
    if (realtimeTurn) {
      void realtimeManagerRef.current?.abortTurn(realtimeTurn).catch(() => undefined);
    }
    if (
      turnId &&
      !(diagnosticEventsByTurnRef.current.get(turnId) ?? []).some(
        (event) => event.eventKind === "failure",
      )
    ) {
      const direction = getTranslationRequestDirection(activeTurnModeRef.current);
      const consent = finalizeTurnConsent(turnId);
      const recorderEvent = rememberDiagnosticEvent(
        turnId,
        failure,
        "recorder_runtime",
        "failure",
        "reset_to_idle",
        true,
        null,
      );
      setFailedReportTurns((current) => [
        ...current,
        {
          turnId,
          createdAt: activeTurnCreatedAtRef.current ?? new Date().toISOString(),
          mode: activeTurnModeRef.current,
          sourceLanguage: direction.sourceLanguage === "auto"
            ? null
            : direction.sourceLanguage,
          targetLanguage: direction.targetLanguage === "auto"
            ? null
            : direction.targetLanguage,
          diagnostics: activeTurnPerformanceRef.current?.getDiagnostics() ?? {},
          transcriptionModel: null,
          translationModel: "gpt-5.6-terra",
          ttsModel: null,
          ttsSpeed: speechSpeed,
          errorCode: "recording_failed",
          errorStage: "recorder_runtime",
          errorType: "MediaRecorderError",
          sanitizedErrorMessage: recorderError,
          stateBeforeRecording: activeTurnStateBeforeRecordingRef.current,
          stateAtFailure: state.status,
          stateAfterCleanup: "idle",
          recorderStatusBefore: recorderStatus,
          recorderStatusAtFailure: "error",
          recorderStatusAfterCleanup: "idle",
          realtimeManagerStateBefore: realtimeManagerRef.current?.getState() ?? null,
          realtimeManagerStateAtFailure: realtimeManagerRef.current?.getState() ?? null,
          realtimeManagerStateAfterCleanup: "idle",
          endpoint: null,
          httpStatus: failure.httpStatus,
          apiErrorCode: failure.apiErrorCode,
          failureCategory: failure.category,
          retryable: failure.retryable,
          recoveryAction: "reset_to_idle",
          recoverySucceeded: true,
          audioBlobAvailable: false,
          authCheckAttempted: false,
          authCheckSucceeded: null,
          authFailureType: failure.authFailureType,
        },
      ]);
      enqueueTechnicalEvent({
        turnId,
        failure,
        diagnosticEvent: recorderEvent,
        errorStage: "recorder_runtime",
        recoveryAction: "reset_to_idle",
        recoverySucceeded: true,
      });
      if (consent && !speechAudioEligibleForTurn(consent)) {
        audioBlobByTurnRef.current.delete(turnId);
      }
    }
    resetRecoverableResources();
    dispatch({
      type: "RECORDING_FAILED",
      message: recorderError,
      category: failure.category,
      healthStatus: failure.healthStatus,
    });
    activeTurnPerformanceRef.current = null;
    activeTurnCreatedAtRef.current = null;
    activeTurnIdRef.current = null;
    activeTurnStateBeforeRecordingRef.current = null;
  }, [
    enqueueTechnicalEvent,
    finalizeTurnConsent,
    getRecorderSnapshot,
    recorderError,
    recorderStatus,
    rememberDiagnosticEvent,
    resetRecoverableResources,
    speechSpeed,
    state.mode,
    state.status,
  ]);

  useEffect(() => {
    const entryId = pendingTranslationVisibleEntryIdRef.current;
    if (!entryId) return;
    const entry = state.entries.find((candidate) => candidate.id === entryId);
    const performance = turnPerformanceByEntryRef.current.get(entryId);
    if (!entry || !performance) return;

    pendingTranslationVisibleEntryIdRef.current = null;
    updateEntryDiagnostics(
      entry,
      performance.markTranslationVisible(),
      "translationVisible",
    );
    const recovery = diagnosticEventsByTurnRef.current.get(entry.id)?.at(-1);
    enqueueTechnicalEvent({
      turnId: entry.id,
      entry: {
        ...entry,
        diagnostics: {
          ...entry.diagnostics,
          ...performance.getDiagnostics(),
        } as TranslationDiagnostics,
      },
      failure: null,
      diagnosticEvent: recovery ?? null,
      recoveryAction: recovery?.recoveryAction ?? "none",
      recoverySucceeded: recovery?.recoverySucceeded ?? null,
    });
  }, [enqueueTechnicalEvent, state.entries, updateEntryDiagnostics]);

  useEffect(() => {
    if (
      state.status !== "idle" ||
      playbackInFlightRef.current ||
      recordingStartInFlightRef.current ||
      translationInFlightRef.current
    ) return;
    deferredBenchmarkQueueRef.current.flush();
  }, [state.status]);

  useEffect(() => {
    const handlePageHide = () => {
      recordingStartGenerationRef.current += 1;
      recordingStartInFlightRef.current = false;
      const activeStart = recordingStartTrackerRef.current.getActiveAttempt();
      if (activeStart) {
        recordingStartTrackerRef.current.mark(
          activeStart.attemptId,
          "cleanup_completed",
          recordingStartSnapshot(),
        );
        recordingStartTrackerRef.current.complete(
          activeStart.attemptId,
          "aborted",
          recordingStartSnapshot(),
        );
        void persistPreTurnDiagnosticSnapshot();
      }
      const wasProcessing = translationInFlightRef.current;
      const pendingWrite = pendingRecordingWriteRef.current;
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
      translationInFlightRef.current = false;
      pendingRecordingWriteRef.current = undefined;
      pendingProcessingTurnIdsRef.current.clear();
      activeTurnIdRef.current = null;
      if (audioMonitorTimerRef.current !== null) clearTimeout(audioMonitorTimerRef.current);
      audioMonitorTimerRef.current = null;
      setCanDiscardProcessing(false);
      dispatch({ type: "DISCARD_RECORDING" });
      if (wasProcessing) {
        const store = pendingAudioStoreRef.current;
        void Promise.resolve(pendingWrite)
          .catch(() => undefined)
          .then(() => store?.list())
          .then((recordings) => {
            if (recordings && mountedRef.current) {
              setPendingAudio((current) => [
                ...current,
                ...recordings.filter((recording) => !current.some((item) => item.turnId === recording.turnId)),
              ]);
            }
          }).catch(() => undefined);
      }
      sameAudioBenchmarkRunnerRef.current.reset();
      safeSttModelBenchmarkRunnerRef.current.reset();
      abortPendingAcquisition();
      stopPlayback();
      realtimeManagerRef.current?.close("classic_page_hide");
      realtimeManagerRef.current = null;
      activeRealtimeTurnRef.current = null;
      activeTurnPerformanceRef.current = null;
      audioQualityMonitorRef.current?.stop();
      audioQualityMonitorRef.current = null;
      disposeRecorder();
      playbackRunIdRef.current += 1;
      playbackInFlightRef.current = false;
      playbackResumeInFlightRef.current = false;
      setPlaybackReady(false);
      dispatch({ type: "PLAYBACK_FINISHED" });
    };
    window.addEventListener("pagehide", handlePageHide);
    return () => window.removeEventListener("pagehide", handlePageHide);
    // The pagehide handler intentionally snapshots the latest refs without
    // re-registering for every render of the report builder.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abortPendingAcquisition, disposeRecorder, stopPlayback]);
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (!document.hidden) return;
      // getUserMedia cannot be cancelled portably. Invalidating the attempt is
      // enough; a late result is stopped by the recorder generation guard.
      abortPendingAcquisition();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [abortPendingAcquisition]);
  useLayoutEffect(() => {
    const sameAudioRunner = sameAudioBenchmarkRunnerRef.current;
    const modelRunner = safeSttModelBenchmarkRunnerRef.current;
    mountedRef.current = true;
    feedbackOwnerIdRef.current = initialFeedbackOwnerId;
    feedbackOwnerGenerationRef.current++;
    return () => {
      mountedRef.current = false;
      feedbackOwnerIdRef.current = null;
      requestAbortRef.current?.abort();
      requestAbortRef.current = null;
      stopPendingAudioRef.current?.();
      stopPlayback();
      realtimeManagerRef.current?.close("classic_unmount");
      realtimeManagerRef.current = null;
      activeRealtimeTurnRef.current = null;
      activeTurnPerformanceRef.current = null;
      disposeRecorder();
      if (audioMonitorTimerRef.current !== null) clearTimeout(audioMonitorTimerRef.current);
      audioMonitorTimerRef.current = null;
      audioQualityMonitorRef.current?.stop();
      audioQualityMonitorRef.current = null;
      sameAudioRunner.reset();
      modelRunner.reset();
    };
  }, [disposeRecorder, initialFeedbackOwnerId, stopPlayback]);

  useEffect(() => {
    if (state.status === "idle" && restoreRecordingFocusRef.current) {
      restoreRecordingFocusRef.current = false;
      startRecordingButtonRef.current?.focus({ preventScroll: true });
    }
  }, [state.status]);

  const recorderBusy =
    recorderStatus === "starting" || recorderStatus === "stopping";
  const controlsLocked = state.status !== "idle" || recorderBusy;
  const feedbackEntry = feedbackEntryId
    ? state.entries.find((entry) => entry.id === feedbackEntryId) ?? null
    : null;
  const failedPostConversationReviewCandidateIds = failedSpeechReviewTurnIds
    .filter((turnId) => qualityByTurnRef.current.has(turnId))
    .slice(0, MAX_POST_CONVERSATION_REVIEW_CANDIDATES);
  const postConversationReviewCandidateList =
    selectPostConversationReviewCandidates({
        entries: state.entries,
        diagnosticEventsByTurn: diagnosticEventsByTurnRef.current,
        feedbackByTurn: feedbackByTurnRef.current,
        qualityByTurn: qualityByTurnRef.current,
        maxCandidates: Math.max(
          0,
          MAX_POST_CONVERSATION_REVIEW_CANDIDATES -
            failedPostConversationReviewCandidateIds.length,
        ),
      });
  const postConversationReviewCandidateCount =
    failedPostConversationReviewCandidateIds.length +
    postConversationReviewCandidateList.length;
  const postConversationReviewCandidateTurnIds = Array.from(new Set([
    ...failedPostConversationReviewCandidateIds,
    ...postConversationReviewCandidateList,
  ]));
  const postConversationReviewPendingCount =
    countPendingPostConversationReviewCandidates(
      postConversationReviewCandidateTurnIds,
      qualityByTurnRef.current,
    );
  const postConversationReviewReviewedCount =
    countReviewedPostConversationReviewCandidates(
      postConversationReviewCandidateTurnIds,
      qualityByTurnRef.current,
    );
  const postConversationReviewCandidateIds = postConversationReviewOpen
    ? new Set(postConversationReviewCandidateTurnIds)
    : new Set<string>();

  function recordingStartSnapshot(): RecordingStartRecorderSnapshot {
    return {
      recorderStatus: getRecorderSnapshot().status,
      microphoneAcquisitionState: getMicrophoneAcquisitionState(),
      hasPendingAcquisition: hasPendingAcquisition(),
      recordingStartInFlight: recordingStartInFlightRef.current,
      captureGeneration: getCaptureDiagnostics()?.captureGeneration ?? null,
    };
  }

  function markRecordingStartAttempt(
    attemptId: string,
    phase: RecordingStartPhase,
    persist = true,
  ) {
    recordingStartTrackerRef.current.mark(
      attemptId,
      phase,
      recordingStartSnapshot(),
    );
    if (persist) void persistPreTurnDiagnosticSnapshot();
  }

  async function persistPreTurnDiagnosticSnapshot() {
    const store = incidentStoreRef.current;
    if (!store) return;
    const privacyEpoch = evidenceEpoch();
    if (!privacyEpoch) return;
    const raw = buildCurrentReport();
    const report = projectTranslatorDiagnosticReport(raw);
    const { sessionId, reportId } = raw;
    if (!sessionId) return;
    preTurnPersistenceChainRef.current = preTurnPersistenceChainRef.current
      .catch(() => undefined)
      .then(async () => {
        if (!isCurrentOwner() || sessionIdRef.current !== sessionId || reportIdRef.current !== reportId) return;
        await store.save({
          sessionId,
          reportId,
          createdAt: new Date().toISOString(),
          turnCount: report.turns.length,
          report,
          privacyEpoch,
          audio: [],
        }, () => isCurrentOwner() && sessionIdRef.current === sessionId && reportIdRef.current === reportId);
      })
      .catch(() => undefined);
    await preTurnPersistenceChainRef.current;
  }

  async function handleStartRecording(mode: TranslationMode = state.mode) {
    if (!isCurrentOwner()) return;
    if (activeTurnIdRef.current || translationInFlightRef.current ||
        recordingStartInFlightRef.current) return;
    if (
      state.status !== "idle" &&
      state.status !== "preparing" &&
      state.status !== "playing" &&
      state.status !== "paused"
    ) {
      return;
    }
    recordingStartInFlightRef.current = true;
    activeTurnModeRef.current = mode;
    stopPendingAudioRef.current?.();
    const operationGeneration = ++recordingStartGenerationRef.current;
    const attemptId = recordingStartTrackerRef.current.begin(
      recordingStartSnapshot(),
    );
    markRecordingStartAttempt(attemptId, "start_operation_started");
    const stateBeforeRecording = state.status;
    activeTurnStateBeforeRecordingRef.current = stateBeforeRecording;
    if (
      state.status === "preparing" ||
      state.status === "playing" ||
      state.status === "paused"
    ) {
      handleStopPlayback("aborted");
    }
    dispatch({ type: "OPEN_MICROPHONE" });
    if (state.autoPlay) preparePlaybackForUserGesture();
    setSpeechFeedback(null);
    activeTurnCreatedAtRef.current = new Date().toISOString();
    activeTurnIdRef.current =
      globalThis.crypto?.randomUUID?.() ?? `turn-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const turnId = activeTurnIdRef.current;
    const localPrivacy = readDiagnosticPrivacy();
    if (localPrivacy.diagnosticsSharingEnabled) telemetryEpochByTurnRef.current.set(turnId, localPrivacy.telemetryEpoch);
    if (localPrivacy.speechSampleSharingEnabled && evidenceEpoch()) evidenceEpochByTurnRef.current.set(turnId, evidenceEpoch());
    consentByTurnRef.current.set(turnId, {
      consentAtRecordingStart: snapshotTranslatorConsent(
        { ...localPrivacy, speechSampleSharingEnabled: evidenceEpochByTurnRef.current.has(turnId) },
      ),
      consentAtTurnFinalization: null,
    });
    const turnPerformance = new TranslatorTurnPerformance({
      recordButtonClicked: performance.now(),
    });
    activeTurnPerformanceRef.current = turnPerformance;
    const realtimeManager = getRealtimeManager();
    let realtimeTurn: ClassicRealtimeTurnHandle | null = null;
    let stream: MediaStream | null = null;
    const assertCurrentOperation = () => {
      if (mountedRef.current && isCurrentOwner() && activeTurnIdRef.current === turnId) {
        if (recordingStartGenerationRef.current === operationGeneration) return;
        recordingStartTrackerRef.current.markLateCompletion(attemptId, recordingStartSnapshot());
      }
      throw new DOMException("Recording start aborted", "AbortError");
    };
    try {
      const startOperation = (async () => {
        turnPerformance.markGetUserMediaStarted();
        const acquisition = acquireMicrophone();
        markRecordingStartAttempt(attemptId, "microphone_acquisition_requested");
        stream = await acquisition;
        assertCurrentOperation();
        markRecordingStartAttempt(attemptId, "microphone_acquired");
        turnPerformance.markGetUserMediaReady();
        markRecordingStartAttempt(attemptId, "recorder_prepare_started");
        stream = await prepareRecording(stream);
        assertCurrentOperation();
        markRecordingStartAttempt(attemptId, "recorder_prepared");
        turnPerformance.markMediaRecorderPrepared();
        const captureDiagnostics = getCaptureDiagnostics();
        if (captureDiagnostics) turnPerformance.setCaptureDiagnostics(captureDiagnostics);
        const sourceLanguage = getTranslationRequestDirection(mode).sourceLanguage;
        const directedLanguage = directedRealtime && sourceLanguage !== "auto" ? sourceLanguage : undefined;
        realtimeTurn = realtimeManager.prepareTurn(
          stream,
          () => turnPerformance.markFirstTranscriptDelta(),
          directedRealtime ? !directedLanguage : dualSpeaker,
          directedLanguage,
        );
        activeRealtimeTurnRef.current = realtimeTurn;
        if (directedLanguage && realtimeTurn.fallbackReason !== "realtime_disabled") {
          turnPerformance.markRealtimeSetupStarted();
          await realtimeManager.prepareDirectedConnection(realtimeTurn, captureDiagnostics?.captureGeneration ?? 0);
          assertCurrentOperation();
          if (realtimeTurn.realtimeTransportReady) turnPerformance.markRealtimeConnectionReady();
        }
        turnPerformance.markTranscriptionPathDecision(realtimeTurn);
        markRecordingStartAttempt(attemptId, "recording_start_called");
        await startPreparedRecording();
        assertCurrentOperation();
        turnPerformance.markRecordingStarted();
        if (directedLanguage) {
          // Keep the opening state until the sender has been enabled or closed
          // for upload fallback. The complete local recording already exists.
          await realtimeManager.recordingStarted(realtimeTurn, stream, captureDiagnostics?.captureGeneration ?? 0);
          assertCurrentOperation();
        }
        dispatch({ type: "START_RECORDING" });
        markRecordingStartAttempt(attemptId, "recording_started");
        return captureDiagnostics;
      })();
      const captureDiagnostics = await withRecordingStartOperationWatchdog(
        startOperation,
        {
          onTimeout: () => {
            if (recordingStartGenerationRef.current !== operationGeneration) return;
            recordingStartGenerationRef.current += 1;
            recordingStartInFlightRef.current = false;
            abortPendingAcquisition();
            disposeRecorder();
          },
        },
      );
      assertCurrentOperation();
      recordingStartTrackerRef.current.complete(
        attemptId,
        "recording_started",
        { ...recordingStartSnapshot(), recordingStartInFlight: false },
      );
      const incidentStore = incidentStoreRef.current;
      const sessionId = sessionIdRef.current;
      if (incidentStore && failedReportTurns.length === 0 && state.entries.length === 0) {
        preTurnPersistenceChainRef.current = preTurnPersistenceChainRef.current
          .catch(() => undefined)
          .then(async () => {
            if (isCurrentOwner() && sessionIdRef.current === sessionId) await incidentStore.remove(sessionId);
          })
          .catch(() => undefined);
      }
      const startedStream = stream as MediaStream | null;
      const startedRealtimeTurn = realtimeTurn as ClassicRealtimeTurnHandle | null;
      if (!startedStream || !startedRealtimeTurn) {
        throw new Error("recording_start_incomplete");
      }
      markRecordingStartAttempt(attemptId, "realtime_rebind_started", false);
      await realtimeManager.recordingStarted(
        startedRealtimeTurn,
        startedStream,
        captureDiagnostics?.captureGeneration ?? 0,
      );
      if (translationInFlightRef.current) return;
      assertCurrentOperation();
      markRecordingStartAttempt(attemptId, "realtime_rebind_completed", false);
      turnPerformance.setCaptureDiagnostics({
        realtimeTransportReady: startedRealtimeTurn.realtimeTransportReady,
        realtimeInputTrackGeneration: startedRealtimeTurn.realtimeInputTrackGeneration,
      });
      const recordingConsent = consentByTurnRef.current.get(
        activeTurnIdRef.current ?? "",
      )?.consentAtRecordingStart;
      if (
        recordingConsent?.internalSpeechDiagnosticsEnabled ||
        recordingConsent?.speechSampleSharingEnabled
      ) {
        const monitor = new TranslatorAudioQualityMonitor();
        audioQualityMonitorRef.current = monitor;
        const monitoringTurnId = activeTurnIdRef.current;
        audioMonitorTimerRef.current = setTimeout(() => {
          audioMonitorTimerRef.current = null;
          if (
            audioQualityMonitorRef.current === monitor &&
            activeTurnIdRef.current === monitoringTurnId
          ) {
            monitor.start(startedStream);
          }
        }, 0);
      }
    } catch (error) {
      if (!mountedRef.current || activeTurnIdRef.current !== turnId ||
          translationInFlightRef.current) return;
      audioQualityMonitorRef.current?.stop();
      audioQualityMonitorRef.current = null;
      const activeRealtimeTurn = activeRealtimeTurnRef.current;
      if (activeRealtimeTurn) {
        void realtimeManager.abortTurn(activeRealtimeTurn)
          .catch(() => reportRecordingCleanupError("realtime"));
      }
      activeRealtimeTurnRef.current = null;
      const operationTimedOut = error instanceof RecordingStartOperationTimeoutError;
      const startOutcome = recordingStartOutcomeForError(error);
      const failure = classifyTranslatorFailure(error, "recording_setup");
      const failureCategory = operationTimedOut ? "RECORDER" : failure.category;
      turnPerformance.setCaptureDiagnostics({
        ...(getCaptureDiagnostics() ?? {}),
        capturePathOutcome:
          failure.apiErrorCode === "microphone_acquisition_timeout"
            ? "microphone_acquisition_timeout"
            : "recording_failed",
      });
      const message = operationTimedOut
        ? "Das Mikrofon konnte nicht geöffnet werden."
        : failureCategory === "RECORDER"
        ? getAudioRecorderErrorMessage(error)
        : failure.message;
      if (startOutcome === "timeout") {
        markRecordingStartAttempt(attemptId, "timeout");
      }
      resetRecoverableResources();
      disposeRecorder();
      markRecordingStartAttempt(attemptId, "cleanup_completed");
      recordingStartTrackerRef.current.complete(
        attemptId,
        startOutcome,
        recordingStartSnapshot(),
      );
      void persistPreTurnDiagnosticSnapshot();
      dispatch({
        type: "RECORDING_FAILED",
        message,
        category: failureCategory,
        healthStatus: operationTimedOut ? "degraded" : failure.healthStatus,
        authRequired: failureCategory === "AUTH",
      });
      const abandonedTurnId = activeTurnIdRef.current;
      if (abandonedTurnId) consentByTurnRef.current.delete(abandonedTurnId);
      activeTurnPerformanceRef.current = null;
      activeTurnCreatedAtRef.current = null;
      activeTurnIdRef.current = null;
      activeTurnStateBeforeRecordingRef.current = null;
    } finally {
      if (recordingStartGenerationRef.current === operationGeneration) {
        recordingStartInFlightRef.current = false;
      }
    }
  }

  async function handlePlayback(
    entry: TranslationEntry,
    automatic: boolean,
  ) {
    if (!isCurrentOwner()) return;
    const updatePlaybackDiagnostics = (
      target: TranslationEntry, diagnostics: Partial<TranslationDiagnostics>, phase: string,
    ) => {
      // Only the original automatic attempt contributes to turn latency.
      const snapshot = automatic ? {
        ...latestDiagnosticsByEntryRef.current.get(target.id)?.initialAutoplayDiagnostics,
        ...diagnostics,
      } : undefined;
      updateEntryDiagnostics(target, {
        ...diagnostics,
        ...(snapshot ? { initialAutoplayDiagnostics: snapshot } : {}),
      }, phase);
    };

    const decisionAt = new Date().toISOString();
    if (automatic) {
      if (!ttsAttemptRegistryRef.current.claimAutoplay(entry.id)) {
        updateEntryDiagnostics(entry, {
          ttsSkipReason: "duplicate_autoplay_suppressed",
        }, "ttsDuplicateAutoplaySuppressed");
        return;
      }
    }
    if (playbackInFlightRef.current) {
      if (automatic) ttsAttemptRegistryRef.current.releaseAutoplay(entry.id);
      updatePlaybackDiagnostics(entry, {
        ttsDecisionAt: decisionAt,
        ttsRequested: false,
        ttsRequestReason: "none",
        ttsGenerationOutcome: "not_requested",
        ttsPlaybackOutcome: "not_attempted",
        ttsOutcome: "not_requested",
        ttsSkipReason: "playback_operation_in_flight",
      }, "ttsSkippedWhilePlaybackBusy");
      return;
    }
    const processingAttemptId = processingAttemptsRef.current.findLast((attempt) =>
      attempt.turnId === entry.id && attempt.outcome === "success")?.attemptId ?? null;
    const evidenceSessionId = sessionIdRef.current;
    const evidenceAllowed = () => sessionIdRef.current === evidenceSessionId && isEvidenceTurn(entry.id);
    const evidenceObserver: SpeechEvidenceObserver | undefined = evidenceAllowed() ? (event) => {
      if (!evidenceAllowed()) return;
      const remaining = MAX_DIAGNOSTIC_AUDIO_BYTES -
        Array.from(audioBlobByTurnRef.current.values()).reduce((size, blob) => size + blob.size, 0);
      const recorded = speechEvidenceRef.current.record(entry.id, processingAttemptId, speechSpeed, event, remaining,
        evidenceAllowed, () => { setSpeechEvidenceRevision((revision) => revision + 1); });
      if (recorded && ["completed", "stopped", "aborted", "error"].includes(event.kind)) {
        setSpeechEvidenceRevision((revision) => revision + 1);
      }
    } : undefined;
    const runId = playbackRunIdRef.current + 1;
    const attemptId = `${entry.id}:${runId}`;
    playbackRunIdRef.current = runId;
    playbackInFlightRef.current = true;
    let speechRequestStarted = false;
    let speechReady = hasCachedTranslation(entry, speechSpeed);
    let playbackStarted = false;
    let segmentedUsed = false;
    setPlaybackReady(false);
    setSpeechFeedback(null);
    updatePlaybackDiagnostics(entry, {
      ttsDecisionAt: decisionAt,
      ttsRequested: true,
      ttsRequestReason: automatic ? "autoplay" : "manual_play",
      ttsRequestedAt: decisionAt,
      ...(speechReady ? {
        ttsGenerationOutcome: "success" as const,
        ttsOutcome: "success" as const,
      } : {
        ttsGenerationOutcome: "request_started" as const,
        ttsOutcome: "request_started" as const,
      }),
      ttsPlaybackOutcome: "not_attempted",
      ttsPlaybackAttemptId: attemptId,
      ttsSkipReason: null,
    }, speechReady ? "ttsCachedPlaybackRequested" : "ttsRequested");
    if (!automatic) {
      dispatch({ type: "START_PLAYBACK", entryId: entry.id });
    }

    try {
      if (qaNextFailure === "tts" && INTERNAL_TRANSLATOR_QA_ENABLED) {
        setQaNextFailure(null);
        throw new TranslatorOperationError({
          category: "TTS", message: "Simulierter TTS-Fehler", healthStatus: "degraded",
          httpStatus: 503, apiErrorCode: "qa_tts_503", retryable: true,
          retryAfterMs: null, authFailureType: null,
        });
      }
      await playTranslation(
        entry,
        speechSpeed,
        automatic,
        (diagnostics) => {
          speechReady = true;
          updatePlaybackDiagnostics(
            entry,
            {
              ...diagnostics,
              ttsSpeed: speechSpeed,
              ttsGenerationCompletedAt: new Date().toISOString(),
              ttsGenerationOutcome: "success",
              ttsOutcome: "success",
            },
            "ttsGenerated",
          );
        },
        () => {
          speechRequestStarted = true;
          const performance = automatic ? turnPerformanceByEntryRef.current.get(entry.id) : undefined;
          performance?.markTtsRequestStarted();
          updatePlaybackDiagnostics(entry, {
            ...(performance?.getDiagnostics() ?? {}),
            ttsGenerationOutcome: "request_started",
            ttsOutcome: "request_started",
          }, "ttsClientRequestStarted");
        },
        () => {
          speechReady = true;
          const performance = automatic ? turnPerformanceByEntryRef.current.get(entry.id) : undefined;
          updatePlaybackDiagnostics(
            entry,
            {
              ...(performance?.markTtsReady() ?? {}),
              ttsGenerationOutcome: "success",
              ttsOutcome: "success",
            },
            "ttsReady",
          );
        },
        () => {
          if (mountedRef.current && playbackRunIdRef.current === runId) {
            playbackStarted = true;
            setPlaybackReady(true);
            dispatch({ type: "PLAYBACK_STARTED" });
            const performance = automatic ? turnPerformanceByEntryRef.current.get(entry.id) : undefined;
            updatePlaybackDiagnostics(
              entry,
              {
                ...(performance?.markPlaybackStarted() ?? {}),
                ttsSpeed: speechSpeed,
                ttsPlaybackStartedAt: new Date().toISOString(),
                ttsPlaybackOutcome: "started",
                ...(automatic ? { autoplayBlocked: false } : {}),
              },
              "playbackStarted",
            );
          }
        },
        (position) => {
          const performance = automatic ? turnPerformanceByEntryRef.current.get(entry.id) : undefined;
          if (mountedRef.current && playbackRunIdRef.current === runId) {
            updatePlaybackDiagnostics(
              entry,
              {
                ...(performance?.markPlaybackCompleted() ?? {}),
                ttsPlaybackCompletedAt: new Date().toISOString(),
                ttsPlaybackOutcome: "completed",
                ttsPlaybackCurrentTimeAtEnd: position.currentTime,
                ttsPlaybackDurationAtEnd: position.duration,
              },
              "playbackCompleted",
            );
          }
        },
        (diagnostics) => {
          updatePlaybackDiagnostics(
            entry,
            {
              ...diagnostics,
              ...(typeof diagnostics.ttsOpenAiTotalMs === "number"
                ? { ttsGenerationMs: diagnostics.ttsOpenAiTotalMs }
                : {}),
            },
            "ttsServerDiagnostics",
          );
        },
        () => {
          if (automatic) turnPerformanceByEntryRef.current
            .get(entry.id)
            ?.markTtsAudioPreparationStarted();
        },
        () => {
          const performance = automatic ? turnPerformanceByEntryRef.current.get(entry.id) : undefined;
          if (performance) {
            updatePlaybackDiagnostics(
              entry,
              performance.markTtsAudioPreparationCompleted(),
              "firstPlayableAudio",
            );
          }
        },
        () => {
          const performance = automatic ? turnPerformanceByEntryRef.current.get(entry.id) : undefined;
          performance?.markPlayRequested();
          updatePlaybackDiagnostics(entry, {
            ...(performance?.getDiagnostics() ?? {}),
            ttsPlaybackRequestedAt: new Date().toISOString(),
          }, "ttsPlaybackRequested");
        },
        (identity) => {
          if (mountedRef.current && playbackRunIdRef.current === runId) {
            updatePlaybackDiagnostics(entry, {
              ttsGenerationId: identity.generationId,
              ttsPlaybackAttemptId: identity.playbackAttemptId,
              ttsPlaybackFromCache: identity.fromCache,
            }, "ttsPlaybackAttemptPrepared");
          }
        },
        (position) => {
          if (mountedRef.current && playbackRunIdRef.current === runId) {
            updatePlaybackDiagnostics(entry, {
              ttsPlaybackInterruptedAt: new Date().toISOString(),
              ttsPlaybackOutcome: "interrupted",
              ttsPlaybackCurrentTimeAtInterrupt: position.currentTime,
              ttsPlaybackDurationAtInterrupt: position.duration,
            }, "playbackInterrupted");
          }
        },
        (diagnostics) => {
          if (diagnostics.segmentedTtsUsed === true) segmentedUsed = true;
          if (mountedRef.current && playbackRunIdRef.current === runId) {
            updatePlaybackDiagnostics(entry, diagnostics, "segmentedTtsDiagnostics");
          }
        },
        evidenceObserver,
      );
      const latestDiagnostics = latestDiagnosticsByEntryRef.current.get(entry.id);
      const recovery = diagnosticEventsByTurnRef.current.get(entry.id)?.at(-1);
      enqueueTechnicalEvent({
        turnId: entry.id,
        entry: latestDiagnostics ? { ...entry, diagnostics: latestDiagnostics } : entry,
        diagnosticEvent: recovery ?? null,
        recoveryAction: recovery?.recoveryAction ?? "none",
        recoverySucceeded: recovery?.recoverySucceeded ?? null,
      });
    } catch (error) {
      const isCurrentRun = playbackRunIdRef.current === runId;
      const failureDetails = speechFailureDiagnostics(error);
      if (mountedRef.current && isCurrentRun && failureDetails) {
        updatePlaybackDiagnostics(entry, { ttsFailureDiagnostics: failureDetails }, "ttsFailureEvidence");
      }
      if (isSpeechAbortError(error)) {
        if (mountedRef.current) {
          updatePlaybackDiagnostics(entry, {
            ttsGenerationOutcome: playbackStarted ? (speechReady ? "success" : "aborted") : isCurrentRun ? "aborted" : "stale_result",
            ttsOutcome: playbackStarted ? (speechReady ? "success" : "aborted") : isCurrentRun ? "aborted" : "stale_result",
            ttsSkipReason: playbackStarted ? null : isCurrentRun ? "playback_aborted" : "stale_playback_result",
          }, playbackStarted ? "ttsInterruptedAfterStart" : isCurrentRun ? "ttsAborted" : "ttsStaleResult");
        }
      } else if (mountedRef.current && isCurrentRun) {
        const failure = getTranslatorSpeechFailure(error, automatic, speechReady);
        setSpeechFeedback(failure);
        if (failure.kind === "autoplay-blocked") {
          updatePlaybackDiagnostics(
            entry,
            {
              autoplayBlocked: true,
              ttsGenerationOutcome: "success",
              ttsPlaybackOutcome: "blocked",
              ttsOutcome: "success",
              ttsSkipReason: "browser_autoplay_blocked",
            },
            "autoplayBlocked",
          );
        } else {
          const generationFailed = !speechReady && !playbackStarted;
          updatePlaybackDiagnostics(entry, {
            ttsGenerationOutcome: !speechReady ? "request_failed" : "success",
            ttsPlaybackOutcome: generationFailed ? "not_attempted" : "failed",
            ttsOutcome: !speechReady ? "request_failed" : "playback_failed",
            ttsSkipReason: segmentedUsed && playbackStarted
              ? "segmented_segment2_failed"
              : generationFailed
              ? (speechRequestStarted ? "speech_request_failed" : "speech_player_unavailable")
              : "browser_playback_failed",
          }, generationFailed ? "ttsRequestFailed" : "ttsPlaybackFailed");
          const technicalFailure = classifyTranslatorFailure(error, "tts");
          const qaScenarioId = technicalFailure.apiErrorCode?.startsWith("qa_")
            ? technicalFailure.apiErrorCode
            : null;
          if (ttsAttemptRegistryRef.current.claimFailureEvent(attemptId)) {
            const ttsEvent = rememberDiagnosticEvent(
              entry.id,
              technicalFailure,
              generationFailed ? "tts_generation" : "tts_playback",
              "degradation",
              "keep_translation_without_tts",
              true,
              qaScenarioId || !generationFailed ? null : "/api/translator/speech",
              qaScenarioId,
            );
            enqueueTechnicalEvent({
              turnId: entry.id,
              entry,
              failure: technicalFailure,
              diagnosticEvent: ttsEvent,
              errorStage: generationFailed ? "tts_generation" : "tts_playback",
              recoveryAction: "keep_translation_without_tts",
              recoverySucceeded: true,
            });
          }
          dispatch({
            type: "SET_HEALTH",
            healthStatus: qaScenarioId ? "healthy" : technicalFailure.healthStatus,
          });
        }
      }
    } finally {
      if (playbackRunIdRef.current === runId) {
        playbackInFlightRef.current = false;
        if (mountedRef.current) {
          setPlaybackReady(false);
          dispatch({ type: "PLAYBACK_FINISHED" });
        }
      }
    }
  }

  function handlePausePlayback() {
    if (state.status !== "playing" || !playbackReady) return;
    if (pausePlayback()) dispatch({ type: "PAUSE_PLAYBACK" });
  }

  function handleResumePlayback() {
    if (state.status !== "paused" || playbackResumeInFlightRef.current) return;
    const runId = playbackRunIdRef.current;
    playbackResumeInFlightRef.current = true;
    void resumePlayback()
      .then(() => {
        if (mountedRef.current && playbackRunIdRef.current === runId) {
          dispatch({ type: "PLAYBACK_STARTED" });
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (playbackRunIdRef.current === runId) {
          playbackResumeInFlightRef.current = false;
        }
      });
  }

  function handleStopPlayback(reason?: "aborted" | React.MouseEvent) {
    // Stop first so the active attempt can record its intentional interruption.
    // Only then invalidate its callbacks for the next playback generation.
    stopPlayback(reason === "aborted" ? "aborted" : "stopped");
    playbackRunIdRef.current += 1;
    playbackInFlightRef.current = false;
    playbackResumeInFlightRef.current = false;
    setPlaybackReady(false);
    dispatch({ type: "PLAYBACK_FINISHED" });
  }

  function handleDiscardRecording() {
    const turnId = activeTurnIdRef.current;
    const phase = state.status;
    if (!turnId || (phase !== "starting" && phase !== "recording" && phase !== "processing")) return;

    activeTurnIdRef.current = null;
    recordingStartGenerationRef.current += 1;
    recordingStartInFlightRef.current = false;
    translationInFlightRef.current = false;
    requestAbortRef.current?.abort();
    requestAbortRef.current = null;
    const realtimeTurn = activeRealtimeTurnRef.current;
    activeRealtimeTurnRef.current = null;
    const pendingWrite = pendingRecordingWriteRef.current;
    pendingRecordingWriteRef.current = undefined;

    recordingLifecycleEventsRef.current.push({
      event: "recording_discarded",
      at: new Date().toISOString(),
      phase,
    });
    discardRecording();
    if (realtimeTurn) {
      void realtimeManagerRef.current?.abortTurn(realtimeTurn)
        .catch(() => reportRecordingCleanupError("realtime"));
    }
    if (audioMonitorTimerRef.current !== null) clearTimeout(audioMonitorTimerRef.current);
    audioMonitorTimerRef.current = null;
    try {
      audioQualityMonitorRef.current?.stop(() => reportRecordingCleanupError("audio_monitor"));
    } catch {
      reportRecordingCleanupError("audio_monitor");
    }
    audioQualityMonitorRef.current = null;

    const startAttempt = recordingStartTrackerRef.current.getActiveAttempt();
    if (startAttempt) {
      recordingStartTrackerRef.current.complete(startAttempt.attemptId, "discarded", recordingStartSnapshot());
    }
    consentByTurnRef.current.delete(turnId);
    sttRoutingByTurnRef.current.delete(turnId);
    diagnosticEventsByTurnRef.current.delete(turnId);
    processingAttemptsRef.current = processingAttemptsRef.current.filter((attempt) => attempt.turnId !== turnId);
    audioCaptureByTurnRef.current.delete(turnId);
    if (pendingWrite) {
      void pendingAudioStoreRef.current?.discard(turnId, pendingWrite)
        .catch(() => reportRecordingCleanupError("pending_audio"));
    }
    pendingAudioPersistedByTurnRef.current.delete(turnId);
    pendingProcessingTurnIdsRef.current.delete(turnId);
    setPendingAudio((current) => current.filter((item) => item.turnId !== turnId));

    activeTurnPerformanceRef.current = null;
    activeTurnCreatedAtRef.current = null;
    activeTurnStateBeforeRecordingRef.current = null;
    setProcessingPhase("translation");
    setCanDiscardProcessing(false);
    restoreRecordingFocusRef.current = true;
    dispatch({ type: "DISCARD_RECORDING" });
  }

  async function handleStopRecording(retryRecording?: PendingTranslatorAudio) {
    if (retryRecording && isPendingTranslatorAudioExpired(retryRecording)) return;
    if (
      ((!retryRecording && (state.status !== "recording" || !activeTurnIdRef.current)) ||
        (retryRecording && (activeTurnIdRef.current || (state.status !== "idle" && state.status !== "error")))) ||
      translationInFlightRef.current ||
      (retryRecording && pendingProcessingTurnIdsRef.current.has(retryRecording.turnId))
    ) return;
    const recorderStatusBeforeStop = recorderStatus;
    const realtimeManagerStateBeforeStop =
      realtimeManagerRef.current?.getState() ?? null;
    const turnPerformance =
      activeTurnPerformanceRef.current ??
      new TranslatorTurnPerformance({ recordingStarted: performance.now() });
    turnPerformance.markRecordingStopped();
    if (retryRecording) turnPerformance.setOriginalRecordingDuration(retryRecording.durationMs);
    const recordingDurationMs = turnPerformance.getDiagnostics().recordingDurationMs ?? null;
    const activeTurnId = retryRecording?.turnId ?? activeTurnIdRef.current;
    if (!activeTurnId || !mountedRef.current || !isCurrentOwner()) return;
    if (audioMonitorTimerRef.current !== null) clearTimeout(audioMonitorTimerRef.current);
    audioMonitorTimerRef.current = null;
    const monitorResult = audioQualityMonitorRef.current?.stop() ?? {
      metadata: { sampleRate: null, channelCount: null },
      metrics: UNAVAILABLE_AUDIO_QUALITY,
    };
    audioQualityMonitorRef.current = null;
    audioCaptureByTurnRef.current.set(activeTurnId, {
      metadata: {
        mimeType: null,
        sizeBytes: null,
        durationMs: turnPerformance.getDiagnostics().recordingDurationMs ?? null,
        sampleRate: monitorResult.metadata.sampleRate,
        channelCount: monitorResult.metadata.channelCount,
      },
      metrics: monitorResult.metrics,
    });
    const turnMode = retryRecording?.mode ?? activeTurnModeRef.current;
    activeTurnModeRef.current = turnMode;
    const direction = retryRecording?.direction ?? getTranslationRequestDirection(turnMode);
    stopPendingAudioRef.current?.();
    translationInFlightRef.current = true;
    const abortController = new AbortController();
    requestAbortRef.current = abortController;
    const isCurrentProcessing = () => mountedRef.current && isCurrentOwner() &&
      requestAbortRef.current === abortController && !abortController.signal.aborted;
    setCanDiscardProcessing(!retryRecording);
    dispatch({ type: retryRecording ? "RETRY_PENDING_AUDIO" : "STOP_AND_TRANSLATE" });
    setProcessingPhase("recognition");
    const audioFinalizationStarted = performance.now();
    const audioBlobResult = retryRecording
      ? Promise.resolve({ ok: true as const, audioBlob: retryRecording.blob })
      : stopRecording().then(
          (audioBlob) => {
            turnPerformance.setCaptureDiagnostics({ audioFinalizationMs: Math.round(performance.now() - audioFinalizationStarted) });
            return { ok: true as const, audioBlob };
          },
          (error: unknown) => ({ ok: false as const, error }),
        );
    const turnAtStop = activeRealtimeTurnRef.current;
    // Gate/commit streaming audio immediately, while saving the local original.
    // Translation still waits for pending-audio persistence below.
    const directedFinalization = turnAtStop?.realtimeLanguage
      ? getRealtimeManager().finishTurn(turnAtStop).then(result => {
          if (result.ok && isCurrentProcessing()) turnPerformance.markTranscriptFinal();
          return { result } as const;
        }, (error: unknown) => ({ error } as const))
      : null;
    let pendingRecording = retryRecording ?? null;
    const originalRecordingId = retryRecording?.originalRecordingId ??
      (retryRecording ? activeTurnId : crypto.randomUUID());
    let lastAttemptId = retryRecording?.lastAttemptId ?? null;
    let currentAttemptId: string | null = null;
    let qualityRescueAttempted = false;
    let authoritativeTranscript: string | null = null;
    let errorStage = "transcription";
    const retryState: { failure: TranslatorFailure | null } = { failure: null };
    let qaRealtimeScenarioId: string | null = null;
    let semanticRescueContext: SemanticRescueContext | null = null;
    let semanticRescueSucceeded = false;
    let qaSemanticScenarioId: string | null = null;
    let finishedRealtimeTurn: ClassicRealtimeTurnHandle | null = null;

    try {
      if (!pendingRecording) {
        const completedRecording = await audioBlobResult;
        if (!isCurrentProcessing()) return;
        if (completedRecording.ok) {
          const now = new Date().toISOString();
          const candidate = {
            turnId: activeTurnId,
            correlationId: `translation-${activeTurnId}`,
            originalRecordingId,
            blob: completedRecording.audioBlob,
            mimeType: completedRecording.audioBlob.type || null,
            createdAt: activeTurnCreatedAtRef.current ?? now,
            durationMs: turnPerformance.getDiagnostics().recordingDurationMs ?? null,
            size: completedRecording.audioBlob.size,
            mode: turnMode,
            direction,
            status: "processing" as const,
            retryAttempt: 0,
            lastErrorCode: null,
          };
          const persistenceStarted = performance.now();
          try {
            const write = pendingAudioStoreRef.current?.save(candidate);
            pendingRecordingWriteRef.current = write;
            const saved = await write;
            if (!isCurrentProcessing()) return;
            pendingRecording = saved ?? {
              ...candidate,
              updatedAt: now,
            };
            pendingAudioPersistedByTurnRef.current.set(activeTurnId, saved !== null);
          } catch {
            if (!isCurrentProcessing()) return;
            // Keep the blob in memory as a last resort; a storage failure must not discard it.
            pendingRecording = { ...candidate, updatedAt: now };
            pendingAudioPersistedByTurnRef.current.set(activeTurnId, false);
          } finally {
            turnPerformance.setCaptureDiagnostics({ pendingAudioPersistenceMs: Math.round(performance.now() - persistenceStarted) });
          }
        }
      }
      if (pendingRecording && retryRecording) {
        pendingProcessingTurnIdsRef.current.add(pendingRecording.turnId);
        try {
          pendingRecording = await updatePersistedPendingAudio(pendingRecording.turnId, {
            status: "processing",
          }) ?? { ...pendingRecording, status: "processing" };
        } catch {
          pendingRecording = { ...pendingRecording, status: "processing" };
        }
        if (!isCurrentProcessing()) return;
        if (isPendingTranslatorAudioExpired(pendingRecording)) throw new Error("pending_audio_expired");
        updatePendingAudio(pendingRecording);
      }
      const realtimeTurn = activeRealtimeTurnRef.current;
      finishedRealtimeTurn = realtimeTurn;
      const finalized = directedFinalization ? await directedFinalization : null;
      if (finalized && "error" in finalized) throw finalized.error;
      let realtimeResult = finalized ? finalized.result : realtimeTurn
        ? await getRealtimeManager().finishTurn(realtimeTurn)
        : {
            ok: false as const,
            fallbackReason:
              "realtime_not_ready_at_recording_start" as const,
          };
      if (!isCurrentProcessing()) return;
      activeRealtimeTurnRef.current = null;
      if (qaNextFailure === "realtime" && INTERNAL_TRANSLATOR_QA_ENABLED) {
        realtimeResult = { ok: false, fallbackReason: "session_error" };
        qaRealtimeScenarioId = "qa_realtime_failure";
        setQaNextFailure(null);
      }
      turnPerformance.setRealtimeSetupDuration(realtimeTurn?.realtimeSetupMs);
      turnPerformance.setCaptureDiagnostics({
        trackRebindStartedAt: realtimeTurn?.trackRebindStartedAt ?? null,
        trackRebindCompletedAt: realtimeTurn?.trackRebindCompletedAt ?? null,
        trackRebindMs: realtimeTurn?.trackRebindMs ?? null,
        trackRebindOutcome: realtimeTurn?.trackRebindOutcome ?? undefined,
        senderHadTrackBeforeRebind:
          realtimeTurn?.senderHadTrackBeforeRebind ?? null,
        connectionStateBeforeRebind:
          realtimeTurn?.connectionStateBeforeRebind ?? null,
        connectionStateAfterRebind:
          realtimeTurn?.connectionStateAfterRebind ?? null,
        realtimeConnectionStateTimeline:
          getRealtimeManager().getConnectionDiagnostics()
            .realtimeConnectionStateTimeline,
      });
      let captureDiagnostics = getCaptureDiagnostics();
      if (captureDiagnostics) {
        turnPerformance.setCaptureDiagnostics({
          ...captureDiagnostics,
          realtimeTransportReady: realtimeTurn?.realtimeTransportReady ?? false,
          realtimeInputTrackGeneration:
            realtimeTurn?.realtimeInputTrackGeneration ?? null,
          realtimeFirstDeltaObserved: realtimeTurn?.firstDeltaSeen ?? false,
          realtimeFinalTranscriptReceived: realtimeResult.ok,
          audioSignalObserved:
            typeof monitorResult.metrics.speechActivityRatio === "number"
              ? monitorResult.metrics.speechActivityRatio > 0
              : null,
        });
      }
      suspendMicrophone();

      let transcriptionMs: number | undefined;
      if (realtimeResult.ok) {
        authoritativeTranscript = realtimeResult.authoritativeTranscript;
        turnPerformance.markTranscriptFinal();
        transcriptionMs = turnPerformance.getRecordingToTranscriptFinalMs();
      }
      if (realtimeResult.ok && transcriptionMs !== undefined) {
        turnPerformance.setTranscriptionOutcome("realtime");
        if (realtimeTurn?.semanticCircuitBreakerProbe) {
          rememberDiagnosticEvent(
            activeTurnId,
            {
              category: "REALTIME",
              message: "Realtime semantic probe started",
              healthStatus: "degraded",
              httpStatus: null,
              apiErrorCode: "realtime_semantic_circuit_breaker_probe",
              retryable: false,
              retryAfterMs: null,
              authFailureType: null,
            },
            "semantic_circuit_breaker",
            "info",
            "none",
            null,
            null,
          );
        }
      } else {
        turnPerformance.setTranscriptionOutcome(
          "audio_upload_fallback",
          realtimeResult.ok
            ? "transcript_not_finalized"
            : realtimeResult.fallbackReason,
        );
      }
      const usedAudioFallback = !(realtimeResult.ok && transcriptionMs !== undefined);
      const initialRoutingDecision: SttRoutingDecision = usedAudioFallback
        ? realtimeTurn?.fallbackReason === "realtime_semantic_circuit_breaker"
          ? "audio_safe_mode_circuit_breaker"
          : realtimeTurn?.fallbackReason === "realtime_disabled"
            ? "audio_safe_mode_feature_flag"
            : realtimeResult.ok === false &&
                realtimeResult.fallbackReason === "connection_lost_during_recording"
              ? "audio_fallback_connection_loss"
            : "audio_fallback_cold"
        : "realtime_primary";
      sttRoutingByTurnRef.current.set(activeTurnId, initialRoutingDecision);
      let completedFallbackAudio: Awaited<typeof audioBlobResult> | null = null;
      if (usedAudioFallback) {
        completedFallbackAudio = await audioBlobResult;
        if (!isCurrentProcessing()) return;
        captureDiagnostics = getCaptureDiagnostics();
        if (captureDiagnostics) {
          turnPerformance.setCaptureDiagnostics(captureDiagnostics);
        }
      }
      setProcessingPhase(usedAudioFallback ? "recognitionTranslation" : "translation");
      turnPerformance.markTranslationRequestStarted();
      const translationCorrelationId = pendingRecording?.correlationId ??
        (activeTurnIdRef.current ? `translation-${activeTurnIdRef.current}` : undefined);
      if (translationCorrelationId) {
        turnPerformance.setCaptureDiagnostics({
          translationRequestCorrelationId: translationCorrelationId,
        });
      }
      errorStage = "translation";
      if (qaNextFailure === "semantic" && INTERNAL_TRANSLATOR_QA_ENABLED) {
        qaSemanticScenarioId = "qa_semantic_unsupported_language";
        setQaNextFailure(null);
      }
      if (
        (qaNextFailure === "translation" || qaNextFailure === "network") &&
        INTERNAL_TRANSLATOR_QA_ENABLED
      ) {
        const simulated = qaNextFailure;
        setQaNextFailure(null);
        throw new TranslatorOperationError({
          category: simulated === "network" ? "NETWORK" : "SERVICE_UNAVAILABLE",
          message: simulated === "network"
            ? "Die Verbindung wurde kurz unterbrochen. Du kannst direkt erneut aufnehmen."
            : "Die Übersetzung konnte gerade nicht erstellt werden. Bitte versuche es erneut.",
          healthStatus: simulated === "network" ? "offline" : "degraded",
          httpStatus: simulated === "network" ? null : 503,
          apiErrorCode: simulated === "network"
            ? "qa_network_disconnect"
            : "qa_translation_503",
          retryable: true,
          retryAfterMs: null, authFailureType: null,
        });
      }
      const requestLanguageDecision = (prompt: Omit<NonNullable<typeof languageConflict>, "choose">) => {
        return new Promise<boolean | null>((resolve, reject) => {
          const signal = abortController.signal;
          signal.throwIfAborted();
          const abort = () => reject(signal.reason);
          signal.addEventListener("abort", abort, { once: true });
          setLanguageConflict({
            ...prompt,
            choose: (value) => {
              signal.removeEventListener("abort", abort);
              resolve(value);
            },
          });
        }).finally(() => { if (mountedRef.current) setLanguageConflict(null); });
      };
      const keepAudioAfterReview = async (languageReviewDiagnostics?: Partial<TranslationDiagnostics>) => {
        if (languageReviewDiagnostics) {
          turnPerformance.markTranslationCompleted();
          finalizeTurnConsent(activeTurnId);
          setFailedReportTurns(current => [...current, {
            turnId: activeTurnId,
            createdAt: activeTurnCreatedAtRef.current ?? new Date().toISOString(),
            mode: turnMode,
            sourceLanguage: direction.sourceLanguage === "auto" ? null : direction.sourceLanguage,
            targetLanguage: direction.targetLanguage === "auto" ? null : direction.targetLanguage,
            diagnostics: { ...languageReviewDiagnostics, ...turnPerformance.getDiagnostics(),
              processingAttemptId: currentAttemptId ?? undefined, autoplayEnabled: false, ttsRequested: false,
              ttsGenerationOutcome: "not_requested", ttsOutcome: "not_requested",
              recoveryAudioRetained: !!pendingRecording && !isPendingTranslatorAudioExpired(pendingRecording) },
            ttsSpeed: speechSpeed,
            errorCode: "language_review_cancelled",
            errorStage: "translation",
            sanitizedErrorMessage: "Sprachprüfung abgebrochen.",
            recoveryAction: pendingRecording ? "retry_pending_audio" : "reset_to_idle",
          }]);
        }
        if (pendingRecording) {
          const saved = await updatePersistedPendingAudio(pendingRecording.turnId, { status: "failed" }).catch(() => null);
          if (!isCurrentProcessing()) return;
          updatePendingAudio(saved ?? { ...pendingRecording, status: "failed" });
        }
        dispatch({ type: "DISCARD_RECORDING" });
      };
      const result = await requestClassicTranslation({
        realtimeResult,
        singleUploadAuto: dualSpeaker && direction.sourceLanguage === "auto",
        transcriptionMs,
        getAudioBlob: async () => {
          const recordedAudio = await audioBlobResult;
          if (!recordedAudio.ok) throw recordedAudio.error;
          return recordedAudio.audioBlob;
        },
        direction,
        signal: abortController.signal,
        correlationId: translationCorrelationId,
        ownerId: initialFeedbackOwnerId,
        onAttemptCompleted: (attempt) => {
          if (!isCurrentProcessing()) return;
          const previousAttemptId = lastAttemptId;
          lastAttemptId = attempt.attemptId;
          currentAttemptId = attempt.attemptId;
          qualityRescueAttempted ||= attempt.phase === "quality_rescue";
          processingAttemptsRef.current.push({
            ...attempt, previousAttemptId, originalRecordingId, turnId: activeTurnId,
            sessionId: sessionIdRef.current, durationMs: recordingDurationMs, direction,
            localAudio: pendingRecording ? {
              sizeBytes: pendingRecording.blob.size, mimeType: pendingRecording.blob.type || null,
            } : null,
          });
        },
        recordedAudioDiagnostics: {
          recordingDurationMs,
          chunkCount: captureDiagnostics?.mediaRecorderChunkCount ?? null,
          totalChunkBytes:
            captureDiagnostics?.mediaRecorderTotalChunkBytes ?? null,
          audioQuality: monitorResult.metrics,
        },
        simulatePrimaryUnsupportedLanguage: qaSemanticScenarioId !== null,
        onSemanticRescueStarted: ({ primaryFailure }) => {
          if (!isCurrentProcessing()) return;
          setProcessingPhase("recognition");
          rememberDiagnosticEvent(
            activeTurnId,
            { ...primaryFailure, category: "TRANSCRIPTION", retryable: false },
            "semantic_rescue",
            "info",
            "none",
            null,
            "/api/translator/translate",
            qaSemanticScenarioId,
          );
        },
        onSemanticRescueSucceeded: (context) => {
          semanticRescueContext = context;
          semanticRescueSucceeded = true;
        },
        onSemanticRescueFailed: (context) => {
          semanticRescueContext = context;
        },
        onResponseCompleted: (now) =>
          turnPerformance.markTranslationClientResponseCompleted(now),
        onRetry: ({ failure }) => {
          retryState.failure = failure;
        },
      }).catch(async (error: unknown) => {
        // Terra may return unknown even when the STT result itself is suitable
        // for a human direction decision. Keep the failed attempt and its STT
        // evidence; never automatically send the original audio again.
        if (!dualSpeaker || direction.sourceLanguage !== "auto" ||
          !(error instanceof TranslatorClientError) || error.failure.apiErrorCode !== "unsupported_language" ||
          !error.recognizedTranscript || !error.autoRecognitionDiagnostics || !error.transcriptionProvenance) throw error;
        const transcript = error.recognizedTranscript;
        const selected = reusableUnknownAutoSource(transcript, error.transcriptAnomaly);
        if (!selected) throw error;
        if (!isCurrentProcessing()) return null;
        setProcessingPhase("translation");
        const decisionStarted = performance.now();
        const alternative = await requestLanguageDecision({
          selected, detected: targetForSource(selected), transcript, autoReview: "terra_unknown",
        });
        if (!isCurrentProcessing()) return null;
        if (alternative === null) {
          await keepAudioAfterReview({ ...error.autoRecognitionDiagnostics,
            languageMismatchDecisionMs: Math.round(performance.now() - decisionStarted) });
          return null;
        }
        const decisionMs = Math.round(performance.now() - decisionStarted);
        const correctionStarted = performance.now();
        const source = alternative ? targetForSource(selected) : selected;
        const corrected = await requestTextTranslation(transcript, {
          sourceLanguage: source, targetLanguage: targetForSource(source),
        }, 0, { signal: abortController.signal, ownerId: initialFeedbackOwnerId, correlationId: translationCorrelationId });
        return {
          ...corrected,
          originalText: transcript,
          diagnostics: {
            ...error.autoRecognitionDiagnostics,
            timeIntegrityStatus: corrected.diagnostics.timeIntegrityStatus,
            timeIntegrityCheckMs: corrected.diagnostics.timeIntegrityCheckMs,
            ...error.transcriptAnomaly,
            transcriptionProvenance: error.transcriptionProvenance,
            autoLanguageDecision: "terra_unknown" as const,
            languageMismatchResolution: alternative ? "alternative" as const : "keep" as const,
            languageMismatchDecisionMs: decisionMs,
            languageMismatchCorrectionMs: Math.round(performance.now() - correctionStarted),
          },
        };
      });
      if (!result || !isCurrentProcessing()) return;
      setProcessingPhase("translation");
      const autoDecision = dualSpeaker && direction.sourceLanguage === "auto"
        ? result.diagnostics.autoLanguageDecision ?? assessClassicAutoLanguage(result) : undefined;
      if (autoDecision) result.diagnostics.autoLanguageDecision = autoDecision;
      const autoReview = autoDecision && autoDecision !== "accepted" ? autoDecision : undefined;
      const detected = dualSpeaker ? getLanguageMismatch(direction.sourceLanguage, result.diagnostics.providerDetectedLanguages, result) : null;
      if ((autoReview && autoReview !== "terra_unknown") || detected) {
        const selected = direction.sourceLanguage === "auto" ? result.sourceLanguage : direction.sourceLanguage;
        const alternativeLanguage = detected ?? targetForSource(selected);
        const decisionStarted = performance.now();
        const alternative = await requestLanguageDecision({
          selected, detected: alternativeLanguage, transcript: result.originalText,
          ...(autoReview ? { autoReview, proposedTranslation: result.translatedText } : {}),
        });
        if (!isCurrentProcessing()) return;
        if (alternative === null || (autoReview && !canReuseAutoTranscript(autoReview))) {
          await keepAudioAfterReview({ ...result.diagnostics,
            languageMismatchDecisionMs: Math.round(performance.now() - decisionStarted) });
          return;
        }
        result.diagnostics.languageMismatchDecisionMs = Math.round(performance.now() - decisionStarted);
        result.diagnostics.languageMismatchResolution = alternative ? "alternative" : "keep";
        if (autoReview ? needsAutoTextCorrection(autoReview, alternative, result.originalText) : alternative) {
          const correctionStarted = performance.now();
          const source = alternative ? alternativeLanguage : selected;
          const corrected = await requestTextTranslation(result.originalText, {
            sourceLanguage: source, targetLanguage: targetForSource(source),
          }, 0, { signal: abortController.signal, ownerId: initialFeedbackOwnerId, correlationId: translationCorrelationId });
          if (!isCurrentProcessing()) return;
          result.diagnostics.languageMismatchCorrectionMs = Math.round(performance.now() - correctionStarted);
          result.sourceLanguage = corrected.sourceLanguage;
          result.targetLanguage = corrected.targetLanguage;
          result.translatedText = corrected.translatedText;
          result.essenceSummary = corrected.essenceSummary;
          result.diagnostics.timeIntegrityStatus = corrected.diagnostics.timeIntegrityStatus;
          result.diagnostics.timeIntegrityCheckMs = corrected.diagnostics.timeIntegrityCheckMs;
        }
      }
      const timeReview = requiresTimeReview(result.diagnostics.timeIntegrityStatus);
      if (timeReview) {
        const decisionStarted = performance.now();
        const decision = await requestLanguageDecision({
          selected: result.sourceLanguage, detected: result.targetLanguage,
          transcript: result.originalText, proposedTranslation: result.translatedText, timeReview: true,
          timeReviewStatus: result.diagnostics.timeIntegrityStatus,
        });
        if (!isCurrentProcessing()) return;
        result.diagnostics.timeIntegrityDecisionMs = Math.round(performance.now() - decisionStarted);
        result.diagnostics.timeIntegrityReviewDecision = decision === null ? "cancelled" : "override";
        if (decision === null) {
          const consent = finalizeTurnConsent(activeTurnId);
          if (consent && createSpeechReviewCandidate({
            turnId: activeTurnId, recognizedTranscript: result.originalText,
            sourceLanguage: result.sourceLanguage,
            transcriptionModel: result.diagnostics.transcriptionModel,
            transcriptionPath: result.diagnostics.transcriptionProvenance?.path === "audio_upload" ? "audio_upload_fallback" : "realtime",
            consent,
          })) {
            setFailedSpeechReviewTurnIds(current => current.includes(activeTurnId) ? current : [...current, activeTurnId]);
          }
          const recordedAudio = await audioBlobResult;
          if (!isCurrentProcessing()) return;
          if (recordedAudio.ok) {
            audioMetadataByTurnRef.current.set(activeTurnId, {
              audioMimeType: recordedAudio.audioBlob.type || null, audioSize: recordedAudio.audioBlob.size,
            });
            if (consent && speechAudioEligibleForTurn(consent)) rememberLocalAudio(activeTurnId, recordedAudio.audioBlob);
          }
          turnPerformance.markTranslationCompleted();
          setFailedReportTurns(current => [...current, {
            turnId: activeTurnId,
            createdAt: activeTurnCreatedAtRef.current ?? new Date().toISOString(),
            mode: turnMode,
            sourceLanguage: result.sourceLanguage,
            targetLanguage: result.targetLanguage,
            diagnostics: { ...result.diagnostics, ...turnPerformance.getDiagnostics(),
              processingAttemptId: currentAttemptId ?? undefined, autoplayEnabled: false, ttsRequested: false, ttsGenerationOutcome: "not_requested",
              ttsPlaybackOutcome: "not_attempted", ttsOutcome: "not_requested", ttsSkipReason: "time_integrity_review",
              recoveryAudioRetained: !!pendingRecording && !isPendingTranslatorAudioExpired(pendingRecording) },
            originalText: result.originalText,
            translatedText: result.translatedText,
            ttsSpeed: speechSpeed,
            errorCode: "time_integrity_review_cancelled",
            errorStage: "translation",
            sanitizedErrorMessage: "Uhrzeitprüfung abgebrochen.",
            recoveryAction: pendingRecording ? "retry_pending_audio" : "reset_to_idle",
          }]);
          await keepAudioAfterReview();
          return;
        }
      }
      const shouldAutoplay = allowAutomaticSpeech(state.autoPlay, Boolean(autoReview), result.diagnostics.timeIntegrityStatus);
      if (qualityRescueAttempted) {
        sttRoutingByTurnRef.current.set(activeTurnId, "audio_rescue_quality");
        turnPerformance.setTranscriptionOutcome("audio_upload_fallback", "stt_transcript_implausible");
        completedFallbackAudio = await audioBlobResult;
        if (!isCurrentProcessing()) return;
      }
      result.diagnostics.sttRoutingDecision ??=
        sttRoutingByTurnRef.current.get(activeTurnId) ?? initialRoutingDecision;
      result.diagnostics.finalTranscript = result.originalText;
      result.diagnostics.finalTranscriptionPath = semanticRescueSucceeded || usedAudioFallback || qualityRescueAttempted
        ? "audio_upload_fallback"
        : "realtime";
      result.diagnostics.finalTranscriptionModel = result.diagnostics.transcriptionModel;
      result.diagnostics.transcriptScriptAnomalyDetected =
        transcriptScriptAnomalyDetected(result.originalText);
      if (completedFallbackAudio?.ok) {
        const capture = audioCaptureByTurnRef.current.get(activeTurnId);
        if (capture) {
          capture.metrics = inferAudioSignalFromSuccessfulTranscription(
            capture.metrics,
          );
          turnPerformance.setCaptureDiagnostics({
            audioSignalObserved: capture.metrics.evidence !== "measured" || capture.metrics.peakDbfs !== null,
            audioSignalEvidence: capture.metrics.evidence,
          });
        }
      }
      if (!semanticRescueSucceeded) {
        result.diagnostics.primaryTranscript = qualityRescueAttempted ? null : realtimeResult.ok
          ? realtimeResult.authoritativeTranscript
          : result.diagnostics.transcriptionFallbackUsed ? null : result.originalText;
        result.diagnostics.primaryTranscriptionPath = usedAudioFallback
          ? "audio_upload_fallback"
          : "realtime";
        result.diagnostics.primaryTranscriptionModel = qualityRescueAttempted
          ? REALTIME_TRANSCRIPTION_MODEL
          : result.diagnostics.transcriptionProvenance?.models[0]?.requestedModel ??
            result.diagnostics.transcriptionModel;
      }
      turnPerformance.markTranslationCompleted();
      if (usedAudioFallback || semanticRescueSucceeded || qualityRescueAttempted) {
        turnPerformance.setFallbackServerTimings(result.diagnostics);
      }
      if (semanticRescueSucceeded) {
        completedFallbackAudio = await audioBlobResult;
        if (!isCurrentProcessing()) return;
        sttRoutingByTurnRef.current.set(activeTurnId, "audio_rescue_semantic_failure");
        turnPerformance.setTranscriptionOutcome(
          "audio_upload_fallback",
          "unsupported_language",
        );
        const semanticOutcome = realtimeTurn
          ? getRealtimeManager().recordSemanticFailure(realtimeTurn, {
              organic: qaSemanticScenarioId === null,
            })
          : { tripped: false, probe: false };
        const context = semanticRescueContext as unknown as SemanticRescueContext;
        const startConsent = consentByTurnRef.current.get(activeTurnId)
          ?.consentAtRecordingStart;
        const allowLocalCandidateContent = Boolean(
          (startConsent?.internalSpeechDiagnosticsEnabled &&
            diagnosticsSettingsRef.current.internalQaModeEnabled) ||
          (startConsent?.qualityContentSharingEnabled &&
            diagnosticsSettingsRef.current.qualityContentSharingEnabled),
        );
        sttComparisonsByTurnRef.current.set(activeTurnId, {
          turnId: activeTurnId,
          createdAt: new Date().toISOString(),
          audioFingerprintSessionLocal: `audio-${activeTurnId}`,
          primary: {
            model: context.primaryModel,
            path: "realtime",
            transcript: allowLocalCandidateContent ? context.primaryTranscript : null,
            transcriptLength: context.primaryTranscript.length,
          },
          rescue: {
            model: context.rescueModel ?? "unknown",
            path: "audio_upload_fallback",
            transcript: allowLocalCandidateContent ? context.rescueTranscript : null,
            transcriptLength: context.rescueTranscript?.length ?? 0,
          },
          didTranscriptChange: context.rescueTranscript === null
            ? null
            : context.primaryTranscript !== context.rescueTranscript,
          finalPath: "audio_rescue_semantic_failure",
          rescueReason: "unsupported_language",
          translationOutcomeBeforeRescue: "unsupported_language",
          translationOutcomeAfterRescue: "success",
          primaryFailureToRescueStartMs: context.primaryFailureToRescueStartMs,
          semanticRescueTotalMs: context.semanticRescueTotalMs,
        });
        const rescueFailure: TranslatorFailure = {
          ...context.primaryFailure,
          category: "TRANSCRIPTION",
          message: "Die Live-Erkennung war unsicher. Die sichere Spracherkennung wurde verwendet.",
          healthStatus: "degraded",
          retryable: false,
        };
        rememberDiagnosticEvent(
          activeTurnId,
          rescueFailure,
          "semantic_translation_validation",
          "degradation",
          "audio_transcription_rescue",
          true,
          "/api/translator/translate",
          qaSemanticScenarioId,
        );
        if (semanticOutcome.tripped) {
          rememberDiagnosticEvent(
            activeTurnId,
            { ...rescueFailure, apiErrorCode: "realtime_semantic_circuit_breaker_activated" },
            "semantic_circuit_breaker",
            "info",
            "audio_upload_fallback",
            true,
            null,
          );
        }
      } else if (realtimeResult.ok && realtimeTurn) {
        const semanticOutcome = getRealtimeManager().recordSemanticSuccess(
          realtimeTurn,
          { organic: qaRealtimeScenarioId === null },
        );
        if (semanticOutcome.recoveredProbe) {
          rememberDiagnosticEvent(
            activeTurnId,
            {
              category: "REALTIME",
              message: "Realtime semantic probe recovered",
              healthStatus: "healthy",
              httpStatus: null,
              apiErrorCode: "realtime_semantic_circuit_breaker_recovered",
              retryable: false,
              retryAfterMs: null,
              authFailureType: null,
            },
            "semantic_circuit_breaker",
            "info",
            "none",
            true,
            null,
          );
        }
      }
      turnPerformance.setCaptureDiagnostics({
        audioBlobSize:
          completedFallbackAudio?.ok === true
            ? completedFallbackAudio.audioBlob.size
            : null,
        capturePathOutcome: semanticRescueSucceeded
          ? "semantic_rescue_success"
          : qualityRescueAttempted ? "quality_rescue_success"
          : usedAudioFallback ? "audio_fallback_success" : "realtime_success",
      });
      const finalizedConsent = finalizeTurnConsent(activeTurnId);
      if (finalizedConsent) {
        createSpeechReviewCandidate({
          turnId: activeTurnId,
          recognizedTranscript: result.originalText,
          sourceLanguage: result.sourceLanguage,
          transcriptionModel: result.diagnostics.transcriptionModel,
          transcriptionPath: usedAudioFallback || semanticRescueSucceeded || qualityRescueAttempted
            ? "audio_upload_fallback"
            : "realtime",
          consent: finalizedConsent,
        });
      }
      const entry = createTranslationEntry(result, {
        id: activeTurnId,
        sourceWasDetected: direction.sourceLanguage === "auto",
        diagnostics: {
          ttsSpeed: speechSpeed,
          autoplayEnabled: shouldAutoplay,
          pendingAudioRetry: Boolean(retryRecording),
          ttsDecisionAt: new Date().toISOString(),
          ttsRequested: shouldAutoplay,
          ttsRequestReason: shouldAutoplay ? "autoplay" : "none",
          ttsGenerationOutcome: shouldAutoplay ? "request_started" : autoReview || timeReview ? "not_requested" : "disabled",
          ttsPlaybackOutcome: "not_attempted",
          ttsOutcome: shouldAutoplay ? "request_started" : autoReview || timeReview ? "not_requested" : "disabled",
          ttsSkipReason: shouldAutoplay ? null : timeReview ? "time_integrity_review" : autoReview ? "auto_language_review" : "autoplay_disabled",
          ...turnPerformance.getDiagnostics(),
        },
      });
      activeTurnIdRef.current = null;
      setCanDiscardProcessing(false);
      turnPerformanceByEntryRef.current.set(entry.id, turnPerformance);
      latestDiagnosticsByEntryRef.current.set(
        entry.id,
        entry.diagnostics as TranslationDiagnostics,
      );
      void audioBlobResult.then((recordedAudio) => {
        if (!recordedAudio.ok) return;
        turnPerformance.setCaptureDiagnostics({
          audioBlobSize: recordedAudio.audioBlob.size,
        });
        updateEntryDiagnostics(
          entry,
          { audioBlobSize: recordedAudio.audioBlob.size },
          "audioBackupFinalized",
        );
        audioMetadataByTurnRef.current.set(entry.id, {
          audioMimeType: recordedAudio.audioBlob.type || null,
          audioSize: recordedAudio.audioBlob.size,
        });
        const capture = audioCaptureByTurnRef.current.get(entry.id);
        if (capture) {
          capture.metadata.mimeType = recordedAudio.audioBlob.type || null;
          capture.metadata.sizeBytes = recordedAudio.audioBlob.size;
          capture.metrics = inferAudioSignalFromSuccessfulTranscription(
            capture.metrics,
          );
          updateEntryDiagnostics(
            entry,
            {
              audioSignalObserved: capture.metrics.evidence !== "measured" || capture.metrics.peakDbfs !== null,
              audioSignalEvidence: capture.metrics.evidence,
            },
            "audioSignalInferred",
          );
        }
        const quality = qualityByTurnRef.current.get(entry.id);
        if (quality) {
          qualityByTurnRef.current.set(entry.id, {
            ...quality,
            audioMetadata: {
              ...quality.audioMetadata,
              mimeType: recordedAudio.audioBlob.type || null,
              sizeBytes: recordedAudio.audioBlob.size,
            },
            audioQualityMetrics:
              capture?.metrics ?? quality.audioQualityMetrics,
          });
          setQualityRevision((current) => current + 1);
        }
        const turnConsent = consentByTurnRef.current.get(entry.id);
        if (turnConsent && speechAudioEligibleForTurn(turnConsent)) {
          rememberLocalAudio(entry.id, recordedAudio.audioBlob);
        }
        const benchmarkInput = turnConsent ? {
          turnId: entry.id,
          audioBlob: recordedAudio.audioBlob,
          primaryTranscript: result.originalText,
          primaryCompletedAt: turnPerformance.getDiagnostics().transcriptFinalAt ??
            result.diagnostics.transcriptFinalAt ?? new Date().toISOString(),
          primaryEngine: result.diagnostics.transcriptionModel,
          primaryRoute: "realtime" as const,
          fallbackDirection: direction,
          recordingDurationMs: turnPerformance.getDiagnostics().recordingDurationMs ?? null,
          consent: turnConsent,
          internalQaEnabled: INTERNAL_TRANSLATOR_QA_ENABLED &&
            diagnosticsSettingsRef.current.internalQaModeEnabled &&
            !usedAudioFallback && !semanticRescueSucceeded && !qualityRescueAttempted,
          recordedAudioDiagnostics: {
            recordingDurationMs: turnPerformance.getDiagnostics().recordingDurationMs ?? null,
            chunkCount: captureDiagnostics?.mediaRecorderChunkCount ?? null,
            totalChunkBytes: captureDiagnostics?.mediaRecorderTotalChunkBytes ?? null,
          },
        } : null;
        const modelBenchmarkInput = turnConsent ? {
          turnId: entry.id,
          audioBlob: recordedAudio.audioBlob,
          direction,
          resolvedSourceLanguage: entry.sourceLanguage,
          recordingDurationMs: turnPerformance.getDiagnostics().recordingDurationMs ?? null,
          consent: turnConsent,
          internalQaEnabled: INTERNAL_TRANSLATOR_QA_ENABLED &&
            diagnosticsSettingsRef.current.internalQaModeEnabled,
          recordedAudioDiagnostics: {
            recordingDurationMs: turnPerformance.getDiagnostics().recordingDurationMs ?? null,
            chunkCount: captureDiagnostics?.mediaRecorderChunkCount ?? null,
            totalChunkBytes: captureDiagnostics?.mediaRecorderTotalChunkBytes ?? null,
          },
        } : null;
        const startBenchmarks = () => {
          if (!isEvidenceTurn(entry.id)) return;
          if (benchmarkInput && sameAudioBenchmarkRunnerRef.current.isEligible(benchmarkInput)) {
            sameAudioEligibleTurnIdsRef.current.add(entry.id);
            sameAudioBenchmarkRunnerRef.current.run(benchmarkInput, (comparison) => {
              if (!mountedRef.current || !isEvidenceTurn(entry.id)) return;
              const existing = sameAudioBenchmarksByTurnRef.current.get(entry.id);
              const sample = qualityByTurnRef.current.get(entry.id);
              let nextComparison = comparison.benchmarkStatus === "completed" &&
                existing && existing.groundTruthStatus !== "unreviewed"
                ? reviewSameAudioComparison(comparison, {
                    status: existing.groundTruthStatus,
                    correctedTranscript: existing.groundTruthTranscript ?? undefined,
                    reviewedAt: existing.reviewedAt ?? undefined,
                  })
                : comparison;
              if (comparison.benchmarkStatus === "completed" &&
                nextComparison.groundTruthStatus === "unreviewed" &&
                sample?.recognitionReviewStatus === "accepted") {
                nextComparison = reviewSameAudioComparison(comparison, {
                  status: "accepted_primary",
                });
              } else if (comparison.benchmarkStatus === "completed" &&
                nextComparison.groundTruthStatus === "unreviewed" &&
                sample?.recognitionReviewStatus === "corrected" &&
                sample.correctedTranscript) {
                nextComparison = reviewSameAudioComparison(comparison, {
                  status: "corrected",
                  correctedTranscript: sample.correctedTranscript,
                });
              }
              sameAudioBenchmarksByTurnRef.current.set(entry.id, nextComparison);
              const modelBenchmark = safeSttModelBenchmarksByTurnRef.current.get(entry.id);
              if (modelBenchmark) {
                safeSttModelBenchmarksByTurnRef.current.set(
                  entry.id,
                  applySameAudioGroundTruthToSafeSttModelBenchmark(modelBenchmark, nextComparison),
                );
              }
              if (sample) qualityByTurnRef.current.set(entry.id, {
                ...sample,
                primaryTranscriptAvailable: true,
                rescueTranscriptAvailable: nextComparison.secondaryTranscript !== null,
                benchmarkReadySameAudioSample:
                  nextComparison.benchmarkStatus === "completed" &&
                  nextComparison.groundTruthStatus !== "unreviewed",
              });
              setQualityRevision((revision) => revision + 1);
            });
          }
          if (modelBenchmarkInput) {
            safeSttModelBenchmarkRunnerRef.current.run(modelBenchmarkInput, (benchmark) => {
              if (!mountedRef.current || !isEvidenceTurn(entry.id)) return;
              const comparison = sameAudioBenchmarksByTurnRef.current.get(entry.id);
              const comparisonReviewed = comparison
                ? applySameAudioGroundTruthToSafeSttModelBenchmark(benchmark, comparison)
                : benchmark;
              const sample = qualityByTurnRef.current.get(entry.id);
              const reviewed = comparisonReviewed !== benchmark
                ? comparisonReviewed
                : sample?.recognitionReviewStatus === "accepted"
                  ? reviewSafeSttModelBenchmark(benchmark, entry.originalText)
                  : sample?.recognitionReviewStatus === "corrected" && sample.correctedTranscript
                    ? reviewSafeSttModelBenchmark(benchmark, sample.correctedTranscript)
                    : benchmark;
              safeSttModelBenchmarksByTurnRef.current.set(entry.id, reviewed);
              setQualityRevision((revision) => revision + 1);
            });
          }
        };
        deferredBenchmarkQueueRef.current.schedule(
          entry.id,
          startBenchmarks,
          state.autoPlay && playbackInFlightRef.current,
        );
      });
      pendingTranslationVisibleEntryIdRef.current = entry.id;
      turnPerformance.markTranslationStateCommitted();
      dispatch({
        type: "PROCESSING_SUCCEEDED",
        entry,
        shouldAutoplay,
      });
      if (pendingRecording) {
        void removePersistedPendingAudio(pendingRecording.turnId).catch(() => undefined);
      }
      if (qaRealtimeScenarioId) {
        setQaLastResult("Test erfolgreich: Realtime-Ausfall → sicherer Audio-Fallback");
      } else if (qaSemanticScenarioId && semanticRescueSucceeded) {
        setQaLastResult("Test erfolgreich: Semantic-Rescue → sichere Erkennung");
      }
      if (usedAudioFallback) {
        const realtimeFailure: TranslatorFailure = {
          category: "REALTIME",
          message:
            "Die Live-Spracherkennung ist gerade nicht verfügbar. Die sichere Erkennung wurde verwendet.",
          healthStatus: "degraded",
          httpStatus: null,
          apiErrorCode: realtimeResult.ok
            ? "transcript_not_finalized"
            : realtimeResult.fallbackReason,
          retryable: true,
          retryAfterMs: null,
          authFailureType: null,
        };
        rememberDiagnosticEvent(
          entry.id,
          realtimeFailure,
          "transcription",
          expectedFallbackKind(realtimeFailure.apiErrorCode),
          "audio_upload_fallback",
          true,
          qaRealtimeScenarioId ? null : "/api/translator/translate",
          qaRealtimeScenarioId,
        );
      } else if (retryState.failure) {
        const recoveredFailure: TranslatorFailure = {
          ...retryState.failure,
          healthStatus: "healthy",
        };
        rememberDiagnosticEvent(
          entry.id,
          recoveredFailure,
          "translation",
          "degradation",
          "retry_translation_once",
          true,
          "/api/translator/translate",
        );
      }
      if (shouldAutoplay) void handlePlayback(entry, true);
    } catch (error) {
      if (isCurrentProcessing() && !isUserAbort(error)) {
        const recordedAudio = await audioBlobResult;
        if (!isCurrentProcessing()) return;
        activeTurnIdRef.current = null;
        setCanDiscardProcessing(false);
        setProcessingPhase("translation");
        const failedRescueContext = semanticRescueContext as unknown as
          SemanticRescueContext | null;
        if (failedRescueContext) {
          if (finishedRealtimeTurn) {
            getRealtimeManager().recordSemanticFailure(
              finishedRealtimeTurn,
              { organic: qaSemanticScenarioId === null },
            );
          }
          const startConsent = consentByTurnRef.current.get(activeTurnId)
            ?.consentAtRecordingStart;
          const allowLocalCandidateContent = Boolean(
            (startConsent?.internalSpeechDiagnosticsEnabled &&
              diagnosticsSettingsRef.current.internalQaModeEnabled) ||
            (startConsent?.qualityContentSharingEnabled &&
              diagnosticsSettingsRef.current.qualityContentSharingEnabled),
          );
          sttRoutingByTurnRef.current.set(activeTurnId, "audio_rescue_semantic_failure");
          sttComparisonsByTurnRef.current.set(activeTurnId, {
            turnId: activeTurnId,
            createdAt: new Date().toISOString(),
            audioFingerprintSessionLocal: `audio-${activeTurnId}`,
            primary: {
              model: failedRescueContext.primaryModel,
              path: "realtime",
              transcript: allowLocalCandidateContent
                ? failedRescueContext.primaryTranscript : null,
              transcriptLength: failedRescueContext.primaryTranscript.length,
            },
            rescue: failedRescueContext.rescueTranscript === null ? null : {
              model: failedRescueContext.rescueModel ?? "unknown",
              path: "audio_upload_fallback",
              transcript: allowLocalCandidateContent
                ? failedRescueContext.rescueTranscript : null,
              transcriptLength: failedRescueContext.rescueTranscript.length,
            },
            didTranscriptChange: failedRescueContext.rescueTranscript === null
              ? null
              : failedRescueContext.primaryTranscript !==
                failedRescueContext.rescueTranscript,
            finalPath: "audio_rescue_semantic_failure",
            rescueReason: "unsupported_language",
            translationOutcomeBeforeRescue: "unsupported_language",
            translationOutcomeAfterRescue:
              failedRescueContext.rescueFailure?.apiErrorCode === "unsupported_language"
                ? "unsupported_language"
                : "failure",
            primaryFailureToRescueStartMs:
              failedRescueContext.primaryFailureToRescueStartMs,
            semanticRescueTotalMs: failedRescueContext.semanticRescueTotalMs,
          });
          rememberDiagnosticEvent(
            activeTurnId,
            {
              ...failedRescueContext.primaryFailure,
              category: "TRANSCRIPTION",
              healthStatus: "degraded",
              retryable: false,
            },
            "semantic_translation_validation",
            "degradation",
            "audio_transcription_rescue",
            false,
            "/api/translator/translate",
            qaSemanticScenarioId,
          );
          authoritativeTranscript = failedRescueContext.rescueTranscript ??
            failedRescueContext.primaryTranscript;
        }
        if (!authoritativeTranscript && error instanceof TranslatorClientError) {
          authoritativeTranscript = error.recognizedTranscript;
        }
        const failure = recordedAudio.ok
          ? classifyTranslatorFailure(error, errorStage)
          : classifyTranslatorFailure(recordedAudio.error, "recording_stop");
        const invalidCapture =
          failure.apiErrorCode === "invalid_audio_capture" ||
          failure.apiErrorCode === "no_audio_captured";
        if (invalidCapture) {
          poisonCurrentStream();
          turnPerformance.setCaptureDiagnostics({
            audioBlobSize: recordedAudio.ok ? recordedAudio.audioBlob.size : null,
            capturePathOutcome: "invalid_audio_capture",
          });
        }
        const rawMessage = recordedAudio.ok
          ? failure.message || getTranslatorClientErrorMessage(error)
          : getAudioRecorderErrorMessage(recordedAudio.error);
        const qualityBlocked = failure.apiErrorCode === "stt_transcript_implausible" || qualityRescueAttempted;
        const message = pendingRecording && failure.category !== "AUTH"
          && !isPendingTranslatorAudioExpired(pendingRecording)
          ? qualityBlocked
            ? "Die Erkennung war nicht zuverlässig genug für eine Übersetzung. Deine Aufnahme ist gespeichert."
            : "Übersetzung konnte nicht abgeschlossen werden. Deine Aufnahme ist gespeichert."
          : rawMessage;
        const failureStage = invalidCapture ? "recording_stop" :
          recordedAudio.ok ? qualityBlocked ? "transcription" : errorStage : "recording_stop";
        const diagnostics: Partial<TranslationDiagnostics> = {
          ...turnPerformance.getDiagnostics(),
          processingAttemptId: currentAttemptId ?? undefined,
          ...(error instanceof TranslatorClientError && error.transcriptionProvenance
            ? { transcriptionProvenance: error.transcriptionProvenance } : {}),
        };
        if (error instanceof TranslatorClientError && error.transcriptAnomaly) {
          Object.assign(diagnostics, error.transcriptAnomaly);
        }
        const turnId = activeTurnId;
        const finalizedConsent = finalizeTurnConsent(turnId);
        const provenance = diagnostics.transcriptionProvenance;
        const failurePath = provenance?.path === "audio_upload" ? "audio_upload_fallback"
          : provenance?.path ?? diagnostics.transcriptionPath;
        const failureModel = provenance?.models.at(-1)?.requestedModel ??
          (failurePath === "realtime" ? REALTIME_TRANSCRIPTION_MODEL : null);
        const reviewUsesRealtime = Boolean(failedRescueContext && !failedRescueContext.rescueTranscript);
        if (finalizedConsent && authoritativeTranscript) {
          const quality = createSpeechReviewCandidate({
            turnId,
            recognizedTranscript: authoritativeTranscript,
            sourceLanguage:
              direction.sourceLanguage === "auto" ? null : direction.sourceLanguage,
            transcriptionModel: reviewUsesRealtime ? REALTIME_TRANSCRIPTION_MODEL : failureModel ?? "unknown",
            transcriptionPath: reviewUsesRealtime ? "realtime" : failurePath ?? "realtime",
            consent: finalizedConsent,
          });
          if (quality) {
            setFailedSpeechReviewTurnIds((current) =>
              current.includes(turnId) ? current : [...current, turnId],
            );
          }
        }
        const recoveryAction = failure.category === "AUTH"
          ? "reauthenticate" as const
          : pendingRecording
            ? "retry_pending_audio" as const
            : "reset_to_idle" as const;
        const qaScenarioId = failure.apiErrorCode?.startsWith("qa_")
          ? failure.apiErrorCode
          : qaSemanticScenarioId;
        const failureEvent = rememberDiagnosticEvent(
          turnId,
          failure,
          failureStage,
          "failure",
          recoveryAction,
          failure.category === "AUTH" ? false : true,
          recordedAudio.ok && !invalidCapture && !qaScenarioId
            ? "/api/translator/translate" : null,
          qaScenarioId,
        );
        setFailedReportTurns((current) => [
          ...current,
          {
            turnId,
            createdAt:
              activeTurnCreatedAtRef.current ?? new Date().toISOString(),
            mode: turnMode,
            sourceLanguage:
              direction.sourceLanguage === "auto"
                ? null
                : direction.sourceLanguage,
            targetLanguage:
              direction.targetLanguage === "auto"
                ? null
                : direction.targetLanguage,
            diagnostics,
            originalText: authoritativeTranscript,
            transcriptionModel: failureModel,
            translationModel: "gpt-5.6-terra",
            ttsModel: null,
            ttsSpeed: speechSpeed,
            audioMimeType:
              recordedAudio.ok && recordedAudio.audioBlob.type
                ? recordedAudio.audioBlob.type
                : null,
            audioSize: recordedAudio.ok
              ? recordedAudio.audioBlob.size
              : null,
            errorCode: failure.apiErrorCode ?? (recordedAudio.ok
              ? "processing_failed"
              : "recording_failed"),
            errorStage: failureStage,
            errorType: error instanceof Error ? error.name : "UnknownError",
            sanitizedErrorMessage: message,
            stateBeforeRecording: activeTurnStateBeforeRecordingRef.current,
            stateAtFailure: "processing",
            stateAfterCleanup: failure.category === "AUTH" ? "error" : "idle",
            recorderStatusBefore: recorderStatusBeforeStop,
            recorderStatusAtFailure: recorderStatus,
            recorderStatusAfterCleanup: "idle",
            realtimeManagerStateBefore: realtimeManagerStateBeforeStop,
            realtimeManagerStateAtFailure:
              realtimeManagerRef.current?.getState() ?? "idle",
            realtimeManagerStateAfterCleanup:
              realtimeManagerRef.current?.getState() ?? "idle",
            endpoint: recordedAudio.ok ? "/api/translator/translate" : null,
            httpStatus: failure.httpStatus,
            apiErrorCode: failure.apiErrorCode,
            failureCategory: failure.category,
            retryable: failure.retryable,
            recoveryAction,
            recoverySucceeded: failure.category !== "AUTH",
            audioBlobAvailable:
              recordedAudio.ok &&
              finalizedConsent !== null &&
              speechAudioEligibleForTurn(finalizedConsent),
            authCheckAttempted:
              recordedAudio.ok &&
              !qaScenarioId &&
              failure.apiErrorCode !== "invalid_audio_capture" &&
              failure.apiErrorCode !== "no_audio_captured",
            authCheckSucceeded:
              !recordedAudio.ok || qaScenarioId ||
              failure.apiErrorCode === "invalid_audio_capture" ||
              failure.apiErrorCode === "no_audio_captured"
                ? null
                : failure.authFailureType !== null ? false : true,
            authFailureType: failure.authFailureType,
          },
        ]);
        if (recordedAudio.ok) {
          if (pendingRecording) {
            try {
              const patch = {
                status: "failed" as const,
                retryAttempt: pendingRecording.retryAttempt + 1,
                lastErrorCode: failure.apiErrorCode ?? "processing_failed",
                ...(lastAttemptId ? { lastAttemptId } : {}),
              };
              const saved = await updatePersistedPendingAudio(pendingRecording.turnId, patch);
              if (!isCurrentProcessing()) return;
              if (!saved) updatePendingAudio({ ...pendingRecording, ...patch });
            } catch {
              if (!isCurrentProcessing()) return;
              updatePendingAudio({
                ...pendingRecording,
                status: "failed",
                retryAttempt: pendingRecording.retryAttempt + 1,
                lastErrorCode: failure.apiErrorCode ?? "processing_failed",
                ...(lastAttemptId ? { lastAttemptId } : {}),
              });
            }
          }
          const capture = audioCaptureByTurnRef.current.get(turnId);
          if (capture) {
            capture.metadata.mimeType = recordedAudio.audioBlob.type || null;
            capture.metadata.sizeBytes = recordedAudio.audioBlob.size;
          }
          const quality = qualityByTurnRef.current.get(turnId);
          if (quality) {
            qualityByTurnRef.current.set(turnId, {
              ...quality,
              audioMetadata: {
                ...quality.audioMetadata,
                mimeType: recordedAudio.audioBlob.type || null,
                sizeBytes: recordedAudio.audioBlob.size,
              },
            });
          }
          const turnConsent = consentByTurnRef.current.get(turnId);
          if (!invalidCapture && turnConsent && speechAudioEligibleForTurn(turnConsent)) {
            rememberLocalAudio(turnId, recordedAudio.audioBlob);
          }
        }
        enqueueTechnicalEvent({
          turnId,
          diagnostics,
          failure,
          diagnosticEvent: failureEvent,
          errorStage: failureStage,
          recoveryAction,
          recoverySucceeded: failure.category !== "AUTH",
          pendingAudio: pendingRecording ? {
            persisted: pendingAudioPersistedByTurnRef.current.get(pendingRecording.turnId) === true,
            size: pendingRecording.size,
            duration: pendingRecording.durationMs,
            retryAvailable: failure.retryable,
            retryAttempt: pendingRecording.retryAttempt + 1,
            outcome: "failed",
            recoveredAfterReload: pendingAudioRecovered,
          } : undefined,
        });
        clearRecorderError();
        dispatch({
          type: "PROCESSING_FAILED",
          message,
          category: failure.category,
          healthStatus: qaScenarioId ? "healthy" : failure.healthStatus,
          authRequired: failure.category === "AUTH",
        });
      }
    } finally {
      if (requestAbortRef.current === abortController) {
        setProcessingPhase("translation");
        suspendMicrophone();
        requestAbortRef.current = null;
        pendingRecordingWriteRef.current = undefined;
        translationInFlightRef.current = false;
        activeTurnPerformanceRef.current = null;
        activeTurnCreatedAtRef.current = null;
        activeTurnIdRef.current = null;
        activeTurnStateBeforeRecordingRef.current = null;
        activeRealtimeTurnRef.current = null;
        pendingProcessingTurnIdsRef.current.delete(activeTurnId);
      }
    }
  }

  function handleResetError() {
    clearRecorderError();
    dispatch({ type: "RESET_ERROR" });
  }

  function handleClearHistory() {
    realtimeManagerRef.current?.close("classic_history_cleared");
    realtimeManagerRef.current = null;
    activeRealtimeTurnRef.current = null;
    releaseMicrophone();
    clearCache();
    turnPerformanceByEntryRef.current.clear();
    latestDiagnosticsByEntryRef.current.clear();
    audioMetadataByTurnRef.current.clear();
    processingAttemptsRef.current = [];
    feedbackByTurnRef.current.clear();
    qualityByTurnRef.current.clear();
    audioBlobByTurnRef.current.clear();
    speechEvidenceRef.current.clear();
    evidenceEpochByTurnRef.current.clear();
    telemetryEpochByTurnRef.current.clear();
    diagnosticEventsByTurnRef.current.clear();
    sttRoutingByTurnRef.current.clear();
    sttComparisonsByTurnRef.current.clear();
    sameAudioBenchmarksByTurnRef.current.clear();
    safeSttModelBenchmarksByTurnRef.current.clear();
    sameAudioEligibleTurnIdsRef.current.clear();
    sameAudioBenchmarkRunnerRef.current.reset();
    safeSttModelBenchmarkRunnerRef.current.reset();
    ttsAttemptRegistryRef.current.reset();
    consentByTurnRef.current.clear();
    consentEventsRef.current = [];
    audioCaptureByTurnRef.current.clear();
    recordingStartTrackerRef.current.reset();
    recordingLifecycleEventsRef.current = [];
    setFailedSpeechReviewTurnIds([]);
    pendingTranslationVisibleEntryIdRef.current = null;
    const removedSessionId = sessionIdRef.current;
    const sessionId = createTranslatorSessionId();
    sessionIdRef.current = sessionId;
    const store = incidentStoreRef.current;
    setLastIncident(null);
    preTurnPersistenceChainRef.current = preTurnPersistenceChainRef.current.catch(() => undefined).then(async () => {
      if (!store || !isCurrentOwner()) return;
      await store.remove(removedSessionId);
      if (!isCurrentOwner()) return;
      const incident = await store.latest(sessionId);
      if (isCurrentOwner() && mountedRef.current && sessionIdRef.current === sessionId &&
        (!incident || store.isCurrent(incident))) {
        setLastIncident(incident);
      }
    }).catch(() => {
      if (isCurrentOwner()) setDiagnosticPrivacyError("Der frühere lokale Diagnosebericht konnte nicht gelöscht werden.");
    });
    reportStartedAtRef.current = new Date().toISOString();
    reportIdRef.current =
      globalThis.crypto?.randomUUID?.() ?? `report-${Date.now()}`;
    setFailedReportTurns([]);
    setSpeechFeedback(null);
    setQaLastResult(null);
    setFeedbackEntryId(null);
    setSavedFeedbackIds(new Set());
    setPostConversationReviewOpen(false);
    setQualityRevision((current) => current + 1);
    dispatch({ type: "CLEAR_HISTORY" });
  }

  function buildCurrentReport(
    qualityByTurn = qualityByTurnRef.current,
    audioIncludedInDiagnosticBundleByTurn: ReadonlySet<string> = new Set<string>(),
  ) {
    const connectionDiagnostics =
      realtimeManagerRef.current?.getConnectionDiagnostics() ?? {
        connectionAttempts: [],
        connectionAttemptsTotal: 0,
        connectionSuccesses: 0,
        connectionFailures: 0,
        reconnectCount: 0,
      };
    const reportAudioMetadata = new Map(audioMetadataByTurnRef.current);
    for (const [turnId, capture] of audioCaptureByTurnRef.current) {
      const current = reportAudioMetadata.get(turnId);
      reportAudioMetadata.set(turnId, {
        audioMimeType: current?.audioMimeType ?? capture.metadata.mimeType,
        audioSize: current?.audioSize ?? capture.metadata.sizeBytes,
        durationMs: capture.metadata.durationMs,
        sampleRate: capture.metadata.sampleRate,
        channelCount: capture.metadata.channelCount,
        audioQualityMetrics: capture.metrics,
      });
    }
    return buildClassicTranslatorReport({
        reportId: reportIdRef.current,
        startedAt: reportStartedAtRef.current,
        userAgent: navigator.userAgent,
        platform: navigator.platform,
        currentMode: state.mode,
        speechModels,
        ttsSpeed: speechSpeed,
        entries: state.entries,
        failedTurns: failedReportTurns,
        processingAttempts: processingAttemptsRef.current,
        audioMetadataByTurn: reportAudioMetadata,
        feedbackByTurn: feedbackByTurnRef.current,
        qualityByTurn,
        diagnosticEventsByTurn: diagnosticEventsByTurnRef.current,
        consentByTurn: consentByTurnRef.current,
        consentEvents: consentEventsRef.current,
        sttRoutingByTurn: sttRoutingByTurnRef.current,
        sttComparisonsByTurn: sttComparisonsByTurnRef.current,
        sameAudioBenchmarksByTurn: sameAudioBenchmarksByTurnRef.current,
        sameAudioEligibleTurnIds: sameAudioEligibleTurnIdsRef.current,
        safeSttModelBenchmarksByTurn: safeSttModelBenchmarksByTurnRef.current,
        audioBlobAvailableByTurn: new Set(audioBlobByTurnRef.current.keys()),
        audioIncludedInDiagnosticBundleByTurn,
        buildMetadata: buildMetadataRef.current,
        diagnosticsSettings,
        installationId: installationIdRef.current,
        sessionId: sessionIdRef.current,
        audioManifestConsistent: null,
        recordingLifecycleEvents: recordingLifecycleEventsRef.current,
        recordingStartAttempts: recordingStartTrackerRef.current.getAttempts(),
        activeRecordingStartAttempt:
          recordingStartTrackerRef.current.getActiveAttempt(),
        droppedTelemetryEvents:
          telemetryQueueRef.current?.getDroppedEventCount() ?? 0,
        ...connectionDiagnostics,
      });
  }

  function handleExportReport() {
    if (!isCurrentOwner()) return;
    downloadClassicTranslatorReport(buildCurrentReport());
  }

  function currentEvidenceAudio() {
    return Array.from(audioBlobByTurnRef.current, ([turnId, blob]) => ({
      turnId,
      blob,
      durationMs: audioCaptureByTurnRef.current.get(turnId)?.metadata.durationMs ?? null,
      recognitionReviewStatus: qualityByTurnRef.current.get(turnId)?.recognitionReviewStatus ?? null,
      audioQualityMetrics: audioCaptureByTurnRef.current.get(turnId)?.metrics ?? UNAVAILABLE_AUDIO_QUALITY,
    })).filter(({ turnId }) => isEvidenceTurn(turnId));
  }

  async function handleExportDiagnosticBundle() {
    const epoch = evidenceEpoch();
    const sessionId = sessionIdRef.current;
    const reportId = reportIdRef.current;
    const allowed = () => isCurrentOwner() && !!epoch && epoch === evidenceEpoch() &&
      sessionId === sessionIdRef.current && reportId === reportIdRef.current &&
      readDiagnosticPrivacy().speechSampleSharingEnabled;
    if (!allowed() || !window.confirm(DIAGNOSTIC_EXPORT_CONFIRMATION) || !allowed()) return;
    const audio = currentEvidenceAudio();
    const included = new Set(audio.map(({ turnId }) => turnId));
    const speechEvidence = speechEvidenceRef.current.snapshot(isEvidenceTurn);
    const contentTurns = new Set([...included, ...(speechEvidence?.events.map(({ turnId }) => turnId) ?? [])]);
    try {
      const bundle = await createTranslatorDiagnosticBundle({
        report: projectTranslatorDiagnosticReport(buildCurrentReport(undefined, included), contentTurns),
        speechEvidence,
        includeTtsEvidence: true,
        identity: { sessionId, reportId, snapshot: "current" },
        includeAudio: true,
        audioFiles: audio.map((entry) => ({ ...entry, consentEligible: true })),
        isCurrent: allowed,
      });
      if (allowed()) downloadTranslatorDiagnosticBundle(bundle);
    } catch {
      if (allowed()) setDiagnosticPrivacyError("Das Diagnosepaket konnte nicht erstellt werden.");
    }
  }

  useEffect(() => {
    const hasInternalQaLearning = diagnosticsSettingsRef.current.internalQaModeEnabled && (
      feedbackByTurnRef.current.size > 0 ||
      sameAudioBenchmarksByTurnRef.current.size > 0 ||
      Array.from(qualityByTurnRef.current.values()).some((sample) =>
        sample.recognitionReviewStatus !== "unreviewed")
    );
    const store = incidentStoreRef.current;
    const privacyEpoch = evidenceEpoch();
    const speechEvidence = speechEvidenceRef.current.snapshot(isEvidenceTurn);
    if ((failedReportTurns.length === 0 && !hasInternalQaLearning && !speechEvidence) || !store || !privacyEpoch) return;
    const raw = buildCurrentReport();
    const audio = currentEvidenceAudio();
    const contentTurns = new Set([...audio.map(({ turnId }) => turnId),
      ...(speechEvidence?.events.map(({ turnId }) => turnId) ?? [])]);
    const report = projectTranslatorDiagnosticReport(raw, contentTurns.size ? contentTurns : undefined);
    const snapshot = {
      sessionId: sessionIdRef.current, reportId: reportIdRef.current, privacyEpoch,
      createdAt: new Date().toISOString(), turnCount: report.turns.length, report, audio, speechEvidence,
    };
    const allowed = () => isCurrentOwner() && sessionIdRef.current === snapshot.sessionId &&
      reportIdRef.current === snapshot.reportId && evidenceEpoch() === privacyEpoch;
    const timeout = setTimeout(() => {
      preTurnPersistenceChainRef.current = preTurnPersistenceChainRef.current
        .catch(() => undefined)
        .then(() => store.save(snapshot, allowed)).then(() => undefined)
        .catch(() => {
          if (allowed()) setDiagnosticPrivacyError("Die Diagnoseevidenz konnte nicht lokal gespeichert werden.");
          else void pruneDiagnosticIncidents();
        });
    }, speechEvidence ? 300 : 0);
    return () => clearTimeout(timeout);
    // The revision tracks mutations of the diagnostic refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failedReportTurns, qualityRevision, speechEvidenceRevision, state.entries]);

  function handleExportLastIncident() {
    if (!lastIncident || !isCurrentOwner() || !incidentStoreRef.current?.isCurrent(lastIncident)) return;
    downloadClassicTranslatorReport(lastIncident.report);
  }

  async function handleExportLastIncidentEvidence() {
    const incident = lastIncident;
    const store = incidentStoreRef.current;
    const epoch = evidenceEpoch();
    const allowed = () => isCurrentOwner() && !!incident && !!store && !!epoch && epoch === evidenceEpoch() &&
      store.isCurrent(incident) && readDiagnosticPrivacy().speechSampleSharingEnabled;
    if (!(incident?.audio.length || incident?.speechEvidence) || !allowed() || !window.confirm(DIAGNOSTIC_EXPORT_CONFIRMATION) || !allowed()) return;
    try {
      const bundle = await createTranslatorDiagnosticBundle({
        report: { ...projectTranslatorDiagnosticReport(incident.report, new Set([...incident.audio.map(({ turnId }) => turnId),
          ...(incident.speechEvidence?.events.map(({ turnId }) => turnId) ?? [])])),
          incidentExpiresAt: incident.expiresAt },
        identity: { sessionId: incident.sessionId, reportId: incident.reportId, snapshot: "previous", turnCount: incident.turnCount },
        includeAudio: true,
        audioFiles: incident.audio.map((entry) => ({ ...entry, consentEligible: true })),
        speechEvidence: incident.speechEvidence,
        includeTtsEvidence: true,
        isCurrent: allowed,
      });
      if (allowed()) downloadTranslatorDiagnosticBundle(bundle);
    } catch {
      if (allowed()) setDiagnosticPrivacyError("Die gespeicherte Diagnose konnte nicht exportiert werden.");
    }
  }

  function handleTranscriptCorrection(entry: TranslationEntry, correctedTranscript: string) {
    const current = qualityByTurnRef.current.get(entry.id);
    if (!current) return;
    qualityByTurnRef.current.set(
      entry.id,
      {
        ...correctSpeechQualityRecord(current, correctedTranscript),
        benchmarkReadySameAudioSample:
          sttComparisonsByTurnRef.current.has(entry.id) &&
          audioBlobByTurnRef.current.has(entry.id),
      },
    );
    const comparison = sameAudioBenchmarksByTurnRef.current.get(entry.id);
    if (comparison) {
      sameAudioBenchmarksByTurnRef.current.set(entry.id, reviewSameAudioComparison(
        comparison,
        { status: "corrected", correctedTranscript },
      ));
    }
    const modelBenchmark = safeSttModelBenchmarksByTurnRef.current.get(entry.id);
    if (modelBenchmark) {
      safeSttModelBenchmarksByTurnRef.current.set(
        entry.id,
        reviewSafeSttModelBenchmark(modelBenchmark, correctedTranscript),
      );
    }
    setQualityRevision((current) => current + 1);
    rememberReviewCompleted(entry.id);
  }

  function handleAcceptTranscript(turnId: string) {
    const current = qualityByTurnRef.current.get(turnId);
    if (!current) return;
    qualityByTurnRef.current.set(turnId, {
      ...acceptSpeechQualityRecord(current),
      benchmarkReadySameAudioSample:
        sttComparisonsByTurnRef.current.has(turnId) &&
        audioBlobByTurnRef.current.has(turnId),
    });
    const comparison = sameAudioBenchmarksByTurnRef.current.get(turnId);
    if (comparison && comparison.groundTruthStatus === "unreviewed") {
      sameAudioBenchmarksByTurnRef.current.set(
        turnId,
        reviewSameAudioComparison(comparison, { status: "accepted_primary" }),
      );
    }
    const modelBenchmark = safeSttModelBenchmarksByTurnRef.current.get(turnId);
    const entry = state.entries.find((item) => item.id === turnId);
    if (modelBenchmark && entry) {
      safeSttModelBenchmarksByTurnRef.current.set(
        turnId,
        reviewSafeSttModelBenchmark(modelBenchmark, entry.originalText),
      );
    }
    setQualityRevision((revision) => revision + 1);
    rememberReviewCompleted(turnId);
  }

  function handleBenchmarkReview(
    turnId: string,
    status: Parameters<typeof reviewSameAudioComparison>[1]["status"],
    correctedTranscript?: string,
  ) {
    const current = sameAudioBenchmarksByTurnRef.current.get(turnId);
    if (!current) return;
    const reviewed = reviewSameAudioComparison(current, { status, correctedTranscript });
    sameAudioBenchmarksByTurnRef.current.set(turnId, reviewed);
    const modelBenchmark = safeSttModelBenchmarksByTurnRef.current.get(turnId);
    if (modelBenchmark) {
      safeSttModelBenchmarksByTurnRef.current.set(
        turnId,
        applySameAudioGroundTruthToSafeSttModelBenchmark(modelBenchmark, reviewed),
      );
    }
    const sample = qualityByTurnRef.current.get(turnId);
    if (sample) {
      const reviewedSample = status === "accepted_primary" || status === "equivalent"
        ? acceptSpeechQualityRecord(sample)
        : reviewed.groundTruthTranscript && status !== "uncertain"
          ? correctSpeechQualityRecord(sample, reviewed.groundTruthTranscript)
          : sample;
      qualityByTurnRef.current.set(turnId, {
        ...reviewedSample,
        benchmarkReadySameAudioSample: status !== "uncertain",
      });
    }
    setQualityRevision((revision) => revision + 1);
    rememberReviewCompleted(turnId);
  }

  function handleFailedTranscriptCorrection(
    turnId: string,
    correctedTranscript: string,
  ) {
    const current = qualityByTurnRef.current.get(turnId);
    if (!current) return;
    qualityByTurnRef.current.set(
      turnId,
      {
        ...correctSpeechQualityRecord(current, correctedTranscript),
        benchmarkReadySameAudioSample:
          sttComparisonsByTurnRef.current.has(turnId) &&
          audioBlobByTurnRef.current.has(turnId),
      },
    );
    setQualityRevision((revision) => revision + 1);
    rememberReviewCompleted(turnId);
  }

  function rememberReviewCompleted(turnId: string) {
    const events = diagnosticEventsByTurnRef.current.get(turnId) ?? [];
    const qaEvent = events.find((event) =>
      event.eventOrigin === "qa_simulation");
    const qaScenarioId = qaEvent?.qaScenarioId ?? null;
    diagnosticEventsByTurnRef.current.set(turnId, [...events,
      createTranslatorDiagnosticEvent({
        eventOrigin: qaEvent ? "qa_simulation" : "organic_runtime",
        eventKind: "info",
        category: "UNKNOWN",
        stage: "review_completed",
        endpoint: null,
        httpStatus: null,
        apiCode: null,
        retryable: false,
        recoveryAction: "none",
        recoverySucceeded: null,
        qaScenarioId,
        authFailureType: null,
      }),
    ]);
  }

  function handleFeedbackSaved(
    entryId: string,
    feedback: SavedTurnFeedback,
    ownerId: string | null,
  ) {
    if (typeof sessionStorage !== "undefined" && ownerId) {
      removePendingTranslatorFeedback(sessionStorage, ownerId, entryId);
    }
    feedbackByTurnRef.current.set(entryId, feedback);
    setSavedFeedbackIds((current) => new Set(current).add(entryId));
    setQualityRevision((current) => current + 1);
  }

  function handleFeedbackCaptured(
    entryId: string,
    feedback: SavedTurnFeedback,
  ) {
    feedbackByTurnRef.current.set(entryId, feedback);
    setSavedFeedbackIds((current) => new Set(current).add(entryId));
    if (feedback.speechFeedbackStatus === "accepted") {
      handleAcceptTranscript(entryId);
    } else if (feedback.speechFeedbackStatus === "corrected" && feedback.correctedTranscript) {
      const entry = state.entries.find((item) => item.id === entryId);
      if (entry) handleTranscriptCorrection(entry, feedback.correctedTranscript);
    }
    setQualityRevision((current) => current + 1);
  }

  function handleFeedbackSyncFailed(
    entry: TranslationEntry,
    input: {
      rating: TranslatorFeedbackRating;
      categories: TranslatorFeedbackCategory[];
      comment: string;
    },
    ownerId: string | null,
  ) {
    if (typeof sessionStorage === "undefined" || !ownerId) return;
    enqueuePendingTranslatorFeedback(
      sessionStorage,
      ownerId,
      createTranslatorFeedbackSubmission(entry, input),
    );
  }

  function activeLanguageLabel() {
    const mode = activeTurnModeRef.current;
    return <span className={`self-center rounded-lg px-3 py-1 text-center text-base ${mode === "auto" ? "bg-surface-elevated text-primary" : mode === "de-to-sw" ? "translator-speaker-de" : "translator-speaker-sw"}`}>{mode === "auto" ? "AUTO" : mode === "de-to-sw" ? "Deutsch → Kiswahili" : "Kiswahili → Deutsch"}</span>;
  }

  function speakerButtons(fillAvailableHeight = false) {
    const autoAvailable = process.env.NEXT_PUBLIC_TRANSLATOR_CLASSIC_RELEASE !== "true";
    return (
      <div className={`mt-4 w-full ${fillAvailableHeight ? "flex flex-1 flex-col gap-2" : "space-y-2"}`}>
        <div className={`grid grid-cols-[repeat(auto-fit,minmax(min(100%,6.5rem),1fr))] gap-2 ${fillAvailableHeight ? "flex-1" : ""}`}>
          {(["de-to-sw", "sw-to-de"] as const).map((mode) => (
            <button key={mode} type="button"
              ref={!autoAvailable && mode === "de-to-sw" ? startRecordingButtonRef : undefined}
              className={`btn translator-speaker-button translator-speaker-${mode === "de-to-sw" ? "de" : "sw"} min-h-36 min-w-0 flex-col gap-2 px-2 touch-manipulation`}
              aria-label={mode === "de-to-sw" ? "Deutsch sprechen" : "Kiswahili sprechen"}
              disabled={recorderStatus !== "idle"}
              onClick={() => void handleStartRecording(mode)}>
              <span className="flex flex-wrap items-center justify-center gap-2 text-4xl leading-none" aria-hidden="true">
                {mode === "de-to-sw" ? "🇩🇪" : "🇹🇿"}
                <svg width="24" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="9" y="2" width="6" height="12" rx="3" />
                  <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" />
                </svg>
              </span>
              <span className="translator-speaker-language text-base font-bold leading-tight sm:text-lg">{mode === "de-to-sw" ? "Deutsch" : "Kiswahili"}</span>
              <span className="text-base leading-tight" lang={mode === "de-to-sw" ? "de" : "sw"}>{mode === "de-to-sw" ? "Sprechen" : "Ongea"}</span>
            </button>
          ))}
        </div>
        {autoAvailable && <button type="button" ref={startRecordingButtonRef}
          className="btn btn-secondary min-h-12 w-full touch-manipulation font-medium"
          aria-label="Aufnahme starten – AUTO experimentell"
          disabled={recorderStatus !== "idle"} onClick={() => void handleStartRecording("auto")}>
          AUTO · Experimentell
        </button>}
      </div>
    );
  }

  return (
    <main className="min-h-screen bg-base px-4 pb-[max(5rem,env(safe-area-inset-bottom))] pt-[max(1rem,env(safe-area-inset-top))] sm:p-6">
      <div className="mx-auto flex w-full max-w-xl flex-col">
        <header className={`flex items-start justify-between gap-4 ${dualSpeaker ? "flex-col sm:flex-row" : ""}`}>
          <div className={dualSpeaker ? "min-w-0 flex-1" : ""}>
            <h1 className={`${dualSpeaker ? "text-2xl sm:text-3xl break-words" : "text-3xl"} font-semibold text-primary`}>Übersetzer</h1>
            <p className="mt-1 text-sm text-muted">Deutsch ↔ Kiswahili</p>
          </div>
          <Link className="btn btn-ghost min-h-11 shrink-0" href="/">
            Zurück
          </Link>
        </header>

        {!dualSpeaker && <section className="mt-6" aria-labelledby="direction-heading">
          <h2 id="direction-heading" className="sr-only">Übersetzungsrichtung</h2>
          <TranslationDirectionSelector
            mode={state.mode}
            disabled={controlsLocked}
            onChange={(mode) => dispatch({ type: "SET_MODE", mode })}
          />
        </section>}

        <section className={`panel mt-4 p-5 sm:p-6 ${dualSpeaker ? "min-h-[23rem] flex flex-col gap-3" : ""}`}>
          {state.status === "idle" ? (
            <>
              <p className="text-center text-sm font-medium text-muted">
                {SHARED_CONVERSATION_LABELS.ready.de}
                <span className="ml-1 text-xs">· {SHARED_CONVERSATION_LABELS.ready.sw}</span>
              </p>
              {state.errorMessage ? (
                <div
                  className={`status-note mt-3 ${
                    state.healthStatus === "degraded" ? "status-info" : "status-warning"
                  }`}
                  role="status"
                >
                  <p>{state.errorMessage}</p>
                  {state.failureCategory === "REALTIME" ? (
                    <p className="mt-1 text-sm text-muted">
                      {SHARED_CONVERSATION_LABELS.safeRecognitionUsed.sw}
                    </p>
                  ) : null}
                  <p className="mt-1 text-sm font-medium">
                    {pendingAudio.length > 0
                      ? "Deine Aufnahme bleibt verfügbar."
                      : "Du kannst direkt eine neue Aufnahme starten."}
                  </p>
                </div>
              ) : null}
              {pendingAudio.length > 0 ? (
                <section className="mt-3 rounded-xl border border-accent-warning/40 bg-surface-elevated p-3" aria-label="Gespeicherte Aufnahmen">
                  <p className="text-sm font-semibold text-primary">
                    {pendingAudioRecovered ? "Nicht abgeschlossene Aufnahme gefunden" : "Deine Aufnahme ist gespeichert"}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {pendingAudio.length > 1
                      ? `${pendingAudio.length} Aufnahmen warten auf die Verarbeitung.`
                      : "Du kannst sie anhören, erneut übersetzen oder bewusst verwerfen."}
                  </p>
                  <p className="mt-1 text-xs text-muted">Aufnahmen sind höchstens 24 Stunden ab Aufnahmebeginn verfügbar.</p>
                  <div className="mt-3 space-y-2">
                    {pendingAudio.map((recording) => (
                      <div key={recording.turnId} className="rounded-lg border border-soft bg-surface p-2">
                        <p className="text-xs text-muted">
                          {new Intl.DateTimeFormat("de-DE", { dateStyle: "medium", timeStyle: "short" }).format(new Date(recording.createdAt))}
                          {recording.durationMs ? ` · ${Math.ceil(recording.durationMs / 1000)} s` : ""}
                        </p>
                        <div className="mt-2 grid grid-cols-3 gap-2">
                          <button type="button" className="btn btn-secondary min-h-10 px-2 text-xs" onClick={() => playPendingAudio(recording)}>Anhören</button>
                          <button type="button" className="btn btn-primary min-h-10 px-2 text-xs" disabled={translationInFlightRef.current} onClick={() => void handleStopRecording(recording)}>Erneut übersetzen</button>
                          <button type="button" className="btn btn-ghost min-h-10 px-2 text-xs text-accent-danger-strong" onClick={() => setDiscardPendingAudioId(recording.turnId)}>Verwerfen</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
              {dualSpeaker ? speakerButtons(true) : (<button
                type="button"
                ref={startRecordingButtonRef}
                className="btn btn-primary mt-4 min-h-24 w-full touch-manipulation text-lg active:scale-[0.99]"
                disabled={recorderStatus !== "idle"}
                onClick={() => void handleStartRecording()}
              >
                <span>
                  {SHARED_CONVERSATION_LABELS.startRecording.de}
                  <span lang="sw" className="mt-1 block text-sm font-medium opacity-80">
                    {SHARED_CONVERSATION_LABELS.startRecording.sw}
                  </span>
                </span>
              </button>)}
            </>
          ) : null}

          {state.status === "starting" || state.status === "recording" ? (
            <>
              {dualSpeaker && activeLanguageLabel()}
              <div className={`flex items-center justify-center gap-3 text-accent-danger-strong ${dualSpeaker ? "flex-1 flex-col text-center" : ""}`} role="status">
                {dualSpeaker ? <svg className="h-12 w-12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" /></svg> : <span className="h-3 w-3 rounded-full bg-accent-danger" aria-hidden="true" />}
                <p className="font-semibold">
                  {state.status === "starting"
                    ? SHARED_CONVERSATION_LABELS.openingMicrophone.de
                    : SHARED_CONVERSATION_LABELS.recording.de}
                  <span lang="sw" className="block text-sm font-medium">
                    {state.status === "starting"
                      ? SHARED_CONVERSATION_LABELS.openingMicrophone.sw
                      : SHARED_CONVERSATION_LABELS.recording.sw}
                  </span>
                </p>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  className={`btn min-h-16 min-w-0 px-2 touch-manipulation hover:translate-y-0 active:scale-[0.98] ${dualSpeaker && activeTurnModeRef.current !== "auto" ? activeTurnModeRef.current === "de-to-sw" ? "translator-speaker-de" : "translator-speaker-sw" : "btn-primary"}`}
                  disabled={state.status === "starting" || recorderStatus !== "recording"}
                  onClick={() => void handleStopRecording()}
                >
                  <span>
                    {SHARED_CONVERSATION_LABELS.translate.de}
                    <span lang="sw" className="block text-xs font-medium">
                      {SHARED_CONVERSATION_LABELS.translate.sw}
                    </span>
                  </span>
                </button>
                <DiscardRecordingButton onClick={handleDiscardRecording} />
              </div>
            </>
          ) : null}

          {state.status === "processing" ? (
            <>
              {dualSpeaker && activeLanguageLabel()}
              {languageConflict ? <div className="flex flex-1 flex-col justify-center gap-3 text-center" role="status">
                <p className="font-semibold">{languageConflict.timeReview ? "Uhrzeit prüfen" : languageConflict.autoReview && !canReuseAutoTranscript(languageConflict.autoReview) ? "Transkript prüfen" : "Sprachwahl prüfen"}</p>
                <p>{languageConflict.timeReview ? languageConflict.timeReviewStatus === "ambiguous" ? "Die Uhrzeit in der Übersetzung konnte nicht eindeutig abgeglichen werden. Die automatische Sprachausgabe ist gesperrt." : "Die Uhrzeit in der Übersetzung widerspricht dem erkannten Text. Die automatische Sprachausgabe ist gesperrt." : languageConflict.autoReview
                  ? classicAutoReviewMessage(languageConflict.autoReview)
                  : `Der erkannte Text oder die Sprachmeldung deutet auf ${languageConflict.detected === "de" ? "Deutsch" : "Kiswahili"} hin. Bitte prüfe die Richtung.`}</p>
                <p className="break-words text-sm text-muted">{languageConflict.transcript}</p>
                {languageConflict.timeReview ? <>
                  <p className="break-words text-sm text-muted">{languageConflict.proposedTranslation}</p>
                  {expectedClockTimeText(languageConflict.transcript, languageConflict.selected) && (
                    <p className="font-semibold">Erwartet laut erkanntem Text: {expectedClockTimeText(languageConflict.transcript, languageConflict.selected)}</p>
                  )}
                  <p className="text-sm">Wenn du die Übersetzung nicht sicher beurteilen kannst, brich ab. Du kannst die Aufnahme erneut verwenden.</p>
                  <button type="button" className="btn btn-secondary min-h-12" onClick={() => languageConflict.choose(false)}>Trotz Warnung übernehmen</button>
                  <button type="button" className="btn btn-secondary min-h-12" onClick={() => languageConflict.choose(null)}>Abbrechen (Aufnahme behalten)</button>
                </> : languageConflict.autoReview ? (
                  canReuseAutoTranscript(languageConflict.autoReview) ? <>
                    {languageConflict.proposedTranslation ? <>
                      <p className="text-sm">Übersetzungsvorschlag ({languageConflict.selected === "de" ? "Deutsch → Kiswahili" : "Kiswahili → Deutsch"})</p>
                      <p className="break-words text-sm text-muted">{languageConflict.proposedTranslation}</p>
                    </> : null}
                    <p className="text-sm text-muted">Bestätige nur, wenn der erkannte Text dem Gesagten entspricht. Nach der Prüfung kannst du die Übersetzung manuell abspielen.</p>
                    <button type="button" className="btn btn-primary min-h-12" onClick={() => languageConflict.choose(false)}>{languageConflict.selected === "de" ? "Deutsch → Kiswahili" : "Kiswahili → Deutsch"} bestätigen</button>
                    <button type="button" className="btn btn-secondary min-h-12" onClick={() => languageConflict.choose(true)}>{languageConflict.detected === "de" ? "Deutsch → Kiswahili" : "Kiswahili → Deutsch"} übersetzen</button>
                  </> : null
                ) : <>
                  <button type="button" className="btn btn-primary min-h-12" onClick={() => languageConflict.choose(true)}>{languageConflict.detected === "de" ? "Deutsch → Kiswahili" : "Kiswahili → Deutsch"} übersetzen</button>
                  <button type="button" className="btn btn-secondary min-h-12" onClick={() => languageConflict.choose(false)}>Gewählte Richtung beibehalten</button>
                </>}
                {languageConflict.autoReview ? <button type="button" className="btn btn-secondary min-h-12" onClick={() => languageConflict.choose(null)}>Abbrechen (Aufnahme behalten)</button> : null}
              </div> : <div className={dualSpeaker ? "flex flex-1 flex-col justify-center" : ""}><ProcessingIndicator key={processingPhase} stage={processingPhase} /></div>}
              {canDiscardProcessing ? (
                <div className="mt-3 flex justify-center">
                  <DiscardRecordingButton onClick={handleDiscardRecording} />
                </div>
              ) : languageConflict && !languageConflict.autoReview && !languageConflict.timeReview ? <button type="button" className="btn btn-secondary min-h-12" onClick={() => languageConflict.choose(null)}>Abbrechen (Aufnahme behalten)</button> : null}
            </>
          ) : null}

          {state.status === "preparing" ? (
            <div className={`flex min-h-24 flex-col items-center justify-center text-center ${dualSpeaker ? "flex-1" : ""}`}>
              <p className="font-semibold text-muted">
                {SHARED_CONVERSATION_LABELS.preparingAudio.de}
                <span className="block text-sm font-medium">
                  {SHARED_CONVERSATION_LABELS.preparingAudio.sw}
                </span>
              </p>
              {dualSpeaker ? speakerButtons() : (<button
                type="button"
                className="btn btn-primary mt-4 min-h-20 w-full touch-manipulation text-lg active:scale-[0.99]"
                disabled={recorderStatus !== "idle"}
                onClick={() => void handleStartRecording()}
              >
                <span>
                  {SHARED_CONVERSATION_LABELS.startRecording.de}
                  <span className="mt-1 block text-sm font-medium opacity-80">
                    {SHARED_CONVERSATION_LABELS.startRecording.sw}
                  </span>
                </span>
              </button>)}
              <button
                type="button"
                className="btn btn-danger translator-stop mt-2 min-h-12 w-full touch-manipulation"
                onClick={handleStopPlayback}
              >
                <span aria-hidden="true">■</span> Sprachausgabe stoppen
              </button>
            </div>
          ) : null}

          {state.status === "playing" ? (
            <div className={`flex flex-col items-center justify-center text-center ${dualSpeaker ? "flex-1" : ""}`}>
              <p className="text-sm font-semibold leading-tight text-accent-success-strong" role="status">
                Sprachausgabe läuft
                <span className="block text-xs font-medium">Inasomwa …</span>
              </p>
              <div className="mt-3 grid w-full gap-2">
                {dualSpeaker ? speakerButtons() : (<button
                  type="button"
                  className="btn btn-primary min-h-20 w-full touch-manipulation text-lg active:scale-[0.99]"
                  disabled={recorderStatus !== "idle"}
                  onClick={() => void handleStartRecording()}
                >
                  <span>
                    {SHARED_CONVERSATION_LABELS.startRecording.de}
                    <span className="mt-1 block text-sm font-medium opacity-80">
                      {SHARED_CONVERSATION_LABELS.startRecording.sw}
                    </span>
                  </span>
                </button>)}
                <button
                  type="button"
                  className="btn btn-danger translator-stop min-h-12 w-full touch-manipulation text-sm"
                  onClick={handleStopPlayback}
                >
                  <span aria-hidden="true">■</span> Sprachausgabe stoppen
                </button>
              </div>
            </div>
          ) : null}

          {state.status === "paused" ? (
            <div className={`flex min-h-24 flex-col items-center justify-center text-center ${dualSpeaker ? "flex-1" : ""}`}>
              <p className="font-semibold text-primary">Wiedergabe pausiert</p>
              {dualSpeaker && speakerButtons()}
              <div className="mt-4 grid w-full grid-cols-2 gap-2">
                <button
                  type="button"
                  className="btn btn-secondary min-h-12"
                  onClick={handleResumePlayback}
                >
                  <span aria-hidden="true">▶</span> Fortsetzen
                </button>
                <button
                  type="button"
                  className="btn btn-danger translator-stop min-h-12"
                  onClick={handleStopPlayback}
                >
                  <span aria-hidden="true">■</span> Stop
                </button>
              </div>
            </div>
          ) : null}

          {state.status === "error" ? (
            <div className={`status-note status-warning ${dualSpeaker ? "flex flex-1 flex-col justify-center" : ""}`}>
              <p className="font-semibold">
                {state.healthStatus === "auth_required"
                  ? "Anmeldung erforderlich"
                  : recorderError
                    ? "Aufnahme nicht möglich"
                    : "Übersetzung nicht möglich"}
              </p>
              <p className="mt-1">{state.errorMessage}</p>
              {state.healthStatus === "auth_required" ? (
                <Link className="btn btn-primary mt-4 min-h-12 w-full" href="/login">
                  Erneut anmelden
                </Link>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary mt-4 min-h-12 w-full"
                  onClick={handleResetError}
                >
                  <span>
                    {SHARED_CONVERSATION_LABELS.retry.de}
                    <span className="ml-1 text-sm font-medium text-muted">
                      · {SHARED_CONVERSATION_LABELS.retry.sw}
                    </span>
                  </span>
                </button>
              )}
            </div>
          ) : null}
        </section>
        <ConfirmDialog
          open={discardPendingAudioId !== null}
          title="Diese Aufnahme wirklich löschen?"
          description="Die Aufnahme kann danach nicht wiederhergestellt werden."
          confirmLabel="Aufnahme löschen"
          cancelLabel="Abbrechen"
          destructive
          onCancel={() => setDiscardPendingAudioId(null)}
          onConfirm={() => {
            const turnId = discardPendingAudioId;
            setDiscardPendingAudioId(null);
            if (turnId) void removePersistedPendingAudio(turnId).catch(() => undefined);
          }}
        />

        {speechFeedback ? (
          <div
            className={`status-note mt-3 ${
              speechFeedback.kind === "autoplay-blocked"
                ? "status-info"
                : "status-warning"
            }`}
            role="status"
          >
            {speechFeedback.message}
          </div>
        ) : null}

        <section className="mt-4 border-y border-soft py-4" aria-label="Sprachausgabe">
          <div className={`flex items-center justify-between gap-4 ${dualSpeaker ? "flex-wrap" : ""}`}>
            <label className={`text-sm font-medium text-primary ${dualSpeaker ? "min-w-0 flex-1 break-words" : ""}`} htmlFor="translator-auto-play">
              Übersetzung automatisch vorlesen
            </label>
            <button
              id="translator-auto-play"
              type="button"
              role="switch"
              aria-checked={state.autoPlay}
              disabled={controlsLocked}
              className={`relative h-10 w-20 shrink-0 rounded-full border p-1 transition ${
                state.autoPlay
                  ? "border-success-strong bg-accent-success"
                  : "border-strong bg-surface-elevated"
              }`}
              onClick={() => dispatch({ type: "TOGGLE_AUTO_PLAY" })}
            >
              <span
                className={`flex h-7 w-9 items-center justify-center rounded-full bg-surface text-[10px] font-bold text-primary shadow-soft transition ${
                  state.autoPlay ? "translate-x-8" : "translate-x-0"
                }`}
              >
                {state.autoPlay ? "AN" : "AUS"}
              </span>
            </button>
          </div>

          <div className="mt-3 border-t border-soft pt-3">
            <div className={`flex items-center justify-between gap-3 text-sm ${dualSpeaker ? "flex-wrap" : ""}`}>
              <SpeechVoiceSelect useSlots={!!speechProfiles} voice={voice} onChange={setVoice} disabled={controlsLocked} responsive={dualSpeaker} />
              <label className="font-medium text-primary" htmlFor="translator-speech-speed">
                Sprechtempo
              </label>
              <output
                className="min-w-12 text-right font-semibold tabular-nums text-primary"
                htmlFor="translator-speech-speed"
              >
                {formatSpeechSpeed(speechSpeed)}×
              </output>
            </div>
            <input
              id="translator-speech-speed"
              type="range"
              min={MIN_SPEECH_SPEED}
              max={MAX_SPEECH_SPEED}
              step={SPEECH_SPEED_STEP}
              value={speechSpeed}
              disabled={controlsLocked}
              aria-label={`Sprechtempo: ${formatSpeechSpeed(speechSpeed)}-fach`}
              className="h-11 w-full cursor-pointer touch-manipulation accent-[color:var(--accent-cta)] disabled:cursor-not-allowed disabled:opacity-60"
              onChange={(event) => setSpeechSpeed(Number(event.target.value))}
            />
          </div>
        </section>

        <details className="order-2 mt-5 rounded-xl border border-soft bg-surface">
          <summary className="flex min-h-12 cursor-pointer items-center justify-between px-4 py-3 font-medium text-primary">
            <span>⚙ Erweiterte Einstellungen</span>
            {diagnosticsSettings.diagnosticsSharingEnabled ? (
              <span className="text-xs font-normal text-muted">Diagnose aktiviert</span>
            ) : null}
          </summary>
          <section className="border-t border-soft p-5" aria-labelledby="diagnostics-heading">
          <h2 id="diagnostics-heading" className="text-lg font-semibold text-primary">
            Datenschutz &amp; Diagnose
          </h2>
          <p className="mt-2 text-sm text-muted">
            Die Übersetzerfunktion verarbeitet Aufnahmen und Texte für Erkennung, Übersetzung und Sprachausgabe.
            OpenAI erhält deine Aufnahme und den erkannten Text. Für die Übersetzung wird die Speicherung der KI-Antwort deaktiviert; separate Anbieter-Aufbewahrung kann weiterhin gelten.
            Ausstehende Aufnahmen bleiben lokal bis zum Verarbeiten, Verwerfen oder Ablauf von 24 Stunden erhalten. Bei geschlossenem Browser erfolgt die Löschung beim nächsten Zugriff.
            Die Diagnoseschalter steuern davon getrennte, freiwillige Funktionen.
            {speechProfiles ? " Azure Speech kann den Zieltext in Germany West Central vorlesen. Die Spracherkennung und Übersetzung erfolgen über OpenAI." : " Die Übersetzung nutzt OpenAI."}
          </p>
          <div className="mt-4 flex items-start justify-between gap-4">
            <div>
              <label className="font-medium text-primary" htmlFor="diagnostics-sharing">
                Diagnose- &amp; Verbesserungsdaten teilen
              </label>
              <p className="mt-1 text-sm text-muted">
                {REMOTE_TRANSLATOR_TELEMETRY_ENABLED ? "Hilft uns, Fehler, Geschwindigkeit und Qualität zu verbessern. Es werden pseudonyme technische Daten übertragen." : "Die Übertragung technischer Diagnosedaten ist derzeit deaktiviert."}
              </p>
            </div>
            <button
              id="diagnostics-sharing"
              type="button"
              role="switch"
              aria-checked={diagnosticsSettings.diagnosticsSharingEnabled}
              className={`relative h-10 w-20 shrink-0 rounded-full border p-1 transition ${
                diagnosticsSettings.diagnosticsSharingEnabled
                  ? "border-success-strong bg-accent-success"
                  : "border-strong bg-surface-elevated"
              }`}
              onClick={() => updateDiagnosticsSetting(
                "diagnosticsSharingEnabled",
                !diagnosticsSettings.diagnosticsSharingEnabled,
              )}
            >
              <span className={`flex h-7 w-9 items-center justify-center rounded-full bg-surface text-[10px] font-bold shadow-soft transition ${
                diagnosticsSettings.diagnosticsSharingEnabled ? "translate-x-8" : "translate-x-0"
              }`}>
                {diagnosticsSettings.diagnosticsSharingEnabled ? "AN" : "AUS"}
              </span>
            </button>
          </div>
          <div className="mt-4 border-t border-soft pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <label className="font-medium text-primary" htmlFor="quality-content-sharing">
                  Textkorrekturen zur Qualitätsverbesserung teilen
                </label>
                <p className="mt-1 text-sm text-muted">
                  Erlaubt künftig die Übertragung ausdrücklich gespeicherter Transkriptkorrekturen. Technische Diagnose allein enthält keine Gesprächsinhalte.
                </p>
              </div>
              <input
                id="quality-content-sharing"
                type="checkbox"
                className="mt-1 h-6 w-6 shrink-0 accent-[color:var(--accent-cta)]"
                checked={diagnosticsSettings.qualityContentSharingEnabled}
                onChange={(event) => updateDiagnosticsSetting(
                  "qualityContentSharingEnabled",
                  event.target.checked,
                )}
              />
            </div>
          </div>
          <div className="mt-4 border-t border-soft pt-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <label className="font-medium text-primary" htmlFor="speech-sharing">
                  Text, Mikrofonaufnahme und Sprachausgabe für lokale Diagnosen aufbewahren
                </label>
                <p className="mt-1 text-sm text-muted">
                  Gilt für neue Aufnahmen und ihre Sprachausgabe ab der Zustimmung. Ein ZIP-Download braucht eine separate Bestätigung. Ausschalten löscht lokale Diagnosebestände. Im internen Sprach-Qualitätsmodus sind gesondert aktivierte Vergleichsanfragen möglich.
                </p>
              </div>
              <input
                id="speech-sharing"
                type="checkbox"
                className="mt-1 h-6 w-6 shrink-0 accent-[color:var(--accent-cta)]"
                checked={diagnosticsSettings.speechSampleSharingEnabled}
                onChange={(event) => updateDiagnosticsSetting(
                  "speechSampleSharingEnabled",
                  event.target.checked,
                )}
              />
            </div>
          </div>
          {INTERNAL_TRANSLATOR_QA_ENABLED ? (
            <div className="mt-4 border-t border-soft pt-4">
              <label className="flex items-center gap-3 font-medium text-primary">
                <input
                  type="checkbox"
                  className="h-6 w-6 accent-[color:var(--accent-cta)]"
                  checked={diagnosticsSettings.internalQaModeEnabled}
                  onChange={(event) => updateDiagnosticsSetting(
                    "internalQaModeEnabled",
                    event.target.checked,
                  )}
                />
                Sprach-Qualitätsmodus (interner Test)
              </label>
              <p className="mt-2 text-sm text-muted">
                Speichert für interne Tests erkannte Sprache und – wenn erlaubt – Audio lokal. Bei Realtime-Turns wird dieselbe Aufnahme zusätzlich über die sichere Erkennung verglichen; Übersetzung und Vorlesen warten nicht darauf.
              </p>
              {diagnosticsSettings.internalQaModeEnabled ? (
                <div className="mt-3">
                  <p className="text-sm font-medium text-primary">
                    Nächsten Fehler einmalig simulieren
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    Nur interner Test. Der gewählte Fehler wird genau bei der nächsten Aufnahme simuliert.
                  </p>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {(Object.entries(QA_FAILURE_LABELS) as Array<
                      [keyof typeof QA_FAILURE_LABELS, string]
                    >).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        className={`btn min-h-11 text-sm ${
                          qaNextFailure === value ? "btn-primary" : "btn-secondary"
                        }`}
                        onClick={() => {
                          setQaLastResult(null);
                          setQaNextFailure(qaNextFailure === value ? null : value);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {qaNextFailure ? (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-soft p-2 text-xs" role="status">
                      <span>Nächster Test: {QA_FAILURE_LABELS[qaNextFailure]}</span>
                      <button type="button" className="btn btn-ghost min-h-10 px-3 text-xs" onClick={() => setQaNextFailure(null)}>Abbrechen</button>
                    </div>
                  ) : null}
                  {qaLastResult ? <p className="status-note status-info mt-2 text-sm" role="status">{qaLastResult}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          </section>
        </details>

        <section className="order-1 mt-7" aria-labelledby="conversation-heading">
          <div className="flex items-center justify-between gap-4">
            <h2 id="conversation-heading" className="text-xl font-semibold">Gespräch</h2>
            <button
              type="button"
              className="btn btn-utility min-h-11 px-3 text-sm text-accent-danger-strong"
              disabled={
                (state.entries.length === 0 && failedReportTurns.length === 0) ||
                controlsLocked
              }
              onClick={handleClearHistory}
            >
              Gespräch löschen
            </button>
          </div>

          {state.entries.length === 0 && postConversationReviewCandidateCount === 0 ? (
            <div className="mt-3 border-y border-soft py-8 text-center text-sm text-muted">
              Noch keine Übersetzungen
            </div>
          ) : (
            <>
            {INTERNAL_TRANSLATOR_QA_ENABLED &&
            diagnosticsSettings.internalQaModeEnabled ? (
              <div
                ref={reviewSectionRef}
                className="mt-3 scroll-mt-4 rounded-xl border border-soft bg-surface p-3"
                tabIndex={-1}
              >
                <button
                  type="button"
                  className="btn btn-secondary min-h-11 w-full"
                  aria-expanded={postConversationReviewOpen}
                  disabled={postConversationReviewCandidateCount === 0}
                  onClick={() => {
                    setPostConversationReviewOpen((open) => {
                      if (!open) requestAnimationFrame(() => {
                        const firstCandidate = document.querySelector<HTMLElement>(
                          '[data-review-candidate="true"]',
                        );
                        const target = firstCandidate ?? reviewSectionRef.current;
                        target?.scrollIntoView({
                          behavior: "smooth",
                          block: "start",
                        });
                        target?.focus({ preventScroll: true });
                      });
                      return !open;
                    });
                  }}
                >
                  {postConversationReviewPendingCount > 0
                    ? `Qualitätsprüfung (${postConversationReviewPendingCount} offen)`
                    : postConversationReviewReviewedCount > 0
                      ? "Qualitätsprüfung abgeschlossen"
                      : "Qualitätsprüfung (0 offen)"}
                </button>
                <p className="mt-2 text-center text-xs text-muted">
                  {postConversationReviewPendingCount === 0 && postConversationReviewReviewedCount > 0
                    ? "Alle ausgewählten Passagen wurden geprüft."
                    : postConversationReviewCandidateCount === 0
                      ? "Für dieses Gespräch gibt es aktuell keine auffälligen Passagen zum Prüfen."
                    : postConversationReviewOpen
                      ? "Die ausgewählten Passagen sind jetzt direkt unterhalb markiert."
                      : "Prüft automatisch ausgewählte Gesprächspassagen. Jeder Turn kann zusätzlich direkt über Rückmeldung korrigiert werden."}
                </p>
              </div>
            ) : null}
            <div className="mt-3 space-y-3">
              {state.entries.map((entry, index) => {
                const isActive = state.activePlaybackEntryId === entry.id;
                const playbackState = !isActive
                  ? "idle"
                  : state.status === "paused"
                    ? "paused"
                    : playbackReady
                      ? "playing"
                      : "preparing";
                const speechReview = qualityByTurnRef.current.get(entry.id) ?? null;
                const speechReviewEnabled =
                  INTERNAL_TRANSLATOR_QA_ENABLED &&
                  postConversationReviewOpen &&
                  postConversationReviewCandidateIds.has(entry.id) &&
                  speechReview !== null;

                return (
                  <TranslationCard
                    key={entry.id}
                    entry={entry}
                    isLatest={index === 0}
                    playbackState={playbackState}
                    playbackDisabled={controlsLocked}
                    feedbackDisabled={controlsLocked}
                    feedbackSaved={savedFeedbackIds.has(entry.id)}
                    onPlay={() => void handlePlayback(entry, false)}
                    onPause={handlePausePlayback}
                    onResume={handleResumePlayback}
                    onStop={handleStopPlayback}
                    onFeedback={() => setFeedbackEntryId(entry.id)}
                    correctedTranscript={
                      speechReviewEnabled ? speechReview.correctedTranscript : null
                    }
                    recognitionReviewStatus={
                      speechReviewEnabled ? speechReview.recognitionReviewStatus : null
                    }
                    reviewOrigin={(diagnosticEventsByTurnRef.current.get(entry.id) ?? [])
                      .some((event) => event.eventOrigin === "qa_simulation")
                      ? "qa_simulation"
                      : "organic_runtime"}
                    onAcceptTranscript={
                      speechReviewEnabled
                        ? () => handleAcceptTranscript(entry.id)
                        : undefined
                    }
                    onSaveTranscriptCorrection={speechReviewEnabled
                      ? (correctedTranscript) =>
                          handleTranscriptCorrection(entry, correctedTranscript)
                      : undefined}
                    benchmarkComparison={
                      INTERNAL_TRANSLATOR_QA_ENABLED && diagnosticsSettings.internalQaModeEnabled
                        ? sameAudioBenchmarksByTurnRef.current.get(entry.id) ?? null
                        : null
                    }
                    onBenchmarkReview={
                      INTERNAL_TRANSLATOR_QA_ENABLED && diagnosticsSettings.internalQaModeEnabled
                        ? (status, correctedTranscript) =>
                            handleBenchmarkReview(entry.id, status, correctedTranscript)
                        : undefined
                    }
                  />
                );
              })}
            </div>
            </>
          )}
          {INTERNAL_TRANSLATOR_QA_ENABLED &&
          diagnosticsSettings.internalQaModeEnabled &&
          postConversationReviewOpen &&
          failedSpeechReviewTurnIds.length > 0 ? (
            <div className="mt-4 space-y-2" aria-label="Sprachqualität fehlgeschlagener Turns">
              {failedPostConversationReviewCandidateIds.flatMap((turnId) => {
                const sample = qualityByTurnRef.current.get(turnId);
                return sample
                  ? [
                      <SpeechReviewPanel
                        key={turnId}
                        sample={sample}
                        reviewOrigin={(diagnosticEventsByTurnRef.current.get(turnId) ?? [])
                          .some((event) => event.eventOrigin === "qa_simulation")
                          ? "qa_simulation"
                          : "organic_runtime"}
                        onAccept={() => handleAcceptTranscript(turnId)}
                        onCorrect={(value) =>
                          handleFailedTranscriptCorrection(turnId, value)}
                      />,
                    ]
                  : [];
              })}
            </div>
          ) : null}
          <div className="mt-4">
              <button
                type="button"
                className="btn btn-secondary min-h-12 w-full"
                onClick={handleExportReport}
              >
                Testreport exportieren
              </button>
              <button
                type="button"
                className="btn btn-secondary mt-2 min-h-12 w-full"
                disabled={!diagnosticsSettings.speechSampleSharingEnabled}
                onClick={() => void handleExportDiagnosticBundle()}
              >
                Diagnosepaket mit Text und Audio exportieren
              </button>
              {state.entries.length === 0 && failedReportTurns.length === 0 && lastIncident ? (
                <button
                  type="button"
                  className="btn btn-secondary mt-2 min-h-12 w-full"
                  onClick={() => void handleExportLastIncident()}
                >
                  Letzte Diagnose exportieren
                </button>
              ) : null}
              {(lastIncident?.audio.length || lastIncident?.speechEvidence) && diagnosticsSettings.speechSampleSharingEnabled ? (
                <button type="button" className="btn btn-secondary mt-2 min-h-12 w-full"
                  onClick={() => void handleExportLastIncidentEvidence()}>
                  Frühere Diagnose mit Text und Audio exportieren
                </button>
              ) : null}
              <button type="button" className="btn btn-secondary mt-2 min-h-12 w-full" onClick={handleDeleteDiagnosticEvidence}>
                Lokale Diagnosedaten löschen
              </button>
              <p className="mt-2 text-xs text-muted">
                Der Testreport enthält technische Angaben. Das ZIP kann freigegebene Gesprächsinhalte enthalten und wird nur heruntergeladen.
                Aufnahmen zur Wiederaufnahme werden unabhängig von der Diagnose nach 24 Stunden gelöscht, sobald der Browser die Bereinigung ausführen kann.
              </p>
              {diagnosticPrivacyError ? <p role="alert">{diagnosticPrivacyError}</p> : null}
          </div>
        </section>
        <TranslatorBuildMarker
          reportRevision={CLASSIC_TRANSLATOR_REPORT_REVISION}
          buildMetadata={buildMetadataRef.current}
        />
      </div>
      <TurnFeedbackSheet
        entry={feedbackEntry}
        open={Boolean(feedbackEntry)}
        speechSample={feedbackEntry
          ? qualityByTurnRef.current.get(feedbackEntry.id) ?? null
          : null}
        comparison={feedbackEntry
          ? sameAudioBenchmarksByTurnRef.current.get(feedbackEntry.id) ?? null
          : null}
        internalQaMode={INTERNAL_TRANSLATOR_QA_ENABLED && diagnosticsSettings.internalQaModeEnabled}
        onClose={() => setFeedbackEntryId(null)}
        onCaptured={handleFeedbackCaptured}
        onSaved={handleFeedbackSaved}
        onSyncFailed={handleFeedbackSyncFailed}
        onSyncOpportunity={flushPendingFeedback}
        getFeedbackOwnerId={() => feedbackOwnerIdRef.current}
      />
    </main>
  );
}
