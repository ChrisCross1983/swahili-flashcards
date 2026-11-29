"use client";

import { useEffect, useState } from "react";

type Props = {
    reveal: boolean;
    hasAudio: boolean;
    onReveal: () => void;
    onPlayAudio: () => void;
    onWrong: () => void;
    onCorrect: () => void;
    gradingInFlight?: boolean;
    docked?: boolean;
    compact?: boolean;
};

export default function TrainerControls({
    reveal,
    hasAudio,
    onReveal,
    onPlayAudio,
    onWrong,
    onCorrect,
    gradingInFlight = false,
    docked = false,
    compact = false,
}: Props) {
    const [pendingAction, setPendingAction] = useState<"wrong" | "correct" | null>(null);
    const [longWait, setLongWait] = useState(false);

    useEffect(() => {
        if (!gradingInFlight) return;
        const timer = window.setTimeout(() => setLongWait(true), 1200);
        return () => window.clearTimeout(timer);
    }, [gradingInFlight, pendingAction]);

    function grade(action: "wrong" | "correct") {
        if (gradingInFlight) return;
        setLongWait(false);
        setPendingAction(action);
        if (action === "wrong") onWrong();
        else onCorrect();
    }

    if (!reveal) {
        return (
            <button
                type="button"
                className={`btn btn-primary min-h-14 w-full touch-manipulation py-4 text-base shadow-warm active:scale-[0.98] active:opacity-90 disabled:cursor-wait disabled:opacity-70 ${docked ? "" : "mt-6"}`}
                onClick={onReveal}
                aria-busy={false}
                data-focus-role="primary-learning-action"
                data-tap-feedback="immediate"
            >
                Aufdecken
            </button>
        );
    }

    return (
        <>
            {hasAudio ? (
                <div className={docked ? "mb-2" : "mt-6"}>
                    <button
                        type="button"
                        className="btn btn-secondary touch-manipulation text-sm active:scale-[0.98] disabled:cursor-wait disabled:opacity-70"
                        onClick={onPlayAudio}
                        disabled={gradingInFlight}
                    >
                        🔊 Abspielen
                    </button>
                </div>
            ) : null}
            <div className={`${docked ? "" : compact ? "mt-3" : "mt-5"} trainer-grade-actions grid grid-cols-2 gap-3`} data-grading-in-flight={gradingInFlight ? "true" : "false"} aria-busy={gradingInFlight}>
                <button
                    type="button"
                    className="btn btn-danger relative min-h-14 touch-manipulation py-4 text-base shadow-warm active:scale-[0.98] active:opacity-90"
                    onClick={() => grade("wrong")}
                    disabled={gradingInFlight}
                    data-grade-selected={gradingInFlight && pendingAction === "wrong" ? "true" : "false"}
                    data-focus-role="primary-learning-action"
                    data-tap-feedback="immediate"
                >
                    Nicht gewusst
                    {gradingInFlight && longWait && pendingAction === "wrong" ? <span className="trainer-grade-wait" aria-hidden="true">Wird gespeichert …</span> : null}
                </button>

                <button
                    type="button"
                    className="btn btn-success relative min-h-14 touch-manipulation py-4 text-base shadow-warm active:scale-[0.98] active:opacity-90"
                    onClick={() => grade("correct")}
                    disabled={gradingInFlight}
                    data-grade-selected={gradingInFlight && pendingAction === "correct" ? "true" : "false"}
                    data-focus-role="primary-learning-action"
                    data-tap-feedback="immediate"
                >
                    Gewusst
                    {gradingInFlight && longWait && pendingAction === "correct" ? <span className="trainer-grade-wait" aria-hidden="true">Wird gespeichert …</span> : null}
                </button>
            </div>
            <span className="sr-only" role="status" aria-live="polite">{gradingInFlight && longWait ? "Bewertung wird noch gespeichert. Bitte warten." : ""}</span>
        </>
    );
}
