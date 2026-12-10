import { afterEach, expect, it, vi } from "vitest";
import { structuredResponseText, textModel } from "./textModel";

afterEach(() => vi.unstubAllEnvs());
it("prioritizes the task override, global override and Luna default", () => {
    vi.stubEnv("OPENAI_MODEL", " ");
    vi.stubEnv("OPENAI_CHAT_MODEL", "");
    expect(textModel("chat")).toBe("gpt-6-luna");
    vi.stubEnv("OPENAI_MODEL", "gpt-6.1-terra");
    vi.stubEnv("OPENAI_COACH_MODEL", " gpt-6-luna ");
    expect(textModel("chat")).toBe("gpt-6.1-terra");
    expect(textModel("coach")).toBe("gpt-6-luna");
});
it("reads structured HTTP output after reasoning and rejects incomplete responses", () => {
    const data = { output: [{}, { content: [{ type: "output_text", text: '{"sw":"vitabu","de":"Bücher"}' }] }] };
    expect(JSON.parse(structuredResponseText(data)).sw).toBe("vitabu");
    expect(structuredResponseText({ ...data, status: "incomplete" })).toBe("");
    expect(structuredResponseText({ output: [{ content: [{ type: "refusal" }] }] })).toBe("");
});
