"use client";

import { useMemo, useState } from "react";
import FullScreenSheet from "@/components/FullScreenSheet";
import type { Group } from "@/lib/groups/types";
import { createGroup, deleteGroup, updateGroup } from "@/lib/groups/api";
import type { CardType } from "@/lib/trainer/types";
import { isGroupColorKey, type GroupColorKey } from "@/lib/groups/colors";
import GroupColorDot from "@/components/groups/GroupColorDot";
import GroupColorPicker from "@/components/groups/GroupColorPicker";
import { cleanGroupName, normalizeGroupName } from "@/lib/groups/names";
import { SentenceFeatureIcon } from "@/components/trainer/SentenceFormDisclosure";

type Props = {
    open: boolean;
    groups: Group[];
    groupCardCounts?: Record<string, number>;
    onClose: () => void;
    onUpdated: (groups: Group[]) => void;
    onOpenGroup?: (groupId: string) => void;
    cardType: CardType;
};

export default function ManageGroupsSheet({
    open,
    groups,
    groupCardCounts = {},
    onClose,
    onUpdated,
    onOpenGroup,
    cardType,
}: Props) {
    const [name, setName] = useState("");
    const [newColor, setNewColor] = useState<GroupColorKey | null>(null);
    const [status, setStatus] = useState("");
    const [busyId, setBusyId] = useState<string | null>(null);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editingName, setEditingName] = useState("");
    const [editingColor, setEditingColor] = useState<GroupColorKey | null>(null);

    const sortedGroups = useMemo(
        () => [...groups].sort((a, b) => a.name.localeCompare(b.name)),
        [groups]
    );

    async function onCreate() {
        const trimmed = cleanGroupName(name);
        if (!trimmed) {
            setStatus("Bitte Gruppennamen eingeben.");
            return;
        }
        if (groups.some((group) => normalizeGroupName(group.name) === normalizeGroupName(trimmed))) {
            setStatus("Eine Gruppe mit diesem Namen existiert bereits.");
            return;
        }

        setBusyId("create");
        setStatus("");

        try {
            const group = await createGroup(cardType, { name: trimmed, color: newColor });
            onUpdated([...groups, group]);
            setName("");
            setNewColor(null);
            setStatus(`Gruppe „${group.name}“ erstellt.`);
        } catch (error) {
            setStatus(error instanceof Error ? error.message : "Fehler beim Erstellen.");
        } finally {
            setBusyId(null);
        }
    }

    function startRename(group: Group) {
        setEditingId(group.id);
        setEditingName(group.name);
        setEditingColor(isGroupColorKey(group.color) ? group.color : null);
        setStatus("");
    }

    async function submitRename(group: Group) {
        const trimmed = cleanGroupName(editingName);
        if (!trimmed) {
            setStatus("Name darf nicht leer sein.");
            return;
        }
        if (groups.some((entry) => entry.id !== group.id && normalizeGroupName(entry.name) === normalizeGroupName(trimmed))) {
            setStatus("Eine Gruppe mit diesem Namen existiert bereits.");
            return;
        }

        const previousColor = isGroupColorKey(group.color) ? group.color : null;
        const nameChanged = trimmed !== group.name;
        const colorChanged = editingColor !== previousColor;
        if (!nameChanged && !colorChanged) {
            setStatus("Keine Änderung an der Gruppe.");
            setEditingId(null);
            return;
        }

        setBusyId(group.id);
        setStatus("");
        try {
            const updated = await updateGroup(cardType, group.id, {
                ...(nameChanged ? { name: trimmed } : {}),
                ...(colorChanged ? { color: editingColor } : {}),
            });
            onUpdated(groups.map((entry) => (entry.id === updated.id ? updated : entry)));
            setEditingId(null);
            setStatus(`Gruppe „${updated.name}“ aktualisiert.`);
        } catch (error) {
            setStatus(error instanceof Error ? error.message : "Fehler beim Umbenennen.");
        } finally {
            setBusyId(null);
        }
    }

    async function onDelete(group: Group) {
        const ok = confirm(`Gruppe „${group.name}“ wirklich löschen?`);
        if (!ok) return;

        setBusyId(group.id);
        setStatus("");

        try {
            await deleteGroup(group.id);
            onUpdated(groups.filter((entry) => entry.id !== group.id));
            setStatus(`Gruppe „${group.name}“ gelöscht.`);
            if (editingId === group.id) {
                setEditingId(null);
            }
        } catch (error) {
            setStatus(error instanceof Error ? error.message : "Fehler beim Löschen.");
        } finally {
            setBusyId(null);
        }
    }

    return (
        <FullScreenSheet open={open} title="Gruppen verwalten" onClose={onClose}>
            <div className="panel space-y-3">
                <div className="text-sm font-semibold tracking-wide">Neue Gruppe</div>
                <div className="flex gap-2">
                    <input
                        className="min-w-0 flex-1 rounded-xl border border-soft bg-base px-3 py-2"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="z.B. Begrüßung"
                    />
                    <button type="button" className="btn btn-primary" onClick={onCreate} disabled={busyId === "create"}>
                        {busyId === "create" ? "Anlegen…" : "Anlegen"}
                    </button>
                </div>
                <GroupColorPicker value={newColor} onChange={setNewColor} />
                {status ? <p className="status-note">{status}</p> : null}
            </div>

            <div className="mt-4 space-y-2">
                {sortedGroups.map((group) => {
                    const count = Number(groupCardCounts[group.id] ?? 0);
                    const isEditing = editingId === group.id;
                    const isBusy = busyId === group.id;

                    return (
                        <div key={group.id} className="panel-subtle space-y-3">
                            <div className="flex items-start justify-between gap-2">
                                <div>
                                    {isEditing ? (
                                        <input
                                            className="rounded-lg border border-soft bg-base px-2 py-1 text-sm"
                                            value={editingName}
                                            onChange={(event) => setEditingName(event.target.value)}
                                        />
                                    ) : (
                                        <div className="flex items-center gap-2 font-semibold"><GroupColorDot color={group.color} />{group.name}</div>
                                    )}
                                    <p className="text-xs text-muted mt-1">{count} Karten</p>
                                </div>

                                <div className="flex flex-wrap gap-2 justify-end">
                                    <button
                                        type="button"
                                        className="btn btn-ghost text-sm"
                                        onClick={() => onOpenGroup?.(group.id)}
                                    >
                                        Öffnen
                                    </button>

                                    {isEditing ? (
                                        <>
                                            <button
                                                type="button"
                                                className="btn btn-primary text-sm"
                                                onClick={() => submitRename(group)}
                                                disabled={isBusy}
                                            >
                                                Speichern
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-ghost text-sm"
                                                onClick={() => setEditingId(null)}
                                            >
                                                Abbrechen
                                            </button>
                                        </>
                                    ) : (
                                        <button type="button" className="btn btn-ghost inline-flex min-h-11 items-center gap-2 text-sm" onClick={() => startRename(group)} title="Gruppe bearbeiten">
                                            <SentenceFeatureIcon name="edit" className="h-4 w-4" />Bearbeiten
                                        </button>
                                    )}

                                    <button
                                        type="button"
                                        className="btn btn-danger text-sm"
                                        onClick={() => onDelete(group)}
                                        disabled={isBusy}
                                    >
                                        {isBusy ? "Löschen…" : "Löschen"}
                                    </button>
                                </div>
                            </div>
                            {isEditing ? <GroupColorPicker value={editingColor} onChange={setEditingColor} /> : null}
                        </div>
                    );
                })}
                {groups.length === 0 ? <p className="text-sm text-muted">Du hast noch keine Gruppen.</p> : null}
            </div>
        </FullScreenSheet>
    );
}
