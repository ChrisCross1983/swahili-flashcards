import type { SpeechFailureDiagnostics } from "./speechFailureDiagnostics";
import { newSpeechEvidenceId, observeSpeechPlayback, type SpeechEvidenceKind, type SpeechEvidenceObserver } from "./speechEvidence";
import type { TranslationDiagnostics, TranslationEntry } from "@/lib/translator/types";
import { getSpeechCacheKey, type SpeechCacheProfiles } from "@/lib/translator/speechSpeed";
import {
  getSpeechErrorName,
  isSpeechPlaybackBlockedError,
  type TranslatorSpeechAsset,
  type TranslatorSpeechGenerationDiagnostics,
} from "@/lib/translator/speechClient";

type AudioElement = Pick<
  HTMLAudioElement,
  | "currentTime"
  | "duration"
  | "load"
  | "onended"
  | "onerror"
  | "pause"
  | "play"
  | "preload"
  | "src"
> & Partial<Pick<HTMLAudioElement, "onplaying" | "error">>;

type CachedSpeech = {
  byteLength: number;
  objectUrl: string;
  audio: AudioElement;
  generationId: string;
  evidenceId: string;
};

export type TranslatorSpeechPlaybackIdentity = {
  generationId: string;
  playbackAttemptId: string;
  fromCache: boolean;
};

export type TranslatorSpeechPlaybackPosition = {
  currentTime: number | null;
  duration: number | null;
};

export type TranslatorSpeechPlayerDependencies = {
  voice?: import("./speechConfig").SpeechVoice;
  speechProfiles?: SpeechCacheProfiles;
  requestSpeech: (
    entry: TranslationEntry,
    speed: number,
    signal: AbortSignal,
  ) => Promise<TranslatorSpeechAsset>;
  createObjectUrl: (blob: Blob) => string;
  revokeObjectUrl: (url: string) => void;
  createAudio: (url?: string) => AudioElement;
  isDocumentVisible?: () => boolean;
};

export type TranslatorSpeechPlaybackOptions = {
  autoplay?: boolean;
  onEvidence?: SpeechEvidenceObserver;
  onSpeechGenerated?: (
    diagnostics: TranslatorSpeechGenerationDiagnostics,
  ) => void;
  onSpeechDiagnosticsUpdated?: (
    diagnostics: Partial<TranslatorSpeechGenerationDiagnostics>,
  ) => void;
  onSpeechRequestStarted?: () => void;
  onAudioPreparationStarted?: () => void;
  onAudioPreparationCompleted?: () => void;
  onSpeechReady?: () => void;
  onPlayRequested?: () => void;
  onPlaybackAttempt?: (identity: TranslatorSpeechPlaybackIdentity) => void;
  onPlaybackStarted?: () => void;
  onPlaybackCompleted?: (position: TranslatorSpeechPlaybackPosition) => void;
  onPlaybackInterrupted?: (position: TranslatorSpeechPlaybackPosition) => void;
  onSegmentedDiagnostics?: (diagnostics: Partial<TranslationDiagnostics>) => void;
};

function createAbortError() {
  return new DOMException("Speech playback was stopped", "AbortError");
}

function resetAudio(audio: AudioElement) {
  audio.pause();
  try {
    audio.currentTime = 0;
  } catch {
    // Some browsers reject seeking before media metadata is available.
  }
}

function finiteAudioPosition(value: number) {
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function playbackPosition(audio: AudioElement): TranslatorSpeechPlaybackPosition {
  return {
    currentTime: finiteAudioPosition(audio.currentTime),
    duration: finiteAudioPosition(audio.duration),
  };
}

function logPlaybackFailure(error: unknown, autoplay: boolean) {
  if (process.env.NODE_ENV !== "development") return;
  const metadata = { name: getSpeechErrorName(error), autoplay };
  if (isSpeechPlaybackBlockedError(error)) {
    console.info(
      `[translator][speech playback blocked] ${JSON.stringify(metadata)}`,
    );
    return;
  }
  console.error(
    `[translator][speech playback error] ${JSON.stringify(metadata)}`,
  );
}

export class TranslatorSpeechPlayer {
  private readonly cache = new Map<string, CachedSpeech>();
  private activeStop: ((kind: "stopped" | "aborted") => void) | null = null;
  private activeEvidence: ((kind: SpeechEvidenceKind) => void) | null = null;
  private activeFail: ((error: unknown) => void) | null = null;
  private activeAudio: AudioElement | null = null;
  private requestController: AbortController | null = null;
  private preparedAudio: AudioElement | null = null;
  private operationId = 0;
  private disposed = false;

  constructor(private readonly dependencies: TranslatorSpeechPlayerDependencies) {}

  hasCachedAudio(entry: TranslationEntry, speed: number) {
    return this.cache.has(getSpeechCacheKey(entry, speed, this.dependencies.voice, this.dependencies.speechProfiles));
  }

  prepareForUserGesture() {
    if (this.disposed || this.preparedAudio) return;
    const audio = this.dependencies.createAudio();
    audio.preload = "auto";
    this.preparedAudio = audio;
  }

  async play(
    entry: TranslationEntry,
    speed: number,
    options: TranslatorSpeechPlaybackOptions = {},
  ) {
    if (this.disposed) throw new Error("Speech player is disposed");

    this.stopPlayback();
    const operationId = this.operationId;
    const cacheKey = getSpeechCacheKey(entry, speed, this.dependencies.voice, this.dependencies.speechProfiles);
    let cachedSpeech = this.cache.get(cacheKey);
    const fromCache = cachedSpeech !== undefined;
    if (cachedSpeech) {
      // Retain recently replayed entries when the fixed byte budget is full.
      // The key, asset identity and account-scoped lifetime stay unchanged.
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, cachedSpeech);
    }
    const evidence = observeSpeechPlayback(options.onEvidence, fromCache, 1);
    const evidenceId = cachedSpeech?.evidenceId ?? newSpeechEvidenceId();
    evidence?.("requested");

    if (!cachedSpeech) {
      const requestController = new AbortController();
      this.requestController = requestController;
      const pendingEvidence = (kind: SpeechEvidenceKind) => evidence?.(kind);
      this.activeEvidence = pendingEvidence;
      let speechAsset: TranslatorSpeechAsset;
      options.onSpeechRequestStarted?.();
      try {
        speechAsset = await this.dependencies.requestSpeech(
          entry,
          speed,
          requestController.signal,
        );
      } catch (error) {
        if (operationId === this.operationId) evidence?.(requestController.signal.aborted ? "aborted" : "error");
        throw error;
      } finally {
        if (this.activeEvidence === pendingEvidence) this.activeEvidence = null;
        if (this.requestController === requestController) {
          this.requestController = null;
        }
      }

      if (operationId !== this.operationId || this.disposed) {
        throw createAbortError();
      }
      evidence?.("generated", evidenceId, 1, undefined, { blob: speechAsset.audio, diagnostics: speechAsset.diagnostics });
      options.onSpeechGenerated?.(speechAsset.diagnostics);
      if (speechAsset.serverDiagnostics) {
        void speechAsset.serverDiagnostics.then((diagnostics) => {
          if (diagnostics && operationId === this.operationId && !this.disposed) {
            options.onSpeechDiagnosticsUpdated?.(diagnostics);
          }
        });
      }
      options.onAudioPreparationStarted?.();
      const objectUrl = this.dependencies.createObjectUrl(speechAsset.audio);
      const audio = this.preparedAudio ?? this.dependencies.createAudio();
      this.preparedAudio = null;
      audio.preload = "auto";
      audio.src = objectUrl;
      evidence?.("attached", evidenceId, 1);
      audio.load();
      cachedSpeech = {
        byteLength: speechAsset.audio.size,
        objectUrl,
        audio,
        generationId: `tts-generation-${operationId}`,
        evidenceId,
      };
      let retained = cachedSpeech.byteLength;
      for (const item of this.cache.values()) retained += item.byteLength;
      for (const [key, old] of this.cache) {
        if (retained <= 24 * 1024 * 1024) break;
        this.cache.delete(key);
        retained -= old.byteLength;
        resetAudio(old.audio);
        this.dependencies.revokeObjectUrl(old.objectUrl);
      }
      this.cache.set(cacheKey, cachedSpeech);
      options.onAudioPreparationCompleted?.();
    }

    if (operationId !== this.operationId || this.disposed) {
      throw createAbortError();
    }

    options.onSpeechReady?.();
    if (
      options.autoplay === true &&
      this.dependencies.isDocumentVisible?.() === false
    ) {
      evidence?.("error");
      throw new DOMException(
        "Automatic playback requires a visible page",
        "NotAllowedError",
      );
    }

    const audio = cachedSpeech.audio;
    const mediaEvidence = (kind: SpeechEvidenceKind) => evidence?.(kind, evidenceId, 1, playbackPosition(audio));
    if (fromCache) mediaEvidence("attached");
    const playbackIdentity: TranslatorSpeechPlaybackIdentity = {
      generationId: cachedSpeech.generationId,
      playbackAttemptId: `tts-playback-${operationId}`,
      fromCache,
    };
    const playbackRequestedAt = performance.now();
    options.onPlaybackAttempt?.(playbackIdentity);
    options.onPlayRequested?.();

    await new Promise<void>((resolve, reject) => {
      let settled = false;

      const finish = (error?: unknown) => {
        if (settled) return;
        settled = true;
        audio.onended = null;
        audio.onplaying = null;
        if (this.activeEvidence === mediaEvidence) this.activeEvidence = null;
        audio.onerror = null;
        if (this.activeStop === stop) this.activeStop = null;
        if (this.activeAudio === audio) this.activeAudio = null;
        if (this.activeFail === failPlayback) this.activeFail = null;
        if (error) reject(error);
        else resolve();
      };

      const failPlayback = (error: unknown) => {
        if (settled) return;
        mediaEvidence("error");
        resetAudio(audio);
        logPlaybackFailure(error, options.autoplay === true);
        finish(error);
      };

      const stop = (kind: "stopped" | "aborted") => {
        if (settled) return;
        mediaEvidence(kind);
        options.onPlaybackInterrupted?.(playbackPosition(audio));
        resetAudio(audio);
        finish();
      };

      this.activeStop = stop;
      this.activeFail = failPlayback;
      this.activeAudio = audio;
      this.activeEvidence = mediaEvidence;
      if (evidence) audio.onplaying = () => {
        if (operationId === this.operationId && !this.disposed && !settled) mediaEvidence("playing");
      };
      audio.onended = () => {
        if (operationId !== this.operationId || this.disposed || settled) return;
        mediaEvidence("ended");
        mediaEvidence("completed");
        options.onPlaybackCompleted?.(playbackPosition(audio));
        resetAudio(audio);
        finish();
      };
      audio.onerror = () => {
        if (operationId !== this.operationId || this.disposed || settled) return;
        const mediaErrorCode = audio.error?.code;
        const decode = mediaErrorCode === 3 || mediaErrorCode === 4;
        const speechDiagnostics: SpeechFailureDiagnostics = { phase: decode ? "decode" : "playback", mediaErrorCode };
        if (decode && cachedSpeech) {
          // Invalid media cannot be usefully replayed. A manual next play may regenerate it.
          this.cache.delete(cacheKey);
          this.dependencies.revokeObjectUrl(cachedSpeech.objectUrl);
        }
        failPlayback(Object.assign(new Error("The browser could not play the speech audio"), { speechDiagnostics }));
      };

      try {
        void audio.play().then(
          () => {
            if (operationId !== this.operationId || this.disposed || settled) {
              stop("aborted");
              return;
            }
            if (process.env.NODE_ENV === "development") {
              console.info(`[translator] playback timing ${JSON.stringify({
                playbackStartMs: Math.round(
                  performance.now() - playbackRequestedAt,
                ),
              })}`);
            }
            mediaEvidence("play_resolved");
            options.onPlaybackStarted?.();
          },
          (error) => failPlayback(error),
        );
      } catch (error) {
        failPlayback(error);
      }
    });
  }

  pausePlayback() {
    if (!this.activeAudio) return false;
    this.activeAudio.pause();
    this.activeEvidence?.("paused");
    return true;
  }

  async resumePlayback() {
    const audio = this.activeAudio;
    if (!audio) throw new Error("No speech audio is paused");
    const operationId = this.operationId;
    const playbackRequestedAt = performance.now();

    try {
      await audio.play();
      if (operationId !== this.operationId || this.disposed) {
        if (this.activeAudio !== audio) resetAudio(audio);
        return;
      }
      this.activeEvidence?.("resume_resolved");
      if (process.env.NODE_ENV === "development") {
        console.info(`[translator] playback timing ${JSON.stringify({
          playbackStartMs: Math.round(performance.now() - playbackRequestedAt),
        })}`);
      }
    } catch (error) {
      if (operationId === this.operationId) this.activeFail?.(error);
      throw error;
    }
  }

  stopPlayback(kind: "stopped" | "aborted" = "aborted") {
    this.operationId += 1;
    if (this.requestController) this.activeEvidence?.(kind);
    this.requestController?.abort();
    this.requestController = null;
    this.activeStop?.(kind);
    this.activeEvidence = null;
    this.activeStop = null;
    this.activeFail = null;
    this.activeAudio = null;
  }

  clearCache() {
    this.stopPlayback();
    for (const cachedSpeech of this.cache.values()) {
      resetAudio(cachedSpeech.audio);
      this.dependencies.revokeObjectUrl(cachedSpeech.objectUrl);
    }
    this.cache.clear();
    if (this.preparedAudio) resetAudio(this.preparedAudio);
    this.preparedAudio = null;
  }

  dispose() {
    if (this.disposed) return;
    this.clearCache();
    this.disposed = true;
  }
}
