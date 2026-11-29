"use client";

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import FullScreenSheet from "@/components/FullScreenSheet";
import ConfirmDialog from "@/components/ConfirmDialog";
import Image from "next/image";
import CardText from "@/components/ui/CardText";
import GroupBadge from "@/components/groups/GroupBadge";
import GroupColorDot from "@/components/groups/GroupColorDot";
import CompactGroupPicker from "@/components/groups/CompactGroupPicker";
import type { Group } from "@/lib/groups/types";
import { visibleBadgeSummary } from "@/lib/trainer/setup";
import type { CardType } from "@/lib/trainer/types";
import {
    createDraftFromTextState,
    extractCardGroupIds,
    hydrateTextStateFromCard,
    hydrateTextStateFromLearn,
    resolveExistingImagePath,
    type CardFormDraft,
} from "@/lib/trainer/cardFormState";
import { useTrainerCardDuplicateCheck } from "@/lib/trainer/useTrainerCardDuplicateCheck";
import { useTrainerCardFormNotes } from "@/lib/trainer/useTrainerCardFormNotes";
import { useTrainerCardMedia } from "@/lib/trainer/useTrainerCardMedia";
import { useTrainerCardSaveFlow } from "@/lib/trainer/useTrainerCardSaveFlow";
import IllustrationControls from "@/components/trainer/IllustrationControls";
import NoteEditor from "@/components/trainer/NoteEditor";
import SentenceExplanationContent from "@/components/trainer/SentenceExplanationContent";
import WordUnderstandingFeature from "@/components/trainer/WordUnderstandingFeature";
import SentenceFormDisclosure, { SentenceFeatureIcon, SentenceFormGroup } from "@/components/trainer/SentenceFormDisclosure";
import { parseSentenceExplanation, type SentenceExplanation } from "@/lib/sentence/explanation";
import { hasWordUnderstanding, type WordEnrichment } from "@/lib/word/understanding";
import { IMAGE_MIME_TYPES, imageLimitLabel, imageTooLarge } from "@/lib/cards/imageUploadPolicy";
import { focusNextSentence, languageBlocksSentenceSave, sentenceExplanationErrorCopy, sentencePairKey, shouldCheckSentenceLanguages, shouldShowGrammarTip, swapSentencePair, type SentenceLanguageValidation } from "@/lib/sentence/cardFormUx";
import { useCardMediaUrls } from "@/lib/trainer/useCardMediaUrls";
import CardImageLightbox from "@/components/trainer/CardImageLightbox";
import CardTextFormatToolbar from "@/components/trainer/CardTextFormatToolbar";
import FormattedCardText from "@/components/ui/FormattedCardText";
import { parseTextFormatting, remapTextFormatting, type TextFormatting } from "@/lib/cards/textFormatting";
// A new version gives users who missed the earlier subdued hint one clear introduction.
const GRAMMAR_TIP_SEEN_KEY = "sentence-grammar-tip-seen-v2";

type EditSource = "cards" | "create";

type EditFromLearnInput = {
    item: any;
    german: string;
    swahili: string;
    germanExample: string;
    swahiliExample: string;
};

export type TrainerCardFormSheetHandle = {
    openCreate: () => void;
    openEdit: (card: any, source?: EditSource) => void;
    openEditFromLearn: (input: EditFromLearnInput) => void;
};

type Props = {
    cardType: CardType;
    editTitle: string;
    createTitle: string;
    closeOnCreateSuccess?: boolean;
    onCreateFlowComplete?: () => void;
    saveCardLabel: string;
    groups: Group[];
    cards: any[];
    onGroupsChange: (groups: Group[]) => void;
    onRequestGroups?: () => void;
    onCreated: (card: any) => Promise<void> | void;
    onUpdated: (card: any, groups: Group[]) => Promise<void> | void;
    onDeleted: (cardId: string) => Promise<void> | void;
    onAudioUpdated: (cardId: string, audioPath: string | null) => void;
    onNoteSaved: (cardId: string, mainNotes: string) => void;
    onWordUnderstandingSaved: (cardId: string, enrichment: WordEnrichment) => void;
    onWordUnderstandingRemoved: (cardId: string) => void;
    onImageRemoved: (cardId: string) => void;
    onOpenCards: () => void;
    onReturnToLearn: () => void;
    onStatus: (message: string) => void;
    mediaCache?: ReturnType<typeof useCardMediaUrls>;
};

type Supplement = "grammar" | "word" | "notes" | "audio" | "group" | "image";

const TrainerCardFormSheet = forwardRef<TrainerCardFormSheetHandle, Props>(function TrainerCardFormSheet(
    {
        cardType,
        editTitle,
        createTitle,
        closeOnCreateSuccess = false,
        onCreateFlowComplete,
        saveCardLabel,
        groups,
        cards,
        onGroupsChange,
        onRequestGroups,
        onCreated,
        onUpdated,
        onDeleted,
        onAudioUpdated,
        onNoteSaved,
        onWordUnderstandingSaved,
        onWordUnderstandingRemoved,
        onImageRemoved,
        onOpenCards,
        onReturnToLearn,
        onStatus,
        mediaCache,
    },
    ref
) {
    // Owns the card create/edit workflow; parent only reacts to created/updated/deleted records.
    const [open, setOpen] = useState(false);
    const [german, setGerman] = useState("");
    const [swahili, setSwahili] = useState("");
    const [germanFormat, setGermanFormat] = useState<TextFormatting>([]);
    const [swahiliFormat, setSwahiliFormat] = useState<TextFormatting>([]);
    const [germanExample, setGermanExample] = useState("");
    const [swahiliExample, setSwahiliExample] = useState("");
    const [status, setStatus] = useState("");
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editImagePath, setEditImagePath] = useState<string | null>(null);
    const [imageMaxBytes, setImageMaxBytes] = useState<number | null>(null);
    const [imageUploadError, setImageUploadError] = useState<string | null>(null);
    const [removeImageConfirmOpen, setRemoveImageConfirmOpen] = useState(false);
    const [imagePreviewOpen, setImagePreviewOpen] = useState(false);
    const [removeImageBusy, setRemoveImageBusy] = useState(false);
    const [removeImageError, setRemoveImageError] = useState<string | null>(null);
    const removeImageLock = useRef(false);
    const [audioRemoveConfirmOpen, setAudioRemoveConfirmOpen] = useState(false);
    const [audioRemoveBusy, setAudioRemoveBusy] = useState(false);
    const [noteRemoveConfirmOpen, setNoteRemoveConfirmOpen] = useState(false);
    const [noteRemoveBusy, setNoteRemoveBusy] = useState(false);
    const [closeDecisionOpen, setCloseDecisionOpen] = useState(false);
    const [closeDecisionBusy, setCloseDecisionBusy] = useState(false);
    const closeAfterSaveRef = useRef(false);

    useEffect(() => {
        if (!open) setImagePreviewOpen(false);
    }, [open]);
    const [editSource, setEditSource] = useState<EditSource>("create");
    const [returnToLearn, setReturnToLearn] = useState(false);
    const [createDraft, setCreateDraft] = useState<CardFormDraft | null>(null);
    const [formGroupIds, setFormGroupIds] = useState<string[]>([]);
    const [editingOriginalGroupIds, setEditingOriginalGroupIds] = useState<string[]>([]);
    const [activeSupplement, setActiveSupplement] = useState<Supplement | null>(null);
    const [sentenceExplanation, setSentenceExplanation] = useState<SentenceExplanation | null>(null);
    const [wordEnrichment, setWordEnrichment] = useState<WordEnrichment | null>(null);
    const [explanationPreview, setExplanationPreview] = useState<SentenceExplanation | null>(null);
    const [explanationDirty, setExplanationDirty] = useState(false);
    const [explanationLoading, setExplanationLoading] = useState(false);
    const [explanationError, setExplanationError] = useState<string | null>(null);
    const [explanationFieldError, setExplanationFieldError] = useState<"german" | "swahili" | null>(null);
    const [grammarTipSeen, setGrammarTipSeen] = useState(true);
    const [languageValidation, setLanguageValidation] = useState<SentenceLanguageValidation | null>(null);
    const [languageValidationRetry, setLanguageValidationRetry] = useState(0);
    const [createSuccessVisible, setCreateSuccessVisible] = useState(false);
    const explanationLock = useRef(false);
    const explanationRequest = useRef(0);
    const germanInputRef = useRef<HTMLTextAreaElement>(null);
    const swahiliInputRef = useRef<HTMLTextAreaElement>(null);
    const germanWordInputRef = useRef<HTMLInputElement>(null);
    const swahiliWordInputRef = useRef<HTMLInputElement>(null);
    const grammarTriggerRef = useRef<HTMLButtonElement>(null);
    const grammarCreateRef = useRef<HTMLButtonElement>(null);
    const grammarCardRef = useRef<HTMLElement>(null);
    const sheetScrollRef = useRef<HTMLDivElement>(null);
    const imageCardRef = useRef<HTMLElement>(null);

    useEffect(() => {
        try { setGrammarTipSeen(window.localStorage.getItem(GRAMMAR_TIP_SEEN_KEY) === "1"); }
        catch { setGrammarTipSeen(false); }
    }, []);

    const {
        formNoteDraft,
        setFormNoteDraft,
        formNoteLoading,
        formNoteSaving,
        formNoteStatus,
        savedFormNote,
        formNoteDirty,
        formNoteLoadFailed,
        setFormNoteStatus,
        resetFormNotes,
        restoreDraftNote,
        hydrateFormNotes,
        loadFormNotes,
        saveFormNotes,
        removeFormNotes,
    } = useTrainerCardFormNotes(onNoteSaved);
    const {
        duplicateHint,
        duplicatePreview,
        duplicateCheckKind,
        duplicateCheckLoading,
        clearDuplicateCheck,
        setDuplicateHint,
        setDuplicateCheckKind,
        checkExistingGermanDetailed,
    } = useTrainerCardDuplicateCheck({ cardType, onStatus: setStatus });
    const localMediaCache = useCardMediaUrls();
    const { getCardMediaUrl, resolveCardMediaUrls } = mediaCache ?? localMediaCache;
    const media = useTrainerCardMedia({ onStatus: setStatus, onAudioUpdated: (cardId, audioPath) => {
        if (!mediaCache) localMediaCache.invalidateCardMediaUrl(cardId);
        onAudioUpdated(cardId, audioPath);
    } });
    const saveFlow = useTrainerCardSaveFlow({
        cardType,
        mode: editingId ? "update" : "create",
        text: { german, swahili, germanExample, swahiliExample, germanFormat, swahiliFormat },
        editingId,
        editingOriginalGroupIds,
        formGroupIds,
        groups,
        formNoteText: formNoteDraft.mainNotes,
        sentenceExplanation,
        sentenceExplanationDirty: explanationDirty,
        media: {
            imageFile: media.imageFile,
            pendingAudioBlob: media.pendingAudioBlob,
            pendingAudioType: media.pendingAudioType,
            uploadImage: media.uploadImage,
            clearCreateAudio: media.discardPendingAudio,
            savePendingAudioForEdit: media.savePendingAudioForEdit,
        },
        checkExistingGerman: checkExistingGermanDetailed,
        saveFormNotes,
        onCreated,
        onUpdated,
        onCreateSuccess: handleCreateSuccess,
        onUpdateSuccess: handleUpdateSuccess,
        onCreatePartialSuccess: handleCreatePartialSuccess,
        onUpdatePartialSuccess: handleUpdatePartialSuccess,
        setDuplicateHint,
        setDuplicateCheckKind,
    });
    useEffect(() => {
        if (!saveFlow.imageUploadError) return;
        setImageUploadError(saveFlow.imageUploadError === "image_too_large"
            ? `Das Bild ist zu groß.${imageMaxBytes !== null ? ` Maximal erlaubt sind ${imageLimitLabel(imageMaxBytes)}. Bitte wähle ein kleineres Bild.` : " Bitte wähle ein kleineres Bild."}`
            : "Das Bild konnte nicht hochgeladen werden. Bitte versuche es erneut.");
        setActiveSupplement("image");
        window.requestAnimationFrame(() => imageCardRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }));
    }, [saveFlow.imageUploadError, imageMaxBytes]);

    async function selectImageFile(file: File | null) {
        if (!file) return;
        setImageUploadError(null);
        if (!IMAGE_MIME_TYPES.includes(file.type as typeof IMAGE_MIME_TYPES[number])) {
            setImageUploadError("Bitte wähle ein JPG-, PNG- oder WebP-Bild.");
            return;
        }
        let maxBytes = imageMaxBytes;
        if (maxBytes === null) {
            try {
                const response = await fetch("/api/upload-image", { cache: "no-store" });
                if (!response.ok) throw new Error("image_policy_unavailable");
                const policy = await response.json() as { maxBytes?: number | null };
                maxBytes = typeof policy.maxBytes === "number" ? policy.maxBytes : null;
                setImageMaxBytes(maxBytes);
            } catch {
                media.setImageFile(null);
                setImageUploadError("Bild-Upload ist gerade nicht verfügbar. Du kannst die Karte ohne Bild speichern.");
                setActiveSupplement("image");
                return;
            }
        }
        if (imageTooLarge(file.size, maxBytes)) {
            setImageUploadError(`Das Bild ist zu groß. Maximal erlaubt sind ${imageLimitLabel(maxBytes)}. Bitte wähle ein kleineres Bild.`);
            return;
        }
        media.discardIllustration();
        media.setImageFile(file);
    }

    const editingImagePath = editingId ? editImagePath : null;
    const editingMedia = getCardMediaUrl({ id: editingId, imagePath: editingImagePath, audioPath: media.editAudioPath });
    useEffect(() => {
        if (!open) return;
        const duplicates = Array.isArray(duplicatePreview) ? duplicatePreview.slice(0, 5) : [];
        void resolveCardMediaUrls([
            { id: editingId, imagePath: editingImagePath, audioPath: media.editAudioPath },
            ...duplicates.map((card) => ({ id: card.id, imagePath: card.image_path ?? null, audioPath: card.audio_path ?? null })),
        ]).catch(() => {});
    }, [duplicatePreview, editingId, editingImagePath, media.editAudioPath, open, resolveCardMediaUrls]);
    const formSelectedGroups = useMemo(
        () => groups.filter((group) => formGroupIds.includes(group.id)),
        [groups, formGroupIds]
    );
    const formGroupSummary = useMemo(() => visibleBadgeSummary(formSelectedGroups, 2), [formSelectedGroups]);
    const isSentence = cardType === "sentence";
    const pairKey = sentencePairKey(german, swahili);
    const needsLanguageCheck = shouldCheckSentenceLanguages(isSentence, german, swahili);
    const currentLanguageValidation = languageValidation?.pairKey === pairKey ? languageValidation : null;
    const languageSaveBlocked = languageBlocksSentenceSave(needsLanguageCheck, pairKey, currentLanguageValidation);
    const likelySwapped = currentLanguageValidation?.status === "likely_swapped";
    const otherLanguageMismatch = currentLanguageValidation?.status === "language_mismatch";
    const languageCheckUnavailable = currentLanguageValidation?.status === "unavailable";
    const showGrammarTip = !languageSaveBlocked && shouldShowGrammarTip({
        isSentence, editingId, german, swahili, hasExplanation: Boolean(sentenceExplanation), tipSeen: grammarTipSeen,
    });
    useEffect(() => {
        if (!open || !isSentence || !german.trim() || !swahili.trim()) {
            setLanguageValidation(null);
            return;
        }
        const key = sentencePairKey(german, swahili);
        const controller = new AbortController();
        let cancelled = false;
        setLanguageValidation({ pairKey: key, status: "checking" });
        const timer = window.setTimeout(async () => {
            try {
                const response = await fetch("/api/sentence/language-check", {
                    method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
                    body: JSON.stringify({ type: "sentence", german, swahili }),
                });
                const result = await response.json().catch(() => null) as { status?: string; reason?: string } | null;
                if (cancelled) return;
                if (!response.ok || !result || (result.status !== "ok" && !(result.status === "input_issue" && (result.reason === "likely_swapped" || result.reason === "language_mismatch")))) {
                    setLanguageValidation({ pairKey: key, status: "unavailable" });
                    return;
                }
                const status = result.status === "input_issue" ? result.reason as "likely_swapped" | "language_mismatch" : "ok";
                setLanguageValidation({ pairKey: key, status });
            } catch {
                if (!cancelled) setLanguageValidation({ pairKey: key, status: "unavailable" });
            }
        }, 700);
        return () => { cancelled = true; controller.abort(); window.clearTimeout(timer); };
    }, [open, isSentence, german, swahili, languageValidationRetry]);
    useEffect(() => {
        if (!open || !showGrammarTip || activeSupplement === "grammar") return;
        const timer = window.setTimeout(() => {
            const scroll = sheetScrollRef.current;
            const card = grammarCardRef.current;
            if (!scroll || !card) return;
            const viewport = scroll.getBoundingClientRect();
            const target = card.getBoundingClientRect();
            if (target.bottom > viewport.bottom - 16) {
                const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
                scroll.scrollBy({ top: target.bottom - viewport.bottom + 24, behavior: reducedMotion ? "auto" : "smooth" });
            }
        }, 140);
        return () => window.clearTimeout(timer);
    }, [open, showGrammarTip, activeSupplement]);
    useEffect(() => {
        if (isSentence && duplicateHint && (duplicateCheckKind === "strict" || duplicateCheckKind === "failure")) {
            sheetScrollRef.current?.scrollTo({ top: 0, behavior: "auto" });
        }
    }, [isSentence, duplicateHint, duplicateCheckKind]);
    const toggleSupplement = (section: Supplement) => setActiveSupplement((current) => {
        if (media.isRecording && current === "audio") return current;
        if (section === "group" && current !== "group") onRequestGroups?.();
        return current === section ? null : section;
    });

    function resetForCreate() {
        setAudioRemoveConfirmOpen(false);
        setNoteRemoveConfirmOpen(false);
        setCloseDecisionOpen(false);
        setImageUploadError(null);
        setRemoveImageError(null);
        setRemoveImageConfirmOpen(false);
        setActiveSupplement(null);
        setCreateSuccessVisible(false);
        setLanguageValidation(null);
        setExplanationFieldError(null);
        resetExplanation();
        setWordEnrichment(null);
        setStatus("");
        saveFlow.resetSaveFeedback();
        clearDuplicateCheck();
        media.resetMediaInputs();
        setEditSource("create");
        setEditingId(null);
        setEditImagePath(null);
        setReturnToLearn(false);
        setFormGroupIds([]);
        setEditingOriginalGroupIds([]);
        setGerman("");
        setSwahili("");
        setGermanFormat([]);
        setSwahiliFormat([]);
        setGermanExample("");
        setSwahiliExample("");
        resetFormNotes();
    }

    function resetExplanation(value: unknown = null) {
        explanationRequest.current++;
        setSentenceExplanation(parseSentenceExplanation(value));
        setExplanationPreview(null);
        setExplanationError(null);
        setExplanationFieldError(null);
        setExplanationDirty(false);
    }

    function markGrammarTipSeen() {
        setGrammarTipSeen(true);
        try { window.localStorage.setItem(GRAMMAR_TIP_SEEN_KEY, "1"); } catch { /* Browser storage is optional. */ }
    }

    async function generateSentenceExplanation() {
        if (explanationLock.current || cardType !== "sentence" || languageSaveBlocked) return;
        if (!german.trim()) {
            setExplanationFieldError("german");
            setExplanationError("Bitte gib zuerst den deutschen Satz ein.");
            germanInputRef.current?.focus();
            return;
        }
        if (!swahili.trim()) {
            setExplanationFieldError("swahili");
            setExplanationError("Bitte gib zuerst den Kiswahili-Satz ein.");
            swahiliInputRef.current?.focus();
            return;
        }
        markGrammarTipSeen();
        setExplanationFieldError(null);
        explanationLock.current = true;
        setExplanationLoading(true);
        setExplanationPreview(null);
        setExplanationError(null);
        const requestId = ++explanationRequest.current;
        try {
            const response = await fetch("/api/sentence/explanation/generate", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ type: "sentence", german, swahili }),
            });
            const data = await response.json().catch(() => ({})) as { explanation?: unknown; code?: string; status?: string; reason?: string };
            if (!response.ok) {
                if (requestId === explanationRequest.current) setExplanationError(sentenceExplanationErrorCopy(data.code));
                return;
            }
            if (data.status === "input_issue" && data.reason === "likely_swapped") {
                if (requestId === explanationRequest.current) {
                    setLanguageValidation({ pairKey: sentencePairKey(german, swahili), status: "likely_swapped" });
                    setExplanationError(null);
                }
                return;
            }
            const parsed = parseSentenceExplanation(data.explanation);
            if (!parsed) {
                if (requestId === explanationRequest.current) setExplanationError(sentenceExplanationErrorCopy("invalid_explanation"));
                return;
            }
            if (requestId === explanationRequest.current) setExplanationPreview(parsed);
        } catch {
            if (requestId === explanationRequest.current) setExplanationError(sentenceExplanationErrorCopy("network"));
        } finally {
            explanationLock.current = false;
            setExplanationLoading(false);
        }
    }

    function acceptSentenceExplanation() {
        if (!explanationPreview) return;
        setSentenceExplanation(explanationPreview);
        setExplanationPreview(null);
        setExplanationDirty(true);
    }

    function removeSentenceExplanation() {
        setSentenceExplanation(null);
        setExplanationPreview(null);
        setExplanationDirty(true);
    }

    function showToast(message: string) {
        setStatus(message);
        window.setTimeout(() => setStatus(""), 2500);
    }

    async function removeImage() {
        if (!editingId || !editingImagePath || removeImageLock.current) return;
        removeImageLock.current = true;
        setRemoveImageBusy(true);
        setRemoveImageError(null);
        try {
            const response = await fetch("/api/cards", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id: editingId, imagePath: null }),
            });
            if (!response.ok) throw new Error("remove_image_failed");
            const body = await response.json() as { card?: { image_path?: string | null } };
            if (body.card?.image_path !== null) throw new Error("remove_image_failed");
            media.resetImageInputs();
            setEditImagePath(null);
            onImageRemoved(editingId);
            setRemoveImageConfirmOpen(false);
            showToast("Bild entfernt.");
        } catch {
            setRemoveImageError("Das Bild konnte nicht entfernt werden. Bitte versuche es erneut.");
            setRemoveImageConfirmOpen(false);
        } finally {
            removeImageLock.current = false;
            setRemoveImageBusy(false);
        }
    }

    function handleCreateSuccess() {
        const shouldClose = closeOnCreateSuccess || closeAfterSaveRef.current;
        resetExplanation();
        setWordEnrichment(null);
        setLanguageValidation(null);
        setStatus("");
        saveFlow.resetSaveFeedback();
        setCreateSuccessVisible(true);
        setActiveSupplement(null);
        media.setImageFile(null);
        clearDuplicateCheck();
        setGerman("");
        setSwahili("");
        setGermanFormat([]);
        setSwahiliFormat([]);
        setGermanExample("");
        setSwahiliExample("");
        media.resetMediaInputs();
        setEditingId(null);
        setEditImagePath(null);
        setFormGroupIds([]);
        setEditingOriginalGroupIds([]);
        resetFormNotes();
        clearDuplicateCheck();
        if (!shouldClose) {
            window.requestAnimationFrame(() => {
                if (isSentence) focusNextSentence(sheetScrollRef.current, germanInputRef.current);
                else { sheetScrollRef.current?.scrollTo({ top: 0, behavior: "auto" }); germanWordInputRef.current?.focus(); }
            });
        }
        if (shouldClose) {
            setOpen(false);
            onCreateFlowComplete?.();
        }
    }

    function handleCreatePartialSuccess(created: any) {
        const createdCardId = created?.id ? String(created.id) : null;
        if (createdCardId) {
            setEditingId(createdCardId);
            setEditSource("create");
        }
    }

    function clearUpdatedFormFields() {
        resetExplanation();
        setGerman("");
        setSwahili("");
        setGermanFormat([]);
        setSwahiliFormat([]);
        setGermanExample("");
        setSwahiliExample("");
        media.setImageFile(null);
        media.discardIllustration();
        clearDuplicateCheck();
    }

    function handleUpdateSuccess(_updated: any, nextGroups: Group[]) {
        showToast("Karte aktualisiert ✅");
        setStatus("Karte aktualisiert ✅");
        setEditingOriginalGroupIds(nextGroups.map((group) => group.id));
        clearUpdatedFormFields();

        if (returnToLearn) {
            setOpen(false);
            cancelEdit();
            media.resetMediaInputs();
            resetFormNotes();
            setReturnToLearn(false);
            setStatus("");
            onReturnToLearn();
            return;
        }

        if (editSource === "create" && !closeAfterSaveRef.current) {
            setOpen(true);
            setCreateDraft(null);
            setEditingId(null);
            media.setEditAudioPath(null);
            setFormGroupIds([]);
            setEditingOriginalGroupIds([]);
            resetFormNotes();
            setGerman("");
            setSwahili("");
        setGermanFormat([]);
        setSwahiliFormat([]);
            setGermanExample("");
            setSwahiliExample("");
                media.resetImageInputs();
            clearDuplicateCheck();
            media.setPendingAudioBlob(null);
            media.setPendingAudioType(null);
            setStatus("Duplikat aktualisiert ✅");
            return;
        }

        setOpen(false);
        setFormGroupIds([]);
        setEditingOriginalGroupIds([]);
        resetFormNotes();
        onStatus("Karte aktualisiert ✅");
        onOpenCards();
    }

    function handleUpdatePartialSuccess(_updated: any, nextGroups: Group[]) {
        setEditingOriginalGroupIds(nextGroups.map((group) => group.id));
    }

    function handlePrimaryFieldChange(setter: (value: string) => void, value: string) {
        if (setter === setGerman) setGermanFormat((current) => remapTextFormatting(current, german, value));
        if (setter === setSwahili) setSwahiliFormat((current) => remapTextFormatting(current, swahili, value));
        setter(value);
        setLanguageValidation(null);
        setExplanationFieldError(null);
        setExplanationError(null);
        setCreateSuccessVisible(false);
        if (cardType === "sentence") {
            explanationRequest.current++;
            setExplanationPreview(null);
            setSentenceExplanation(null);
            setExplanationDirty(true);
        }
        media.discardIllustration();
        clearDuplicateCheck();
        saveFlow.clearFeedbackForInputChange();
    }

    function swapSentenceLanguages() {
        if (!isSentence) return;
        const swapped = swapSentencePair({ german, swahili });
        const previousGermanFormat = germanFormat;
        setGermanFormat(swahiliFormat);
        setSwahiliFormat(previousGermanFormat);
        setGerman(swapped.german);
        setSwahili(swapped.swahili);
        setLanguageValidation(null);
        setExplanationFieldError(null);
        setExplanationError(null);
        setExplanationPreview(null);
        setSentenceExplanation(null);
        setExplanationDirty(true);
        explanationRequest.current++;
        clearDuplicateCheck();
        saveFlow.clearFeedbackForInputChange();
        window.requestAnimationFrame(() => germanInputRef.current?.focus());
    }

    function startEdit(card: any, source: EditSource = "cards") {
        setAudioRemoveConfirmOpen(false);
        setNoteRemoveConfirmOpen(false);
        setCloseDecisionOpen(false);
        setImageUploadError(null);
        setRemoveImageError(null);
        setRemoveImageConfirmOpen(false);
        setActiveSupplement(null);
        setCreateSuccessVisible(false);
        setLanguageValidation(null);
        resetExplanation(card.sentence_explanation);
        setWordEnrichment(hasWordUnderstanding(card.word_enrichment) ? card.word_enrichment : null);
        const nextGroupIds = extractCardGroupIds(card);
        const textState = hydrateTextStateFromCard(card);
        setEditSource(source);
        setEditingId(String(card.id));
        setEditImagePath(resolveExistingImagePath(card));
        setGerman(textState.german);
        setSwahili(textState.swahili);
        setGermanFormat(parseTextFormatting(card.german_format, textState.german) ?? []);
        setSwahiliFormat(parseTextFormatting(card.swahili_format, textState.swahili) ?? []);
        setGermanExample(textState.germanExample);
        setSwahiliExample(textState.swahiliExample);
        setActiveSupplement(null);
        clearDuplicateCheck();
        media.resetImageInputs();
        media.setEditAudioPath(card.audio_path ?? null);
        setFormGroupIds(nextGroupIds);
        setEditingOriginalGroupIds(nextGroupIds);
        setStatus("");
        saveFlow.resetSaveFeedback();
        resetFormNotes();
        if (card.note_preview !== undefined) hydrateFormNotes(card.note_preview?.main_notes ?? "");
        else if (card.id) void loadFormNotes(String(card.id));

    }

    function startEditFromLearn({ item, german, swahili, germanExample, swahiliExample }: EditFromLearnInput) {
        setAudioRemoveConfirmOpen(false);
        setNoteRemoveConfirmOpen(false);
        setCloseDecisionOpen(false);
        if (!item) return;
        setImageUploadError(null);
        setRemoveImageError(null);
        setRemoveImageConfirmOpen(false);
        setActiveSupplement(null);
        setCreateSuccessVisible(false);
        setLanguageValidation(null);
        resetExplanation(item.sentence_explanation);
        setWordEnrichment(hasWordUnderstanding(item.word_enrichment) ? item.word_enrichment : null);
        const cardId = String(item.cardId ?? item.id);
        const nextGroupIds = extractCardGroupIds(item);
        const textState = hydrateTextStateFromLearn({ german, swahili, germanExample, swahiliExample });

        setReturnToLearn(true);
        setEditSource("cards");
        setEditingId(cardId);
        setEditImagePath(resolveExistingImagePath(item));
        media.resetImageInputs();
        setGerman(textState.german);
        setSwahili(textState.swahili);
        setGermanFormat(parseTextFormatting(item.german_format, textState.german) ?? []);
        setSwahiliFormat(parseTextFormatting(item.swahili_format, textState.swahili) ?? []);
        setGermanExample(textState.germanExample);
        setSwahiliExample(textState.swahiliExample);
        setActiveSupplement(null);
        media.setEditAudioPath(item.audio_path ?? null);
        setFormGroupIds(nextGroupIds);
        setEditingOriginalGroupIds(nextGroupIds);
        clearDuplicateCheck();
        saveFlow.resetSaveFeedback();
        resetFormNotes();
        if (item.note_preview !== undefined) hydrateFormNotes(item.note_preview?.main_notes ?? "");
        else void loadFormNotes(cardId);

        media.discardIllustration();
        setOpen(true);
    }

    useImperativeHandle(ref, () => ({
        openCreate() {
            resetForCreate();
            setOpen(true);
        },
        openEdit(card, source = "cards") {
            startEdit(card, source);
            setOpen(true);
        },
        openEditFromLearn(input) {
            startEditFromLearn(input);
        },
    }));

    function cancelEdit() {
        setEditingId(null);
        setWordEnrichment(null);
        setEditImagePath(null);
        setGerman("");
        setSwahili("");
        setGermanFormat([]);
        setSwahiliFormat([]);
        setGermanExample("");
        setSwahiliExample("");
        setFormGroupIds([]);
        setEditingOriginalGroupIds([]);
        media.setImageFile(null);
        clearDuplicateCheck();
        media.setEditAudioPath(null);
        setStatus("");
        saveFlow.resetSaveFeedback();
    }

    function handleCancelEdit() {
        if (saveFlow.isSaveBusy || formNoteSaving || media.audioUploading || audioRemoveBusy || noteRemoveBusy) return;
        if (media.isRecording) { setStatus("Bitte Aufnahme zuerst stoppen."); return; }
        if (formNoteDirty || media.pendingAudioBlob) { setCloseDecisionOpen(true); return; }
        closeEditNow();
    }

    function closeEditNow() {
        if (returnToLearn) {
            setReturnToLearn(false);
            setOpen(false);
            cancelEdit();
            media.resetMediaInputs();
            resetFormNotes();
            onReturnToLearn();
            return;
        }

        if (editSource === "create" && editingId && createDraft) {
            setEditingId(null);
            media.setEditAudioPath(null);
            setGerman(createDraft.german);
            setSwahili(createDraft.swahili);
            setGermanFormat(createDraft.germanFormat ?? []);
            setSwahiliFormat(createDraft.swahiliFormat ?? []);
            setGermanExample(createDraft.germanExample);
            setSwahiliExample(createDraft.swahiliExample);
            setActiveSupplement(null);
            restoreDraftNote(createDraft.note);
            setCreateDraft(null);
            setFormGroupIds([]);
            setEditingOriginalGroupIds([]);
            media.resetImageInputs();
            clearDuplicateCheck();
            media.setPendingAudioBlob(null);
            media.setPendingAudioType(null);
            setStatus("");
            return;
        }

        if (editSource === "create" && !editingId) {
            setOpen(false);
            setGerman("");
            setSwahili("");
        setGermanFormat([]);
        setSwahiliFormat([]);
            setGermanExample("");
            setSwahiliExample("");
                setFormGroupIds([]);
            setEditingOriginalGroupIds([]);
            resetFormNotes();
            media.resetMediaInputs();
            clearDuplicateCheck();
            setStatus("");
            onCreateFlowComplete?.();
            return;
        }

        setOpen(false);
        cancelEdit();
        media.resetImageInputs();
        resetFormNotes();
        media.resetAudioInputs();
        onOpenCards();
    }

    async function saveAndClose() {
        if (closeDecisionBusy) return;
        setCloseDecisionOpen(false);
        if (!canSaveNoteDraft()) return;
        setCloseDecisionBusy(true);
        closeAfterSaveRef.current = true;
        try { await saveFlow.saveCard(); }
        finally { closeAfterSaveRef.current = false; setCloseDecisionBusy(false); }
    }

    function canSaveNoteDraft() {
        if (formNoteLoading || formNoteLoadFailed) {
            setFormNoteStatus("Notiz nicht geladen. Bitte erneut laden, bevor du die Karte speicherst.");
            setActiveSupplement("notes");
            return false;
        }
        if (editingId && savedFormNote.trim() && !formNoteDraft.mainNotes.trim()) {
            setFormNoteStatus("Zum Entfernen bitte „Notiz entfernen“ wählen oder den Entwurf verwerfen.");
            setActiveSupplement("notes");
            return false;
        }
        return true;
    }

    function saveCardWithNoteGuard(skipWarning = false) {
        if (!canSaveNoteDraft()) return;
        if (skipWarning) void saveFlow.saveDespiteWarning();
        else void saveFlow.saveCard();
    }

    async function confirmRemoveAudio() {
        if (!editingId || audioRemoveBusy || media.audioUploading || media.pendingAudioBlob) return;
        setAudioRemoveBusy(true);
        try { await media.removeAudioForEdit(editingId); setAudioRemoveConfirmOpen(false); }
        finally { setAudioRemoveBusy(false); }
    }

    async function confirmRemoveNote() {
        if (!editingId || noteRemoveBusy || formNoteSaving || saveFlow.isSaveBusy) return;
        setNoteRemoveBusy(true);
        try { await removeFormNotes(editingId); setNoteRemoveConfirmOpen(false); }
        finally { setNoteRemoveBusy(false); }
    }

    async function deleteEditingCard() {
        if (saveFlow.isSaveBusy || formNoteSaving || media.audioUploading || media.isRecording) return;
        if (!editingId) return;
        const yes = confirm("Karte wirklich löschen?");
        if (!yes) return;

        const res = await fetch(
            `/api/cards?id=${encodeURIComponent(editingId)}`,
            { method: "DELETE" }
        );
        const json = await res.json();

        if (!res.ok) {
            setStatus(json?.error || "Löschen fehlgeschlagen.");
            return;
        }

        const deletedId = editingId;
        await onDeleted(deletedId);
        setOpen(false);
        cancelEdit();
        media.resetImageInputs();
        media.resetAudioInputs();
        resetFormNotes();
    }

    const topStatusText = isSentence && (duplicateCheckKind === "strict" || duplicateCheckKind === "failure") ? null
        : saveFlow.saveStatusCopy?.message ?? (duplicateCheckLoading ? (isSentence ? "Prüfe auf vorhandene Satzkarten …" : "Prüfe auf ähnliche Karten …") : status);
    const topStatusDetail = saveFlow.saveStatusCopy?.detail ?? (status === "Karte gespeichert ✅" ? "Du kannst direkt die nächste Karte anlegen." : null);
    const topStatusTone = saveFlow.saveStatus === "error"
        ? "border-red-200 bg-red-50 text-red-800"
        : saveFlow.saveStatus === "partial_success"
            ? "border-yellow-300 bg-yellow-50 text-yellow-900"
            : duplicateCheckKind === "failure"
                ? "border-red-200 bg-red-50 text-red-800"
                : saveFlow.saveStatus === "success" || status.includes("✅")
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-soft bg-surface-elevated text-primary";
    const duplicatePanelTone = duplicateCheckKind === "strict"
        ? "border-yellow-300 bg-yellow-50"
        : duplicateCheckKind === "failure"
            ? "border-red-200 bg-red-50"
            : "border-soft bg-surface-elevated";

    function openDuplicateCard(card: any) {
        setCreateDraft(createDraftFromTextState({ german, swahili, germanExample, swahiliExample, germanFormat, swahiliFormat }, formNoteDraft.mainNotes));
        const full = cards.find((entry) => String(entry.id) === String(card.id)) ?? card;
        startEdit(full, "create");
        clearDuplicateCheck();
        setOpen(true);
    }

    const duplicateFeedbackPanel = duplicateHint ? isSentence ? (
        <div className="sentence-success-banner mb-4 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 shadow-[0_8px_24px_rgba(120,79,22,0.10)]" role="alert" data-testid="sentence-duplicate-warning">
            <div className="flex items-start gap-3">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-amber-100 text-sm font-bold" aria-hidden="true">!</span>
                <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{duplicateHint}</p>
                    {duplicateCheckKind === "failure" ? <p className="mt-1 text-xs">Bitte versuche die Prüfung erneut.</p> : null}
                    {duplicateCheckKind === "strict" && Array.isArray(duplicatePreview) && duplicatePreview.length > 0 ?
                        <p className="mt-1 truncate text-xs">{duplicatePreview[0].german_text} · {duplicatePreview[0].swahili_text}</p> : null}
                </div>
            </div>
            <div className="mt-3 flex flex-wrap gap-2 pl-11">
                {duplicateCheckKind === "strict" && Array.isArray(duplicatePreview) && duplicatePreview[0] ?
                    <button type="button" className="btn btn-primary min-h-11 text-xs" onClick={() => openDuplicateCard(duplicatePreview[0])}>Vorhandene Karte öffnen</button> : null}
                {duplicateCheckKind === "failure" ?
                    <button type="button" className="btn btn-secondary min-h-11 text-xs" onClick={() => void checkExistingGermanDetailed(german, swahili, editingId)}>Erneut prüfen</button> : null}
                <button type="button" className="btn btn-ghost min-h-11 text-xs" onClick={() => { clearDuplicateCheck(); germanInputRef.current?.focus(); }}>Eingabe ändern</button>
            </div>
        </div>
    ) : (
        <div
            className={`mt-4 rounded-xl border p-4 space-y-3 ${duplicatePanelTone}`}
            aria-live={duplicateCheckKind === "strict" ? "assertive" : "polite"}
        >
            <p className="text-sm font-medium">{duplicateHint}</p>
            {duplicateCheckKind === "similar" ? (
                <p className="text-xs text-muted">Nicht zwingend eine Dublette – bitte kurz prüfen.</p>
            ) : null}
            {duplicateCheckKind === "failure" ? (
                <p className="text-xs text-muted">{isSentence ? "Bitte versuche die Prüfung erneut." : "Du kannst trotzdem speichern, aber die Prüfung wurde nicht vollständig ausgeführt."}</p>
            ) : null}

            {Array.isArray(duplicatePreview) && duplicatePreview.length > 0 && (
                <div className="space-y-2">
                    <p className="text-xs text-muted">
                        {duplicateCheckKind === "similar" ? "Ähnliche vorhandene Karten:" : "Bereits vorhandene Karten:"}
                    </p>

                    {duplicatePreview.slice(0, 5).map((card) => {
                        const imageUrl = getCardMediaUrl({ id: card.id, imagePath: card.image_path, audioPath: card.audio_path })?.imageUrl ?? null;
                        return <button
                            key={card.id}
                            type="button"
                            className="w-full flex items-center gap-3 rounded-lg border bg-surface p-2 text-left hover:bg-surface transition"
                            onClick={() => openDuplicateCard(card)}
                        >
                            {card.image_path && imageUrl ? (
                                <Image src={imageUrl} alt="Bild" width={40} height={40} unoptimized className="w-10 h-10 rounded-md object-cover border" />
                            ) : (
                                <div className="w-10 h-10 rounded-md border bg-surface flex items-center justify-center text-xs text-muted">
                                    –
                                </div>
                            )}

                            <div className="text-sm min-w-0" >
                                <CardText className="font-medium">{card.german_text}</CardText>
                                <CardText className="text-muted">{card.swahili_text}</CardText>
                                {isSentence && duplicateCheckKind === "strict" ? <span className="mt-1 block text-xs font-semibold">Vorhandene Karte öffnen</span> : null}
                            </div>
                        </button>;
                    })}
                </div>
            )}

            <div className="flex gap-2 pt-2">
                <button
                    className="btn btn-ghost flex-1 text-sm"
                    onClick={() => {
                        clearDuplicateCheck();
                    }}
                >
                    Korrigieren
                </button>

                {!isSentence ? <button
                    className="btn btn-primary flex-1 text-sm"
                    onClick={() => saveCardWithNoteGuard(true)}
                    disabled={saveFlow.isSaveBusy}
                >
                    Trotzdem speichern
                </button> : null}
            </div>
        </div>
    ) : null;

    const formActionButtons = <div className={isSentence ? "grid grid-cols-2 gap-3 sm:gap-4" : "word-action-footer"} data-testid={isSentence ? "sentence-action-footer" : "word-action-footer"}>
        <button
            className={`btn btn-primary min-h-12 py-3 text-sm active:scale-[0.99] sm:text-base disabled:bg-surface-elevated disabled:text-muted disabled:border ${isSentence ? "shadow-[0_7px_17px_rgba(191,84,32,0.20)]" : ""}`}
            onClick={() => saveCardWithNoteGuard()}
            disabled={!german.trim() || !swahili.trim() || saveFlow.isSaveBusy || formNoteLoading || formNoteSaving || media.audioUploading || media.isRecording || media.generationLoading || Boolean(media.generatedPreview) || explanationLoading || languageSaveBlocked}
            type="button"
        >
            {editingId ? "Speichern" : saveCardLabel}
        </button>
        <button className="btn btn-ghost min-h-12 py-3 text-sm active:scale-[0.99] sm:text-base" type="button" onClick={handleCancelEdit} disabled={saveFlow.isSaveBusy || formNoteSaving || media.audioUploading}>
            Abbrechen
        </button>
        {isSentence && languageSaveBlocked ? <p className="col-span-2 -mt-1 text-center text-xs font-medium text-[color:var(--accent-danger-strong)]" role="status">
            {likelySwapped || otherLanguageMismatch ? "Bitte korrigiere zuerst die Sprachzuordnung." : languageCheckUnavailable ? "Sprachzuordnung nicht geprüft. Bitte erneut prüfen oder Eingaben ändern." : "Sprachzuordnung wird geprüft …"}
        </p> : null}
    </div>;

    const imageFeature = (
        <SentenceFormDisclosure
            sentence={isSentence}
            title={isSentence ? "Bild" : "Illustration"}
            icon="image"
            present={Boolean(media.imageFile || editingImagePath)}
            featured={false}
            badge={!isSentence && !editingImagePath && !media.imageFile ? "Empfohlen" : undefined}
            description={!isSentence ? "Ein klares Lernbild macht das Wort leichter merkbar." : undefined}
            open={activeSupplement === "image"}
            onToggle={() => toggleSupplement("image")}
            sectionRef={imageCardRef}
        >
            {cardType === "vocab" ? <IllustrationControls
                canGenerate={Boolean(german.trim() && swahili.trim())}
                loading={media.generationLoading}
                cooldownSeconds={media.generationCooldownSeconds}
                preview={media.generatedPreview}
                error={media.generationError}
                currentImageUrl={editingMedia?.imageUrl ?? null}
                selectedImageUrl={media.previewUrl}
                selectedImagePending={Boolean(media.imageFile)}
                uploadHint={`JPG, PNG oder WebP${imageMaxBytes !== null ? ` · maximal ${imageLimitLabel(imageMaxBytes)}` : ""}`}
                onGenerate={() => void media.generateIllustration(german, swahili)}
                onAccept={media.acceptIllustration}
                onDiscard={media.discardIllustration}
                onPreviewImage={!media.imageFile && editingMedia?.imageUrl ? () => setImagePreviewOpen(true) : undefined}
            /> : <>
                <div className="illustration-upload pt-1">
                    <p className="text-xs text-muted">Wähle ein Bild für diese Karte aus.</p>
                    <p className="mt-1 text-xs text-muted">JPG, PNG oder WebP{imageMaxBytes !== null ? ` · maximal ${imageLimitLabel(imageMaxBytes)}` : ""}</p>
                    <label htmlFor="trainer-card-image-upload" className="btn btn-secondary mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2">
                        <SentenceFeatureIcon name="image" className="h-4 w-4" />Eigenes Bild verwenden
                    </label>
                    {media.previewUrl ? <Image src={media.previewUrl} alt="Neues Bild ausgewählt" width={128} height={128} unoptimized className="mt-3 h-32 w-32 rounded-xl border object-cover" /> : null}
                </div>
                {editingImagePath && editingMedia?.imageUrl ? <div className="mt-4"><div className="mb-2 text-xs text-muted">Aktuelles Bild</div><button type="button" className="block w-full cursor-zoom-in rounded-2xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent-primary)]" onClick={() => setImagePreviewOpen(true)} aria-label="Aktuelles Bild vergrößern"><Image src={editingMedia.imageUrl} alt="Aktuelles Bild" width={1024} height={1024} unoptimized className="max-h-56 w-full rounded-2xl border bg-surface object-contain" /></button></div> : null}
            </>}
            {editingId && editingImagePath ? <button type="button" className="btn btn-remove-subtle mt-3 min-h-11" disabled={removeImageBusy || saveFlow.isSaveBusy} onClick={() => { setRemoveImageError(null); setRemoveImageConfirmOpen(true); }}>Bild entfernen</button> : null}
            {removeImageError ? <p role="alert" className="mt-2 text-sm text-[color:var(--accent-danger-strong)]">{removeImageError}</p> : null}
            {imageUploadError ? <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{imageUploadError}</p> : null}
        </SentenceFormDisclosure>
    );

    const notesFeature = (
                    <SentenceFormDisclosure sentence={isSentence} title="Notizen" icon="notes" present={Boolean(savedFormNote.trim())} loading={formNoteLoading} className={isSentence ? "" : "word-notes-feature"} description={isSentence ? undefined : "Merksatz, Besonderheit oder Stolperstelle."} open={activeSupplement === "notes"} onToggle={() => toggleSupplement("notes")}>
                    <div className="pt-1">
                        {formNoteLoading ? <div className="text-sm text-muted">Notizen werden geladen …</div> : formNoteLoadFailed && editingId ? <div className="space-y-2"><p role="alert" className="text-sm text-[color:var(--accent-danger-strong)]">Notiz konnte nicht geladen werden. Bestehende Daten bleiben erhalten.</p><button type="button" className="btn btn-secondary min-h-11" onClick={() => void loadFormNotes(editingId)}>Erneut laden</button></div> : <>
                            <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-muted" htmlFor="trainer-card-note">Notiz</label>
                            <NoteEditor id="trainer-card-note" value={formNoteDraft.mainNotes} disabled={formNoteSaving || saveFlow.isSaveBusy} onChange={(value) => { setFormNoteStatus(null); setFormNoteDraft({ mainNotes: value }); }} />
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                <button type="button" className="btn btn-primary min-h-11 text-sm active:scale-[0.98]" disabled={!formNoteDraft.mainNotes.trim() || (editingId ? !formNoteDirty : !german.trim() || !swahili.trim()) || formNoteSaving || saveFlow.isSaveBusy || media.audioUploading} onClick={() => { if (editingId) void saveFormNotes(editingId); else saveCardWithNoteGuard(); }}>
                                    {formNoteSaving ? "Notiz wird gespeichert …" : editingId ? "Notiz speichern" : "Karte und Notiz speichern"}
                                </button>
                                {editingId && savedFormNote.trim() ? <button type="button" className="btn btn-remove-subtle min-h-11 text-sm" disabled={formNoteSaving || saveFlow.isSaveBusy || noteRemoveBusy} onClick={() => setNoteRemoveConfirmOpen(true)}>Notiz entfernen</button> : null}
                                {formNoteDirty ? <button type="button" className="btn btn-ghost min-h-11 text-sm" disabled={formNoteSaving || saveFlow.isSaveBusy} onClick={() => { setFormNoteDraft({ mainNotes: savedFormNote }); setFormNoteStatus(null); }}>Entwurf verwerfen</button> : null}
                            </div>
                            {!editingId ? <p className="mt-2 text-xs text-muted">Bei einer neuen Karte wird die Notiz zusammen mit der Karte gespeichert.</p> : formNoteDirty ? <p className="mt-2 text-xs text-muted">Änderungen sind noch nicht gespeichert.</p> : null}
                            {formNoteStatus ? <p role="status" className="mt-2 text-xs text-muted">{formNoteStatus}</p> : null}
                        </>}
                    </div>

                    </SentenceFormDisclosure>
    );

    return (
        <>
            <FullScreenSheet
                open={open}
                title={isSentence ? (editingId ? "Satz bearbeiten" : "Neuen Satz anlegen") : (editingId ? editTitle : createTitle)}
                subtitle="Deutsch ↔ Kiswahili"
                presentation={isSentence ? "sentence" : "word-edit"}
                onClose={handleCancelEdit}
                scrollContainerRef={sheetScrollRef}
                footer={<div className={isSentence ? "sentence-action-bar" : "sentence-action-bar word-action-bar"}>{formActionButtons}</div>}
            >
                <div className={isSentence ? "rounded-2xl border p-4 shadow-soft bg-surface sm:p-6 sentence-form-surface" : "word-edit-composer"}>
                    {!editingId && createSuccessVisible ? <div className="sentence-success-banner mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 shadow-[0_8px_24px_rgba(31,111,63,0.10)]" role="status" aria-live="polite">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-emerald-100 text-lg font-bold text-emerald-800" aria-hidden="true">✓</span>
                        <div className="min-w-0 flex-1"><div className="font-bold">✓ {isSentence ? "Satz" : "Wort"} gespeichert</div><p className="mt-0.5 text-sm">Du kannst direkt {isSentence ? "den nächsten Satz" : "das nächste Wort"} anlegen.</p></div>
                        <button type="button" className="btn btn-secondary min-h-11 text-sm" onClick={() => { setCreateSuccessVisible(false); (isSentence ? germanInputRef.current : germanWordInputRef.current)?.focus(); }}>OK</button>
                    </div> : null}
                    {isSentence ? duplicateFeedbackPanel : null}
                    <div className={isSentence ? "sentence-pair-card" : "word-edit-core"}>
                    <div className="mb-3 text-xs font-bold uppercase tracking-[0.13em] text-muted">{isSentence ? "Satzpaar" : "Wortpaar"}</div>
                    <div className={isSentence ? "" : "word-edit-fields"}>
                    <div className="sentence-input-wrap">
                    <div className="flex items-center gap-2"><label htmlFor={`trainer-${cardType}-german`} className="block text-sm font-semibold">Deutsch</label><span className="sentence-language-chip" aria-hidden="true">DE</span></div>
                    {isSentence ? <textarea
                        id={`trainer-${cardType}-german`}
                        ref={germanInputRef}
                        aria-invalid={explanationFieldError === "german"}
                        className="sentence-textarea mt-2"
                        value={german}
                        onChange={(e) => handlePrimaryFieldChange(setGerman, e.target.value)}
                        placeholder="z.B. Guten Morgen"
                        rows={2}
                    /> : <input
                        id={`trainer-${cardType}-german`}
                        ref={germanWordInputRef}
                        className="sentence-textarea word-input mt-2"
                        type="text"
                        value={german}
                        onChange={(e) => handlePrimaryFieldChange(setGerman, e.target.value)}
                        placeholder="z.B. Katze"
                        autoComplete="off"
                    />}
                    <CardTextFormatToolbar label="Deutsch" inputRef={isSentence ? germanInputRef : germanWordInputRef} ranges={germanFormat} onChange={setGermanFormat} />
                    {germanFormat.length ? <div className="mt-1 rounded-lg border border-soft bg-surface px-3 py-2 text-sm" aria-label="Formatierte Vorschau Deutsch"><FormattedCardText text={german} formatting={germanFormat} /></div> : null}
                    {explanationFieldError === "german" ? <p className="mt-1 text-sm text-red-700" role="alert">Bitte gib zuerst den deutschen Satz ein.</p> : null}
                    </div>

                    <div className={isSentence ? "sentence-input-wrap mt-4" : "sentence-input-wrap"}>
                    <div className="flex items-center gap-2"><label htmlFor={`trainer-${cardType}-swahili`} className="block text-sm font-semibold">Kiswahili</label><span className="sentence-language-chip" aria-hidden="true">SW</span></div>
                    {isSentence ? <textarea
                        id={`trainer-${cardType}-swahili`}
                        ref={swahiliInputRef}
                        aria-invalid={explanationFieldError === "swahili"}
                        className="sentence-textarea mt-2"
                        value={swahili}
                        onChange={(e) => handlePrimaryFieldChange(setSwahili, e.target.value)}
                        placeholder="z.B. Habari za asubuhi"
                        rows={2}
                    /> : <input
                        id={`trainer-${cardType}-swahili`}
                        ref={swahiliWordInputRef}
                        className="sentence-textarea word-input mt-2"
                        type="text"
                        value={swahili}
                        onChange={(e) => handlePrimaryFieldChange(setSwahili, e.target.value)}
                        placeholder="z.B. paka"
                        autoComplete="off"
                    />}
                    <CardTextFormatToolbar label="Kiswahili" inputRef={isSentence ? swahiliInputRef : swahiliWordInputRef} ranges={swahiliFormat} onChange={setSwahiliFormat} />
                    {swahiliFormat.length ? <div className="mt-1 rounded-lg border border-soft bg-surface px-3 py-2 text-sm" aria-label="Formatierte Vorschau Kiswahili"><FormattedCardText text={swahili} formatting={swahiliFormat} /></div> : null}
                    {explanationFieldError === "swahili" ? <p className="mt-1 text-sm text-red-700" role="alert">Bitte gib zuerst den Kiswahili-Satz ein.</p> : null}
                    </div>
                    </div>
                    {!isSentence ? <div className="word-pair-meta" aria-label="Kartenmetadaten">
                        <div className="word-pair-meta-row word-pair-groups">
                            <span className="word-pair-meta-label">Gruppen</span>
                            <div className="word-pair-group-chips">{formSelectedGroups.map((group: Group) => <GroupBadge key={group.id} group={group} />)}</div>
                            <button type="button" className="word-pair-group-action" aria-expanded={activeSupplement === "group"} onClick={() => toggleSupplement("group")}>+ Gruppe</button>
                        </div>
                        {activeSupplement === "group" ? <div className="word-pair-meta-panel"><CompactGroupPicker inline groups={groups} selectedIds={formGroupIds} onChange={setFormGroupIds} cardType={cardType} triggerLabel="Gruppe wählen" allowCreate onGroupCreated={(group) => onGroupsChange([...groups, group].sort((a, b) => a.name.localeCompare(b.name)))} /></div> : null}
                    </div> : null}
                    </div>

                    {topStatusText ? (
                        <div className={`mt-4 rounded-xl border p-3 text-sm ${topStatusTone}`} aria-live="polite">
                            <div>{topStatusText}</div>
                            {topStatusDetail ? (
                                <div className="mt-1 text-xs opacity-80">{topStatusDetail}</div>
                            ) : null}
                        </div>
                    ) : null}

                    {languageSaveBlocked ? <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-3 text-amber-950" role="status">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-amber-100"><SentenceFeatureIcon name="swap" className="h-5 w-5" /></span>
                        <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold">{likelySwapped ? "Deutsch und Kiswahili scheinen vertauscht zu sein." : otherLanguageMismatch ? "Mindestens ein Satz scheint im falschen Sprachfeld zu stehen." : languageCheckUnavailable ? "Sprachzuordnung konnte nicht geprüft werden." : "Sprachzuordnung wird geprüft …"}</p>
                            <p className="text-xs">{likelySwapped || otherLanguageMismatch ? "Bitte korrigiere zuerst die Sprachzuordnung." : languageCheckUnavailable ? "Bitte versuche es erneut oder korrigiere die Eingaben." : "Speichern ist nach der Prüfung wieder möglich."}</p>
                        </div>
                        {likelySwapped ? <button type="button" className="btn btn-secondary min-h-11 text-xs" onClick={swapSentenceLanguages}>Felder tauschen</button> : null}
                        {languageCheckUnavailable ? <button type="button" className="btn btn-secondary min-h-11 text-xs" onClick={() => setLanguageValidationRetry((value) => value + 1)}>Erneut prüfen</button> : null}
                    </div> : null}

                    {!isSentence ? duplicateFeedbackPanel : null}

                    <input
                        type="file"
                        accept={IMAGE_MIME_TYPES.join(",")}
                        id="trainer-card-image-upload"
                        className="hidden"
                        onChange={(e) => { void selectImageFile(e.target.files?.[0] ?? null); e.currentTarget.value = ""; }}
                    />

                    <SentenceFormGroup sentence={isSentence}>
                    {!isSentence ? imageFeature : null}
                    {!isSentence && editingId ? <SentenceFormDisclosure sentence={false} title="Wort verstehen" icon="grammar"
                        present={hasWordUnderstanding(wordEnrichment)}
                        className="word-understanding-form-feature"
                        description="Klasse, Formen und Verwendung dieses Wortes verstehen."
                        open={activeSupplement === "word"} onToggle={() => toggleSupplement("word")}>
                        <WordUnderstandingFeature key={editingId} cardId={editingId} swahili={swahili} german={german}
                            initialEnrichment={wordEnrichment} embedded enabled={activeSupplement === "word"}
                            onChange={setWordEnrichment} onSaved={onWordUnderstandingSaved} onRemoved={onWordUnderstandingRemoved} />
                    </SentenceFormDisclosure> : null}
                    {isSentence ? <SentenceFormDisclosure sentence={isSentence} title="Grammatik verstehen" icon="grammar" present={Boolean(sentenceExplanation)} featured description="AI zerlegt Satzbau und Wortbestandteile." badge={showGrammarTip && activeSupplement !== "grammar" ? "Empfohlen" : undefined} open={activeSupplement === "grammar"} onToggle={() => { if (showGrammarTip) markGrammarTipSeen(); toggleSupplement("grammar"); }} sectionRef={grammarCardRef} triggerRef={grammarTriggerRef} coachmark={showGrammarTip ? <div className="sentence-coachmark" role="note" data-testid="sentence-grammar-coachmark">
                        <p className="text-sm font-bold">Grammatik leichter verstehen</p>
                        <p className="mt-1 text-xs leading-relaxed text-[color:var(--text-muted)]">Lass dir Satzbau und Wortbestandteile automatisch erklären.</p>
                        <div className="mt-3 flex flex-wrap gap-2"><button type="button" className="btn btn-primary min-h-11 text-xs" onClick={() => { markGrammarTipSeen(); setActiveSupplement("grammar"); window.requestAnimationFrame(() => { grammarCreateRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); grammarCreateRef.current?.focus({ preventScroll: true }); }); }}>Ausprobieren</button><button type="button" className="btn btn-utility min-h-11 text-xs" onClick={() => { markGrammarTipSeen(); window.requestAnimationFrame(() => grammarTriggerRef.current?.focus()); }}>Später</button></div>
                    </div> : undefined}>
                    {cardType === "sentence" ? <section className="pt-1" aria-label="Grammatik verstehen">
                        <p className="text-sm text-[color:var(--text-muted)]">Lass dir den Satz kurz zerlegen und erklären.</p>
                        {sentenceExplanation ? <div className="mt-3">
                            <SentenceExplanationContent explanation={sentenceExplanation} />
                            <button type="button" className="btn btn-ghost mt-2" onClick={removeSentenceExplanation}>Erklärung entfernen</button>
                        </div> : null}
                        <button ref={grammarCreateRef} type="button" className="btn btn-secondary mt-3" disabled={explanationLoading || saveFlow.isSaveBusy || languageSaveBlocked} onClick={() => void generateSentenceExplanation()}>
                            {explanationLoading ? "Lernerklärung wird erstellt …" : sentenceExplanation ? "Neu erstellen" : "Erklärung erstellen"}
                        </button>
                        {explanationError && !explanationFieldError ? <p role="alert" className="mt-2 text-sm text-accent-cta">{explanationError}</p> : null}
                        {explanationPreview ? <div className="mt-3 rounded-xl border border-soft bg-surface p-3">
                            <div className="mb-2 text-xs font-semibold uppercase text-muted">Vorschau</div>
                            <SentenceExplanationContent explanation={explanationPreview} />
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button type="button" className="btn btn-primary" onClick={acceptSentenceExplanation}>Übernehmen</button>
                                <button type="button" className="btn btn-secondary" onClick={() => void generateSentenceExplanation()} disabled={explanationLoading || languageSaveBlocked}>Neu erzeugen</button>
                                <button type="button" className="btn btn-ghost" onClick={() => setExplanationPreview(null)}>Verwerfen</button>
                            </div>
                        </div> : null}
                    </section> : null}

                    </SentenceFormDisclosure> : null}

                    {isSentence ? notesFeature : null}

                    {isSentence ? <SentenceFormDisclosure sentence={isSentence} title="Gruppe" icon="group" present={formSelectedGroups.length > 0} description={isSentence ? undefined : "Ordne das Wort einer Gruppe zu."} status={formSelectedGroups.length ? <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">{formGroupSummary.visible.map((group) => <span key={group.id} className="inline-flex min-w-0 items-center gap-1"><GroupColorDot color={group.color} />{group.name}</span>)}{formGroupSummary.overflow > 0 ? <span>+{formGroupSummary.overflow}</span> : null}</span> : undefined} open={activeSupplement === "group"} onToggle={() => toggleSupplement("group")}>
                    <div className="pt-1">
                        <div className="space-y-3">
                            {!isSentence ? <div className="space-y-2">
                                <div className="text-sm font-medium">Gruppen</div>
                                <div className="flex min-h-7 flex-wrap items-center gap-1.5">
                                    {formGroupSummary.visible.length > 0 ? (
                                        <>
                                            {formGroupSummary.visible.map((group: Group) => <GroupBadge key={group.id} group={group} />)}
                                            {formGroupSummary.overflow > 0 ? (
                                                <span className="inline-flex h-6 items-center rounded-full border border-soft bg-surface px-2 text-[11px] font-medium text-muted">+{formGroupSummary.overflow}</span>
                                            ) : null}
                                        </>
                                    ) : (
                                        <span className="inline-flex h-6 items-center rounded-full border border-soft bg-surface px-2.5 text-[11px] font-medium text-muted">Keine Gruppe</span>
                                    )}
                                </div>
                            </div> : null}
                            {activeSupplement === "group" ? <CompactGroupPicker
                                inline
                                groups={groups}
                                selectedIds={formGroupIds}
                                onChange={setFormGroupIds}
                                cardType={cardType}
                                triggerLabel="Gruppe wählen"
                                allowCreate
                                onGroupCreated={(group) => onGroupsChange([...groups, group].sort((a, b) => a.name.localeCompare(b.name)))}
                            /> : null}
                        </div>
                    </div>

                    </SentenceFormDisclosure> : null}

                    <SentenceFormDisclosure sentence={isSentence} title="Aussprache & Audio" icon="audio" present={Boolean(media.editAudioPath)} description="Aufnahme anhören, erstellen oder ersetzen." open={activeSupplement === "audio"} onToggle={() => toggleSupplement("audio")}>
                    <div className="space-y-3 pt-1" data-testid="card-audio-editor">
                        {editingId && media.editAudioPath ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-soft bg-surface-elevated p-3">
                            <div className="min-w-0"><p className="text-sm font-semibold">Aufnahme vorhanden</p><p className="text-xs text-muted">Gespeicherte Aussprache</p></div>
                            <button type="button" className="btn btn-secondary min-h-11 text-sm active:scale-[0.98]" disabled={media.isRecording || media.audioUploading || audioRemoveBusy || !editingMedia?.audioUrl} onClick={() => media.playAudioPath(media.editAudioPath, editingMedia?.audioUrl)} aria-label={media.audioPlayingSource === "saved" ? "Gespeicherte Aufnahme pausieren" : "Gespeicherte Aufnahme abspielen"}>{media.audioPlayingSource === "saved" ? "Pause" : "Abspielen"}</button>
                        </div> : null}
                        {media.isRecording ? <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-soft bg-surface-elevated p-3" role="status" aria-live="polite"><span className="flex items-center gap-2 text-sm font-medium"><span className="audio-recording-dot" aria-hidden="true" />Aufnahme läuft</span><button type="button" className="btn btn-primary min-h-11 gap-2 text-sm" onClick={editingId ? media.stopRecordingForEdit : media.stopRecordingForCreate}><svg viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor" aria-hidden="true"><rect x="5" y="5" width="10" height="10" rx="2" /></svg>Aufnahme stoppen</button></div> : media.pendingAudioBlob ? <div className="rounded-xl border border-soft bg-surface-elevated p-3">
                            <p className="text-sm font-semibold" role="status">Aufnahme bereit zum Speichern</p><p className="mt-1 text-xs text-muted">Bitte anhören und bewusst speichern. Die bisherige Aufnahme bleibt bis zum erfolgreichen Speichern erhalten.</p>
                            <div className="mt-3 flex flex-wrap gap-2">
                                <button type="button" className="btn btn-secondary min-h-11 text-sm active:scale-[0.98]" disabled={media.audioUploading || saveFlow.isSaveBusy} onClick={media.playPendingAudio} aria-label={media.audioPlayingSource === "draft" ? "Neue Aufnahme pausieren" : "Neue Aufnahme abspielen"}>{media.audioPlayingSource === "draft" ? "Pause" : "Anhören"}</button>
                                <button type="button" className="btn btn-primary min-h-11 text-sm active:scale-[0.98]" disabled={media.audioUploading || saveFlow.isSaveBusy || (!editingId && (!german.trim() || !swahili.trim()))} onClick={() => { if (editingId) void media.savePendingAudioForEdit(editingId); else saveCardWithNoteGuard(); }}>{media.audioUploading ? "Speichert …" : editingId ? "Aufnahme speichern" : "Karte und Aufnahme speichern"}</button>
                                <button type="button" className="btn btn-ghost min-h-11 text-sm active:scale-[0.98]" disabled={media.audioUploading || saveFlow.isSaveBusy} onClick={media.discardPendingAudio}>Verwerfen</button>
                            </div>
                        </div> : <button type="button" className="btn btn-primary min-h-11 gap-2 text-sm" disabled={media.audioPreparing || media.audioUploading || saveFlow.isSaveBusy} onClick={() => { if (editingId) void media.startRecordingForEdit(editingId); else void media.startRecordingForCreate(); }}><svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><rect x="7" y="3" width="6" height="10" rx="3" /><path d="M4 10a6 6 0 0 0 12 0M10 16v2m-3 0h6" /></svg>{media.audioPreparing ? "Mikrofon wird geöffnet …" : media.editAudioPath ? "Aufnahme ersetzen" : "Aufnahme starten"}</button>}
                        {editingId && media.editAudioPath && !media.pendingAudioBlob && !media.isRecording ? <button type="button" className="btn btn-remove-subtle min-h-11 text-sm" disabled={audioRemoveBusy || media.audioUploading || saveFlow.isSaveBusy} onClick={() => setAudioRemoveConfirmOpen(true)}>Audio entfernen</button> : null}
                        {media.audioUploading ? <p role="status" className="text-xs text-muted">Wird gespeichert …</p> : null}
                        {media.audioError ? <p role="alert" className="text-sm text-[color:var(--accent-danger-strong)]">{media.audioError}</p> : null}
                        {!editingId && !media.pendingAudioBlob ? <p className="text-xs text-muted">Bei einer neuen Karte wird Audio zusammen mit der Karte gespeichert.</p> : null}
                    </div>

                    </SentenceFormDisclosure>

                    {!isSentence ? notesFeature : null}
                    {isSentence ? imageFeature : null}

                    </SentenceFormGroup>


                    {editingId && (
                        <div className={isSentence ? "mt-3" : "word-delete-row"}><button
                            type="button"
                            className={isSentence ? "w-full btn btn-ghost py-3 text-accent-cta" : "word-delete-action"}
                            onClick={deleteEditingCard}
                            disabled={saveFlow.isSaveBusy}
                        >
                            {isSentence ? "Löschen" : "Karte löschen"}
                        </button></div>
                    )}
                </div>
            </FullScreenSheet>

            <CardImageLightbox open={imagePreviewOpen} imageUrl={editingMedia?.imageUrl ?? null} alt="Kartenbild vergrößert" onClose={() => setImagePreviewOpen(false)} />

            <ConfirmDialog open={removeImageConfirmOpen} title="Bild wirklich entfernen?" description="Das gespeicherte Bild wird von dieser Karte entfernt." confirmLabel="Bild entfernen" cancelLabel="Abbrechen" destructive busy={removeImageBusy} onConfirm={() => void removeImage()} onCancel={() => setRemoveImageConfirmOpen(false)} />
            <ConfirmDialog open={audioRemoveConfirmOpen} title="Audioaufnahme wirklich entfernen?" description="Die gespeicherte Aussprache dieser Karte wird entfernt." confirmLabel="Audio entfernen" cancelLabel="Abbrechen" destructive busy={audioRemoveBusy} onConfirm={() => void confirmRemoveAudio()} onCancel={() => setAudioRemoveConfirmOpen(false)} />
            <ConfirmDialog open={noteRemoveConfirmOpen} title="Notiz wirklich entfernen?" description="Die gespeicherte Notiz dieser Karte wird entfernt." confirmLabel="Notiz entfernen" cancelLabel="Abbrechen" destructive busy={noteRemoveBusy} onConfirm={() => void confirmRemoveNote()} onCancel={() => setNoteRemoveConfirmOpen(false)} />
            <ConfirmDialog open={closeDecisionOpen} title="Ungespeicherte Änderungen" description={formNoteDirty && media.pendingAudioBlob ? "Notiz und neue Audioaufnahme sind noch nicht gespeichert. Du kannst die Karte speichern, Änderungen verwerfen oder weiterbearbeiten." : formNoteDirty ? "Die Notiz ist noch nicht gespeichert. Du kannst die Karte speichern, Änderungen verwerfen oder weiterbearbeiten." : "Die neue Audioaufnahme ist noch nicht gespeichert. Du kannst die Karte speichern, Änderungen verwerfen oder weiterbearbeiten."} confirmLabel="Speichern" cancelLabel="Weiterbearbeiten" extraLabel="Verwerfen" onConfirm={() => void saveAndClose()} onCancel={() => setCloseDecisionOpen(false)} onExtra={() => { setCloseDecisionOpen(false); closeEditNow(); }} busy={closeDecisionBusy} />

        </>
    );
});

export default TrainerCardFormSheet;
