import { describe, expect, it } from "vitest";
import { createTranslatorDiagnosticBundle, translatorDiagnosticBundleFilename } from "@/lib/translator/diagnosticBundle";

function archiveText(blob: Blob) {
  return blob.arrayBuffer().then((buffer) => new TextDecoder().decode(buffer));
}

describe("translator diagnostic ZIP", () => {
  it("always includes report.json and excludes audio without permission", async () => {
    const bundle = await createTranslatorDiagnosticBundle({
      report: {
        reportVersion: 5,
        reportId: "report-1",
        sessionId: "session-1",
        startedAt: "2026-09-03T10:00:00.000Z",
        turns: [],
      },
      includeAudio: false,
      audioFiles: [{ turnId: "unsafe/../turn", blob: new Blob(["audio"], { type: "audio/webm" }) }],
    });
    const text = await archiveText(bundle);
    expect(text).toContain("report.json");
    expect(text).toContain("manifest.json");
    expect(text).toContain('"bundleVersion": "5.2.7"');
    expect(text).toContain('"reportVersion": 5');
    expect(text).toContain('"sessionId": "session-1"');
    expect(text).toContain('"reportId": "report-1"');
    expect(text).toContain('"audioCount": 0');
    expect(text).not.toContain("audio/");
  });

  it("includes multiple audio files with safe names when explicitly allowed", async () => {
    const bundle = await createTranslatorDiagnosticBundle({
      report: {
        reportVersion: 5, reportId: "report", sessionId: "session",
        turns: ["turn-1", "turn/2", "turn?2"].map((turnId) => ({
          turnId, speechAudioEligibleForTurn: true, audioIncludedInDiagnosticBundle: true,
        })),
      },
      includeAudio: true,
      audioFiles: [
        {
          turnId: "turn-1", blob: new Blob(["one"], { type: "audio/webm" }),
          consentEligible: true, durationMs: 1_000, recognitionReviewStatus: "accepted",
        },
        {
          turnId: "turn/2", blob: new Blob(["two"], { type: "audio/ogg" }),
          consentEligible: true, durationMs: 2_000, recognitionReviewStatus: "corrected",
        },
        {
          turnId: "turn?2", blob: new Blob(["three"], { type: "audio/ogg" }),
          consentEligible: true,
        },
        {
          turnId: "turn-without-consent",
          blob: new Blob(["private"], { type: "audio/webm" }),
          consentEligible: false,
        },
      ],
    });
    const text = await archiveText(bundle);
    expect(text).toContain("audio/turn-1.webm");
    expect(text).toContain("audio/turn_2.ogg");
    expect(text).toContain("audio/turn_2-3.ogg");
    expect(text).toContain('"consentEligible": true');
    expect(text).toContain('"recognitionReviewStatus": "corrected"');
    expect(text).toContain('"audioIncludedTurnCount": 3');
    expect(text).toContain('"audioCount": 3');
    expect(text).toContain('"audioManifestConsistent": true');
    expect(text).toContain("7692c3ad3540bb803c020b3aee66cd8887123234ea0c6e7143c0add73ff431ed");
    expect(text).not.toContain("turn-without-consent");
    expect(text).not.toContain("private");
    expect(text).not.toContain("../");
  });

  it("omits a mismatched report snapshot and its audio", async () => {
    const text = await archiveText(await createTranslatorDiagnosticBundle({
      report: { sessionId: "foreign-session", reportId: "report", privateMarker: "unexpected content", turns: [] },
      identity: { sessionId: "expected-session", reportId: "report", snapshot: "previous" },
      includeAudio: true,
      audioFiles: [{ turnId: "a", blob: new Blob(["foreign audio"]), consentEligible: true }],
    }));
    expect(text).toContain('"audioManifestConsistent": false');
    expect(text).toContain("report_identity_mismatch");
    expect(text).not.toContain("unexpected content");
    expect(text).not.toContain("foreign audio");
  });

  it("flags mismatched payloads and an expected recording which is absent", async () => {
    const text = await archiveText(await createTranslatorDiagnosticBundle({
      report: {
        sessionId: "session", reportId: "report",
        turns: [{ turnId: "a", attemptId: "attempt", speechAudioEligibleForTurn: true, audioBlobAvailable: true }],
        processingAttempts: [{
          attemptId: "attempt", originalRecordingId: "recording-a", turnId: "a", sessionId: "session",
          transcription: { uploadPayload: { sizeBytes: 3, sha256: "wrong" } },
        }],
      },
      includeAudio: true,
      audioFiles: [{ turnId: "a", blob: new Blob(["abc"], { type: "audio/webm" }), consentEligible: true }],
    }));
    expect(text).toContain('"audioCount": 0');
    expect(text).toContain('"audioManifestConsistent": false');
    expect(text).toContain("audio_payload_mismatch");
    expect(text).toContain("expected_audio_missing");
    expect(text).toContain("missing_or_failed_validation");
  });

  it("drops unsupported audio before the browser copies its bytes", async () => {
    const blob = new Blob(["unsupported"], { type: "audio/flac" });
    blob.arrayBuffer = async () => { throw new Error("must not read"); };
    const text = await archiveText(await createTranslatorDiagnosticBundle({
      report: { sessionId: "s", reportId: "r", turns: [{ turnId: "t", speechAudioEligibleForTurn: true }] },
      includeAudio: true,
      audioFiles: [{ turnId: "t", blob, consentEligible: true }],
    }));
    expect(text).toContain("unsupported_audio_format");
    expect(text).toContain('"audioCount": 0');
  });

  it("uses the required local filename format", () => {
    expect(translatorDiagnosticBundleFilename(new Date(2026, 8, 2, 7, 5)))
      .toBe("translator-diagnostic-20260902-0705.zip");
  });
});
