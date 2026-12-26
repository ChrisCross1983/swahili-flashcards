import { createHash, createHmac } from "node:crypto";
import { openSync, closeSync, readSync, fstatSync, constants, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32 } from "node:zlib";
import { getSupportedAudioFormat, normalizeAudioMimeType } from "../../src/lib/translator/audioFormats.ts";
import { speechAudioEligibleForTurn } from "../../src/lib/translator/turnConsent.ts";

export const importVersion = "classic-zip-5.2.7/import-v1";
export const maxAudioMs = 180_000;
const maxArchiveBytes = 128 * 1024 * 1024;
const maxAudioBytes = 25_000_000;
const audioPath = /^audio\/[A-Za-z0-9_-]{1,110}\.(webm|m4a|ogg|mp3|wav)$/;
const ttsPath = /^tts\/[A-Za-z0-9_-]{1,100}\.(m4a|ogg|mp3|wav|webm)$/;
const sampleRateBytes = 48_000;

export class BenchmarkError extends Error {}

export function requireValid(condition, code) {
  if (!condition) throw new BenchmarkError(code);
}

export const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

export function readBoundedFile(path, limit) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    requireValid(stat.isFile() && stat.size <= limit, "file_type_or_size");
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, offset);
      requireValid(count > 0, "file_changed");
      offset += count;
    }
    requireValid(readSync(fd, Buffer.alloc(1), 0, 1, offset) === 0, "file_changed");
    return bytes;
  } finally {
    closeSync(fd);
  }
}

// The Classic producer emits stored, contiguous, single-volume ZIP32 entries.
// Validate both directories. Entry names are never used as filesystem paths.
function readClassicZip(bytes) {
  const end = bytes.length - 22;
  const u16 = (offset) => bytes.readUInt16LE(offset);
  const u32 = (offset) => bytes.readUInt32LE(offset);
  requireValid(end >= 0 && u32(end) === 0x06054b50 && u32(end + 4) === 0 &&
    u16(end + 20) === 0, "zip_footer");
  const count = u16(end + 10);
  const start = u32(end + 16);
  requireValid(count >= 2 && count <= 258 && u16(end + 8) === count &&
    start + u32(end + 12) === end, "zip_directory");
  const entries = new Map();
  let central = start;
  let local = 0;
  for (let index = 0; index < count; index++) {
    requireValid(central + 46 <= end && u32(central) === 0x02014b50 &&
      u16(central + 8) === 0x0800 && u16(central + 10) === 0 &&
      u16(central + 30) === 0 && u16(central + 32) === 0 &&
      u16(central + 34) === 0 && u32(central + 38) === 0 &&
      u32(central + 42) === local, "zip_entry");
    const nameSize = u16(central + 28);
    const size = u32(central + 24);
    const crc = u32(central + 16);
    requireValid(nameSize <= 128 && central + 46 + nameSize <= end &&
      local + 30 + nameSize + size <= start && size === u32(central + 20), "zip_entry_size");
    const name = bytes.toString("utf8", central + 46, central + 46 + nameSize);
    const isMetadata = name === "report.json" || name === "manifest.json";
    requireValid((isMetadata || audioPath.test(name) || ttsPath.test(name)) && !entries.has(name), "zip_entry_name");
    requireValid(size > 0 && size <= (isMetadata ? 16 * 1024 * 1024 : maxAudioBytes),
      "zip_unpacked_size");
    requireValid(u32(local) === 0x04034b50 && u16(local + 6) === 0x0800 &&
      u16(local + 8) === 0 && u32(local + 14) === crc && u32(local + 18) === size &&
      u32(local + 22) === size && u16(local + 26) === nameSize && u16(local + 28) === 0 &&
      bytes.subarray(local + 30, local + 30 + nameSize).equals(Buffer.from(name)), "zip_local_entry");
    const dataStart = local + 30 + nameSize;
    const data = bytes.subarray(dataStart, dataStart + size);
    requireValid(crc32(data) === crc, "zip_crc");
    entries.set(name, data);
    local = dataStart + size;
    central += 46 + nameSize;
  }
  requireValid(local === start && central === end && entries.has("report.json") &&
    entries.has("manifest.json"), "zip_layout");
  return entries;
}

function readCanonicalWav(bytes) {
  if (bytes.length < 44 || bytes.toString("ascii", 8, 16) !== "WAVEfmt " ||
    bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.readUInt32LE(16) !== 16 ||
    bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 ||
    bytes.readUInt32LE(24) !== 24_000 || bytes.readUInt32LE(28) !== sampleRateBytes ||
    bytes.readUInt16LE(32) !== 2 || bytes.readUInt16LE(34) !== 16 ||
    bytes.toString("ascii", 36, 40) !== "data" || bytes.readUInt32LE(40) !== bytes.length - 44) {
    return null;
  }
  return bytes.subarray(44);
}

const formats = {
  webm: { demuxer: "matroska", detect: (b) => b.subarray(0, 4).equals(Buffer.from("1a45dfa3", "hex")) &&
    b.subarray(0, 64).includes(Buffer.from([0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d])) },
  m4a: { demuxer: "mov", detect: (b) => b.toString("ascii", 4, 8) === "ftyp" },
  ogg: { demuxer: "ogg", detect: (b) => b.toString("ascii", 0, 4) === "OggS" },
  mp3: { demuxer: "mp3", detect: (b) => b.toString("ascii", 0, 3) === "ID3" ||
    (b[0] === 255 && (b[1] & 224) === 224) },
  wav: { demuxer: "wav", detect: (b) => b.toString("ascii", 0, 4) === "RIFF" &&
    b.toString("ascii", 8, 12) === "WAVE" },
};

let decoderVersion;
export function decodeAudio(bytes, extension) {
  const format = formats[extension];
  requireValid(format?.detect(bytes), "audio_format");
  let pcm = extension === "wav" ? readCanonicalWav(bytes) : null;
  let decoder = "native-pcm-wav-v1";
  if (!pcm) {
    if (!decoderVersion) {
      const version = spawnSync("ffmpeg", ["-version"], { timeout: 5000, encoding: "utf8" });
      requireValid(version.status === 0, "ffmpeg_required");
      decoderVersion = version.stdout.split("\n", 1)[0].slice(0, 200);
    }
    const result = decodeWithFfmpeg(bytes, format.demuxer);
    requireValid(result.status === 0, "audio_decode_or_duration");
    pcm = result.stdout;
    decoder = decoderVersion;
  }
  const durationMs = pcm.length * 1000 / sampleRateBytes;
  requireValid(pcm.length % 2 === 0 && durationMs > 0 && durationMs <= maxAudioMs, "audio_duration");
  return { pcm, decoder, durationMs };
}

function decodeWithFfmpeg(bytes, demuxer) {
  // MOV may need to seek to an index at the end. Disable all external data references.
  const seekable = demuxer === "mov";
  const directory = seekable ? mkdtempSync(join(tmpdir(), "translator-stt-decode-")) : null;
  try {
    const input = seekable ? join(directory, "input.m4a") : "pipe:0";
    if (seekable) writeFileSync(input, bytes, { mode: 0o600, flag: "wx" });
    const inputArgs = ["-max_alloc", "67108864", "-protocol_whitelist", seekable ? "file,pipe" : "pipe",
      "-f", demuxer, ...(seekable ? ["-enable_drefs", "0", "-use_absolute_path", "0"] : []), "-i", input];
    const processOptions = { input: seekable ? undefined : bytes, timeout: 20_000, killSignal: "SIGKILL" };
    const probe = spawnSync("ffprobe", ["-v", "error", ...inputArgs,
      "-show_entries", "stream=codec_type", "-of", "json"], { ...processOptions, maxBuffer: 64 * 1024 });
    requireValid(probe.error?.code !== "ENOENT", "ffprobe_required");
    requireValid(probe.status === 0, "audio_probe_failed");
    const { streams } = JSON.parse(probe.stdout.toString("utf8"));
    requireValid(streams?.length === 1 && streams[0].codec_type === "audio", "audio_only_stream_required");
    return spawnSync("ffmpeg", [
      "-nostdin", "-hide_banner", "-loglevel", "error", "-xerror", "-cpuflags", "0",
      "-threads", "1", ...inputArgs, "-map", "0:a:0",
      "-filter_threads", "1", "-threads", "1", "-fflags", "+bitexact",
      "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", "-f", "s16le", "pipe:1",
    ], { ...processOptions, maxBuffer: sampleRateBytes * maxAudioMs / 1000 });
  } finally {
    if (directory) rmSync(directory, { recursive: true, force: true });
  }
}

function validId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 256;
}

export function parseDiagnosticArchive(archive, { allowRecordedIssues = false } = {}) {
  const entries = readClassicZip(archive);
  const manifest = JSON.parse(entries.get("manifest.json").toString("utf8"));
  const report = JSON.parse(entries.get("report.json").toString("utf8"));
  const extended = manifest?.bundleVersion === "5.2.7+tts-evidence-v1";
  requireValid(extended || manifest?.bundleVersion === "5.2.7", "unsupported_bundle_version");
  const ttsCount = [...entries.keys()].filter((name) => ttsPath.test(name)).length;
  requireValid(extended ? Array.isArray(manifest.tts?.assets) && manifest.tts.assets.length === ttsCount &&
    Array.isArray(manifest.tts.events) && Array.isArray(manifest.tts.issues) && Array.isArray(manifest.tts.playback) &&
    Array.isArray(manifest.tts.coverage) && ttsCount <= 20 && manifest.tts.events.length <= 240
    : ttsCount === 0 && manifest.tts == null, "tts_manifest_counts");
  requireValid(validId(manifest.sessionId) && validId(manifest.reportId) &&
    report?.sessionId === manifest.sessionId && report.reportId === manifest.reportId &&
    ["current", "previous", null].includes(manifest.snapshot) &&
    report.reportIntegrity?.snapshot === manifest.snapshot &&
    (manifest.audioManifestConsistent === true ||
      allowRecordedIssues && manifest.audioManifestConsistent === false && Array.isArray(manifest.issues)) &&
    manifest.audioManifestConsistent === report.reportIntegrity?.audioManifestConsistent,
  "report_manifest_identity");
  requireValid(Array.isArray(report.turns) && Array.isArray(report.processingAttempts) &&
    Array.isArray(manifest.audio) && manifest.turnCount === report.turns.length &&
    manifest.audioCount === manifest.audio.length && manifest.audioCount === entries.size - 2 - ttsCount &&
    report.audioIncludedTurnCount === manifest.audioCount, "report_manifest_counts");
  const turns = new Map();
  for (const turn of report.turns) {
    requireValid(validId(turn?.turnId) && !turns.has(turn.turnId), "turn_identity");
    turns.set(turn.turnId, turn);
  }
  const attempts = new Map();
  const byTurn = new Map();
  for (const attempt of report.processingAttempts) {
    requireValid(validId(attempt?.attemptId) && !attempts.has(attempt.attemptId) &&
      turns.has(attempt.turnId) && attempt.sessionId === manifest.sessionId &&
      validId(attempt.originalRecordingId), "attempt_identity");
    attempts.set(attempt.attemptId, attempt);
    if (!byTurn.has(attempt.turnId)) byTurn.set(attempt.turnId, []);
    byTurn.get(attempt.turnId).push(attempt);
  }
  for (const attempt of attempts.values()) {
    if (attempt.previousAttemptId == null) continue;
    const previous = attempts.get(attempt.previousAttemptId);
    requireValid(previous && previous !== attempt && previous.turnId === attempt.turnId &&
      previous.originalRecordingId === attempt.originalRecordingId, "attempt_previous_identity");
  }
  const visited = new Set();
  for (const attempt of attempts.values()) {
    const chain = new Set();
    let node = attempt;
    while (node && !visited.has(node.attemptId)) {
      requireValid(!chain.has(node.attemptId), "attempt_cycle");
      chain.add(node.attemptId);
      node = attempts.get(node.previousAttemptId);
    }
    for (const id of chain) visited.add(id);
  }
  for (const turn of turns.values()) {
    requireValid(turn.attemptId == null || attempts.get(turn.attemptId)?.turnId === turn.turnId, "turn_attempt");
  }
  if (extended) {
    const assets = new Map();
    const associated = (item) => {
      const turn = turns.get(item.turnId);
      return turn?.speechAudioEligibleForTurn === true && speechAudioEligibleForTurn(turn) &&
        (item.attemptId === null || attempts.get(item.attemptId)?.turnId === item.turnId);
    };
    for (const item of manifest.tts.assets) {
      const file = entries.get(item.filename);
      const model = getSupportedAudioFormat(typeof item.mimeType === "string" ? item.mimeType : "");
      const extension = item.filename?.split(".").at(-1);
      const validMime = extension === "ogg" ? normalizeAudioMimeType(item.mimeType ?? "") === "audio/ogg"
        : model && (extension === model.extension || extension === "m4a" && model.extension === "mp4");
      requireValid(associated(item) && file && ttsPath.test(item.filename) &&
        item.filename === `tts/${item.id}.${extension}` && validMime && !assets.has(item.id) &&
        file.length === item.sizeBytes && sha256(file) === item.sha256 &&
        (extension !== "wav" || readCanonicalWav(file)), "tts_asset_integrity");
      assets.set(item.id, item);
    }
    const missing = new Set(manifest.tts.issues.map((issue) => issue.assetId));
    const eventGroups = new Map();
    for (const event of manifest.tts.events) {
      requireValid(associated(event) && validId(event.playbackId) &&
        ["requested", "generated", "attached", "play_resolved", "playing", "paused", "resume_resolved",
          "ended", "completed", "stopped", "aborted", "error"].includes(event.kind) &&
        [1, 2].includes(event.segmentCount) && (event.assetId === null ||
        ([1, 2].includes(event.segment) && event.segment <= event.segmentCount &&
          (assets.has(event.assetId) || missing.has(event.assetId)))), "tts_playback_association");
      const asset = assets.get(event.assetId);
      requireValid(!asset || asset.turnId === event.turnId && asset.attemptId === event.attemptId &&
        asset.segment === event.segment && asset.segmentCount === event.segmentCount, "tts_playback_asset_link");
      const group = eventGroups.get(event.playbackId) ?? [];
      group.push(event);
      eventGroups.set(event.playbackId, group);
    }
    const generated = new Set(manifest.tts.events.filter((event) => event.kind === "generated").map((event) => event.assetId));
    requireValid([...assets.keys()].every((id) => generated.has(id)), "tts_generation_link");
    const seenPlayback = new Set();
    for (const item of manifest.tts.playback) {
      const group = eventGroups.get(item.playbackId);
      requireValid(group?.length && !seenPlayback.has(item.playbackId) && group.every((event) =>
        event.turnId === item.turnId && event.attemptId === item.attemptId && event.fromCache === item.fromCache &&
        event.segmentCount === item.expectedSegments), "tts_playback_identity");
      seenPlayback.add(item.playbackId);
      const ended = group.filter((event) => event.kind === "ended");
      const covered = new Set(ended.filter((event) => assets.has(event.assetId) &&
        group.slice(0, group.indexOf(event)).some((previous) =>
          previous.kind === "attached" && previous.assetId === event.assetId)).map((event) => event.segment));
      const complete = group.some((event) => event.kind === "completed");
      requireValid(item.browserCompleted === complete && item.fullyLinkedCompletion ===
        (complete && covered.size === item.expectedSegments), "tts_playback_completion");
    }
    requireValid(seenPlayback.size === eventGroups.size, "tts_playback_counts");
  }
  return { entries, manifest, turns, byTurn, archiveSha256: sha256(archive) };
}

export function importBundles(paths, salt, decode = decodeAudio, includePcm = false) {
  const samples = new Map();
  const links = new Map();
  const recordingLinks = new Map();
  let duplicateCount = 0;
  const bundles = [];
  for (const [index, path] of paths.entries()) {
    try {
      const { entries, manifest, turns, byTurn, archiveSha256 } =
        parseDiagnosticArchive(readBoundedFile(path, maxArchiveBytes));
      const filenames = new Set();
      const seenTurns = new Set();
      for (const item of manifest.audio) {
        const { filename, turnId, originalRecordingId, attemptIds, mimeType, sizeBytes, durationMs } = item;
        const turn = turns.get(turnId);
        const bytes = entries.get(filename);
        const linked = byTurn.get(turnId) ?? [];
        requireValid(typeof filename === "string" && audioPath.test(filename) && bytes &&
          !filenames.has(filename) && !seenTurns.has(turnId) &&
          turn?.audioIncludedInDiagnosticBundle === true &&
          validId(originalRecordingId) && linked.length > 0 && Array.isArray(attemptIds) &&
          new Set(attemptIds).size === linked.length && attemptIds.length === linked.length &&
          linked.every((attempt) => attemptIds.includes(attempt.attemptId) &&
            attempt.originalRecordingId === originalRecordingId), "audio_association");
        requireValid(item.consentEligible === true && turn.speechAudioEligibleForTurn === true &&
          turn.consentAtRecordingStart?.speechSampleSharingEnabled === true &&
          speechAudioEligibleForTurn(turn), "audio_consent");
        filenames.add(filename);
        seenTurns.add(turnId);
        requireValid(bytes.length === sizeBytes && (turn.audioSize == null || turn.audioSize === sizeBytes) &&
          typeof mimeType === "string" && (turn.audioMimeType == null || turn.audioMimeType === mimeType),
        "audio_metadata");
        const hash = sha256(bytes);
        requireValid(hash === item.sha256 && linked.every((attempt) => {
          const payload = attempt.transcription?.uploadPayload;
          if (attempt.localAudio && attempt.localAudio.sizeBytes !== sizeBytes) return false;
          return payload == null || (payload.scope === "file_given_to_gateway" &&
            payload.sha256 === hash && payload.sizeBytes === sizeBytes);
        }), "audio_hash");
        const extension = filename.split(".").at(-1);
        const supported = getSupportedAudioFormat(mimeType);
        const normalizedMime = supported?.mimeType ?? normalizeAudioMimeType(mimeType);
        requireValid(extension === "ogg" ? normalizedMime === "audio/ogg" :
          supported && (extension === supported.extension ||
            (extension === "m4a" && supported.extension === "mp4")), "audio_mime");
        const provenance = {
          archiveSha256, sessionId: manifest.sessionId, reportId: manifest.reportId, snapshot: manifest.snapshot,
          turnId, originalRecordingId, attemptIds: [...attemptIds].sort(), filename,
          captureDurationMs: durationMs ?? null, historicalPath: turn.transcriptionPath ?? null,
        };
        const key = JSON.stringify([manifest.sessionId, turnId]);
        const recordingKey = JSON.stringify([manifest.sessionId, originalRecordingId]);
        requireValid(!links.has(key) || links.get(key) === JSON.stringify([hash, originalRecordingId]),
          "conflicting_turn_audio");
        requireValid(!recordingLinks.has(recordingKey) || recordingLinks.get(recordingKey) === key,
          "conflicting_recording_id");
        recordingLinks.set(recordingKey, key);
        links.set(key, JSON.stringify([hash, originalRecordingId]));
        const existing = samples.get(hash);
        const measured = existing ?? decode(bytes, extension);
        requireValid(durationMs == null || (typeof durationMs === "number" && Number.isFinite(durationMs) &&
          durationMs > 0 && durationMs <= maxAudioMs &&
          Math.abs(durationMs - measured.durationMs) <= Math.max(1000, measured.durationMs * 0.1)),
        "audio_duration_mismatch");
        if (existing) {
          requireValid(existing.mimeType === normalizedMime && existing.extension === extension, "duplicate_audio_format");
          duplicateCount++;
          if (!existing.provenance.some((source) => JSON.stringify(source) === JSON.stringify(provenance))) {
            existing.provenance.push(provenance);
          }
          continue;
        }
        const sampleId = createHmac("sha256", salt).update(hash).digest("hex").slice(0, 32);
        samples.set(hash, { sampleId, audioSha256: hash, bytes: Buffer.from(bytes), extension,
          mimeType: normalizedMime, durationMs: measured.durationMs, decoder: measured.decoder,
          ...(includePcm ? { pcm: measured.pcm, pcmSha256: sha256(measured.pcm) } : {}),
          provenance: [provenance] });
        requireValid(samples.size <= 256 && [...samples.values()].reduce(
          (sum, sample) => sum + sample.bytes.length + (sample.pcm?.length ?? 0), 0) <= maxArchiveBytes,
        "corpus_size");
      }
      requireValid([...turns.values()].every((turn) => turn.audioIncludedInDiagnosticBundle !== true ||
        seenTurns.has(turn.turnId)), "unlisted_audio_turn");
      bundles.push({ archiveSha256, audioCount: manifest.audioCount, bundleVersion: manifest.bundleVersion });
    } catch (error) {
      const code = error instanceof BenchmarkError ? error.message : "read_or_parse";
      throw new BenchmarkError(`bundle_${index + 1}:${code}`);
    }
  }
  return { samples: [...samples.values()].sort((a, b) => a.sampleId.localeCompare(b.sampleId)),
    duplicateCount, bundles };
}
