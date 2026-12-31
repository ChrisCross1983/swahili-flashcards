import { classicReleaseEnabled } from "../releaseProfile";
import { azureSpeechConfigured } from "./azureSpeech";
import { createHash } from "node:crypto";
import { legacySpeech, speechModel, speechProfile, type SpeechVoice } from "../speechConfig";
import type { TranslationLanguage } from "../types";
import { azureFormat, azureMp3Formats, azureRegion, azureVoices } from "./azureSpeechRest.mjs";

const azureModel = "azure-speech-standard-neural";

export function speechRouteProfile(language: TranslationLanguage, env = process.env) {
  const openai = { provider: "openai", model: speechModel, cacheProfile: speechProfile } as const;
  const release = classicReleaseEnabled(env);
  if (!release && (env.VERCEL_ENV !== "preview" || env.TRANSLATOR_AZURE_PREVIEW_ENABLED !== "true")) return openai;
  const provider = release ? "azure" : env[language === "de" ? "TRANSLATOR_TTS_PROVIDER_DE" : "TRANSLATOR_TTS_PROVIDER_SW"];
  if (!provider || provider === "openai") return openai;
  const allowed: readonly string[] = azureVoices[language];
  const previewVoices = language === "de"
    ? [env.TRANSLATOR_AZURE_VOICE_DE ?? azureVoices.de[0], env.TRANSLATOR_AZURE_VOICE_DE_ALT ?? azureVoices.de[1]]
    : [env.TRANSLATOR_AZURE_VOICE_SW ?? azureVoices.sw[0], env.TRANSLATOR_AZURE_VOICE_SW_ALT ?? azureVoices.sw[1]];
  const voices = release
    ? (language === "de" ? [azureVoices.de[1], azureVoices.de[0]] : azureVoices.sw)
    : previewVoices;
  const valid = !legacySpeech && provider === "azure" && voices.every((voice) => allowed.includes(voice)) &&
    (!release || (env.NEXT_PUBLIC_TRANSLATOR_TTS_MODE !== "legacy" && azureSpeechConfigured(env)));
  const requestedFormat = release ? env.TRANSLATOR_CLASSIC_AUDIO_FORMAT : env.TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT;
  // MP3 is the negotiated Classic default. WAV is an explicit operator rollback.
  const format = requestedFormat === azureFormat ? azureFormat
    : !release && requestedFormat === azureMp3Formats[1] ? azureMp3Formats[1] : azureMp3Formats[0];
  const cacheProfile = (format === azureFormat ? "" : "azure-mp3:") + createHash("sha256")
    .update(JSON.stringify([azureModel, azureRegion, format, "ssml-v1", language, voices]))
    .digest("hex");
  return { provider: "azure", model: azureModel, cacheProfile, valid, format,
    getVoice: (slot: SpeechVoice) => voices[slot === "marin" ? 1 : 0] } as const;
}

export function speechCacheProfiles() {
  const de = speechRouteProfile("de"), sw = speechRouteProfile("sw");
  // Only opaque cache identities cross into the preview player.
  if (de.provider === "openai" && sw.provider === "openai") return undefined;
  return { de: de.cacheProfile, sw: sw.cacheProfile };
}

export function speechModelConfiguration(): import("../speechSpeed").SpeechModelConfiguration {
  const de = speechRouteProfile("de"), sw = speechRouteProfile("sw");
  return { de: { provider: de.provider, model: de.model }, sw: { provider: sw.provider, model: sw.model } };
}
