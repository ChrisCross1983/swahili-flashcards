import type { SpeechEvidenceSnapshot } from "./speechEvidence";
import type { TranslatorAudioQualityMetrics } from "./audioQuality";
import { isWebKitCaptureEnvironment } from "./capturePolicy";
import { translatorOwnerNamespace } from "./browserOwnerScope";

export const TRANSLATOR_INCIDENT_TTL_MS = 45 * 60 * 1_000;
export const TRANSLATOR_INCIDENT_MAX_SESSIONS = 2;
export const TRANSLATOR_INCIDENT_MAX_AUDIO_TURNS = 20;

export type PersistedTranslatorIncidentAudio = {
  turnId: string;
  blob: Blob;
  durationMs: number | null;
  recognitionReviewStatus: "unreviewed" | "accepted" | "corrected" | null;
  audioQualityMetrics: TranslatorAudioQualityMetrics;
};

export type PersistedTranslatorIncident = {
  sessionId: string;
  reportId: string;
  createdAt: string;
  expiresAt: string;
  turnCount: number;
  report: unknown;
  audio: PersistedTranslatorIncidentAudio[];
  speechEvidence?: SpeechEvidenceSnapshot;
  privacyEpoch?: string;
  storageRevision?: string;
};

export type TranslatorIncidentAdapter = {
  getAll: () => Promise<PersistedTranslatorIncident[]>;
  put: (incident: PersistedTranslatorIncident, allowed?: () => boolean) => Promise<void>;
  delete: (sessionId: string, matches?: (row: PersistedTranslatorIncident) => boolean) => Promise<void>;
};

export class TranslatorIncidentStore {
  constructor(
    private readonly adapter: TranslatorIncidentAdapter,
    private readonly now: () => number = Date.now,
    private readonly currentEpoch?: () => string,
  ) {}

  async save(input: Omit<PersistedTranslatorIncident, "expiresAt">, isCurrent = () => true) {
    // Snapshot producers must pass the generation captured before queuing.
    const allowed = () => isCurrent() && (!this.currentEpoch ||
      Boolean(input.privacyEpoch) && input.privacyEpoch === this.currentEpoch());
    if (!allowed()) return null;
    const bounded: PersistedTranslatorIncident = {
      ...input,
      storageRevision: globalThis.crypto?.randomUUID?.() ?? `${this.now()}-${Math.random()}`,
      expiresAt: new Date(Math.min(this.now() + TRANSLATOR_INCIDENT_TTL_MS, input.speechEvidence?.expiresAt ?? Infinity)).toISOString(),
      audio: input.audio.slice(-TRANSLATOR_INCIDENT_MAX_AUDIO_TURNS),
    };
    await this.adapter.put(bounded, allowed);
    if (!allowed()) {
      await this.adapter.delete(bounded.sessionId, (row) => row.storageRevision === bounded.storageRevision);
      return null;
    }
    await this.prune();
    if (!allowed()) return null;
    return bounded;
  }

  async latest(excludeSessionId?: string) {
    await this.prune();
    const incidents = await this.adapter.getAll();
    return incidents
      .filter((incident) => incident.sessionId !== excludeSessionId && this.isCurrent(incident))
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))[0] ?? null;
  }

  async purgeIneligibleAudio() {
    const incidents = await this.adapter.getAll();
    for (const incident of incidents) {
      const turns = Array.isArray((incident.report as { turns?: unknown })?.turns)
        ? (incident.report as { turns: Array<{ turnId?: unknown; speechAudioEligibleForTurn?: unknown }> }).turns
        : [];
      const eligible = new Set(turns.filter((turn) =>
        turn.speechAudioEligibleForTurn === true && typeof turn.turnId === "string",
      ).map((turn) => turn.turnId as string));
      const audio = incident.audio.filter((item) => eligible.has(item.turnId));
      if (audio.length !== incident.audio.length) {
        await this.adapter.put({ ...incident, audio });
      }
    }
  }

  async remove(sessionId: string) {
    await this.adapter.delete(sessionId);
  }

  isCurrent(incident: PersistedTranslatorIncident) {
    return Date.parse(incident.expiresAt) > this.now() &&
      (!this.currentEpoch || Boolean(incident.privacyEpoch) && incident.privacyEpoch === this.currentEpoch());
  }

  async prune() {
    const incidents = (await this.adapter.getAll())
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    let kept = 0;
    for (const incident of incidents) {
      if (this.isCurrent(incident) && kept++ < TRANSLATOR_INCIDENT_MAX_SESSIONS) continue;
      await this.adapter.delete(incident.sessionId, (row) =>
        row.storageRevision === incident.storageRevision && row.privacyEpoch === incident.privacyEpoch);
    }
  }
}

const DB_NAME = "translator-incidents-v1";
const STORE_NAME = "incidents";

function openIncidentDatabase(databaseName: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "sessionId" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb_open_failed"));
  });
}

function requestResult<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("indexeddb_request_failed"));
  });
}

type StoredAudio<T extends { blob: Blob }> = T | (Omit<T, "blob"> & { audioBytes: ArrayBuffer; audioType: string });
type StoredIncident = Omit<PersistedTranslatorIncident, "audio" | "speechEvidence"> & {
  audio: StoredAudio<PersistedTranslatorIncidentAudio>[];
  speechEvidence?: Omit<SpeechEvidenceSnapshot, "assets"> & { assets: StoredAudio<SpeechEvidenceSnapshot["assets"][number]>[] };
};

async function storeAudioBytes<T extends { blob: Blob }>({ blob, ...metadata }: T) {
  return { ...metadata, audioBytes: await blob.arrayBuffer(), audioType: blob.type };
}

function restoreAudio<T extends { blob: Blob }>(item: StoredAudio<T>): T {
  if ("blob" in item) return item;
  const { audioBytes, audioType, ...metadata } = item;
  return { ...metadata, blob: new Blob([audioBytes], { type: audioType }) } as unknown as T;
}

function transactionCompleted(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("indexeddb_transaction_aborted"));
  });
}

export function createBrowserTranslatorIncidentStore(ownerId: string | null, currentEpoch: () => string) {
  const databaseName = translatorOwnerNamespace(DB_NAME, ownerId);
  if (!databaseName || typeof indexedDB === "undefined") return null;
  const storeBytes = typeof navigator !== "undefined" &&
    isWebKitCaptureEnvironment(navigator.userAgent);
  const adapter: TranslatorIncidentAdapter = {
    async getAll() {
      const database = await openIncidentDatabase(databaseName);
      try {
        const rows: StoredIncident[] = await requestResult(
          database.transaction(STORE_NAME).objectStore(STORE_NAME).getAll(),
        );
        return rows.map((row) => ({
          ...row,
          audio: row.audio.map(restoreAudio<PersistedTranslatorIncidentAudio>),
          speechEvidence: row.speechEvidence && {
            ...row.speechEvidence,
            assets: row.speechEvidence.assets.map(restoreAudio<SpeechEvidenceSnapshot["assets"][number]>),
          },
        }));
      } finally {
        database.close();
      }
    },
    async put(incident, allowed) {
      if (allowed && !allowed()) return;
      const row: StoredIncident = storeBytes ? {
        ...incident,
        audio: await Promise.all(incident.audio.map(storeAudioBytes)),
        speechEvidence: incident.speechEvidence && {
          ...incident.speechEvidence,
          assets: await Promise.all(incident.speechEvidence.assets.map(storeAudioBytes)),
        },
      } : incident;
      const database = await openIncidentDatabase(databaseName);
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        if (!allowed || allowed()) transaction.objectStore(STORE_NAME).put(row);
        await transactionCompleted(transaction);
      } finally {
        database.close();
      }
    },
    async delete(sessionId, matches) {
      const database = await openIncidentDatabase(databaseName);
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        const done = transactionCompleted(transaction);
        const store = transaction.objectStore(STORE_NAME);
        if (matches) {
          const get = store.get(sessionId);
          get.onsuccess = () => {
            if (get.result && matches(get.result)) store.delete(sessionId);
          };
        } else {
          store.delete(sessionId);
        }
        await done;
      } finally {
        database.close();
      }
    },
  };
  return new TranslatorIncidentStore(adapter, Date.now, currentEpoch);
}
