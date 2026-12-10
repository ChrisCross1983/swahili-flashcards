import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { createClient } from '@supabase/supabase-js';
import { runProductionChecks } from './production-smoke-core.mjs';
import { hidden } from './production-smoke-input.mjs';
import { assignFixtureRoles, readOwnFixtures } from './production-smoke-fixtures.mjs';

const target = 'https://app.example.test';
const supabaseOrigin = 'https://db.example.test';
const ownCard = '00000000-0000-4000-8000-000000000001';
const legacyCard = '00000000-0000-4000-8000-000000000002';
const imageUrl = `${supabaseOrigin}/storage/v1/object/sign/card-images/fixture?token=redacted`;
const audioUrl = `${supabaseOrigin}/storage/v1/object/sign/card-audio/fixture?token=redacted`;
const response = (status, media) => new Response(JSON.stringify({ media }), {
  status, headers: { 'cache-control': 'private, no-store, max-age=0' },
});

test('public request runs independently; authenticated checks cannot count as passed', async () => {
  const calls = [];
  const checks = await runProductionChecks({ target, fetcher: async (url, options) => {
    calls.push({ url, options });
    return response(401, {});
  } });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.method, 'POST');
  assert.equal(calls[0].options.headers.cookie, undefined);
  assert.deepEqual(checks.map(check => check.status), ['PASS', 'SKIP', 'SKIP', 'SKIP', 'SKIP']);
});

test('authorized fixtures verify own, cross-owner, legacy and mixed responses without exposing URLs', async () => {
  const calls = [];
  const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', sessionB: 'b=secret', ownCard, legacyCard,
    inspectCardA: async () => ({ status: 'ok', card: { id: ownCard } }),
    fetcher: async (_url, options) => {
      const ids = JSON.parse(options.body).cardIds;
      calls.push({ ids, cookie: options.headers.cookie });
      if (!options.headers.cookie) return response(401, {});
      if (options.headers.cookie === 'b=secret') return response(200, {});
      return response(200, Object.fromEntries(ids.map(id => [id, id === ownCard
        ? { imageUrl, audioUrl } : { imageUrl: null, audioUrl: null }])));
    },
  });
  assert.equal(calls.length, 5);
  assert.deepEqual(checks.map(check => check.status), ['PASS', 'PASS', 'PASS', 'PASS', 'PASS']);
  assert.doesNotMatch(JSON.stringify(checks), /secret|token=|00000000/);
});

test('foreign media and redirects fail with fixed, sanitized reasons', async () => {
  const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', sessionB: 'b=secret', ownCard, legacyCard,
    inspectCardA: async () => ({ status: 'ok', card: { id: ownCard } }),
    fetcher: async (_url, options) => {
      if (!options.headers.cookie) return response(401, {});
      if (options.headers.cookie === 'b=secret') return response(200, { [ownCard]: { imageUrl } });
      if (JSON.parse(options.body).cardIds.length === 2) return new Response(null, { status: 302, headers: { location: 'https://bad.example' } });
      return response(200, { [ownCard]: { imageUrl, audioUrl }, [legacyCard]: { imageUrl: null } });
    },
  });
  assert.equal(checks[2].status, 'FAIL');
  assert.equal(checks[2].reason, 'cross_owner_media_exposed');
  assert.equal(checks[4].reason, 'redirect_rejected');
  assert.doesNotMatch(JSON.stringify(checks), /secret|token=|00000000/);
});

test('one-command public mode works against an isolated HTTP server', async t => {
  const server = createServer((_request, reply) => {
    reply.writeHead(401, { 'content-type': 'application/json' });
    reply.end('{"error":"auth_required"}');
  });
  try { await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  }); } catch (error) {
    if (error?.code === 'EPERM') return t.skip('sandbox blocks loopback listening');
    throw error;
  }
  try {
    const url = `http://127.0.0.1:${server.address().port}`;
    const result = await new Promise(resolve => {
      const child = spawn(process.execPath, ['scripts/production-smoke.mjs', '--url', url, '--confirm-url', url, '--allow-local'], { stdio: ['ignore', 'pipe', 'pipe'] });
      let output = '';
      child.stdout.on('data', data => { output += data; });
      child.on('close', code => resolve({ code, output }));
    });
    assert.equal(result.code, 2);
    const report = JSON.parse(result.output.trim().split('\n').at(-1));
    assert.equal(report.overall, 'INCOMPLETE');
    assert.deepEqual(report.checks.map(check => check.status), ['PASS', 'SKIP', 'SKIP', 'SKIP', 'SKIP']);
    assert.equal(report.deployment.independentlyVerified, false);
  } finally { server.close(); }
});

test('CLI reports public PASS and authenticated SKIP without a network dependency', async () => {
  const preload = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = async () => new Response(null, { status: 401 });');
  const result = await new Promise(resolve => {
    const child = spawn(process.execPath, ['--import', preload, 'scripts/production-smoke.mjs',
      '--url', target, '--confirm-url', target, '--deployment', 'f9ae75a'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.on('close', code => resolve({ code, output }));
  });
  assert.equal(result.code, 2);
  const report = JSON.parse(result.output.trim().split('\n').at(-1));
  assert.equal(report.overall, 'INCOMPLETE');
  assert.equal(report.deployment.suppliedCommit, 'f9ae75a');
  assert.deepEqual(report.checks.map(check => check.status), ['PASS', 'SKIP', 'SKIP', 'SKIP', 'SKIP']);
});

test('CLI reports BLOCKED when authenticated mode has no interactive terminal', async () => {
  const preload = 'data:text/javascript,' + encodeURIComponent('globalThis.fetch = async () => new Response(null, { status: 401 });');
  const result = await new Promise(resolve => {
    const child = spawn(process.execPath, ['--import', preload, 'scripts/production-smoke.mjs',
      '--url', target, '--confirm-url', target, '--auth'], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', data => { output += data; });
    child.on('close', code => resolve({ code, output }));
  });
  assert.equal(result.code, 2);
  const report = JSON.parse(result.output.trim().split('\n').at(-1));
  assert.deepEqual(report.checks.map(check => check.status), ['PASS', 'BLOCKED', 'BLOCKED', 'BLOCKED', 'BLOCKED']);
  assert.equal(report.checks[1].reason, 'interactive_terminal_required');
});

test('pasted hidden input handles chunked bracketed paste without echo or password trimming', async () => {
  const input = new PassThrough();
  input.isTTY = true;
  input.setRawMode = () => {};
  let visible = '';
  const output = { isTTY: true, write: chunk => { visible += chunk; } };
  const result = hidden('Passwort: ', { input, output, trim: false });
  input.write('\x1b[20');
  input.write('0~ leading and trailing \x1b[201~\r');
  assert.equal(await result, ' leading and trailing ');
  assert.equal(visible, 'Passwort: \n');
});

test('specific prerequisites distinguish A, B and card IDs; legacy can run despite missing own-card ID', async () => {
  const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', legacyCard,
    missingStatus: 'BLOCKED', missingReasons: { sessionB: 'account_B_login_failed', ownCard: 'own_card_id_invalid' },
    fetcher: async (_url, options) => {
      if (!options.headers.cookie) return response(401, {});
      return response(200, { [legacyCard]: { imageUrl: null, audioUrl: null } });
    },
  });
  assert.deepEqual(checks.map(check => check.status), ['PASS', 'BLOCKED', 'BLOCKED', 'PASS', 'BLOCKED']);
  assert.equal(checks[1].reason, 'own_card_id_invalid');
  assert.equal(checks[2].reason, 'account_B_login_failed');
  assert.equal(checks[4].reason, 'own_card_id_invalid');
});

test('legacy check still runs when the own-media check fails', async () => {
  const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', ownCard, legacyCard,
    fetcher: async (_url, options) => {
      if (!options.headers.cookie) return response(401, {});
      const ids = JSON.parse(options.body).cardIds;
      return response(200, Object.fromEntries(ids.filter(id => id === legacyCard).map(id => [id, { imageUrl: null, audioUrl: null }])));
    },
  });
  assert.equal(checks[1].status, 'FAIL');
  assert.equal(checks[3].status, 'PASS');
  assert.equal(checks[4].status, 'FAIL');
});

test('cross-owner PASS requires proof that A can read the specified card', async () => {
  let bRequests = 0;
  const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', sessionB: 'b=secret', ownCard,
    inspectCardA: async () => ({ status: 'ok', card: null }),
    fetcher: async (_url, options) => {
      if (!options.headers.cookie) return response(401, {});
      if (options.headers.cookie === 'b=secret') bRequests++;
      return response(200, {});
    },
  });
  assert.equal(checks[2].status, 'BLOCKED');
  assert.equal(checks[2].reason, 'cross_owner_fixture_not_owned_by_A');
  assert.equal(bRequests, 0);
});

test('owner visibility and missing media paths receive distinct sanitized diagnoses', async () => {
  const cases = [
    { entry: null, a: null, b: { id: ownCard }, expected: 'card_owned_by_B_not_A' },
    { entry: null, a: null, b: null, expected: 'card_missing_or_not_owned_by_A' },
    { entry: { imageUrl: null, audioUrl }, a: { image_path: null, audio_path: 'owned/audio.wav' }, expected: 'image_path_missing' },
    { entry: { imageUrl, audioUrl: null }, a: { image_path: 'owned/image.png', audio_path: null }, expected: 'audio_path_missing' },
    { entry: { imageUrl: null, audioUrl }, a: { image_path: 'legacy.png', audio_path: 'owned/audio.wav' }, expected: 'image_authorization_denied' },
    { entry: { imageUrl: 'https://other.example/storage/v1/object/sign/card-images/x?token=redacted', audioUrl }, a: null, expected: 'image_url_origin_mismatch' },
  ];
  for (const item of cases) {
    const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', ownCard, ownerA: 'owned',
      inspectCardA: async () => ({ status: 'ok', card: item.a }),
      inspectCardB: async () => ({ status: 'ok', card: item.b }),
      fetcher: async (_url, options) => {
        if (!options.headers.cookie) return response(401, {});
        return response(200, item.entry === null ? {} : { [ownCard]: item.entry });
      },
    });
    assert.equal(checks[1].reason, item.expected);
    assert.doesNotMatch(JSON.stringify(checks), /secret|token=|00000000/);
  }
});

test('HTTP 503 and malformed body remain distinct from authorization denial', async () => {
  for (const [result, expected] of [[response(503, {}), 'unexpected_http_503'],
    [new Response('{"wrong":true}', { status: 200, headers: { 'cache-control': 'private, no-store' } }), 'invalid_media_body']]) {
    const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', ownCard,
      fetcher: async (_url, options) => options.headers.cookie ? result.clone() : response(401, {}),
    });
    assert.equal(checks[1].reason, expected);
  }
});

function fixtureSession(userId, modernRows, legacyRows, calls) {
  return { userId, client: { from: table => {
    assert.equal(table, 'cards');
    const filters = [];
    const query = {
      select: columns => { assert.equal(columns, 'id,image_path,audio_path'); return query; },
      eq: (column, value) => { filters.push(['eq', column, value]); return query; },
      like: (column, value) => { filters.push(['like', column, value]); return query; },
      not: (column, operator, value) => { filters.push(['not', column, operator, value]); return query; },
      limit: count => { calls.push({ filters, count }); return Promise.resolve({ data: filters.some(item => item[0] === 'like') ? modernRows : legacyRows, error: null }); },
    };
    return query;
  } } };
}

test('automatic selection reads only each account own cards under owner filter', async () => {
  const calls = [];
  const owner = '00000000-0000-4000-8000-0000000000a1';
  const session = fixtureSession(owner,
    [{ id: ownCard, image_path: `${owner}/image.png`, audio_path: `${owner}/audio.wav` }],
    [{ id: legacyCard, image_path: 'legacy.png', audio_path: null }], calls);
  const fixtures = await readOwnFixtures(session);
  assert.equal(fixtures.modern.id, ownCard);
  assert.equal(fixtures.legacy.id, legacyCard);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => call.count <= 25 && call.filters.some(filter => filter[0] === 'eq' && filter[1] === 'owner_key' && filter[2] === owner)));
});

test('automatic selection ignores malformed paths and reports absent fixtures distinctly', async () => {
  const calls = [];
  const owner = '00000000-0000-4000-8000-0000000000a1';
  const session = fixtureSession(owner,
    [{ id: ownCard, image_path: `${owner}/../wrong.png`, audio_path: `${owner}/audio.wav` }],
    [{ id: legacyCard, image_path: 'wrong/path.png', audio_path: null },
      { id: legacyCard, image_path: 'legacy.png', audio_path: '' }], calls);
  const fixtures = await readOwnFixtures(session);
  assert.equal(fixtures.modern, null);
  assert.equal(fixtures.legacy, null);
  assert.equal(fixtures.modernReason, 'no_owned_image_audio_card');
  assert.equal(fixtures.legacyReason, 'no_owned_legacy_root_image_card');
});

test('failed fixture lookup becomes a safe BLOCKED prerequisite rather than aborting public checks', async () => {
  const fixtures = await readOwnFixtures({ userId: 'synthetic', client: { from: () => { throw new Error('sensitive details'); } } });
  assert.equal(fixtures.modern, null);
  assert.equal(fixtures.legacy, null);
  assert.equal(fixtures.modernReason, 'own_card_lookup_failed');
  assert.equal(fixtures.legacyReason, 'legacy_card_lookup_failed');
  assert.doesNotMatch(JSON.stringify(fixtures), /sensitive/);
});

test('real Supabase query builder sends only owner-scoped read requests', async () => {
  const urls = [];
  const owner = '00000000-0000-4000-8000-0000000000a1';
  const client = createClient(supabaseOrigin, 'synthetic-public-anon-key', {
    auth: { persistSession: false },
    global: { fetch: async input => {
      urls.push(new URL(String(input)));
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    } },
  });
  await readOwnFixtures({ userId: owner, client });
  assert.equal(urls.length, 2);
  assert.ok(urls.every(url => url.pathname === '/rest/v1/cards'
    && url.searchParams.get('owner_key') === `eq.${owner}`
    && url.searchParams.get('limit') === '25'));
  assert.ok(urls.some(url => url.searchParams.get('image_path') === `like.${owner}/%`));
  assert.ok(urls.some(url => url.searchParams.getAll('image_path').includes('not.like.%/%')
    && url.searchParams.getAll('image_path').includes('not.is.null')));
});

test('role assignment prefers a user with both fixtures regardless of login order', () => {
  const first = { session: { userId: 'first' }, fixtures: { modern: { id: ownCard }, legacy: null } };
  const second = { session: { userId: 'second' }, fixtures: { modern: { id: ownCard }, legacy: { id: legacyCard } } };
  const roles = assignFixtureRoles(first, second);
  assert.equal(roles.a, second);
  assert.equal(roles.b, first);
  assert.equal(roles.legacyOwner, second);
});

test('legacy check uses the other owner when fixtures are split; mixed check stays blocked', async () => {
  const checks = await runProductionChecks({ target, supabaseOrigin, sessionA: 'a=secret', sessionB: 'b=secret',
    ownCard, legacyCard, legacySession: 'b=secret', mixedLegacyCard: null,
    inspectCardA: async () => ({ status: 'ok', card: { id: ownCard } }),
    missingStatus: 'BLOCKED', missingReasons: { mixedLegacyCard: 'no_same_owner_mixed_fixture' },
    fetcher: async (_url, options) => {
      if (!options.headers.cookie) return response(401, {});
      if (options.headers.cookie === 'b=secret') {
        const ids = JSON.parse(options.body).cardIds;
        return response(200, ids.includes(legacyCard) ? { [legacyCard]: { imageUrl: null } } : {});
      }
      return response(200, { [ownCard]: { imageUrl, audioUrl } });
    },
  });
  assert.deepEqual(checks.map(check => check.status), ['PASS', 'PASS', 'PASS', 'PASS', 'BLOCKED']);
  assert.equal(checks[4].reason, 'no_same_owner_mixed_fixture');
});
