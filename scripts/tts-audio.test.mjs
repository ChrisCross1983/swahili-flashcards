import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { realtime, wav, checkedUsage } from "../src/lib/translator/server/realtimeAudio.mjs";

function fixture() {
    const socket = new EventEmitter(), sent = [], controller = new AbortController();
    let closed = 0;
    socket.terminate = () => { closed++; socket.emit("close"); };
    socket.send = json => sent.push(JSON.parse(json));
    const result = realtime({ model: "synthetic", key: "secret-fixture", text: "ndiyo", instructions: "read", speed: 0.8, voice: "marin", signal: controller.signal }, () => socket);
    const emit = (type, props = {}) => socket.emit("message", JSON.stringify({ type, ...props }));
    emit("session.created", { session: { model: "resolved-model" } });
    emit("session.updated");
    assert.equal(sent[0].session.audio.output.speed, 0.8);
    assert.equal(sent[0].session.audio.output.voice, "marin");
    assert.deepEqual(sent[0], {
        type: "session.update",
        session: { type: "realtime", instructions: "read",
            audio: { output: { voice: "marin", speed: 0.8, format: { type: "audio/pcm", rate: 24000 } } } },
    });
    assert.deepEqual(sent[1].response, {
        conversation: "none", output_modalities: ["audio"], max_output_tokens: 1024,
        input: [{ type: "message", role: "user", content: [{ type: "input_text", text: "ndiyo" }] }],
    });
    assert.equal(sent[1].response.input[0].content[0].text, "ndiyo");
    return { socket, result, emit, controller, closed: () => closed };
}
test("ordered deltas become a mono PCM WAV and the socket closes once", async () => {
    const f = fixture();
    for (const delta of ["AQI=", "AwQ="]) f.emit("response.output_audio.delta", { delta });
    f.emit("response.output_audio.done");
    f.emit("response.done", { response: { status: "completed", usage: { output_tokens: 4, extra: "secret-fixture" } } });
    const data = await f.result;
    const file = wav(data.pcm);
    assert.equal(file.readUInt32LE(24), 24000);
    assert.equal(file.readUInt32LE(40), 4);
    assert.deepEqual([...file.subarray(44)], [1,2,3,4]);
    assert.deepEqual(data.usage, { output_tokens: 4 });
    assert.equal(data.reportedModel, "resolved-model");
    assert.equal(f.closed(), 1);
});
test("reports provider error fields safely with the GA client event context", async () => {
    const f = fixture();
    f.emit("error", { event_id: "evt_123", error: {
        code: "invalid_event", type: "invalid_request_error", param: "response.max_output_tokens",
        message: "private text and credentials must not appear",
    } });
    await assert.rejects(f.result, error => {
        assert.equal(error.category, "provider_error");
        assert.deepEqual(error.diagnostics, {
            phase: "generating", eventType: "error", eventId: "evt_123",
            providerCode: "invalid_event", providerType: "invalid_request_error",
            parameter: "response.max_output_tokens",
        });
        assert.doesNotMatch(JSON.stringify(error.diagnostics), /private text|credentials/);
        return true;
    });
});
for (const scenario of ["empty", "truncated", "disconnect", "timeout", "api error"]) {
    test(scenario + " rejects safely and cleans up", async () => {
        const f = fixture();
        if (scenario === "timeout") f.controller.abort();
        if (scenario === "disconnect") f.socket.emit("close");
        if (scenario === "api error") f.emit("error", { error: { message: "secret-fixture" } });
        if (scenario === "truncated") f.emit("response.output_audio.delta", { delta: "AQI=" });
        if (scenario === "empty") f.emit("response.output_audio.done");
        f.emit("response.done", { response: { status: "completed" } });
        await assert.rejects(f.result, e => !e.message.includes("secret-fixture"));
        assert.equal(f.closed(), 1);
        assert.equal(f.socket.listenerCount("message"), 0);
    });
}
test("PCM requires complete samples, usage contains counters only", () => {
    assert.throws(() => wav(Buffer.alloc(1)));
    assert.throws(() => wav(Buffer.alloc(0)));
    assert.deepEqual(checkedUsage({ input_token_details: { text_tokens: 22, token: "secret" } }), { input_token_details: { text_tokens: 22 } });
});
