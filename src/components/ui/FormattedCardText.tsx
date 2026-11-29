import CardText from "./CardText";
import { parseTextFormatting, type TextFormatting } from "@/lib/cards/textFormatting";

export default function FormattedCardText({ text, formatting, className, as }: { text: string; formatting?: TextFormatting | null; className?: string; as?: "div" | "span" | "p" }) {
    const ranges = parseTextFormatting(formatting, text) ?? [];
    if (ranges.length === 0) return <CardText className={className} as={as}>{text}</CardText>;
    const stops = [...new Set([0, text.length, ...ranges.flatMap((range) => [range.start, range.end])])].sort((a, b) => a - b);
    return <CardText className={className} as={as}>{stops.slice(0, -1).map((start, index) => {
        const end = stops[index + 1];
        const active = ranges.filter((range) => range.start <= start && range.end >= end).map((range) => range.mark);
        const color = active.find((mark) => mark === "petrol" || mark === "amber" || mark === "rose");
        return <span key={`${start}-${end}`} className={color ? `card-text-${color}` : undefined} style={{ fontWeight: active.includes("bold") ? 700 : undefined, fontStyle: active.includes("italic") ? "italic" : undefined }}>{text.slice(start, end)}</span>;
    })}</CardText>;
}
