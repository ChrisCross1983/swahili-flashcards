import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parseDiagnosticArchive, readBoundedFile, requireValid, sha256 } from "./translator-stt/import.mjs";
import { speechAudioEligibleForTurn } from "../src/lib/translator/turnConsent.ts";
import { createLocalReviewServer } from "./translator-tts/review.mjs";

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g,
  (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);

const audioTypes = { wav: "audio/wav", mp3: "audio/mpeg", m4a: "audio/mp4", webm: "audio/webm", ogg: "audio/ogg" };
const text = (value) => escapeHtml(value ?? "Nicht im Paket");
const eventLabels = {
  requested: "Versuch begonnen", generated: "Erzeugt", attached: "Quelle gesetzt", play_resolved: "play() erfüllt",
  playing: "Browser meldet Wiedergabe", paused: "Pausiert", resume_resolved: "Fortsetzung bestätigt",
  ended: "Browser meldet Segmentende", completed: "Browser meldet Abschluss", stopped: "Manuell gestoppt",
  aborted: "Abgebrochen", error: "Fehler",
};

export function makeDiagnosticReview(archive) {
  const { entries, manifest, turns, byTurn } = parseDiagnosticArchive(archive, { allowRecordedIssues: true });
  const members = new Map();
  const original = new Map();
  const filenames = new Set();
  for (const item of manifest.audio) {
    const turn = turns.get(item.turnId);
    const bytes = entries.get(item.filename);
    const linked = byTurn.get(item.turnId) ?? [];
    requireValid(item.consentEligible === true && turn?.audioIncludedInDiagnosticBundle === true &&
      turn.speechAudioEligibleForTurn === true && speechAudioEligibleForTurn(turn) && bytes &&
      /^audio\/[A-Za-z0-9_-]+\.(wav|mp3|m4a|webm|ogg)$/.test(item.filename) &&
      !filenames.has(item.filename) && !original.has(item.turnId) && item.sizeBytes === bytes.length &&
      sha256(bytes) === item.sha256 && linked.length && Array.isArray(item.attemptIds) &&
      item.attemptIds.length === linked.length && linked.every((attempt) =>
        item.attemptIds.includes(attempt.attemptId) && item.originalRecordingId === attempt.originalRecordingId &&
        (!attempt.transcription?.uploadPayload || attempt.transcription.uploadPayload.sha256 === item.sha256)),
    "diagnostic_review_original_integrity");
    filenames.add(item.filename);
    original.set(item.turnId, item);
  }
  const attach = ({ filename }) => {
    const route = "/" + filename;
    members.set(route, [audioTypes[filename.split(".").at(-1)], () => entries.get(filename)]);
    return `<audio controls preload="none" src="${escapeHtml(route)}"></audio>`;
  };
  const tts = manifest.tts;
  const body = [...turns.values()].filter((turn) => original.has(turn.turnId) ||
    tts?.coverage.some((row) => row.turnId === turn.turnId) ||
    tts?.events.some((row) => row.turnId === turn.turnId)).map((turn) => {
    const mic = original.get(turn.turnId);
    const speech = tts?.assets.filter((asset) => asset.turnId === turn.turnId) ?? [];
    const played = tts?.playback.filter((attempt) => attempt.turnId === turn.turnId) ?? [];
    const codes = tts?.issues.filter((issue) =>
      tts.events.some((event) => event.turnId === turn.turnId && event.assetId === issue.assetId)) ?? [];
    return `<article>
      <h2>Abschnitt ${escapeHtml(turn.turnId)}</h2>
      <h3>Mikrofonaufnahme</h3>${mic ? attach(mic) : "<p>Nicht im Paket</p>"}
      <h3>Erkanntes Transkript</h3><p>${text(turn.originalText)}</p>
      <h3>Übersetzter Zieltext</h3><p>${text(turn.translatedText)}</p>
      <h3>Erzeugte Sprachausgabe</h3>
      ${speech.map((asset) => `<div><p>${text(asset.provider)} · ${text(asset.voice)} · Tempo ${text(asset.speed)}
        · Segment ${text(asset.segment)} von ${text(asset.segmentCount)}</p>${attach(asset)}</div>`).join("") ||
        "<p>Keine gültige TTS-Datei im Paket</p>"}
      <h3>Wiedergabeversuche</h3>
      ${played.map((attempt) => `<details><summary>${attempt.fromCache ? "Cache-Wiedergabe" : "Wiedergabeversuch"} ·
        ${attempt.fullyLinkedCompletion ? "Browser-Abschluss vollständig zugeordnet" : "Kein vollständig zugeordneter Abschluss"}</summary>
        <ol>${tts.events.filter((event) => event.playbackId === attempt.playbackId).map((event) =>
          `<li>${text(eventLabels[event.kind])}${event.segment ? ` · Segment ${text(event.segment)}` : ""}
            ${event.position?.currentTime == null ? "" : ` · Position ${text(event.position.currentTime)} s`}</li>`).join("")}</ol></details>`).join("") ||
        "<p>Keine Player-Ereignisse im Paket</p>"}
      ${codes.length ? `<p>Unvollständige Evidenz · ${codes.map((issue) => text(issue.reason)).join(", ")}</p>` : ""}
    </article>`;
  }).join("");
  const html = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Lokale Audiodiagnose</title><style>body{font:1rem system-ui;max-width:56rem;padding:1rem;margin:auto}
    article{border-top:1px solid #999;padding-block:1rem}p,summary,li{overflow-wrap:anywhere}audio{width:min(100%,35rem)}
    h3{font-size:1rem;margin-bottom:.25rem}</style><main><h1>Lokale Audiodiagnose</h1>
    <p>Browser-Ereignisse dokumentieren den Player. Ob ein Mensch die Ausgabe gehört hat, bleibt offen.</p>
    ${manifest.audioManifestConsistent === false ? "<p>Das Paket meldet fehlende oder abgewiesene Originalaufnahmen.</p>" : ""}
    ${tts?.omittedFiles || tts?.omittedEvents ? "<p>Das Speicherlimit hat Teile der Evidenz ausgelassen.</p>" : ""}
    ${body || "<p>Dieses Paket enthält keine abspielbare Evidenz.</p>"}</main></html>`;
  members.set("/", ["text/html; charset=utf-8", () => html]);
  return createLocalReviewServer(members);
}

function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: { port: { type: "string", default: "4184" } } });
  requireValid(positionals.length === 1 && /^\d{4,5}$/.test(values.port) && Number(values.port) >= 1024 &&
    Number(values.port) <= 65535, "diagnostic_review_usage");
  const server = makeDiagnosticReview(readBoundedFile(positionals[0], 128 * 1024 * 1024));
  server.on("error", () => {
    console.error("Lokaler Diagnose-Review-Port nicht verfügbar.");
    process.exitCode = 1;
  });
  server.listen(Number(values.port), "127.0.0.1", () => console.log(`http://127.0.0.1:${values.port}/`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(); } catch {
    console.error("Lokaler Diagnose-Review konnte das ZIP nicht öffnen oder verifizieren.");
    process.exitCode = 1;
  }
}
