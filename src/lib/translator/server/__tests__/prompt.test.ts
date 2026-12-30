import { describe, expect, it } from "vitest";
import {
  buildAutoInterpreterPrompt,
  buildInterpreterPrompt,
} from "@/lib/translator/server/prompt";

describe("translator interpreter prompt", () => {
  it("strictly limits the model to Tanzanian Swahili translation", () => {
    const prompt = buildInterpreterPrompt({
      sourceLanguage: "de",
      targetLanguage: "sw",
    }).toLowerCase();

    expect(prompt).toContain("translate only");
    expect(prompt).toContain("never answer");
    expect(prompt).toContain("never react");
    expect(prompt).toContain("preserve names, numbers, dates, prices, times");
    expect(prompt).toContain("tanzanian swahili");
    expect(prompt).toContain("communication in tanzania");
    expect(prompt).toContain("return only the translation text");
  });

  it("combines AUTO language detection and translation without answering", () => {
    const prompt = buildAutoInterpreterPrompt().toLowerCase();

    expect(prompt).toContain("determine whether");
    expect(prompt).toContain("sourceLanguage = de".toLowerCase());
    expect(prompt).toContain("sourceLanguage = sw".toLowerCase());
    expect(prompt).toContain("sourceLanguage = unknown".toLowerCase());
    expect(prompt).toContain("targetLanguage = null".toLowerCase());
    expect(prompt).toContain("never answer");
    expect(prompt).toContain("never react");
    expect(prompt).toContain("preserve names, numbers, dates, prices, times");
    expect(prompt).toContain("tanzanian kiswahili");
    expect(prompt).toContain("return only the structured result");
  });

  it("keeps full translation separate and guards critical facts in summaries", () => {
    const prompt = buildInterpreterPrompt({
      sourceLanguage: "sw",
      targetLanguage: "de",
    }, true).toLowerCase();
    expect(prompt).toContain("never shorten translatedtext");
    expect(prompt).toContain("essencesummary");
    expect(prompt).toContain("names, places, negations");
    expect(prompt).toContain("numbers, or money amounts");
    expect(prompt).toContain("include every conflicting value");
  });
});

// Offline prompt contract only. No assertion of actual model translation quality.
it.each([
  buildInterpreterPrompt({ sourceLanguage: "de", targetLanguage: "sw" }),
  buildInterpreterPrompt({ sourceLanguage: "sw", targetLanguage: "de" }),
  buildAutoInterpreterPrompt(true),
  buildInterpreterPrompt({ sourceLanguage: "de", targetLanguage: "sw" }, true),
  buildAutoInterpreterPrompt(),
])("includes general traditional time and safety semantics", (prompt) => {
  expect(prompt).toContain("adding six hours (in either direction)");
  expect(prompt).toContain("before the named upcoming hour");
  expect(prompt).toContain("30 minutes past");
  expect(prompt).toContain("Do not infer a morning/evening distinction");
  expect(prompt).toContain("do not apply the six-hour shift twice");
  expect(prompt).toContain("context-specific action verb");
});
