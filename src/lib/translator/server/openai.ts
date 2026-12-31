import { clockFacts, extractClockTimes } from "@/lib/translator/timeIntegrity";
import { classicReleaseEnabled } from "../releaseProfile";
import { speechRouteProfile } from "./speechProvider";
import { reportedTranscriptionModel } from "../transcriptionProvenance";
import { synthesizeRealtime } from "./realtimeSpeech";
import { legacySpeech, type SpeechVoice } from "../speechConfig";
import OpenAI, { toFile } from "openai";
import type { TranslationDirection, TranslationRequestDirection } from "@/lib/translator/types";
import { TranslatorPipelineError } from "@/lib/translator/server/errors";
import {
  FALLBACK_TRANSCRIPTION_MODEL,
  PREVIEW_UPLOAD_TRANSCRIPTION_MODEL,
  PRIMARY_TRANSCRIPTION_MODEL,
  type SafeSttModelBenchmarkCandidate,
  SPEECH_MODEL,
  TRANSLATION_MODEL,
} from "@/lib/translator/server/models";
import { dualSpeakerEnabled, resolveUploadSttPolicy } from "./sttPolicy";
import {
  buildAutoInterpreterPrompt,
  buildInterpreterPrompt,
} from "@/lib/translator/server/prompt";
import {
  getSpeechInstructions,
  type TranslatorSpeechGateway,
} from "@/lib/translator/server/speech";
import type {
  AutoTranslationOutput,
  StructuredTranslationOutput,
  TranscriptionInput,
  TranslatorAiGateway,
} from "@/lib/translator/server/translate";

type SafeOpenAIErrorDetails = {
  status: number | undefined;
  code: string | null | undefined;
  type: string | undefined;
  param: string | null | undefined;
  message: string;
  name: string;
};

function getProperty(error: unknown, property: string): unknown {
  if (!error || typeof error !== "object") return undefined;
  return property in error
    ? (error as Record<string, unknown>)[property]
    : undefined;
}

function getOptionalString(value: unknown): string | null | undefined {
  return typeof value === "string" || value === null ? value : undefined;
}

function redactConfiguredApiKey(value: string) {
  const apiKey = process.env.OPENAI_API_KEY;
  return apiKey ? value.split(apiKey).join("[REDACTED]") : value;
}

export function getSafeOpenAIErrorDetails(
  error: unknown,
): SafeOpenAIErrorDetails {
  const status = getProperty(error, "status");
  const message = getProperty(error, "message");
  const name = getProperty(error, "name");

  return {
    status: typeof status === "number" ? status : undefined,
    code: getOptionalString(getProperty(error, "code")),
    type: getOptionalString(getProperty(error, "type")) ?? undefined,
    param: getOptionalString(getProperty(error, "param")),
    message: redactConfiguredApiKey(
      typeof message === "string" ? message : "Unknown OpenAI error",
    ),
    name: typeof name === "string" ? name : "UnknownError",
  };
}

export function normalizeDetectedLanguage(language: string) {
  const normalized = language.trim().toLowerCase();
  if (
    normalized === "de" ||
    normalized === "deu" ||
    normalized === "ger" ||
    normalized === "de-de" ||
    normalized === "german" ||
    normalized === "deutsch"
  ) {
    return "de" as const;
  }
  if (
    normalized === "sw" ||
    normalized === "swa" ||
    normalized === "sw-tz" ||
    normalized === "swahili" ||
    normalized === "kiswahili"
  ) {
    return "sw" as const;
  }
  return null;
}

const AUTO_TRANSLATION_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    sourceLanguage: { type: "string", enum: ["de", "sw", "unknown"] },
    targetLanguage: {
      anyOf: [
        { type: "string", enum: ["de", "sw"] },
        { type: "null" },
      ],
    },
    translatedText: {
      anyOf: [{ type: "string" }, { type: "null" }],
    },
  },
  required: ["sourceLanguage", "targetLanguage", "translatedText"],
} as const;

const AUTO_TRANSLATION_TEXT_FORMAT = {
  format: {
    type: "json_schema",
    name: "translator_auto_result",
    strict: true,
    schema: AUTO_TRANSLATION_SCHEMA,
  },
} as const;

const ESSENCE_SUMMARY_PROPERTY = {
  anyOf: [{ type: "string" }, { type: "null" }],
} as const;

const AUTO_TRANSLATION_WITH_SUMMARY_TEXT_FORMAT = {
  format: {
    type: "json_schema",
    name: "translator_auto_result_with_essence_v1",
    strict: true,
    schema: {
      ...AUTO_TRANSLATION_SCHEMA,
      properties: {
        ...AUTO_TRANSLATION_SCHEMA.properties,
        essenceSummary: ESSENCE_SUMMARY_PROPERTY,
      },
      required: [...AUTO_TRANSLATION_SCHEMA.required, "essenceSummary"],
    },
  },
} as const;

const TRANSLATION_WITH_SUMMARY_TEXT_FORMAT = {
  format: {
    type: "json_schema",
    name: "translator_result_with_essence_v1",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        translatedText: { type: "string" },
        essenceSummary: ESSENCE_SUMMARY_PROPERTY,
      },
      required: ["translatedText", "essenceSummary"],
    },
  },
} as const;

export function isAutoTranslationOutput(
  value: unknown,
): value is AutoTranslationOutput {
  if (!value || typeof value !== "object") return false;
  const result = value as Record<string, unknown>;
  if (result.sourceLanguage === "unknown") {
    return result.targetLanguage === null && result.translatedText === null;
  }
  if (result.sourceLanguage === "de") {
    return (
      result.targetLanguage === "sw" &&
      typeof result.translatedText === "string" &&
      Boolean(result.translatedText.trim())
    );
  }
  if (result.sourceLanguage === "sw") {
    return (
      result.targetLanguage === "de" &&
      typeof result.translatedText === "string" &&
      Boolean(result.translatedText.trim())
    );
  }
  return false;
}

function containsUsableTranscript(text: string) {
  return /[\p{L}\p{N}]/u.test(text);
}

function getTranscriptionFallbackReason(error: unknown) {
  const details = getSafeOpenAIErrorDetails(error);
  return details.status === 401 ||
    details.status === 403 ||
    details.code === "model_not_found"
    ? ("model_access" as const)
    : ("transcription_error" as const);
}

const AUTO_TRANSCRIPTION_CONTEXT = [
  "Expected languages: German or Tanzanian Kiswahili.",
  "Transcribe the spoken words faithfully.",
  "Common Kiswahili vocabulary and colloquial Tanzanian speech may occur.",
  "Do not translate, infer, complete, or add words that were not spoken.",
].join(" ");

type TranscriptionModel =
  | typeof PRIMARY_TRANSCRIPTION_MODEL
  | typeof FALLBACK_TRANSCRIPTION_MODEL
  | SafeSttModelBenchmarkCandidate;

function transcriptionRequestHints(model: TranscriptionModel, language: TranscriptionInput["language"], bilingualAuto: boolean) {
  if (model === PREVIEW_UPLOAD_TRANSCRIPTION_MODEL) {
    if (language) return { languages: [language] };
    // Only the experimental Classic dual-speaker AUTO path changes.
    return bilingualAuto ? { languages: ["de", "sw"] } : {};
  }
  if (language) return { language };
  return model === FALLBACK_TRANSCRIPTION_MODEL
    ? { response_format: "verbose_json" as const }
    : { prompt: AUTO_TRANSCRIPTION_CONTEXT };
}

let sharedOpenAiClient: { apiKey: string; client: OpenAI } | null = null;

function getSharedOpenAiClient(apiKey: string) {
  if (sharedOpenAiClient?.apiKey === apiKey) return sharedOpenAiClient.client;
  const client = new OpenAI({ apiKey, logLevel: "off" });
  sharedOpenAiClient = { apiKey, client };
  return client;
}

type TranslationBenchmarkOptions = {
  instructions: (baseline: string) => string;
  onResponse: (response: OpenAI.Responses.Response) => void;
  fetch?: typeof fetch;
};

type TranslationGatewayInstrumentation = {
  signal?: AbortSignal;
  uploadSourceLanguage?: TranslationRequestDirection["sourceLanguage"];
  onPromptPreparationStarted?: () => void;
  onPromptPreparationCompleted?: () => void;
  onSchemaPreparationStarted?: () => void;
  onSchemaPreparationCompleted?: () => void;
  onTranslationRequestStarted?: () => void;
  onTranslationDispatchStarted?: () => void;
  onTranslationDispatched?: () => void;
  onTranslationCompleted?: () => void;
  benchmark?: TranslationBenchmarkOptions;
};

export function createOpenAITranslatorGateway(
  apiKey = process.env.OPENAI_API_KEY,
  options: TranslationGatewayInstrumentation = {},
): TranslatorAiGateway {
  if (!apiKey) {
    throw new TranslatorPipelineError(
      "configuration",
      "OPENAI_API_KEY is not configured",
    );
  }

  if (classicReleaseEnabled()) {
    const de = speechRouteProfile("de");
    const sw = speechRouteProfile("sw");
    if (de.provider !== "azure" || !de.valid || sw.provider !== "azure" || !sw.valid) {
      throw new TranslatorPipelineError("configuration", "Classic release speech configuration is incomplete");
    }
  }
  if (options.benchmark && !options.signal) throw new Error("Benchmark requires an abort signal");
  const client = options.benchmark?.fetch
    ? new OpenAI({
        apiKey,
        baseURL: "https://api.openai.com/v1",
        fetch: options.benchmark.fetch,
        logLevel: "off",
        maxRetries: 0,
      })
    : getSharedOpenAiClient(apiKey);
  const uploadSttPolicy = resolveUploadSttPolicy(process.env, options.uploadSourceLanguage);
  const bilingualAuto = dualSpeakerEnabled();

  return {
    uploadSttPolicy,
    async transcribe(input) {
      options.signal?.throwIfAborted();
      if (!uploadSttPolicy.alternative && input.benchmarkModel && input.benchmarkModel !== uploadSttPolicy.primary) {
        throw new TranslatorPipelineError("configuration", "benchmark_model_access_unavailable");
      }
      const timeout = !input.benchmarkModel || !uploadSttPolicy.alternative ? uploadSttPolicy.timeoutMs : null;
      const requestOptions = {
        ...(options.signal ? { signal: options.signal } : {}),
        ...(timeout !== null ? { timeout } : {}),
        maxRetries: 0,
      };
      const reportedModel = (response: object) =>
        reportedTranscriptionModel("model" in response ? response.model : null);
      const file = await toFile(input.bytes, input.fileName, {
        type: input.normalizedMimeType,
      });

      options.signal?.throwIfAborted();
      const logTranscriptionDebug = (
        model: TranscriptionModel,
        fallbackUsed: boolean,
      ) => {
        if (process.env.NODE_ENV !== "development") return;
        console.info("[translator][transcription debug]", {
          model,
          fallbackUsed,
          language: input.language ?? "auto",
          originalMimeType: input.originalMimeType,
          normalizedMimeType: input.normalizedMimeType,
          extension: input.extension,
          filename: file.name,
          size: file.size,
          sourceSize: input.bytes.byteLength,
          isEmpty: file.size === 0,
          fileType: file.type,
          openAiApiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
        });
      };

      const logTranscriptionQualityDebug = (
        model: TranscriptionModel,
        fallbackUsed: boolean,
        transcript: string,
        startedAt: number,
      ) => {
        if (process.env.NODE_ENV !== "development") return;
        console.info("[translator][transcription quality debug]", {
          model,
          fallbackUsed,
          transcriptLength: transcript.length,
          transcriptionMs: Date.now() - startedAt,
        });
      };

      const logTranscriptionError = (error: unknown) => {
        if (process.env.NODE_ENV !== "development") return;
        const status = getProperty(error, "status");
        console.error("[translator][openai transcription error]", {
          status: typeof status === "number" ? status : null,
          reason: getTranscriptionFallbackReason(error),
        });
      };

      const logLanguageDetection = (
        normalizedDetectedLanguage: "de" | "sw" | null,
        transcriptLength: number,
      ) => {
        if (process.env.NODE_ENV !== "development" || input.language) return;
        console.info("[translator][language detection debug]", {
          normalizedDetectedLanguage: normalizedDetectedLanguage ?? "unknown",
          transcriptLength,
        });
      };

      const logFallback = (
        from: TranscriptionModel,
        to: TranscriptionModel,
        reason: "model_access" | "transcription_error",
      ) => {
        if (process.env.NODE_ENV !== "development") return;
        console.info("[translator][transcription fallback]", {
          from,
          to,
          reason,
        });
      };

      if (input.qualityAlternative && !input.benchmarkModel && !uploadSttPolicy.alternative) {
        throw new TranslatorPipelineError("stt_transcript_implausible", "Alternative STT disabled");
      }
      const requestedModel = input.benchmarkModel ??
        (input.qualityAlternative ? uploadSttPolicy.alternative ?? uploadSttPolicy.primary : uploadSttPolicy.primary);
      let fallbackReason: "model_access" | "transcription_error";

      async function run(model: TranscriptionModel, fallbackUsed: boolean) {
        logTranscriptionDebug(model, fallbackUsed);
        const startedAt = Date.now();
        input.onModelRequested?.(model);
        const response = await client.audio.transcriptions.create({
          file,
          model,
          ...transcriptionRequestHints(model, input.language, bilingualAuto && !input.benchmarkModel),
        }, requestOptions);
        options.signal?.throwIfAborted();
        const rawLanguage = "language" in response && typeof response.language === "string"
          ? response.language : null;
        const detectedLanguage = rawLanguage ? normalizeDetectedLanguage(rawLanguage) : input.language;
        const arrayLanguages = "languages" in response && Array.isArray(response.languages)
          ? response.languages.flatMap((item: unknown) => {
              const code = item && typeof item === "object" && "code" in item ? item.code : null;
              return typeof code === "string" && /^[a-z]{2,3}$/.test(code) ? [code] : [];
            }).slice(0, 10)
          : undefined;
        const providerDetectedLanguages = bilingualAuto && !input.language && !input.benchmarkModel && rawLanguage && detectedLanguage
          ? [...new Set([...(arrayLanguages ?? []), detectedLanguage])]
          : arrayLanguages;
        logTranscriptionQualityDebug(model, fallbackUsed, response.text, startedAt);
        logLanguageDetection(detectedLanguage, response.text.length);
        return {
          text: response.text,
          detectedLanguage: input.benchmarkModel ? input.language : detectedLanguage,
          ...(providerDetectedLanguages !== undefined ? { providerDetectedLanguages } : {}),
          unsupportedDetectedLanguage: rawLanguage !== null && rawLanguage.trim() !== "" &&
            rawLanguage.trim().toLowerCase() !== "unknown" && detectedLanguage === null,
          model,
          fallbackUsed,
          models: [{ requestedModel: model, providerReportedModel: reportedModel(response) }],
        };
      }

      if (input.qualityAlternative && !input.benchmarkModel) return run(requestedModel, true);
      let primaryEvidence = { requestedModel, providerReportedModel: null as string | null };
      try {
        const primary = await run(requestedModel, false);
        primaryEvidence = primary.models[0];
        if (containsUsableTranscript(primary.text) || (!input.benchmarkModel && !uploadSttPolicy.alternative)) return primary;
        fallbackReason = "transcription_error";
      } catch (error) {
        options.signal?.throwIfAborted();
        fallbackReason = getTranscriptionFallbackReason(error);
        logTranscriptionError(error);
      }

      if (input.benchmarkModel) {
        throw new TranslatorPipelineError(
          fallbackReason === "model_access" ? "configuration" : "transcription_failed",
          fallbackReason === "model_access"
            ? "benchmark_model_access_unavailable"
            : "benchmark_model_transcription_failed",
        );
      }

      if (!uploadSttPolicy.alternative) {
        throw new TranslatorPipelineError("transcription_failed", "Audio transcription failed");
      }
      logFallback(requestedModel, uploadSttPolicy.alternative, fallbackReason);
      try {
        const fallback = await run(uploadSttPolicy.alternative, true);
        return { ...fallback, providerFallbackReason: fallbackReason, models: [primaryEvidence, ...fallback.models] };
      } catch (error) {
        options.signal?.throwIfAborted();
        logTranscriptionError(error);
        throw error;
      }
    },

    async autoTranslate(text: string, translationOptions) {
      try {
        options.signal?.throwIfAborted();
        const summaryEligible = translationOptions?.summaryEligible === true;
        options.onPromptPreparationStarted?.();
        const baseline = buildAutoInterpreterPrompt(summaryEligible);
        const instructions = options.benchmark?.instructions(baseline) ?? baseline;
        options.onPromptPreparationCompleted?.();
        options.onSchemaPreparationStarted?.();
        const responseTextFormat = summaryEligible
          ? AUTO_TRANSLATION_WITH_SUMMARY_TEXT_FORMAT
          : AUTO_TRANSLATION_TEXT_FORMAT;
        options.onSchemaPreparationCompleted?.();
        const params = {
          model: TRANSLATION_MODEL,
          store: false,
          reasoning: { effort: "none" },
          instructions,
          input: text,
          max_output_tokens: summaryEligible ? 2400 : 1200,
          text: responseTextFormat,
        } as const;
        options.onTranslationRequestStarted?.();
        options.onTranslationDispatchStarted?.();
        const request = options.signal
          ? client.responses.parse<typeof params, AutoTranslationOutput>(
              params,
              { signal: options.signal, ...(options.benchmark ? { maxRetries: 0 } : {}) },
            )
          : client.responses.parse<typeof params, AutoTranslationOutput>(
              params,
            );
        options.onTranslationDispatched?.();
        const response = await request;
        options.onTranslationCompleted?.();
        options.benchmark?.onResponse(response);
        if (process.env.NODE_ENV === "development") {
          console.info("[translator][auto translation debug]", {
            model: TRANSLATION_MODEL,
            mode: "auto",
            transcriptLength: text.length,
            openAiApiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
          });
        }
        const result = response.output_parsed;
        if (!isAutoTranslationOutput(result)) {
          throw new Error("Invalid automatic translation output");
        }
        if (process.env.NODE_ENV === "development") {
          console.info("[translator][auto translation result]", {
            sourceLanguage: result.sourceLanguage,
          });
        }
        return result;
      } catch (error) {
        options.signal?.throwIfAborted();
        if (process.env.NODE_ENV === "development") {
          console.error(
            "[translator][openai auto translation error]",
            getSafeOpenAIErrorDetails(error),
          );
        }
        throw error;
      }
    },

    async translate(text: string, direction: TranslationDirection) {
      try {
        options.signal?.throwIfAborted();
        options.onPromptPreparationStarted?.();
        const baseline = buildInterpreterPrompt(direction);
        const instructions = options.benchmark?.instructions(baseline) ??
          (baseline + clockFacts(extractClockTimes(text, direction.sourceLanguage)));
        options.onPromptPreparationCompleted?.();
        const params = {
          model: TRANSLATION_MODEL,
          store: false,
          reasoning: { effort: "none" },
          instructions,
          input: text,
          max_output_tokens: 1200,
        } as const;
        options.onTranslationRequestStarted?.();
        options.onTranslationDispatchStarted?.();
        const request = options.signal
          ? client.responses.create(params, { signal: options.signal, ...(options.benchmark ? { maxRetries: 0 } : {}) })
          : client.responses.create(params);
        options.onTranslationDispatched?.();
        const response = await request;
        options.onTranslationCompleted?.();
        options.benchmark?.onResponse(response);
        if (process.env.NODE_ENV === "development") {
          console.info("[translator][translation debug]", {
            model: TRANSLATION_MODEL,
            sourceLanguage: direction.sourceLanguage,
            targetLanguage: direction.targetLanguage,
            transcriptLength: text.length,
            openAiApiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
          });
        }
        return response.output_text;
      } catch (error) {
        options.signal?.throwIfAborted();
        if (process.env.NODE_ENV === "development") {
          console.info("[translator][translation debug]", {
            model: TRANSLATION_MODEL,
            sourceLanguage: direction.sourceLanguage,
            targetLanguage: direction.targetLanguage,
            transcriptLength: text.length,
            openAiApiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
          });
          console.error(
            "[translator][openai translation error]",
            getSafeOpenAIErrorDetails(error),
          );
        }
        throw error;
      }
    },

    async translateWithSummary(text: string, direction: TranslationDirection) {
      try {
        options.signal?.throwIfAborted();
        options.onPromptPreparationStarted?.();
        const baseline = buildInterpreterPrompt(direction, true);
        const instructions = options.benchmark?.instructions(baseline) ??
          (baseline + clockFacts(extractClockTimes(text, direction.sourceLanguage)));
        options.onPromptPreparationCompleted?.();
        options.onSchemaPreparationStarted?.();
        const params = {
          model: TRANSLATION_MODEL,
          store: false,
          reasoning: { effort: "none" },
          instructions,
          input: text,
          max_output_tokens: 2400,
          text: TRANSLATION_WITH_SUMMARY_TEXT_FORMAT,
        } as const;
        options.onSchemaPreparationCompleted?.();
        options.onTranslationRequestStarted?.();
        options.onTranslationDispatchStarted?.();
        const request = options.signal
          ? client.responses.parse<typeof params, StructuredTranslationOutput>(
              params,
              { signal: options.signal, ...(options.benchmark ? { maxRetries: 0 } : {}) },
            )
          : client.responses.parse<typeof params, StructuredTranslationOutput>(params);
        options.onTranslationDispatched?.();
        const response = await request;
        options.onTranslationCompleted?.();
        options.benchmark?.onResponse(response);
        const parsed = response.output_parsed as unknown;
        if (
          parsed &&
          typeof parsed === "object" &&
          typeof (parsed as Record<string, unknown>).translatedText === "string" &&
          ((parsed as Record<string, unknown>).translatedText as string).trim()
        ) {
          const value = parsed as Record<string, unknown>;
          return {
            translatedText: value.translatedText as string,
            essenceSummary:
              typeof value.essenceSummary === "string"
                ? value.essenceSummary
                : null,
          };
        }
        throw new Error("Invalid translation summary output");
      } catch (error) {
        options.signal?.throwIfAborted();
        if (process.env.NODE_ENV === "development") {
          console.error("[translator] translation with summary failed", {
            ...getSafeOpenAIErrorDetails(error),
            direction: `${direction.sourceLanguage}->${direction.targetLanguage}`,
            translationModel: TRANSLATION_MODEL,
            openAiApiKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
          });
        }
        throw error;
      }
    },
  };
}

export function createOpenAISpeechGateway(
  apiKey = process.env.OPENAI_API_KEY,
  options: {
    voice?: SpeechVoice;
    onInstructionPreparationStarted?: () => void;
    onInstructionPreparationCompleted?: () => void;
    onSpeechRequestStarted?: () => void;
  } = {},
): TranslatorSpeechGateway {
  if (!apiKey) {
    throw new TranslatorPipelineError(
      "configuration",
      "OPENAI_API_KEY is not configured",
    );
  }

  if (process.env.TRANSLATOR_TTS_DISABLED === "true") {
    throw new TranslatorPipelineError("configuration", "Speech is disabled");
  }

  return {
    async synthesize(text, language, speed, signal) {
      try {
        options.onInstructionPreparationStarted?.();
        const instructions = getSpeechInstructions(language);
        options.onInstructionPreparationCompleted?.();
        const voice = options.voice ?? "alloy";
        options.onSpeechRequestStarted?.();
        if (!legacySpeech) return synthesizeRealtime(apiKey, text, instructions, voice, speed, signal);
        const params = {
          model: SPEECH_MODEL,
          voice,
          input: text,
          instructions,
          response_format: "mp3",
          speed,
        } as const;
        return await getSharedOpenAiClient(apiKey).audio.speech.create(params, { signal, maxRetries: 0, timeout: 52_000 });
      } catch (error) {
        if (process.env.NODE_ENV === "development") {
          console.error(
            "[translator][openai speech error]",
            { category: "speech_failed" },
          );
        }
        throw error;
      }
    },
  };
}
