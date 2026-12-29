import { afterEach, describe, expect, it, vi } from "vitest";
import { requestClassicTranslation } from "@/lib/translator/classicTranslationPipeline";
import type { TranslationResult } from "@/lib/translator/types";
import { TranslatorOperationError } from "@/lib/translator/reliability";
import { TranslatorClientError } from "@/lib/translator/client";

const direction = { sourceLanguage: "auto", targetLanguage: "auto" } as const;
const result = {
  originalText: "Habari yako?",
  translatedText: "Wie geht es dir?",
  sourceLanguage: "sw",
  targetLanguage: "de",
  diagnostics: {
    transcriptionModel: "gpt-live-transcribe",
    translationModel: "gpt-5.6-terra",
    transcriptionMs: 900,
    autoTranslateMs: 300,
    serverTranslationTotalMs: 310,
    transcriptionFallbackUsed: false,
    detectedLanguage: "sw",
  },
} satisfies TranslationResult;

describe("classic post-stop translation path", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("makes only one upload for experimental Classic AUTO, even with a stale realtime result or retryable failure", async () => {
    const audio = new Blob([new Uint8Array(4096)], {type:"audio/webm"});
    const requestText = vi.fn();
    const requestAudio = vi.fn().mockResolvedValueOnce(result);
    const input = {
      realtimeResult: {ok:true,authoritativeTranscript:"Test."} as const,
      transcriptionMs: 200, getAudioBlob: async () => audio, direction,
      signal: new AbortController().signal, singleUploadAuto: true,
    };
    await expect(requestClassicTranslation(input,{requestText,requestAudio})).resolves.toEqual(result);
    expect(requestText).not.toHaveBeenCalled();
    expect(requestAudio).toHaveBeenCalledOnce();
    const failure = new TranslatorOperationError({
      category:"SERVICE_UNAVAILABLE",message:"temporary",healthStatus:"offline",
      httpStatus:503,apiErrorCode:"service_unavailable",retryable:true,retryAfterMs:0,authFailureType:null,
    });
    requestAudio.mockRejectedValue(failure);
    await expect(requestClassicTranslation(input,{requestText,requestAudio})).rejects.toBe(failure);
    expect(requestAudio).toHaveBeenCalledTimes(2);
    expect(requestText).not.toHaveBeenCalled();
  });

  it.each([
    { sourceLanguage: "de", targetLanguage: "sw" },
    { sourceLanguage: "sw", targetLanguage: "de" },
  ] as const)("preserves explicit direction through realtime quality rescue", async (explicitDirection) => {
    const audio = new Blob([new Uint8Array(4096)], { type: "audio/webm" });
    const requestAudio = vi.fn().mockResolvedValue(result);
    const requestText = vi.fn();
    await requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Es ist schon morgen ".repeat(205) },
      transcriptionMs: 200, getAudioBlob: async () => audio, direction: explicitDirection,
      signal: new AbortController().signal,
    }, { requestText, requestAudio });
    expect(requestText).not.toHaveBeenCalled();
    expect(requestAudio).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledWith(audio, explicitDirection, expect.objectContaining({ requestPhase: "quality_rescue" }));
  });

  it("blocks a 205-fold realtime result locally and links the one failed upload rescue", async () => {
    const original = new Blob([new Uint8Array(4_096)], { type: "audio/webm" });
    const requestText = vi.fn();
    const error = new TranslatorClientError({
      category: "TRANSCRIPTION", message: "inconclusive", healthStatus: "healthy",
      httpStatus: 422, apiErrorCode: "stt_transcript_implausible", retryable: false,
      retryAfterMs: null, authFailureType: null,
    });
    const requestAudio = vi.fn().mockRejectedValue(error);
    const onAttemptCompleted = vi.fn();
    const getAudioBlob = vi.fn().mockResolvedValue(original);
    await expect(requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Es ist schon morgen ".repeat(205) },
      transcriptionMs: 200, getAudioBlob, direction,
      signal: new AbortController().signal, recordedAudioDiagnostics: { recordingDurationMs: 54_000 },
      onAttemptCompleted,
    }, { requestText, requestAudio })).rejects.toBe(error);
    expect(requestText).not.toHaveBeenCalled();
    expect(getAudioBlob).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledWith(original, direction, expect.objectContaining({
      requestPhase: "quality_rescue", recordedAudioDiagnostics: { recordingDurationMs: 54_000 },
    }));
    const [primary, rescue] = onAttemptCompleted.mock.calls.map(([attempt]) => attempt);
    expect(primary).toMatchObject({ phase: "primary", outcome: "failed", errorCode: "stt_transcript_implausible" });
    expect(rescue).toMatchObject({ phase: "quality_rescue", outcome: "failed" });
    expect(primary.attemptId).not.toBe(rescue.attemptId);
    expect(original.size).toBe(4_096);
  });

  it("never uploads or retries an invalid multi-second backup recording", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestClassicTranslation({
      realtimeResult: { ok: false, fallbackReason: "transcript_not_finalized" },
      transcriptionMs: undefined,
      getAudioBlob: vi.fn(async () =>
        new Blob(["12345"], { type: "audio/webm" })),
      recordedAudioDiagnostics: {
        recordingDurationMs: 4_000,
        chunkCount: 1,
        totalChunkBytes: 5,
      },
      direction,
      signal: new AbortController().signal,
      onRetry: vi.fn(),
    })).rejects.toMatchObject({
      failure: {
        apiErrorCode: "invalid_audio_capture",
        retryable: false,
      },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("retries one safe 503 failure exactly once and then succeeds", async () => {
    const temporary = new TranslatorOperationError({
      category: "SERVICE_UNAVAILABLE", message: "temporary", healthStatus: "offline",
      httpStatus: 503, apiErrorCode: "service_unavailable", retryable: true,
      retryAfterMs: null, authFailureType: null,
    });
    const requestText = vi.fn()
      .mockRejectedValueOnce(temporary)
      .mockResolvedValueOnce(result);
    const onRetry = vi.fn();
    await expect(requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Habari yako?" },
      transcriptionMs: 900, getAudioBlob: vi.fn(), direction,
      signal: new AbortController().signal, onRetry,
    }, { requestText, wait: vi.fn(async () => undefined) })).resolves.toBe(result);
    expect(requestText).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("does not retry validation or auth failures", async () => {
    const invalid = new TranslatorOperationError({
      category: "VALIDATION", message: "invalid", healthStatus: "healthy",
      httpStatus: 400, apiErrorCode: "invalid_request", retryable: false,
      retryAfterMs: null, authFailureType: null,
    });
    const requestText = vi.fn(async () => { throw invalid; });
    await expect(requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Habari" },
      transcriptionMs: 900, getAudioBlob: vi.fn(), direction,
      signal: new AbortController().signal,
    }, { requestText })).rejects.toBe(invalid);
    expect(requestText).toHaveBeenCalledOnce();
  });

  it("keeps a completed STT transcript if the retry later fails before a response", async () => {
    const first = new TranslatorClientError({
      category: "SERVICE_UNAVAILABLE", message: "temporary", healthStatus: "degraded",
      httpStatus: 503, apiErrorCode: "translation_failed", retryable: true,
      retryAfterMs: null, authFailureType: null,
    }, "Nyumba hii ni kubwa.");
    const second = new TranslatorClientError({
      category: "NETWORK", message: "offline", healthStatus: "offline",
      httpStatus: null, apiErrorCode: "network_error", retryable: true,
      retryAfterMs: null, authFailureType: null,
    });
    const requestAudio = vi.fn().mockRejectedValueOnce(first).mockRejectedValueOnce(second);
    const request = requestClassicTranslation({
      realtimeResult: { ok: false, fallbackReason: "session_error" },
      transcriptionMs: undefined,
      getAudioBlob: vi.fn(async () => new Blob(["audio"])), direction,
      signal: new AbortController().signal,
    }, { requestAudio, wait: vi.fn(async () => undefined) });
    await request.catch((error) => {
      expect(error).toMatchObject({
        recognizedTranscript: "Nyumba hii ni kubwa.",
        failure: { category: "NETWORK" },
      });
    });
    expect(requestAudio).toHaveBeenCalledTimes(2);
  });

  it("uses realtime text and skips audio upload STT in the normal path", async () => {
    const requestText = vi.fn(async () => result);
    const requestAudio = vi.fn(async () => result);
    const getAudioBlob = vi.fn(async () => new Blob(["audio"]));

    await expect(
      requestClassicTranslation(
        {
          realtimeResult: {
            ok: true,
            authoritativeTranscript: "Habari yako?",
          },
          transcriptionMs: 900,
          getAudioBlob,
          direction,
          signal: new AbortController().signal,
          correlationId: "translation-turn-1",
        },
        { requestText, requestAudio },
      ),
    ).resolves.toBe(result);

    expect(requestText).toHaveBeenCalledOnce();
    expect(requestText).toHaveBeenCalledWith(
      "Habari yako?",
      direction,
      900,
      expect.objectContaining({ correlationId: "translation-turn-1" }),
    );
    expect(requestAudio).not.toHaveBeenCalled();
    expect(getAudioBlob).not.toHaveBeenCalled();
  });

  it("rescues realtime unsupported_language once with the same turn audio", async () => {
    const unsupported = new TranslatorClientError({
      category: "VALIDATION", message: "unsupported", healthStatus: "healthy",
      httpStatus: 422, apiErrorCode: "unsupported_language", retryable: false,
      retryAfterMs: null, authFailureType: null,
    }, "Nie Bgani");
    const rescued = {
      ...result,
      originalText: "Ni bei gani?",
      translatedText: "Wie viel kostet es?",
      diagnostics: {
        ...result.diagnostics,
        transcriptionModel: "gpt-4o-mini-transcribe",
        transcriptionFallbackUsed: true,
      },
    };
    const requestText = vi.fn().mockRejectedValue(unsupported);
    const requestAudio = vi.fn().mockResolvedValue(rescued);
    const audio = new Blob(["same-turn-audio"], { type: "audio/webm" });
    const getAudioBlob = vi.fn(async () => audio);
    const onSucceeded = vi.fn();
    let time = 0;

    const rescuedResult = await requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Nie Bgani" },
      transcriptionMs: 500,
      getAudioBlob,
      direction,
      signal: new AbortController().signal,
      onSemanticRescueSucceeded: onSucceeded,
    }, { requestText, requestAudio, now: () => ++time * 10 });

    expect(requestText).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledWith(audio, direction, expect.objectContaining({
      requestPhase: "semantic_rescue",
      requestAttempt: 0,
    }));
    expect(getAudioBlob).toHaveBeenCalledOnce();
    expect(rescuedResult).toMatchObject({
      originalText: "Ni bei gani?",
      diagnostics: {
        sttRoutingDecision: "audio_rescue_semantic_failure",
        primaryTranscript: "Nie Bgani",
        rescueTranscript: "Ni bei gani?",
        finalTranscript: "Ni bei gani?",
      },
    });
    expect(onSucceeded).toHaveBeenCalledOnce();
  });

  it("never rescues auth, unrelated 422, abort, or invalid backup audio", async () => {
    const unrelated = new TranslatorClientError({
      category: "VALIDATION", message: "invalid", healthStatus: "healthy",
      httpStatus: 422, apiErrorCode: "invalid_request", retryable: false,
      retryAfterMs: null, authFailureType: null,
    });
    const requestText = vi.fn().mockRejectedValue(unrelated);
    const requestAudio = vi.fn();
    await expect(requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Nie Bgani" },
      transcriptionMs: 500,
      getAudioBlob: vi.fn(), direction,
      signal: new AbortController().signal,
    }, { requestText, requestAudio })).rejects.toBe(unrelated);
    expect(requestAudio).not.toHaveBeenCalled();

    const unsupported = new TranslatorClientError({
      category: "VALIDATION", message: "unsupported", healthStatus: "healthy",
      httpStatus: 422, apiErrorCode: "unsupported_language", retryable: false,
      retryAfterMs: null, authFailureType: null,
    });
    requestText.mockRejectedValue(unsupported);
    requestAudio.mockRejectedValue(new TranslatorClientError({
      category: "RECORDER", message: "invalid audio", healthStatus: "healthy",
      httpStatus: 422, apiErrorCode: "invalid_audio_capture", retryable: false,
      retryAfterMs: null, authFailureType: null,
    }));
    await expect(requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Nie Bgani" },
      transcriptionMs: 500,
      getAudioBlob: vi.fn(async () => new Blob(["bad"])), direction,
      signal: new AbortController().signal,
    }, { requestText, requestAudio })).rejects.toMatchObject({
      failure: { apiErrorCode: "invalid_audio_capture" },
    });
    expect(requestAudio).toHaveBeenCalledOnce();
  });

  it("attempts semantic rescue only once when the rescue translation also fails", async () => {
    const unsupported = () => new TranslatorClientError({
      category: "VALIDATION", message: "unsupported", healthStatus: "healthy",
      httpStatus: 422, apiErrorCode: "unsupported_language", retryable: false,
      retryAfterMs: null, authFailureType: null,
    });
    const requestAudio = vi.fn().mockRejectedValue(unsupported());
    await expect(requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Nie Bgani" },
      transcriptionMs: 500,
      getAudioBlob: vi.fn(async () => new Blob(["audio"])), direction,
      signal: new AbortController().signal,
    }, { requestText: vi.fn().mockRejectedValue(unsupported()), requestAudio }))
      .rejects.toMatchObject({ failure: { apiErrorCode: "unsupported_language" } });
    expect(requestAudio).toHaveBeenCalledOnce();
  });

  it.each([
    "connection_failure",
    "connection_timeout",
    "realtime_not_ready_at_recording_start",
    "connection_lost_during_recording",
    "empty_transcript",
    "transcript_not_finalized",
    "session_error",
    "transcript_timeout",
    "realtime_circuit_breaker",
    "realtime_semantic_circuit_breaker",
    "realtime_disabled",
    "realtime_track_rebind_failed",
    "timeout",
  ] as const)("uses the preserved audio upload fallback for %s", async (fallbackReason) => {
    const fallbackResult = {
      ...result,
      diagnostics: {
        ...result.diagnostics,
        transcriptionModel: "gpt-4o-mini-transcribe",
      },
    };
    const requestText = vi.fn(async () => result);
    const requestAudio = vi.fn(async () => fallbackResult);
    const audioBlob = new Blob(["audio"], { type: "audio/webm" });
    const getAudioBlob = vi.fn(async () => audioBlob);

    await expect(
      requestClassicTranslation(
        {
          realtimeResult: { ok: false, fallbackReason },
          transcriptionMs: undefined,
          getAudioBlob,
          direction,
          signal: new AbortController().signal,
        },
        { requestText, requestAudio },
      ),
    ).resolves.toBe(fallbackResult);

    expect(requestText).not.toHaveBeenCalled();
    expect(getAudioBlob).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledOnce();
    expect(requestAudio).toHaveBeenCalledWith(
      audioBlob,
      direction,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
  it("never starts an upload when the audio result arrives after abort", async () => {
    let finishAudio!: (audio: Blob) => void;
    const controller = new AbortController();
    const requestAudio = vi.fn();
    const translation = requestClassicTranslation({
      realtimeResult: { ok: false, fallbackReason: "realtime_disabled" },
      transcriptionMs: undefined,
      getAudioBlob: () => new Promise<Blob>((resolve) => { finishAudio = resolve; }),
      direction, signal: controller.signal,
    }, { requestAudio });
    controller.abort();
    finishAudio(new Blob(["discarded"], { type: "audio/mp4" }));

    await expect(translation).rejects.toMatchObject({ name: "AbortError" });
    expect(requestAudio).not.toHaveBeenCalled();
  });

  it("rejects a late successful translation even if the request ignores its signal", async () => {
    let finish!: (value: TranslationResult) => void;
    const controller = new AbortController();
    const requestText = vi.fn(() => new Promise<TranslationResult>((resolve) => { finish = resolve; }));
    const requestAudio = vi.fn();
    const translation = requestClassicTranslation({
      realtimeResult: { ok: true, authoritativeTranscript: "Habari" },
      transcriptionMs: 1, getAudioBlob: vi.fn(), direction, signal: controller.signal,
    }, { requestText, requestAudio });
    controller.abort();
    finish(result);

    await expect(translation).rejects.toMatchObject({ name: "AbortError" });
    expect(requestText).toHaveBeenCalledOnce();
    expect(requestAudio).not.toHaveBeenCalled();
  });

});
