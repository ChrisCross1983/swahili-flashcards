import { classicReleaseEnabled } from "../releaseProfile";
import {
  FALLBACK_TRANSCRIPTION_MODEL,
  PREVIEW_UPLOAD_TRANSCRIPTION_MODEL,
  PRIMARY_TRANSCRIPTION_MODEL,
} from "./models";
import type { TranslationRequestDirection } from "../types";

export type UploadSttPolicy =
  | { primary: typeof PRIMARY_TRANSCRIPTION_MODEL; alternative: typeof FALLBACK_TRANSCRIPTION_MODEL; timeoutMs: null }
  | { primary: typeof PREVIEW_UPLOAD_TRANSCRIPTION_MODEL; alternative: typeof PRIMARY_TRANSCRIPTION_MODEL; timeoutMs: number }
  | { primary: typeof PREVIEW_UPLOAD_TRANSCRIPTION_MODEL; alternative: null; timeoutMs: number };

export const DEFAULT_UPLOAD_STT_POLICY = {
  primary: PRIMARY_TRANSCRIPTION_MODEL,
  alternative: FALLBACK_TRANSCRIPTION_MODEL,
  timeoutMs: null,
} as const satisfies UploadSttPolicy;

const previewUploadSttPolicy = {
  primary: PREVIEW_UPLOAD_TRANSCRIPTION_MODEL,
  alternative: PRIMARY_TRANSCRIPTION_MODEL,
  timeoutMs: 25_000,
} as const satisfies UploadSttPolicy;

export function resolveUploadSttPolicy(
  env: Readonly<Record<string, string | undefined>> = process.env,
  sourceLanguage?: TranslationRequestDirection["sourceLanguage"],
): UploadSttPolicy {
  const profile = env.TRANSLATOR_STT_PREVIEW_PROFILE;
  if (classicReleaseEnabled(env) || (env.VERCEL === "1" && env.VERCEL_ENV === "preview" &&
    (profile === "gpt-transcribe-upload-consolidated" || profile === "gpt-transcribe-dual-speaker" || profile === "gpt-transcribe-dual-speaker-realtime"))) {
    return { primary: PREVIEW_UPLOAD_TRANSCRIPTION_MODEL, alternative: null, timeoutMs: 25_000 };
  }
  if (env.VERCEL === "1" && env.VERCEL_ENV === "preview" &&
    (profile === "gpt-transcribe-upload" ||
      (profile === "gpt-transcribe-upload-sw" && sourceLanguage === "sw"))) {
    return previewUploadSttPolicy;
  }
  return DEFAULT_UPLOAD_STT_POLICY;
}

export function dualSpeakerEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return classicReleaseEnabled(env) || (env.VERCEL === "1" && env.VERCEL_ENV === "preview" &&
    (env.TRANSLATOR_STT_PREVIEW_PROFILE === "gpt-transcribe-dual-speaker" ||
      env.TRANSLATOR_STT_PREVIEW_PROFILE === "gpt-transcribe-dual-speaker-realtime"));
}

/** Explicit per-turn WebRTC experiment; existing upload and Live profiles stay unchanged. */
export function directedRealtimePreviewEnabled(env: Readonly<Record<string, string | undefined>> = process.env) {
  return env.VERCEL === "1" && env.VERCEL_ENV === "preview" &&
    env.TRANSLATOR_STT_PREVIEW_PROFILE === "gpt-transcribe-dual-speaker-realtime";
}
