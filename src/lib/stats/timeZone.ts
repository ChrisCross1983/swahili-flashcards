
export const FALLBACK_TIME_ZONE = "UTC";
const IANA_ZONE_NAME = /^(?:UTC|[A-Za-z][A-Za-z0-9._+-]*(?:\/[A-Za-z0-9._+-]+)+)$/;

export function isIanaTimeZone(value: unknown): value is string {
    if (typeof value !== "string" || value.length > 100 || !IANA_ZONE_NAME.test(value)) return false;
    try { return new Intl.DateTimeFormat("en", { timeZone: value }).resolvedOptions().timeZone === value; }
    catch { return false; }
}

export function localDate(instant: Date, timeZone: string): string {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(instant);
    const part = (type: string) => parts.find((item) => item.type === type)?.value;
    return `${part("year")}-${part("month")}-${part("day")}`;
}

export function addCalendarDays(date: string, days: number): string {
    const instant = new Date(`${date}T00:00:00.000Z`);
    if (!Number.isFinite(instant.getTime())) throw new Error("Ungültiges Kalenderdatum");
    instant.setUTCDate(instant.getUTCDate() + days);
    return instant.toISOString().slice(0, 10);
}

// Find the first UTC instant belonging to the requested local calendar date.
// This handles 23/25 hour days without assuming a fixed UTC offset.
export function startOfLocalDay(date: string, timeZone: string): string {
    if (!isIanaTimeZone(timeZone)) throw new Error("Ungültige Zeitzone");
    const middle = Date.parse(`${date}T00:00:00.000Z`);
    if (!Number.isFinite(middle)) throw new Error("Ungültiges Kalenderdatum");
    let low = middle - 2 * 86_400_000;
    let high = middle + 2 * 86_400_000;
    while (low < high) {
        const mid = Math.floor((low + high) / 2);
        if (localDate(new Date(mid), timeZone) < date) low = mid + 1;
        else high = mid;
    }
    if (localDate(new Date(low), timeZone) !== date) throw new Error("Kalendertag existiert in dieser Zeitzone nicht");
    return new Date(low).toISOString();
}

export function last7LocalDays(now: Date, timeZone: string): string[] {
    const today = localDate(now, timeZone);
    return Array.from({ length: 7 }, (_, index) => addCalendarDays(today, index - 6));
}

export type TimeZoneResolution = { timeZone: string; source: "preference" | "utc_fallback"; warning: string | null };

export async function resolveUserTimeZone(ownerKey: string): Promise<TimeZoneResolution> {
    const { supabaseServer } = await import("@/lib/supabaseServer");
    const { data, error } = await supabaseServer.from("user_time_preferences")
        .select("time_zone").eq("owner_key", ownerKey).maybeSingle();
    if (error) {
        // A pre-migration deployment keeps working, but exposes UTC explicitly.
        if (["42P01", "PGRST205"].includes(error.code ?? "")) return { timeZone: FALLBACK_TIME_ZONE, source: "utc_fallback", warning: "Zeitzonenpräferenz noch nicht verfügbar; Kalenderwerte werden in UTC angezeigt." };
        throw new Error("Zeitzonenpräferenz konnte nicht geladen werden.");
    }
    if (!data?.time_zone) return { timeZone: FALLBACK_TIME_ZONE, source: "utc_fallback", warning: "Keine Zeitzone gespeichert; Kalenderwerte werden in UTC angezeigt." };
    if (!isIanaTimeZone(data.time_zone)) return { timeZone: FALLBACK_TIME_ZONE, source: "utc_fallback", warning: "Gespeicherte Zeitzone ungültig; Kalenderwerte werden in UTC angezeigt." };
    return { timeZone: data.time_zone, source: "preference", warning: null };
}
