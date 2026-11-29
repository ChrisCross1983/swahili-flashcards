"use client";

import { useRef, useState } from "react";
import { shouldOpenNotesSection } from "@/lib/trainer/cardFormBehavior";

export function useTrainerCardFormNotes(onSaved: (cardId: string, mainNotes: string) => void) {
    const [formNoteOpen, setFormNoteOpen] = useState(false);
    const [formNoteDraft, setFormNoteDraft] = useState({ mainNotes: "" });
    const [formNoteLoading, setFormNoteLoading] = useState(false);
    const [formNoteSaving, setFormNoteSaving] = useState(false);
    const [formNoteStatus, setFormNoteStatus] = useState<string | null>(null);
    const [savedFormNote, setSavedFormNote] = useState("");
    const [formNoteLoadFailed, setFormNoteLoadFailed] = useState(false);
    const savedFormNoteRef = useRef("");
    const noteMutationLock = useRef(false);
    const loadSequence = useRef(0);

    function resetFormNotes() {
        loadSequence.current++;
        setFormNoteOpen(false);
        setFormNoteDraft({ mainNotes: "" });
        setFormNoteLoading(false);
        setFormNoteSaving(false);
        setFormNoteStatus(null);
        setSavedFormNote("");
        setFormNoteLoadFailed(false);
        savedFormNoteRef.current = "";
    }

    function restoreDraftNote(note: string) {
        setFormNoteDraft({ mainNotes: note });
        savedFormNoteRef.current = "";
        setSavedFormNote("");
        setFormNoteLoadFailed(false);
        setFormNoteOpen(shouldOpenNotesSection(note));
        setFormNoteStatus(null);
    }

    function hydrateFormNotes(note: string) {
        loadSequence.current++;
        setFormNoteDraft({ mainNotes: note });
        savedFormNoteRef.current = note;
        setSavedFormNote(note);
        setFormNoteLoadFailed(false);
        setFormNoteLoading(false);
        setFormNoteStatus(null);
        setFormNoteOpen(shouldOpenNotesSection(note));
    }

    async function loadFormNotes(cardId: string) {
        const sequence = ++loadSequence.current;
        setFormNoteLoading(true);
        setFormNoteLoadFailed(false);
        setFormNoteStatus(null);
        try {
            const res = await fetch(`/api/cards/notes?cardId=${encodeURIComponent(cardId)}`, { cache: "no-store" });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error ?? "Notizen konnten nicht geladen werden.");
            if (sequence !== loadSequence.current) return;
            const mainNotes = json.note?.main_notes ?? "";
            setFormNoteDraft({ mainNotes });
            savedFormNoteRef.current = mainNotes;
            setSavedFormNote(mainNotes);
            setFormNoteOpen(shouldOpenNotesSection(mainNotes));
        } catch (error) {
            if (sequence !== loadSequence.current) return;
            setFormNoteStatus(error instanceof Error ? error.message : "Notizen konnten nicht geladen werden.");
            setFormNoteLoadFailed(true);
            setFormNoteOpen(false);
        } finally {
            if (sequence === loadSequence.current) setFormNoteLoading(false);
        }
    }

    async function saveFormNotes(cardId: string, noteText = formNoteDraft.mainNotes, allowRemoval = false) {
        if (formNoteLoadFailed || formNoteLoading) {
            setFormNoteStatus("Notiz nicht geladen. Bitte erneut laden, bevor du speicherst.");
            return false;
        }
        if (noteText === savedFormNoteRef.current) return true;
        if (!noteText.trim() && savedFormNoteRef.current.trim() && !allowRemoval) {
            setFormNoteStatus("Zum Entfernen bitte „Notiz entfernen“ wählen.");
            return false;
        }
        if (noteMutationLock.current) return false;
        noteMutationLock.current = true;
        setFormNoteSaving(true);
        setFormNoteStatus(null);
        try {
            const res = await fetch("/api/cards/notes", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    cardId,
                    mainNotes: noteText,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error ?? "Notizen konnten nicht gespeichert werden.");
            savedFormNoteRef.current = noteText;
            setSavedFormNote(noteText);
            setFormNoteDraft({ mainNotes: noteText });
            onSaved(cardId, noteText);
            setFormNoteStatus(allowRemoval ? "Notiz entfernt." : "Notiz gespeichert.");
            return true;
        } catch (error) {
            setFormNoteStatus(error instanceof Error ? error.message : "Notizen konnten nicht gespeichert werden.");
            return false;
        } finally {
            noteMutationLock.current = false;
            setFormNoteSaving(false);
        }
    }

    function removeFormNotes(cardId: string) {
        return saveFormNotes(cardId, "", true);
    }

    return {
        formNoteOpen,
        setFormNoteOpen,
        formNoteDraft,
        setFormNoteDraft,
        formNoteLoading,
        formNoteSaving,
        formNoteStatus,
        savedFormNote,
        formNoteDirty: formNoteDraft.mainNotes !== savedFormNote,
        formNoteLoadFailed,
        setFormNoteStatus,
        resetFormNotes,
        restoreDraftNote,
        hydrateFormNotes,
        loadFormNotes,
        saveFormNotes,
        removeFormNotes,
    };
}
