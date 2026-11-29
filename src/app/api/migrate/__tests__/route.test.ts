import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const requireUserMock = vi.fn();
const fromMock = vi.fn();

vi.mock("@/lib/api/auth", () => ({ requireUser: requireUserMock }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseServer: { from: fromMock } }));

async function post(body: unknown) {
  const { POST } = await import("../route");
  void body;
  return POST();
}

describe("retired legacy migration", () => {
  beforeEach(() => {
    vi.resetModules();
    requireUserMock.mockReset();
    fromMock.mockReset();
  });

  it("returns 401 without authentication and never opens a database query", async () => {
    requireUserMock.mockResolvedValue({ user: null, response: Response.json({ error: "Unauthorized" }, { status: 401 }) });
    expect((await post({ fromKey: "any" })).status).toBe(401);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it.each([
    ["foreign key", { fromKey: "another-person-key", toKey: "current-user" }],
    ["unknown key", { fromKey: "does-not-exist" }],
    ["same-owner key", { fromKey: "current-user", toKey: "current-user" }],
    ["missing key", {}],
  ])("rejects %s without changing cards or progress", async (_label, body) => {
    requireUserMock.mockResolvedValue({ user: { id: "current-user" }, response: null });
    const response = await post(body);
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ error: "Legacy-Datenübernahme ist nicht mehr verfügbar." });
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("rejects repeated requests without an ownership transfer", async () => {
    requireUserMock.mockResolvedValue({ user: { id: "current-user" }, response: null });
    expect((await post({ fromKey: "foreign-key" })).status).toBe(410);
    expect((await post({ fromKey: "foreign-key" })).status).toBe(410);
    expect(fromMock).not.toHaveBeenCalled();
  });

  it("does not offer the legacy transfer during trainer startup", () => {
    const trainer = readFileSync(join(process.cwd(), "src/app/trainer/TrainerClient.tsx"), "utf8");
    expect(trainer).not.toContain("/api/migrate");
    expect(trainer).not.toContain("ramona_owner_key");
    expect(trainer).not.toContain("migrateLegacyData");
  });
});
