import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireUser } from "@/lib/api/auth";
import { applyCardTypeFilter, getAllowedCardIdsByGroups, getCardGroups, parseGroupIds, resolveCardTypeFilter } from "@/lib/server/cardFilters";
import { sanitizeExampleMarkup } from "@/lib/examples/formatting";
import { isOwnedCardImagePath } from "@/lib/cards/imagePath";
import { explanationMatchesSentences, parseSentenceExplanation } from "@/lib/sentence/explanation";
import { sameSentencePair } from "@/lib/sentence/cardFormUx";
import { getOrCheckSentenceLanguages, SentenceLanguageRateLimitError } from "@/lib/sentence/languageCheck";
import { getCardNotes, hasCardNote } from "@/lib/server/cardNoteStatus";
import { getWordUnderstandingByCard } from "@/lib/server/wordUnderstandingStatus";
import { deleteOwnedCards } from "@/lib/server/deleteCards";
import { cardImageBucket, isOwnerStoragePath, removeStoragePaths } from "@/lib/server/cardMediaStorage";
import { withServerDiagnostics } from "@/lib/diagnostics/server";
import { parseTextFormatting } from "@/lib/cards/textFormatting";
import { requireUserWithPerformance, ServerPerformanceAudit } from "@/lib/server/performanceAudit";

type CardMediaFilter = "all" | "with-image" | "with-audio" | "without-image";
type CardLibrarySort = "recent" | "az" | "za";

function parseCardMediaFilter(value: string | null): CardMediaFilter {
    return value === "with-image" || value === "with-audio" || value === "without-image" ? value : "all";
}

function parseCardLibrarySort(value: string | null): CardLibrarySort {
    return value === "az" || value === "za" ? value : "recent";
}

function parseCardLibraryPage(value: string | null): number | null {
    if (value === null) return null;
    const parsed = Number(value);
    return Number.isInteger(parsed) && parsed >= 0 ? Math.min(parsed, 10_000) : null;
}

async function cleanupCardImage(path: string | null | undefined, ownerKey: string, stage: string) {
    if (!isOwnerStoragePath(path, ownerKey)) return;
    try {
        const { data: references, error: referenceError } = await supabaseServer
            .from("cards")
            .select("id")
            .eq("owner_key", ownerKey)
            .eq("image_path", path)
            .limit(1);
        if (referenceError) {
            console.error("[api/cards] image cleanup reference check failed", { stage, code: referenceError.code ?? null });
            return;
        }
        if ((references ?? []).length > 0) return;
        const bucket = cardImageBucket();
        if (!bucket) {
            console.error("[api/cards] image cleanup unavailable", { stage, reason: "missing_bucket" });
            return;
        }
        const error = await removeStoragePaths(supabaseServer, bucket, [path]);
        if (error) console.error("[api/cards] image cleanup failed", { stage, code: error.code ?? null });
    } catch {
        console.error("[api/cards] image cleanup failed", { stage, code: "cleanup_transport_failed" });
    }
}

async function rejectSentenceLanguageMismatch(ownerKey: string, german: string, swahili: string) {
    try {
        const result = await getOrCheckSentenceLanguages(ownerKey, german, swahili);
        if (result.status === "input_issue") {
            return NextResponse.json({ code: "sentence_language_mismatch", ...result, error: "Bitte korrigiere zuerst die Sprachzuordnung." }, { status: 422 });
        }
        return null;
    } catch (error) {
        if (error instanceof SentenceLanguageRateLimitError) {
            return NextResponse.json({ code: "rate_limited", error: "Bitte warte kurz und versuche es später erneut." }, { status: 429 });
        }
        console.error("[api/cards] sentence_language_check_unavailable");
        return NextResponse.json({ code: "sentence_language_check_unavailable", error: "Sprachzuordnung konnte nicht geprüft werden. Bitte erneut versuchen." }, { status: 503 });
    }
}

async function findExistingSentencePair(ownerKey: string, german: string, swahili: string, excludeId?: string) {
    const { data, error } = await supabaseServer.from("cards")
        .select("id,german_text,swahili_text")
        .eq("owner_key", ownerKey).eq("type", "sentence");
    const match = (data ?? []).find((card) => String(card.id) !== excludeId
        && sameSentencePair({ german, swahili }, card));
    return { match, error };
}

type CreateCardBody = {
    german: string;
    swahili: string;
    germanFormat?: unknown;
    swahiliFormat?: unknown;
    germanExample?: string | null;
    swahiliExample?: string | null;
    imagePath?: string | null;
    sentenceExplanation?: unknown;
    type?: "vocab" | "sentence";
};

export const POST = withServerDiagnostics("/api/cards", async (req, diagnostics) => {
    const { user, response } = await requireUser();
    if (response) return response;
    diagnostics.setUser(user.id);

    const body = (await req.json()) as CreateCardBody;

    const ownerKey = user.id;
    const german = body.german?.trim();
    const swahili = body.swahili?.trim();
    const germanFormat = parseTextFormatting(body.germanFormat, german ?? "");
    const swahiliFormat = parseTextFormatting(body.swahiliFormat, swahili ?? "");
    if ((body.germanFormat != null && germanFormat === null) || (body.swahiliFormat != null && swahiliFormat === null)) return NextResponse.json({ error: "Ungültige Textformatierung." }, { status: 400 });
    const germanExample = typeof body.germanExample === "string" ? sanitizeExampleMarkup(body.germanExample) : "";
    const swahiliExample = typeof body.swahiliExample === "string" ? sanitizeExampleMarkup(body.swahiliExample) : "";
    const type = body.type === "sentence" ? "sentence" : "vocab";
    const incomingImagePath = typeof body.imagePath === "string" ? body.imagePath : null;

    if (!german || !swahili) {
        await cleanupCardImage(incomingImagePath, ownerKey, "create_validation");
        return NextResponse.json(
            { error: "german and swahili are required" },
            { status: 400 }
        );
    }
    if (type === "sentence" && (german.length > 500 || swahili.length > 500)) {
        await cleanupCardImage(incomingImagePath, ownerKey, "create_validation");
        return NextResponse.json({ error: "Satz ist zu lang." }, { status: 400 });
    }

    if (body.imagePath !== undefined && body.imagePath !== null && !isOwnedCardImagePath(body.imagePath, ownerKey)) {
        return NextResponse.json({ error: "Ungültiger Bildpfad." }, { status: 400 });
    }
    const sentenceExplanation = body.sentenceExplanation == null ? null : parseSentenceExplanation(body.sentenceExplanation);
    if (body.sentenceExplanation != null && (type !== "sentence" || !sentenceExplanation || !explanationMatchesSentences(sentenceExplanation, german, swahili))) {
        await cleanupCardImage(incomingImagePath, ownerKey, "create_explanation_validation");
        return NextResponse.json({ error: "Ungültige Lernerklärung." }, { status: 400 });
    }
    if (type === "sentence") {
        const duplicate = await findExistingSentencePair(ownerKey, german, swahili);
        if (duplicate.error) {
            diagnostics.supabaseFailure("cards", "select", duplicate.error.code, 503);
            await cleanupCardImage(incomingImagePath, ownerKey, "create_duplicate_check");
            return NextResponse.json({ error: "Duplikatprüfung fehlgeschlagen." }, { status: 503 });
        }
        if (duplicate.match) {
            await cleanupCardImage(incomingImagePath, ownerKey, "create_duplicate");
            return NextResponse.json({ code: "duplicate_sentence", error: "Diese Satzkarte existiert bereits.", existingId: duplicate.match.id }, { status: 409 });
        }
        const languageError = await rejectSentenceLanguageMismatch(ownerKey, german, swahili);
        if (languageError) {
            await cleanupCardImage(incomingImagePath, ownerKey, "create_language_check");
            return languageError;
        }
    }

    const { data: card, error } = await supabaseServer
        .from("cards")
        .insert({
            owner_key: ownerKey,
            german_text: german,
            swahili_text: swahili,
            german_format: germanFormat,
            swahili_format: swahiliFormat,
            german_example: germanExample || null,
            swahili_example: swahiliExample || null,
            image_path: body.imagePath ?? null,
            sentence_explanation: sentenceExplanation,
            type,
        })
        .select("id, german_text, swahili_text, german_format, swahili_format, german_example, swahili_example, image_path, audio_path, sentence_explanation, created_at, type")
        .single();

    if (error) {
        await cleanupCardImage(incomingImagePath, ownerKey, "create_insert");
        if ((error as { code?: string }).code === "23505") {
            return NextResponse.json(
                { error: "Diese Karte existiert bereits." },
                { status: 409 }
            );
        }

        console.error(error);
        diagnostics.supabaseFailure("cards", "insert", error.code);
        return NextResponse.json(
            { error: "Speichern fehlgeschlagen." },
            { status: 500 }
        );
    }

    const { error: progressError } = await supabaseServer
        .from("card_progress")
        .insert({
            card_id: card.id,
            owner_key: ownerKey,
            level: 0,
            due_date: new Date().toISOString().slice(0, 10),
        });

    if (progressError) {
        console.error(progressError);
        diagnostics.supabaseFailure("card_progress", "insert", progressError.code);
        return NextResponse.json(
            { error: "Speichern fehlgeschlagen." },
            { status: 500 }
        );
    }

    return NextResponse.json({ card });
});

export const GET = withServerDiagnostics("/api/cards", async (req, diagnostics) => {
    const audit = new ServerPerformanceAudit("/api/cards");
    const { user, response } = await requireUserWithPerformance(audit, requireUser);
    if (response) return audit.response(response);
    diagnostics.setUser(user.id);

    const { searchParams } = new URL(req.url);
    const ownerKey = user.id;
    const q = searchParams.get("q");
    const id = searchParams.get("id");
    const resolvedType = resolveCardTypeFilter(searchParams.get("type"));
    const groupIds = parseGroupIds(searchParams);
    const mediaFilter = parseCardMediaFilter(searchParams.get("media"));
    const librarySort = parseCardLibrarySort(searchParams.get("sort"));
    const pageSize = parseCardLibraryPage(searchParams.get("limit"));
    const pageOffset = parseCardLibraryPage(searchParams.get("offset")) ?? 0;
    const usesPagination = !id && pageSize !== null;
    let allowedCardIds: string[] | null;

    try {
        allowedCardIds = await audit.measure("group_filter", () => getAllowedCardIdsByGroups(ownerKey, groupIds, resolvedType));
    } catch (error) {
        console.error("[api/cards] group filter resolution failed", {
            ownerKey,
            type: resolvedType,
            groupCount: groupIds.length,
            error,
        });
        return audit.response(NextResponse.json(
            { error: "Karten konnten nicht geladen werden (Gruppenfilter)." },
            { status: 500 }
        ));
    }

    if (allowedCardIds && allowedCardIds.length === 0) {
        if (id) return audit.response(NextResponse.json({ card: null }), { groupFilterIds: 0 });
        return audit.response(NextResponse.json(usesPagination ? { cards: [], total: 0 } : { cards: [] }), { groupFilterIds: 0 });
    }

    let query = supabaseServer
        .from("cards")
        .select("id, german_text, swahili_text, german_format, swahili_format, german_example, swahili_example, image_path, audio_path, sentence_explanation, created_at, type", usesPagination ? { count: "exact" } : undefined)
        .eq("owner_key", ownerKey);

    if (id) query = query.eq("id", id);

    query = applyCardTypeFilter(query, resolvedType);

    if (allowedCardIds) query = query.in("id", allowedCardIds);

    if (q && q.trim().length > 0) {
        query = query.or(`german_text.ilike.%${q}%,swahili_text.ilike.%${q}%`);
    }

    if (mediaFilter === "with-image") query = query.not("image_path", "is", null);
    if (mediaFilter === "with-audio") query = query.not("audio_path", "is", null);
    if (mediaFilter === "without-image") query = query.is("image_path", null);

    const { data, error, count } = await audit.measure("cards_query", async () => {
        if (id) return query;
        const ordered = librarySort === "recent"
            ? query.order("created_at", { ascending: false })
            : query.order("german_text", { ascending: librarySort === "az" });
        return usesPagination
            ? ordered.range(pageOffset, pageOffset + Math.min(pageSize ?? 50, 100) - 1)
            : ordered;
    });

    if (error) {
        console.error(error);
        diagnostics.supabaseFailure("cards", "select", error.code);
        return audit.response(NextResponse.json(
            { error: "Karten konnten nicht geladen werden." },
            { status: 500 }
        ));
    }

    const cards = data ?? [];

    const [notesResult, groupsResult, wordResult] = await Promise.allSettled([
        audit.measure("notes_enrichment", () => getCardNotes(ownerKey, cards)),
        audit.measure("groups_enrichment", () => getCardGroups(ownerKey, cards.map((card) => String(card.id)), resolvedType)),
        audit.measure("word_enrichment", () => getWordUnderstandingByCard(ownerKey, cards)),
    ]);

    if (notesResult.status === "rejected") {
        console.error("[api/cards] note status enrichment failed", { error: notesResult.reason });
        return audit.response(NextResponse.json({ error: "Karten konnten nicht vollständig geladen werden." }, { status: 500 }));
    }
    if (groupsResult.status === "rejected") {
        console.error("[api/cards] card group enrichment failed", {
            ownerKey,
            type: resolvedType,
            cardCount: cards.length,
            error: groupsResult.reason,
        });
        return audit.response(NextResponse.json(
            { error: "Karten konnten nicht vollständig geladen werden (Gruppen)." },
            { status: 500 }
        ));
    }

    if (wordResult.status === "rejected") {
        console.error("[api/cards] word understanding status failed", { error: wordResult.reason });
        return audit.response(NextResponse.json({ error: "Karten konnten nicht vollständig geladen werden (Worterklärung)." }, { status: 500 }));
    }
    const notesByCard = notesResult.value;
    const groupsByCard = groupsResult.value;
    const wordUnderstandingByCard = wordResult.value;

    if (id) {
        const transformStartedAt = performance.now();
        const card = cards[0] ? { ...cards[0], has_note: hasCardNote(notesByCard.get(String(cards[0].id)) ?? {}, cards[0].type), note_preview: notesByCard.get(String(cards[0].id)) ?? null, groups: groupsByCard.get(String(cards[0].id)) ?? [], word_enrichment: wordUnderstandingByCard.get(String(cards[0].id)) ?? null } : null;
        audit.mark("transform", transformStartedAt);
        return audit.response(NextResponse.json({ card }), {
            cardCount: cards.length,
            groupFilterIds: allowedCardIds?.length ?? 0,
            noteQueryBatches: Math.ceil(cards.length / 200),
            groupQueryBatches: Math.ceil(cards.length / 200),
            wordQueryBatches: Math.ceil(cards.filter((card) => card.type !== "sentence").length / 150),
        });
    }

    const transformStartedAt = performance.now();
    const result = NextResponse.json({
        cards: cards.map((card) => ({ ...card, has_note: hasCardNote(notesByCard.get(String(card.id)) ?? {}, card.type), note_preview: notesByCard.get(String(card.id)) ?? null, groups: groupsByCard.get(String(card.id)) ?? [], word_enrichment: wordUnderstandingByCard.get(String(card.id)) ?? null })),
        ...(usesPagination ? { total: count ?? cards.length } : {}),
    });
    audit.mark("transform", transformStartedAt);
    return audit.response(result, {
        cardCount: cards.length,
        groupFilterIds: allowedCardIds?.length ?? 0,
        noteQueryBatches: Math.ceil(cards.length / 200),
        groupQueryBatches: Math.ceil(cards.length / 200),
        wordQueryBatches: Math.ceil(cards.filter((card) => card.type !== "sentence").length / 150),
    });
});

export const DELETE = withServerDiagnostics("/api/cards", async (req, diagnostics) => {
    const { user, response } = await requireUser();
    if (response) return response;
    diagnostics.setUser(user.id);

    const { searchParams } = new URL(req.url);
    const ownerKey = user.id;
    const id = searchParams.get("id");
    if (id) {
        const result = await deleteOwnedCards({ supabase: supabaseServer, userId: ownerKey, cardIds: [id] });
        if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
        if (result.deletedIds.length === 0) return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404 });
        return NextResponse.json(result);
    }

    const body = (await req.json().catch(() => ({}))) as { ids?: string[] };
    const ids = Array.isArray(body.ids)
        ? body.ids.map((value) => String(value).trim()).filter(Boolean)
        : [];
    if (ids.length === 0) {
        return NextResponse.json({ error: "id or ids are required" }, { status: 400 });
    }

    const result = await deleteOwnedCards({ supabase: supabaseServer, userId: ownerKey, cardIds: ids });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ...result, deletedCount: result.deletedIds.length });
});

type UpdateCardBody = {
    id: string;
    german?: string;
    swahili?: string;
    germanFormat?: unknown;
    swahiliFormat?: unknown;
    germanExample?: string | null;
    swahiliExample?: string | null;
    imagePath?: string | null;
    sentenceExplanation?: unknown;
    type?: "vocab" | "sentence";
};

export const PATCH = withServerDiagnostics("/api/cards", async (req, diagnostics) => {
    const { user, response } = await requireUser();
    if (response) return response;
    diagnostics.setUser(user.id);

    const body = (await req.json()) as UpdateCardBody;
    const ownerKey = user.id;

    if (!body.id) {
        return NextResponse.json({ error: "id is required" }, { status: 400 });
    }
    if (("germanFormat" in body && typeof body.german !== "string") || ("swahiliFormat" in body && typeof body.swahili !== "string")) return NextResponse.json({ error: "Text und Formatierung müssen zusammen gespeichert werden." }, { status: 400 });
    const germanFormat = "germanFormat" in body ? parseTextFormatting(body.germanFormat, body.german?.trim() ?? "") : undefined;
    const swahiliFormat = "swahiliFormat" in body ? parseTextFormatting(body.swahiliFormat, body.swahili?.trim() ?? "") : undefined;
    if (("germanFormat" in body && body.germanFormat != null && germanFormat === null) || ("swahiliFormat" in body && body.swahiliFormat != null && swahiliFormat === null)) return NextResponse.json({ error: "Ungültige Textformatierung." }, { status: 400 });

    if (body.imagePath !== undefined && body.imagePath !== null && !isOwnedCardImagePath(body.imagePath, ownerKey)) {
        return NextResponse.json({ error: "Ungültiger Bildpfad." }, { status: 400 });
    }

    let sentenceExplanation: ReturnType<typeof parseSentenceExplanation> = null;
    const incomingImagePath = typeof body.imagePath === "string" ? body.imagePath : null;
    let existing: { type: string; german_text: string; swahili_text: string; image_path: string | null } | null = null;
    if ("imagePath" in body || "sentenceExplanation" in body || typeof body.german === "string" || typeof body.swahili === "string" || body.type === "vocab" || body.type === "sentence") {
        const { data, error: lookupError } = await supabaseServer.from("cards")
            .select("type,german_text,swahili_text,image_path")
            .eq("id", body.id).eq("owner_key", ownerKey).single();
        if (lookupError || !data) {
            await cleanupCardImage(incomingImagePath, ownerKey, "update_lookup");
            return NextResponse.json({ error: "Karte nicht gefunden." }, { status: 404 });
        }
        existing = data;
    }
    const rollbackIncomingImage = async () => {
        if (incomingImagePath && incomingImagePath !== existing?.image_path) {
            await cleanupCardImage(incomingImagePath, ownerKey, "update_rollback");
        }
    };
    if ("sentenceExplanation" in body && existing) {
        if (existing.type !== "sentence" || body.type === "vocab") {
            await rollbackIncomingImage();
            return NextResponse.json({ error: "Nur Satzkarten können Lernerklärungen haben." }, { status: 400 });
        }
        sentenceExplanation = body.sentenceExplanation == null ? null : parseSentenceExplanation(body.sentenceExplanation);
        if (body.sentenceExplanation != null && (!sentenceExplanation || !explanationMatchesSentences(sentenceExplanation, body.german ?? existing.german_text, body.swahili ?? existing.swahili_text))) {
            await rollbackIncomingImage();
            return NextResponse.json({ error: "Ungültige Lernerklärung." }, { status: 400 });
        }
    }
    if (existing && (body.type ?? existing.type) === "sentence"
        && (typeof body.german === "string" || typeof body.swahili === "string" || body.type === "sentence")) {
        const duplicate = await findExistingSentencePair(ownerKey, body.german?.trim() ?? existing.german_text,
            body.swahili?.trim() ?? existing.swahili_text, String(body.id));
        if (duplicate.error) {
            diagnostics.supabaseFailure("cards", "select", duplicate.error.code, 503);
            await rollbackIncomingImage();
            return NextResponse.json({ error: "Duplikatprüfung fehlgeschlagen." }, { status: 503 });
        }
        if (duplicate.match) {
            await rollbackIncomingImage();
            return NextResponse.json({ code: "duplicate_sentence", error: "Diese Satzkarte existiert bereits.", existingId: duplicate.match.id }, { status: 409 });
        }
    }
    if (existing && (body.type ?? existing.type) === "sentence"
        && (body.type === "sentence" || typeof body.german === "string" || typeof body.swahili === "string")) {
        const nextGerman = body.german?.trim() ?? existing.german_text;
        const nextSwahili = body.swahili?.trim() ?? existing.swahili_text;
        if (!nextGerman || !nextSwahili || nextGerman.length > 500 || nextSwahili.length > 500) {
            await rollbackIncomingImage();
            return NextResponse.json({ error: "Bitte beide Sätze prüfen (maximal 500 Zeichen)." }, { status: 400 });
        }
        const languageError = await rejectSentenceLanguageMismatch(ownerKey, nextGerman, nextSwahili);
        if (languageError) {
            await rollbackIncomingImage();
            return languageError;
        }
    }

    const updates: Record<string, unknown> = {};
    if (typeof body.german === "string") updates.german_text = body.german.trim();
    if (typeof body.swahili === "string") updates.swahili_text = body.swahili.trim();
    if ("germanFormat" in body) updates.german_format = germanFormat;
    if ("swahiliFormat" in body) updates.swahili_format = swahiliFormat;
    if ("germanExample" in body) updates.german_example = sanitizeExampleMarkup(body.germanExample ?? "") || null;
    if ("swahiliExample" in body) updates.swahili_example = sanitizeExampleMarkup(body.swahiliExample ?? "") || null;
    if ("imagePath" in body) updates.image_path = body.imagePath ?? null;
    if ("sentenceExplanation" in body) updates.sentence_explanation = sentenceExplanation;
    else if (existing?.type === "sentence" && (
        (typeof body.german === "string" && body.german.trim() !== existing.german_text) ||
        (typeof body.swahili === "string" && body.swahili.trim() !== existing.swahili_text) ||
        body.type === "vocab"
    )) updates.sentence_explanation = null;
    if (body.type === "vocab" || body.type === "sentence") updates.type = body.type;

    const { data, error } = await supabaseServer
        .from("cards")
        .update(updates)
        .eq("id", body.id)
        .eq("owner_key", ownerKey)
        .select()
        .single();

    if (error) {
        await rollbackIncomingImage();
        if ((error as { code?: string }).code === "23505") {
            return NextResponse.json(
                { error: "Diese Karte existiert bereits." },
                { status: 409 }
            );
        }

        console.error(error);
        diagnostics.supabaseFailure("cards", "update", error.code);
        return NextResponse.json(
            { error: "Aktualisieren fehlgeschlagen." },
            { status: 500 }
        );
    }

    if ("imagePath" in body && existing?.image_path && existing.image_path !== body.imagePath) {
        await cleanupCardImage(existing.image_path, ownerKey, "update_replaced_image");
    }

    return NextResponse.json({ card: data });
});
