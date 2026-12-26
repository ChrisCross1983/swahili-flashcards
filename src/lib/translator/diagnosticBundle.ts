import type { TranslatorAudioQualityMetrics } from "./audioQuality";

export type DiagnosticAudioFile = {
  turnId: string;
  blob: Blob;
  consentEligible?: boolean;
  durationMs?: number | null;
  recognitionReviewStatus?: "unreviewed" | "accepted" | "corrected" | null;
  audioQualityMetrics?: TranslatorAudioQualityMetrics;
};

const encoder = new TextEncoder();
export const MAX_DIAGNOSTIC_AUDIO_BYTES = 16 * 1024 * 1024;
export const DIAGNOSTIC_EXPORT_CONFIRMATION =
  "Dieses ZIP kann Gesprächsinhalte und Originalaufnahmen enthalten. Es wird auf dieses Gerät heruntergeladen. Möchtest du es exportieren?";

function safeTurnId(value: string) {
  return value.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 100) || "turn";
}

function extensionForMimeType(type: string) {
  const mime = type.toLowerCase().split(";", 1)[0].trim();
  if (mime === "audio/ogg") return "ogg";
  if (["audio/mp4", "audio/m4a", "audio/x-m4a"].includes(mime)) return "m4a";
  if (["audio/mpeg", "audio/mp3"].includes(mime)) return "mp3";
  if (["audio/wav", "audio/wave", "audio/x-wav"].includes(mime)) return "wav";
  return mime === "audio/webm" ? "webm" : null;
}

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function view(size: number) {
  return new DataView(new ArrayBuffer(size));
}

function bytesOf(dataView: DataView<ArrayBuffer>) {
  return new Uint8Array(dataView.buffer);
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

async function hashAudio(bytes: ArrayBuffer) {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const hash = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  } catch {
    return null;
  }
}

export async function createTranslatorDiagnosticBundle(input: {
  report: unknown;
  audioFiles: DiagnosticAudioFile[];
  includeAudio: boolean;
  identity?: { sessionId: string; reportId: string; snapshot: "current" | "previous"; turnCount?: number };
  exportedAt?: string;
  isCurrent?: () => boolean;
}) {
  const assertCurrent = () => {
    if (input.isCurrent?.() === false) throw new Error("diagnostic_export_revoked");
  };
  assertCurrent();
  const metadata = record(input.report);
  const errors = new Set<string>();
  const validIdentity = typeof metadata.sessionId === "string" && metadata.sessionId !== "" &&
    typeof metadata.reportId === "string" && metadata.reportId !== "" &&
    (!input.identity || (input.identity.sessionId === metadata.sessionId &&
      input.identity.reportId === metadata.reportId));
  if (!validIdentity) errors.add("report_identity_mismatch");
  const turns = validIdentity && Array.isArray(metadata.turns) ? metadata.turns.map(record) : [];
  if (validIdentity && (!Array.isArray(metadata.turns) ||
    (input.identity?.turnCount !== undefined && input.identity.turnCount !== turns.length))) {
    errors.add("report_turn_count_mismatch");
  }
  const attempts = validIdentity && Array.isArray(metadata.processingAttempts)
    ? metadata.processingAttempts.map(record) : [];
  const turnsById = new Map<string, Record<string, unknown>[]>();
  for (const turn of turns) {
    if (typeof turn.turnId !== "string" || !turn.turnId) {
      errors.add("missing_turn_id");
      continue;
    }
    const group = turnsById.get(turn.turnId) ?? [];
    group.push(turn);
    turnsById.set(turn.turnId, group);
  }
  const attemptIds = new Set<string>();
  const attemptsByTurn = new Map<string, Record<string, unknown>[]>();
  for (const attempt of attempts) {
    if (typeof attempt.attemptId !== "string" || attemptIds.has(attempt.attemptId) ||
      attempt.sessionId !== metadata.sessionId || typeof attempt.turnId !== "string" ||
      !turnsById.has(attempt.turnId) || typeof attempt.originalRecordingId !== "string") {
      errors.add("invalid_attempt_identity");
      continue;
    }
    attemptIds.add(attempt.attemptId);
    const group = attemptsByTurn.get(attempt.turnId) ?? [];
    group.push(attempt);
    attemptsByTurn.set(attempt.turnId, group);
  }
  for (const turn of turns) {
    if (turn.attemptId != null && !attemptsByTurn.get(String(turn.turnId))
      ?.some((attempt) => turn.attemptId === attempt.attemptId)) errors.add("unknown_turn_attempt");
  }

  const usedFilenames = new Set<string>();
  const included = new Set<string>();
  const manifestEntries = [];
  const audioFiles: Array<{ name: string; data: Uint8Array<ArrayBuffer> }> = [];
  if (input.includeAudio && validIdentity) {
    const eligible = input.audioFiles.filter((audio) => audio.consentEligible === true);
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const { turnId } of eligible) {
      if (seen.has(turnId)) duplicates.add(turnId);
      seen.add(turnId);
    }
    let retainedBytes = 0;
    for (const [index, audio] of eligible.entries()) {
      assertCurrent();
      const extension = extensionForMimeType(audio.blob.type);
      if (!extension) {
        errors.add("unsupported_audio_format");
        continue;
      }
      if (audio.blob.size === 0 || retainedBytes + audio.blob.size > MAX_DIAGNOSTIC_AUDIO_BYTES || audioFiles.length >= 20) {
        errors.add("diagnostic_audio_limit");
        continue;
      }
      const group = turnsById.get(audio.turnId);
      if (!group || !group.some((turn) => turn.speechAudioEligibleForTurn === true)) {
        errors.add("unlinked_or_ineligible_audio");
        continue;
      }
      if (duplicates.has(audio.turnId)) {
        errors.add("duplicate_audio_turn");
        continue;
      }
      const linkedAttempts = attemptsByTurn.get(audio.turnId) ?? [];
      const originalIds = new Set(linkedAttempts.map((attempt) => attempt.originalRecordingId));
      if (originalIds.size > 1 || group.some((turn) =>
        (typeof turn.audioSize === "number" && turn.audioSize !== audio.blob.size) ||
        (typeof turn.audioMimeType === "string" && turn.audioMimeType !== audio.blob.type))) {
        errors.add("audio_metadata_mismatch");
        continue;
      }
      let buffer: ArrayBuffer;
      try {
        buffer = await audio.blob.arrayBuffer();
      } catch {
        errors.add("audio_read_failed");
        continue;
      }
      const sha256 = await hashAudio(buffer);
      assertCurrent();
      if (!sha256) {
        errors.add("audio_hash_unavailable");
        continue;
      }
      if (buffer.byteLength !== audio.blob.size || linkedAttempts.some((attempt) => {
        const payload = record(record(attempt.transcription).uploadPayload);
        return (typeof payload.sizeBytes === "number" && payload.sizeBytes !== buffer.byteLength) ||
          (typeof payload.sha256 === "string" && payload.sha256 !== sha256);
      })) {
        errors.add("audio_payload_mismatch");
        continue;
      }
      const base = `audio/${safeTurnId(audio.turnId)}`;
      let filename = `${base}.${extension}`;
      let suffix = index + 1;
      while (usedFilenames.has(filename)) filename = `${base}-${suffix++}.${extension}`;
      usedFilenames.add(filename);
      included.add(audio.turnId);
      retainedBytes += buffer.byteLength;
      audioFiles.push({ name: filename, data: new Uint8Array(buffer) });
      manifestEntries.push({
        turnId: audio.turnId,
        originalRecordingId: originalIds.values().next().value ?? null,
        attemptIds: linkedAttempts.map((attempt) => attempt.attemptId),
        filename,
        mimeType: audio.blob.type || null,
        sizeBytes: buffer.byteLength,
        sha256,
        durationMs: audio.durationMs ?? null,
        consentEligible: true,
        recognitionReviewStatus: audio.recognitionReviewStatus ?? null,
        audioQualityMetrics: audio.audioQualityMetrics ?? {
          source: "unavailable", evidence: "unavailable",
          rmsDbfs: null, peakDbfs: null, clippingRatio: null, silenceRatio: null, speechActivityRatio: null,
        },
      });
    }
  }

  const missingAudio = Array.from(turnsById, ([turnId, group]) => {
    if (included.has(turnId)) return null;
    const eligible = group.some((turn) => turn.speechAudioEligibleForTurn === true);
    if (!input.includeAudio || !eligible) return null;
    const expected = group.some((turn) => turn.audioIncludedInDiagnosticBundle === true || turn.audioBlobAvailable === true);
    if (expected) errors.add("expected_audio_missing");
    return { turnId, reason: expected ? "missing_or_failed_validation" : "not_retained_or_expired" };
  }).filter((entry) => entry !== null);
  const snapshot = input.identity?.snapshot ?? null;
  const consistent = errors.size === 0;
  const exportedReport = {
    ...(validIdentity ? metadata : {}),
    sessionId: validIdentity ? metadata.sessionId : input.identity?.sessionId ?? null,
    reportId: validIdentity ? metadata.reportId : input.identity?.reportId ?? null,
    turns: turns.map((turn) => ({
      ...turn, audioIncludedInDiagnosticBundle: included.has(String(turn.turnId)),
    })),
    audioIncludedTurnCount: included.size,
    reportIntegrity: {
      ...(validIdentity ? record(metadata.reportIntegrity) : {}),
      snapshot,
      audioManifestConsistent: consistent,
      manifestIssues: [...errors],
    },
  };
  const manifest = {
    bundleVersion: "5.2.7",
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    sessionId: exportedReport.sessionId,
    reportId: exportedReport.reportId,
    snapshot,
    createdAt: validIdentity ? metadata.startedAt ?? null : null,
    expiresAt: validIdentity ? metadata.incidentExpiresAt ?? null : null,
    turnCount: turns.length,
    audioCount: manifestEntries.length,
    audioManifestConsistent: consistent,
    issues: [...errors],
    missingAudio,
    audio: manifestEntries,
  };
  const files = [
    { name: "report.json", data: encoder.encode(JSON.stringify(exportedReport, null, 2)) },
    { name: "manifest.json", data: encoder.encode(JSON.stringify(manifest, null, 2)) },
    ...audioFiles,
  ];

  if (files[0].data.byteLength + files[1].data.byteLength > 2 * 1024 * 1024) {
    throw new Error("diagnostic_metadata_limit");
  }
  assertCurrent();
  const localParts: Uint8Array<ArrayBuffer>[] = [];
  const centralParts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const checksum = crc32(file.data);
    const local = view(30);
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(8, 0, true);
    local.setUint32(14, checksum, true);
    local.setUint32(18, file.data.byteLength, true);
    local.setUint32(22, file.data.byteLength, true);
    local.setUint16(26, name.byteLength, true);
    localParts.push(bytesOf(local), name, file.data);

    const central = view(46);
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(10, 0, true);
    central.setUint32(16, checksum, true);
    central.setUint32(20, file.data.byteLength, true);
    central.setUint32(24, file.data.byteLength, true);
    central.setUint16(28, name.byteLength, true);
    central.setUint32(42, offset, true);
    centralParts.push(bytesOf(central), name);
    offset += 30 + name.byteLength + file.data.byteLength;
  }
  const centralSize = centralParts.reduce((total, part) => total + part.byteLength, 0);
  const end = view(22);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  const blobParts = [...localParts, ...centralParts, bytesOf(end)];
  return new Blob(blobParts, {
    type: "application/zip",
  });
}

export function translatorDiagnosticBundleFilename(now = new Date()) {
  const date = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("");
  const time = [
    String(now.getHours()).padStart(2, "0"),
    String(now.getMinutes()).padStart(2, "0"),
  ].join("");
  return `translator-diagnostic-${date}-${time}.zip`;
}

export function downloadTranslatorDiagnosticBundle(blob: Blob, now = new Date()) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = translatorDiagnosticBundleFilename(now);
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
