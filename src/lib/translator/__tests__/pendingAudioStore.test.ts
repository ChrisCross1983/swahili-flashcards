import { createBrowserTranslatorIncidentStore } from "@/lib/translator/incidentPersistence";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createBrowserPendingTranslatorAudioStore,
  isPendingTranslatorAudioExpired,
  PENDING_TRANSLATOR_AUDIO_TTL_MS,
  PendingTranslatorAudioStore,
  type PendingTranslatorAudio,
  type PendingTranslatorAudioAdapter,
} from "@/lib/translator/pendingAudioStore";

function recording(overrides: Partial<PendingTranslatorAudio> = {}): PendingTranslatorAudio {
  return {
    turnId: "turn-1",
    correlationId: "translation-turn-1",
    blob: new Blob(["audio"], { type: "audio/webm" }),
    mimeType: "audio/webm",
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    updatedAt: new Date(Date.now() - 60_000).toISOString(),
    durationMs: 120_000,
    size: 3_080_000,
    mode: "auto",
    direction: { sourceLanguage: "auto", targetLanguage: "auto" },
    status: "pending",
    retryAttempt: 0,
    lastErrorCode: null,
    ...overrides,
  };
}

function inMemoryAdapter(values: Map<string, PendingTranslatorAudio>): PendingTranslatorAudioAdapter {
  return {
    getAll: async () => [...values.values()],
    put: async (value) => void values.set(value.turnId, value),
    update: async (turnId, getPatch) => {
      const current = values.get(turnId);
      const patch = current && getPatch(current);
      if (patch === "delete") {
        values.delete(turnId);
        return null;
      }
      if (!current || !patch) return null;
      const updated = { ...current, ...patch };
      values.set(turnId, updated);
      return updated;
    },
    delete: async (turnId) => void values.delete(turnId),
  };
}

describe("PendingTranslatorAudioStore", () => {
  it("keeps the original blob and correlation id until explicit removal", async () => {
    const values = new Map<string, PendingTranslatorAudio>();
    const store = new PendingTranslatorAudioStore(inMemoryAdapter(values), () => Date.parse("2026-11-22T00:01:00.000Z"));
    const source = recording({ createdAt: "2026-11-22T00:00:00.000Z" });
    await store.save(source);
    const failed = await store.update(source.turnId, {
      status: "failed", retryAttempt: 1, lastErrorCode: "translation_network_error",
    });

    expect(failed?.blob).toBe(source.blob);
    expect(failed?.correlationId).toBe(source.correlationId);
    expect(failed?.status).toBe("failed");
    expect((await store.list())[0]?.blob).toBe(source.blob);

    await store.remove(source.turnId);
    expect(await store.list()).toEqual([]);
  });

  it("deletes expired persisted rows at exactly 24 hours and never extends expiry on retry", async () => {
    const start = Date.parse("2026-11-22T00:00:00.000Z");
    let now = start + PENDING_TRANSLATOR_AUDIO_TTL_MS - 1;
    const older = recording({ turnId: "older", createdAt: new Date(start).toISOString(), status: "failed" });
    const newer = recording({ turnId: "newer", createdAt: new Date(start + 1_000).toISOString() });
    const values = new Map([[older.turnId, older], [newer.turnId, newer]]);
    const store = new PendingTranslatorAudioStore(inMemoryAdapter(values), () => now);

    expect((await store.list()).map((item) => item.turnId)).toEqual(["newer", "older"]);
    expect((await store.update(older.turnId, { retryAttempt: 2 }))?.createdAt).toBe(older.createdAt);
    now += 1;
    expect(isPendingTranslatorAudioExpired(older, now)).toBe(true);
    expect((await store.list()).map((item) => item.turnId)).toEqual(["newer"]);
    expect(values.has("older")).toBe(false);
    expect(await store.update("older", { status: "processing" })).toBeNull();
    await expect(store.save(older)).rejects.toThrow("pending_audio_expired");
    expect(values.has("older")).toBe(false);
    expect(values.has("newer")).toBe(true);
  });

  it("deletes an expired row in the same transaction as an attempted status update", async () => {
    const expired = recording({ createdAt: new Date(Date.now() - PENDING_TRANSLATOR_AUDIO_TTL_MS).toISOString() });
    const values = new Map([[expired.turnId, expired]]);
    const store = new PendingTranslatorAudioStore(inMemoryAdapter(values));
    expect(await store.update(expired.turnId, { status: "processing" })).toBeNull();
    expect(values.size).toBe(0);
  });

  it("does not expose an expired row if deletion fails, and retries cleanup on the next list", async () => {
    const expired = recording({ createdAt: "invalid" });
    const fresh = recording({ turnId: "fresh" });
    const values = new Map([[expired.turnId, expired], [fresh.turnId, fresh]]);
    const adapter = inMemoryAdapter(values);
    const remove = adapter.delete;
    adapter.delete = vi.fn(remove).mockRejectedValueOnce(new Error("storage unavailable"));
    const cleanupFailed = vi.fn();
    const store = new PendingTranslatorAudioStore(adapter);
    expect(await store.list(cleanupFailed)).toEqual([fresh]);
    expect(cleanupFailed).toHaveBeenCalledOnce();
    expect(values.has(expired.turnId)).toBe(true);
    expect(await store.list(cleanupFailed)).toEqual([fresh]);
    expect(values.has(expired.turnId)).toBe(false);
  });

  it("removes a slow write that completes after expiry", async () => {
    const start = Date.parse("2026-11-22T00:00:00.000Z");
    let now = start + PENDING_TRANSLATOR_AUDIO_TTL_MS - 1;
    const original = recording({ createdAt: new Date(start).toISOString() });
    const values = new Map<string, PendingTranslatorAudio>();
    const adapter = inMemoryAdapter(values);
    adapter.put = async (value) => {
      values.set(value.turnId, value);
      now += 1;
    };
    const store = new PendingTranslatorAudioStore(adapter, () => now);
    await expect(store.save(original)).rejects.toThrow("pending_audio_expired");
    expect(values.size).toBe(0);
  });

  it.each([true, false])("hides a discarded pending write across reload (deletion succeeds: %s)", async (deletionSucceeds) => {
    const older = recording({ turnId: "older" });
    const discarded = recording({ turnId: "discarded" });
    const values = new Map([[older.turnId, older]]);
    const journal = new Map<string, string>();
    const storage = {
      getItem: (key: string) => journal.get(key) ?? null,
      setItem: (key: string, value: string) => void journal.set(key, value),
      removeItem: (key: string) => void journal.delete(key),
    };
    let finishWrite!: () => void;
    const adapter = {
      ...inMemoryAdapter(values),
      put: (value: PendingTranslatorAudio) => new Promise<void>((resolve) => {
        finishWrite = () => { values.set(value.turnId, value); resolve(); };
      }),
      delete: vi.fn(async (turnId: string) => {
        if (!deletionSucceeds) throw new Error("indexeddb_transaction_aborted");
        values.delete(turnId);
      }),
    };
    const store = new PendingTranslatorAudioStore(adapter, Date.now, storage);
    const pendingWrite = store.save(discarded);
    const cleanup = store.discard(discarded.turnId, pendingWrite);
    const checkedCleanup = deletionSucceeds
      ? expect(cleanup).resolves.toBeUndefined()
      : expect(cleanup).rejects.toThrow("indexeddb_transaction_aborted");
    finishWrite();
    await checkedCleanup;

    const reopenedStore = new PendingTranslatorAudioStore(adapter, Date.now, storage);
    expect(adapter.delete).toHaveBeenCalledOnce();
    expect(adapter.delete).toHaveBeenCalledWith(discarded.turnId);
    expect(await reopenedStore.list()).toEqual([older]);
    expect(await reopenedStore.update(discarded.turnId, { status: "failed" })).toBeNull();
    expect(values.has(discarded.turnId)).toBe(!deletionSucceeds);
  });

});

type StoredRow = { turnId?: string; sessionId?: string; blob?: Blob; audioBytes?: ArrayBuffer; audioType?: string };

// A transaction double for the browser adapter. Native IndexedDB is exercised
// separately by Playwright in both browser engines.
function installIndexedDB(...initial: StoredRow[]) {
  const keyOf = (row: StoredRow) => row.turnId ?? row.sessionId!;
  const rows = new Map(initial.map((row) => [keyOf(row), structuredClone(row)]));
  const databases = new Map([["translator-pending-audio-v1-owner-owner-a", rows]]);
  const close = vi.fn();
  let nextWriteError: DOMException | null = null;
  const transaction = (rows: Map<string, StoredRow>, _store: string, mode = "readonly") => {
    const events = { oncomplete: () => {}, onabort: () => {}, error: null as DOMException | null };
    let commit = () => {};
    const request = <T>(read: () => T) => {
      const result = { result: undefined as T | undefined, onsuccess: () => {} };
      queueMicrotask(() => {
        result.result = structuredClone(read());
        result.onsuccess();
      });
      return result;
    };
    setImmediate(() => {
      if (mode === "readwrite" && nextWriteError) {
        events.error = nextWriteError;
        nextWriteError = null;
        events.onabort();
        return;
      }
      commit();
      events.oncomplete();
    });
    return Object.assign(events, {
      objectStore: () => ({
        getAll: () => request(() => [...rows.values()]),
        get: (turnId: string) => request(() => rows.get(turnId)),
        put: (row: StoredRow) => { commit = () => { rows.set(keyOf(row), structuredClone(row)); }; },
        delete: (turnId: string) => { commit = () => { rows.delete(turnId); }; },
      }),
    });
  };
  const open = vi.fn((name: string) => {
    const databaseRows = databases.get(name) ?? new Map<string, StoredRow>();
    databases.set(name, databaseRows);
    const request = {
      result: { transaction: (store: string, mode?: string) => transaction(databaseRows, store, mode), close },
      onsuccess: () => {},
    };
    queueMicrotask(() => request.onsuccess());
    return request;
  });
  vi.stubGlobal("indexedDB", { open });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  return { rows, open, close, databases, failNextWrite: (error: DOMException) => { nextWriteError = error; } };
}

describe("browser Pending Audio storage", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    { userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Safari/604.1", storesBytes: true },
    { userAgent: "Mozilla/5.0 AppleWebKit/537.36 Chrome/131.0 Safari/537.36", storesBytes: false },
  ])("roundtrips exact audio and metadata with byte storage set to $storesBytes", async ({ userAgent, storesBytes }) => {
    vi.stubGlobal("navigator", { userAgent });
    const legacy = recording({ turnId: "legacy" });
    const { rows } = installIndexedDB(legacy);
    const original = recording({
      blob: new Blob([new Uint8Array([0, 17, 128, 255])], { type: "audio/mp4;codecs=mp4a.40.2" }),
      mimeType: null,
      createdAt: new Date(Date.now() - 30_000).toISOString(),
      size: 4,
    });
    const store = createBrowserPendingTranslatorAudioStore("owner-a")!;
    const saved = await store.save(original);
    const stored = rows.get(saved.turnId)!;
    expect(stored.audioBytes instanceof ArrayBuffer).toBe(storesBytes);
    expect(stored.blob instanceof Blob).toBe(!storesBytes);

    const reopened = createBrowserPendingTranslatorAudioStore("owner-a")!;
    const { blob, ...metadata } = saved;
    const [recovered, recoveredLegacy] = await reopened.list();
    expect(recovered).toMatchObject(metadata);
    expect(recovered.blob.type).toBe(blob.type);
    expect(await recovered.blob.bytes()).toEqual(await blob.bytes());
    expect(recoveredLegacy).toMatchObject({ turnId: legacy.turnId, mimeType: legacy.mimeType });
    expect(await recoveredLegacy.blob.text()).toBe(await legacy.blob.text());

    const failed = await reopened.update(saved.turnId, { status: "failed", retryAttempt: 1 });
    expect(failed).toMatchObject({ status: "failed", retryAttempt: 1, correlationId: saved.correlationId });
    expect(await failed?.blob.bytes()).toEqual(await blob.bytes());
    expect(rows.get(saved.turnId)?.audioBytes instanceof ArrayBuffer).toBe(storesBytes);
    await reopened.discard(saved.turnId);
    expect(await reopened.list()).toEqual([recoveredLegacy]);
    expect(rows.get(legacy.turnId)).toEqual(legacy);
    expect(await rows.get(legacy.turnId)?.blob?.bytes()).toEqual(await legacy.blob.bytes());
  });

  it("purges expired Blob and byte-format rows in the current account and preserves fresh rows", async () => {
    const old = recording({ turnId: "old-blob", createdAt: new Date(Date.now() - PENDING_TRANSLATOR_AUDIO_TTL_MS).toISOString() });
    const { blob, ...metadata } = recording({ turnId: "old-bytes", createdAt: old.createdAt });
    const fresh = recording({ turnId: "fresh" });
    const { rows, databases } = installIndexedDB(old, { ...metadata, audioBytes: await blob.arrayBuffer(), audioType: blob.type }, fresh);
    const other = recording({ turnId: "other-owner" });
    databases.set("translator-pending-audio-v1-owner-owner-b", new Map([[other.turnId, other]]));
    const store = createBrowserPendingTranslatorAudioStore("owner-a")!;
    expect((await store.list()).map(item => item.turnId)).toEqual(["fresh"]);
    expect([...rows.keys()]).toEqual(["fresh"]);
    expect(databases.get("translator-pending-audio-v1-owner-owner-b")?.get(other.turnId)).toEqual(other);
  });

  it("isolates pending audio and incident snapshots through an A → B → A switch", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Safari/604.1" });
    const { databases, open } = installIndexedDB();
    const legacy = recording({ turnId: "ownerless" });
    databases.set("translator-pending-audio-v1", new Map([[legacy.turnId, legacy]]));
    databases.set("translator-incidents-v1", new Map([["ownerless-session", { sessionId: "ownerless-session" }]]));
    const a = createBrowserPendingTranslatorAudioStore("owner-a")!;
    const b = createBrowserPendingTranslatorAudioStore("owner-b")!;
    const aIncident = createBrowserTranslatorIncidentStore("owner-a", () => "new-epoch")!;
    const bIncident = createBrowserTranslatorIncidentStore("owner-b", () => "new-epoch")!;
    expect(createBrowserPendingTranslatorAudioStore(null)).toBeNull();
    expect(createBrowserTranslatorIncidentStore(null, () => "new-epoch")).toBeNull();
    const original = recording({ originalRecordingId: "recording-a", durationMs: 54_000 });
    const saveA = a.save(original);
    const saveIncidentA = aIncident.save({
      sessionId: "session-a", reportId: "report-a", privacyEpoch: "new-epoch", createdAt: new Date().toISOString(),
      turnCount: 1, report: { turns: [{ turnId: original.turnId, speechAudioEligibleForTurn: true }] },
      speechEvidence: {
        expiresAt: Date.now() + 60_000, omittedFiles: 0, omittedEvents: 0, events: [],
        assets: [{ id: "tts-1", turnId: original.turnId, attemptId: null, segment: 1, segmentCount: 1,
          blob: new Blob(["private speech"], { type: "audio/wav" }), sha256: "test-digest",
          inputTextLength: 10, provider: "azure", model: "test", reportedModel: null, voice: "de-DE-KatjaNeural",
          speed: 1, durationMs: 300, parts: [] }],
      },
      audio: [{
        turnId: original.turnId, blob: original.blob, durationMs: 54_000, recognitionReviewStatus: null,
        audioQualityMetrics: { source: "unavailable", rmsDbfs: null, peakDbfs: null,
          clippingRatio: null, silenceRatio: null, speechActivityRatio: null },
      }],
    });
    // A's writes may finish after B starts using the same browser.
    await Promise.all([saveA, saveIncidentA]);
    expect(await b.list()).toEqual([]);
    expect(await bIncident.latest()).toBeNull();
    expect(await b.update(original.turnId, { status: "failed" })).toBeNull();
    await b.discard(original.turnId);
    await bIncident.remove("session-a");

    await a.update(original.turnId, { status: "failed", lastAttemptId: "attempt-1" });
    const recovered = (await createBrowserPendingTranslatorAudioStore("owner-a")!.list())[0];
    expect(recovered).toMatchObject({
      turnId: original.turnId, durationMs: 54_000, originalRecordingId: "recording-a",
      direction: original.direction, lastAttemptId: "attempt-1",
    });
    expect(await recovered.blob.bytes()).toEqual(await original.blob.bytes());
    const snapshot = await createBrowserTranslatorIncidentStore("owner-a", () => "new-epoch")!.latest();
    expect(snapshot).toMatchObject({ sessionId: "session-a", reportId: "report-a" });
    expect(await snapshot?.audio[0].blob.bytes()).toEqual(await original.blob.bytes());
    expect(await snapshot?.speechEvidence?.assets[0].blob.text()).toBe("private speech");
    expect(open.mock.calls.flat()).not.toContain("translator-pending-audio-v1");
    expect(open.mock.calls.flat()).not.toContain("translator-incidents-v1");
    expect(databases.get("translator-pending-audio-v1")?.get(legacy.turnId)).toBe(legacy);
  });

  it("propagates a failed write or delete without modifying unrelated rows", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 AppleWebKit/605.1.15 Safari/605.1.15" });
    const older = recording({ turnId: "older" });
    const newRecording = recording({ turnId: "new" });
    const { rows, failNextWrite, close } = installIndexedDB(older, newRecording);
    const store = createBrowserPendingTranslatorAudioStore("owner-a")!;

    failNextWrite(new DOMException("storage full", "QuotaExceededError"));
    await expect(store.save(recording())).rejects.toHaveProperty("name", "QuotaExceededError");
    expect([...rows.keys()]).toEqual(["older", "new"]);

    failNextWrite(new DOMException("storage unavailable", "UnknownError"));
    await expect(store.discard(newRecording.turnId)).rejects.toHaveProperty("name", "UnknownError");
    expect(await store.list()).toEqual([older]);
    expect([...rows.keys()]).toEqual(["older", "new"]);
    expect(rows.get(older.turnId)).toEqual(older);
    expect(close).toHaveBeenCalledTimes(3);
  });
});
