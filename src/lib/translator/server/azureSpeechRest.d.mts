export const azureRegion: "germanywestcentral";
export const azureFormat: "raw-24khz-16bit-mono-pcm";
export const voicesUrl: string;
export const azureVoices: {
  readonly sw: readonly ["sw-TZ-DaudiNeural", "sw-TZ-RehemaNeural"];
  readonly de: readonly ["de-DE-ConradNeural", "de-DE-KatjaNeural"];
};
export function azureSpeechSsml(text: string, language: "de" | "sw", voice: string, speed: number): string;
export function synthesizeAzure(options: {
  key: string; ssml: string; signal: AbortSignal; maxBytes?: number;
}, fetcher?: typeof fetch): Promise<{ pcm: Buffer; firstAudioMs: number; providerResponseReadyMs: number; reportedModel: null; usage: null }>;

export const azureMp3Formats: readonly ["audio-24khz-48kbitrate-mono-mp3", "audio-24khz-96kbitrate-mono-mp3"];
export type AzureAudioFormat = typeof azureFormat | typeof azureMp3Formats[number];
export function synthesizeAzureAudio(options: {
  key: string; ssml: string; signal: AbortSignal; maxBytes?: number; format: AzureAudioFormat;
}, fetcher?: typeof fetch): Promise<{ audio: Buffer; firstAudioMs: number; providerResponseReadyMs: number; reportedModel: null; usage: null }>;
