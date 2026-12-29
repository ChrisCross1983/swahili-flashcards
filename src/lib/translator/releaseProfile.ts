// Production activation is independent of all Preview experiment flags.
// Use the same selector at build time and at server request time.
export function classicReleaseEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env,
): boolean {
  return env.VERCEL === "1" && env.VERCEL_ENV === "production" &&
    env.TRANSLATOR_CLASSIC_RELEASE_ENABLED === "true";
}
