import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Card = { id: string; owner_key: string; type: "vocab" | "sentence" | null };
type Progress = { owner_key: string; card_id: string; level: number };
type Session = { owner_key: string; total_count: number; correct_count: number; wrong_card_ids: string[]; created_at: string };
type JoinedProgress = Progress & { cards: Card };
type Row = Card | Session | JoinedProgress;

const fixture = vi.hoisted(() => ({
    cards: [] as Card[],
    progress: [] as Progress[],
    sessions: [] as Session[],
}));

class Query {
    private filters: Array<(row: Row) => boolean> = [];
    private selection = "*";

    constructor(private readonly table: string) {}

    select(selection: string) {
        this.selection = selection;
        return this;
    }

    eq(column: string, value: string) {
        this.filters.push((row) => {
            if (column === "cards.owner_key") return "cards" in row && row.cards.owner_key === value;
            return column in row && String(row[column as keyof Row]) === value;
        });
        return this;
    }

    gte(column: string, value: string) {
        this.filters.push((row) => column in row && String(row[column as keyof Row]) >= value);
        return this;
    }

    lt(column: string, value: string) {
        this.filters.push((row) => column in row && String(row[column as keyof Row]) < value);
        return this;
    }

    order() { return this; }

    then(resolve: (result: { data: Row[]; error: null }) => unknown) {
        let rows: Row[];
        if (this.table === "cards") rows = [...fixture.cards];
        else if (this.table === "learn_sessions") rows = [...fixture.sessions];
        else if (this.table === "card_progress") {
            rows = fixture.progress.flatMap((progress) => {
                const card = fixture.cards.find((candidate) => candidate.id === progress.card_id);
                return this.selection.includes("cards!inner") && card ? [{ ...progress, cards: card }] : [];
            });
        } else rows = [];
        return Promise.resolve(resolve({ data: rows.filter((row) => this.filters.every((filter) => filter(row))), error: null }));
    }
}

vi.mock("@/lib/api/auth", () => ({
    requireUser: async () => ({ user: { id: "user-a" }, response: null }),
}));
vi.mock("@/lib/supabaseServer", () => ({
    supabaseServer: { from: (table: string) => new Query(table) },
}));

import { GET } from "./route";

describe("stats overview cross-user isolation", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-11-29T12:00:00.000Z"));
        fixture.cards.splice(0, fixture.cards.length,
            { id: "card-a", owner_key: "user-a", type: "vocab" },
            { id: "card-b", owner_key: "user-b", type: "sentence" },
        );
        fixture.progress.splice(0, fixture.progress.length,
            { owner_key: "user-a", card_id: "card-a", level: 0 },
            // Simulates historical corruption which service-role reads must not trust.
            { owner_key: "user-a", card_id: "card-b", level: 5 },
            { owner_key: "user-b", card_id: "card-b", level: 4 },
        );
        fixture.sessions.splice(0, fixture.sessions.length,
            { owner_key: "user-a", total_count: 1, correct_count: 1, wrong_card_ids: [], created_at: "2026-11-29T10:00:00.000Z" },
            { owner_key: "user-b", total_count: 99, correct_count: 0, wrong_card_ids: ["card-b"], created_at: "2026-11-29T10:00:00.000Z" },
        );
    });

    afterEach(() => vi.useRealTimers());

    it("returns only user A cards, progress and sessions even with a cross-owner progress reference", async () => {
        const response = await GET(new Request("http://localhost/api/stats/overview"));
        expect(response.status).toBe(200);
        const result = await response.json();

        expect(result.totals).toEqual({ all: 1, vocab: 1, sentence: 0 });
        expect(result.byLevel).toMatchObject({ "1": 1, "6": 0 });
        expect(result.today).toEqual({ reviewed: 1, correct: 1, wrong: 0 });
        expect(JSON.stringify(result)).not.toContain("card-b");
        expect(JSON.stringify(result)).not.toContain("99");
    });
});
