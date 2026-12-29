import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({ requireUser: requireUserMock }));

import { POST } from "../route";
import { dualSpeakerEnabled, directedRealtimePreviewEnabled, resolveUploadSttPolicy } from "@/lib/translator/server/sttPolicy";

const sessionRequest = (sourceLanguage?: string) => new Request("http://localhost/api/translator/live/v2/session", { method: "POST", ...(sourceLanguage ? {headers: {"Content-Type": "application/json"}, body: JSON.stringify({sourceLanguage})} : {}) });

describe("POST /api/translator/live/v2/session", () => {
  beforeEach(() => {
    requireUserMock.mockReset();
    requireUserMock.mockResolvedValue({ user: { id: "user-1" }, response: null });
    process.env.OPENAI_API_KEY = "server-test-key";
    vi.unstubAllGlobals();
  });

  it("blocks both undirected and directed session secrets after Classic release activation", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("TRANSLATOR_CLASSIC_RELEASE_ENABLED", "true");
    vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-dual-speaker-realtime");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(sessionRequest())).status).toBe(404);
    expect((await POST(sessionRequest("de"))).status).toBe(404);
    const legacy = await import("../../../session/route");
    const legacyDetect = await import("../../../detect/route");
    const detect = await import("../../detect/route");
    const translate = await import("../../translate/route");
    expect((await legacy.POST()).status).toBe(404);
    for (const route of [legacyDetect, detect, translate]) {
      expect((await route.POST(new Request("http://localhost/api/translator/live", {
        method: "POST", body: JSON.stringify({ text: "Hallo", authoritativeTranscript: "Hallo", sourceLanguage: "de", targetLanguage: "sw" }),
      }))).status).toBe(404);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("creates exactly one gpt-live-transcribe client secret with supported hints", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ value: "ephemeral-value", expires_at: 123 }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST(sessionRequest());
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledOnce();
    const [, init] = fetchMock.mock.calls[0];
    const request = JSON.parse(String((init as RequestInit).body));
    expect(request.session.type).toBe("transcription");
    expect(request.session.audio.input.turn_detection).toBeNull();
    expect(request.session.audio.input.transcription).toMatchObject({
      model: "gpt-live-transcribe",
      languages: ["de", "sw"],
    });
    expect(request.session.audio.input.transcription.keywords).toContain("ndiyo");
    expect(JSON.stringify(request)).not.toContain("gpt-realtime-translate");
    expect((init as RequestInit).headers).toMatchObject({
      Authorization: "Bearer server-test-key",
    });
    expect(JSON.stringify(await response.json())).not.toContain("server-test-key");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("keeps WebRTC on the streaming model with the Preview upload profile enabled", async () => {
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-upload");
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      value: "ephemeral", expires_at: 123,
      session: { audio: { input: { transcription: { model: "gpt-live-transcribe" } } } },
    }));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(sessionRequest());
    expect(await response.json()).toMatchObject({
      transcriptionModel: "gpt-live-transcribe",
      providerReportedTranscriptionModel: "gpt-live-transcribe",
    });
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init.body)).session.audio.input).toMatchObject({
      transcription: { model: "gpt-live-transcribe" },
      turn_detection: null,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("requires authentication before contacting OpenAI", async () => {
    const unauthorized = new Response("unauthorized", { status: 401 });
    requireUserMock.mockResolvedValue({ user: null, response: unauthorized });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await POST(sessionRequest())).toBe(unauthorized);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});


describe("directed Classic realtime preview", () => {
  beforeEach(() => {
    requireUserMock.mockResolvedValue({ user: {id: "user-1"}, response: null });
    vi.stubEnv("OPENAI_API_KEY", "server-test-key");
    vi.stubEnv("VERCEL", "1");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("TRANSLATOR_STT_PREVIEW_PROFILE", "gpt-transcribe-dual-speaker-realtime");
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it.each(["de", "sw"])("requests one isolated %s hint, manual commit and short-lived credential", async source => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({value: "ephemeral", expires_at: Math.floor(Date.now()/1000)+60,
      session: {type: "transcription", audio: {input: {transcription: {model: "gpt-live-transcribe", languages: [source]}}}}}));
    vi.stubGlobal("fetch", fetchMock);
    const response = await POST(sessionRequest(source));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({sourceLanguage: source, transcriptionModel: "gpt-live-transcribe", providerReportedTranscriptionModel: "gpt-live-transcribe"});
    expect(fetchMock).toHaveBeenCalledOnce();
    const body = JSON.parse(String(fetchMock.mock.calls[0][1].body));
    expect(body.expires_after.seconds).toBe(60);
    expect(body.session.audio.input.transcription).toEqual({model: "gpt-live-transcribe", languages: [source]});
    expect(body.session.audio.input.turn_detection).toBeNull();
  });

  it("fails closed for unavailable profile, invalid language, or mismatched provider configuration", async () => {
    const fetchMock = vi.fn().mockResolvedValue(Response.json({value: "ephemeral", expires_at: Math.floor(Date.now()/1000)+60,
      session: {type: "transcription", audio: {input: {transcription: {model: "gpt-live-transcribe", languages: ["sw"]}}}}}));
    vi.stubGlobal("fetch", fetchMock);
    expect((await POST(sessionRequest("auto"))).status).toBe(400);
    vi.stubEnv("VERCEL_ENV", "production");
    expect((await POST(sessionRequest("de"))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    vi.stubEnv("VERCEL_ENV", "preview");
    expect((await POST(sessionRequest("de"))).status).toBe(503);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("preserves consolidated rescue policy and keeps production gated", () => {
    expect(dualSpeakerEnabled()).toBe(true);
    expect(directedRealtimePreviewEnabled()).toBe(true);
    expect(resolveUploadSttPolicy(process.env, "de")).toMatchObject({primary: "gpt-transcribe", alternative: null});
    expect(resolveUploadSttPolicy(process.env, "sw")).toMatchObject({primary: "gpt-transcribe", alternative: null});
    expect(resolveUploadSttPolicy(process.env, "auto")).toMatchObject({primary: "gpt-transcribe", alternative: null});
    vi.stubEnv("VERCEL_ENV", "production");
    expect(directedRealtimePreviewEnabled()).toBe(false);
    expect(dualSpeakerEnabled()).toBe(false);
    expect(resolveUploadSttPolicy().primary).toBe("gpt-4o-mini-transcribe");
  });
});
