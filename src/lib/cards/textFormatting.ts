export type TextMark = "bold" | "italic" | "petrol" | "amber" | "rose";
export type TextRange = { start: number; end: number; mark: TextMark };
export type TextFormatting = TextRange[];

const MARKS = new Set<TextMark>(["bold", "italic", "petrol", "amber", "rose"]);

export function parseTextFormatting(value: unknown, text: string): TextFormatting | null {
    if (value == null) return null;
    if (!Array.isArray(value) || value.length > 100) return null;
    const ranges: TextFormatting = [];
    for (const part of value) {
        if (!part || typeof part !== "object") return null;
        const range = part as Record<string, unknown>;
        if (!Number.isInteger(range.start) || !Number.isInteger(range.end) ||
            (range.start as number) < 0 || (range.end as number) > text.length ||
            (range.start as number) >= (range.end as number) || !MARKS.has(range.mark as TextMark)) return null;
        ranges.push({ start: range.start as number, end: range.end as number, mark: range.mark as TextMark });
    }
    return ranges;
}

export function applyTextMark(ranges: TextFormatting, start: number, end: number, mark: TextMark | null): TextFormatting {
    if (start >= end) return ranges;
    const retained = ranges.flatMap((range) => {
        if (range.end <= start || range.start >= end) return [range];
        if (mark !== null && range.mark !== mark && (mark === "bold" || mark === "italic" || range.mark === "bold" || range.mark === "italic")) return [range];
        return [range.start < start ? { ...range, end: start } : null, range.end > end ? { ...range, start: end } : null].filter((item): item is TextRange => item !== null);
    });
    return mark ? [...retained, { start, end, mark }] : retained;
}

export function remapTextFormatting(ranges: TextFormatting, before: string, after: string): TextFormatting {
    let prefix = 0;
    while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix]) prefix++;
    let suffix = 0;
    while (suffix < before.length - prefix && suffix < after.length - prefix && before[before.length - 1 - suffix] === after[after.length - 1 - suffix]) suffix++;
    const oldEnd = before.length - suffix;
    const delta = after.length - before.length;
    return ranges.flatMap((range) => {
        if (range.end <= prefix) return [range];
        if (range.start >= oldEnd) return [{ ...range, start: range.start + delta, end: range.end + delta }];
        if (oldEnd === prefix) return [{ ...range, end: range.end + delta }];
        return [range.start < prefix ? { ...range, end: prefix } : null,
            range.end > oldEnd ? { ...range, start: oldEnd + delta, end: range.end + delta } : null]
            .filter((part): part is TextRange => part !== null);
    });
}
