import type { NextConfig } from "next";
import { classicReleaseEnabled } from "./src/lib/translator/releaseProfile";
import packageJson from "./package.json";

const release = classicReleaseEnabled();

const nextConfig: NextConfig = {
  serverExternalPackages: ["ws"],
  // Only non-secret deployment metadata is copied into the client build. This
  // keeps translator reports truthful without exposing service credentials.
  env: {
    NEXT_PUBLIC_TRANSLATOR_CLASSIC_RELEASE: release ? "true" : "false",
    ...(release ? {
      NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED: "false",
      NEXT_PUBLIC_CLASSIC_REALTIME_WEBKIT_ENABLED: "false",
      NEXT_PUBLIC_TRANSLATOR_INTERNAL_QA_ENABLED: "false",
      NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED: "false",
    } : {}),
    NEXT_PUBLIC_APP_VERSION:
      process.env.NEXT_PUBLIC_APP_VERSION ?? packageJson.version,
    NEXT_PUBLIC_VERCEL_ENV:
      process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV,
    NEXT_PUBLIC_VERCEL_DEPLOYMENT_ID:
      process.env.NEXT_PUBLIC_VERCEL_DEPLOYMENT_ID ??
      process.env.VERCEL_DEPLOYMENT_ID,
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA:
      process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA ??
      process.env.VERCEL_GIT_COMMIT_SHA,
    // The qualified fast path is enabled on production main. The spike preview
    // remains available for comparison; unrelated previews and local builds stay off.
    NEXT_PUBLIC_TRANSLATOR_FIRST_SENTENCE_FAST_TTS:
      !release && ((process.env.VERCEL_ENV === "production" &&
        process.env.VERCEL_GIT_COMMIT_REF === "main") ||
      (process.env.VERCEL_ENV === "preview" &&
        ["spike/first-sentence-fast-tts", "ap-01.3/tts-feasibility"].includes(process.env.VERCEL_GIT_COMMIT_REF ?? "")))
        ? "true"
        : "false",
    NEXT_PUBLIC_TRANSLATOR_TTS_QA_ENABLED:
      process.env.VERCEL_ENV === "preview" &&
      process.env.VERCEL_GIT_COMMIT_REF === "spike/first-sentence-fast-tts"
        ? "true"
        : "false",
  },
};

export default nextConfig;
