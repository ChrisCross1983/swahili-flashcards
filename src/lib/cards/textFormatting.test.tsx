import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import FormattedCardText from "@/components/ui/FormattedCardText";
import { applyTextMark, parseTextFormatting, remapTextFormatting } from "./textFormatting";
import { buildCreateCardPayload } from "@/lib/trainer/cardFormBehavior";

describe("independent plain-text card formatting", () => {
    it("supports partial bold, italic and all three colors", () => {
        const text = "sasa (jetzt)";
        let ranges = applyTextMark([], 0, 4, "bold");
        ranges = applyTextMark(ranges, 0, 4, "petrol");
        ranges = applyTextMark(ranges, 6, 11, "italic");
        for (const color of ["petrol", "amber", "rose"] as const) {
            expect(renderToStaticMarkup(<FormattedCardText text={text} formatting={applyTextMark([], 0, 4, color)} />)).toContain(`card-text-${color}`);
        }
        expect(renderToStaticMarkup(<FormattedCardText text={text} formatting={ranges} />)).toContain("font-weight:700");
        expect(applyTextMark(ranges, 0, 4, null).some((range) => range.start === 0)).toBe(false);
    });
    it("keeps offsets on insertion and drops only changed text on replacement", () => {
        const ranges = [{ start: 2, end: 6, mark: "bold" as const }];
        expect(remapTextFormatting(ranges, "abcdef", "abcXdef")).toEqual([{ start: 2, end: 7, mark: "bold" }]);
        expect(remapTextFormatting(ranges, "abcdef", "abXXef")).toEqual([{ start: 4, end: 6, mark: "bold" }]);
    });
    it("rejects HTML-like formatting data and renders text without HTML injection", () => {
        expect(parseTextFormatting([{ start: 0, end: 3, mark: "script" }], "abc")).toBeNull();
        const html = renderToStaticMarkup(<FormattedCardText text="<script>alert(1)</script>" formatting={[{ start: 0, end: 8, mark: "rose" }]} />);
        expect(html).toContain("&lt;script&gt;");
        expect(html).not.toContain("<script>");
    });
    it("keeps both language payloads independent while plain text remains unchanged", () => {
        const card = buildCreateCardPayload({ german: "jetzt (nun)", swahili: "sasa", germanExample: "", swahiliExample: "", imagePath: null, type: "vocab", germanFormat: [{ start: 0, end: 5, mark: "bold" }], swahiliFormat: [{ start: 0, end: 4, mark: "amber" }] });
        expect(card).toMatchObject({ german: "jetzt (nun)", swahili: "sasa", germanFormat: [{ start: 0, end: 5, mark: "bold" }], swahiliFormat: [{ start: 0, end: 4, mark: "amber" }] });
        expect(renderToStaticMarkup(<FormattedCardText text={card.german} formatting={card.germanFormat} />)).toContain("font-weight:700");
        expect(renderToStaticMarkup(<FormattedCardText text={card.swahili} formatting={card.swahiliFormat} />)).toContain("card-text-amber");
        expect(buildCreateCardPayload({ german: "Guten Morgen", swahili: "Habari za asubuhi", germanExample: "", swahiliExample: "", imagePath: null, type: "sentence" })).not.toHaveProperty("germanFormat");
    });
});
