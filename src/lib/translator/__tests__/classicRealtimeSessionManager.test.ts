import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CLASSIC_REALTIME_IDLE_TTL_MS,
  ClassicRealtimeSessionManager,
} from "@/lib/translator/classicRealtimeSessionManager";
import type { RealtimeTranscriptionDiagnosticEvent } from "@/lib/translator/live/v2/realtimeTranscriptionClient";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

type Handlers = {
  onDelta: (delta: string) => void;
  onError: () => void;
  onDiagnosticEvent?: (event: RealtimeTranscriptionDiagnosticEvent) => void;
};

function createHarness(options: {
  finalizationFailureThreshold?: number;
  circuitBreakerTurns?: number;
  semanticFailureThreshold?: number;
  semanticCircuitBreakerTurns?: number;
  realtimeEnabled?: boolean;
  directedSessions?: boolean;
  pendingCommitPhase?: "awaiting_ack" | "awaiting_final";
} = {}) {
  let monotonic = 0;
  let wall = Date.parse("2026-08-31T06:00:00.000Z");
  let id = 0;
  const releaseMicrophone = vi.fn();
  const transports: Array<{
    handlers: Handlers;
    sourceLanguage?: "de" | "sw";
    connection: ReturnType<typeof deferred<void>>;
    transcript: ReturnType<typeof deferred<string>>;
    connect: ReturnType<typeof vi.fn>;
    finalizeTurn: ReturnType<typeof vi.fn>;
    clearTurn: ReturnType<typeof vi.fn>;
    setInputEnabled: ReturnType<typeof vi.fn>;
    replaceInputStream: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
    operations: string[];
  }> = [];
  const manager = new ClassicRealtimeSessionManager({
    createTransport: (handlers, sourceLanguage) => {
      const connection = deferred<void>();
      const transcript = deferred<string>();
      const operations: string[] = [];
      const transport = {
        handlers,
        sourceLanguage,
        connection,
        transcript,
        operations,
        connect: vi.fn(() => {
          handlers.onDiagnosticEvent?.({ stage: "session_request_started" });
          handlers.onDiagnosticEvent?.({
            stage: "session_response",
            durationMs: 1_400,
            httpStatus: 200,
          });
          handlers.onDiagnosticEvent?.({ stage: "peer_connection_created" });
          handlers.onDiagnosticEvent?.({ stage: "offer_created" });
          handlers.onDiagnosticEvent?.({ stage: "sdp_request_started" });
          handlers.onDiagnosticEvent?.({
            stage: "sdp_response",
            durationMs: 2_000,
            httpStatus: 201,
            requestId: "req_test",
          });
          handlers.onDiagnosticEvent?.({ stage: "remote_description_set" });
          handlers.onDiagnosticEvent?.({ stage: "data_channel_open" });
          return connection.promise;
        }),
        finalizeTurn: vi.fn(() => {
          operations.push("commit");
          return transcript.promise;
        }),
        getPendingCommitPhase: () => options.pendingCommitPhase ?? null,
        clearTurn: vi.fn(() => operations.push("clear")),
        setInputEnabled: vi.fn(async (enabled: boolean) => {
          operations.push(enabled ? "sender_on" : "sender_off");
        }),
        replaceInputStream: vi.fn(async (_stream: MediaStream, generation: number) => {
          operations.push(`bind_${generation}`);
          handlers.onDiagnosticEvent?.({
            stage: "track_rebind_started",
            at: new Date(wall).toISOString(),
            captureGeneration: generation,
            connectionState: "connected",
            iceConnectionState: "connected",
            signalingState: "stable",
            reasonContext: "track_rebind",
            senderHadTrackBeforeRebind: false,
          });
          handlers.onDiagnosticEvent?.({
            stage: "track_rebind_completed",
            at: new Date(wall).toISOString(),
            captureGeneration: generation,
            connectionState: "connected",
            iceConnectionState: "connected",
            signalingState: "stable",
            reasonContext: "track_rebind",
            trackRebindOutcome: "success",
            senderHadTrackBeforeRebind: false,
          });
        }),
        disconnect: vi.fn(),
      };
      transports.push(transport);
      return transport;
    },
    releaseMicrophone,
    now: () => monotonic,
    wallNow: () => wall,
    randomId: () => `id-${++id}`,
    finalizationFailureThreshold: options.finalizationFailureThreshold,
    circuitBreakerTurns: options.circuitBreakerTurns,
    semanticFailureThreshold: options.semanticFailureThreshold,
    semanticCircuitBreakerTurns: options.semanticCircuitBreakerTurns,
    realtimeEnabled: options.realtimeEnabled,
    directedSessions: options.directedSessions,
  });
  const stream = {} as MediaStream;
  const advanceClock = (ms: number) => {
    monotonic += ms;
    wall += ms;
  };
  return { manager, stream, transports, releaseMicrophone, advanceClock };
}

async function flush() {
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

describe("ClassicRealtimeSessionManager", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("bypasses two turns after two organic semantic failures and closes on a successful probe", async () => {
    const harness = createHarness({
      semanticFailureThreshold: 2,
      semanticCircuitBreakerTurns: 2,
    });
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);

    for (let index = 0; index < 2; index += 1) {
      const turn = await harness.manager.prepareTurn(harness.stream);
      await harness.manager.recordingStarted(turn, harness.stream, index + 2);
      const final = harness.manager.finishTurn(turn);
      harness.transports[0].transcript.resolve(`Nie Bgani ${index}`);
      await final;
      expect(harness.manager.recordSemanticFailure(turn, { organic: true }).tripped)
        .toBe(index === 1);
      harness.transports[0].transcript = deferred<string>();
    }

    for (let index = 0; index < 2; index += 1) {
      const safe = await harness.manager.prepareTurn(harness.stream);
      expect(safe).toMatchObject({
        transcriptionPath: "audio_upload_fallback",
        fallbackReason: "realtime_semantic_circuit_breaker",
        semanticCircuitBreakerBypassed: true,
      });
      await harness.manager.recordingStarted(safe, harness.stream, index + 4);
      await harness.manager.finishTurn(safe);
    }

    const probe = await harness.manager.prepareTurn(harness.stream);
    expect(probe).toMatchObject({
      transcriptionPath: "realtime",
      semanticCircuitBreakerProbe: true,
    });
    await harness.manager.recordingStarted(probe, harness.stream, 6);
    const probeFinal = harness.manager.finishTurn(probe);
    harness.transports[0].transcript.resolve("Ni bei gani?");
    await probeFinal;
    expect(harness.manager.recordSemanticSuccess(probe, { organic: true }))
      .toEqual({ recoveredProbe: true });
    expect(harness.manager.getConnectionDiagnostics()).toMatchObject({
      realtimeSemanticCircuitBreakerTrips: 1,
      realtimeSemanticFailureStreak: 0,
      realtimeSemanticProbePending: false,
    });
  });

  it("excludes QA semantic outcomes and reopens immediately when a probe fails", async () => {
    const harness = createHarness({
      semanticFailureThreshold: 1,
      semanticCircuitBreakerTurns: 1,
    });
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);
    const qa = await harness.manager.prepareTurn(harness.stream);
    expect(harness.manager.recordSemanticFailure(qa, { organic: false }).tripped).toBe(false);
    await harness.manager.abortTurn(qa);
    expect(harness.manager.getConnectionDiagnostics().realtimeSemanticCircuitBreakerTrips).toBe(0);

    const organic = await harness.manager.prepareTurn(harness.stream);
    expect(harness.manager.recordSemanticFailure(organic, { organic: true }))
      .toEqual({ tripped: true, probe: false });
    await harness.manager.abortTurn(organic);
    const safe = await harness.manager.prepareTurn(harness.stream);
    expect(safe.fallbackReason).toBe("realtime_semantic_circuit_breaker");
    await harness.manager.finishTurn(safe);
    const probe = await harness.manager.prepareTurn(harness.stream);
    expect(probe.semanticCircuitBreakerProbe).toBe(true);
    expect(harness.manager.recordSemanticFailure(probe, { organic: true }))
      .toEqual({ tripped: true, probe: true });
    expect(harness.manager.getConnectionDiagnostics()
      .realtimeSemanticCircuitBreakerTrips).toBe(2);
    await harness.manager.abortTurn(probe);
  });

  it("resets a non-probe semantic streak after an organic realtime success", async () => {
    const harness = createHarness({ semanticFailureThreshold: 2 });
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);
    const first = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordSemanticFailure(first, { organic: true });
    harness.manager.recordSemanticSuccess(first, { organic: true });
    expect(harness.manager.getConnectionDiagnostics()).toMatchObject({
      realtimeSemanticFailureStreak: 0,
      realtimeSemanticCircuitBreakerTrips: 0,
    });
    await harness.manager.abortTurn(first);
  });

  it.each([
    ["awaiting_ack", "transcription_commit_ack_timeout"],
    ["awaiting_final", "transcript_final_timeout"],
  ] as const)("classifies the Classic timeout while %s", async (pendingCommitPhase, code) => {
    vi.useFakeTimers();
    const harness = createHarness({ pendingCommitPhase });
    const cold = harness.manager.prepareTurn(harness.stream);
    void harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);
    const warm = harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(warm, harness.stream);
    const result = harness.manager.finishTurn(warm);
    await flush();
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(result).resolves.toMatchObject({ ok: false, fallbackReason: "transcript_timeout" });
    expect(harness.manager.getConnectionDiagnostics().transcriptionIntegrityEvents).toEqual({ [code]: 1 });
    harness.manager.close();
  });

  it("warms in the background, then reuses one connection for turns two and three", async () => {
    const harness = createHarness();
    const first = await harness.manager.prepareTurn(harness.stream);
    expect(first.transcriptionPath).toBe("audio_upload_fallback");
    expect(first.fallbackReason).toBe("realtime_not_ready_at_recording_start");

    harness.manager.recordingStarted(first, harness.stream);
    harness.manager.recordingStarted(first, harness.stream);
    expect(harness.transports).toHaveLength(1);
    harness.advanceClock(4_700);
    harness.transports[0].connection.resolve();
    await flush();
    await expect(harness.manager.finishTurn(first)).resolves.toEqual({
      ok: false,
      fallbackReason: "realtime_not_ready_at_recording_start",
    });

    const second = await harness.manager.prepareTurn(harness.stream);
    expect(second).toMatchObject({
      transcriptionPath: "realtime",
      realtimeConnectionReused: true,
      warmStart: true,
      connectionId: "id-2",
    });
    await harness.manager.recordingStarted(second, harness.stream, 2);
    const secondFinal = harness.manager.finishTurn(second);
    harness.transports[0].transcript.resolve("Habari yako?");
    await expect(secondFinal).resolves.toEqual({
      ok: true,
      authoritativeTranscript: "Habari yako?",
    });

    const third = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(third, harness.stream, 3);
    const thirdFinal = harness.manager.finishTurn(third);
    harness.transports[0].transcript = deferred<string>();
    // finalizeTurn captured the previous resolved promise; it still represents one commit.
    await expect(thirdFinal).resolves.toMatchObject({ ok: true });

    expect(harness.transports).toHaveLength(1);
    expect(harness.transports[0].connect).toHaveBeenCalledOnce();
    expect(harness.transports[0].finalizeTurn).toHaveBeenCalledTimes(2);
  });

  it("clears and gates the buffer around every warm realtime turn", async () => {
    const harness = createHarness();
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);
    harness.transports[0].operations.length = 0;

    const warm = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(warm, harness.stream, 2);
    const final = harness.manager.finishTurn(warm);
    harness.transports[0].transcript.resolve("Guten Morgen.");
    await final;

    expect(harness.transports[0].operations).toEqual([
      "clear",
      "bind_2",
      "sender_on",
      "sender_off",
      "commit",
      "clear",
    ]);
  });

  it("falls back on connection loss, reconnects without blocking, and uses realtime next", async () => {
    vi.useFakeTimers();
    const harness = createHarness();
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);

    const warm = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(warm, harness.stream, 2);
    harness.transports[0].handlers.onError();
    await expect(harness.manager.finishTurn(warm)).resolves.toEqual({
      ok: false,
      fallbackReason: "connection_lost_during_recording",
    });

    const duringReconnect = await harness.manager.prepareTurn(harness.stream);
    expect(duringReconnect.transcriptionPath).toBe("audio_upload_fallback");
    harness.manager.recordingStarted(duringReconnect, harness.stream);
    expect(harness.transports).toHaveLength(2);
    harness.transports[1].connection.resolve();
    await flush();
    await harness.manager.finishTurn(duringReconnect);
    const recovered = await harness.manager.prepareTurn(harness.stream);
    expect(recovered.transcriptionPath).toBe("realtime");
    expect(harness.manager.getConnectionDiagnostics().reconnectCount).toBe(1);
  });

  it("closes the peer and microphone after the idle TTL and restarts cold", async () => {
    vi.useFakeTimers();
    const harness = createHarness();
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);

    await vi.advanceTimersByTimeAsync(CLASSIC_REALTIME_IDLE_TTL_MS);
    expect(harness.transports[0].disconnect).toHaveBeenCalledWith(
      "classic_idle_ttl",
    );
    expect(harness.releaseMicrophone).toHaveBeenCalledOnce();
    expect(harness.manager.getState()).toBe("idle");

    const restarted = await harness.manager.prepareTurn(harness.stream);
    expect(restarted.transcriptionPath).toBe("audio_upload_fallback");
    harness.manager.recordingStarted(restarted, harness.stream);
    expect(harness.transports).toHaveLength(2);
    expect(
      harness.manager.getConnectionDiagnostics().connectionAttempts[1].reason,
    ).toBe("idle_restart");
  });

  it("falls back when a warm transcript is not finalized in time", async () => {
    vi.useFakeTimers();
    const harness = createHarness();
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);

    const warm = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(warm, harness.stream, 2);
    const final = harness.manager.finishTurn(warm);
    await vi.advanceTimersByTimeAsync(3_000);

    await expect(final).resolves.toEqual({
      ok: false,
      fallbackReason: "transcript_timeout",
    });
    expect(harness.transports[0].disconnect).toHaveBeenCalledWith(
      "classic_turn_finalization_failed",
    );
  });

  it("exports detailed connection attempts and ignores stale callbacks after close", async () => {
    const harness = createHarness();
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.advanceClock(4_800);
    harness.transports[0].connection.resolve();
    await flush();

    const diagnostics = harness.manager.getConnectionDiagnostics();
    expect(diagnostics).toMatchObject({
      connectionAttemptsTotal: 1,
      connectionSuccesses: 1,
      connectionFailures: 0,
      reconnectCount: 0,
    });
    expect(diagnostics.connectionAttempts[0]).toMatchObject({
      reason: "initial_background_warm",
      status: "success",
      sessionRouteMs: 1_400,
      sdpHttpStatus: 201,
      sdpRequestId: "req_test",
      sdpMs: 2_000,
      totalSetupMs: 4_800,
    });

    harness.manager.close("classic_unmount");
    harness.transports[0].handlers.onError();
    expect(harness.manager.getState()).toBe("closed");
    expect(harness.releaseMicrophone).toHaveBeenCalledOnce();
  });

  it("reports failed connection setup without failing the active recording", async () => {
    vi.useFakeTimers();
    const harness = createHarness();
    const cold = await harness.manager.prepareTurn(harness.stream);
    harness.manager.recordingStarted(cold, harness.stream);
    harness.transports[0].connection.reject(
      Object.assign(new Error("client_secret_failed"), { name: "NetworkError" }),
    );
    await flush();

    expect(cold.transcriptionPath).toBe("audio_upload_fallback");
    expect(harness.manager.getState()).toBe("recording");
    expect(harness.manager.getConnectionDiagnostics()).toMatchObject({
      connectionAttemptsTotal: 1,
      connectionSuccesses: 0,
      connectionFailures: 1,
    });
    harness.manager.close("test_cleanup");
  });

  it("binds the current capture generation before enabling a warm sender", async () => {
    const harness = createHarness();
    const first = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(first, harness.stream, 1);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(first);
    harness.transports[0].operations.length = 0;

    const nextStream = {} as MediaStream;
    const warm = await harness.manager.prepareTurn(nextStream);
    expect(harness.transports[0].operations).toEqual([]);

    await harness.manager.recordingStarted(warm, nextStream, 2);

    expect(harness.transports[0].replaceInputStream)
      .toHaveBeenCalledWith(nextStream, 2);
    expect(harness.transports[0].operations).toEqual([
      "clear",
      "bind_2",
      "sender_on",
    ]);
    expect(warm.realtimeInputTrackGeneration).toBe(2);
    expect(warm).toMatchObject({
      trackRebindOutcome: "success",
      trackRebindMs: 0,
      senderHadTrackBeforeRebind: false,
      connectionStateBeforeRebind: "connected",
      connectionStateAfterRebind: "connected",
    });
    expect(harness.manager.getConnectionDiagnostics()
      .realtimeConnectionStateTimeline).toEqual(expect.arrayContaining([
        expect.objectContaining({
          event: "track_rebind_started",
          reasonContext: "track_rebind",
        }),
      ]));
  });

  it("rebinds a newer capture generation when a background connection resolves late", async () => {
    const harness = createHarness();
    const firstStream = {} as MediaStream;
    const secondStream = {} as MediaStream;
    const first = await harness.manager.prepareTurn(firstStream);
    await harness.manager.recordingStarted(first, firstStream, 1);
    await harness.manager.finishTurn(first);

    const second = await harness.manager.prepareTurn(secondStream);
    await harness.manager.recordingStarted(second, secondStream, 2);
    harness.transports[0].connection.resolve();
    await flush();

    expect(harness.transports[0].replaceInputStream)
      .toHaveBeenCalledWith(secondStream, 2);
    expect(second.realtimeInputTrackGeneration).toBe(2);
    expect(second.realtimeTransportReady).toBe(true);
    await harness.manager.finishTurn(second);
  });

  it("temporarily bypasses realtime after the configured finalization threshold", async () => {
    vi.useFakeTimers();
    const harness = createHarness({
      finalizationFailureThreshold: 1,
      circuitBreakerTurns: 2,
    });
    const cold = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(cold, harness.stream, 1);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(cold);

    const warm = await harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(warm, harness.stream, 2);
    const final = harness.manager.finishTurn(warm);
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(final).resolves.toMatchObject({ ok: false });

    const bypassed = await harness.manager.prepareTurn(harness.stream);
    expect(bypassed).toMatchObject({
      transcriptionPath: "audio_upload_fallback",
      fallbackReason: "realtime_circuit_breaker",
      circuitBreakerBypassed: true,
    });
    await harness.manager.recordingStarted(bypassed, harness.stream, 3);
    expect(harness.transports).toHaveLength(1);
    await harness.manager.finishTurn(bypassed);
    expect(harness.manager.getConnectionDiagnostics()).toMatchObject({
      realtimeCircuitBreakerTrips: 1,
      realtimeCircuitBreakerTurnsRemaining: 1,
    });
  });

  it("keeps explicit speaker turns on upload and permits subsequent AUTO realtime", async () => {
    const harness = createHarness();
    for (let i = 0; i < 4; i++) {
      const turn = harness.manager.prepareTurn(harness.stream, undefined, true);
      await harness.manager.recordingStarted(turn, harness.stream, i);
      expect(turn.transcriptionPath).toBe("audio_upload_fallback");
      await harness.manager.finishTurn(turn);
    }
    expect(harness.transports).toHaveLength(0);
    const auto = harness.manager.prepareTurn(harness.stream);
    await harness.manager.recordingStarted(auto, harness.stream, 5);
    expect(harness.transports).toHaveLength(1);
    harness.transports[0].connection.resolve();
    await flush();
    await harness.manager.finishTurn(auto);
    const explicit = harness.manager.prepareTurn(harness.stream, undefined, true);
    expect(harness.transports[0].disconnect).toHaveBeenCalledWith("classic_explicit_upload");
    await harness.manager.recordingStarted(explicit, harness.stream, 6);
    await harness.manager.finishTurn(explicit);
    expect(harness.transports).toHaveLength(1);
    expect(harness.transports[0].finalizeTurn).not.toHaveBeenCalled();
  });

  it("uses feature-flag safe mode without creating a realtime transport", async () => {
    const harness = createHarness({ realtimeEnabled: false });
    const turn = await harness.manager.prepareTurn(harness.stream);
    expect(turn).toMatchObject({
      transcriptionPath: "audio_upload_fallback",
      fallbackReason: "realtime_disabled",
      transcriptionPathDecisionReason: "realtime_temporarily_bypassed",
    });
    await harness.manager.recordingStarted(turn, harness.stream, 1);
    expect(harness.transports).toHaveLength(0);
    await expect(harness.manager.finishTurn(turn)).resolves.toEqual({
      ok: false,
      fallbackReason: "realtime_disabled",
    });
  });
  it("holds the warm sender behind cleanup and never commits discarded audio", async () => {
    const { manager, stream, transports } = createHarness();
    const cold = manager.prepareTurn(stream);
    await manager.recordingStarted(cold, stream);
    transports[0].connection.resolve();
    await flush();
    await manager.finishTurn(cold);

    const old = manager.prepareTurn(stream);
    const rebind = deferred<void>();
    transports[0].replaceInputStream.mockReturnValueOnce(rebind.promise);
    const activation = manager.recordingStarted(old, stream, 2);
    const cleanup = manager.abortTurn(old);
    await manager.abortTurn(old);
    const next = manager.prepareTurn(stream);
    const nextActivation = manager.recordingStarted(next, stream, 3);

    rebind.resolve();
    await Promise.all([activation, cleanup, nextActivation]);
    expect(transports).toHaveLength(1);
    expect(transports[0].finalizeTurn).not.toHaveBeenCalled();
    expect(transports[0].operations.at(-1)).toBe("sender_on");
    expect(next.realtimeInputTrackGeneration).toBe(3);
    expect(manager.getState()).toBe("recording");
    await manager.abortTurn(next);
    manager.close();
  });

  it("isolates late transcripts and connection errors after cancellation of a commit", async () => {
    const { manager, stream, transports } = createHarness();
    const cold = manager.prepareTurn(stream);
    await manager.recordingStarted(cold, stream);
    transports[0].connection.resolve();
    await flush();
    await manager.finishTurn(cold);

    const old = manager.prepareTurn(stream);
    await manager.recordingStarted(old, stream);
    const oldResult = manager.finishTurn(old);
    const cancelled = expect(oldResult).rejects.toMatchObject({ name: "AbortError" });
    await flush();
    expect(transports[0].finalizeTurn).toHaveBeenCalledOnce();
    await manager.abortTurn(old);
    const next = manager.prepareTurn(stream);
    await manager.recordingStarted(next, stream);
    transports[0].handlers.onError();
    transports[0].transcript.resolve("late discarded transcript");
    await cancelled;

    expect(transports[0].disconnect).toHaveBeenCalledOnce();
    expect(manager.getState()).toBe("recording");
    expect(manager.getConnectionDiagnostics().realtimeFinalizationFailureCount).toBe(0);
    manager.close();
  });

  it("reports a genuine cleanup error without counting it as a finalization failure", async () => {
    const { manager, stream, transports } = createHarness();
    const cold = manager.prepareTurn(stream);
    await manager.recordingStarted(cold, stream);
    transports[0].connection.resolve();
    await flush();
    await manager.finishTurn(cold);

    const old = manager.prepareTurn(stream);
    await manager.recordingStarted(old, stream);
    transports[0].setInputEnabled.mockRejectedValueOnce(new Error("provider details"));
    await expect(manager.abortTurn(old)).rejects.toThrow("classic_turn_cleanup_failed");
    expect(transports[0].disconnect).toHaveBeenCalledWith("classic_turn_cleanup_failed");
    expect(manager.getConnectionDiagnostics().realtimeFinalizationFailureCount).toBe(0);
    manager.close();
  });

});


describe("directed Classic realtime turns", () => {
  afterEach(() => vi.useRealTimers());

  it("opens one gated session per direction and closes it after its correlated final", async () => {
    const h = createHarness({directedSessions: true});
    for (const [index, source] of (["de", "sw", "de"] as const).entries()) {
      const onDelta = vi.fn();
      const handle = h.manager.prepareTurn(h.stream, onDelta, false, source);
      const setup = h.manager.prepareDirectedConnection(handle, index + 1);
      const transport = h.transports[index];
      expect(transport.sourceLanguage).toBe(source);
      expect(handle.transcriptionPath).toBe("audio_upload_fallback");
      transport.connection.resolve();
      await setup;
      expect(handle.transcriptionPath).toBe("realtime");
      expect(handle.realtimeConnectionReused).toBe(false);
      expect(transport.operations).toEqual(["sender_off"]);
      await h.manager.recordingStarted(handle, h.stream, index + 1);
      expect(transport.operations.at(-1)).toBe("sender_on");
      transport.handlers.onDiagnosticEvent?.({stage: "precommit_delta_observed"});
      expect(onDelta).toHaveBeenCalledOnce();
      const final = h.manager.finishTurn(handle);
      await flush();
      expect(transport.operations.slice(-2)).toEqual(["sender_off", "commit"]);
      transport.transcript.resolve(`Final ${source}`);
      expect(await final).toMatchObject({ok: true, authoritativeTranscript: `Final ${source}`});
      expect(transport.disconnect).toHaveBeenCalledWith("classic_directed_turn_completed");
      expect(h.transports).toHaveLength(index + 1);
    }
    h.manager.close();
  });

  it("closes a timed-out setup before upload and ignores delayed readiness", async () => {
    vi.useFakeTimers();
    const h = createHarness({directedSessions: true});
    const handle = h.manager.prepareTurn(h.stream, undefined, false, "sw");
    const setup = h.manager.prepareDirectedConnection(handle, 1);
    await vi.advanceTimersByTimeAsync(3500);
    await setup;
    expect(handle.fallbackReason).toBe("connection_timeout");
    expect(h.transports[0].disconnect).toHaveBeenCalledOnce();
    h.transports[0].connection.resolve();
    await flush();
    await h.manager.recordingStarted(handle, h.stream, 1);
    expect(await h.manager.finishTurn(handle)).toEqual({ok:false,fallbackReason:"connection_timeout"});
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.transports).toHaveLength(1);
    expect(h.transports[0].finalizeTurn).not.toHaveBeenCalled();
    h.manager.close();
  });

  it("aborts opening and never starts a background session for AUTO or bypassed turns", async () => {
    const h = createHarness({directedSessions:true});
    const handle = h.manager.prepareTurn(h.stream, undefined, false, "de");
    const setup = h.manager.prepareDirectedConnection(handle, 1);
    const rejected = expect(setup).rejects.toMatchObject({name:"AbortError"});
    await h.manager.abortTurn(handle);
    h.transports[0].connection.resolve();
    await rejected;
    expect(h.transports[0].disconnect).toHaveBeenCalledOnce();
    const auto = h.manager.prepareTurn(h.stream, undefined, true);
    await h.manager.recordingStarted(auto, h.stream, 2);
    expect(await h.manager.finishTurn(auto)).toMatchObject({ok:false,fallbackReason:"realtime_disabled"});
    expect(h.transports).toHaveLength(1);
    h.manager.close();
  });
});
