import { copyFile, cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join } from "node:path";

export const supabaseStartArgs = ["start", "--exclude", "studio,imgproxy,logflare,vector,realtime,mailpit,edge-runtime,postgres-meta,supavisor"];

export async function localPort() {
  const server = createServer();
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

export async function prepareSupabaseProject(root, work, projectId, allocatePort = localPort) {
  const configPath = join(work, "supabase/config.toml");
  let config = await readFile(configPath, "utf8");
  if (!/^project_id = .*$/m.test(config)) throw new Error("Missing local project ID");
  config = config.replace(/^project_id = .*$/m, `project_id = "${projectId}"`);
  const ports = new Set();
  for (const match of [...config.matchAll(/^(port|shadow_port|inspector_port|smtp_port|pop3_port|vector_port) = (\d+)$/gm)]) {
    let port;
    do { port = await allocatePort(); } while (ports.has(port));
    ports.add(port);
    config = config.replace(match[0], `${match[1]} = ${port}`);
  }
  const apiPort = Number(config.match(/^\[api\]\s*\n(?:[^[]*?)^port = (\d+)$/m)?.[1]);
  if (!ports.has(apiPort)) throw new Error("Missing allocated Supabase API port");
  config = config.replace(/^enable_confirmations = true$/m, "enable_confirmations = false");
  // The checked-in bootstrap and migrations are the full local schema.
  config = config.replace(/(^\[db\.seed\]\s*\n[^[]*?^enabled = )true$/m, "$1false");
  await writeFile(configPath, config);
  const migrations = join(work, "supabase/migrations");
  await mkdir(migrations, { recursive: true });
  await copyFile(join(root, "supabase/local-bootstrap/20260816000000_core.sql"), join(migrations, "20260816000000_core.sql"));
  for (const name of await readdir(join(root, "supabase/migrations"))) {
    if (name.endsWith(".sql")) await copyFile(join(root, "supabase/migrations", name), join(migrations, name));
  }
  return { apiPort, ports };
}

export function readLocalSupabaseConfig(output, apiPort) {
  const values = Object.fromEntries([...output.matchAll(/^([A-Z_]+)=(?:"([^"\r\n]*)"|([^\s"']+))\r?$/gm)]
    .map(([, key, quoted, plain]) => [key, quoted ?? plain]));
  const allowed = [`http://127.0.0.1:${apiPort}`, `http://localhost:${apiPort}`];
  if (!Number.isInteger(apiPort) || !allowed.includes(values.API_URL)) {
    throw new Error("Supabase status did not return this project's allocated loopback API");
  }
  const anon = values.ANON_KEY;
  const service = values.SERVICE_ROLE_KEY;
  if (!anon || !service || anon === service) throw new Error("Local Supabase credentials missing or invalid");
  return { api: allowed[0], anon, service };
}

export async function prepareLocalApp(root, work, { browserTests = false } = {}) {
  const app = join(work, "app");
  await mkdir(app);
  await cp(join(root, "src"), join(app, "src"), { recursive: true });
  for (const name of ["package.json", "tsconfig.json", "next.config.ts", "postcss.config.mjs"]) {
    await copyFile(join(root, name), join(app, name));
  }
  if (browserTests) {
    await copyFile(join(root, "playwright.config.cjs"), join(app, "playwright.config.cjs"));
    await mkdir(join(app, "e2e"));
    await copyFile(join(root, "e2e/translator-mobile.spec.mjs"), join(app, "e2e/translator-mobile.spec.mjs"));
    await cp(join(root, "e2e/fixtures"), join(app, "e2e/fixtures"), { recursive: true });
    await cp(join(root, "public"), join(app, "public"), { recursive: true });
  }
  await symlink(join(root, "node_modules"), join(app, "node_modules"), "dir");
  return app;
}
