import { byteLimit, ComparisonError } from "./realtimeAudio.mjs";

export const azureRegion = "germanywestcentral";
const endpoint = `https://${azureRegion}.tts.speech.microsoft.com/cognitiveservices`;
const synthUrl = `${endpoint}/v1`;
export const voicesUrl = `${endpoint}/voices/list`;
export const azureFormat = "raw-24khz-16bit-mono-pcm";

export const azureMp3Formats = ["audio-24khz-48kbitrate-mono-mp3", "audio-24khz-96kbitrate-mono-mp3"];

export async function synthesizeAzureAudio({ key, ssml, signal, maxBytes = byteLimit, format = azureFormat }, fetcher = fetch) {
  if (format !== azureFormat && !azureMp3Formats.includes(format)) throw new Error("invalid_azure_format");
  const start = performance.now();
  let response;
  try { response = await fetcher(synthUrl, {
    method: "POST", redirect: "error", signal, body: ssml,
    headers: {
      "Ocp-Apim-Subscription-Key": key, "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": format,
    },
  }); } catch { throw new ComparisonError("local_or_transport_error", { phase: "azure_connect", elapsedMs: Math.round(performance.now() - start) }); }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ComparisonError("local_or_transport_error", { phase: "azure_http", handshakeStatus: response.status });
  }
  if (!response.body || !response.headers.get("content-type")?.match(/^(audio\/|application\/octet-stream)/i)) {
    await response.body?.cancel();
    throw new ComparisonError("local_or_transport_error", { phase: "azure_audio_format" });
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0, firstAudioMs = null;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value.byteLength) continue;
      firstAudioMs ??= performance.now() - start;
      total += value.byteLength;
      if (total > maxBytes) throw new ComparisonError("local_or_transport_error", { phase: "azure_audio_size" });
      chunks.push(value);
    }
    const declaredLength = response.headers.get("content-length");
    if (declaredLength !== null && Number(declaredLength) !== total) {
      throw new ComparisonError("local_or_transport_error", { phase: "azure_incomplete" });
    }
    if (!total || (format === azureFormat && total % 2)) throw new ComparisonError("local_or_transport_error", { phase: "azure_pcm" });
    const providerResponseReadyMs = Math.round(performance.now() - start);
    const audio = Buffer.concat(chunks, total);
    if (format !== azureFormat && !(
      audio.subarray(0, 3).toString() === "ID3" ||
      (audio.length >= 4 && audio[0] === 0xff && (audio[1] & 0xe0) === 0xe0)
    )) throw new ComparisonError("local_or_transport_error", { phase: "azure_mp3" });
    return { audio, firstAudioMs, providerResponseReadyMs, reportedModel: null, usage: null };
  } catch (error) {
    const phase = error instanceof ComparisonError ? error.diagnostics.phase : "azure_download";
    throw new ComparisonError("local_or_transport_error", {
      phase, bytesReceived: total, elapsedMs: Math.round(performance.now() - start),
      ...(firstAudioMs === null ? {} : { firstAudioMs: Math.round(firstAudioMs) }),
    });
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// Preserve the PCM-only benchmark contract.
export async function synthesizeAzure(options, fetcher = fetch) {
  const { audio, ...metadata } = await synthesizeAzureAudio({ ...options, format: azureFormat }, fetcher);
  return { pcm: audio, ...metadata };
}

export const azureVoices = {
  sw: ["sw-TZ-DaudiNeural", "sw-TZ-RehemaNeural"],
  de: ["de-DE-ConradNeural", "de-DE-KatjaNeural"],
};

export function azureSpeechSsml(text, language, voice, speed) {
  if (!Object.hasOwn(azureVoices, language) || !azureVoices[language].includes(voice) ||
      !Number.isFinite(speed) || speed < 0.8 || speed > 1.2) throw new Error("invalid_azure_speech_parameters");
  for (const char of text) {
    const n = char.codePointAt(0);
    if (!(n === 9 || n === 10 || n === 13 || n >= 32 && n <= 0xD7FF ||
        n >= 0xE000 && n <= 0xFFFD || n >= 0x10000)) throw new Error("invalid_azure_speech_text");
  }
  const escaped = text.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
  const body = speed === 1 ? escaped : `<prosody rate="${speed}">${escaped}</prosody>`;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voice.slice(0, 5)}"><voice name="${voice}">${body}</voice></speak>`;
}
