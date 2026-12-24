import { randomUUID } from "node:crypto";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

export function writePrivate(path, value) {
  return writeFile(path, JSON.stringify(value, null, 2) + "\n", { mode: 0o600, flag: "wx", flush: true });
}

export function checkpoint(directory, execute, signal) {
  return async (pair, request, config, index) => {
    const intentPath = join(directory, `attempt-${index + 1}.json`);
    const resultPath = join(directory, `result-${index + 1}.json`);
    const planned = { caseId: pair.item.id, strategy: request.strategy, promptHash: request.promptHash };
    let intent;
    try {
      intent = await readJson(intentPath);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (intent) {
      if (JSON.stringify(intent.planned) !== JSON.stringify(planned)) {
        throw new Error("Checkpoint does not match plan");
      }
      try {
        const result = await readJson(resultPath);
        if (result.slot !== intent.slot) throw new Error("Checkpoint slot mismatch");
        return result;
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
        throw new Error("Uncertain provider dispatch", { cause: "uncertain_dispatch" });
      }
    }
    signal?.throwIfAborted();
    const orphan = await lstat(resultPath).catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (orphan) throw new Error("Result has no matching intent", { cause: "uncertain_dispatch" });
    signal?.throwIfAborted();
    // The exclusive, durable intent must exist before the call. Concurrent
    // invocations cannot both acquire it, even between the read and the write.
    const slot = randomUUID();
    await writePrivate(intentPath, { planned, slot });
    const result = { ...await execute(pair, request, config), slot };
    await writePrivate(resultPath, result);
    return result;
  };
}
