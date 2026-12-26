import { randomUUID } from "node:crypto";
import { azureRegion, azureFormat as format, voicesUrl, synthesizeAzure } from "../../src/lib/translator/server/azureSpeechRest.mjs";
import { azureVoices } from "../../src/lib/translator/server/azureSpeechRest.mjs";
export { azureRegion };
import { locked, readJson, writeJson } from "../translator-stt/run.mjs";
import { corpusHash, digest } from "./plan.mjs";
import { executeJobs } from "./run.mjs";
import { verifyFocusedReference } from "./focused-voice-tempo.mjs";

export async function verifyAzureVoices(key, voices, fetcher = fetch) {
  const response = await fetcher(voicesUrl, {
    headers: { "Ocp-Apim-Subscription-Key": key }, redirect: "error", signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`azure_voice_catalog_http_${response.status}`);
  }
  const catalog = await response.json();
  if (!Array.isArray(catalog) || !voices.every((voice) => catalog.some((entry) =>
    entry.ShortName === voice && entry.Locale === voice.slice(0, 5) && entry.VoiceType === "Neural"))) {
    throw new Error("azure_required_voices_missing");
  }
}

export async function runAzureStudy(directory, referenceDirectory, controls, plan, provenance, key, signal) {
  const { protocolHash, referenceReviewHash, language = "sw" } = provenance;
  const voices = [...new Set(plan.jobs.map((job) => job.voice))];
  const requests = plan.jobs.map((job) => {
    const request = { ...job, model: "azure-speech-standard-neural", speed: 1, region: azureRegion, format };
    return { ...request, key: digest(JSON.stringify(request)), reserveUsd: 0 };
  });
  return locked(referenceDirectory, () => locked(directory, async () => {
    verifyFocusedReference(referenceDirectory, controls, protocolHash, referenceReviewHash);
    const identity = { stage: `azure-${language}-f0`, corpusHash, protocolHash, referenceReviewHash, tier: "F0",
      jobs: [...controls, ...requests], budgetUsd: 0, maxRequests: 8, timeoutMs: 35000 };
    const planHash = digest(JSON.stringify(identity));
    const existing = readJson(directory, "manifest.json");
    if (existing && existing.planHash !== planHash) throw new Error("resume_plan_mismatch");
    const manifest = existing ?? { ...identity, planHash, runId: randomUUID() };
    if (!existing) {
      await verifyAzureVoices(key, Object.values(azureVoices).flat());
      writeJson(directory, "manifest.json", manifest);
    }
    const result = await executeJobs(directory, manifest, key, signal, { synthesize: synthesizeAzure, referenceDirectory });
    const charactersFor = (rows) => rows.reduce((sum, row) =>
      sum + (requests.find((job) => job.key === row.key)?.characters ?? 0), 0);
    const report = { ...result, azure: { region: azureRegion, tier: "F0", verifiedVoices: voices, catalogConfirmed: Object.values(azureVoices).flat(),
      synthesisCharactersAttempted: charactersFor(result.rows), outputFormat: format,
      estimatedF0Usd: 0 } };
    writeJson(directory, "report.json", report);
    return report;
  }));
}
