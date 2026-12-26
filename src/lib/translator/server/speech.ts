import type { TranslationLanguage } from "@/lib/translator/types";
import { TranslatorPipelineError } from "@/lib/translator/server/errors";

export const MAX_SPEECH_TEXT_LENGTH = 4_000;

export type TranslatorSpeechGateway = {
  synthesize: (
    text: string,
    language: TranslationLanguage,
    speed: number,
    signal?: AbortSignal,
  ) => Promise<Response>;
};

const SPEECH_INSTRUCTIONS = {
  sw: "Speak the supplied text verbatim in natural Tanzanian Kiswahili. Use a warm, calm, conversational delivery, clear articulation, natural stress, melodic intonation and appropriate pauses. Do not add, omit, translate or explain anything.",
  de: "Speak the supplied text verbatim in natural German. Use a warm, calm, conversational delivery, clear articulation, natural stress, melodic intonation and appropriate pauses. Do not add, omit, translate or explain anything.",
} as const;

export function getSpeechInstructions(language: TranslationLanguage) {
  return SPEECH_INSTRUCTIONS[language];
}

export async function generateTranslatorSpeech(
  text: string,
  language: TranslationLanguage,
  speed: number,
  gateway: TranslatorSpeechGateway,
  signal?: AbortSignal,
) {
  const startedAt = performance.now();
  let response: Response;

  try {
    response = await gateway.synthesize(text, language, speed, signal);
  } catch (error) {
    if (error instanceof TranslatorPipelineError) throw error;
    throw new TranslatorPipelineError(
      "speech_failed",
      "Speech generation failed",
    );
  }

  if (!response.body) {
    throw new TranslatorPipelineError(
      "speech_failed",
      "Speech generation returned empty audio",
    );
  }

  if (process.env.NODE_ENV === "development") {
    console.info("[translator] speech timing", {
      ttsUpstreamResponseHeadersMs: Math.round(performance.now() - startedAt),
    });
  }

  return response;
}
