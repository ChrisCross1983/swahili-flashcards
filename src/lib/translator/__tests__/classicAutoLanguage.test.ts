import { describe, expect, it } from "vitest";
import { assessClassicAutoLanguage, canReuseAutoTranscript, needsAutoTextCorrection, reusableUnknownAutoSource } from "../classicAutoLanguage";
import type { TranslationDiagnostics, TranslationResult } from "../types";
import { analyzeTranscriptAnomaly } from "../transcriptAnomaly";

const german = "Guten Morgen, bitte bring mir drei Flaschen Wasser.";
const swahili = "Habari za asubuhi, tafadhali niletee chupa tatu za maji.";
const germanFruit = "Gib mir bitte vier Bananen und zwei Mangos.";
const swahiliFruit = "Nipe ndizi nne na maembe mawili tafadhali.";

function result(
  originalText: string,
  translatedText: string,
  sourceLanguage: "de" | "sw",
  diagnostics: Partial<TranslationDiagnostics> = {},
): TranslationResult {
  return {
    originalText, translatedText, sourceLanguage,
    targetLanguage: sourceLanguage === "de" ? "sw" : "de",
    diagnostics: {
      transcriptionModel: "gpt-transcribe", translationModel: "gpt-5.6-terra",
      transcriptionMs: 500, autoTranslateMs: 500, serverTranslationTotalMs: 1000,
      transcriptionFallbackUsed: false, detectedLanguage: sourceLanguage,
      ...analyzeTranscriptAnomaly({ transcript: originalText, autoMode: true }),
      ...diagnostics,
    },
  };
}

describe("experimental Classic AUTO review", () => {
  it("accepts strong matching language evidence on independent turns in alternate directions", () => {
    const turns = [
      result(german, swahili, "de", {providerDetectedLanguages:["de"]}),
      result(swahiliFruit, germanFruit, "sw", {providerDetectedLanguages:["sw"]}),
      result(germanFruit, swahiliFruit, "de", {providerDetectedLanguages:["de"]}),
      result(swahili, german, "sw", {providerDetectedLanguages:["sw"]}),
    ];
    expect(turns.map(assessClassicAutoLanguage)).toEqual(["accepted","accepted","accepted","accepted"]);
  });

  it("reviews wrong, mixed and unsupported provider language labels despite matching Terra and transcript", () => {
    for (const labels of [["de"],["de","sw"],["en"]]) {
      expect(assessClassicAutoLanguage(result(swahiliFruit,germanFruit,"sw",{providerDetectedLanguages:labels}))).toBe("provider_conflict");
    }
    expect(assessClassicAutoLanguage(result(german,swahili,"de",{providerDetectedLanguages:["de","de"]}))).toBe("accepted");
    for (const labels of [undefined,[]]) {
      expect(assessClassicAutoLanguage(result(german,swahili,"de",{providerDetectedLanguages:labels}))).toBe("provider_unavailable");
    }
  });

  it("distinguishes incorrect Terra source, incorrect output language and copied output", () => {
    const wrongSource = result(swahiliFruit,swahili,"de",{providerDetectedLanguages:["de"]});
    expect(assessClassicAutoLanguage(wrongSource)).toBe("source_conflict");
    expect(assessClassicAutoLanguage(result(german,"Bitte bring mir das Wasser morgen.","de"))).toBe("target_conflict");
    expect(assessClassicAutoLanguage(result(german,german.toUpperCase().replace(/[,.]/g,""),"de"))).toBe("copied_translation");
  });

  it.each([
    ["Guten Morgen.", "Habari za asubuhi.", "de"],
    ["Asante.", "Danke.", "sw"],
    ["Taxi", "Teksi", "de"],
    ["Maria Müller 25.000", "Maria Müller 25.000", "sw"],
    ["Saa nne asubuhi.", "Zehn Uhr morgens.", "sw"],
    ["16:20 Uhr", "Saa 16:20", "de"],
    ["Bitte bring mir maji ya kunywa.", swahili, "de"],
  ] as const)("requests review for short, ambiguous, mixed or named/numbered text %s", (original,translated,source)=>{
    expect(assessClassicAutoLanguage(result(original,translated,source))).not.toBe("accepted");
  });

  it("does not treat direction confirmation as a repair for suspect acoustic transcription", () => {
    const incomplete = result("Bitte bring mir Wasser.",swahili,"de",
      analyzeTranscriptAnomaly({transcript:"Bitte bring mir Wasser.",autoMode:true,durationMs:45_000}));
    expect(assessClassicAutoLanguage(incomplete)).toBe("transcript_suspect");
    expect(canReuseAutoTranscript(assessClassicAutoLanguage(incomplete))).toBe(false);
    for (const evidence of ["clipping","low_activity"] as const) {
      const r = result(german,swahili,"de",{transcriptionAudioEvidence:evidence});
      expect(assessClassicAutoLanguage(r)).toBe("audio_suspect");
      expect(canReuseAutoTranscript(assessClassicAutoLanguage(r))).toBe(false);
    }
    const long = result("tafadhali ".repeat(205),german,"sw");
    expect(assessClassicAutoLanguage(long)).toBe("transcript_suspect");
    expect(canReuseAutoTranscript("transcript_unverified")).toBe(false);
  });

  it("allows normal long statements and checks language without claiming correct facts", () => {
    const de = "Ich habe heute mit dem Mechaniker gesprochen und möchte die Reparatur morgen noch nicht beginnen. Bitte bring mir das Werkzeug und die Rechnung.";
    const sw = "Mimi nimezungumza na fundi leo, lakini sitaki kuanza ukarabati kesho. Tafadhali niletee zana na bili yangu.";
    expect(assessClassicAutoLanguage(result(de,sw,"de",{providerDetectedLanguages:["de"]}))).toBe("accepted");
    expect(assessClassicAutoLanguage(result(sw,de,"sw",{providerDetectedLanguages:["sw"]}))).toBe("accepted");
    // Historical Q8f.1/Q8f.5.5 family: a lexical error in a plausible SW sentence
    // can pass the direction gate. This is deliberately not a semantic quality test.
    expect(assessClassicAutoLanguage(result("Ni ipi ndizi nne na maembe mawili tafadhali.",germanFruit,"sw",{providerDetectedLanguages:["sw"]}))).toBe("accepted");
    // A direction classifier also cannot detect changed negation or quantity.
    expect(assessClassicAutoLanguage(result(swahiliFruit,"Gib mir bitte zwei Bananen und zwei Mangos.","sw",{providerDetectedLanguages:["sw"]}))).toBe("accepted");
  });

  it("replays the four previously documented Q8a.1 synthetic AUTO outputs without inventing absent provider labels", () => {
    const historic = [
      result("Ni pindi zinne na maembe mawili tafadhali.","Vier Brötchen und zwei Mangos, bitte.","sw"),
      result("Niipendizi nne na maembe mawili tafadhali.","Vier Orangen und zwei Mangos, bitte.","sw"),
      result("Ich zahle höchstens 25.000 Tansania-Schilling für beide Reifen.","Nitalipa si zaidi ya shilingi 25,000 za Tanzania kwa matairi yote mawili.","de"),
      result("Der Termin ist am 18. Juni um 16:20 Uhr.","Miadi ni tarehe 18 Juni saa 16:20.","de"),
    ];
    expect(historic.map(assessClassicAutoLanguage)).toEqual(Array(4).fill("provider_unavailable"));
    // The bad semantic output is not recognized as bad by the language gate.
    expect(assessClassicAutoLanguage({...historic[0], diagnostics:{...historic[0].diagnostics,providerDetectedLanguages:["sw"]}})).toBe("accepted");
  });

  it("offers a manual direction after Terra unknown only with usable, strongly identified text", () => {
    const clear = analyzeTranscriptAnomaly({transcript:swahiliFruit,autoMode:true});
    expect(reusableUnknownAutoSource(swahiliFruit,clear)).toBe("sw");
    expect(reusableUnknownAutoSource("Hello there",clear)).toBeNull();
    expect(reusableUnknownAutoSource("Maria 25.000",clear)).toBeNull();
    expect(reusableUnknownAutoSource(swahiliFruit,{...clear,transcriptionGuardStatus:"suspect"})).toBeNull();
    expect(reusableUnknownAutoSource(swahiliFruit,{...clear,transcriptionAudioEvidence:"clipping"})).toBeNull();
    expect(reusableUnknownAutoSource(swahiliFruit,null)).toBeNull();
  });

  it("requests text correction only for an explicit alternative or clearly wrong same-direction output", () => {
    expect(needsAutoTextCorrection("provider_conflict",true,swahiliFruit)).toBe(true);
    expect(needsAutoTextCorrection("provider_conflict",false,swahiliFruit)).toBe(false);
    expect(needsAutoTextCorrection("target_conflict",false,german)).toBe(true);
    expect(needsAutoTextCorrection("copied_translation",false,german)).toBe(true);
    expect(needsAutoTextCorrection("copied_translation",false,"Maria Müller 25.000")).toBe(false);
  });
});
