import Image from "next/image";
import { useRef } from "react";
import FormattedCardText from "@/components/ui/FormattedCardText";
import { LibraryFeatureStatus } from "@/components/trainer/LibraryFeatureStatus";
import FloatingLibraryMenu, { positionLibraryMenu } from "@/components/trainer/FloatingLibraryMenu";
import { SentenceFeatureIcon } from "@/components/trainer/SentenceFormDisclosure";
import type { TrainerLibraryCard } from "@/lib/trainer/useTrainerCardLibrary";
import { hasWordUnderstanding } from "@/lib/word/understanding";

type Props = {
    card: TrainerLibraryCard;
    imageUrl?: string | null;
    /** @deprecated Compatibility-only; never used to build a media URL. */
    imageBaseUrl?: string;
    selected: boolean;
    selectionMode: boolean;
    actionOpen: boolean;
    onToggleSelected: (cardId: string | number) => void;
    onToggleActions: () => void;
    onPlayAudio: (card: TrainerLibraryCard) => HTMLAudioElement | null | void;
    activePreviewKey?: string | null;
    onPreviewChange?: (key: string | null) => void;
    onEditCard: (card: TrainerLibraryCard) => void;
    onViewCard: (card: TrainerLibraryCard) => void;
    onOpenCardGroupsEditor: (card: TrainerLibraryCard) => void;
    onDeleteCard: (cardId: string) => void;
};

function ActionIcon({ name }: { name: "more" | "trash" }) {
    const paths = {
        more: <><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></>,
        trash: <><path d="M4 7h16M9 7V4h6v3m-9 0 1 13h10l1-13M10 11v6m4-6v6" /></>,
    };
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4" aria-hidden="true">{paths[name]}</svg>;
}

export const positionWordLibraryMenu = positionLibraryMenu;

export default function WordLibraryCard({
    card, imageUrl, selected, selectionMode, actionOpen, onToggleSelected, onToggleActions,
    onPlayAudio, onEditCard, onViewCard, onOpenCardGroupsEditor, onDeleteCard, activePreviewKey, onPreviewChange,
}: Props) {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const id = String(card.id);
    const word = card.german_text || "Wort";
    const cardGroups = card.groups ?? [];
    const explanation = hasWordUnderstanding(card.word_enrichment) ? card.word_enrichment : null;


    return <article className={`sentence-library-card word-library-card ${card.image_path ? "word-library-card--with-image" : ""} ${selected ? "is-selected" : ""} ${actionOpen ? "has-menu" : ""}`} data-testid="word-library-card" data-selected={selected} onClick={(event) => { if (!selectionMode && !(event.target as Element).closest("button, input, label, [data-library-status-popover]")) onViewCard(card); }}>
        <div className="word-library-head">
            {selectionMode ? <label className="sentence-library-select-hit word-library-top-action">
                <input type="checkbox" className="sentence-library-checkbox" checked={selected} onChange={() => onToggleSelected(card.id)} aria-label={`Wort auswählen: ${word}`} />
            </label> : <button ref={triggerRef} type="button" className="sentence-library-card-more word-library-top-action" data-sentence-library-menu aria-label={`Aktionen für ${word}`} aria-expanded={actionOpen} aria-controls={`word-library-actions-${id}`} onClick={onToggleActions}>
                <ActionIcon name="more" />
            </button>}
        </div>

        <button type="button" className="word-library-main" onClick={() => selectionMode ? onToggleSelected(card.id) : onViewCard(card)} aria-label={selectionMode ? `Wort auswählen: ${word}` : `Wort ansehen: ${word}`}>
            {card.image_path && imageUrl ? <Image src={imageUrl} alt="" width={80} height={80} unoptimized className="word-library-thumb" /> : null}
            <span className="word-library-pair">
                <span className="word-library-language">DE</span><FormattedCardText as="span" className="word-library-german" text={card.german_text ?? ""} formatting={card.german_format} />
                <span className="word-library-language">SW</span><FormattedCardText as="span" className="word-library-swahili" text={card.swahili_text ?? ""} formatting={card.swahili_format} />
            </span>
        </button>

        <LibraryFeatureStatus cardId={id} selectionMode={selectionMode} activePreviewKey={activePreviewKey} onPreviewChange={onPreviewChange} features={[
            { icon: "image", name: "Illustration", present: Boolean(card.image_path) },
            { icon: "group", name: "Gruppe", present: cardGroups.length > 0, preview: { kind: "groups", groups: cardGroups } },
            { icon: "audio", name: "Aussprache", present: Boolean(card.audio_path), onActivate: () => onPlayAudio(card) },
            { icon: "notes", name: "Notiz", present: Boolean(card.has_note), preview: { kind: "notes", cardId: id, note: card.note_preview } },
            { icon: "grammar", name: "Worterklärung", present: Boolean(explanation), preview: explanation ? { kind: "word", swahili: card.swahili_text ?? "", german: card.german_text ?? "", enrichment: explanation } : undefined },
        ]} />

        {!selectionMode ? <FloatingLibraryMenu open={actionOpen} triggerRef={triggerRef} id={`word-library-actions-${id}`}>
            <button type="button" onClick={() => onEditCard(card)}><SentenceFeatureIcon name="edit" className="h-4 w-4" />Bearbeiten</button>
            <button type="button" onClick={() => onOpenCardGroupsEditor(card)} aria-label={`Gruppe ändern: ${word}`}><SentenceFeatureIcon name="group" className="h-4 w-4" />Gruppe</button>
            <button type="button" className="is-danger" onClick={() => onDeleteCard(id)}><ActionIcon name="trash" />Löschen</button>
        </FloatingLibraryMenu> : null}
    </article>;
}
