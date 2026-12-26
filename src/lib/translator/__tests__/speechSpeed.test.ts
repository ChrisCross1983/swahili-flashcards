import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPEECH_SPEED,
  formatSpeechSpeed,
  getSpeechCacheKey,
  isValidSpeechSpeed,
} from "@/lib/translator/speechSpeed";

describe("translator speech speed", () => {
  it("defaults to 0.85x speech", () => {
    expect(DEFAULT_SPEECH_SPEED).toBe(0.85);
    expect(formatSpeechSpeed(DEFAULT_SPEECH_SPEED)).toBe("0.85");
  });

  it("accepts only the product range from 0.8 to 1.2", () => {
    expect(isValidSpeechSpeed(0.8)).toBe(true);
    expect(isValidSpeechSpeed(1)).toBe(true);
    expect(isValidSpeechSpeed(1.2)).toBe(true);
    expect(isValidSpeechSpeed(0.79)).toBe(false);
    expect(isValidSpeechSpeed(1.21)).toBe(false);
    expect(isValidSpeechSpeed(Number.NaN)).toBe(false);
    expect(isValidSpeechSpeed("1")).toBe(false);
  });

  it("uses speed as part of the local audio cache key", () => {
    const entry = { id: "e", translatedText: "du", targetLanguage: "de" as const };
    const key = getSpeechCacheKey(entry, 1);
    expect(getSpeechCacheKey(entry, 1.15)).not.toBe(key);
    expect(getSpeechCacheKey(entry, 1, "marin")).not.toBe(key);
    expect(getSpeechCacheKey({ ...entry, targetLanguage: "sw" }, 1)).not.toBe(key);
    const preview = { de: "azure-synthesis-v1", sw: "openai-synthesis-v1" };
    expect(getSpeechCacheKey(entry, 1, "alloy", preview)).not.toBe(key);
    expect(getSpeechCacheKey(entry, 1, "alloy", { ...preview, de: "azure-other-voice-or-format" }))
      .not.toBe(getSpeechCacheKey(entry, 1, "alloy", preview));
  });
});
