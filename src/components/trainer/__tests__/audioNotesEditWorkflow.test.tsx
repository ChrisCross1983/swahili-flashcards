import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import NoteEditor from "../NoteEditor";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");
const form = read("src/components/trainer/TrainerCardFormSheet.tsx");
const media = read("src/lib/trainer/useTrainerCardMedia.ts");
const notes = read("src/lib/trainer/useTrainerCardFormNotes.ts");
const saveFlow = read("src/lib/trainer/useTrainerCardSaveFlow.ts");
const understanding = read("src/components/trainer/WordUnderstandingFeature.tsx");
const illustration = read("src/components/trainer/IllustrationControls.tsx");
const styles = read("src/app/globals.css");

describe("card edit audio and notes workflow", () => {
    it("keeps a typed note as an editor draft without a second live preview", () => {
        const html = renderToStaticMarkup(<NoteEditor id="note" value="Noch nicht gespeichert" onChange={vi.fn()} />);
        expect(html).toContain("Noch nicht gespeichert");
        expect(html).not.toContain("note-preview");
        expect(form).toContain("present={Boolean(savedFormNote.trim())}");
        expect(form).toContain("formNoteDirty");
        expect(notes).toContain("noteMutationLock.current = true");
        expect(notes.indexOf("if (!res.ok) throw")).toBeLessThan(notes.indexOf("savedFormNoteRef.current = noteText"));
    });

    it("separates audio recording, preview, upload, and confirmed removal", () => {
        const stopped = media.slice(media.indexOf("recorder.onstop = () =>"), media.indexOf("recorder.start();"));
        expect(stopped).toContain("setPendingAudioBlob(blob)");
        expect(stopped).not.toContain('fetch("/api/upload-audio"');
        expect(media).toContain("function savePendingAudioForEdit");
        expect(media).toContain("audioUploadPromiseRef.current");
        expect(media).toContain("if (!response.ok || !body?.audio_path)");
        expect(media).toContain("onAudioUpdated(resolvedCardId, body.audio_path)");
        expect(form).toContain("Aufnahme speichern");
        expect(form).toContain("media.discardPendingAudio");
        expect(form).toContain("setAudioRemoveConfirmOpen(true)");
        expect(form).toContain("onConfirm={() => void confirmRemoveAudio()}");
        expect(form).toContain("onCancel={() => setAudioRemoveConfirmOpen(false)}");
        expect(form).not.toContain("onClick={() => void media.removeAudioForEdit(editingId)}");
    });

    it("keeps note removal explicit and card save consistent with the note draft", () => {
        expect(form).toContain("Notiz speichern");
        expect(form).toContain("Karte und Notiz speichern");
        expect(form).toContain("setNoteRemoveConfirmOpen(true)");
        expect(form).toContain("onConfirm={() => void confirmRemoveNote()}");
        expect(form).toContain("onCancel={() => setNoteRemoveConfirmOpen(false)}");
        expect(notes).toContain("!noteText.trim() && savedFormNoteRef.current.trim() && !allowRemoval");
        expect(saveFlow).toContain("const notesSaved = await saveFormNotes(updatedCardId)");
        expect(saveFlow).toContain("await saveFormNotes(createdCardId, formNoteText)");
        expect(form).toContain('extraLabel="Verwerfen"');
        expect(form).toContain('cancelLabel="Weiterbearbeiten"');
        expect(form).toContain("function canSaveNoteDraft()");
        expect(form).toContain("Zum Entfernen bitte „Notiz entfernen“ wählen oder den Entwurf verwerfen.");
        expect(form).toContain('setFormNoteDraft({ mainNotes: savedFormNote })');
    });
    it("uses shared primary and remove styles and announces recording without motion dependency", () => {
        expect(illustration).toContain('className="btn btn-primary');
        expect(understanding).toContain('className="btn btn-primary mt-3 min-h-11"');
        expect(form).toContain('className="btn btn-primary min-h-11 text-sm');
        expect(form).toContain('className="btn btn-remove-subtle');
        expect(understanding).toContain('className="btn btn-remove-subtle');
        expect(form).toContain('className="audio-recording-dot"');
        expect(form).toContain('role="status" aria-live="polite"');
        expect(form).toContain('Aufnahme stoppen</button>');
        expect(form).toContain('Aufnahme bereit zum Speichern');
        expect(styles).toContain('@media (prefers-reduced-motion: reduce) {\n    .audio-recording-dot { animation: none; }');
    });
});
