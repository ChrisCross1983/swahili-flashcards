import { readJson } from "../translator-stt/run.mjs";
import { corpusHash, digest, makePlan, mini } from "./plan.mjs";
import { verifiedAudio } from "./run.mjs";

const selected = new Set(["sw-02", "sw-04", "sw-07", "sw-08"]);
const azureVoices = ["sw-TZ-RehemaNeural", "sw-TZ-DaudiNeural"];

function controls(cases) {
  const jobs = makePlan(cases, "model").filter((job) => selected.has(job.id) && job.model === mini);
  if (jobs.length !== selected.size || jobs.some(({ id }) => cases.find((item) => item.id === id).language !== "sw")) {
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

export function makeAzurePlan(cases) {
  const escapeXml = (text) => text.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
  const jobs = controls(cases).flatMap(({ id, text }) => azureVoices.map((voice) => ({
    id, voice, characters: [...text].length,
    ssml: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="sw-TZ"><voice name="${voice}">${escapeXml(text)}</voice></speak>`,
  })));
  const characters = jobs.reduce((sum, job) => sum + job.characters, 0);
  return { jobs, characters, estimatedStandardUsd: characters * 15 / 1e6 };
}
