"use client";
import { useEffect, useState } from "react";
import { isSpeechVoice, type SpeechVoice } from "./speechConfig";
import { DEFAULT_SPEECH_SPEED, isValidSpeechSpeed } from "./speechSpeed";

export function loadSpeechPreferences(storage: Pick<Storage, "getItem">, owner: string) {
    const voice = storage.getItem(`translator.speech.${owner}.voice`);
    const speed = Number(storage.getItem(`translator.speech.${owner}.speed`));
    return { voice: isSpeechVoice(voice) ? voice : "alloy" as const, speed: isValidSpeechSpeed(speed) ? speed : DEFAULT_SPEECH_SPEED };
}

export function useSpeechPreferences(owner: string) {
    const [voice, updateVoice] = useState<SpeechVoice>("alloy");
    const [speed, updateSpeed] = useState<number>(DEFAULT_SPEECH_SPEED);
    useEffect(() => {
        try {
            const saved = loadSpeechPreferences(localStorage, owner);
            updateVoice(saved.voice);
            updateSpeed(saved.speed);
        } catch { /* Storage can be unavailable in private contexts. */ }
    }, [owner]);
    function setVoice(value: string) {
        if (!isSpeechVoice(value)) return;
        updateVoice(value);
        try { localStorage.setItem(`translator.speech.${owner}.voice`, value); } catch { /* session only */ }
    }
    function setSpeed(value: number) {
        if (!isValidSpeechSpeed(value)) return;
        updateSpeed(value);
        try { localStorage.setItem(`translator.speech.${owner}.speed`, String(value)); } catch { /* session only */ }
    }
    return { voice, speed, setVoice, setSpeed };
}
