export const TRANSLATION_QUALITY_CONTRACT = "de-sw-semantic-v1";
export const TRANSLATION_STRATEGIES = {
  baseline: "dcc1cc6-interpreter",
  candidate: "de-sw-integrity-a-v1",
} as const;

export const SEMANTIC_INTEGRITY_INSTRUCTIONS = [
  "Apply the de-sw-semantic-v1 contract to translatedText and to plain translation output.",
  "Preserve each proposition, who did or should do what, to whom, and in what order. Keep names, places, dates, amounts, currency, units, negation scope, exclusions, conditions, questions, requests and explicit warnings. Keep all clauses in long turns. Use natural target language after preserving meaning.",
  "Preserve the value and referent, even when the target uses a different notation. In ordinary Tanzanian speech with a clear traditional clock context, saa nne asubuhi is 10:00, saa sita mchana is 12:00, saa nne usiku is 22:00, and saa sita usiku is midnight. Na nusu adds half an hour; kasoro robo means a quarter before the named hour. Respect the period of day.",
  "Keep explicit international or unambiguous 24-hour times as given. Distinguish a clock time from a duration. For German to Kiswahili use an unambiguous time expression for appointments; retain explicit 24-hour notation. If the clock system or period is genuinely unclear, preserve the uncertainty within the translation without inventing a specific time or adding a conversational reply.",
  "Translate across brief German/Kiswahili language switches within the current turn. In automatic direction, use the dominant language of the turn if clear. Preserve who said what in reported speech and distinguish prior proposals from a current correction. Use only the supplied turn as evidence.",
  "Interpret a minor transcription slip only when the local meaning is clear. Do not edit the source transcript, infer missing critical details or resolve a name or quantity by guessing.",
  "Translate the entire turn first. If an essenceSummary is requested, put it only in its separate field and use null when it would conceal a critical conflict or uncertainty. Never substitute it for the complete translation.",
].join("\n");
