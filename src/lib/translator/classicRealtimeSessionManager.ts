import type { RealtimeCommitEvidence } from "./transcriptionProvenance";
import type {
  ClassicRealtimeTranscriptionResult,
  ClassicTranscriptionFallbackReason,
} from "@/lib/translator/classicRealtimeTranscription";
import type { RealtimeTranscriptionDiagnosticEvent } from "@/lib/translator/live/v2/realtimeTranscriptionClient";
import type { TranslationDiagnostics, TranscriptionPath } from "@/lib/translator/types";

export const CLASSIC_REALTIME_IDLE_TTL_MS = 120_000;
export const CLASSIC_REALTIME_RECONNECT_DELAY_MS = 1_000;
export const CLASSIC_REALTIME_FINAL_TIMEOUT_MS = 3_000;
export const CLASSIC_DIRECTED_SETUP_TIMEOUT_MS = 3_500;
export const CLASSIC_REALTIME_FINALIZATION_FAILURE_THRESHOLD = 2;
export const CLASSIC_REALTIME_CIRCUIT_BREAKER_TURNS = 2;
export const CLASSIC_REALTIME_SEMANTIC_FAILURE_THRESHOLD = 2;
export const CLASSIC_REALTIME_SEMANTIC_CIRCUIT_BREAKER_TURNS = 2;

export type ClassicRealtimeConnectionStateTimelineEntry = {
  at: string;
  connectionState: RTCPeerConnectionState;
  iceConnectionState: RTCIceConnectionState;
  signalingState: RTCSignalingState;
  reasonContext: string;
  event: RealtimeTranscriptionDiagnosticEvent["stage"];
};

export type ClassicRealtimeSessionState =
  | "idle"
  | "connecting"
  | "ready"
  | "recording"
  | "finalizing"
  | "reconnecting"
  | "closed"
  | "failed";

export type ClassicRealtimeConnectionReason =
  | "initial_background_warm"
  | "reconnect"
  | "idle_restart"
  | "directed_recording_start";

export type ClassicRealtimeConnectionAttempt = {
  connectionAttemptId: string;
  connectionId: string;
  reason: ClassicRealtimeConnectionReason;
  startedAt: string;
  endedAt: string | null;
  status: "connecting" | "success" | "failed" | "cancelled";
  sessionRequestStartedAt: string | null;
  sessionResponseAt: string | null;
  sessionRouteMs: number | null;
  peerConnectionCreatedAt: string | null;
  offerCreatedAt: string | null;
  sdpRequestStartedAt: string | null;
  sdpResponseAt: string | null;
  sdpHttpStatus: number | null;
  sdpRequestId: string | null;
  sdpMs: number | null;
  remoteDescriptionSetAt: string | null;
  dataChannelOpenedAt: string | null;
  connectionReadyAt: string | null;
  totalSetupMs: number | null;
  errorStage: string | null;
  errorType: string | null;
  errorCode: string | null;
  sanitizedErrorMessage: string | null;
};

type RealtimeTransport = {
  connect: (stream: MediaStream, captureGeneration?: number) => Promise<void>;
  finalizeTurn: (signal?: AbortSignal) => Promise<string>;
  getPendingCommitPhase?: () => "awaiting_ack" | "awaiting_final" | null;
  getFinalizedItem?: () => RealtimeCommitEvidence | null;
  clearTurn: () => void;
  setInputEnabled: (enabled: boolean, expectedGeneration?: number) => Promise<void>;
  replaceInputStream: (stream: MediaStream, captureGeneration: number) => Promise<void>;
  disconnect: (reason?: string) => void;
};

type RealtimeTransportHandlers = {
  onDelta: (delta: string) => void;
  onError: () => void;
  onDiagnosticEvent?: (event: RealtimeTranscriptionDiagnosticEvent) => void;
};

type ManagerDependencies = {
  createTransport: (handlers: RealtimeTransportHandlers, sourceLanguage?: "de" | "sw") => RealtimeTransport;
  releaseMicrophone: () => void;
  now?: () => number;
  wallNow?: () => number;
  randomId?: () => string;
  setTimer?: (callback: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  idleTtlMs?: number;
  reconnectDelayMs?: number;
  finalTimeoutMs?: number;
  realtimeEnabled?: boolean;
  directedSessions?: boolean;
  finalizationFailureThreshold?: number;
  circuitBreakerTurns?: number;
  semanticFailureThreshold?: number;
  semanticCircuitBreakerTurns?: number;
};

export type ClassicRealtimeTurnHandle = {
  turnToken: string;
  explicitUpload?: boolean;
  realtimeLanguage?: "de" | "sw";
  transcriptionPath: TranscriptionPath;
  fallbackReason: ClassicTranscriptionFallbackReason | null;
  transcriptionPathDecisionAt: string;
  transcriptionPathDecisionReason:
    | "warm_realtime_ready"
    | "directed_realtime_ready"
    | "realtime_not_ready_at_recording_start"
    | "realtime_temporarily_bypassed";
  connectionId: string | null;
  realtimeConnectionReadyAtRecordingStart: string | null;
  realtimeConnectionReused: boolean;
  realtimeConnectionAgeAtRecordingStartMs: number | null;
  warmStart: boolean;
  connectionLostDuringRecording: boolean;
  onFirstDelta?: () => void;
  firstDeltaSeen: boolean;
  backgroundConnectionAttemptId: string | null;
  realtimeSetupMs: number | null;
  realtimeTransportReady: boolean;
  realtimeInputTrackGeneration: number | null;
  realtimeInputTrackBound: boolean;
  circuitBreakerBypassed: boolean;
  semanticCircuitBreakerBypassed: boolean;
  semanticCircuitBreakerProbe: boolean;
  activationPromise: Promise<void> | null;
  trackRebindStartedAt: string | null;
  trackRebindCompletedAt: string | null;
  trackRebindMs: number | null;
  trackRebindOutcome: NonNullable<TranslationDiagnostics["trackRebindOutcome"]> | null;
  senderHadTrackBeforeRebind: boolean | null;
  connectionStateBeforeRebind: RTCPeerConnectionState | null;
  connectionStateAfterRebind: RTCPeerConnectionState | null;
};

type InternalAttempt = ClassicRealtimeConnectionAttempt & {
  startedMonotonic: number;
};

function hasTranscriptContent(text: string) {
  return /[\p{L}\p{N}]/u.test(text);
}

function safeErrorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : "Realtime connection failed";
  return message.slice(0, 500);
}

function diagnosticDuration(value: number | undefined) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.round(value)
    : null;
}

export class ClassicRealtimeSessionManager {
  private state: ClassicRealtimeSessionState = "idle";
  private transport: RealtimeTransport | null = null;
  private connectionPromise: Promise<void> | null = null;
  private stream: MediaStream | null = null;
  private captureGeneration = 0;
  private finalizationAbort: AbortController | null = null;
  private trackRebindTurn: ClassicRealtimeTurnHandle | null = null;
  private turnCleanup: Promise<void> | null = null;
  private activeTurn: ClassicRealtimeTurnHandle | null = null;
  private connectionId: string | null = null;
  private connectionReadyAt: string | null = null;
  private connectionReadyMonotonic: number | null = null;
  private connectionGeneration = 0;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private attempts: InternalAttempt[] = [];
  private reconnectCount = 0;
  private lastCloseReason: string | null = null;
  private disposed = false;
  private consecutiveFinalizationFailures = 0;
  private finalizationFailureCount = 0;
  private circuitBreakerTurnsRemaining = 0;
  private circuitBreakerTrips = 0;
  private consecutiveSemanticFailures = 0;
  private semanticCircuitBreakerTurnsRemaining = 0;
  private semanticCircuitBreakerTrips = 0;
  private semanticProbePending = false;
  private realtimeConnectionStateTimeline: ClassicRealtimeConnectionStateTimelineEntry[] = [];

  constructor(private readonly dependencies: ManagerDependencies) {}

  getState() {
    return this.state;
  }

  prepareTurn(
    stream: MediaStream,
    onFirstDelta?: () => void,
    explicitUpload = false,
    realtimeLanguage?: "de" | "sw",
  ): ClassicRealtimeTurnHandle {
    if (this.disposed) throw new Error("classic_realtime_manager_closed");
    if (this.activeTurn) throw new Error("classic_realtime_turn_already_active");
    this.cancelIdleTimer();
    if (explicitUpload || realtimeLanguage) {
      this.cancelReconnectTimer();
      if (this.transport || this.connectionPromise) {
        this.invalidateConnection(realtimeLanguage ? "classic_directed_new_turn" : "classic_explicit_upload", false);
        this.markConnectingAttemptsCancelled();
      }
    }
    this.stream = stream;
    const decisionAt = this.isoNow();
    const realtimeEnabled = !explicitUpload && this.dependencies.realtimeEnabled !== false;
    const circuitBreakerBypassed = this.circuitBreakerTurnsRemaining > 0;
    const semanticCircuitBreakerBypassed =
      this.semanticCircuitBreakerTurnsRemaining > 0;
    const ready = realtimeEnabled && !circuitBreakerBypassed &&
      !semanticCircuitBreakerBypassed &&
      this.state === "ready" && Boolean(this.transport && this.connectionId);
    const fallbackReason: ClassicTranscriptionFallbackReason | null = ready
      ? null
      : !realtimeEnabled
        ? "realtime_disabled"
        : semanticCircuitBreakerBypassed
          ? "realtime_semantic_circuit_breaker"
        : circuitBreakerBypassed
          ? "realtime_circuit_breaker"
          : "realtime_not_ready_at_recording_start";
    const connectionAge =
      ready && this.connectionReadyMonotonic !== null
        ? this.now() - this.connectionReadyMonotonic
        : null;
    const handle: ClassicRealtimeTurnHandle = {
      turnToken: this.id(),
      explicitUpload,
      ...(realtimeLanguage ? { realtimeLanguage } : {}),
      transcriptionPath: ready ? "realtime" : "audio_upload_fallback",
      fallbackReason,
      transcriptionPathDecisionAt: decisionAt,
      transcriptionPathDecisionReason: ready
        ? "warm_realtime_ready"
        : circuitBreakerBypassed || semanticCircuitBreakerBypassed || !realtimeEnabled
          ? "realtime_temporarily_bypassed"
          : "realtime_not_ready_at_recording_start",
      connectionId: ready ? this.connectionId : null,
      realtimeConnectionReadyAtRecordingStart: ready
        ? this.connectionReadyAt
        : null,
      realtimeConnectionReused: ready,
      realtimeConnectionAgeAtRecordingStartMs:
        connectionAge !== null && connectionAge >= 0
          ? Math.round(connectionAge)
          : null,
      warmStart: ready,
      connectionLostDuringRecording: false,
      onFirstDelta,
      firstDeltaSeen: false,
      backgroundConnectionAttemptId: null,
      // Warm turns reuse an existing connection; its one-time setup cost belongs
      // to the connection attempt, not to every subsequent turn.
      realtimeSetupMs: null,
      realtimeTransportReady: ready,
      realtimeInputTrackGeneration: null,
      realtimeInputTrackBound: false,
      circuitBreakerBypassed,
      semanticCircuitBreakerBypassed,
      semanticCircuitBreakerProbe: ready && this.semanticProbePending,
      activationPromise: null,
      trackRebindStartedAt: null,
      trackRebindCompletedAt: null,
      trackRebindMs: null,
      trackRebindOutcome: null,
      senderHadTrackBeforeRebind: null,
      connectionStateBeforeRebind: null,
      connectionStateAfterRebind: null,
    };
    this.activeTurn = handle;
    this.state = "recording";

    return handle;
  }

  /** Prepare a fresh session before showing the active recording state. A failed
   * or late setup stays upload-only for the entire turn. */
  async prepareDirectedConnection(handle: ClassicRealtimeTurnHandle, captureGeneration: number) {
    this.assertActive(handle);
    if (!handle.realtimeLanguage || !this.dependencies.directedSessions ||
      this.dependencies.realtimeEnabled === false || handle.circuitBreakerBypassed || handle.semanticCircuitBreakerBypassed) return;
    this.captureGeneration = captureGeneration;
    try {
      await this.withTimeout(this.ensureConnected("directed_recording_start"), CLASSIC_DIRECTED_SETUP_TIMEOUT_MS);
      this.assertActive(handle);
      if (!this.transport || !this.connectionId) throw new Error("directed_connection_failed");
      handle.transcriptionPath = "realtime";
      handle.fallbackReason = null;
      handle.transcriptionPathDecisionAt = this.isoNow();
      handle.transcriptionPathDecisionReason = "directed_realtime_ready";
      handle.connectionId = this.connectionId;
      handle.realtimeConnectionReadyAtRecordingStart = this.connectionReadyAt;
      handle.realtimeTransportReady = true;
      handle.realtimeInputTrackGeneration = captureGeneration;
      handle.realtimeInputTrackBound = false;
      handle.semanticCircuitBreakerProbe = this.semanticProbePending;
    } catch (error) {
      this.assertActive(handle);
      handle.fallbackReason = error instanceof Error && error.message === "classic_transcript_timeout"
        ? "connection_timeout" : "connection_failure";
      handle.transcriptionPathDecisionAt = this.isoNow();
      handle.realtimeTransportReady = false;
      handle.realtimeInputTrackBound = false;
      const attempt = this.attempts.find(item => item.connectionAttemptId === handle.backgroundConnectionAttemptId);
      if (attempt && attempt.status === "connecting") {
        attempt.status = "failed";
        attempt.endedAt = this.isoNow();
        attempt.totalSetupMs = this.elapsedSince(attempt.startedMonotonic);
        attempt.errorStage = "directed_setup";
        attempt.errorCode = handle.fallbackReason;
      }
      handle.realtimeSetupMs = attempt?.totalSetupMs ?? null;
      this.invalidateConnection("classic_directed_setup_failed", false);
    }
  }

  recordingStarted(
    handle: ClassicRealtimeTurnHandle,
    stream: MediaStream,
    captureGeneration = 0,
  ) {
    this.assertActive(handle);
    if (handle.activationPromise) return handle.activationPromise;
    this.stream = stream;
    this.captureGeneration = captureGeneration;
    const latestState = this.realtimeConnectionStateTimeline.at(-1);
    if (latestState) {
      this.realtimeConnectionStateTimeline.push({
        ...latestState,
        at: this.isoNow(),
        reasonContext: "recording_start",
        event: "connection_state_changed",
      });
    }
    if (handle.transcriptionPath === "realtime") {
      const transport = this.transport;
      handle.activationPromise = (async () => {
        try {
          if (this.turnCleanup) await this.turnCleanup;
          if (this.activeTurn !== handle) return;
          if (!transport || transport !== this.transport) {
            throw new Error("transcription_transport_unavailable");
          }
          if (handle.realtimeLanguage) {
            // The fresh connection already negotiated this exact capture track.
            await this.withTimeout(transport.setInputEnabled(true, captureGeneration), 1_000);
            if (this.activeTurn !== handle || transport !== this.transport) return;
            handle.realtimeInputTrackGeneration = captureGeneration;
            handle.realtimeInputTrackBound = true;
            return;
          }
          transport.clearTurn();
          this.trackRebindTurn = handle;
          try {
            await transport.replaceInputStream(stream, captureGeneration);
          } finally {
            if (this.trackRebindTurn === handle) this.trackRebindTurn = null;
          }
          if (this.activeTurn !== handle) return;
          handle.realtimeInputTrackGeneration = captureGeneration;
          handle.realtimeInputTrackBound = true;
          await transport.setInputEnabled(true, captureGeneration);
        } catch (error) {
          if (this.activeTurn !== handle) return;
          handle.transcriptionPath = "audio_upload_fallback";
          if (handle.fallbackReason !== "connection_lost_during_recording") {
            handle.fallbackReason = "realtime_track_rebind_failed";
          }
          handle.transcriptionPathDecisionReason = "realtime_temporarily_bypassed";
          handle.connectionLostDuringRecording = true;
          handle.trackRebindOutcome ??=
            error instanceof Error && error.message.includes("timeout")
              ? "timeout"
              : error instanceof Error && error.message.includes("sender")
                ? "sender_unavailable"
                : error instanceof Error && error.name === "AbortError"
                  ? "stale_generation"
                  : "connection_failed";
          handle.trackRebindCompletedAt ??= this.isoNow();
          if (handle.trackRebindStartedAt && handle.trackRebindMs === null) {
            const elapsed = Date.parse(handle.trackRebindCompletedAt) -
              Date.parse(handle.trackRebindStartedAt);
            handle.trackRebindMs = Number.isFinite(elapsed) && elapsed >= 0
              ? elapsed : null;
          }
          if (transport === this.transport) {
            this.invalidateConnection("classic_turn_track_rebind_failed", true);
          }
        }
      })();
      return handle.activationPromise;
    }
    if (handle.transcriptionPath === "audio_upload_fallback") {
      if (!this.dependencies.directedSessions && !handle.explicitUpload && !handle.circuitBreakerBypassed && this.dependencies.realtimeEnabled !== false) {
        const connectingAttempt = [...this.attempts]
          .reverse()
          .find((attempt) => attempt.status === "connecting");
        if (connectingAttempt) {
          handle.backgroundConnectionAttemptId =
            connectingAttempt.connectionAttemptId;
        }
        void this.ensureConnected(this.connectionReason()).catch(() => undefined);
      }
    }
    handle.activationPromise = Promise.resolve();
    return handle.activationPromise;
  }

  async abortTurn(handle: ClassicRealtimeTurnHandle) {
    if (this.activeTurn !== handle) return;
    const finalizing = this.state === "finalizing";
    this.activeTurn = null;
    const transport = this.transport;
    if (handle.realtimeLanguage) {
      this.finalizationAbort?.abort();
      this.invalidateConnection("classic_directed_turn_aborted", false);
      this.markConnectingAttemptsCancelled();
      this.scheduleIdleTimer();
      return;
    }

    // A committed transcript can arrive after abort. Close that connection
    // because its final result cannot be attributed to a subsequent turn.
    if (finalizing) {
      this.finalizationAbort?.abort();
      this.invalidateConnection("classic_turn_aborted_after_commit", false);
    }
    this.state = this.transport && this.connectionId
      ? "ready"
      : this.connectionPromise ? "connecting" : "failed";
    this.scheduleIdleTimer();
    if (finalizing || !transport || !this.connectionId) return;

    const previousCleanup = this.turnCleanup;
    const cleanup = (async () => {
      if (previousCleanup) await previousCleanup.catch(() => undefined);
      if (transport !== this.transport) return;
      try {
        await this.withTimeout((async () => {
          await transport.setInputEnabled(false);
          await handle.activationPromise;
        })(), this.dependencies.finalTimeoutMs ?? CLASSIC_REALTIME_FINAL_TIMEOUT_MS);
        if (transport === this.transport) transport.clearTurn();
      } catch {
        if (transport !== this.transport) return;
        this.invalidateConnection("classic_turn_cleanup_failed", false);
        throw new Error("classic_turn_cleanup_failed");
      }
    })();
    this.turnCleanup = cleanup;
    try {
      await cleanup;
    } finally {
      if (this.turnCleanup === cleanup) this.turnCleanup = null;
    }
  }

  async finishTurn(
    handle: ClassicRealtimeTurnHandle,
  ): Promise<ClassicRealtimeTranscriptionResult> {
    this.assertActive(handle);
    await handle.activationPromise;
    this.assertActive(handle);
    if (
      handle.transcriptionPath !== "realtime" ||
      handle.connectionLostDuringRecording ||
      !this.transport ||
      handle.connectionId !== this.connectionId
    ) {
      await this.finishFallbackTurn(handle);
      return {
        ok: false,
        fallbackReason:
          handle.connectionLostDuringRecording
            ? "connection_lost_during_recording"
            : (handle.fallbackReason ?? "realtime_not_ready_at_recording_start"),
      };
    }

    this.state = "finalizing";
    const transport = this.transport;
    const finalization = new AbortController();
    this.finalizationAbort = finalization;
    try {
      const timeout = this.dependencies.finalTimeoutMs ?? CLASSIC_REALTIME_FINAL_TIMEOUT_MS;
      await this.withTimeout(transport.setInputEnabled(false), timeout, finalization.signal);
      this.assertActive(handle);
      const transcript = (
        await this.withTimeout(
          transport.finalizeTurn(finalization.signal),
          timeout,
          finalization.signal,
        )
      ).trim();
      this.assertActive(handle);
      const realtimeCommit = transport.getFinalizedItem?.() ?? undefined;
      if (!handle.realtimeLanguage) transport.clearTurn();
      this.activeTurn = null;
      if (handle.realtimeLanguage) this.invalidateConnection("classic_directed_turn_completed", false);
      this.state = handle.realtimeLanguage ? "idle" : "ready";
      this.scheduleIdleTimer();
      if (!transcript || !hasTranscriptContent(transcript)) {
        const tripped = this.recordFinalizationFailure();
        if (tripped) {
          this.invalidateConnection("classic_turn_empty_transcript", false);
        }
        return { ok: false, fallbackReason: "empty_transcript" };
      }
      this.consecutiveFinalizationFailures = 0;
      return { ok: true, authoritativeTranscript: transcript, ...(realtimeCommit ? { realtimeCommit } : {}) };
    } catch (error) {
      this.assertActive(handle);
      if (error instanceof Error && error.message === "classic_transcript_timeout") {
        const phase = transport.getPendingCommitPhase?.();
        if (phase === "awaiting_ack") this.countTranscriptionIntegrityEvent("transcription_commit_ack_timeout");
        if (phase === "awaiting_final") this.countTranscriptionIntegrityEvent("transcript_final_timeout");
      }
      const fallbackReason: ClassicTranscriptionFallbackReason =
        error instanceof Error && error.message === "classic_transcript_timeout"
          ? "transcript_timeout"
          : "transcript_not_finalized";
      handle.connectionLostDuringRecording = true;
      this.activeTurn = null;
      const tripped = this.recordFinalizationFailure();
      this.invalidateConnection("classic_turn_finalization_failed", !tripped);
      this.scheduleIdleTimer();
      return { ok: false, fallbackReason };
    } finally {
      if (this.finalizationAbort === finalization) this.finalizationAbort = null;
    }
  }

  private readonly transcriptionIntegrityEvents: Record<string, number> = {};

  private countTranscriptionIntegrityEvent(code: string) {
    this.transcriptionIntegrityEvents[code] = (this.transcriptionIntegrityEvents[code] ?? 0) + 1;
  }

  getConnectionDiagnostics() {
    const attempts = this.attempts.map((attempt) => {
      const reportAttempt: Partial<InternalAttempt> = { ...attempt };
      delete reportAttempt.startedMonotonic;
      return reportAttempt as ClassicRealtimeConnectionAttempt;
    });
    return {
      transcriptionIntegrityEvents: { ...this.transcriptionIntegrityEvents },
      connectionAttempts: attempts,
      connectionAttemptsTotal: attempts.length,
      connectionSuccesses: attempts.filter((attempt) => attempt.status === "success").length,
      connectionFailures: attempts.filter((attempt) => attempt.status === "failed").length,
      reconnectCount: this.reconnectCount,
      realtimeFinalizationFailureCount: this.finalizationFailureCount,
      realtimeCircuitBreakerTrips: this.circuitBreakerTrips,
      realtimeCircuitBreakerTurnsRemaining: this.circuitBreakerTurnsRemaining,
      realtimeSemanticFailureStreak: this.consecutiveSemanticFailures,
      realtimeSemanticCircuitBreakerTrips: this.semanticCircuitBreakerTrips,
      realtimeSemanticCircuitBreakerTurnsRemaining:
        this.semanticCircuitBreakerTurnsRemaining,
      realtimeSemanticProbePending: this.semanticProbePending,
      realtimeConnectionStateTimeline: [...this.realtimeConnectionStateTimeline],
    };
  }

  recordSemanticFailure(
    handle: ClassicRealtimeTurnHandle,
    options: { organic: boolean },
  ) {
    if (!options.organic || handle.transcriptionPath !== "realtime") {
      return { tripped: false, probe: false };
    }
    const probe = handle.semanticCircuitBreakerProbe;
    this.semanticProbePending = false;
    this.consecutiveSemanticFailures += 1;
    const threshold = this.dependencies.semanticFailureThreshold ??
      CLASSIC_REALTIME_SEMANTIC_FAILURE_THRESHOLD;
    if (!probe && this.consecutiveSemanticFailures < threshold) {
      return { tripped: false, probe: false };
    }
    this.semanticCircuitBreakerTrips += 1;
    this.semanticCircuitBreakerTurnsRemaining =
      this.dependencies.semanticCircuitBreakerTurns ??
      CLASSIC_REALTIME_SEMANTIC_CIRCUIT_BREAKER_TURNS;
    this.consecutiveSemanticFailures = 0;
    return { tripped: true, probe };
  }

  recordSemanticSuccess(
    handle: ClassicRealtimeTurnHandle,
    options: { organic: boolean },
  ) {
    if (!options.organic || handle.transcriptionPath !== "realtime") {
      return { recoveredProbe: false };
    }
    const recoveredProbe = handle.semanticCircuitBreakerProbe;
    this.consecutiveSemanticFailures = 0;
    this.semanticProbePending = false;
    return { recoveredProbe };
  }

  close(reason = "classic_manager_close") {
    if (this.disposed && this.state === "closed") return;
    this.disposed = true;
    this.finalizationAbort?.abort();
    this.lastCloseReason = reason;
    this.cancelIdleTimer();
    this.cancelReconnectTimer();
    this.connectionGeneration += 1;
    this.transport?.disconnect(reason);
    this.transport = null;
    this.connectionPromise = null;
    this.connectionId = null;
    this.connectionReadyAt = null;
    this.connectionReadyMonotonic = null;
    this.activeTurn = null;
    this.stream = null;
    this.state = "closed";
    this.markConnectingAttemptsCancelled();
    this.dependencies.releaseMicrophone();
  }

  private async finishFallbackTurn(handle: ClassicRealtimeTurnHandle) {
    if (this.activeTurn !== handle) return;
    const transport = this.transport;
    if (transport && this.connectionId) {
      try {
        await transport.setInputEnabled(false);
        if (this.activeTurn !== handle) return;
        transport.clearTurn();
      } catch {
        if (this.activeTurn !== handle) return;
        this.invalidateConnection("classic_fallback_turn_gate_failed", true);
      }
    }
    this.activeTurn = null;
    if (!handle.explicitUpload && handle.circuitBreakerBypassed && this.circuitBreakerTurnsRemaining > 0) {
      this.circuitBreakerTurnsRemaining -= 1;
      if (this.circuitBreakerTurnsRemaining === 0 && !this.dependencies.directedSessions && this.dependencies.realtimeEnabled !== false) {
        void this.ensureConnected("reconnect").catch(() => undefined);
      }
    }
    if (
      !handle.explicitUpload && handle.semanticCircuitBreakerBypassed &&
      this.semanticCircuitBreakerTurnsRemaining > 0
    ) {
      this.semanticCircuitBreakerTurnsRemaining -= 1;
      if (this.semanticCircuitBreakerTurnsRemaining === 0) {
        this.semanticProbePending = true;
      }
    }
    this.state = this.transport && this.connectionId
      ? "ready"
      : this.connectionPromise
        ? "connecting"
        : "failed";
    this.scheduleIdleTimer();
  }

  private ensureConnected(reason: ClassicRealtimeConnectionReason) {
    if (
      this.disposed ||
      !this.stream ||
      this.dependencies.realtimeEnabled === false ||
      this.circuitBreakerTurnsRemaining > 0
    ) return Promise.resolve();
    if (this.transport && this.connectionId) return Promise.resolve();
    if (this.connectionPromise) return this.connectionPromise;
    this.cancelReconnectTimer();
    const generation = ++this.connectionGeneration;
    this.lastCloseReason = null;
    const connectionId = this.id();
    const connectionAttemptId = this.id();
    const attempt: InternalAttempt = {
      connectionAttemptId,
      connectionId,
      reason,
      startedAt: this.isoNow(),
      endedAt: null,
      status: "connecting",
      sessionRequestStartedAt: null,
      sessionResponseAt: null,
      sessionRouteMs: null,
      peerConnectionCreatedAt: null,
      offerCreatedAt: null,
      sdpRequestStartedAt: null,
      sdpResponseAt: null,
      sdpHttpStatus: null,
      sdpRequestId: null,
      sdpMs: null,
      remoteDescriptionSetAt: null,
      dataChannelOpenedAt: null,
      connectionReadyAt: null,
      totalSetupMs: null,
      errorStage: null,
      errorType: null,
      errorCode: null,
      sanitizedErrorMessage: null,
      startedMonotonic: this.now(),
    };
    this.attempts.push(attempt);
    if (this.activeTurn?.transcriptionPath === "audio_upload_fallback") {
      this.activeTurn.backgroundConnectionAttemptId = connectionAttemptId;
    }
    if (reason === "reconnect") this.reconnectCount += 1;
    this.state = this.activeTurn ? "recording" : reason === "reconnect" ? "reconnecting" : "connecting";
    const transport = this.dependencies.createTransport({
      onDelta: (delta) => this.handleDelta(generation, connectionId, delta),
      onError: () => this.handleConnectionLoss(generation),
      onDiagnosticEvent: (event) =>
        this.recordDiagnostic(generation, attempt, event),
    }, this.activeTurn?.realtimeLanguage);
    this.transport = transport;
    const connectionStream = this.stream;
    const connectionCaptureGeneration = this.captureGeneration;
    const promise = transport.connect(connectionStream, connectionCaptureGeneration).then(async () => {
      if (!this.isCurrent(generation, transport)) return;
      if (
        this.stream &&
        (this.stream !== connectionStream ||
          this.captureGeneration !== connectionCaptureGeneration)
      ) {
        await transport.replaceInputStream(this.stream, this.captureGeneration);
        if (!this.isCurrent(generation, transport)) return;
      }
      this.connectionId = connectionId;
      this.connectionReadyAt = this.isoNow();
      this.connectionReadyMonotonic = this.now();
      attempt.status = "success";
      attempt.endedAt = this.connectionReadyAt;
      attempt.connectionReadyAt ??= this.connectionReadyAt;
      attempt.totalSetupMs = this.elapsedSince(attempt.startedMonotonic);
      if (
        this.activeTurn?.backgroundConnectionAttemptId === connectionAttemptId
      ) {
        this.activeTurn.realtimeSetupMs = attempt.totalSetupMs;
        this.activeTurn.realtimeTransportReady = true;
        this.activeTurn.realtimeInputTrackGeneration = this.captureGeneration;
        this.activeTurn.realtimeInputTrackBound = true;
      }

      const currentTurnUsesConnection =
        this.activeTurn?.transcriptionPath === "realtime" &&
        this.activeTurn.connectionId === connectionId;
      if (!currentTurnUsesConnection) {
        // A new directed peer has sent no microphone audio. Avoid a delayed
        // clear racing the upcoming recording on its separate media channel.
        if (!this.activeTurn?.realtimeLanguage) transport.clearTurn();
        await transport.setInputEnabled(false);
        if (!this.isCurrent(generation, transport)) return;
      }
      this.state = this.activeTurn ? "recording" : "ready";
      if (!this.activeTurn) this.scheduleIdleTimer();
    }).catch((error) => {
      if (!this.isCurrent(generation, transport)) return;
      attempt.status = "failed";
      attempt.endedAt = this.isoNow();
      attempt.totalSetupMs = this.elapsedSince(attempt.startedMonotonic);
      attempt.errorStage ??= "connection_sequence";
      attempt.errorType ??= error instanceof Error ? error.name : "UnknownError";
      attempt.errorCode ??= error instanceof Error ? error.message : "connection_failed";
      attempt.sanitizedErrorMessage ??= safeErrorMessage(error);
      transport.disconnect("classic_connection_setup_failed");
      this.transport = null;
      this.connectionId = null;
      this.connectionReadyAt = null;
      this.connectionReadyMonotonic = null;
      this.state = this.activeTurn ? "recording" : "failed";
      this.scheduleReconnect();
    }).finally(() => {
      if (this.connectionPromise === promise) this.connectionPromise = null;
    });
    this.connectionPromise = promise;
    return promise;
  }

  private handleDelta(generation: number, connectionId: string, delta: string) {
    if (!this.isCurrentGeneration(generation) || !delta) return;
    const turn = this.activeTurn;
    if (
      !turn ||
      turn.transcriptionPath !== "realtime" ||
      turn.connectionId !== connectionId ||
      turn.firstDeltaSeen
    ) {
      return;
    }
    turn.firstDeltaSeen = true;
    turn.onFirstDelta?.();
  }

  private handleConnectionLoss(generation: number) {
    if (!this.isCurrentGeneration(generation)) return;
    if (this.activeTurn?.transcriptionPath === "realtime") {
      this.activeTurn.connectionLostDuringRecording = true;
      this.activeTurn.fallbackReason = "connection_lost_during_recording";
      if (this.activeTurn.trackRebindStartedAt) {
        this.activeTurn.trackRebindOutcome = "connection_failed";
      }
    }
    this.invalidateConnection("classic_connection_lost", true);
  }

  private invalidateConnection(reason: string, reconnect: boolean) {
    this.cancelReconnectTimer();
    this.connectionGeneration += 1;
    this.transport?.disconnect(reason);
    this.transport = null;
    this.connectionPromise = null;
    this.connectionId = null;
    this.connectionReadyAt = null;
    this.connectionReadyMonotonic = null;
    this.state = this.activeTurn ? "recording" : "failed";
    if (reconnect) this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (
      this.disposed ||
      !this.stream ||
      this.reconnectTimer ||
      this.dependencies.directedSessions ||
      this.dependencies.realtimeEnabled === false ||
      this.circuitBreakerTurnsRemaining > 0
    ) return;
    const setTimer = this.dependencies.setTimer ?? setTimeout;
    this.reconnectTimer = setTimer(() => {
      this.reconnectTimer = null;
      if (this.disposed || !this.stream || this.transport) return;
      void this.ensureConnected("reconnect").catch(() => undefined);
    }, this.dependencies.reconnectDelayMs ?? CLASSIC_REALTIME_RECONNECT_DELAY_MS);
  }

  private scheduleIdleTimer() {
    if (this.disposed || this.activeTurn) return;
    this.cancelIdleTimer();
    const setTimer = this.dependencies.setTimer ?? setTimeout;
    this.idleTimer = setTimer(() => {
      this.idleTimer = null;
      this.lastCloseReason = "idle_ttl";
      this.connectionGeneration += 1;
      this.cancelReconnectTimer();
      this.transport?.disconnect("classic_idle_ttl");
      this.transport = null;
      this.connectionPromise = null;
      this.connectionId = null;
      this.connectionReadyAt = null;
      this.connectionReadyMonotonic = null;
      this.stream = null;
      this.state = "idle";
      this.markConnectingAttemptsCancelled();
      this.dependencies.releaseMicrophone();
    }, this.dependencies.idleTtlMs ?? CLASSIC_REALTIME_IDLE_TTL_MS);
  }

  private connectionReason(): ClassicRealtimeConnectionReason {
    if (this.lastCloseReason === "idle_ttl") return "idle_restart";
    return this.attempts.length === 0 ? "initial_background_warm" : "reconnect";
  }

  private recordDiagnostic(
    generation: number,
    attempt: InternalAttempt,
    event: RealtimeTranscriptionDiagnosticEvent,
  ) {
    if (!this.isCurrentGeneration(generation)) return;
    if (event.stage === "transcription_integrity" && event.errorCode) {
      this.countTranscriptionIntegrityEvent(event.errorCode);
    }
    const at = event.at ?? this.isoNow();
    if (
      event.connectionState &&
      event.iceConnectionState &&
      event.signalingState
    ) {
      this.realtimeConnectionStateTimeline.push({
        at,
        connectionState: event.connectionState,
        iceConnectionState: event.iceConnectionState,
        signalingState: event.signalingState,
        reasonContext: event.reasonContext ?? event.stage,
        event: event.stage,
      });
      if (this.realtimeConnectionStateTimeline.length > 500) {
        this.realtimeConnectionStateTimeline.shift();
      }
    }
    const turn = this.trackRebindTurn ?? this.activeTurn;
    if (turn && turn === this.activeTurn) {
      if (event.stage === "precommit_delta_observed" && turn.realtimeLanguage &&
        turn.transcriptionPath === "realtime" && !turn.firstDeltaSeen) {
        turn.firstDeltaSeen = true;
        turn.onFirstDelta?.();
      }
      if (event.stage === "track_rebind_started") {
        turn.trackRebindStartedAt = at;
        turn.senderHadTrackBeforeRebind =
          event.senderHadTrackBeforeRebind ?? null;
        turn.connectionStateBeforeRebind = event.connectionState ?? null;
      }
      if (event.stage === "track_rebind_completed") {
        turn.trackRebindCompletedAt = at;
        turn.trackRebindOutcome = event.trackRebindOutcome ?? "success";
        turn.connectionStateAfterRebind = event.connectionState ?? null;
        if (turn.trackRebindStartedAt) {
          const elapsed = Date.parse(at) - Date.parse(turn.trackRebindStartedAt);
          turn.trackRebindMs = Number.isFinite(elapsed) && elapsed >= 0
            ? elapsed : null;
        }
      }
      if (
        event.stage === "disconnect_recovered" &&
        turn.trackRebindStartedAt &&
        !turn.connectionLostDuringRecording
      ) {
        turn.trackRebindOutcome = "temporary_disconnect_recovered";
      }
    }
    if (attempt.status !== "connecting") return;
    switch (event.stage) {
      case "session_request_started": attempt.sessionRequestStartedAt = at; break;
      case "session_response":
        attempt.sessionResponseAt = at;
        attempt.sessionRouteMs = diagnosticDuration(event.durationMs);
        break;
      case "peer_connection_created": attempt.peerConnectionCreatedAt = at; break;
      case "offer_created": attempt.offerCreatedAt = at; break;
      case "sdp_request_started": attempt.sdpRequestStartedAt = at; break;
      case "sdp_response":
        attempt.sdpResponseAt = at;
        attempt.sdpHttpStatus = event.httpStatus ?? null;
        attempt.sdpRequestId = event.requestId ?? null;
        attempt.sdpMs = diagnosticDuration(event.durationMs);
        if (event.httpStatus && event.httpStatus >= 200 && event.httpStatus < 300) {
          attempt.errorCode = null;
          attempt.sanitizedErrorMessage = null;
        } else {
          attempt.errorCode = event.errorCode ?? attempt.errorCode;
          attempt.sanitizedErrorMessage =
            event.sanitizedErrorMessage ?? attempt.sanitizedErrorMessage;
        }
        break;
      case "remote_description_set": attempt.remoteDescriptionSetAt = at; break;
      case "data_channel_open": attempt.dataChannelOpenedAt = at; break;
      case "connection_ready": attempt.connectionReadyAt = at; break;
      case "input_track_bound": break;
      case "connection_state_changed": break;
      case "temporary_disconnect": break;
      case "disconnect_recovered": break;
      case "track_rebind_started": break;
      case "track_rebind_completed": break;
      case "input_enabled": break;
      case "connection_error":
        attempt.errorStage = event.errorStage ?? "connection_sequence";
        attempt.errorType = event.errorType ?? null;
        attempt.errorCode = event.errorCode ?? null;
        attempt.sanitizedErrorMessage = event.sanitizedErrorMessage ?? null;
        break;
      default: break;
    }
  }

  private markConnectingAttemptsCancelled() {
    for (const attempt of this.attempts) {
      if (attempt.status !== "connecting") continue;
      attempt.status = "cancelled";
      attempt.endedAt = this.isoNow();
      attempt.totalSetupMs = this.elapsedSince(attempt.startedMonotonic);
    }
  }

  private recordFinalizationFailure() {
    this.finalizationFailureCount += 1;
    this.consecutiveFinalizationFailures += 1;
    const threshold = this.dependencies.finalizationFailureThreshold ??
      CLASSIC_REALTIME_FINALIZATION_FAILURE_THRESHOLD;
    if (this.consecutiveFinalizationFailures < threshold) return false;
    this.circuitBreakerTrips += 1;
    this.circuitBreakerTurnsRemaining = this.dependencies.circuitBreakerTurns ??
      CLASSIC_REALTIME_CIRCUIT_BREAKER_TURNS;
    this.consecutiveFinalizationFailures = 0;
    return true;
  }

  private assertActive(handle: ClassicRealtimeTurnHandle) {
    if (this.activeTurn !== handle) {
      throw new DOMException("Realtime turn aborted", "AbortError");
    }
  }

  private isCurrent(generation: number, transport: RealtimeTransport) {
    return this.isCurrentGeneration(generation) && this.transport === transport;
  }

  private isCurrentGeneration(generation: number) {
    return !this.disposed && generation === this.connectionGeneration;
  }

  private withTimeout<T>(promise: Promise<T>, timeoutMs: number, signal?: AbortSignal) {
    const setTimer = this.dependencies.setTimer ?? setTimeout;
    const clearTimer = this.dependencies.clearTimer ?? clearTimeout;
    return new Promise<T>((resolve, reject) => {
      let settled = false;
      const finish = (value: { result: T } | { error: unknown }) => {
        if (settled) return;
        settled = true;
        clearTimer(timer);
        signal?.removeEventListener("abort", onAbort);
        if ("error" in value) reject(value.error);
        else resolve(value.result);
      };
      const onAbort = () => finish({ error: signal?.reason });
      const timer = setTimer(
        () => finish({ error: new Error("classic_transcript_timeout") }),
        timeoutMs,
      );
      promise.then(
        (result) => finish({ result }),
        (error) => finish({ error }),
      );
      if (signal?.aborted) onAbort();
      else signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  private cancelIdleTimer() {
    if (!this.idleTimer) return;
    (this.dependencies.clearTimer ?? clearTimeout)(this.idleTimer);
    this.idleTimer = null;
  }

  private cancelReconnectTimer() {
    if (!this.reconnectTimer) return;
    (this.dependencies.clearTimer ?? clearTimeout)(this.reconnectTimer);
    this.reconnectTimer = null;
  }

  private now() {
    return (this.dependencies.now ?? (() => performance.now()))();
  }

  private elapsedSince(startedAt: number) {
    const elapsed = this.now() - startedAt;
    return Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed) : null;
  }

  private isoNow() {
    return new Date((this.dependencies.wallNow ?? Date.now)()).toISOString();
  }

  private id() {
    return this.dependencies.randomId?.() ??
      globalThis.crypto?.randomUUID?.() ??
      `classic-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}
