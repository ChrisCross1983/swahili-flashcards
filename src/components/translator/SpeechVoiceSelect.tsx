import type { SpeechVoice } from "@/lib/translator/speechConfig";

export function SpeechVoiceSelect({ voice, onChange, disabled, useSlots }: {
    voice: SpeechVoice; onChange: (voice: string) => void; disabled?: boolean; useSlots?: boolean;
}) {
    return <label className="flex items-center justify-between gap-3 py-2 text-sm">
        Stimme
        <select value={voice} disabled={disabled} onChange={event => onChange(event.target.value)}>
            <option value="alloy">{useSlots ? "Standardstimme" : "Alloy"}</option>
            <option value="marin">{useSlots ? "Alternative Stimme" : "Marin"}</option>
        </select>
    </label>;
}
