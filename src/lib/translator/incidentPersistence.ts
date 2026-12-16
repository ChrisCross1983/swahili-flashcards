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
  audioQualityMetrics: {
    source: "realtime_analyser" | "decoded_blob" | "unavailable";
    evidence?: "measured" | "inferred_from_valid_audio" | "unavailable";
    rmsDbfs: number | null;
    peakDbfs: number | null;
    clippingRatio: number | null;
    silenceRatio: number | null;
    speechActivityRatio: number | null;
  };
};

export type PersistedTranslatorIncident = {
  sessionId: string;
  reportId: string;
  createdAt: string;
  expiresAt: string;
  turnCount: number;
  report: unknown;
  audio: PersistedTranslatorIncidentAudio[];
};

export type TranslatorIncidentAdapter = {
  getAll: () => Promise<PersistedTranslatorIncident[]>;
  put: (incident: PersistedTranslatorIncident) => Promise<void>;
  delete: (sessionId: string) => Promise<void>;
};

export class TranslatorIncidentStore {
  constructor(
    private readonly adapter: TranslatorIncidentAdapter,
    private readonly now: () => number = Date.now,
  ) {}

  async save(input: Omit<PersistedTranslatorIncident, "expiresAt">) {
    const bounded: PersistedTranslatorIncident = {
      ...input,
      expiresAt: new Date(this.now() + TRANSLATOR_INCIDENT_TTL_MS).toISOString(),
      audio: input.audio.slice(-TRANSLATOR_INCIDENT_MAX_AUDIO_TURNS),
    };
    await this.adapter.put(bounded);
    await this.prune();
    return bounded;
  }

  async latest(excludeSessionId?: string) {
    await this.prune();
    const incidents = await this.adapter.getAll();
    return incidents
      .filter((incident) => incident.sessionId !== excludeSessionId)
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

  private async prune() {
    const now = this.now();
    const incidents = (await this.adapter.getAll())
      .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
    for (const [index, incident] of incidents.entries()) {
      if (Date.parse(incident.expiresAt) <= now || index >= TRANSLATOR_INCIDENT_MAX_SESSIONS) {
        await this.adapter.delete(incident.sessionId);
      }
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

type StoredIncident = Omit<PersistedTranslatorIncident, "audio"> & {
  audio: Array<PersistedTranslatorIncidentAudio | (Omit<PersistedTranslatorIncidentAudio, "blob"> & {
    audioBytes: ArrayBuffer;
    audioType: string;
  })>;
};

function transactionCompleted(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("indexeddb_transaction_aborted"));
  });
}

export function createBrowserTranslatorIncidentStore(ownerId: string | null) {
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
          audio: row.audio.map((item) => {
            if ("blob" in item) return item;
            const { audioBytes, audioType, ...metadata } = item;
            return { ...metadata, blob: new Blob([audioBytes], { type: audioType }) };
          }),
        }));
      } finally {
        database.close();
      }
    },
    async put(incident) {
      const row: StoredIncident = storeBytes ? {
        ...incident,
        audio: await Promise.all(incident.audio.map(async ({ blob, ...metadata }) => ({
          ...metadata, audioBytes: await blob.arrayBuffer(), audioType: blob.type,
        }))),
      } : incident;
      const database = await openIncidentDatabase(databaseName);
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).put(row);
        await transactionCompleted(transaction);
      } finally {
        database.close();
      }
    },
    async delete(sessionId) {
      const database = await openIncidentDatabase(databaseName);
      try {
        const transaction = database.transaction(STORE_NAME, "readwrite");
        transaction.objectStore(STORE_NAME).delete(sessionId);
        await transactionCompleted(transaction);
      } finally {
        database.close();
      }
    },
  };
  return new TranslatorIncidentStore(adapter);
}
