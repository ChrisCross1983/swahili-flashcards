import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabaseServer";
import { requireUser } from "@/lib/api/auth";
import { withServerDiagnostics } from "@/lib/diagnostics/server";
import { requireUserWithPerformance, ServerPerformanceAudit } from "@/lib/server/performanceAudit";
import { hasOwnedCard, parseCardId } from "@/lib/server/cardOwnership";
import { addCalendarDays, localDate, resolveUserTimeZone } from "@/lib/stats/timeZone";

import {
  getIntervalDays,
  getNextLevelOnWrong,
  MAX_LEVEL,
} from "@/lib/leitner";

type Body = {
  cardId: string;
  correct: boolean;
  currentLevel?: number;
};

export const POST = withServerDiagnostics("/api/learn/grade", async (req, diagnostics) => {
  const audit = new ServerPerformanceAudit("/api/learn/grade");
  let body: Body;

  try {
    body = await audit.measure("body", async () => await req.json() as Body);
  } catch {
    return audit.response(NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }));
  }

  const { user, response } = await requireUserWithPerformance(audit, requireUser);
  if (response) return audit.response(response);
  diagnostics.setUser(user.id);
  diagnostics.setRunId(req.headers.get("x-diagnostics-run-id"));

  const ownerKey = user.id;
  const cardId = parseCardId(body.cardId);

  if (!cardId) {
    return audit.response(NextResponse.json(
      { error: "cardId is required" },
      { status: 400 }
    ));
  }

  try {
    const owned = await audit.measure("card_ownership", () => hasOwnedCard(ownerKey, cardId));
    if (!owned) {
      // Deliberately indistinguishable for missing and foreign cards.
      return audit.response(NextResponse.json({ error: "Card not found." }, { status: 404 }));
    }
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
      ? error.code
      : undefined;
    diagnostics.supabaseFailure("cards", "select", code);
    return audit.response(NextResponse.json({ error: "Card verification failed." }, { status: 500 }));
  }

  const lvlRaw = Number.isFinite(body.currentLevel)
    ? (body.currentLevel as number)
    : 0;
  const currentLevel = Math.min(Math.max(lvlRaw, 0), MAX_LEVEL);

  const newLevel = body.correct
    ? Math.min(currentLevel + 1, MAX_LEVEL)
    : getNextLevelOnWrong(currentLevel);

  let nextIntervalDays = getIntervalDays(newLevel);
  if (!Number.isFinite(nextIntervalDays) || nextIntervalDays < 1) {
    nextIntervalDays = 1;
  }

  let dueDate: string;
  try { dueDate = addCalendarDays(localDate(new Date(), (await resolveUserTimeZone(ownerKey)).timeZone), nextIntervalDays); }
  catch { return audit.response(NextResponse.json({ error: "Zeitzonenpräferenz konnte nicht geladen werden." }, { status: 500 })); }

  const nowIso = new Date().toISOString();

  const { error } = await audit.measure("progress_upsert", async () => await supabaseServer
    .from("card_progress")
    .upsert(
      {
        owner_key: ownerKey,
        card_id: cardId,
        level: newLevel,
        due_date: dueDate,
        last_seen_at: nowIso,
        updated_at: nowIso,
      },
      {
        onConflict: "owner_key,card_id",
      }
    )
    .select());

  if (error) {
    diagnostics.supabaseFailure("card_progress", "upsert", error.code);
    console.error("[learn/grade] upsert error", { code: error.code ?? null });
    return audit.response(NextResponse.json(
      { error: "Update failed." },
      { status: 500 }
    ));
  }

  return audit.response(NextResponse.json({ ok: true, newLevel, dueDate }));
});
