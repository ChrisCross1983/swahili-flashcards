import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, appendFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseEnv } from 'node:util';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const clips = [
    ['sw-daudi', 'sw', 'q5-azure-f0/96380922722091558e1097bd58f8ac593cb7a9f993b380768b493eacc7500946', '6e30e728ee42a740818b3f4a403f405c775d9c73d159bcf8ec6126ebea20e9a3'],
    ['de-price', 'de', 'q5-azure-de-f0/fc2eac0c32b524de7e09c15f18aa1ca3044198f6fa6a9d65e589f8ab413db2b4', 'ed966e6800a0bdf7ca4b125f1393e406b44092852b92a386322d7ddc143b77d9'],
    ['sw-rehema', 'sw', 'q5-azure-f0/7d98673903382914dd988114f4750a5a83b0ade5522ef8b7309dd21ac5f4426c', 'fea0b0ab1d31b2b117caba44c0b2327fdbcdbd9831b40a13971ae302ab8e754e'],
    ['de-date', 'de', 'q5-azure-de-f0/80b498bdcea1554ec25428715eb02eba70969b4220dabe7ef93582cb54381c42', '1372d8f52ba447f97ccd869713d0659dabadd427011167a8fa85293bee1e72ac'],
].map(([id, lang, path, hash]) => ({ id, lang, path: resolve('.tts-comparison', path + '.wav'), hash }));
function credential(body, lang) {
    const t = body.session?.audio?.input?.transcription;
    assert(typeof body.value === 'string' && body.value.length && Number.isFinite(body.expires_at) && body.expires_at > Date.now() / 1000);
    assert.equal(body.session?.type, 'transcription');
    assert.equal(t?.model, 'gpt-live-transcribe');
    assert.deepEqual(t?.languages, [lang]);
    return { clientSecret: body.value, expiresAt: body.expires_at, transcriptionModel: t.model, providerReportedTranscriptionModel: t.model, sourceLanguage: lang };
}
function upload(body) { assert(typeof body.text === 'string' && body.text.trim()); return body; }
const fixture = { value: 'fixture', expires_at: Date.now() / 1000 + 60, session: { type: 'transcription', audio: { input: { transcription: { model: 'gpt-live-transcribe', languages: ['sw'] } } } } };
assert.equal(credential(fixture, 'sw').sourceLanguage, 'sw');
assert.throws(() => credential(fixture, 'de'));
assert.throws(() => credential({ ...fixture, value: undefined }, 'sw'));
assert.throws(() => upload({ error: 'fixture' }));
assert.equal(upload({ text: 'Habari' }).text, 'Habari');
for (const c of clips) {
    const bytes = readFileSync(c.path);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), c.hash);
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
    c.duration = (bytes.length - 44) / 48000;
    assert(c.duration < 10);
}
const bundle = await build({ stdin: { contents: `import { RealtimeTranscriptionClientV2 } from './src/lib/translator/live/v2/realtimeTranscriptionClient.ts';
window.runClip = async (id, lang, dry) => {
    const context = new AudioContext();
    await context.resume();
    const data = await (await fetch('/audio/' + id)).arrayBuffer();
    const buffer = await context.decodeAudioData(data);
    const destination = context.createMediaStreamDestination();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(destination);
    const diagnostics = [];
    const started = performance.now();
    let audioStart = null, stop = null, first = null;
    let result = null;
    const client = new RealtimeTranscriptionClientV2({ onDelta: () => { }, onError: () => { }, onDiagnosticEvent: e => { diagnostics.push({ ...e, ms: performance.now() - started }); if (e.stage === 'precommit_delta_observed' && first === null)
            first = performance.now(); } }, lang);
    try {
        if (dry) {
            const t = performance.now();
            await new Promise(resolve => { source.onended = resolve; source.start(); });
            return { duration: buffer.duration, elapsed: performance.now() - t, nativePeer: typeof RTCPeerConnection === 'function' };
        }
        await Promise.race([client.connect(destination.stream, 1), new Promise((_, reject) => setTimeout(() => reject(Error('setup deadline')), 12000))]);
        const ready = performance.now();
        await client.setInputEnabled(true, 1);
        audioStart = performance.now();
        await new Promise(resolve => { source.onended = resolve; source.start(); });
        stop = performance.now();
        await new Promise(r => setTimeout(r, 150));
        await client.setInputEnabled(false);
        const commit = performance.now();
        const text = await client.finalizeTurn();
        const end = performance.now();
        result = { text, setupMs: ready - started, firstDeltaMs: first === null ? null : first - audioStart, preStopDelta: first !== null && first < stop, recordingMs: stop - audioStart, stopToFinalMs: end - stop, commitToFinalMs: end - commit, totalMs: end - started, evidence: client.getFinalizedItem(), diagnostics };
        return result;
    }
    finally {
        client.disconnect();
        destination.stream.getTracks().forEach(t => t.stop());
        await context.close();
    }
};
`, resolveDir: process.cwd(), sourcefile: 'q8b-browser.ts' }, bundle: true, write: false, platform: 'browser', define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_TRANSLATOR_TTS_MODE': '""' } });
const live = process.argv.includes('--live');
const env = parseEnv(readFileSync('.env.local', 'utf8'));
const key = env.Q7B_OPENAI_API_KEY;
assert(key && key !== env.OPENAI_API_KEY);
process.umask(0o077);
const dir = resolve('.translator-stt-benchmark/q8b1', new Date().toISOString().replaceAll(':', '-'));
mkdirSync(dir, { recursive: true });
let active = null, sessionCount = 0, uploadCount = 0;
const journal = (event) => appendFileSync(join(dir, 'journal.jsonl'), JSON.stringify({ at: new Date().toISOString(), clip: active?.id, ...event }) + '\n');
const server = createServer(async (req, res) => {
    try {
        if (req.url === '/') {
            res.setHeader('Content-Type', 'text/html');
            res.end('<script src="/bundle"></script>');
            return;
        }
        if (req.url === '/bundle') {
            res.setHeader('Content-Type', 'application/javascript');
            res.end(bundle.outputFiles[0].text);
            return;
        }
        if (req.url?.startsWith('/audio/')) {
            const c = clips.find(x => x.id === req.url.slice(7));
            assert(c);
            res.setHeader('Content-Type', 'audio/wav');
            res.end(readFileSync(c.path));
            return;
        }
        if (req.url === '/api/translator/live/v2/session' && req.method === 'POST') {
            assert(live && active);
            let raw = '';
            for await (const chunk of req)
                raw += chunk;
            const { sourceLanguage } = JSON.parse(raw);
            assert.equal(sourceLanguage, active.lang);
            assert(++sessionCount <= 4);
            const t = performance.now();
            const r = await fetch('https://api.openai.com/v1/realtime/client_secrets', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'OpenAI-Safety-Identifier': 'q8b1_synthetic_benchmark' }, body: JSON.stringify({ expires_after: { anchor: 'created_at', seconds: 60 }, session: { type: 'transcription', audio: { input: { noise_reduction: { type: 'far_field' }, transcription: { model: 'gpt-live-transcribe', languages: [sourceLanguage] }, turn_detection: null } } } }), signal: AbortSignal.timeout(10000) });
            const body = await r.text();
            writeFileSync(join(dir, active.id + '-credential.json'), body.replace(/"value"\s*:\s*"[^"]*"/g, '"value":"[REDACTED]"'));
            journal({ stage: 'credential', status: r.status, ms: performance.now() - t });
            if (!r.ok) {
                res.statusCode = r.status;
                res.end('{}');
                return;
            }
            const validated = credential(JSON.parse(body), sourceLanguage);
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(validated));
            return;
        }
        res.statusCode = 404;
        res.end();
    }
    catch (e) {
        journal({ stage: 'local_error', message: String(e.message).replace(/(?:ek|sk)[-_][\w-]+/g, '[REDACTED]') });
        res.statusCode = 500;
        res.end('{}');
    }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
let browser;
try {
    browser = await chromium.launch({ headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
    const page = await browser.newPage();
    await page.exposeBinding('journalEvent', (_, event) => journal(event));
    await page.addInitScript(() => { const Original = RTCPeerConnection; window.RTCPeerConnection = class extends Original {
        createDataChannel(...args) { const channel = super.createDataChannel(...args); channel.addEventListener('message', event => { void window.journalEvent({ stage: 'realtime_event', raw: event.data }); }); return channel; }
    }; const f = window.fetch.bind(window); window.fetch = async (...args) => { const r = await f(...args); if (String(args[0]).includes('api.openai.com/v1/realtime/calls'))
        await window.journalEvent({ stage: 'sdp_response', status: r.status, body: await r.clone().text() }); return r; }; });
    page.on('pageerror', e => journal({ stage: 'page_error', message: e.message }));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => typeof window.runClip === 'function', {}, { timeout: 10000 });
    if (!live) {
        const test = await page.evaluate(() => window.runClip('sw-daudi', 'sw', true));
        assert(test.nativePeer && test.elapsed >= 3500 && test.elapsed < 5000);
        console.log(JSON.stringify({ dryRun: 'PASS', test, calls: 0 }));
    }
    else {
        const rows = [];
        for (const [index, c] of clips.entries()) {
            active = c;
            for (const mode of index % 2 ? ['realtime', 'upload'] : ['upload', 'realtime']) {
                let result;
                try {
                    if (mode === 'upload') {
                        assert(++uploadCount <= 4);
                        const body = new FormData();
                        body.set('model', 'gpt-transcribe');
                        body.append('languages[]', c.lang);
                        body.set('file', new Blob([readFileSync(c.path)], { type: 'audio/wav' }), c.id + '.wav');
                        const t = performance.now();
                        const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body, signal: AbortSignal.timeout(30000) });
                        const raw = await r.text();
                        writeFileSync(join(dir, c.id + '-upload.json'), raw);
                        journal({ stage: 'upload', status: r.status, ms: performance.now() - t });
                        assert(r.ok, `upload HTTP ${r.status}`);
                        result = { ...upload(JSON.parse(raw)), requestMs: performance.now() - t };
                    }
                    else
                        result = await page.evaluate(({ id, lang }) => window.runClip(id, lang, false), c);
                    rows.push({ id: c.id, lang: c.lang, mode, ...result });
                    writeFileSync(join(dir, 'results.json'), JSON.stringify(rows, null, 2));
                    console.log(c.id, mode, 'completed');
                }
                catch (e) {
                    journal({ stage: 'turn_failed', mode, error: String(e.message).replace(/(?:ek|sk)[-_][\w-]+/g, '[REDACTED]') });
                    console.log(c.id, mode, 'failed; stopping');
                    throw e;
                }
            }
        }
    }
}
finally {
    await browser?.close();
    await new Promise(r => server.close(r));
    console.log('journal', dir, 'requests', sessionCount, uploadCount);
}
