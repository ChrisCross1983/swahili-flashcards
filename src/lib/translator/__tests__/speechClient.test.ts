import { describe, expect, it, vi } from "vitest";
import {
  getTranslatorSpeechFailure,
  isSpeechPlaybackBlockedError,
  requestTranslatorSpeech,
  TranslatorSpeechClientError,
} from "@/lib/translator/speechClient";

describe("translator speech client", () => {
  it("requests target-language speech and returns its blob", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes("?correlationId=")
        ? Response.json({
            ttsOpenAiTimeToFirstByteMs: 120,
            ttsOpenAiTotalMs: 300,
          })
        : new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: {
          "Content-Type": "audio/mpeg",
          "X-Translator-Speech-Model": "gpt-4o-mini-tts",
          "X-Translator-Speech-Generation-Ms": "321",
          "X-Translator-Correlation-Id": "tts-turn-1",
        },
      }),
    );

    const result = await requestTranslatorSpeech("Habari", "sw", 1.15, { fetcher });

    expect(result.audio).toMatchObject({ size: 3, type: "audio/mpeg" });
    expect(result.diagnostics).toMatchObject({
      ttsModel: "gpt-4o-mini-tts",
      ttsGenerationMs: 321,
      ttsRequestMs: expect.any(Number),
      ttsRequestCorrelationId: "tts-turn-1",
      ttsClientFirstByteAt: expect.any(String),
      ttsClientResponseCompletedAt: expect.any(String),
      ttsStreamingUsed: true,
      ttsInputTextLength: 6,
      ttsAudioByteLength: 3,
      ttsAudioMimeType: "audio/mpeg",
    });
    await expect(result.serverDiagnostics).resolves.toMatchObject({
      ttsOpenAiTimeToFirstByteMs: 120,
      ttsOpenAiTotalMs: 300,
    });
    expect(fetcher).toHaveBeenCalledWith(
      "/api/translator/speech",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ text: "Habari", language: "sw", speed: 1.15 }),
      }),
    );
  });

  it("uses complete buffered Azure timing without a duplicate authenticated diagnostics request", async () => {
    const fetcher = vi.fn(async () => new Response(Uint8Array.of(1, 2, 3, 4), {
      headers: { "Content-Type": "audio/wav", "X-Translator-Speech-Model": "azure-speech-standard-neural",
        "X-Translator-Speech-Timing": JSON.stringify({
          ttsProvider: "azure", ttsGenerationMs: 600, ttsServerPreProviderMs: 200,
          ttsProviderResponseReadyMs: 610, ttsServerResponseReadyMs: 820,
        }) },
    }));
    const result = await requestTranslatorSpeech("Habari", "sw", 0.9, { fetcher });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(result.serverDiagnostics).toBeUndefined();
    expect(result.diagnostics).toMatchObject({ ttsProvider: "azure", ttsGenerationMs: 600,
      ttsServerPreProviderMs: 200, ttsProviderResponseReadyMs: 610, ttsServerResponseReadyMs: 820,
      ttsClientHeadersMs: expect.any(Number), ttsClientFirstByteMs: expect.any(Number),
      ttsClientDownloadTotalMs: expect.any(Number) });
    expect(Array.from(new Uint8Array(await result.audio.arrayBuffer()))).toEqual([1, 2, 3, 4]);
  });

  it("downloads a long MP3 as one asset without PCM assembly or inferred duration", async () => {
    const fetcher = vi.fn(async () => new Response(Uint8Array.of(255, 243, 100, 192, 0), {
      headers: { "Content-Type": "audio/mpeg", "X-Translator-Speech-Timing": JSON.stringify({
        ttsProvider: "azure", ttsFormat: "audio-24khz-48kbitrate-mono-mp3", ttsServerResponseReadyMs: 10,
      }) },
    }));
    const result = await requestTranslatorSpeech("Habari za leo. ".repeat(100), "sw", 0.9, {
      fetcher, speechProfile: "azure-mp3:fixture",
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(result.audio.type).toBe("audio/mpeg");
    expect(result.audio.size).toBe(5);
    expect(result.diagnostics.ttsAudioDurationMs).toBeUndefined();
  });

  it("retains provider and partial download evidence without retrying", async () => {
    let reads = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (reads++ === 0) controller.enqueue(Uint8Array.of(255, 243, 100, 192));
        else controller.error(new TypeError("connection lost"));
      },
    });
    const fetcher = vi.fn(async () => new Response(stream, { headers: {
      "Content-Type": "audio/mpeg", "Content-Length": "10",
      "X-Translator-Speech-Timing": JSON.stringify({ ttsFormat: "audio-24khz-48kbitrate-mono-mp3", ttsProviderResponseReadyMs: 100 }),
    } }));
    await expect(requestTranslatorSpeech("Habari", "sw", 0.9, { fetcher, speechProfile: "azure-mp3:fixture" }))
      .rejects.toMatchObject({ speechDiagnostics: { phase: "download", bytesReceived: 4, expectedBytes: 10,
        providerReadyMs: 100, firstByteMs: expect.any(Number), downloadMs: expect.any(Number) } });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("distinguishes an incomplete body and unexpected format", async () => {
    const fetcher = vi.fn(async () => new Response(Uint8Array.of(1, 2), { headers: {
      "Content-Type": "audio/mpeg", "Content-Length": "10",
    } }));
    await expect(requestTranslatorSpeech("Habari", "sw", 0.9, { fetcher, speechProfile: "azure-mp3:fixture" }))
      .rejects.toMatchObject({ speechDiagnostics: { phase: "incomplete", bytesReceived: 2, expectedBytes: 10 } });
    expect(fetcher).toHaveBeenCalledOnce();
    const wrongFormat = vi.fn(async () => new Response(Uint8Array.of(1, 2), { headers: { "Content-Type": "audio/wav" } }));
    await expect(requestTranslatorSpeech("Habari", "sw", 0.9, { fetcher: wrongFormat, speechProfile: "azure-mp3:fixture" }))
      .rejects.toMatchObject({ speechDiagnostics: { phase: "format", mime: "audio/wav" } });
    expect(wrongFormat).toHaveBeenCalledOnce();
  });

  it("preserves ordered stream bytes and content type in the playback blob", async () => {
    const chunks = [
      new Uint8Array([99, 1, 2, 99]).subarray(1, 3),
      new Uint8Array([88, 3, 4, 88]).subarray(1, 3),
    ];
    const fetcher = vi.fn(async () => new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      }),
      { headers: { "Content-Type": "audio/mp4" } },
    ));

    const result = await requestTranslatorSpeech("Habari", "sw", 1, { fetcher });

    expect(result.audio).toBeInstanceOf(Blob);
    expect(result.audio.type).toBe("audio/mp4");
    expect(Array.from(new Uint8Array(await result.audio.arrayBuffer()))).toEqual([
      1, 2, 3, 4,
    ]);
  });

  it("maps API failures to a generic speech error", async () => {
    const fetcher = vi.fn(async () =>
      Response.json(
        { error: "sensitive upstream error" },
        { status: 502 },
      ),
    );

    const request = requestTranslatorSpeech("Hallo", "de", 1, { fetcher });
    await expect(request).rejects.toBeInstanceOf(TranslatorSpeechClientError);
    await request.catch((error) => {
      expect(getTranslatorSpeechFailure(error, true)).toEqual({
        kind: "generation",
        message: "Sprachausgabe fehlgeschlagen. Die Übersetzung bleibt erhalten. Tippe auf „Abspielen“, um es erneut zu versuchen.",
      });
    });
  });

  it("recognizes only autoplay policy failures as blocked playback", () => {
    expect(
      isSpeechPlaybackBlockedError(
        new DOMException("Playback is not allowed", "NotAllowedError"),
      ),
    ).toBe(true);
    expect(
      isSpeechPlaybackBlockedError(
        new Error("play() failed because the user didn't interact"),
      ),
    ).toBe(true);
    expect(
      isSpeechPlaybackBlockedError(
        new DOMException("Unsupported audio", "NotSupportedError"),
      ),
    ).toBe(false);
  });

  it("preserves a client abort while reading streamed audio", async () => {
    const abortError = new DOMException("request stopped", "AbortError");
    const fetcher = vi.fn(async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(abortError);
          },
        }),
        {
          headers: {
            "Content-Type": "audio/mpeg",
            "X-Translator-Speech-Model": "gpt-4o-mini-tts",
          },
        },
      ),
    );

    await expect(
      requestTranslatorSpeech("Hallo", "de", 1, { fetcher }),
    ).rejects.toBe(abortError);
    expect(abortError).toMatchObject({ speechDiagnostics: { phase: "aborted", bytesReceived: 0, headersMs: expect.any(Number) } });
  });
});
