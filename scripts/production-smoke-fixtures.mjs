const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function safePath(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 1024
    && !value.startsWith('/') && !value.includes('\\') && !value.includes('\0')
    && !value.split('/').some(part => !part || part === '.' || part === '..');
}

export function validCardId(value) { return typeof value === 'string' && UUID.test(value); }

/** Queries only cards belonging to the signed-in user; RLS remains active. */
export async function readOwnFixtures(session) {
  if (!session) return { modern: null, legacy: null, modernReason: 'account_login_failed', legacyReason: 'account_login_failed' };
  try {
    const base = () => session.client.from('cards').select('id,image_path,audio_path').eq('owner_key', session.userId);
    const [modernResult, legacyResult] = await Promise.allSettled([
      base().like('image_path', `${session.userId}/%`).like('audio_path', `${session.userId}/%`).limit(25),
      base().not('image_path', 'is', null).not('image_path', 'like', '%/%').limit(25),
    ]);
    const modernData = modernResult.status === 'fulfilled' && !modernResult.value.error ? modernResult.value.data : null;
    const legacyData = legacyResult.status === 'fulfilled' && !legacyResult.value.error ? legacyResult.value.data : null;
    const modern = modernData?.find(card => validCardId(card.id)
      && safePath(card.image_path) && safePath(card.audio_path)
      && card.image_path.startsWith(`${session.userId}/`) && card.audio_path.startsWith(`${session.userId}/`)) || null;
    const legacy = legacyData?.find(card => validCardId(card.id) && safePath(card.image_path)
      && !card.image_path.includes('/') && (card.audio_path == null || safePath(card.audio_path)
        && card.audio_path.startsWith(`${session.userId}/`))) || null;
    return {
      modern, legacy,
      modernReason: modernData ? 'no_owned_image_audio_card' : 'own_card_lookup_failed',
      legacyReason: legacyData ? 'no_owned_legacy_root_image_card' : 'legacy_card_lookup_failed',
    };
  } catch {
    return { modern: null, legacy: null, modernReason: 'own_card_lookup_failed', legacyReason: 'legacy_card_lookup_failed' };
  }
}

/** Prefer a user with both fixtures so the original mixed-batch check remains possible. */
export function assignFixtureRoles(first, second) {
  const rank = item => item.session && item.fixtures?.modern && item.fixtures?.legacy ? 3
    : item.session && item.fixtures?.modern ? 2 : item.session && item.fixtures?.legacy ? 1
      : item.session ? 0 : -1;
  const [a, b] = rank(second) > rank(first) ? [second, first] : [first, second];
  const legacyOwner = a.fixtures?.legacy ? a : b.fixtures?.legacy ? b : null;
  return { a, b, legacyOwner };
}
