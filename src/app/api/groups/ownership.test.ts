import { beforeEach, describe, expect, it, vi } from "vitest";

type Group = { id: string; owner_key: string; name: string; color: string | null; type_scope: "vocab" | "sentence" | null };
type Card = { id: string; owner_key: string; type: "vocab" | "sentence" | null };

const fixture = vi.hoisted(() => ({
    groups: [] as Group[],
    cards: [] as Card[],
    assignments: [] as Array<{ owner_key: string; group_id: string; card_id: string }>,
    from: vi.fn(),
}));

class Query {
    private filters: Array<(row: Group | Card) => boolean> = [];

    constructor(
        private readonly table: "groups" | "cards",
        private readonly patch: Record<string, unknown> | null = null,
    ) {}

    select() { return this; }
    order() { return this; }

    eq(column: string, value: string) {
        this.filters.push((row) => String(row[column as keyof typeof row] ?? "") === value);
        return this;
    }

    in(column: string, values: string[]) {
        this.filters.push((row) => values.includes(String(row[column as keyof typeof row] ?? "")));
        return this;
    }

    or() {
        this.filters.push((row) => this.table !== "groups" || ("type_scope" in row && (row.type_scope === null || row.type_scope === "vocab")));
        return this;
    }

    private rows() {
        const source = this.table === "groups" ? fixture.groups : fixture.cards;
        return source.filter((row) => this.filters.every((filter) => filter(row)));
    }

    async maybeSingle() {
        const row = this.rows()[0] ?? null;
        if (row && this.patch) Object.assign(row, this.patch);
        return { data: row, error: null };
    }

    then(resolve: (result: { data: Array<Group | Card>; error: null }) => unknown) {
        return Promise.resolve(resolve({ data: this.rows(), error: null }));
    }
}

vi.mock("@/lib/api/auth", () => ({
    requireUser: async () => ({ user: { id: "user-a" }, response: null }),
}));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from: fixture.from } }));

import { GET } from "./route";
import { PATCH } from "./[id]/route";
import { POST as assignCards } from "./[id]/cards/route";

const request = (url: string, body?: unknown) => new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
});

describe("group cross-user isolation", () => {
    beforeEach(() => {
        fixture.from.mockReset().mockImplementation((table: string) => {
            if (table === "groups" || table === "cards") {
                return {
                    select: () => new Query(table),
                    update: (patch: Record<string, unknown>) => new Query(table, patch),
                };
            }
            if (table === "card_groups") {
                return {
                    upsert: async (rows: Array<{ owner_key: string; group_id: string; card_id: string }>) => {
                        fixture.assignments.push(...rows);
                        return { error: null };
                    },
                };
            }
            throw new Error(`unexpected table ${table}`);
        });
        fixture.assignments.length = 0;
        fixture.groups.splice(0, fixture.groups.length,
            { id: "group-a", owner_key: "user-a", name: "A", color: null, type_scope: "vocab" },
            { id: "group-b", owner_key: "user-b", name: "B secret", color: null, type_scope: "vocab" },
        );
        fixture.cards.splice(0, fixture.cards.length,
            { id: "card-a", owner_key: "user-a", type: "vocab" },
            { id: "card-b", owner_key: "user-b", type: "vocab" },
        );
    });

    it("lists only the authenticated user's groups", async () => {
        const response = await GET(new Request("http://localhost/api/groups?type=vocab"));
        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toMatchObject({ groups: [{ id: "group-a", name: "A" }] });
        expect(JSON.stringify(await (await GET(new Request("http://localhost/api/groups?type=vocab"))).json())).not.toContain("B secret");
    });

    it("does not patch a foreign group and returns the same not-found result as an unknown group", async () => {
        const foreign = await PATCH(request("http://localhost/api/groups/group-b", { color: "blue" }), { params: Promise.resolve({ id: "group-b" }) });
        const missing = await PATCH(request("http://localhost/api/groups/missing", { color: "blue" }), { params: Promise.resolve({ id: "missing" }) });

        expect(foreign.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(await foreign.json()).toEqual(await missing.json());
        expect(fixture.groups.find((group) => group.id === "group-b")?.color).toBeNull();
    });

    it("assigns only owned cards to an owned group and rejects a foreign group without writes", async () => {
        const owned = await assignCards(request("http://localhost/api/groups/group-a/cards", {
            cardIds: ["card-a", "card-b"], owner_key: "user-b",
        }), { params: Promise.resolve({ id: "group-a" }) });
        expect(owned.status).toBe(200);
        await expect(owned.json()).resolves.toEqual({ assignedCount: 1, skippedCount: 1 });
        expect(fixture.assignments).toEqual([{ owner_key: "user-a", group_id: "group-a", card_id: "card-a" }]);

        fixture.assignments.length = 0;
        const foreign = await assignCards(request("http://localhost/api/groups/group-b/cards", { cardIds: ["card-a"] }), {
            params: Promise.resolve({ id: "group-b" }),
        });
        expect(foreign.status).toBe(404);
        expect(fixture.assignments).toEqual([]);
    });
});
