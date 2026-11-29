import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";

/** Kept as an explicit denial for old clients. A legacy key proves no ownership. */
export async function POST() {
  const { response } = await requireUser();
  if (response) return response;
  return NextResponse.json({ error: "Legacy-Datenübernahme ist nicht mehr verfügbar." }, { status: 410 });
}
