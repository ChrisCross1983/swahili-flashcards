import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

describe("authorized card image lightbox integration", () => {
    it("reuses the same portal preview in trainer, detail, and edit surfaces", () => {
        const lightbox = read("src/components/trainer/CardImageLightbox.tsx");
        const detail = read("src/components/trainer/CardDetailSheet.tsx");
        const form = read("src/components/trainer/TrainerCardFormSheet.tsx");
        expect(lightbox).toContain("createPortal");
        expect(lightbox).toContain("CompactOverlay");
        expect(detail).toContain('"Kartenbild vergrößern"');
        expect(detail).toContain("<CardImageLightbox");
        expect(form).toContain('aria-label="Aktuelles Bild vergrößern"');
        expect(form).toContain("<CardImageLightbox");
        expect(lightbox).not.toContain("storage/v1/object/public");
    });

    it("places image deletion confirmation above the preview and only mutates on confirmation", () => {
        const trainerCard = read("src/components/trainer/TrainerCard.tsx");
        const confirm = read("src/components/ConfirmDialog.tsx");
        const overlay = read("src/components/CompactOverlay.tsx");
        expect(trainerCard).toContain("onClick={() => setImageRemoveConfirmOpen(true)}");
        expect(trainerCard).toContain("onConfirm={() => void removeImage()}");
        expect(trainerCard).toContain("onCancel={() => setImageRemoveConfirmOpen(false)}");
        expect(confirm).toContain("createPortal(");
        expect(confirm).toContain("document.body");
        expect(confirm).toContain("lockBodyScroll()");
        expect(confirm).toContain("previousFocus?.focus()");
        expect(overlay).toContain('document.querySelector(\'[data-confirm-dialog="true"]\')');
        expect(overlay).toContain("inert={inactive}");
        expect(read("src/components/trainer/CardImageLightbox.tsx")).toContain("inactive={confirmOpen}");
    });
});
