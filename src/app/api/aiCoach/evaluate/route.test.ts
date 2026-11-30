import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
    auth: vi.fn(),
    cards: new Set<string>(),
    from: vi.fn(),
    touchedTables: [] as string[],
}));

vi.mock("@/lib/api/auth", () => ({ requireUser: fixture.auth }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from: fixture.from } }));

import { POST } from "./route";

function request(cardId: string) {
    return new Request("http://localhost/api/aiCoach/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId: "session-a", answer: "answer", task: { cardId } }),
    });
}

describe("AI Coach evaluation ownership", () => {
    beforeEach(() => {
        fixture.cards.clear();
        fixture.touchedTables.length = 0;
        fixture.auth.mockReset().mockResolvedValue({ user: { id: "user-a" }, response: null });
        fixture.from.mockReset().mockImplementation((table: string) => {
            fixture.touchedTables.push(table);
            if (table !== "cards") throw new Error(`unexpected mutation of ${table}`);
            let owner = "";
            let cardId = "";
            const query = {
                select: () => query,
                eq: (column: string, value: string) => {
                    if (column === "owner_key") owner = value;
                    if (column === "id") cardId = value;
                    return query;
                },
                single: async () => fixture.cards.has(`${owner}:${cardId}`)
                    ? { data: { id: cardId, german_text: "own", swahili_text: "yangu", type: "vocab" }, error: null }
                    : { data: null, error: { code: "PGRST116" } },
            };
            return query;
        });
    });

    it("treats a foreign card like a missing card and performs no mastery or learner-state writes", async () => {
        fixture.cards.add("user-b:card-b");

        const foreign = await POST(request("card-b"));
        const missing = await POST(request("missing"));

        expect(foreign.status).toBe(404);
        expect(missing.status).toBe(404);
        expect(await foreign.json()).toEqual(await missing.json());
        expect(fixture.touchedTables).toEqual(["cards", "cards"]);
    });

    it("rejects unauthenticated evaluation before any data access", async () => {
        fixture.auth.mockResolvedValue({ user: null, response: Response.json({ error: "Unauthorized" }, { status: 401 }) });

        expect((await POST(request("card-a"))).status).toBe(401);
        expect(fixture.touchedTables).toEqual([]);
    });
});
