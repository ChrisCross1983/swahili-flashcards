"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { applyTextMark, type TextFormatting, type TextMark } from "@/lib/cards/textFormatting";

export default function CardTextFormatToolbar({ inputRef, ranges, onChange, label }: { inputRef: RefObject<HTMLInputElement | HTMLTextAreaElement | null>; ranges: TextFormatting; onChange: (ranges: TextFormatting) => void; label: string }) {
    const selection = useRef({ start: 0, end: 0 });
    const [hint, setHint] = useState(false);
    useEffect(() => {
        const rememberSelection = () => {
            const input = inputRef.current;
            if (input && document.activeElement === input) selection.current = { start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 };
        };
        document.addEventListener("selectionchange", rememberSelection);
        return () => document.removeEventListener("selectionchange", rememberSelection);
    }, [inputRef]);
    const actions: { label: string; mark: TextMark | null; glyph: string }[] = [
        { label: "Fett", mark: "bold", glyph: "B" }, { label: "Kursiv", mark: "italic", glyph: "I" },
        { label: "Petrol hervorheben", mark: "petrol", glyph: "●" }, { label: "Warm hervorheben", mark: "amber", glyph: "●" },
        { label: "Rosé hervorheben", mark: "rose", glyph: "●" }, { label: "Formatierung entfernen", mark: null, glyph: "×" },
    ];
    return <div className="card-text-format-toolbar" role="toolbar" aria-label={`${label} formatieren`}>
        {actions.map(({ label: actionLabel, mark, glyph }) => <button key={actionLabel} type="button" className={`card-text-format-action ${mark ? `card-text-format-${mark}` : ""}`} title={actionLabel} aria-label={`${label}: ${actionLabel}`} onMouseDown={(event) => event.preventDefault()} onPointerDown={() => { const input = inputRef.current; if (input) selection.current = { start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 }; }} onClick={() => { const input = inputRef.current; const current = input && document.activeElement === input ? { start: input.selectionStart ?? 0, end: input.selectionEnd ?? 0 } : selection.current; if (current.start < current.end) { onChange(applyTextMark(ranges, current.start, current.end, mark)); setHint(false); } else setHint(true); }}>{glyph}</button>)}
        {hint ? <span className="self-center text-xs text-muted" role="status">Zuerst Text markieren.</span> : null}
    </div>;
}
