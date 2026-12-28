import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { loadExistingImportCards } from "@/lib/cards/importExisting";
import { classifyImportRows, normalizeImportValue, type ParsedImportRow } from "@/lib/cards/import";
import { isGroupColorKey } from "@/lib/groups/colors";
import { withServerDiagnostics } from "@/lib/diagnostics/server";

type CommitRequest = {
    rows?: Array<ParsedImportRow & { selectedAction?: "keep" | "skip" }>;
    groupId?: string | null;
    createGroup?: {
        name?: string;
        color?: string | null;
    } | null;
};

function isValidRow(value: unknown): value is ParsedImportRow {
    if (!value || typeof value !== "object") return false;
    const row = value as ParsedImportRow;
    return typeof row.german === "string" && typeof row.swahili === "string";
}

export const POST = withServerDiagnostics("/api/cards/import/commit", async (req, diagnostics) => {
    const { user, response } = await requireUser();
    if (response) return response;
    diagnostics.setUser(user.id);

    let body: CommitRequest;
    try {
        body = (await req.json()) as CommitRequest;
    } catch {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    if (!body || typeof body !== "object") {
        return NextResponse.json({ error: "Ungültige Importdaten." }, { status: 400 });
    }
    if (body.createGroup?.color != null && !isGroupColorKey(body.createGroup.color)) {
        return NextResponse.json({ error: "Ungültige Gruppenfarbe." }, { status: 400 });
    }

    if (!Array.isArray(body.rows) || body.rows.some(row => !isValidRow(row))) {
        return NextResponse.json({ error: "Ungültige Importdaten. Bitte Vorschau erneut prüfen." }, { status: 400 });
    }
    const rows = body.rows.filter(row => row.selectedAction !== "skip");
    if (!rows.length) {
        return NextResponse.json({ insertedCount: 0, skippedDuplicates: 0, skippedConflicts: 0, skippedAmbiguous: 0, invalidCount: 0 });
    }

    const normalizedRows = rows.map((row, index) => {
        const german = row.german.trim();
        const swahili = row.swahili.trim();
        return {
            lineNumber: Number.isFinite(row.lineNumber) ? row.lineNumber : index + 1,
            rawLine: typeof row.rawLine === "string" ? row.rawLine : `${german} - ${swahili}`,
            leftValue: german,
            rightValue: swahili,
            leftNormalized: normalizeImportValue(german),
            rightNormalized: normalizeImportValue(swahili),
        };
    });

    const { cards: existingVocabCards, error } = await loadExistingImportCards(user.id);

    if (error) {
        console.error(error);
        diagnostics.supabaseFailure("cards", "select", error.code);
        return NextResponse.json({ error: "Import fehlgeschlagen." }, { status: 500 });
    }

    const classification = classifyImportRows(normalizedRows, existingVocabCards, "DE_LEFT_SW_RIGHT");

    const rejectedRows = [
        ...classification.exactDuplicates.map(row => ({ lineNumber: row.lineNumber, reason: row.duplicateReason })),
        ...classification.conflicts.map(row => ({ lineNumber: row.lineNumber, reason: row.reason })),
        ...classification.invalidRows.map(row => ({ lineNumber: row.lineNumber, reason: row.reason })),
        ...classification.ambiguousRows.map(row => ({ lineNumber: row.lineNumber, reason: row.reason })),
    ];
    if (!classification.newRows.length) {
        return NextResponse.json({
            insertedCount: 0,
            skippedDuplicates: classification.counts.duplicates,
            skippedConflicts: classification.counts.conflicts,
            skippedAmbiguous: classification.counts.ambiguous,
            invalidCount: classification.counts.invalid,
            rejectedRows,
        });
    }

    const insertPayload = classification.newRows.map((row) => ({
        owner_key: user.id,
        german_text: row.german,
        swahili_text: row.swahili,
        type: "vocab",
    }));

    const { data: insertedCards, error: insertError } = await supabaseServer
        .from("cards")
        .insert(insertPayload)
        .select("id");

    if (insertError) {
        console.error(insertError);
        diagnostics.supabaseFailure("cards", "insert", insertError.code);
        return NextResponse.json({ error: "Import fehlgeschlagen." }, { status: 500 });
    }

    const insertedCount = insertedCards?.length ?? 0;
    const progressPayload = (insertedCards ?? []).map((card) => ({
        card_id: card.id,
        owner_key: user.id,
        level: 0,
        due_date: new Date().toISOString().slice(0, 10),
    }));

    if (progressPayload.length > 0) {
        const { error: progressError } = await supabaseServer.from("card_progress").insert(progressPayload);
        if (progressError) {
            console.error(progressError);
            diagnostics.supabaseFailure("card_progress", "insert", progressError.code);
            return NextResponse.json({ error: "Import teilweise fehlgeschlagen (Fortschritt).", insertedCount, rejectedRows }, { status: 500 });
        }
    }

    let resolvedGroupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
    const createGroupName = String(body.createGroup?.name ?? "").trim();

    if (!resolvedGroupId && createGroupName) {
        const { data: group, error: groupCreateError } = await supabaseServer
            .from("groups")
            .insert({ owner_key: user.id, name: createGroupName, color: body.createGroup?.color ?? null, type_scope: "vocab" })
            .select("id")
            .single();

        if (groupCreateError) {
            diagnostics.supabaseFailure("groups", "insert", groupCreateError.code);
            return NextResponse.json({ error: "Importiert, aber die Gruppe konnte nicht erstellt werden.", insertedCount, rejectedRows }, { status: 500 });
        }

        resolvedGroupId = String(group.id);
    }

    if (resolvedGroupId && (insertedCards?.length ?? 0) > 0) {
        const { data: group, error: groupError } = await supabaseServer
            .from("groups")
            .select("id")
            .eq("id", resolvedGroupId)
            .eq("owner_key", user.id)
            .or("type_scope.is.null,type_scope.eq.vocab")
            .maybeSingle();

        if (groupError) {
            diagnostics.supabaseFailure("groups", "select", groupError.code);
            return NextResponse.json({ error: "Importiert, aber die Gruppe konnte nicht geladen werden.", insertedCount, rejectedRows }, { status: 500 });
        }

        if (!group) {
            return NextResponse.json({ error: "Importiert, aber ausgewählte Gruppe existiert nicht.", insertedCount, rejectedRows }, { status: 404 });
        }

        const joinRows = (insertedCards ?? []).map((card) => ({
            owner_key: user.id,
            group_id: resolvedGroupId,
            card_id: card.id,
        }));

        const { error: groupAssignError } = await supabaseServer
            .from("card_groups")
            .upsert(joinRows, { onConflict: "owner_key,card_id,group_id", ignoreDuplicates: true });

        if (groupAssignError) {
            diagnostics.supabaseFailure("card_groups", "upsert", groupAssignError.code);
            return NextResponse.json({ error: "Importiert, aber die Gruppenzuordnung ist fehlgeschlagen.", insertedCount, rejectedRows }, { status: 500 });
        }
    }

    return NextResponse.json({
        insertedCount,
        rejectedRows,
        skippedDuplicates: classification.counts.duplicates,
        skippedConflicts: classification.counts.conflicts,
        skippedAmbiguous: classification.counts.ambiguous,
        invalidCount: classification.counts.invalid,
        groupAssigned: Boolean(resolvedGroupId),
        groupId: resolvedGroupId || null,
    });
});
