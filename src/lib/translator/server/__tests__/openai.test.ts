import { afterEach, describe, expect, it, vi } from "vitest";
import semanticCases from "../../../../../docs/fixtures/q9a-semantic-regression.json";

const openAiMocks = vi.hoisted(() => ({
  clientConstruct: vi.fn(),
  transcriptionCreate: vi.fn(),
  speechCreate: vi.fn(),
  responseCreate: vi.fn(),
  responseParse: vi.fn(),
  toFile: vi.fn(
    async (bytes: Uint8Array, name: string, options: { type: string }) => ({
      name,
      size: bytes.byteLength,
      type: options.type,
    }),
  ),
}));

vi.mock("openai", () => ({
  default: class OpenAIMock {
    constructor() {
      openAiMocks.clientConstruct();
    }

    audio = {
      transcriptions: { create: openAiMocks.transcriptionCreate },
      speech: { create: openAiMocks.speechCreate },
    };

    responses = {
      create: openAiMocks.responseCreate,
      parse: openAiMocks.responseParse,
    };
  },
  toFile: openAiMocks.toFile,
}));

import {
  createOpenAITranslatorGateway,
  createOpenAISpeechGateway,
  getSafeOpenAIErrorDetails,
  isAutoTranslationOutput,
  normalizeDetectedLanguage,
} from "@/lib/translator/server/openai";
import {
  FALLBACK_TRANSCRIPTION_MODEL,
  PRIMARY_TRANSCRIPTION_MODEL,
} from "@/lib/translator/server/models";

import { dualSpeakerEnabled, resolveUploadSttPolicy } from "@/lib/translator/server/sttPolicy";

const transcriptionInput = {
  bytes: new Uint8Array([1, 2, 3]),
  fileName: "recording.webm",
  extension: "webm" as const,
  originalMimeType: "audio/webm;codecs=opus",
  normalizedMimeType: "audio/webm",
  language: "de" as const,
};

describe("OpenAI translator diagnostics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    openAiMocks.transcriptionCreate.mockReset();
    openAiMocks.speechCreate.mockReset();
    openAiMocks.responseCreate.mockReset();
    openAiMocks.responseParse.mockReset();
    openAiMocks.toFile.mockClear();
    openAiMocks.clientConstruct.mockClear();
  });

  it("requires both providers before activating the Classic release gateway", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("TRANSLATOR_CLASSIC_RELEASE_ENABLED", "true");
    vi.stubEnv("AZURE_SPEECH_REGION", "germanywestcentral");
    vi.stubEnv("AZURE_SPEECH_KEY", "");
    expect(() => createOpenAITranslatorGateway("server-test")).toThrow("Classic release speech configuration");
    vi.stubEnv("AZURE_SPEECH_KEY", "synthetic-test-key-12345");
    vi.stubEnv("OPENAI_API_KEY", "");
    expect(() => createOpenAITranslatorGateway()).toThrow("OPENAI_API_KEY");
    expect(openAiMocks.clientConstruct).not.toHaveBeenCalled();
    openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Hallo." });
    const gateway = createOpenAITranslatorGateway("server-test");
    await gateway.transcribe(transcriptionInput);
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gpt-transcribe", languages: ["de"] }),
      expect.objectContaining({ maxRetries: 0 }),
    );
    openAiMocks.transcriptionCreate.mockRejectedValueOnce(new Error("unavailable"));
    await expect(gateway.transcribe(transcriptionInput)).rejects.toThrow();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledTimes(2);
  });

  it("keeps benchmark prompts scoped to a gateway and sends only the current turn", async () => {
    const direction = { sourceLanguage: "sw", targetLanguage: "de" } as const;
    const signal = new AbortController().signal;
    const response = { output_text: "Um zehn Uhr.", model: "provider-snapshot" };
    openAiMocks.responseCreate.mockResolvedValue(response);
    const onResponse = vi.fn();
    const experimental = createOpenAITranslatorGateway("server-test", {
      signal,
      benchmark: { instructions: (baseline) => baseline + "\nBenchmark marker", onResponse },
    });
    await experimental.translate("Saa nne asubuhi.", direction);
    await experimental.translate("Saa tano asubuhi.", direction);
    await createOpenAITranslatorGateway("server-test", { signal }).translate("Saa tano asubuhi.", direction);

    const [[first, firstOptions], [second], [product, productOptions]] = openAiMocks.responseCreate.mock.calls;
    expect(first.input).toBe("Saa nne asubuhi.");
    expect(second.input).toBe(product.input);
    expect(second).not.toHaveProperty("previous_response_id");
    expect(second).not.toHaveProperty("conversation");
    expect(second.instructions).toContain("Benchmark marker");
    expect(second.instructions).not.toContain("Local clock analysis");
    expect(product.instructions).toContain('["11:00"]');
    expect(product.instructions).not.toContain("Benchmark marker");
    expect(second.model).toBe(product.model);
    expect(second.store).toBe(false);
    expect(product.store).toBe(false);
    expect(firstOptions).toEqual({ signal, maxRetries: 0 });
    expect(productOptions).toEqual({ signal });
    expect(onResponse).toHaveBeenCalledTimes(2);
    expect(onResponse).toHaveBeenCalledWith(response);
  });

  it.each(semanticCases)("sends unchanged Q9a regression source $id with meaning rules", async (fixture) => {
    // A fixture response proves the gateway contract, not model quality.
    openAiMocks.responseCreate.mockResolvedValue({ output_text: "synthetic response" });
    const gateway = createOpenAITranslatorGateway("server-test");
    const direction = {
      sourceLanguage: fixture.sourceLanguage as "de" | "sw",
      targetLanguage: fixture.targetLanguage as "de" | "sw",
    };
    await expect(gateway.translate(fixture.source, direction)).resolves.toBe("synthetic response");
    expect(openAiMocks.responseCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.responseCreate.mock.calls[0][0]).toMatchObject({
      input: fixture.source, store: false, model: "gpt-5.6-terra",
      instructions: expect.stringContaining("adding six hours (in either direction)"),
    });
  });

  it("uses the accessible model directly with one Whisper fallback", () => {
    expect(PRIMARY_TRANSCRIPTION_MODEL).toBe("gpt-4o-mini-transcribe");
    expect(FALLBACK_TRANSCRIPTION_MODEL).toBe("whisper-1");
  });

  it.each([
    { target: "production", vercel: "1", profile: "gpt-transcribe-upload" },
    { target: "preview", vercel: "1", profile: undefined },
    { target: "preview", vercel: "1", profile: "gpt-transcribe" },
    { target: "preview", vercel: "1", profile: "gpt-transcribe-upload " },
    { target: "preview", vercel: undefined, profile: "gpt-transcribe-upload" },
    { target: undefined, vercel: "1", profile: "gpt-transcribe-upload" },
  ])("keeps the baseline policy for $target / $vercel / $profile", async ({ target, vercel, profile }) => {
    vi.stubEnv("VERCEL", vercel);
    vi.stubEnv("VERCEL_ENV", target);
    vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", profile);
    openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Das ist ein Test." });
    const gateway = createOpenAITranslatorGateway("server-test");
    expect(gateway.uploadSttPolicy).toMatchObject({
      primary: "gpt-4o-mini-transcribe", alternative: "whisper-1", timeoutMs: null,
    });
    await gateway.transcribe(transcriptionInput);
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gpt-4o-mini-transcribe", language: "de" }), { maxRetries: 0 },
    );
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
  });

  it.each(["preview", "production", "development"])("scopes dual-speaker and consolidated upload to Vercel %s", (target) => {
    const env = { VERCEL: "1", VERCEL_ENV: target, TRANSLATOR_STT_PREVIEW_PROFILE: "gpt-transcribe-dual-speaker" };
    expect(dualSpeakerEnabled(env)).toBe(target === "preview");
    expect(resolveUploadSttPolicy(env, "sw").primary).toBe(target === "preview" ? "gpt-transcribe" : PRIMARY_TRANSCRIPTION_MODEL);
    expect(dualSpeakerEnabled({ ...env, VERCEL: undefined })).toBe(false);
  });

  describe("with the server-side Preview upload profile", () => {
    function previewGateway(signal?: AbortSignal) {
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("VERCEL_ENV", "preview");
      vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-upload");
      return createOpenAITranslatorGateway("server-test", { signal });
    }

    it("uses gpt-transcribe with the documented plural hint only in explicit mode", async () => {
      openAiMocks.transcriptionCreate.mockResolvedValue({
        text: "Tutakuja.", model: "provider-snapshot", languages: [{ code: "sw" }],
      });
      const gateway = previewGateway();
      await expect(gateway.transcribe({ ...transcriptionInput, language: null })).resolves.toMatchObject({
        model: "gpt-transcribe", fallbackUsed: false,
        models: [{ requestedModel: "gpt-transcribe", providerReportedModel: "provider-snapshot" }],
      });
      const auto = openAiMocks.transcriptionCreate.mock.calls[0];
      expect(auto[0]).toEqual({ file: expect.anything(), model: "gpt-transcribe" });
      expect(auto[1]).toEqual({ maxRetries: 0, timeout: 25_000 });
      await gateway.transcribe({ ...transcriptionInput, language: "sw" });
      expect(openAiMocks.transcriptionCreate.mock.calls[1][0]).toEqual({
        file: expect.anything(), model: "gpt-transcribe", languages: ["sw"],
      });
    });

    it.each(["model_access", "transcription_error"])("uses only Mini after %s", async (reason) => {
      openAiMocks.transcriptionCreate
        .mockRejectedValueOnce(Object.assign(new Error("raw private upstream error"), {
          status: reason === "model_access" ? 404 : 408,
          code: reason === "model_access" ? "model_not_found" : undefined,
        }))
        .mockResolvedValueOnce({ text: "Das kostet zwei Schilling.", model: "provider-mini" });
      const gateway = previewGateway();
      const result = await gateway.transcribe(transcriptionInput);
      expect(result).toMatchObject({
        model: "gpt-4o-mini-transcribe", fallbackUsed: true, providerFallbackReason: reason,
        models: [{ requestedModel: "gpt-transcribe", providerReportedModel: null },
          { requestedModel: "gpt-4o-mini-transcribe", providerReportedModel: "provider-mini" }],
      });
      const [[primary, primaryOptions], [fallback, fallbackOptions]] = openAiMocks.transcriptionCreate.mock.calls;
      expect(fallback.file).toBe(primary.file);
      expect(fallback.language).toBe("de");
      expect(fallback).not.toHaveProperty("languages");
      expect(primaryOptions).toMatchObject({ timeout: 25_000, maxRetries: 0 });
      expect(fallbackOptions).toEqual(primaryOptions);
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledTimes(2);
    });

    it("bounds consecutive failures, preserves QA candidate isolation and stops on abort", async () => {
      const gateway = previewGateway();
      openAiMocks.transcriptionCreate.mockRejectedValue(new Error("private provider failure"));
      await expect(gateway.transcribe(transcriptionInput)).rejects.toThrow();
      expect(openAiMocks.transcriptionCreate.mock.calls.map(([r]) => r.model))
        .toEqual(["gpt-transcribe", "gpt-4o-mini-transcribe"]);
      openAiMocks.transcriptionCreate.mockClear();
      await expect(gateway.transcribe({ ...transcriptionInput, benchmarkModel: "whisper-1" }))
        .rejects.toMatchObject({ message: "benchmark_model_transcription_failed" });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith(
        expect.objectContaining({ model: "whisper-1" }), { maxRetries: 0 },
      );
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
      openAiMocks.transcriptionCreate.mockClear();
      const abort = new AbortController();
      openAiMocks.transcriptionCreate.mockImplementationOnce(async () => {
        abort.abort();
        throw new Error("transport cancelled");
      });
      await expect(previewGateway(abort.signal).transcribe(transcriptionInput))
        .rejects.toMatchObject({ name: "AbortError" });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });
  });

  describe("experimental Classic dual-speaker AUTO upload", () => {
    function classicGateway() {
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("VERCEL_ENV", "preview");
      vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-dual-speaker");
      return createOpenAITranslatorGateway("server-test");
    }

    it("makes a single bilingual hinted GPT Transcribe request and preserves actual provider labels", async () => {
      const gateway = classicGateway();
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Nipe ndizi nne.", languages: [{ code: "de" }] });
      await expect(gateway.transcribe({ ...transcriptionInput, language: null })).resolves.toMatchObject({
        model: "gpt-transcribe", detectedLanguage: null, providerDetectedLanguages: ["de"], fallbackUsed: false,
      });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
        file: expect.anything(), model: "gpt-transcribe", languages: ["de","sw"],
      }, { maxRetries: 0, timeout: 25_000 });
    });

    it("retains conflicting scalar provider evidence only on AUTO, never substitutes the request hint", async () => {
      const gateway = classicGateway();
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Nipe ndizi nne.", language: "German", languages: [{ code: "sw" }] });
      await expect(gateway.transcribe({ ...transcriptionInput, language: null })).resolves.toMatchObject({
        providerDetectedLanguages: ["sw","de"],
      });
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Nipe ndizi nne." });
      const missing = await gateway.transcribe({ ...transcriptionInput, language: null });
      expect(missing.providerDetectedLanguages).toBeUndefined();
    });

    it.each(["de","sw"] as const)("keeps the single explicit hint for %s", async language => {
      const gateway = classicGateway();
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Test." });
      await gateway.transcribe({ ...transcriptionInput, language });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
        file: expect.anything(), model: "gpt-transcribe", languages: [language],
      }, { maxRetries: 0, timeout: 25_000 });
    });
  });

  describe("with the consolidated Preview upload profile", () => {
    function gatewayFor(source: "de" | "sw" | "auto", signal?: AbortSignal) {
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("VERCEL_ENV", "preview");
      vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-upload-consolidated");
      return createOpenAITranslatorGateway("server-test", { uploadSourceLanguage: source, signal });
    }

    it.each(["de", "sw", "auto"] as const)("uses one request for %s", async (source) => {
      const gateway = gatewayFor(source);
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Test." });
      const language = source === "auto" ? null : source;
      expect(gateway.uploadSttPolicy).toEqual({ primary: "gpt-transcribe", alternative: null, timeoutMs: 25_000 });
      await expect(gateway.transcribe({ ...transcriptionInput, language })).resolves.toMatchObject({
        model: "gpt-transcribe", fallbackUsed: false, detectedLanguage: language,
      });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
        file: expect.anything(), model: "gpt-transcribe", ...(language ? { languages: [language] } : {}),
      }, { maxRetries: 0, timeout: 25_000 });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });

    it("keeps provider language evidence separate from explicit direction", async () => {
      const gateway = gatewayFor("sw");
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Nipe ndizi.", languages: [{ code: "de" }] });
      await expect(gateway.transcribe({ ...transcriptionInput, language: "sw" })).resolves.toMatchObject({
        detectedLanguage: "sw", providerDetectedLanguages: ["de"],
      });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });

    it.each([404, 408, 429, 500])("stops after provider status %s", async (status) => {
      const gateway = gatewayFor("sw");
      openAiMocks.transcriptionCreate.mockRejectedValue(Object.assign(new Error("private"), { status }));
      await expect(gateway.transcribe(transcriptionInput)).rejects.toMatchObject({ code: "transcription_failed" });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });

    it("returns empty output for the common guard and prohibits quality alternatives", async () => {
      const gateway = gatewayFor("auto");
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "" });
      await expect(gateway.transcribe({ ...transcriptionInput, language: null })).resolves.toMatchObject({ text: "", fallbackUsed: false });
      await expect(gateway.transcribe({ ...transcriptionInput, qualityAlternative: true })).rejects.toMatchObject({ code: "stt_transcript_implausible" });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });

    it("allows the target QA candidate and blocks legacy benchmark requests", async () => {
      const gateway = gatewayFor("de");
      openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Test." });
      for (const benchmarkModel of ["whisper-1", "gpt-4o-mini-transcribe", "gpt-4o-transcribe"] as const) {
        await expect(gateway.transcribe({ ...transcriptionInput, benchmarkModel })).rejects.toMatchObject({ code: "configuration" });
      }
      expect(openAiMocks.transcriptionCreate).not.toHaveBeenCalled();
      await expect(gateway.transcribe({ ...transcriptionInput, benchmarkModel: "gpt-transcribe" })).resolves.toMatchObject({ model: "gpt-transcribe", fallbackUsed: false });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });

    it("stops on cancellation", async () => {
      const abort = new AbortController();
      const gateway = gatewayFor("auto", abort.signal);
      openAiMocks.transcriptionCreate.mockImplementationOnce(async () => {
        abort.abort();
        throw new Error("cancelled");
      });
      await expect(gateway.transcribe(transcriptionInput)).rejects.toMatchObject({ name: "AbortError" });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });

    it.each(["production", "development"])("keeps legacy policy in %s", (target) => {
      gatewayFor("sw");
      vi.stubEnv("VERCEL_ENV", target);
      expect(createOpenAITranslatorGateway("server-test").uploadSttPolicy).toMatchObject({
        primary: "gpt-4o-mini-transcribe", alternative: "whisper-1",
      });
    });
  });

  describe("with the Kiswahili-only Preview upload profile", () => {
    function gatewayFor(source: "sw" | "de" | "auto" | undefined, signal?: AbortSignal) {
      vi.stubEnv("VERCEL", "1");
      vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-upload-sw");
      return createOpenAITranslatorGateway("server-test", { uploadSourceLanguage: source, signal });
    }

    it.each([
      { env: "preview", source: "sw", model: "gpt-transcribe", alternative: "gpt-4o-mini-transcribe" },
      { env: "preview", source: "de", model: "gpt-4o-mini-transcribe", alternative: "whisper-1" },
      { env: "preview", source: "auto", model: "gpt-4o-mini-transcribe", alternative: "whisper-1" },
      { env: "preview", source: undefined, model: "gpt-4o-mini-transcribe", alternative: "whisper-1" },
      { env: "production", source: "sw", model: "gpt-4o-mini-transcribe", alternative: "whisper-1" },
    ] as const)("selects $model for $source in $env", async ({ env, source, model, alternative }) => {
      vi.stubEnv("VERCEL_ENV", env);
      const gateway = gatewayFor(source);
      const language = source === "sw" || source === "de" ? source : null;
      openAiMocks.transcriptionCreate.mockResolvedValueOnce({ text: "Habari za leo?" });
      expect(gateway.uploadSttPolicy).toMatchObject({ primary: model, alternative });
      expect(await gateway.transcribe({ ...transcriptionInput, language })).toMatchObject({
        model, models: [{ requestedModel: model, providerReportedModel: null }],
      });
      const [[request, options]] = openAiMocks.transcriptionCreate.mock.calls;
      expect(request.model).toBe(model);
      if (model === "gpt-transcribe") {
        expect(request.languages).toEqual(["sw"]);
        expect(options).toEqual({ maxRetries: 0, timeout: 25_000 });
      } else {
        expect(request).not.toHaveProperty("languages");
        expect(request.language ?? null).toBe(language);
      }
    });

    it("reports the single fallback and suppresses it when the upload is aborted", async () => {
      vi.stubEnv("VERCEL_ENV", "preview");
      const input = { ...transcriptionInput, language: "sw" as const };
      const error = Object.assign(new Error("model unavailable"), { status: 404, code: "model_not_found" });
      openAiMocks.transcriptionCreate.mockRejectedValueOnce(error)
        .mockResolvedValueOnce({ text: "Habari za leo?", model: "provider-mini" });
      await expect(gatewayFor("sw").transcribe(input)).resolves.toMatchObject({
        fallbackUsed: true,
        models: [
          { requestedModel: "gpt-transcribe", providerReportedModel: null },
          { requestedModel: "gpt-4o-mini-transcribe", providerReportedModel: "provider-mini" },
        ],
      });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledTimes(2);
      openAiMocks.transcriptionCreate.mockClear();
      const abort = new AbortController();
      openAiMocks.transcriptionCreate.mockImplementationOnce(async () => {
        abort.abort();
        throw error;
      });
      await expect(gatewayFor("sw", abort.signal).transcribe(input)).rejects.toMatchObject({ name: "AbortError" });
      expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    });
  });

  it("logs file metadata and only safe upstream error fields in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OPENAI_API_KEY", "configured-secret");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const upstreamError = Object.assign(
      new Error("Request failed with configured-secret"),
      {
        status: 400,
        code: "invalid_value",
        type: "invalid_request_error",
        param: "file",
        requestID: "must-not-be-logged",
        headers: { authorization: "must-not-be-logged" },
      },
    );
    openAiMocks.transcriptionCreate.mockRejectedValue(upstreamError);

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(gateway.transcribe(transcriptionInput)).rejects.toBe(
      upstreamError,
    );

    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][transcription debug]",
      {
        model: "gpt-4o-mini-transcribe",
        fallbackUsed: false,
        language: "de",
        originalMimeType: "audio/webm;codecs=opus",
        normalizedMimeType: "audio/webm",
        extension: "webm",
        filename: "recording.webm",
        size: 3,
        sourceSize: 3,
        isEmpty: false,
        fileType: "audio/webm",
        openAiApiKeyConfigured: true,
      },
    );
    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][transcription fallback]",
      {
        from: "gpt-4o-mini-transcribe",
        to: "whisper-1",
        reason: "transcription_error",
      },
    );
    expect(errorSpy).toHaveBeenCalledWith(
      "[translator][openai transcription error]",
      {
        status: 400,
        reason: "transcription_error",
      },
    );
  });

  it("does not emit transcription diagnostics in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Hallo" });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(gateway.transcribe(transcriptionInput)).resolves.toMatchObject({
      text: "Hallo",
      detectedLanguage: "de",
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    });

    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
      file: expect.anything(),
      model: "gpt-4o-mini-transcribe",
      language: "de",
    }, { maxRetries: 0 });
    expect(
      openAiMocks.transcriptionCreate.mock.calls.map(([request]) => request.model),
    ).not.toContain("gpt-4o-transcribe");

    expect(infoSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("falls back to Whisper when the primary model is unavailable", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    openAiMocks.transcriptionCreate
      .mockRejectedValueOnce(
        Object.assign(new Error("Model unavailable"), {
          status: 403,
          code: "model_not_found",
        }),
      )
      .mockResolvedValueOnce({ text: "Hallo" });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(gateway.transcribe(transcriptionInput)).resolves.toMatchObject({
      text: "Hallo",
      detectedLanguage: "de",
      model: "whisper-1",
      fallbackUsed: true,
    });

    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledTimes(2);
    expect(openAiMocks.transcriptionCreate).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ model: "gpt-4o-mini-transcribe" }),
      { maxRetries: 0 },
    );
    expect(openAiMocks.transcriptionCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ model: "whisper-1", language: "de" }),
      { maxRetries: 0 },
    );
    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][transcription fallback]",
      {
        from: "gpt-4o-mini-transcribe",
        to: "whisper-1",
        reason: "model_access",
      },
    );
    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][transcription quality debug]",
      {
        model: "whisper-1",
        fallbackUsed: true,
        transcriptLength: 5,
        transcriptionMs: expect.any(Number),
      },
    );
  });

  it("does not substitute Whisper for an explicit primary model benchmark request", async () => {
    openAiMocks.transcriptionCreate.mockRejectedValueOnce(
      Object.assign(new Error("provider model_not_found details"), {
        status: 403,
        code: "model_not_found",
      }),
    );
    const gateway = createOpenAITranslatorGateway("configured-secret");

    await expect(gateway.transcribe({
      ...transcriptionInput,
      benchmarkModel: "gpt-4o-mini-transcribe",
    })).rejects.toMatchObject({
      code: "configuration",
      message: "benchmark_model_access_unavailable",
    });
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "gpt-4o-mini-transcribe" }),
      { maxRetries: 0 },
    );
    expect(openAiMocks.transcriptionCreate.mock.calls.map(([request]) => request.model))
      .not.toContain("whisper-1");
  });

  it("runs Whisper as a direct Auto benchmark candidate without fallback semantics", async () => {
    openAiMocks.transcriptionCreate.mockResolvedValueOnce({
      text: "Habari yako leo?",
      language: "sw",
    });
    const gateway = createOpenAITranslatorGateway("configured-secret");

    await expect(gateway.transcribe({
      ...transcriptionInput,
      language: null,
      benchmarkModel: "whisper-1",
    })).resolves.toMatchObject({
      text: "Habari yako leo?",
      detectedLanguage: null,
      model: "whisper-1",
      fallbackUsed: false,
    });
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
      file: expect.anything(),
      model: "whisper-1",
      response_format: "verbose_json",
    }, { maxRetries: 0 });
  });

  it("runs a single product quality alternative and distinguishes reported and requested models", async () => {
    openAiMocks.transcriptionCreate.mockResolvedValueOnce({
      text: "Habari za asubuhi.", language: "Kiswahili", model: "whisper-1-snapshot",
    });
    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(gateway.transcribe({
      ...transcriptionInput, language: null, qualityAlternative: true,
    })).resolves.toMatchObject({
      fallbackUsed: true,
      detectedLanguage: "sw",
      models: [{ requestedModel: "whisper-1", providerReportedModel: "whisper-1-snapshot" }],
    });
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: "whisper-1", response_format: "verbose_json" }),
      { maxRetries: 0 },
    );
  });

  it("keeps explicit Whisper benchmark language semantics without a prompt", async () => {
    openAiMocks.transcriptionCreate.mockResolvedValueOnce({ text: "Habari yako leo?" });
    const gateway = createOpenAITranslatorGateway("configured-secret");

    await expect(gateway.transcribe({
      ...transcriptionInput,
      language: "sw",
      benchmarkModel: "whisper-1",
    })).resolves.toMatchObject({ model: "whisper-1", fallbackUsed: false });
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
      file: expect.anything(),
      model: "whisper-1",
      language: "sw",
    }, { maxRetries: 0 });
  });

  it("falls back when the primary returns no usable transcript", async () => {
    openAiMocks.transcriptionCreate
      .mockResolvedValueOnce({ text: " ... " })
      .mockResolvedValueOnce({ text: "Guten Morgen" });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(gateway.transcribe(transcriptionInput)).resolves.toMatchObject({
      text: "Guten Morgen",
      detectedLanguage: "de",
      model: "whisper-1",
      fallbackUsed: true,
    });

    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledTimes(2);
    expect(openAiMocks.transcriptionCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ model: "whisper-1" }),
      { maxRetries: 0 },
    );
  });

  it("uses one Primary request in AUTO and leaves unknown language to the classifier", async () => {
    openAiMocks.transcriptionCreate.mockResolvedValue({ text: "Habari yako?" });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(
      gateway.transcribe({ ...transcriptionInput, language: null }),
    ).resolves.toMatchObject({
      text: "Habari yako?",
      detectedLanguage: null,
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    });

    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith({
      file: expect.anything(),
      model: "gpt-4o-mini-transcribe",
      prompt: expect.stringMatching(/German or Tanzanian Kiswahili/i),
    }, { maxRetries: 0 });
    const prompt = openAiMocks.transcriptionCreate.mock.calls[0][0].prompt;
    expect(prompt).toMatch(/Transcribe the spoken words faithfully/i);
    expect(prompt).toMatch(/Do not translate, infer, complete, or add words/i);
  });

  it("keeps explicit German and Kiswahili requests language-forced without the AUTO hint", async () => {
    for (const language of ["de", "sw"] as const) {
      openAiMocks.transcriptionCreate.mockResolvedValueOnce({ text: "spoken text" });
      const gateway = createOpenAITranslatorGateway("configured-secret");

      await gateway.transcribe({ ...transcriptionInput, language });

      expect(openAiMocks.transcriptionCreate).toHaveBeenLastCalledWith({
        file: expect.anything(),
        model: "gpt-4o-mini-transcribe",
        language,
      }, { maxRetries: 0 });
    }
  });

  it("logs quality metadata without transcript content in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    openAiMocks.transcriptionCreate.mockResolvedValue({
      text: "Sensitive transcript",
    });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await gateway.transcribe(transcriptionInput);

    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][transcription quality debug]",
      {
        model: "gpt-4o-mini-transcribe",
        fallbackUsed: false,
        transcriptLength: 20,
        transcriptionMs: expect.any(Number),
      },
    );
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain(
      "Sensitive transcript",
    );
  });

  it("logs translation metadata and only safe upstream error fields in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("OPENAI_API_KEY", "configured-secret");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const upstreamError = Object.assign(
      new Error("Translation failed with configured-secret"),
      {
        status: 403,
        code: "model_not_found",
        type: "invalid_request_error",
        param: "model",
        requestID: "must-not-be-logged",
        headers: { authorization: "must-not-be-logged" },
      },
    );
    openAiMocks.responseCreate.mockRejectedValue(upstreamError);

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(
      gateway.translate("Dieser Text darf nicht im Log stehen.", {
        sourceLanguage: "de",
        targetLanguage: "sw",
      }),
    ).rejects.toBe(upstreamError);

    expect(infoSpy).toHaveBeenCalledWith("[translator][translation debug]", {
      model: "gpt-5.6-terra",
      sourceLanguage: "de",
      targetLanguage: "sw",
      transcriptLength: 37,
      openAiApiKeyConfigured: true,
    });
    expect(errorSpy).toHaveBeenCalledWith(
      "[translator][openai translation error]",
      {
        status: 403,
        code: "model_not_found",
        type: "invalid_request_error",
        param: "model",
        message: "Translation failed with [REDACTED]",
        name: "Error",
      },
    );
  });

  it("does not emit translation diagnostics in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const errorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    openAiMocks.responseCreate.mockResolvedValue({ output_text: "Habari" });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(
      gateway.translate("Hallo", {
        sourceLanguage: "de",
        targetLanguage: "sw",
      }),
    ).resolves.toBe("Habari");

    expect(infoSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
  });

  it("generates calm MP3 speech with the central model and voice", async () => {
    const audio = new Response(new Uint8Array([1, 2, 3]));
    openAiMocks.speechCreate.mockResolvedValue(audio);

    vi.stubEnv("NEXT_PUBLIC_TRANSLATOR_TTS_MODE", "legacy");
    vi.resetModules();
    const { createOpenAISpeechGateway: legacyGateway } = await import("../openai");
    vi.unstubAllEnvs();
    const gateway = legacyGateway("configured-secret");
    await expect(gateway.synthesize("Habari", "sw", 1)).resolves.toBe(audio);

    expect(openAiMocks.speechCreate).toHaveBeenCalledWith({
      model: "gpt-4o-mini-tts",
      voice: "alloy",
      input: "Habari",
      instructions: expect.stringMatching(
        /verbatim in natural Tanzanian Kiswahili/i,
      ),
      response_format: "mp3",
      speed: 1,
    }, expect.objectContaining({ maxRetries: 0 }));
  });

  it("reuses one immutable OpenAI client across translation and speech gateways", () => {
    createOpenAITranslatorGateway("singleton-lifecycle-test");
    createOpenAISpeechGateway("singleton-lifecycle-test");
    createOpenAITranslatorGateway("singleton-lifecycle-test");

    expect(openAiMocks.clientConstruct).toHaveBeenCalledOnce();
  });

  it("uses verbose Whisper language detection after the primary fails", async () => {
    openAiMocks.transcriptionCreate
      .mockRejectedValueOnce(new Error("Primary failed"))
      .mockResolvedValueOnce({
        text: "Habari",
        language: "swahili",
      });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await expect(
      gateway.transcribe({ ...transcriptionInput, language: null }),
    ).resolves.toMatchObject({
      text: "Habari",
      detectedLanguage: "sw",
      model: "whisper-1",
      fallbackUsed: true,
    });

    expect(openAiMocks.transcriptionCreate).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        model: "whisper-1",
        response_format: "verbose_json",
      }),
      { maxRetries: 0 },
    );
    expect(normalizeDetectedLanguage("de")).toBe("de");
    expect(normalizeDetectedLanguage("German")).toBe("de");
    expect(normalizeDetectedLanguage("Deutsch")).toBe("de");
    expect(normalizeDetectedLanguage("sw")).toBe("sw");
    expect(normalizeDetectedLanguage("Swahili")).toBe("sw");
    expect(normalizeDetectedLanguage("Kiswahili")).toBe("sw");
    expect(normalizeDetectedLanguage("English")).toBeNull();
  });

  it("logs normalized AUTO language without provider text or transcript content", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    openAiMocks.transcriptionCreate
      .mockRejectedValueOnce(new Error("Primary failed"))
      .mockResolvedValueOnce({
        text: "Sensitive transcript",
        language: "swa",
      });

    const gateway = createOpenAITranslatorGateway("configured-secret");
    await gateway.transcribe({ ...transcriptionInput, language: null });

    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][language detection debug]",
      {
        normalizedDetectedLanguage: "sw",
        transcriptLength: 20,
      },
    );
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain("Sensitive transcript");
  });

  it.each([
    [
      "German",
      {
        sourceLanguage: "de",
        targetLanguage: "sw",
        translatedText: "Habari yako?",
      },
    ],
    [
      "Kiswahili",
      {
        sourceLanguage: "sw",
        targetLanguage: "de",
        translatedText: "Wie geht es dir?",
      },
    ],
    [
      "unknown",
      {
        sourceLanguage: "unknown",
        targetLanguage: null,
        translatedText: null,
      },
    ],
  ] as const)(
    "returns one structured AUTO result for %s",
    async (_case, result) => {
      openAiMocks.responseParse.mockResolvedValue({ output_parsed: result });
      const gateway = createOpenAITranslatorGateway("configured-secret");

      await expect(gateway.autoTranslate("Transcript")).resolves.toEqual(
        result,
      );

      expect(openAiMocks.responseParse).toHaveBeenCalledOnce();
      expect(openAiMocks.responseCreate).not.toHaveBeenCalled();
      expect(openAiMocks.responseParse).toHaveBeenCalledWith(
        expect.objectContaining({
          model: "gpt-5.6-terra",
          store: false,
          reasoning: { effort: "none" },
          instructions: expect.stringMatching(/sourceLanguage = unknown/),
          input: "Transcript",
          text: expect.objectContaining({
            format: expect.objectContaining({
              type: "json_schema",
              name: "translator_auto_result",
              strict: true,
            }),
          }),
        }),
      );
    },
  );

  it.each([
    null,
    { sourceLanguage: "de", targetLanguage: "de", translatedText: "Hallo" },
    { sourceLanguage: "sw", targetLanguage: "de", translatedText: "   " },
    {
      sourceLanguage: "unknown",
      targetLanguage: "de",
      translatedText: null,
    },
  ])("rejects an inconsistent structured AUTO result", async (result) => {
    openAiMocks.responseParse.mockResolvedValue({ output_parsed: result });
    const gateway = createOpenAITranslatorGateway("configured-secret");

    await expect(gateway.autoTranslate("Transcript")).rejects.toThrow(
      "Invalid automatic translation output",
    );
    expect(isAutoTranslationOutput(result)).toBe(false);
  });

  it("logs only AUTO metadata and the detected language in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    openAiMocks.responseParse.mockResolvedValue({
      output_parsed: {
        sourceLanguage: "sw",
        targetLanguage: "de",
        translatedText: "Vertrauliche Übersetzung",
      },
    });
    const gateway = createOpenAITranslatorGateway("configured-secret");

    await gateway.autoTranslate("Sensitive transcript");

    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][auto translation debug]",
      {
        model: "gpt-5.6-terra",
        mode: "auto",
        transcriptLength: 20,
        openAiApiKeyConfigured: false,
      },
    );
    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][auto translation result]",
      { sourceLanguage: "sw" },
    );
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain(
      "Sensitive transcript",
    );
    expect(JSON.stringify(infoSpy.mock.calls)).not.toContain(
      "Vertrauliche Übersetzung",
    );
  });

  it("uses the Whisper fallback before the single combined AUTO request", async () => {
    openAiMocks.transcriptionCreate
      .mockRejectedValueOnce(new Error("Primary failed"))
      .mockResolvedValueOnce({
        text: "Habari yako?",
        language: "swahili",
      });
    openAiMocks.responseParse.mockResolvedValue({
      output_parsed: {
        sourceLanguage: "sw",
        targetLanguage: "de",
        translatedText: "Wie geht es dir?",
      },
    });
    const gateway = createOpenAITranslatorGateway("configured-secret");

    const transcript = await gateway.transcribe({
      ...transcriptionInput,
      language: null,
    });
    await expect(gateway.autoTranslate(transcript.text)).resolves.toMatchObject({
      sourceLanguage: "sw",
      targetLanguage: "de",
    });

    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledTimes(2);
    expect(openAiMocks.responseParse).toHaveBeenCalledOnce();
    expect(openAiMocks.responseCreate).not.toHaveBeenCalled();
  });

  it("uses one structured Terra request for translation plus an eligible essence", async () => {
    openAiMocks.responseParse.mockResolvedValue({
      output_parsed: {
        translatedText: "Die vollständige Übersetzung bleibt erhalten.",
        essenceSummary: "Die Kernaussage ist kurz.",
      },
    });
    const gateway = createOpenAITranslatorGateway("configured-secret");

    await expect(gateway.translateWithSummary!(
      "Langer Gesprächsinhalt",
      { sourceLanguage: "sw", targetLanguage: "de" },
    )).resolves.toEqual({
      translatedText: "Die vollständige Übersetzung bleibt erhalten.",
      essenceSummary: "Die Kernaussage ist kurz.",
    });
    expect(openAiMocks.responseParse).toHaveBeenCalledOnce();
    expect(openAiMocks.responseCreate).not.toHaveBeenCalled();
    expect(openAiMocks.responseParse).toHaveBeenCalledWith(
      expect.objectContaining({
        model: "gpt-5.6-terra",
        store: false,
        max_output_tokens: 2400,
        text: expect.objectContaining({
          format: expect.objectContaining({
            name: "translator_result_with_essence_v1",
            strict: true,
          }),
        }),
      }),
    );
  });

  it("does not expose additional SDK error properties", () => {
    const details = getSafeOpenAIErrorDetails({
      status: 401,
      code: "invalid_api_key",
      type: "authentication_error",
      param: null,
      message: "Invalid API key",
      name: "AuthenticationError",
      requestID: "hidden",
      headers: { authorization: "hidden" },
      error: { internal: "hidden" },
    });

    expect(details).toEqual({
      status: 401,
      code: "invalid_api_key",
      type: "authentication_error",
      param: null,
      message: "Invalid API key",
      name: "AuthenticationError",
    });
  });
  it("passes the abort signal to STT and skips Whisper when the primary result is cancelled", async () => {
    const controller = new AbortController();
    openAiMocks.transcriptionCreate.mockImplementationOnce(async () => {
      controller.abort();
      throw new Error("cancelled upstream");
    });
    const gateway = createOpenAITranslatorGateway("configured-secret", { signal: controller.signal });

    await expect(gateway.transcribe(transcriptionInput)).rejects.toMatchObject({ name: "AbortError" });
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledOnce();
    expect(openAiMocks.transcriptionCreate).toHaveBeenCalledWith(expect.anything(), { signal: controller.signal, maxRetries: 0 });
  });

});
