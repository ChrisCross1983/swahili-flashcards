import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Card = { id: string; owner_key: string; type: "vocab" | "sentence" | null };
type Progress = { owner_key: string; card_id: string; level: number };
type Session = { owner_key: string; total_count: number; correct_count: number; wrong_card_ids: string[]; created_at: string };
type JoinedProgress = Progress & { cards: Card };
type Row = Card | Session | JoinedProgress;

const fixture = vi.hoisted(() => ({
    zone: "UTC",
    cards: [] as Card[],
    progress: [] as Progress[],
    sessions: [] as Session[],
    limit: 1000,
    failPage: -1,
}));

class Query {
    private filters: Array<(row: Row) => boolean> = [];
    private selection = "*";
    private from = 0;
    private to = Number.MAX_SAFE_INTEGER;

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

    range(from: number, to: number) { this.from = from; this.to = to; return this; }

    then(resolve: (result: { data: Row[] | null; count: number | null; error: { message: string } | null }) => unknown) {
        let rows: Row[];
        if (this.table === "cards") rows = [...fixture.cards];
        else if (this.table === "learn_sessions") rows = [...fixture.sessions];
        else if (this.table === "card_progress") {
            const cards = new Map(fixture.cards.map((card) => [card.id, card]));
            rows = fixture.progress.flatMap((progress) => {
                const card = cards.get(progress.card_id);
                return this.selection.includes("cards!inner") && card ? [{ ...progress, cards: card }] : [];
            });
        } else rows = [];
        const filtered = rows.filter((row) => this.filters.every((filter) => filter(row)));
        if (this.from === fixture.failPage) return Promise.resolve(resolve({ data: null, count: null, error: { message: "page failed" } }));
        return Promise.resolve(resolve({ data: filtered.slice(this.from, Math.min(this.to + 1, this.from + fixture.limit)), count: filtered.length, error: null }));
    }
}

vi.mock("@/lib/api/auth", () => ({
    requireUser: async () => ({ user: { id: "user-a" }, response: null }),
}));
vi.mock("@/lib/supabaseServer", () => ({
    supabaseServer: { from: (table: string) => new Query(table) },
}));
vi.mock("@/lib/stats/timeZone", async (importOriginal) => ({
    ...await importOriginal<typeof import("@/lib/stats/timeZone")>(),
    resolveUserTimeZone: async () => ({ timeZone: fixture.zone, source: "preference", warning: null }),
}));

import { GET } from "./route";

describe("stats overview cross-user isolation", () => {
    beforeEach(() => {
        fixture.zone = "UTC";
        fixture.limit = 1000;
        fixture.failPage = -1;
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

    it("loads 1,115 cards across capped pages with the production vocabulary levels", async () => {
        fixture.cards.length = 0;
        fixture.progress.length = 0;
        const distribution = [4, 2, 40, 168, 76, 734];
        const levels = distribution.flatMap((count, level) => Array(count).fill(level) as number[]);
        for (let i = 0; i < 1115; i += 1) {
            const id = `card-${String(i).padStart(5, "0")}`;
            fixture.cards.push({ id, owner_key: "user-a", type: i < 1024 ? "vocab" : "sentence" });
            fixture.progress.push({ card_id: id, owner_key: "user-a", level: i < 1024 ? levels[i] : 0 });
        }
        const response = await GET(new Request("http://localhost/api/stats/overview?type=vocab"));
        const result = await response.json();
        expect(response.status).toBe(200);
        expect(result.totals).toEqual({ all: 1024, vocab: 1024, sentence: 0 });
        expect(Object.values(result.byLevel).reduce((sum: number, value) => sum + Number(value), 0)).toBe(1024);
        expect(Math.round(100 * (result.byLevel["4"] + result.byLevel["5"] + result.byLevel["6"]) / 1024)).toBe(96);
        const all = await (await GET(new Request("http://localhost/api/stats/overview?type=all"))).json();
        expect(all.totals).toEqual({ all: 1115, vocab: 1024, sentence: 91 });
        const sentences = await (await GET(new Request("http://localhost/api/stats/overview?type=sentence"))).json();
        expect(sentences.totals).toEqual({ all: 91, vocab: 0, sentence: 91 });
    });

    it("handles more than 10,000 cards and a smaller API cap", async () => {
        fixture.limit = 300;
        fixture.cards.length = 0;
        fixture.progress.length = 0;
        for (let i = 0; i < 10025; i += 1) {
            const id = `card-${String(i).padStart(5, "0")}`;
            fixture.cards.push({ id, owner_key: "user-a", type: "vocab" });
            fixture.progress.push({ card_id: id, owner_key: "user-a", level: 5 });
        }
        const response = await GET(new Request("http://localhost/api/stats/overview?type=vocab"));
        const result = await response.json();
        expect(response.status).toBe(200);
        expect(result.totals.all).toBe(10025);
        expect(result.byLevel["6"]).toBe(10025);
    });

    it("returns empty totals for an empty owner", async () => {
        fixture.cards.length = 0;
        fixture.progress.length = 0;
        const response = await GET(new Request("http://localhost/api/stats/overview"));
        expect((await response.json()).totals).toEqual({ all: 0, vocab: 0, sentence: 0 });
    });

    it("fails visibly when a page fails or progress is missing", async () => {
        fixture.failPage = 0;
        expect((await GET(new Request("http://localhost/api/stats/overview"))).status).toBe(500);
        fixture.failPage = -1;
        fixture.progress.length = 0;
        const response = await GET(new Request("http://localhost/api/stats/overview"));
        expect(response.status).toBe(500);
        expect((await response.json()).error).toMatch(/nicht vollständig konsistent/);
    });

    it("rejects a failed later page rather than returning a partial statistic", async () => {
        fixture.cards.length = 0;
        fixture.progress.length = 0;
        for (let i = 0; i < 501; i += 1) {
            const id = `card-${i}`;
            fixture.cards.push({ id, owner_key: "user-a", type: "vocab" });
            fixture.progress.push({ card_id: id, owner_key: "user-a", level: 5 });
        }
        fixture.failPage = 500;
        const response = await GET(new Request("http://localhost/api/stats/overview?type=vocab"));
        expect(response.status).toBe(500);
        expect((await response.json()).error).toMatch(/nicht vollständig/);
    });

    it("loads session totals beyond a capped first page", async () => {
        fixture.limit = 300;
        fixture.sessions.length = 0;
        for (let i = 0; i < 1005; i += 1) fixture.sessions.push({ owner_key: "user-a", total_count: 1, correct_count: 1, wrong_card_ids: [], created_at: "2026-11-29T10:00:00.000Z" });
        const response = await GET(new Request("http://localhost/api/stats/overview"));
        expect(response.status).toBe(200);
        expect((await response.json()).today).toEqual({ reviewed: 1005, correct: 1005, wrong: 0 });
    });

    it("uses the stored zone to assign an event to today's local bucket", async () => {
        vi.setSystemTime(new Date("2026-11-29T02:00:00.000Z"));
        fixture.sessions[0].created_at = "2026-11-29T01:30:00.000Z";
        fixture.zone = "America/New_York";
        const newYork = await (await GET(new Request("http://localhost/api/stats/overview"))).json();
        expect(newYork.today.reviewed).toBe(1);
        expect(newYork.last7d.at(-1).date).toBe("2026-11-28");
        fixture.zone = "Africa/Dar_es_Salaam";
        const dar = await (await GET(new Request("http://localhost/api/stats/overview"))).json();
        expect(dar.today.reviewed).toBe(1);
        expect(dar.last7d.at(-1).date).toBe("2026-11-29");
    });

    it("rejects invalid levels and session counters instead of clamping them", async () => {
        fixture.progress[0].level = 7;
        expect((await GET(new Request("http://localhost/api/stats/overview"))).status).toBe(500);
        fixture.progress[0].level = 0;
        fixture.sessions[0].correct_count = 2;
        const response = await GET(new Request("http://localhost/api/stats/overview"));
        expect(response.status).toBe(500);
        expect((await response.json()).error).toMatch(/Ungültige Sessiondaten/);
    });

    it("rejects a null level instead of silently treating it as level one", async () => {
        fixture.progress[0].level = null as unknown as number;
        expect((await GET(new Request("http://localhost/api/stats/overview"))).status).toBe(500);
    });
});
