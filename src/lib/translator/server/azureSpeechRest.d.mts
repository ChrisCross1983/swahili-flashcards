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
