# AP-02.Q8f.5 · Dual-Speaker UX und explizites Sprachrouting

Stand 27.12.2026. Lokale Implementierung für den bestehenden Classic-Übersetzer.

## 1. Entscheidung

Q8f.2–Q8f.4 ergaben auf drei bestätigten menschlichen Kiswahili-Aufnahmen GPT-Transcribe-WER 73,9 % (AUTO ohne Hint), 26,1 % (AUTO mit beiden Sprachhinweisen) und 8,7 % (explizites Kiswahili). Die kleine Stichprobe unterstützt explizite Sprachvorgabe als nächsten praktischen Preview-Ansatz. AUTO bleibt experimentell erreichbar. Kritische Zeit- und Negationsfehler bleiben eigenständige Abnahmekriterien.

Das neue Profil `gpt-transcribe-dual-speaker` aktiviert zwei gleichwertige Aufnahmebuttons in Classic und verwendet die bestehende konsolidierte Upload-Policy. Deutsch und Kiswahili gehen mit festem Quell- und Zielsprachenpaar direkt in GPT Transcribe. Der Button AUTO verwendet die bestehende automatische Verarbeitung.

## 2. Komponenten und Pfade

| Komponente | Änderung |
|---|---|
| Classic Page und STT-Policy | Server entscheidet über Preview-Profil. Ausschließlich Vercel Preview mit explizitem Profil aktiviert Dual-Speaker. |
| TranslatorView | Zwei benannte Mikrofonbuttons mit DE-/TZ-Flaggen und gleichwertiger Touchfläche, AUTO separat. Aufnahmebeginn bindet Modus an den aktiven Turn. Richtung und Originalblob werden bei Pending Audio gespeichert. Wiederholung übernimmt gespeicherte Richtung. Laufende TTS-Wiedergabe wird beim neuen Aufnahmestart gestoppt. |
| ClassicRealtimeSessionManager | Explizite Turns verwenden Upload mit vorhandener Originalaufnahme. Vorherige Realtime-Verbindungen und geplante Reconnects werden geschlossen bzw. aufgehoben. AUTO baut bei Bedarf den bestehenden Realtime-Pfad erneut auf. |
| OpenAI-Gateway / TranslationDiagnostics / Classic-Report | Erfasste Provider-Sprachcodes aus `languages[]` werden separat als `providerDetectedLanguages` geführt. Leere Liste bleibt erkennbar. Diagnoseexport begrenzt Einträge auf Sprachcodes. Routing benutzt die tatsächliche Benutzerauswahl. |
| Tests / lokaler Browserrunner | Zusätzliche explizite Richtungs- und Rescue-Tests sowie Dual-Speaker-Konfiguration für die vorhandene isolierte Browserabnahme. |

Die vorhandene Verarbeitungskette speichert Turn-ID, Attempt-ID, Aufnahmeblob und Richtung. Explizite Übersetzung erhält das konkrete Sprachenpaar vom Server, unabhängig von widersprüchlichen Provider-Sprachmetadaten. Die bestehenden Abbruch-, AbortController-, Owner-, Generation- und Playback-Guards gelten für beide Buttons. Pending Audio enthält die ursprüngliche Richtung. Die TTS-Anfrage und der Cache verwenden die Zielsprache des jeweiligen Übersetzungseintrags. Bei aktivem Azure-Profil gilt Standardplatz Daudi für SW und Katja für DE, Tempo 1,0 bei neuen Preview-Präferenzen.

### API-Vertrag

- GPT Transcribe Datei-API akzeptiert `languages: ["de"]` oder `["sw"]` als Sprachhinweis. AUTO bleibt ohne bilinguale Liste. [Offizielle Datei-Transkription](https://developers.openai.com/api/docs/guides/speech-to-text).
- GPT Live Transcribe Realtime dokumentiert ebenfalls eine Liste erwarteter Sprachen und Session-Updates. Es liefert laut Dokumentation keine erkannte Sprache. Der bestehende Classic-WebRTC-Vertrag verwendet eine gemeinsame DE/SW-Liste. Ein Wechsel zu turnbezogenen Session-Updates würde einen bestätigten Konfigurationswechsel vor Audiofreigabe sowie neue Transport- und Qualitätsnachweise erfordern. Q8f.5 nutzt deshalb für explizite Buttons die bereits gemessene Datei-Konfiguration. [Offizielle Realtime-Transkription](https://developers.openai.com/api/docs/guides/realtime-transcription).
- Classic AUTO nutzt weiterhin GPT Live Transcribe bei verfügbarem Realtime-Transport und GPT Transcribe beim Upload im Zielprofil. Die integrierte AUTO-Textübersetzung bestimmt die Richtung. Live V2 behält seinen bestehenden DE/SW-Sessionhinweis und getrennte Terra-Klassifikation. Live V1 behält seine festen Zielsprachen-Sidecars.
- Rescue und Wiederholung nutzen das bestehende Sprachenpaar. Die konsolidierte serverseitige Policy erlaubt einen GPT-Transcribe-Aufruf je Serverversuch ohne Legacy-Alternative. Bestehende begrenzte technische Recovery-Regeln gelten weiter.

## 3. Preview-Konfiguration und Rollback

Nur in der geschützten Branch-Preview mit isoliertem Backend:

| Variable | Wert |
|---|---|
| `TRANSLATOR_STT_PREVIEW_PROFILE` | `gpt-transcribe-dual-speaker` |
| `VERCEL`, `VERCEL_ENV` | Vercel-Systemwerte `1`, `preview` |
| `TRANSLATOR_AZURE_PREVIEW_ENABLED` | `true` |
| `TRANSLATOR_TTS_PROVIDER_DE`, `TRANSLATOR_TTS_PROVIDER_SW` | `azure` |
| `TRANSLATOR_AZURE_VOICE_DE`, `TRANSLATOR_AZURE_VOICE_SW` | `de-DE-KatjaNeural`, `sw-TZ-DaudiNeural` |
| `TRANSLATOR_AZURE_VOICE_DE_ALT`, `TRANSLATOR_AZURE_VOICE_SW_ALT` | `de-DE-ConradNeural`, `sw-TZ-RehemaNeural` |

Vor einer gehosteten Preview die bestehenden Zugangs-, Datenschutz- und Kostenfreigaben aus Q7a/Q8a anwenden. Rollback des UX-Profils auf `gpt-transcribe-upload-consolidated` stellt die klassische Modusauswahl bereit und erhält den konsolidierten Upload. Die bisherige geschützte Preview-Version ist ebenfalls ein Rollbackpunkt. Pending Audio bleibt mit gespeicherter Richtung kompatibel. Azure-Rollback über die dokumentierte bestehende TTS-Policy.

## 4. Technische Abnahme

| Prüfung | Ergebnis |
|---|---|
| Vitest gesamt | 1.506/1.506, 239 Dateien |
| Gezielte zusätzliche Exportprüfung | 3/3 |
| Lokaler Browserrunner Unit-Tests | 12/12 |
| TypeScript / relevantes ESLint | bestanden |
| Isolierter Produktionsbuild | bestanden, ohne Projekt-.env.local und mit Platzhalterdiensten |
| Chromium / WebKit mit Dual-Speaker und Azure-Mock | 12/12, einschließlich fünf aufeinanderfolgender Aufnahmen DE→SW→DE→SW→AUTO, tatsächlicher Uploadparameter, TTS-Zielsprache, Abbruch, Pending Audio und Kontowechsel |
| SEC-01 | 9/9 |
| Git-Diff | Whitespace-Prüfung bestanden |

Im ersten Browserlauf bestanden 10/12 Fälle. Beide neuen Sprecherwechseltests scheiterten am Mock, dessen AUTO-Antwort die vorgeschriebenen expliziten Latenzfelder nicht enthielt. Nach Korrektur des Mocks bestand der zweite Lauf 12/12. Die realen iPhone-Safari-Mikrofon-, Sprach- und Klangeigenschaften bleiben Gegenstand der praktischen Preview-Abnahme. Der Browserlauf verwendete die isolierte Testumgebung mit leeren Provider-Schlüsseln. Keine kostenpflichtige Anfrage, kein Deployment und keine Production-Umschaltung. Die abschließend ergänzte technische Telemetrie-Moduszuordnung wurde durch TypeScript, ESLint und den finalen isolierten Build geprüft.

## 5. Praktisches Drehbuch für Christian

Öffne die geschützte Preview auf dem iPhone in Safari. Wähle bei Sprachausgabe die Standardstimme und schalte automatisches Vorlesen ein. Tippe abwechselnd auf den jeweils angegebenen Aufnahmebutton, sprich den Satz und tippe auf **Übersetzen**. Warte auf den Text und höre die Sprachausgabe an. Bei einem Fehler notiere die betroffene Zeile. Für den Sprecherwechsel kann die nächste Aufnahme auch eine laufende Sprachausgabe beenden. Die praktische Abnahme erfordert eine separat freigegebene Preview.

| Nr. | Button / Richtung | Exakter Testsatz | Pflichtinformationen |
|---|---|---|---|
| 1 | Deutsch sprechen · DE→SW | Ich zahle höchstens 25.000 Schilling für beide Reifen. | Obergrenze 25.000 Schilling, beide Reifen, Ich-Perspektive |
| 2 | Kiswahili sprechen · SW→DE | Nipe ndizi nne na maembe mawili, tafadhali. | vier Bananen, zwei Mangos, Bitte/Aufforderung |
| 3 | Deutsch sprechen · DE→SW | Achtung, bring mir morgen drei Flaschen Wasser. | Warnung, morgen, drei Flaschen Wasser, an mich |
| 4 | Kiswahili sprechen · SW→DE | Tukutane saa nne asubuhi mbele ya duka. | Treffen, 10 Uhr morgens nach Kiswahili-Zeitrechnung, vor dem Laden |
| 5 | Deutsch sprechen · DE→SW | Wenn die Ersatzteile fehlen, soll der Mechaniker noch nichts ausbauen. | Bedingung fehlende Ersatzteile, Mechaniker, noch nichts ausbauen |
| 6 | Kiswahili sprechen · SW→DE | Naomba uniletee chupa tatu za maji kesho, si leo. | Bitte, drei Flaschen Wasser, morgen, nicht heute |

Je Turn vier Befunde getrennt festhalten: (1) Transkript vollständig und in Originalsprache, (2) Übersetzung mit allen Pflichtinformationen, (3) TTS richtige Zielsprache, verständliche Aussprache und vollständige Wiedergabe, (4) Technik: richtiger Button, genau ein Ergebnis, kein überlappendes Audio, Abbruch/Fehler verständlich. Bei Fehlern den ersten fehlerhaften Verarbeitungsschritt festhalten. Optional eine Aufnahme verwerfen und direkt in der anderen Sprache neu starten. Technische Testreports enthalten Sprach- und Modellprovenienz. Inhalts-ZIP nur nach bewusster Einwilligung exportieren.

## 6. Nächster Schritt

Praktische geschützte Preview-Abnahme der sechs Turns mit dem vorhandenen Modellprofil. Ein kritischer Bedeutungsverlust blockiert die Qualitätsfreigabe. AUTO bleibt als experimenteller Pfad offen. Realtime-Qualität, unabhängige sprachliche Abnahme und Production-Migration haben eigene Gates.

**Separater Folgeauftrag AP-02.Q8f.6 – Vokabelimport AUTO:** Die bisherige zeilenweise Richtungserkennung auf Importebene untersuchen. Eindeutige Einträge als Orientierung für eine gemeinsame Richtung verwenden, mehrdeutige Zeilen separat sichtbar behandeln, eine manuelle Korrektur der Gesamtrichtung ermöglichen und vollständige Zeilenbilanz (neu, ungültig, Duplikat, Konflikt, Review, Header) sicherstellen. Regression mit den ursprünglichen 196 Zeilen, sobald lokal verfügbar. Q8f.4 hatte diesen Folgeauftrag vorläufig Q8f.5 genannt. Der aktuelle Auftrag reserviert Q8f.5 für Dual-Speaker UX.
