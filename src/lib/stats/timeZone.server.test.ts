import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
    owner: "" as string,
    result: { data: null as { time_zone: string } | null, error: null as { code: string } | null },
}));

vi.mock("@/lib/supabaseServer", () => ({
    supabaseServer: {
        from: (table: string) => {
            if (table !== "user_time_preferences") throw new Error("wrong table");
            return { select: (columns: string) => {
                if (columns !== "time_zone") throw new Error("wrong columns");
                return { eq: (column: string, owner: string) => {
                    if (column !== "owner_key") throw new Error("missing owner scope");
                    fixture.owner = owner;
                    return { maybeSingle: async () => fixture.result };
                } };
            } };
        },
    },
}));

import { resolveUserTimeZone } from "./timeZone";

beforeEach(() => { fixture.result = { data: null, error: null }; fixture.owner = ""; });

describe("stored user time zone", () => {
    it("reads only the authenticated owner's preference", async () => {
        fixture.result.data = { time_zone: "America/New_York" };
        expect(await resolveUserTimeZone("user-a")).toEqual({ timeZone: "America/New_York", source: "preference", warning: null });
        expect(fixture.owner).toBe("user-a");
    });

    it("uses an explicit UTC fallback for no row, invalid stored value and missing migration", async () => {
        expect(await resolveUserTimeZone("user-a")).toMatchObject({ timeZone: "UTC", source: "utc_fallback" });
        fixture.result.data = { time_zone: "Mars/Olympus" };
        expect((await resolveUserTimeZone("user-a")).warning).toMatch(/ungültig/);
        fixture.result = { data: null, error: { code: "42P01" } };
        expect((await resolveUserTimeZone("user-a")).warning).toMatch(/noch nicht verfügbar/);
    });

    it("fails closed on unexpected database errors", async () => {
        fixture.result.error = { code: "42501" };
        await expect(resolveUserTimeZone("user-a")).rejects.toThrow(/nicht geladen/);
    });
});
