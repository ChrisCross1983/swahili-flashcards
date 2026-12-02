import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireUser } from "@/lib/api/auth";
import { countLevels, summarizeSessions, type SessionRow } from "@/lib/stats/overview";
import { addCalendarDays, last7LocalDays, resolveUserTimeZone, startOfLocalDay } from "@/lib/stats/timeZone";

type CardTypeFilter = "all" | "vocab" | "sentence";
const PAGE_SIZE = 500;
type Page<T> = { data: T[] | null; count: number | null; error: { message: string } | null };
type CardRow = { id: string; type: string | null };
type ProgressRow = { card_id: string; level: number | null };

async function allPages<T>(fetchPage: (from: number, to: number) => PromiseLike<Page<T>>): Promise<T[]> {
    const rows: T[] = [];
    let expectedCount: number | null = null;
    for (;;) {
        const result = await fetchPage(rows.length, rows.length + PAGE_SIZE - 1);
        if (result.error) throw new Error(result.error.message);
        if (result.count === null || !Number.isSafeInteger(result.count) || result.count < 0 || !result.data) {
            throw new Error("Statistikdaten konnten nicht vollständig geladen werden.");
        }
        if (expectedCount !== null && result.count !== expectedCount) throw new Error("Statistikdaten haben sich während des Ladens geändert. Bitte erneut laden.");
        expectedCount = result.count;
        if (result.data.length === 0 && rows.length < expectedCount) throw new Error("Statistikdaten konnten nicht vollständig geladen werden.");
        rows.push(...result.data);
        if (rows.length > expectedCount) throw new Error("Statistikdaten enthalten mehr Zeilen als erwartet.");
        if (rows.length === expectedCount) return rows;
    }
}

function getTypeFilter(typeParam: string | null): CardTypeFilter {
    if (typeParam === "vocab") return "vocab";
    if (typeParam === "sentence") return "sentence";
    return "all";
}

function matchesType(type: string | null | undefined, filter: CardTypeFilter) {
    if (filter === "all") return true;
    if (filter === "sentence") return type === "sentence";
    return type == null || type === "vocab";
}

export async function GET(req: Request) {
    const { user, response } = await requireUser();
    if (response) return response;

    const { searchParams } = new URL(req.url);
    const ownerKey = user.id;
    const typeFilter = getTypeFilter(searchParams.get("type"));

    let zone;
    try { zone = await resolveUserTimeZone(ownerKey); }
    catch { return NextResponse.json({ error: "Zeitzonenpräferenz konnte nicht geladen werden." }, { status: 500 }); }
    const last7d = last7LocalDays(new Date(), zone.timeZone);
    const startDate = last7d[0];
    const endDate = last7d[last7d.length - 1];

    const cardsQuery = allPages<CardRow>((from, to) => supabaseServer
        .from("cards")
        .select("id, type", { count: "exact" })
        .eq("owner_key", ownerKey)
        .order("id", { ascending: true })
        .range(from, to));

    const progressQuery = allPages<ProgressRow>((from, to) => supabaseServer
        .from("card_progress")
        .select("card_id, level, cards!inner(id)", { count: "exact" })
        .eq("owner_key", ownerKey)
        .eq("cards.owner_key", ownerKey)
        .order("card_id", { ascending: true })
        .range(from, to));

    const sessions7dQuery = allPages<SessionRow>((from, to) => supabaseServer
        .from("learn_sessions")
        .select("total_count, correct_count, wrong_card_ids, created_at, id", { count: "exact" })
        .eq("owner_key", ownerKey)
        .gte("created_at", startOfLocalDay(startDate, zone.timeZone))
        .lt("created_at", startOfLocalDay(addCalendarDays(endDate, 1), zone.timeZone))
        .order("id", { ascending: true })
        .range(from, to));

    const [cardsResult, progressResult, sessions7dResult] = await Promise.allSettled([
        cardsQuery,
        progressQuery,
        sessions7dQuery,
    ]);
    if (cardsResult.status === "rejected" || progressResult.status === "rejected") {
        return NextResponse.json({ error: "Kartenstatistik konnte nicht vollständig geladen werden. Bitte erneut versuchen." }, { status: 500 });
    }
    if (sessions7dResult.status === "rejected") {
        return NextResponse.json({ error: "Lernsessions konnten nicht geladen werden." }, { status: 500 });
    }

    const cardRows = cardsResult.value;
    const progressRows = progressResult.value;
    const sessionRows = sessions7dResult.value;
    const cardsById = new Map(cardRows.map((card) => [card.id, card]));
    if (cardsById.size !== cardRows.length || progressRows.length !== cardRows.length ||
        new Set(progressRows.map((row) => row.card_id)).size !== progressRows.length ||
        progressRows.some((row) => !cardsById.has(row.card_id))) {
        return NextResponse.json({ error: "Karten und Lernstände sind nicht vollständig konsistent. Bitte erneut laden." }, { status: 500 });
    }

    const totals = {
        all: 0,
        vocab: 0,
        sentence: 0,
    };

    for (const row of cardRows) {
        const type = row.type as string | null;
        if (type === "sentence") {
            totals.sentence += 1;
            totals.all += 1;
            continue;
        }

        totals.vocab += 1;
        totals.all += 1;
    }

    const levels: number[] = [];
    for (const row of progressRows) {
        if (!matchesType(cardsById.get(row.card_id)?.type, typeFilter)) continue;
        levels.push(row.level as number);
    }
    let byLevel;
    try { byLevel = countLevels(levels); }
    catch { return NextResponse.json({ error: "Ungültige Lernlevel in den Statistikdaten." }, { status: 500 }); }

    const filteredTotals =
        typeFilter === "sentence"
            ? { all: totals.sentence, vocab: 0, sentence: totals.sentence }
            : typeFilter === "vocab"
                ? { all: totals.vocab, vocab: totals.vocab, sentence: 0 }
                : totals;

    // Aggregate sessions have no card type or reviewed card IDs. Typed session metrics cannot be recovered.
    const sessionStatsAvailable = typeFilter === "all";
    let summary;
    try { summary = summarizeSessions(sessionStatsAvailable ? sessionRows : [], last7d, zone.timeZone); }
    catch { return NextResponse.json({ error: "Ungültige Sessiondaten. Statistik kann nicht zuverlässig angezeigt werden." }, { status: 500 }); }

    return NextResponse.json({
        totals: filteredTotals,
        byLevel,
        sessionStatsAvailable,
        timeZone: zone,
        ...summary,
    });
}
