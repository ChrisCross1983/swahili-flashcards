import { classicReleaseEnabled } from "@/lib/translator/releaseProfile";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireUser } from "@/lib/api/auth";
import { reportedTranscriptionModel } from "@/lib/translator/transcriptionProvenance";
import { directedRealtimePreviewEnabled } from "@/lib/translator/server/sttPolicy";
import { LIVE_V2_CONFIG } from "@/lib/translator/live/v2/config";

export const runtime = "nodejs";

type ClientSecretResponse = {
  value?: unknown;
  expires_at?: unknown;
  session?: { type?: unknown; audio?: { input?: { transcription?: { model?: unknown; languages?: unknown } } } };
};

export async function POST(request: Request) {
  const { user, response } = await requireUser();
  if (response) return response;
  if (classicReleaseEnabled()) return NextResponse.json({ error: "Nicht verfügbar." }, { status: 404 });

  let sourceLanguage: "de" | "sw" | undefined;
  if (request.headers.get("content-type")?.includes("application/json")) {
    let payload: unknown;
    try { payload = await request.json(); } catch { payload = null; }
    const language = payload && typeof payload === "object" && "sourceLanguage" in payload
      ? payload.sourceLanguage : null;
    if (language !== "de" && language !== "sw") {
      return NextResponse.json({ error: "Ungültige Ausgangssprache." }, { status: 400 });
    }
    if (!directedRealtimePreviewEnabled()) {
      return NextResponse.json({ error: "Realtime-Preview nicht verfügbar." }, { status: 403 });
    }
    sourceLanguage = language;
  }

  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    console.error("[translator-live-v2][session] missing_api_key");
    return NextResponse.json(
      { error: "Live-Übersetzung ist gerade nicht verfügbar." },
      { status: 503 },
    );
  }

  const safetyIdentifier = `live_v2_${createHash("sha256")
    .update(user.id)
    .digest("hex")
    .slice(0, 32)}`;

  try {
    const upstream = await fetch(LIVE_V2_CONFIG.clientSecretEndpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "OpenAI-Safety-Identifier": safetyIdentifier,
      },
      body: JSON.stringify({
        expires_after: {
          anchor: "created_at",
          seconds: sourceLanguage ? 60 : LIVE_V2_CONFIG.clientSecretTtlSeconds,
        },
        session: {
          type: "transcription",
          audio: {
            input: {
              noise_reduction: { type: "far_field" },
              transcription: {
                model: LIVE_V2_CONFIG.transcriptionModel,
                ...(sourceLanguage ? { languages: [sourceLanguage] } : {
                  languages: LIVE_V2_CONFIG.expectedLanguages,
                  keywords: LIVE_V2_CONFIG.keywords,
                  prompt: LIVE_V2_CONFIG.transcriptionPrompt,
                }),
              },
              turn_detection: null,
            },
          },
        },
      }),
      cache: "no-store",
      ...(sourceLanguage ? { signal: AbortSignal.any([request.signal, AbortSignal.timeout(3_500)]) } : {}),
    });

    if (!upstream.ok) {
      console.error("[translator-live-v2][session] upstream_failed", {
        status: upstream.status,
      });
      return NextResponse.json(
        { error: "Live-Übersetzung ist gerade nicht verfügbar." },
        { status: 503 },
      );
    }

    const body = (await upstream.json()) as ClientSecretResponse;
    const reported = body.session?.audio?.input?.transcription;
    if (typeof body.value !== "string" || typeof body.expires_at !== "number" ||
      (sourceLanguage && (!body.value.trim() || body.expires_at <= Date.now() / 1000 ||
        body.session?.type !== "transcription" || reported?.model !== LIVE_V2_CONFIG.transcriptionModel ||
        !Array.isArray(reported.languages) || reported.languages.length !== 1 || reported.languages[0] !== sourceLanguage))) {
      console.error("[translator-live-v2][session] invalid_upstream_response");
      return NextResponse.json(
        { error: "Live-Übersetzung ist gerade nicht verfügbar." },
        { status: 503 },
      );
    }

    return NextResponse.json(
      {
        clientSecret: body.value,
        expiresAt: body.expires_at,
        transcriptionModel: LIVE_V2_CONFIG.transcriptionModel,
        providerReportedTranscriptionModel: reportedTranscriptionModel(body.session?.audio?.input?.transcription?.model),
        ...(sourceLanguage ? { sourceLanguage } : {}),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    console.error("[translator-live-v2][session] request_failed");
    return NextResponse.json(
      { error: "Live-Übersetzung ist gerade nicht verfügbar." },
      { status: 503 },
    );
  }
}
