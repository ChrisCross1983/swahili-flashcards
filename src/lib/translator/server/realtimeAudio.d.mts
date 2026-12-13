export class ComparisonError extends Error {}
export function wav(pcm: Buffer, limit?: number): Buffer<ArrayBuffer>;
export function realtime(args: {
    model: string; key: string; text: string; instructions: string; speed: number; voice: string;
    signal: AbortSignal; maxBytes: number; maxTokens: number;
}): Promise<{ pcm: Buffer; reportedModel: string | null; firstAudioMs: number;
    transcript: string | null; usage: Record<string, unknown> | null }>;
