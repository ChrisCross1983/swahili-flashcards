const get = (id) => document.getElementById(id);
const audio = document.querySelector("audio");
const names = {
  pronunciation: "Aussprache", intelligibility: "Verständlichkeit", naturalness: "Natürlichkeit",
  rhythm: "Betonung und Sprachrhythmus", pace: "Sprechtempo", completeness: "Vollständigkeit",
  artifacts: "Freiheit von hörbaren Artefakten",
};
const scales = Object.entries(names).map(([key, label]) => {
  const field = document.createElement("label");
  field.textContent = label;
  const select = document.createElement("select");
  for (let index = 0; index <= 5; index++) {
    select.add(new Option(index ? String(index) : "Offen", index ? String(index) : ""));
  }
  field.append(select);
  get("ratings").append(field);
  return [key, select];
});

async function start() {
  const response = await fetch("/manifest.json");
  if (!response.ok) throw new Error("manifest");
  const { runId, clips } = await response.json();
  if (!clips.length) { get("status").textContent = "In diesem Lauf liegt keine vollständige Hörprobe vor."; return; }
  let index = 0, state, started = null, playbackStartMs = null;
  const key = () => `q5-tts:${runId}:${get("reviewer").value}`;
  const load = () => {
    try { state = JSON.parse(localStorage.getItem(key())) ?? { ratings: {}, index: 0 }; }
    catch { state = { ratings: {}, index: 0 }; }
    index = Math.min(Math.max(state.index ?? 0, 0), clips.length - 1);
  };
  const progress = () => {
    const complete = Object.values(state.ratings).filter((entry) =>
      Object.values(entry.scores).every((score) => score !== null)).length;
    get("status").textContent = `${complete} von ${clips.length} Bewertungen vollständig`;
    try { localStorage.setItem(key(), JSON.stringify(state)); }
    catch { get("status").textContent += " · Lokale Speicherung nicht verfügbar, bitte exportieren."; }
  };
  const show = () => {
    const clip = clips[index], entry = state.ratings[clip.slot];
    audio.pause();
    started = null;
    playbackStartMs = entry?.browserPlayingDelayMs ?? null;
    audio.src = `/audio/${clip.slot}.wav`;
    get("text").textContent = clip.text;
    get("text").lang = clip.language;
    get("progress").textContent = `Hörprobe ${index + 1} von ${clips.length}`;
    get("previous").disabled = index === 0;
    get("next").disabled = index === clips.length - 1;
    for (const [k, select] of scales) select.value = entry?.scores[k] ?? "";
    get("critical").checked = entry?.critical ?? false;
    get("notes").value = entry?.notes ?? "";
    state.index = index;
    progress();
  };
  const save = () => {
    state.ratings[clips[index].slot] = {
      scores: Object.fromEntries(scales.map(([k, select]) => [k, select.value ? Number(select.value) : null])),
      critical: get("critical").checked, notes: get("notes").value.trim(), browserPlayingDelayMs: playbackStartMs,
    };
    progress();
  };
  get("rating").addEventListener("input", save);
  get("rating").addEventListener("submit", (event) => event.preventDefault());
  get("reviewer").addEventListener("change", () => { load(); show(); });
  get("previous").addEventListener("click", () => { index--; show(); });
  get("next").addEventListener("click", () => { index++; show(); });
  get("replay").addEventListener("click", async () => {
    audio.pause();
    audio.currentTime = 0;
    started = performance.now();
    try { await audio.play(); }
    catch { started = null; get("status").textContent = "Wiedergabe konnte nicht gestartet werden."; }
  });
  audio.addEventListener("playing", () => {
    if (started === null) return;
    playbackStartMs = Math.round(performance.now() - started);
    started = null;
    save();
  });
  get("export").addEventListener("click", () => {
    const reviewer = get("reviewer").value;
    const blob = new Blob([JSON.stringify({ schema: "q5-tts-listening-review-v1", runId, reviewer, entries: state.ratings }, null, 2)],
      { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `q5-hoerbewertung-${reviewer}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  load();
  show();
  get("panel").hidden = false;
}
start().catch(() => { get("status").textContent = "Die Hörproben konnten nicht geladen werden."; });
