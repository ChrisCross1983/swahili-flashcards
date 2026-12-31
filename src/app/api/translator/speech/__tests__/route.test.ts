import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wav } from "@/lib/translator/server/realtimeAudio.mjs";
import { MAX_SPEECH_TEXT_LENGTH } from "@/lib/translator/server/speech";

const requireUserMock = vi.fn();
const synthesizeMock = vi.fn();
const createSpeechGatewayMock = vi.fn(
  (_client?: unknown, instrumentation?: {
    onInstructionPreparationStarted?: () => void;
    onInstructionPreparationCompleted?: () => void;
    onSpeechRequestStarted?: () => void;
  }) => ({
    synthesize: async (...args: unknown[]) => {
      instrumentation?.onInstructionPreparationStarted?.();
      instrumentation?.onInstructionPreparationCompleted?.();
      instrumentation?.onSpeechRequestStarted?.();
      return synthesizeMock(...args);
    },
  }),
);

vi.mock("@/lib/api/auth", () => ({
  requireUser: requireUserMock,
}));

vi.mock("@/lib/translator/server/openai", () => ({
  createOpenAISpeechGateway: createSpeechGatewayMock,
}));

async function post(body: unknown) {
  const { POST } = await import("../route");
  return POST(
    new Request("http://localhost/api/translator/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        body && typeof body === "object" && !Array.isArray(body)
          ? { speed: 1, ...body }
          : body,
      ),
    }),
  );
}

describe("POST /api/translator/speech", () => {
  beforeEach(() => {
    vi.resetModules();
    requireUserMock.mockReset();
    synthesizeMock.mockReset();
    createSpeechGatewayMock.mockClear();
    requireUserMock.mockImplementation(async (instrumentation) => {
      instrumentation?.onClientPreparationStarted?.();
      instrumentation?.onClientPreparationCompleted?.();
      instrumentation?.onUserLookupStarted?.();
      instrumentation?.onUserLookupCompleted?.();
      return {
        user: { id: "user-1" },
        response: null,
      };
    });
    synthesizeMock.mockResolvedValue(
      new Response(new Uint8Array(wav(Buffer.from([1, 2]))), {
        headers: { "Content-Type": "audio/wav" },
      }),
    );
  });

  it("returns 401 before generating speech for an unauthenticated request", async () => {
    requireUserMock.mockResolvedValue({
      user: null,
      response: Response.json({ error: "Unauthorized" }, { status: 401 }),
    });

    const response = await post({ text: "Hallo", language: "de" });

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
  });

  it("rejects an unsupported voice before synthesis", async () => {
    expect((await post({ text: "Hallo", language: "de", voice: "cedar" })).status).toBe(400);
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
  });

  it("rejects empty text", async () => {
    const response = await post({ text: "   ", language: "de" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "invalid_text" });
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
  });

  it("rejects unsupported languages", async () => {
    const response = await post({ text: "Hello", language: "en" });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({
      code: "invalid_language",
    });
  });

  it.each([0.75, 1.25, "1"])("rejects invalid speech speed %s", async (speed) => {
    const response = await post({ text: "Hallo", language: "de", speed });

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ code: "invalid_speed" });
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
  });

  it("rejects text above the speech input limit", async () => {
    const response = await post({
      text: "a".repeat(MAX_SPEECH_TEXT_LENGTH + 1),
      language: "de",
    });

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toMatchObject({ code: "text_too_long" });
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
  });

  it("returns the private generated WAV and its timing metadata", async () => {
    const response = await post({ text: " Habari ", language: "sw" });

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("audio/wav");
    expect(response.headers.get("X-Translator-Speech-Model")).toBe(
      "gpt-realtime-2.1-mini",
    );
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("Server-Timing")).toContain("app-pre");
    expect(response.headers.get("X-Translator-Speech-Timing")).toBeTruthy();
    const timing = JSON.parse(
      response.headers.get("X-Translator-Speech-Timing") ?? "{}",
    );
    expect(timing).toMatchObject({
      ttsRouteReceivedAt: expect.any(String),
      ttsAuthStartedAt: expect.any(String),
      ttsAuthCompletedAt: expect.any(String),
      ttsAuthClientPreparationMs: expect.any(Number),
      ttsAuthUserLookupMs: expect.any(Number),
      ttsBodyReadMs: expect.any(Number),
      ttsJsonParseMs: expect.any(Number),
      ttsValidationMs: expect.any(Number),
      ttsNormalizationMs: expect.any(Number),
      ttsInstructionPreparationMs: expect.any(Number),
      ttsOpenAiClientPreparationMs: expect.any(Number),
      ttsOtherPreOpenAiMs: expect.any(Number),
    });
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array(wav(Buffer.from([1, 2]))),
    );
    expect(requireUserMock).toHaveBeenCalledOnce();
    const correlationId = response.headers.get("X-Translator-Correlation-Id");
    expect(correlationId).toBeTruthy();
    const { GET } = await import("../route");
    const diagnosticsResponse = await GET(
      new Request(
        `http://localhost/api/translator/speech?correlationId=${correlationId}`,
      ),
    );
    await expect(diagnosticsResponse.json()).resolves.toMatchObject({
      ttsRequestCorrelationId: correlationId,
      ttsOpenAiFirstByteAt: expect.any(String),
      ttsOpenAiCompletedAt: expect.any(String),
      status: "completed",
    });
    expect(synthesizeMock).toHaveBeenCalledWith(
      "Habari",
      "sw",
      1,
      expect.any(AbortSignal),
    );
    expect(requireUserMock).toHaveBeenCalledTimes(2);
    requireUserMock.mockResolvedValueOnce({ user: { id: "different-owner" }, response: null });
    const unrelated = await GET(new Request(`http://localhost/api/translator/speech?correlationId=${correlationId}`));
    expect(unrelated.status).toBe(404);
    expect(synthesizeMock).toHaveBeenCalledOnce();
  });

  it("cancels the upstream audio stream when the browser aborts playback", async () => {
    const upstreamCancel = vi.fn();
    synthesizeMock.mockResolvedValue(
      new Response(
        new ReadableStream({
          cancel: upstreamCancel,
        }),
      ),
    );

    const response = await post({ text: "Habari", language: "sw" });
    await response.body?.cancel("client_abort");

    expect(upstreamCancel).toHaveBeenCalledWith("client_abort");
    expect(synthesizeMock).toHaveBeenCalledOnce();
  });

  it("does not leak OpenAI TTS errors", async () => {
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    synthesizeMock.mockRejectedValue(
      new Error("sensitive upstream speech failure"),
    );

    const response = await post({ text: "Hallo", language: "de" });
    const body = await response.json();

    expect(response.status).toBe(502);
    expect(body).toEqual({
      code: "speech_failed",
      error: "Die Sprachausgabe konnte nicht erstellt werden.",
    });
    expect(JSON.stringify(body)).not.toContain("sensitive upstream");
    expect(errorSpy).toHaveBeenCalledWith(
      "[translator] speech request failed",
      { code: "speech_failed" },
    );
  });
});

describe("Azure Speech preview routing", () => {
  const upstream = vi.fn<typeof fetch>();
  const key = "fixture-azure-key-not-real";
  beforeEach(() => {
    requireUserMock.mockResolvedValue({ user: { id: "user-1" }, response: null });
    createSpeechGatewayMock.mockClear();
    synthesizeMock.mockImplementation(async () => new Response(wav(Buffer.from([1, 2])), {
      headers: { "Content-Type": "audio/wav" },
    }));
    upstream.mockReset();
    upstream.mockImplementation(async () => new Response(Uint8Array.of(1, 2, 3, 4), {
      headers: { "Content-Type": "audio/basic" },
    }));
    vi.stubGlobal("fetch", upstream);
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("TRANSLATOR_AZURE_PREVIEW_ENABLED", "true");
    vi.stubEnv("TRANSLATOR_TTS_PROVIDER_DE", "openai");
    vi.stubEnv("TRANSLATOR_TTS_PROVIDER_SW", "azure");
    vi.stubEnv("AZURE_SPEECH_REGION", "germanywestcentral");
    vi.stubEnv("AZURE_SPEECH_KEY", key);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("maps per-language voices, escapes SSML, and exposes only safe metadata", async () => {
    vi.stubEnv("TRANSLATOR_AZURE_VOICE_SW_ALT", "sw-TZ-RehemaNeural");
    const text = "A & <voice> 'B'";
    const response = await post({ text, language: "sw", speed: 0.95, voice: "marin" });
    expect(response.status).toBe(200);
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
    expect(upstream).toHaveBeenCalledOnce();
    const [url, options] = upstream.mock.calls[0];
    expect(url).toBe("https://germanywestcentral.tts.speech.microsoft.com/cognitiveservices/v1");
    expect(options).toMatchObject({ method: "POST", redirect: "error",
      headers: { "Ocp-Apim-Subscription-Key": key, "X-Microsoft-OutputFormat": "raw-24khz-16bit-mono-pcm" },
    });
    expect(options?.body).toContain('<voice name="sw-TZ-RehemaNeural"><prosody rate="0.95">A &amp; &lt;voice&gt;');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(wav(Buffer.from([1, 2, 3, 4])));
    const timing = response.headers.get("X-Translator-Speech-Timing")!;
    expect(timing).not.toContain(key);
    expect(timing).not.toContain(text);
    expect(JSON.parse(timing)).toMatchObject({ ttsProvider: "azure", ttsVoice: "sw-TZ-RehemaNeural", ttsReportedModel: null,
      ttsProviderTimeToFirstByteMs: expect.any(Number), ttsAudioEncodingMs: expect.any(Number),
      ttsServerPreProviderMs: expect.any(Number), ttsProviderResponseReadyMs: expect.any(Number),
      ttsServerResponseReadyMs: expect.any(Number), ttsUsage: { estimatedInputCharacters: text.length }, ttsOpenAiRequestStartedAt: null });
    expect((await post({ text: "Deutsch", language: "de" })).status).toBe(200);
    expect(createSpeechGatewayMock).toHaveBeenCalledOnce();
    expect(upstream).toHaveBeenCalledOnce();
    vi.stubEnv("TRANSLATOR_TTS_PROVIDER_DE", "azure");
    const german = await post({ text: "Deutsch", language: "de" });
    expect(german.status).toBe(200);
    expect(upstream.mock.calls[1][1]?.body).toContain('name="de-DE-ConradNeural">Deutsch');
  });

  it.each([
    ["de", "alloy", "de-DE-KatjaNeural"],
    ["de", "marin", "de-DE-ConradNeural"],
    ["sw", "alloy", "sw-TZ-DaudiNeural"],
    ["sw", "marin", "sw-TZ-RehemaNeural"],
  ])("routes %s slot %s to %s at normal tempo in the approved preview configuration", async (language, voice, name) => {
    vi.stubEnv("TRANSLATOR_TTS_PROVIDER_DE", "azure");
    vi.stubEnv("TRANSLATOR_AZURE_VOICE_DE", "de-DE-KatjaNeural");
    vi.stubEnv("TRANSLATOR_AZURE_VOICE_DE_ALT", "de-DE-ConradNeural");
    const answer = await post({ text: "Synthetisch", language, voice, speed: 1 });
    expect(answer.status).toBe(200);
    expect(upstream).toHaveBeenCalledOnce();
    expect(upstream.mock.calls[0][1]?.body).toContain(`name="${name}">Synthetisch`);
    expect(upstream.mock.calls[0][1]?.body).not.toContain("<prosody");
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
  });

  it("activates the fixed Azure voices, rejects missing credentials and rolls back explicitly", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("TRANSLATOR_CLASSIC_RELEASE_ENABLED", "true");
    for (const [language, name] of [["de", "de-DE-KatjaNeural"], ["sw", "sw-TZ-DaudiNeural"]]) {
      expect((await post({ text: "Test", language, speed: 0.9 })).status).toBe(200);
      expect(upstream.mock.calls.at(-1)?.[1]?.body).toContain(`name="${name}"><prosody rate="0.9">`);
    }
    vi.stubEnv("AZURE_SPEECH_KEY", "");
    expect((await post({ text: "Test", language: "de" })).status).toBe(503);
    expect(upstream).toHaveBeenCalledTimes(2);
    expect(createSpeechGatewayMock).not.toHaveBeenCalled();
    vi.stubEnv("TRANSLATOR_CLASSIC_RELEASE_ENABLED", "false");
    expect((await post({ text: "Test", language: "de" })).status).toBe(200);
    expect(createSpeechGatewayMock).toHaveBeenCalledOnce();
  });

  it.each(["audio-24khz-48kbitrate-mono-mp3", "audio-24khz-96kbitrate-mono-mp3"])("delivers %s bytes directly with a distinct cache profile", async (format) => {
    const { speechRouteProfile } = await import("@/lib/translator/server/speechProvider");
    const wavProfile = speechRouteProfile("sw", { ...process.env, TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT: "raw-24khz-16bit-mono-pcm" }).cacheProfile;
    vi.stubEnv("TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT", format);
    const mp3Profile = speechRouteProfile("sw").cacheProfile;
    expect(mp3Profile).not.toBe(wavProfile);
    const bytes = Uint8Array.of(0xff, 0xf3, 0x64, 0xc0, 0);
    upstream.mockResolvedValueOnce(new Response(bytes, { headers: { "Content-Type": "audio/mpeg" } }));
    expect((await post({ text: "Habari", language: "sw", speechProfile: wavProfile })).status).toBe(409);
    const response = await post({ text: "Habari", language: "sw", speechProfile: mp3Profile });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("content-length")).toBe("5");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(JSON.parse(response.headers.get("X-Translator-Speech-Timing")!)).toMatchObject({ ttsFormat: format });
    expect(JSON.parse(response.headers.get("X-Translator-Speech-Timing")!)).not.toHaveProperty("ttsAudioDurationMs");
    expect(upstream).toHaveBeenCalledOnce();
    expect(upstream.mock.calls[0][1]?.headers).toMatchObject({ "X-Microsoft-OutputFormat": format });
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("TRANSLATOR_CLASSIC_RELEASE_ENABLED", "true");
    expect(speechRouteProfile("sw")).toMatchObject({ format: "audio-24khz-48kbitrate-mono-mp3" });
  });

  it.each([
    { bytes: Uint8Array.of(1, 2, 3, 4), length: "4" },
    { bytes: Uint8Array.of(0xff, 0xf3, 0x64, 0xc0, 0), length: "10" },
  ])("rejects malformed or incomplete MP3 without another synthesis", async ({ bytes, length }) => {
    const { speechRouteProfile } = await import("@/lib/translator/server/speechProvider");
    vi.stubEnv("TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT", "audio-24khz-48kbitrate-mono-mp3");
    upstream.mockResolvedValueOnce(new Response(bytes, { headers: {
      "Content-Type": "audio/mpeg", "Content-Length": length,
    } }));
    const response = await post({ text: "Habari", language: "sw", speechProfile: speechRouteProfile("sw").cacheProfile });
    expect(response.status).toBe(502);
    expect(JSON.parse(response.headers.get("X-Translator-Speech-Timing")!)).toMatchObject({
      ttsProviderFailurePhase: length === "10" ? "azure_incomplete" : "azure_mp3",
      ttsProviderReceivedBytes: bytes.length,
      ttsProviderFailureElapsedMs: expect.any(Number),
    });
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("retains WAV for callers without a negotiated MP3 profile", async () => {
    vi.stubEnv("TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT", "audio-24khz-48kbitrate-mono-mp3");
    const response = await post({ text: "Habari", language: "sw" });
    expect(response.headers.get("content-type")).toBe("audio/wav");
    expect(upstream.mock.calls[0][1]?.headers).toMatchObject({ "X-Microsoft-OutputFormat": "raw-24khz-16bit-mono-pcm" });
  });

  it("keeps production on OpenAI and rejects stale profiles before synthesis", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await post({ text: "Habari", language: "sw" })).status).toBe(200);
    expect(createSpeechGatewayMock).toHaveBeenCalledOnce();
    expect(upstream).not.toHaveBeenCalled();
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await post({ text: "Habari", language: "sw", speechProfile: "stale" })).status).toBe(409);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([[429, 429, "speech_quota"], [401, 502, "speech_unavailable"], [503, 502, "speech_unavailable"]])(
    "reports upstream HTTP %i safely without automatic relay or retry", async (upstreamStatus, publicStatus, code) => {
      upstream.mockResolvedValueOnce(new Response("provider payload " + key, { status: upstreamStatus }));
      const response = await post({ text: "Habari", language: "sw" });
      expect(response.status).toBe(publicStatus);
      const body = await response.text();
      expect(JSON.parse(body)).toMatchObject({ code });
      expect(body).not.toContain(key);
      expect(upstream).toHaveBeenCalledOnce();
      expect(createSpeechGatewayMock).not.toHaveBeenCalled();
    },
  );

  it("rejects missing credentials, disallowed voices and invalid XML without dispatch", async () => {
    vi.stubEnv("AZURE_SPEECH_KEY", "");
    expect((await post({ text: "Habari", language: "sw" })).status).toBe(503);
    vi.stubEnv("AZURE_SPEECH_KEY", key);
    vi.stubEnv("TRANSLATOR_AZURE_VOICE_SW", "de-DE-ConradNeural");
    expect((await post({ text: "Habari", language: "sw" })).status).toBe(503);
    vi.stubEnv("TRANSLATOR_AZURE_VOICE_SW", "sw-TZ-DaudiNeural");
    expect((await post({ text: "Habari\u0000", language: "sw" })).status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("discards a response that arrives after caller abort", async () => {
    const controller = new AbortController();
    upstream.mockImplementationOnce(async () => {
      controller.abort();
      return new Response(Uint8Array.of(1, 2), { headers: { "Content-Type": "audio/basic" } });
    });
    const { POST } = await import("../route");
    const response = await POST(new Request("http://localhost/api/translator/speech", {
      method: "POST", signal: controller.signal, body: JSON.stringify({ text: "Habari", language: "sw", speed: 1 }),
    }));
    expect(response.status).toBe(499);
    expect(upstream).toHaveBeenCalledOnce();
  });

  it("maps a provider deadline to 504 without starting a second request", async () => {
    const deadline = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(deadline.signal);
    try {
      upstream.mockImplementationOnce(async () => {
        deadline.abort();
        return new Response(Uint8Array.of(1, 2), { headers: { "Content-Type": "audio/basic" } });
      });
      const response = await post({ text: "Habari", language: "sw" });
      expect(response.status).toBe(504);
      expect(upstream).toHaveBeenCalledOnce();
      expect(createSpeechGatewayMock).not.toHaveBeenCalled();
    } finally {
      timeout.mockRestore();
    }
  });
});
