import { describe, expect, it } from "vitest";
import { vocabularyPairs } from "./import.fixture";
import { buildEditablePreviewState, parseImportText, classifyImportRows, revalidatePreviewRow } from "./import";

describe("vocabulary import reliability", () => {
    it.each([false, true])("recognizes the entire synthetic list (reverse=%s)", reverse => {
        expect(vocabularyPairs.length).toBeGreaterThanOrEqual(196);
        const expectedDirection = reverse ? "SW_LEFT_DE_RIGHT" : "DE_LEFT_SW_RIGHT";
        for (const mixedSeparators of [false, true]) {
            const input = vocabularyPairs.map((pair, index) => {
                const separator = mixedSeparators ? [" = ", "\t", " ; ", " – ", " — "][index % 5] : " = ";
                return (reverse ? [...pair].reverse() : pair).join(separator);
            }).join("\r\n");
            const parsed = parseImportText(input);
            const auto = classifyImportRows(parsed.validRows, [], "AUTO", parsed.invalidRows, parsed.totalLines);
            const explicit = classifyImportRows(parsed.validRows, [], expectedDirection, parsed.invalidRows, parsed.totalLines);
            expect(auto.counts).toEqual(explicit.counts);
            expect(auto.counts.new).toBe(vocabularyPairs.length);
            expect(auto.newRows.map(row => [row.german, row.swahili])).toEqual(vocabularyPairs);
            expect(auto.newRows.every(row => row.resolvedDirection === expectedDirection)).toBe(true);
            const shuffled = classifyImportRows([...parsed.validRows].reverse(), [], "AUTO");
            expect(shuffled.newRows.map(row => [row.german, row.swahili])).toEqual([...vocabularyPairs].reverse());
        }
    });

    it("balances all physical lines, including headers, invalid rows and duplicates", () => {
        const parsed = parseImportText("Deutsch; Kiswahili\nHund = mbwa\nKatze = paka\n  hund ; MBWA\nFisch = samaki\nFische = samaki\nRadio = Radio\nE-Mail\t\tbarua pepe\nKuh = ng'ombe\n   \n1.\nkeine Zuordnung\nleer\t\nA\tB\tC\n??? = !?");
        const result = classifyImportRows(parsed.validRows, [], "AUTO", parsed.invalidRows, parsed.totalLines);
        expect(result.counts).toEqual({totalLines: 15, ignored: 2, parsedValid: 8, new: 7, duplicates: 1, conflicts: 0, ambiguous: 0, invalid: 5});
        expect(result.exactDuplicates[0].duplicateReason).toContain("Importliste");
        expect(result.newRows.find(row => row.german === "Kuh")?.swahili).toBe("ng'ombe");
        expect(result.newRows.find(row => row.german === "Radio")?.swahili).toBe("Radio");
        expect(result.invalidRows.map(row => row.lineNumber)).toEqual([11,12,13,14,15]);
    });

    it("keeps contradictory directions and weak pairs visible until confirmed", () => {
        const parsed = parseImportText("Hund = mbwa\nKatze = paka\nnyumba = Haus\nja = ndiyo");
        const auto = classifyImportRows(parsed.validRows, [], "AUTO");
        expect(auto.counts.ambiguous).toBe(4);
        expect(auto.newRows).toHaveLength(0);
        const editable = buildEditablePreviewState(auto);
        expect(editable.find(row => row.lineNumber === 3)).toMatchObject({german:"Haus", swahili:"nyumba", status:"ambiguous"});
        expect(revalidatePreviewRow(editable[2], []).status).toBe("importable");
        const explicit = classifyImportRows(parsed.validRows, [], "DE_LEFT_SW_RIGHT");
        expect(explicit.newRows[2]).toMatchObject({german:"nyumba", swahili:"Haus"});
    });

    it("flags strong contradictory evidence outside the marker word lists", () => {
        const parsed = parseImportText("Hund = mbwa\nKatze = paka\nmti = Baum");
        const result = classifyImportRows(parsed.validRows, [], "AUTO");
        expect(result.counts.ambiguous).toBe(3);
        expect(result.ambiguousRows[2].suggestedDirection).toBe("SW_LEFT_DE_RIGHT");
    });

    it("rejects invalid edited pairs before they can be committed", () => {
        const row = {lineNumber:1, rawLine:"", german:"?!!", swahili:"maji", direction:"DE_LEFT_SW_RIGHT" as const, selectedAction:"keep" as const};
        expect(revalidatePreviewRow(row, []).status).toBe("invalid");
        expect(revalidatePreviewRow({...row, german:"x".repeat(121)}, []).status).toBe("invalid");
    });
});
