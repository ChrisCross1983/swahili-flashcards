import type { SpeechEvidenceSnapshot } from "./speechEvidence";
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
  "Dieses ZIP kann Gesprächsinhalte, Originalaufnahmen und erzeugte Sprachausgabe enthalten. Es wird auf dieses Gerät heruntergeladen. Möchtest du es exportieren?";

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

export async function hashAudio(bytes: ArrayBuffer) {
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
  speechEvidence?: SpeechEvidenceSnapshot;
  includeTtsEvidence?: boolean;
}) {
  const assertCurrent = () => {
    if (input.isCurrent?.() === false || input.speechEvidence && Date.now() >= input.speechEvidence.expiresAt) {
      throw new Error("diagnostic_export_revoked");
    }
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

  // Playback is tied to a local asset ID, never inferred from a matching text or timestamp.
  const ttsFiles: typeof audioFiles = [];
  const ttsAssets: Array<Record<string, unknown> & { id: string; turnId: string; segment: number }> = [];
  const ttsIssues: Array<{ assetId: string | null; reason: string }> = [];
  const evidence = input.includeAudio && validIdentity ? input.speechEvidence : undefined;
  const extended = input.includeAudio && validIdentity && (input.includeTtsEvidence || !!evidence);
  const allowedTurn = (turnId: string, attemptId: string | null) =>
    turnsById.get(turnId)?.length === 1 && turnsById.get(turnId)?.[0].speechAudioEligibleForTurn === true &&
    (attemptId === null || attemptsByTurn.get(turnId)?.some((attempt) => attempt.attemptId === attemptId));
  const ttsEvents = evidence?.events.filter((event) => {
    const linked = allowedTurn(event.turnId, event.attemptId);
    if (!linked) ttsIssues.push({ assetId: event.assetId, reason: "invalid_playback_association" });
    return linked;
  }) ?? [];
  let retainedBytes = audioFiles.reduce((sum, file) => sum + file.data.byteLength, 0);
  for (const asset of evidence?.assets ?? []) {
    assertCurrent();
    const extension = extensionForMimeType(asset.blob.type);
    const matching = ttsEvents.filter((event) => event.assetId === asset.id);
    const linked = /^[a-zA-Z0-9_-]{1,100}$/.test(asset.id) && allowedTurn(asset.turnId, asset.attemptId) &&
      !ttsAssets.some((existing) => existing.id === asset.id) && matching.some((event) => event.kind === "generated") &&
      matching.every((event) => event.turnId === asset.turnId && event.attemptId === asset.attemptId &&
        event.segment === asset.segment && event.segmentCount === asset.segmentCount);
    let reason = !linked ? "invalid_tts_asset_association" : !extension ? "unsupported_tts_mime" :
      !asset.sha256 ? "tts_hash_unavailable" : asset.blob.size === 0 || retainedBytes + asset.blob.size > MAX_DIAGNOSTIC_AUDIO_BYTES
        ? "tts_audio_limit" : null;
    let buffer: ArrayBuffer | undefined;
    if (!reason) {
      try {
        buffer = await asset.blob.arrayBuffer();
        const sha = await hashAudio(buffer);
        if (buffer.byteLength !== asset.blob.size || sha !== asset.sha256) reason = "tts_hash_mismatch";
      } catch {
        reason = "tts_audio_unreadable";
      }
    }
    assertCurrent();
    if (reason || !buffer) {
      ttsIssues.push({ assetId: asset.id, reason: reason ?? "tts_audio_unreadable" });
      continue;
    }
    const name = `tts/${asset.id}.${extension}`;
    const { blob, ...details } = asset;
    let pcmOffset = 44;
    const joinedWav = extension === "wav" && details.parts.length > 1 &&
      details.parts.every((part) => typeof part.bytes === "number" && part.bytes > 44) &&
      details.parts.reduce((sum, part) => sum + (part.bytes! - 44), 44) === blob.size;
    const parts = details.parts.map((part) => {
      if (!joinedWav || part.bytes === null) return part;
      const offset = pcmOffset;
      pcmOffset += part.bytes - 44;
      return { ...part, pcmByteOffset: offset, pcmByteLength: part.bytes - 44 };
    });
    const view = new DataView(buffer);
    const canonicalPcm = extension === "wav" && buffer.byteLength >= 44 &&
      view.getUint32(0) === 0x52494646 && view.getUint32(8) === 0x57415645 &&
      view.getUint32(36) === 0x64617461 && view.getUint16(20, true) === 1 &&
      view.getUint16(22, true) === 1 && view.getUint32(24, true) === 24000 &&
      view.getUint16(34, true) === 16 && view.getUint32(40, true) === buffer.byteLength - 44;
    const browserDuration = matching.findLast((event) => event.position?.duration != null)?.position?.duration;
    ttsAssets.push({ ...details, parts, filename: name, mimeType: blob.type, sizeBytes: blob.size,
      durationMs: canonicalPcm ? (buffer.byteLength - 44) / 48
        : details.durationMs ?? (browserDuration == null ? null : browserDuration * 1000),
      durationSource: canonicalPcm ? "pcm_bytes" : details.durationMs !== null ? "synthesis_metadata"
        : browserDuration == null ? null : "browser_media" });
    ttsFiles.push({ name, data: new Uint8Array(buffer) });
    retainedBytes += buffer.byteLength;
  }
  const available = new Set(ttsAssets.map(({ id }) => id));
  for (const id of new Set(ttsEvents.flatMap((event) => event.assetId ? [event.assetId] : []))) {
    if (!available.has(id) && !ttsIssues.some((issue) => issue.assetId === id)) {
      ttsIssues.push({ assetId: id, reason: "tts_asset_missing" });
    }
  }
  const ttsPlayback = [...new Set(ttsEvents.map((event) => event.playbackId))].map((playbackId) => {
    const events = ttsEvents.filter((event) => event.playbackId === playbackId);
    const ended = events.filter((event) => event.kind === "ended");
    const complete = events.some((event) => event.kind === "completed");
    const covered = new Set(ended.filter((event) => event.assetId && available.has(event.assetId) &&
      events.slice(0, events.indexOf(event)).some((previous) =>
        previous.kind === "attached" && previous.assetId === event.assetId)).map((event) => event.segment));
    return { playbackId, turnId: events[0].turnId, attemptId: events[0].attemptId, fromCache: events[0].fromCache,
      expectedSegments: events[0].segmentCount, browserEndedSegments: [...new Set(ended.map((event) => event.segment))].sort(),
      browserCompleted: complete, fullyLinkedCompletion: complete && covered.size === events[0].segmentCount };
  });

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
    bundleVersion: extended ? "5.2.7+tts-evidence-v1" : "5.2.7",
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
    ...(extended ? { tts: { assets: ttsAssets, events: ttsEvents, playback: ttsPlayback, issues: ttsIssues,
      omittedFiles: evidence?.omittedFiles ?? 0, omittedEvents: evidence?.omittedEvents ?? 0,
      coverage: turns.filter((turn) => turn.speechAudioEligibleForTurn === true).map((turn) => ({
        turnId: turn.turnId,
        status: ttsAssets.some((asset) => asset.turnId === turn.turnId) ? "audio_available"
          : ttsEvents.some((event) => event.turnId === turn.turnId) ? "events_only" : "not_recorded",
      })) } } : {}),
  };
  const files = [
    { name: "report.json", data: encoder.encode(JSON.stringify(exportedReport, null, 2)) },
    { name: "manifest.json", data: encoder.encode(JSON.stringify(manifest, null, 2)) },
    ...audioFiles,
    ...ttsFiles,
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
