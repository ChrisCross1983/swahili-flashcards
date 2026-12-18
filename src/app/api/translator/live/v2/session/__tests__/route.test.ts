import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { requireUserMock } = vi.hoisted(() => ({ requireUserMock: vi.fn() }));
vi.mock("@/lib/api/auth", () => ({ requireUser: requireUserMock }));

import { POST } from "../route";

describe("POST /api/translator/live/v2/session", () => {
  beforeEach(() => {
    requireUserMock.mockReset();
    requireUserMock.mockResolvedValue({ user: { id: "user-1" }, response: null });
    process.env.OPENAI_API_KEY = "server-test-key";
    vi.unstubAllGlobals();
  });

  it("creates exactly one gpt-live-transcribe client secret with supported hints", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ value: "ephemeral-value", expires_at: 123 }), {
        status: 200,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await POST();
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
    const response = await POST();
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
    expect(await POST()).toBe(unauthorized);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
