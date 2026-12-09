import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, writeFile, rm, cp, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { createServerClient } from '@supabase/ssr';
import { waitHttp } from './sec01-health.mjs';

const root = resolve(import.meta.dirname, '..');
const work = await mkdtemp(join(tmpdir(), 'swahili-sec01-'));
const env = { ...process.env, HOME: work, SUPABASE_TELEMETRY_DISABLED: '1' };
for (const name of Object.keys(env)) if (/^(SUPABASE_|NEXT_PUBLIC_SUPABASE_)/.test(name)) delete env[name];
env.SUPABASE_TELEMETRY_DISABLED = '1';
const desktopSocket = process.env.HOME && join(process.env.HOME, '.docker/run/docker.sock');
if (!env.DOCKER_HOST && desktopSocket && existsSync(desktopSocket)) env.DOCKER_HOST = `unix://${desktopSocket}`;
let app;
let started = false;
let passed = 0;
const checks = [];

function command(bin, args, cwd = work, timeout = 300000) {
  const result = spawnSync(bin, args, { cwd, env, encoding: 'utf8', timeout, maxBuffer: 1024 * 1024 });
  if (result.status !== 0) {
    const output = String(result.stderr || result.stdout);
    const reason = /permission denied.*docker|docker.*permission denied/i.test(output) ? 'Docker socket permission denied'
      : /cannot connect to the docker daemon/i.test(output) ? 'Docker daemon unavailable'
      : /EADDRINUSE|address already in use/i.test(output) ? 'local port already in use'
      : /migration|syntax error/i.test(output) ? 'database migration failed'
      : result.error?.code || 'details withheld to protect secrets';
    throw new Error(`${args[0]} failed (exit ${result.status ?? 'none'}): ${reason}`);
  }
  return result.stdout;
}
async function port() {
  return new Promise((ok, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => { const p = server.address().port; server.close(() => ok(p)); });
  });
}
function check(name, fn) { return Promise.resolve().then(fn).then(() => { passed++; checks.push(`PASS ${name}`); }); }
function localUrl(value) {
  const url = new URL(value);
  assert.equal(url.protocol, 'http:');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  return url.origin;
}

try {
  command(join(root, 'node_modules/.bin/vitest'), ['run', 'src/app/api/cards/media/route.test.ts', 'src/app/api/cards/media/mediaAuthorization.integration.test.ts', 'src/lib/server/cardMediaUrls.test.ts', 'src/lib/server/sec01Health.test.ts'], root, 120000);
  checks.push('PASS SEC-01 unit tests');
  passed++;
  command('supabase', ['init']);
  const configPath = join(work, 'supabase/config.toml');
  let config = await readFile(configPath, 'utf8');
  config = config.replace(/^project_id = .*$/m, `project_id = "sec01-${process.pid}-${Date.now()}"`);
  const ports = new Set();
  config = await (async () => {
    const matches = [...config.matchAll(/^port = (\d+)$/gm)];
    for (const match of matches) { let p; do { p = await port(); } while (ports.has(p)); ports.add(p); config = config.replace(match[0], `port = ${p}`); }
    return config;
  })();
  config = config.replace(/^enable_confirmations = true$/m, 'enable_confirmations = false');
  config = config.replace(/^enabled = true$/m, 'enabled = true');
  await writeFile(configPath, config);
  const migrations = join(work, 'supabase/migrations');
  await mkdir(migrations, { recursive: true });
  await copyFile(join(root, 'supabase/local-bootstrap/20260816000000_core.sql'), join(migrations, '20260816000000_core.sql'));
  const { readdir } = await import('node:fs/promises');
  for (const file of (await readdir(join(root, 'supabase/migrations'))).filter(x => x.endsWith('.sql'))) await copyFile(join(root, 'supabase/migrations', file), join(migrations, file));
  started = true;
  command('supabase', ['start', '--workdir', work, '--exclude', 'studio,imgproxy,logflare,vector,realtime,mailpit,edge-runtime,postgres-meta,supavisor'], work, 600000);
  const status = command('supabase', ['status', '--workdir', work, '-o', 'env']);
  const vars = Object.fromEntries(status.split('\n').map(line => line.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map(m => [m[1], m[2].replace(/"$/, '')]));
  const api = localUrl(vars.API_URL);
  const anon = vars.ANON_KEY;
  const service = vars.SERVICE_ROLE_KEY;
  assert.ok(anon && service);
  await waitHttp(`${api}/auth/v1/health`);
  const admin = createClient(api, service, { auth: { persistSession: false } });
  const ownerA = '00000000-0000-4000-8000-0000000000a1';
  const ownerB = '00000000-0000-4000-8000-0000000000b2';
  const password = 'Synthetic-sec01-Password-123!';
  for (const [id, label] of [[ownerA, 'a'], [ownerB, 'b']]) {
    const { error } = await admin.auth.admin.createUser({ id, email: `sec01-${label}@example.invalid`, password, email_confirm: true });
    assert.ifError(error);
  }
  for (const bucket of ['card-images', 'card-audio']) {
    const { error } = await admin.storage.createBucket(bucket, { public: false }); assert.ifError(error);
    const path = `${ownerA}/fixture.${bucket === 'card-images' ? 'png' : 'wav'}`;
    const upload = await admin.storage.from(bucket).upload(path, new Uint8Array([0, 1, 2, 3]), { contentType: bucket === 'card-images' ? 'image/png' : 'audio/wav' });
    assert.ifError(upload.error);
  }
  const legacyUpload = await admin.storage.from('card-images').upload('legacy-fixture.png', new Uint8Array([0, 1, 2, 3]), { contentType: 'image/png' });
  assert.ifError(legacyUpload.error);
  const cardA = '00000000-0000-4000-8000-0000000000c1';
  const cardBad = '00000000-0000-4000-8000-0000000000c2';
  const cardForeign = '00000000-0000-4000-8000-0000000000c3';
  const cardLegacy = '00000000-0000-4000-8000-0000000000c4';
  const { error: cardsError } = await admin.from('cards').insert([
    { id: cardA, owner_key: ownerA, german_text: 'Test A', swahili_text: 'Test A', image_path: `${ownerA}/fixture.png`, audio_path: `${ownerA}/fixture.wav` },
    { id: cardBad, owner_key: ownerA, german_text: 'Test B', swahili_text: 'Test B', image_path: `${ownerA}/../escape.png` },
    { id: cardForeign, owner_key: ownerB, german_text: 'Test C', swahili_text: 'Test C', image_path: `${ownerA}/fixture.png` },
    { id: cardLegacy, owner_key: ownerA, german_text: 'Test D', swahili_text: 'Test D', image_path: 'legacy-fixture.png', audio_path: `${ownerA}/fixture.wav` },
  ]); assert.ifError(cardsError);

  const appDir = join(work, 'app');
  await mkdir(appDir);
  await cp(join(root, 'src'), join(appDir, 'src'), { recursive: true });
  for (const file of ['package.json', 'tsconfig.json', 'next.config.ts', 'postcss.config.mjs']) await copyFile(join(root, file), join(appDir, file));
  await symlink(join(root, 'node_modules'), join(appDir, 'node_modules'), 'dir');
  const appPort = await port();
  const appUrl = `http://127.0.0.1:${appPort}`;
  app = spawn(join(root, 'node_modules/.bin/next'), ['dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(appPort)], {
    cwd: appDir, env: { ...env, NEXT_PUBLIC_SUPABASE_URL: api, NEXT_PUBLIC_SUPABASE_ANON_KEY: anon, SUPABASE_URL: api, SUPABASE_SERVICE_ROLE_KEY: service, SUPABASE_STORAGE_BUCKET: 'card-images', NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true,
  });
  app.output = '';
  for (const stream of [app.stdout, app.stderr]) stream.on('data', chunk => { app.output = (app.output + chunk.toString()).slice(-16000); });
  app.on('error', error => { app.startupError = error.code || 'spawn error'; });
  await waitHttp(`${appUrl}/api/cards/media`, { appProcess: app, method: 'POST', expectedStatuses: [401] });
  async function session(label) {
    const jar = new Map();
    const client = createServerClient(api, anon, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: entries => entries.forEach(({ name, value }) => jar.set(name, value)) } });
    const { error } = await client.auth.signInWithPassword({ email: `sec01-${label}@example.invalid`, password }); assert.ifError(error);
    return { client, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') };
  }
  const sessionA = await session('a'); const sessionB = await session('b');
  const cookieA = sessionA.cookie; const cookieB = sessionB.cookie;
  async function post(ids, cookieValue) {
    const response = await fetch(`${appUrl}/api/cards/media`, { method: 'POST', headers: { 'content-type': 'application/json', ...(cookieValue ? { cookie: cookieValue } : {}) }, body: JSON.stringify({ cardIds: ids }), signal: AbortSignal.timeout(15000) });
    return [response, await response.json()];
  }
  await check('anonymous 401', async () => { const [r] = await post([cardA]); assert.equal(r.status, 401); });
  await check('owner A signed image/audio and private no-store', async () => { const [r, body] = await post([cardA], cookieA); assert.equal(r.status, 200); assert.match(r.headers.get('cache-control') || '', /private.*no-store/); for (const key of ['imageUrl', 'audioUrl']) { const url = body.media[cardA][key]; if (typeof url !== 'string' || new URL(url, api).origin !== api || !url.includes('token=')) throw new Error(`${key} is missing or is not a local signed URL`); } });
  await check('owner B cannot view A card', async () => { const [r, body] = await post([cardA], cookieB); assert.equal(r.status, 200); if (!body.media || Object.keys(body.media).length !== 0) throw new Error('B received media for A card'); });
  await check('mixed batch keeps owned media and quarantines unreviewed legacy image', async () => {
    const [r, body] = await post([cardA, cardLegacy, cardForeign], cookieA);
    assert.equal(r.status, 200);
    assert.match(r.headers.get('cache-control') || '', /private.*no-store/);
    if (!body.media?.[cardA]?.imageUrl || !body.media?.[cardA]?.audioUrl || !body.media?.[cardLegacy]?.audioUrl
      || body.media?.[cardLegacy]?.imageUrl !== null || body.media?.[cardForeign] !== undefined) {
      throw new Error('mixed batch authorization result is incorrect');
    }
    for (const card of [cardA, cardLegacy]) for (const url of [body.media[card].imageUrl, body.media[card].audioUrl]) {
      if (url && (!url.includes('token=') || new URL(url, api).origin !== api)) throw new Error('mixed batch returned a nonlocal or unsigned URL');
    }
  });
  await check('foreign path rejected', async () => { const [r, body] = await post([cardForeign], cookieB); assert.equal(r.status, 503); if (body.error !== 'media_unavailable') throw new Error('foreign path returned unexpected body'); });
  await check('invalid path rejected', async () => { const [r, body] = await post([cardBad], cookieA); assert.equal(r.status, 503); if (body.error !== 'media_unavailable') throw new Error('invalid path returned unexpected body'); });
  await check('B cannot write foreign media path via PostgREST', async () => {
    const { error } = await sessionB.client.from('cards').update({ image_path: `${ownerA}/fixture.png` }).eq('id', cardForeign);
    assert.ok(error);
  });
  await check('private storage denies B signing A image and audio', async () => {
    for (const [bucket, path] of [['card-images', 'fixture.png'], ['card-audio', 'fixture.wav']]) {
      const { data, error } = await sessionB.client.storage.from(bucket).createSignedUrl(`${ownerA}/${path}`, 60);
      assert.ok(error || !data?.signedUrl);
    }
  });
  console.log(checks.join('\n'));
  console.log(`SEC-01 PASS ${passed}/${passed}`);
} catch (error) {
  console.error(checks.join('\n'));
  const safeMessage = String(error.message).replace(/https?:\/\/\S+/gi, '[URL withheld]').replace(/eyJ[A-Za-z0-9._-]+/g, '[token withheld]').replace(/(?:token|cookie|authorization)=[^\s;,]+/gi, '[credential withheld]');
  console.error(`SEC-01 FAIL ${passed} checks passed: ${safeMessage}`);
  process.exitCode = 1;
} finally {
  if (app?.pid) {
    try { process.kill(-app.pid, 'SIGTERM'); } catch {}
    if (app.exitCode === null && app.signalCode === null) {
      await Promise.race([
        new Promise(resolve => app.once('exit', resolve)),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]);
      if (app.exitCode === null && app.signalCode === null) { try { process.kill(-app.pid, 'SIGKILL'); } catch {} }
    }
  }
  if (started) { try { command('supabase', ['stop', '--workdir', work, '--no-backup'], work, 120000); } catch (error) { console.error(`Cleanup: ${error.message}`); process.exitCode = 1; } }
  await rm(work, { recursive: true, force: true });
}
