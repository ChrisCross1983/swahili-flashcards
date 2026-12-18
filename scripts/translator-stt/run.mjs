import { randomBytes } from "node:crypto";
import { closeSync, constants, fsyncSync, lstatSync, mkdirSync, openSync, renameSync, unlinkSync,
  writeFileSync } from "node:fs";
import { join } from "node:path";
import { BenchmarkError, importVersion, readBoundedFile, requireValid, sha256 } from "./import.mjs";
import { referenceSchema, reportGroups, scoreResult, scoringVersion, summarize } from "./evaluation.mjs";
import { candidates, candidateVersion, chunkBytes, costFor, estimateCost, reserveCost } from "./providers.mjs";

export const runVersion = "translator-stt-local-v1";
const judgmentSchema = "translator-stt-fact-review-v1";

function syncDirectory(directory) {
  const descriptor = openSync(directory, constants.O_DIRECTORY | constants.O_RDONLY | constants.O_NOFOLLOW);
  try { fsyncSync(descriptor); } finally { closeSync(descriptor); }
}

export function privateDirectory(path) {
  try {
    mkdirSync(path, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const stat = lstatSync(path);
  requireValid(stat.isDirectory() && stat.uid === process.getuid() &&
    (stat.mode & 0o077) === 0, "private_directory_permissions");
  return path;
}

export function atomicWrite(directory, filename, content) {
  const temp = join(directory, `.${randomBytes(12).toString("hex")}.tmp`);
  let renamed = false;
  try {
    const fd = openSync(temp, "wx", 0o600);
    try {
      writeFileSync(fd, content);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, join(directory, filename));
    renamed = true;
    syncDirectory(directory);
  } finally {
    if (!renamed) {
      try { unlinkSync(temp); } catch (error) { if (error.code !== "ENOENT") throw error; }
    }
  }
}

export function writeJson(directory, filename, value) {
  atomicWrite(directory, filename, JSON.stringify(value, null, 2) + "\n");
}

export function readJson(directory, filename, fallback) {
  try {
    return JSON.parse(readBoundedFile(join(directory, filename), 64 * 1024 * 1024).toString("utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

export async function locked(directory, action) {
  const path = join(directory, ".lock");
  let fd;
  try {
    fd = openSync(path, "wx", 0o600);
  } catch (error) {
    if (error.code === "EEXIST") throw new BenchmarkError("workspace_locked");
    throw error;
  }
  try {
    writeFileSync(fd, `${process.pid}\n`);
    return await action();
  } finally {
    closeSync(fd);
    unlinkSync(path);
  }
}

export function canScore(ref) {
  return ref.status !== "uncertain" &&
    (ref.status === "confirmed" || ref.facts.some(({ status }) => status === "confirmed"));
}

export function selectSamples(samples, references, limit, ids, split, live) {
  const selected = samples.map((sample) => ({ sample, reference: references.get(sample.sampleId) }))
    .filter(({ reference }) => (!split || reference.corpusSplit === split) && (!live || canScore(reference)));
  if (ids.length) {
    requireValid(ids.length <= limit && new Set(ids).size === ids.length &&
      ids.every((id) => selected.some(({ sample }) => sample.sampleId === id)), "sample_selection");
    return ids.map((id) => selected.find(({ sample }) => sample.sampleId === id));
  }
  const buckets = ["de", "sw", "unknown"].map((language) =>
    selected.filter(({ reference }) => reference.language === language));
  const ordered = [];
  for (let index = 0; ordered.length < selected.length; index++) {
    for (const bucket of buckets) if (bucket[index]) ordered.push(bucket[index]);
  }
  return ordered.slice(0, limit);
}

export function makePlan(selection, modelIds, options) {
  const jobs = [];
  for (const [index, { sample, reference }] of selection.entries()) {
    // Rotate request order between recordings to reduce consistent warm-up bias.
    for (let position = 0; position < modelIds.length; position++) {
      const candidate = modelIds[(index + position) % modelIds.length];
      const config = candidates[candidate];
      const realtime = config.transport === "ws-pcm24";
      const available = !realtime || sample.durationMs >= 100;
      jobs.push({
        key: `${sample.sampleId}.${candidate}`, candidate, model: config.model, transport: config.transport,
        input: realtime ? { sha256: sample.pcmSha256, bytes: sample.pcm.length, decoder: sample.decoder,
          format: "pcm_s16le/mono/24000", chunkBytes, intervalMs: 100 } :
          { sha256: sample.audioSha256, bytes: sample.bytes.length, mimeType: sample.mimeType,
            extension: sample.extension, format: "original-file" },
        audioSha256: sample.audioSha256, sampleId: sample.sampleId, durationMs: sample.durationMs,
        reference, available,
        estimateUsd: available ? estimateCost(config, sample.durationMs) : null,
        reserveMicros: available ? reserveCost(config, sample.durationMs) : 0,
      });
    }
  }
  const plan = { runVersion, candidateVersion, importVersion, scoringVersion,
    referenceSchema, settings: { ...options, modelIds, hintPolicy: "no-language-no-prompt-no-keywords",
      fallback: false, retries: 0, nodeVersion: process.version }, jobs };
  return { ...plan, fingerprint: sha256(JSON.stringify(plan)) };
}

export function planTotals(plan) {
  const runnable = plan.jobs.filter(({ available }) => available);
  return { samples: new Set(plan.jobs.map(({ sampleId }) => sampleId)).size,
    confirmedSamples: new Set(plan.jobs.filter(({ reference }) => reference.status === "confirmed")
      .map(({ sampleId }) => sampleId)).size,
    requests: runnable.length, incompatible: plan.jobs.length - runnable.length,
    estimateUsd: runnable.length ? runnable.reduce((sum, item) => sum + item.estimateUsd, 0) : null,
    reserveMicros: runnable.reduce((sum, item) => sum + item.reserveMicros, 0) };
}

export async function executePlan(directory, plan, samples, provider, stopSignal) {
  const totals = planTotals(plan);
  requireValid(totals.requests > 0 && totals.requests <= plan.settings.maxRequests, "request_limit");
  requireValid(totals.reserveMicros <= plan.settings.budgetMicros, "budget_limit");
  let journal = readJson(directory, "journal.json", null);
  if (journal) {
    const { fingerprint, ...storedPlan } = journal.plan;
    requireValid(fingerprint === plan.fingerprint && sha256(JSON.stringify(storedPlan)) === fingerprint,
      "resume_plan_changed");
    const keys = new Set(plan.jobs.filter(({ available }) => available).map(({ key }) => key));
    requireValid(journal.attempted && Object.entries(journal.attempted).every(([key, result]) =>
      keys.has(key) && typeof result?.outcome === "string"), "journal_state");
  } else {
    journal = { plan, attempted: {}, createdAt: new Date().toISOString() };
    writeJson(directory, "journal.json", journal);
  }
  for (const entry of Object.values(journal.attempted)) {
    if (entry.outcome === "reserved") entry.outcome = "interrupted";
  }
  writeJson(directory, "journal.json", journal);
  const pending = plan.jobs.filter((job) => job.available && !Object.hasOwn(journal.attempted, job.key));
  let next = 0;
  let storageError;
  journal.stopReason = null;
  const byId = new Map(samples.map((sample) => [sample.sampleId, sample]));
  const worker = async () => {
    while (next < pending.length && !storageError && !stopSignal?.aborted) {
      const job = pending[next++];
      const ongoing = plan.jobs.reduce((total, item) => {
        const entry = journal.attempted[item.key];
        return total + Math.max(item.reserveMicros, Math.ceil((entry?.costUsd ?? 0) * 1_000_000));
      }, 0);
      if (ongoing > plan.settings.budgetMicros) {
        journal.stopReason = "budget_after_usage";
        break;
      }
      try {
        journal.attempted[job.key] = { outcome: "reserved", attemptedAt: new Date().toISOString() };
        writeJson(directory, "journal.json", journal);
        const start = performance.now();
        const deadline = AbortSignal.timeout(plan.settings.timeoutMs);
        const signal = stopSignal ? AbortSignal.any([deadline, stopSignal]) : deadline;
        const candidate = candidates[job.candidate];
        let result;
        try {
          result = await provider(candidate, byId.get(job.sampleId), signal);
        } catch {
          result = { outcome: signal.aborted ? "timeout" : "adapter_failure" };
        }
        if (stopSignal?.aborted && result.outcome !== "completed") result = { outcome: "interrupted" };
        const cost = result.timing ? costFor(candidate, job.durationMs, result.usage) :
          { costUsd: null, costBasis: "unknown_after_dispatch" };
        journal.attempted[job.key] = { ...journal.attempted[job.key], ...result, ...cost,
          elapsedMs: performance.now() - start };
        writeJson(directory, "journal.json", journal);
      } catch (error) {
        storageError = error;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(plan.settings.parallel, pending.length) }, worker));
  if (storageError) throw storageError;
  if (stopSignal?.aborted) journal.stopReason = "interrupted";
  writeJson(directory, "journal.json", journal);
  return journal;
}

function readJudgments(directory, journal) {
  const path = "fact-review.json";
  const loaded = readJson(directory, path, null);
  const completed = journal.plan.jobs.filter(({ key, reference }) => reference.status !== "uncertain" &&
    journal.attempted[key]?.outcome === "completed");
  const jobs = new Map(completed.map((job) => [job.key, job]));
  const review = loaded ?? { schema: judgmentSchema, fingerprint: journal.plan.fingerprint, verdicts: {} };
  requireValid(review.schema === judgmentSchema && review.fingerprint === journal.plan.fingerprint &&
    review.verdicts && typeof review.verdicts === "object" && !Array.isArray(review.verdicts), "fact_review_schema");
  for (const [key, verdicts] of Object.entries(review.verdicts)) {
    const job = jobs.get(key);
    requireValid(job && verdicts && typeof verdicts === "object" && !Array.isArray(verdicts) &&
      Object.entries(verdicts).every(([id, verdict]) => ["correct", "incorrect", "needs_review"].includes(verdict) &&
        job.reference.facts.some((fact) => fact.id === id && fact.status === "confirmed")), "fact_review_entry");
  }
  for (const job of completed) {
    const confirmed = job.reference.facts.filter(({ status }) => status === "confirmed");
    if (!confirmed.length) continue;
    review.verdicts[job.key] ??= {};
    for (const { id } of confirmed) if (!Object.hasOwn(review.verdicts[job.key], id)) review.verdicts[job.key][id] = "needs_review";
  }
  writeJson(directory, path, review);
  return review.verdicts;
}

export function exportReport(directory, journal) {
  const judgments = readJudgments(directory, journal);
  const rows = journal.plan.jobs.map((job) => {
    const stored = journal.attempted[job.key];
    const outcome = stored?.outcome === "reserved" ? "interrupted" :
      stored?.outcome ?? (job.available ? "not_attempted" : "incompatible");
    return { ...job, ...stored, outcome, score: scoreResult(job.reference,
      { ...stored, outcome }, judgments[job.key]) };
  });
  const { modelIds } = journal.plan.settings;
  const groups = reportGroups(rows, modelIds);
  const paired = [];
  for (const [index, first] of modelIds.entries()) {
    for (const second of modelIds.slice(index + 1)) {
      const sameTransport = candidates[first].transport === candidates[second].transport;
      for (const language of ["de", "sw"]) {
        const left = rows.filter((row) => row.candidate === first && row.reference.status === "confirmed" &&
          row.reference.language === language);
        const right = left.map((row) => rows.find((other) =>
          other.candidate === second && other.sampleId === row.sampleId && other.audioSha256 === row.audioSha256 &&
          (!sameTransport || other.input.sha256 === row.input.sha256)));
        const matched = left.filter((row, i) => row.score.words && right[i]?.score.words);
        const matchedIds = new Set(matched.map(({ sampleId }) => sampleId));
        paired.push({ language, first, second, scope: sameTransport ? "same-payload" : "same-source-different-path",
          confirmed: left.length,
          bothScored: matched.length, firstAll: summarize(left), secondAll: summarize(right.filter(Boolean)),
          firstPaired: summarize(matched), secondPaired: summarize(right.filter((row) => matchedIds.has(row?.sampleId))),
          sampleIds: [...matchedIds] });
      }
    }
  }
  const totals = planTotals(journal.plan);
  const output = { ...journal.plan, jobs: undefined, totals, attempts: Object.keys(journal.attempted).length,
    stopReason: journal.stopReason ?? null, rows, groups, paired };
  writeJson(directory, "result.json", output);
  atomicWrite(directory, "report.md", renderReport(output));
  return output;
}

const percent = (value) => value == null ? "–" : `${(value * 100).toFixed(1)} %`;
const usd = (value) => value == null ? "–" : `$${value.toFixed(5)}`;
const ms = (value) => value == null ? "–" : Math.round(value);
const cell = (value) => String(value).replace(/[\r\n|<>]/g, " ");

function renderReport(result) {
  const table = result.groups.filter(({ dimension }) => ["all", "language"].includes(dimension))
    .map((g) => `| ${g.candidate} | ${g.value} | ${g.n} | ${g.confirmed} | ${g.scored} | ${percent(g.wer)} | ${percent(g.cer)} | ${percent(g.exactRate)} | ${g.facts.incorrect}/${g.facts.needs_review}/${g.facts.no_result} | ${ms(g.timings.requestMs?.median)} / ${ms(g.timings.requestMs?.p90)} | ${usd(g.costUsd)} (${g.costCoverage}/${g.n}) | ${g.failures} (${percent(g.failureRate)}) | ${g.timeouts} |`);
  const pairs = result.paired.map((p) => `| ${p.first} / ${p.second} | ${p.scope} | ${p.language} | ${p.confirmed} | ${p.bothScored} | ${percent(p.firstPaired.wer)} / ${percent(p.secondPaired.wer)} | ${p.firstAll.failures} / ${p.secondAll.failures} |`);
  const samples = result.rows.map((r) => `| ${r.sampleId} | ${r.candidate} | ${cell(r.providerReportedModel ?? r.sessionReportedModel ?? "–")} | ${r.input.format} | ${r.outcome} | ${percent(r.score.wer)} | ${percent(r.score.cer)} | ${r.score.words ? [r.score.words.deletions, r.score.words.substitutions, r.score.words.insertions].join("/") : "–"} | ${r.score.facts.map(({ id, verdict }) => `${id}=${verdict}`).join(", ") || "–"} |`);
  return [
    "# Lokaler STT-Benchmark", "",
    `Plan \`${result.fingerprint}\` · ${result.candidateVersion}`,
    `${result.totals.samples} Aufnahmen, ${result.totals.confirmedSamples} bestätigte Wortlaute, ${result.attempts}/${result.totals.requests} reservierte Versuche.`,
    ...(result.stopReason ? [`Ausführung unterbrochen (\`${result.stopReason}\`).`] : []),
    "Bei kleinen Stichproben sind Unterschiede explorativ. WER/CER beziehen sich auf abgeschlossene, bewertbare Paare. Exact Match und Fehlerquote zählen fehlende Ergebnisse mit. Abrechnungsschätzungen zeigen ihre Abdeckung.", "",
    "| Modellpfad | Sprache | Samples | Bestätigt | Bewertet | WER | CER | Exact Match | Fakten falsch/offen/ohne Ergebnis | Request Median / P90 ms | Kosten (Abdeckung) | Fehler oder ausstehend | Timeouts |",
    "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- | --- | ---: |", ...table, "",
    "## Gepaarte Vergleiche", "",
    "| Paar | Eingabegleichheit | Sprache | Bestätigt | Beide bewertet | Gepaarte WER | Fehler / ausstehend je Kandidat |",
    "| --- | --- | --- | ---: | ---: | --- | --- |", ...pairs, "",
    "## Laufzeit und Kosten pro Modellpfad", "",
    "| Modellpfad | Replay Median / P90 ms | Commit-Ack Median / P90 ms | Finalisierung Median / P90 ms | USD/Aufnahme | USD/Audiominute | USD/Erfolg |",
    "| --- | --- | --- | --- | ---: | ---: | ---: |",
    ...result.groups.filter(({ dimension }) => dimension === "all").map((g) =>
      `| ${g.candidate} | ${ms(g.timings.replayMs?.median)} / ${ms(g.timings.replayMs?.p90)} | ${ms(g.timings.commitAckMs?.median)} / ${ms(g.timings.commitAckMs?.p90)} | ${ms(g.timings.finalizationMs?.median)} / ${ms(g.timings.finalizationMs?.p90)} | ${usd(g.perRecordingUsd)} | ${usd(g.perAudioMinuteUsd)} | ${usd(g.perSuccessfulUsd)} |`), "",
    "## Einzelversuche", "",
    "| Sample | Modellpfad | gemeldetes Modell/Sessionmodell | Eingabe | Ergebnis | WER | CER | Auslassungen/Ersetzungen/Einfügungen | Faktenreview |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |", ...samples, "",
    "Die JSON-Datei enthält Upload-Datei- bzw. PCM-Hashes, Rohtexte, Gruppenmerkmale, Zeitmessungen je Transport, Wiederholungshinweise, Usage und Kostenbasis. Upload misst Request bis vollständige Antwort. WebSocket misst Verbindungsaufbau, Replay und bestätigtes Final mit separaten Commit-Messwerten. Produkt-End-to-End und WebRTC benötigen eigene Messungen.", "",
  ].join("\n");
}
