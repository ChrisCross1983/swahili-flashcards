// A 24 kHz mono PCM second takes 48 kB. Keep usual parts well below the
// provider's hard 4.2 MB audio cap, including at the slowest supported speed.
export function speechParts(text: string): string[] {
    const parts: string[] = [];
    let rest = text;
    while (rest.length > 650) {
        const prefix = rest.slice(0, 650);
        const sentence = Math.max(...Array.from(prefix.matchAll(/[.!?]\s+/gu), m => m.index + 1), 0);
        const boundary = sentence >= 325 ? sentence : prefix.search(/\s+\S*$/u);
        if (boundary <= 0) {
            // Preserve unusually long single words. The audio cap still applies.
            const nextSpace = rest.slice(650).search(/\s/u);
            if (nextSpace < 0) break;
            parts.push(rest.slice(0, 650 + nextSpace));
            rest = rest.slice(650 + nextSpace).trimStart();
            continue;
        }
        parts.push(rest.slice(0, boundary));
        rest = rest.slice(boundary).trimStart();
    }
    parts.push(rest);
    return parts;
}

export async function joinSpeechWav(files: Blob[]) {
    const first = files[0];
    const header = new Uint8Array(await first.slice(0, 44).arrayBuffer());
    const view = new DataView(header.buffer);
    if (String.fromCharCode(...header.slice(0, 4)) !== "RIFF" ||
        String.fromCharCode(...header.slice(8, 16)) !== "WAVEfmt " ||
        String.fromCharCode(...header.slice(36, 40)) !== "data" ||
        view.getUint16(20, true) !== 1 || view.getUint16(22, true) !== 1 ||
        view.getUint32(24, true) !== 24000 || view.getUint16(34, true) !== 16) throw new Error("invalid_speech_file");
    const pcm: Blob[] = [];
    for (const file of files) {
        const bytes = new Uint8Array(await file.slice(0, 44).arrayBuffer());
        if (file.type !== "audio/wav" || file.size <= 44 || file.size % 2 ||
            bytes.length !== 44 || bytes.some((v, i) => (i < 4 || (i >= 8 && i < 40)) && v !== header[i]) ||
            new DataView(bytes.buffer).getUint32(40, true) !== file.size - 44) throw new Error("invalid_speech_file");
        pcm.push(file.slice(44));
    }
    const length = pcm.reduce((n, file) => n + file.size, 0);
    view.setUint32(4, length + 36, true);
    view.setUint32(40, length, true);
    return new Blob([header, ...pcm], { type: "audio/wav" });
}
