import { readJson } from "../translator-stt/run.mjs";
import { corpusHash, digest, makePlan, mini } from "./plan.mjs";
import { verifiedAudio } from "./run.mjs";
import { azureSpeechSsml, azureVoices } from "../../src/lib/translator/server/azureSpeechRest.mjs";

const selected = new Set(["sw-02", "sw-04", "sw-07", "sw-08"]);
const germanSelected = new Set(["de-01", "de-02", "de-03", "de-04"]);

export function controls(cases, language = "sw") {
  const selection = language === "de" ? germanSelected : selected;
  const jobs = makePlan(cases, "model").filter((job) => selection.has(job.id) && job.model === mini);
  if (jobs.length !== selection.size || jobs.some(({ id }) => cases.find((item) => item.id === id).language !== language)) {
    throw new Error("invalid_focused_cases");
  }
  return jobs;
}

export function makeFocusedPlan(cases) {
  const referenceJobs = controls(cases);
  const newJobs = referenceJobs.flatMap(({ id, model, voice, speed, text, instructions, maxTokens, inputLimit, reserveUsd }) => {
    const request = { id, model, voice, speed, text, instructions, maxTokens, inputLimit };
    return [{ ...request, voice: "marin" }, { ...request, speed: 0.85 }].map((variant) =>
      ({ ...variant, key: digest(JSON.stringify(variant)), reserveUsd }));
  });
  return { referenceJobs, newJobs, jobs: [...referenceJobs, ...newJobs] };
}

export function verifyFocusedReference(directory, jobs, protocolHash, referenceReviewHash) {
  const report = readJson(directory, "report.json");
  if (report?.stage !== "model" || report.corpusHash !== corpusHash ||
      report.protocolHash !== protocolHash || report.referenceReviewHash !== referenceReviewHash) {
    throw new Error("reference_run_mismatch");
  }
  for (const job of jobs) {
    const row = report.rows.find((entry) => entry.key === job.key && entry.status === "completed");
    if (!row || row.id !== job.id || row.model !== job.model || row.voice !== job.voice || row.speed !== job.speed) {
      throw new Error("required_control_audio_missing");
    }
    verifiedAudio(directory, row);
  }
}

export function makeAzurePlan(cases, language = "sw") {
  // Preserve the previous Kiswahili run manifest for audit and review.
  const voices = language === "sw" ? [...azureVoices.sw].reverse() : azureVoices.de;
  const jobs = controls(cases, language).flatMap(({ id, text }) => voices.map((voice) => ({
    id, voice, characters: [...text].length, ssml: azureSpeechSsml(text, language, voice, 1),
  })));
  const characters = jobs.reduce((sum, job) => sum + job.characters, 0);
  return { jobs, characters, estimatedStandardUsd: characters * 15 / 1e6 };
}
