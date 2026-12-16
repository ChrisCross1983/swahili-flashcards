import type { TranslatorAudioQualityMetrics } from "@/lib/translator/audioQuality";

export type TranscriptAnomalyReason =
  | "extreme_token_repetition"
  | "repeated_phrase_loop"
  | "unexpected_script"
  | "speech_audio_mismatch"
  | "combined_low_diversity_repetition"
  | "varied_phrase_loop"
  | "empty_transcript"
  | "unsupported_detected_language"
  | "extreme_speech_rate"
  | "possible_incomplete_transcript"
  | "mixed_script"
  | "frequent_language_switches";

export type TranscriptionGuardStatus = "clear" | "suspect" | "blocked";

export type TranscriptAnomalyMetrics = {
  transcriptionGuardStatus: TranscriptionGuardStatus;
  transcriptionLanguageReview: "unreviewed";
  transcriptionAudioEvidence: "low_activity" | "clipping" | "measured" | "unavailable";
  transcriptAnomalyDetected: boolean;
  transcriptAnomalyReason: TranscriptAnomalyReason | null;
  transcriptWordCount: number;
  transcriptUniqueWordCount: number;
  transcriptUniqueWordRatio: number;
  transcriptMaxRepeatedTokenRun: number;
  transcriptDominantTokenRatio: number;
  transcriptRepeatedPhraseDetected: boolean;
  transcriptUnexpectedScriptDetected: boolean;
  transcriptAudioSpeechMismatchDetected: boolean;
};

function repeatedPhraseLoop(words: string[]) {
  // Compare aligned word positions in linear time per width. The tolerant
  // rule requires many cycles, dominant coverage and a stable shared core.
  let varied = false;
  for (let width = 2; width <= 12; width++) {
    let run = 0;
    for (let i = width; i < words.length; i++) {
      run = words[i] === words[i - width] ? run + 1 : 0;
      if (run + width >= Math.max(18, width * 6, words.length * 0.8)) return "exact";
    }
    const copies = Math.floor(words.length / width);
    if (copies < 12 || words.length < 48) continue;
    let stableSlots = 0;
    let agreed = 0;
    for (let slot = 0; slot < width; slot++) {
      const counts = new Map<string, number>();
      let dominant = 0;
      let size = 0;
      for (let i = slot; i < words.length; i += width) {
        const count = (counts.get(words[i]) ?? 0) + 1;
        counts.set(words[i], count);
        dominant = Math.max(dominant, count);
        size++;
      }
      if (dominant >= size * 0.82) stableSlots++;
      agreed += dominant;
    }
    varied ||= stableSlots >= Math.max(2, width - 1) && agreed >= words.length * 0.75;
  }
  if (varied) return "varied";
  // A repeated core can survive insertions that shift the fixed-phase slots.
  // Require a large majority of words to be covered by very frequent trigrams.
  if (words.length >= 100) {
    const trigrams = words.slice(2).map((word, i) => `${words[i]} ${words[i + 1]} ${word}`);
    const counts = new Map<string, number>();
    for (const phrase of trigrams) counts.set(phrase, (counts.get(phrase) ?? 0) + 1);
    let covered = 0;
    let end = 0;
    for (const [i, phrase] of trigrams.entries()) {
      if ((counts.get(phrase) ?? 0) < Math.max(12, words.length / 30)) continue;
      covered += i + 3 - Math.max(end, i);
      end = i + 3;
    }
    if (covered >= words.length * 0.75) return "varied";
  }
  return null;
}

const GERMAN_MARKERS = new Set(["und", "aber", "nicht", "ich", "wir", "dass", "bitte", "heute", "möchte"]);
const SWAHILI_MARKERS = new Set(["habari", "asante", "tafadhali", "lakini", "kwa", "kwamba", "sana", "kesho", "leo"]);

function frequentLanguageSwitches(words: string[]) {
  // Multiple runs of distinct function-word markers can flag code-switching.
  // This is a review hint, never a language classification or a rejection.
  if (words.length < 24) return false;
  let previous: "de" | "sw" | null = null;
  let priorMarker = "";
  let distinctInRun = 0;
  let lastConfirmed: "de" | "sw" | null = null;
  let switches = 0;
  for (const word of words) {
    const marker = GERMAN_MARKERS.has(word) ? "de" : SWAHILI_MARKERS.has(word) ? "sw" : null;
    if (!marker) continue;
    if (marker !== previous) distinctInRun = 0;
    if (marker !== previous || word !== priorMarker) distinctInRun++;
    previous = marker;
    priorMarker = word;
    if (distinctInRun < 2 || lastConfirmed === marker) continue;
    if (lastConfirmed && ++switches >= 3) return true;
    lastConfirmed = marker;
  }
  return false;
}

export function analyzeTranscriptAnomaly(input: {
  transcript: string;
  autoMode: boolean;
  durationMs?: number | null;
  unsupportedDetectedLanguage?: boolean;
  audioQuality?: (Pick<TranslatorAudioQualityMetrics,
    "source" | "evidence" | "silenceRatio" | "speechActivityRatio"> &
    Partial<Pick<TranslatorAudioQualityMetrics, "clippingRatio">>) | null;
}): TranscriptAnomalyMetrics {
  const words = input.transcript.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
  const counts = new Map<string, number>();
  let maxRun = 0;
  let run = 0;
  for (let index = 0; index < words.length; index++) {
    const word = words[index];
    counts.set(word, (counts.get(word) ?? 0) + 1);
    run = index > 0 && word === words[index - 1] ? run + 1 : 1;
    maxRun = Math.max(maxRun, run);
  }
  const wordCount = words.length;
  const uniqueCount = counts.size;
  let maxCount = 0;
  for (const count of counts.values()) maxCount = Math.max(maxCount, count);
  const dominantRatio = wordCount ? maxCount / wordCount : 0;
  const uniqueRatio = wordCount ? uniqueCount / wordCount : 0;
  const letters = Array.from(input.transcript).filter((character) => /\p{L}/u.test(character));
  const nonLatinCount = letters.filter((character) => !/\p{Script=Latin}/u.test(character)).length;
  const unexpectedScript = letters.length >= 12 &&
    nonLatinCount >= 10 && nonLatinCount / letters.length >= 0.8;
  // Current audio metrics come from a live analyser, not the uploaded Safe-Audio
  // Blob. Until a measurement is tied to that exact Blob, it cannot reject STT.
  const audioMismatch = false;
  const phraseLoop = repeatedPhraseLoop(words);
  const extremeToken = wordCount >= 20 && maxRun >= 16 && dominantRatio >= 0.7;
  const combinedRepetition = (wordCount >= 100 && dominantRatio >= 0.82) ||
    (wordCount >= 30 && uniqueCount <= 3 && uniqueRatio <= 0.1 && (dominantRatio >= 0.6 || maxRun >= 10));
  const seconds = (input.durationMs ?? 0) / 1_000;
  const rate = seconds >= 4 ? wordCount / seconds : null;
  const extremeRate = rate !== null && rate >= 18 && wordCount >= 150 &&
    letters.length / seconds >= 65;
  const impossibleRate = rate !== null && rate >= 30 && wordCount >= 250 && letters.length / seconds >= 120;
  const measured = input.audioQuality?.evidence === "measured" ? input.audioQuality : null;
  const audioEvidence = !measured ? "unavailable"
    : (measured.clippingRatio ?? 0) >= 0.03 ? "clipping"
    : (measured.silenceRatio ?? 0) >= 0.92 ||
      (measured.speechActivityRatio !== null && measured.speechActivityRatio <= 0.05)
      ? "low_activity" : "measured";
  const mixedScript = letters.length >= 15 && nonLatinCount >= 6 &&
    nonLatinCount / letters.length >= 0.2 && !unexpectedScript;
  const possibleIncomplete = seconds >= 30 && wordCount > 0 && wordCount / seconds <= 0.35;
  const blocked: TranscriptAnomalyReason | null = !wordCount ? "empty_transcript"
    : input.unsupportedDetectedLanguage ? "unsupported_detected_language"
    : unexpectedScript && input.autoMode ? "unexpected_script"
    : extremeToken ? "extreme_token_repetition"
    : phraseLoop === "exact" ? "repeated_phrase_loop"
    : combinedRepetition ? "combined_low_diversity_repetition"
    : phraseLoop === "varied" && (wordCount >= 100 || extremeRate) ? "varied_phrase_loop"
    : impossibleRate ? "extreme_speech_rate"
    : null;
  const suspect: TranscriptAnomalyReason | null = phraseLoop === "varied" ? "varied_phrase_loop"
    : extremeRate ? "extreme_speech_rate"
    : mixedScript || unexpectedScript ? "mixed_script"
    : possibleIncomplete ? "possible_incomplete_transcript"
    : !blocked && frequentLanguageSwitches(words) ? "frequent_language_switches"
    : null;
  const reason = blocked ?? suspect;
  return {
    transcriptionGuardStatus: blocked ? "blocked" : suspect ? "suspect" : "clear",
    transcriptionLanguageReview: "unreviewed",
    transcriptionAudioEvidence: audioEvidence,
    transcriptAnomalyDetected: reason !== null,
    transcriptAnomalyReason: reason,
    transcriptWordCount: wordCount,
    transcriptUniqueWordCount: uniqueCount,
    transcriptUniqueWordRatio: uniqueRatio,
    transcriptMaxRepeatedTokenRun: maxRun,
    transcriptDominantTokenRatio: dominantRatio,
    transcriptRepeatedPhraseDetected: phraseLoop !== null,
    transcriptUnexpectedScriptDetected: unexpectedScript,
    transcriptAudioSpeechMismatchDetected: audioMismatch,
  };
}
