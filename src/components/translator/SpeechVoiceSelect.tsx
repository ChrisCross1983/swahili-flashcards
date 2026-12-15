import type { SpeechVoice } from "@/lib/translator/speechConfig";

export function SpeechVoiceSelect({ voice, onChange, disabled }: {
    voice: SpeechVoice; onChange: (voice: string) => void; disabled?: boolean;
}) {
    return <label className="flex items-center justify-between gap-3 py-2 text-sm">
        Stimme
        <select value={voice} disabled={disabled} onChange={event => onChange(event.target.value)}>
            <option value="alloy">Alloy</option>
            <option value="marin">Marin</option>
        </select>
    </label>;
}
