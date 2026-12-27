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

## 7. Q8f.5.1 – Geschützte gehostete Preview

Stand 27.12.2026. Die Bereitstellung ist abgeschlossen.

- Branch `ap-02/translator-reliability-ux`, vorheriger Remote-Stand `da9b547`. Die bereits lokalen Q7b/Q7c- und Q8a-Commits `4df7b56` und `484d6a3` wurden mitgeführt. Die bisherige Benchmark-Evidenz liegt im Commit `17e584a`. Dual-Speaker-Implementierung und Masterplan/Roadmap liegen im Commit `d33b4b55c4ca1ba80fcb13b0f2e533b115217fa3`.
- Git-Push löste das Preview-Deployment `dpl_72cqu2JnAJimYV8pE5ssVTDGdHt6` aus. Vercel meldete Ready am 27.12.2026. [Feste Deployment-URL](https://swahili-flashcards-c2jyfzaht-chriscross-projects-79715c15.vercel.app/translator) · [Stabiler Branch-Alias](https://swahili-flashcards-git-ap-0-3cfc24-chriscross-projects-79715c15.vercel.app/translator).
- Projekt-Link, Production-Branch `main` und isoliertes Supabase-Testprojekt bestätigt. Die Branch-Preview-URLs der Datenbank stimmen untereinander und mit dem vorhandenen Testkonto überein und unterscheiden sich von Production. Der vorhandene freigegebene lokale Q7B-OpenAI-Schlüssel wurde gegen den tatsächlich lesbaren Production-Schlüssel geprüft und anschließend ausschließlich als sensitiver Branch-Preview-Wert erneut hinterlegt. Der zuvor gespeicherte Preview-Schlüssel war maskiert. Azure-Schlüssel und sonstige Dienstkonfiguration blieben unverändert.
- Verifiziertes Profil `gpt-transcribe-dual-speaker` im Branch-Scope mit `VERCEL=1` und `VERCEL_ENV=preview`. Beide TTS-Sprachen Azure, Region `germanywestcentral`, Katja/Daudi im Standardplatz, Remote-Diagnostik aus. Die konfigurierte Profilaktivierung und die tatsächliche gehostete UI bestätigen den erwarteten Pfad. Der zusätzliche CLI-Versuch, die Umgebung direkt über die fertige Deployment-ID zu exportieren, scheiterte mit `Deployment is in READY state, expected INITIALIZING.` Die CLI konnte die Branch-Variablen vor dem Build erfolgreich prüfen.
- Anonym erreichten alle sechs HEAD-Abfragen auf `/translator`, `/login` und `/api/translator/speech` an beiden Preview-Adressen HTTP 302. Vercel Authentication (`all_except_custom_domains`) und der ursprüngliche Schutzstatus wurden bestätigt.
- Der bestehende Browser-Share-Link führte bei beiden Engines zum Login-Timeout. Der autorisierte CLI-Aufruf `vercel curl` erzeugte für den Zugriff einen temporären Automation-Bypass. Mit der erfolgreich authentifizierten isolierten Supabase-Sitzung wurde die feste Deployment-URL in WebKit und Chromium bei 390 × 844 geprüft. Beide HTTP 200, beide Sprachbuttons sichtbar, AUTO experimentell sichtbar, Tempo 1,0, Standardstimme, keine horizontale Überbreite. Es wurden keine Translator-Provider-Anfragen ausgelöst, auch keine durch die Testblockade verhinderten Anfragen. Der von der CLI erzeugte Bypass wurde anschließend widerrufen. Anzahl der Automation-Bypasses vor/nach der Prüfung 0/0. Keine Schutzkonfiguration gelockert.
- Production-Alias blieb beim Ready-Deployment `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R`, Git `main` unverändert `eeece0ca90c1deaa5339f2094546950b6774813d`. Keine Production-Änderung. Die lokale technische Abnahme aus Abschnitt 4 bleibt gültig.

### Praktische Abnahme auf dem iPhone

1. In Safari [die geschützte Preview öffnen](https://swahili-flashcards-git-ap-0-3cfc24-chriscross-projects-79715c15.vercel.app/translator). Bei Vercel mit dem bereits zugelassenen Vercel-Konto anmelden.
2. Danach in Swady mit dem existierenden synthetischen Preview-Testkonto anmelden. Die Zugangsdaten stehen lokal in der Git-ignorierten Datei `.vercel/q7b-test-login.env`. Bei Bedarf die Datei auf dem Mac im vorhandenen Terminal/Finder öffnen. Keine Zugangsdaten in die Diagnose übernehmen.
3. Standardstimme und Tempo 1,0 einstellen, automatisches Vorlesen einschalten. Nur die sechs Sätze aus Abschnitt 5 in der dort angegebenen Reihenfolge sprechen. Die beiden Buttons abwechseln. Bei kritischem Fehler oder technischer Fehlermeldung den Lauf anhalten und den Stand dokumentieren.
4. Unter dem Gespräch auf **Testreport exportieren** tippen. Die Datei aus Safari/Downloads lokal sichern. Der technische Report ist für die technische Auswertung vorgesehen und enthält keine Gesprächsinhalte.
5. Optional bei ausdrücklicher Zustimmung zur Audioevidenz unter **Erweiterte Einstellungen** die Option für Text, Mikrofonaufnahme und Sprachausgabe aktivieren, bevor die Testaufnahmen starten. Anschließend **Diagnosepaket mit Text und Audio exportieren** wählen und den Dialog bewusst bestätigen. Nur die vorgegebenen Testphrasen verwenden. Das ZIP privat halten und bei Bedarf die lokale Diagnoseevidenz über die vorhandene Löschfunktion entfernen.

### Erwarteter Request- und Kostenplan

Bei sechs kurzen expliziten Turns ohne technische Erholung jeweils ein GPT-Transcribe-Upload mit `languages:["de"]` beziehungsweise `["sw"]`, eine Terra-Übersetzung und eine Azure-TTS-Generierung mit der jeweiligen Zielsprache. AUTO, Live/WebRTC, zusätzliche Hörproben und weitere Benchmark-Anfragen sind nicht Bestandteil der sechs Testfälle. Der vorhandene Realtime-Pfad bleibt für AUTO erreichbar. Der direkte Upload und ein gegebenenfalls erneut verarbeiteter Pending-Audio-Turn behalten die explizite Richtung.

| Komponente | Planung | Schätzung USD |
|---|---|---:|
| GPT Transcribe | 6 × 10 s Audio, 0,0045 USD/Minute | 0,00450 |
| GPT-5.6 Terra | 6 × ca. 350 Input- und 80 Output-Tokens, 2/12 USD je Mio. | 0,00996 |
| Azure TTS | 6 kurze Zieltexte, grob unter 1.000 Zeichen, F0 | 0,00 bei verfügbarem Freikontingent |
| Summe | 18 Provideranfragen im fehlerfreien Verlauf | ca. 0,01446 |

Die alten Q8a.1-Messwerte mit 38 Audiosekunden und 2.196 Input-/227 Output-Tokens für acht kurze Turns stützen die Größenordnung. Eine konservative Planreserve nach Q8a.1 mit sechs vollen Audiominuten, 5.120 Input- und 1.200 Output-Tokens je Terra-Aufruf beträgt 0,17484 USD einschließlich F0-TTS. Die normale interaktive Preview besitzt technische Request- und Recovery-Grenzen, jedoch keinen globalen Dollar-Hardcap. Bei Fehlern stoppen und keine Testserien wiederholen. Azure-F0 wurde vom Ressourceninhaber in Q8f.2 bestätigt. Restkontingent wurde nicht erneut geprüft. [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe) · [Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra) · [Azure Speech](https://azure.microsoft.com/en-us/pricing/details/speech/).

Kostenpflichtige Aufrufe während Bereitstellung und Verifikation: **0**. Die tatsächliche Sprachqualität, TTS-Verständlichkeit und iPhone-Mikrofonbedienung bleiben Gegenstand der praktischen Abnahme. Keine allgemeine Produktionsfreigabe.

### Rollback

Den Branch-Wert `TRANSLATOR_STT_PREVIEW_PROFILE` auf `gpt-transcribe-upload-consolidated` zurückstellen und ausschließlich den Preview-Branch neu bauen, wenn nur die Dual-Speaker-Bedienung zurückgenommen werden soll. Alternativ kann der vorherige geschützte Stand `dpl_2TXbCXuwPgF7WVznne8ChU1hc2JJ` als historischer Referenz- und Rückfallstand verwendet werden, dessen ältere Modellkonfiguration separat zu berücksichtigen ist. Die Production-Zuordnung bleibt unverändert.

## 8. Q8f.5.1 praktische Abnahme und Q8f.5.2 Recovery

Die anschließende iPhone-Abnahme umfasste sieben Aufnahmeversuche: 7/7 technisch erfolgreich, 7/7 mit passender vom Provider gemeldeter Sprache, sechs von sieben beim ersten Versuch inhaltlich korrekt. Alle sechs unterschiedlichen Testsätze lagen bei einer Wiederholung korrekt vor. Es gab 7/7 Originalaufnahmen, 8/8 erzeugte TTS-Dateien und 10/10 vollständig zugeordnete Browserwiedergaben. Kein dokumentierter technischer Fehler und kein gemessenes Mikrofon-Clipping. Alle sieben Aufnahmen verwendeten den gewählten Uploadpfad; `fallbackReason: realtime_disabled` war kein Realtime-Ausfall. Katja und Daudi wurden als verständlich bewertet, Tempo 0,9 als angenehmer als 1,0. Der gemessene Stop-zu-Wiedergabestart-Median war 6.811 ms, Report-P90 10.192 ms.

Der erste semantische Fehler bei `Naomba uniletee chupa tatu za maji kesho, si leo.` entstand in STT (`... kesho asubuhi`). Terra übersetzte das vorhandene Transkript entsprechend zu „morgen früh“. Der spätere Versuch lieferte `si leo` korrekt und Terra übersetzte „nicht heute“. Der Fall bleibt als gezielte STT-Regression in [Q8f.5.2](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md) dokumentiert. Es gibt keine automatische Umformulierung.

Q8f.5.2 verbessert lokal die direkte Bedienung: Blau für Deutsch, Grün für Kiswahili, jeweils mit ausreichendem Weißkontrast, Flagge, Mikrofon, eindeutiger Sprache und Handlungsaufforderung. AUTO bleibt nachrangig. Bei 200 % Schriftgröße stapeln sich die Buttons, ohne Sprachwörter abzuschneiden. Das Preview-Standardtempo beträgt 0,9; bereits gespeicherte individuelle Werte werden nicht überschrieben. Die Umsetzung ist in lokalem Commit `a5ea7a8` gesichert.

Der TTS-Azure-Pfad erhält sichere Timingheader für Servervorlauf, Providerantwort, Serverbereitstellung und Audioformatierung. Mit diesen vollständigen Headern entfällt die zusätzliche authentifizierte Diagnose-GET-Anfrage. Sie wurde asynchron für Diagnosewerte gestartet und war nicht als vorgelagerte Wartebedingung für die Wiedergabe bestätigt. Daher wird keine bestimmte Millisekundeneinsparung behauptet. Der OpenAI-TTS-Pfad behält seinen bisherigen Diagnoseweg. Reportrevision 5.2.8 unterscheidet tatsächliches TTS-Modell/Provider von Konfiguration und schützt die ursprüngliche automatische Wiedergabemessung vor späteren Wiederholungen und Tempoänderungen.

Die Q8f.5.2-Validierung bestand Vitest 1.508/1.508, TypeScript, relevantes ESLint, isolierten Produktionsbuild mit Platzhalterdiensten, Chromium/WebKit 12/12 und SEC-01 9/9. Responsive Screenshots einschließlich Processing und Fehler/Wiederholung liegen lokal unter `/var/folders/d0/fztd444s2zsgt404trd26cz80000gn/T/swahili-translator-results-TEaspN/` und sind nicht committet. Es gab keine Provideraufrufe, Production-Änderungen, Pushes oder Deployments.

Die gemessene Baseline liegt weiterhin oberhalb des kurzfristigen Ziels ≤4 s Median/≤6 s P90. Die Azure-Diagnoseabfrage war nicht als direkter Wiedergabeblocker nachgewiesen. Neuer Onlinegewinn, Vercel-Funktionsregion und restliche TTS-Transportzeit sind daher offen. Nächster Schritt ist ein kurzer, geschützter Preview-Lauf mit den sechs Sätzen aus Abschnitt 5; technische Zeiten, Transkript, Übersetzung und TTS getrennt beurteilen. Die vollständige Analyse, Checkliste und das Drehbuch stehen im [Q8f.5.2-Bericht](AP-02-Q8f5.2-RESPONSIVE-UX-PERFORMANCE.md).
