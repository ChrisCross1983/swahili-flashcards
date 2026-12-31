import type { TranslationLanguage } from "./types";

export type TimeIntegrityStatus = "not_applicable" | "verified" | "ambiguous" | "corrected" | "unresolved_conflict";

type ClockTime = {
  start: number;
  end: number;
  text: string;
  // Minutes since midnight, with both candidates retained for a 12-hour clock.
  candidates: number[];
  notation: "traditional" | "conventional" | "uncertain";
  period: string;
};

const germanHours = ["null", "eins", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"];
const swUnits = ["", "moja", "mbili", "tatu", "nne", "tano", "sita", "saba", "nane", "tisa"];
const swTens = ["", "kumi", "ishirini", "thelathini", "arobaini", "hamsini"];
const germanNumbers = [...germanHours, "dreizehn", "vierzehn", "fünfzehn", "sechzehn", "siebzehn", "achtzehn", "neunzehn"];
const germanTens = ["", "", "zwanzig", "dreißig", "vierzig", "fünfzig"];
const deNumbers = new Map<string, number>();
const swNumbers = new Map<string, number>();
for (let n = 0; n < 60; n++) {
  deNumbers.set(String(n), n);
  if (n < 10) deNumbers.set("0" + n, n);
  swNumbers.set(String(n), n);
  if (n < 20) deNumbers.set(germanNumbers[n], n);
  else deNumbers.set((n % 10 ? (n % 10 === 1 ? "ein" : germanHours[n % 10]) + "und" : "") + germanTens[Math.floor(n / 10)], n);
  if (n > 0) swNumbers.set(n < 10 ? swUnits[n] : swTens[Math.floor(n / 10)] + (n % 10 ? " na " + swUnits[n % 10] : ""), n);
}
deNumbers.set("ein", 1);
const pattern = (numbers: Map<string, number>, max: number) => [...numbers.entries()]
  .filter(([, value]) => value <= max).map(([word]) => word)
  .sort((a, b) => b.length - a.length).join("|");
const deHour = pattern(deNumbers, 23);
const deMinute = pattern(deNumbers, 59);
const swHour = pattern(swNumbers, 12);
const swMinute = pattern(swNumbers, 59);
const dePeriod = "morgens|vormittags|mittags|nachmittags|abends|nachts|am morgen|am vormittag|am mittag|am nachmittag|am abend|in der nacht";
const swPeriod = "usiku wa manane|asubuhi|mchana|jioni|usiku|alfajiri|adhuhuri|alasiri";
const deClock = new RegExp(
  "(?<![\\p{L}\\p{N}:.,])(?:" +
  "(?<numeric>\\d{1,2}:\\d{2})(?:\\s+uhr)?|(?<dot>\\d{1,2}\\.\\d{2}) uhr|" +
  "(?<amount>" + deMinute + ")(?: minuten)? (?<relation>vor|nach) (?<half>halb )?(?<minuteRef>" + deHour + ")(?: uhr)?|" +
  "(?<relative>viertel vor|viertel nach|halb) (?<ref>" + deHour + ")(?: uhr)?|" +
  "(?<hour>" + deHour + ") uhr(?: (?<minute>" + deMinute + "))?|" +
  "(?:um|von) (?<bare>" + deHour + ")|" +
  "(?<special>mitternacht|mittag)(?!\\w)" +
  ")(?: (?<period>" + dePeriod + "))?(?![\\p{L}\\p{N}:])", "giu",
);
const swClock = new RegExp(
  "(?<![\\p{L}\\p{N}:.,])(?:"
  + "(?<numeric>\\d{1,2}:\\d{2})(?: kwa saa za kimataifa)?(?: (?<numericPeriod>" + swPeriod + "))?|"
  + "saa (?<hour>" + swHour + ")(?: (?<offset>kamili|na nusu|na robo|kasoro robo|kasa robo|kasororobo|kasorobo|na dakika (?:"
  + swMinute + ")|kasoro dakika (?:" + swMinute + ")))?"
  + "(?: (?:za )?(?<period>" + swPeriod + "))?"
  + ")(?![\\p{L}\\p{N}:])", "giu",
);

export function normalizeClock(hour: number, offset: number, traditional: boolean): number {
  return (((hour + (traditional ? 6 : 0)) * 60 + offset) % 720 + 720) % 720;
}

function periodAllows(value: number, period: string, language: TranslationLanguage) {
  const hour = Math.floor(value / 60);
  if (language === "sw") {
    // Broad ranges deliberately accommodate regional and solar boundaries.
    switch (period) {
      case "asubuhi": return hour >= 4 && hour < 12;
      case "mchana": return hour >= 11 && hour < 17;
      case "adhuhuri": return hour >= 11 && hour < 16;
      case "alasiri": return hour >= 15 && hour < 19;
      case "jioni": return hour >= 16 && hour < 20;
      case "usiku wa manane": return hour < 4;
      case "usiku": return hour >= 18 || hour < 6;
      case "alfajiri": return hour >= 3 && hour < 7;
    }
  } else {
    switch (period) {
      case "am morgen":
      case "morgens": return hour >= 4 && hour < 12;
      case "am vormittag":
      case "vormittags": return hour >= 6 && hour < 12;
      case "am mittag":
      case "mittags": return hour >= 11 && hour < 14;
      case "am nachmittag":
      case "nachmittags": return hour >= 12 && hour < 19;
      case "am abend":
      case "abends": return hour >= 17 && hour < 24;
      case "in der nacht":
      case "nachts": return hour >= 20 || hour < 6;
    }
  }
  return true;
}

function normalizeMatch(g: Record<string, string>, expression: string, before: string, language: TranslationLanguage):
  Pick<ClockTime, "candidates" | "notation" | "period"> | null {
  // A period immediately before a clock expression belongs to that clock.
  const precedingPeriod = before.match(new RegExp("\\b(" + (language === "de" ? dePeriod : swPeriod) + ")\\s+(?:um\\s+)?$"));
  const period = g.period ?? g.numericPeriod ?? precedingPeriod?.[1] ?? "";
  const traditional = language === "sw" && !g.numeric;
  let notation: ClockTime["notation"] = traditional ? "traditional" : "conventional";
  let candidates: number[];
  if (g.numeric || g.dot) {
    const numeric = g.numeric ?? g.dot;
    const [hour, minute] = numeric.split(/[:.]/).map(Number);
    if (hour > 23 || minute > 59) return null;
    const explicit = hour === 0 || hour > 12 || numeric.startsWith("0") || expression.includes("kimataifa");
    // In Kiswahili a low numeric hour can use either clock convention.
    const value = hour * 60 + minute;
    const base = value % 720;
    if (language === "sw" && (!explicit ||
      (hour <= 12 && hour > 0 && /\bsaa\s+$/.test(before) && !expression.includes("kimataifa")))) {
      notation = "uncertain";
      const shifted = normalizeClock(hour, minute, true);
      candidates = [base, base + 720, shifted, shifted + 720].sort((a, b) => a - b);
    } else candidates = explicit ? [value] : [base, base + 720];
  } else if (g.special) {
    candidates = [g.special === "mitternacht" ? 0 : 720];
  } else {
    const numbers = traditional ? swNumbers : deNumbers;
    const hour = numbers.get(g.hour ?? g.ref ?? g.bare ?? g.minuteRef);
    if (hour === undefined || (traditional && hour < 1)) return null;
    let offset = 0;
    if (g.amount) offset = (g.half ? -30 : 0) + (g.relation === "vor" ? -1 : 1) * (numbers.get(g.amount) ?? 0);
    if (g.relative) offset = g.relative === "halb" ? -30 : g.relative === "viertel vor" ? -15 : 15;
    if (g.minute) offset = numbers.get(g.minute) ?? 0;
    if (g.offset) {
      if (g.offset === "na nusu") offset = 30;
      else if (g.offset === "na robo") offset = 15;
      else if (g.offset.includes("robo")) offset = -15;
      else offset = (g.offset.startsWith("kasoro") ? -1 : 1) * (numbers.get(g.offset.split("dakika ")[1]) ?? 0);
    }
    const base = normalizeClock(hour, offset, traditional);
    candidates = !traditional && (hour > 12 || hour === 0 || /^0\d$/.test(g.hour ?? ""))
      ? [((hour * 60 + offset) % 1440 + 1440) % 1440] : [base, base + 720];
  }
  return { candidates: candidates.filter(value => periodAllows(value, period, language)), notation, period };
}

export function extractClockTimes(text: string, language: TranslationLanguage): ClockTime[] {
  const lower = text.toLowerCase();
  const matches = lower.matchAll(language === "de" ? deClock : swClock);
  const times: ClockTime[] = [];
  for (const match of matches) {
    const g = match.groups!;
    const start = match.index;
    const end = start + match[0].length;
    const before = lower.slice(Math.max(0, start - 80), start);
    const after = lower.slice(end);
    if ((g.numeric || g.dot) && (/\b(?:verhältnis|stand|ergebnis|kapitel|vers|ratio|uwiano|matokeo)\s*:?\s*$/.test(before) || /^:\d/.test(after))) continue;
    // Avoid durations, dates, ratios, standalone "Mittag" as a meal, and partial parses.
    if (language === "de" && (
      /(?:vor|seit|in|für|ungefähr|etwa)\s+$/.test(before) ||
      /^\s*(?:stunden?|minuten?|jahre?|euro|schilling|stück|prozent|tage?|monate?|kilo|liter|meter|flaschen?|personen|\d|[.:]\d)\b/.test(after) ||
      (g.special === "mittag" && !/\bum\s+$/.test(before))
    )) continue;
    if (language === "sw" && (
      /^[.:]\d/.test(after) ||
      /(?:kwa|baada ya|kabla ya|takribani|karibu|muda wa|kwa muda wa|masaa)\s+$/.test(before) ||
      /^\s+(?:na\b(?!\s+saa\b)|kasoro\b|kasa\b|za\b|zote\b|nzima\b|zilizopita\b|kwa saa za kizungu\b)/.test(after) ||
      /\b(?:[a-z]*subiri|[a-z]*chukua|[a-z]*safiri|[a-z]*fanya kazi|[a-z]*kaa|[a-z]*lala|[a-z]*pita)\s+$/.test(before)
    )) continue;
    // Bare German numerals after "um" also occur in change/quantity claims.
    if (g.bare && (
      !/^\s*(?:[,.!?]|$|bis\b|und\b|ab\b|an\b|vor\b|bei\b|am\b|im\b|in\b|auf\b|mit\b)/.test(after) ||
      /\b(?:steigt|sinkt|erhöht|verringert|reduziert|wächst)\b/.test(before)
    )) continue;
    if (language === "de" && match[0].startsWith("von ") && !/^\s+bis\b/.test(after)) continue;
    const normalized = normalizeMatch(g, match[0], before, language);
    if (normalized) times.push({ start, end, text: text.slice(start, end), ...normalized });
  }
  return times;
}

export function clockFacts(times: ClockTime[]): string {
  const facts = times.filter(time => time.candidates.length > 0).map(time => ({
    expression: time.text,
    notation: time.notation,
    conventionalTimes: time.candidates.map(value => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`),
  }));
  return facts.length ? "\nLocal clock analysis (ordered source expressions; multiple possibilities indicate unknown day half or clock convention; preserve uncertainty): " + JSON.stringify(facts) : "";
}

function sameCandidates(a: ClockTime, b: ClockTime) {
  return a.candidates.length === b.candidates.length && a.candidates.every(value => b.candidates.includes(value));
}

function isolated(text: string, time: ClockTime) {
  return /^(?:um\s*)?$/i.test(text.slice(0, time.start).trim()) && /^[.!?]*$/.test(text.slice(time.end).trim());
}

export function checkTimeIntegrity(source: string, target: string, sourceTimes: ClockTime[], targetLanguage: TranslationLanguage): {
  status: TimeIntegrityStatus;
  text: string;
} {
  const result = (status: TimeIntegrityStatus, text = target) => ({ status, text });
  if (!sourceTimes.length) return result("not_applicable");
  const targetTimes = extractClockTimes(target, targetLanguage);
  if (sourceTimes.some(time => !time.candidates.length) || sourceTimes.length !== targetTimes.length) return result("ambiguous");
  if (sourceTimes.every((time, i) => sameCandidates(time, targetTimes[i]))) {
    return result(sourceTimes.some(time => time.candidates.length > 1) ? "ambiguous" : "verified");
  }
  // Explicit range endpoints must remain in the same order. Other clauses
  // can be legitimately reordered, so a matching multiset is inconclusive.
  if (sourceTimes.length === 2 && targetTimes.length === 2) {
    const range = (text: string, times: ClockTime[]) =>
      /^\s*(?:bis|hadi|mpaka|–|-)\s*$/i.test(text.slice(times[0].end, times[1].start));
    if (range(source, sourceTimes) && range(target, targetTimes) &&
      sourceTimes.every(time => time.candidates.length === 1) &&
      targetTimes.every(time => time.candidates.length === 1) &&
      sameCandidates(sourceTimes[0], targetTimes[1]) && sameCandidates(sourceTimes[1], targetTimes[0])) {
      return result("unresolved_conflict");
    }
  }
  if (sourceTimes.length > 1) {
    const signature = (times: ClockTime[]) => times.map(time => time.candidates.join(",")).sort().join(";");
    if (signature(sourceTimes) === signature(targetTimes)) return result("ambiguous");
    if ([...sourceTimes, ...targetTimes].every(time => time.candidates.length === 1)) return result("unresolved_conflict");
  }
  if (sourceTimes.length === 1 && targetTimes.length === 1) {
    const from = sourceTimes[0];
    const to = targetTimes[0];
    if ((from.notation === "uncertain" || to.notation === "uncertain") &&
      from.candidates.some(value => to.candidates.includes(value))) return result("ambiguous");
    // Only a standalone, unqualified, explicit time can be replaced without
    // altering a proposition, its role, or its time-of-day wording.
    if (from.candidates.length === 1 && to.candidates.length === 1 && !from.period && !to.period &&
      to.notation === "conventional" && /^\d{1,2}:\d{2}(?: uhr)?$/i.test(to.text) &&
      isolated(source, from) && isolated(target, to)) {
      const value = from.candidates[0];
      const replacement = `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
      // A low numeric Kiswahili hour needs an explicit conventional qualifier.
      if (targetLanguage === "de" || value >= 13 * 60 || value < 60) {
        const corrected = target.slice(0, to.start) + replacement + (targetLanguage === "de" ? " Uhr" : "") + target.slice(to.end);
        if (extractClockTimes(corrected, targetLanguage).some(time => sameCandidates(from, time))) return result("corrected", corrected);
      }
    }
  }
  if (sourceTimes.length > 1 && sourceTimes.every(time => targetTimes.some(other =>
    time.candidates.some(value => other.candidates.includes(value))))) return result("ambiguous");
  return result("unresolved_conflict");
}

export function allowAutomaticSpeech(autoPlay: boolean, languageReview: boolean, timeStatus?: TimeIntegrityStatus) {
  return autoPlay && !languageReview && timeStatus !== "unresolved_conflict";
}
