import { describe, expect, it } from "vitest";
import {
  getOrCreateInstallationId,
  loadTranslatorDiagnosticsSettings,
  saveTranslatorDiagnosticsSettings,
} from "@/lib/translator/diagnosticsSettings";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}

describe("translator diagnostics consent", () => {
  it("defaults every consent level to disabled", () => {
    expect(loadTranslatorDiagnosticsSettings(memoryStorage(), "a")).toMatchObject({
      diagnosticsSharingEnabled: false,
      qualityContentSharingEnabled: false,
      speechSampleSharingEnabled: false,
    });
  });

  it("keeps technical, content and audio consent independent", () => {
    const storage = memoryStorage();
    saveTranslatorDiagnosticsSettings(storage, "a", {
      diagnosticsSharingEnabled: true,
      qualityContentSharingEnabled: false,
      speechSampleSharingEnabled: false,
      internalQaModeEnabled: false,
    });
    expect(loadTranslatorDiagnosticsSettings(storage, "a")).toMatchObject({
      diagnosticsSharingEnabled: true,
      qualityContentSharingEnabled: false,
      speechSampleSharingEnabled: false,
    });
  });

  it("does not adopt ownerless consent and changes evidence generation on revoke", () => {
    const storage = memoryStorage();
    storage.setItem("translator-diagnostics-settings-v1", JSON.stringify({ speechSampleSharingEnabled: true }));
    storage.setItem("translator-diagnostics-settings-v2-owner-a:evidence",
      JSON.stringify({ enabled: true, epoch: "old-microphone-only" }));
    const base = loadTranslatorDiagnosticsSettings(storage, "a");
    expect(base.speechSampleSharingEnabled).toBe(false);
    const allowed = saveTranslatorDiagnosticsSettings(storage, "a", { ...base, speechSampleSharingEnabled: true });
    expect(loadTranslatorDiagnosticsSettings(storage, "b").speechSampleSharingEnabled).toBe(false);
    const revoked = saveTranslatorDiagnosticsSettings(storage, "a", { ...allowed, speechSampleSharingEnabled: false });
    expect(revoked.evidenceEpoch).not.toBe(allowed.evidenceEpoch);
    expect(loadTranslatorDiagnosticsSettings(storage, "a")).toEqual(revoked);
    const updated = saveTranslatorDiagnosticsSettings(storage, "a", { diagnosticsSharingEnabled: true });
    expect(updated.evidenceEpoch).toBe(revoked.evidenceEpoch);
    expect(updated.speechSampleSharingEnabled).toBe(false);
  });

  it("uses a random persistent installation id rather than a fingerprint", () => {
    const storage = memoryStorage();
    const first = getOrCreateInstallationId(storage, "a");
    expect(getOrCreateInstallationId(storage, "a")).toBe(first);
    expect(first?.length).toBeGreaterThan(8);
  });
});

