import type { SpeechVoice } from "@/lib/translator/speechConfig";

export function SpeechVoiceSelect({ voice, onChange, disabled, useSlots, responsive = false }: {
    voice: SpeechVoice; onChange: (voice: string) => void; disabled?: boolean; useSlots?: boolean; responsive?: boolean;
}) {
    return <label className={`flex items-center justify-between gap-3 py-2 text-sm ${responsive ? "min-w-0 flex-wrap" : ""}`}>
        Stimme
        <select className={responsive ? "max-w-full min-w-0" : undefined} value={voice} disabled={disabled} onChange={event => onChange(event.target.value)}>
            <option value="alloy">{useSlots ? "Standardstimme" : "Alloy"}</option>
            <option value="marin">{useSlots ? "Alternative Stimme" : "Marin"}</option>
        </select>
    </label>;
}
