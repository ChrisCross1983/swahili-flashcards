import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import { loadExistingImportCards } from "@/lib/cards/importExisting";
import { buildEditablePreviewState, classifyImportRows, type MappingMode, parseImportText } from "@/lib/cards/import";

type PreviewRequest = {
    rawText?: string;
    mappingMode?: MappingMode;
};

function isMappingMode(value: unknown): value is MappingMode {
    return value === "AUTO" || value === "DE_LEFT_SW_RIGHT" || value === "SW_LEFT_DE_RIGHT";
}

export async function POST(req: Request) {
    const { user, response } = await requireUser();
    if (response) return response;

    let body: PreviewRequest;
    try {
        body = (await req.json()) as PreviewRequest;
    } catch {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    if (!body || typeof body !== "object" || (body.mappingMode !== undefined && !isMappingMode(body.mappingMode))) {
        return NextResponse.json({ error: "Ungültige Sprachrichtung." }, { status: 400 });
    }
    const rawText = typeof body.rawText === "string" ? body.rawText : "";
    const mappingMode = body.mappingMode ?? "AUTO";

    if (!rawText.trim()) {
        return NextResponse.json({ error: "rawText ist erforderlich." }, { status: 400 });
    }

    const parsed = parseImportText(rawText);

    const { cards: existingVocabCards, error } = await loadExistingImportCards(user.id);

    if (error) {
        console.error(error);
        return NextResponse.json({ error: "Preview konnte nicht erstellt werden." }, { status: 500 });
    }

    const classification = classifyImportRows(parsed.validRows, existingVocabCards, mappingMode, parsed.invalidRows, parsed.totalLines);

    return NextResponse.json({
        ...classification,
        editableRows: buildEditablePreviewState(classification),
    });
}
