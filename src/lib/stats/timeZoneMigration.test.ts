import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = fs.readFileSync(path.join(process.cwd(), "supabase/migrations/20261201000000_user_time_preferences.sql"), "utf8");

describe("time preference migration security contract", () => {
    it("removes inherited client grants before granting only needed table operations", () => {
        expect(sql).toMatch(/revoke all on public\.user_time_preferences from public, anon, authenticated;/i);
        expect(sql).toMatch(/grant select, insert, update on public\.user_time_preferences to authenticated;/i);
        const clientGrants = sql.split("\n").map((line) => line.trim()).filter((line) => /^grant .* to (?:authenticated|anon)(?:,|;)/i.test(line));
        expect(clientGrants).toEqual([
            "grant execute on function public.is_valid_iana_time_zone(text) to authenticated, service_role;",
            "grant select, insert, update on public.user_time_preferences to authenticated;",
        ]);
    });

    it("keeps RLS and owner checks for every granted client operation", () => {
        expect(sql).toMatch(/alter table public\.user_time_preferences enable row level security;/i);
        for (const action of ["select", "insert", "update"]) expect(sql).toMatch(new RegExp(`for ${action} to authenticated`, "i"));
        expect((sql.match(/owner_key = \(select auth\.uid\(\)\)/g) ?? []).length).toBe(4);
        expect(sql).not.toMatch(/for delete to authenticated/i);
    });

    it("validates time zone names in the database for direct table writes", () => {
        expect(sql).toMatch(/check \(length\(time_zone\) between 1 and 100 and public\.is_valid_iana_time_zone\(time_zone\)\)/i);
        expect(sql).toMatch(/from pg_catalog\.pg_timezone_names/i);
    });
});
