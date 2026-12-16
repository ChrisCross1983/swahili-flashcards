import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { test } from "node:test";
import { runProcess } from "./local-qa-process.mjs";
import { prepareSupabaseProject, readLocalSupabaseConfig } from "./local-supabase.mjs";
import { browserResult, ensureDocker, expectedPerProject, localEnvironment, runTranslatorLocal } from "./test-translator-local.mjs";

const ok = { code: 0, stdout: "", stderr: "" };
const offline = { ...ok, code: 1, stderr: "Cannot connect to the Docker daemon" };

function report(statuses = Array(2 * expectedPerProject).fill("passed")) {
  let index = 0;
  const suites = ["mobile-chromium", "translator-webkit"].map((projectName) => ({
    specs: Array.from({ length: expectedPerProject }, (_, n) => {
      const status = statuses[index++];
      return {
        line: n + 1,
        tests: [{ projectName, status: status === "passed" ? "expected" : "unexpected",
          expectedStatus: "passed", results: [{ status }] }],
      };
    }),
  }));
  return { ...ok, code: statuses.includes("failed") ? 1 : 0, stdout: JSON.stringify({ suites, errors: [] }) };
}

test("inherits runtime paths and discards Supabase, provider, proxy and Docker overrides", () => {
  const clean = localEnvironment({
    PATH: "/bin", HOME: "/users/test", OPENAI_API_KEY: "external", HTTPS_PROXY: "external",
    DOCKER_HOST: "tcp://external:2375", SUPABASE_ACCESS_TOKEN: "external", PLAYWRIGHT_TEST_PASSWORD: "external",
    NEXT_PUBLIC_SUPABASE_URL: "https://external", SUPABASE_SERVICE_ROLE_KEY: "external", NODE_OPTIONS: "external",
  }, "/users/test", "darwin");
  assert.equal(clean.DOCKER_HOST, "unix:///users/test/.docker/run/docker.sock");
  assert.equal(clean.PATH, "/bin");
  assert.ok(!JSON.stringify(clean).includes("external"));
});

test("replaces every configured port and uses only the allocated API origin", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "translator-unit-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, "supabase"));
  await writeFile(join(directory, "supabase/config.toml"), [
    'project_id = "old"', "[api]", "port = 54321", "[db]", "port = 54322",
    "shadow_port = 54320", "[db.seed]", "enabled = true",
  ].join("\n"));
  const slots = [49161, 49161, 49162, 49163];
  const { apiPort, ports } = await prepareSupabaseProject(
    join(import.meta.dirname, ".."), directory, "translator-qa-test", async () => slots.shift(),
  );
  assert.equal(apiPort, 49161);
  assert.deepEqual([...ports], [49161, 49162, 49163]);
  assert.match(await readFile(join(directory, "supabase/config.toml"), "utf8"), /shadow_port = 49163/);
  assert.match(await readFile(join(directory, "supabase/config.toml"), "utf8"), /\[db.seed\]\nenabled = false/);
  assert.equal(readLocalSupabaseConfig('API_URL="http://localhost:49161"\nANON_KEY="a"\nSERVICE_ROLE_KEY="s"', apiPort).api, "http://127.0.0.1:49161");
  for (const url of ["https://prod.invalid", "http://localhost:54321", "http://127.0.0.1:49161/?other=1"]) {
    assert.throws(() => readLocalSupabaseConfig(`API_URL="${url}"\nANON_KEY="a"\nSERVICE_ROLE_KEY="s"`, apiPort), /allocated loopback/);
  }
  assert.throws(() => readLocalSupabaseConfig('API_URL="http://127.0.0.1:49161"\nANON_KEY="a"', apiPort), /credentials/);
});

test("already running Docker does not open Desktop", async () => {
  const calls = [];
  await ensureDocker(async (name) => { calls.push(name); return ok; }, {
    platform: "darwin", desktopInstalled: true, log() {},
  });
  assert.deepEqual(calls, ["docker"]);
});

test("starts Docker Desktop and checks readiness again", async () => {
  const calls = [];
  await ensureDocker(async (name, args) => {
    calls.push([name, ...args]);
    return calls.length === 1 ? offline : ok;
  }, { platform: "darwin", desktopInstalled: true, log() {} });
  assert.deepEqual(calls[1], ["open", "-a", "Docker"]);
  assert.equal(calls[2][0], "docker");
});

test("reports open failure, a missing executable and a readiness timeout", async () => {
  const options = { platform: "darwin", desktopInstalled: true, log() {} };
  await assert.rejects(ensureDocker(async (name) => name === "open" ? { ...ok, code: 1 } : offline, options), /nicht gestartet/);
  await assert.rejects(ensureDocker(async () => ({ ...ok, code: null, spawnError: "ENOENT" }), options), /fehlt im PATH/);
  let current = 0;
  await assert.rejects(ensureDocker(async (name) => name === "open" ? ok : offline, {
    ...options, timeout: 100, now: () => current, pause: async (ms) => { current += ms; },
  }), /nicht betriebsbereit/);
});

test("requires all expected passes and recognises failures, skips and missing results", () => {
  assert.equal(browserResult(report()).outcome, "PASS");
  assert.equal(browserResult(report(["failed"])).outcome, "FAIL");
  assert.equal(browserResult(report(["skipped"])).totals.SKIP, 1);
  assert.equal(browserResult(report(["skipped"])).outcome, "BLOCKED");
  assert.equal(browserResult(ok).outcome, "BLOCKED");
  assert.equal(browserResult(report(Array(2 * expectedPerProject - 1).fill("passed"))).outcome, "BLOCKED");
  assert.equal(browserResult({ ...report(), timedOut: true }).outcome, "BLOCKED");
  const encoded = JSON.parse(report(["failed"]).stdout);
  encoded.suites[0].specs[0].tests[0].results[0].errors = [{ message: "browserType.launch: Executable doesn't exist" }];
  assert.equal(browserResult({ ...ok, code: 1, stdout: JSON.stringify(encoded) }).outcome, "BLOCKED");
});

test("process timeout and cancellation terminate an owned child", async () => {
  const args = ["-e", "setInterval(() => {}, 1000)"];
  assert.equal((await runProcess(process.execPath, args, { timeout: 100 })).timedOut, true);
  await assert.rejects(runProcess(process.execPath, args, { timeout: 5000, signal: AbortSignal.timeout(100) }),
    { name: "TimeoutError" });
});

async function scenario(t, options = {}) {
  const commandCalls = [];
  const output = [];
  const controller = new AbortController();
  const apiPort = 49161;
  let work;
  let appStopped = false;
  let userAttempted = false;
  const outcome = await runTranslatorLocal({
    signal: controller.signal,
    log: (message) => output.push(message),
    sourceEnv: { PATH: "/bin", OPENAI_API_KEY: "private-value", PLAYWRIGHT_TEST_PASSWORD: "private-value" },
    platform: "darwin", home: "/home/test", docker: async () => {},
    allocatePort: async () => 49162,
    prepareProject: async () => ({ apiPort, ports: new Set([apiPort]) }),
    prepareApp: async (_root, directory) => {
      const app = join(directory, "app");
      await mkdir(join(app, "src/app/api"), { recursive: true });
      return app;
    },
    wait: async () => {},
    spawnApp: (_binary, _args, launch) => {
      assert.equal(launch.env.OPENAI_API_KEY, "");
      assert.equal(launch.env.NEXT_PUBLIC_SUPABASE_URL, `http://127.0.0.1:${apiPort}`);
      assert.ok(!JSON.stringify(launch.env).includes("private-value"));
      return { stop: async () => { appStopped = true; } };
    },
    createUser: async () => {
      const email = userAttempted ? "second@example.invalid" : "fixture@example.invalid";
      userAttempted = true;
      if (options.accountFailure) throw new Error("Synthetisches Testkonto konnte nicht erstellt werden");
      return { email, password: "synthetic-password" };
    },
    command: async (binary, args, config) => {
      commandCalls.push([basename(binary), args[0]]);
      assert.ok(!JSON.stringify(config.env).includes("private-value"));
      if (args[0] === "init") work = config.cwd;
      if (args[0] === "start" && options.startFailure) return { ...ok, code: 1, stderr: options.startFailure };
      if (args[0] === "status") return { ...ok, stdout: `API_URL="${options.api ?? `http://127.0.0.1:${apiPort}`}"\nANON_KEY="local-a"\nSERVICE_ROLE_KEY="local-b"` };
      if (args[0] === "port") return { ...ok, stdout: `0.0.0.0:${options.boundPort ?? apiPort}\n` };
      if (basename(binary) === "playwright") {
        assert.equal(config.env.PLAYWRIGHT_TEST_PASSWORD, "synthetic-password");
        assert.equal(config.env.PLAYWRIGHT_SECOND_TEST_EMAIL, "second@example.invalid");
        assert.ok(!JSON.stringify(args).includes("synthetic-password"));
        assert.ok(args.includes("--workers=1") && args.includes("--retries=0") && args.includes("--trace=off"));
        assert.equal(config.env.PLAYWRIGHT_SKIP_WEBSERVER, "1");
        if (options.cancel) {
          controller.abort();
          config.signal.throwIfAborted();
        }
        return options.browser ?? report();
      }
      if (args[0] === "stop") {
        assert.ok(args.includes("--no-backup") && args.includes("--project-id"));
        assert.equal(config.signal, null);
        if (options.cleanupFailure) return { ...ok, code: 1 };
      }
      return ok;
    },
  });
  t.after(async () => {
    if (work) await rm(work, { recursive: true, force: true });
    const path = output.at(-1).match(/Lokale Artefakte (.*)$/)?.[1];
    if (path) {
      const log = await readFile(join(path, "summary.json"), "utf8");
      assert.ok(!/private-value|synthetic-password|local-b/.test(log));
      await rm(path, { recursive: true, force: true });
    }
  });
  assert.ok(!/private-value|synthetic-password|local-b/.test(output.join("\n")));
  return { ...outcome, output, commandCalls, appStopped, userAttempted };
}

test("runs and cleans up its own app and Supabase project on success", async (t) => {
  const result = await scenario(t);
  assert.equal(result.outcome, "PASS", result.output.join("\n"));
  assert.ok(result.appStopped);
  assert.deepEqual(result.commandCalls.at(-1), ["supabase", "stop"]);
});

test("cleans up partially started Supabase after a migration error or port conflict", async (t) => {
  for (const [startFailure, diagnosis] of [["SQLSTATE migration failed", /Migration/], ["bind: address already in use", /Port belegt/]]) {
    const result = await scenario(t, { startFailure });
    assert.equal(result.outcome, "BLOCKED");
    assert.ok(result.output.some((line) => diagnosis.test(line)));
    assert.deepEqual(result.commandCalls.at(-1), ["supabase", "stop"]);
    assert.equal(result.userAttempted, false);
  }
});

test("blocks account creation with a foreign endpoint or unexpected port binding", async (t) => {
  for (const invalid of [{ api: "https://production.invalid" }, { boundPort: 49170 }]) {
    const result = await scenario(t, invalid);
    assert.equal(result.outcome, "BLOCKED");
    assert.equal(result.userAttempted, false);
    assert.deepEqual(result.commandCalls.at(-1), ["supabase", "stop"]);
  }
});

test("reports unsuccessful account creation and still stops Supabase", async (t) => {
  const result = await scenario(t, { accountFailure: true });
  assert.equal(result.outcome, "BLOCKED");
  assert.ok(result.userAttempted);
  assert.deepEqual(result.commandCalls.at(-1), ["supabase", "stop"]);
});

test("cleans up on browser failure, interruption and unsuccessful cleanup", async (t) => {
  for (const [options, outcome] of [
    [{ browser: report(["failed"]) }, "FAIL"],
    [{ cancel: true }, "BLOCKED"],
    [{ cleanupFailure: true }, "BLOCKED"],
  ]) {
    const result = await scenario(t, options);
    assert.equal(result.outcome, outcome, result.output.join("\n"));
    assert.ok(result.appStopped);
    assert.deepEqual(result.commandCalls.at(-1), ["supabase", "stop"]);
    if (options.cleanupFailure) assert.deepEqual(result.cleanupFailures, ["Supabase"]);
  }
});
