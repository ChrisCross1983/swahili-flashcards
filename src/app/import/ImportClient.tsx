"use client";

import { useEffect, useMemo, useState } from "react";
import { normalizeImportValue } from "@/lib/cards/import";
import type {
    EditablePreviewRow,
    InvalidImportRow,
    MappingMode,
    ParsedImportRow,
    ResolvedDirection,
    ConflictImportRow,
    AmbiguousImportRow,
} from "@/lib/cards/import";
import { useRouter } from "next/navigation";
import { fetchGroups } from "@/lib/groups/api";
import type { Group } from "@/lib/groups/types";

type PreviewResponse = {
    newRows: ParsedImportRow[];
    exactDuplicates: ParsedImportRow[];
    conflicts: ConflictImportRow[];
    ambiguousRows: AmbiguousImportRow[];
    invalidRows: InvalidImportRow[];
    editableRows: EditablePreviewRow[];
    directionSummary: string;
    counts: {
        totalLines: number;
        ignored: number;
        parsedValid: number;
        new: number;
        duplicates: number;
        conflicts: number;
        ambiguous: number;
        invalid: number;
    };
};

export default function ImportClient() {
    const router = useRouter();
    const [rawText, setRawText] = useState("");
    const [mappingMode, setMappingMode] = useState<MappingMode>("AUTO");
    const [preview, setPreview] = useState<PreviewResponse | null>(null);
    const [editableRows, setEditableRows] = useState<EditablePreviewRow[]>([]);
    const [status, setStatus] = useState<string>("");
    const [isPreviewing, setIsPreviewing] = useState(false);
    const [isCommitting, setIsCommitting] = useState(false);
    const [busyRowKey, setBusyRowKey] = useState<string | null>(null);
    const [groups, setGroups] = useState<Group[]>([]);
    const [groupMode, setGroupMode] = useState<"none" | "existing" | "new">("none");
    const [selectedGroupId, setSelectedGroupId] = useState("");
    const [newGroupName, setNewGroupName] = useState("");

    useEffect(() => {
        fetchGroups("vocab").then(setGroups).catch(() => setGroups([]));
    }, []);

    const reviewRows = useMemo(() => {
        const key = (german: string, swahili: string) => JSON.stringify([normalizeImportValue(german), normalizeImportValue(swahili)]);
        const seen = new Set((preview?.newRows ?? []).map(row => key(row.german, row.swahili)));
        return editableRows.map(row => {
            if (row.status !== "importable") return row;
            const pair = key(row.german, row.swahili);
            if (seen.has(pair)) return { ...row, status: "duplicate" as const, reason: "Dieses Wortpaar ist in der Importliste bereits enthalten." };
            seen.add(pair);
            return row;
        });
    }, [preview, editableRows]);

    const importableCount = (preview?.newRows.length ?? 0) + reviewRows.filter(row => row.status === "importable").length;
    const skippedCount = reviewRows.filter(row => row.status === "skipped").length;
    const duplicateCount = (preview?.exactDuplicates.length ?? 0) + reviewRows.filter(row => row.status === "duplicate").length;
    const invalidCount = reviewRows.filter(row => row.status === "invalid").length;
    const ambiguousCount = reviewRows.filter(row => row.status === "ambiguous").length;
    const conflictCount = reviewRows.filter(row => row.status === "conflict").length;
    const needsReviewCount = ambiguousCount + conflictCount;
    const busy = isPreviewing || isCommitting || busyRowKey !== null;
    const canCommit = importableCount > 0 && needsReviewCount === 0 && !busy;

    function resetPreview() {
        setPreview(null);
        setEditableRows([]);
        setStatus("");
    }

    async function analyzeImport() {
        setIsPreviewing(true);
        setStatus("");
        setPreview(null);
        setEditableRows([]);

        try {
            const res = await fetch("/api/cards/import/preview", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ rawText, mappingMode }),
            });

            const json = await res.json();
            if (!res.ok) {
                setStatus(json.error ?? "Preview fehlgeschlagen.");
                return;
            }

            const response = json as PreviewResponse;
            setPreview(response);
            setEditableRows(response.editableRows ?? []);
            setStatus("Preview erstellt.");
        } catch {
            setStatus("Preview fehlgeschlagen.");
        } finally {
            setIsPreviewing(false);
        }
    }

    function updateEditableRow(rowKey: string, updater: (row: EditablePreviewRow) => EditablePreviewRow) {
        setEditableRows((rows) => rows.map((row) => (row.rowKey === rowKey ? updater(row) : row)));
    }

    function swapDirection(rowKey: string) {
        updateEditableRow(rowKey, (row) => ({
            ...row,
            german: row.swahili,
            swahili: row.german,
            direction: row.direction === "DE_LEFT_SW_RIGHT" ? "SW_LEFT_DE_RIGHT" : "DE_LEFT_SW_RIGHT",
            status: "ambiguous",
            selectedAction: "keep",
            reason: "Richtung wurde getauscht. Bitte neu prüfen.",
        }));
    }

    async function revalidateRow(row: EditablePreviewRow) {
        setBusyRowKey(row.rowKey);
        setStatus("");
        try {
            const res = await fetch("/api/cards/import/revalidate-row", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    row: {
                        lineNumber: row.lineNumber,
                        rawLine: row.rawLine,
                        german: row.german,
                        swahili: row.swahili,
                        direction: row.direction,
                        selectedAction: row.selectedAction,
                    },
                }),
            });
            const json = await res.json();
            if (!res.ok) {
                setStatus(json.error ?? "Neuprüfung fehlgeschlagen.");
                return;
            }

            const updated = json.row as EditablePreviewRow;
            setEditableRows((rows) => rows.map((entry) => (entry.rowKey === row.rowKey ? { ...updated, rowKey: entry.rowKey } : entry)));
        } catch {
            setStatus("Neuprüfung fehlgeschlagen.");
        } finally {
            setBusyRowKey(null);
        }
    }

    async function commitImport() {
        if (!preview || !canCommit) return;

        setIsCommitting(true);
        setStatus("");

        const manualRows: ParsedImportRow[] = reviewRows.filter((row) => row.status === "importable").map((row) => ({
            lineNumber: row.lineNumber,
            rawLine: row.rawLine,
            leftValue: row.german,
            rightValue: row.swahili,
            leftNormalized: row.german.toLowerCase(),
            rightNormalized: row.swahili.toLowerCase(),
            german: row.german,
            swahili: row.swahili,
            germanNormalized: row.german.toLowerCase(),
            swahiliNormalized: row.swahili.toLowerCase(),
            resolvedDirection: row.direction,
            directionConfidence: "high",
        }));

        const payload: Record<string, unknown> = { rows: [...preview.newRows, ...manualRows] };
        if (groupMode === "existing" && selectedGroupId) {
            payload.groupId = selectedGroupId;
        }
        if (groupMode === "new" && newGroupName.trim()) {
            payload.createGroup = { name: newGroupName.trim() };
        }

        try {
            const res = await fetch("/api/cards/import/commit", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            });
            const json = await res.json();

            const rejectionDetails = (json.rejectedRows ?? []).map((row: { lineNumber: number; reason: string }) =>
                `Zeile ${row.lineNumber}: ${row.reason}`).join("\n");
            if (!res.ok) {
                const saved = typeof json.insertedCount === "number" ? ` ${json.insertedCount} Wortpaare gespeichert.` : "";
                setStatus((json.error ?? "Import fehlgeschlagen.") + saved + (rejectionDetails ? "\n" + rejectionDetails : ""));
                if (saved) {
                    setPreview(null);
                    setEditableRows([]);
                }
                return;
            }

            const groupSuffix = json.groupAssigned ? " und einer Gruppe zugeordnet" : "";
            const omitted = importableCount - json.insertedCount;
            setStatus(`Import abgeschlossen: ${json.insertedCount} neue Wortpaare gespeichert${groupSuffix}. ${duplicateCount} Duplikate, ${invalidCount} ungültig, ${skippedCount} übersprungen.`
                + (omitted ? ` ${omitted} beim Speichern nicht übernommen.\n${rejectionDetails}` : ""));
            setPreview(null);
            setEditableRows([]);
            if (!omitted && invalidCount === 0 && skippedCount === 0) setRawText("");
            const nextGroups = await fetchGroups("vocab").catch(() => groups);
            setGroups(nextGroups);
        } catch {
            setStatus("Import fehlgeschlagen.");
        } finally {
            setIsCommitting(false);
        }
    }

    return (
        <main className="min-h-screen bg-base-alt p-6 flex justify-center">
            <div className="w-full max-w-4xl">
                <div className="flex items-center justify-between gap-3">
                    <h1 className="text-3xl font-semibold tracking-wide">Bulk Import (Vokabeln)</h1>
                    <button className="btn btn-secondary text-sm" onClick={() => router.push("/trainer")}>Zurück</button>
                </div>

                <p className="mt-3 text-sm text-muted">Liste einfügen, prüfen, problematische Zeilen direkt lösen, dann importieren.</p>

                <div className="mt-6 panel space-y-4">
                    <label className="text-sm font-semibold tracking-wide">Zuordnung</label>
                    <select className="w-full rounded-xl border border-soft bg-base px-3 py-2" value={mappingMode} disabled={busy} onChange={(e) => { setMappingMode(e.target.value as MappingMode); resetPreview(); }}>
                        <option value="AUTO">Automatisch erkennen (empfohlen)</option>
                        <option value="DE_LEFT_SW_RIGHT">Deutsch links / Swahili rechts</option>
                        <option value="SW_LEFT_DE_RIGHT">Swahili links / Deutsch rechts</option>
                    </select>

                    <div className="panel-subtle">
                        <label className="text-sm font-semibold">Import-Zielgruppe (optional)</label>
                        <select className="mt-2 w-full rounded-xl border border-soft bg-base px-3 py-2" value={groupMode} disabled={busy} onChange={(e) => setGroupMode(e.target.value as "none" | "existing" | "new")}>
                            <option value="none">Keine Gruppe</option>
                            <option value="existing">Bestehende Gruppe</option>
                            <option value="new">Neue Gruppe erstellen</option>
                        </select>
                        {groupMode === "existing" ? (
                            <select className="mt-2 w-full rounded-xl border border-soft bg-base px-3 py-2" value={selectedGroupId} disabled={busy} onChange={(e) => setSelectedGroupId(e.target.value)}>
                                <option value="">Bitte wählen</option>
                                {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                            </select>
                        ) : null}
                        {groupMode === "new" ? (
                            <input className="mt-2 w-full rounded-xl border border-soft bg-base px-3 py-2" placeholder="Neue Gruppe" value={newGroupName} disabled={busy} onChange={(e) => setNewGroupName(e.target.value)} />
                        ) : null}
                    </div>

                    <label className="block text-sm font-semibold tracking-wide">Text einfügen</label>
                    <textarea className="h-64 w-full rounded-xl border border-soft bg-base p-3" placeholder="1. Hund = mbwa\n• Katze - paka\nHaus = nyumba" value={rawText} disabled={busy} onChange={(e) => { setRawText(e.target.value); resetPreview(); }} />

                    <div className="mt-4 flex gap-3">
                        <button className="btn btn-secondary text-sm" onClick={analyzeImport} disabled={busy || !rawText.trim()}>{isPreviewing ? "Prüfe..." : "Import prüfen"}</button>
                        <button className="btn btn-primary text-sm disabled:opacity-50" onClick={commitImport} disabled={!canCommit}>{isCommitting ? "Importiere..." : `${importableCount} Wortpaare importieren`}</button>
                    </div>
                </div>

                {status ? <p className="mt-4 status-note whitespace-pre-wrap">{status}</p> : null}

                {preview ? (
                    <div className="mt-6 space-y-4">
                        <div className="panel text-sm space-y-1">
                            <div>{preview.directionSummary}</div>
                            <div>{preview.counts.totalLines} Zeilen, davon {preview.counts.ignored} Leer-/Kopfzeilen.</div>
                            <div>{preview.counts.parsedValid} bei der Analyse formal gültige Wortpaare erkannt.</div>
                            <div>{importableCount} aktuell importierbar.</div>
                            <div>{duplicateCount} Duplikate (gespeichert oder in der Liste).</div>
                            <div>{ambiguousCount} unsichere Zuordnungen, {conflictCount} Konflikte.</div>
                            <div>{invalidCount} ungültig, {skippedCount} übersprungen.</div>
                            {needsReviewCount > 0 ? <p className="text-muted">Bitte offene Zuordnungen bestätigen und Konflikte korrigieren oder überspringen. Für die gesamte Liste kann oben eine Richtung gewählt und erneut geprüft werden.</p> : null}
                        </div>

                        <RowBlock title="Neu / importierbar" rows={preview.newRows} />
                        <RowBlock title="Duplikate" rows={preview.exactDuplicates} />

                        <div className="panel">
                            <h2 className="font-semibold">Zeilen prüfen ({reviewRows.length})</h2>
                            {editableRows.length === 0 ? <p className="mt-2 text-sm text-muted">Keine Einträge.</p> : null}
                            <div className="mt-3 space-y-3">
                                {reviewRows.map((row) => (
                                    <EditableRowCard
                                        key={row.rowKey}
                                        row={row}
                                        busy={busy}
                                        onChange={(next) => updateEditableRow(row.rowKey, () => next)}
                                        onSwap={() => swapDirection(row.rowKey)}
                                        onRevalidate={() => revalidateRow(row)}
                                        onAccept={async () => {
                                            updateEditableRow(row.rowKey, (entry) => ({ ...entry, selectedAction: "keep" }));
                                            await revalidateRow({ ...row, selectedAction: "keep" });
                                        }}
                                        onSkip={() => updateEditableRow(row.rowKey, (entry) => ({ ...entry, selectedAction: "skip", status: "skipped", reason: "Vom Nutzer übersprungen." }))}
                                    />
                                ))}
                            </div>
                        </div>
                    </div>
                ) : null}
            </div>
        </main>
    );
}

function statusBadge(status: EditablePreviewRow["status"]) {
    if (status === "importable") return "✅ Akzeptiert";
    if (status === "duplicate") return "ℹ️ Duplikat";
    if (status === "conflict") return "⚠️ Prüfen";
    if (status === "ambiguous") return "⚠️ Richtung prüfen";
    if (status === "skipped") return "⏭️ Übersprungen";
    return "❌ Ungültig";
}

function EditableRowCard({
    row,
    busy,
    onChange,
    onSwap,
    onRevalidate,
    onAccept,
    onSkip,
}: {
    row: EditablePreviewRow;
    busy: boolean;
    onChange: (row: EditablePreviewRow) => void;
    onSwap: () => void;
    onRevalidate: () => void;
    onAccept: () => void;
    onSkip: () => void;
}) {
    const [showAdvanced, setShowAdvanced] = useState(false);
    const setDirection = (direction: ResolvedDirection) => onChange({ ...row, german: direction === row.direction ? row.german : row.swahili, swahili: direction === row.direction ? row.swahili : row.german, direction, selectedAction: "keep", status: "ambiguous", reason: "Richtung geändert. Bitte neu prüfen." });

    return (
        <div className="panel-subtle text-sm space-y-2">
            <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">Zeile {row.lineNumber}</span>
                <span className="badge">{statusBadge(row.status)}</span>
            </div>
            <p className="text-xs text-muted whitespace-pre-wrap">{row.rawLine}</p>
            <div className="grid gap-2 md:grid-cols-2">
                <label>Deutsch<input className="block w-full rounded-lg border border-soft px-2 py-1 bg-base" value={row.german} disabled={busy} onChange={(e) => onChange({ ...row, german: e.target.value, status: "ambiguous", selectedAction: "keep", reason: "Wert geändert. Bitte neu prüfen." })} placeholder="Deutsch" /></label>
                <label>Swahili<input className="block w-full rounded-lg border border-soft px-2 py-1 bg-base" value={row.swahili} disabled={busy} onChange={(e) => onChange({ ...row, swahili: e.target.value, status: "ambiguous", selectedAction: "keep", reason: "Wert geändert. Bitte neu prüfen." })} placeholder="Swahili" /></label>
            </div>
            <div className="flex flex-wrap gap-2">
                <button className="btn btn-primary text-xs" onClick={onAccept} disabled={busy}>{busy ? "Prüfe..." : "Akzeptieren"}</button>
                <button className="btn btn-ghost text-xs" onClick={onSkip} disabled={busy}>Überspringen</button>
                <button className="btn btn-utility text-xs" onClick={() => setShowAdvanced((prev) => !prev)}>
                    {showAdvanced ? "Weniger Optionen" : "Bearbeiten"}
                </button>
            </div>
            {showAdvanced ? (
                <div className="flex flex-wrap gap-2">
                    <button className="btn btn-ghost text-xs" onClick={onSwap} disabled={busy}>Richtung tauschen</button>
                    <button className="btn btn-ghost text-xs" onClick={() => setDirection("DE_LEFT_SW_RIGHT")} disabled={busy}>DE → SW</button>
                    <button className="btn btn-ghost text-xs" onClick={() => setDirection("SW_LEFT_DE_RIGHT")} disabled={busy}>SW → DE</button>
                    <button className="btn btn-secondary text-xs" onClick={onRevalidate} disabled={busy}>{busy ? "Prüfe..." : "Neu prüfen"}</button>
                </div>
            ) : null}
            <p className="text-xs text-muted">{row.reason}</p>
            {showAdvanced && row.directionExplanation ? <p className="text-xs text-muted">{row.directionExplanation}</p> : null}
            {row.existingMatches?.length ? (
                <div className="text-xs text-muted">
                    <div>Bestehende ähnliche Karten:</div>
                    <ul className="list-disc pl-5">
                        {row.existingMatches.map((m) => <li key={m.id}>{m.german} → {m.swahili}</li>)}
                    </ul>
                </div>
            ) : null}
        </div>
    );
}

function RowBlock({ title, rows }: { title: string; rows: ParsedImportRow[] }) {
    return (
        <div className="panel">
            <h2 className="font-semibold">{title} ({rows.length})</h2>
            {rows.length === 0 ? <p className="mt-2 text-sm text-muted">Keine Einträge.</p> : null}
            {rows.length > 0 ? (
                <ul className="mt-2 space-y-1 text-sm">
                    {rows.map((row) => (
                        <li key={`${row.lineNumber}-${row.germanNormalized}-${row.swahiliNormalized}`}>Zeile {row.lineNumber}: {row.german} → {row.swahili}{row.duplicateReason ? ` — ${row.duplicateReason}` : ""}{row.directionConfidence === "low" ? " (Listenrichtung übernommen)" : ""}</li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}
