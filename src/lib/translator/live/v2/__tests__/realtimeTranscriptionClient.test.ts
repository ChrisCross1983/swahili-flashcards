import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealtimeTranscriptionClientV2 } from "../realtimeTranscriptionClient";

class FakeChannel {
  readyState: RTCDataChannelState = "connecting";
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  sent: string[] = [];
  send(value: string) { this.sent.push(value); }
  close() { this.readyState = "closed"; }
  open() { this.readyState = "open"; this.onopen?.(); }
  emit(value: unknown) { this.onmessage?.({ data: JSON.stringify(value) }); }
}

const peers: FakePeer[] = [];
class FakePeer {
  connectionState: RTCPeerConnectionState = "connecting";
  iceConnectionState: RTCIceConnectionState = "checking";
  signalingState: RTCSignalingState = "stable";
  onconnectionstatechange: (() => void) | null = null;
  channel = new FakeChannel();
  sender: { track: FakeTrack | null; replaceTrack: ReturnType<typeof vi.fn> } = {
    track: null,
    replaceTrack: vi.fn(async (track: FakeTrack | null) => {
      this.sender.track = track;
    }),
  };
  addTrack = vi.fn((track: FakeTrack) => {
    this.sender.track = track;
    return this.sender;
  });
  createDataChannel = vi.fn(() => this.channel);
  createOffer = vi.fn(async () => ({ type: "offer", sdp: "offer-sdp" }));
  setLocalDescription = vi.fn(async () => undefined);
  setRemoteDescription = vi.fn(async () => {
    this.connectionState = "connected";
    this.channel.open();
  });
  close = vi.fn(() => { this.connectionState = "closed"; });
  constructor() { peers.push(this); }
}

class FakeTrack { stop = vi.fn(); }
class FakeStream {
  track = new FakeTrack();
  getAudioTracks() { return [this.track]; }
}

function credentialResponse(secret = "ephemeral-test-secret") {
  return new Response(JSON.stringify({
    clientSecret: secret,
    expiresAt: 123,
    transcriptionModel: "gpt-live-transcribe",
  }), { status: 200 });
}

function sdpResponse(status: number, requestId: string, retryAfter?: string) {
  const headers = new Headers({ "x-request-id": requestId });
  if (retryAfter !== undefined) headers.set("Retry-After", retryAfter);
  if (status >= 200 && status < 300) {
    return new Response("answer-sdp", { status, headers });
  }
  return new Response(JSON.stringify({
    error: {
      type: "server_error",
      code: `status_${status}`,
      message: `Temporary upstream error ${status}`,
    },
  }), { status, headers });
}

async function flush(rounds = 12) {
  for (let index = 0; index < rounds; index += 1) await Promise.resolve();
}

function makeClient(onConnectionAttempt = vi.fn()) {
  return {
    client: new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError: vi.fn(),
      onConnectionAttempt,
    }),
    onConnectionAttempt,
  };
}

describe("RealtimeTranscriptionClientV2", () => {
  beforeEach(() => {
    peers.length = 0;
    vi.unstubAllGlobals();
    vi.stubGlobal("RTCPeerConnection", FakePeer);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("does not resolve a committed turn with another item's final", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_success")));
    const { client } = makeClient();
    await client.connect(new FakeStream() as unknown as MediaStream);
    const channel = peers[0].channel;
    const result = client.finalizeTurn();
    channel.emit({ type: "input_audio_buffer.committed", item_id: "current" });
    channel.emit({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "previous",
      transcript: "Foreign item",
    });
    channel.emit({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "current",
      transcript: "Current item",
    });
    await expect(result).resolves.toBe("Current item");
    client.disconnect();
  });

  it("attributes early deltas only after the commit acknowledges their item", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_success")));
    const onDiagnosticEvent = vi.fn();
    const onDelta = vi.fn();
    const client = new RealtimeTranscriptionClientV2({ onDelta, onError: vi.fn(), onDiagnosticEvent });
    await client.connect(new FakeStream() as unknown as MediaStream);
    const channel = peers[0].channel;
    const delta = (item_id: string, event_id: string) => channel.emit({
      type: "conversation.item.input_audio_transcription.delta", item_id, event_id, delta: event_id,
    });
    client.clearTurn();
    delta("one", "before-commit");
    const result = client.finalizeTurn();
    delta("one", "before-ack");
    delta("one", "before-ack");
    delta("foreign", "foreign-before-ack");
    expect(onDelta).not.toHaveBeenCalled();
    channel.emit({ type: "input_audio_buffer.committed", item_id: "one" });
    expect(onDelta.mock.calls).toEqual([["before-ack"]]);
    channel.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: "one", transcript: "Final" });
    await expect(result).resolves.toBe("Final");
    delta("one", "late");
    expect(onDiagnosticEvent.mock.calls.map(([event]) => event.errorCode).filter(Boolean)).toEqual([
      "duplicate_transcription_delta",
      "confirmed_precommit_delta",
      "confirmed_preack_delta",
      "unmatched_preack_delta",
      "stale_transcription_event",
    ]);
    client.disconnect();
  });

  it("drops pre-commit hints on clear and never accepts an unassociated terminal event", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_success")));
    const onDiagnosticEvent = vi.fn();
    const onDelta = vi.fn();
    const client = new RealtimeTranscriptionClientV2({ onDelta, onError: vi.fn(), onDiagnosticEvent });
    await client.connect(new FakeStream() as unknown as MediaStream);
    const channel = peers[0].channel;
    channel.emit({
      type: "conversation.item.input_audio_transcription.delta", item_id: "one", event_id: "discarded", delta: "Old",
    });
    channel.emit({
      type: "conversation.item.input_audio_transcription.completed", item_id: "one", transcript: "Unassociated",
    });
    client.clearTurn();
    const result = client.finalizeTurn();
    channel.emit({ type: "input_audio_buffer.committed", item_id: "one" });
    channel.emit({
      type: "conversation.item.input_audio_transcription.completed", item_id: "one", transcript: "Current",
    });
    await expect(result).resolves.toBe("Current");
    expect(onDelta).not.toHaveBeenCalled();
    expect(onDiagnosticEvent.mock.calls.map(([event]) => event.errorCode).filter(Boolean)).toEqual([
      "unassociated_transcription_terminal", "unconfirmed_delta_discarded",
    ]);
    client.disconnect();
  });

  it("keeps a buffered final out of the next waiter if delta delivery cancels its turn", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_success")));
    const abort = new AbortController();
    let next: Promise<string> | undefined;
    const client = new RealtimeTranscriptionClientV2({
      onError: vi.fn(),
      onDelta: () => { abort.abort(); next = client.finalizeTurn(); },
    });
    await client.connect(new FakeStream() as unknown as MediaStream);
    const channel = peers[0].channel;
    const first = client.finalizeTurn(abort.signal);
    const cancelled = expect(first).rejects.toMatchObject({ name: "AbortError" });
    channel.emit({
      type: "conversation.item.input_audio_transcription.delta", item_id: "one", event_id: "early", delta: "Partial",
    });
    channel.emit({
      type: "conversation.item.input_audio_transcription.completed", item_id: "one", transcript: "Old",
    });
    channel.emit({ type: "input_audio_buffer.committed", item_id: "one" });
    await cancelled;
    channel.emit({ type: "input_audio_buffer.committed", item_id: "two", previous_item_id: "one" });
    channel.emit({
      type: "conversation.item.input_audio_transcription.completed", item_id: "two", transcript: "Current",
    });
    await expect(next).resolves.toBe("Current");
    client.disconnect();
  });

  async function connected() {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_success")));
    const { client } = makeClient();
    await client.connect(new FakeStream() as unknown as MediaStream);
    const channel = peers.at(-1)!.channel;
    return {
      client,
      commit: (item_id: string) => channel.emit({ type: "input_audio_buffer.committed", item_id }),
      complete: (item_id: string, transcript: string) => channel.emit({
        type: "conversation.item.input_audio_transcription.completed", item_id, transcript,
      }),
      fail: (item_id: string) => channel.emit({
        type: "conversation.item.input_audio_transcription.failed", item_id,
      }),
    };
  }

  it("deduplicates old acks/finals and uses an early final only after matching the new ack", async () => {
    const { client, commit, complete } = await connected();
    const first = client.finalizeTurn();
    commit("one");
    complete("one", "First");
    await expect(first).resolves.toBe("First");
    const second = client.finalizeTurn();
    commit("one");
    complete("one", "Stale");
    complete("foreign", "Foreign");
    complete("two", "Second");
    complete("two", "Second");
    commit("two");
    await expect(second).resolves.toBe("Second");
    expect(peers).toHaveLength(1);
    client.disconnect();
  });

  it("finalizes without any deltas and ignores repeated finals across two warm commits", async () => {
    const { client, commit, complete } = await connected();
    const first = client.finalizeTurn();
    complete("first", "First final");
    commit("first");
    await expect(first).resolves.toBe("First final");
    const second = client.finalizeTurn();
    commit("second");
    complete("first", "Repeated final");
    complete("other", "Foreign final");
    complete("second", "Second final");
    complete("second", "Repeated second final");
    await expect(second).resolves.toBe("Second final");
    client.disconnect();
  });

  it("fails closed if a buffered item has conflicting terminal events before its ack", async () => {
    const { client, commit, complete, fail } = await connected();
    const result = client.finalizeTurn();
    complete("one", "First");
    fail("one");
    commit("one");
    await expect(result).rejects.toThrow("conflicting_realtime_terminal_events");
    client.disconnect();
  });

  it("rejects a matching item failure without losing the warm connection", async () => {
    const { client, commit, complete, fail } = await connected();
    const first = client.finalizeTurn();
    fail("other");
    fail("one");
    commit("one");
    await expect(first).rejects.toThrow("realtime_item_transcription_failed");
    const second = client.finalizeTurn();
    commit("two");
    complete("two", "Second");
    await expect(second).resolves.toBe("Second");
    client.disconnect();
  });

  it("requires a fresh connection after missing ack even if a late ack then arrives", async () => {
    vi.useFakeTimers();
    const { client, commit, complete } = await connected();
    const first = client.finalizeTurn();
    const rejection = expect(first).rejects.toThrow("transcription_commit_ack_timeout");
    complete("one", "Early but unverified");
    await vi.advanceTimersByTimeAsync(10_001);
    await rejection;
    commit("one");
    await expect(client.finalizeTurn()).rejects.toThrow("transcription_channel_unavailable");
    client.disconnect();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_fresh")));
    await client.connect(new FakeStream() as unknown as MediaStream);
    const next = client.finalizeTurn();
    peers[1].channel.emit({ type: "input_audio_buffer.committed", item_id: "new" });
    peers[1].channel.emit({
      type: "conversation.item.input_audio_transcription.completed", item_id: "new", transcript: "Fresh",
    });
    await expect(next).resolves.toBe("Fresh");
    client.disconnect();
  });

  it("starts a new warm turn after timeout with a known item and ignores its late final", async () => {
    vi.useFakeTimers();
    const { client, commit, complete } = await connected();
    const first = client.finalizeTurn();
    commit("slow");
    const expired = expect(first).rejects.toThrow("transcript_final_timeout");
    await vi.advanceTimersByTimeAsync(10_001);
    await expired;
    const second = client.finalizeTurn();
    complete("slow", "Late");
    commit("second");
    complete("second", "Current");
    await expect(second).resolves.toBe("Current");
    expect(peers).toHaveLength(1);
    client.disconnect();
  });

  it("aborts finalization and ignores the cancelled item's final", async () => {
    const { client, commit, complete } = await connected();
    const controller = new AbortController();
    const first = client.finalizeTurn(controller.signal);
    commit("one");
    controller.abort();
    await expect(first).rejects.toMatchObject({ name: "AbortError" });
    const next = client.finalizeTurn();
    complete("one", "Cancelled");
    commit("two");
    complete("two", "Fresh");
    await expect(next).resolves.toBe("Fresh");
    client.disconnect();
  });

  it("creates one transcription connection and commits one authoritative turn", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_success"));
    vi.stubGlobal("fetch", fetchMock);
    const deltas: string[] = [];
    const onConnectionAttempt = vi.fn();
    const onDiagnosticEvent = vi.fn();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: (delta) => deltas.push(delta),
      onError: vi.fn(),
      onConnectionAttempt,
      onDiagnosticEvent,
    });

    await client.connect(new FakeStream() as unknown as MediaStream);
    expect(peers).toHaveLength(1);
    expect(peers[0].addTrack).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[1][0]).toBe("https://api.openai.com/v1/realtime/calls");
    const headers = (fetchMock.mock.calls[1][1] as RequestInit).headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/sdp");
    expect(onConnectionAttempt).toHaveBeenCalledWith({
      attempt: 1,
      httpStatus: 201,
      requestId: "req_success",
    });
    expect(onDiagnosticEvent.mock.calls.map(([event]) => event.stage)).toEqual(
      expect.arrayContaining([
        "session_request_started",
        "session_response",
        "peer_connection_created",
        "offer_created",
        "sdp_request_started",
        "sdp_response",
        "data_channel_open",
        "connection_ready",
      ]),
    );

    peers[0].channel.emit({
      type: "session.created",
      session: { audio: { input: { transcription: { model: "reported-model" } } } },
    });
    const final = client.finalizeTurn();
    expect(JSON.parse(peers[0].channel.sent[0])).toEqual({
      type: "input_audio_buffer.commit", event_id: expect.any(String),
    });
    peers[0].channel.emit({ type: "input_audio_buffer.committed", item_id: "one" });
    peers[0].channel.emit({
      type: "conversation.item.input_audio_transcription.delta",
      event_id: "delta-one",
      item_id: "one",
      delta: "Ndiyo, ",
    });
    peers[0].channel.emit({
      type: "conversation.item.input_audio_transcription.delta",
      event_id: "delta-one",
      item_id: "one",
      delta: "Ndiyo, ",
    });
    peers[0].channel.emit({
      type: "conversation.item.input_audio_transcription.completed",
      item_id: "one",
      transcript: "Ndiyo, asante sana.",
    });
    await expect(final).resolves.toBe("Ndiyo, asante sana.");
    expect(client.getFinalizedItem()).toEqual({
      itemId: "one", commitEventId: JSON.parse(peers[0].channel.sent[0]).event_id,
      sessionReportedModel: "reported-model",
      clientTiming: {
        inputEnabledAt: null,
        inputDisabledAt: null,
        commitSentAt: expect.any(String),
        commitAcknowledgedAt: expect.any(String),
      },
    });
    client.clearTurn();
    expect(client.getFinalizedItem()).toBeNull();
    expect(deltas).toEqual(["Ndiyo, "]);
    client.disconnect();
  });

  it("retries an SDP 500 once with a fresh peer and succeeds on 201", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(500, "req_500_1"))
      .mockResolvedValueOnce(sdpResponse(201, "req_201_2"));
    vi.stubGlobal("fetch", fetchMock);
    const { client, onConnectionAttempt } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(peers).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await connection;

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(peers).toHaveLength(2);
    expect(peers[0].close).toHaveBeenCalledOnce();
    expect(peers[1].connectionState).toBe("connected");
    expect(onConnectionAttempt.mock.calls.map(([details]) => details)).toEqual([
      { attempt: 1, httpStatus: 500, requestId: "req_500_1" },
      { attempt: 2, httpStatus: 201, requestId: "req_201_2" },
    ]);
    client.disconnect();
  });

  it("retries 500 twice with 1s/2s backoff and then succeeds", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(500, "req_1"))
      .mockResolvedValueOnce(sdpResponse(500, "req_2"))
      .mockResolvedValueOnce(sdpResponse(201, "req_3"));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    await flush();
    await vi.advanceTimersByTimeAsync(999);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1_999);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1);
    await connection;

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(peers).toHaveLength(3);
    client.disconnect();
  });

  it("retries SDP 503 and prefers a valid Retry-After header", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(503, "req_503", "0.25"))
      .mockResolvedValueOnce(sdpResponse(201, "req_after_503"));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    await flush();
    await vi.advanceTimersByTimeAsync(249);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    await connection;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    client.disconnect();
  });

  it("fails after four serial SDP 500 attempts", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(500, "req_1"))
      .mockResolvedValueOnce(sdpResponse(500, "req_2"))
      .mockResolvedValueOnce(sdpResponse(500, "req_3"))
      .mockResolvedValueOnce(sdpResponse(500, "req_4"));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    const rejection = expect(connection).rejects.toThrow("sdp_request_failed");
    await flush();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(2_000);
    await vi.advanceTimersByTimeAsync(4_000);
    await rejection;

    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(peers).toHaveLength(4);
    expect(peers.every((peer) => peer.close.mock.calls.length === 1)).toBe(true);
  });

  it.each([400, 403])("does not retry non-transient SDP status %s", async (status) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(status, `req_${status}`));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    await expect(client.connect(new FakeStream() as unknown as MediaStream))
      .rejects.toThrow("sdp_request_failed");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(peers).toHaveLength(1);
  });

  it("preserves 429 retry behavior and reuses the same valid client secret", async () => {
    vi.useFakeTimers();
    const secret = "ephemeral-reused-secret";
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse(secret))
      .mockResolvedValueOnce(sdpResponse(429, "req_rate_limit", "0"))
      .mockResolvedValueOnce(sdpResponse(201, "req_after_limit"));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    await vi.runAllTimersAsync();
    await connection;
    const firstHeaders = (fetchMock.mock.calls[1][1] as RequestInit).headers as Record<string, string>;
    const secondHeaders = (fetchMock.mock.calls[2][1] as RequestInit).headers as Record<string, string>;
    expect(firstHeaders.Authorization).toBe(`Bearer ${secret}`);
    expect(secondHeaders.Authorization).toBe(`Bearer ${secret}`);
    expect(fetchMock.mock.calls.filter(([url]) => url === "/api/translator/live/v2/session"))
      .toHaveLength(1);
    client.disconnect();
  });

  it("aborts a pending 5xx backoff on stop and never starts the stale attempt", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(500, "req_stop"))
      .mockResolvedValueOnce(sdpResponse(201, "req_must_not_run"));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    const rejection = expect(connection).rejects.toMatchObject({ name: "AbortError" });
    await flush();
    client.disconnect("stop");
    await rejection;
    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(peers).toHaveLength(1);
    expect(peers[0].close).toHaveBeenCalledOnce();
  });

  it("closes an in-flight 5xx attempt once when stop wins the response race", async () => {
    vi.useFakeTimers();
    let enteredText!: () => void;
    const textStarted = new Promise<void>((resolve) => { enteredText = resolve; });
    let releaseText!: (value: string) => void;
    const textResult = new Promise<string>((resolve) => { releaseText = resolve; });
    const response = sdpResponse(500, "req_stop_during_response");
    vi.spyOn(response, "text").mockImplementation(() => {
      enteredText();
      return textResult;
    });
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(sdpResponse(201, "req_stale"));
    vi.stubGlobal("fetch", fetchMock);
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    const rejection = expect(connection).rejects.toMatchObject({ name: "AbortError" });
    await textStarted;
    const channelClose = vi.spyOn(peers[0].channel, "close");
    client.disconnect("stop");
    releaseText("upstream failure");
    await rejection;
    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(peers).toHaveLength(1);
    expect(peers[0].close).toHaveBeenCalledOnce();
    expect(channelClose).toHaveBeenCalledOnce();
  });

  it("does not let a retry from an unmounted client affect a remounted client", async () => {
    vi.useFakeTimers();
    let sdpCall = 0;
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/translator/live/v2/session") return credentialResponse();
      sdpCall += 1;
      return sdpCall === 1 ? sdpResponse(500, "req_old") : sdpResponse(201, "req_new");
    });
    vi.stubGlobal("fetch", fetchMock);
    const oldClient = makeClient().client;
    const oldConnection = oldClient.connect(new FakeStream() as unknown as MediaStream);
    const oldRejection = expect(oldConnection).rejects.toMatchObject({ name: "AbortError" });
    await flush();
    oldClient.disconnect("unmount");
    await oldRejection;

    const newClient = makeClient().client;
    await newClient.connect(new FakeStream() as unknown as MediaStream);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(sdpCall).toBe(2);
    expect(peers).toHaveLength(2);
    expect(peers[0].connectionState).toBe("closed");
    expect(peers[1].connectionState).toBe("connected");
    newClient.disconnect();
  });

  it("emits copyable structured logs with request metadata but no secret or SDP", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.useFakeTimers();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const secret = "ek_test_do_not_log_123";
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse(secret))
      .mockResolvedValueOnce(sdpResponse(500, "req_loggable"))
      .mockResolvedValueOnce(sdpResponse(201, "req_success")));
    const { client } = makeClient();

    const connection = client.connect(new FakeStream() as unknown as MediaStream);
    await vi.advanceTimersByTimeAsync(1_000);
    await connection;
    client.disconnect();

    const lines = [...log.mock.calls, ...error.mock.calls].map(([line]) => line);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((line) => typeof line === "string")).toBe(true);
    expect(lines).toContainEqual(expect.stringContaining(
      "[translator-live-v2][connection retry] {\"target\":\"transcription\"",
    ));
    expect(lines).toContainEqual(expect.stringContaining("\"requestId\":\"req_loggable\""));
    const serialized = lines.join("\n");
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain("offer-sdp");
    expect(serialized).not.toContain("answer-sdp");
    expect(serialized).not.toContain("Authorization");
  });

  it("clears discarded local noise without creating a transcript turn", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_clear")));
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError: vi.fn(),
    });
    await client.connect(new FakeStream() as unknown as MediaStream);
    client.clearTurn();
    expect(JSON.parse(peers[0].channel.sent[0])).toEqual({ type: "input_audio_buffer.clear" });
    client.disconnect();
  });

  it("can gate and restore the input sender without changing the Live V2 connection", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_gate")));
    const stream = new FakeStream();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError: vi.fn(),
    });
    await client.connect(stream as unknown as MediaStream);

    await client.setInputEnabled(false);
    await client.setInputEnabled(true);

    expect(peers[0].sender.replaceTrack).toHaveBeenNthCalledWith(1, null);
    expect(peers[0].sender.replaceTrack).toHaveBeenNthCalledWith(
      2,
      stream.track,
    );
    expect(peers).toHaveLength(1);
    client.disconnect();
  });

  it("rebinds a fresh capture track on the warm peer before enabling input", async () => {
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_rebind")));
    const original = new FakeStream();
    const fresh = new FakeStream();
    const onDiagnosticEvent = vi.fn();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError: vi.fn(),
      onDiagnosticEvent,
    });
    await client.connect(original as unknown as MediaStream);
    await client.setInputEnabled(false);

    await client.replaceInputStream(fresh as unknown as MediaStream, 2);
    await client.setInputEnabled(true);

    expect(peers[0].sender.replaceTrack).toHaveBeenNthCalledWith(1, null);
    expect(peers[0].sender.replaceTrack).toHaveBeenNthCalledWith(2, fresh.track);
    expect(peers[0].sender.replaceTrack).not.toHaveBeenCalledWith(original.track);
    expect(client.getInputTrackGeneration()).toBe(2);
    expect(onDiagnosticEvent).toHaveBeenCalledWith(expect.objectContaining({
      stage: "track_rebind_completed",
      captureGeneration: 2,
      trackRebindOutcome: "success",
    }));
    expect(peers).toHaveLength(1);
    client.disconnect();
  });

  it("keeps a transient disconnected state alive through the grace period", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_disconnect_recovered")));
    const onError = vi.fn();
    const diagnostics = vi.fn();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError,
      onDiagnosticEvent: diagnostics,
    });
    await client.connect(new FakeStream() as unknown as MediaStream);

    peers[0].connectionState = "disconnected";
    peers[0].iceConnectionState = "disconnected";
    peers[0].onconnectionstatechange?.();
    await vi.advanceTimersByTimeAsync(500);
    peers[0].connectionState = "connected";
    peers[0].iceConnectionState = "connected";
    peers[0].onconnectionstatechange?.();
    await vi.advanceTimersByTimeAsync(
      RealtimeTranscriptionClientV2.DISCONNECT_GRACE_PERIOD_MS,
    );

    expect(onError).not.toHaveBeenCalled();
    expect(diagnostics.mock.calls.map(([event]) => event.stage)).toEqual(
      expect.arrayContaining(["temporary_disconnect", "disconnect_recovered"]),
    );
    client.disconnect();
  });

  it("times out a hanging track rebind without closing the recorder path", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_rebind_timeout")));
    const diagnostics = vi.fn();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError: vi.fn(),
      onDiagnosticEvent: diagnostics,
    });
    await client.connect(new FakeStream() as unknown as MediaStream);
    await client.setInputEnabled(false);
    peers[0].sender.replaceTrack.mockImplementationOnce(
      () => new Promise<void>(() => undefined),
    );
    const rebind = client.replaceInputStream(
      new FakeStream() as unknown as MediaStream,
      2,
    );
    const rejection = expect(rebind).rejects.toThrow(
      "transcription_track_rebind_timeout",
    );
    await vi.advanceTimersByTimeAsync(
      RealtimeTranscriptionClientV2.TRACK_REBIND_TIMEOUT_MS,
    );
    await rejection;
    expect(diagnostics).toHaveBeenCalledWith(expect.objectContaining({
      stage: "track_rebind_completed",
      captureGeneration: 2,
      trackRebindOutcome: "timeout",
    }));
    client.disconnect();
  });

  it("reports one connection loss when disconnected outlives the grace period", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_disconnect_failed")));
    const onError = vi.fn();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError,
    });
    await client.connect(new FakeStream() as unknown as MediaStream);
    peers[0].connectionState = "disconnected";
    peers[0].onconnectionstatechange?.();
    peers[0].onconnectionstatechange?.();
    await vi.advanceTimersByTimeAsync(
      RealtimeTranscriptionClientV2.DISCONNECT_GRACE_PERIOD_MS,
    );
    expect(onError).toHaveBeenCalledOnce();
    client.disconnect();
  });

  it("treats failed as terminal without waiting for grace", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn()
      .mockResolvedValueOnce(credentialResponse())
      .mockResolvedValueOnce(sdpResponse(201, "req_failed")));
    const onError = vi.fn();
    const client = new RealtimeTranscriptionClientV2({
      onDelta: vi.fn(),
      onError,
    });
    await client.connect(new FakeStream() as unknown as MediaStream);
    peers[0].connectionState = "failed";
    peers[0].onconnectionstatechange?.();
    expect(onError).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
    client.disconnect();
  });
});

describe("directed WebRTC transport", () => {
  beforeEach(() => { peers.length = 0; vi.stubGlobal("RTCPeerConnection", FakePeer); });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  function directedCredential(sourceLanguage: "de" | "sw") {
    return Response.json({clientSecret: "ephemeral", expiresAt: Math.floor(Date.now()/1000)+60,
      transcriptionModel: "gpt-live-transcribe", providerReportedTranscriptionModel: "gpt-live-transcribe", sourceLanguage});
  }

  it("keeps the sender detached until recording, records only partial timing and accepts only the acknowledged final", async () => {
    const onDelta = vi.fn(); const onDiagnosticEvent = vi.fn();
    const fetchMock = vi.fn().mockResolvedValueOnce(directedCredential("sw")).mockImplementationOnce(async () => {
      expect(peers[0].sender.track).toBeNull();
      return sdpResponse(201, "req_directed");
    });
    vi.stubGlobal("fetch", fetchMock);
    const client = new RealtimeTranscriptionClientV2({onDelta,onError:vi.fn(),onDiagnosticEvent},"sw");
    const stream = new FakeStream();
    await client.connect(stream as unknown as MediaStream, 7);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({ sourceLanguage: "sw" });
    const peer = peers[0];
    expect(peer.sender.track).toBeNull();
    await client.setInputEnabled(false);
    await client.setInputEnabled(true, 7);
    expect(peer.sender.track).toBe(stream.track);
    peer.channel.emit({ type:"conversation.item.input_audio_transcription.delta",item_id:"turn",event_id:"delta1",delta:"Nipe" });
    expect(onDelta).not.toHaveBeenCalled();
    expect(onDiagnosticEvent).toHaveBeenCalledWith(expect.objectContaining({stage:"precommit_delta_observed"}));
    await client.setInputEnabled(false);
    expect(peer.sender.track).toBeNull();
    const final = client.finalizeTurn();
    peer.channel.emit({ type:"conversation.item.input_audio_transcription.completed",item_id:"foreign",transcript:"Wrong" });
    peer.channel.emit({ type:"conversation.item.input_audio_transcription.completed",item_id:"turn",transcript:"Nipe ndizi nne." });
    peer.channel.emit({ type:"input_audio_buffer.committed",item_id:"turn" });
    await expect(final).resolves.toBe("Nipe ndizi nne.");
    expect(client.getFinalizedItem()).toMatchObject({itemId:"turn",requestedLanguageHint:"sw"});
    expect(fetchMock).toHaveBeenCalledTimes(2);
    client.disconnect();
  });

  it("rejects a later contradictory session configuration", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(directedCredential("de")).mockResolvedValueOnce(sdpResponse(201,"req_ok")));
    const onError = vi.fn();
    const client = new RealtimeTranscriptionClientV2({onDelta:vi.fn(),onError},"de");
    await client.connect(new FakeStream() as unknown as MediaStream,1);
    peers[0].channel.emit({type:"session.updated",session:{audio:{input:{transcription:{model:"gpt-live-transcribe",languages:["sw"]}}}}});
    expect(onError).toHaveBeenCalledOnce();
    await expect(client.finalizeTurn()).rejects.toThrow();
    client.disconnect();
  });

  it("does not retry directed SDP errors or use a mismatched credential", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(directedCredential("de")).mockResolvedValueOnce(sdpResponse(429,"req_limit"));
    vi.stubGlobal("fetch",fetchMock);
    const first = new RealtimeTranscriptionClientV2({onDelta:vi.fn(),onError:vi.fn()},"de");
    await expect(first.connect(new FakeStream() as unknown as MediaStream)).rejects.toThrow("sdp_request_failed");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    fetchMock.mockResolvedValueOnce(directedCredential("de"));
    const second = new RealtimeTranscriptionClientV2({onDelta:vi.fn(),onError:vi.fn()},"sw");
    await expect(second.connect(new FakeStream() as unknown as MediaStream)).rejects.toThrow("invalid_client_secret_response");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
