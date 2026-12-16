import { setTimeout as delay } from "node:timers/promises";

function safeServerDiagnosis(output) {
  const findings = [];
  if (/outside (the )?(filesystem|project) root|symlink.*outside/i.test(output)) findings.push('module symlink is outside the Next.js filesystem root');
  if (/EADDRINUSE/.test(output)) findings.push('Next.js port is already in use');
  if (/EACCES|EPERM/.test(output)) findings.push('Next.js could not access a required port or file');
  if (/Module not found|Cannot find module/.test(output)) findings.push('Next.js could not resolve a module');
  if (/Failed to compile|Compilation failed/.test(output)) findings.push('Next.js route compilation failed');
  if (/Error:|error -|⨯/.test(output) && findings.length === 0) findings.push('Next.js reported a startup or compilation error; output withheld to protect secrets');
  return findings.join('; ') || 'no recognized Next.js error in captured output';
}

/**
 * @param {string} url
 * @param {{ timeout?: number, appProcess?: { exitCode: number | null, signalCode: string | null, startupError?: string, output?: string }, method?: string, expectedStatuses?: number[], fetchImpl?: typeof fetch, signal?: AbortSignal }} [options]
 */
export async function waitHttp(url, { timeout = 120000, appProcess, method = 'GET', expectedStatuses = [200], fetchImpl = fetch, signal } = {}) {
  const until = Date.now() + timeout;
  let lastNetworkError = 'no response';
  while (Date.now() < until) {
    signal?.throwIfAborted();
    if (appProcess && (appProcess.exitCode !== null || appProcess.signalCode !== null || appProcess.startupError)) {
      throw new Error(`Local server exited before HTTP response (exit ${appProcess.exitCode ?? 'none'}, signal ${appProcess.signalCode ?? 'none'}, spawn ${appProcess.startupError ?? 'none'}): ${safeServerDiagnosis(appProcess.output ?? '')}`);
    }
    try {
      const attemptSignal = AbortSignal.timeout(2000);
      const response = await fetchImpl(url, {
        redirect: "error",
        method,
        headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
        body: method === 'POST' ? JSON.stringify({ cardIds: [] }) : undefined,
        signal: signal ? AbortSignal.any([signal, attemptSignal]) : attemptSignal,
      });
      if (expectedStatuses.includes(response.status)) return response.status;
      throw new Error(`Local server responded HTTP ${response.status} at ${new URL(url).pathname}; expected ${expectedStatuses.join('/')} (readiness only). ${safeServerDiagnosis(appProcess?.output ?? '')}`);
    } catch (error) {
      if (error.message.startsWith('Local server responded HTTP')) throw error;
      lastNetworkError = error.cause?.code || error.code || error.name || 'network error';
    }
    await delay(500, undefined, { signal });
  }
  throw new Error(`Local server unreachable at ${new URL(url).pathname} after ${timeout / 1000}s (${lastNetworkError}); ${safeServerDiagnosis(appProcess?.output ?? '')}`);
}
