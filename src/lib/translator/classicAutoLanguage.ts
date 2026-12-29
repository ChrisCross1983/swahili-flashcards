import { detectConflictTextLanguage, targetForSource } from "./live/languageDetection";
import type { TranslationResult } from "./types";
import type { TranscriptAnomalyMetrics } from "./transcriptAnomaly";

export const CLASSIC_AUTO_LANGUAGE_DECISIONS = [
  "accepted",
  "transcript_suspect",
  "audio_suspect",
  "transcript_unverified",
  "source_uncertain",
  "source_conflict",
  "provider_conflict",
  "provider_unavailable",
  "terra_unknown",
  "target_uncertain",
  "target_conflict",
  "copied_translation",
] as const;

export type ClassicAutoLanguageDecision = typeof CLASSIC_AUTO_LANGUAGE_DECISIONS[number];

function normalizedWords(text: string) {
  return text.normalize("NFKC").toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(" ") ?? "";
}

/** Direction evidence only. Agreement cannot establish acoustic or semantic accuracy. */
export function assessClassicAutoLanguage(result: TranslationResult): ClassicAutoLanguageDecision {
  const { diagnostics, sourceLanguage, targetLanguage, originalText, translatedText } = result;
  if (diagnostics.transcriptionGuardStatus === "blocked" || diagnostics.transcriptionGuardStatus === "suspect") {
    return "transcript_suspect";
  }
  if (diagnostics.transcriptionAudioEvidence === "clipping" || diagnostics.transcriptionAudioEvidence === "low_activity") {
    return "audio_suspect";
  }
  if (diagnostics.transcriptionGuardStatus !== "clear") return "transcript_unverified";

  const source = detectConflictTextLanguage(originalText);
  const target = detectConflictTextLanguage(translatedText);
  if (targetLanguage !== targetForSource(sourceLanguage)) return "target_conflict";
  const original = normalizedWords(originalText);
  if (original && original === normalizedWords(translatedText)) return "copied_translation";
  if (source !== "unknown" && source !== sourceLanguage) return "source_conflict";
  if (target !== "unknown" && target !== targetLanguage) return "target_conflict";
  const providerLanguages = new Set(diagnostics.providerDetectedLanguages ?? []);
  if (providerLanguages.size === 0) return "provider_unavailable";
  if ([...providerLanguages].some(language => language !== sourceLanguage)) return "provider_conflict";
  if (source === "unknown") return "source_uncertain";
  if (target === "unknown") return "target_uncertain";
  return "accepted";
}

export function canReuseAutoTranscript(decision: ClassicAutoLanguageDecision): boolean {
  return decision !== "transcript_suspect" && decision !== "audio_suspect" && decision !== "transcript_unverified";
}

/** A clear wrong-language/copy output should be retranslated after a user's
 * explicit selection, even if Terra happened to assign that same direction. */
export function needsAutoTextCorrection(decision: ClassicAutoLanguageDecision, alternative: boolean, originalText: string): boolean {
  return alternative || decision === "target_conflict" ||
    (decision === "copied_translation" && detectConflictTextLanguage(originalText) !== "unknown");
}

/** An unknown Terra result carries no proposed direction. Reuse text only
 * when the existing quality guard and strong transcript evidence support review. */
export function reusableUnknownAutoSource(transcript: string, anomaly: TranscriptAnomalyMetrics | null): "de" | "sw" | null {
  if (anomaly?.transcriptionGuardStatus !== "clear" ||
    anomaly.transcriptionAudioEvidence === "clipping" || anomaly.transcriptionAudioEvidence === "low_activity") return null;
  const language = detectConflictTextLanguage(transcript);
  return language === "unknown" ? null : language;
}

export function classicAutoReviewMessage(decision: ClassicAutoLanguageDecision): string {
  switch (decision) {
    case "transcript_suspect":
    case "audio_suspect":
    case "transcript_unverified":
      return "Die Aufnahme oder das erkannte Transkript ist unsicher. Behalte die Aufnahme und prüfe sie, bevor du erneut übersetzt.";
    case "terra_unknown":
      return "Terra konnte keine Übersetzungsrichtung bestimmen. Bitte prüfe den erkannten Text und wähle die Richtung.";
    case "provider_unavailable":
      return "Die Spracherkennung hat keine eindeutige Sprachmeldung geliefert.";
    case "provider_conflict":
      return "Die Sprachmeldung der Erkennung widerspricht der Übersetzungsrichtung oder enthält mehrere Sprachen.";
    case "source_conflict":
      return "Der erkannte Text deutet auf eine andere Ausgangssprache als die Übersetzung hin.";
    case "target_conflict":
    case "copied_translation":
      return "Die Übersetzung passt möglicherweise nicht zur Zielsprache.";
    default:
      return "Die Ausgangs- oder Zielsprache ist aus dem Text nicht sicher bestimmbar.";
  }
}
