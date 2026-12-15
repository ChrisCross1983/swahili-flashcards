import { describe, expect, it, vi } from "vitest";
import {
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
    update: async (turnId, change) => {
      const current = values.get(turnId);
      const updated = current ? change(current) : null;
      if (updated) values.set(turnId, updated);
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
