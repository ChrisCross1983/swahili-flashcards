import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireUser } from "@/lib/api/auth";
import { withServerDiagnostics } from "@/lib/diagnostics/server";
import { applyCardTypeFilter, getAllowedCardIdsByGroups, getCardGroups, parseGroupIds, resolveCardTypeFilter } from "@/lib/server/cardFilters";
import { requireUserWithPerformance, ServerPerformanceAudit } from "@/lib/server/performanceAudit";
import { localDate, resolveUserTimeZone } from "@/lib/stats/timeZone";
import { allPages } from "@/lib/server/allPages";

type DueCardRow = {
  card_id: string;
  level: number;
  due_date: string | null;
  cards: DueCard | DueCard[];
};

type DueCard = {
    german_text: string;
    swahili_text: string;
    german_format?: import("@/lib/cards/textFormatting").TextFormatting | null;
    swahili_format?: import("@/lib/cards/textFormatting").TextFormatting | null;
    german_example?: string | null;
    swahili_example?: string | null;
    image_path?: string | null;
    audio_path?: string | null;
    type?: string | null;
    sentence_explanation?: unknown;
};

function normalizeDueCard(cards: DueCard | DueCard[]): DueCard | null {
  return Array.isArray(cards) ? (cards[0] ?? null) : cards;
}

export const GET = withServerDiagnostics("/api/learn/today", async (req, diagnostics) => {
  const audit = new ServerPerformanceAudit("/api/learn/today");
  const { user, response } = await requireUserWithPerformance(audit, requireUser);
  if (response) return audit.response(response);
  diagnostics.setUser(user.id);

  const { searchParams } = new URL(req.url);
  const ownerKey = user.id;
  const resolvedType = resolveCardTypeFilter(searchParams.get("type"));
  const groupIds = parseGroupIds(searchParams);
  const allowedCardIds = await audit.measure("group_filter", () => getAllowedCardIdsByGroups(ownerKey, groupIds, resolvedType));

  if (allowedCardIds && allowedCardIds.length === 0) {
    return audit.response(NextResponse.json({ items: [] }), { groupFilterIds: 0 });
  }

  let today: string;
  try { today = localDate(new Date(), (await resolveUserTimeZone(ownerKey)).timeZone); }
  catch { return audit.response(NextResponse.json({ error: "Zeitzonenpräferenz konnte nicht geladen werden." }, { status: 500 })); }

  const buildQuery = (from: number, to: number) => {
  let query = supabaseServer
    .from("card_progress")
    .select(
      `
      card_id,
      level,
      due_date,
      cards!inner(id, german_text, swahili_text, german_format, swahili_format, german_example, swahili_example, image_path, audio_path, sentence_explanation, type)
    `, { count: "exact" }
    )
    .eq("owner_key", ownerKey)
    // A service-role query must not trust a pre-existing progress row to
    // prove card ownership. This also hides historical orphan/cross-owner
    // references instead of returning another user's card content.
    .eq("cards.owner_key", ownerKey)
    .lte("due_date", today)
    .order("card_id", { ascending: true });

  query = applyCardTypeFilter(query, resolvedType, { foreignTable: "cards" });

  if (allowedCardIds) {
    query = query.in("card_id", allowedCardIds);
  }

  return query.range(from, to);
  };
  let rows: DueCardRow[];
  try { rows = await audit.measure("due_cards_query", () => allPages<DueCardRow>(buildQuery)); }
  catch { return audit.response(NextResponse.json({ error: "Fällige Karten konnten nicht vollständig geladen werden." }, { status: 500 })); }
  rows.sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? "") || a.card_id.localeCompare(b.card_id));
  const groupsByCard = await audit.measure("groups_enrichment", () => getCardGroups(ownerKey, rows.map((row) => String(row.card_id)), resolvedType));

  const transformStartedAt = performance.now();
  const items = rows.flatMap((row) => {
    const card = normalizeDueCard(row.cards);
    if (!card) return [];

    return [{
      cardId: row.card_id,
      level: row.level,
      dueDate: row.due_date,
      german: card.german_text,
      swahili: card.swahili_text,
      german_format: card.german_format ?? null,
      swahili_format: card.swahili_format ?? null,
      german_example: card.german_example ?? null,
      swahili_example: card.swahili_example ?? null,
      imagePath: card.image_path ?? null,
      audio_path: card.audio_path ?? null,
      type: card.type ?? null,
      sentence_explanation: card.sentence_explanation ?? null,
      groups: groupsByCard.get(String(row.card_id)) ?? [],
    }];
  });

  audit.mark("transform", transformStartedAt);
  return audit.response(NextResponse.json({ items }), {
    dueCardCount: rows.length,
    groupFilterIds: allowedCardIds?.length ?? 0,
    groupQueryBatches: Math.ceil(rows.length / 200),
  });
});
