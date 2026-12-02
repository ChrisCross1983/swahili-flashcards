import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
    userId: "user-a",
    authorized: true,
    stored: new Map<string, string>(),
    writes: [] as Array<Record<string, string>>,
    error: null as { code: string } | null,
}));

vi.mock("@/lib/api/auth", () => ({ requireUser: async () => fixture.authorized
    ? { user: { id: fixture.userId }, response: null }
    : { user: null, response: new Response(null, { status: 401 }) } }));
vi.mock("@/lib/supabaseServer", () => ({
    supabaseServer: { from: (table: string) => {
        if (table !== "user_time_preferences") throw new Error("wrong table");
        return {
            select: () => ({ eq: (_column: string, owner: string) => ({ maybeSingle: async () => ({ data: fixture.stored.has(owner) ? { time_zone: fixture.stored.get(owner) } : null, error: fixture.error }) }) }),
            upsert: async (row: Record<string, string>) => {
                fixture.writes.push(row);
                if (!fixture.error) fixture.stored.set(row.owner_key, row.time_zone);
                return { error: fixture.error };
            },
        };
    } },
}));

import { GET, PUT } from "./route";
import { localDate, startOfLocalDay } from "@/lib/stats/timeZone";

const request = (timeZone: unknown) => new Request("http://localhost/api/stats/time-zone", { method: "PUT", body: JSON.stringify({ timeZone }) });

beforeEach(() => { fixture.userId = "user-a"; fixture.authorized = true; fixture.stored.clear(); fixture.writes.length = 0; fixture.error = null; });

describe("time zone preference API", () => {
    it("requires authentication for reads and writes", async () => {
        fixture.authorized = false;
        expect((await GET()).status).toBe(401);
        expect((await PUT(request("Europe/Berlin"))).status).toBe(401);
        expect(fixture.writes).toHaveLength(0);
    });
    it("rejects invalid names without writing", async () => {
        for (const value of ["Mars/Olympus", "UTC+03:00", "america/new_york", "", 7, null]) {
            expect((await PUT(request(value))).status).toBe(400);
        }
        expect(fixture.writes).toHaveLength(0);
    });

    it("stores the authenticated owner's zone and reads it on another request", async () => {
        for (const zone of ["America/New_York", "Europe/Berlin", "Africa/Dar_es_Salaam"]) {
            expect((await PUT(request(zone))).status).toBe(200);
            expect(await (await GET()).json()).toMatchObject({ timeZone: zone, source: "preference" });
            expect(fixture.writes.at(-1)).toMatchObject({ owner_key: "user-a", time_zone: zone });
        }
        fixture.userId = "user-b";
        expect(await (await GET()).json()).toMatchObject({ timeZone: "UTC", source: "utc_fallback" });
    });

    it("changes local statistics and due-day boundaries after a saved preference", async () => {
        const event = new Date("2026-03-08T04:30:00.000Z");
        await PUT(request("America/New_York"));
        const zone = (await (await GET()).json()).timeZone;
        expect(localDate(event, zone)).toBe("2026-03-07");
        expect(startOfLocalDay("2026-03-08", zone)).toBe("2026-03-08T05:00:00.000Z");
        await PUT(request("Europe/Berlin"));
        const newZone = (await (await GET()).json()).timeZone;
        expect(localDate(event, newZone)).toBe("2026-03-08");
    });

    it("reports a failed write without claiming the preference was stored", async () => {
        fixture.error = { code: "42P01" };
        expect((await PUT(request("Europe/Berlin"))).status).toBe(503);
        expect(fixture.stored.size).toBe(0);
    });
});
