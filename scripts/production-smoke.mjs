#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { runProductionChecks } from './production-smoke-core.mjs';
import { hidden } from './production-smoke-input.mjs';
import { assignFixtureRoles, readOwnFixtures, validCardId } from './production-smoke-fixtures.mjs';

function argsOf(argv) {
  const allowed = new Set(['--url', '--confirm-url', '--deployment', '--auth', '--allow-local', '--manual-cards']);
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!allowed.has(key) || key in args) throw new Error('invalid_arguments');
    args[key] = key === '--auth' || key === '--allow-local' || key === '--manual-cards' ? true : argv[++i];
    if (!args[key]) throw new Error('invalid_arguments');
  }
  return args;
}

function origin(value, allowLocal = false) {
  const url = new URL(value);
  const local = allowLocal && url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash || url.pathname !== '/') throw new Error('invalid_target_origin');
  return url.origin;
}

async function matchesLinkedSupabaseProject(supabaseOrigin, allowLocal) {
  if (allowLocal && ['localhost', '127.0.0.1'].includes(new URL(supabaseOrigin).hostname)) return true;
  try {
    const ref = (await readFile(resolve('supabase/.temp/project-ref'), 'utf8')).trim();
    return /^[a-z0-9]{10,30}$/.test(ref) && new URL(supabaseOrigin).hostname === `${ref}.supabase.co`;
  } catch { return false; }
}

const CHECK_LABELS = {
  anonymous_media_401: 'Anonyme Medienanfrage wird abgewiesen',
  own_media_signed: 'Eigene Bild- und Audiolinks sind verfügbar',
  cross_owner_hidden: 'Fremde Karten bleiben für das zweite Konto verborgen',
  legacy_image_quarantined: 'Historisches Bild bleibt in Quarantäne',
  mixed_batch_preserves_allowed_media: 'Gemischte Anfrage liefert erlaubte Medien weiter',
};
const REASONS = {
  authenticated_checks_not_requested: 'Anmeldung wurde nicht angefordert',
  interactive_terminal_required: 'Ein interaktives Terminal ist erforderlich',
  supabase_public_config_missing: 'Öffentliche Supabase-Konfiguration fehlt',
  supabase_public_config_invalid: 'Öffentliche Supabase-Adresse ist ungültig',
  supabase_project_mismatch_or_unlinked: 'Supabase-Projekt stimmt nicht mit der lokalen Verknüpfung überein',
  account_A_login_failed: 'Anmeldung des Medienbesitzerkontos fehlgeschlagen',
  account_B_login_failed: 'Anmeldung des zweiten Kontos fehlgeschlagen',
  account_A_credentials_missing: 'Anmeldedaten des Medienbesitzerkontos fehlen',
  account_B_credentials_missing: 'Anmeldedaten des zweiten Kontos fehlen',
  account_A_session_cookie_missing: 'Sitzungscookie des ersten Kontos fehlt',
  account_B_session_cookie_missing: 'Sitzungscookie des zweiten Kontos fehlt',
  account_B_same_as_A: 'Beide Anmeldungen gehören zum selben Konto',
  no_owned_image_audio_card: 'Unter den geprüften eigenen Karten wurde keine geeignete Karte mit Bild und Audio gefunden',
  no_owned_legacy_root_image_card: 'Unter den geprüften eigenen Karten wurde keine historische Root-Bild-Karte gefunden',
  no_same_owner_mixed_fixture: 'Keine geeigneten regulären und historischen Karten beim selben Konto',
  own_card_lookup_failed: 'Lesende Suche nach regulären Karten fehlgeschlagen',
  legacy_card_lookup_failed: 'Lesende Suche nach historischen Karten fehlgeschlagen',
  own_card_id_missing: 'Manuelle reguläre Karten-ID fehlt',
  own_card_id_invalid: 'Manuelle reguläre Karten-ID ist ungültig',
  legacy_card_id_missing: 'Manuelle historische Karten-ID fehlt',
  legacy_card_id_invalid_or_same_as_own: 'Manuelle historische Karten-ID ist ungültig oder identisch',
  card_missing_or_not_owned_by_A: 'Karte fehlt oder gehört keinem der bestätigten Konten als reguläre A-Karte',
  card_owned_by_B_not_A: 'Angegebene Karte gehört dem zweiten Konto statt dem Medienbesitzer',
  card_not_returned_owner_or_existence_unknown: 'Karte wurde nicht zurückgegeben; Eigentum oder Existenz konnte nicht geklärt werden',
  api_omitted_owned_card: 'Die API ließ eine bestätigte eigene Karte aus',
  api_response_card_not_visible_to_A: 'API und lesende Besitzerprüfung widersprechen sich',
  cross_owner_fixture_unverified: 'Eigentum der Testkarte konnte nicht lesend bestätigt werden',
  cross_owner_fixture_not_owned_by_A: 'Testkarte ist für das Medienbesitzerkonto nicht sichtbar',
  image_path_missing: 'Die eigene Karte hat keinen Bildpfad',
  audio_path_missing: 'Die eigene Karte hat keinen Audiopfad',
  image_authorization_denied: 'Bildpfad wurde nicht für dieses Konto autorisiert',
  audio_authorization_denied: 'Audiopfad wurde nicht für dieses Konto autorisiert',
  image_url_missing: 'Kein signierter Bildlink zurückgegeben',
  audio_url_missing: 'Kein signierter Audiolink zurückgegeben',
  legacy_image_exposed: 'Historisches Bild erhielt unerwartet einen Link',
  legacy_card_missing_or_not_visible_to_owner: 'Historische Karte ist für das ausgewählte Konto nicht sichtbar',
  api_omitted_owned_legacy_card: 'Die API ließ eine bestätigte eigene historische Karte aus',
  cross_owner_media_exposed: 'Das zweite Konto erhielt unerwartet fremde Medien',
  invalid_media_body: 'Antwort enthält keine gültige Medienliste',
  invalid_json: 'Antwort enthält kein gültiges JSON',
  api_response_invalid_card_entry: 'Antwort enthält einen ungültigen Karteneintrag',
  api_response_unexpected_media_entries: 'Antwort enthält unerwartete Karteneinträge',
  mixed_batch_own_card_missing: 'Gemischte Anfrage ließ die reguläre eigene Karte aus',
  mixed_batch_legacy_card_missing: 'Gemischte Anfrage ließ die historische eigene Karte aus',
  mixed_batch_legacy_image_exposed: 'Gemischte Anfrage gab das historische Bild unerwartet frei',
  cache_header_missing: 'Privater No-Store-Cache-Schutz fehlt',
  network_or_timeout: 'Netzwerkfehler oder Zeitüberschreitung',
  redirect_rejected: 'Unerwartete Weiterleitung',
  request_failed: 'Anfrage konnte nicht abgeschlossen werden',
};

function germanReason(code) {
  if (!code) return '';
  if (code.startsWith('unexpected_http_')) return `Unerwarteter HTTP-Status ${code.slice('unexpected_http_'.length)}`;
  if (REASONS[code]) return REASONS[code];
  if (code.startsWith('mixed_batch_')) return `Gemischte Anfrage: ${germanReason(code.slice('mixed_batch_'.length))}`;
  if (code.includes('_url_origin_mismatch')) return 'Signierter Link zeigt auf ein unerwartetes Ziel';
  if (code.includes('_url_not_signed_endpoint')) return 'Link stammt nicht vom erwarteten Signatur-Endpunkt';
  if (code.includes('_url_token_missing')) return 'Signiertem Link fehlt der Token';
  if (code.endsWith('_url_invalid_type') || code.endsWith('_url_invalid')) return 'Medienlink hat ein ungültiges Format';
  return `Technischer Fehlercode: ${code}`;
}

async function publicConfig() {
  const keys = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'];
  const values = Object.fromEntries(keys.map(key => [key, process.env[key]]));
  if (keys.every(key => values[key])) return values;
  let content = '';
  try { content = await readFile(resolve('.env.local'), 'utf8'); } catch { return values; }
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*(NEXT_PUBLIC_SUPABASE_URL|NEXT_PUBLIC_SUPABASE_ANON_KEY)\s*=\s*(.*?)\s*$/);
    if (match && !values[match[1]]) values[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return values;
}

async function login(label, supabaseUrl, anonKey) {
  const email = await hidden(`${label} E-Mail (leer = überspringen, Eingabe verborgen): `);
  if (!email) return { reason: 'credentials_missing' };
  const password = await hidden(`${label} Passwort (Eingabe verborgen): `, { trim: false });
  if (!password) return { reason: 'credentials_missing' };
  const jar = new Map();
  try {
    const { createServerClient } = await import('@supabase/ssr');
    const client = createServerClient(supabaseUrl, anonKey, {
      global: { fetch: (input, init = {}) => fetch(input, {
        ...init, signal: AbortSignal.any([init.signal, AbortSignal.timeout(10000)].filter(Boolean)),
        redirect: 'manual',
      }) },
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: entries => entries.forEach(({ name, value }) => jar.set(name, value)),
      },
    });
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    if (error || !data.user) { jar.clear(); return { reason: 'login_failed' }; }
    if (jar.size === 0) return { reason: 'session_cookie_missing' };
    return { session: { userId: data.user.id, client, cookie: [...jar].map(([key, value]) => `${key}=${value}`).join('; '), clear: () => jar.clear(),
      inspectCard: async cardId => {
        try {
          const { data: card, error: lookupError } = await client.from('cards')
            .select('id,image_path,audio_path').eq('id', cardId).maybeSingle();
          return lookupError ? { status: 'unavailable' } : { status: 'ok', card };
        } catch { return { status: 'unavailable' }; }
      },
    } };
  } catch { jar.clear(); return { reason: 'login_failed' }; }
}

async function main() {
  const started = performance.now();
  const args = argsOf(process.argv.slice(2));
  if (args['--manual-cards'] && !args['--auth']) throw new Error('invalid_arguments');
  if (!args['--url'] || !args['--confirm-url']) throw new Error('target_and_confirmation_required');
  const target = origin(args['--url'], args['--allow-local']);
  if (target !== origin(args['--confirm-url'], args['--allow-local'])) throw new Error('target_confirmation_mismatch');
  const deployment = /^[0-9a-f]{7,40}$/i.test(args['--deployment'] || '') ? args['--deployment'] : null;
  let sessionA = null;
  let sessionB = null;
  let legacyOwner = null;
  let supabaseOrigin = null;
  let ownCard = null;
  let legacyCard = null;
  let mixedLegacyCard = null;
  let missingReason = args['--auth'] ? 'authorized_session_or_explicit_fixture_missing' : 'authenticated_checks_not_requested';
  let reasonA = missingReason;
  let reasonB = missingReason;
  let reasonOwnCard = missingReason;
  let reasonLegacyCard = missingReason;
  let reasonMixedLegacyCard = missingReason;
  try {
    if (args['--auth'] && process.stdin.isTTY && process.stdout.isTTY) {
      const config = await publicConfig();
      if (!config.NEXT_PUBLIC_SUPABASE_URL || !config.NEXT_PUBLIC_SUPABASE_ANON_KEY) missingReason = 'supabase_public_config_missing';
      if (config.NEXT_PUBLIC_SUPABASE_URL && config.NEXT_PUBLIC_SUPABASE_ANON_KEY) {
        try { supabaseOrigin = origin(config.NEXT_PUBLIC_SUPABASE_URL, args['--allow-local']); }
        catch { supabaseOrigin = null; missingReason = 'supabase_public_config_invalid'; }
      }
      if (supabaseOrigin) {
        if (await matchesLinkedSupabaseProject(supabaseOrigin, args['--allow-local'])) {
          missingReason = 'authorized_session_or_explicit_fixture_missing';
          console.log('Anmeldung mit zwei bereits autorisierten Konten. Eingaben bleiben verborgen.');
          const firstLogin = await login('Konto 1', supabaseOrigin, config.NEXT_PUBLIC_SUPABASE_ANON_KEY);
          const secondLogin = await login('Konto 2', supabaseOrigin, config.NEXT_PUBLIC_SUPABASE_ANON_KEY);
          if (firstLogin.session && secondLogin.session && firstLogin.session.userId === secondLogin.session.userId) {
            secondLogin.session.clear(); secondLogin.session = null; secondLogin.reason = 'same_account';
          }
          const first = { session: firstLogin.session || null, loginReason: firstLogin.reason,
            fixtures: args['--manual-cards'] ? null : await readOwnFixtures(firstLogin.session) };
          const second = { session: secondLogin.session || null, loginReason: secondLogin.reason,
            fixtures: args['--manual-cards'] ? null : await readOwnFixtures(secondLogin.session) };
          const roles = assignFixtureRoles(first, second);
          sessionA = roles.a.session;
          sessionB = roles.b.session;
          reasonA = roles.a.loginReason === 'credentials_missing' ? 'account_A_credentials_missing'
            : roles.a.loginReason === 'session_cookie_missing' ? 'account_A_session_cookie_missing' : 'account_A_login_failed';
          reasonB = roles.b.loginReason === 'same_account' ? 'account_B_same_as_A'
            : roles.b.loginReason === 'credentials_missing' ? 'account_B_credentials_missing'
              : roles.b.loginReason === 'session_cookie_missing' ? 'account_B_session_cookie_missing' : 'account_B_login_failed';
          if (args['--manual-cards']) {
            legacyOwner = roles.a;
            if (sessionA) {
              const enteredOwn = await hidden('Fallback: ID einer eigenen Karte mit Bild und Audio (verborgen): ');
              const enteredLegacy = await hidden('Fallback: ID einer eigenen Root-Bild-Karte (verborgen): ');
              ownCard = validCardId(enteredOwn) ? enteredOwn : null;
              legacyCard = validCardId(enteredLegacy) ? enteredLegacy : null;
              if (legacyCard === ownCard) legacyCard = null;
              reasonOwnCard = !enteredOwn ? 'own_card_id_missing' : 'own_card_id_invalid';
              reasonLegacyCard = !enteredLegacy ? 'legacy_card_id_missing'
                : legacyCard ? null : 'legacy_card_id_invalid_or_same_as_own';
            }
            mixedLegacyCard = legacyCard;
          } else {
            legacyOwner = roles.legacyOwner;
            ownCard = roles.a.fixtures?.modern?.id || null;
            legacyCard = legacyOwner?.fixtures?.legacy?.id || null;
            mixedLegacyCard = roles.a.fixtures?.legacy?.id || null;
            reasonOwnCard = roles.a.fixtures?.modernReason || 'no_owned_image_audio_card';
            reasonLegacyCard = legacyOwner ? null
              : [roles.a, roles.b].some(item => item.fixtures?.legacyReason === 'legacy_card_lookup_failed')
                ? 'legacy_card_lookup_failed' : 'no_owned_legacy_root_image_card';
            reasonMixedLegacyCard = mixedLegacyCard ? null : 'no_same_owner_mixed_fixture';
          }
          console.log('Lesende Kartenauswahl abgeschlossen. Die Tests starten ohne Ausgabe von Karten- oder Benutzerkennungen.');
        } else missingReason = 'supabase_project_mismatch_or_unlinked';
      }
    } else if (args['--auth']) missingReason = 'interactive_terminal_required';
    if (missingReason !== 'authorized_session_or_explicit_fixture_missing' && missingReason !== 'authenticated_checks_not_requested') {
      reasonA = reasonB = reasonOwnCard = reasonLegacyCard = reasonMixedLegacyCard = missingReason;
    }
    const checks = await runProductionChecks({
      target, supabaseOrigin, sessionA: sessionA?.cookie, sessionB: sessionB?.cookie,
      ownCard, legacyCard, mixedLegacyCard, legacySession: legacyOwner?.session?.cookie || null,
      ownerA: sessionA?.userId,
      inspectCardA: sessionA?.inspectCard, inspectCardB: sessionB?.inspectCard,
      inspectCardLegacy: legacyOwner?.session?.inspectCard || null,
      missingStatus: args['--auth'] ? 'BLOCKED' : 'SKIP', missingReason,
      missingReasons: { sessionA: reasonA, sessionB: reasonB, legacySession: reasonLegacyCard,
        ownCard: reasonOwnCard, legacyCard: reasonLegacyCard, mixedLegacyCard: reasonMixedLegacyCard },
    });
    const overall = checks.some(item => item.status === 'FAIL') ? 'FAIL'
      : checks.some(item => item.status === 'BLOCKED' || item.status === 'SKIP') ? 'INCOMPLETE' : 'PASS';
    const report = {
      schemaVersion: 1, suite: 'production-smoke', time: new Date().toISOString(),
      targetOrigin: target, deployment: { suppliedCommit: deployment, independentlyVerified: false },
      durationMs: Math.round(performance.now() - started), overall, checks,
    };
    for (const item of checks) console.log(`${item.status} – ${CHECK_LABELS[item.name]} (${item.durationMs} ms)${item.reason ? `: ${germanReason(item.reason)}` : ''}`);
    console.log(`QA-01 Gesamt: ${overall} – ${checks.filter(item => item.status === 'PASS').length} von ${checks.length} Prüfungen bestanden`);
    console.log(JSON.stringify(report));
    process.exitCode = overall === 'PASS' ? 0 : overall === 'FAIL' ? 1 : 2;
  } finally { sessionA?.clear(); sessionB?.clear(); }
}

main().catch(error => {
  const reason = ['invalid_arguments', 'invalid_target_origin', 'target_and_confirmation_required', 'target_confirmation_mismatch', 'interrupted'].includes(error?.message)
    ? error.message : 'configuration_error';
  console.error(`QA-01 FAIL (${reason}); Zugangsdaten und Antwortinhalte wurden nicht ausgegeben`);
  process.exitCode = 1;
});
