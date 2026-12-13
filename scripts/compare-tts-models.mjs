import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { parseArgs, parseEnv } from "node:util";
import { realtime, byteLimit, ComparisonError, wav } from "../src/lib/translator/server/realtimeAudio.mjs";

const { values } = parseArgs({ options: {
    voices: { type: "string" }, speed: { type: "string" }, cases: { type: "string" },
    instructions: { type: "string" }, reference: { type: "string" },
    live: { type: "boolean" }, speeds: { type: "boolean" },
    speech: { type: "string", default: "gpt-4o-mini-tts" },
    realtime: { type: "string", default: "gpt-realtime-2.1-mini" },
} });
const texts = [
    "ndiyo", "kitabu, vitabu, mtoto, watoto", "Habari za asubuhi. Tafadhali niletee maji ya kunywa.",
    "Jana tulikwenda sokoni kununua mboga na matunda. Kesho tutarudi tena kwa sababu tunahitaji chakula kwa ajili ya wageni wetu.",
    "Guten Morgen. Könnten Sie mir bitte sagen, wann das Auto fertig ist?",
    "Ramona anaishi Arusha. Bei ni shilingi laki saba. Tutakutana tarehe kumi na tano.",
];
const root = new URL("../.tts-comparison/", import.meta.url);
const reference = values.reference;
if (reference !== undefined && !/^run-[a-zA-Z0-9]+$/.test(reference)) throw Error("Referenzlauf ungültig");
const transports = reference ? ["realtime"] : ["speech", "realtime"];
const voices = (values.voices ?? "alloy").split(",");
const supported = "alloy ash ballad coral echo sage shimmer verse marin cedar".split(" ");
if (new Set(voices).size !== voices.length || voices.some(v => !supported.includes(v))) throw Error("Stimmen prüfen");
const speed = Number(values.speed ?? 1);
if (!(speed >= 0.25 && speed <= 1.5)) throw Error("Tempo außerhalb 0.25–1.5");
const ids = (values.cases ?? "1,2,3,4,5,6").split(",").map(Number);
if (new Set(ids).size !== ids.length || ids.some(id => !Number.isInteger(id) || !texts[id-1])) throw Error("Fallnummern prüfen");
const jobs = ids.flatMap(id => voices.map(voice => ({ text: texts[id-1], id, speed, voice })));
if (values.speeds) {
    if (values.voices || values.speed || values.cases || reference) throw Error("--speeds ist nur im Standardvergleich verfügbar");
    for (const speed of [0.8, 1.2]) jobs.push({ text: texts[2], id: 3, speed, voice: "alloy" });
}
if (jobs.length > 8) throw Error("Maximal acht Varianten pro Modell");
if (reference && speed === 1 && voices.includes("alloy")) throw Error("alloy bei Tempo 1 liegt als Referenz vor");
const rows = [];
if (reference) {
    const source = new URL(reference + "/", root);
    const report = JSON.parse(await readFile(new URL("report.json", source), "utf8"));
    for (const id of ids) for (const transport of ["speech", "realtime"]) {
        const name = transport + "-" + id + "-1.wav";
        const row = report.find(r => r.status === "OK" && r.id === id && r.text === texts[id-1] &&
            r.voice === "alloy" && r.speed === 1 && r.requestedModel === values[transport] && r.file === name && r.transport === transport);
        if (!row || (await stat(new URL(name, source))).size !== row.fileBytes) throw Error("Unvollständige Referenz: " + name);
        rows.push({ ...row, reused: true, file: "../" + reference + "/" + name });
    }
}
for (const model of [values.speech, values.realtime]) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,149}$/.test(model)) throw Error("Ungültige Modell-ID");
}
console.log({ speech: values.speech, realtime: values.realtime, generations: jobs.length * transports.length, referenceFiles: rows.length, voices, ids, speed,
    secondsPerRequest: 30, localAudioSecondsPerFile: 45, realtimeOutputTokensPerCase: 1024,
    cost: "Standardmodelle: Speech ca. $0.015/Audiominute; Realtime bis $0.02048 Ausgabetokens/Fall plus Eingabe. Kein verbindliches Dollar-Limit. Andere Modelle: Preis unbekannt." });
if (!values.live) process.exit(0);
let key = process.env.OPENAI_API_KEY;
if (!key) {
    try { key = parseEnv(await readFile(new URL("../.env.local", import.meta.url), "utf8")).OPENAI_API_KEY; }
    catch { /* missing local configuration */ }
}
if (!key) throw Error("OPENAI_API_KEY fehlt");
await mkdir(root, { recursive: true, mode: 0o700 });
const dir = await mkdtemp(new URL(reference ? "voice-" : "run-", root));
async function api(path, options) {
    const res = await fetch("https://api.openai.com/v1/" + path, { ...options, redirect: "error",
        headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" } });
    if (!res.ok) {
        await res.body?.cancel();
        throw new ComparisonError("http_" + res.status);
    }
    return res;
}
async function speech(args) {
    const start = performance.now();
    const res = await api("audio/speech", { method: "POST", signal: args.signal, body: JSON.stringify({
        model: args.model, voice: args.voice, speed: args.speed, input: args.text, instructions: args.instructions, response_format: "pcm",
    }) });
    let bytes = 0, firstAudioMs = null;
    const chunks = [];
    for await (const chunk of res.body) {
        if (!chunk.length) continue;
        firstAudioMs ??= Math.round(performance.now()-start);
        bytes += chunk.length;
        if (bytes > byteLimit) throw new ComparisonError("audio_limit");
        chunks.push(chunk);
    }
    return { pcm: Buffer.concat(chunks), firstAudioMs, reportedModel: res.headers.get("openai-model"), transcript: null, usage: null };
}
const reason = e => e instanceof ComparisonError ? e.message : e.name === "TimeoutError" ? "timeout" : "transport_or_file_error";
const normalize = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
for (const transport of transports) {
    const model = values[transport];
    let unavailable;
    try {
        const res = await api("models/" + encodeURIComponent(model), { signal: AbortSignal.timeout(10000) });
        if ((await res.json()).id !== model) throw new ComparisonError("model_id_mismatch");
    } catch (e) { unavailable = reason(e); }
    for (const job of jobs) {
        const start = performance.now();
        const row = { transport, requestedModel: model, ...job };
        rows.push(row);
        try {
            if (unavailable) throw new ComparisonError("preflight_" + unavailable);
            const instructions = values.instructions ?? ("Read the supplied text verbatim in " + (job.id === 5 ? "German" : "Tanzanian Kiswahili") +
                ". Speak clearly and naturally. No greeting, reply, commentary, explanation or translation.");
            row.instructions = instructions;
            const result = await (transport === "speech" ? speech : realtime)({ ...job, model, key, instructions, signal: AbortSignal.timeout(30000) });
            const generationMs = Math.round(performance.now()-start);
            const audio = wav(result.pcm);
            const seconds = result.pcm.length / 48000;
            const usage = result.usage;
            const file = transport + "-" + job.id + "-" + job.speed + (voices.length > 1 || job.voice !== "alloy" ? "-" + job.voice : "") + ".wav";
            await writeFile(dir + "/" + file, audio, { mode: 0o600 });
            const estimatedUsd = model === "gpt-4o-mini-tts" ? seconds / 60 * 0.015 :
                model === "gpt-realtime-2.1-mini" && usage?.output_token_details?.audio_tokens != null ?
                (usage.input_tokens * 0.60 + usage.output_token_details.audio_tokens * 20 +
                    (usage.output_tokens - usage.output_token_details.audio_tokens) * 2.40) / 1e6 : null;
            Object.assign(row, { status: "OK", file, format: "WAV PCM16 mono 24000 Hz", generationMs, seconds, fileBytes: audio.length,
                firstAudioMs: result.firstAudioMs, reportedModel: result.reportedModel, usage, estimatedUsd,
                transcript: result.transcript, transcriptCheck: result.transcript ? normalize(result.transcript) === normalize(job.text) ? "match" : "review_difference" : "unavailable" });
        } catch (e) { Object.assign(row, { status: "ERROR", reason: reason(e), elapsedMs: Math.round(performance.now()-start) }); process.exitCode = 1; }
        console.log(transport, job.id, job.speed, row.status, row.reason ?? "");
    }
}
await writeFile(dir + "/report.json", JSON.stringify(rows, null, 2), { mode: 0o600 });
const sections = ids.map(id => '<section><h2>Fall ' + id + '</h2><p>' + texts[id-1] + '</p>' +
    rows.filter(r => r.id === id).map(r => '<p>' + r.requestedModel + ' · ' + r.voice + ' · ' + r.speed +
        '×' + (r.reused ? ' (Referenz)' : '') + ' ' + (r.file ?
        '<audio controls preload="none" src="' + r.file + '"></audio>' : r.reason) + '</p>').join("") + '</section>');
await writeFile(dir + "/index.html", '<!doctype html><meta charset="utf-8"><title>TTS-Hörvergleich</title><h1>TTS-Hörvergleich</h1><p>Je Paar Wortlaut, Aussprache, Tempo und Vollständigkeit beurteilen.</p>' + sections.join(""), { mode: 0o600 });
console.log(dir + "/index.html");
