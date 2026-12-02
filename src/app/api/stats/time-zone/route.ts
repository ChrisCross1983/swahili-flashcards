import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { isIanaTimeZone, resolveUserTimeZone } from "@/lib/stats/timeZone";

export async function GET() {
    const { user, response } = await requireUser();
    if (response) return response;
    try { return NextResponse.json(await resolveUserTimeZone(user.id)); }
    catch { return NextResponse.json({ error: "Zeitzonenpräferenz konnte nicht geladen werden." }, { status: 500 }); }
}

export async function PUT(req: Request) {
    const { user, response } = await requireUser();
    if (response) return response;
    let body: unknown;
    try { body = await req.json(); } catch { return NextResponse.json({ error: "Ungültige Anfrage." }, { status: 400 }); }
    const zone = typeof body === "object" && body !== null && "timeZone" in body ? body.timeZone : null;
    if (!isIanaTimeZone(zone)) return NextResponse.json({ error: "Bitte eine gültige IANA-Zeitzone wählen." }, { status: 400 });
    const { error } = await supabaseServer.from("user_time_preferences").upsert({ owner_key: user.id, time_zone: zone, updated_at: new Date().toISOString() }, { onConflict: "owner_key" });
    if (error) return NextResponse.json({ error: "Zeitzone konnte nicht gespeichert werden. Die Datenbankmigration ist möglicherweise noch ausstehend." }, { status: 503 });
    return NextResponse.json({ timeZone: zone, source: "preference", warning: null });
}
