/**
 * A browser origin can contain data from multiple Supabase users. Use one
 * namespace per authenticated owner and never open the old ownerless stores.
 * This is application-level isolation, not encryption against profile access.
 */
export function translatorOwnerNamespace(base: string, ownerId: string | null) {
  if (!ownerId || !/^[a-zA-Z0-9_-]{1,128}$/.test(ownerId)) return null;
  return `${base}-owner-${ownerId}`;
}
