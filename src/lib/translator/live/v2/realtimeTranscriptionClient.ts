import { reportedTranscriptionModel, type RealtimeCommitEvidence } from "../../transcriptionProvenance";
import { LIVE_V2_CONFIG } from "./config";
import {
  getOpenAIRequestId,
  liveV2DevelopmentLog,
  retryAfterMs,
  safeOpenAIResponseError,
  sanitizeLiveV2LogText,
} from "./diagnostics";
import type { LiveV2SessionCredential } from "./types";

type ConnectionAttemptDetails = {
  attempt: number;
  httpStatus: number;
  requestId: string | null;
};

type TranscriptionHandlers = {
  onDelta: (delta: string) => void;
  onError: () => void;
  onConnectionAttempt?: (details: ConnectionAttemptDetails) => void;
  onDiagnosticEvent?: (event: RealtimeTranscriptionDiagnosticEvent) => void;
};

export type RealtimeTranscriptionDiagnosticEvent = {
  stage:
    | "connection_sequence_started"
    | "session_request_started"
    | "session_response"
    | "peer_connection_created"
    | "offer_created"
    | "sdp_request_started"
    | "sdp_response"
    | "remote_description_set"
    | "data_channel_open"
    | "connection_ready"
    | "input_track_bound"
    | "connection_state_changed"
    | "temporary_disconnect"
    | "disconnect_recovered"
    | "track_rebind_started"
    | "track_rebind_completed"
    | "input_enabled"
    | "connection_error"
    | "precommit_delta_observed"
    | "transcription_integrity";
  at?: string;
  attempt?: number;
  durationMs?: number;
  httpStatus?: number;
  requestId?: string | null;
  errorStage?: string;
  errorType?: string;
  errorCode?: string;
  sanitizedErrorMessage?: string;
  captureGeneration?: number;
  connectionState?: RTCPeerConnectionState;
  iceConnectionState?: RTCIceConnectionState;
  signalingState?: RTCSignalingState;
  reasonContext?: string;
  trackRebindOutcome?:
    | "success"
    | "temporary_disconnect_recovered"
    | "connection_failed"
    | "timeout"
    | "sender_unavailable"
    | "stale_generation";
  senderHadTrackBeforeRebind?: boolean;
};

type TranscriptionEvent = {
  type?: unknown;
  delta?: unknown;
  transcript?: unknown;
  item_id?: unknown;
  previous_item_id?: unknown;
  content_index?: unknown;
  event_id?: unknown;
  error?: { event_id?: unknown };
  session?: { audio?: { input?: { transcription?: { model?: unknown; languages?: unknown } } } };
};

type TerminalTranscription = { transcript: string } | { error: Error };

// Pre-commit deltas carry item hints only. Pending-commit text is bounded
// and is never published before the acknowledgement identifies the item.
const MAX_EARLY_DELTAS = 64;
const MAX_DELTA_LENGTH = 1_024;
const MAX_EARLY_ITEMS = 8;
const MAX_EARLY_TRANSCRIPT_LENGTH = 64_000;
const MAX_COMMITTED_ITEMS = 1_024;

type PeerAttempt = {
  peer: RTCPeerConnection;
  events: RTCDataChannel;
  sender: RTCRtpSender;
  dataChannelReady: Promise<void>;
  cancelDataChannelWait: () => void;
};

class ConnectionCancelled extends Error {
  constructor() {
    super("connection_cancelled");
    this.name = "AbortError";
  }
}

async function requestCredential(
  signal: AbortSignal,
  connectionAttemptId: string,
  emitDiagnostic: (event: RealtimeTranscriptionDiagnosticEvent) => void,
  sourceLanguage?: "de" | "sw",
): Promise<LiveV2SessionCredential> {
  const requestStartedAt = performance.now();
  emitDiagnostic({ stage: "session_request_started" });
  let response: Response;
  try {
    response = await fetch("/api/translator/live/v2/session", {
      method: "POST",
      signal,
      ...(sourceLanguage ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceLanguage }) } : {}),
    });
  } catch (error) {
    if (signal.aborted) throw new ConnectionCancelled();
    liveV2DevelopmentLog("request error", {
      request: "client_secret",
      connectionAttemptId,
      name: error instanceof Error ? error.name : "UnknownError",
      message: sanitizeLiveV2LogText(
        error instanceof Error ? error.message : null,
        "Client secret request failed",
      ),
    }, "error");
    throw error;
  }
  emitDiagnostic({
    stage: "session_response",
    httpStatus: response.status,
    durationMs: Math.round(performance.now() - requestStartedAt),
  });
  if (!response.ok) {
    liveV2DevelopmentLog("request error", {
      request: "client_secret",
      connectionAttemptId,
      httpStatus: response.status,
    }, "error");
    throw new Error("client_secret_failed");
  }
  const body = (await response.json()) as Partial<LiveV2SessionCredential>;
  if (
    typeof body.clientSecret !== "string" ||
    typeof body.expiresAt !== "number" ||
    typeof body.transcriptionModel !== "string" ||
    (sourceLanguage && (body.sourceLanguage !== sourceLanguage ||
      body.transcriptionModel !== LIVE_V2_CONFIG.transcriptionModel ||
      body.providerReportedTranscriptionModel !== LIVE_V2_CONFIG.transcriptionModel ||
      body.expiresAt <= Date.now() / 1000))
  ) {
    liveV2DevelopmentLog("request error", {
      request: "client_secret",
      connectionAttemptId,
      code: "invalid_client_secret_response",
    }, "error");
    throw new Error("invalid_client_secret_response");
  }
  return body as LiveV2SessionCredential;
}

function retryDelay(response: Response, attempt: number) {
  const fromHeader = retryAfterMs(response.headers.get("Retry-After"));
  if (fromHeader !== null && fromHeader <= LIVE_V2_CONFIG.sdpRetryAfterMaxMs) {
    return fromHeader;
  }
  return LIVE_V2_CONFIG.sdpRetryBackoffMs[attempt - 1] ?? 0;
}

export class RealtimeTranscriptionClientV2 {
  static readonly DISCONNECT_GRACE_PERIOD_MS = 2_000;
  static readonly TRACK_REBIND_TIMEOUT_MS = 1_500;
  private peer: RTCPeerConnection | null = null;
  private readonly closedPeers = new WeakSet<RTCPeerConnection>();
  private readonly closedChannels = new WeakSet<RTCDataChannel>();
  private events: RTCDataChannel | null = null;
  private abortController: AbortController | null = null;
  private connectionAttemptId: string | null = null;
  private inputTrack: MediaStreamTrack | null = null;
  private inputTrackGeneration: number | null = null;
  private sender: RTCRtpSender | null = null;
  private disconnectGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private connectionFailureNotified = false;
  private stateReasonContext = "connection_setup";
  private activeRebind: {
    generation: number;
    disconnected: boolean;
    recovered: boolean;
  } | null = null;
  private rebindOperationGeneration = 0;
  private sessionReportedModel: string | null = null;
  private finalizedItem: RealtimeCommitEvidence | null = null;
  private lastCommittedItemId: string | null = null;
  private readonly committedItems = new Set<string>();
  private commitStateUncertain = false;
  private readonly earlyDeltas = new Map<string, { itemId: string; text: string | null }>();
  private inputEnabledAt: string | null = null;
  private inputDisabledAt: string | null = null;
  private finalWaiter: {
    itemId: string | null;
    commitEventId: string;
    commitSentAt: string;
    commitAcknowledgedAt: string | null;
    early: Map<string, TerminalTranscription>;
    deltaEvents: Set<string>;
    unlisten: () => void;
    resolve: (transcript: string) => void;
    reject: (error: Error) => void;
    timeout: ReturnType<typeof setTimeout>;
  } | null = null;

  constructor(private readonly handlers: TranscriptionHandlers, private readonly sourceLanguage?: "de" | "sw") {}

  async connect(stream: MediaStream, captureGeneration: number | null = null) {
    if (this.abortController || this.peer) {
      throw new Error("transcription_session_already_connected");
    }
    const abortController = new AbortController();
    const connectionAttemptId = crypto.randomUUID();
    this.abortController = abortController;
    this.connectionAttemptId = connectionAttemptId;
    liveV2DevelopmentLog("lifecycle", {
      event: "connection_sequence_started",
      connectionAttemptId,
    });
    this.emitDiagnostic({ stage: "connection_sequence_started" });

    try {
      const credential = await requestCredential(
        abortController.signal,
        connectionAttemptId,
        (event) => this.emitDiagnostic(event),
        this.sourceLanguage,
      );
      this.ensureCurrent(abortController, connectionAttemptId);
      this.sessionReportedModel = reportedTranscriptionModel(credential.providerReportedTranscriptionModel);
      liveV2DevelopmentLog("connection", {
        step: "client_secret_received",
        connectionAttemptId,
        model: credential.transcriptionModel,
      });

      const maxAttempts = this.sourceLanguage ? 1 : LIVE_V2_CONFIG.sdpMaxAttempts;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        this.ensureCurrent(abortController, connectionAttemptId);
        const resources = this.createPeerAttempt(
          stream,
          captureGeneration,
          abortController,
          connectionAttemptId,
          attempt,
        );
        let keepPeer = false;
        let peerCleanedUp = false;

        try {
          // Negotiate the media section with no microphone attached for a directed turn.
          // The recorder starts before the manager enables this sender.
          if (this.sourceLanguage) {
            await resources.sender.replaceTrack(null);
            this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          }
          const offer = await resources.peer.createOffer();
          this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          liveV2DevelopmentLog("connection", {
            step: "offer_created",
            connectionAttemptId,
            attempt,
          });
          this.emitDiagnostic({ stage: "offer_created", attempt });
          await resources.peer.setLocalDescription(offer);
          this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          liveV2DevelopmentLog("connection", {
            step: "local_description_set",
            connectionAttemptId,
            attempt,
          });

          let response: Response;
          const sdpRequestStartedAt = performance.now();
          this.emitDiagnostic({ stage: "sdp_request_started", attempt });
          try {
            response = await fetch(LIVE_V2_CONFIG.realtimeCallsEndpoint, {
              method: "POST",
              headers: {
                Authorization: `Bearer ${credential.clientSecret}`,
                "Content-Type": "application/sdp",
              },
              body: offer.sdp,
              signal: abortController.signal,
            });
          } catch (error) {
            if (abortController.signal.aborted) throw new ConnectionCancelled();
            liveV2DevelopmentLog("request error", {
              request: "realtime_call",
              target: "transcription",
              model: credential.transcriptionModel,
              connectionAttemptId,
              attempt,
              name: error instanceof Error ? error.name : "UnknownError",
              message: sanitizeLiveV2LogText(
                error instanceof Error ? error.message : null,
                "Realtime call request failed",
              ),
            }, "error");
            throw error;
          }
          this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          const body = await response.text();
          this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          const requestId = getOpenAIRequestId(response.headers);
          this.handlers.onConnectionAttempt?.({
            attempt,
            httpStatus: response.status,
            requestId,
          });
          const safeError = response.ok
            ? { sanitizedErrorCode: null, sanitizedMessage: null }
            : safeOpenAIResponseError(body);
          this.emitDiagnostic({
            stage: "sdp_response",
            attempt,
            httpStatus: response.status,
            requestId,
            durationMs: Math.round(performance.now() - sdpRequestStartedAt),
            ...(safeError.sanitizedErrorCode
              ? { errorCode: safeError.sanitizedErrorCode }
              : {}),
            ...(safeError.sanitizedMessage
              ? { sanitizedErrorMessage: safeError.sanitizedMessage }
              : {}),
          });
          liveV2DevelopmentLog("connection", {
            step: "sdp_response_received",
            target: "transcription",
            model: credential.transcriptionModel,
            connectionAttemptId,
            attempt,
            httpStatus: response.status,
            requestId,
            responseEmpty: body.length === 0,
            ...safeError,
          });

          if (!response.ok) {
            const retryable = LIVE_V2_CONFIG.sdpRetryStatuses.includes(
              response.status as (typeof LIVE_V2_CONFIG.sdpRetryStatuses)[number],
            );
            if (retryable && attempt < maxAttempts) {
              const delayMs = retryDelay(response, attempt);
              liveV2DevelopmentLog("connection retry", {
                target: "transcription",
                model: credential.transcriptionModel,
                connectionAttemptId,
                attempt,
                nextAttempt: attempt + 1,
                httpStatus: response.status,
                requestId,
                reason: response.status === 429 ? "rate_limit" : "server_error",
                retryDelayMs: delayMs,
                ...safeError,
              });
              this.cleanupPeerAttempt(resources);
              peerCleanedUp = true;
              await this.waitForRetry(
                delayMs,
                abortController,
                connectionAttemptId,
              );
              continue;
            }

            liveV2DevelopmentLog("connection error", {
              step: "sdp_request_failed",
              target: "transcription",
              model: credential.transcriptionModel,
              connectionAttemptId,
              attempt,
              httpStatus: response.status,
              requestId,
              connectionState: resources.peer.connectionState,
              iceConnectionState: resources.peer.iceConnectionState,
              ...safeError,
            }, "error");
            throw new Error("sdp_request_failed");
          }
          if (!body) {
            liveV2DevelopmentLog("connection error", {
              step: "empty_sdp_response",
              target: "transcription",
              model: credential.transcriptionModel,
              connectionAttemptId,
              attempt,
              httpStatus: response.status,
              requestId,
            }, "error");
            throw new Error("empty_sdp_response");
          }

          await resources.peer.setRemoteDescription({ type: "answer", sdp: body });
          this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          liveV2DevelopmentLog("connection", {
            step: "remote_description_set",
            connectionAttemptId,
            attempt,
            requestId,
          });
          this.emitDiagnostic({
            stage: "remote_description_set",
            attempt,
            requestId,
          });
          if (resources.events.readyState !== "open") {
            await this.waitForDataChannel(
              resources.dataChannelReady,
              abortController.signal,
            );
          }
          this.ensureCurrent(abortController, connectionAttemptId, resources.peer);
          keepPeer = true;
          this.sender = resources.sender;
          liveV2DevelopmentLog("connection", {
            step: "connection_ready",
            target: "transcription",
            model: credential.transcriptionModel,
            connectionAttemptId,
            attempt,
            httpStatus: response.status,
            requestId,
            connectionState: resources.peer.connectionState,
            iceConnectionState: resources.peer.iceConnectionState,
          });
          this.emitDiagnostic({
            stage: "connection_ready",
            attempt,
            httpStatus: response.status,
            requestId,
            at: new Date().toISOString(),
            connectionState: resources.peer.connectionState,
            iceConnectionState: resources.peer.iceConnectionState,
            signalingState: resources.peer.signalingState,
            reasonContext: "connection_ready",
          });
          return;
        } finally {
          if (!keepPeer && !peerCleanedUp) this.cleanupPeerAttempt(resources);
        }
      }
    } catch (error) {
      const cancelled =
        error instanceof ConnectionCancelled ||
        abortController.signal.aborted ||
        this.connectionAttemptId !== connectionAttemptId;
      if (!cancelled) {
        liveV2DevelopmentLog("connection error", {
          step: "connection_sequence_failed",
          connectionAttemptId,
          name: error instanceof Error ? error.name : "UnknownError",
          message: sanitizeLiveV2LogText(
            error instanceof Error ? error.message : null,
            "Realtime connection failed",
          ),
        }, "error");
        this.emitDiagnostic({
          stage: "connection_error",
          errorStage: "connection_sequence",
          errorType: error instanceof Error ? error.name : "UnknownError",
          errorCode: error instanceof Error ? error.message : "connection_failed",
          sanitizedErrorMessage: sanitizeLiveV2LogText(
            error instanceof Error ? error.message : null,
            "Realtime connection failed",
          ),
        });
      }
      this.disconnect(cancelled ? "cancelled" : "failed");
      throw cancelled ? new ConnectionCancelled() : error;
    }
  }

  finalizeTurn(signal?: AbortSignal) {
    const channel = this.events;
    if (signal?.aborted) return Promise.reject(new DOMException("Turn stopped", "AbortError"));
    if (!channel || channel.readyState !== "open" || this.commitStateUncertain) {
      return Promise.reject(new Error("transcription_channel_unavailable"));
    }
    if (this.finalWaiter) {
      return Promise.reject(new Error("transcription_commit_in_progress"));
    }
    // Never forget committed IDs on an active connection: a later duplicate
    // acknowledgement could otherwise be accepted as a fresh turn.
    if (this.committedItems.size >= MAX_COMMITTED_ITEMS) {
      const error = new Error("transcription_session_item_limit");
      this.notifyConnectionFailure(error);
      return Promise.reject(error);
    }

    this.finalizedItem = null;
    return new Promise<string>((resolve, reject) => {
      const commitEventId = crypto.randomUUID();
      const cancel = () => this.cancelCommit(new DOMException("Turn stopped", "AbortError"));
      const timeout = setTimeout(() => {
        const error = new Error(this.finalWaiter?.itemId
          ? "transcript_final_timeout" : "transcription_commit_ack_timeout");
        this.integrityEvent(error.message);
        this.cancelCommit(error);
        if (this.commitStateUncertain) this.notifyConnectionFailure(error);
      }, LIVE_V2_CONFIG.transcriptFinalTimeoutMs);
      this.finalWaiter = {
        resolve, reject, timeout, commitEventId, itemId: null,
        commitSentAt: new Date().toISOString(), commitAcknowledgedAt: null,
        early: new Map(), deltaEvents: new Set(),
        unlisten: () => signal?.removeEventListener("abort", cancel),
      };
      signal?.addEventListener("abort", cancel, { once: true });
      try {
        channel.send(JSON.stringify({ type: "input_audio_buffer.commit", event_id: commitEventId }));
      } catch {
        this.cancelCommit(new Error("transcription_commit_send_failed"));
      }
    });
  }

  private settleCommit(result: TerminalTranscription) {
    const waiter = this.finalWaiter;
    if (!waiter) return;
    this.finalWaiter = null;
    this.earlyDeltas.clear();
    clearTimeout(waiter.timeout);
    waiter.unlisten();
    if ("error" in result) {
      if (result.error.message === "realtime_item_transcription_failed") this.integrityEvent(result.error.message);
      waiter.reject(result.error);
    }
    else {
      this.finalizedItem = waiter.itemId ? {
        itemId: waiter.itemId,
        commitEventId: waiter.commitEventId,
        sessionReportedModel: this.sessionReportedModel,
        ...(this.sourceLanguage ? { requestedLanguageHint: this.sourceLanguage } : {}),
        clientTiming: {
          inputEnabledAt: this.inputEnabledAt,
          inputDisabledAt: this.inputDisabledAt,
          commitSentAt: waiter.commitSentAt,
          commitAcknowledgedAt: waiter.commitAcknowledgedAt,
        },
      } : null;
      waiter.resolve(result.transcript);
    }
  }

  private cancelCommit(error: Error) {
    this.discardEarlyDeltas();
    // An unacknowledged commit cannot be distinguished from the next one.
    if (this.finalWaiter && !this.finalWaiter.itemId) this.commitStateUncertain = true;
    this.settleCommit({ error });
  }

  private discardEarlyDeltas() {
    for (let count = 0; count < this.earlyDeltas.size; count++) {
      this.integrityEvent("unconfirmed_delta_discarded");
    }
    this.earlyDeltas.clear();
  }

  private integrityEvent(errorCode: string) {
    this.emitDiagnostic({ stage: "transcription_integrity", errorCode });
  }

  getPendingCommitPhase(): "awaiting_ack" | "awaiting_final" | null {
    if (!this.finalWaiter) return null;
    return this.finalWaiter.itemId ? "awaiting_final" : "awaiting_ack";
  }

  getFinalizedItem(): RealtimeCommitEvidence | null {
    return this.finalizedItem;
  }

  clearTurn() {
    this.inputEnabledAt = null;
    this.inputDisabledAt = null;
    this.finalizedItem = null;
    this.cancelCommit(new DOMException("Turn cleared", "AbortError"));
    if (!this.events || this.events.readyState !== "open") return;
    this.events.send(JSON.stringify({ type: "input_audio_buffer.clear" }));
    liveV2DevelopmentLog("connection", {
      step: "input_audio_buffer_cleared",
      connectionAttemptId: this.connectionAttemptId,
    });
  }

  async setInputEnabled(enabled: boolean, expectedGeneration?: number) {
    const sender = this.sender;
    if (!sender) throw new Error("transcription_sender_unavailable");
    if (enabled && !this.inputTrack) {
      throw new Error("transcription_track_unavailable");
    }
    if (
      enabled &&
      expectedGeneration !== undefined &&
      this.inputTrackGeneration !== expectedGeneration
    ) {
      throw new Error("transcription_stale_generation");
    }
    if (enabled && sender.track === this.inputTrack) {
      this.inputDisabledAt = null;
      this.inputEnabledAt = new Date().toISOString();
      this.emitPeerState("input_enabled", "input_enable");
      return;
    }
    this.stateReasonContext = enabled ? "input_enable" : "input_disable";
    await sender.replaceTrack(enabled ? this.inputTrack : null);
    if (sender !== this.sender || !this.peer) throw new ConnectionCancelled();
    if (enabled) {
      this.inputDisabledAt = null;
      this.inputEnabledAt = new Date().toISOString();
    } else this.inputDisabledAt = new Date().toISOString();
    this.emitPeerState("input_enabled", enabled ? "input_enable" : "input_disable");
    this.stateReasonContext = "steady_state";
  }

  async replaceInputStream(stream: MediaStream, captureGeneration: number) {
    const tracks = stream.getAudioTracks();
    if (tracks.length !== 1 || tracks[0].readyState === "ended") {
      throw new Error("single_live_audio_track_required");
    }
    const sender = this.sender;
    if (!sender) {
      this.emitDiagnostic({
        stage: "track_rebind_completed",
        at: new Date().toISOString(),
        captureGeneration,
        trackRebindOutcome: "sender_unavailable",
      });
      throw new Error("transcription_sender_unavailable");
    }
    const nextTrack = tracks[0];
    const peer = this.peer;
    const operationGeneration = ++this.rebindOperationGeneration;
    const senderHadTrackBeforeRebind = Boolean(sender.track);
    this.activeRebind = {
      generation: captureGeneration,
      disconnected: false,
      recovered: false,
    };
    this.stateReasonContext = "track_rebind";
    this.emitPeerState("track_rebind_started", "track_rebind", {
      captureGeneration,
      senderHadTrackBeforeRebind,
    });
    let timeout: ReturnType<typeof setTimeout> | null = null;
    try {
      // Atomic replacement avoids the WebKit-sensitive null -> new-track gap.
      // The previous turn is already gated and its server buffer cleared by
      // the manager before this operation begins.
      await Promise.race([
        sender.replaceTrack(nextTrack),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("transcription_track_rebind_timeout")),
            RealtimeTranscriptionClientV2.TRACK_REBIND_TIMEOUT_MS,
          );
        }),
      ]);
      if (
        sender !== this.sender ||
        peer !== this.peer ||
        !peer ||
        operationGeneration !== this.rebindOperationGeneration
      ) {
        throw new ConnectionCancelled();
      }
      this.inputTrack = nextTrack;
      this.inputTrackGeneration = captureGeneration;
      this.emitDiagnostic({
        stage: "input_track_bound",
        at: new Date().toISOString(),
        captureGeneration,
      });
      const outcome = this.activeRebind?.recovered
        ? "temporary_disconnect_recovered" as const
        : "success" as const;
      this.emitPeerState("track_rebind_completed", "track_rebind", {
        captureGeneration,
        trackRebindOutcome: outcome,
        senderHadTrackBeforeRebind,
      });
    } catch (error) {
      const outcome = error instanceof Error &&
        error.message === "transcription_track_rebind_timeout"
        ? "timeout" as const
        : this.peer?.connectionState === "failed"
          ? "connection_failed" as const
          : "stale_generation" as const;
      this.emitPeerState("track_rebind_completed", "track_rebind", {
        captureGeneration,
        trackRebindOutcome: outcome,
        senderHadTrackBeforeRebind,
      });
      throw error;
    } finally {
      if (timeout) clearTimeout(timeout);
      this.activeRebind = null;
      this.stateReasonContext = "steady_state";
    }
  }

  getInputTrackGeneration() {
    return this.inputTrackGeneration;
  }

  disconnect(reason = "client_disconnect") {
    const connectionAttemptId = this.connectionAttemptId;
    this.connectionAttemptId = null;
    this.abortController?.abort();
    this.abortController = null;
    this.cancelCommit(new DOMException("Session stopped", "AbortError"));
    this.commitStateUncertain = false;
    this.finalizedItem = null;
    this.sessionReportedModel = null;
    this.earlyDeltas.clear();
    this.inputEnabledAt = null;
    this.inputDisabledAt = null;
    this.committedItems.clear();
    this.lastCommittedItemId = null;
    const peer = this.peer;
    const events = this.events;
    this.peer = null;
    this.events = null;
    this.sender = null;
    this.inputTrack = null;
    this.inputTrackGeneration = null;
    this.rebindOperationGeneration += 1;
    this.activeRebind = null;
    this.connectionFailureNotified = false;
    this.cancelDisconnectGracePeriod();
    if (events) {
      events.onopen = null;
      events.onmessage = null;
      events.onerror = null;
      events.onclose = null;
      this.closeChannel(events);
    }
    if (peer) {
      peer.onconnectionstatechange = null;
      this.closePeer(peer);
    }
    liveV2DevelopmentLog("lifecycle", {
      event: "connection_sequence_stopped",
      reason,
      connectionAttemptId,
    });
  }

  private createPeerAttempt(
    stream: MediaStream,
    captureGeneration: number | null,
    abortController: AbortController,
    connectionAttemptId: string,
    attempt: number,
  ): PeerAttempt {
    const peer = new RTCPeerConnection();
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length !== 1) {
      this.closePeer(peer);
      throw new Error("single_audio_track_required");
    }
    this.inputTrack = audioTracks[0];
    this.inputTrackGeneration = captureGeneration;
    const sender = peer.addTrack(audioTracks[0], stream);
    const events = peer.createDataChannel("oai-events");
    this.peer = peer;
    this.events = events;
    liveV2DevelopmentLog("connection", {
      step: "peer_connection_created",
      connectionAttemptId,
      attempt,
      trackCount: 1,
    });
    this.emitDiagnostic({ stage: "peer_connection_created", attempt });

    let settled = false;
    let resolveReady!: () => void;
    let rejectReady!: (error: Error) => void;
    const dataChannelReady = new Promise<void>((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    void dataChannelReady.catch(() => undefined);
    const cancelDataChannelWait = () => {
      if (settled) return;
      settled = true;
      rejectReady(new ConnectionCancelled());
    };

    events.onmessage = (message) => {
      if (this.isCurrent(abortController, connectionAttemptId, peer)) {
        this.handleEvent(message.data);
      }
    };
    events.onopen = () => {
      if (!this.isCurrent(abortController, connectionAttemptId, peer) || settled) return;
      settled = true;
      liveV2DevelopmentLog("connection", {
        step: "data_channel_open",
        connectionAttemptId,
        attempt,
      });
      this.emitDiagnostic({ stage: "data_channel_open", attempt });
      resolveReady();
    };
    events.onerror = () => {
      if (!this.isCurrent(abortController, connectionAttemptId, peer)) return;
      if (!settled) {
        settled = true;
        rejectReady(new Error("data_channel_error"));
      } else {
        this.notifyConnectionFailure(new Error("data_channel_error"));
      }
    };
    events.onclose = () => {
      if (!this.isCurrent(abortController, connectionAttemptId, peer)) return;
      if (!settled) {
        settled = true;
        rejectReady(new Error("data_channel_closed"));
      } else if (peer.connectionState !== "closed") {
        this.notifyConnectionFailure(new Error("data_channel_closed"));
      }
    };
    peer.onconnectionstatechange = () => {
      if (!this.isCurrent(abortController, connectionAttemptId, peer)) return;
      liveV2DevelopmentLog("connection", {
        step: "webrtc_state",
        connectionAttemptId,
        attempt,
        connectionState: peer.connectionState,
        iceConnectionState: peer.iceConnectionState,
      });
      this.emitPeerState("connection_state_changed", this.stateReasonContext);
      if (peer.connectionState === "connected") {
        if (this.disconnectGraceTimer) {
          this.cancelDisconnectGracePeriod();
          if (this.activeRebind) this.activeRebind.recovered = true;
          this.emitPeerState("disconnect_recovered", this.stateReasonContext);
        }
        return;
      }
      if (peer.connectionState === "failed") {
        this.cancelDisconnectGracePeriod();
        this.notifyConnectionFailure(new Error("peer_connection_failed"));
        return;
      }
      if (peer.connectionState === "disconnected") {
        if (this.activeRebind) this.activeRebind.disconnected = true;
        this.emitPeerState("temporary_disconnect", this.stateReasonContext);
        this.startDisconnectGracePeriod(peer, abortController, connectionAttemptId);
      }
    };

    return { peer, events, sender, dataChannelReady, cancelDataChannelWait };
  }

  private cleanupPeerAttempt(resources: PeerAttempt) {
    this.cancelDisconnectGracePeriod();
    resources.cancelDataChannelWait();
    resources.events.onopen = null;
    resources.events.onmessage = null;
    resources.events.onerror = null;
    resources.events.onclose = null;
    this.closeChannel(resources.events);
    resources.peer.onconnectionstatechange = null;
    this.closePeer(resources.peer);
    if (this.events === resources.events) this.events = null;
    if (this.peer === resources.peer) this.peer = null;
    if (this.sender === resources.sender) this.sender = null;
  }

  private closeChannel(channel: RTCDataChannel) {
    if (this.closedChannels.has(channel)) return;
    this.closedChannels.add(channel);
    channel.close();
  }

  private closePeer(peer: RTCPeerConnection) {
    if (this.closedPeers.has(peer)) return;
    this.closedPeers.add(peer);
    peer.close();
  }

  private waitForRetry(
    delayMs: number,
    abortController: AbortController,
    connectionAttemptId: string,
  ) {
    return new Promise<void>((resolve, reject) => {
      if (!this.isCurrent(abortController, connectionAttemptId)) {
        reject(new ConnectionCancelled());
        return;
      }
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        abortController.signal.removeEventListener("abort", cancel);
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish(new ConnectionCancelled());
      const timer = setTimeout(() => {
        if (!this.isCurrent(abortController, connectionAttemptId)) {
          finish(new ConnectionCancelled());
          return;
        }
        finish();
      }, delayMs);
      abortController.signal.addEventListener("abort", cancel, { once: true });
    });
  }

  private waitForDataChannel(ready: Promise<void>, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal.removeEventListener("abort", cancel);
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish(new ConnectionCancelled());
      const timeout = setTimeout(
        () => finish(new Error("data_channel_open_timeout")),
        LIVE_V2_CONFIG.dataChannelOpenTimeoutMs,
      );
      signal.addEventListener("abort", cancel, { once: true });
      ready.then(() => finish(), (error) => finish(error));
    });
  }

  private isCurrent(
    abortController: AbortController,
    connectionAttemptId: string,
    peer?: RTCPeerConnection,
  ) {
    return (
      !abortController.signal.aborted &&
      this.abortController === abortController &&
      this.connectionAttemptId === connectionAttemptId &&
      (!peer || this.peer === peer)
    );
  }

  private ensureCurrent(
    abortController: AbortController,
    connectionAttemptId: string,
    peer?: RTCPeerConnection,
  ) {
    if (!this.isCurrent(abortController, connectionAttemptId, peer)) {
      throw new ConnectionCancelled();
    }
  }

  private handleEvent(raw: unknown) {
    if (typeof raw !== "string") return;
    let event: TranscriptionEvent;
    try {
      event = JSON.parse(raw) as TranscriptionEvent;
    } catch {
      return;
    }
    if (!event || typeof event !== "object") return;
    if (event.type === "session.created" || event.type === "session.updated") {
      const config = event.session?.audio?.input?.transcription;
      const reported = reportedTranscriptionModel(config?.model);
      if (this.sourceLanguage && ((config?.model !== undefined && reported !== LIVE_V2_CONFIG.transcriptionModel) ||
        (config?.languages !== undefined && (!Array.isArray(config.languages) || config.languages.length !== 1 || config.languages[0] !== this.sourceLanguage)))) {
        this.commitStateUncertain = true;
        this.notifyConnectionFailure(new Error("directed_realtime_configuration_mismatch"));
        return;
      }
      if (reported) this.sessionReportedModel = reported;
      return;
    }
    const waiter = this.finalWaiter;
    const itemId = typeof event.item_id === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(event.item_id)
      ? event.item_id : null;
    if (event.type === "input_audio_buffer.committed") {
      if (!itemId || !waiter || waiter.itemId || this.committedItems.has(itemId) ||
        (typeof event.previous_item_id === "string" && event.previous_item_id !== this.lastCommittedItemId)) {
        this.integrityEvent(itemId && this.committedItems.has(itemId)
          ? "duplicate_commit_ack" : "unexpected_commit_ack");
        // A fresh second/unsolicited ack makes further turns ambiguous.
        if (itemId && !this.committedItems.has(itemId)) {
          this.commitStateUncertain = true;
          this.notifyConnectionFailure(new Error("unexpected_commit_ack"));
        }
        return;
      }
      waiter.itemId = itemId;
      waiter.commitAcknowledgedAt = new Date().toISOString();
      this.lastCommittedItemId = itemId;
      this.committedItems.add(itemId);
      const early = waiter.early.get(itemId);
      waiter.early.clear();
      const earlyDeltas = [...this.earlyDeltas];
      this.earlyDeltas.clear();
      for (const [eventId, candidate] of earlyDeltas) {
        if (this.finalWaiter !== waiter) return;
        if (candidate.itemId !== itemId) {
          this.integrityEvent("unmatched_preack_delta");
          continue;
        }
        waiter.deltaEvents.add(eventId);
        if (candidate.text === null) this.integrityEvent("confirmed_precommit_delta");
        else {
          this.integrityEvent("confirmed_preack_delta");
          if (this.finalWaiter === waiter) this.handlers.onDelta(candidate.text);
        }
      }
      if (early && this.finalWaiter === waiter) {
        this.integrityEvent("transcript" in early ? "confirmed_preack_final" : "confirmed_preack_terminal_error");
        if (this.finalWaiter === waiter) this.settleCommit(early);
      }
      return;
    }
    if (
      event.type === "conversation.item.input_audio_transcription.completed" ||
      event.type === "conversation.item.input_audio_transcription.failed" ||
      event.type === "conversation.item.input_audio_transcription.delta"
    ) {
      if (!itemId || (event.content_index !== undefined && event.content_index !== 0)) {
        this.integrityEvent("invalid_transcription_item");
        return;
      }
      const delta = event.type === "conversation.item.input_audio_transcription.delta";
      if (waiter?.itemId !== itemId && this.committedItems.has(itemId)) {
        this.integrityEvent("stale_transcription_event");
        return;
      }
      if (waiter?.itemId && waiter.itemId !== itemId) {
        this.integrityEvent("foreign_transcription_item");
        return;
      }
      if (delta) {
        const eventId = typeof event.event_id === "string" && event.event_id.length > 0 && event.event_id.length <= 256
          ? event.event_id : null;
        if (!eventId || typeof event.delta !== "string" || !event.delta.length) {
          this.integrityEvent("invalid_transcription_delta");
          return;
        }
        if (waiter?.deltaEvents.has(eventId) || this.earlyDeltas.has(eventId)) {
          this.integrityEvent("duplicate_transcription_delta");
          return;
        }
        if (event.delta.length > MAX_DELTA_LENGTH ||
          (waiter?.itemId ? waiter.deltaEvents.size >= 256 : this.earlyDeltas.size >= MAX_EARLY_DELTAS)) {
          this.integrityEvent("transcription_delta_limit");
          return;
        }
        if (waiter?.itemId) {
          waiter.deltaEvents.add(eventId);
          this.handlers.onDelta(event.delta);
        } else {
          this.earlyDeltas.set(eventId, { itemId, text: waiter ? event.delta : null });
          if (this.sourceLanguage && !waiter && this.inputEnabledAt && !this.inputDisabledAt) {
            // Timing evidence only. No uncommitted content is exposed or translated.
            this.emitDiagnostic({ stage: "precommit_delta_observed" });
          }
        }
        return;
      }
      if (!waiter) {
        this.integrityEvent("unassociated_transcription_terminal");
        return;
      }
      const result: TerminalTranscription =
        event.type === "conversation.item.input_audio_transcription.failed"
          ? { error: new Error("realtime_item_transcription_failed") }
          : typeof event.transcript === "string" && event.transcript.length <= MAX_EARLY_TRANSCRIPT_LENGTH
            ? { transcript: event.transcript.trim() }
            : { error: new Error("invalid_realtime_transcript") };
      if (waiter.itemId) {
        this.settleCommit(result);
        return;
      }
      const existing = waiter.early.get(itemId);
      if (existing) {
        const match = ("transcript" in existing && "transcript" in result && existing.transcript === result.transcript) ||
          ("error" in existing && "error" in result && existing.error.message === result.error.message);
        if (match) this.integrityEvent("duplicate_early_transcription_event");
        else {
          this.integrityEvent("conflicting_early_transcription_event");
          waiter.early.set(itemId, { error: new Error("conflicting_realtime_terminal_events") });
        }
      } else if (waiter.early.size < MAX_EARLY_ITEMS) {
        waiter.early.set(itemId, result);
      } else {
        this.integrityEvent("early_transcription_event_limit");
      }
      return;
    }
    if (event.type === "error") {
      if (event.error?.event_id && event.error.event_id !== waiter?.commitEventId) {
        this.integrityEvent("stale_realtime_error");
        return;
      }
      this.notifyConnectionFailure(new Error("realtime_transcription_error"));
    }
  }

  private fail(error: Error) {
    this.cancelCommit(error);
    this.handlers.onError();
  }

  private notifyConnectionFailure(error: Error) {
    if (this.connectionFailureNotified) return;
    this.connectionFailureNotified = true;
    const peer = this.peer;
    this.emitDiagnostic({
      stage: "connection_error",
      at: new Date().toISOString(),
      ...(peer ? {
        connectionState: peer.connectionState,
        iceConnectionState: peer.iceConnectionState,
        signalingState: peer.signalingState,
      } : {}),
      reasonContext: this.stateReasonContext,
      errorStage: "webrtc_connection_state",
      errorCode: error.message,
    });
    this.fail(error);
  }

  private startDisconnectGracePeriod(
    peer: RTCPeerConnection,
    abortController: AbortController,
    connectionAttemptId: string,
  ) {
    if (this.disconnectGraceTimer) return;
    this.disconnectGraceTimer = setTimeout(() => {
      this.disconnectGraceTimer = null;
      if (!this.isCurrent(abortController, connectionAttemptId, peer)) return;
      if (peer.connectionState === "disconnected") {
        this.notifyConnectionFailure(new Error("peer_connection_disconnected"));
      }
    }, RealtimeTranscriptionClientV2.DISCONNECT_GRACE_PERIOD_MS);
  }

  private cancelDisconnectGracePeriod() {
    if (!this.disconnectGraceTimer) return;
    clearTimeout(this.disconnectGraceTimer);
    this.disconnectGraceTimer = null;
  }

  private emitPeerState(
    stage: Extract<RealtimeTranscriptionDiagnosticEvent["stage"],
      | "connection_state_changed"
      | "temporary_disconnect"
      | "disconnect_recovered"
      | "track_rebind_started"
      | "track_rebind_completed"
      | "input_enabled">,
    reasonContext: string,
    details: Partial<RealtimeTranscriptionDiagnosticEvent> = {},
  ) {
    const peer = this.peer;
    this.emitDiagnostic({
      stage,
      at: new Date().toISOString(),
      ...(peer ? {
        connectionState: peer.connectionState,
        iceConnectionState: peer.iceConnectionState,
        signalingState: peer.signalingState,
      } : {}),
      reasonContext,
      ...details,
    });
  }

  private emitDiagnostic(event: RealtimeTranscriptionDiagnosticEvent) {
    this.handlers.onDiagnosticEvent?.(event);
  }
}
