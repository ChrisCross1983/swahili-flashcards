import { ComparisonError, realtime, wav } from "./realtimeAudio.mjs";
import { speechModel, type SpeechVoice } from "../speechConfig";

const maxBytes = 4_200_000;
const words = (text: string) => text.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

export async function synthesizeRealtime(key: string, text: string, instructions: string, voice: SpeechVoice, speed: number, signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(52_000);
    const started = performance.now();
    try {
        const audio = await realtime({ key, text, instructions, voice, speed, model: speechModel,
            signal: signal ? AbortSignal.any([signal, timeout]) : timeout, maxBytes, maxTokens: 4096 });
        if (!audio.transcript || words(text) !== words(audio.transcript)) throw new ComparisonError("transcript_mismatch");
        const bytes = wav(audio.pcm, maxBytes);
        const metadata = { ttsProvider: "openai", ttsRequestedModel: speechModel, ttsReportedModel: audio.reportedModel,
            ttsVoice: voice, ttsSpeed: speed, ttsFormat: "audio/wav", ttsAudioDurationMs: audio.pcm.length / 48,
            ttsAudioByteLength: bytes.length, ttsUsage: audio.usage, ttsGenerationMs: Math.round(performance.now()-started),
            ttsOpenAiTimeToFirstByteMs: audio.firstAudioMs };
        return new Response(bytes, { headers: { "Content-Type": "audio/wav", "X-Synthesis-Metadata": JSON.stringify(metadata) } });
    } catch (error) {
        const upstream = error instanceof ComparisonError ? error.diagnostics : {};
        console.warn("[translator] realtime speech failed", {
            phase: upstream.phase ?? "websocket",
            category: signal?.aborted ? "user_abort" : timeout.aborted ? "timeout" :
                error instanceof ComparisonError ? error.category : "transport",
            model: speechModel,
            ...(upstream.eventType ? { eventType: upstream.eventType } : {}),
            ...(upstream.eventId ? { eventId: upstream.eventId } : {}),
            ...(upstream.providerCode ? { providerCode: upstream.providerCode } : {}),
            ...(upstream.providerType ? { providerType: upstream.providerType } : {}),
            ...(upstream.parameter ? { parameter: upstream.parameter } : {}),
            ...(upstream.closeCode !== undefined ? { closeCode: upstream.closeCode } : {}),
            ...(upstream.handshakeStatus !== undefined ? { handshakeStatus: upstream.handshakeStatus } : {}),
            ...(upstream.errorType ? { errorType: upstream.errorType } : {}),
        });
        throw error;
    }
}
