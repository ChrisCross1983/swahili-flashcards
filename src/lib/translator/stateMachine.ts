import type {
  TranslationDirection,
  TranslationDiagnostics,
  TranslationEntry,
  TranslationMode,
  TranslationRequestDirection,
  TranslatorStatus,
} from "@/lib/translator/types";
import type {
  TranslatorFailureCategory,
  TranslatorHealthStatus,
} from "@/lib/translator/reliability";

export const TRANSLATION_DIRECTIONS = {
  swToDe: { sourceLanguage: "sw", targetLanguage: "de" },
  deToSw: { sourceLanguage: "de", targetLanguage: "sw" },
} as const satisfies Record<string, TranslationDirection>;

export const TRANSLATION_MODES = {
  auto: "auto",
  deToSw: "de-to-sw",
  swToDe: "sw-to-de",
} as const satisfies Record<string, TranslationMode>;

export function getTranslationRequestDirection(
  mode: TranslationMode,
): TranslationRequestDirection {
  if (mode === "auto") {
    return { sourceLanguage: "auto", targetLanguage: "auto" };
  }
  return mode === "de-to-sw"
    ? TRANSLATION_DIRECTIONS.deToSw
    : TRANSLATION_DIRECTIONS.swToDe;
}

export type TranslatorState = {
  status: TranslatorStatus;
  mode: TranslationMode;
  autoPlay: boolean;
  entries: TranslationEntry[];
  activePlaybackEntryId: string | null;
  errorMessage: string | null;
  failureCategory: TranslatorFailureCategory | null;
  healthStatus: TranslatorHealthStatus;
};

export type TranslatorEvent =
  | { type: "SET_MODE"; mode: TranslationMode }
  | { type: "TOGGLE_AUTO_PLAY" }
  | { type: "OPEN_MICROPHONE" }
  | { type: "START_RECORDING" }
  | { type: "DISCARD_RECORDING" }
  | {
      type: "RECORDING_FAILED";
      message: string;
      category?: TranslatorFailureCategory;
      healthStatus?: TranslatorHealthStatus;
      authRequired?: boolean;
    }
  | { type: "STOP_AND_TRANSLATE" }
  | { type: "RETRY_PENDING_AUDIO" }
  | {
      type: "PROCESSING_SUCCEEDED";
      shouldAutoplay?: boolean;
      entry: TranslationEntry;
      healthStatus?: TranslatorHealthStatus;
      notice?: string | null;
      noticeCategory?: TranslatorFailureCategory | null;
    }
  | {
      type: "UPDATE_ENTRY_DIAGNOSTICS";
      entryId: string;
      diagnostics: Partial<TranslationDiagnostics>;
    }
  | {
      type: "PROCESSING_FAILED";
      message: string;
      category?: TranslatorFailureCategory;
      healthStatus?: TranslatorHealthStatus;
      authRequired?: boolean;
    }
  | {
      type: "SET_HEALTH";
      healthStatus: TranslatorHealthStatus;
      message?: string | null;
      category?: TranslatorFailureCategory | null;
    }
  | { type: "START_PLAYBACK"; entryId: string }
  | { type: "PLAYBACK_STARTED" }
  | { type: "PAUSE_PLAYBACK" }
  | { type: "PLAYBACK_FINISHED" }
  | { type: "RESET_ERROR" }
  | { type: "CLEAR_HISTORY" };

export const initialTranslatorState: TranslatorState = {
  status: "idle",
  mode: TRANSLATION_MODES.auto,
  autoPlay: false,
  entries: [],
  activePlaybackEntryId: null,
  errorMessage: null,
  failureCategory: null,
  healthStatus: "healthy",
};

export function translatorReducer(
  state: TranslatorState,
  event: TranslatorEvent,
): TranslatorState {
  switch (event.type) {
    case "SET_MODE":
      if (state.status !== "idle" || state.mode === event.mode) {
        return state;
      }
      return { ...state, mode: event.mode };

    case "TOGGLE_AUTO_PLAY":
      if (state.status !== "idle") return state;
      return { ...state, autoPlay: !state.autoPlay };

    case "OPEN_MICROPHONE":
      if (state.status !== "idle") return state;
      return { ...state, status: "starting" };

    case "DISCARD_RECORDING":
      if (state.status !== "starting" && state.status !== "recording" && state.status !== "processing") {
        return state;
      }
      return { ...state, status: "idle" };

    case "START_RECORDING":
      if (state.status !== "idle" && state.status !== "starting") return state;
      return {
        ...state,
        status: "recording",
        errorMessage: null,
        failureCategory: null,
        healthStatus: state.healthStatus === "auth_required"
          ? "auth_required"
          : "healthy",
      };

    case "RECORDING_FAILED":
      if (state.status !== "idle" && state.status !== "starting" && state.status !== "recording") return state;
      return {
        ...state,
        status: event.authRequired ? "error" : "idle",
        errorMessage: event.message,
        failureCategory: event.category ?? "RECORDER",
        healthStatus: event.healthStatus ?? "healthy",
      };

    case "STOP_AND_TRANSLATE":
      if (state.status !== "recording") return state;
      return { ...state, status: "processing" };

    case "RETRY_PENDING_AUDIO":
      if (state.status !== "idle" && state.status !== "error") return state;
      return {
        ...state,
        status: "processing",
        errorMessage: null,
        failureCategory: null,
      };

    case "PROCESSING_SUCCEEDED": {
      if (state.status !== "processing") return state;
      const shouldAutoplay = event.shouldAutoplay ?? state.autoPlay;
      return {
        ...state,
        status: shouldAutoplay ? "preparing" : "idle",
        entries: [event.entry, ...state.entries],
        activePlaybackEntryId: shouldAutoplay ? event.entry.id : null,
        errorMessage: event.notice ?? null,
        failureCategory: event.noticeCategory ?? null,
        healthStatus: event.healthStatus ?? "healthy",
      };

    }

    case "PROCESSING_FAILED":
      if (state.status !== "processing") return state;
      return {
        ...state,
        status: event.authRequired ? "error" : "idle",
        activePlaybackEntryId: null,
        errorMessage: event.message,
        failureCategory: event.category ?? "UNKNOWN",
        healthStatus: event.healthStatus ?? "healthy",
      };

    case "SET_HEALTH":
      return {
        ...state,
        healthStatus: event.healthStatus,
        errorMessage: event.message === undefined
          ? state.errorMessage
          : event.message,
        failureCategory: event.category === undefined
          ? state.failureCategory
          : event.category,
      };

    case "UPDATE_ENTRY_DIAGNOSTICS":
      if (!state.entries.some((entry) => entry.id === event.entryId)) {
        return state;
      }
      return {
        ...state,
        entries: state.entries.map((entry) =>
          entry.id === event.entryId
            ? {
                ...entry,
                diagnostics: {
                  ...entry.diagnostics,
                  ...event.diagnostics,
                } as TranslationDiagnostics,
              }
            : entry,
        ),
      };

    case "START_PLAYBACK":
      if (
        state.status !== "idle" ||
        !state.entries.some((entry) => entry.id === event.entryId)
      ) {
        return state;
      }
      return {
        ...state,
        status: "preparing",
        activePlaybackEntryId: event.entryId,
      };

    case "PLAYBACK_STARTED":
      if (state.status !== "preparing" && state.status !== "paused") return state;
      return { ...state, status: "playing" };

    case "PAUSE_PLAYBACK":
      if (state.status !== "playing") return state;
      return { ...state, status: "paused" };

    case "PLAYBACK_FINISHED":
      if (
        state.status !== "preparing" &&
        state.status !== "playing" &&
        state.status !== "paused"
      ) return state;
      return { ...state, status: "idle", activePlaybackEntryId: null };

    case "RESET_ERROR":
      if (state.status !== "error") return state;
      return {
        ...state,
        status: "idle",
        errorMessage: null,
        failureCategory: null,
        healthStatus: "healthy",
      };

    case "CLEAR_HISTORY":
      if (state.status !== "idle" || state.entries.length === 0) return state;
      return { ...state, entries: [] };

    default:
      return state;
  }
}
