"use client";

import { useEffect, useRef, useState } from "react";

export function illustrationPreviewFile(preview: string): File {
    const base64 = preview.match(/^data:image\/webp;base64,([A-Za-z0-9+/=]+)$/)?.[1];
    if (!base64) throw new Error("invalid_preview");
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    return new File([bytes], "illustration.webp", { type: "image/webp" });
}

export async function uploadImageFile(imageFile: File): Promise<string> {
    const formData = new FormData();
    formData.append("file", imageFile);
    let res: Response;
    try {
        res = await fetch("/api/upload-image", { method: "POST", body: formData });
    } catch {
        throw new Error("image_upload_failed");
    }
    const json = await res.json().catch(() => ({})) as { error?: string; path?: string };
    if (!res.ok || !json.path) {
        throw new Error(json.error === "image_too_large" ? "image_too_large"
            : res.status === 503 ? "image_storage_unavailable" : "image_upload_failed");
    }
    return json.path;
}

export function useTrainerCardMedia({
    onStatus,
    onAudioUpdated,
}: {
    onStatus: (message: string) => void;
    onAudioUpdated: (cardId: string, audioPath: string | null) => void;
}) {
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [generationLoading, setGenerationLoading] = useState(false);
    const [generatedPreview, setGeneratedPreview] = useState<string | null>(null);
    const [generationError, setGenerationError] = useState<string | null>(null);
    const [generationCooldownSeconds, setGenerationCooldownSeconds] = useState(0);
    const generationRetryAt = useRef(0);
    const generationLock = useRef(false);
    const generationSequence = useRef(0);
    const [editAudioPath, setEditAudioPath] = useState<string | null>(null);
    const [pendingAudioBlob, setPendingAudioBlob] = useState<Blob | null>(null);
    const [pendingAudioType, setPendingAudioType] = useState<string | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [audioPreparing, setAudioPreparing] = useState(false);
    const [audioUploading, setAudioUploading] = useState(false);
    const [audioPlayingSource, setAudioPlayingSource] = useState<"saved" | "draft" | null>(null);
    const [audioError, setAudioError] = useState<string | null>(null);

    const cooldownActive = generationCooldownSeconds > 0;
    useEffect(() => {
        if (!cooldownActive) return;
        const timer = window.setInterval(() => {
            setGenerationCooldownSeconds(Math.max(0, Math.ceil((generationRetryAt.current - Date.now()) / 1000)));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [cooldownActive]);

    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const chunksRef = useRef<BlobPart[]>([]);
    const audioElRef = useRef<HTMLAudioElement | null>(null);
    const audioPreviewUrlRef = useRef<string | null>(null);
    const audioRemovalLock = useRef(false);
    const audioUploadPromiseRef = useRef<Promise<boolean> | null>(null);
    const recordingStartLock = useRef(false);
    const recordingGeneration = useRef(0);

    useEffect(() => () => {
        recordingGeneration.current++;
        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state !== "inactive") {
            recorder.onstop = null;
            try { recorder.stop(); } catch { /* Tracks are still released below. */ }
            recorder.stream.getTracks().forEach((track) => track.stop());
        }
        audioElRef.current?.pause();
        if (audioPreviewUrlRef.current) URL.revokeObjectURL(audioPreviewUrlRef.current);
    }, []);

    useEffect(() => {
        if (!imageFile) {
            setPreviewUrl(null);
            return;
        }
        const url = URL.createObjectURL(imageFile);
        setPreviewUrl(url);
        return () => URL.revokeObjectURL(url);
    }, [imageFile]);

    function stopAnyAudio() {
        if (audioElRef.current) {
            audioElRef.current.pause();
            audioElRef.current.currentTime = 0;
            audioElRef.current = null;
        }
        if (audioPreviewUrlRef.current) URL.revokeObjectURL(audioPreviewUrlRef.current);
        audioPreviewUrlRef.current = null;
        setAudioPlayingSource(null);
    }

    function playAudio(url: string, localPreview = false) {
        if (audioElRef.current?.src === url && !audioElRef.current.paused) {
            audioElRef.current.pause();
            setAudioPlayingSource(null);
            return;
        }
        stopAnyAudio();
        if (localPreview) audioPreviewUrlRef.current = url;
        const audio = new Audio(url);
        audioElRef.current = audio;
        audio.onended = () => { if (audioElRef.current === audio) setAudioPlayingSource(null); };
        audio.onerror = () => { if (audioElRef.current === audio) { setAudioPlayingSource(null); onStatus("Audio konnte nicht abgespielt werden."); } };
        void audio.play().then(() => { if (audioElRef.current === audio) setAudioPlayingSource(localPreview ? "draft" : "saved"); }).catch(() => {
            if (audioElRef.current !== audio) return;
            setAudioPlayingSource(null);
            onStatus("Audio konnte nicht abgespielt werden.");
        });
    }

    function playAudioPath(path: string | null, signedUrl?: string | null) {
        if (!path || !signedUrl) {
            onStatus("Audio ist gerade nicht verfügbar.");
            return;
        }
        playAudio(signedUrl);
    }

    function playPendingAudio() {
        if (!pendingAudioBlob) return;
        if (audioElRef.current && audioPreviewUrlRef.current && !audioElRef.current.paused) {
            audioElRef.current.pause();
            setAudioPlayingSource(null);
            return;
        }
        const url = URL.createObjectURL(pendingAudioBlob);
        playAudio(url, true);
    }

    function discardPendingAudio() {
        if (audioUploading || isRecording) return;
        stopAnyAudio();
        setPendingAudioBlob(null);
        setPendingAudioType(null);
        setAudioError(null);
    }

    function resetImageInputs() {
        generationSequence.current++;
        setImageFile(null);
        setPreviewUrl(null);
        setGeneratedPreview(null);
        setGenerationError(null);
    }

    function resetAudioInputs() {
        recordingGeneration.current++;
        const recorder = mediaRecorderRef.current;
        if (recorder && recorder.state !== "inactive") {
            recorder.onstop = null;
            try { recorder.stop(); } catch { /* Tracks are still released below. */ }
            recorder.stream.getTracks().forEach((track) => track.stop());
        }
        mediaRecorderRef.current = null;
        stopAnyAudio();
        setEditAudioPath(null);
        setPendingAudioBlob(null);
        setPendingAudioType(null);
        setIsRecording(false);
        setAudioPreparing(false);
        setAudioUploading(false);
        setAudioError(null);
    }

    function resetMediaInputs() {
        resetImageInputs();
        resetAudioInputs();
    }

    async function uploadImage(): Promise<string | null> {
        return imageFile ? uploadImageFile(imageFile) : null;
    }

    async function generateIllustration(german: string, swahili: string) {
        if (generationLock.current || Date.now() < generationRetryAt.current) return;
        generationLock.current = true;
        const sequence = ++generationSequence.current;
        setGenerationLoading(true);
        setGenerationError(null);
        setGeneratedPreview(null);
        try {
            const res = await fetch("/api/images/generate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ german, swahili, type: "vocab" }),
            });
            const json = await res.json().catch(() => ({})) as { preview?: string; error?: string; retryAfterSeconds?: number };
            if (sequence !== generationSequence.current) return;
            if (json.error === "unsuitable") {
                setGenerationError("Für diesen Begriff ist keine klare Illustration sinnvoll.");
                return;
            }
            if (!res.ok && (json.error === "image_generation_local_rate_limited" || json.error === "image_generation_upstream_rate_limited")) {
                const wait = Number.isFinite(json.retryAfterSeconds) ? Number(json.retryAfterSeconds) : Number(res.headers.get("Retry-After"));
                const seconds = Number.isFinite(wait) && wait > 0 ? Math.min(Math.ceil(wait), 86_400) : 30;
                generationRetryAt.current = Date.now() + seconds * 1000;
                setGenerationCooldownSeconds(seconds);
                setGenerationError(json.error === "image_generation_upstream_rate_limited"
                    ? "Die Bilderstellung ist gerade ausgelastet. Bitte versuche es gleich noch einmal."
                    : "Du hast vorerst alle Illustrationen erstellt. Bitte versuche es später erneut.");
                return;
            }
            if (!res.ok || !json.preview?.startsWith("data:image/webp;base64,")) throw new Error("failed");
            setGeneratedPreview(json.preview);
        } catch {
            if (sequence === generationSequence.current) setGenerationError("Die Illustration konnte gerade nicht erstellt werden.");
        } finally {
            generationLock.current = false;
            setGenerationLoading(false);
        }
    }

    function acceptIllustration() {
        if (!generatedPreview) return;
        setImageFile(illustrationPreviewFile(generatedPreview));
        setGeneratedPreview(null);
        setGenerationError(null);
        onStatus("Illustration übernommen – mit der Karte speichern.");
    }

    function discardIllustration() { generationSequence.current++; setGeneratedPreview(null); setGenerationError(null); }

    function getSupportedAudioMimeType() {
        const candidates = [
            "audio/mp4",
            "audio/webm;codecs=opus",
            "audio/webm",
            "audio/ogg;codecs=opus",
            "audio/ogg",
        ];
        return candidates.find((type) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(type)) ?? "";
    }

    async function startRecordingForCreate() {
        await startRecording();
    }

    function stopRecordingForCreate() {
        const recorder = mediaRecorderRef.current;
        if (!recorder || recorder.state !== "recording") return;
        recorder.stop();
        setIsRecording(false);
    }

    async function startRecording() {
        if (recordingStartLock.current || mediaRecorderRef.current?.state === "recording" || audioUploading) return;
        recordingStartLock.current = true;
        const generation = recordingGeneration.current;
        stopAnyAudio();
        setAudioPreparing(true);
        setAudioError(null);
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (generation !== recordingGeneration.current) {
                stream.getTracks().forEach((track) => track.stop());
                return;
            }
            try {
                const mimeType = getSupportedAudioMimeType();
                const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
                mediaRecorderRef.current = recorder;
                chunksRef.current = [];
                recorder.ondataavailable = (event) => {
                    if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
                };
                recorder.onstop = () => {
                    stream.getTracks().forEach((track) => track.stop());
                    mediaRecorderRef.current = null;
                    const baseType = (recorder.mimeType || "audio/mp4").split(";")[0];
                    const blob = new Blob(chunksRef.current, { type: baseType });
                    if (!blob.size) {
                        setAudioError("Die Aufnahme ist leer. Bitte erneut aufnehmen.");
                        return;
                    }
                    stopAnyAudio();
                    setPendingAudioBlob(blob);
                    setPendingAudioType(baseType);
                    onStatus("Neue Aufnahme bereit. Bitte anhören und speichern.");
                };
                recorder.start();
                setIsRecording(true);
            } catch (error) {
                stream.getTracks().forEach((track) => track.stop());
                throw error;
            }
        } catch {
            setAudioError("Mikrofon nicht verfügbar. Bitte Berechtigung prüfen und erneut versuchen.");
        } finally {
            recordingStartLock.current = false;
            if (generation === recordingGeneration.current) setAudioPreparing(false);
        }
    }

    async function startRecordingForEdit(editingId: string | null) {
        if (!editingId) return;
        await startRecording();
    }

    function stopRecordingForEdit() {
        const recorder = mediaRecorderRef.current;
        if (!recorder || recorder.state !== "recording") return;
        recorder.stop();
        setIsRecording(false);
    }

    function savePendingAudioForEdit(cardId: string | null): Promise<boolean> {
        if (audioUploadPromiseRef.current) return audioUploadPromiseRef.current;
        const resolvedCardId = String(cardId ?? "").trim();
        const blob = pendingAudioBlob;
        if (!resolvedCardId || !blob || isRecording) return Promise.resolve(false);
        const request = uploadPendingAudio(resolvedCardId, blob);
        audioUploadPromiseRef.current = request;
        void request.finally(() => { if (audioUploadPromiseRef.current === request) audioUploadPromiseRef.current = null; });
        return request;
    }

    async function uploadPendingAudio(resolvedCardId: string, blob: Blob): Promise<boolean> {
        setAudioUploading(true);
        setAudioError(null);
        try {
            const formData = new FormData();
            formData.append("file", new File([blob], "recording", { type: pendingAudioType ?? blob.type }));
            formData.append("cardId", resolvedCardId);
            const response = await fetch("/api/upload-audio", { method: "POST", body: formData });
            const body = await response.json().catch(() => null) as { audio_path?: string | null } | null;
            if (!response.ok || !body?.audio_path) throw new Error("audio_upload_failed");
            stopAnyAudio();
            setEditAudioPath(body.audio_path);
            setPendingAudioBlob(null);
            setPendingAudioType(null);
            onAudioUpdated(resolvedCardId, body.audio_path);
            onStatus("Audio gespeichert ✅");
            return true;
        } catch {
            setAudioError("Audio konnte nicht gespeichert werden. Die neue Aufnahme bleibt zum erneuten Versuch erhalten.");
            return false;
        } finally {
            setAudioUploading(false);
        }
    }

    async function removeAudioForEdit(cardId: string | null): Promise<boolean> {
        const resolvedCardId = String(cardId ?? "").trim();
        if (!resolvedCardId || audioRemovalLock.current || audioUploadPromiseRef.current || isRecording || pendingAudioBlob) return false;
        audioRemovalLock.current = true;
        try {
            const response = await fetch("/api/upload-audio", {
                method: "DELETE",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ cardId: resolvedCardId }),
            });
            const body = await response.json().catch(() => null) as { audio_path?: string | null; error?: string } | null;
            if (!response.ok || body?.audio_path !== null) {
                onStatus(body?.error ?? "Audio konnte nicht entfernt werden.");
                return false;
            }
            stopAnyAudio();
            setEditAudioPath(null);
            onAudioUpdated(resolvedCardId, null);
            onStatus("Audio entfernt.");
            return true;
        } catch {
            onStatus("Audio konnte nicht entfernt werden.");
            return false;
        } finally {
            audioRemovalLock.current = false;
        }
    }

    return {
        imageFile,
        setImageFile,
        previewUrl,
        generationLoading,
        generationCooldownSeconds,
        generatedPreview,
        generationError,
        editAudioPath,
        setEditAudioPath,
        pendingAudioBlob,
        setPendingAudioBlob,
        pendingAudioType,
        setPendingAudioType,
        isRecording,
        audioPreparing,
        audioUploading,
        audioPlayingSource,
        audioError,
        resetImageInputs,
        resetAudioInputs,
        resetMediaInputs,
        uploadImage,
        generateIllustration,
        acceptIllustration,
        discardIllustration,
        playAudioPath,
        playPendingAudio,
        discardPendingAudio,
        startRecordingForCreate,
        stopRecordingForCreate,
        startRecordingForEdit,
        stopRecordingForEdit,
        savePendingAudioForEdit,
        removeAudioForEdit,
    };
}
