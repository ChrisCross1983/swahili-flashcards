import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveUploadSttPolicy } from "@/lib/translator/server/sttPolicy";
import { TranslatorPipelineError } from "@/lib/translator/server/errors";
import {
  transcribeRecordedAudio,
  translateRecordedAudio,
  translateAuthoritativeText,
  type TranslatorAiGateway,
} from "@/lib/translator/server/translate";

const input = {
  audio: new Blob(["audio"], { type: "audio/webm" }),
  format: { extension: "webm", mimeType: "audio/webm" } as const,
  direction: { sourceLanguage: "sw", targetLanguage: "de" } as const,
};

const longSwahili = [
  "Kesho nitaamka mapema ili niende sokoni kabla mvua haijaanza.",
  "Dada yangu atabaki nyumbani na kuandaa chakula cha mchana kwa ajili ya wageni.",
  "Baadaye tutatembea pamoja hadi kituoni kununua tiketi za basi.",
  "Tukipata muda wa kutosha, tutapitia dukani kuchukua daftari jipya la mtoto.",
  "Jioni tutaongea kuhusu mipango ya wiki ijayo na kazi zinazohitaji kumalizwa.",
].join(" ");

function createGateway(): TranslatorAiGateway {
  return {
    transcribe: vi.fn(async () => ({
      text: " Tutakuja kesho asubuhi. ",
      detectedLanguage: "sw" as const,
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    })),
    autoTranslate: vi.fn(async () => ({
      sourceLanguage: "sw" as const,
      targetLanguage: "de" as const,
      translatedText: "Wir kommen morgen früh.",
    })),
    translate: vi.fn(async () => " Wir kommen morgen früh. "),
    translateWithSummary: vi.fn(async () => ({
      translatedText: "Wir kommen morgen früh.",
      essenceSummary: null,
    })),
  };
}

describe("translator server pipeline", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("retains the source and detects a wrong traditional clock in the normal upload pipeline", async () => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text: "Wir treffen uns um Viertel vor sieben.", detectedLanguage: "de",
      model: "gpt-transcribe", fallbackUsed: false,
    });
    vi.mocked(gateway.translate).mockResolvedValue("Tunakutana saa kumi na mbili kasoro robo.");
    const result = await translateRecordedAudio({
      ...input, direction: { sourceLanguage: "de", targetLanguage: "sw" },
    }, gateway);
    expect(result).toMatchObject({
      originalText: "Wir treffen uns um Viertel vor sieben.",
      translatedText: "Tunakutana saa kumi na mbili kasoro robo.",
      diagnostics: { timeIntegrityStatus: "unresolved_conflict" },
    });
    expect(gateway.transcribe).toHaveBeenCalledOnce();
    expect(gateway.translate).toHaveBeenCalledOnce();
    expect(gateway.translateWithSummary).not.toHaveBeenCalled();
  });

  it("blocks an exact 205-fold realtime transcript before translation", async () => {
    const gateway = createGateway();
    await expect(translateAuthoritativeText({
      authoritativeTranscript: "Tunaenda sokoni leo ".repeat(205),
      direction: input.direction, transcriptionModel: "gpt-live-transcribe", transcriptionMs: 200,
      recordingDurationMs: 54_000,
    }, gateway)).rejects.toMatchObject({
      code: "stt_transcript_implausible",
      recognizedTranscript: null,
      transcriptAnomaly: { transcriptionGuardStatus: "blocked", transcriptAnomalyReason: "repeated_phrase_loop" },
      transcriptionProvenance: { path: "realtime", uploadPayload: null },
    });
    expect(gateway.translate).not.toHaveBeenCalled();
    expect(gateway.transcribe).not.toHaveBeenCalled();
  });

  it("uses the same upload bytes for exactly one quality alternative and blocks a second suspect result", async () => {
    const gateway = createGateway();
    const text = Array.from({ length: 205 }, (_, i) =>
      i % 5 === 0 ? "Tunaenda leo mjini." : "Tunaenda leo sokoni.").join(" ");
    const transcribe = vi.mocked(gateway.transcribe);
    transcribe.mockResolvedValueOnce({
      text, detectedLanguage: "sw", model: "gpt-4o-mini-transcribe", fallbackUsed: false,
    }).mockResolvedValueOnce({
      text: "Tunaenda sokoni.", detectedLanguage: "sw", model: "whisper-1", fallbackUsed: true,
    });
    await expect(translateRecordedAudio({ ...input, recordingDurationMs: 54_000 }, gateway)).rejects.toMatchObject({
      code: "stt_transcript_implausible",
      transcriptAnomaly: { transcriptionGuardStatus: "suspect", transcriptAnomalyReason: "possible_incomplete_transcript" },
      transcriptionProvenance: {
        recoveryReason: "quality", recoveryOutcome: "unresolved", blockedPrimaryReason: "varied_phrase_loop",
        uploadPayload: { sizeBytes: input.audio.size, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
      },
    });
    expect(transcribe).toHaveBeenCalledTimes(2);
    expect(transcribe.mock.calls[0][0].bytes).toBe(transcribe.mock.calls[1][0].bytes);
    expect(transcribe.mock.calls[1][0].qualityAlternative).toBe(true);
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it("translates only the clear alternative after an unusable upload primary", async () => {
    const gateway = createGateway();
    const text = "Tutakuja sokoni kesho baada ya chakula cha asubuhi.";
    vi.mocked(gateway.transcribe).mockResolvedValueOnce({
      text: "asante sana ".repeat(205), detectedLanguage: "sw", model: "gpt-4o-mini-transcribe", fallbackUsed: false,
    }).mockResolvedValueOnce({
      text, detectedLanguage: "sw", model: "whisper-1", fallbackUsed: true,
    });
    const output = await translateRecordedAudio(input, gateway);
    expect(gateway.transcribe).toHaveBeenCalledTimes(2);
    expect(gateway.translate).toHaveBeenCalledOnce();
    expect(gateway.translate).toHaveBeenCalledWith(text, input.direction);
    expect(output.diagnostics).toMatchObject({
      transcriptionLanguageReview: "unreviewed",
      transcriptionProvenance: { recoveryReason: "quality", recoveryOutcome: "accepted_unreviewed" },
    });
  });

  it("reviews a blocked Preview upload using one distinct model and translates only its accepted result", async () => {
    const gateway = createGateway();
    gateway.uploadSttPolicy = resolveUploadSttPolicy({
      VERCEL: "1", VERCEL_ENV: "preview", TRANSLATOR_STT_PREVIEW_PROFILE: "gpt-transcribe-upload",
    });
    const transcribe = vi.mocked(gateway.transcribe);
    const primary = { requestedModel: "gpt-transcribe", providerReportedModel: "provider-gpt-snapshot" };
    const alternative = { requestedModel: "gpt-4o-mini-transcribe", providerReportedModel: null };
    transcribe.mockResolvedValueOnce({
      text: "asante sana ".repeat(205), detectedLanguage: "sw", model: primary.requestedModel,
      fallbackUsed: false, models: [primary],
    }).mockResolvedValueOnce({
      text: "Sitaki sukari kwenye chai yangu.", detectedLanguage: "sw", model: alternative.requestedModel,
      fallbackUsed: true, models: [alternative],
    });
    const result = await translateRecordedAudio(input, gateway);
    expect(result.diagnostics.transcriptionProvenance).toMatchObject({
      recoveryReason: "quality", recoveryOutcome: "accepted_unreviewed", models: [primary, alternative],
      uploadPayload: { sizeBytes: input.audio.size, sha256: expect.stringMatching(/^[a-f0-9]{64}$/) },
    });
    expect(transcribe).toHaveBeenCalledTimes(2);
    expect(transcribe.mock.calls[0][0].bytes).toBe(transcribe.mock.calls[1][0].bytes);
    expect(transcribe.mock.calls[1][0].qualityAlternative).toBe(true);
    expect(gateway.translate).toHaveBeenCalledWith("Sitaki sukari kwenye chai yangu.", input.direction);
    expect(gateway.translate).toHaveBeenCalledOnce();
  });

  it("keeps explicit routing even when provider reports a different language", async () => {
    const gateway = createGateway();
    gateway.uploadSttPolicy = resolveUploadSttPolicy({
      VERCEL: "1", VERCEL_ENV: "preview", TRANSLATOR_STT_PREVIEW_PROFILE: "gpt-transcribe-dual-speaker",
    });
    vi.mocked(gateway.transcribe).mockResolvedValueOnce({
      text: "Nipe ndizi nne.", detectedLanguage: "de", providerDetectedLanguages: ["de"],
      model: "gpt-transcribe", fallbackUsed: false,
    });
    const result = await translateRecordedAudio({
      ...input, direction: { sourceLanguage: "sw", targetLanguage: "de" },
    }, gateway);
    expect(result).toMatchObject({ sourceLanguage: "sw", targetLanguage: "de",
      diagnostics: { providerDetectedLanguages: ["de"] } });
    expect(gateway.transcribe).toHaveBeenCalledOnce();
    expect(gateway.translate).toHaveBeenCalledWith("Nipe ndizi nne.", { sourceLanguage: "sw", targetLanguage: "de" });
    expect(gateway.autoTranslate).not.toHaveBeenCalled();
  });

  it("blocks an implausible consolidated upload without translation or alternate STT", async () => {
    const gateway = createGateway();
    gateway.uploadSttPolicy = resolveUploadSttPolicy({
      VERCEL: "1", VERCEL_ENV: "preview", TRANSLATOR_STT_PREVIEW_PROFILE: "gpt-transcribe-upload-consolidated",
    });
    vi.mocked(gateway.transcribe).mockResolvedValueOnce({
      text: "asante sana ".repeat(205), detectedLanguage: "sw", model: "gpt-transcribe", fallbackUsed: false,
    });
    await expect(translateRecordedAudio(input, gateway)).rejects.toMatchObject({
      code: "stt_transcript_implausible",
      transcriptionProvenance: { models: [{ requestedModel: "gpt-transcribe", providerReportedModel: null }] },
    });
    expect(gateway.transcribe).toHaveBeenCalledOnce();
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it("does not start a third STT attempt when the technical fallback is itself blocked", async () => {
    const gateway = createGateway();
    gateway.uploadSttPolicy = resolveUploadSttPolicy({
      VERCEL: "1", VERCEL_ENV: "preview", TRANSLATOR_STT_PREVIEW_PROFILE: "gpt-transcribe-upload",
    });
    vi.mocked(gateway.transcribe).mockResolvedValueOnce({
      text: "asante sana ".repeat(205), detectedLanguage: "sw", model: "gpt-4o-mini-transcribe",
      fallbackUsed: true, providerFallbackReason: "model_access",
      models: [{ requestedModel: "gpt-transcribe", providerReportedModel: null },
        { requestedModel: "gpt-4o-mini-transcribe", providerReportedModel: null }],
    });
    await expect(translateRecordedAudio(input, gateway)).rejects.toMatchObject({
      code: "stt_transcript_implausible",
      transcriptionProvenance: { recoveryReason: "provider_model_access", recoveryOutcome: "unresolved" },
    });
    expect(gateway.transcribe).toHaveBeenCalledOnce();
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it("translates a short plausible primary after a long turn as unreviewed and suspect", async () => {
    const gateway = createGateway();
    const text = "Tutakuja asubuhi.";
    vi.mocked(gateway.transcribe).mockResolvedValueOnce({
      text, detectedLanguage: "sw", model: "gpt-4o-mini-transcribe", fallbackUsed: false,
    });
    const output = await translateRecordedAudio({ ...input, recordingDurationMs: 54_000 }, gateway);
    expect(output.originalText).toBe(text);
    expect(output.diagnostics).toMatchObject({
      transcriptionGuardStatus: "suspect",
      transcriptionLanguageReview: "unreviewed",
    });
    expect(gateway.transcribe).toHaveBeenCalledOnce();
  });

  it("does not start an alternate STT request after discard", async () => {
    const gateway = createGateway();
    const controller = new AbortController();
    const transcribe = vi.mocked(gateway.transcribe).mockImplementationOnce(async () => {
      controller.abort();
      return { text: "asante sana ".repeat(205), detectedLanguage: "sw", model: "gpt-4o-mini-transcribe", fallbackUsed: false };
    });
    await expect(translateRecordedAudio({ ...input, signal: controller.signal }, gateway))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(transcribe).toHaveBeenCalledOnce();
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it("runs transcription before translation and returns trimmed text", async () => {
    const order: string[] = [];
    const gateway: TranslatorAiGateway = {
      transcribe: vi.fn(async (request) => {
        order.push("transcription");
        expect(request).toMatchObject({
          fileName: "recording.webm",
          extension: "webm",
          originalMimeType: "audio/webm",
          normalizedMimeType: "audio/webm",
          language: "sw",
        });
        return {
          text: " Tutakuja kesho asubuhi. ",
          detectedLanguage: "sw" as const,
          model: "gpt-4o-mini-transcribe",
          fallbackUsed: false,
        };
      }),
      autoTranslate: vi.fn(async () => ({
        sourceLanguage: "sw" as const,
        targetLanguage: "de" as const,
        translatedText: "Wir kommen morgen früh.",
      })),
      translate: vi.fn(async (text, direction) => {
        order.push("translation");
        expect(text).toBe("Tutakuja kesho asubuhi.");
        expect(direction).toEqual(input.direction);
        return " Wir kommen morgen früh. ";
      }),
    };

    await expect(translateRecordedAudio(input, gateway)).resolves.toMatchObject({
      originalText: "Tutakuja kesho asubuhi.",
      translatedText: "Wir kommen morgen früh.",
      sourceLanguage: "sw",
      targetLanguage: "de",
    });
    expect(order).toEqual(["transcription", "translation"]);
    expect(gateway.autoTranslate).not.toHaveBeenCalled();
  });

  it.each([
    ["mbili ".repeat(40), "extreme_token_repetition"],
    ["Дякую за перегляд і до зустрічі у наступному відео!", "unexpected_script"],
  ])("rejects implausible Safe-STT before Terra: %s", async (text, reason) => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text, detectedLanguage: null,
      model: "gpt-4o-mini-transcribe", fallbackUsed: false,
    });
    await expect(translateRecordedAudio({
      ...input, direction: { sourceLanguage: "auto", targetLanguage: "auto" },
    }, gateway)).rejects.toMatchObject({
      code: "stt_transcript_implausible",
      transcriptAnomaly: { transcriptAnomalyReason: reason },
    });
    expect(gateway.autoTranslate).not.toHaveBeenCalled();
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it.each([
    ["Habari yako rafiki yangu?", "sw", "de"],
    ["Ich gehe heute zum Markt.", "de", "sw"],
  ] as const)("allows normal Safe-STT despite live-analyser silence: %s", async (text, sourceLanguage, targetLanguage) => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text, detectedLanguage: sourceLanguage,
      model: "gpt-4o-mini-transcribe", fallbackUsed: false,
    });
    await expect(translateRecordedAudio({
      ...input,
      direction: { sourceLanguage, targetLanguage },
      audioQuality: {
        source: "realtime_analyser", evidence: "measured",
        rmsDbfs: null, peakDbfs: null, clippingRatio: null,
        silenceRatio: 1, speechActivityRatio: 0,
      },
    }, gateway)).resolves.toMatchObject({
      originalText: text,
      diagnostics: { transcriptAudioSpeechMismatchDetected: false },
    });
    expect(gateway.translate).toHaveBeenCalledOnce();
  });

  it("translates an authoritative transcript through the same Terra gateway without audio STT", async () => {
    const gateway = createGateway();

    const result = await translateAuthoritativeText(
      {
        authoritativeTranscript: " Tutakuja kesho asubuhi. ",
        direction: input.direction,
        transcriptionModel: "gpt-live-transcribe",
        transcriptionMs: 1850,
      },
      gateway,
    );

    expect(gateway.transcribe).not.toHaveBeenCalled();
    expect(gateway.translate).toHaveBeenCalledOnce();
    expect(gateway.translate).toHaveBeenCalledWith(
      "Tutakuja kesho asubuhi.",
      input.direction,
    );
    expect(result).toMatchObject({
      originalText: "Tutakuja kesho asubuhi.",
      translatedText: "Wir kommen morgen früh.",
      diagnostics: {
        transcriptionModel: "gpt-live-transcribe",
        transcriptionMs: 1850,
        translationModel: "gpt-5.6-terra",
      },
    });
  });

  it("keeps AUTO detection and translation combined in one Terra request for realtime text", async () => {
    const gateway = createGateway();

    await translateAuthoritativeText(
      {
        authoritativeTranscript: "Habari yako?",
        direction: { sourceLanguage: "auto", targetLanguage: "auto" },
        transcriptionModel: "gpt-live-transcribe",
        transcriptionMs: 900,
      },
      gateway,
    );

    expect(gateway.transcribe).not.toHaveBeenCalled();
    expect(gateway.autoTranslate).toHaveBeenCalledOnce();
    expect(gateway.autoTranslate).toHaveBeenCalledWith("Habari yako?");
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it("does not translate an empty or content-free transcript", async () => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text: " ... ",
      detectedLanguage: "sw",
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    });

    await expect(translateRecordedAudio(input, gateway)).rejects.toMatchObject({
      code: "no_speech",
    } satisfies Partial<TranslatorPipelineError>);
    expect(gateway.translate).not.toHaveBeenCalled();
    expect(gateway.autoTranslate).not.toHaveBeenCalled();
  });

  it.each([
    [
      "sw",
      "Habari yako?",
      "Wie geht es dir?",
      { sourceLanguage: "sw", targetLanguage: "de" },
    ],
    [
      "de",
      "Wie geht es dir?",
      "Habari yako?",
      { sourceLanguage: "de", targetLanguage: "sw" },
    ],
  ] as const)(
    "combines AUTO %s detection and translation in one request",
    async (sourceLanguage, transcript, translatedText, expectedDirection) => {
      const gateway = createGateway();
      vi.mocked(gateway.transcribe).mockResolvedValue({
        text: transcript,
        detectedLanguage: null,
        model: "gpt-4o-mini-transcribe",
        fallbackUsed: false,
      });
      vi.mocked(gateway.autoTranslate).mockResolvedValue({
        ...expectedDirection,
        translatedText,
      });

      await expect(translateRecordedAudio(
        {
          ...input,
          direction: { sourceLanguage: "auto", targetLanguage: "auto" },
        },
        gateway,
      )).resolves.toMatchObject({
        originalText: transcript,
        translatedText,
        ...expectedDirection,
      });

      expect(sourceLanguage).toBe(expectedDirection.sourceLanguage);
      expect(gateway.transcribe).toHaveBeenCalledOnce();
      expect(gateway.autoTranslate).toHaveBeenCalledOnce();
      expect(gateway.autoTranslate).toHaveBeenCalledWith(transcript);
      expect(gateway.translate).not.toHaveBeenCalled();
      expect(gateway.transcribe).toHaveBeenCalledWith(
        expect.objectContaining({ language: null }),
      );
    },
  );

  it("requires manual selection when combined AUTO returns unknown", async () => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text: "Hello there",
      detectedLanguage: null,
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    });
    vi.mocked(gateway.autoTranslate).mockResolvedValue({
      sourceLanguage: "unknown",
      targetLanguage: null,
      translatedText: null,
    });

    await expect(
      translateRecordedAudio(
        {
          ...input,
          direction: { sourceLanguage: "auto", targetLanguage: "auto" },
        },
        gateway,
      ),
    ).rejects.toMatchObject({
      code: "unsupported_language", recognizedTranscript:"Hello there",
      autoRecognitionDiagnostics: {transcriptionModel:"gpt-4o-mini-transcribe",transcriptionMs:expect.any(Number),
        translationModel:"gpt-5.6-terra",autoTranslateMs:expect.any(Number),detectedLanguage:null},
      transcriptAnomaly:{transcriptionGuardStatus:"clear"}, transcriptionProvenance:{path:"audio_upload"},
    });
    expect(gateway.autoTranslate).toHaveBeenCalledWith("Hello there");
    expect(gateway.translate).not.toHaveBeenCalled();
  });

  it("reports one combined AUTO timing without classifier or manual translation timing", async () => {
    vi.stubEnv("NODE_ENV", "development");
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const gateway = createGateway();

    await translateRecordedAudio(
      {
        ...input,
        direction: { sourceLanguage: "auto", targetLanguage: "auto" },
      },
      gateway,
    );

    expect(infoSpy).toHaveBeenCalledWith(
      "[translator][turn performance][server]",
      expect.objectContaining({
        transcriptionMs: expect.any(Number),
        autoTranslateMs: expect.any(Number),
        serverTranslationTotalMs: expect.any(Number),
      }),
    );
    const timing = infoSpy.mock.calls.find(
      ([message]) =>
        message === "[translator][turn performance][server]",
    )?.[1] as Record<string, unknown>;
    expect(timing).not.toHaveProperty("languageClassificationMs");
    expect(timing).not.toHaveProperty("translationMs");
  });

  it("returns safe pipeline diagnostics with the actual transcription fallback", async () => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text: "Habari yako?",
      detectedLanguage: "sw",
      model: "whisper-1",
      fallbackUsed: true,
    });

    const result = await translateRecordedAudio(input, gateway);

    expect(result.diagnostics).toMatchObject({
      transcriptionModel: "whisper-1",
      translationModel: "gpt-5.6-terra",
      transcriptionMs: expect.any(Number),
      translationMs: expect.any(Number),
      serverTranslationTotalMs: expect.any(Number),
      transcriptionFallbackUsed: true,
      detectedLanguage: "sw",
      transcriptFinalAt: expect.any(String),
      translationStartedAt: expect.any(String),
      translationReadyAt: expect.any(String),
    });
    expect(result.diagnostics).not.toHaveProperty("apiKey");
    expect(result.diagnostics).not.toHaveProperty("prompt");
  });

  it.each([
    [{ sourceLanguage: "de", targetLanguage: "sw" }, "Guten Morgen."],
    [{ sourceLanguage: "sw", targetLanguage: "de" }, "Habari za asubuhi."],
  ] as const)("keeps manual %s translation unchanged", async (direction, text) => {
    const gateway = createGateway();
    vi.mocked(gateway.transcribe).mockResolvedValue({
      text,
      detectedLanguage: direction.sourceLanguage,
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    });

    await translateRecordedAudio({ ...input, direction }, gateway);

    expect(gateway.autoTranslate).not.toHaveBeenCalled();
    expect(gateway.translate).toHaveBeenCalledWith(text, direction);
  });

  it("classifies transcription and translation failures", async () => {
    const transcriptionFailure = createGateway();
    vi.mocked(transcriptionFailure.transcribe).mockRejectedValue(
      new Error("OpenAI transcription request failed"),
    );
    await expect(
      translateRecordedAudio(input, transcriptionFailure),
    ).rejects.toMatchObject({ code: "transcription_failed" });

    const translationFailure = createGateway();
    vi.mocked(translationFailure.translate).mockRejectedValue(
      new Error("OpenAI translation request failed"),
    );
    await expect(
      translateRecordedAudio(input, translationFailure),
    ).rejects.toMatchObject({
      code: "translation_failed",
      recognizedTranscript: "Tutakuja kesho asubuhi.",
    });

    const autoTranslationFailure = createGateway();
    vi.mocked(autoTranslationFailure.autoTranslate).mockRejectedValue(
      new Error("OpenAI automatic translation request failed"),
    );
    await expect(
      translateRecordedAudio(
        {
          ...input,
          direction: { sourceLanguage: "auto", targetLanguage: "auto" },
        },
        autoTranslationFailure,
      ),
    ).rejects.toMatchObject({ code: "translation_failed" });
  });

  it("returns full translation and essence in one Terra call for a long turn", async () => {
    const gateway = createGateway();
    const longText = longSwahili;
    vi.mocked(gateway.translateWithSummary!).mockResolvedValue({
      translatedText: "Dies ist die vollständige, nicht gekürzte Übersetzung mit allen wiederholten Einzelheiten und wichtigen Nebeninformationen aus der Aussage.",
      essenceSummary: "Er braucht eine kurze Klärung.",
    });

    const result = await translateAuthoritativeText({
      authoritativeTranscript: longText,
      direction: input.direction,
      transcriptionModel: "gpt-live-transcribe",
      transcriptionMs: 1_000,
    }, gateway);

    expect(gateway.translateWithSummary).toHaveBeenCalledOnce();
    expect(gateway.translateWithSummary).toHaveBeenCalledWith(
      longText,
      input.direction,
    );
    expect(gateway.translate).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      translatedText: "Dies ist die vollständige, nicht gekürzte Übersetzung mit allen wiederholten Einzelheiten und wichtigen Nebeninformationen aus der Aussage.",
      essenceSummary: "Er braucht eine kurze Klärung.",
      diagnostics: {
        summaryEligible: true,
        summaryGenerated: true,
        summaryGenerationOutcome: "success",
      },
    });
  });

  it("keeps a valid full translation when an eligible summary is missing", async () => {
    const gateway = createGateway();
    const longText = longSwahili;
    vi.mocked(gateway.translateWithSummary!).mockResolvedValue({
      translatedText: "Vollständige Übersetzung.",
    });
    const result = await translateAuthoritativeText({
      authoritativeTranscript: longText,
      direction: input.direction,
      transcriptionModel: "gpt-live-transcribe",
      transcriptionMs: 1_000,
    }, gateway);
    expect(result.translatedText).toBe("Vollständige Übersetzung.");
    expect(result.essenceSummary).toBeUndefined();
    expect(result.diagnostics).toMatchObject({
      summaryGenerated: false,
      summaryGenerationOutcome: "missing",
    });
  });

  it("keeps translation when Terra reports no coherent essence", async () => {
    const gateway = createGateway();
    const longText = Array.from({ length: 50 }, (_, index) =>
      `phrase-${index}`).join(" ");
    vi.mocked(gateway.translateWithSummary!).mockResolvedValue({
      translatedText: "Hallo. Eins. Essen. Gute Nacht. Verschiedene Testphrasen.",
      essenceSummary: null,
    });
    const result = await translateAuthoritativeText({
      authoritativeTranscript: longText,
      direction: input.direction,
      transcriptionModel: "gpt-live-transcribe",
      transcriptionMs: 1_000,
    }, gateway);
    expect(result.essenceSummary).toBeUndefined();
    expect(result.diagnostics.summaryGenerationOutcome).toBe("not_meaningful");
  });

  it("runs benchmark audio transcription without invoking translation", async () => {
    const gateway = createGateway();
    await expect(transcribeRecordedAudio(input, gateway)).resolves.toMatchObject({
      transcript: "Tutakuja kesho asubuhi.",
      model: "gpt-4o-mini-transcribe",
      fallbackUsed: false,
    });
    expect(gateway.transcribe).toHaveBeenCalledOnce();
    expect(gateway.translate).not.toHaveBeenCalled();
    expect(gateway.translateWithSummary).not.toHaveBeenCalled();
    expect(gateway.autoTranslate).not.toHaveBeenCalled();
  });

  it("uses identical safe-STT input for product fallback and the secondary benchmark", async () => {
    const gateway = createGateway();
    const fallbackInput = {
      ...input,
      direction: { sourceLanguage: "auto", targetLanguage: "auto" } as const,
    };

    await translateRecordedAudio(fallbackInput, gateway);
    await transcribeRecordedAudio(fallbackInput, gateway);

    const transcribe = vi.mocked(gateway.transcribe);
    expect(transcribe).toHaveBeenCalledTimes(2);
    const normalizedCalls = transcribe.mock.calls.map(([{ onModelRequested, ...value }], index) => {
      if (index === 0) expect(typeof onModelRequested).toBe("function");
      else expect(onModelRequested).toBeUndefined();
      return { ...value, bytes: Array.from(value.bytes) };
    });
    expect(normalizedCalls[1]).toEqual(normalizedCalls[0]);
    expect(normalizedCalls[0]).toMatchObject({
      language: null,
      fileName: "recording.webm",
      normalizedMimeType: "audio/webm",
    });
  });

  it("drops only an insufficiently compressed essence", async () => {
    const gateway = createGateway();
    const longText = longSwahili;
    const translation = "Er erklärt ausführlich, dass er für seine Familie eine Wohnung mit zwei Zimmern benötigt und diese Größe für alle ausreichen würde.";
    vi.mocked(gateway.translateWithSummary!).mockResolvedValue({
      translatedText: translation,
      essenceSummary: "Er erklärt, dass er für seine Familie eine Wohnung mit zwei Zimmern benötigt und diese Größe für alle ausreichen würde.",
    });
    const result = await translateAuthoritativeText({
      authoritativeTranscript: longText,
      direction: input.direction,
      transcriptionModel: "gpt-live-transcribe",
      transcriptionMs: 1_000,
    }, gateway);
    expect(result.translatedText).toBe(translation);
    expect(result.essenceSummary).toBeUndefined();
    expect(result.diagnostics.summaryGenerationOutcome).toBe(
      "insufficient_compression",
    );
  });
});
