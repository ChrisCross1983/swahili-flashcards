import { describe, expect, it } from "vitest";
import { projectTranslatorDiagnosticReport } from "../diagnosticExportPolicy";
import { createTranslatorDiagnosticBundle } from "../diagnosticBundle";

describe("diagnostic export privacy", () => {
  const raw = {
    reportId: "report", sessionId: "session", authorization: "secret",
    turns: [{
      turnId: "allowed", speechAudioEligibleForTurn: true, originalText: "private-source",
      providerDetectedLanguages: ["de", "sw", "private-source"],
      translatedText: "private-target", essenceSummary: "private-summary",
      speechSynthesis: { ttsProvider: "azure", ttsVoice: "sw-TZ-DaudiNeural", headers: { key: "secret" },
        ttsParts: [{ ttsProvider: "openai", ttsVoice: "alloy", text: "private-segment" }] },
      diagnosticEvents: [{ endpoint: "https://example.test?a=secret" }],
    }, { turnId: "blocked", originalText: "private-other", authoritativeTranscript: "private-live" }],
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
