import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createBrowserPendingTranslatorAudioStore,
  isPendingTranslatorAudioStale,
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
    createdAt: "2026-11-22T00:00:00.000Z",
    updatedAt: "2026-11-22T00:00:00.000Z",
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
      const patch = current && getPatch();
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
    const source = recording();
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

  it("supports multiple recordings and marks old pending audio without silently deleting it", async () => {
    const values = new Map<string, PendingTranslatorAudio>();
    const store = new PendingTranslatorAudioStore(inMemoryAdapter(values));
    await store.save(recording({ turnId: "older", createdAt: "2026-11-01T00:00:00.000Z" }));
    await store.save(recording({ turnId: "newer", createdAt: "2026-11-22T00:00:00.000Z" }));

    expect((await store.list()).map((item) => item.turnId)).toEqual(["newer", "older"]);
    expect(isPendingTranslatorAudioStale(recording({ createdAt: "2026-11-01T00:00:00.000Z" }), Date.parse("2026-11-22T00:00:00.000Z"))).toBe(true);
    expect(values.has("older")).toBe(true);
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

type StoredRow = { turnId: string; blob?: Blob; audioBytes?: ArrayBuffer };

// A transaction double for the browser adapter. Native IndexedDB is exercised
// separately by Playwright in both browser engines.
function installIndexedDB(...initial: StoredRow[]) {
  const rows = new Map(initial.map((row) => [row.turnId, structuredClone(row)]));
  const close = vi.fn();
  let nextWriteError: DOMException | null = null;
  const transaction = vi.fn((_: string, mode = "readonly") => {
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
        put: (row: StoredRow) => { commit = () => { rows.set(row.turnId, structuredClone(row)); }; },
        delete: (turnId: string) => { commit = () => { rows.delete(turnId); }; },
      }),
    });
  });
  const open = vi.fn(() => {
    const request = { result: { transaction, close }, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  });
  vi.stubGlobal("indexedDB", { open });
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: vi.fn(), removeItem: vi.fn() });
  return { rows, open, close, failNextWrite: (error: DOMException) => { nextWriteError = error; } };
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
      createdAt: "2026-11-23T00:00:00.000Z",
      size: 4,
    });
    const store = createBrowserPendingTranslatorAudioStore()!;
    const saved = await store.save(original);
    const stored = rows.get(saved.turnId)!;
    expect(stored.audioBytes instanceof ArrayBuffer).toBe(storesBytes);
    expect(stored.blob instanceof Blob).toBe(!storesBytes);

    const reopened = createBrowserPendingTranslatorAudioStore()!;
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

  it("propagates a failed write or delete without modifying unrelated rows", async () => {
    vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 AppleWebKit/605.1.15 Safari/605.1.15" });
    const older = recording({ turnId: "older" });
    const newRecording = recording({ turnId: "new" });
    const { rows, failNextWrite, close } = installIndexedDB(older, newRecording);
    const store = createBrowserPendingTranslatorAudioStore()!;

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
