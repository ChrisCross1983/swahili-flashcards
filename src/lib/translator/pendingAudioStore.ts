import { translatorOwnerNamespace } from "./browserOwnerScope";
import { isWebKitCaptureEnvironment } from "@/lib/translator/capturePolicy";
import type { TranslationMode, TranslationRequestDirection } from "@/lib/translator/types";

/**
 * A recording is retained for recovery until commit, discard, or 24 hours
 * from the original recording start, whichever comes first.  This is separate from
 * diagnostic audio retention: it is a recovery mechanism, not telemetry.
 */
export type PendingTranslatorAudioStatus = "pending" | "processing" | "failed";

export type PendingTranslatorAudio = {
  turnId: string;
  originalRecordingId?: string;
  lastAttemptId?: string;
  correlationId: string;
  blob: Blob;
  mimeType: string | null;
  createdAt: string;
  updatedAt: string;
  durationMs: number | null;
  size: number;
  mode: TranslationMode;
  direction: TranslationRequestDirection;
  status: PendingTranslatorAudioStatus;
  retryAttempt: number;
  lastErrorCode: string | null;
};

type PendingAudioPatch = Partial<Pick<PendingTranslatorAudio, "status" | "retryAttempt" | "lastErrorCode" | "lastAttemptId">>;
type PendingAudioUpdate = PendingAudioPatch & Pick<PendingTranslatorAudio, "updatedAt">;

type StoredPendingAudio = PendingTranslatorAudio | (Omit<PendingTranslatorAudio, "blob"> & {
  audioBytes: ArrayBuffer;
  audioType: string;
});

function restoreRecording(recording: StoredPendingAudio): PendingTranslatorAudio {
  if ("blob" in recording) return recording;
  const { audioBytes, audioType, ...metadata } = recording;
  return { ...metadata, blob: new Blob([audioBytes], { type: audioType }) };
}

export type PendingTranslatorAudioAdapter = {
  getAll: () => Promise<PendingTranslatorAudio[]>;
  put: (recording: PendingTranslatorAudio) => Promise<void>;
  update: (turnId: string, getPatch: (recording: Pick<PendingTranslatorAudio, "createdAt">) => PendingAudioUpdate | "delete" | null) =>
    Promise<PendingTranslatorAudio | null>;
  delete: (turnId: string) => Promise<void>;
};

export const PENDING_TRANSLATOR_AUDIO_TTL_MS = 24 * 60 * 60 * 1_000;

export function pendingTranslatorAudioExpiresAt(recording: Pick<PendingTranslatorAudio, "createdAt">) {
  return Date.parse(recording.createdAt) + PENDING_TRANSLATOR_AUDIO_TTL_MS;
}

export function isPendingTranslatorAudioExpired(recording: Pick<PendingTranslatorAudio, "createdAt">, now = Date.now()) {
  const expiresAt = pendingTranslatorAudioExpiresAt(recording);
  return !Number.isFinite(expiresAt) || now >= expiresAt;
}

export class PendingTranslatorAudioStore {
  private readonly discarded = new Set<string>();

  private discardKey(turnId: string) {
    return `${this.discardNamespace}:${turnId}`;
  }

  private isDiscarded(turnId: string) {
    if (this.discarded.has(turnId)) return true;
    try {
      return this.discardJournal?.getItem(this.discardKey(turnId)) === "1";
    } catch {
      return false;
    }
  }

  constructor(
    private readonly adapter: PendingTranslatorAudioAdapter,
    private readonly now: () => number = Date.now,
    private readonly discardJournal?: Pick<Storage, "getItem" | "setItem" | "removeItem">,
    private readonly discardNamespace = "translator-pending-audio-discarded",
  ) {}

  async save(recording: Omit<PendingTranslatorAudio, "updatedAt">) {
    if (isPendingTranslatorAudioExpired(recording, this.now())) {
      await this.remove(recording.turnId);
      throw new Error("pending_audio_expired");
    }
    const saved = { ...recording, updatedAt: new Date(this.now()).toISOString() };
    await this.adapter.put(saved);
    // A slow IndexedDB write must not resurrect a recording past its deadline.
    if (isPendingTranslatorAudioExpired(saved, this.now())) {
      await this.remove(saved.turnId);
      throw new Error("pending_audio_expired");
    }
    return saved;
  }

  async list(onCleanupFailed?: () => void) {
    const recordings = await this.adapter.getAll();
    const expired = recordings.filter((recording) => isPendingTranslatorAudioExpired(recording, this.now()));
    const deleted = await Promise.allSettled(expired.map((recording) => this.remove(recording.turnId)));
    if (deleted.some((result) => result.status === "rejected")) onCleanupFailed?.();
    return recordings
      .filter((recording) => !isPendingTranslatorAudioExpired(recording, this.now()) && !this.isDiscarded(recording.turnId))
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  }

  async update(turnId: string, patch: PendingAudioPatch) {
    return this.adapter.update(turnId, (recording) => {
      if (isPendingTranslatorAudioExpired(recording, this.now())) return "delete";
      if (this.isDiscarded(turnId)) return null;
      return { ...patch, updatedAt: new Date(this.now()).toISOString() };
    });
  }

  async discard(turnId: string, pendingWrite?: Promise<unknown>) {
    this.discarded.add(turnId);
    const key = this.discardKey(turnId);
    try {
      // Keep the entry hidden across reloads while IndexedDB deletion is pending.
      this.discardJournal?.setItem(key, "1");
    } finally {
      await pendingWrite?.catch(() => undefined);
      await this.remove(turnId);
      this.discardJournal?.removeItem(key);
      this.discarded.delete(turnId);
    }
  }

  async remove(turnId: string) {
    await this.adapter.delete(turnId);
  }
}

const DB_NAME = "translator-pending-audio-v1";
const STORE_NAME = "recordings";

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb_request_failed"));
  });
}

function transactionCompleted(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("indexeddb_transaction_aborted"));
  });
}

function openDatabase(databaseName: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) {
        request.result.createObjectStore(STORE_NAME, { keyPath: "turnId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb_open_failed"));
  });
}

export function createBrowserPendingTranslatorAudioStore(ownerId: string | null) {
  const databaseName = translatorOwnerNamespace(DB_NAME, ownerId);
  if (!databaseName || typeof indexedDB === "undefined") return null;
  // WebKit can reject Blob writes in ephemeral sessions. Convert before
  // opening the transaction so it stays active during the actual write.
  const storeBytes = typeof navigator !== "undefined" &&
    isWebKitCaptureEnvironment(navigator.userAgent);
  const adapter: PendingTranslatorAudioAdapter = {
    async getAll() {
      const db = await openDatabase(databaseName);
      try {
        const recordings: StoredPendingAudio[] = await requestResult(
          db.transaction(STORE_NAME).objectStore(STORE_NAME).getAll(),
        );
        return recordings.map(restoreRecording);
      } finally { db.close(); }
    },
    async put(recording) {
      const { blob, ...metadata } = recording;
      const stored: StoredPendingAudio = storeBytes
        ? { ...metadata, audioBytes: await blob.arrayBuffer(), audioType: blob.type }
        : recording;
      const db = await openDatabase(databaseName);
      try {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put(stored);
        await transactionCompleted(transaction);
      } finally { db.close(); }
    },
    async update(turnId, getPatch) {
      const db = await openDatabase(databaseName);
      try {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        const store = transaction.objectStore(STORE_NAME);
        const request = store.get(turnId) as IDBRequest<StoredPendingAudio | undefined>;
        let updated: StoredPendingAudio | null = null;
        request.onsuccess = () => {
          if (!request.result) return;
          const patch = getPatch(request.result);
          if (patch === "delete") {
            store.delete(turnId);
            return;
          }
          if (!patch) return;
          updated = { ...request.result, ...patch };
          store.put(updated);
        };
        await transactionCompleted(transaction);
        return updated ? restoreRecording(updated) : null;
      } finally { db.close(); }
    },
    async delete(turnId) {
      const db = await openDatabase(databaseName);
      try {
        const transaction = db.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).delete(turnId);
        await transactionCompleted(transaction);
      } finally { db.close(); }
    },
  };
  return new PendingTranslatorAudioStore(adapter, Date.now, {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
    removeItem: (key) => localStorage.removeItem(key),
  }, `${databaseName}-discarded`);
}
