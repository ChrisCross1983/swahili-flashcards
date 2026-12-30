import { hashAudio } from "./diagnosticBundle";
import type { TranslatorSpeechGenerationDiagnostics } from "./speechClient";

export type SpeechEvidenceKind = "requested" | "generated" | "attached" | "play_resolved" | "playing" |
  "paused" | "resume_resolved" | "ended" | "completed" | "stopped" | "aborted" | "error";
type Position = { currentTime: number | null; duration: number | null };
export type SpeechPlaybackEvent = {
  kind: SpeechEvidenceKind;
  playbackId: string;
  assetId: string | null;
  segment: number | null;
  segmentCount: number;
  fromCache: boolean;
  at: string;
  position?: Position;
  generated?: { blob: Blob; diagnostics: TranslatorSpeechGenerationDiagnostics };
};
export type SpeechEvidenceObserver = (event: SpeechPlaybackEvent) => void;

export function newSpeechEvidenceId() {
  return globalThis.crypto?.randomUUID?.() ?? `tts-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function observeSpeechPlayback(observer: SpeechEvidenceObserver | undefined, fromCache: boolean, segmentCount: number) {
  if (!observer) return undefined;
  const playbackId = newSpeechEvidenceId();
  return (kind: SpeechEvidenceKind, assetId: string | null = null, segment: number | null = null,
    position?: Position, generated?: SpeechPlaybackEvent["generated"]) => {
    try {
      observer({ kind, playbackId, assetId, segment, segmentCount, fromCache, at: new Date().toISOString(), position, generated });
    } catch {
      // Evidence is optional and must never interfere with the player.
    }
  };
}

export type SpeechEvidenceAsset = {
  id: string;
  turnId: string;
  attemptId: string | null;
  segment: number;
  segmentCount: number;
  blob: Blob;
  sha256: string | null;
  inputTextLength: number | null;
  provider: string | null;
  model: string | null;
  reportedModel: string | null;
  voice: string | null;
  speed: number;
  durationMs: number | null;
  format?: string | null;
  parts: { number: number; inputTextLength: number | null; bytes: number | null; durationMs: number | null;
    provider: string | null; model: string | null; voice: string | null }[];
};

export type SpeechEvidenceSnapshot = {
  assets: SpeechEvidenceAsset[];
  events: (Omit<SpeechPlaybackEvent, "generated"> & { turnId: string; attemptId: string | null })[];
  expiresAt: number;
  omittedFiles: number;
  omittedEvents: number;
};

const MAX_FILES = 20;
const MAX_EVENTS = 240;
const EVIDENCE_TTL_MS = 45 * 60_000;

const label = (value: unknown) => typeof value === "string" &&
  /^[a-zA-Z0-9_.-]{1,128}$/.test(value) && !/^(sk-|eyJ)/.test(value) ? value : null;
const metric = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;

export class SpeechEvidenceJournal {
  private value: SpeechEvidenceSnapshot | null = null;
  private expired = false;
  constructor(private readonly now = Date.now) {}

  expire() {
    const retained = this.value !== null;
    return retained && this.live() === null;
  }

  clear() {
    this.value = null;
    this.expired = false;
  }

  private live() {
    if (this.value && this.now() >= this.value.expiresAt) {
      this.value = null;
      this.expired = true;
    }
    return this.value;
  }

  get byteLength() {
    return this.live()?.assets.reduce((total, asset) => total + asset.blob.size, 0) ?? 0;
  }

  record(turnId: string, attemptId: string | null, speed: number, event: SpeechPlaybackEvent,
    maxBytes: number, allowed = () => true, onHashReady = () => {}) {
    this.live();
    if (this.expired) return false;
    const value = this.value ??= { assets: [], events: [], expiresAt: this.now() + EVIDENCE_TTL_MS, omittedFiles: 0, omittedEvents: 0 };
    const { generated, ...activity } = event;
    if (generated && event.assetId && event.segment && !value.assets.some((asset) => asset.id === event.assetId)) {
      const { blob, diagnostics } = generated;
      if (blob.size > 0 && value.assets.length < MAX_FILES && blob.size + this.byteLength <= maxBytes) {
        const asset: SpeechEvidenceAsset = {
          id: event.assetId, turnId, attemptId, segment: event.segment, segmentCount: event.segmentCount, blob, sha256: null,
          inputTextLength: metric(diagnostics.ttsInputTextLength),
          provider: label(diagnostics.ttsProvider), model: label(diagnostics.ttsRequestedModel ?? diagnostics.ttsModel),
          reportedModel: label(diagnostics.ttsReportedModel), voice: label(diagnostics.ttsVoice), speed,
          durationMs: metric(diagnostics.ttsAudioDurationMs),
          ...(diagnostics.ttsFormat ? { format: label(diagnostics.ttsFormat) } : {}),
          parts: (diagnostics.ttsParts ?? []).slice(0, 20).map((part, index) => ({
            number: index + 1, inputTextLength: metric(part.ttsInputTextLength), bytes: metric(part.ttsAudioByteLength),
            durationMs: metric(part.ttsAudioDurationMs), provider: label(part.ttsProvider),
            model: label(part.ttsRequestedModel ?? part.ttsModel), voice: label(part.ttsVoice),
          })),
        };
        value.assets.push(asset);
        void blob.arrayBuffer().then(hashAudio).then((sha256) => {
          if (this.live() !== value || !allowed()) return;
          asset.sha256 = sha256;
          onHashReady();
        }).catch(() => undefined);
      } else value.omittedFiles++;
    }
    if (value.events.length >= MAX_EVENTS) value.omittedEvents++;
    else value.events.push({ ...activity, turnId, attemptId });
    return true;
  }

  snapshot(allowTurn: (turnId: string) => boolean) {
    const value = this.live();
    if (!value) return undefined;
    const assets = value.assets.filter((asset) => allowTurn(asset.turnId)).map((asset) => ({ ...asset }));
    const events = value.events.filter((event) => allowTurn(event.turnId));
    return assets.length || events.length ? { ...value, assets, events } : undefined;
  }
}
