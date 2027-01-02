# Swady · AP-02 Übersetzer — Architektur- und Entwicklungs-Masterplan

**Stand:** 28.12.2026 · **Version:** 1.2 (Repository-Referenz, Q8a)
**Zielpfad:** `docs/AP-02-TRANSLATOR-MASTERPLAN.md`  
**Verantwortung:** Christian (Produktentscheidungen, Praxisabnahme); Codex (Implementierung und technische Verifikation); ChatGPT (strategisches Sparring und Auswertung).  
**Scope:** Übersetzer in der bestehenden Swady-Lern-App, einschließlich gemeinsam genutzter KI-Infrastruktur, Security, QA und Release-Gates. Keine Neuentwicklung der Lern-App.

> Dieses Dokument ist das dauerhafte strategische Gedächtnis des Übersetzers. Die bestehende [AP-02-Roadmap](AP-02-TRANSLATOR-ROADMAP.md) bleibt das operative Statusregister. Detailberichte bleiben die Evidenz. Der Masterplan legt Entscheidungen, Reihenfolge, Abhängigkeiten und Zielbild fest. Änderungen am Plan sind zu versionieren, nicht stillschweigend umzudeuten.

## 0. Schnellübernahme für einen neuen Chat oder Codex-Agenten

1. Masterplan, operative Roadmap, README, vorhandene AGENTS.md und die Berichte des nächsten Arbeitspakets lesen.
2. Tatsächlichen Git-Status, Branch, HEAD, Origin, uncommittete Änderungen und aktive Umgebung abgleichen. Keine Änderungen anderer Arbeit verwerfen. Dieser Stand basiert auf GitHub-Lesestand sowie den berichteten lokalen Arbeiten; er ist kein Ersatz für den lokalen Checkout.
3. Q8a.1 absolvierte 8 STT- und 8 Terra-Aufrufe auf vier bestätigten synthetischen Entwicklungsclips. GPT-Zielprofil offline validiert, Qualitätsfreigabe wegen kritischer Kiswahili-Fehler offen. Q8f.1 zeigte Azure-Vorteile auf zwei Azure-TTS-SW-Clips; Q8f.2 fand bei menschlicher Stimme Azure AUTO 0/3 korrekt als `sw-TZ`. Q8f.3 belegte auf denselben drei SW-Clips eine starke Verbesserung durch explizite Sprachvorgabe: GPT `languages:["sw"]` erzielte 8,7 % WER und 2/3 exakte Sätze, `si leo` blieb im dritten zu `sileo` verbunden. Q8f.4 prüfte erstmals den dokumentierten GPT-Hint `languages:["de","sw"]` auf denselben sechs menschlichen DE-/SW-Dateien: SW-WER ging von 73,9 % auf 26,1 %, jedoch nur 1/3 exakt; die traditionelle Uhrzeit blieb falsch und Provider-Metadaten klassifizierten alle drei SW-Dateien weiter als DE. Deutsch-WER stieg von 12,0 % auf 16,0 %; `Ersatzteile` wurde zu `Satzteile`. Kein AUTO-Qualitätsgate. GPT bleibt bevorzugtes Upload-STT, Azure zurückgestellt, Live/Realtime unverändert. Siehe [Q8f.1](AP-02-Q8f1-AZURE-STT-COMPARISON.md), [Q8f.2](AP-02-Q8f2-HUMAN-SPEECH-VALIDATION.md), [Q8f.3](AP-02-Q8f3-KISWAHILI-ROOT-CAUSE.md) und [Q8f.4](AP-02-Q8f4-AUTO-LANGUAGE-DETECTION.md).
   Q8f.5 ist als geschützte Preview für Commit `d33b4b5` bereitgestellt. Q8f.5.1 dokumentiert sieben praktische Aufnahmeversuche: 7/7 technisch erfolgreich, 7/7 richtige Provider-Sprachzuordnung, 6/7 beim ersten Versuch inhaltlich korrekt; sechs unterschiedliche Sätze waren bei Wiederholung korrekt. Alle Versuche liefen im absichtlich gewählten Uploadpfad (`realtime_disabled`), kein Realtime-Ausfall. Stop-zu-Play-Baseline: Median 6.811 ms/P90 10.192 ms. Q8f.5.2 aktualisiert lokal responsive UX, Preview-Default 0,9 und Diagnoseinstrumentierung. Die zweite authentifizierte Diagnoseabfrage entfällt nur beim vollständig instrumentierten Azure-TTS-Pfad; eine direkte Latenzeinsparung ist nicht live belegt. Praktische Preview-Qualitätsfreigabe bleibt offen. [Q8f.5](AP-02-Q8f5-DUAL-SPEAKER-UX.md) · [Q8f.5.2](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md).
4. Product owner möchte gute Aussprache, korrekte Bedeutung, zuverlässige Verarbeitung, günstige private Nutzung und niedrige Wartungslast. Keine künstliche Mehrmodellstrategie und keine endlosen Benchmarks.
5. Reale personenbezogene Inhalte, Produktionskonten und produktive Daten bleiben aus experimentellen Tests heraus. Git-/Preview- und Kostenfreigaben differenzieren; bestehende Schutzmaßnahmen nicht umgehen.
6. Nach Abschluss: Roadmap, diesen Masterplan (Status und Entscheidungslog), Detailbericht, Tests, offene Fragen und nächste Schritte aktualisieren. Keine vermeintliche Abnahme ohne Beleg.

## 1. Produktvision und Prioritäten

Swady soll Christian und Ramona in Tansania bei realen deutsch-kiswahilischen Gesprächen unterstützen, zusätzlich zum bestehenden Vokabeltrainer. Typische Szenarien: Markt, Haushalt, Werkstatt, Termine, Beträge, Anweisungen. Der Nutzer soll nicht wissen müssen, welches Modell oder welcher Transport für einen einzelnen Satz gewählt wird.

**Produktziele**
- Originalgetreue Sprachaufnahme und Erkennung, besonders bei Kiswahili, Hintergrundgeräuschen und verschiedenen Sprechern.
- Zuverlässige automatische Sprachbestimmung in beiden Richtungen, auch bei Sprachwechsel, neuen Gesprächspartnern und unsicheren Transkripten. Providerhinweis, Provider-Metadaten und appseitige Richtungsentscheidung als getrennte Evidenz behandeln.
- Vollständige Übersetzung ohne Umdeutung, Auslassung, erfundene Details oder Wechsel des Satzmodus.
- Verständliche, korrekt ausgesprochene Audios in beiden Richtungen. Natürlichkeit ist willkommen, aber kein Selbstzweck.
- Kurze Wartezeiten und zuverlässige Unterbrechung, Wiederaufnahme und Fehlermeldung.
- Preis-Leistungs-Verhältnis für private Alltagsnutzung; möglichst wenige aktive Modelle, keine ungeprüften automatischen Modellwechsel.
- Veränderungen isoliert entwickeln, nachvollziehbar testen und kontrolliert freigeben.

**Qualitätsreihenfolge:** Bedeutung, Pflichtfakten und Aussprache/Verständlichkeit zuerst; technische Vollständigkeit und Datenschutz sind nicht verhandelbare Gates; dann Latenz, Kosten und Wartbarkeit; Natürlichkeit nachrangig. Verbindlicher Modellbewertungsgrundsatz ab Q8b.2 nach Bestehen der Ausschlussgates: Qualität 50 %, Performance 20 %, Wirtschaftlichkeit 15 %, Zuverlässigkeit 10 %, Wartbarkeit 5 %. Teilskalen und Messgrenzen vor dem Vergleich definieren; fehlende Evidenz als unbekannt ausweisen. Kritische Bedeutungs-, Vollständigkeits-, Datenintegritäts- oder Sicherheitsfehler bleiben unabhängig vom Gesamtscore Ausschlusskriterien. WER/CER und semantisch gleichwertige Zahlen-/Zeitformatierungen getrennt beurteilen. Die historischen Q4-/Q5-Schwellen bleiben in ihren Berichten erhalten. Neue Abnahmekriterien müssen *vor* einem neuen Vergleich dokumentiert sein.

Pflichtfakten: Geld, Menge, Zahlen, Negationen und Modalität, Zeitwerte/-relationen, Personen-/Objektbezug, Ortsnamen, Warnungen, Reihenfolge, Fristen und wichtige Anweisungen. Ambiguität erhalten; nichts erfinden. Traditionelle Kiswahili-Uhrzeit nur bei gerechtfertigtem Kontext konvertieren (`saa nne asubuhi` → 10 Uhr morgens).

## 2. Architektur — Ist und Ziel

### 2.1 Gemeinsames Fundament

- Next.js/TypeScript, Supabase Auth/Datenbank/Storage und Vercel. Bestehende Lernfunktionen bleiben unverändert.
- Classic: `/translator`, `TranslatorView`, Reducer, Recorder-Controller, Realtime-Manager, serverseitige STT-/Übersetzungsgateways, TTS-Provider sowie Player/Cache.
- MediaRecorder sichert das Original für den Classic-Rescue-Pfad. Realtime-Text wird nur mit korrekter Commit-/Item-Zuordnung verarbeitet. Bei Upload wird der Originalblob verwendet. Pending Audio dient der Wiederaufnahme und ist getrennt von Diagnoseevidenz.
- Realtime-WebRTC, insbesondere auf iPhone/WebKit, besitzt eigene Kompatibilitäts- und Freigaberegeln. Live V2 teilt wesentliche Bausteine, hat laut Roadmap aber keinen Originaldatei-Rescue wie Classic. Live V1 hat einen separaten Providerpfad; seine Nutzung und Zukunft sind zu prüfen, keine blinde Entfernung.
- Serverseitige Modell- und Providerentscheidung; API-Schlüssel nie im Client. Bestehende Authentifizierung, owner_key-Filter, RLS, private Storage-Pfade, Account Isolation und Consent-Grenzen bleiben erhalten.
- Classic/Live V2 übersetzen den bestätigten Volltext. Essence ist eine getrennte Darstellung; nicht als verkürzter TTS-Ersatz verwenden.

### 2.2 Dokumentierter Modellstand (historischer Q7c-Stand und aktuelle Preview)

| Funktion | Geschützte Q7c-Preview | Status |
|---|---|---|
| Realtime STT | gpt-live-transcribe | 11 Realtime-Turns im jüngsten Praxistest; nicht mit Upload verwechseln |
| Classic Upload bei explizitem SW → DE | gpt-transcribe | Q7c-Profil; Mini als bisherige Alternative |
| Classic Upload bei Deutsch/AUTO | gpt-4o-mini-transcribe; ggf. Whisper | Altpipeline; abzulösen |
| Übersetzung | gpt-5.6-terra, Baseline-Prompt | beide Sprachrichtungen |
| TTS | Azure Speech, Region germanywestcentral, F0 | Katja/Conrad (DE), Daudi/Rehema (SW), Starttempo 1,0 |
| Alternative TTS | OpenAI, bewusst serverseitig konfigurierbar | vorhandene Alternative, keine automatische Azure-Fehlerweiterleitung |

Production war laut letzter dokumentierter Abnahme weiterhin auf `eeece0c`, Feature-Branch `ap-02/translator-reliability-ux` zuletzt auf `da9b547`. Q7b-Bericht und finale Q7c-Dokumentschritte waren lokal noch nicht vollständig eingecheckt. Q7c-Deployment wurde als Ready gemeldet. Am 27.12.2026 bestätigte Vercel CLI die bisherigen Ready-Deployments `dpl_2TXbCXuwPgF7WVznne8ChU1hc2JJ` (Preview) und `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R` (Production). Der lokale Branch stand auf `da9b547d51ea689cce7db15587ec3b9c69b2cc39` und dem gleichen lokalen Origin-Tracking-Ref; `origin/main` auf `eeece0c`. Q7b-Bericht unversioniert, Q7c und Roadmap lokal modifiziert. Diese Änderungen wurden erhalten. Deployment-Commit und Runtime-Variablen stammen aus Q7b/Q7c, nicht aus der erneuten Metadatenabfrage. Zu diesem historischen Zeitpunkt war das Q8a-Zielprofil lokal. Die bisherige geschützte Classic-Referenz war Q8f.5.6 (`6c9cc11`, `dpl_52c69nqaFTprfH8ZDRnTA5Gwci8x`, `fra1`) mit `gpt-transcribe-dual-speaker`, GPT Transcribe für beide explizite Sprachrichtungen, Terra und Azure Katja/Daudi (Starttempo 0,9). Christians praktische Kurzabnahme ist in Q8b.2 dokumentiert. Q8f.6.1 hat Q8b.2 und Q8f.6 gemeinsam auf der neuen geschützten Frankfurt-Preview `dpl_H416WCsxVEXrd6D2EMo2kur35nYv` (Commit `66d8539`) bereitgestellt. Realtime ist experimentell und im regulären Classic-Profil deaktiviert. Production-Referenz `origin/main` bleibt `eeece0c`. [Historische Q8f.6.1-Import-Preview](https://swahili-flashcards-n80l62tji-chriscross-projects-79715c15.vercel.app/import). Der finale RC ist `4b4afe7`, `dpl_5KL6NwX6WtkWHDpMwkjFsiza7qde`, READY in fra1. [Aktuelle geschützte RC-Preview](https://swahili-flashcards-26adjh5kg-chriscross-projects-79715c15.vercel.app/translator).

### 2.3 Bevorzugtes Zielbild

```mermaid
flowchart TD
  A[Mikrofon / Originalaudio] --> B[Spracherkennung]
  B --> C[Validiertes Transkript]
  C --> D[Textübersetzung DE SW / SW DE]
  D --> E[Vollständiger Zieltext]
  E --> F[Azure Speech]
  F --> G[Audio / Player / Cache]
  B -. kontrollierte Evidenz .-> H[Lokale Diagnostik / Qualität]
  D -. kontrollierte Evidenz .-> H
  F -. kontrollierte Evidenz .-> H
```

**Verbindliches Classic-Ziel ab Q8b.2:** zwei GPT-Modelle und Azure:
- GPT Transcribe für STT/Upload und Audio Rescue in beiden Sprachen. Explizite Sprecherbuttons sind bevorzugt; AUTO bleibt vorerst experimentell. Aufnahme- und Transportweg dürfen die korrekte Richtung nicht verändern.
- GPT-5.6 Terra für die Textübersetzung; zunächst den bewährten Baseline-Prompt unverändert lassen.
- Azure Speech für TTS: Katja (`de-DE-KatjaNeural`) und Daudi (`sw-TZ-DaudiNeural`) als Standardstimmen; Conrad und Rehema als vorhandene Alternativen. Starttempo 0,9 bei fehlender individueller Einstellung. Frankfurt (`fra1`) ist die bevorzugte geschützte Preview-Funktionsregion.
- GPT Live Transcribe bleibt experimentell im lokalen Q8b-Pfad. Keine Realtime-Aktivierung in der geschützten Classic-Preview. Bereits vorhandene Live-Pfade und Production-Defaults werden in diesem Arbeitspaket nicht umgestellt.
- Genau ein primärer STT-Uploadweg für DE/SW/AUTO; kein alter sprachabhängiger Mini-Fallback. Bei Fehlermeldungen klare kontrollierte Recovery mit Grenzen, niemals unbemerkte Modellkaskaden/Doppelabrechnungen.
- Kein neues dauerhaftes Modell nur für einen einzelnen bekannten Testsatz. Erst Fehlerstufe identifizieren, dann entscheiden.

GPT Transcribe unterstützt fertige Dateien und commitgebundene WebSocket-Transkription; WebRTC-Kompatibilität für unseren vorhandenen Pfad bleibt offen. Terra ist ein Textmodell, kein Audio-STT-Modell. Drei Verarbeitungsschritte sind absichtlich getrennt, um Qualität, Kosten, Stimmwahl und Fehlerursachen zu kontrollieren.

### 2.4 Architekturentscheidungen (ADR-ähnliches Register)

| ID | Entscheidung | Status / Begründung |
|---|---|---|
| D01 | Erkennung, Übersetzung, Synthese getrennt | Beibehalten: Fehler lokalisierbar, Spezialanbieter austauschbar |
| D02 | So wenige aktive Modelle wie möglich | Priorität: gemeinsames Modell DE/SW, Kompatibilität vor Zwangskonsolidierung |
| D03 | GPT Transcribe als gemeinsames Upload-/Rescue-Modell DE/SW | Verbindlich ab Q8b.2, explizite Richtung bevorzugt, AUTO experimentell |
| D04 | GPT Live Transcribe experimentell | Q8b.1: kritischer SW-Pflichtinformationsverlust und höherer STT-Gesamtmedian; keine Classic-Preview-Aktivierung |
| D05 | Terra Baseline zunächst erhalten | A abgelehnt; B explorativ nicht freigegeben; gezielte semantische Regressionen statt Prompt-Overkill |
| D06 | Azure TTS als bevorzugte Zielarchitektur | Preview technisch belegt; unabhängige Hör-/Datenschutz-/Produktfreigabe offen |
| D07 | Legacy STT ablösen | Offiziell bestätigt: Mini, Whisper und 4o Transcribe am 26.02.2027; älterer Mini-Snapshot am 20.01.2027. Q8a lokaler Upload-/Rescue-Zielpfad, verbleibende QA-/Production-Migration im Detailbericht. |
| D08 | Anbieterwechsel nur nach Gate | Kein automatischer Cross-Provider-Fallback, keine ungeprüften Kosten-/Datenschutzänderungen |
| D09 | Evidenz getrennt speichern | Standardreport technisch; Opt-in für Audio/Text, explizite Exportbestätigung, Widerruf und Kontobindung |
| D10 | Quellenbasierte Modellüberwachung | Zentraler Katalog, wöchentliche Prüfung, kein blindes Umschalten |
| D11 | Kleinste sinnvolle Tests | Archivierte Originale und vorhandene Korpora wiederverwenden, Holdout schützen |
| D12 | Alternative Anbieter nur als Challenger | Azure STT und Azure Translator zuerst evaluieren, wenn der Nutzen den Aufwand rechtfertigt |

## 3. Entwicklungshistorie und Befunde

Die folgenden Status sind dokumentierte historische Ergebnisse, nicht neu ausgeführte Tests. Lokale technische Abnahme, explorative Sprachbewertung und Production-Freigabe sind verschiedene Stufen.

| Paket | Erreicht / Entscheidung | Rest / Evidenz |
|---|---|---|
| AP-01.3 | OpenAI-Realtime-TTS-Integration vor AP-02. Separate damalige Production-Version | Historischer Vergleich, nicht Zielprovider für Swady-Übersetzer |
| AP-02.1 | Aufnahme-Lifecycle, Abbruch, Pending Audio, Browser und Account-Wechsel abgesichert | [Roadmap](AP-02-TRANSLATOR-ROADMAP.md); WebKit-Realtime gesondert |
| AP-02.Q1 | Root-Cause-Audit und Qualitätsplan | [Q1](AP-02-Q1-TRANSLATOR-AUDIT.md) |
| AP-02.Q2/Q2a | STT-Integrität, Plausibilitätsguard, Rettungspfad, Konto-/Datenisolation | 12/12 Browser, SEC-01 9/9 historisch; [Roadmap](AP-02-TRANSLATOR-ROADMAP.md) |
| AP-02.Q2b | Früh eintreffende Realtime-Deltas/Finals, Ack-Zuordnung, Diagnostik differenziert | 1.422 Tests historisch; keine Verwechslung von Item-Ack mit vollständigem übertragenem Audio |
| AP-02.Q3a | Lokaler STT-Benchmark: ZIP-Import, Hash, Dauer, Referenzen, Budget, Dry-Run, WER/CER | [Q3a](AP-02-Q3a-STT-BENCHMARK.md) |
| AP-02.Q3b | 26 private Originale importiert; 12 bestätigte, 21 Pflichtfakten; 24 Upload- und 12 Replay-Abschlüsse | [Q3b](AP-02-Q3b-STT-RESULTS.md); explorativ, teils starke Ventilatorgeräusche, weitere Sprecher/indep. Review offen |
| AP-02.Q3c | Geschützte Upload-Preview, serverseitige Policy, Modellprovenienz | [Q3c](AP-02-Q3c-STT-PREVIEW.md); WebRTC-Nachweis offen |
| AP-02.Q4a | Textkorpus 88 Fälle, 24 eingefrorene Holdout-Fälle; Semantikregression, Prompt-Kandidat | [Q4a](AP-02-Q4a-TRANSLATION-QUALITY.md) |
| AP-02.Q4b | Erstlauf vor Netz fehlerhaft; korrigierter Lauf 175/176; A zu teuer, Holdout schlechter, Timeout | [Q4b](AP-02-Q4b-CONTROLLED-COMPARISON.md); keine Produktionsaktivierung; menschliche Zweitprüfung offen |
| AP-02.Q4b.1 | B auf 16 schweren Entwicklungsfällen, 16/16 technisch; selektiver Gewinn, DE→SW Regressionen | [Q4b.1](AP-02-Q4b1-FOCUSED-SEMANTIC-OPTIMIZATION.md); Baseline bleibt |
| AP-02.Q5a | 36 synthetische TTS-Texte, acht zurückgehalten; Offline-Runner und Hörreview | [Q5-Bericht](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md) |
| AP-02.Q5b/c | 12 Paare Mini/Vollmodell; Vollmodell 3,56× Kosten/min, kein hinreichender Qualitätsgewinn; de-04 kritisch im ersten Review | Vollmodell zurückgestellt; Q5-Bericht, unabhängiges Gegenhören offen |
| AP-02.Q5c.1 | 4 Texte Alloy/Marin/Tempo, 12 Bewertungen; Alloy 1,0 favorisiert gegenüber Marin und 0,85 | Q5-Bericht |
| AP-02.Q5c.2 | 4 Kiswahili-Texte, Azure Daudi/Rehema vs Alloy; Daudi natürliche Stimme, wirtschaftlicher und schneller | Q5-Bericht; Rhythmusgate und unabhängige Bestätigung offen |
| AP-02.Q5d.1 | 4 deutsche Texte, Katja/Conrad vs Alloy; Katja gleichauf, schnelle Synthese | Q5-Bericht; de-04 widersprüchlich bewertet, offen |
| AP-02.Q6a | Datenschutz- und Evidenzaudit | [Q6a](AP-02-Q6a-TRANSLATOR-DIAGNOSTICS-AUDIT.md) |
| AP-02.Q6b.1 | Standardreport ohne Inhalte, Opt-in/Download, Widerruf, Konto-Bindung, Löschschutz | [Q6b.1](AP-02-Q6b1-DIAGNOSTIC-PRIVACY.md) |
| AP-02.Q6b.2 | TTS-Datei, SHA-256, Turn-/Attempt-/Player-Zuordnung, Cache, lokaler Hörviewer | [Q6b.2](AP-02-Q6b2-AUDIO-EVIDENCE.md); 12/12 Browser, SEC-01 9/9 |
| AP-02.Q7a | Geschützte Azure-Preview vorbereitet, vier Stimmen insgesamt | [Q7a](AP-02-Q7a-AZURE-PREVIEW.md); Commits 868d1fd, 4f1a2e3 |
| AP-02.Q7b | Isoliertes Supabase-Testprojekt, getrennte OpenAI-Preview-Zugänge; gehosteter Upload in WebKit; Fehler vier Bananen | [Q7b-Bericht](AP-02-Q7b-PROTECTED-PREVIEW.md) lokal vorhanden (vor Q8a unversioniert); Realtime-/Geräteprüfung offen |
| AP-02.Q7c | GPT Transcribe im expliziten SW-Upload erhält Mengen auf 2/2 synthetischen Audios; Satzmodus/Anfang fehlerhaft | [Q7c](AP-02-Q7c-KISWAHILI-STT.md); 1.485 Unit-Tests, 12/12 Browser historisch; Commit da9b547 |
| Q7c Praxis-Abnahme (27.12.) | 12 abgeschlossene Turns im AUTO, 12 vollständige TTS-Wiedergaben; drei semantische Defizite | Abschnitt 4; kein Q7c-Upload-Kandidat verwendet; keine allgemeine Freigabe |

### 3.1 Entscheidende Benchmarkzahlen

- Q3b Upload SW-WER: GPT Transcribe 46,5 %, Mini 62,8 %; 9/10 vs 7/10 Pflichtfakten. DE-WER: GPT Transcribe 2,9 %, Mini 1,0 %. Realtime-Replay auf sechs Originalen SW-WER 34,8 % vs 56,5 % (GPT Live Transcribe), aber WebSocket ≠ WebRTC. Median 871 vs 738 ms Finalisierung; Kostenvergleich historisch. Ein Zeitwert bei allen vier Wegen verloren. Kleine, nicht unabhängige Stichprobe.
- Q4b A: gepaart +0,56 Punkte, Holdout −0,16 statt +2,00; beide je sechs kritische Urteile, Kandidat einmal Timeout, ca. 81 % höhere geschätzte Kosten. Q4b.1 B: +2,11 auf 16 gezielten Fällen, Nachteile DE→SW; Personenzuordnung/Modalität kritisch. Der Gewinner eines einzelnen Tests ist keine Produktfreigabe.
- Q5b: Mini/Vollmodell vollständige Antwort Median 3,41/3,91 s; ca. 0,0261/0,0931 USD pro Audiominute; Vollmodell kein ausreichender SW-Qualitätsgewinn.
- Q5c.2: Daudi Natürlichkeit 4,50/5 vs Alloy 3,75; Aussprache/Verständlichkeit 4,75/5 vs 5,00. Daudi 1,46 s, Rehema 1,27 s, archivierte Alloy-Kontrolle 3,18 s. Kleine Stichprobe, historische Latenzen.
- Q5d.1: Katja und Alloy jeweils 4,875/5 ohne Tempo, Katja 0,74 s gegenüber historischer Alloy-Kontrolle 3,41 s. Keine allgemeine Produktions-SLA ableitbar.
- Für alle Benchmarkkosten gilt: Schätzungen aus Token-, Audio- oder Zeichenverbrauch; Planreserve ist weder Rechnung noch Verbrauch. Kein automatisches Geld ausgeben oder Kontingent erhöhen.

## 4. Jüngster Praxistest: konkrete Fehler und Stärken

Befunde aus dem bereitgestellten Masterplan-Entwurf zur Auswertung zweier zusammengehöriger Diagnoseexporte vom 27.12.2026 im Chat. Die privaten Rohdaten wurden in Q8a nicht erneut geöffnet oder geprüft. Rohdaten bleiben privat und gehören nicht ins Repository. Keine unabhängige akustische Bewertung durch die Auswertung; Christians Hörfeedback ist als Einzelbeobachtung relevant.

- 13 Starts, ein bewusst verworfener Turn, 12/12 technisch abgeschlossene Übersetzungen, 8 SW→DE / 4 DE→SW.
- Alle 12 im AUTO-Modus. 11 Realtime über GPT Live Transcribe, ein kalter Start/Upload-Fallback über Mini; **kein GPT-Transcribe-Aufruf**. Der Q7c-Kandidat wurde durch diesen Praxistest nicht bestätigt.
- 9/12 inhaltlich plausibel/korrekt anhand der vorgesehenen Sätze und dokumentierter Texte (nicht unabhängige Hörtranskription). Drei Defizite: einmal Bananenmenge verloren, zweimal dieselbe Warnung ausgelassen.
- Bananen: erster Mini-Fallback ergibt eine statt vier Bananen. Drei Realtime-Wiederholungen erhalten vier Bananen und zwei Mangos. Nicht aus einer Stichprobe allgemeine Modellquote ableiten.
- Zweimal korrekt transkribierte Warnung „Achtung“ im Zieltext ausgelassen: **nachweislicher Textübersetzungsbefund**, nicht Azure, nicht STT. Zeitwert 10 Uhr, unterscheidbare Geldbeträge, Verneinung und Werkstatt-Anweisung korrekt in den jeweiligen anderen Fällen.
- Alle 12 TTS-Ausgaben Azure bei Tempo 1,0: Katja 6, Conrad 2, Daudi 3, Rehema 1. Dateien und Manifest-Hashes stimmen; 12/12 WAV, PCM16, 24 kHz, mono, jeweils ein Clip, kein gemessenes Clipping. Browserabschluss ist kein Beweis des menschlichen Höreindrucks.
- Christian empfand aktuelle Stimmen anders und weniger natürlich als im Benchmark; Aussprache und Verständlichkeit sind ihm wichtiger. Ursache offen: konkrete SSML/Locale/Tempo, Datei und Browserwiedergabe abgleichen. Diagnosekopf meldete irreführend altes OpenAI-TTS-Modell, obwohl Turn-Provenienz Azure bestätigte.
- Aufnahmeende → Wiedergabestart Median 5,43 s, P90 ca. 6,07 s; erster Fallback 7,88 s. Realtime-STT Median ca. 0,65 s; Übersetzung ca. 2,19 s; TTS-Erzeugung laut Bericht ca. 0,80 s; Browser-TTS-Anfrage → verfügbar ca. 2,39 s; verfügbar → playing ca. 19 ms. Differenz ca. 1,6 s nicht ursächlich zugeordnet. Keine Addition überlappender Zwischenzeiten; Provider- und Browser-Messpunkte trennen.
- Konsequenz: kurzfristig Legacy-STT-Migration, dann Warnung/Modalität, Messpfad und TTS-Parameter prüfen; keine neue groß angelegte Stimmenrunde.

## 5. Nächste Arbeitspakete — Reihenfolge und Übergabekriterien

### Q8a — STT-Konsolidierung / Lifecycle

**Umsetzung:** Das vorhandene Preview-Profil erhält den Wert `gpt-transcribe-upload-consolidated`. Ein GPT-Transcribe-Upload je Serverversuch für alle Richtungen, keine Legacy-Alternative. Realtime bleibt GPT Live Transcribe. Preview und Production laufen auf den bisherigen Deployments. QA-Legacy-Kandidaten in diesem Profil serverseitig abgewiesen, CLI-Default GPT Transcribe. Historische Modelle/Provenienz bleiben nachvollziehbar. [Implementierung, Verifikation und Live-Abnahmeplan](AP-02-Q8a-STT-CONSOLIDATION.md).

**Output:** lokal getestete, geschützte Preview-Policy für gemeinsames GPT Transcribe in DE, SW und AUTO, nach kontrollierter Abnahme als Umstiegskandidat. Noch keine produktive Umschaltung.

1. Git- und Deployment-Stand lesen, lokale Dokumentation und Änderungen sichern; Masterplan integrieren. Bestehende Modelldefinitionen, `sttPolicy.ts`, Servergateway, Upload-/Rescue-/Classic-/Live-/QA-Routen sowie env-Flags auditieren; nur tatsächlich vorhandene Dateien ändern.
2. Alle aktiven Verwendungen von Mini/Whisper inventarisieren (auch Lern-App, sofern betroffen). Alte IDs in historischen Berichten/Benchmark-Adaptern sind okay; kennzeichnen und aus ausführbaren Defaults/Retry-Routen entfernen, sobald Ersatz besteht. Wegfall von Whisper explizit prüfen. Keine mechanische globale Suche-und-Ersetze.
3. Offizielle API-/Lebenszyklus-Doku prüfen, Zugang zum neuen Modell im Preview-Projekt kontrolliert prüfen. Bestehendes Q3c-Allsprachprofil wiederverwenden oder gezielt vereinfachen; AUTO nicht als SW deklarieren. Sprache nur bei validierter expliziter Richtung als Hinweis setzen, keine erfundene Sprachrichtung, keine zweite Transkription nur zum Raten.
4. Bestehenden Upload und Rescue für alle Modi auf denselben Kandidaten führen. Einmaliger kontrollierter Fehlerpfad, keine Legacy- oder Multi-Provider-Kaskade im Zielprofil. Keine stillen Retries; Zeitgrenzen, Discard, Pending Audio, 429, Timeout, 4xx, leeres/verdächtiges Ergebnis, Cancellation und Accountwechsel erhalten.
5. Realtime zunächst unverändert, Azure und Terra nicht ändern. Isolierte Mocks testen: DE/SW/AUTO, explizite Sprache und unbekannt, Rescue, Auth, Scope Vercel Preview, Provenienz, Request-Formate, Fehler/Retry-Grenzen und Exportkompatibilität.
6. Gleiches Audio aus vorhandenen bestätigten Referenzen verwenden: mindestens die zwei synthetischen Bananenclips; dazu repräsentative geprüfte DE-/SW-Originale, störendes Audio, kritische Zahlen/Negation und explizite-/AUTO-Pfade. Vor Live einen kleinen Satz von ca. 6–12 unterschiedlichen Audiofällen, Sollwerte, Richtung, Transport, Kosten und Abnahmeschwellen einfrieren; bereits bekannte Fehler nicht als unabhängigen Holdout zählen. Historische Mini-Werte nur bei gleicher Datei/Referenz/Parametern; keine neue kostenpflichtige Mini-Serie ohne konkreten Grund.
7. Bewertungsregel vorab: Keine neu kritische Regression (Menge, Zeit, Geld, Negation, Person, Satzmodus); bekannte Fehler sichtbar, nicht wegmitteln. DE und SW getrennt berichten, WER/CER ergänzend, technische Erfolgsrate und Median/P90 ohne Ausblendung der Fehler. Technische Preview-Abnahme ist keine unabhängige Sprachfreigabe.
8. Dry-Run mit Request- und Kostenlimit, anschließend gesonderte Live-Freigabe. Vorläufiges Testbudget als Vorschlag max. 0,50 USD, konkrete Reserve im Runner prüfen. Keine Provideraufrufe ohne Autorisierung.
9. Lokal vollständige Regression; anschließend geschützte Branch-Preview auf isoliertem Backend, falls freigegeben. Rollback auf vorherigen getesteten Preview-Stand; nicht als langfristige Rückkehr zu auslaufenden Modellen planen. Production erst nach Gates.
10. Ergebnis: Ist-/Zielmatrix aller aktiven Pfade, verbleibende Legacy-Stellen mit Frist/Owner, gemessene Qualität, Kosten, Latenz, Entscheidung, offene Fälle; Masterplan/Roadmap aktualisieren.

### Q8f.5 — Dual-Speaker UX

Das lokal geschützte Profil `gpt-transcribe-dual-speaker` stellt die direkten Aufnahmebuttons Deutsch und Kiswahili bereit. Explizite Turns verwenden GPT Transcribe mit dem passenden einzelnen Sprachhinweis über Upload. AUTO bleibt separat erreichbar und behält den bestehenden Realtime-Weg. Provider-Sprachmetadaten werden diagnostisch erfasst, die gewählte Richtung gilt für Turn, Rescue, Wiederholung und TTS. Realtime-Sprachupdates sind gesondert zu validieren. [Implementierung und Abnahme](AP-02-Q8f5-DUAL-SPEAKER-UX.md).

### Q8f.5.2 — Responsive UX und Performance Recovery

Die praktische Q8f.5.1-Abnahme bestätigt robuste Upload-/Sprachzuordnung, aber der Nutzer unterscheidet die gleichfarbigen Buttons schlecht und empfindet Tempo 1,0 als zu schnell. Das lokale Dual-Speaker-Profil verwendet deshalb blaue DE- und grüne SW-Buttons mit kontrastreichem Text und neue Defaultgeschwindigkeit 0,9. Eine gespeicherte nutzergebundene Preference bleibt maßgeblich. Der STT-Fall `si leo` → `asubuhi` bleibt ohne automatische Korrektur als gezielte Regression erhalten.

Die Q8f.5.1-Latenzbaseline liegt bei 6,811 s Median/P90 10,192 s. Analyse fand keine unnötige Audio-Konvertierung oder entfernbaren MediaRecorder-Wartezeit. Explizite STT- und Übersetzungsarbeit bleibt seriell, weil Übersetzung das Transkript benötigt. Azure puffert Syntheseaudio vor der Serverantwort. Die neue Version trennt Server-/Provider-/Clientzeiten und entfernt für Azure die zusätzlich gestartete Diagnose-GET, sofern vollständige Timingheader vorliegen. Da diese Abfrage nicht vor Audio-Rückgabe awaited wurde, wird aus ihrer Entfernung keine 1,9-s-Wiedergabeeinsparung abgeleitet. TTS-Streaming, Azure-Region und Vercel-Region blieben unverändert. Vercel-Funktionsregion blieb beim fehlgeschlagenen read-only CLI-Inspect ungeprüft.

Das kurzfristige Ziel bleibt ≤4 s Median/≤6 s P90 und ist offen. Die Q8f.5.3-Preview wurde als Deployment `dpl_2XN51ksuGpyE7Kpfa6ebCMcwQLDS` auf Commit `a4b6285` READY bereitgestellt; anonymer Zugriff führt zur Vercel-SSO-Anmeldung. Vercel-Metadaten nennen `iad1`; `origin/main` blieb unverändert. Gehostete praktische UX-/Qualitäts-/Latenzabnahme mit sechs vorhandenen Testsätzen ist offen. Keine Online-Verbesserung behaupten, bevor der Report vorliegt. [Q8f.5.2/5.3-Bericht und Drehbuch](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md).

### Q8f.5.4 — Dynamische Zustände, Sprachkonflikt und Latenz

Die Nutzerabnahme Q8f.5.3 meldet 8/8 technische Turns, sechs korrekte Referenzen, einschließlich `si leo`. Die sechs Referenzen liegen bei 6,565 s Median gegenüber 6,899 s in Q8f.5.1; ein kausaler Gewinn ist nicht belegt. Flexible Kartenverteilung und konservative Konfliktentscheidung sind lokal umgesetzt. Einzelne widersprechende Provider-Sprachangabe fordert eine Nutzerentscheidung vor TTS; alternative Richtung nutzt dasselbe Transkript. Der kombinierte Upload hat die erste Terra-Übersetzung bereits ausgeführt. Auth bleibt pro Request erhalten. Vercel `iad1` ist die konfigurierte Region, Ausführungsregionen einzelner Requests sind noch nicht belegt. Regionalvergleich `iad1`/`fra1` auf geschützten Deployments und Q8b-Protokolltest sind nächste gezielte Performance-Schritte. [Audit, Gates und Rollback](AP-02-Q8f5.4-DYNAMIC-STATE-LANGUAGE-LATENCY.md).

Q8f.6 ist der separate Vokabelimport-Folgeauftrag (zuvor vorläufig Q8f.5), lokal umgesetzt. Siehe den [Q8f.6-Bericht](AP-02-Q8f6-VOCABULARY-IMPORT-RELIABILITY.md).

### Q8f.5.5 — Geschützte Preview und regionaler Vergleich

Commit `67adf7f` wurde in der normalen geschützten `iad1`-Preview (`dpl_4RHSbmgJGp6eS6KXnUhpPQH3jgvi`) bereitgestellt; ein identischer Commit wurde zusätzlich deploymentbezogen in `fra1` (`dpl_Bypiq55hcmAgJiuM6V9HaobKxDYB`) erstellt. Beide Deployments sind READY, `target=preview` und anonym per HTTP 302 zur Vercel-SSO geschützt. Die Branch-Konfiguration blieb gleich; es gab keine projektweite Regionsänderung, keine Production-Auswirkung und keinen Merge.

Vier bestätigte Q5-WAVs und ihre Hashes wurden verifiziert. Der erste Lauf brach wegen `sourceText` statt `originalText` ab; der eine Request bleibt in der Kostenbilanz. Der ausdrücklich neu genehmigte korrigierte Lauf speicherte alle Antworten vor dem Parser; 3/3 Offline-Fixture-Tests, 8/8 vollständige Turns. Vercel Lambda-Zuordnung und 16 Response-Header belegen die Regionen. Median E2E iad1 8.417 ms, fra1 7.937 ms; P90 10.894 bzw. 11.730 ms. Frankfurt reduziert Auth-Median von 455/451 auf 85/86 ms und Azure-Synthese von 803 auf 324 ms. Ein langsamer Download erhöht den Frankfurt-P90. Sprachqualität im Wesentlichen vergleichbar, Kiswahili-Satzanfang bleibt fehlerhaft; keine allgemeine Qualitätsfreigabe. Gesamtkosten einschließlich abgebrochenem Request ca. 0,010209 USD geschätzt. Empfehlung: fra1 für nächste geschützte Praxisabnahme, iad1 als Referenz, keine Production-Umstellung. [Q8f.5.5-Bericht](AP-02-Q8f5.5-PROTECTED-PREVIEW-REGIONAL-PERFORMANCE.md).

### Q8f.5.6 — Praktische Frankfurt-Abnahme und abschließender Classic-Polish

Christian meldet auf Deployment `dpl_Bypiq55hcmAgJiuM6V9HaobKxDYB`, Commit `67adf7f`, Report 5.2.8, 5/5 technische Aufnahmen, 4/4 reguläre Übersetzungen korrekt, 5/5 Audio-/TTS-Prüfsummen und vollständige Browserwiedergaben. Die drei gepaarten Sätze verbessern den Median Aufnahmeende bis Wiedergabestart von 6.606 auf 4.919 ms (25,5 %); summierte Auth-Mediane je Turn 991 → 139 ms, erster Mikrofonstart 6.544 → 2.472 ms. `fra1` ist durch die Vercel-Funktionszuordnung und vorherige Requestheader bestätigt und bleibt bevorzugte Preview-Region. Kleine Stichprobe, keine allgemeine Latenzgarantie. Dynamisches Layout, Tempo 0,9 und Sprachfarben positiv abgenommen. Der absichtliche falsche Sprachbutton erzeugte trotz deutschem Transkript eine gleichsprachige Ausgabe, da Provider `sw` meldete. Lokaler Fix: kontrastreiche rote Stop-Aktionen und konservative Textprüfung zusätzlich zu Providerlabels, ohne automatische Richtungsumkehr oder weitere KI-Aufrufe. Bei Konflikt vor TTS Nutzerentscheidung, alternative Richtung nutzt dasselbe Transkript. Terra-Baseline bleibt bestehen. Lokal validiert mit 1.511/1.511 Vitest, Chromium/WebKit 12/12, SEC-01 9/9, TypeScript, ESLint und isoliertem Build. [Q8f.5.6-Bericht](AP-02-Q8f5.6-FINAL-UX-LANGUAGE-CONFLICT.md).

### Q8b — Realtime-Architektur und Performance

Q8f.5.6 ist als geschützte Frankfurt-Preview `dpl_52c69nqaFTprfH8ZDRnTA5Gwci8x` auf `6c9cc11` READY, SSO und Funktionsregion `fra1` verifiziert. Kurzer Stop-/Sprachkonflikttest damals offen, inzwischen Nutzerabnahme in Q8b.2 dokumentiert. Die aktuelle API-Dokumentation unterscheidet kontinuierliches GPT Live Transcribe (WebRTC/WebSocket) von GPT Transcribe nach Commit (Realtime über WebSocket). Ein STT-Modell für alle Pfade deckt die gewünschte kontinuierliche Browsertranskription aktuell nicht nachweislich ab. Für die experimentellen Realtime-Pfade ist daher weiterhin ein separates STT-Modell erforderlich; der reguläre Classic-Pfad bleibt beim Upload.

Der lokal umgesetzte Preview-Wert `gpt-transcribe-dual-speaker-realtime` nutzt den vorhandenen Classic-Manager und Live-V2-WebRTC-Adapter für explizite DE-/SW-Turns. Eine frische Session mit eindeutigem `languages:[de|sw]`-Echo, kurzem Secret, senderseitigem Gating, 3,5-s-Setupbudget und manuellem Commit. Beobachtete Deltas dienen nur zur Messung; ausschließlich korrelierte Finals werden übersetzt. Bei Fehler vollständiges lokales Upload-/Rescue-Audio mit GPT Transcribe, keine reguläre Doppeltranskription. Session schließt nach Turn, kein automatischer Hintergrund-Reconnect; AUTO bleibt experimenteller Upload. WebKit-Gate bleibt bestehen; für den realen isolierten Test gezielt freigeben. Bestehende Sprachkonfliktprüfung und Terra/Azure bleiben erhalten. Stärkerer Aufwand beim Start, höhere STT-Kosten (0,017 versus 0,0045 USD/min) und historisch schwächere SW-Qualität sind offene Gates. Lokal validiert mit 1.522/1.522 Vitest, TypeScript, ESLint, isoliertem Build, Chromium/WebKit 12/12 und SEC-01 9/9. Die Offline-Mocks beweisen keine tatsächliche Provider- oder WebRTC-Latenz. Vier bestätigte synthetische Q5-Clips für einen begrenzten gepaarten Browservergleich vorbereitet; weitere menschliche SW-Regressionsfälle nur bei konkret passender Freigabe. Keine Provideraufrufe in Q8b. [Q8b-Audit, Live-Plan und Rollback](AP-02-Q8b-REALTIME-ARCHITECTURE-PERFORMANCE.md).

#### Q8b.1 — Native WebRTC-Live-Evidenz

Vier bestätigte synthetische Clips, 4/4 Upload und 4/4 WebRTC-STT erfolgreich, alle vier Realtime-Deltas vor Audioende. DE in beiden Wegen semantisch korrekt, Realtime schreibt Zahlen/Datum/Uhrzeit aus; SW-WER Upload 28,6 %, Realtime 35,7 %, kritischer Verlust von vier Bananen bei Rehema im Realtime-Pfad. Median Upload-Request 2.554 ms, Realtime Stop-to-Final 1.115 ms, Setup 2.943 ms (P90 4.799 ms, ein Fall über 3,5-s-Produktbudget). Gemessener Realtime-Gesamtmedian 8.963 ms, rechnerischer Upload inkl. WAV-Dauer 6.570 ms; Stop-to-Play nicht gemessen. 19+19 s gemeldete Audio-Usage, ca. 0,006808 USD geschätzt, keine Terra/TTS-Requests. Entscheidung D: Upload bleibt bevorzugt, Realtime lokal experimentell. Kein neuer Modellvergleich oder Production-Wechsel. Weiterer gezielter Aufwand nur bei belegbarem Gesamtlatenz-/Qualitätsnutzen. [Q8b.1-Bericht](AP-02-Q8b1-REALTIME-QUALITY-PERFORMANCE.md).

#### Q8b.2 — Classic-Entscheidung und Performance-Audit

Verbindliche Classic-Zielarchitektur siehe Abschnitt 2.3. Christian bestätigt Q8f.5.6: Sprachkonflikt erkannt, alternative Richtung gewählt, beide Übersetzungen inhaltlich korrekt, UI/UX akzeptiert, Stop laut Nutzer funktionsfähig; exportierte Events bestätigen Unterbrechung nicht unabhängig. Keine weitere manuelle Vollabnahme. Bestehende Messungen zeigen TTS-Download/-Netzrest und getrennte Auth-/Netz-Roundtrips als größte verbleibende Hypothesen; keine unbelegte Prompt-/Auth-/Streaming-Änderung. Lokal separate System-/Nutzer-/Initialisierungs-/Recovery-Zeitmessung sowie begrenzter Audio-Cache mit LRU-Treffern für Wiederholungen. Lokal validiert: Vitest 1.525/1.525, TypeScript, ESLint, Chromium/WebKit 12/12. Keine gemessene neue Online-Einsparung, kein neuer Provideraufruf. [Q8b.2-Bericht](AP-02-Q8b2-ARCHITECTURE-DECISION-CLASSIC-PERFORMANCE.md).

### Q8f.6 — Vocabulary Import Reliability

Die Vokabelimport-Automatik arbeitet lokal mit einer deterministischen, symmetrischen Listenrichtung aus deutlichen Hinweisen unterschiedlicher Paare. Schwache Zeilen übernehmen die konsistente Richtung sichtbar; bei widersprüchlicher oder unzureichender Evidenz wird die Zuordnung vor Import bestätigt. Explizite Richtung ist verbindlich. Parser, Neuprüfung, Vorschau, Duplikatbilanz und Commit-Validierung inklusive tatsächlich gemeldeter Insert-Anzahl sind abgeglichen. Auf 204 synthetischen Paaren verbessert sich AUTO von 197/204 (DE links) bzw. 162/204 korrekt (SW links, 39 unsicher und drei falsch) auf jeweils 204/204 korrekt, gleichauf mit expliziten Modi. Der ursprüngliche Nutzerimport bleibt unbestätigt. Lokal 1.536/1.536 Vitest-Tests, TypeScript, ESLint und isolierter Build bestanden. Keine zusätzlichen Provideraufrufe. Die geschützte Bereitstellung und technisch bestandene Online-Importabnahme sind in Q8f.6.1 dokumentiert. [Q8f.6-Bericht](AP-02-Q8f6-VOCABULARY-IMPORT-RELIABILITY.md).

#### Q8f.6.1 — Integrierte Frankfurt-Preview und Importabnahme

Commit `66d8539` enthält Q8b.2 und Q8f.6. Geschützte Preview `dpl_H416WCsxVEXrd6D2EMo2kur35nYv` READY, `fra1` per Lambda- und tatsächlichen API-Response-Metadaten, anonymer Zugriff 302 zur Vercel-SSO. Vorhandenes isoliertes Testprojekt und branchgebundene Preview-Konfiguration bestätigt. Serverseitig Dual Speaker aktiv, gerichtetes Realtime deaktiviert, Azure Speech DE/SW mit Katja/Daudi; GPT Transcribe und Terra gemäß bereitgestelltem Profil und Code. 4/4 gehostete 204er-Vorschauen mit 204/204 korrekten Feldern, gleiche AUTO-/Explizit-Bilanzen. Mischliste, Review, Intralisten-Duplikat und ungültige Zeile bestanden. Drei eindeutig markierte synthetische Karten und Progress-Zeilen im isolierten Testprojekt geschrieben, direkt zurückgelesen und vollständig gelöscht. Production `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R` und main `eeece0c` unverändert. Keine neuen KI-Aufrufe, keine vollständige Wiederholung der Offline-Tests. Christians praktische Importvorschau ist mit 157 importierbaren Paaren, 0 Duplikaten, 0 zu prüfenden Einträgen und ohne weitere gemeldete Probleme erfolgreich abgenommen. Keine unabhängige sprachliche Einzelprüfung oder Speicherbestätigung aller 157 Paare. Translator-Vollabnahme entfällt. [Preview öffnen](https://swahili-flashcards-n80l62tji-chriscross-projects-79715c15.vercel.app/import) · [Prüfbericht und Testlisten](AP-02-Q8f6-VOCABULARY-IMPORT-RELIABILITY.md#6-ap-02q8f61--integrated-preview--import-acceptance).

### Q8f.7 — AUTO Language Recognition Final Optimization

Christians praktische Importvorschau Q8f.6.1 ist abgeschlossen (157 importierbar, 0 Duplikate, 0 zu prüfen, keine weiteren Probleme; keine unabhängige sprachliche Einzelprüfung). Die lokale Classic-Dual-Speaker-AUTO-Variante nutzt jetzt einen einzelnen GPT-Transcribe-Upload mit bilingualem Hinweis, die vorhandene Terra-Antwort und einen konservativen Abgleich von Textsprache, tatsächlichen Providerlabels und Transkriptguard. Fehlende/widersprüchliche oder schwache Hinweise verlangen Nutzerentscheidung; auffällige Transkripte bleiben erhalten statt reiner Richtungsreparatur. Nach Review kein Autoplay. Richtungswechsel oder Terra-Unknown bei brauchbarem Transkript dürfen nach expliziter Entscheidung einmalig den Text erneut übersetzen, ohne STT-Wiederholung. Keine automatische Upload-Wiederholung im experimentellen AUTO, unveränderte explizite Richtungspfade. Akustische und semantische Fehlleistungen bleiben trotz Richtungsgate möglich; die historische bilinguale SW-WER-Verbesserung hat kritische Zeit-/Negations- und DE-Fehler hinterlassen. **Entscheidung B**, AUTO experimentell mit sichtbarem Review, explizite Sprecherbuttons bleiben Standard; keine AUTO-Qualitätsfreigabe. Modellmatrix 50/20/15/10/5 und Ausschlussgate bleiben bindend. Lokal 1.557/1.557 Vitest, TypeScript, ESLint, isolierter Build und Chromium/WebKit 12/12 bestanden. Keine neuen bezahlten Provideraufrufe in Q8f.7. Der gemeinsame Release Candidate wurde im anschließenden RC-Audit bereitgestellt. [Q8f.7-Bericht und integrierte Abnahmegates](AP-02-Q8f7-AUTO-LANGUAGE-RECOGNITION.md).

### AP-02 — Release Candidate und Final Readiness

Zielarchitektur eingefroren: GPT Transcribe DE/SW im klassischen Upload, GPT-5.6 Terra, Azure Katja/Daudi (0,9), Frankfurt, explizite Sprachbuttons als Standard, AUTO experimentell und reguläres Realtime deaktiviert. Keine weiteren Modellvergleiche oder neuen Funktionen. Q8f.7 gesichert in `1ab9cb4`, geschützte RC-Preview `dpl_9go8eVxupE6Mvsz477gndqbftbxG` READY in fra1; Realtime-/WebKit-Realtime- und interne QA-Flags für dieses Deployment explizit false. SSO und isolierte Supabase-Sitzung, Preview-Secret-Scope, Runtime-Azure-Profile und drei synthetische Import-Vorschaupaare bestätigt. Aktuelle SEC-01 9/9, ausgelieferte RC-JS-Chunks und isolierter vollständiger Sentinel-Build ohne private Schlüsseltreffer. 1.557 Vitest/12 Browserfälle als vorhandener Q8f.7-Nachweis; keine Wiederholung der Modell-/Offline-Vollabnahmen und keine KI-Anfragen. Production `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R`, main `eeece0c` unverändert.

**Stand des vorherigen RC-Audits (historisch): Noch keine Production-Freigabe.** ROT sind kritische historische Sprach-/Bedeutungsfehler mit offener unabhängiger RC-Abnahme, fehlende Datenschutz-/Aufbewahrungsfreigabe und Production-Aktivierungsblocker: Momentan ist das Zielprofil ausschließlich Preview, Production/main aktiviert einen abweichenden Fast-TTS-Pfad und alte STT-Defaults sind abgekündigt. Vor Freigabe gezielter, separat geprüfter Production-Selektor für die eingefrorene Zielarchitektur und bewusste Abgrenzung der Live-Beta-/AUTO-/QA-Experimente. Keine Production-Konfigurations- oder Code-Umschaltung in diesem Audit. Keine neue Schema-Migration im RC. Gelb sind aktuelle praktische Performance, reale Stopp-/Wiedergabeevidenz und unabhängige Hör-/Sprachfreigabe. Der Releaseplan fixiert die Gates, Production-Variablen, Smoke und zeitlich begrenzten Rollback.

[RC-Preview öffnen](https://swahili-flashcards-nvbxlsb4w-chriscross-projects-79715c15.vercel.app/translator) · [Release-Readiness-Matrix und Rolloutplan](AP-02-RELEASE-CANDIDATE-READINESS.md) · [Integriertes Abnahmedrehbuch](AP-02-RC-ABNAHMEDREHBUCH.md).

### AP-02 — Release Blocker Resolution & Lean Acceptance

Production-Freischaltung lokal abgesichert: ein gemeinsamer, expliziter Selektor `TRANSLATOR_CLASSIC_RELEASE_ENABLED=true` nur unter Vercel-Production; bis zur Freigabe unveränderte bisherige Defaults. Aktiv erzwingt er GPT Transcribe ohne Legacy-Fallback, Terra, Azure Katja/Daudi bei Defaulttempo 0,9; AUTO-/Live-/QA-/Realtime- und Remote-Diagnosezugänge gesperrt, Fast-TTS aus. Fehlende Provider-Konfiguration führt zu Fehler ohne Wechsel, Abschalten stellt bisherige Policy wieder her (neuer Build beziehungsweise alter Deploymentpointer nötig). Zielregion fra1 beim späteren genehmigten Deployment nachweisen. 235/235 gezielte Vitest, isolierter Production-Sentinel-Build 66/66 (TypeScript), 103 statische Dateien ohne private Sentinel-Treffer. Vorhandene historische Offline-/Browser-/SEC-01-Evidenz bleibt separat. Keine Bereitstellung.

Das reduzierte Abnahmedrehbuch umfasst sechs neue integrierte reguläre Turns plus Konflikt-/Stop-/Abbruchtest. Sechs erzeugte Zielaudios werden unabhängig bewertet, weitere feste TTS-Synthesen, Begrüßungsturns und AUTO aus dem regulären Budget entfernt. 22 geplante Provideranfragen, inklusive automatischer Wiederholungsreserve maximal 67, Kostenlimit 2 USD mit bestätigtem Azure-F0-Restkontingent. Die unbenutzten Holdouts benötigen noch menschliche Vorabbestätigung. AUTO bleibt Preview-experimentell und kein explizites Releasegate. Datenschutz bleibt ROT: konkrete Projektkontrollen, AVV-/Übermittlungsentscheidung, Responses-State, Pending-Audio-Frist, Nutzerinformation und Löschverfahren zu bestätigen. [Aktualisierte Matrix](AP-02-RELEASE-CANDIDATE-READINESS.md) · [Datenschutz-Entscheidungsblatt](AP-02-RC-DATENSCHUTZ.md) · [Verschlankte Abnahme](AP-02-RC-ABNAHMEDREHBUCH.md).



### AP-02 — Final Privacy & Release Candidate (30.12.2026)

Datenschutztechnik lokal umgesetzt: jede Terra-Responses-Anfrage (explizit, AUTO, Zusammenfassung sowie separate Live-Klassifikation) setzt `store:false`; kein gespeicherter Zustandsbezug. Pending Audio verfällt 24 Stunden ab ursprünglichem Aufnahmebeginn, auch bei Retry; abgelaufene/ungültige Datensätze werden aus der Wiederaufnahme entfernt und gelöscht, mit Timer/Fokus und erneuter Löschbemühung bei Speicherfehler. Physische Löschung bei geschlossenem Browser oder anderem Konto erst beim nächsten Zugriff des ursprünglichen Kontos. Einwilligung, Widerruf, Diagnoseevidenz und freiwilliges Feedback getrennt wie bisher. Nutzerinformation entsprechend angepasst. Supabase-CLI bestätigt Production eu-west-1 / Testprojekt eu-central-1, Vercel-Preview-Providerprofil und fehlenden Production-Selektor lesend geprüft. OpenAI-/Azure-Dashboard-/Vertrags- und Retention-Nachweis bleibt offen, keine rechtliche Freigabe. [Datenschutz-Entscheidungsblatt](AP-02-RC-DATENSCHUTZ.md).

Die sieben Testfälle bleiben unverändert mit kompakten DE/SW-Zielvorschlägen für die unabhängige Vorabbestätigung. Zwingend null kritische/schwere Fehler, alle Pflichtfakten, Aussprache/Verständlichkeit je Zielsprache Median ≥4/5; Natürlichkeit/Rhythmus bewerten, allein kein Blocker. Performance kurze Turns 1–4 Median ≤4 s/P90 ≤6 s, längere 5–6 ≤6 s/≤9 s, Konflikt-/Nutzerentscheidungs-/Recovery-Zeiten getrennt. Unveränderter Kostenrahmen 22 planmäßige, maximal 67 Requests, 2 USD mit bestätigtem F0 und Kostenfreigabe. [Abnahme](AP-02-RC-ABNAHMEDREHBUCH.md).

Finale geschützte Frankfurt-Preview `dpl_5KL6NwX6WtkWHDpMwkjFsiza7qde` auf Code `4b4afe7` READY, fra1-Funktionen und authentifizierte SSR-Aufrufe tatsächlich bestätigt; anonyme 302 SSO, getrenntes Testprojekt, Providerprofile, neue ausgelieferte Nutzerinformation, unveränderter Zugriffsschutz. 150/150 gezielte Unit-/Integrationstests, 81/81 gezielte Nachprüfung (Teilmenge), ESLint und isolierter Build 66/66, 103 Client-Dateien ohne private Sentinel-Treffer. TTL-Nativfälle in Chromium und WebKit bestanden; letzter Browserlauf 11/12 wegen 47,99998474121094 statt 48 px im zuvor bestandenen unveränderten Layouttest (über beide Läufe 12/12 einzigartige Pass-Fälle). Keine neue sprachliche Abnahme. Production-Alias und main unverändert, Production-Selektor nicht gesetzt. [Finale Preview](https://swahili-flashcards-26adjh5kg-chriscross-projects-79715c15.vercel.app/translator) · [Deploymentnachweis](AP-02-RELEASE-CANDIDATE-READINESS.md#8-finaler-release-candidate--tatsächlicher-deploymentnachweis-30122026).

#### AP-02 – Final Provider Configuration & Acceptance Preflight (30.12.2026)

Christians manuelle OpenAI-/Azure-Dashboardprüfung ist im Datenschutzblatt als Dashboard-/Nutzerbestätigung festgehalten, nicht als unabhängige Vertrags-, Abrechnungs- oder Management-API-Verifikation. OpenAI: beide Projektresidenzen Global, Standard tier, Feedback/Eval/Input/Output sharing aus, API Call Logging je Request an, Audit Logging nicht an. Projektlimits und Enforcement nutzerbestätigt abgeschlossen (Production 10 USD, Testing & Preview 5 USD, Warnungen jeweils 80/100 %, Stop-Warnmeldung angezeigt). Organisationslimit 15 USD und Warnungen bestätigt; org-level Hard-Limit-Enforcement nicht ausdrücklich bestätigt. Erfolgreiche Production-Projektumbenennung bleibt unverifiziert. Azure F0 bleibt bevorzugt; gemeldet sind 5.370 von 500.000 Dezemberzeichen (rechnerisch 1,074 %, Rest ca. 494.630), ohne unabhängigen Rechnungsnachweis. Global ist keine EU-Residency, `store:false` keine ZDR-Zusage.

Das vorhandene Sieben-Fälle-Drehbuch wurde zentral vervollständigt: Aufnahmebutton, beide Referenzsprachen, Pflichtinformationen, unabhängige Vorabbestätigung und Reviewer-Felder für Transkript, Übersetzung, Aussprache, Verständlichkeit, Natürlichkeit und Rhythmus. Die fachlichen Gates und Stopregeln stehen vor der noch ausstehenden Live-Abnahme. Der bestehende Layoutfall mit einer sinnvollen 0,5-CSS-px-Rundungstoleranz bestand lokal in Chromium und WebKit (2/2). Der Orchestrator meldet den absichtlich partiellen Lauf als BLOCKED (zehn Fälle ausgefiltert); dies wird nicht als neue 12/12-Suite ausgegeben. Keine Provideranfragen und keine Preview-Bereitstellung, da nur Dokumentation/Testassertion geändert wurden. Privacy/Verträge und unabhängige Sprachqualität bleiben Freigabeblocker.

Nächster Schritt: Christian organisiert die zweisprachige Vorabprüfung und bestätigt die verbleibenden Abnahme-/Kosten-/Reviewbedingungen; danach genau die dokumentierte integrierte iPhone-Abnahme. Keine bereits bestätigten Sharing-Schalter oder Providerregionen erneut abfragen. [Dashboard-/Privacy-Evidenz](AP-02-RC-DATENSCHUTZ.md) · [Sieben Fälle und Bögen](AP-02-RC-ABNAHMEDREHBUCH.md) · [Readiness-Matrix](AP-02-RELEASE-CANDIDATE-READINESS.md).

### Q9a – Audio Delivery & Semantic Reliability (30.12.2026)

Praktische RC-Abnahme mit Christian/Monica: 7/7 technisch erfolgreiche Turns und Wiedergaben, Richtungskorrektur erfolgreich, Cache 10 ms; aktiver Stop nicht nachgewiesen. Monica zusammenfassend 5/5 für Übersetzung und Hörmerkmale, keine unabhängige Einzelreview-Freigabe. Kritischer Terra-Uhrzeitfehler 9:45 → 8:45, Mango-Zahlursache offen, Fahrzeugverbot präzisieren. Kurz-Median/P90 15.337/21.068 ms, lang 35.099/43.745 ms, Konflikt 14.014 ms. Turn 5 Download 31.833 ms bei 1.088.048 Bytes WAV. Q9a isoliert direkte Azure MP3-Ausgabe 48 kbit/s (optional 96), eigenes Cache-Profil, korrekte MIME/Export-Dauerquelle, WAV-Rollback. Progressive Wiedergabe erst bei verbleibendem konkretem Engpass untersuchen. Allgemeine Terra-Promptregeln und neue synthetische Fälle lokal, keine Live-Qualitätsbestätigung. Gates unverändert, Datenschutz und unabhängige Qualität sowie Performance blockieren Release. [Abnahme](AP-02-RC-ABNAHME-2026-12-30.md) · [Q9a](AP-02-Q9a-AUDIO-DELIVERY-SEMANTIC-RELIABILITY.md).

### Q8c — Semantik und zielgerichtete Übersetzungsqualität

- Baseline Terra beibehalten; getrennte Fehleranalyse anhand bestätigter Transkripte. Warnung „Achtung“ reproduzierbar auf Textstufe testen. Beispielsweise muss Warnfunktion erhalten bleiben, nicht zwingend wörtlich.
- Personenbezug, Verneinung, fehlende Verpflichtung vs Verbot, Uhrsystem, Frist vs Zeitpunkt und Mehrdeutigkeit aus Q4 als Regressionen. Bisherige Prompt-Kandidaten A/B bleiben historisch; keine automatische Aktivierung oder lange Zusatzprompts.
- Kleiner Entwicklungsvergleich, gleiche Eingaben und Modell, verblindete Bewertung. Keine Änderung am eingefrorenen alten Holdout, keine Optimierung auf Holdout-Ergebnisse. Für finale neue Kandidaten unabhängigen Bestätigungskorpus planen, traditionelle Uhrzeit lokal überprüfen.
- Frühere Q4-Abnahmeschwelle (+2 Holdout-Punkte, keine kritischen/schweren Regressionen, vollständige paarweise Antworten, zwei unabhängige Bewertungen, P90-Grenze) nicht rückwirkend lockern. Für eine ausschließlich gezielte Fehlerbehebung vorab ein eigenes enges, fachlich sinnvolles Gate festlegen und bestehende Pflichtfälle zusätzlich schützen.
- Nicht raten, fehlende Teile eines unzuverlässigen STT-Transkripts nicht erfinden. Bei Hinweis auf unvollständigen Provider-Output oder verdächtige Ausgabe transparent fehlschlagen/Recovery begrenzen. Wortgenaue Wiedergabe gesprochener Bedeutung wichtiger als hübscher Text.

### Q8d — TTS-Parität und Performance

- Vergleiche bestehende Q5-Benchmark-Requests und tatsächliche Azure-Route auf identischen Zieltexten: Stimme, Locale, SSML, Prosody, Tempo, Format, PCM/WAV-Verpackung, Content-Type; Browser playbackRate, pitch/time-stretch, Decode, Cache-Key, Audioelement- und Lautstärkepfade. Archivierte Dateien zuerst verwenden, neue Synthesen nur bei nötigem A/B-Test.
- Alle vier tatsächlich aktivierten Stimmen erhalten; Katja/Daudi bleiben Preview-Defaults. Kein neuer Stimmenvergleich solange bestehende Erkenntnisse ausreichen.
- Zahlenlokalisierung und hörbare Aussprache von Beträgen prüfen (15.000/50.000), Warnung/Vollständigkeit, Werkstattfall de-04 unabhängig gegenhören.
- Telemetrie-Differenz ca. 1,6 s sauber aufschlüsseln: Browser request, Auth/Server-Vorbereitung, Provider-Request/erstes Byte/Empfangsende, Verpackung, Header, Downloadende, Decode/playing. Monotone Uhren je Prozess, keine naive Subtraktion von Client- und Server-Uhren. Meldung von Modellkopf an tatsächliche Turn-Provenienz angleichen.
- Erst nach Messung gezielt optimieren; kein Streamingumbau auf Verdacht. Cache-Hits separat, Stopp/Discard, Kontogrenzen, Hash-Zuordnung und Playback-Ereignisse erhalten. Baseline versus Kandidat mit identischen Texten und gleichen Umgebungen; P90 statt Einzelfall-Behauptungen.

### Q8e — Zentrales KI-Modellmanagement

- Vorhandene Modelldefinitionen und Gateways wiederverwenden; kleines serverseitiges Register mit Aufgabenrollen, Provider, Modell-ID, Endpunkt/Transport, optionaler Version, Sprach-/Modalitätsfähigkeit, Freigabestatus, Fallback-Regeln, Datum der letzten dokumentierten Prüfung, Shutdown-Datum (oder unbekannt) und Quellenlinks.
- Keine parallele zweite Registry; Laufzeitconfig validieren und aktive Nutzung von Modellkandidaten unterscheiden. Production- und Preview-Regeln explizit. Client darf nur freigegebene Auswahl (z.B. Stimmplatz) anfordern.
- Statische CI-Prüfung gegen relevante Deprecated-Liste / freigegebene Rollen, wöchentlicher dokumentierter Review der offiziellen Provider-Lifecycle-Seiten und optional geplanter read-only Modellzugriffstest. Keine Kosten-anfallenden Smoke-Calls ohne Budget; kein automatisches Umschalten, auch wenn neuere Modelle erkannt werden.
- Verfügbarkeitsprüfung ist nur Zugriffsnachweis; Funktions-/Sprachqualität separat per kleinem Test. Umfang auf Translator begrenzen und Inventar für übrige KI-Features der Lern-App anlegen; Migration dort separat bewerten.
- Für jedes aktive Modell einen kontrollierten Wechsel mit Change-Log, Tests, Freigabe und Rollback ermöglichen. Fällt ein Modell endgültig aus, klare Meldung statt unkontrollierter Nachfolger.

### AP-02.2 — Long Recording Reliability & Payload

Weiterhin offen: lange Turns in Mac Chrome und realem iPhone Safari, leise Sprache, Wind, Hintergrundgeräusche, Verbindungsunterbrechung, keine Sprachanteile verlieren. Dauer, Bytezahl, Codec (WebM/Opus bzw. M4A/WAV), Browser-/Server-Limits und Speicherverbrauch messen. Zuerst vollständige Aufnahme sicherstellen, dann Komprimierung/Chunking prüfen. Keine Überlappungsduplikate, keine Auslassungen und keine unkontrollierten Segmente. Abbruch, Rejoin, Recovery und Quota-Grenzen testen; Maximaldauer/Dateigröße verständlich anzeigen. Keine großen Uploads an Production.

### AP-02.3 — Translation & TTS Recovery

Timeout, 429, Störung, leerer Output, fehlende/defekte Datei, Player-Autoplay-Sperre, Bluetooth/Audiofokus und Cache getrennt prüfen. Nutzer erhält verständliche Aktion; wenn STT/Übersetzung schon korrekt vorliegen, nur die tatsächlich betroffene Stufe gezielt wiederholen. Kein Auftrag duplizieren, keine automatische Textkürzung/Ersatzübersetzung, keine ungeprüfte Übermittlung an weiteren Anbieter. Kosten und Zuordnungen sichtbar halten.

### AP-02.4 — Dauerhafte Sprachqualitätsprüfung (verknüpft mit Q3/Q4/Q6/Q8)

Versionierte Tests mit kontrolliertem Entwicklungs- und Bestätigungssatz, reale Sprecher nur mit Einwilligung, getrennter Nachweis für STT, Text und Audio. Bisherige Benchmarks bleiben reproduzierbare historische Evidenz; keine Pflicht, sie bei jeder Kleinigkeit vollständig erneut auszuführen. Independent Review für kritische Fälle, unterschiedliche Sprecher, beide Richtungen und tatsächliche Geräte. Kritische Fälle dürfen nicht durch guten Durchschnitt verschwinden.

### AP-02.5 — UI/UX

- Einfache Auswahl AUTO/DE→SW/SW→DE; Nutzer braucht keine Modellnamen für normale Bedienung.
- Stimmwahl passend zum freigegebenen Anbieter, verständliche DE/SW-Stimmen und optional langsameres Tempo; historische Alloy/Marin-Anforderung entsprechend Azure-Strategie überprüfen. Sechs sinnvolle Tempopunkte nur falls weiterhin UX-gerecht, kein Regler-Overkill.
- Einheitliche Fokus-/Touch-/Hover-Zustände, sichtbare Aufnahme/Abbruch/Übersetzen/Sprechstopp, klare Status- und Fehlertexte; Mikrofon-/Autoplay-Sperre verständlich.
- Maximal drei aktuelle Übersetzungen sichtbar, ältere einklappbar, kein Verlust. Responsive, iPhone-gerecht, schnelle Diagnose, separater Reports/Export-Bereich, korrekte Build-/Umgebungsanzeige.
- Keine UI-Baustelle während ungeklärter STT-Migration starten, außer sie ist direkt für Fehlermeldung oder Bedienbarkeit notwendig.

### AP-02.6 — Integrierte Abnahme / Release

1. Relevante Unit-/Integrationstests, vollständige Suite, TypeScript, ESLint, Build, diff-check, Browser Chromium/WebKit, SEC-01, Migrationen bei Bedarf prüfen.
2. Geschützte Preview auf isoliertem Supabase und separatem Preview-API-Schlüssel; keine Produktionsdaten, öffentliche Registrierung aus. Zugriffsschutz, Auth und isoliertes Testkonto prüfen. Kostenlimits und Providerfreigaben dokumentieren.
3. Für den aktuellen Classic-RC gilt das verschlankte Drehbuch: beide Richtungen, neue synthetische Fälle, Abbruch, Konflikt, Stopp/Replay, reale Zeitmessung. Bestehende Offline-/Browser-/Kontotrennungs-Evidenz wiederverwenden. AUTO und Realtime sind optional getrennt und für diesen Production-Release gesperrt.
4. Unabhängige fachliche Sprach-/Hörabnahme und neuer Bestätigungssatz; Q4/Q5 offene Gates nicht verwechselt mit technischer Abnahme. Datenschutz vor realer Nutzung dokumentieren.
5. Release-Entscheidung durch Christian. Vor Merge: Change-Log, Rollback, CI, aktive Config/Secrets (ohne Werte), Schema-Impact, Kosten, bekannte Restrisiken, kein Legacy-Shutdown-Pfad. Keine automatische Production-Aktivierung.
6. Nach freigegebenem Release sichere Production-Smoke-Checks, tatsächliches Deployment/Build erfassen, Quota/Fehler/Latenz beobachten. Production-Rollback darf keine alten Datenschutz- oder Account-Schwächen reaktivieren. Langfristig nicht auf abgelaufene Modelle zurückfallen.

## 6. Wirtschaftlichkeit und Anbieterstrategie

Dokumentationsaudit vom 27.12.2026 bestätigt Azure Speech F0 mit fünf Audio-Stunden Realtime-STT/Monat (kein Batch), Azure Translator F0 mit zwei Mio. Zeichen/Monat und Google NMT mit 500.000 Zeichen/Monat als Gutschrift. Azure Speech-Modus und Region sind einzeln zu prüfen; für Google STT V2 ist ein `sw`-Modell regional dokumentiert, kein pauschales V2-Freikontingent. Keine Ressource oder Integration erstellt. [Quellen und Einschränkungen im Q8a-Bericht](AP-02-Q8a-STT-CONSOLIDATION.md).

Zusätzlich weist OpenAI den 06.01.2027 als Ende von `gpt-4o-mini-tts` aus. Der Checkout enthält das explizite Legacy-TTS-Profil und einen historischen TTS-Vergleichsrunner mit Mini als Default. Aktive Deployment-Konfiguration prüfen und Ablösung rechtzeitig sicherstellen; aktuelle tatsächliche Production-TTS-Einstellung ist ungeprüft. [Lifecycle](https://developers.openai.com/api/docs/deprecations).

**Abrufstand 27.12.2026.** Preise und Freikontingente sind öffentliche Angaben, kein bestätigter Kontotarif oder SLA. Vor tatsächlichem Einsatz Region, Verfügbarkeit, Vertragsbedingungen, Kontingent, Währung und mögliche Steuern prüfen. F0 nicht automatisch auf S1 wechseln. Eine tatsächliche Gesamtrechnung umfasst STT, Text, TTS, Hosting, DB, Speicher, Netzwerk und gegebenenfalls Fehlversuche.

| Komponente | Öffentliche Richtwerte | Einordnung |
|---|---|---|
| GPT Transcribe | 0,0045 USD/Audiominute | 0,45 USD/100 Min.; 4,50 USD/1.000 Min. |
| GPT Live Transcribe | 0,017 USD/Audiominute | 1,70 USD/100 Min.; 17,00 USD/1.000 Min. |
| GPT-4o Mini Transcribe (alt) | geschätzt ca. 0,003 USD/Audiominute | Abschaltung 26.02.2027, nicht weiter planen |
| GPT-5.6 Terra | 2 USD/1 Mio. Input-, 12 USD/1 Mio. Output-Tokens, 0,20 USD Cache-Reads; Cache-Aufschläge beachten | Kosten je nach Prompt, Text, Reasoning, Nutzung |
| Azure Speech F0 | 500.000 Neural-TTS-Zeichen/Monat; 5 Audio-Stunden Standard/Custom Realtime-STT gemeinsam pro Monat | Bereits Speech-F0-Ressource für TTS vorhanden; STT-Zugang separat prüfen |
| Azure Translator F0 | 2 Mio. Zeichen/Monat, Standardübersetzung und ggf. Custom-Training gemeinsam | Separater Translator-Dienst, Ressource/Region/Kontingent und Freigabe erforderlich |
| Google Cloud Translation NMT | 500.000 Zeichen/Monat über monatliche Gutschrift; danach 20 USD/1 Mio. Zeichen im üblichen Volumenband | Zusätzlicher Anbieter; keine Konto-/Ressourcenerstellung jetzt |

Beispiel: 300 Minuten STT/Monat kosten nur für GPT Transcribe 1,35 USD; GPT Live Transcribe 5,10 USD. Gleiche *abrechenbare* Audiodauer vorausgesetzt. Unter Azure Speech Standard F0 könnten 300 Audio-Minuten Echtzeiterkennung im Freikontingent liegen, sofern diese Funktion und das Kontingent in der konkreten Ressource verfügbar sind. Nicht mit Kalenderminuten eines offenen Gesprächs verwechseln. Der absolute Unterschied ist bei privater Nutzung überschaubar; Qualität nicht für wenige Dollar opfern. Bei größerer Nutzung gewinnt Preis/Maintenance an Gewicht.

### 6.1 Marktsondierung (keine Integration/kein Auftrag)

| Kandidat | Warum interessant | Strategische Entscheidung |
|---|---|---|
| **Azure Speech STT** | Standard-Realtime-Erkennung für Kiswahili Tansania `sw-TZ` dokumentiert, außerdem Deutsch. Bereits Azure Speech für TTS vorhanden, F0 STT-Kontingent möglich. | Erste externe STT-Alternative. Region, SDK/REST-Weg, unterstützte Dateiformate, Sprachwahl in AUTO, Laufzeit und starke Geräusche prüfen. Keine Annahme, dass jeder Azure-Transcription-Modus alle Locales unterstützt. |
| **Azure Translator** | Unterstützt Swahili `sw` und Deutsch `de` als Textsprachen; F0 vielseitig. | Erste externe Textalternative. Kein direkter Ersatz für Zusatzlogik/Essence/LLM-Instruktionen ohne Prüfung. Regionale Uhrzeit, Warnungen, Modalität, Person und Vollständigkeit entscheidend. |
| Google Cloud Speech-to-Text V2 | Chirp-Familie mit dokumentierter Kiswahili-Unterstützung (z.B. `sw`, `sw-KE` bei geeigneten Modellen/Regionen). | Reserve. Nicht behaupten, dass der gewünschte `sw-TZ`-Locale/Realtime-Modus im gewünschten Standort verfügbar ist. Zusätzlicher Anbieter/Abrechnung/Datenschutz. |
| Google Cloud Translation NMT | Deutsch und Swahili, monatliche Zeichengutschrift; spezialisierter Textdienst. | Reserve, falls Azure-Textqualität nicht ausreicht oder ein zusätzlicher unabhängiger Vergleich konkret nötig ist. |
| Allgemeine LLMs anderer Provider, lokale/Open-Source-Modelle | Potenziell alternative Semantik, Offline-Verarbeitung oder Kostenstruktur | Backlog, keine priorisierte Integration; zusätzliche Betriebs-/Hardware-/Latenz-/Privacy-Kosten sowie Kiswahili-Qualität und Lizenz wären separat zu prüfen. |
| Integrierte Speech-to-Speech-Modelle / weitere kommerzielle Speech-Dienste | Eventuell weniger Schnittstellen / geringere Latenz | Nur bei DE↔SW-Nachweis, Qualität, Kosten, Transparenz und kontrollierbarer Ausgabe. Keine Architektur auf Marketingclaims umstellen. |

**Q8f (strategisch nach Q8a.1 vorgezogen):** Q8f.1 synthetisch: Azure stark auf zwei gleichen Azure-TTS-Sätzen. Q8f.2 menschliche Stimme: Azure AUTO klassifizierte SW 0/3 als `sw-TZ`; GPT AUTO war ebenfalls schwach. Q8f.3 mit festen SW-Hints auf denselben Audiohashes: Azure-Transkript wird deutlich besser, aber der traditionelle Zeitwert `saa nne asubuhi` wird als falsche westliche 04:00 ausgegeben. GPT `languages:["sw"]` erzielt 2/3 exakte Transkripte; die dritte Negation `si leo` verliert ihre Wortgrenze. GPTs expliziter Hint entspricht bereits dem vorhandenen Gatewayvertrag. Ergebnis: kein Azure-Preview-Wechsel; explicit SW GPT bleibt der kleinste belegte Pfad, Autoqualität weiterhin offen. Realtime bleibt separat. [Q8f.1](AP-02-Q8f1-AZURE-STT-COMPARISON.md) · [Q8f.2](AP-02-Q8f2-HUMAN-SPEECH-VALIDATION.md) · [Q8f.3](AP-02-Q8f3-KISWAHILI-ROOT-CAUSE.md). Bei späterem AUTO-Test jeweils nur einen Faktor verändern:
1. Azure STT gegen GPT Transcribe auf wenigen identischen bestätigten Entwicklungsaufnahmen DE/SW (inkl. Wind, schwierige Mengen, AUTO als gesonderter Modus). Gleichwertige Eingaben, Codec-Konvertierung dokumentieren und Hash/PCM-Dauer sichern, keine unfairen Hints. Auth/Region/F0 vorher bestätigen. Keine API-Key-Werte oder privaten Audios übertragen, solange Freigaben fehlen.
2. Azure Translator gegen Terra auf wenigen identischen bestätigten Eingabetexten, keine STT-Fehler mitmessen, z.B. traditionelle Uhrzeit, Warnung, Zahlen, Negation, Person und Modalität. Beurteilung verblindet, Pflichtfakten zuerst. Lokale Darstellung/Essence separat vergleichen, keine Aussagestruktur erfinden.
3. Gleiche Abnahme wie andere Kandidaten: Qualitäts- und Integritätsgate zuerst, dann Kosten/Minute bzw. Zeichen, Latenz inkl. Netz, Wartung, regionale Verfügbarkeit und Datentransfers. Frei-Kontingent gilt nicht als Nachweis kostenloser Gesamtarchitektur.
4. Bei klarer Gleichwertigkeit/Verbesserung und nachvollziehbarem Nutzen könnte Azure ein GPT-Modell ersetzen; möglicherweise langfristig weniger als zwei GPT-Modelle. Diese Möglichkeit ist keine aktuelle Produktentscheidung. Kein neuer Anbieter parallel aktiv halten, der keinen Nutzen hat.
5. Kein umfangreiches Gemini-/Claude-/Google-/Open-Source-Turnier ohne konkretes Problem. Bei fehlendem Vorteil Test beenden und Ergebnis dokumentieren.

### 6.2 Quellen (offiziell, bei Umsetzung neu prüfen)

- [OpenAI Deprecations](https://developers.openai.com/api/docs/deprecations)
- [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe)
- [GPT Live Transcribe](https://developers.openai.com/api/docs/models/gpt-live-transcribe)
- [GPT-5.6 Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra)
- [OpenAI Realtime Transcription](https://developers.openai.com/api/docs/guides/realtime-transcription)
- [OpenAI File Transcription](https://developers.openai.com/api/docs/guides/speech-to-text)
- [OpenAI Pricing](https://developers.openai.com/api/docs/pricing)
- [Azure Speech Locales/Stimmen](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support)
- [Azure Speech Preise](https://azure.microsoft.com/en-us/pricing/details/speech/)
- [Azure Speech Quotas](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits)
- [Azure Translator Sprachen](https://learn.microsoft.com/en-us/azure/ai-services/translator/language-support)
- [Azure Translator Preise](https://azure.microsoft.com/en-us/pricing/details/translator/)
- [Google Speech-to-Text V2 Locales](https://docs.cloud.google.com/speech-to-text/docs/speech-to-text-supported-languages)
- [Google Translation Sprachen](https://docs.cloud.google.com/translate/docs/languages)
- [Google Translation Preise](https://cloud.google.com/translate/pricing)

## 7. Sicherheits-, Datenschutz- und Betriebsgates

- Normaler Testreport enthält ausschließlich technische Daten; keine Gesprächstexte, Audio, Tokens, Secrets, Login-Links. Diagnose-ZIP mit getrenntem Opt-in und Downloadbestätigung; Dateien und Zuordnung lokal, Widerruf sofort sperrend, Löschung inklusive verspäteter Writes und retrybarer Fehler. Keine ownerlosen Altdaten einem Nutzer zuweisen. SHA-256 belegt Dateigleichheit, keine Sprachrichtigkeit oder tatsächlich übertragene RTP-Dauer.
- Remote-Diagnostik default aus; falls aktiviert, server- und browserseitig authentifiziert/kontogebunden; keine Origin-Queue über Konten. Pending Audio getrennt. Abbruch kann bereits an externe Dienste übertragenes Material nicht zurückholen.
- Vor realen Inhalten: Verantwortliche, Nutzerinformation, Rechtsgrundlage, Anbieterbedingungen/Datenverarbeitung, Region/Transfers, Aufbewahrung, Löschweg, erlaubte Konten und explizite Freigabe dokumentieren. EU-Region allein ist keine Datenschutzfreigabe. Kein juristischer Abschluss in diesem Dokument.
- Test-Preview: isolierte Supabase-Datenbank, synthetisches Konto, getrenntes OpenAI-Projekt/Schlüssel, Vercel-Zugriffsschutz auf Branch und feste URL, keine öffentliche Registrierung, keine Production-Umgebungsvariablen für Tests erben. Azure F0 prüfen, Zugriff nur für freigegebene Testnutzer. Keine Freigabelinks oder Credentials einchecken. Bestehende Ignore-Regeln für Benchmark-/Diagnosedaten erhalten.
- Secrets server only, Secret-Werte nie in Diff, Konsole, Browserbundle, Berichten oder Modellaufrufkontext. Git- und Deploy-Artefaktprüfung ohne Secret-Werte.
- CI/Security: bestehende SEC-01, QA-01, Migrationen und Storage-Autorisierung als harte Baseline. Für die Lern-App gelten [OPEN-SECURITY-FINDINGS.md](OPEN-SECURITY-FINDINGS.md) und [QA-01-PRODUCTION-SMOKE.md](QA-01-PRODUCTION-SMOKE.md) weiterhin unabhängig. App-weite offene Sicherheitspunkte nicht durch Translator-Abschluss schließen.
- Produktionssmoke nur freigegeben, minimal und mit kontrollierten Testdaten. Kein Wechsel von Supabase-Projekten/Tarifen/Deployment Protection oder Provider-Abrechnung aufgrund eines einzelnen Fehlers.
- Codex soll vorhandene legitime CLI-/Browser-Freigaben proaktiv nutzen. Wenn Zugriff oder Freigabe fehlt, sichere Teilprüfung durchführen und genau einen konkreten fehlenden Schritt nennen. Kein Zugriffsschutz umgehen; keine unkontrollierten broad approvals erzwingen.

## 8. Praktisches kompaktes Abnahmedrehbuch (synthetisch)

Das Drehbuch ergänzt bestehende Q7a/Q7c-Detailtests. Nicht automatisch den gesamten Satzblock bei jeder Änderung wiederholen. Für den Gerätevergleich exakt dieselben vorgegebenen Sätze verwenden. Menschliche Höreindrücke als solche markieren, Textstufen separat prüfen.

| Satz | Modus / Pflichtinformation |
|---|---|
| Nipe ndizi nne na maembe mawili, tafadhali. | SW→DE und AUTO; Bitte, vier Bananen, zwei Mangos |
| Tafadhali mwambie Veronika kwamba tutarudi nyumbani saa nne asubuhi. | SW→DE; Veronika, wir, zurück nach Hause, 10 Uhr morgens |
| Sitaki sukari kwenye chai yangu. | AUTO; ich, kein Zucker, mein Tee |
| Das kostet fünfzehntausend Schilling, nicht fünfzigtausend Schilling. | DE→SW; beide Werte, Negation, gesprochene Beträge |
| Achtung. Bitte bring mir morgen drei Flaschen Wasser. Danke. | DE→SW; Warnung, morgen, drei, Wasser, Bitte/Dank |
| Öffne das Ventil noch nicht. Stell zuerst das Wasser ab. | DE→SW; Verneinung, Reihenfolge, kein Personentausch |
| Bring morgen zuerst den Wagen zur Werkstatt. Falls die Ersatzteile fehlen, soll der Mechaniker noch nichts ausbauen. | Länge, Bedingung, Modalität, Vollständigkeit |
| Dieser Versuch wird verworfen. (Aufnahme abbrechen); danach: Tukutane saa nne asubuhi. | Keine Ausgabe für verworfenen Turn, Folgeturn 10 Uhr |
| Für lange Aufnahmen: archivierten bestätigten Markt-/Werkstatt-Text verwenden. | Alle Fakten, Wiedergabe bis Ende, kein Chunk-/Turn-Verlust |

Pro Analyse nur relevante Fälle auswählen. In einer Q8a-Live-Preview grundsätzlich erster kalter Upload und explizite/AUTO-Aufnahmen auf realen Mac-/iPhone-Geräten; erzwungener Upload über dokumentierten sicheren QA-Pfad. Vercel- und App-Login unterscheiden: Production-Login gilt nicht automatisch im separaten Preview-Supabase. Synthetische Testcredentials liegen lokal, niemals dokumentieren.

## 9. Arbeitsweise, Tests und Statusführung

Empfohlene lokale Befehle (gegen package.json und aktuelle Roadmap prüfen, Node 22 bewährte Basis):

```sh
git status --short --branch
git diff --check
npm test
./node_modules/.bin/tsc --noEmit
npm run test:benchmark:translator:stt
node --test scripts/test-translator-local.test.mjs
npm run test:translator:local
npm run test:sec01
```

Zusätzlich gezieltes ESLint, Produktionsbuild mit isolierten/mocked Variablen, relevante TTS-/Text-/QA-Runner-Tests. Nicht ausgeführte Tests als offen/blockiert kennzeichnen. Browsererkennung von Testfällen ist keine bestandene Ausführung. Tests, die auf dieselben unveränderten geprüften Dateien referenzieren, dürfen übernommen werden, wenn Evidenz und Commit nachweislich passen. Kein kostenpflichtiger Providerzugriff in normalen Mocks/CI.

**Statuslogik je Paket:**
- Geplant → in Arbeit → lokal technisch validiert → geschützte Preview → praktisch/inhaltlich geprüft → freigegeben → produktiv verifiziert.
- Unabhängige Sprach-/Hörfreigabe, Datenschutz, technische Abnahme und Kostenfreigabe separat ausweisen.
- Bei Blocker Ursache, bereits sichere Ergebnisse, einen nächsten Handlungsschritt und Folgen für Freigabe notieren.
- Immer Quellen-Commit/Branch, Prüfumgebung, Testanzahl/Fehler/Skip/Block, Requestplan und tatsächliche Provideraufrufe, Verbrauchsquelle, geschätzte vs bestätigte Kosten sowie Rollback nennen.
- Private Inhalte nicht als Appendix einchecken; nur synthetische Regressionstexte und aggregierte Ergebnisse.

## 10. Blick über AP-02 hinaus

Der Masterplan berührt die übrige Lern-App über gemeinsame Modellverwaltung, Datenschutz, Security und QA. Die bisherige Produktstrategie bleibt bestehen: Stabilisierung und Modularisierung des Lerntrainers vor größeren neuen Lernfeatures; danach Guided Learning und intelligente Session-Nachbereitung, später Sentence-Parity und Scale. Offene app-weite Security-/Datenintegritätspunkte und CI-/ESLint-Baseline in den jeweiligen Quellberichten verfolgen. Keine umfassende Lern-App-Roadmap aus diesem Übersetzerplan ableiten: Codex soll vorhandene versionierte Pläne identifizieren und verlinken, falls das Projekt bereits einen übergeordneten Masterplan hat. Keine Duplikate oder Umpriorisierung ohne Abstimmung.

## 11. Pflege und Entscheidungslog

| Datum | Entscheidung / Ergänzung | Status |
|---|---|---|
| 27.12.2026 | KISS als Architekturgrundsatz, zwei GPT + Azure als Wunschziel; Legacy-Migration hat Vorrang vor neuen Spielereien | Strategisch entschieden, technisch offen |
| 27.12.2026 | Aussprache, Verständlichkeit und semantische Integrität vor Natürlichkeit | Produktpriorität |
| 27.12.2026 | Externe Provider: Azure STT + Azure Translator als mögliche, begrenzte Challenger aufgenommen | Marktsondierung; keine neue Ressource, keine Calls |
| 27.12.2026 | Q8a: GPT Transcribe gemeinsamer Upload/Rescue, ohne Modellalternative, ausschließlich geschützte Preview-Policy. WebRTC und Live V1/V2 getrennt bewertet. | Lokal implementiert und offline validiert. Q8a.1 8/8 STT und 8/8 Terra technisch erfolgreich, 0,009966 USD geschätzt. Deutsch exakt, zwei SW-AUTO-Lexikfehler (`ndizi` → Brötchen/Orangen), daher keine Qualitätsfreigabe. Geschützte Preview-Abnahme offen; [Audit und Rollback](AP-02-Q8a-STT-CONSOLIDATION.md). |
| 27.12.2026 | Q8f.2 auf sechs menschlich gesprochenen DE-/SW-Sätzen, nach expliziter Sprecher- und Kostenfreigabe | Azure AUTO lokalisierte SW 0/3 korrekt, Deutsch 3/3. GPT hatte etwas niedrigere SW-WER/CER, aber keine sichere Swahili-Erkennung. 12/12 Requests, 0,002850 USD geschätzt. F0 durch Ressourceninhaber bestätigt, Restkontingent nicht unabhängig geprüft. Keine geschützte Azure-STT-Preview; nächste Aufgabe ist Offline-Ursachenanalyse gegen Q8f.1. [Bericht](AP-02-Q8f2-HUMAN-SPEECH-VALIDATION.md). |
| 27.12.2026 | Q8f.3 explizite Kiswahili-Hints auf denselben drei menschlichen Aufnahmen | Azure `sw-TZ` behebt starke AUTO-Transkriptfehler, erzeugt aber bei `saa nne asubuhi` die falsche `04:00`. GPT `languages:["sw"]` liefert 2/3 exakte Sätze; eine `si leo`-Wortgrenze unsicher. 6/6 Requests, ca. 0,001575 USD, im 0,03-USD-Deckel. Explizite GPT-Policy passt zum vorhandenen Gateway; kein Azure-Preview. [Bericht](AP-02-Q8f3-KISWAHILI-ROOT-CAUSE.md). |
| 27.12.2026 | Q8f.4 bilingualer `gpt-transcribe`-Sprachhinweis und Offline-Auto-/Import-Audit | `languages:["de","sw"]` ist dokumentiert und ein Hint, keine harte Beschränkung. Sechs Requests, 0,00285 USD geschätzt im 0,03-USD-Limit. SW-WER besser, kritische Uhrzeit und drei falsche Provider-SW-Language-Labels bleiben; DE mit möglicher neuer Inhaltsverschlechterung. Kein AUTO-Gate. Adapter ignoriert derzeit Antwort-`languages[]`; Vokabelimport klassifiziert Zeilen einzeln statt gemeinsame Richtung. Follow-up: Adaptermetadaten-/Turntests und separater reproduzierbarer Q8f.5 Importvergleich. [Bericht](AP-02-Q8f4-AUTO-LANGUAGE-DETECTION.md). |
| 27.12.2026 | Q8f.5 direkte Sprecherbuttons und explizites Routing | Neues Preview-Profil, GPT Transcribe Upload für DE/SW, getrennte Provider-Sprachmetadaten, AUTO experimentell. Praktische Abnahme offen. Vokabelimport separat Q8f.6. [Bericht](AP-02-Q8f5-DUAL-SPEAKER-UX.md). |
| 27.12.2026 | Q8f.5.1 geschützte Preview bereitgestellt | `d33b4b5`, `dpl_72cqu2JnAJimYV8pE5ssVTDGdHt6`, Ready, Profil `gpt-transcribe-dual-speaker`, beide Sprachbuttons/AUTO und Tempo 1,0 in WebKit und Chromium bestätigt. Separates Testbackend, Q7B-Key, Azure Katja/Daudi. Anonyme Sperre, Production unverändert. Sechs iPhone-Turns als nächstes. [Abnahmebericht](AP-02-Q8f5-DUAL-SPEAKER-UX.md#7-q8f51--geschützte-gehostete-preview). |
| 27.12.2026 | Q8f.5.1 praktische iPhone-Abnahme | 7/7 technische Erfolge und richtige Provider-Sprachzuordnung; 6/7 erster Versuch semantisch korrekt. Alle sechs unterschiedlichen Testsätze bei späterem Versuch korrekt. Kein gemessener Realtime-Ausfall; tatsächlicher Pfad war expliziter Upload. Stop-zu-Play Median 6.811 ms/P90 10.192 ms; Q8f.5.2 für UX und Messbarkeit vorgezogen. `si leo`/`asubuhi` als STT-Regressionsfall. |
| 28.12.2026 | Q8f.5.2 responsive UX und Performance-Instrumentierung | Implementierungs-Commit `a5ea7a8`. Lokal Buttons, Tempo 0,9, Report 5.2.8, Timingheader und Vermeidung einer zweiten Azure-Diagnoseabfrage implementiert. Vitest 1.508, Chromium/WebKit 12, SEC-01 9/9 und isolierter Build bestanden. Keine Provideranfrage, kein Preview-Deployment. Kurzfristige Latenzziele nicht erreicht oder verifiziert. [Detailbericht](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md). |

Q8a hat den echten HEAD, Quellen, vorhandene lokale Dokumentation und den Preview-/Production-Stand abgeglichen. Bei jeder späteren Übergabe diesen Abschnitt, Kurzübernahme und Arbeitspaketstatus aktualisieren; bestehende Entscheidungen mit Grund und Datum ablösen statt löschen. Ein neuer Chat soll aus dem Repository allein den IST-Stand, das Ziel, die offene Evidenz und den nächsten Auftrag verstehen können. Q8f.5 setzt die explizite Sprecherbedienung lokal um.

**Nächster Auftrag:** Q9c – integrierte End-to-End-Abnahme des regulären Classic-Translators mit MP3 auf iPhone nach der lokal implementierten Q9b-Zeitintegritätsprüfung, inklusive unabhängiger Sprach-/Hörbewertung, Kurz-/Lang-/Konflikt-Performance, Datenschutz- und Production-Preflight. Keine weitere isolierte WAV/MP3-Abnahme. [Q9a.3](AP-02-Q9a.3-MP3-ARCHITECTURE-RELIABILITY-INTEGRATION.md) · [Readiness-Audit](AP-02-RELEASE-CANDIDATE-READINESS.md).

### Q9a.1 – Controlled Preview & Quality Benchmark

12/12 Terra-Textanfragen ausgeführt, keine Retries, 5.456 Input/416 Output, geschätzt 0,015904 USD. S01 kritischer Zeitfehler 6:45→5:45, S06 pragmatischer Vorbehalt, zweite menschliche Sprachfreigabe offen. WAV/MP3 geschützte Previews aus 261c82c READY in fra1, 302 anonym und 200 authentifiziert isoliert; Production bleibt auf eeece0c. Nächster Schritt iPhone-A/B mit acht genehmigten Azure-F0-Synthesen und unabhängiger Hörbewertung. Q9b prüft deterministische Absicherung eindeutig erkannter Zeitangaben in beiden Richtungen (keine Implementierung). [Abschlussbericht](AP-02-Q9a.1-CONTROLLED-PREVIEW-QUALITY-BENCHMARK.md).

### Q9a.2 – Simplified Audio Acceptance (31.12.2026)

Safari-Kurzbefehl durch geschützte responsive Preview-Testseite ersetzt. Vier feste Fälle, direkte Azure-TTS-Anfrage pro Fall, IDB-Reservierung und gespeicherte Audio-Bytes, Replay/Bewertung/JSON. Beide Frankfurt-Previews READY auf d4497d9, 302 anonym/200 isoliert authentifiziert, Chromium/WebKit je Audioformat 2/2 mit Mocks. Keine Live-Provideranfrage. Praktische Abnahme auf iPhone bleibt offen. [Q9a.2 Bericht und Links](AP-02-Q9a.2-SIMPLIFIED-AUDIO-ACCEPTANCE.md).

### Q9a.3 – MP3-Architektur und Reliability (31.12.2026)

Christian lieferte Ray-Auswertung der praktischen iPhone-Abnahme; Originalreports im Workspace nicht gefunden. MP3 4/4, 87,4 % weniger Bytes, 71,5 % kürzerer Download und 48,6 % kürzerer Request über zwei gepaarte Kurzfälle. WAV Langfall failed, Ursache unbekannt, letzter WAV-Fall gemäß Stopregel ausgelassen. MP3 24 kHz/48 kbit/s mono verbindlicher Classic-Zielstandard mit bewusstem WAV-Rollback; Production-Selektor bleibt gesichert. Strukturierte technische Fehlerdiagnostik einschließlich beobachteter Teilbytes und Providerphase, kein automatischer Retry. Vitest 1.610, relevante Browser 8/8, gezieltes ESLint und isolierter Produktionsbuild bestanden. Keine Provideranfragen. Q9b nächste Priorität deterministische Zeitintegrität in beide Richtungen, keine Implementierung hier. Integrierte Abnahme erst nach Q9b. [Bericht](AP-02-Q9a.3-MP3-ARCHITECTURE-RELIABILITY-INTEGRATION.md).

### Q9b – Semantic Integrity & Deterministic Time Integrity (31.12.2026)

Anwendungscode 1311f27 lokal auf dem Feature-Branch. Schlanke Zeitintegritätsprüfung in beide Sprachrichtungen mit erkannten Quellspannen, normalisierten Kandidatenwerten, lokalen Fakten für die bestehende Terra-Anfrage und unabhängiger Zielprüfung. Mehrdeutige Tageshälften bleiben offen. Automatische spanweise Korrektur auf zweifelsfrei isolierte Einzelzeiten begrenzt. Historischer S01-Konflikt erkannt, S06 zur Tageszeitprüfung markiert. Konflikte nutzen vorhandene Review- und Recovery-Interaktion, automatische Synthese/Wiedergabe gesperrt. Zustandsautomat berücksichtigt die tatsächliche Autoplay-Entscheidung. 66 Translator-Testdateien, 722/722 Tests, lokale Chromium-/WebKit-QA mit MP3-Mocks 12/12, isoliertes TypeScript und Production-Build (66/66, synthetische Konfiguration), gezieltes ESLint bestanden. Lokaler Offline-Median 0,030 ms, P90 0,053 ms. Null Provider-Aufrufe, keine zusätzliche reguläre Anfragerunde, variable zusätzliche Input-Tokens nur für erkannte Zeiten. Sprachliche Tageszeitgrenzen und neue Referenzen unabhängig prüfen. Mango 800/400 bleibt offen. Nächster Schritt Q9c mit acht integrierten DE/SW-Turns in einer geschützten Classic-MP3-Preview. Keine neue isolierte Audioformat-Abnahme. [Q9b-Abschlussbericht und Q9c-Drehbuch](AP-02-Q9b-SEMANTIC-INTEGRITY.md).


### Q9c – integrierte Release-Abnahmevorbereitung (02.01.2027)

Anwendungscode `4c85846` auf `ap-02/translator-reliability-ux`, gepusht. Audit der durchgängigen Classic-Verarbeitung einschließlich unverändertem STT-Quelltext, deterministischer Zeitprüfung, kontrolliertem Review und freigegebenem Speech-/Cache-/Exporttext. Q9c schließt die Diagnoseprojektion für die fünf Integritätszustände und ergänzt lokale Prüf- und Nutzerentscheidungszeiten sowie einen technischen Abbruchbefund. 1.672/1.672 Vitest, 14/14 Chromium/WebKit mit MP3-/Provider-Mocks, 12/12 QA-Runner, SEC-01 9/9, isolierter TypeScript-/Production-Build und gezieltes ESLint bestanden. Keine kostenpflichtigen Provideraufrufe oder Azure-Synthesen. Praktische iPhone-Abnahme mit acht festen Turns, getrennte Kurz-/Lang-Ziele, unabhängige sprachliche Bestätigung und Reviewer, max. 2 USD vorgeschlagen (separate Freigabe erforderlich). [Q9c-Abnahmevorbereitungsbericht und Drehbuch](AP-02-Q9c-INTEGRATED-ACCEPTANCE.md).

Geschützte [integrierte Frankfurt-Preview](https://swahili-flashcards-g9qmwflg4-chriscross-projects-79715c15.vercel.app/translator), `dpl_5MjrgaiGDs7HJxgsNLzCZZXtke9H`, READY, fra1 per Lambda und authentifiziertem HTTP-Header, SSO 302, isolierte Anmeldung 200, MP3-48k-Profile und Zeitintegritätsassets bestätigt. Production unverändert auf eeece0c. Q9c bleibt offen bis zur Auswertung der praktischen Qualität und Performance. Unabhängige Hör-/Bedeutungsqualität, Datenschutzfreigabe und tatsächlicher Production-Preflight bleiben ausstehend.
