import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type CardRow = { id: string; owner_key: string; type: "vocab" | "sentence" | null };
type ProgressRow = { card_id: string; owner_key: string; level: number; due_date: string | null };
type QueryRow = CardRow | ProgressRow | (ProgressRow & { cards: CardRow });

const fixture = vi.hoisted(() => ({
    zone: "UTC",
    cards: [] as CardRow[],
    progress: [] as ProgressRow[],
    rpc: vi.fn(),
    from: vi.fn((table: string) => new FakeQuery(table)),
}));

class FakeQuery {
    private fromIndex = 0;
    private toIndex = Number.MAX_SAFE_INTEGER;
    private selection = "*";
    private options: { count?: string; head?: boolean } = {};
    private filters: Array<(row: QueryRow) => boolean> = [];
    private typeFilter: "vocab" | "sentence" | null = null;

    constructor(private readonly table: string) {}

    select(selection: string, options?: { count?: string; head?: boolean }) {
        this.selection = selection;
        this.options = options ?? {};
        return this;
    }

    eq(column: string, value: string) {
        if (column === "cards.owner_key") {
            this.filters.push((row) => ("cards" in row ? row.cards.owner_key : null) === value);
        } else if (column === "cards.type" || column === "type") {
            this.typeFilter = value as "vocab" | "sentence";
        } else {
            this.filters.push((row) => String(row[column as keyof QueryRow]) === value);
        }
        return this;
    }

    lte(column: string, value: string) {
        this.filters.push((row) => {
            const field = row[column as keyof QueryRow];
            return typeof field === "string" && field <= value;
        });
        return this;
    }

    or(filter: string) {
        if (filter === "type.is.null,type.eq.vocab") this.typeFilter = "vocab";
        return this;
    }

    in(column: string, values: string[]) {
        this.filters.push((row) => values.includes(String(row[column as keyof QueryRow])));
        return this;
    }

    order() {
        return this;
    }
    range(from: number, to: number) { this.fromIndex = from; this.toIndex = to; return this; }

    then(onFulfilled: (result: { data: QueryRow[] | null; count: number | null; error: null }) => unknown) {
        let rows: QueryRow[];
        if (this.table === "cards") {
            rows = [...fixture.cards];
        } else if (this.table === "card_progress") {
            rows = fixture.progress.flatMap((progress) => {
                const card = fixture.cards.find((entry) => entry.id === progress.card_id);
                if (this.selection.includes("cards!inner") && !card) return [];
                return card ? [{ ...progress, cards: card }] : [progress];
            });
        } else {
            rows = [];
        }

        rows = rows.filter((row) => {
            if (!this.filters.every((filter) => filter(row))) return false;
            if (!this.typeFilter) return true;
            const card = "cards" in row ? row.cards : "type" in row ? row : null;
            if (!card) return false;
            return this.typeFilter === "sentence"
                ? card.type === "sentence"
                : card.type === "vocab" || card.type === null;
        });
        const count = this.options.count === "exact" ? rows.length : null;
        // PostgREST's configured maximum is 1,000 rows for a normal list response.
        const data = this.options.head ? null : rows.slice(this.fromIndex, Math.min(this.toIndex + 1, this.fromIndex + 1_000));
        return Promise.resolve(onFulfilled({ data, count, error: null }));
    }
}

vi.mock("@/lib/supabaseServer", () => ({
    supabaseServer: {
        from: (table: string) => fixture.from(table),
        rpc: (...args: unknown[]) => fixture.rpc(...args),
    },
}));

vi.mock("@/lib/api/auth", () => ({
    requireUser: async () => ({ user: { id: "user-a" }, response: null }),
}));

import { GET as getSetupCounts } from "@/app/api/learn/setup-counts/route";
import { GET as getTodayItems } from "@/app/api/learn/today/route";
import { GET as getLegacyStats } from "@/app/api/learn/stats/route";

const setupRequest = () => new Request("http://localhost/api/learn/setup-counts?type=vocab");
const todayRequest = () => new Request("http://localhost/api/learn/today?type=vocab");

function addCard(id: string, dueDate: string | null, level: number, type: CardRow["type"] = "vocab", owner = "user-a") {
    fixture.cards.push({ id, owner_key: owner, type });
    fixture.progress.push({ card_id: id, owner_key: owner, due_date: dueDate, level });
}

describe("shared Home/Trainer due-count source", () => {
    beforeEach(() => {
        fixture.zone = "UTC";
        fixture.cards.length = 0;
        fixture.progress.length = 0;
        fixture.rpc.mockReset();
        fixture.from.mockClear();
        fixture.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "function not found" } });
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-10-08T12:00:00Z"));
    });

    afterEach(() => vi.useRealTimers());

    it("counts overdue, due today, new, learning and review cards like the actual Today queue", async () => {
        addCard("overdue", "2026-10-07", 2);
        addCard("today", "2026-10-08", 2);
        addCard("new", "2026-10-08", 0, null);
        addCard("learning", "2026-10-08", 1);
        addCard("review", "2026-10-08", 5);
        addCard("future", "2026-10-09", 3);
        addCard("unscheduled", null, 0);
        addCard("sentence", "2026-10-08", 0, "sentence");
        addCard("other-user", "2026-10-08", 0, "vocab", "user-b");
        fixture.progress.push({ card_id: "deleted", owner_key: "user-a", due_date: "2026-10-08", level: 0 });

        const setup = await (await getSetupCounts(setupRequest())).json();
        const queue = await (await getTodayItems(todayRequest())).json();
        expect(setup.todayDue).toBe(5);
        expect(queue.items.map((item: { cardId: string }) => item.cardId)).toEqual([
            "overdue", "learning", "new", "review", "today",
        ]);
    });

    it("does not expose or count a foreign card through an inconsistent own progress row", async () => {
        fixture.cards.push({ id: "foreign-card", owner_key: "user-b", type: "vocab" });
        fixture.progress.push({ card_id: "foreign-card", owner_key: "user-a", due_date: "2026-10-08", level: 1 });

        const [todayResponse, setupResponse, statsResponse] = await Promise.all([
            getTodayItems(todayRequest()),
            getSetupCounts(setupRequest()),
            getLegacyStats(new Request("http://localhost/api/learn/stats?type=vocab")),
        ]);
        expect(todayResponse.status).toBe(200);
        await expect(todayResponse.json()).resolves.toMatchObject({ items: [] });
        await expect(setupResponse.json()).resolves.toMatchObject({ todayDue: 0, totalCards: 0 });
        await expect(statsResponse.json()).resolves.toMatchObject({ total: 0, dueTodayCount: 0 });
    });

    it("exposes safe per-query timings without user or card identifiers", async () => {
        const response = await getSetupCounts(setupRequest());
        const timing = response.headers.get("Server-Timing") ?? "";
        expect(timing).toMatch(/groups;dur=[\d.]+, due;dur=[\d.]+, cards;dur=[\d.]+, last_missed;dur=[\d.]+/);
        expect(timing).not.toContain("user-a");
    });

    it("uses the single exact-count RPC once its migration is available", async () => {
        fixture.rpc.mockResolvedValue({
            data: [{ today_due: "5", total_cards: "11", last_missed_count: "2" }],
            error: null,
        });

        const response = await getSetupCounts(setupRequest());
        await expect(response.json()).resolves.toEqual({ todayDue: 5, totalCards: 11, lastMissedCount: 2 });
        expect(fixture.rpc).toHaveBeenCalledWith("trainer_setup_counts", {
            p_owner_key: "user-a",
            p_card_type: "vocab",
            p_today: "2026-10-08",
        });
        expect(fixture.from).not.toHaveBeenCalled();
        expect(response.headers.get("Server-Timing")).toMatch(/counts_rpc;dur=[\d.]+, total;dur=[\d.]+/);
        expect(response.headers.get("Server-Timing")).not.toMatch(/(?:due|cards|last_missed|groups);dur=/);
    });

    it("runs legacy counts only when the RPC reports an error", async () => {
        addCard("due", "2026-10-08", 1);
        fixture.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "RPC temporarily unavailable" } });

        const response = await getSetupCounts(setupRequest());
        await expect(response.json()).resolves.toEqual({ todayDue: 1, totalCards: 1, lastMissedCount: 0 });
        expect(fixture.from.mock.calls.map(([table]) => table).sort()).toEqual([
            "card_progress", "cards", "learn_last_missed",
        ]);
        expect(response.headers.get("Server-Timing")).toMatch(/counts_rpc_fallback;dur=[\d.]+/);
    });

    it("logs only a sanitized RPC fallback category during a performance audit", async () => {
        vi.stubEnv("PERFORMANCE_AUDIT", "1");
        const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
        try {
            fixture.rpc.mockResolvedValue({
                data: null,
                error: { code: "PGRST202", message: "raw database message must not be logged" },
            });

            await getSetupCounts(setupRequest());

            expect(info).toHaveBeenCalledWith("[performance-audit]", {
                scope: "/api/learn/setup-counts",
                rpc_fallback_reason: "rpc_not_found_or_signature_mismatch",
            });
            expect(JSON.stringify(info.mock.calls)).not.toContain("raw database message");
        } finally {
            info.mockRestore();
            vi.unstubAllEnvs();
        }
    });

    it("keeps the group-filtered request on the legacy path", async () => {
        fixture.rpc.mockResolvedValue({
            data: [{ today_due: "5", total_cards: "11", last_missed_count: "2" }],
            error: null,
        });

        const response = await getSetupCounts(new Request("http://localhost/api/learn/setup-counts?type=vocab&groupId=group-a"));
        await expect(response.json()).resolves.toEqual({ todayDue: 0, totalCards: 0, lastMissedCount: 0 });
        expect(fixture.rpc).not.toHaveBeenCalled();
        expect(fixture.from).toHaveBeenCalledWith("card_groups");
    });

    it("maps successful RPC values to the legacy count response semantics", async () => {
        addCard("due", "2026-10-08", 1);
        addCard("future", "2026-10-09", 1);
        const legacy = await (await getSetupCounts(setupRequest())).json();

        fixture.from.mockClear();
        fixture.rpc.mockResolvedValue({
            data: [{ today_due: String(legacy.todayDue), total_cards: String(legacy.totalCards), last_missed_count: String(legacy.lastMissedCount) }],
            error: null,
        });
        const rpc = await (await getSetupCounts(setupRequest())).json();

        expect(rpc).toEqual(legacy);
        expect(fixture.from).not.toHaveBeenCalled();
    });

    it("uses the existing UTC date boundary, not the browser's local calendar day", async () => {
        addCard("utc-tomorrow", "2026-10-08", 0);
        vi.setSystemTime(new Date("2026-10-07T21:30:00Z")); // 00:30 in Dar es Salaam
        expect((await (await getSetupCounts(setupRequest())).json()).todayDue).toBe(0);
        vi.setSystemTime(new Date("2026-10-08T00:00:00Z"));
        expect((await (await getSetupCounts(setupRequest())).json()).todayDue).toBe(1);
    });

    it("uses a stored user zone consistently for setup, queue and trainer statistics", async () => {
        addCard("due-seventh", "2026-10-07", 0);
        addCard("due-eighth", "2026-10-08", 0);
        vi.setSystemTime(new Date("2026-10-08T02:30:00Z"));
        fixture.zone = "America/New_York";
        expect((await (await getSetupCounts(setupRequest())).json()).todayDue).toBe(1);
        expect((await (await getTodayItems(todayRequest())).json()).items).toHaveLength(1);
        expect((await (await getLegacyStats(new Request("http://localhost/api/learn/stats?type=vocab"))).json()).dueTodayCount).toBe(1);
        fixture.zone = "Africa/Dar_es_Salaam";
        expect((await (await getSetupCounts(setupRequest())).json()).todayDue).toBe(2);
        expect((await (await getTodayItems(todayRequest())).json()).items).toHaveLength(2);
    });

    it("updates the count after a card is graded out of today's queue", async () => {
        addCard("graded", "2026-10-08", 1);
        expect((await (await getSetupCounts(setupRequest())).json()).todayDue).toBe(1);
        fixture.progress[0].due_date = "2026-10-09";
        expect((await (await getSetupCounts(setupRequest())).json()).todayDue).toBe(0);
        expect((await (await getTodayItems(todayRequest())).json()).items).toHaveLength(0);
    });

    it("keeps an exact due count when an old stats list hits the 1,000-row cap", async () => {
        for (let index = 0; index < 1_000; index += 1) {
            addCard(`card-${index}`, index < 63 ? "2026-10-08" : "2026-10-09", 1);
        }
        for (let index = 0; index < 3; index += 1) addCard(`tail-${index}`, "2026-10-08", 1);

        const oldStats = await (await getLegacyStats(new Request("http://localhost/api/learn/stats?type=vocab"))).json();
        const setup = await (await getSetupCounts(setupRequest())).json();
        const queue = await (await getTodayItems(todayRequest())).json();
        expect(oldStats.dueTodayCount).toBe(66);
        expect(setup.todayDue).toBe(66);
        expect(queue.items).toHaveLength(66);

        const homeSource = fs.readFileSync(path.join(process.cwd(), "src/app/HomeClient.tsx"), "utf8");
        expect(homeSource).toContain('fetchSetupCounts("vocab", undefined, controller.signal)');
        expect(homeSource).not.toContain('/api/learn/stats?type=');
        expect(homeSource).toContain("setTodayDueCount(counts.todayDue)");
        expect(homeSource).toContain('window.addEventListener("focus", refreshWhenActive)');
        expect(homeSource).toContain('document.addEventListener("visibilitychange", refreshWhenActive)');
    });
});
vi.mock("@/lib/stats/timeZone", async (importOriginal) => ({
    ...await importOriginal<typeof import("@/lib/stats/timeZone")>(),
    resolveUserTimeZone: async () => ({ timeZone: fixture.zone, source: "preference", warning: null }),
}));
