"use client";

import { useEffect, useRef, useState } from "react";
import { audioComparisonCases } from "@/lib/translator/audioComparisonCases";
import { speechFailureDiagnostics, type SpeechFailureDiagnostics } from "@/lib/translator/speechFailureDiagnostics";
import { requestTranslatorSpeech, type TranslatorSpeechGenerationDiagnostics } from "@/lib/translator/speechClient";
import type { SpeechVoice } from "@/lib/translator/speechConfig";

type Playback = { replay: boolean; clickedAt: string; startMs?: number; endMs?: number; endedAt?: string; duration?: number; error?: string };
type Row = {
  key: string; id: string; startedAt: string; status: "started" | "ready" | "failed"; error?: string; failureDiagnostics?: SpeechFailureDiagnostics;
  audio?: ArrayBuffer; mime?: string; diagnostics?: TranslatorSpeechGenerationDiagnostics; playbacks: Playback[];
  pronunciation?: number; intelligibility?: number; artifacts?: string;
};
const dbName = "swady-q9a2-audio-comparison";
async function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("cases", { keyPath: "key" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
async function store<T>(mode: IDBTransactionMode, action: (table: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction("cases", mode);
      const request = action(transaction.objectStore("cases"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? new Error("Speichertransaktion abgebrochen"));
      transaction.onerror = () => reject(transaction.error ?? request.error);
    });
  } finally { db.close(); }
}
const readRows = () => store("readonly", table => table.getAll()) as Promise<Row[]>;
const reserve = (row: Row) => store("readwrite", table => table.add(row));
const save = (row: Row) => store("readwrite", table => table.put(row));
const voiceNames = { de: "de-DE-KatjaNeural", sw: "sw-TZ-DaudiNeural" } as const;

export default function AudioComparison({ owner, format, profiles, slots }: {
  owner: string; format: string; profiles: Record<"de" | "sw", string>; slots: Record<"de" | "sw", SpeechVoice>;
}) {
  const label = format.includes("mp3") ? "MP3 · 24 kHz · 48 kbit/s" : "WAV · 24 kHz · 16 Bit";
  const prefix = `q9a2:${owner}:${format}:`;
  const rowsRef = useRef<Record<string, Row>>({});
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const lock = useRef(false);
  const player = useRef<HTMLAudioElement | null>(null);
  const url = useRef("");
  const activePlayback = useRef(false);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    let current = true;
    readRows().then(all => {
      if (!current) return;
      const selected = Object.fromEntries(all.filter(row => row.key.startsWith(prefix)).map(row => [row.id, row]));
      rowsRef.current = selected; setRows(selected); setLoaded(true);
    }).catch(() => { if (current) setProblem("Lokaler Speicher nicht verfügbar. Der Test kann nicht gestartet werden."); });
    return () => { current = false; player.current?.pause(); if (url.current) URL.revokeObjectURL(url.current); };
  }, [prefix]);

  async function persist(row: Row) {
    rowsRef.current = { ...rowsRef.current, [row.id]: row };
    setRows(rowsRef.current);
    try { await save(row); } catch { setProblem("Messwerte konnten nicht gespeichert werden. Bitte Test stoppen."); }
  }

  async function generate(item: typeof audioComparisonCases[number]) {
    if (!loaded || lock.current || problem || rowsRef.current[item.id]) return;
    lock.current = true; setBusy(true);
    const row: Row = { key: prefix + item.id, id: item.id, startedAt: new Date().toISOString(), status: "started", playbacks: [] };
    try {
      // IDB add is atomic across tabs. Commit the reservation before sending anything.
      await reserve(row);
    } catch {
      setProblem("Dieser Fall wurde bereits gestartet oder der Speicher ist nicht verfügbar. Bitte Seite neu laden und vorhandene Messwerte prüfen.");
      lock.current = false; setBusy(false); return;
    }
    rowsRef.current = { ...rowsRef.current, [item.id]: row }; setRows(rowsRef.current);
    try {
      const asset = await requestTranslatorSpeech(item.text, item.language, 0.9, {
        voice: slots[item.language], speechProfile: profiles[item.language],
      });
      const d = asset.diagnostics;
      const mime = format.includes("mp3") ? "audio/mpeg" : "audio/wav";
      if (d.ttsProvider !== "azure" || d.ttsFormat !== format || d.ttsVoice !== voiceNames[item.language] ||
          d.ttsSpeed !== 0.9 || asset.audio.type !== mime || !asset.audio.size) throw new Error("Audioformat, Stimme oder Tempo stimmen nicht mit dem Testprofil überein.");
      await persist({ ...row, status: "ready", audio: await asset.audio.arrayBuffer(), mime: asset.audio.type, diagnostics: d });
    } catch (error) {
      await persist({ ...row, status: "failed", failureDiagnostics: speechFailureDiagnostics(error), error: error instanceof Error ? error.message : "Sprachausgabe fehlgeschlagen." });
      setProblem("Test gestoppt. Der gestartete Fall wird nicht erneut angefragt.");
    } finally { lock.current = false; setBusy(false); }
  }

  function play(id: string) {
    const row = rowsRef.current[id];
    if (!row?.audio || activePlayback.current) return;
    player.current?.pause();
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = URL.createObjectURL(new Blob([row.audio], { type: row.mime }));
    const audio = new Audio(url.current); player.current = audio;
    const started = performance.now();
    const index = row.playbacks.length;
    const playback: Playback = { replay: index > 0, clickedAt: new Date().toISOString() };
    activePlayback.current = true; setPlaying(true);
    void persist({ ...row, playbacks: [...row.playbacks, playback] });
    function update(fields: Partial<Playback>) {
      const latest = rowsRef.current[id];
      const playbacks = [...latest.playbacks];
      playbacks[index] = { ...playbacks[index], ...fields };
      void persist({ ...latest, playbacks });
    }
    function finish(fields: Partial<Playback>) {
      if (player.current !== audio || !activePlayback.current) return;
      update(fields); activePlayback.current = false; setPlaying(false);
    }
    audio.onplaying = () => update({ startMs: Math.round(performance.now() - started) });
    audio.onended = () => finish({ endMs: Math.round(performance.now() - started), endedAt: new Date().toISOString(), ...(Number.isFinite(audio.duration) ? { duration: audio.duration } : {}) });
    audio.onerror = () => finish({ error: "Audio konnte nicht abgespielt werden." });
    void audio.play().catch(() => finish({ error: "Wiedergabe konnte nicht gestartet werden. Erneut abspielen verwendet den Cache." }));
  }

  function rate(id: string, values: Partial<Row>) {
    const row = rowsRef.current[id]; if (row) void persist({ ...row, ...values });
  }
  function exportReport() {
    const results = audioComparisonCases.map(item => {
      const row = rowsRef.current[item.id];
      if (!row) return { ...item, status: "not_started" };
      const { audio, key: _key, ...report } = row;
      void _key;
      return { ...item, ...report, bytes: audio?.byteLength ?? null, mime: row.mime ?? null };
    });
    const file = new Blob([JSON.stringify({ test: "Q9a.2", format, speed: 0.9, voices: voiceNames, exportedAt: new Date().toISOString(), results }, null, 2)], { type: "application/json" });
    const href = URL.createObjectURL(file);
    const link = document.createElement("a"); link.href = href; link.download = `swady-q9a2-${format.includes("mp3") ? "mp3" : "wav"}.json`;
    document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  const blocked = Object.values(rows).some(row => row.status !== "ready") && !busy;
  return <main className="mx-auto max-w-2xl p-4 sm:p-6 space-y-4">
    <h1 className="text-2xl font-semibold">Audiovergleich</h1>
    <p className="text-lg font-semibold" data-testid="active-audio-format">{label}</p>
    <p>Katja · Daudi · Tempo 0,9. Jeden Fall einmal laden, anhören und erneut abspielen. Bewerte anschließend die Hörqualität.</p>
    <p>{loaded ? Object.keys(rows).length : "…"} / 4 Testfälle gestartet</p>
    {(problem || blocked) && <p role="alert" className="rounded-xl border p-3 text-red-700">{problem || "Ein Fall wurde unterbrochen. Bitte reportieren; keine weiteren Synthesen."}</p>}
    {audioComparisonCases.map(item => {
      const row = rows[item.id]; const diagnostics = row?.diagnostics;
      return <section key={item.id} className="rounded-2xl border border-soft bg-surface p-4 space-y-3" data-testid={`audio-case-${item.id}`}>
        <h2 className="font-semibold">Fall {item.id} – {item.label}</h2>
        <p className="break-words">{item.text}</p>
        <button className="rounded-xl bg-accent-primary text-on-accent px-4 py-3 w-full disabled:opacity-50" disabled={!loaded || busy || playing || Boolean(row) || Boolean(problem) || blocked} onClick={() => void generate(item)}>Audio laden</button>
        {row?.status === "ready" && <>
          <button className="rounded-xl border px-4 py-3 w-full disabled:opacity-50" disabled={playing} onClick={() => play(item.id)}>{row.playbacks.length ? "Erneut abspielen (Cache)" : "Abspielen"}</button>
          <p className="text-sm">{row.audio?.byteLength} Bytes · {row.mime} · Azure {diagnostics?.ttsGenerationMs ?? "–"} ms · Download {diagnostics?.ttsClientDownloadTotalMs ?? "–"} ms</p>
          <p className="text-sm">Wiedergaben beendet: {row.playbacks.filter(p => p.endedAt).length}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {(["pronunciation", "intelligibility"] as const).map(field => <label key={field} className="block">{field === "pronunciation" ? "Aussprache" : "Verständlichkeit"}
              <select className="block border rounded-xl p-2 w-full" value={row[field] ?? ""} onChange={e => rate(item.id, { [field]: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">Bewerten</option>{[5, 4, 3, 2, 1].map(n => <option key={n}>{n}</option>)}
              </select>
            </label>)}
          </div>
          <label className="block">Kompressionsartefakte / Notizen<textarea className="block border rounded-xl p-2 w-full" value={row.artifacts ?? ""} onChange={e => rate(item.id, { artifacts: e.target.value })} /></label>
        </>}
        {row?.status === "started" && <p>{busy ? "Audio wird geladen …" : "Anfrage unterbrochen – kein erneuter Versuch."}</p>}
        {row?.status === "failed" && <p>{row.error}</p>}
      </section>;
    })}
    <button className="rounded-xl bg-accent-primary text-on-accent px-4 py-3 w-full disabled:opacity-50" disabled={!loaded || busy || playing} onClick={exportReport}>Messreport als JSON exportieren</button>
  </main>;
}
