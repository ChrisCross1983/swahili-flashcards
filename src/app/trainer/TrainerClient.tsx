"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { initFeedbackSounds } from "@/lib/audio/sounds";
import FullScreenSheet from "@/components/FullScreenSheet";
import CompactOverlay from "@/components/CompactOverlay";
import ConfirmDialog from "@/components/ConfirmDialog";
import {
    formatDays,
    getIntervalDays,
    getDisplayLevel,
    getNextLevelOnWrong,
    MAX_LEVEL,
} from "@/lib/leitner";
import {
    fetchLeitnerStats,
    fetchSetupCounts,
} from "@/lib/trainer/api";
import type { CardType, LeitnerStats, SetupCounts } from "@/lib/trainer/types";
import { readGerman, readGermanExample, readSwahili, readSwahiliExample, resolveCardId } from "@/lib/trainer/utils";
import TrainerStatus from "@/components/trainer/TrainerStatus";
import TrainerCard from "@/components/trainer/TrainerCard";
import TrainerLearningFeature from "@/components/trainer/TrainerLearningFeature";
import TrainerVocabExtras from "@/components/trainer/TrainerVocabExtras";
import TrainerLeitnerInfo from "@/components/trainer/TrainerLeitnerInfo";
import { SentenceFeatureIcon } from "@/components/trainer/SentenceFormDisclosure";
import TrainerControls from "@/components/trainer/TrainerControls";
import ModeSwitch from "@/components/trainer/ModeSwitch";
import AiCoachPanel from "@/components/trainer/AiCoachPanel";
import LearningHelpPanel from "@/components/trainer/LearningHelpPanel";
import TrainerDashboard from "@/components/trainer/TrainerDashboard";
import TrainerSetupView from "@/components/trainer/TrainerSetupView";
import TrainerCardFormSheet, { type TrainerCardFormSheetHandle } from "@/components/trainer/TrainerCardFormSheet";
import TrainerCardLibrarySheet from "@/components/trainer/TrainerCardLibrarySheet";
import TrainerSessionSummary, { buildTrainerSessionSummaryViewModel } from "@/components/trainer/TrainerSessionSummary";
import TrainerSessionTransition from "@/components/trainer/TrainerSessionTransition";
import { readTrainerIntroSoundPreference, startTrainerIntroRoar, stopTrainerIntroRoar, writeTrainerIntroSoundPreference } from "@/lib/trainer/introAudio";
import { getTrainerSessionIntroDelay, TRAINER_LION_MOUTH_OPEN_MS, userPrefersReducedMotion } from "@/lib/trainer/sessionIntro";
import { materialLabel, visibleBadgeSummary, type TrainingMaterial } from "@/lib/trainer/setup";
import { useTrainerSetup, type QuickStartPreset } from "@/lib/trainer/useTrainerSetup";
import { useTrainerSession } from "@/lib/trainer/useTrainerSession";
import { patchResumeSnapshotCard, readResumeSnapshot } from "@/lib/trainer/resume";
import GroupBadge from "@/components/groups/GroupBadge";
import CompactGroupPicker from "@/components/groups/CompactGroupPicker";
import ManageGroupsSheet from "@/components/groups/ManageGroupsSheet";
import DuplicateReviewSheet from "@/components/cards/DuplicateReviewSheet";
import { assignCardsToGroup, fetchGroups, removeCardFromGroup } from "@/lib/groups/api";
import type { Group } from "@/lib/groups/types";
import { updateLibraryNoteStatus, useTrainerCardLibrary, type TrainerLibraryCard } from "@/lib/trainer/useTrainerCardLibrary";
import { getTrainerCopy } from "@/lib/trainer/trainerCopy";
import { formatTrainerDueDate, formatTrainerDueStatus } from "@/lib/trainer/trainerDueDate";
import { useTrainerChatContext } from "@/lib/trainer/useTrainerChatContext";
import { useCardMediaUrls, type CardMediaReference } from "@/lib/trainer/useCardMediaUrls";

const LEGACY_KEY_NAME = "ramona_owner_key";

type Props = {
    ownerKey: string;
    userEmail: string | null;
    cardType?: CardType;
    initialSetupCounts?: SetupCounts | null;
    initialSetupCountsState?: "ready" | "error";
};

const DEBUG_LEITNER = process.env.NEXT_PUBLIC_DEBUG_LEITNER === "1";
const DEBUG_AUDIO_PERF = process.env.NODE_ENV === "development";

type AudioPerfEventName =
    | "card-change"
    | "card-visible"
    | "audio-element-created"
    | "load-called"
    | "loadstart"
    | "loadedmetadata"
    | "loadeddata"
    | "canplay"
    | "canplaythrough"
    | "reveal-click"
    | "manual-play-click"
    | "play-called"
    | "playing"
    | "waiting"
    | "stalled"
    | "error"
    | "ended";

type AudioPerfEvent = {
    name: AudioPerfEventName;
    at: number;
    detail?: Record<string, unknown>;
};

type AudioPerfTrace = {
    key: string;
    label: string;
    path: string;
    visibleAt: number | null;
    events: AudioPerfEvent[];
};

type PreparedCardAudio = {
    key: string;
    path: string;
    url: string;
    audio: HTMLAudioElement;
};

type CardAudioSource = {
    audio_path?: string | null;
    cardId?: string | number | null;
    card_id?: string | number | null;
    id?: string | number | null;
    swahili?: string | null;
    swahili_text?: string | null;
    sw?: string | null;
    german?: string | null;
    german_text?: string | null;
    de?: string | null;
    image_path?: string | null;
    imagePath?: string | null;
    image?: string | null;
};

function toCardMediaReference(card: CardAudioSource | null | undefined): CardMediaReference {
    return {
        id: card?.cardId ?? card?.card_id ?? card?.id ?? null,
        imagePath: card?.image_path ?? card?.imagePath ?? card?.image ?? null,
        audioPath: card?.audio_path ?? null,
    };
}

function getCardAudioPath(card: CardAudioSource | null | undefined) {
    return typeof card?.audio_path === "string" && card.audio_path.trim().length > 0
        ? card.audio_path
        : null;
}

function getCardAudioKey(card: CardAudioSource | null | undefined) {
    const path = getCardAudioPath(card);
    if (!path) return null;
    const rawId = card?.cardId ?? card?.card_id ?? card?.id ?? "card";
    return `${String(rawId)}:${path}`;
}

function resetAudioElement(audio: HTMLAudioElement | null | undefined) {
    if (!audio) return;
    audio.pause();
    try {
        audio.currentTime = 0;
    } catch {
        // Some browsers reject seeking before metadata exists; pausing is still enough to prevent playback.
    }
}

function audioPerfNow() {
    return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function getCardAudioLabel(card: CardAudioSource | null | undefined) {
    const label =
        card?.swahili ??
        card?.swahili_text ??
        card?.sw ??
        card?.german ??
        card?.german_text ??
        card?.de ??
        card?.cardId ??
        card?.card_id ??
        card?.id ??
        "unknown";
    return String(label).slice(0, 80);
}

function getReadyStateLabel(value: number) {
    if (value === 0) return "HAVE_NOTHING";
    if (value === 1) return "HAVE_METADATA";
    if (value === 2) return "HAVE_CURRENT_DATA";
    if (value === 3) return "HAVE_FUTURE_DATA";
    if (value === 4) return "HAVE_ENOUGH_DATA";
    return "UNKNOWN";
}

function getNetworkStateLabel(value: number) {
    if (value === 0) return "NETWORK_EMPTY";
    if (value === 1) return "NETWORK_IDLE";
    if (value === 2) return "NETWORK_LOADING";
    if (value === 3) return "NETWORK_NO_SOURCE";
    return "UNKNOWN";
}

function sanitizeAudioSrc(src: string) {
    return src ? "<signed-card-audio>" : "";
}

function getBufferedSummary(audio: HTMLAudioElement) {
    const bufferedLength = audio.buffered.length;
    let firstBufferedEnd: number | null = null;
    if (bufferedLength > 0) {
        try {
            firstBufferedEnd = audio.buffered.end(0);
        } catch {
            firstBufferedEnd = null;
        }
    }

    return { bufferedLength, firstBufferedEnd };
}

function getAudioSnapshot(audio: HTMLAudioElement, source: "prepared" | "created-during-play") {
    const buffered = getBufferedSummary(audio);
    return {
        source,
        readyState: `${audio.readyState} ${getReadyStateLabel(audio.readyState)}`,
        networkState: `${audio.networkState} ${getNetworkStateLabel(audio.networkState)}`,
        currentSrc: sanitizeAudioSrc(audio.currentSrc || audio.src),
        duration: Number.isFinite(audio.duration) ? audio.duration : null,
        currentTime: Number.isFinite(audio.currentTime) ? audio.currentTime : null,
        bufferedLength: buffered.bufferedLength,
        firstBufferedEnd: buffered.firstBufferedEnd,
    };
}

export default function TrainerClient({ ownerKey, userEmail, cardType = "vocab", initialSetupCounts, initialSetupCountsState }: Props) {
    // Route-level orchestrator: setup, session, card form, and library domains own their detailed state behind focused boundaries.
    const {
        isSentenceTrainer,
        trainerTitle,
        createLabel,
        createHint,
        cardsLabel,
        cardsCountLabel,
        cardItemLabel,
        editTitle,
        createTitle,
        saveCardLabel,
    } = getTrainerCopy(cardType);
    const [status, setStatus] = useState("");
    const [cardsLoadState, setCardsLoadState] = useState<"idle" | "loading" | "loaded" | "error">("idle");
    const [cardsLoadError, setCardsLoadError] = useState<string | null>(null);
    const cardLibrary = useTrainerCardLibrary({ itemLabel: cardItemLabel });
    const {
        cards,
        setCards,
        applyServerPage,
        groupFilter: libraryGroupFilter,
        mediaFilter: libraryMediaFilter,
        searchQuery: librarySearchQuery,
        sortOrder: librarySortOrder,
    } = cardLibrary;
    const mediaCache = useCardMediaUrls();
    const { resolveCardMediaUrls, getCardMediaUrl, invalidateCardMediaUrl } = mediaCache;
    const [openLearn, setOpenLearn] = useState(false);
    const [openCards, setOpenCards] = useState(false);
    const detailOriginRef = useRef<{ card: TrainerLibraryCard; note: string | null } | null>(null);
    const [returnToDetail, setReturnToDetail] = useState<{ card: TrainerLibraryCard; note: string | null } | null>(null);
    const [learnMode, setLearnMode] = useState<"LEITNER_TODAY" | "DRILL" | null>(null);
    const [trainingMaterial, setTrainingMaterial] = useState<TrainingMaterial>({ kind: "ALL" });
    const [repairDrillActive, setRepairDrillActive] = useState(false);
    const [directStartPreparing, setDirectStartPreparing] = useState(false);
    const [introSoundEnabled, setIntroSoundEnabled] = useState(true);
    const [openDirectionChange, setOpenDirectionChange] = useState(false);
    const [directionMode, setDirectionMode] = useState<"DE_TO_SW" | "SW_TO_DE" | "RANDOM" | null>("RANDOM");
    const [legacyKey, setLegacyKey] = useState<string | null>(null);
    const [showMigrate, setShowMigrate] = useState(false);
    const [migrateStatus, setMigrateStatus] = useState<string | null>(null);
    const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
    const [setupCounts, setSetupCounts] = useState<SetupCounts>(initialSetupCounts ?? {
        todayDue: 0,
        totalCards: 0,
        lastMissedCount: 0,
    });
    const [setupCountsLoading, setSetupCountsLoading] = useState(false);
    const [setupCountsState, setSetupCountsState] = useState<"pending" | "ready" | "error">(initialSetupCountsState ?? "pending");
    const setupCountsRequestIdRef = useRef(0);
    const [groups, setGroups] = useState<Group[]>([]);
    const [groupsLoadState, setGroupsLoadState] = useState<"idle" | "loading" | "loaded" | "error">("idle");
    const [manageGroupsOpen, setManageGroupsOpen] = useState(false);
    const [cardGroupsEditorOpen, setCardGroupsEditorOpen] = useState(false);
    const [cardGroupsDraft, setCardGroupsDraft] = useState<string[]>([]);
    const [cardGroupsCardId, setCardGroupsCardId] = useState<string | null>(null);
    const [cardGroupsStatus, setCardGroupsStatus] = useState<string | null>(null);
    const [savingCardGroups, setSavingCardGroups] = useState(false);
    const [notesSheetOpen, setNotesSheetOpen] = useState(false);
    const [cardNoteCardId, setCardNoteCardId] = useState<string | null>(null);
    const [cardNoteDraft, setCardNoteDraft] = useState({ mainNotes: "" });
    const [cardNoteLoading, setCardNoteLoading] = useState(false);
    const [cardNoteLoadFailed, setCardNoteLoadFailed] = useState(false);
    const [cardNoteSaving, setCardNoteSaving] = useState(false);
    const [cardNoteSaveState, setCardNoteSaveState] = useState<string | null>(null);
    const [notePresenceByCard, setNotePresenceByCard] = useState<Record<string, boolean>>({});
    const [noteRemoveConfirmOpen, setNoteRemoveConfirmOpen] = useState(false);

    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const [mode, setMode] = useState<"leitner" | "ai">("leitner");
    const typeQuery = `type=${encodeURIComponent(cardType)}`;
    const withTypeParam = (url: string) =>
        url.includes("?") ? `${url}&${typeQuery}` : `${url}?${typeQuery}`;

    useEffect(() => {
        const queryMode = searchParams.get("mode");
        setMode(queryMode === "ai" ? "ai" : "leitner");
    }, [searchParams]);

    const handleModeChange = useCallback((nextMode: "leitner" | "ai") => {
        setMode(nextMode);
        const params = new URLSearchParams(searchParams.toString());

        if (nextMode === "ai") {
            params.set("mode", "ai");
        } else {
            params.delete("mode");
        }

        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname);
    }, [pathname, router, searchParams]);

    const [leitnerStats, setLeitnerStats] = useState<LeitnerStats | null>(null);

    const [isRecording, setIsRecording] = useState(false);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioRemoveLockRef = useRef(false);
    const imageRemoveLockRef = useRef(false);
    const chunksRef = useRef<BlobPart[]>([]);
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const preparedCardAudioRef = useRef<Map<string, PreparedCardAudio>>(new Map());
    const audioPerfTracesRef = useRef<Map<string, AudioPerfTrace>>(new Map());
    const previousVisibleAudioKeyRef = useRef<string | null>(null);
    const playbackTokenRef = useRef(0);
    const cardFormRef = useRef<TrainerCardFormSheetHandle | null>(null);
    const loopGuardRef = useRef<{ cardId: string | null; streak: number }>({ cardId: null, streak: 0 });
    const directStartCancelledRef = useRef(false);
    const sessionIntroStartRef = useRef(false);
    const introAudioRef = useRef<ReturnType<typeof startTrainerIntroRoar>>(null);
    const directionRef = useRef<HTMLDivElement | null>(null);
    const materialRef = useRef<HTMLDivElement | null>(null);
    const savedCardNoteRef = useRef("");
    const initialCountsLoadRef = useRef(initialSetupCountsState !== undefined);
    const resumeAttemptedRef = useRef(false);
    const groupsRequestRef = useRef<Promise<Group[]> | null>(null);
    const [entryQuickStartPreset, setEntryQuickStartPreset] = useState<QuickStartPreset | null>(null);
    const [allPresetFilteredCount, setAllPresetFilteredCount] = useState<number | null>(null);

    const stopAnyAudio = useCallback(() => {
        playbackTokenRef.current += 1;

        const audioElements = new Set<HTMLAudioElement>();
        if (audioElRef.current) audioElements.add(audioElRef.current);
        for (const entry of preparedCardAudioRef.current.values()) {
            audioElements.add(entry.audio);
        }

        audioElements.forEach(resetAudioElement);
        audioElRef.current = null;
    }, []);

    const stopIntroAudio = useCallback(() => {
        stopTrainerIntroRoar(introAudioRef.current);
        introAudioRef.current = null;
    }, []);

    const setIntroSoundPreference = useCallback((enabled: boolean) => {
        setIntroSoundEnabled(enabled);
        writeTrainerIntroSoundPreference(enabled);
        if (!enabled) stopIntroAudio();
    }, [stopIntroAudio]);

    useEffect(() => {
        setIntroSoundEnabled(readTrainerIntroSoundPreference());
        return () => stopIntroAudio();
    }, [stopIntroAudio]);

    const ensureAudioPerfTrace = useCallback((card: CardAudioSource | null | undefined, key: string, path: string) => {
        let trace = audioPerfTracesRef.current.get(key);
        if (!trace) {
            trace = {
                key,
                label: getCardAudioLabel(card),
                path,
                visibleAt: null,
                events: [],
            };
            audioPerfTracesRef.current.set(key, trace);
        }
        return trace;
    }, []);

    const printAudioPerfTimeline = useCallback((trace: AudioPerfTrace, reason: string) => {
        if (!DEBUG_AUDIO_PERF || trace.visibleAt == null) return;

        const reveal = trace.events.find((event) => event.name === "reveal-click");
        const playCalled = trace.events.find((event) => event.name === "play-called");
        const playing = trace.events.find((event) => event.name === "playing");
        const revealToPlaying = reveal && playing ? Math.round(playing.at - reveal.at) : null;
        const playCalledToPlaying = playCalled && playing ? Math.round(playing.at - playCalled.at) : null;

        console.info("[AUDIO PERF] timeline", {
            card: trace.label,
            reason,
            revealToPlayingMs: revealToPlaying,
            playCalledToPlayingMs: playCalledToPlaying,
        });
        console.table(trace.events.map((event) => ({
            event: event.name,
            t: `${Math.round(event.at - (trace.visibleAt ?? event.at))}ms`,
            detail: event.detail ? JSON.stringify(event.detail) : "",
        })));
    }, []);

    const recordAudioPerfEvent = useCallback((
        trace: AudioPerfTrace | null | undefined,
        name: AudioPerfEventName,
        detail?: Record<string, unknown>,
    ) => {
        if (!DEBUG_AUDIO_PERF || !trace) return;

        const event: AudioPerfEvent = { name, at: audioPerfNow(), detail };
        trace.events.push(event);

        if (trace.visibleAt != null) {
            console.info(
                `[AUDIO PERF] card=${trace.label} ${name} +${Math.round(event.at - trace.visibleAt)}ms`,
                detail ?? ""
            );
        }

        if (name === "playing" || name === "error" || name === "stalled") {
            printAudioPerfTimeline(trace, name);
        }
    }, [printAudioPerfTimeline]);

    const attachAudioPerfListeners = useCallback((audio: HTMLAudioElement, key: string) => {
        if (!DEBUG_AUDIO_PERF) return;

        const events: Array<Exclude<AudioPerfEventName, "card-change" | "card-visible" | "audio-element-created" | "load-called" | "reveal-click" | "manual-play-click" | "play-called">> = [
            "loadstart",
            "loadedmetadata",
            "loadeddata",
            "canplay",
            "canplaythrough",
            "playing",
            "waiting",
            "stalled",
            "error",
            "ended",
        ];

        for (const eventName of events) {
            audio.addEventListener(eventName, () => {
                const trace = audioPerfTracesRef.current.get(key);
                const detail = eventName === "error"
                    ? {
                        code: audio.error?.code ?? null,
                        message: audio.error?.message ?? null,
                        readyState: `${audio.readyState} ${getReadyStateLabel(audio.readyState)}`,
                        networkState: `${audio.networkState} ${getNetworkStateLabel(audio.networkState)}`,
                    }
                    : {
                        readyState: `${audio.readyState} ${getReadyStateLabel(audio.readyState)}`,
                        networkState: `${audio.networkState} ${getNetworkStateLabel(audio.networkState)}`,
                    };
                recordAudioPerfEvent(trace, eventName, detail);
            });
        }
    }, [recordAudioPerfEvent]);

    const prepareCardAudio = useCallback((card: CardAudioSource | null | undefined): PreparedCardAudio | null => {
        const path = getCardAudioPath(card);
        const key = getCardAudioKey(card);
        const url = getCardMediaUrl(toCardMediaReference(card))?.audioUrl;
        if (!path || !key || !url || typeof Audio === "undefined") return null;

        const trace = ensureAudioPerfTrace(card, key, path);
        const existing = preparedCardAudioRef.current.get(key);
        if (existing?.url === url) return existing;
        if (existing) resetAudioElement(existing.audio);

        const audio = new Audio(url);
        audio.preload = "auto";
        attachAudioPerfListeners(audio, key);
        recordAudioPerfEvent(trace, "audio-element-created", {
            preload: audio.preload,
            src: sanitizeAudioSrc(audio.src),
        });
        try {
            recordAudioPerfEvent(trace, "load-called", {
                readyState: `${audio.readyState} ${getReadyStateLabel(audio.readyState)}`,
                networkState: `${audio.networkState} ${getNetworkStateLabel(audio.networkState)}`,
            });
            audio.load();
        } catch {
            // Loading can fail transiently; play() will still surface a rejected promise that we intentionally ignore.
        }

        const prepared = { key, path, url, audio };
        preparedCardAudioRef.current.set(key, prepared);
        return prepared;
    }, [attachAudioPerfListeners, ensureAudioPerfTrace, getCardMediaUrl, recordAudioPerfEvent]);

    const playCardAudioIfExists = useCallback((card: CardAudioSource | null | undefined, trigger: "reveal" | "manual" = "manual") => {
        const key = getCardAudioKey(card);
        const wasPrepared = key ? preparedCardAudioRef.current.has(key) : false;
        const prepared = prepareCardAudio(card);
        if (!prepared) return null;
        const trace = audioPerfTracesRef.current.get(prepared.key);
        const eventName = trigger === "reveal" ? "reveal-click" : "manual-play-click";

        recordAudioPerfEvent(trace, eventName, {
            ...getAudioSnapshot(prepared.audio, wasPrepared ? "prepared" : "created-during-play"),
            hadCanPlay: Boolean(trace?.events.some((event) => event.name === "canplay")),
            hadCanPlaythrough: Boolean(trace?.events.some((event) => event.name === "canplaythrough")),
        });
        if (trigger === "reveal" && trace) {
            printAudioPerfTimeline(trace, "reveal");
        }

        stopAnyAudio();
        const token = playbackTokenRef.current + 1;
        playbackTokenRef.current = token;
        audioElRef.current = prepared.audio;

        try {
            prepared.audio.currentTime = 0;
        } catch {
            // If metadata is not ready yet, starting from the current buffered position is preferable to delaying play().
        }

        recordAudioPerfEvent(trace, "play-called", {
            readyState: `${prepared.audio.readyState} ${getReadyStateLabel(prepared.audio.readyState)}`,
            networkState: `${prepared.audio.networkState} ${getNetworkStateLabel(prepared.audio.networkState)}`,
        });
        void prepared.audio.play()
            .then(() => {
                if (playbackTokenRef.current !== token || audioElRef.current !== prepared.audio) {
                    resetAudioElement(prepared.audio);
                }
            })
            .catch(() => {
                if (playbackTokenRef.current === token && audioElRef.current === prepared.audio) {
                    audioElRef.current = null;
                }
            });
        return prepared.audio;
    }, [prepareCardAudio, printAudioPerfTimeline, recordAudioPerfEvent, stopAnyAudio]);

    function triggerSetupHighlight(target: "DIRECTION" | "MATERIAL") {
        const targetRef =
            target === "DIRECTION"
                ? directionRef
                : materialRef;

        targetRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    useEffect(() => {
        const k = localStorage.getItem(LEGACY_KEY_NAME);
        if (k && k !== ownerKey) {
            setLegacyKey(k);
            setShowMigrate(true);
        }
    }, [ownerKey]);

    useEffect(() => {
        initFeedbackSounds();
    }, []);

    const activeTrainerGroupName = useMemo(
        () => trainingMaterial.kind === "GROUP"
            ? groups.find((group) => group.id === trainingMaterial.groupId)?.name ?? null
            : null,
        [groups, trainingMaterial]
    );

    const refreshSetupCounts = useCallback(async () => {
        const requestId = ++setupCountsRequestIdRef.current;
        setSetupCountsLoading(true);

        try {
            const counts = await fetchSetupCounts(cardType);
            if (requestId !== setupCountsRequestIdRef.current) return;
            setSetupCounts(counts);
            setSetupCountsState("ready");
        } catch {
            if (requestId !== setupCountsRequestIdRef.current) return;
            setSetupCountsState((previous) => previous === "ready" ? "ready" : "error");
        } finally {
            if (requestId === setupCountsRequestIdRef.current) {
                setSetupCountsLoading(false);
            }
        }
    }, [cardType]);

    const ensureGroups = useCallback(async (): Promise<Group[]> => {
        if (groupsLoadState === "loaded") return groups;
        if (groupsRequestRef.current) return groupsRequestRef.current;

        setGroupsLoadState("loading");
        const request = fetchGroups(cardType)
            .then((nextGroups) => {
                setGroups(nextGroups);
                setGroupsLoadState("loaded");
                return nextGroups;
            })
            .catch(() => {
                setGroups([]);
                setGroupsLoadState("error");
                return [];
            })
            .finally(() => {
                groupsRequestRef.current = null;
            });
        groupsRequestRef.current = request;
        return request;
    }, [cardType, groups, groupsLoadState]);

    const {
        todayItems,
        setTodayItems,
        currentIndex,
        setCurrentIndex,
        reveal,
        setReveal,
        direction,
        setDirection,
        sessionCorrect,
        sessionWrongIds,
        sessionWrongItems,
        answeredCardIds,
        sessionTotal,
        showSummary,
        setShowSummary,
        endedEarly,
        setEndedEarly,
        learnStarted,
        setLearnStarted,
        learnDone,
        setLearnDone,
        lastMissedEmpty,
        learnLoadError,
        gradingInFlight,
        startLearningSession,
        resumeActiveSession,
        revealCard,
        gradeCurrent,
        endSessionEarly: endTrainerSessionEarly,
        resetSessionTracking,
        startDrillWithItems,
        applyDeletedCards: applyDeletedCardsToSession,
    } = useTrainerSession({
        ownerKey,
        cardType,
        learnMode,
        setLearnMode,
        trainingMaterial,
        setTrainingMaterial,
        directionMode,
        setDirectionMode,
        refreshSetupCounts,
        loadLeitnerStats,
        playCardAudioIfExists,
        isRecording,
        stopRecording,
        stopAnyAudio,
        onStatus: setStatus,
        onSetupCountsPatch: (patch) => {
            setupCountsRequestIdRef.current += 1;
            setSetupCountsLoading(false);
            setSetupCounts((prev) => ({ ...prev, ...patch }));
        },
        onLastMissedRemoved: () => {
            setupCountsRequestIdRef.current += 1;
            setSetupCountsLoading(false);
            setSetupCounts((prev) => ({
                ...prev,
                lastMissedCount: Math.max(0, prev.lastMissedCount - 1),
            }));
        },
        onValidationHighlight: triggerSetupHighlight,
        onDebugSessionReset: () => {
            loopGuardRef.current = { cardId: null, streak: 0 };
            setExitConfirmOpen(false);
        },
    });

    useEffect(() => {
        if (resumeAttemptedRef.current) return;
        resumeAttemptedRef.current = true;
        let attempting = false;
        const attempt = () => {
            if (attempting || !readResumeSnapshot(ownerKey, cardType)) return;
            attempting = true;
            setOpenLearn(true);
            setDirectStartPreparing(true);
            void resumeActiveSession().then((restored) => {
                setDirectStartPreparing(false);
                if (!restored) setOpenLearn(false);
            }).finally(() => { attempting = false; });
        };
        attempt();
        // Run once for this owner and trainer type on mount.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ownerKey, cardType]);

    const resumeSessionRef = useRef(resumeActiveSession);
    useEffect(() => { resumeSessionRef.current = resumeActiveSession; }, [resumeActiveSession]);
    useEffect(() => {
        const retryResume = () => {
            if (!learnStarted && readResumeSnapshot(ownerKey, cardType)) {
                setOpenLearn(true);
                setDirectStartPreparing(true);
                void resumeSessionRef.current().then((restored) => {
                    setDirectStartPreparing(false);
                    if (!restored) setOpenLearn(false);
                });
            }
        };
        window.addEventListener("online", retryResume);
        return () => window.removeEventListener("online", retryResume);
    }, [ownerKey, cardType, learnStarted]);

    useEffect(() => {
        if (!openLearn || directStartPreparing || learnStarted) return;
        void refreshSetupCounts();
    }, [openLearn, directStartPreparing, learnStarted, refreshSetupCounts]);

    useEffect(() => {
        if (!DEBUG_LEITNER) return;
        console.log("[LEITNER] queue changed", {
            len: todayItems.length,
            head: resolveCardId(todayItems[0]),
            ids: todayItems.map((card: any) => resolveCardId(card)).slice(0, 20),
        });
    }, [todayItems]);

    useEffect(() => {
        if (initialCountsLoadRef.current) return;
        initialCountsLoadRef.current = true;
        void refreshSetupCounts();
    }, [refreshSetupCounts]);

    useEffect(() => {
        if (!openLearn) return;
        if (directStartPreparing || learnStarted) return;
        if (learnMode) return;
        setLearnMode(setupCounts.todayDue > 0 ? "LEITNER_TODAY" : "DRILL");
    }, [directStartPreparing, learnMode, learnStarted, openLearn, setupCounts.todayDue]);

    useEffect(() => {
        setNotesSheetOpen(false);
    }, [currentIndex, reveal]);

    async function startRecording() {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

        const candidates = [
            "audio/mp4",
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/ogg;codecs=opus",
            "audio/ogg",
        ];
        const mimeType = candidates.find((t) => (window as any).MediaRecorder?.isTypeSupported?.(t)) ?? "";

        const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
        mediaRecorderRef.current = recorder;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
            stream.getTracks().forEach((t) => t.stop());

            const rawType = recorder.mimeType || "audio/mp4";
            const baseType = rawType.split(";")[0];
            const blob = new Blob(chunksRef.current, { type: baseType });

            const card = todayItems[currentIndex];
            if (!card) return;

            const resolvedCardId = String(card.cardId ?? card.id ?? "").trim();
            if (!resolvedCardId) {
                console.error("No card id found in current item", card);
                return;
            }

            const fd = new FormData();
            fd.append("file", new File([blob], "recording", { type: blob.type }));
            fd.append("cardId", resolvedCardId);

            const res = await fetch("/api/upload-audio", { method: "POST", body: fd });
            const json = await res.json();

            if (!res.ok) {
                console.error(json?.error || "Upload failed");
                return;
            }

            const updated = { ...card, audio_path: json.audio_path };
            const copy = [...todayItems];
            copy[currentIndex] = updated;
            setTodayItems(copy);
            setStatus("Audio gespeichert ✅");
        };

        recorder.start();
        setIsRecording(true);
    }

    function stopRecording() {
        const r = mediaRecorderRef.current;
        if (!r) return;
        r.stop();
        setIsRecording(false);
    }

    const loadCards = useCallback(async (q?: string, opts?: { silent?: boolean; append?: boolean; offset?: number }) => {
        const silent = opts?.silent ?? false;

        if (!silent) setStatus("Lade Karten...");
        setCardsLoadState("loading");
        setCardsLoadError(null);

        try {
            const searchParams = new URLSearchParams({
                type: cardType,
                limit: "50",
                offset: String(opts?.offset ?? 0),
                sort: librarySortOrder,
                media: libraryMediaFilter,
            });
            const query = q ?? librarySearchQuery;
            if (query.trim().length > 0) {
                searchParams.set("q", query);
            }
            if (libraryGroupFilter.length > 0) searchParams.set("groupIds", libraryGroupFilter.join(","));
            const url = `/api/cards?${searchParams.toString()}`;

            const res = await fetch(url);
            const json = await res.json().catch(() => ({}));

            if (!res.ok) {
                const message = (json as { error?: string }).error ?? "Karten konnten nicht geladen werden.";
                setCardsLoadState("error");
                setCardsLoadError(message);
                if (!silent) setStatus(message);
                return;
            }

            const nextCards = Array.isArray((json as { cards?: unknown[] }).cards)
                ? (json as { cards: TrainerLibraryCard[] }).cards
                : [];
            const total = typeof (json as { total?: unknown }).total === "number"
                ? Math.max(0, (json as { total: number }).total)
                : nextCards.length;
            applyServerPage(nextCards, total, opts?.append ?? false);
            setCardsLoadState("loaded");
            if (!silent) setStatus("");
        } catch (error) {
            const message = error instanceof Error ? error.message : "Karten konnten nicht geladen werden.";
            setCardsLoadState("error");
            setCardsLoadError(message);
            if (!silent) setStatus(message);
        }
    }, [applyServerPage, cardType, libraryGroupFilter, libraryMediaFilter, librarySearchQuery, librarySortOrder]);

    useEffect(() => {
        if (!openCards) return;
        const timer = window.setTimeout(() => {
            void loadCards(undefined, { silent: true });
        }, librarySearchQuery.trim() ? 180 : 0);
        return () => window.clearTimeout(timer);
    }, [libraryGroupFilter, libraryMediaFilter, librarySearchQuery, librarySortOrder, loadCards, openCards]);

    function applyDeletedCards(deletedIds: string[]) {
        if (deletedIds.length === 0) return;
        cardLibrary.removeDeletedCards(deletedIds);
        applyDeletedCardsToSession(deletedIds, {
            onDeleteCurrent: () => setNotesSheetOpen(false),
        });
    }

    async function deleteCard(id: string, options?: { skipConfirm?: boolean }): Promise<boolean> {
        const yes = options?.skipConfirm ? true : confirm("Karte wirklich löschen?");
        if (!yes) return false;

        const res = await fetch(
            `/api/cards?id=${encodeURIComponent(id)}`,
            { method: "DELETE" }
        );
        const json = await res.json();

        if (!res.ok) {
            setStatus(json?.error || "Löschen fehlgeschlagen.");
            return false;
        }

        applyDeletedCards([id]);
        await loadCards(undefined, { silent: true });
        showToast("Karte gelöscht ✅");
        return true;
    }

    async function deleteSelectedCards() {
        const selectedIds = Array.from(cardLibrary.selectedIds);
        if (selectedIds.length === 0) return;
        const yes = confirm(`${selectedIds.length} Karte(n) wirklich löschen?`);
        if (!yes) return;

        const res = await fetch("/api/cards", {
            method: "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ids: selectedIds }),
        });
        const json = await res.json();
        if (!res.ok) {
            setStatus(json?.error ?? "Bulk-Löschen fehlgeschlagen.");
            return;
        }
        const deletedIds = Array.isArray(json?.deletedIds) ? json.deletedIds.map(String) : selectedIds;
        applyDeletedCards(deletedIds);
        cardLibrary.clearSelection();
        cardLibrary.setSelectionMode(false);
        await loadCards(undefined, { silent: true });
        showToast(`${deletedIds.length} Karte(n) gelöscht ✅`);
    }

    function startEditFromLearn() {
        const item = todayItems[currentIndex];
        if (!item) return;
        cardFormRef.current?.openEditFromLearn({
            item,
            german: currentGerman ?? "",
            swahili: currentSwahili ?? "",
            germanExample: currentGermanExample ?? "",
            swahiliExample: currentSwahiliExample ?? "",
        });
    }

    async function loadLeitnerStats() {
        try {
            const stats = await fetchLeitnerStats(cardType);
            setLeitnerStats(stats);
        } catch {
            // keep previous stats when loading fails
        }
    }

    async function endSessionEarly() {
        setExitConfirmOpen(false);
        await endTrainerSessionEarly();
    }

    async function openLearningHelp() {
        const item = todayItems[currentIndex];
        const cardId = resolveCardId(item);
        if (!item || !cardId) return;
        setNotesSheetOpen(true);
        setCardNoteCardId(cardId);
        setCardNoteLoading(true);
        setCardNoteLoadFailed(false);
        setCardNoteDraft({ mainNotes: "" });
        setCardNoteSaveState(null);
        try {
            const res = await fetch(`/api/cards/notes?cardId=${encodeURIComponent(cardId)}`, { cache: "no-store" });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error ?? "Notizen konnten nicht geladen werden.");
            setCardNoteDraft({
                mainNotes: json.note?.main_notes ?? "",
            });
            savedCardNoteRef.current = json.note?.main_notes ?? "";
            setNotePresenceByCard((previous) => ({ ...previous, [cardId]: Boolean(json.note?.main_notes?.trim()) }));
        } catch (error) {
            setCardNoteLoadFailed(true);
            setCardNoteSaveState(error instanceof Error ? error.message : "Notizen konnten nicht geladen werden.");
        } finally {
            setCardNoteLoading(false);
        }
    }

    const saveCardNotes = useCallback(async (noteText: string, explicitCardId?: string) => {
        const cardId = explicitCardId ?? cardNoteCardId ?? resolveCardId(todayItems[currentIndex]);
        if (!cardId) return;
        setCardNoteSaving(true);
        setCardNoteSaveState(null);
        try {
            const res = await fetch("/api/cards/notes", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    cardId,
                    mainNotes: noteText,
                }),
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error ?? "Notizen konnten nicht gespeichert werden.");
            savedCardNoteRef.current = noteText;
            setCards((prev) => updateLibraryNoteStatus(prev, cardId, noteText));
            setNotePresenceByCard((previous) => ({ ...previous, [cardId]: Boolean(noteText.trim()) }));
            setCardNoteSaveState("Notiz gespeichert.");
            return true;
        } catch (error) {
            setCardNoteSaveState(error instanceof Error ? error.message : "Notizen konnten nicht gespeichert werden.");
            return false;
        } finally {
            setCardNoteSaving(false);
        }
    }, [cardNoteCardId, currentIndex, setCards, todayItems]);

    const closeNotesSheet = useCallback(() => {
        setNotesSheetOpen(false);
        setCardNoteCardId(null);
        setCardNoteSaveState(null);
        setNoteRemoveConfirmOpen(false);
    }, []);

    const handleNotesOverlayClose = useCallback(() => {
        closeNotesSheet();
    }, [closeNotesSheet]);

    const handleSaveNotes = useCallback(async () => {
        if (cardNoteLoading || cardNoteSaving || cardNoteLoadFailed) return;
        const saved = cardNoteDraft.mainNotes === savedCardNoteRef.current
            || await saveCardNotes(cardNoteDraft.mainNotes, cardNoteCardId ?? undefined);
        if (saved) closeNotesSheet();
    }, [cardNoteCardId, cardNoteDraft.mainNotes, cardNoteLoading, cardNoteSaving, cardNoteLoadFailed, closeNotesSheet, saveCardNotes]);

    const handleRemoveNotes = useCallback(async () => {
        if (cardNoteLoading || cardNoteSaving || cardNoteLoadFailed) return;
        const removed = await saveCardNotes("", cardNoteCardId ?? undefined);
        if (!removed) return;
        setCardNoteDraft({ mainNotes: "" });
        setNoteRemoveConfirmOpen(false);
        closeNotesSheet();
        showToast("Notiz entfernt.");
    }, [cardNoteCardId, cardNoteLoadFailed, cardNoteLoading, cardNoteSaving, closeNotesSheet, saveCardNotes]);

    async function logout() {
        const supabase = supabaseBrowser();
        await supabase.auth.signOut();
        window.location.href = "/login";
    }

    function showToast(message: string) {
        setStatus(message);
        window.setTimeout(() => setStatus(""), 2500);
    }

    async function migrateLegacyData() {
        if (!legacyKey) return;

        setMigrateStatus("Übernehme alte Karten…");

        const res = await fetch("/api/migrate", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ fromKey: legacyKey, toKey: ownerKey }),
        });

        const json = await res.json();

        if (!res.ok) {
            setMigrateStatus(json.error ?? "Migration fehlgeschlagen.");
            return;
        }

        setMigrateStatus("Fertig ✅ Alte Karten wurden übernommen.");

        localStorage.removeItem(LEGACY_KEY_NAME);

        // neu laden
        await Promise.all([loadCards(), refreshSetupCounts()]);
        setShowMigrate(false);
    }

    function toggleLearnRecording() {
        if (isRecording) stopRecording();
        else startRecording();
    }

    const groupCardCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        for (const card of cards) {
            for (const group of card.groups ?? []) {
                const id = String(group.id);
                counts[id] = (counts[id] ?? 0) + 1;
            }
        }
        return counts;
    }, [cards]);

    const [featureSuccess, setFeatureSuccess] = useState<{ id: string; message: string } | null>(null);
    const currentItem = todayItems[currentIndex] ?? null;
    const currentItemGroups = Array.isArray((currentItem as any)?.groups) ? (currentItem as any).groups : [];
    const cardGroupsSelected = useMemo(
        () => groups.filter((group) => cardGroupsDraft.includes(group.id)),
        [groups, cardGroupsDraft]
    );
    const cardGroupsSummary = useMemo(() => visibleBadgeSummary(cardGroupsSelected, 2), [cardGroupsSelected]);

    const currentGerman = readGerman(currentItem);

    const currentSwahili = readSwahili(currentItem);
    const currentGermanExample = readGermanExample(currentItem);
    const currentSwahiliExample = readSwahiliExample(currentItem);
    const currentImagePath =
        currentItem?.image_path ?? currentItem?.imagePath ?? currentItem?.image ?? null;
    const nextAudioItem = todayItems[currentIndex + 1] ?? null;
    const currentAudioKey = getCardAudioKey(currentItem);
    const nextAudioKey = getCardAudioKey(nextAudioItem);
    const currentMedia = getCardMediaUrl(toCardMediaReference(currentItem));

    useEffect(() => {
        if (!learnStarted) return;
        const references = [currentItem, nextAudioItem].map(toCardMediaReference);
        void resolveCardMediaUrls(references).catch(() => {
            // Fail closed: the card remains usable without a media URL and no
            // public URL is substituted when authorization/signing fails.
        });
    }, [currentItem, learnStarted, nextAudioItem, resolveCardMediaUrls]);

    useEffect(() => {
        if (!learnStarted || !currentMedia?.expiresAt) return;
        const remaining = Date.parse(currentMedia.expiresAt) - Date.now();
        if (!Number.isFinite(remaining)) return;
        // Refresh before the 60-second cache safety window closes, while the
        // session is still active. This keeps manual iOS playback synchronous.
        const timer = window.setTimeout(() => {
            void resolveCardMediaUrls([currentItem, nextAudioItem].map(toCardMediaReference)).catch(() => {});
        }, Math.max(1_000, remaining - 59_000));
        return () => window.clearTimeout(timer);
    }, [currentItem, currentMedia?.expiresAt, learnStarted, nextAudioItem, resolveCardMediaUrls]);

    useEffect(() => {
        if (!openCards || cardLibrary.visibleCards.length === 0) return;
        void resolveCardMediaUrls(cardLibrary.visibleCards.map((card) => ({
            id: card.id,
            imagePath: card.image_path ?? null,
            audioPath: card.audio_path ?? null,
        }))).catch(() => {});
    }, [cardLibrary.visibleCards, openCards, resolveCardMediaUrls]);

    const removeCurrentAudio = useCallback(async (): Promise<boolean> => {
        const cardId = resolveCardId(todayItems[currentIndex]);
        if (!cardId || audioRemoveLockRef.current) return false;
        audioRemoveLockRef.current = true;
        try {
            const response = await fetch("/api/upload-audio", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ cardId }),
            });
            const body = await response.json().catch(() => null) as { audio_path?: string | null } | null;
            if (!response.ok || body?.audio_path !== null) return false;
            stopAnyAudio();
            const key = getCardAudioKey(todayItems[currentIndex]);
            if (key) preparedCardAudioRef.current.delete(key);
            invalidateCardMediaUrl(cardId);
            setTodayItems((previous) => previous.map((item) => resolveCardId(item) === cardId ? { ...item, audio_path: null } : item));
            setCards((previous) => previous.map((card) => String(card.id) === cardId ? { ...card, audio_path: null } : card));
            showToast("Audio entfernt.");
            return true;
        } catch {
            return false;
        } finally {
            audioRemoveLockRef.current = false;
        }
    }, [currentIndex, invalidateCardMediaUrl, setCards, setTodayItems, stopAnyAudio, todayItems]);

    const removeCurrentImage = useCallback(async (): Promise<boolean> => {
        const cardId = resolveCardId(todayItems[currentIndex]);
        if (!cardId || imageRemoveLockRef.current) return false;
        imageRemoveLockRef.current = true;
        try {
            const response = await fetch("/api/cards", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: cardId, imagePath: null }),
            });
            const body = await response.json().catch(() => null) as { card?: { image_path?: string | null } } | null;
            if (!response.ok || body?.card?.image_path !== null) return false;
            invalidateCardMediaUrl(cardId);
            patchResumeSnapshotCard(ownerKey, cardType, cardId, { image_path: null, imagePath: null, image: null });
            setTodayItems((previous) => previous.map((item) => resolveCardId(item) === cardId ? { ...item, image_path: null, imagePath: null, image: null } : item));
            setCards((previous) => previous.map((card) => String(card.id) === cardId ? { ...card, image_path: null } : card));
            showToast("Bild entfernt.");
            return true;
        } catch {
            return false;
        } finally {
            imageRemoveLockRef.current = false;
        }
    }, [cardType, currentIndex, invalidateCardMediaUrl, ownerKey, setCards, setTodayItems, todayItems]);

    useEffect(() => {
        if (!DEBUG_AUDIO_PERF) return;

        const path = getCardAudioPath(currentItem);
        if (!path || !currentAudioKey) {
            previousVisibleAudioKeyRef.current = null;
            return;
        }

        const trace = ensureAudioPerfTrace(currentItem, currentAudioKey, path);
        if (previousVisibleAudioKeyRef.current === currentAudioKey && trace.visibleAt != null) return;

        if (trace.visibleAt != null) {
            trace.events = [];
        }
        trace.visibleAt = audioPerfNow();

        recordAudioPerfEvent(trace, "card-change", {
            from: previousVisibleAudioKeyRef.current ? "previous-audio-card" : null,
            index: currentIndex,
        });

        const prepared = preparedCardAudioRef.current.get(currentAudioKey);
        recordAudioPerfEvent(trace, "card-visible", {
            index: currentIndex,
            hasPreparedElement: Boolean(prepared),
            snapshot: prepared ? getAudioSnapshot(prepared.audio, "prepared") : null,
        });

        previousVisibleAudioKeyRef.current = currentAudioKey;
    }, [currentAudioKey, currentIndex, currentItem, ensureAudioPerfTrace, recordAudioPerfEvent]);

    useEffect(() => {
        stopAnyAudio();
    }, [currentAudioKey, stopAnyAudio]);

    useEffect(() => {
        const keepKeys = new Set<string>();

        for (const item of [currentItem, nextAudioItem]) {
            const prepared = prepareCardAudio(item);
            if (prepared) keepKeys.add(prepared.key);
        }

        for (const [key, entry] of preparedCardAudioRef.current.entries()) {
            if (keepKeys.has(key)) continue;
            resetAudioElement(entry.audio);
            preparedCardAudioRef.current.delete(key);
            audioPerfTracesRef.current.delete(key);
        }
    }, [currentAudioKey, currentItem, nextAudioKey, nextAudioItem, prepareCardAudio]);

    useEffect(() => {
        const preparedAudioMap = preparedCardAudioRef.current;
        return () => {
            stopAnyAudio();
            preparedAudioMap.clear();
        };
    }, [stopAnyAudio]);

    const currentLevel = Number.isFinite(currentItem?.level)
        ? Number(currentItem?.level)
        : 0;

    const currentDueDate =
        currentItem?.dueDate ?? currentItem?.due_date ?? null;

    useTrainerChatContext({
        currentGerman,
        currentSwahili,
        direction,
        currentLevel,
        currentDueDate,
    });

    const nextOnCorrectLevel = Math.min(currentLevel + 1, MAX_LEVEL);
    const nextOnCorrectDays = getIntervalDays(nextOnCorrectLevel);
    const nextOnWrongLevel = getNextLevelOnWrong(currentLevel);
    const nextOnWrongDays = getIntervalDays(nextOnWrongLevel);

    const footerNextDays = nextOnCorrectDays;

    const formattedDueDate = formatTrainerDueDate(currentDueDate);
    const dueStatusText = formatTrainerDueStatus(currentDueDate);

    useEffect(() => {
        const cardId = currentItem ? resolveCardId(currentItem) : null;
        if (!cardId) {
            loopGuardRef.current = { cardId: null, streak: 0 };
            return;
        }

        if (DEBUG_LEITNER) {
            console.log("[LEITNER] current card", {
                id: cardId,
                index: currentIndex,
                queueLen: todayItems.length,
            });
        }

        const previous = loopGuardRef.current;
        const streak = previous.cardId === cardId ? previous.streak + 1 : 1;
        loopGuardRef.current = { cardId, streak };

        if (DEBUG_LEITNER && streak >= 3) {
            console.warn("[LEITNER] POSSIBLE LOOP - same card shown repeatedly", {
                id: cardId,
                streak,
                index: currentIndex,
                queueLen: todayItems.length,
            });
        }
    }, [currentIndex, currentItem, todayItems.length]);

    const isLeitnerSelected = learnMode === "LEITNER_TODAY";
    const isDrillSelected = learnMode === "DRILL";
    const isLastMissedSession = learnMode === "DRILL" && trainingMaterial.kind === "LAST_MISSED";

    const isSessionRunning =
        learnStarted &&
        (todayItems.length > 0 || currentIndex > 0 || reveal) &&
        !learnDone &&
        !showSummary &&
        !endedEarly &&
        (isLeitnerSelected || isDrillSelected);

    const startWrongAnswerRepairDrill = useCallback(() => {
        const repeatItems = Object.values(sessionWrongItems);
        if (repeatItems.length === 0) return;

        resetSessionTracking();

        if (directionMode === "RANDOM") {
            setDirection(Math.random() < 0.5 ? "DE_TO_SW" : "SW_TO_DE");
        } else if (directionMode) {
            setDirection(directionMode);
        }

        setLearnMode("DRILL");
        setTrainingMaterial({ kind: "LAST_MISSED" });
        setLearnStarted(true);
        setLearnDone(false);
        setShowSummary(false);
        setEndedEarly(false);
        setRepairDrillActive(true);
        setStatus("");

        startDrillWithItems(repeatItems);
    }, [
        directionMode,
        resetSessionTracking,
        sessionWrongItems,
        setDirection,
        setEndedEarly,
        setLearnDone,
        setLearnStarted,
        setShowSummary,
        startDrillWithItems,
    ]);

    const finishSessionSummary = useCallback(() => {
        stopAnyAudio();
        setLearnStarted(false);
        setLearnDone(false);
        setShowSummary(false);
        setEndedEarly(false);
        setTodayItems([]);
        setCurrentIndex(0);
        setReveal(false);
        setStatus("");
        setRepairDrillActive(false);

        setLearnMode(null);
        setDirectionMode("RANDOM");
        setTrainingMaterial({ kind: "ALL" });
        resetSessionTracking();
    }, [
        resetSessionTracking,
        setCurrentIndex,
        setEndedEarly,
        setLearnDone,
        setLearnStarted,
        setReveal,
        setShowSummary,
        setTodayItems,
        stopAnyAudio,
    ]);

    const leitnerUi = (() => {
        if (!leitnerStats) {
            return {
                total: 0,
                todayCount: 0,
                tomorrowCount: 0,
                laterCount: 0,
                nextText: "—",
            };
        }

        const total = Number(leitnerStats.total ?? 0);

        const todayCount = Number(leitnerStats.dueTodayCount ?? 0);
        const tomorrowCount = Number(leitnerStats.dueTomorrowCount ?? 0);
        const laterCount = Number(leitnerStats.dueLaterCount ?? 0);

        const nextDue = leitnerStats.nextDueInDays;
        const nextText =
            nextDue == null
                ? "—"
                : nextDue === 0
                    ? "heute"
                    : nextDue === 1
                        ? "morgen"
                        : `in ${nextDue} Tagen`;

        return { total, todayCount, tomorrowCount, laterCount, nextText };
    })();

    const sessionSummaryViewModel = buildTrainerSessionSummaryViewModel({
        learnMode,
        isLastMissedSession,
        repairDrillActive,
        endedEarly,
        lastMissedEmpty,
        knownCount: sessionCorrect,
        wrongCount: sessionWrongIds.size,
        answeredCount: sessionTotal > 0
            ? sessionTotal
            : learnMode === "DRILL" && !isLastMissedSession && !lastMissedEmpty
                ? Math.max(sessionCorrect, 1)
                : sessionTotal,
        remainingPoolCount: isLastMissedSession || lastMissedEmpty ? setupCounts.lastMissedCount : undefined,
        canRepair: Object.keys(sessionWrongItems).length > 0,
        todayOverview: learnMode === "LEITNER_TODAY"
            ? {
                sessionTotal,
                sessionCorrect,
                cardsCountLabel,
                totalCards: leitnerUi.total,
                todayCount: leitnerUi.todayCount,
                tomorrowCount: leitnerUi.tomorrowCount,
                laterCount: leitnerUi.laterCount,
                nextText: leitnerUi.nextText,
            }
            : undefined,
    });

    const setupState = useTrainerSetup({
        setupCounts,
        setupCountsLoading,
        trainingMaterial,
        activeTrainerGroupName,
        directionMode,
        entryQuickStartPreset,
        allPresetFilteredCount,
        isSentenceTrainer,
        onTrainingMaterialChange: setTrainingMaterial,
        onAllPresetFilteredCountChange: setAllPresetFilteredCount,
    });
    const {
        selectedPreset,
        selectedPresetCount,
        selectedPresetSummary,
        selectedSessionConfig,
        startDisabled,
        startHint,
        recommendation,
        directionHighlight,
        allGroupRefinementOpen,
        setAllGroupRefinementOpen,
        selectTrainingPreset,
        resetTrainingPreset,
    } = setupState;

    function openSetupFromDashboard() {
        setEntryQuickStartPreset(null);
        resetTrainingPreset("today");
        setLearnMode(null);
        setTrainingMaterial({ kind: "ALL" });
        setRepairDrillActive(false);
        setDirectStartPreparing(false);
        setOpenLearn(true);
        void ensureGroups();
    }

    async function startLearningWithIntro(config: Parameters<typeof startLearningSession>[0]) {
        if (sessionIntroStartRef.current) return;
        sessionIntroStartRef.current = true;
        stopIntroAudio();
        const reducedMotion = userPrefersReducedMotion();
        const soundEnabled = readTrainerIntroSoundPreference();
        if (soundEnabled !== introSoundEnabled) setIntroSoundEnabled(soundEnabled);
        const introAudio = cardType === "vocab" ? startTrainerIntroRoar({
            enabled: soundEnabled,
            reducedMotion,
            startDelayMs: TRAINER_LION_MOUTH_OPEN_MS,
            onEnded: () => { introAudioRef.current = null; },
        }) : null;
        introAudioRef.current = introAudio;
        const introStartedAt = Date.now();
        setDirectStartPreparing(true);
        directStartCancelledRef.current = false;
        try {
            const sessionStarted = await startLearningSession(config);
            if (!sessionStarted) stopIntroAudio();
            const remainingIntroMs = directStartCancelledRef.current || !sessionStarted ? 0 : getTrainerSessionIntroDelay({
                startedAt: introStartedAt,
                now: Date.now(),
                reducedMotion,
            });
            if (remainingIntroMs > 0) await new Promise<void>((resolve) => window.setTimeout(resolve, remainingIntroMs));
        } finally {
            sessionIntroStartRef.current = false;
            setDirectStartPreparing(false);
            if (directStartCancelledRef.current) {
                setLearnStarted(false);
                setLearnDone(false);
                setShowSummary(false);
                setEndedEarly(false);
                setTodayItems([]);
                setCurrentIndex(0);
                setReveal(false);
                setStatus("");
                setLearnMode(null);
                setDirectionMode("RANDOM");
                setTrainingMaterial({ kind: "ALL" });
                resetSessionTracking();
                directStartCancelledRef.current = false;
            }
        }
    }

    async function startRecommendedLearningFromDashboard() {
        setOpenLearn(true);
        setEntryQuickStartPreset(null);
        resetTrainingPreset("today");
        setTrainingMaterial({ kind: "ALL" });
        setDirectionMode("RANDOM");
        setRepairDrillActive(false);
        await startLearningWithIntro({
            learnMode: "LEITNER_TODAY",
            trainingMaterial: { kind: "ALL" },
            directionMode: "RANDOM",
            skipValidationHighlights: true,
            dashboardQuickStart: true,
        });
    }

    const openSetupFromQuickStart = useCallback((quickStart: QuickStartPreset) => {
        setEntryQuickStartPreset(quickStart);
        resetTrainingPreset(quickStart);
        if (quickStart === "all") setTrainingMaterial({ kind: "ALL" });
        if (quickStart === "last-missed") setTrainingMaterial({ kind: "LAST_MISSED" });
        if (quickStart === "today") setTrainingMaterial({ kind: "ALL" });
        setRepairDrillActive(false);
        setDirectStartPreparing(false);
        setOpenLearn(true);
    }, [resetTrainingPreset]);

    useEffect(() => {
        const quickStart = searchParams.get("quickStart");
        if (!quickStart || mode !== "leitner") return;
        if (quickStart !== "today" && quickStart !== "all" && quickStart !== "last-missed") return;

        openSetupFromQuickStart(quickStart);

        const params = new URLSearchParams(searchParams.toString());
        params.delete("quickStart");
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname);
    }, [mode, openSetupFromQuickStart, pathname, router, searchParams]);

    useEffect(() => {
        if (!openLearn || selectedPreset !== "all") {
            setAllPresetFilteredCount(null);
            return;
        }

        const groupId = trainingMaterial.kind === "GROUP" ? trainingMaterial.groupId : null;

        if (!groupId) {
            setAllPresetFilteredCount(null);
            return;
        }

        let cancelled = false;
        (async () => {
            try {
                const counts = await fetchSetupCounts(cardType, [groupId]);
                if (!cancelled) setAllPresetFilteredCount(counts.totalCards);
            } catch {
                if (!cancelled) setAllPresetFilteredCount(0);
            }
        })();

        return () => {
            cancelled = true;
        };
    }, [cardType, openLearn, selectedPreset, trainingMaterial]);

    const allCardsCount = trainingMaterial.kind === "GROUP" && trainingMaterial.groupId
        ? (allPresetFilteredCount ?? 0)
        : setupCounts.totalCards;

    function openCurrentCardGroupsEditor() {
        const item: any = todayItems[currentIndex];
        if (!item) return;
        const cardId = String(item?.cardId ?? item?.id ?? "").trim();
        if (!cardId) return;
        const current = Array.isArray(item.groups) ? item.groups.map((group: any) => String(group.id)) : [];
        setCardGroupsCardId(cardId);
        setCardGroupsDraft(current);
        setCardGroupsStatus(null);
        setCardGroupsEditorOpen(true);
        void ensureGroups();
    }

    function openCardGroupsEditorForCard(card: any) {
        const cardId = String(card?.id ?? card?.cardId ?? "").trim();
        if (!cardId) return;
        const current = Array.isArray(card.groups) ? card.groups.map((group: any) => String(group.id)) : [];
        setCardGroupsCardId(cardId);
        setCardGroupsDraft(current);
        setCardGroupsStatus(null);
        setCardGroupsEditorOpen(true);
        void ensureGroups();
    }

    async function saveCardGroups() {
        const cardId = String(cardGroupsCardId ?? "").trim();
        if (!cardId) return;

        const existingCard = cards.find((entry: any) => String(entry.id) === cardId)
            ?? todayItems.find((entry: any) => String(entry.cardId ?? entry.id) === cardId);
        const existing = new Set<string>((existingCard?.groups ?? []).map((group: any) => String(group.id)));
        const next = new Set<string>(cardGroupsDraft.map(String));

        if (existing.size === next.size && Array.from(existing).every((id) => next.has(id))) {
            setCardGroupsStatus("Keine Änderungen an Gruppen.");
            return;
        }

        setSavingCardGroups(true);
        setCardGroupsStatus(null);

        try {
            for (const groupId of next) {
                if (!existing.has(groupId)) {
                    await assignCardsToGroup(cardType, groupId, [cardId]);
                }
            }
            for (const groupId of existing) {
                if (!next.has(groupId)) {
                    await removeCardFromGroup(groupId, cardId);
                }
            }

            const nextGroups = groups.filter((group) => next.has(group.id));
            setTodayItems((prev) => prev.map((entry: any) => String(entry.cardId ?? entry.id) === cardId ? { ...entry, groups: nextGroups } : entry));
            setCards((prev) => prev.map((entry: any) => String(entry.id) === cardId ? { ...entry, groups: nextGroups } : entry));
            setCardGroupsStatus("Gruppen gespeichert.");
            setCardGroupsEditorOpen(false);
            setCardGroupsCardId(null);
            setStatus("Gruppenzuordnung gespeichert.");
        } catch (error) {
            setCardGroupsStatus(error instanceof Error ? error.message : "Gruppen konnten nicht gespeichert werden.");
        } finally {
            setSavingCardGroups(false);
        }
    }

    const cardGroupsUnchanged = (() => {
        const existingCard = cards.find((entry: any) => String(entry.id) === String(cardGroupsCardId))
            ?? todayItems.find((entry: any) => String(entry.cardId ?? entry.id) === String(cardGroupsCardId));
        const existing = new Set<string>((existingCard?.groups ?? []).map((group: any) => String(group.id)));
        const next = new Set<string>(cardGroupsDraft.map(String));
        return existing.size === next.size && Array.from(existing).every((id) => next.has(id));
    })();

    function openCardLibrary() {
        setStatus("");
        cardLibrary.resetVisibleWindow();
        setCardsLoadState("loading");
        setCardsLoadError(null);
        setOpenCards(true);
        void ensureGroups();
    }

    function openManageGroups() {
        void ensureGroups().then(() => setManageGroupsOpen(true));
    }

    return (
        <main className="min-h-screen bg-base px-4 py-5 sm:px-6 sm:py-8">
            <div className="mx-auto w-full max-w-5xl">
                <header className="flex flex-wrap items-start justify-between gap-4 border-b border-soft pb-5">
                    <div><h1 className="text-2xl font-semibold tracking-tight text-primary">{trainerTitle}</h1><p className="mt-1 text-sm text-muted">Lernen, organisieren und Fortschritt behalten.</p></div>
                    <nav className="flex flex-wrap items-center justify-end gap-1.5" aria-label="Trainer-Navigation">
                        <button type="button" className="btn btn-ghost min-h-10 px-3 text-sm" onClick={() => router.push("/")}>Home</button>
                        <span className="max-w-52 truncate rounded-full border border-soft bg-surface px-3 py-2 text-xs text-muted" title={userEmail ?? undefined}>{userEmail ?? "Profil wird geladen…"}</span>
                        <button type="button" className="btn btn-ghost min-h-10 px-3 text-sm" onClick={logout}>Logout</button>
                    </nav>
                </header>

                <div className="mt-5"><ModeSwitch mode={mode} onChange={handleModeChange} /></div>

                {mode === "ai" ? <AiCoachPanel cardType={cardType} />
                    : (
                        <>
                            {showMigrate ? (
                                <div className="mt-4 rounded-2xl border p-4 bg-surface shadow-soft">
                                    <div className="font-semibold text-primary">Alte Karten gefunden</div>
                                    <div className="mt-1 text-sm text-muted">
                                        Deine Karten aus der alten App-Version sind noch da, aber unter einem anderen Schlüssel gespeichert.
                                        Mit einem Klick übernehmen wir sie in deinen Login.
                                    </div>

                                    {migrateStatus ? (
                                        <div className="mt-2 text-sm text-muted">{migrateStatus}</div>
                                    ) : null}

                                    <div className="mt-3 flex gap-3">
                                        <button className="btn btn-secondary" type="button" onClick={migrateLegacyData}>
                                            Jetzt übernehmen
                                        </button>

                                        <button className="btn btn-ghost" type="button" onClick={() => setShowMigrate(false)}>
                                            Später
                                        </button>
                                    </div>
                                </div>
                            ) : null}

                            <TrainerDashboard
                                countsState={setupCountsState}
                                todayDue={setupCounts.todayDue}
                                totalCards={setupCounts.totalCards}
                                lastMissedCount={setupCounts.lastMissedCount}
                                isSentenceTrainer={isSentenceTrainer}
                                createLabel={createLabel}
                                createHint={createHint}
                                cardsLabel={cardsLabel}
                                importVisible={!isSentenceTrainer}
                                onStartLearning={startRecommendedLearningFromDashboard}
                                onOpenLearn={openSetupFromDashboard}
                                onOpenCreate={() => {
                                    cardFormRef.current?.openCreate();
                                }}
                                onOpenCards={openCardLibrary}
                                onOpenImport={() => router.push("/import")}
                                onRetryCounts={() => { void refreshSetupCounts(); }}
                            />

                            {/* Learn Modal */}
                            <FullScreenSheet
                                open={openLearn}
                                title="Vokabeln lernen"
                                backdropTone="calm"
                                compactHeader
                                contentSizeContainer={directStartPreparing}
                                footer={cardType === "vocab" && learnStarted && todayItems.length > 0 && !directStartPreparing ? <div className="border-t border-soft bg-surface px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-4px_18px_rgba(74,44,16,0.08)] md:hidden" data-testid="trainer-mobile-actions">
                                    <TrainerControls
                                        reveal={reveal}
                                        hasAudio={false}
                                        onReveal={revealCard}
                                        onPlayAudio={() => playCardAudioIfExists(todayItems[currentIndex])}
                                        onWrong={() => gradeCurrent(false)}
                                        onCorrect={() => gradeCurrent(true)}
                                        gradingInFlight={gradingInFlight}
                                        docked
                                    />
                                </div> : null}
                                onClose={() => {
                                    if (directStartPreparing) {
                                        directStartCancelledRef.current = true;
                                        stopIntroAudio();
                                        setDirectStartPreparing(false);
                                        setOpenLearn(false);
                                        return;
                                    }

                                    if (isSessionRunning) {
                                        setExitConfirmOpen(true);
                                        return;
                                    }

                                    if (learnStarted || showSummary || todayItems.length > 0 || learnDone || endedEarly) {
                                        stopAnyAudio();
                                        setLearnStarted(false);
                                        setLearnDone(false);
                                        setShowSummary(false);
                                        setEndedEarly(false);
                                        setTodayItems([]);
                                        setCurrentIndex(0);
                                        setReveal(false);
                                        setStatus("");
                                        setRepairDrillActive(false);
                                        setDirectStartPreparing(false);

                                        setLearnMode(null);
                                        setDirectionMode("RANDOM");
                                        setTrainingMaterial({ kind: "ALL" });
                                        resetSessionTracking();

                                        return;
                                    }

                                    setOpenLearn(false);
                                }}
                            >
                                {/* === SETUP === */}
                                {directStartPreparing ? (
                                    <TrainerSessionTransition
                                        introSoundEnabled={introSoundEnabled}
                                        onToggleIntroSound={() => setIntroSoundPreference(!introSoundEnabled)}
                                        showSoundControl={cardType === "vocab"}
                                    />
                                ) : !learnStarted && (
                                    <TrainerSetupView
                                        recommendation={recommendation}
                                        setupCountsLoading={setupCountsLoading}
                                        setupCounts={setupCounts}
                                        selectedPreset={selectedPreset}
                                        allCardsCount={allCardsCount}
                                        allGroupRefinementOpen={allGroupRefinementOpen}
                                        trainingMaterial={trainingMaterial}
                                        activeTrainerGroupName={activeTrainerGroupName}
                                        groups={groups}
                                        directionMode={directionMode}
                                        directionHighlight={directionHighlight}
                                        startDisabled={startDisabled}
                                        selectedPresetSummary={selectedPresetSummary}
                                        selectedPresetCount={selectedPresetCount}
                                        startHint={startHint}
                                        learnLoadError={learnLoadError}
                                        onSelectPreset={selectTrainingPreset}
                                        onToggleAllGroupRefinementOpen={() => setAllGroupRefinementOpen((open: boolean) => !open)}
                                        onTrainingMaterialChange={(nextMaterial: TrainingMaterial) => {
                                            setTrainingMaterial(nextMaterial);
                                            if (nextMaterial.kind === "ALL") setAllPresetFilteredCount(null);
                                        }}
                                        onOpenManageGroups={openManageGroups}
                                        onDirectionModeChange={setDirectionMode}
                                        onStart={() => {
                                            setRepairDrillActive(false);
                                            void startLearningWithIntro({
                                                learnMode: selectedSessionConfig.learnMode,
                                                trainingMaterial: selectedSessionConfig.trainingMaterial,
                                                directionMode: directionMode ?? "RANDOM",
                                                skipValidationHighlights: true,
                                            });
                                        }}
                                        directionRef={directionRef}
                                        materialRef={materialRef}
                                    />
                                )}

                                {/* === KEINE KARTEN / ENDE === */}
                                {
                                    !directStartPreparing && learnStarted && todayItems.length === 0 && (
                                        <TrainerSessionSummary
                                            summary={sessionSummaryViewModel}
                                            onRepair={startWrongAnswerRepairDrill}
                                            onFinish={finishSessionSummary}
                                        />
                                    )
                                }

                                {/* === LERNKARTE === */}
                                {
                                    !directStartPreparing && learnStarted && todayItems.length > 0 && (() => {
                                        const answeredCount = answeredCardIds.size; // bereits bewertete Karten
                                        const safeAnswered = Math.max(0, answeredCount);
                                        const safeCorrect = Math.min(sessionCorrect, safeAnswered);
                                        const computedPct =
                                            safeAnswered === 0 ? 0 : Math.round((safeCorrect / safeAnswered) * 100);
                                        const safePct = Math.max(0, Math.min(100, computedPct));
                                        const currentNumber = Math.min(sessionTotal, safeAnswered + 1);

                                        return (
                                            <>
                                                {/* ===== Session Header (quiet progress) ===== */}
                                                <div className="mb-2" data-focus-role="session-context">
                                                    <TrainerStatus
                                                        currentNumber={currentNumber}
                                                        sessionTotal={sessionTotal}
                                                        answeredCount={answeredCount}
                                                        safePct={safePct}
                                                        direction={direction}
                                                        directionMode={directionMode}
                                                        onToggleDirectionMenu={() => setOpenDirectionChange((v) => !v)}
                                                        onEditCard={cardType === "vocab" ? startEditFromLearn : undefined}
                                                    />

                                                    {/* Dropdown */}
                                                    {openDirectionChange ? (
                                                        <div className="mt-2 rounded-2xl border border-soft bg-surface p-3 shadow-soft" data-tone="secondary">
                                                            <div className="text-sm font-semibold text-primary">Abfragerichtung</div>

                                                            <div className="mt-2 grid grid-cols-1 gap-2">
                                                                <button
                                                                    type="button"
                                                                    className="rounded-xl border p-3 text-left hover:bg-surface-elevated"
                                                                    onClick={() => {
                                                                        setDirectionMode("DE_TO_SW");
                                                                        setDirection("DE_TO_SW");
                                                                        setOpenDirectionChange(false);
                                                                    }}
                                                                >
                                                                    Deutsch → Swahili
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    className="rounded-xl border p-3 text-left hover:bg-surface-elevated"
                                                                    onClick={() => {
                                                                        setDirectionMode("SW_TO_DE");
                                                                        setDirection("SW_TO_DE");
                                                                        setOpenDirectionChange(false);
                                                                    }}
                                                                >
                                                                    Swahili → Deutsch
                                                                </button>

                                                                <button
                                                                    type="button"
                                                                    className="rounded-xl border p-3 text-left hover:bg-surface-elevated"
                                                                    onClick={() => {
                                                                        setDirectionMode("RANDOM");
                                                                        const chosen = Math.random() < 0.5 ? "DE_TO_SW" : "SW_TO_DE";
                                                                        setDirection(chosen);
                                                                        setOpenDirectionChange(false);
                                                                    }}
                                                                >
                                                                    Zufällig (Abwechslung)
                                                                </button>
                                                            </div>

                                                            <p className="mt-2 text-xs text-muted">
                                                                Tipp: „Zufällig“ würfelt ab jetzt pro Karte neu.
                                                            </p>
                                                        </div>
                                                    ) : null}
                                                </div>

                                                {/* ===== Card ===== */}
                                                <div className={`mt-2 min-w-0 rounded-3xl border border-soft bg-surface shadow-soft ${cardType === "vocab" ? "flex flex-col p-3 sm:p-4" : "p-4 sm:p-6"}`} data-testid="active-learning-focus" data-reveal-state={reveal ? "revealed" : "recalling"}>
                                                    <div className="order-1 md:order-0">
                                                        <TrainerCard
                                                            key={`${resolveCardId(currentItem)}-${direction}-${reveal ? "r" : "h"}-${cardType === "sentence" && featureSuccess?.id === resolveCardId(currentItem) ? "saved" : "original"}`}
                                                            reveal={reveal}
                                                            prompt={direction === "DE_TO_SW" ? currentGerman : currentSwahili}
                                                            answer={direction === "DE_TO_SW" ? currentSwahili : currentGerman}
                                                            promptFormatting={direction === "DE_TO_SW" ? currentItem?.german_format : currentItem?.swahili_format}
                                                            answerFormatting={direction === "DE_TO_SW" ? currentItem?.swahili_format : currentItem?.german_format}
                                                            promptExample={direction === "DE_TO_SW" ? currentGermanExample : currentSwahiliExample}
                                                            answerExample={direction === "DE_TO_SW" ? currentSwahiliExample : currentGermanExample}
                                                            showExamples={cardType === "sentence"}
                                                            imagePath={reveal ? currentImagePath : null}
                                                            imageUrl={reveal ? currentMedia?.imageUrl ?? null : null}
                                                            compactVocabExtras={cardType === "vocab"}
                                                            footer={<div className="flex min-w-0 items-center gap-2 border-t border-soft pt-2" data-testid="card-compact-actions">
                                                                {cardType === "vocab" ? <button type="button" onClick={openCurrentCardGroupsEditor} aria-label={currentItemGroups.length ? "Gruppen bearbeiten" : "Gruppe hinzufügen"} title={currentItemGroups.map((group: Group) => group.name).join(", ")}
                                                                    data-card-option-action="groups" className="inline-flex min-h-11 min-w-0 max-w-[40%] cursor-pointer items-center gap-1 rounded-full border border-soft bg-surface-elevated/70 px-2.5 text-xs text-muted transition hover:border-[color:var(--accent-primary)] hover:bg-surface-elevated hover:text-primary hover:shadow-soft active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-primary)]">
                                                                    <SentenceFeatureIcon name="group" className="h-4 w-4 shrink-0" />
                                                                    <span className="truncate">{currentItemGroups.length ? currentItemGroups[0].name : "+ Gruppe"}</span>
                                                                    {currentItemGroups.length > 1 ? <span className="shrink-0">+{currentItemGroups.length - 1}</span> : null}
                                                                </button> : !currentItem?.audio_path ? <button type="button" onClick={toggleLearnRecording} aria-label={isRecording ? "Audioaufnahme stoppen und speichern" : "Audio aufnehmen"} data-card-option-action="audio"
                                                                    className="inline-flex min-h-10 items-center gap-1 rounded-full px-2 text-xs text-muted hover:bg-surface-elevated">
                                                                    <SentenceFeatureIcon name="audio" className="h-4 w-4" />{isRecording ? "Aufnahme stoppen" : "Audio aufnehmen"}
                                                                </button> : <span />}
                                                                {cardType === "vocab" && isLeitnerSelected ? <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-1.5 text-[11px] text-muted" data-focus-role="technical-context">
                                                                    <span className="truncate" title={`Leitner · Stufe ${getDisplayLevel(currentLevel)} · ${formatDays(footerNextDays)}`}>
                                                                        Leitner · Stufe {getDisplayLevel(currentLevel)} · {formatDays(footerNextDays)}
                                                                    </span>
                                                                    <TrainerLeitnerInfo
                                                                        key={resolveCardId(currentItem)}
                                                                        level={getDisplayLevel(currentLevel)}
                                                                        dueDate={formattedDueDate}
                                                                        dueStatus={dueStatusText}
                                                                        correctLevel={getDisplayLevel(nextOnCorrectLevel)}
                                                                        correctWhen={formatDays(nextOnCorrectDays)}
                                                                        wrongLevel={getDisplayLevel(nextOnWrongLevel)}
                                                                        wrongWhen={formatDays(nextOnWrongDays)}
                                                                    />
                                                                </div> : null}
                                                                {cardType !== "vocab" ? <button type="button" onClick={startEditFromLearn} aria-label="Karte bearbeiten" title="Karte bearbeiten" data-card-option-action="edit"
                                                                    className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-soft bg-surface-elevated/70 text-muted transition hover:border-[color:var(--accent-primary)] hover:bg-surface-elevated hover:text-primary hover:shadow-soft active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-primary)]">
                                                                    <SentenceFeatureIcon name="edit" className="h-4 w-4" />
                                                                </button> : null}
                                                            </div>}
                                                            learningTypeLabel={null}
                                                            sentenceExplanation={cardType === "sentence" ? currentItem?.sentence_explanation ?? null : null}
                                                            autoOpenExplanation={featureSuccess?.id === resolveCardId(currentItem) && cardType === "sentence"}
                                                            learningFeature={reveal && resolveCardId(currentItem) && cardType === "vocab" ? <TrainerVocabExtras
                                                                cardId={resolveCardId(currentItem)} swahili={currentSwahili} german={currentGerman}
                                                                enrichment={currentItem?.word_enrichment ?? null}
                                                                hasNote={notePresenceByCard[resolveCardId(currentItem)] ?? Boolean(cards.find((card) => String(card.id) === resolveCardId(currentItem))?.has_note)}
                                                                notesOpen={notesSheetOpen}
                                                                hasAudio={Boolean(currentItem?.audio_path)}
                                                                isRecording={isRecording}
                                                                onRemoveAudio={removeCurrentAudio}
                                                                onAudio={() => currentItem?.audio_path ? playCardAudioIfExists(currentItem) : toggleLearnRecording()}
                                                                onOpenNotes={openLearningHelp}
                                                                onWordSaved={(id, enrichment) => {
                                                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === id ? { ...item, word_enrichment: enrichment } : item));
                                                                    setCards((prev) => prev.map((card) => String(card.id) === id ? { ...card, word_enrichment: enrichment } : card));
                                                                }}
                                                                onWordRemoved={(id) => {
                                                                    patchResumeSnapshotCard(ownerKey, cardType, id, { word_enrichment: null });
                                                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === id ? { ...item, word_enrichment: null } : item));
                                                                    setCards((prev) => prev.map((card) => String(card.id) === id ? { ...card, word_enrichment: null } : card));
                                                                }}
                                                                imagePath={currentImagePath}
                                                                onImageSaved={(id, imagePath) => {
                                                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === id ? { ...item, imagePath, image_path: imagePath } : item));
                                                                    setCards((prev) => prev.map((card) => String(card.id) === id ? { ...card, image_path: imagePath } : card));
                                                                }}
                                                            /> : reveal && featureSuccess?.id === resolveCardId(currentItem) ? <p role="status" className="text-sm text-emerald-700">{featureSuccess.message}</p> : reveal && cardType === "sentence" && resolveCardId(currentItem) && !currentItem?.sentence_explanation ? <TrainerLearningFeature key={`${resolveCardId(currentItem)}-${cardType}`} cardId={resolveCardId(currentItem)} cardType={cardType} german={currentGerman} swahili={currentSwahili} onSaved={(id, change) => {
                                                                setFeatureSuccess({ id, message: change.image_path ? "Illustration gespeichert" : "Lernerklärung gespeichert" });
                                                                setTodayItems((prev) => prev.map((item) => resolveCardId(item) === id ? { ...item, ...change, ...(change.image_path ? { imagePath: change.image_path } : {}) } : item));
                                                                setCards((prev) => prev.map((card) => String(card.id) === id ? { ...card, ...change } : card));
                                                            }} /> : null}
                                                            onOpenLearningHelp={reveal ? openLearningHelp : undefined}
                                                            onRemoveImage={cardType === "vocab" && currentImagePath ? removeCurrentImage : undefined}
                                                        />
                                                    </div>

                                                    <div className={cardType === "vocab" ? "order-2 hidden md:block" : ""}>
                                                    <TrainerControls
                                                        reveal={reveal}
                                                        hasAudio={cardType !== "vocab" && Boolean(todayItems[currentIndex]?.audio_path)}
                                                        onReveal={revealCard}
                                                        onPlayAudio={() => playCardAudioIfExists(todayItems[currentIndex])}
                                                        onWrong={() => gradeCurrent(false)}
                                                        onCorrect={() => gradeCurrent(true)}
                                                        gradingInFlight={gradingInFlight}
                                                        compact={cardType === "vocab"}
                                                    />
                                                    </div>

                                                    {isLeitnerSelected && cardType !== "vocab" ? (
                                                        <div className="mt-8 flex items-center justify-between gap-2 rounded-2xl border border-soft bg-surface/70 px-3 py-2 text-xs text-muted" data-focus-role="technical-context">
                                                            <span>
                                                                Leitner · Stufe {getDisplayLevel(currentLevel)} · nächste Wiederholung{" "}
                                                                {formatDays(footerNextDays)}
                                                            </span>

                                                            <TrainerLeitnerInfo
                                                                key={resolveCardId(currentItem)}
                                                                level={getDisplayLevel(currentLevel)}
                                                                dueDate={formattedDueDate}
                                                                dueStatus={dueStatusText}
                                                                correctLevel={getDisplayLevel(nextOnCorrectLevel)}
                                                                correctWhen={formatDays(nextOnCorrectDays)}
                                                                wrongLevel={getDisplayLevel(nextOnWrongLevel)}
                                                                wrongWhen={formatDays(nextOnWrongDays)}
                                                            />
                                                        </div>
                                                    ) : null}
                                                </div>
                                            </>
                                        );
                                    })()
                                }

                                <ConfirmDialog
                                    open={exitConfirmOpen}
                                    title="Training beenden?"
                                    description="Willst du die Session wirklich beenden? Dein aktuelles Ergebnis wird gespeichert."
                                    cancelLabel="Weiterlernen"
                                    confirmLabel="Beenden"
                                    onCancel={() => setExitConfirmOpen(false)}
                                    onConfirm={endSessionEarly}
                                />
                            </FullScreenSheet >

                            <CompactOverlay
                                open={notesSheetOpen}
                                title="Eigene Notizen"
                                onClose={handleNotesOverlayClose}
                            >
                                <LearningHelpPanel
                                    loading={cardNoteLoading}
                                    draft={cardNoteDraft}
                                    saveStateText={cardNoteSaving ? "Speichert…" : cardNoteSaveState}
                                    saving={cardNoteSaving}
                                    saveDisabled={cardNoteLoadFailed}
                                    onSave={() => void handleSaveNotes()}
                                    onCancel={closeNotesSheet}
                                    canRemove={Boolean(savedCardNoteRef.current.trim())}
                                    onRequestRemove={() => setNoteRemoveConfirmOpen(true)}
                                    onChange={(value) => {
                                        setCardNoteSaveState("Ungespeicherte Änderung…");
                                        setCardNoteDraft({ mainNotes: value });
                                    }}
                                />
                            </CompactOverlay>

                            <ConfirmDialog
                                open={noteRemoveConfirmOpen}
                                title="Notiz entfernen?"
                                description="Die gespeicherte Notiz dieser Karte wird entfernt."
                                confirmLabel="Notiz entfernen"
                                cancelLabel="Abbrechen"
                                destructive
                                busy={cardNoteSaving}
                                onConfirm={() => void handleRemoveNotes()}
                                onCancel={() => setNoteRemoveConfirmOpen(false)}
                            />

                            <TrainerCardFormSheet
                                mediaCache={mediaCache}
                                ref={cardFormRef}
                                cardType={cardType}
                                editTitle={editTitle}
                                createTitle={createTitle}
                                saveCardLabel={saveCardLabel}
                                groups={groups}
                                cards={cards}
                                onGroupsChange={setGroups}
                                onRequestGroups={() => { void ensureGroups(); }}
                                onCreated={async () => {
                                    await Promise.all([
                                        loadCards(undefined, { silent: true }),
                                        refreshSetupCounts(),
                                    ]);
                                }}
                                onUpdated={async (updated, nextGroups) => {
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === String(updated.id)) {
                                        detailOriginRef.current = { ...detailOriginRef.current, card: { ...detailOriginRef.current.card, ...updated, groups: nextGroups } };
                                    }
                                    setCards((prev) =>
                                        prev.map((card) => (String(card.id) === String(updated.id) ? { ...card, ...updated, groups: nextGroups } : card))
                                    );
                                    setTodayItems((prev) =>
                                        prev.map((item: any) => {
                                            const itemId = item.cardId ?? item.card_id ?? item.id;
                                            if (String(itemId) !== String(updated.id)) return item;

                                            return {
                                                ...item,
                                                german: updated.german_text,
                                                swahili: updated.swahili_text,
                                                imagePath: updated.image_path ?? null,
                                                image_path: updated.image_path ?? null,
                                                german_text: updated.german_text,
                                                swahili_text: updated.swahili_text,
                                                german_format: updated.german_format ?? null,
                                                swahili_format: updated.swahili_format ?? null,
                                                german_example: updated.german_example ?? null,
                                                swahili_example: updated.swahili_example ?? null,
                                                sentence_explanation: updated.sentence_explanation ?? null,
                                                groups: nextGroups,
                                            };
                                        })
                                    );
                                }}
                                onDeleted={async (cardId) => {
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === cardId) {
                                        detailOriginRef.current = null;
                                        setReturnToDetail(null);
                                        setOpenCards(true);
                                    }
                                    applyDeletedCards([cardId]);
                                    await loadCards(undefined, { silent: true });
                                    showToast("Karte gelöscht ✅");
                                }}
                                onAudioUpdated={(cardId, audioPath) => {
                                    invalidateCardMediaUrl(cardId);
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === String(cardId)) {
                                        detailOriginRef.current = { ...detailOriginRef.current, card: { ...detailOriginRef.current.card, audio_path: audioPath } };
                                    }
                                    setCards((prev) =>
                                        prev.map((card) => String(card.id) === String(cardId) ? { ...card, audio_path: audioPath } : card)
                                    );
                                    setTodayItems((prev) =>
                                        prev.map((item: any) => {
                                            const itemId = item.cardId ?? item.card_id ?? item.id;
                                            return String(itemId) === String(cardId) ? { ...item, audio_path: audioPath } : item;
                                        })
                                    );
                                }}
                                onNoteSaved={(cardId, mainNotes) => {
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === cardId) {
                                        detailOriginRef.current = { card: { ...detailOriginRef.current.card, has_note: Boolean(mainNotes.trim()), note_preview: { ...detailOriginRef.current.card.note_preview, main_notes: mainNotes } }, note: mainNotes };
                                    }
                                    setCards((prev) => updateLibraryNoteStatus(prev, cardId, mainNotes));
                                    setNotePresenceByCard((previous) => ({ ...previous, [cardId]: Boolean(mainNotes.trim()) }));
                                }}
                                onWordUnderstandingSaved={(cardId, enrichment) => {
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === cardId) {
                                        detailOriginRef.current = { ...detailOriginRef.current, card: { ...detailOriginRef.current.card, word_enrichment: enrichment } };
                                    }
                                    setCards((prev) => prev.map((card) => String(card.id) === cardId ? { ...card, word_enrichment: enrichment } : card));
                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === cardId ? { ...item, word_enrichment: enrichment } : item));
                                }}
                                onWordUnderstandingRemoved={(cardId) => {
                                    patchResumeSnapshotCard(ownerKey, cardType, cardId, { word_enrichment: null });
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === cardId) {
                                        detailOriginRef.current = { ...detailOriginRef.current, card: { ...detailOriginRef.current.card, word_enrichment: null } };
                                    }
                                    setCards((prev) => prev.map((card) => String(card.id) === cardId ? { ...card, word_enrichment: null } : card));
                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === cardId ? { ...item, word_enrichment: null } : item));
                                }}
                                onImageRemoved={(cardId) => {
                                    patchResumeSnapshotCard(ownerKey, cardType, cardId, { image_path: null, imagePath: null, image: null });
                                    if (detailOriginRef.current && String(detailOriginRef.current.card.id) === cardId) {
                                        detailOriginRef.current = { ...detailOriginRef.current, card: { ...detailOriginRef.current.card, image_path: null, imagePath: null } };
                                    }
                                    setCards((prev) => prev.map((card) => String(card.id) === cardId ? { ...card, image_path: null } : card));
                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === cardId ? { ...item, image_path: null, imagePath: null, image: null } : item));
                                }}
                                onOpenCards={() => { setReturnToDetail(detailOriginRef.current ? { ...detailOriginRef.current } : null); openCardLibrary(); }}
                                onReturnToLearn={() => {}}
                                onStatus={showToast}
                            />

                            <TrainerCardLibrarySheet
                                mediaCache={mediaCache}
                                open={openCards}
                                title={cardsLabel}
                                cardsLoadState={cardsLoadState}
                                cardsLoadError={cardsLoadError}
                                status={status}
                                groups={groups}
                                isSentenceTrainer={isSentenceTrainer}
                                mediaByCardId={Object.fromEntries(cardLibrary.visibleCards.flatMap((card) => {
                                    const media = getCardMediaUrl({ id: card.id, imagePath: card.image_path ?? null, audioPath: card.audio_path ?? null });
                                    return media ? [[String(card.id), media]] : [];
                                }))}
                                selectionMode={cardLibrary.selectionMode}
                                selectedIds={cardLibrary.selectedIds}
                                selectedTotalCount={cardLibrary.selectedTotalCount}
                                countLabel={cardLibrary.countLabel}
                                groupFilter={cardLibrary.groupFilter}
                                searchQuery={cardLibrary.searchQuery}
                                onSearchQueryChange={cardLibrary.setSearchQuery}
                                sortOrder={cardLibrary.sortOrder}
                                onSortOrderChange={cardLibrary.setSortOrder}
                                mediaFilter={cardLibrary.mediaFilter}
                                onMediaFilterChange={cardLibrary.setMediaFilter}
                                hasActiveGroupFilter={cardLibrary.hasActiveGroupFilter}
                                hasActiveMediaFilter={cardLibrary.hasActiveMediaFilter}
                                visibleCards={cardLibrary.visibleCards}
                                filteredCardsCount={cardLibrary.filteredCards.length}
                                canLoadMore={cardLibrary.canLoadMore}
                                onClose={() => {
                                    setOpenCards(false);
                                    detailOriginRef.current = null;
                                    setReturnToDetail(null);
                                    cardLibrary.resetForClose();
                                }}
                                onRetryLoad={() => void loadCards(undefined, { silent: true })}
                                onSelectionModeChange={cardLibrary.setSelectionMode}
                                onSelectVisible={cardLibrary.selectVisible}
                                onClearSelection={cardLibrary.clearSelection}
                                onDeleteSelected={() => {
                                    void deleteSelectedCards();
                                }}
                                onGroupFilterChange={cardLibrary.setGroupFilter}
                                onOpenDuplicateReview={cardLibrary.openDuplicateReview}
                                onOpenManageGroups={openManageGroups}
                                onLoadMore={() => void loadCards(undefined, { silent: true, append: true, offset: cardLibrary.cards.length })}
                                onToggleSelected={cardLibrary.toggleSelected}
                                onPlayAudio={playCardAudioIfExists}
                                onEditCard={(card) => {
                                    detailOriginRef.current = null;
                                    setReturnToDetail(null);
                                    cardFormRef.current?.openEdit(card, "cards");
                                    setOpenCards(false);
                                }}
                                onEditFromDetail={(card, note) => {
                                    detailOriginRef.current = { card, note };
                                    setReturnToDetail(null);
                                    cardFormRef.current?.openEdit(card, "cards");
                                    setOpenCards(false);
                                }}
                                returnToDetail={returnToDetail}
                                onDetailClosed={() => { detailOriginRef.current = null; setReturnToDetail(null); }}
                                onWordUnderstandingSaved={(cardId, enrichment) => {
                                    setCards((prev) => prev.map((card) => String(card.id) === cardId ? { ...card, word_enrichment: enrichment } : card));
                                }}
                                onWordUnderstandingRemoved={(cardId) => {
                                    patchResumeSnapshotCard(ownerKey, cardType, cardId, { word_enrichment: null });
                                    setCards((prev) => prev.map((card) => String(card.id) === cardId ? { ...card, word_enrichment: null } : card));
                                    setTodayItems((prev) => prev.map((item) => resolveCardId(item) === cardId ? { ...item, word_enrichment: null } : item));
                                }}
                                onDeleteCard={(cardId) => void deleteCard(cardId)}
                                onOpenCardGroupsEditor={openCardGroupsEditorForCard}
                                onCreateSentence={() => {
                                    setOpenCards(false);
                                    cardLibrary.resetForClose();
                                    cardFormRef.current?.openCreate();
                                }}
                            />

                            <ManageGroupsSheet
                                key={manageGroupsOpen ? "groups-open-session" : "groups-closed-session"}
                                open={manageGroupsOpen}
                                groups={groups}
                                cardType={cardType}
                                groupCardCounts={groupCardCounts}
                                onClose={() => setManageGroupsOpen(false)}
                                onUpdated={(nextGroups) => {
                                    setGroups(nextGroups);
                                    void loadCards(undefined, { silent: true });
                                }}
                                onOpenGroup={(groupId) => {
                                    cardLibrary.setGroupFilter([groupId]);
                                    setManageGroupsOpen(false);
                                    openCardLibrary();
                                }}
                            />
                            <DuplicateReviewSheet
                                open={cardLibrary.duplicateReviewOpen}
                                cardType={cardType}
                                onClose={cardLibrary.closeDuplicateReview}
                                onDeleted={async () => {
                                    await loadCards(undefined, { silent: true });
                                    await refreshSetupCounts();
                                }}
                            />

                            <FullScreenSheet
                                open={cardGroupsEditorOpen}
                                title="Gruppen auswählen"
                                onClose={() => {
                                    setCardGroupsEditorOpen(false);
                                    setCardGroupsCardId(null);
                                }}
                            >
                                <div className="space-y-4">
                                    <div className="rounded-xl border p-3">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div className="space-y-2">
                                                <div className="text-sm font-medium">Gruppen</div>
                                                <div className="flex min-h-7 flex-wrap items-center gap-1.5">
                                                    {cardGroupsSummary.visible.length > 0 ? (
                                                        <>
                                                            {cardGroupsSummary.visible.map((group: any) => <GroupBadge key={group.id} group={group} />)}
                                                            {cardGroupsSummary.overflow > 0 ? (
                                                                <span className="inline-flex h-6 items-center rounded-full border border-soft bg-surface px-2 text-[11px] font-medium text-muted">+{cardGroupsSummary.overflow}</span>
                                                            ) : null}
                                                        </>
                                                    ) : (
                                                        <span className="inline-flex h-6 items-center rounded-full border border-soft bg-surface px-2.5 text-[11px] font-medium text-muted">Keine Gruppe</span>
                                                    )}
                                                </div>
                                            </div>
                                            <CompactGroupPicker
                                                groups={groups}
                                                selectedIds={cardGroupsDraft}
                                                onChange={setCardGroupsDraft}
                                                cardType={cardType}
                                                triggerLabel="Gruppen bearbeiten"
                                                allowCreate
                                                onGroupCreated={(group) => setGroups((prev) => [...prev, group].sort((a, b) => a.name.localeCompare(b.name)))}
                                            />
                                        </div>
                                    </div>
                                    {cardGroupsStatus ? <p className="text-sm text-muted">{cardGroupsStatus}</p> : null}
                                    <div className="flex gap-2">
                                        <button type="button" className="btn btn-primary" onClick={saveCardGroups} disabled={savingCardGroups || cardGroupsUnchanged}>
                                            {savingCardGroups ? "Speichert…" : "Speichern"}
                                        </button>
                                        <button type="button" className="btn btn-ghost" onClick={() => setCardGroupsEditorOpen(false)}>Abbrechen</button>
                                    </div>
                                </div>
                            </FullScreenSheet>
                        </>
                    )}
            </div >
        </main >
    );
}
