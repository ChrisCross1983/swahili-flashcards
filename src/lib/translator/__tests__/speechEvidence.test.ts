import { describe, expect, it, vi } from "vitest";
import { createTranslatorDiagnosticBundle, MAX_DIAGNOSTIC_AUDIO_BYTES } from "../diagnosticBundle";
import { SpeechEvidenceJournal, observeSpeechPlayback } from "../speechEvidence";

describe("consented speech evidence", () => {
  const fixture = (provider: string, blob: Blob) => ({
    blob, diagnostics: { ttsModel: "test-model", ttsGenerationMs: 20, ttsProvider: provider,
      ttsVoice: provider === "azure" ? "de-DE-KatjaNeural" : "alloy" },
  });

  it.each(["azure", "openai"])("exports %s identity and detects changed bytes", async (provider) => {
    const journal = new SpeechEvidenceJournal();
    const emit = observeSpeechPlayback((event) => journal.record("t", "a", 0.95, event, MAX_DIAGNOSTIC_AUDIO_BYTES), false, 1)!;
    emit("requested");
    emit("generated", "asset", 1, undefined, fixture(provider, new Blob(["pcm"], { type: "audio/wav" })));
    emit("attached", "asset", 1);
    emit("ended", "asset", 1, { currentTime: 3, duration: 3 });
    emit("completed", "asset", 1);
    await vi.waitFor(() => expect(journal.snapshot(() => true)?.assets[0].sha256).toMatch(/^[a-f0-9]{64}$/));
    const input = {
      report: { sessionId: "s", reportId: "r", turns: [{ turnId: "t", speechAudioEligibleForTurn: true }],
        processingAttempts: [{ attemptId: "a", originalRecordingId: "original", turnId: "t", sessionId: "s" }] },
      includeAudio: true, audioFiles: [],
    };
    const speechEvidence = journal.snapshot(() => true)!;
    const archive = await createTranslatorDiagnosticBundle({ ...input, speechEvidence });
    const text = await archive.text();
    expect(text).toContain("tts/asset.wav");
    expect(text).toContain(`"provider": "${provider}"`);
    expect(text).toContain('"fullyLinkedCompletion": true');
    speechEvidence.assets[0] = { ...speechEvidence.assets[0], blob: new Blob(["corrupt"], { type: "audio/wav" }) };
    const corrupt = await createTranslatorDiagnosticBundle({ ...input, speechEvidence });
    expect(await corrupt.text()).toContain("tts_hash_mismatch");
    expect(await corrupt.text()).toContain('"fullyLinkedCompletion": false');

    const foreign = { ...speechEvidence, events: speechEvidence.events.map((event) =>
      ({ ...event, attemptId: "foreign" })) };
    const wrongTurn = await createTranslatorDiagnosticBundle({ ...input, speechEvidence: foreign });
    expect(await wrongTurn.text()).toContain("invalid_playback_association");
    expect(await wrongTurn.text()).not.toContain("tts/asset.wav");
  });

  it("exports MP3 evidence with browser duration rather than PCM byte arithmetic", async () => {
    const journal = new SpeechEvidenceJournal();
    const emit = observeSpeechPlayback((event) => journal.record("t", "a", 0.9, event, MAX_DIAGNOSTIC_AUDIO_BYTES), false, 1)!;
    emit("generated", "asset", 1, undefined, {
      ...fixture("azure", new Blob([new Uint8Array(6000)], { type: "audio/mpeg" })),
      diagnostics: { ttsModel: "azure", ttsGenerationMs: 10, ttsFormat: "audio-24khz-48kbitrate-mono-mp3" },
    });
    emit("attached", "asset", 1);
    emit("ended", "asset", 1, { currentTime: 1, duration: 1 });
    emit("completed", "asset", 1);
    await vi.waitFor(() => expect(journal.snapshot(() => true)?.assets[0].sha256).toMatch(/^[a-f0-9]{64}$/));
    const archive = await createTranslatorDiagnosticBundle({
      report: { sessionId: "s", reportId: "r", turns: [{ turnId: "t", speechAudioEligibleForTurn: true }],
        processingAttempts: [{ attemptId: "a", originalRecordingId: "original", turnId: "t", sessionId: "s" }] },
      includeAudio: true, audioFiles: [], speechEvidence: journal.snapshot(() => true),
    });
    const text = await archive.text();
    expect(text).toContain("tts/asset.mp3");
    expect(text).toContain('"durationSource": "browser_media"');
    expect(text).toContain('"durationMs": 1000');
    expect(text).toContain('"format": "audio-24khz-48kbitrate-mono-mp3"');
  });

  it("discards an in-flight hash after revocation and enforces limits", async () => {
    let now = 1000;
    let deliver: (value: ArrayBuffer) => void = () => {};
    const journal = new SpeechEvidenceJournal(() => now);
    const onHashReady = vi.fn();
    const blob = new Blob(["pcm"], { type: "audio/wav" });
    blob.arrayBuffer = () => new Promise((resolve) => { deliver = resolve; });
    const observe = observeSpeechPlayback((event) =>
      journal.record("t", "a", 1, event, MAX_DIAGNOSTIC_AUDIO_BYTES, () => true, onHashReady), false, 1)!;
    observe("generated", "asset", 1, undefined, fixture("azure", blob));
    journal.clear();
    deliver(new Uint8Array([1, 2]).buffer);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onHashReady).not.toHaveBeenCalled();
    expect(journal.snapshot(() => true)).toBeUndefined();
    const noBudget = observeSpeechPlayback((event) => journal.record("t", null, 1, event, 0), true, 1)!;
    noBudget("generated", "another", 1, undefined, fixture("openai", blob));
    expect(journal.snapshot(() => true)).toMatchObject({ assets: [], omittedFiles: 1 });
    now += 45 * 60_000;
    expect(journal.expire()).toBe(true);
    noBudget("attached", "another", 1);
    expect(journal.snapshot(() => true)).toBeUndefined();
  });
});
