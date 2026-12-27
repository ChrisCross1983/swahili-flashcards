"use client";
import { useEffect, useState } from "react";
import { isSpeechVoice, type SpeechVoice } from "./speechConfig";
import { DEFAULT_SPEECH_SPEED, isValidSpeechSpeed } from "./speechSpeed";

export function loadSpeechPreferences(storage: Pick<Storage, "getItem">, owner: string, preview = false, previewDefault = 1) {
    const scope = preview ? "translator.speech.preview" : "translator.speech";
    const voice = storage.getItem(`${scope}.${owner}.voice`);
    const speed = Number(storage.getItem(`${scope}.${owner}.speed`));
    return { voice: isSpeechVoice(voice) ? voice : "alloy" as const, speed: isValidSpeechSpeed(speed) ? speed : preview ? previewDefault : DEFAULT_SPEECH_SPEED };
}

export function useSpeechPreferences(owner: string, preview = false, previewDefault = 1) {
    const [voice, updateVoice] = useState<SpeechVoice>("alloy");
    const [speed, updateSpeed] = useState<number>(preview ? previewDefault : DEFAULT_SPEECH_SPEED);
    useEffect(() => {
        try {
            const saved = loadSpeechPreferences(localStorage, owner, preview, previewDefault);
            // The server-rendered defaults must be hydrated from browser-only storage.
            // eslint-disable-next-line react-hooks/set-state-in-effect
            updateVoice(saved.voice);
            updateSpeed(saved.speed);
        } catch { /* Storage can be unavailable in private contexts. */ }
    }, [owner, preview, previewDefault]);
    const scope = preview ? "translator.speech.preview" : "translator.speech";
    function setVoice(value: string) {
        if (!isSpeechVoice(value)) return;
        updateVoice(value);
        try { localStorage.setItem(`${scope}.${owner}.voice`, value); } catch { /* session only */ }
    }
    function setSpeed(value: number) {
        if (!isValidSpeechSpeed(value)) return;
        updateSpeed(value);
        try { localStorage.setItem(`${scope}.${owner}.speed`, String(value)); } catch { /* session only */ }
    }
    return { voice, speed, setVoice, setSpeed };
}
