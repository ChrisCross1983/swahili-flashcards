export interface ComparisonDiagnostics {
    phase?: string | null;
    eventType?: string | null;
    eventId?: string | null;
    providerCode?: string | null;
    providerType?: string | null;
    parameter?: string | null;
    closeCode?: number | null;
    handshakeStatus?: number | null;
    errorType?: string | null;
    bytesReceived?: number;
    firstAudioMs?: number;
    elapsedMs?: number;
}

export class ComparisonError extends Error {
    category: string;
    diagnostics: ComparisonDiagnostics;
    constructor(category: string, diagnostics?: ComparisonDiagnostics);
}
export function wav(pcm: Buffer, limit?: number): Buffer<ArrayBuffer>;
export function realtime(args: {
    model: string; key: string; text: string; instructions: string; speed: number; voice: string;
    signal: AbortSignal; maxBytes: number; maxTokens: number;
}): Promise<{ pcm: Buffer; reportedModel: string | null; firstAudioMs: number;
    transcript: string | null; usage: Record<string, unknown> | null }>;
