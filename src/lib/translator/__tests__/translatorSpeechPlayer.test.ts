import type { SpeechPlaybackEvent } from "../speechEvidence";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TranslationEntry } from "@/lib/translator/types";
import {
  TranslatorSpeechPlayer,
  type TranslatorSpeechPlayerDependencies,
} from "@/lib/translator/translatorSpeechPlayer";
import {
  getTranslatorSpeechFailure,
  isSpeechPlaybackBlockedError,
  type TranslatorSpeechAsset,
} from "@/lib/translator/speechClient";

const entry: TranslationEntry = {
  id: "translation-1",
  timestamp: 1_700_000_000_000,
  sourceLanguage: "de",
  targetLanguage: "sw",
  originalText: "Guten Morgen.",
  translatedText: "Habari za asubuhi.",
  sourceWasDetected: false,
};

type FakeAudio = HTMLAudioElement & {
  load: ReturnType<typeof vi.fn>;
  pause: ReturnType<typeof vi.fn>;
  play: ReturnType<typeof vi.fn>;
};

function createHarness(
  playAttempts: Array<() => Promise<void>> = [],
  documentVisible = true,
  requestSpeechOverride?: TranslatorSpeechPlayerDependencies["requestSpeech"],
) {
  const audios: FakeAudio[] = [];
  let playAttemptIndex = 0;
  const defaultRequestSpeech: TranslatorSpeechPlayerDependencies["requestSpeech"] =
    async () => ({
      audio: new Blob(["audio"], { type: "audio/mpeg" }),
      diagnostics: {
        ttsModel: "gpt-4o-mini-tts",
        ttsGenerationMs: 400,
      },
      serverDiagnostics: Promise.resolve({ ttsOpenAiTotalMs: 350 }),
    });
  const requestSpeech = vi.fn(requestSpeechOverride ?? defaultRequestSpeech);
  const createObjectUrl = vi.fn(() => "blob:translation-1");
  const revokeObjectUrl = vi.fn();
  const createAudio = vi.fn((url?: string) => {
    const audio = {
      currentTime: 5,
      load: vi.fn(),
      onended: null,
      onerror: null,
      pause: vi.fn(),
      play: vi.fn(() => {
        const playAttempt = playAttempts[playAttemptIndex++];
        return playAttempt?.() ?? Promise.resolve();
      }),
      preload: "",
      src: url ?? "",
    } as unknown as FakeAudio;
    audios.push(audio);
    return audio;
  });
  const player = new TranslatorSpeechPlayer({
    requestSpeech,
    createObjectUrl,
    revokeObjectUrl,
    createAudio,
    isDocumentVisible: () => documentVisible,
  });

  return {
    audios,
    requestSpeech,
    createObjectUrl,
    revokeObjectUrl,
    createAudio,
    player,
  };
}

async function waitForAudio(audios: FakeAudio[], count: number) {
  await vi.waitFor(() => expect(audios).toHaveLength(count));
}

function finishAudio(audio: FakeAudio) {
  audio.onended?.call(audio, new Event("ended"));
}

describe("TranslatorSpeechPlayer", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("records browser events and reuses the same asset when replaying from cache", async () => {
    const { player, audios, requestSpeech } = createHarness();
    const events: SpeechPlaybackEvent[] = [];
    const options = { onEvidence: (event: SpeechPlaybackEvent) => events.push(event) };
    const playback = player.play(entry, 1, options);
    await waitForAudio(audios, 1);
    const audio = audios[0];
    audio.onplaying?.call(audio, new Event("playing"));
    player.pausePlayback();
    await player.resumePlayback();
    audio.currentTime = 1.25;
    player.stopPlayback("stopped");
    await playback;
    expect(events.map((event) => event.kind)).toEqual(expect.arrayContaining(
      ["generated", "attached", "playing", "paused", "resume_resolved", "stopped"],
    ));
    expect(events.at(-1)).toMatchObject({ kind: "stopped", position: { currentTime: 1.25 } });
    const assetId = events.find((event) => event.kind === "generated")?.assetId;
    const replay = player.play(entry, 1, options);
    finishAudio(audio);
    await replay;
    expect(events.filter((event) => event.kind === "generated")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({ kind: "completed", fromCache: true, assetId });
    expect(requestSpeech).toHaveBeenCalledOnce();
  });

  it("records decode errors and only regenerates on a manual next play", async () => {
    const { player, audios, requestSpeech, revokeObjectUrl } = createHarness();
    const first = player.play(entry, 0.9);
    const rejected = expect(first).rejects.toMatchObject({ speechDiagnostics: { phase: "decode", mediaErrorCode: 3 } });
    await waitForAudio(audios, 1);
    Object.defineProperty(audios[0], "error", { value: { code: 3 } });
    audios[0].onerror?.call(audios[0], new Event("error"));
    await rejected;
    expect(requestSpeech).toHaveBeenCalledOnce();
    expect(player.hasCachedAudio(entry, 0.9)).toBe(false);
    expect(revokeObjectUrl).toHaveBeenCalledOnce();
    const second = player.play(entry, 0.9);
    await waitForAudio(audios, 2);
    finishAudio(audios[1]);
    await second;
    expect(requestSpeech).toHaveBeenCalledTimes(2);
  });

  it("keeps recently replayed audio rather than evicting it at the byte limit", async () => {
    const audio = new Blob([new Uint8Array(8 * 1024 * 1024)], {type:"audio/wav"});
    const {player, audios, requestSpeech} = createHarness([], true, async () => ({audio,diagnostics:{ttsModel:"azure-speech-standard-neural",ttsGenerationMs:400}}));
    const entries = ["a", "b", "c", "d"].map(id => ({...entry,id}));
    async function playAndFinish(target: TranslationEntry, audioIndex: number) {
      const playback = player.play(target, 1);
      await vi.waitFor(() => expect(audios[audioIndex]?.onended).toBeTypeOf("function"));
      finishAudio(audios[audioIndex]);
      await playback;
    }
    await playAndFinish(entries[0],0);
    await playAndFinish(entries[1],1);
    await playAndFinish(entries[2],2);
    await playAndFinish(entries[0],0);
    expect(requestSpeech).toHaveBeenCalledTimes(3);
    await playAndFinish(entries[3],3);
    expect(player.hasCachedAudio(entries[0],1)).toBe(true);
    expect(player.hasCachedAudio(entries[1],1)).toBe(false);
    expect(player.hasCachedAudio(entries[2],1)).toBe(true);
    await playAndFinish(entries[0],0);
    expect(requestSpeech).toHaveBeenCalledTimes(4);
    player.dispose();
  });

  it("records cancellation before response without retaining stale audio", async () => {
    let deliver: (asset: TranslatorSpeechAsset) => void = () => {};
    const { player, createObjectUrl } = createHarness([], true, () => new Promise((resolve) => { deliver = resolve; }));
    const events: SpeechPlaybackEvent[] = [];
    const playback = player.play(entry, 1, { onEvidence: (event) => events.push(event) });
    player.stopPlayback();
    deliver({ audio: new Blob(["stale"], { type: "audio/wav" }), diagnostics: { ttsModel: "fixture", ttsGenerationMs: 1 } });
    await expect(playback).rejects.toHaveProperty("name", "AbortError");
    expect(events.map((event) => event.kind)).toEqual(["requested", "aborted"]);
    expect(createObjectUrl).not.toHaveBeenCalled();
  });

  it("starts automatic playback normally when the browser permits it", async () => {
    const harness = createHarness();
    const onPlaybackStarted = vi.fn();
    const onPlaybackCompleted = vi.fn();
    const onSpeechGenerated = vi.fn();
    const onSpeechRequestStarted = vi.fn();
    const onSpeechReady = vi.fn();
    const onAudioPreparationStarted = vi.fn();
    const onAudioPreparationCompleted = vi.fn();
    const onPlayRequested = vi.fn();
    const onSpeechDiagnosticsUpdated = vi.fn();

    const playback = harness.player.play(entry, 1, {
      autoplay: true,
      onSpeechGenerated,
      onSpeechRequestStarted,
      onSpeechReady,
      onPlaybackStarted,
      onPlaybackCompleted,
      onAudioPreparationStarted,
      onAudioPreparationCompleted,
      onPlayRequested,
      onSpeechDiagnosticsUpdated,
    });
    await waitForAudio(harness.audios, 1);
    await vi.waitFor(() => expect(onPlaybackStarted).toHaveBeenCalledOnce());
    finishAudio(harness.audios[0]);
    await playback;
    expect(onPlaybackCompleted).toHaveBeenCalledOnce();

    expect(harness.requestSpeech).toHaveBeenCalledOnce();
    expect(onSpeechRequestStarted).toHaveBeenCalledOnce();
    expect(onSpeechReady).toHaveBeenCalledOnce();
    expect(onAudioPreparationStarted).toHaveBeenCalledOnce();
    expect(onAudioPreparationCompleted).toHaveBeenCalledOnce();
    expect(onPlayRequested).toHaveBeenCalledOnce();
    expect(onSpeechDiagnosticsUpdated).toHaveBeenCalledWith({
      ttsOpenAiTotalMs: 350,
    });
    expect(onSpeechGenerated).toHaveBeenCalledWith({
      ttsModel: "gpt-4o-mini-tts",
      ttsGenerationMs: 400,
    });
  });

  it("records play() resolution as started and waits for natural ended before completion", async () => {
    const harness = createHarness();
    const onPlaybackStarted = vi.fn();
    const onPlaybackCompleted = vi.fn();
    const playback = harness.player.play(entry, 1, {
      onPlaybackStarted,
      onPlaybackCompleted,
    });

    await waitForAudio(harness.audios, 1);
    await vi.waitFor(() => expect(onPlaybackStarted).toHaveBeenCalledOnce());
    expect(onPlaybackCompleted).not.toHaveBeenCalled();

    finishAudio(harness.audios[0]);
    await playback;
    expect(onPlaybackCompleted).toHaveBeenCalledOnce();
  });

  it("aborts preparation and never plays a late speech response", async () => {
    let resolveSpeech: (asset: TranslatorSpeechAsset) => void = () => undefined;
    const requestState: { signal: AbortSignal | null } = { signal: null };
    const requestSpeech: TranslatorSpeechPlayerDependencies["requestSpeech"] =
      (_entry, _speed, signal) => {
        requestState.signal = signal;
        return new Promise((resolve) => {
          resolveSpeech = resolve;
        });
      };
    const harness = createHarness([], true, requestSpeech);
    const playback = harness.player.play(entry, 1, { autoplay: true });

    expect(requestState.signal?.aborted).toBe(false);
    harness.player.stopPlayback();
    expect(requestState.signal?.aborted).toBe(true);

    resolveSpeech({
      audio: new Blob(["late audio"], { type: "audio/mpeg" }),
      diagnostics: { ttsModel: "gpt-4o-mini-tts", ttsGenerationMs: 500 },
    });
    await expect(playback).rejects.toMatchObject({ name: "AbortError" });

    expect(harness.createObjectUrl).not.toHaveBeenCalled();
    expect(harness.audios).toHaveLength(0);
  });

  it("classifies an intentional stop before natural ended as interrupted", async () => {
    const harness = createHarness();
    const onPlaybackCompleted = vi.fn();
    const onPlaybackInterrupted = vi.fn();
    const playback = harness.player.play(entry, 1, {
      onPlaybackCompleted,
      onPlaybackInterrupted,
    });
    await waitForAudio(harness.audios, 1);
    await vi.waitFor(() => expect(harness.audios[0].play).toHaveBeenCalledOnce());

    harness.player.stopPlayback();
    await playback;

    expect(onPlaybackCompleted).not.toHaveBeenCalled();
    expect(onPlaybackInterrupted).toHaveBeenCalledOnce();
  });

  it("ignores a stale ended event after the old playback was stopped", async () => {
    const harness = createHarness();
    const onPlaybackCompleted = vi.fn();
    const playback = harness.player.play(entry, 1, { onPlaybackCompleted });
    await waitForAudio(harness.audios, 1);
    const staleEnded = harness.audios[0].onended!;

    harness.player.stopPlayback();
    staleEnded.call(harness.audios[0], new Event("ended"));
    await playback;

    expect(onPlaybackCompleted).not.toHaveBeenCalled();
  });

  it("ignores a stale media error after the old playback was stopped", async () => {
    const harness = createHarness();
    const playback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);
    const staleError = harness.audios[0].onerror!;

    harness.player.stopPlayback();
    staleError.call(harness.audios[0], new Event("error"));
    await expect(playback).resolves.toBeUndefined();
  });

  it("keeps generated audio cached when iOS blocks autoplay and reuses it on tap", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const notAllowedError = new DOMException(
      "Playback requires a user gesture",
      "NotAllowedError",
    );
    const harness = createHarness([
      async () => Promise.reject(notAllowedError),
      async () => undefined,
    ]);

    await expect(
      harness.player.play(entry, 1, { autoplay: true }),
    ).rejects.toBe(notAllowedError);

    expect(harness.player.hasCachedAudio(entry, 1)).toBe(true);
    expect(harness.requestSpeech).toHaveBeenCalledOnce();
    expect(getTranslatorSpeechFailure(notAllowedError, true)).toEqual({
      kind: "autoplay-blocked",
      message:
        "Audio ist bereit. Tippe einmal auf „Abspielen“ – es wird nicht neu erzeugt.",
    });
    expect(infoSpy).toHaveBeenCalledWith(
      '[translator][speech playback blocked] {"name":"NotAllowedError","autoplay":true}',
    );

    const manualPlayback = harness.player.play(entry, 1, { autoplay: false });
    expect(harness.createAudio).toHaveBeenCalledOnce();
    finishAudio(harness.audios[0]);
    await manualPlayback;

    expect(harness.requestSpeech).toHaveBeenCalledOnce();
    expect(harness.createObjectUrl).toHaveBeenCalledOnce();
  });

  it("reuses the audio element prepared in the recording gesture", async () => {
    const harness = createHarness();

    harness.player.prepareForUserGesture();

    expect(harness.createAudio).toHaveBeenCalledOnce();
    expect(harness.audios[0].play).not.toHaveBeenCalled();

    const playback = harness.player.play(entry, 1);
    await vi.waitFor(() => expect(harness.audios[0].play).toHaveBeenCalledOnce());
    expect(harness.createAudio).toHaveBeenCalledOnce();
    expect(harness.audios[0].src).toBe("blob:translation-1");
    expect(harness.audios[0].load).toHaveBeenCalledOnce();
    finishAudio(harness.audios[0]);
    await playback;
  });

  it("keeps audio ready without attempting autoplay while the page is hidden", async () => {
    const harness = createHarness([], false);
    const onSpeechReady = vi.fn();

    await expect(
      harness.player.play(entry, 1, { autoplay: true, onSpeechReady }),
    ).rejects.toMatchObject({ name: "NotAllowedError" });

    expect(onSpeechReady).toHaveBeenCalledOnce();
    expect(harness.player.hasCachedAudio(entry, 1)).toBe(true);
    expect(harness.audios[0].play).not.toHaveBeenCalled();
  });

  it("keeps technical decode failures separate from autoplay blocking", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const decodeError = new DOMException(
      "The media could not be decoded",
      "NotSupportedError",
    );
    const harness = createHarness([
      async () => Promise.reject(decodeError),
    ]);

    await expect(
      harness.player.play(entry, 1, { autoplay: true }),
    ).rejects.toBe(decodeError);

    expect(isSpeechPlaybackBlockedError(decodeError)).toBe(false);
    expect(getTranslatorSpeechFailure(decodeError, true)).toEqual({
      kind: "playback",
      message: "Die Wiedergabe ist gerade nicht möglich.",
    });
    expect(harness.player.hasCachedAudio(entry, 1)).toBe(true);
    expect(errorSpy).toHaveBeenCalledWith(
      '[translator][speech playback error] {"name":"NotSupportedError","autoplay":true}',
    );
  });

  it("classifies a failure before speech is ready as generation failure", () => {
    expect(getTranslatorSpeechFailure(new Error("player unavailable"), true, false))
      .toEqual({
        kind: "generation",
        message: "Sprachausgabe fehlgeschlagen. Die Übersetzung bleibt erhalten. Tippe auf „Abspielen“, um es erneut zu versuchen.",
      });
  });

  it("generates audio on first replay and reuses the local cache", async () => {
    const harness = createHarness();

    const firstPlayback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);
    finishAudio(harness.audios[0]);
    await firstPlayback;

    const secondPlayback = harness.player.play(entry, 1);
    finishAudio(harness.audios[0]);
    await secondPlayback;

    expect(harness.requestSpeech).toHaveBeenCalledOnce();
    expect(harness.createObjectUrl).toHaveBeenCalledOnce();
    expect(harness.player.hasCachedAudio(entry, 1)).toBe(true);
  });

  it("caches the same entry separately for different speech speeds", async () => {
    const harness = createHarness();

    const normalPlayback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);
    finishAudio(harness.audios[0]);
    await normalPlayback;

    const fasterPlayback = harness.player.play(entry, 1.15);
    await waitForAudio(harness.audios, 2);
    finishAudio(harness.audios[1]);
    await fasterPlayback;

    const fasterReplay = harness.player.play(entry, 1.15);
    finishAudio(harness.audios[1]);
    await fasterReplay;

    expect(harness.requestSpeech).toHaveBeenCalledTimes(2);
    expect(harness.requestSpeech).toHaveBeenNthCalledWith(
      1,
      entry,
      1,
      expect.any(AbortSignal),
    );
    expect(harness.requestSpeech).toHaveBeenNthCalledWith(
      2,
      entry,
      1.15,
      expect.any(AbortSignal),
    );
    expect(harness.player.hasCachedAudio(entry, 1)).toBe(true);
    expect(harness.player.hasCachedAudio(entry, 1.15)).toBe(true);
  });

  it("stops the current audio before another playback starts", async () => {
    const harness = createHarness();

    const firstPlayback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);
    const secondPlayback = harness.player.play(entry, 1);
    expect(harness.createAudio).toHaveBeenCalledOnce();

    expect(harness.audios[0].pause).toHaveBeenCalledOnce();
    expect(harness.audios[0].currentTime).toBe(0);
    await firstPlayback;
    finishAudio(harness.audios[0]);
    await secondPlayback;
  });

  it("pauses and resumes the same audio from its current position", async () => {
    const harness = createHarness();
    const playback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);
    const audio = harness.audios[0];

    expect(harness.player.pausePlayback()).toBe(true);
    expect(audio.pause).toHaveBeenCalledOnce();
    expect(audio.currentTime).toBe(5);

    await harness.player.resumePlayback();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.currentTime).toBe(5);

    finishAudio(audio);
    await playback;
  });

  it("stops playback and revokes cached object URLs when history is cleared", async () => {
    const harness = createHarness();
    const playback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);

    harness.player.clearCache();

    expect(harness.audios[0].pause).toHaveBeenCalled();
    expect(harness.revokeObjectUrl).toHaveBeenCalledWith("blob:translation-1");
    expect(harness.player.hasCachedAudio(entry, 1)).toBe(false);
    await playback;
  });

  it("stops audio and releases URLs when disposed on unmount", async () => {
    const harness = createHarness();
    const playback = harness.player.play(entry, 1);
    await waitForAudio(harness.audios, 1);

    harness.player.dispose();

    expect(harness.audios[0].pause).toHaveBeenCalled();
    expect(harness.revokeObjectUrl).toHaveBeenCalledOnce();
    await playback;
    await expect(harness.player.play(entry, 1)).rejects.toThrow(
      "Speech player is disposed",
    );
  });

  it("does not start delayed audio after a pending request was stopped", async () => {
    let resolveRequest!: (asset: TranslatorSpeechAsset) => void;
    const requestSpeech = vi.fn(
      () =>
        new Promise<TranslatorSpeechAsset>((resolve) => {
          resolveRequest = resolve;
        }),
    );
    const createAudio = vi.fn();
    const player = new TranslatorSpeechPlayer({
      requestSpeech,
      createObjectUrl: vi.fn(() => "blob:late"),
      revokeObjectUrl: vi.fn(),
      createAudio,
    });

    const playback = player.play(entry, 1);
    await vi.waitFor(() => expect(requestSpeech).toHaveBeenCalledOnce());
    player.stopPlayback();
    resolveRequest({
      audio: new Blob(["audio"], { type: "audio/mpeg" }),
      diagnostics: {
        ttsModel: "gpt-4o-mini-tts",
        ttsGenerationMs: 400,
      },
    });

    await expect(playback).rejects.toMatchObject({ name: "AbortError" });
    expect(createAudio).not.toHaveBeenCalled();
  });
});
