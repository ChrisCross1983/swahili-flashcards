// Deployment-scoped so cached browser assets and the server select the same profile.
export const legacySpeech = process.env.NEXT_PUBLIC_TRANSLATOR_TTS_MODE === "legacy";
export const speechModel = legacySpeech ? "gpt-4o-mini-tts" : "gpt-realtime-2.1-mini";
export const speechProfile = "openai:" + speechModel + ":verbatim-v1";
export type SpeechVoice = "alloy" | "marin";
export const isSpeechVoice = (value: unknown): value is SpeechVoice => value === "alloy" || value === "marin";
