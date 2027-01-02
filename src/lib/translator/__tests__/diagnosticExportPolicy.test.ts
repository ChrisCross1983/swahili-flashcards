import { describe, expect, it } from "vitest";
import { projectTranslatorDiagnosticReport } from "../diagnosticExportPolicy";
import { createTranslatorDiagnosticBundle } from "../diagnosticBundle";

describe("diagnostic export privacy", () => {
  const raw = {
    reportId: "report", sessionId: "session", authorization: "secret",
    turns: [{
      turnId: "allowed", speechAudioEligibleForTurn: true, originalText: "private-source",
      providerDetectedLanguages: ["de", "sw", "private-source"],
      autoLanguageDecision: "provider_conflict",
      translatedText: "private-target", essenceSummary: "private-summary",
      speechSynthesis: { ttsProvider: "azure", ttsVoice: "sw-TZ-DaudiNeural", headers: { key: "secret" },
        ttsParts: [{ ttsProvider: "openai", ttsVoice: "alloy", text: "private-segment" }] },
      diagnosticEvents: [{ endpoint: "https://example.test?a=secret" }],
    }, { turnId: "blocked", originalText: "private-other", authoritativeTranscript: "private-live", autoLanguageDecision: "private-source" }],
    processingAttempts: [{ turnId: "allowed", attemptId: "attempt", transcription: {
      uploadPayload: { sha256: "hash", scope: "file_given_to_gateway" }, secret: "HDR",
    } }],
  };

  it("keeps selected provider provenance without text, hashes, URLs or secrets in a technical report", () => {
    const report = projectTranslatorDiagnosticReport(raw);
    const json = JSON.stringify(report);
    expect(json).not.toMatch(/private-|secret|HDR|hash|https:/);
    expect(report.turns[0].speechSynthesis).toMatchObject({ ttsProvider: "azure", ttsVoice: "sw-TZ-DaudiNeural" });
    expect(report.turns[0].speechAudioEligibleForTurn).toBe(false);
    expect(report.turns[0].providerDetectedLanguages).toEqual(["de", "sw"]);
    expect(report.turns[0].autoLanguageDecision).toBe("provider_conflict");
    expect(report.turns[1].autoLanguageDecision).toBeUndefined();
  });

  it("exports time integrity and review timing without conversation content", () => {
    const report = projectTranslatorDiagnosticReport({ turns: [
      { turnId: "one", timeIntegrityStatus: "unresolved_conflict", timeIntegrityCheckMs: 0.1,
        timeIntegrityDecisionMs: 2000, timeIntegrityReviewDecision: "cancelled", recoveryAudioRetained: true, ttsModel: null, ttsSkipReason: "time_integrity_review", originalText: "private-source" },
      { turnId: "two", timeIntegrityStatus: "private-source" },
    ] });
    expect(report.turns[0]).toMatchObject({ timeIntegrityStatus: "unresolved_conflict", timeIntegrityCheckMs: 0.1,
      timeIntegrityDecisionMs: 2000, timeIntegrityReviewDecision: "cancelled", recoveryAudioRetained: true, ttsModel: null, ttsSkipReason: "time_integrity_review" });
    expect(JSON.stringify(report)).not.toContain("private-source");
  });

  it("exports directed realtime timing and hint without exposing credentials or transcript fields", () => {
    const report = projectTranslatorDiagnosticReport({
      connectionAttempts: [{reason: "directed_recording_start", totalSetupMs: 500, clientSecret: "private-secret", sdp: "private-sdp"}],
      turns: [{turnId: "one", realtimeSetupMs: 500, realtimeFirstDeltaObserved: true, firstTranscriptDeltaAt: "2026-12-28T06:00:00.000Z"}],
      processingAttempts: [{transcription: {realtimeCommit: {itemId: "item", requestedLanguageHint: "sw", transcript: "private-transcript",
        clientTiming: {commitSentAt: "2026-12-28T06:00:01.000Z", secret: "private-key"}}}}],
    });
    expect(report.connectionAttempts[0]).toEqual({reason:"directed_recording_start",totalSetupMs:500});
    expect(report.turns[0]).toMatchObject({realtimeSetupMs:500,realtimeFirstDeltaObserved:true});
    expect(report.processingAttempts[0].transcription?.realtimeCommit).toMatchObject({requestedLanguageHint:"sw",clientTiming:{commitSentAt:"2026-12-28T06:00:01.000Z"}});
    expect(JSON.stringify(report)).not.toContain("private-");
  });

  it("exports only whitelisted system and human timing fields", () => {
    const report = projectTranslatorDiagnosticReport({classicLatency:{normalSystemPostStop:{count:1,median:4000,secret:"private"}, userDecision:{count:1,median:2000},failedTurns:0},turns:[{turnId:"one",systemStopToPlaybackMs:4000,userDecisionMs:2000,processingKind:"normal",originalText:"private"}]});
    expect(report.classicLatency).toMatchObject({normalSystemPostStop:{count:1,median:4000},userDecision:{count:1,median:2000},failedTurns:0});
    expect(report.turns[0]).toMatchObject({systemStopToPlaybackMs:4000,userDecisionMs:2000,processingKind:"normal"});
    expect(JSON.stringify(report)).not.toContain("private");
  });

  it("exports failure timing and partial bytes without arbitrary content", () => {
    const failure = { phase: "download", bytesReceived: 128, expectedBytes: 256, headersMs: 200,
      providerReadyMs: 100, secret: "private-audio", text: "private-translation" };
    const report = projectTranslatorDiagnosticReport({ turns: [{ turnId: "one", ttsFailureDiagnostics: failure }] });
    expect(report.turns[0]).toMatchObject({ ttsFailureDiagnostics: {
      phase: "download", bytesReceived: 128, expectedBytes: 256, headersMs: 200, providerReadyMs: 100,
    } });
    expect(JSON.stringify(report)).not.toContain("private-");
  });

  it("adds text and upload hash only for selected evidence", () => {
    const json = JSON.stringify(projectTranslatorDiagnosticReport(raw, new Set(["allowed"])));
    expect(json).toContain("private-source");
    expect(json).toContain("private-target");
    expect(json).toContain("hash");
    expect(json).not.toMatch(/private-(other|summary|segment|live)|secret/);
  });

  it("cancels an archive when consent changes during an asynchronous audio read", async () => {
    let allowed = true;
    const audio = new Blob(["voice"], { type: "audio/webm" });
    const read = audio.arrayBuffer.bind(audio);
    audio.arrayBuffer = async () => {
      allowed = false;
      return read();
    };
    await expect(createTranslatorDiagnosticBundle({
      report: projectTranslatorDiagnosticReport(raw, new Set(["allowed"])),
      includeAudio: true, audioFiles: [{ turnId: "allowed", blob: audio, consentEligible: true }],
      isCurrent: () => allowed,
    })).rejects.toThrow("diagnostic_export_revoked");
  });
});
