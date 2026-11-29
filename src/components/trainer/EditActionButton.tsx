import { SentenceFeatureIcon } from "@/components/trainer/SentenceFormDisclosure";

type Props = {
    onClick: () => void;
    label: string;
    className?: string;
};

/** Compact edit action shared by the session and card detail views. */
export default function EditActionButton({ onClick, label, className = "" }: Props) {
    return <button type="button" onClick={onClick} aria-label={label} title={label}
        data-card-option-action="edit"
        className={`inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-soft bg-surface-elevated text-muted transition hover:border-[color:var(--accent-primary)] hover:text-primary active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-primary)] ${className}`}>
        <SentenceFeatureIcon name="edit" className="h-4 w-4" />
    </button>;
}
