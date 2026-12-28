# AP-02 Übersetzer

Strategische Referenz für Architektur, Modell-Lifecycle, Prioritäten und Abnahmegates ist der [AP-02-Masterplan](AP-02-TRANSLATOR-MASTERPLAN.md). Diese Roadmap führt den operativen Status, Detailberichte enthalten die Nachweise.

## Teilpakete

| Paket | Umfang | Stand |
| --- | --- | --- |
| AP-02.1 | Recording Cancellation & Lifecycle | Lokal technisch abgeschlossen. Browser QA 10/10 und SEC-01 9/9 für `bbd68c2` bestätigt. |
| AP-02.Q1 | Language Quality & Root Cause Audit | Abgeschlossen. [Auditbefunde und Benchmark-Plan](AP-02-Q1-TRANSLATOR-AUDIT.md). |
| AP-02.Q2 | Transcription Integrity, Quality Protection & Privacy | Q2/Q2a in `8b172f9` abgenommen. Native Browser-Tests 12/12, SEC-01 9/9. Kein Merge in main. |
| AP-02.Q2b | Realtime Attribution & Audio Diagnostics | Technisch für `0ae1722` abgenommen. 1.422 Vitest-Tests, 12/12 native Browserfälle, 9/9 SEC-01 und Produktionsbuild 66/66 laut Q2b-Abnahme. Preview praktisch getestet. |
| AP-02.Q3a | Lokale Same-Audio-Benchmark-Infrastruktur | Import, Referenzreview, Dry-Run, begrenzte Modelladapter und Auswertung. [Audit und Runbook](AP-02-Q3a-STT-BENCHMARK.md). |
| AP-02.Q3b | Kostenbegrenzter echter Modellvergleich | Lokal verifiziert. 24/24 Upload- und 12/12 Replay-Anfragen abgeschlossen und semantisch bewertet. [Aggregierte Befunde](AP-02-Q3b-STT-RESULTS.md). |
| AP-02.Q3c | Kontrollierte STT-Integration & Quality Gate | Geschützte Upload-Preview mit `gpt-transcribe` vorbereitet. Commit-gebundene Realtime-Transkription mit `gpt-transcribe` ist über WebSocket dokumentiert. Browserseitig erzwungener Upload war unzuverlässig. Pfadnachweis, unabhängige sprachliche Endabnahme und endgültige Modellentscheidung sind offen. [Konfiguration und Abnahme](AP-02-Q3c-STT-PREVIEW.md). |
| AP-02.Q4a | Translation Semantic Integrity & Quality Benchmark | Technische Abnahme bestanden. 1.441 Vitest-, 11 STT-Benchmark- und 12 QA-Runner-Tests, Produktionsbuild, 12/12 Browserfälle in Chromium und WebKit und SEC-01 9/9. Lokaler Docker-Zugriff per automatischer Berechtigungsfreigabe. [Audit und Abnahme](AP-02-Q4a-TRANSLATION-QUALITY.md). |
| AP-02.Q4b | Kontrollierter Übersetzungsvergleich | Explorativ ausgewertet mit einer KI-Bewertung. Kandidat A für die Produktaktivierung abgelehnt. Gepaarte Qualität +0,56 Punkte, Holdout −0,16, je sechs kritische Fallurteile, ein Kandidaten-Timeout und rund 81 % höhere geschätzte Kosten. Menschliche Sprachabnahme offen. [Abnahmekriterien](AP-02-Q4b-CONTROLLED-COMPARISON.md) · [Befunde](AP-02-Q4b1-FOCUSED-SEMANTIC-OPTIMIZATION.md). |
| AP-02.Q4b.1 | Focused Semantic Optimization | Entwicklungsvergleich abgeschlossen. B lieferte 16/16 Antworten. In der KI-Einzelbewertung erreichte B gegenüber der Baseline +2,11 Punkte im Mittel, mit +9,17 für Kiswahili → Deutsch und −6,96 für Deutsch → Kiswahili. Neue Regressionen bei Personenzuordnung und Modalität. Baseline produktiv beibehalten, B gezielt weiterentwickeln. Unabhängige Sprachabnahme offen. [Ergebnisse und Risiken vor Q5](AP-02-Q4b1-FOCUSED-SEMANTIC-OPTIMIZATION.md#abschlussauswertung-des-entwicklungslaufs). |
| AP-02.Q5 | TTS-Benchmark | Identische Zieltexte blind anhören, tatsächliches TTS-Audio exportieren und technische Ergebnisse separat messen. |
| AP-02.Q5a | TTS Architecture Audit, Model Strategy & Speech Quality Benchmark | Lokaler Audit und Offline-Abnahme abgeschlossen. 36 synthetische Texte, kontrollierte Kosten- und Request-Planung, lokales Blindreview. Reale Synthese und sprachliche Modellentscheidung offen. [Audit, Modellmatrix und Laufplan](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md). |
| AP-02.Q5b | Kontrollierter TTS-Hörvergleich | 12/12 Modellpaare vollständig. Auf den ersten Zugriffsstopp folgte eine bestätigte Modellfreigabe. Ein Mini-Clip wiederverwendet, zwei gezielte Wiederholungen, 23 neue Syntheseanfragen insgesamt. Private Hörreview-Ausgaben bereit. Sprachabnahme in Q5c offen. [Technische Ergebnisse](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md#q5b-fortsetzung-nach-modellfreigabe). |
| AP-02.Q5c | Menschliche Hörbewertung | Christians 24 Bewertungen explorativ ausgewertet. Mini bleibt produktiv. Vollmodell bei Kiswahili-Tempo und -Rhythmus besser bewertet. Dort kein Aussprache- oder Verständlichkeitsgewinn. Insgesamt rund 3,56-fache Kosten pro Audiominute. Ein kritischer deutscher Mini-Fall. Zweite unabhängige Bewertung und Bestätigungssatz offen. [Hörergebnisse und Entscheidung](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md#q5c-explorative-menschliche-hörbewertung). |
| AP-02.Q5c.1 | Stimme und Tempo gezielt vergleichen | Zwölf Hörbewertungen eines menschlichen Reviewers auf vier Kiswahili-Entwicklungstexten ausgewertet. Ein Artefaktwert offen, keine kritischen Markierungen. Alloy 1,0 ist die Empfehlung für einen künftigen Kiswahili-Standard. Produktstandard bleibt vorerst unverändert. Zweite unabhängige Bewertung und Bestätigungssatz offen. Acht fehlerfreie neue Synthesen für geschätzt 0,021296 USD. Der deutsche Fall `de-04` bleibt offen. Azure separat in Q5c.2. [Abschlussauswertung](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md#q5c1-abschlussauswertung-der-blinden-hörbewertung). |
| AP-02.Q5c.2 | Kontrollierter Azure-Speech-Hörvergleich | 12/12 Clips und eine vollständige menschliche Blindbewertung auf vier Kiswahili-Entwicklungstexten. Daudi führt bei Natürlichkeit, verfehlt den Rhythmusmedian. Alloy 1,0 bleibt Standardfavorit, Daudi die bevorzugte Alternative für eine spätere Preview. Zweite unabhängige Bewertung und Bestätigungssatz offen. [Abschlussauswertung](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md#q5c2-abschlussauswertung-der-blinden-hörbewertung). |
| AP-02.Q5d.1 | Azure-TTS-Provider und deutscher Stimmenvergleich | Deutsches Blindreview mit zwölf Bewertungen ausgewertet. Katja auf dieser Stichprobe gleichauf mit Alloy, Conrad als Azure-Alternative. Historischer `de-04`-Befund bei unverändertem Clip nicht erneut markiert, unabhängig zu prüfen. Azure als Zielarchitektur mit Katja für Deutsch und Daudi für Kiswahili. Produktionsdefaults und Preview-Status unverändert. [Abschlussauswertung](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md#q5d1-abschlussauswertung-deutscher-stimmen). |
| AP-02.Q6 | Dauerhaftes Language Quality Gate | Unabhängige Sprachabnahme, integrierte Diagnose- und Exportprüfung, Consent und Account Isolation mit Löschkonzept. |
| AP-02.Q6a | Diagnose-, Audioevidenz- und Datenschutzaudit | IST und Q6b-Architektur dokumentiert. Priorität auf inhaltsarmem Testreport, Widerruf und Kontobindung. Die bestehende Classic-Kette erfasst das Original und technische Playback-Ereignisse. Der Beleg der tatsächlich verwendeten TTS-Datei fehlt. [Audit, Umsetzung und Abnahmestrategie](AP-02-Q6a-TRANSLATOR-DIAGNOSTICS-AUDIT.md). |
| AP-02.Q6b | Durchgehende lokale Qualitätsevidenz | Vorgemerkt. Erst Datenschutz- und Löschgrenzen absichern, dann TTS-Dateien den bestehenden Turn-, Attempt- und Playback-Ereignissen zuordnen. Versionierten ZIP-Export und lokales Hörreview mit synthetischen Fällen prüfen. |
| AP-02.Q6b.1 | Datenschutz und Kontentrennung | Technische Standardreports, bestätigungspflichtige Evidenz-ZIPs, kontogebundene Telemetrie und Widerruf mit Löschschutz umgesetzt. Geschützte Azure-Preview weiterhin aus. [Umsetzung und Abnahme](AP-02-Q6b1-DIAGNOSTIC-PRIVACY.md). |
| AP-02.Q6b.2 | TTS-Audioevidenz und Wiedergabenachweis | Lokal abgeschlossen und validiert. Classic-Opt-in, SHA-256, Zuordnung zu Player-Ereignissen, erweitertes Diagnose-ZIP und lokaler Hörviewer umgesetzt. Chromium/WebKit 12/12, SEC-01 9/9. Die Azure-Preview mit Katja und Daudi bleibt aus. Datenschutzfreigabe, unabhängige Sprachabnahme und Holdout bleiben offen. [Architektur und Abnahme](AP-02-Q6b2-AUDIO-EVIDENCE.md). |
| AP-02.Q7a | Geschützte Azure-TTS-Preview vorbereiten | Lokal mit Mocks abgenommen. Katja/Conrad für Deutsch, Daudi/Rehema für Kiswahili, Preview-Starttempo 1,0. Browser 12/12. Datenschutzfreigabe, unabhängige Sprachabnahme und Live-Preview offen. [Konfiguration und Testdrehbuch](AP-02-Q7a-AZURE-PREVIEW.md). |
| AP-02.Q7b | Geschützte Azure-Branch-Preview bereitstellen | `4f1a2e3` als geschützte Preview Ready. Gehostete Anmeldung in Chromium und WebKit bestätigt. WebKit-Live-Test 2/2 bis zum gemeldeten Audioende. Verlust von „vier Bananen“ bereits im Kiswahili-Upload-STT lokal und auf Vercel reproduziert. Gezielte Nachprüfung mit dem Q3c-Upload-Profil beschrieben. Geräteabnahme mit Mikrofon, unabhängige Sprachabnahme und Datenschutzfreigabe bleiben offen. [Ergebnisse, Abnahmedrehbuch und Rollback](AP-02-Q7b-PROTECTED-PREVIEW.md). |
| AP-02.Q7c | Gezielte Kiswahili-STT-Optimierung | Geschützte Branch-Preview `da9b547` Ready. `gpt-transcribe` erhielt auf zwei unveränderten synthetischen Aufnahmen vier Bananen und zwei Mangos; Satzanfang und Satzmodus bleiben offen. Preview-Policy nur für explizite Kiswahili-Uploads, Deutsch/AUTO/Realtime behalten ihre bisherigen Pfade. Lokal 1.485 Vitest-Tests und 12/12 Browserfälle bestanden; gehostetes WebKit erreichte HTTP 200, automatisierter gehosteter Chromium-Zugang blieb unbestätigt. [Messwerte, Preview und Testdrehbuch](AP-02-Q7c-KISWAHILI-STT.md). |
| AP-02.Q8a | Architektur- und STT-Modellkonsolidierung | Zielprofil offline validiert. Q8a.1: vier von Christian bestätigte synthetische Entwicklungsclips, 8/8 STT- und 8/8 Terra-Requests erfolgreich, Kosten geschätzt 0,009966 USD. AUTO erkannte Deutsch/SW korrekt, übersetzte aber ndizi zweimal kritisch falsch. Für geschützte Preview bereit, Qualitätsfreigabe offen. [Live-Ergebnisse](AP-02-Q8a-STT-CONSOLIDATION.md#7-ap-02q8a1-bestätigte-referenzen-und-live-ergebnisse). [Audit, Offline-Validierung und begrenzter Live-Plan](AP-02-Q8a-STT-CONSOLIDATION.md). |
| AP-02.Q8f.1 | Azure STT Challenger, strategisch vor Q8b vorgezogen | 8/8 Azure-STT-Anfragen erfolgreich, 4/4 AUTO-Locale-Zuordnungen korrekt. Auf zwei Azure-TTS-SW-Clips Pflichtinformationen erhalten; dies ließ sich mit menschlicher Stimme nicht replizieren. Synthetische Evidenz bleibt separat. [Messbericht](AP-02-Q8f1-AZURE-STT-COMPARISON.md). |
| AP-02.Q8f.2 | Human Speech Validation | 12/12 AUTO-Requests erfolgreich, 0 Retries. Auf sechs menschlichen Clips erkannte Azure SW 0/3 korrekt als Kiswahili; Deutsch 3/3. Beide SW-Transkriptgruppen unzuverlässig, GPT-WER/CER etwas niedriger. Kosten geschätzt 0,002850 USD; F0 durch Ressourceninhaber bestätigt, Restkontingent nicht unabhängig geprüft. Keine Azure-Preview empfohlen. [Ergebnisse und Grenzen](AP-02-Q8f2-HUMAN-SPEECH-VALIDATION.md). |
| AP-02.Q8f.3 | Kiswahili Root Cause Analysis | Auf denselben drei SW-Aufnahmen: explizites `sw-TZ` senkte Azure-WER von 87,0 % auf 17,4 %, doch Azure machte `saa nne asubuhi` kritisch zu `04:00`. GPT `languages:["sw"]` senkte WER von 73,9 % auf 8,7 % und war 2/3 exakt; `si leo` wurde im dritten Clip zu `sileo`. 6/6 Requests, ca. 0,001575 USD GPT; kein Retry. Bestehende GPT-Policy für explizites SW gestützt; keine Azure-Preview, AUTO weiter offen. [Ursache und Entscheidung](AP-02-Q8f3-KISWAHILI-ROOT-CAUSE.md). |
| AP-02.Q8f.4 | Intelligent Automatic Language Detection | Dokumentiertes `gpt-transcribe` `languages:["de","sw"]` auf denselben sechs DE-/SW-Clips getestet: 6/6 erfolgreich, 0,002850 USD geschätzt innerhalb 0,03 USD. SW-WER 73,9 % → 26,1 %, aber nur 1/3 exakt, Uhrzeit weiter verloren und Provider meldete alle SW-Clips als DE. DE-WER 12,0 % → 16,0 %, `Ersatzteile` wurde `Satzteile`. AUTO bleibt ohne Qualitätsfreigabe. Offline fand der Adapter ignorierte `languages[]`-Antwortmetadaten und per-Zeile-AUTO-Richtung im Vokabelimport. [Q8f.4-Bericht](AP-02-Q8f4-AUTO-LANGUAGE-DETECTION.md). |
| AP-02.Q8f.5 | Dual-Speaker UX & Explicit Language Routing | Lokales geschütztes Profil mit direkten DE-/SW-Aufnahmebuttons, festem Upload-Sprachhinweis, AUTO experimentell und getrennten Provider-Sprachmetadaten. Vitest 1.506/1.506, TypeScript, ESLint, isolierter Build, Browser 12/12 und SEC-01 9/9 bestanden. Praktische Preview-Abnahme offen. [Implementierung und Drehbuch](AP-02-Q8f5-DUAL-SPEAKER-UX.md). |
| AP-02.Q8f.5.1 | Protected Preview & Practical Acceptance | Geschützte Preview `dpl_72cqu2JnAJimYV8pE5ssVTDGdHt6` für `d33b4b5` Ready. Praktische iPhone-Abnahme: 7/7 technisch erfolgreich, 7/7 richtige Provider-Sprachzuordnung, 6/7 beim ersten Versuch inhaltlich korrekt; alle sechs unterschiedlichen Sätze bei Wiederholung korrekt. 7/7 Originalaufnahmen, 8/8 TTS-Dateien, 10/10 verknüpfte Wiedergaben. Alle Turns nutzten Upload mit `fallbackReason: realtime_disabled` als gewählten Pfad, kein Realtime-Ausfall. TTS Katja/Daudi verständlich; Nutzer bevorzugt 0,9 gegenüber 1,0. Stop-zu-Play Median 6.811 ms, P90 10.192 ms. [Abnahme und Evidenz](AP-02-Q8f5-DUAL-SPEAKER-UX.md#7-q8f51--geschützte-gehostete-preview). |
| AP-02.Q8f.5.2 | Responsive UX & Performance Recovery | Lokal validiert, Implementierungs-Commit `a5ea7a8`: Blau/Grün mit 7,66:1/5,78:1 Weißkontrast, responsive Buttons, Preview-Default 0,9 bei Erhalt persönlicher Werte. Azure-Timingheader ersetzen die redundante authentifizierte Diagnose-GET im Azure-Pfad. Report 5.2.8 trennt Client-/Server-/Providerzeiten und isoliert Initial-Autoplay von späterem Replay. Vitest 1.508/1.508, TypeScript, ESLint, isolierter Build, Chromium/WebKit 12/12, SEC-01 9/9, `git diff --check` bestanden. [Bericht und Q8f.5.3-Deployment](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md). |
| AP-02.Q8f.5.3 | Protected Preview & Performance Retest | Branch-Commit `a4b6285d88367c37f830da0f1227b5cac3808344`, Vercel `dpl_2XN51ksuGpyE7Kpfa6ebCMcwQLDS` READY; anonymer Zugriff 302 zur Vercel-SSO-Anmeldung. Deployregion `iad1`; `origin/main` unverändert. Branch-Preview-Variablen für isoliertes Supabase, Preview-OpenAI, explizites GPT-Transcribe-Profil, Azure Speech `germanywestcentral`, Katja/Daudi und TTS-Tempo 0,9 vorhanden. Kein Provideraufruf. Interaktive gehostete Browserprüfung war mangels verfügbarer Browserinstanz nicht möglich; lokale Chromium/WebKit-Prüfungen bleiben bestanden. Sechs-Satz-iPhone-Abnahme und tatsächliche Latenzvergleichsmessung offen. [Drehbuch, Konfiguration und Rollback](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md#q8f53--geschützte-preview-und-retest-vorbereitung). |
| AP-02.Q8f.5.4 | Dynamic State UX, Language Mismatch & Latency Audit | Q8f.5.3 Nutzerabnahme 8/8 Verarbeitung, 6/6 Referenzen; Median sechs Referenzen 6.564,5 ms. Flexible Kartenverteilung, konservative Konfliktentscheidung mit Transkriptwiederverwendung, regionale A/B-Strategie und Q8b-Vorbereitung lokal. Vitest 1.509/1.509, TypeScript, ESLint, isolierter Build, Chromium/WebKit 12/12 und SEC-01 9/9 bestanden. Praktische Preview-Abnahme offen. Keine Provideraufrufe, keine Regionsänderung. [Bericht](AP-02-Q8f5.4-DYNAMIC-STATE-LANGUAGE-LATENCY.md). |
| AP-02.Q8f.5.5 | Protected Preview & Regional Performance Comparison | Abgeschlossen: beide geschützten `67adf7f`-Deployments READY, Lambda- und Requestregionen iad1/fra1 verifiziert. Erster Request wegen Parserfehler nicht auswertbar; korrigierter Lauf 3/3 Fixtures, 8/8 vollständige Turns, 16 HTTP 200. Median E2E 8.417/7.937 ms, P90 10.894/11.730 ms. Auth und Azure-Synthese in fra1 deutlich schneller; Download-Ausreißer, SW-STT-Satzanfang bleibt fehlerhaft. Gesamtkosten ca. 0,010209 USD geschätzt inkl. erstem Request. fra1 für nächste geschützte Praxisabnahme empfohlen, iad1 bleibt Referenz; Production unverändert. [Bericht](AP-02-Q8f5.5-PROTECTED-PREVIEW-REGIONAL-PERFORMANCE.md). |
| AP-02.Q8f.6 | Vocabulary Import AUTO Audit | Separater Offline-Folgeauftrag. Gemeinsame Richtung aus eindeutigen Einträgen ableiten, Ausnahmen sichtbar prüfen, Gesamtrichtung manuell korrigierbar machen, vollständige Zeilenbilanz. Regression mit ursprünglicher 196-Zeilen-Eingabe sobald verfügbar. |
| AP-02.2 | Long Recording Reliability & Payload Management | Bis zum Qualitätsbenchmark zurückgestellt. Vollständigkeit von Aufnahme und Transport separat prüfen. |
| AP-02.3 | Translation & TTS Recovery | Nach Q2 die TTS-Fehlerphasen korrelieren. Übersetzungs- und TTS-Vergleiche mit festen Eingaben durchführen. |
| AP-02.4 | Transcription Quality | Reproduzierbaren Benchmark mit bestätigten Referenzen durchführen. Modellentscheidungen anhand der Ergebnisse und Modellverfügbarkeit treffen. |
| AP-02.5 | Translator UI/UX | Dual-Speaker Classic lokal in Q8f.5 umgesetzt. Praktische Preview-Abnahme offen, weitere UX-Punkte bleiben im Backlog. |
| AP-02.6 | Integrated Acceptance | Offen |

Für AP-02.5 vorgemerkt

- Sprechtempo als kompakte Auswahl mit sechs sinnvollen Abstufungen
- Deutlich erkennbare Stimmenauswahl Alloy und Marin
- Einheitliche Interaktionszustände sämtlicher bedienbarer Elemente
- Standardmäßig maximal drei sichtbare aktuelle Übersetzungen
- Ältere Übersetzungen aufklappbar, ohne Datenverlust
- Schneller Zugang zum Diagnosebereich bei langen Gesprächen
- Eigener Reports- und Exportbereich innerhalb der Diagnoseeinstellungen
- Kompaktere responsive Gestaltung
- Korrekte Build- und Umgebungsanzeige

## Aufnahme-Lifecycle in AP-02.1

`TranslatorView` koordiniert den Classic-Übersetzer unter `/translator`. Der Reducer bildet Mikrofonaufbau, Aufnahme und Verarbeitung als sichtbare Zustände ab. Der `AudioRecorderController` besitzt MediaRecorder, Listener, Chunks, Blob und Capture-Stream. Die Aufnahme-Vorschau älterer Pending-Audio-Einträge besitzt davon unabhängige Audio-Elemente. Der Classic-Realtime-Manager besitzt die WebRTC-Verbindung, Eingabefreigabe, Timeouts und den Turn. Bei kalter, nicht verfügbarer oder für WebKit deaktivierter Realtime-Erkennung verarbeitet die bestehende Übersetzungsroute den MediaRecorder-Blob. Die Route verwendet die vorhandenen STT-, Übersetzungs- und Fallbackpfade. Die Browser-App startet TTS nach der synchronen Übernahme der Übersetzung in den Verlauf. Die experimentelle Live-Ansicht unter `/translator/live` hat einen eigenen Gesprächsmodus.

- **Übersetzen / Tafsiri** schließt den Recorder regulär ab und verarbeitet den aktuellen Turn. Sein Blob bleibt bis zur Übernahme des Ergebnisses in IndexedDB für Recovery verfügbar. TTS verwendet die vorhandenen Player, Abbruchsignale und Caches.
- **Verwerfen / Futa rekodi** invalidiert die Turn-Identität vor der Bereinigung. Der Aufnahmestart bleibt auch bei noch offenem Berechtigungsdialog abbrechbar. Ein verspäteter Mikrofonstream wird beendet. Auf Desktop kann ein deaktivierter Capture-Stream wiederverwendet werden. WebKit erhält für den nächsten Turn einen frischen Stream.
- Während der Verarbeitung einer frischen Aufnahme kann derselbe Turn bis zur Übernahme der Übersetzung verworfen werden. IndexedDB-Schreibvorgänge für diesen Turn werden vor dessen gezielter Löschung abgewartet. Eine lokale Löschmarkierung aus Turn-ID und Flag hält die Aufnahme währenddessen auch bei einem Reload von Recovery fern. Bei einem Löschfehler bleibt die Markierung zur Unterdrückung des Eintrags erhalten. Wenn IndexedDB und die lokale Markierung gleichzeitig ausfallen, lässt sich eine physische Löschung oder Unterdrückung nach Reload nicht garantieren. Ein bestehender Recovery-Eintrag hat seine eigene Verwerfen-Aktion.
- Der Realtime-Manager kann einen unbestätigten Eingabepuffer leeren und eine gesunde Verbindung wiederverwenden. Bei Abbruch während der Realtime-Finalisierung wird die Verbindung geschlossen, damit verspätete Ergebnisse nicht einen späteren Turn erreichen. Der nächste Turn darf bereits lokal aufnehmen. Ggf. wärmt er eine neue Verbindung im Hintergrund auf.
- Beim Übergang in die Audiovorbereitung ist die Übersetzung bereits Teil des Verlaufs. **Sprachausgabe stoppen** kann die verbleibende Ausgabevorbereitung oder laufende Wiedergabe beenden.
- `recording_discarded` erscheint als lokales Sitzungsereignis mit Zeitpunkt und Phase. Der Testreport und der Diagnoseexport enthalten dieses Ereignis ohne Turn-ID, Text oder Audio. Es löst keinen Recovery-Vorgang und keinen Fehler im Health Center aus. Technische Bereinigungsfehler erscheinen separat mit einem festen Ressourcencode und können im lokalen Bericht den Status auf degradiert setzen. Ein an einen externen Dienst übertragener Audio- oder Textanteil kann durch Browser-Abbruch oder Verbindungsende nicht zurückgerufen werden.

Die Browserabnahme vom 16.12.2026 nach AP-02.1a ergab fünf bestandene von acht Fällen. AP-02.1b ergänzt die fehlenden AUTO-Diagnostikfelder im Übersetzungs-Mock. In WebKit speichert der bestehende Pending-Audio-Store neue Aufnahmen als `ArrayBuffer` mit dem ursprünglichen Blob-MIME-Type. Beim Lesen entsteht daraus wieder ein Blob. Bereits gespeicherte Blobs bleiben lesbar. Datenbankversion, Turn-Schlüssel und Löschumfang bleiben gleich. Die Korrekturen sind lokal umgesetzt. Die erneute Browserabnahme umfasst auch einen isolierten IndexedDB-Test mit nicht persistentem Kontext in beiden Engines und persistentem WebKit-Kontext.

## AP-02.Q2 Integrität und Kontentrennung

- Realtime ordnet genau einen offenen Commit der bestätigten `item_id` zu. Ein früh eintreffendes Final wird begrenzt gepuffert. Duplikate, fremde Items und Fehler werden kategorisiert. Ein verlorener Commit-Ack erfordert eine neue Verbindung. Nach bekanntem Item kann der Transport verspätete Finals auf derselben Verbindung sicher ignorieren. Live V2 nutzt denselben Transport und Guard. Die Live-Ansicht hat keinen Originaldatei-Rescue.
- Realtime-Text und Audio-Upload nutzen denselben Guard vor der Übersetzung. Verdacht bleibt vom blockierten Ergebnis und von der sprachlichen Prüfung getrennt. Bei blockiertem Realtime-Text versucht Classic einmal den Upload des Originals. Innerhalb des Uploads ist höchstens eine Alternative über den bestehenden Whisper-Pfad möglich. Ein erneut auffälliges Ergebnis nach Qualitäts-Recovery wird blockiert. Das Audio bleibt bei einem Fehlschlag für eine bewusste Wiederholung erhalten, sofern es erfolgreich gespeichert werden konnte.
- Retry behält Dauer, Richtung und Originalaufnahme-ID. Verarbeitungsversuche haben eigene IDs. Der Datei-Hash bezieht sich auf die dem Datei-Gateway übergebenen Bytes. Er bestätigt weder Empfang beim Provider noch die übertragene WebRTC-Audiofolge. Ein gemeldetes Modell wird separat geführt. Bei Realtime bezeichnet es die gemeldete Session-Konfiguration, keine unabhängige Bestätigung der Modellausführung. Fehlende Angaben bleiben unbekannt.
- Pending Audio und Incidents sind an den verifizierten Benutzer gebunden. Logout und Accountwechsel invalidieren die Arbeitsansicht. Die Speicher-Namensräume behalten die Datensätze für eine spätere Anmeldung desselben Kontos. Die früheren ownerlosen Datenbanken bleiben unangetastet und sind aus der normalen UI weder lesbar noch wiederherstellbar. Blob- und ArrayBuffer-Formate werden innerhalb des jeweiligen Namensraums unterstützt.
- Browserprofil, Developer Tools, Erweiterungen und Code mit Origin-Zugriff können lokale Daten grundsätzlich lesen. Die Trennung ist keine Festplattenverschlüsselung. Ownerlose Altdaten brauchen für eine Wiederherstellung ein separates Verfahren mit nachweisbarer Zuordnung. Eine Rückkehr zu `bbd68c2` macht neue kontoabhängige Daten in der alten UI unsichtbar und öffnet dort wieder den alten gemeinsamen Datenbestand. Ein partieller Rollback sollte die Kontentrennung beibehalten.
- Der ZIP-Export kennzeichnet aktuellen oder früheren Snapshot und validiert Session-, Report-, Turn- und Versuchszusammenhänge. Gelesene Originaldateien werden mit Bytegröße und SHA-256 verzeichnet. Unzuordenbare Audiofiles werden ausgelassen und Inkonsistenzen ausgewiesen. Diagnose-Hashes bleiben lokal im Bericht. Die Ergebnisqualität ist bis zur menschlichen Prüfung offen.

## AP-02.Q2b Preview-Audit

### Evidenz

Der Nutzer meldete für Chrome auf dem MacBook im AUTO-Modus bei Preview `8b172f9` zwölf technische Übersetzungserfolge aus 15 Aufnahmestarts, drei bewusste Abbrüche, keinen Verbindungsabbruch und eine bestätigte Wiederverwendung einer Verbindung. Alle zwölf TTS-Anfragen waren erfolgreich. Elf Ausgaben liefen vollständig, eine wurde bewusst gestoppt. Zwölf verschiedene Realtime-Items und zwölf exportierte WebM-Aufnahmen mit extern bestätigten Datei-Hashes wurden gemeldet. Die Zähler, RMS-Werte, Hörprüfung und Hashprüfung sind bereitgestellte Abnahmebefunde. Einzelereignisse und Audiodateien wurden für Q2b nicht unabhängig erneut ausgewertet. Das positive Gegenbeispiel dauerte 29,4 Sekunden und bewahrte laut Abnahme alle kritischen Informationen. Die bestätigten Fehler bei Geldbetrag, erkannter Sprache und Uhrzeit bleiben Sprachqualitätsfehler ohne gesicherte Transportursache.

### Realtime

`ClassicRealtimeSessionManager` benutzt den gemeinsamen `RealtimeTranscriptionClientV2` mit einem offenen Commit. Der Anbieter liefert einen Commit-Ack mit `item_id`. `previous_item_id` ist optional und bezeichnet den Vorgänger. Der Client-Correlation-ID wird im Ack kein Echo garantiert. Deltas und Terminal-Events gehören zum angegebenen Item und Content-Part. Das offizielle Beispiel für einen manuellen Turn puffert Resultate, bis der Ack das Item identifiziert. WebRTC hat separate Kanäle für Audio und Steuerereignisse. Ein Ack beweist damit kein vollständiges RTP-Intervall. [OpenAI Realtime Transcription](https://developers.openai.com/api/docs/guides/realtime-transcription) · [Server Events](https://developers.openai.com/api/reference/resources/realtime/server-events) · [WebRTC und Push-to-talk](https://developers.openai.com/api/docs/guides/realtime-conversations#push-to-talk)

Bei `8b172f9` führte jedes gültig geformte Transkriptionsereignis ohne Waiter zum gleichen `stale_transcription_event`-Zähler wie ein altes bestätigtes Item. Ein Delta bei offenem Commit vor dessen Ack ging außerdem ohne Zuordnung verloren. Der gezielte Regressionstest reproduziert beides. Die 219 historischen Meldungen lassen sich aus einem Summenzähler weder den zwölf Turns zuordnen noch nach Duplikat, Alt-Item, frühem Delta und sonstigen Events zerlegen. Die acht sichtbaren ersten Deltas und vier fehlenden Marker passen zu mehreren möglichen Ereignisfolgen. Die zwölf Finals belegen Abschluss und Item-Zuordnung für die jeweiligen erfolgreichen Turns.

Q2b unterscheidet bestätigte frühe Deltas vor Commit und vor Ack, bestätigte frühe Finals, bekannte veraltete Items, beobachtete Duplikate, fremde und nicht zuordenbare Ereignisse sowie Ack- und Final-Timeouts. Vor dem Commit hält der Client ausschließlich begrenzte ID-Hinweise. Bei offenem Commit bleiben bis zu 64 frühe Deltas im Arbeitsspeicher. Erst ein passender Ack erlaubt die Übergabe an den bisherigen Delta-Konsumenten. Der erste Delta-Zeitpunkt aus dieser Übergabe bezeichnet den Zeitpunkt der verifizierten Verarbeitung. Deltas dienen der Anzeige und Diagnostik. Übersetzung und Live V2 verwenden weiterhin das bestätigte Final. Abbruch, Clear und Verbindungswechsel verwerfen vorbereitete Zustände. Geschlossene oder fremde Items lösen keinen Turn aus. Classic verwendet beim Retry das getrennt gespeicherte Original und die ursprüngliche Richtung. Ein Sprachwechsel ändert keine Zuordnungsregel.

Classic startet MediaRecorder vor Clear/Rebinding und der Freigabe des Senders. Beim Abschluss finalisiert der lokale Recorder den Blob, bevor die Realtime-Finalisierung fortgesetzt wird. Der Sender wird anschließend deaktiviert und der Commit gesendet. Dadurch können lokale Aufnahme und gesendete Medienzeit auseinanderliegen. Verlust einer ersten oder letzten Silbe durch Rebinding, RTP, Jitterpuffer oder Commit-Reihenfolge ist für keinen Preview-Turn nachgewiesen. Der Bericht hält dafür Browserzeitpunkte für Sendersteuerung, Commit und Ack neben Recorderzeiten fest. Die Senderzeitpunkte fehlen in Live V2 bewusst, weil es den Mikrofontrack separat steuert. RTP-Zähler oder bestätigte serverseitige Audio-Dauer wären zusätzliche technische Evidenz. Zuerst eine freigegebene synthetische Probe mit markiertem Anfang und Ende, schnellen Folgeturns, Discard und Reconnect auf Mac Chrome und iOS/WebKit vergleichen. Kein künstlicher Flush-Delay auf Verdacht.

### Audio und Sprachqualität

Die zwölf gemeldeten WebM-RMS-Werte liegen zwischen −23,5 und −10,7 dBFS. `learningSignal.signalQuality` beschreibt die vorhandene Benchmark-Evidenz aus Same-Audio-Vergleich, Originalaufnahme und Review. Der neue Name `learningEvidenceQuality` macht diese Bedeutung explizit und das alte Feld bleibt kompatibel. Ein `low`-Wert sagt nichts über Audiopegel, Hintergrundgeräusch oder Verständlichkeit aus.

Der einwilligungsgebundene Browser-Analyser startet nach Rebind. Er liest nominell alle 200 ms ein Fenster von 512 PCM-Samples. Bei 48 kHz sind das rund 10,7 ms pro Fenster. Der RMS ist die Wurzel des Mittels der quadrierten Stichproben, der Peak ihr größter Betrag. Beide werden als dBFS auf zwei Nachkommastellen ausgegeben. Die Verhältnisse sind auf vier Stellen gerundete Sampleanteile. Clipping ist ein Hinweis bei Betrag ≥0,99, Stille ein Hinweis bei Betrag <0,01 und `speechActivityRatio` zählt Beträge ≥0,02. Ventilatorgeräusch kann diese Schwellen ebenfalls überschreiten. Die Fenster sind weder eine VAD noch ein SNR- oder Verständlichkeitsmaß. Fensterzahl, Samplezahl, Kontext-Samplerate und Zeitspanne ermöglichen die Einschätzung der Messabdeckung. Fehlende Fenster bleiben als nicht gemessen markiert. Erfasste niedrige Aktivität und exakt null Energie bleiben auch nach erfolgreicher STT als Messung erhalten. Dateidekodierung über die gesamte WebM-Aufnahme, der lokale Analyser und beim Provider eintreffendes Audio sind unterschiedliche Messobjekte. Classic fordert `audio: true`, Live V2 explizit AGC, Echo-Unterdrückung und Rauschreduktion. Der Provider nutzt separat `far_field`. Effektive Browserwerte sollten in einer praktischen Vergleichsmessung über die Track-Settings erhoben werden. Die Preview belegt kein defektes Mikrofon.

Der Guard eignet sich für mechanische Anomalien wie Schleifen, leere bzw. nicht verwertbare Transkripte und starke Schrift- oder Sprachindizien. Auffällige Fragmentierung und Sprachwechsel können einen Verdacht auslösen. Plausible falsche Zahlen, Namen, Uhrzeiten oder Verneinungen erfordern eine unabhängige Transkription oder bestätigte Referenz. Die gemeldeten Fehler bleiben darum trotz technischem Abschluss und unauffälligem Guard offene Qualitätsfälle.

### Preview-Befunde vom 18.12.2026

Die vom Nutzer bereitgestellte Abnahme meldet 14/14 technisch erfolgreiche Übersetzungen, 17/17 Aufnahmestarts mit drei bewusst verworfenen Aufnahmen, 13/14 erfolgreiche TTS-Generierungen und 14/14 Originalaufnahmen mit gültiger SHA-256-Prüfsumme. Die Zahlen stammen aus dem Preview-Betrieb auf MacBook Chrome und iPhone Brave. Die Originalarchive wurden in Q3a bislang nicht ausgewertet.

- **MacBook.** Sechs Realtime-Transkriptionen und ein erwarteter Upload-Fallback beim Verbindungsaufbau. 67 bestätigte Pre-Commit-Deltas, ein bestätigtes Pre-Ack-Delta und elf unbestätigt verworfene Deltas. Recorder-/Transportdifferenz beim Start 4–9 ms und beim Stopp 10–20 ms. Commit-Ack 256–265 ms.
- **iPhone.** Sieben Upload-Transkriptionen bei laut Report deaktiviertem Realtime. Ein `speech_failed` bei erhaltener Übersetzung, danach war die Sprachausgabe erfolgreich.

| Preview-Median | MacBook | iPhone |
| --- | ---: | ---: |
| STT abgeschlossen | 822 ms | 2.076 ms |
| Übersetzung sichtbar | 3.127 ms | 3.491 ms |
| Wiedergabebeginn | 5.848 ms | 6.820 ms |

Die Preview-Zeiten vergleichen unterschiedliche Geräte und Pfade. Am 17.12. wurden `fünfzehntausend Schilling` als `tausend Schilling`, der Testdrehbuchsatz `Sitaki sukari kwenye chai yangu.` als `Zitate wegenye cha yangu` und die bestätigte Äußerung `saa nne asubuhi` als `saa tatu asubuhi` berichtet. Am 18.12. wurden 15.000 und 50.000 Schilling auf beiden Geräten korrekt erkannt und übersetzt. Die Aussprachevarianten von `mwambie` bleiben für STT schwierig. Die Ursachen dieser Fälle bleiben offen.

Für Q4 ist `saa nne asubuhi` mit korrekt erkanntem Ausgangstext und der MacBook-Ausgabe „vier Uhr morgens“ ein Übersetzungsfall. Im ostafrikanischen Kiswahili-Zeitkontext bedeutet die Äußerung „zehn Uhr morgens“. Auch das in vier Aufnahmen korrekt erkannte Wort „Achtung“, das drei Übersetzungen ausließen, gehört in den Q4-Pflichtkorpus.

### Abnahmekriterien für Q3a bis Q6

- **Q3a STT-Infrastruktur.** Bestehenden Classic-Export, Consent, Provenienz und Bewertungslogik wiederverwenden. Versionierte unabhängige Referenzen aus Originalen vorbereiten. Upload-Bytes und Realtime-PCM dokumentieren, WER/CER und kritische Fakten getrennt auswerten, technische Fehlschläge und Kosten explizit erfassen. Synthetische Validierung und Dry-Run bleiben kostenfrei. [Q3a-Audit, Testmatrix und CLI](AP-02-Q3a-STT-BENCHMARK.md)
- **Q3b Modellvergleich.** Der neue Kandidat bewahrte mehr kritische Kiswahili-Fakten. Mini erzielte eine niedrigere deutsche Upload-WER. Ein konkreter ostafrikanischer Zeitwert ging in allen vier Pfaden einer Aufnahme verloren. Die unabhängige Validierung bleibt Voraussetzung für eine Qualitätsfreigabe. [Q3b-Ergebnisse](AP-02-Q3b-STT-RESULTS.md)
- **Q3c Preview.** Upload in einer geschützten Preview anhand Provenienz, Recovery-Grenzen, Discard, Konto-Isolation und TTS prüfen. Technischer Rückfall führt auf Mini. WebRTC behält das dokumentierte Live-Modell. Ein separater kontrollierter RTP-/Commit-Nachweis und eine unabhängige Sprachvalidierung gehen einer späteren Freigabe voraus. [Q3c-Gate](AP-02-Q3c-STT-PREVIEW.md)
- **Q4 Übersetzung.** Eingänge aus bestätigten Referenzen einfrieren und kontrolliert erzeugte STT-Fehler als getrennte Vergleichsgruppe führen. Deutsch und tansanisches Kiswahili in beide Richtungen prüfen. Pflichtfälle sind ostafrikanische Zeitrechnung, vollständige Bedeutungserhaltung, Geldbeträge, Zahlen, Maßeinheiten, Namen, Verneinungen und Auslassungen. Abnahme verlangt pro Kandidat dieselben Texte und eine unabhängige Zweitbewertung strittiger Pflichtfakten.
- **Q5 TTS-Benchmark.** Das vorhandene `scripts/compare-tts-models.mjs` als lokale Benchmarkbasis nutzen. Text, Stimme, Tempo und Format pro Modellvergleich fixieren. Alloy und Marin getrennt auswerten. Tatsächlich erzeugtes TTS-Audio exportierbar machen und getrennt vom Originalaudio halten. Unabhängige menschliche Hörbewertung für Aussprache, Betonung, Verständlichkeit, Natürlichkeit und Vollständigkeit. TTS-Ausfallsicherheit, Fehlerquote, Wiedergabestart und Kosten messen. Consent, Account Isolation und Löschkonzept für TTS-Audio planen.
- **Q6 Sprachqualitäts-Gate.** STT-, Übersetzungs- und TTS-Pflichtkorpora mit eingefrorenen Stichproben, vorab vereinbarten Schwellen je Sprache und unabhängiger Hörbewertung regelmäßig prüfen. Im bestätigten Pflichtkorpus müssen kritische Fälle vollständig bewertet und ohne offene kritische Fehler sein. Tatsächlich erzeugtes TTS-Audio und Originalexport getrennt führen. Session, Turn und STT-/TTS-Attempt zuordnen und Hash, Bytezahl, MIME, Modelle, Stimme und Tempo ins Manifest aufnehmen. Eigene TTS-Einwilligung, kontogebundener Zugriff, kurze Aufbewahrung und explizite Löschung vor Freigabe testen. Produktabnahme deckt TTS-Ausfallsicherheit, Discard, Stop und Kontowechsel auf beiden Browserpfaden ab.

Die AP-02.2–02.6-Pakete behalten Audiokomprimierung, Aufnahmelänge und Payload-Grenzen, TTS-Recovery, UI/UX und integrierte Abnahme. Für AP-02.5 bleiben Sprechtempo- und Stimmenauswahl, konsistentes Hover-/Fokus-/Touch-Feedback, einklappbarer Gesprächsverlauf sowie schneller erreichbare Reports eingeplant.

## Lokale Validierung

Node 22 mit den vorhandenen Projektabhängigkeiten verwenden.

```sh
node --version
git status --short --branch
git diff --check
node scripts/check-migrations.mjs
./node_modules/.bin/tsc --noEmit
npm test
node --test scripts/tts-audio.test.mjs
npm run test:production:unit
OPENAI_API_KEY= \
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-anon-key \
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=ci-placeholder-service-key npm run build
npm run test:sec01
```

SEC-01 benötigt eine lokale Docker- und Supabase-CLI-Umgebung mit Loopback-Zugriff. Bei Sandbox-Blockaden für Docker, lokale Server oder Playwright die vorgesehene automatische Berechtigungsfreigabe nutzen und den lokalen Lauf wiederholen. Der separate `scripts/security-smoke.mjs` benötigt isolierte Testkonten und einen lokalen Entwicklungsserver. Er ruft AI-Coach-POST-Routen auf. Für einen kostenfreien Durchlauf muss die Provideranbindung des Tests isoliert oder gemockt sein. [SEC-01-AUTOMATION.md](SEC-01-AUTOMATION.md) · [CI-RELEASE-GATE.md](CI-RELEASE-GATE.md)

### Browserabnahme mit AP-02.1c

Vorausgesetzt sind Node 22, die vorhandenen Projektabhängigkeiten, Docker Desktop, Supabase CLI und die installierten Playwright-Browser Chromium und WebKit. Der Runner verwendet unter macOS den lokalen Docker-Desktop-Socket. Beim ersten lokalen Start können fehlende öffentliche Supabase-Container-Images geladen werden.

```sh
npm run test:translator:local
```

Der Runner startet Docker Desktop bei Bedarf und wartet bis zu zwei Minuten auf den lokalen Daemon. Er erstellt ein temporäres Supabase-Projekt mit eigenen Ports und lädt das versionierte Bootstrap-Schema und die Migrationen. Die zwei synthetischen Konten entstehen über den verifizierten lokalen Auth-Endpunkt. Next.js startet aus einer temporären Kopie ohne Projekt-`.env.local`. Playwright prüft Chromium und WebKit mit einem Worker ohne Retries. Die zwölf Fälle nutzen die vorhandenen Translator-Mocks und prüfen den Kontowechsel in beiden Engines.

Das Ergebnisverzeichnis steht am Ende der Ausgabe. `summary.json` enthält die bereinigten Ergebnisse je Browser und Testposition. Dieser Runner schaltet Traces aus, damit Login-Requests und Cookies aus den Berichten bleiben. Bei einem regulären Ende werden App und Supabase-Projekt geschlossen und das Arbeitsverzeichnis entfernt. Das Ergebnisverzeichnis und Docker Desktop bleiben verfügbar.

- `PASS` erfordert zwölf bestandene Fälle und erfolgreiches Cleanup. Exitcode 0.
- `FAIL` kennzeichnet gescheiterte Browserfälle. Exitcode 1.
- `BLOCKED` kennzeichnet fehlende Voraussetzungen, unvollständige Tests, übersprungene Fälle oder fehlgeschlagenes Cleanup. Einzelne übersprungene Fälle stehen als `SKIP` im Bericht. Exitcode 2.
- Bei Ctrl+C bricht der Runner die laufenden Prozesse ab und führt das Cleanup aus. Exitcode 130.

Bei einem Portkonflikt meldet der Runner die betroffene Phase. Ein neuer Aufruf verwendet andere freie Ports. Bei fehlgeschlagenem Cleanup stehen Projekt-ID und temporärer Arbeitsordner in der Ausgabe. Im normalen Terminal kann das **angegebene Projekt** gezielt beendet werden:

```sh
DO_NOT_TRACK=1 DOCKER_HOST="unix://$HOME/.docker/run/docker.sock" \
  supabase stop --workdir "<ausgegebenes Arbeitsverzeichnis>" \
  --project-id "<ausgegebene Projekt-ID>" --no-backup
```

Den temporären Arbeitsordner nach erfolgreichem Stop bei Bedarf entfernen. Ergebnisse aus früheren Läufen liegen weiterhin lokal. `test-results/` und `playwright-report/` sind ignoriert. Git verfolgt die bereits eingecheckte `test-results/.last-run.json` weiterhin. Um sie künftig nur lokal zu behalten, bei der nächsten autorisierten Änderung am Index `git rm --cached -- test-results/.last-run.json` ausführen.

Die Orchestrator-Tests lassen sich ohne Docker und Browser mit `node --test scripts/test-translator-local.test.mjs` ausführen.

Für die Geräteabnahme auf MacBook und iPhone in isolierter Umgebung Mikrofonaufbau und Aufnahme verwerfen, direkt erneut aufnehmen, regulär übersetzen und separat die Ausgabe stoppen. Beim Start mit offener Mikrofonfreigabe nach Verwerfen die Freigabe erteilen und den nachfolgenden Start prüfen. Vor kostenpflichtigen Provideraufrufen ist eine Freigabe erforderlich. Für eine spätere Aktivierung von WebKit-Realtime gilt das bestehende Promotion-Gate. [README.md](../README.md#webkit-realtime-promotion-gate)

## Rollback

Die Änderung benötigt keine Datenbankmigration. Solange der Arbeitsbaum ausschließlich die AP-02.1-Änderungen enthält, lässt sich der getrackte Patch sichern, prüfen und lokal zurücknehmen.

```sh
git diff --binary 497bf62 > /tmp/ap-02.1.patch
git apply -R --check /tmp/ap-02.1.patch
git apply -R /tmp/ap-02.1.patch
```

Nach einem späteren Commit lässt sich AP-02.1 mit `git revert <AP-02.1-Commit>` zurücknehmen. Bereits gelöschte Aufnahmen bleiben gelöscht. Ein Stand vor AP-02.1b kann die neuen WebKit-Datensätze erst nach erneuter Aktualisierung als Audio öffnen.
