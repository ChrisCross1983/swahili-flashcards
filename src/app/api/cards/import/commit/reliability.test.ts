import { beforeEach, describe, expect, it, vi } from "vitest";
import { vocabularyPairs } from "@/lib/cards/import.fixture";

const { requireUser, from } = vi.hoisted(() => ({ requireUser: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({ requireUser }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from } }));
import { POST as preview } from "../preview/route";
import { POST as commit } from "./route";
import { POST as revalidate } from "../revalidate-row/route";

const request = (body: unknown) => new Request("http://localhost/api/cards/import", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe("import server path", () => {
    const cards: { id: string; german_text: string; swahili_text: string; type: string }[] = [];
    const progress: Record<string, unknown>[] = [];
    let failProgress = false;
    const ownerFilter = vi.fn();
    const range = vi.fn();
    beforeEach(() => {
        cards.length = 0;
        progress.length = 0;
        failProgress = false;
        ownerFilter.mockClear();
        range.mockClear();
        requireUser.mockResolvedValue({ user: { id: "owner" }, response: null });
        from.mockImplementation((table: string) => {
            if (table === "cards") return {
                select: () => ({
                    eq: (column: string, owner: string) => {
                        ownerFilter(column, owner);
                        return { or: () => ({ order: () => ({
                            range: (start: number, end: number) => {
                                range(start, end);
                                return Promise.resolve({ data: cards.slice(start, end + 1), error: null });
                            },
                        }) }) };
                    },
                }),
                insert: (rows: typeof cards) => ({
                    select: async () => {
                        const inserted = rows.map((row, index) => ({ ...row, id: String(cards.length + index) }));
                        cards.push(...inserted);
                        return { data: inserted.map(row => ({id:row.id})), error: null };
                    },
                }),
            };
            if (table === "card_progress") return {
                insert: async (rows: typeof progress) => {
                    if (failProgress) return {error:{code:"test-progress-error"}};
                    progress.push(...rows);
                    return { error: null };
                },
            };
            throw new Error("Unexpected table " + table);
        });
    });

    it("previews and persists every pair in the correct fields, then recognizes duplicates on retry", async () => {
        const rawText = vocabularyPairs.map(([german, swahili]) => swahili + " = " + german).join("\n");
        const response = await preview(request({rawText, mappingMode:"AUTO"}));
        expect(response.status).toBe(200);
        const result = await response.json();
        expect(result.counts.new).toBe(vocabularyPairs.length);
        const saved = await commit(request({rows:result.newRows}));
        expect(saved.status).toBe(200);
        expect((await saved.json()).insertedCount).toBe(vocabularyPairs.length);
        expect(cards.map(card => [card.german_text, card.swahili_text])).toEqual(vocabularyPairs);
        expect(cards.every(card => card.type === "vocab")).toBe(true);
        expect(progress).toHaveLength(vocabularyPairs.length);
        expect(progress.every(row => row.owner_key === "owner")).toBe(true);
        const retry = await commit(request({rows:result.newRows}));
        expect(await retry.json()).toMatchObject({insertedCount:0, skippedDuplicates:vocabularyPairs.length});
        expect(cards).toHaveLength(vocabularyPairs.length);
        expect(ownerFilter).toHaveBeenCalledWith("owner_key", "owner");
    });

    it("finds existing cards beyond the first page and reports changed or invalid rows on commit", async () => {
        for (let index = 0; index < 501; index++) {
            cards.push({id:String(index), german_text:"Test " + index, swahili_text:"Jaribio " + index, type:"vocab"});
        }
        cards.push({id:"last", german_text:"Hund", swahili_text:"mbwa", type:"vocab"});
        const result = await (await preview(request({rawText:"Hund = mbwa", mappingMode:"AUTO"}))).json();
        expect(result.counts.duplicates).toBe(1);
        expect(range).toHaveBeenCalledWith(500, 999);
        const saved = await commit(request({rows:[
            {lineNumber:1, german:"Hund", swahili:"mbwa"},
            {lineNumber:2, german:"Katze", swahili:"paka"},
            {lineNumber:3, german:"", swahili:"???"},
        ]}));
        expect(await saved.json()).toMatchObject({insertedCount:1, skippedDuplicates:1, invalidCount:1, rejectedRows:[
            {lineNumber:1, reason:expect.any(String)}, {lineNumber:3, reason:expect.any(String)},
        ]});
    });

    it("reports the number of stored cards when the following progress write fails", async () => {
        failProgress = true;
        const response = await commit(request({rows:[{german:"Hund", swahili:"mbwa"}]}));
        expect(response.status).toBe(500);
        expect(await response.json()).toMatchObject({insertedCount:1, error:expect.stringContaining("Fortschritt")});
        expect(cards).toHaveLength(1);
        expect(progress).toHaveLength(0);
    });

    it("rejects unsupported mapping modes without silently falling back to AUTO", async () => {
        const response = await preview(request({rawText:"Hund = mbwa", mappingMode:"incorrect"}));
        expect(response.status).toBe(400);
        expect(ownerFilter).not.toHaveBeenCalled();
    });

    it("allows explicit confirmation of ambiguous pairs at the revalidation endpoint", async () => {
        const response = await revalidate(request({row:{
            lineNumber:1, rawLine:"ja = ndiyo", german:"ja", swahili:"ndiyo",
            selectedAction:"keep", direction:"DE_LEFT_SW_RIGHT",
        }}));
        expect(response.status).toBe(200);
        expect(await response.json()).toMatchObject({row:{status:"importable", german:"ja", swahili:"ndiyo"}});
    });
});
