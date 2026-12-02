import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { getIntervalDays } from "@/lib/leitner";
import { requireUser } from "@/lib/api/auth";
import { requireUserWithPerformance, ServerPerformanceAudit } from "@/lib/server/performanceAudit";
import { addCalendarDays, localDate, resolveUserTimeZone } from "@/lib/stats/timeZone";
import { allPages } from "@/lib/server/allPages";

type ProgressStatsRow = {
  level?: number | null;
  due_date?: string | null;
};

function labelForLevel(level: number) {
  const days = getIntervalDays(level);
  if (days === 1) return "Morgen (1 Tag)";
  return `In ${days} Tagen`;
}

export async function GET(req: Request) {
  const audit = new ServerPerformanceAudit("/api/learn/stats");
  const { user, response } = await requireUserWithPerformance(audit, requireUser);
  if (response) return audit.response(response);

  const { searchParams } = new URL(req.url);
  const ownerKey = user.id;
  const typeParam = searchParams.get("type");
  const resolvedType =
    typeParam === "sentence" ? "sentence" : typeParam === "vocab" ? "vocab" : null;

  let today: string;
  try { today = localDate(new Date(), (await resolveUserTimeZone(ownerKey)).timeZone); }
  catch { return audit.response(NextResponse.json({ error: "Zeitzonenpräferenz konnte nicht geladen werden." }, { status: 500 })); }
  const tomorrow = addCalendarDays(today, 1);

  const buildQuery = (from: number, to: number) => {
  let query = supabaseServer
    .from("card_progress")
    .select("card_id, level, due_date, cards!inner(type)", { count: "exact" })
    .eq("owner_key", ownerKey)
    .eq("cards.owner_key", ownerKey);

  if (resolvedType === "sentence") {
    query = query.eq("cards.type", "sentence");
  }

  if (resolvedType === "vocab") {
    query = query.or("type.is.null,type.eq.vocab", { foreignTable: "cards" });
  }

  return query.order("card_id", { ascending: true }).range(from, to);
  };
  let rows: ProgressStatsRow[];
  try { rows = await audit.measure("progress_query", () => allPages<ProgressStatsRow>(buildQuery)); }
  catch { return audit.response(NextResponse.json({ error: "Statistikdaten konnten nicht vollständig geladen werden." }, { status: 500 })); }
  if (rows.some((row) => !Number.isInteger(row.level) || row.level! < 0 || row.level! > 5)) {
    return audit.response(NextResponse.json({ error: "Ungültige Lernlevel in den Statistikdaten." }, { status: 500 }));
  }

  const transformStartedAt = performance.now();
  const total = rows.length;

  let dueTodayCount = 0;
  let dueTomorrowCount = 0;
  let dueLaterCount = 0;

  // counts by level
  const map = new Map<number, number>();
  for (const r of rows) {
    const lvl = r.level as number;
    map.set(lvl, (map.get(lvl) ?? 0) + 1);


    const dueDate = r.due_date as string | null;
    if (!dueDate) {
      dueLaterCount += 1;
      continue;
    }

    if (dueDate <= today) {
      dueTodayCount += 1;
    } else if (dueDate === tomorrow) {
      dueTomorrowCount += 1;
    } else {
      dueLaterCount += 1;
    }
  }

  // next due date (strictly after today)
  const futureDue = rows
    .map((r: ProgressStatsRow) => r.due_date)
    .filter((d): d is string => Boolean(d))
    .filter((d) => d > today)
    .sort()[0] ?? null;

  const byLevel = Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([level, count]) => ({
      level,
      label: labelForLevel(level),
      count,
    }));

  const result = NextResponse.json({
    total,
    byLevel,
    dueTodayCount,
    dueTomorrowCount,
    dueLaterCount,
    nextDueDate: futureDue,
    nextDueInDays: futureDue ? Math.round((Date.parse(`${futureDue}T00:00:00.000Z`) - Date.parse(`${today}T00:00:00.000Z`)) / 86_400_000) : null,
  });
  audit.mark("transform", transformStartedAt);
  return audit.response(result, { progressRowCount: rows.length });
}
