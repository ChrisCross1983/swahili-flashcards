import { expect, it, vi } from "vitest";
import { wav, realtime } from "../realtimeAudio.mjs";
import { synthesizeRealtime } from "../realtimeSpeech";
import { joinSpeechWav, speechParts } from "../../speechParts";
import { loadSpeechPreferences } from "../../useSpeechPreferences";

vi.mock("../realtimeAudio.mjs", async importOriginal => ({
    ...await importOriginal<typeof import("../realtimeAudio.mjs")>(), realtime: vi.fn(),
}));
const result = { transcript: "Ndiyo.", pcm: Buffer.from([1, 2]), reportedModel: "resolved", firstAudioMs: 130, usage: null };

it("uses the selected voice, server speed and user signal, exposing only technical metadata", async () => {
    vi.mocked(realtime).mockResolvedValueOnce(result);
    const res = await synthesizeRealtime("test", "ndiyo", "Read verbatim", "marin", 0.85);
    expect(vi.mocked(realtime).mock.calls.at(-1)?.[0]).toMatchObject({ voice: "marin", speed: 0.85, model: "gpt-realtime-2.1-mini" });
    expect(res.headers.get("content-type")).toBe("audio/wav");
    expect(res.headers.get("X-Synthesis-Metadata")).not.toContain("Ndiyo");
    expect((await res.arrayBuffer()).byteLength).toBe(46);
});
it("discards truncated or embellished answers", async () => {
    vi.mocked(realtime).mockResolvedValueOnce({ ...result, transcript: "Ndiyo, karibu." });
    await expect(synthesizeRealtime("test", "ndiyo", "Read verbatim", "alloy", 1)).rejects.toThrow("transcript_mismatch");
});
it("retains the full long passage and assembles exactly one complete WAV", async () => {
    const text = "Kesho tutasafiri. ".repeat(210).trimEnd();
    const parts = speechParts(text);
    expect(parts.join(" ")).toBe(text);
    expect(parts.every(part => part.length <= 650)).toBe(true);
    const audio = await joinSpeechWav(parts.map(() => new Blob([wav(result.pcm)], { type: "audio/wav" })));
    expect(new DataView(await audio.arrayBuffer()).getUint32(40,true)).toBe(parts.length * 2);
});
it("restores explicit browser choices, including normal speed", () => {
    expect(loadSpeechPreferences({ getItem: k => k.endsWith("voice") ? "marin" : "1" }, "learner")).toEqual({ voice: "marin", speed: 1 });
    expect(loadSpeechPreferences({ getItem: () => null }, "learner")).toEqual({ voice: "alloy", speed: 0.85 });
});

it("does not persist an incomplete long response or retry a failed part", async () => {
    const { requestTranslatorSpeech } = await import("../../speechClient");
    const text = "Jana tulikwenda sokoni. ".repeat(80);
    let calls = 0;
    const fetcher = vi.fn<typeof fetch>(async (_, init) => {
        if (init?.method === "GET") return Response.json({});
        calls++;
        if (calls === 2) return Response.json({ code: "speech_failed" }, { status: 502 });
        expect(JSON.parse(String(init?.body))).toMatchObject({ language: "sw", speed: 0.85, voice: "marin" });
        return new Response(wav(result.pcm), { headers: { "Content-Type": "audio/wav" } });
    });
    await expect(requestTranslatorSpeech(text, "sw", 0.85, { voice: "marin", fetcher })).rejects.toThrow();
    expect(calls).toBe(2);
});
