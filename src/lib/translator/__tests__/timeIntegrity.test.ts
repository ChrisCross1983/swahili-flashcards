import { describe, expect, it } from "vitest";
import { allowAutomaticSpeech, checkTimeIntegrity, clockFacts, expectedClockTimeText, extractClockTimes, formatTraditionalClock, normalizeClock } from "../timeIntegrity";
import type { TranslationLanguage } from "../types";

const read = (text: string, language: TranslationLanguage) => extractClockTimes(text, language).map(time => time.candidates);
const check = (source: string, target: string, language: TranslationLanguage) =>
  checkTimeIntegrity(source, target, extractClockTimes(source, language), language === "de" ? "sw" : "de");

describe("clock normalization", () => {
  it("exhaustively checks all reference hours and signed minute offsets", () => {
    for (let hour = 1; hour <= 12; hour++) {
      for (let minute = -59; minute <= 59; minute++) {
        const expected = ((hour % 12 * 60 + minute + 720) % 720);
        expect(normalizeClock(hour, minute, false)).toBe(expected);
        expect(normalizeClock((hour + 5) % 12 + 1, minute, true)).toBe(expected);
      }
    }
  });

  it("parses every traditional hour and minute and conventional 24-hour minute", () => {
    for (let hour = 1; hour <= 12; hour++) {
      for (let minute = 0; minute < 60; minute++) {
        const base = ((hour + 6) % 12) * 60 + minute;
        expect(read(`saa ${hour} na dakika ${minute}`, "sw")).toEqual([[base, base + 720]]);
      }
    }
    for (let hour = 0; hour < 24; hour++) {
      for (let minute = 0; minute < 60; minute++) {
        const text = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
        const expected = hour >= 10 && hour <= 12 ? [hour * 60 % 720 + minute, hour * 60 % 720 + minute + 720] : [hour * 60 + minute];
        expect(read(text, "de")).toEqual([expected]);
      }
    }
  });

  it.each<[TranslationLanguage, string, number[][]]>([
    ["de", "Wir treffen uns um Viertel vor sieben.", [[405, 1125]]],
    ["de", "um halb zwölf vormittags", [[690]]],
    ["de", "Viertel nach elf abends", [[1395]]],
    ["de", "Viertel vor zwölf nachts", [[1425]]],
    ["de", "Um Mitternacht schließen wir.", [[0]]],
    ["de", "17 Uhr siebenundzwanzig", [[1047]]],
    ["de", "von 8 bis 10 Uhr", [[480, 1200], [600, 1320]]],
    ["de", "um 23:59 Uhr und um 00:01 Uhr", [[1439], [1]]],
    ["sw", "saa moja kasoro robo", [[405, 1125]]],
    ["sw", "saa kumi na mbili na robo jioni", [[1095]]],
    ["sw", "saa sita kasoro robo mchana", [[705]]],
    ["sw", "saa sita usiku", [[0]]],
    ["sw", "saa sita kasoro dakika moja usiku", [[1439]]],
    ["sw", "saa sita na dakika moja usiku", [[1]]],
    ["sw", "saa nane na dakika hamsini na mbili mchana", [[892]]],
    ["sw", "saa 3 na nusu asubuhi", [[570]]],
    ["sw", "14:30 kwa saa za kimataifa", [[870]]],
    ["sw", "saa mbili asubuhi hadi saa tatu asubuhi", [[480], [540]]],
    ["sw", "saa 7:30", [[90, 450, 810, 1170]]],
    ["sw", "saa tatu kamili za asubuhi", [[540]]],
    ["sw", "saa kumi na dakika tano alasiri", [[965]]],
    ["sw", "saa tisa kasa robo usiku", [[165]]],
    ["de", "fünf vor halb neun morgens", [[505]]],
    ["de", "sieben Minuten nach vier am Nachmittag", [[967]]],
    ["de", "07.30 Uhr", [[450]]],
    ["de", "07 Uhr 05", [[425]]],
    ["de", "Ich bin um zwei Jahre älter.", []],
    ["de", "In zwei Stunden kostet es 800 Schilling.", []],
    ["de", "Die Menge steigt um zwei Flaschen.", []],
    ["de", "Wir treffen uns um zwei Mangos zu kaufen.", []],
    ["de", "Wir treffen uns um zwei vor dem Laden.", [[120, 840]]],
    ["sw", "7:30 kwa saa za kimataifa", [[450]]],
    ["de", "Am 12.10.2026 essen wir zu Mittag.", []],
    ["de", "Wir brauchen 4 Stunden und 30 Minuten.", []],
    ["sw", "Tulisubiri saa mbili.", []],
    ["sw", "Baada ya saa mbili tutafika.", []],
    ["sw", "Miaka saba na shilingi mia nane.", []],
  ])("%s %s", (language, text, expected) => expect(read(text, language)).toEqual(expected));
});

describe("time integrity policy", () => {
  it.each([
    ["de", "Wir treffen uns um Viertel vor sieben.", "Tunakutana saa kumi na mbili kasoro robo.", "corrected"],
    ["de", "Wir treffen uns um Viertel vor sieben.", "Tunakutana saa moja kasoro robo.", "verified"],
    ["de", "15:42 Uhr.", "17:42.", "corrected"],
    ["de", "Die Sitzung beginnt um 18:15 Uhr.", "Kikao kinaanza saa 12 na robo jioni.", "verified"],
    ["sw", "Tutakula saa moja na nusu usiku.", "Wir werden um 19:30 Uhr nachts essen.", "unresolved_conflict"],
    ["sw", "Tutakula saa moja na nusu usiku.", "Wir werden um 19:30 Uhr abends essen.", "verified"],
    ["sw", "Saa sita usiku.", "Mitternacht.", "verified"],
    ["de", "Um halb acht.", "Saa moja na nusu asubuhi.", "unresolved_conflict"],
    ["de", "Um 15:42 Uhr.", "17:42 kwa saa za kimataifa.", "unresolved_conflict"],
    ["sw", "14:30 kwa saa za kimataifa.", "16:30 Uhr.", "corrected"],
    ["de", "Wir treffen uns um 15:00 Uhr.", "Tunakutana.", "ambiguous"],
    ["de", "Wir treffen uns um Viertel vor sieben.", "Tunakutana 6:45.", "ambiguous"],
    ["de", "Das Wasser kostet 800 Schilling, nicht 400.", "Maji yanagharimu shilingi mia nane, si mia nne.", "not_applicable"],
    ["de", "Um 14:00 Uhr und 17:00 Uhr.", "Saa nane mchana na saa kumi na moja jioni.", "verified"],
    ["de", "Um 14:00 Uhr und 17:00 Uhr.", "Saa kumi na moja jioni na saa nane mchana.", "ambiguous"],
    ["de", "14:00 Uhr bis 17:00 Uhr.", "Saa kumi na moja jioni hadi saa nane mchana.", "unresolved_conflict"],
    ["de", "Um 14:00 Uhr und 17:00 Uhr.", "Saa tisa mchana na saa kumi na moja jioni.", "unresolved_conflict"],
  ] as const)("%s %s → %s", (language, source, target, expected) => {
    const result = check(source, target, language);
    expect(result.status).toBe(expected);
    if (expected !== "corrected") expect(result.text).toBe(target);
    else expect(result.text).toBe(source.includes("Viertel") ? "Tunakutana saa moja kasoro robo." : language === "de" ? "15:42." : "14:30 Uhr.");
  });

  it("roundtrips all 720 open and 1440 explicit clock minutes through the traditional formatter", () => {
    for (let minute = 0; minute < 720; minute++) {
      const candidates = [minute, minute + 720];
      expect(read(formatTraditionalClock(candidates)!, "sw")).toEqual([candidates]);
    }
    for (let minute = 0; minute < 1440; minute++) {
      expect(read(formatTraditionalClock([minute])!, "sw")).toEqual([[minute]]);
    }
    expect(formatTraditionalClock([405, 1125])).toBe("saa moja kasoro robo");
    expect(formatTraditionalClock([0])).toBe("saa sita kamili usiku");
    expect(formatTraditionalClock([720])).toBe("saa sita kamili mchana");
    expect(formatTraditionalClock([405, 555])).toBeNull();
    expect(formatTraditionalClock([405, 1125], "asubuhi")).toBeNull();
    expect(formatTraditionalClock([405], "")).toBeNull();
  });

  it.each([
    ["de", "Wir treffen uns Viertel vor sieben.", "Tunakutana saa kumi na mbili kasoro robo.", "Tunakutana saa moja kasoro robo."],
    ["de", "Der Bus fährt 14:27 Uhr ab.", "Basi linaondoka saa tisa na dakika saba mchana.", "Basi linaondoka saa nane na dakika ishirini na saba mchana."],
    ["de", "Die Sitzung beginnt um 18:15 Uhr.", "Kikao kinaanza saa moja na robo jioni.", "Kikao kinaanza saa kumi na mbili na robo jioni."],
    ["sw", "Tunakutana saa moja kasoro robo.", "Wir treffen uns um Viertel vor acht.", "Wir treffen uns um 6:45 Uhr."],
    ["sw", "Basi linaondoka saa nane na dakika ishirini na saba mchana.", "Der Bus fährt um 15:27 Uhr ab.", "Der Bus fährt um 14:27 Uhr ab."],
  ] as const)("corrects only the unique clock span (%s %s)", (language, source, target, expected) => {
    expect(check(source, target, language)).toEqual({status: "corrected", text: expected});
  });

  it.each([
    ["de", "Wir treffen uns nicht um Viertel vor sieben.", "Hatukutani saa kumi na mbili kasoro robo."],
    ["de", "Wenn es regnet, treffen wir uns um Viertel vor sieben.", "Mvua ikinyesha, tunakutana saa kumi na mbili kasoro robo."],
    ["de", "Wir treffen uns vor 18:15 Uhr.", "Tunakutana kabla ya saa moja jioni."],
    ["de", "Wir treffen uns um Viertel vor sieben.", "Tunakutana saa moja kasoro robo asubuhi."],
    ["de", "Um 14:00 Uhr und 17:00 Uhr.", "Saa tisa mchana na saa kumi na moja jioni."],
    ["de", "Wir treffen uns Viertel vor sieben.", "Tutatembea saa tatu."],
  ] as const)("does not rewrite compound, uncertain or qualified clock roles (%s %s)", (language, source, target) => {
    const result = check(source, target, language);
    expect(result.text).toBe(target);
    expect(["unresolved_conflict", "ambiguous"]).toContain(result.status);
    expect(allowAutomaticSpeech(true, false, result.status)).toBe(false);
  });

  it("offers only recognized source-clock candidates for human review", () => {
    expect(expectedClockTimeText("Wir treffen uns Viertel vor sieben.", "de")).toBe("06:45 oder 18:45 Uhr");
    expect(expectedClockTimeText("Wir treffen uns um 14:00 Uhr und 18:00 Uhr.", "de")).toBeNull();
  });

  it("retains ambiguity in the provider facts", () => {
    expect(clockFacts(extractClockTimes("Viertel vor sieben", "de"))).toContain('["06:45","18:45"]');
    expect(clockFacts(extractClockTimes("Ich kaufe drei Mangos", "de"))).toBe("");
  });

  it("gates automatic playback for conflicts, unverified times or language review", () => {
    expect(allowAutomaticSpeech(true, false, "unresolved_conflict")).toBe(false);
    expect(allowAutomaticSpeech(true, false, "verified")).toBe(true);
    expect(allowAutomaticSpeech(true, false, "not_applicable")).toBe(true);
    expect(allowAutomaticSpeech(true, false, "ambiguous")).toBe(false);
    expect(allowAutomaticSpeech(true, false, "corrected")).toBe(true);
    expect(allowAutomaticSpeech(true, true, "verified")).toBe(false);
    expect(allowAutomaticSpeech(false, false, "corrected")).toBe(false);
  });

  it("measures local processing with warmed representative pairs", () => {
    const pairs = [
      ["Wir treffen uns um Viertel vor sieben.", "Tunakutana saa kumi na mbili kasoro robo.", "de"],
      ["Saa sita na dakika moja usiku.", "00:01 Uhr.", "sw"],
      ["Das Wasser kostet 800 Schilling, nicht 400.", "Maji yanagharimu shilingi mia nane, si mia nne.", "de"],
      ["Um 14:00 Uhr und 17:00 Uhr.", "Saa nane mchana na saa kumi na moja jioni.", "de"],
      ["Morgen fahre ich zum Markt und bringe nach dem Einkauf die Sachen nach Hause. ".repeat(10) + "Wir treffen uns um halb zwölf vormittags.", "Kesho ninaenda sokoni. ".repeat(10) + "Tunakutana saa tano na nusu asubuhi.", "de"],
    ] as const;
    const run = (i: number) => {
      const [source, target, language] = pairs[i % pairs.length];
      clockFacts(extractClockTimes(source, language));
      return check(source, target, language);
    };
    for (let i = 0; i < 1000; i++) run(i);
    const samples = Array.from({ length: 10000 }, (_, i) => {
      const start = performance.now();
      run(i);
      return performance.now() - start;
    }).sort((a, b) => a - b);
    console.info("Q9b.1 offline local milliseconds", { median: samples[5000], p90: samples[9000], p99: samples[9900] });
    const measure = (target: string) => {
      const source = "Wir treffen uns Viertel vor sieben.";
      for (let i = 0; i < 1000; i++) check(source, target, "de");
      const durations = Array.from({ length: 10000 }, () => {
        const start = performance.now();
        check(source, target, "de");
        return performance.now() - start;
      }).sort((a, b) => a - b);
      return { median: durations[5000], p90: durations[9000] };
    };
    console.info("Q9b.1 single-span comparison milliseconds", {
      verified: measure("Tunakutana saa moja kasoro robo."),
      corrected: measure("Tunakutana saa kumi na mbili kasoro robo."),
    });
  });
});
