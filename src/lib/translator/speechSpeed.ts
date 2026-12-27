import { speechProfile, type SpeechVoice } from "./speechConfig";
import type { TranslationEntry } from "./types";

export const DEFAULT_SPEECH_SPEED = 0.85;
export const MIN_SPEECH_SPEED = 0.8;
export const MAX_SPEECH_SPEED = 1.2;
export const SPEECH_SPEED_STEP = 0.05;

export function isValidSpeechSpeed(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= MIN_SPEECH_SPEED &&
    value <= MAX_SPEECH_SPEED
  );
}

export type SpeechModelConfiguration = Readonly<Record<"de" | "sw", { provider: string; model: string }>>;

export type SpeechCacheProfiles = Readonly<Record<"de" | "sw", string>>;

export function getSpeechCacheKey(entry: Pick<TranslationEntry, "id" | "translatedText" | "targetLanguage">, speed: number, voice: SpeechVoice = "alloy", profiles?: SpeechCacheProfiles) {
  return JSON.stringify([profiles?.[entry.targetLanguage] ?? speechProfile, voice, speed, entry.targetLanguage, entry.id, entry.translatedText]);
}

export function formatSpeechSpeed(speed: number) {
  return speed.toFixed(2).replace(/0$/, "");
}
