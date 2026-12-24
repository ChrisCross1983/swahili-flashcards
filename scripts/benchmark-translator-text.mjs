import { main } from "./translator-text/run.mjs";

const preflightReasons = {
  authorization_or_limits_missing: "Kostenfreigabe für den Live-Modus oder Preis- und Budgetangaben fehlen.",
  conflicting_modes: "Vorabprüfung, Live-Ausführung und Wiederaufnahme müssen getrennt aufgerufen werden.",
  env_local_unreadable: "Die ausdrücklich gewählte .env.local konnte nicht sicher gelesen werden.",
  full_comparison_requirements: "Der Gesamtlauf braucht vollständige Paare, Referenzreview und Cache-Schreibreserve.",
  focused_development_plan: "Kandidat B benötigt die 16 festgelegten Entwicklungsfälle, den historischen Lauf und das Referenzreview.",
  focused_development_history: "Der historische Lauf und die importierte KI-Bewertung passen nicht zusammen.",
  focused_development_not_release_scoring: "Die fokussierte Entwicklungsstichprobe mit historischen Vergleichswerten erfüllt kein gepaartes Freigabedesign.",
  local_request_verification_failed: "Der erwartete Responses-Request konnte lokal nicht verifiziert werden.",
  node_fetch_unavailable: "Die Node-Laufzeit stellt kein fetch bereit.",
  openai_key_missing_or_invalid: "OPENAI_API_KEY fehlt oder hat ein ungültiges Format.",
  planned_budget_exceeded: "Die Reservierung des geplanten Laufs überschreitet das Budget.",
  provider_environment_invalid: "Provider-Endpunkt, Header oder Laufzeitumgebung sind für den lokalen Benchmark unzulässig.",
  resume_plan_mismatch: "Der gespeicherte Lauf gehört zu einer anderen Implementierung oder Konfiguration.",
  unexpected_translation_model: "Das konfigurierte Übersetzungsmodell entspricht nicht dem festgelegten Benchmarkmodell.",
};

await main().catch((error) => {
  if (error.name === "AbortError") {
    process.stderr.write("Textbenchmark unterbrochen. Der Lauf kann mit denselben Parametern und --resume fortgesetzt werden.\n");
    process.exitCode = 130;
  } else {
    process.stderr.write(error.cause === "uncertain_dispatch"
      ? "Wiederaufnahme blockiert. Ein gespeicherter Versuch hat kein Ergebnis und könnte bereits berechnet worden sein.\n"
      : Object.hasOwn(preflightReasons, error.cause)
        ? `Vorabprüfung abgebrochen (${error.cause}). ${preflightReasons[error.cause]} Keine Provider-Anfrage aus dieser Vorabprüfung.\n`
        : "Textbenchmark abgebrochen. Eingaben, Budget und lokale Berechtigungen prüfen.\n");
    process.exitCode = 1;
  }
});
