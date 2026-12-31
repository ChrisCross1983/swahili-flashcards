import { afterEach, describe, expect, it, vi } from "vitest";
import { classicReleaseEnabled } from "../../releaseProfile";
import { dualSpeakerEnabled, directedRealtimePreviewEnabled, resolveUploadSttPolicy, DEFAULT_UPLOAD_STT_POLICY } from "../sttPolicy";
import { speechRouteProfile } from "../speechProvider";
import { TRANSLATION_MODEL } from "../models";

const production = {
  NODE_ENV: "test" as const,
  VERCEL: "1",
  VERCEL_ENV: "production",
  TRANSLATOR_CLASSIC_RELEASE_ENABLED: "true",
  TRANSLATOR_STT_PREVIEW_PROFILE: "gpt-transcribe-dual-speaker-realtime",
  AZURE_SPEECH_KEY: "synthetic-test-key-12345",
  AZURE_SPEECH_REGION: "germanywestcentral",
};

describe("explicit Classic production release", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("selects the fixed profile in both languages, independently of Preview settings", () => {
    expect(classicReleaseEnabled(production)).toBe(true);
    expect(dualSpeakerEnabled(production)).toBe(true);
    expect(directedRealtimePreviewEnabled(production)).toBe(false);
    expect(TRANSLATION_MODEL).toBe("gpt-5.6-terra");
    for (const language of ["de", "sw"] as const) {
      expect(resolveUploadSttPolicy(production, language)).toEqual({
        primary: "gpt-transcribe", alternative: null, timeoutMs: 25_000,
      });
      const profile = speechRouteProfile(language, {
        ...production, TRANSLATOR_TTS_PROVIDER_DE: "openai", TRANSLATOR_TTS_PROVIDER_SW: "openai",
      });
      expect(profile).toMatchObject({ provider: "azure", valid: true, format: "audio-24khz-48kbitrate-mono-mp3" });
      if (profile.provider !== "azure") throw new Error("unexpected speech provider");
      expect(profile.getVoice("alloy")).toBe(language === "de" ? "de-DE-KatjaNeural" : "sw-TZ-DaudiNeural");
    }
  });

  it("uses a distinct WAV rollback profile only when explicitly selected", () => {
    const mp3 = speechRouteProfile("de", production);
    const wav = speechRouteProfile("de", { ...production, TRANSLATOR_CLASSIC_AUDIO_FORMAT: "raw-24khz-16bit-mono-pcm" });
    expect(wav).toMatchObject({ provider: "azure", valid: true, format: "raw-24khz-16bit-mono-pcm" });
    expect(wav.cacheProfile).not.toBe(mp3.cacheProfile);
    expect(mp3.cacheProfile).toMatch(/^azure-mp3:/);
    expect(speechRouteProfile("de", { ...production, TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT: "raw-24khz-16bit-mono-pcm" }).cacheProfile).toBe(mp3.cacheProfile);
  });

  it.each([
    { TRANSLATOR_CLASSIC_RELEASE_ENABLED: undefined },
    { TRANSLATOR_CLASSIC_RELEASE_ENABLED: "false" },
    { TRANSLATOR_CLASSIC_RELEASE_ENABLED: "TRUE" },
    { VERCEL: undefined },
    { VERCEL_ENV: "development" },
  ])("retains the baseline without an exact production opt-in: %j", (override) => {
    const env = { ...production, ...override };
    expect(classicReleaseEnabled(env)).toBe(false);
    expect(dualSpeakerEnabled(env)).toBe(false);
    expect(resolveUploadSttPolicy(env, "de")).toEqual(DEFAULT_UPLOAD_STT_POLICY);
    expect(speechRouteProfile("de", env).provider).toBe("openai");
  });

  it("preserves the independently selected Preview profile", () => {
    const env = { ...production, VERCEL_ENV: "preview", TRANSLATOR_AZURE_PREVIEW_ENABLED: "true",
      TRANSLATOR_TTS_PROVIDER_DE: "azure", TRANSLATOR_AZURE_VOICE_DE: "de-DE-KatjaNeural" };
    expect(classicReleaseEnabled(env)).toBe(false);
    expect(directedRealtimePreviewEnabled(env)).toBe(true);
    expect(speechRouteProfile("de", env)).toMatchObject({ provider: "azure", valid: true });
  });

  it.each([
    { AZURE_SPEECH_KEY: undefined },
    { AZURE_SPEECH_KEY: "short" },
    { AZURE_SPEECH_REGION: undefined },
    { AZURE_SPEECH_REGION: "eastus" },
    { TRANSLATOR_TTS_DISABLED: "true" },
    { NEXT_PUBLIC_TRANSLATOR_TTS_MODE: "legacy" },
  ])("fails closed without switching the speech provider: %j", (override) => {
    for (const language of ["de", "sw"] as const) {
      expect(speechRouteProfile(language, { ...production, ...override })).toMatchObject({
        provider: "azure", valid: false,
      });
    }
  });

  it("forces experiment and segmentation build flags off only on activation", async () => {
    for (const [key, value] of Object.entries(production)) vi.stubEnv(key, value);
    vi.stubEnv("VERCEL_GIT_COMMIT_REF", "main");
    vi.stubEnv("NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_TRANSLATOR_INTERNAL_QA_ENABLED", "true");
    vi.resetModules();
    const config = (await import("../../../../../next.config")).default;
    expect(config.env).toMatchObject({
      NEXT_PUBLIC_TRANSLATOR_CLASSIC_RELEASE: "true",
      NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED: "false",
      NEXT_PUBLIC_CLASSIC_REALTIME_WEBKIT_ENABLED: "false",
      NEXT_PUBLIC_TRANSLATOR_INTERNAL_QA_ENABLED: "false",
      NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED: "false",
      NEXT_PUBLIC_TRANSLATOR_FIRST_SENTENCE_FAST_TTS: "false",
      NEXT_PUBLIC_TRANSLATOR_TTS_QA_ENABLED: "false",
    });
    vi.stubEnv("TRANSLATOR_CLASSIC_RELEASE_ENABLED", "false");
    vi.resetModules();
    const rollback = (await import("../../../../../next.config")).default;
    expect(rollback.env).toMatchObject({
      NEXT_PUBLIC_TRANSLATOR_CLASSIC_RELEASE: "false",
      NEXT_PUBLIC_TRANSLATOR_FIRST_SENTENCE_FAST_TTS: "true",
    });
    expect(rollback.env).not.toHaveProperty("NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED");
  });
});
