import WebSocket from "ws";

export const byteLimit = 48000 * 45;
export class ComparisonError extends Error {
    constructor(category, diagnostics = {}) {
        super(category);
        this.category = category;
        this.diagnostics = diagnostics;
    }
}

function safeEventId(value) {
    return typeof value === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(value) ? value : null;
}

export function wav(pcm, limit = byteLimit) {
    if (!pcm.length || pcm.length % 2 || pcm.length > limit) throw new ComparisonError("invalid_pcm");
    const header = Buffer.alloc(44);
    header.write("RIFF"); header.writeUInt32LE(pcm.length + 36, 4);
    header.write("WAVEfmt ", 8); header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(24000, 24); header.writeUInt32LE(48000, 28);
    header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
    header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
    return Buffer.concat([header, pcm]);
}

export function checkedUsage(value) {
    if (!value || typeof value !== "object") return null;
    const out = {};
    for (const [k,v] of Object.entries(value)) {
        if (/^(total|input|output|text|audio|cached|reasoning|image)_tokens$/.test(k) && Number.isSafeInteger(v) && v >= 0) out[k] = v;
        if (["input_token_details","output_token_details","cached_tokens_details"].includes(k)) out[k] = checkedUsage(v);
    }
    return out;
}

export function realtime({ model, key, text, instructions, speed, maxBytes = byteLimit, maxTokens = 1024, voice = "alloy", signal }, connect = (url, opts) => new WebSocket(url, opts)) {
    signal.throwIfAborted();
    const start = performance.now();
    return new Promise((resolve, reject) => {
        const ws = connect("wss://api.openai.com/v1/realtime?model=" + encodeURIComponent(model), {
            headers: { Authorization: "Bearer " + key }, maxPayload: byteLimit * 2, perMessageDeflate: false,
        });
        let reportedModel = null, firstAudioMs = null, transcript = null, bytes = 0, phase = "created", audioDone = false;
        const chunks = [];
        const send = event => ws.send(JSON.stringify(event));
        let lastEventType = null, lastEventId = null;
        const finish = (error, result) => {
            if (phase === "closed") return;
            phase = "closed";
            signal.removeEventListener("abort", abort);
            ws.off("message", message);
            ws.terminate();
            if (error) reject(new ComparisonError(error, result)); else resolve(result);
        };
        const abort = () => finish("timeout_or_abort");
        const message = raw => {
            let e;
            try {
                e = JSON.parse(raw);
            } catch {
                return finish("invalid_json_event", { phase, eventType: null, eventId: null });
            }
            lastEventType = typeof e?.type === "string" ? e.type : null;
            lastEventId = safeEventId(e?.event_id);
            try {
                if (e.type === "error") {
                    return finish("provider_error", {
                        phase, eventType: lastEventType, eventId: lastEventId,
                        providerCode: typeof e.error?.code === "string" ? e.error.code.slice(0, 80) : null,
                        providerType: typeof e.error?.type === "string" ? e.error.type.slice(0, 80) : null,
                        parameter: typeof e.error?.param === "string" ? e.error.param.slice(0, 80) : null,
                    });
                }
                if (phase === "created" && e.type === "session.created") {
                    reportedModel = e.session.model ?? null;
                    phase = "updated";
                    send({ type: "session.update", session: { type: "realtime", instructions,
                        audio: { output: { voice, speed, format: { type: "audio/pcm", rate: 24000 } } } } });
                } else if (phase === "updated" && e.type === "session.updated") {
                    phase = "generating";
                    send({ type: "response.create", response: { conversation: "none", output_modalities: ["audio"],
                        max_output_tokens: maxTokens, input: [{ type: "message", role: "user", content: [{ type: "input_text", text }] }] } });
                } else if (phase === "generating") {
                    if (e.type === "response.output_audio.delta") {
                        if (audioDone || typeof e.delta !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(e.delta)) return finish("invalid_delta");
                        const chunk = Buffer.from(e.delta, "base64");
                        if (!chunk.length || chunk.toString("base64") !== e.delta) return finish("invalid_delta");
                        firstAudioMs ??= Math.round(performance.now()-start);
                        bytes += chunk.length;
                        if (bytes > maxBytes) return finish("audio_limit");
                        chunks.push(chunk);
                    } else if (e.type === "response.output_audio.done") audioDone = true;
                    else if (e.type === "response.output_audio_transcript.done") transcript = e.transcript;
                    else if (e.type === "response.done") {
                        if (!audioDone || e.response.status !== "completed" || !bytes) return finish("incomplete_audio");
                        finish(null, { pcm: Buffer.concat(chunks), reportedModel, firstAudioMs, transcript, usage: checkedUsage(e.response.usage) });
                    }
                }
            } catch (error) {
                finish("event_handler_error", {
                    phase, eventType: lastEventType, eventId: lastEventId,
                    errorType: error instanceof Error ? error.name : "UnknownError",
                });
            }
        };
        ws.on("message", message);
        ws.on("error", error => finish("websocket_error", {
            phase, eventType: lastEventType, eventId: lastEventId,
            errorType: error instanceof Error ? error.name : "UnknownError",
            handshakeStatus: Number.isInteger(ws._req?.res?.statusCode) ? ws._req.res.statusCode : null,
        }));
        ws.once("close", (code) => finish("connection_closed", { phase, closeCode: code }));
        signal.addEventListener("abort", abort, { once: true });
    });
}
