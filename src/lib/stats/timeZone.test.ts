import { describe, expect, it } from "vitest";
import { isIanaTimeZone, last7LocalDays, localDate, startOfLocalDay } from "./timeZone";

describe("user calendar zones", () => {
    it("assigns the same UTC event to each user's local day", () => {
        const event = new Date("2026-12-31T23:30:00.000Z");
        expect(localDate(event, "Africa/Dar_es_Salaam")).toBe("2027-01-01");
        expect(localDate(event, "Europe/Berlin")).toBe("2027-01-01");
        expect(localDate(event, "America/New_York")).toBe("2026-12-31");
        expect(localDate(event, "America/Los_Angeles")).toBe("2026-12-31");
        expect(localDate(event, "Asia/Tokyo")).toBe("2027-01-01");
        expect(localDate(event, "Australia/Sydney")).toBe("2027-01-01");
        expect(last7LocalDays(event, "Asia/Tokyo").at(-1)).toBe("2027-01-01");
    });

    it("uses IANA daylight rules for 23 and 25 hour days", () => {
        const start = Date.parse(startOfLocalDay("2026-03-08", "America/New_York"));
        const next = Date.parse(startOfLocalDay("2026-03-09", "America/New_York"));
        expect((next - start) / 3_600_000).toBe(23);
        const fall = Date.parse(startOfLocalDay("2026-11-01", "America/New_York"));
        const fallNext = Date.parse(startOfLocalDay("2026-11-02", "America/New_York"));
        expect((fallNext - fall) / 3_600_000).toBe(25);
    });

    it("rejects invalid zones", () => {
        expect(isIanaTimeZone("Mars/Olympus")).toBe(false);
        expect(isIanaTimeZone("Europe/Berlin")).toBe(true);
    });
});
