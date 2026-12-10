const CHECKS = [
  'anonymous_media_401',
  'own_media_signed',
  'cross_owner_hidden',
  'legacy_image_quarantined',
  'mixed_batch_preserves_allowed_media',
];

function signedUrlProblem(value, supabaseOrigin, bucket, kind) {
  if (value === null || value === undefined) return `${kind}_url_missing`;
  if (typeof value !== 'string') return `${kind}_url_invalid_type`;
  try {
    const url = new URL(value, supabaseOrigin);
    const allowedProtocol = url.protocol === 'https:'
      || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
    if (!allowedProtocol || url.origin !== supabaseOrigin) return `${kind}_url_origin_mismatch`;
    if (!url.pathname.startsWith(`/storage/v1/object/sign/${bucket}/`)) return `${kind}_url_not_signed_endpoint`;
    if (!url.searchParams.get('token')) return `${kind}_url_token_missing`;
    return null;
  } catch { return `${kind}_url_invalid`; }
}

export async function runProductionChecks({ target, supabaseOrigin, sessionA, sessionB, ownCard, legacyCard, legacySession = sessionA, mixedLegacyCard = legacyCard, ownerA, inspectCardA, inspectCardB, inspectCardLegacy = inspectCardA, missingStatus = 'SKIP', missingReason = 'authorized_session_or_explicit_fixture_missing', missingReasons = {}, fetcher = fetch }) {
  const checks = [];
  const safeFailure = Symbol('qa_safe_failure');
  const safeBlock = Symbol('qa_safe_block');
  const reason = key => missingReasons[key] || missingReason;
  const check = async (name, blockedBy, fn) => {
    const started = performance.now();
    if (blockedBy) {
      checks.push({ name, status: missingStatus, durationMs: 0, reason: blockedBy });
      return;
    }
    try {
      await fn();
      checks.push({ name, status: 'PASS', durationMs: Math.round(performance.now() - started) });
    } catch (error) {
      checks.push({ name, status: error?.[safeBlock] ? 'BLOCKED' : 'FAIL', durationMs: Math.round(performance.now() - started), reason: error?.[safeBlock] || error?.[safeFailure] || 'request_failed' });
    }
  };
  const fail = code => { throw { [safeFailure]: code }; };
  const block = code => { throw { [safeBlock]: code }; };
  const inspect = async (lookup, cardId) => {
    if (!lookup) return { status: 'unavailable' };
    try { return await lookup(cardId); } catch { return { status: 'unavailable' }; }
  };
  const absentCardReason = async cardId => {
    const a = await inspect(inspectCardA, cardId);
    if (a.status === 'ok' && a.card) return 'api_omitted_owned_card';
    if (a.status !== 'ok') return 'card_not_returned_owner_or_existence_unknown';
    const b = await inspect(inspectCardB, cardId);
    return b.status === 'ok' && b.card ? 'card_owned_by_B_not_A' : 'card_missing_or_not_owned_by_A';
  };
  const ownMediaProblem = async (entry, cardId) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return 'api_response_invalid_card_entry';
    const imageProblem = signedUrlProblem(entry.imageUrl, supabaseOrigin, 'card-images', 'image');
    const audioProblem = signedUrlProblem(entry.audioUrl, supabaseOrigin, 'card-audio', 'audio');
    if (imageProblem?.endsWith('_url_missing') || audioProblem?.endsWith('_url_missing')) {
      const a = await inspect(inspectCardA, cardId);
      if (a.status === 'ok' && a.card) {
        if (imageProblem && !a.card.image_path) return 'image_path_missing';
        if (audioProblem && !a.card.audio_path) return 'audio_path_missing';
        if (imageProblem && ownerA && !a.card.image_path.startsWith(`${ownerA}/`)) return 'image_authorization_denied';
        if (audioProblem && ownerA && !a.card.audio_path.startsWith(`${ownerA}/`)) return 'audio_authorization_denied';
        return imageProblem || audioProblem;
      }
      if (a.status === 'ok' && !a.card) return 'api_response_card_not_visible_to_A';
      return imageProblem || audioProblem;
    }
    return imageProblem || audioProblem;
  };
  const request = async (ids, cookie) => {
    let response;
    try {
      response = await fetcher(`${target}/api/cards/media`, {
        method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
        headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: JSON.stringify({ cardIds: ids }),
      });
    } catch { fail('network_or_timeout'); }
    if (response.status >= 300 && response.status < 400) fail('redirect_rejected');
    return response;
  };
  const mediaResponse = async (ids, cookie) => {
    const response = await request(ids, cookie);
    if (response.status !== 200) fail(`unexpected_http_${response.status}`);
    const cache = response.headers.get('cache-control') || '';
    if (!/\bprivate\b/i.test(cache) || !/\bno-store\b/i.test(cache)) fail('cache_header_missing');
    let body;
    try { body = await response.json(); } catch { fail('invalid_json'); }
    if (!body?.media || typeof body.media !== 'object' || Array.isArray(body.media)) fail('invalid_media_body');
    return body.media;
  };

  await check(CHECKS[0], null, async () => {
    const response = await request(['qa-anonymous-probe']);
    if (response.status !== 401) fail(`unexpected_http_${response.status}`);
  });
  await check(CHECKS[1], !sessionA ? reason('sessionA') : !ownCard ? reason('ownCard') : !supabaseOrigin ? 'supabase_public_config_missing' : null, async () => {
    const media = await mediaResponse([ownCard], sessionA);
    if (!(ownCard in media)) fail(await absentCardReason(ownCard));
    if (Object.keys(media).length !== 1) fail('api_response_unexpected_media_entries');
    const problem = await ownMediaProblem(media[ownCard], ownCard);
    if (problem) fail(problem);
  });
  await check(CHECKS[2], !sessionA ? reason('sessionA') : !sessionB ? reason('sessionB') : !ownCard ? reason('ownCard') : null, async () => {
    const a = await inspect(inspectCardA, ownCard);
    if (a.status !== 'ok') block('cross_owner_fixture_unverified');
    if (!a.card) block('cross_owner_fixture_not_owned_by_A');
    const media = await mediaResponse([ownCard], sessionB);
    if (Object.keys(media).length !== 0) fail('cross_owner_media_exposed');
  });
  await check(CHECKS[3], !legacySession ? reason('legacySession') : !legacyCard ? reason('legacyCard') : null, async () => {
    const media = await mediaResponse([legacyCard], legacySession);
    if (!(legacyCard in media)) {
      const owner = await inspect(inspectCardLegacy, legacyCard);
      fail(owner.status === 'ok' && owner.card ? 'api_omitted_owned_legacy_card' : 'legacy_card_missing_or_not_visible_to_owner');
    }
    if (Object.keys(media).length !== 1 || !media[legacyCard] || typeof media[legacyCard] !== 'object') fail('api_response_invalid_card_entry');
    if (media[legacyCard].imageUrl !== null) fail('legacy_image_exposed');
  });
  await check(CHECKS[4], !sessionA ? reason('sessionA') : !ownCard ? reason('ownCard') : !mixedLegacyCard ? reason('mixedLegacyCard') : !supabaseOrigin ? 'supabase_public_config_missing' : null, async () => {
    const media = await mediaResponse([ownCard, mixedLegacyCard], sessionA);
    if (!(ownCard in media)) fail('mixed_batch_own_card_missing');
    if (!(mixedLegacyCard in media)) fail('mixed_batch_legacy_card_missing');
    if (Object.keys(media).length !== 2 || !media[mixedLegacyCard] || typeof media[mixedLegacyCard] !== 'object') fail('api_response_invalid_card_entry');
    const problem = await ownMediaProblem(media[ownCard], ownCard);
    if (problem) fail(`mixed_batch_${problem}`);
    if (media[mixedLegacyCard].imageUrl !== null) fail('mixed_batch_legacy_image_exposed');
  });
  return checks;
}
