import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

export function startProcess(executable, args, { cwd, env }) {
  const child = spawn(executable, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  let spawnError;
  let closed = false;
  child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout = (stdout + chunk).slice(-4_000_000); });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr = (stderr + chunk).slice(-32_000); });
  child.on("error", (error) => { spawnError = error.code; });
  const result = new Promise((resolve) => child.once("close", (code, signal) => {
    closed = true;
    resolve({ code, signal, stdout, stderr, spawnError });
  }));

  const send = (signal, group) => {
    if (!child.pid) return;
    try {
      process.kill(group ? -child.pid : child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  };

  async function stop(firstSignal = "SIGTERM", group = true) {
    if (closed) return;
    send(firstSignal, group);
    await Promise.race([result, delay(8_000, undefined, { ref: false })]);
    if (closed) return;
    send("SIGKILL", true);
    await Promise.race([result, delay(3_000, undefined, { ref: false })]);
    if (!closed) throw new Error("Owned process did not exit after termination");
  }

  return {
    result,
    stop,
    get exitCode() { return child.exitCode; },
    get signalCode() { return child.signalCode; },
    get startupError() { return spawnError; },
    get output() { return stdout + stderr; },
  };
}

export async function runProcess(executable, args, options) {
  const { signal, timeout, gracefulSignal, ...spawnOptions } = options;
  signal?.throwIfAborted();
  const process = startProcess(executable, args, spawnOptions);
  const deadline = AbortSignal.timeout(timeout);
  const stopSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  let onAbort;
  try {
    const finished = await Promise.race([
      process.result,
      new Promise((resolve) => {
        onAbort = () => resolve(null);
        if (stopSignal.aborted) onAbort();
        else stopSignal.addEventListener("abort", onAbort, { once: true });
      }),
    ]);
    if (finished) return finished;
    await process.stop(gracefulSignal, !gracefulSignal);
    signal?.throwIfAborted();
    return { ...(await process.result), timedOut: true };
  } finally {
    stopSignal.removeEventListener("abort", onAbort);
  }
}
