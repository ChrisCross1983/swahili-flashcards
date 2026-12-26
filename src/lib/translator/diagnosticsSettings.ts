import { translatorOwnerNamespace } from "./browserOwnerScope";

export type TranslatorDiagnosticsSettings = {
  diagnosticsSharingEnabled: boolean;
  qualityContentSharingEnabled: boolean;
  speechSampleSharingEnabled: boolean;
  internalQaModeEnabled: boolean;
};

export const DEFAULT_TRANSLATOR_DIAGNOSTICS_SETTINGS: TranslatorDiagnosticsSettings = {
  diagnosticsSharingEnabled: false,
  qualityContentSharingEnabled: false,
  speechSampleSharingEnabled: false,
  internalQaModeEnabled: false,
};

const SETTINGS_KEY = "translator-diagnostics-settings-v2";
const INSTALLATION_ID_KEY = "translator-installation-id-v2";

function randomId(prefix: string) {
  return globalThis.crypto?.randomUUID?.() ??
    `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export function createTranslatorSessionId() {
  return randomId("session");
}

export function diagnosticsSettingsKey(ownerId: string) {
  return translatorOwnerNamespace(SETTINGS_KEY, ownerId);
}

export function getOrCreateInstallationId(storage: Pick<Storage, "getItem" | "setItem">, ownerId: string) {
  const key = translatorOwnerNamespace(INSTALLATION_ID_KEY, ownerId);
  if (!key) return null;
  try {
    const existing = storage.getItem(key);
    if (existing) return existing;
    const installationId = randomId("installation");
    storage.setItem(key, installationId);
    return installationId;
  } catch {
    return null;
  }
}

type StoredSettings = TranslatorDiagnosticsSettings & { evidenceEpoch: string; telemetryEpoch: string };

export function loadTranslatorDiagnosticsSettings(storage: Pick<Storage, "getItem">, ownerId: string): StoredSettings {
  const initial = { ...DEFAULT_TRANSLATOR_DIAGNOSTICS_SETTINGS, evidenceEpoch: "initial-v2", telemetryEpoch: "initial-v2" };
  try {
    const key = diagnosticsSettingsKey(ownerId);
    if (!key) return initial;
    const read = (name: string) => JSON.parse(storage.getItem(name) ?? "null");
    const base = read(key);
    const evidence = read(`${key}:evidence-with-tts`);
    const telemetry = read(`${key}:telemetry`);
    return {
      diagnosticsSharingEnabled: telemetry?.enabled === true && typeof telemetry.epoch === "string",
      qualityContentSharingEnabled: base?.qualityContentSharingEnabled === true,
      speechSampleSharingEnabled: evidence?.enabled === true && typeof evidence.epoch === "string",
      internalQaModeEnabled: process.env.NODE_ENV !== "production" && base?.internalQaModeEnabled === true,
      evidenceEpoch: typeof evidence?.epoch === "string" ? evidence.epoch : initial.evidenceEpoch,
      telemetryEpoch: typeof telemetry?.epoch === "string" ? telemetry.epoch : initial.telemetryEpoch,
    };
  } catch {
    return { ...initial, evidenceEpoch: "", telemetryEpoch: "" };
  }
}

export function saveTranslatorDiagnosticsSettings(
  storage: Pick<Storage, "getItem" | "setItem">,
  ownerId: string,
  settings: Partial<TranslatorDiagnosticsSettings>,
  deleteEvidence = false,
) {
  const key = diagnosticsSettingsKey(ownerId);
  if (!key) throw new Error("diagnostic_owner_required");
  const current = loadTranslatorDiagnosticsSettings(storage, ownerId);
  if (!current.evidenceEpoch) throw new Error("diagnostic_storage_unavailable");
  // Each permission and its generation change in one write. An update to
  // another setting must never restore a previous generation in a second tab.
  if (deleteEvidence || settings.speechSampleSharingEnabled !== undefined) {
    storage.setItem(`${key}:evidence-with-tts`, JSON.stringify({
      enabled: !deleteEvidence && settings.speechSampleSharingEnabled === true,
      epoch: randomId("evidence"),
    }));
  }
  if (settings.diagnosticsSharingEnabled !== undefined) {
    storage.setItem(`${key}:telemetry`, JSON.stringify({
      enabled: settings.diagnosticsSharingEnabled, epoch: randomId("telemetry"),
    }));
  }
  if (settings.qualityContentSharingEnabled !== undefined || settings.internalQaModeEnabled !== undefined) {
    storage.setItem(key, JSON.stringify({
      qualityContentSharingEnabled: settings.qualityContentSharingEnabled ?? current.qualityContentSharingEnabled,
      internalQaModeEnabled: process.env.NODE_ENV !== "production" &&
        (settings.internalQaModeEnabled ?? current.internalQaModeEnabled),
    }));
  }
  return loadTranslatorDiagnosticsSettings(storage, ownerId);
}
