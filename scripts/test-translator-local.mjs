import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { runProcess, startProcess } from "./local-qa-process.mjs";
import { localPort, prepareLocalApp, prepareSupabaseProject, readLocalSupabaseConfig, supabaseStartArgs } from "./local-supabase.mjs";
import { waitHttp } from "./sec01-health.mjs";

const root = resolve(import.meta.dirname, "..");
const projects = ["mobile-chromium", "translator-webkit"];
export const expectedPerProject = 6;

export function localEnvironment(source, home, platform) {
  const env = Object.fromEntries(["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL"]
    .filter((name) => typeof source[name] === "string")
    .map((name) => [name, source[name]]));
  return {
    ...env,
    DO_NOT_TRACK: "1",
    SUPABASE_TELEMETRY_DISABLED: "1",
    NEXT_TELEMETRY_DISABLED: "1",
    DOCKER_HOST: platform === "darwin" ? `unix://${join(home, ".docker/run/docker.sock")}` : "unix:///var/run/docker.sock",
  };
}

function succeeded(result) {
  return result.code === 0 && !result.timedOut;
}

export function failureReason(result) {
  const output = result.stderr + result.stdout;
  if (result.spawnError === "ENOENT") return "Programm fehlt im PATH";
  if (result.timedOut) return "Zeitlimit überschritten";
  if (/EADDRINUSE|address already in use|port is already allocated|port is already in use|ports are not available/i.test(output)) return "lokaler Port belegt";
  if (/permission denied|operation not permitted|\bEPERM\b/i.test(output)) return "lokaler Zugriff verweigert";
  if (/cannot connect to the docker daemon|is the docker daemon running/i.test(output)) return "Docker-Daemon nicht erreichbar";
  if (/migration|SQLSTATE/i.test(output)) return "Supabase-Migration fehlgeschlagen";
  if (/image.*pull|pull access denied|toomanyrequests/i.test(output)) return "Container-Image konnte nicht geladen werden";
  return `Exit ${result.code ?? "unbekannt"}`;
}

export async function ensureDocker(run, {
  platform, desktopInstalled, log, signal, timeout = 120_000, pause = delay, now = Date.now,
}) {
  const probe = () => run("docker", ["info", "--format", "{{.ServerVersion}}"], { timeout: 5_000, signal });
  let info = await probe();
  if (succeeded(info)) return;
  if (info.spawnError || failureReason(info) === "lokaler Zugriff verweigert" ||
      platform !== "darwin" || !desktopInstalled) {
    throw new Error(`Docker nicht verfügbar (${failureReason(info)})`);
  }
  log("Docker Desktop wird gestartet. Warte auf den lokalen Daemon.");
  const opened = await run("open", ["-a", "Docker"], { timeout: 15_000, signal });
  if (!succeeded(opened)) throw new Error(`Docker Desktop konnte nicht gestartet werden (${failureReason(opened)})`);
  const deadline = now() + timeout;
  while (now() < deadline) {
    info = await probe();
    if (succeeded(info)) return;
    if (failureReason(info) === "lokaler Zugriff verweigert") break;
    await pause(Math.min(1000, Math.max(0, deadline - now())), undefined, { signal });
  }
  throw new Error(`Docker Desktop wurde nicht betriebsbereit (${failureReason(info)})`);
}

export function browserResult(result, expectedCount = expectedPerProject) {
  const totals = { PASS: 0, FAIL: 0, SKIP: 0, BLOCKED: 0 };
  const perProject = Object.fromEntries(projects.map((project) => [project, 0]));
  const cases = [];
  let report;
  try { report = JSON.parse(result.stdout); } catch { /* Missing JSON means no verified run. */ }
  function visit(suite) {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const name = test.projectName;
        const actual = test.results?.[0]?.status;
        const cannotLaunch = test.results?.[0]?.errors?.some(({ message }) =>
          /browserType\.launch|Executable doesn't exist/.test(message ?? ""));
        const outcome = cannotLaunch || test.results?.length > 1 ? "BLOCKED" :
          actual === "passed" && test.status === "expected" && test.expectedStatus === "passed"
          ? "PASS" : actual === "skipped" || test.status === "skipped" ? "SKIP"
          : actual === "failed" || actual === "timedOut" ? "FAIL" : "BLOCKED";
        totals[outcome]++;
        if (Object.hasOwn(perProject, name)) perProject[name]++;
        cases.push({ project: projects.includes(name) ? name : "unknown", line: spec.line ?? null, outcome });
      }
    }
    for (const child of suite.suites ?? []) visit(child);
  }
  for (const suite of report?.suites ?? []) visit(suite);
  const complete = projects.every((project) => perProject[project] === expectedCount) &&
    cases.length === expectedCount * projects.length;
  for (const project of projects) totals.BLOCKED += Math.max(0, expectedCount - perProject[project]);
  const outcome = totals.FAIL && !result.timedOut ? "FAIL" :
    !succeeded(result) || !complete || report?.errors?.length || totals.SKIP || totals.BLOCKED ? "BLOCKED" : "PASS";
  return { outcome, totals, cases };
}

async function createLocalUser(api, service, signal) {
  const account = { email: `translator-${randomUUID()}@example.invalid`, password: randomUUID() + "aA1!" };
  try {
    const response = await fetch(`${api}/auth/v1/admin/users`, {
      method: "POST",
      redirect: "error",
      headers: { apikey: service, Authorization: `Bearer ${service}`, "content-type": "application/json" },
      body: JSON.stringify({ ...account, email_confirm: true }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    });
    if (response.ok && typeof (await response.json()).id === "string") return account;
  } catch { /* Do not include authentication response data in output. */ }
  throw new Error("Synthetisches Testkonto konnte nicht erstellt werden");
}

export async function runTranslatorLocal({
  signal, log = console.log, sourceEnv = process.env, platform = process.platform, home = homedir(),
  command = runProcess, spawnApp = startProcess, allocatePort = localPort, prepareProject = prepareSupabaseProject,
  prepareApp = prepareLocalApp, wait = waitHttp, createUser = createLocalUser, docker = ensureDocker,
  desktopInstalled = existsSync("/Applications/Docker.app") || existsSync(join(home, "Applications/Docker.app")),
}) {
  const artifacts = await mkdtemp(join(tmpdir(), "swahili-translator-results-"));
  const work = await mkdtemp(join(tmpdir(), "swahili-translator-qa-"));
  const projectId = `translator-qa-${randomUUID().slice(0, 12)}`;
  const env = { ...localEnvironment(sourceEnv, home, platform), DOCKER_CONFIG: join(work, "docker-config") };
  let supabaseAttempted = false;
  let app;
  let stage = "Docker-Prüfung";
  let summary = { outcome: "BLOCKED", totals: { PASS: 0, FAIL: 0, SKIP: 0, BLOCKED: expectedPerProject * projects.length }, cases: [] };
  const run = (binary, args, options) => command(binary, args, { cwd: work, env, ...options });
  async function requireSuccess(binary, args, timeout, operationSignal = signal) {
    const result = await run(binary, args, { timeout, signal: operationSignal });
    if (!succeeded(result)) throw new Error(failureReason(result));
    return result.stdout;
  }
  try {
    log("Prüfe lokalen Docker-Daemon.");
    await docker(run, { platform, desktopInstalled, log, signal });
    stage = "Supabase-Projekt vorbereiten";
    await requireSuccess("supabase", ["init", "--workdir", work, "--yes"], 30_000);
    const { apiPort, ports } = await prepareProject(root, work, projectId, allocatePort);
    stage = "Supabase starten";
    log(`Starte isoliertes Supabase-Projekt ${projectId}.`);
    supabaseAttempted = true;
    await requireSuccess("supabase", [...supabaseStartArgs, "--workdir", work, "--yes"], 600_000);
    stage = "Lokale Supabase-Konfiguration und Readiness";
    const { api, anon, service } = readLocalSupabaseConfig(
      await requireSuccess("supabase", ["status", "--workdir", work, "-o", "env"], 30_000), apiPort,
    );
    const portBinding = await requireSuccess("docker", ["port", `supabase_kong_${projectId}`, "8000/tcp"], 10_000);
    if (!portBinding.trim().split("\n").some((binding) =>
      /^(?:127\.0\.0\.1|0\.0\.0\.0|\[::\]):[0-9]+$/.test(binding) && binding.endsWith(`:${apiPort}`)
    )) throw new Error("Docker-Port gehört nicht zum erwarteten lokalen API-Endpunkt");
    await wait(`${api}/auth/v1/health`, { timeout: 60_000, signal });
    stage = "Synthetisches Testkonto";
    const account = await createUser(api, service, signal);
    const secondAccount = await createUser(api, service, signal);

    stage = "Frischen Next.js-Server starten";
    const appDir = await prepareApp(root, work, { browserTests: true });
    const readiness = join(appDir, "src/app/api/translator-local-qa");
    await mkdir(readiness);
    await writeFile(join(readiness, "route.ts"), `export function GET() { return new Response("${projectId}"); }\n`);
    let port;
    do { port = await allocatePort(); } while (ports.has(port));
    const appUrl = `http://127.0.0.1:${port}`;
    const directedRealtime = sourceEnv.TRANSLATOR_LOCAL_QA_DIRECTED_REALTIME === "1";
    const dualSpeaker = directedRealtime || sourceEnv.TRANSLATOR_LOCAL_QA_DUAL_SPEAKER === "1";
    const azurePreview = sourceEnv.TRANSLATOR_LOCAL_QA_AZURE_PREVIEW === "1";
    const appEnv = {
      ...env,
      NEXT_PUBLIC_SUPABASE_URL: api,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: anon,
      SUPABASE_URL: api,
      SUPABASE_SERVICE_ROLE_KEY: service,
      OPENAI_API_KEY: "",
      AZURE_SPEECH_KEY: "",
      ...(dualSpeaker ? { VERCEL: "1", VERCEL_ENV: "preview",
        TRANSLATOR_STT_PREVIEW_PROFILE: directedRealtime ? "gpt-transcribe-dual-speaker-realtime" : "gpt-transcribe-dual-speaker" } : {}),
      ...(directedRealtime ? { NEXT_PUBLIC_CLASSIC_REALTIME_WEBKIT_ENABLED: "true", NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED: "true" } : {}),
      ...(azurePreview ? {
        VERCEL_ENV: "preview",
        TRANSLATOR_AZURE_PREVIEW_ENABLED: "true",
        TRANSLATOR_TTS_PROVIDER_DE: "azure",
        TRANSLATOR_TTS_PROVIDER_SW: "azure",
      } : {}),
      ...(sourceEnv.TRANSLATOR_LOCAL_QA_AUDIO_COMPARISON === "1" ? {
        AUDIO_COMPARISON_ENABLED: "true",
        AUDIO_COMPARISON_TEST_SUPABASE_URL: api,
        AUDIO_COMPARISON_TEST_EMAIL: account.email,
        TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT: sourceEnv.TRANSLATOR_LOCAL_QA_AUDIO_FORMAT,
      } : {}),
      NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED: "false",
    };
    signal.throwIfAborted();
    log("Starte und verifiziere den eigenen Next.js-Server.");
    app = spawnApp(join(root, "node_modules/.bin/next"),
      ["dev", "--webpack", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: appDir, env: appEnv });
    await wait(`${appUrl}/api/translator-local-qa`, {
      appProcess: app, signal,
      fetchImpl: async (url, options) => {
        const response = await fetch(url, options);
        if (response.status === 200 && await response.clone().text() !== projectId) {
          throw new Error("Local server responded with a different QA instance ID");
        }
        return response;
      },
    });

    stage = "Playwright";
    log("Prüfe Chromium und WebKit mit einem Worker.");
    const result = await command(join(root, "node_modules/.bin/playwright"), [
      "test", "e2e/translator-mobile.spec.mjs", "--project=mobile-chromium", "--project=translator-webkit",
      "--workers=1", "--retries=0", "--trace=off", "--reporter=json", "--output", artifacts,
    ], {
      cwd: appDir, timeout: 600_000, signal, gracefulSignal: "SIGINT",
      env: {
        ...env,
        PLAYWRIGHT_TRANSLATOR_AUDIO_RECOVERY: sourceEnv.TRANSLATOR_LOCAL_QA_AUDIO_RECOVERY ?? "0",
        PLAYWRIGHT_TRANSLATOR_AUDIO_COMPARISON: sourceEnv.TRANSLATOR_LOCAL_QA_AUDIO_COMPARISON ?? "0",
        PLAYWRIGHT_TRANSLATOR_WEBKIT: "1",
        PLAYWRIGHT_TRANSLATOR_DUAL_SPEAKER: dualSpeaker ? "1" : "0",
        PLAYWRIGHT_TRANSLATOR_DIRECTED_REALTIME: directedRealtime ? "1" : "0",
        PLAYWRIGHT_TRANSLATOR_AZURE_PREVIEW: azurePreview ? "1" : "0",
        PLAYWRIGHT_TRANSLATOR_MP3: azurePreview ? "1" : "0",
        PLAYWRIGHT_BASE_URL: appUrl,
        PLAYWRIGHT_SKIP_WEBSERVER: "1",
        PLAYWRIGHT_TEST_EMAIL: account.email,
        PLAYWRIGHT_TEST_PASSWORD: account.password,
        PLAYWRIGHT_SECOND_TEST_EMAIL: secondAccount.email,
        PLAYWRIGHT_SECOND_TEST_PASSWORD: secondAccount.password,
      },
    });
    summary = browserResult(result, expectedPerProject + (sourceEnv.TRANSLATOR_LOCAL_QA_AUDIO_RECOVERY === "1" ? 1 : 0));
    log(`Browser ${summary.outcome}. PASS ${summary.totals.PASS}, FAIL ${summary.totals.FAIL}, SKIP ${summary.totals.SKIP}, BLOCKED ${summary.totals.BLOCKED}.`);
    for (const test of summary.cases) {
      if (test.outcome !== "PASS") log(`${test.outcome} ${test.project} translator-mobile.spec.mjs:${test.line ?? "?"}`);
    }
    if (summary.outcome === "BLOCKED" && !succeeded(result)) {
      log(/Executable doesn't exist/i.test(result.stdout + result.stderr)
        ? "Playwright-Browser fehlt oder ist nicht erreichbar."
        : `Playwright nicht vollständig ausgeführt (${failureReason(result)}).`);
    }
  } catch (error) {
    const reason = signal.aborted ? "abgebrochen" :
      ["Frischen Next.js-Server starten", "Lokale Supabase-Konfiguration und Readiness"].includes(stage) &&
        /^(Local server|Supabase status|Local Supabase credentials|Docker-Port)/.test(error.message)
        ? error.message
        : stage === "Docker-Prüfung" && /^Docker/.test(error.message) ? error.message
        : error.code === "EPERM" || error.code === "EACCES" ? "lokaler Zugriff verweigert"
        : error.code === "EADDRINUSE" ? "lokaler Port belegt"
        : /^(Programm fehlt|Zeitlimit überschritten|lokaler |Docker-Daemon|Supabase-Migration|Container-Image|Exit |Synthetisches Testkonto)/.test(error.message)
          ? error.message : "weitere Prozessdetails ausgeblendet";
    log(`BLOCKED ${stage} (${reason}).`);
  } finally {
    const cleanupFailures = [];
    if (app) {
      try { await app.stop(); } catch { cleanupFailures.push("Next.js"); }
    }
    if (supabaseAttempted) {
      try {
        await requireSuccess("supabase", ["stop", "--workdir", work, "--project-id", projectId, "--no-backup"], 120_000, null);
      } catch { cleanupFailures.push("Supabase"); }
    }
    if (!cleanupFailures.length) {
      try { await rm(work, { recursive: true, force: true }); } catch { cleanupFailures.push("Arbeitsverzeichnis"); }
    }
    if (cleanupFailures.length) {
      summary = { ...summary, outcome: "BLOCKED", cleanupFailures, recovery: { projectId, work } };
      log(`BLOCKED Cleanup (${cleanupFailures.join(", ")}). Projekt ${projectId}, Arbeitsverzeichnis ${work}.`);
    }
    if (signal.aborted) summary.outcome = "BLOCKED";
    await writeFile(join(artifacts, "summary.json"), JSON.stringify(summary, null, 2) + "\n");
    log(`Translator QA ${summary.outcome}. Lokale Artefakte ${artifacts}`);
  }
  return summary;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.on("SIGINT", cancel);
  process.on("SIGTERM", cancel);
  try {
    const { outcome } = await runTranslatorLocal({ signal: controller.signal });
    process.exitCode = controller.signal.aborted ? 130 : outcome === "PASS" ? 0 : outcome === "FAIL" ? 1 : 2;
  } catch {
    console.error("Translator QA BLOCKED. Temporäre Verzeichnisse oder Ergebnisdatei konnten nicht geschrieben werden.");
    process.exitCode = 2;
  } finally {
    process.off("SIGINT", cancel);
    process.off("SIGTERM", cancel);
  }
}
