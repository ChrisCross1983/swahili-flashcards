import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import CardDetailSheet from "../CardDetailSheet";
import type { TrainerLibraryCard } from "@/lib/trainer/useTrainerCardLibrary";
import type { useCardMediaUrls } from "@/lib/trainer/useCardMediaUrls";

const card: TrainerLibraryCard = {
    id: "card-1",
    type: "vocab",
    german_text: "Baum",
    swahili_text: "mti",
    image_path: "owner/tree.webp",
    note_preview: { main_notes: "Merksatz" },
};

function render(mediaCache?: ReturnType<typeof useCardMediaUrls>) {
    return renderToStaticMarkup(<CardDetailSheet card={card} initialNote={card.note_preview?.main_notes} onClose={vi.fn()} onEdit={vi.fn()} mediaCache={mediaCache} />);
}

describe("card detail layout", () => {
    it("renders card content immediately and reserves its illustration slot while the signed URL resolves", () => {
        const html = render();
        expect(html).toContain("Baum");
        expect(html).toContain("mti");
        expect(html).toContain("Bild wird geladen");
        expect(html).toContain('aria-label="Karte bearbeiten"');
        expect(html).not.toContain("Deine Lernkarte");
        expect(html.indexOf("card-detail-card")).toBeLessThan(html.indexOf('data-card-option-action="edit"'));
        expect(html.indexOf('data-card-option-action="edit"')).toBeLessThan(html.indexOf("card-detail-hero"));
        expect(html).not.toContain("Karte wird geladen");
        expect(html.indexOf("card-detail-hero")).toBeLessThan(html.indexOf("card-detail-bottom"));
        expect(html.indexOf("card-detail-learning")).toBeLessThan(html.indexOf("card-detail-note"));
    });

    it("reuses a valid signed URL from the library cache without a detail-specific media request", () => {
        const mediaCache = {
            getCardMediaUrl: vi.fn(() => ({ imageUrl: "https://media.example/signed-tree", audioUrl: null, expiresAt: new Date(Date.now() + 1_000_000).toISOString(), imagePath: card.image_path ?? null, audioPath: null })),
            resolveCardMediaUrls: vi.fn(async () => ({})),
            invalidateCardMediaUrl: vi.fn(),
        } as ReturnType<typeof useCardMediaUrls>;
        const html = render(mediaCache);
        expect(html).toContain("signed-tree");
        expect(html).toContain('aria-label="Kartenbild vergrößern"');
        expect(html).not.toContain("Bild wird geladen");
        expect(mediaCache.resolveCardMediaUrls).not.toHaveBeenCalled();
    });

    it("uses sheet width for its two-column layout and lets a lone supplement fill the row", () => {
        const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
        expect(css).toContain(".card-detail { display: grid;");
        expect(css).toContain("container-type: inline-size;");
        expect(css).toContain(".card-detail-bottom:has(.card-detail-learning):has(.card-detail-note)");
        expect(css).toContain(".card-detail-bottom { display: grid; align-items: start;");
        expect(css).not.toContain(".card-detail-topline");
        const detail = fs.readFileSync(path.join(process.cwd(), "src/components/trainer/CardDetailSheet.tsx"), "utf8");
        expect(detail).toContain("onClick={() => onEdit(shown, note)}");
        const library = fs.readFileSync(path.join(process.cwd(), "src/components/trainer/SentenceLibrarySheet.tsx"), "utf8");
        const client = fs.readFileSync(path.join(process.cwd(), "src/app/trainer/TrainerClient.tsx"), "utf8");
        expect(library).toContain("onEditFromDetail(card, note)");
        expect(client).toContain('cardFormRef.current?.openEdit(card, "cards")');
    });
});
