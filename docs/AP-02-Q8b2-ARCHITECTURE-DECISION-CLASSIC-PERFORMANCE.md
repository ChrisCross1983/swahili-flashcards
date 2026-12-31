# AP-02.Q8b.2 – Architecture Decision & Classic Performance

Stand 28.12.2026, Ausgangscommit `72e45cc`. Dieser Schritt ist eine Entscheidung, ein gezielter Code-/Messwertaudit und eine lokale Verbesserung der Mess- und Cachelogik. Keine neue Modellrunde, externen Provideraufrufe, Deployments oder Produktionsänderungen.

## 1. Verbindliche Architekturentscheidung

| Rolle | Beschluss für den weiterzuentwickelnden Classic-Zielpfad |
|---|---|
| STT DE/SW, Upload und Rescue | GPT Transcribe, explizite Sprachrichtung bevorzugt |
| Textübersetzung | GPT-5.6 Terra mit bestehender Baseline |
| TTS | Azure Speech, Katja DE und Daudi SW, Standardtempo 0,9 für Nutzer ohne gespeicherte Einstellung |
| Preview-Funktionsregion | Frankfurt `fra1` bevorzugt; bestehende isolierte Preview mit Supabase Frankfurt und Azure `germanywestcentral` |
| Realtime | GPT Live Transcribe experimentell, lokaler Q8b-Prototyp erhalten, keine Preview-Aktivierung |
| AUTO | Vorläufig experimentell, explizite Sprecherbuttons empfohlen |

Q8b.1: 4/4 Upload und 4/4 native WebRTC-STT technisch erfolgreich. Deutsch Upload 0 % WER/CER, Realtime 22,2 % WER / 56,0 % CER. Diese hohen Realtime-Werte sind ausschließlich gleichwertige ausgeschriebene Zahlen, Datum und Uhrzeit; beide DE-Wege erhalten die Fakten. Kiswahili Upload 28,6 % WER / 2,9 % CER, Realtime 35,7 % / 4,3 %. Realtime verlor bei Rehema die eindeutige Angabe von vier Bananen; Upload hat weiterhin Satzanfangs-/Wortgrenzenfehler. Dieser kritische Bedeutungsverlust schließt die aktuelle Realtime-Variante als regulären Produktpfad aus. Q8f.3 auf drei menschlichen SW-Aufnahmen zeigte expliziten GPT-Transcribe-WER 8,7 % gegenüber 73,9 % AUTO; Q8f.4 bilingualer Hint 26,1 % mit weiteren kritischen Fehlern. Die explizite Bedienung ist entsprechend der vorliegenden Evidenz die bevorzugte Lösung. Keine allgemeine Sprachfreigabe aus den kleinen Stichproben.

Realtime verarbeitet audioseitig während aller vier Aufnahmen, erreicht Median Stop-to-Final 1.115 ms, benötigt jedoch Setup-Median 2.943 ms (ein Turn 4.799 ms über Produktbudget). Gesamtdauer inkl. Aufnahme 8.963 ms gemessen, gegen rechnerische 6.570 ms Upload (Dauer plus Request). Das ist keine Stop-to-Play-Messung. Regulärer Upload braucht keine Session-/ICE-/Commit-Verwaltung, reduziert Ausfallflächen und bietet zuverlässigen lokalen Audio-Rescue. Listenpreise 0,0045 USD/min Upload, 0,017 USD/min Live (3,78-fach; Q8b.1 gemeldete 19+19 s: ca. 0,006808 USD). Die Werte sind den bereits verifizierten und dokumentierten Modellpreisen aus Q8b.1 entnommen, kein neuer Tarifabruf. Zusätzliche Modelle und Realtime-Transportkomplexität bieten derzeit keinen belegten Qualitäts-/Gesamtzeitvorteil. [Q8b.1-Evidenz](AP-02-Q8b1-REALTIME-QUALITY-PERFORMANCE.md).

Die technische Entscheidung wird im Masterplan bindend für die weitere Classic-Entwicklung festgehalten. Release nach Production, unabhängige Sprachfreigabe, Legacy-Migration und gegebenenfalls QA-Routen bleiben separat zu prüfen; diese Entscheidung ist keine Production-Aktivierung.

### Bewertungsgrundsatz

Vor jedem Modellvergleich werden vergleichbare Eingaben, Referenzen, Messgrenzen, Pflichtinformationen und Teilskalen (0–100) festgelegt. Nach Bestehen der Ausschlussgates: Qualität 50 %, Performance 20 %, Wirtschaftlichkeit 15 %, Zuverlässigkeit 10 %, Wartbarkeit 5 %. Kritische Bedeutungs-, Vollständigkeits-, Audio-/Datenintegritäts- oder Sicherheitsfehler schließen die jeweilige Variante unabhängig vom gewichteten Score aus. Fehlende Evidenz als unbekannt kennzeichnen, keine scheinpräzise Gesamtpunktzahl. WER/CER lexikalisch und manuell bestätigte semantische Äquivalenz getrennt bewerten (z.B. 25.000 versus fünfundzwanzigtausend, 16:20 versus sechzehn Uhr zwanzig). Keine nachträgliche Lockerung historischer Gates.

## 2. Praktische Abnahme Q8f.5.6

Christian bestätigt den kurzen praktischen Test auf der geschützten Q8f.5.6-Preview: Sprachkonflikt erkannt, alternative Richtung gewählt, beide Übersetzungen inhaltlich korrekt, UI/UX grundsätzlich akzeptiert. Stop-Funktion laut Nutzer funktionsfähig. Eine Wiedergabeunterbrechung wurde durch die exportierten Events nicht unabhängig bestätigt; daher Stop als subjektiv/funktional berichtet und lokal gemockt validiert, keine zusätzliche Event-/Audio-Evidenz behaupten. Keine erneute vollständige Sechs-Satz-Abnahme angefordert. Praktische Akzeptanz auf dem damaligen Previewcode `6c9cc11`; Q8b/Q8b.1 und Q8b.2 bleiben lokal.

## 3. Kritischer Pfad und vorhandene Messwerte

| Abschnitt | Evidenz / Codebefund | Bewertung |
|---|---|---|
| Mikrofon/Start | Praktisch erster Start 6.544 → 2.472 ms; Q8f.5.3 Folge-Starts 5–18 ms. `handleStartRecording` nutzt Usergeste und vorbereiteten Audio-Player. | Initialisierung separat, nicht Stop-to-Play; Permission-/Hardware-/Browseranteile unklar. |
| MediaRecorder und Pending Audio | Q8f.5.3 Median 6,5 bzw. 9 ms; `stopRecording`, Persistenz vor Verarbeitung, anschließend einziger Upload. `prepareAudio` nutzt ArrayBuffer/Uint8Array ohne Codec-Konvertierung. | Bewusst seriell bis lokale Originalsicherung erfolgt. Keine relevante vermeidbare Wartezeit. |
| Upload/Netz/Auth | Q8f.5.5 API-Median Translation HTTP fra1 4.710 ms, Server-Pre-Terra 766 ms (inkl. STT/Auth), Rest 2.109 ms (nicht reine Netzzeit). Auth 85/86 ms Translation/TTS gegenüber 455/451 ms iad1; praktische addierte Auth 991→139 ms. | Frankfurt sinnvoll. Beide Endpunkte benötigen eigenständiges `requireUser`/Supabase `getUser`; keine doppelte Auth innerhalb eines Endpunkts. Rest enthält Edge/Netz/Serverstart und Upload. Kein sicherer Anlass Auth abzukürzen. |
| GPT Transcribe | Q8f.5.5 Server-STT fra1 633 ms Median; Q8b.1 direkter Upload-Request 2.554 ms Median inkl. anderer Netzgrenzen. Eine Status-/Provenienzanfrage zusätzlich ist nicht erforderlich. | STT liegt nach Stop und vor Terra auf kritischem Pfad. Keine weiteren Modelle oder Transkriptionen. Die Werte sind keine identischen A/B-Messgrenzen. |
| Terra | Q8f.5.5 fra1 Provider 1.933 ms Median bei vier synthetischen Turns; historische Q8a.1 explizite Eingaben ca. 206–211 Input-Tokens inkl. Prompt, Output 15–26. `buildInterpreterPrompt` nutzt vorbereitete Baseline, `reasoning: none`, 1.200 maximale Output-Tokens für Kurzturns, 2.400 bei Essence; Outputlimit ist kein tatsächlich generierter Umfang. | Vollständiges Transkript vor Translation erforderlich. Auto und lange Essence-Variante sind getrennte Fälle. Keine begründete spekulative Kürzung der Baseline oder Parameter. |
| Azure-Synthese | Q8f.5.5 fra1 324 ms Median / 419 P90; TTS HTTP 2.161 ms Median / 6.745 P90. Azure-Gateway puffert PCM, prüft Größe/Format, erzeugt WAV, Browser empfängt vollständigen Blob. Der bekannte redundante Azure-Diagnose-GET entfällt bei vollständigem Timingheader bereits. | Der Transport-/Response-Rest ist deutlich größer als die Synthese; ein Ausreißer hatte 5.424 ms Download. Kein Nachweis, dass der Ausreißer durch Clientcode verursacht wurde. |
| Playback/Cache | Praktisch Audio-ready bis Play zuvor ca. 13–15 ms. Der Player bereitet Element auf Usergeste vor und nutzt Cache pro Entry, exaktem Text, Ziel, Voice, Speed und Providerprofil. | Playbackstart kein primärer gemessener Engpass. Cache hilft bei Wiederholung; erstmals übersetzte Sätze müssen weiter synthetisiert werden. |

Die praktische Q8f.5.5/5.6-Baseline mit drei gleichen Referenzen verbessert sich 6.606 → 4.919 ms Stop-to-Play (−25,5 %). Mediananteile aus verschiedenen Messgrenzen nicht addieren. Q8b.1 zeigte keinen verlässlichen Gesamtgewinn durch Sessionaufbau. Historische Werte stammen aus vorhandenen Berichten, keine Wiederholung des Benchmarks. Keine Live-Verbesserung durch Q8b.2 belegt.

**Serielle Abhängigkeiten:** Audio bis Transkript, Transkript bis vollständige Übersetzung und Übersetzung bis TTS sind echte Voraussetzungen. Ein Konflikt muss vor TTS entschieden werden; bei alternativer Richtung ist nur der zweite Textrequest notwendig. Pending Audio darf vor Übermittlung nicht verloren gehen. Separate geschützte Endpunkte und Besitzerprüfung bleiben erhalten. Die vorhandene QA-Logik und Diagnoseabfrage werden nicht als notwendige Standard-Provider-Anfragen gezählt. OpenAI nutzt einen gemeinsamen SDK-Client pro Schlüssel/Prozess, Azure nutzt vorhandenes `fetch` mit statischem Endpunkt. Browser-/TLS-Pooling kann stattfinden, Funktionsinstanz-/Verbindungswiederverwendung ist nicht garantiert. Keine zusätzliche Warmup-KI-Anfrage, kein nicht sicherer Auth-Cache.

## 4. Drei priorisierte Optimierungsmöglichkeiten

| Rang | Möglichkeit / Begründung | Aufwand | Risiko Qualität / Sicherheit | Kosten / Entscheidung |
|---|---|---|---|---|
| 1 | TTS-Übertragung und Netzwerkrest: Frankfurt-TTS 2.161 ms HTTP bei 324 ms Synthese, 5,4-s Download-Ausreißer. Potenziell größter variabler Anteil; zunächst getrennte TTFB/Download-/Clientzustände auswerten. Kürzere Audioübertragung oder Streaming erst nach konkretem Nachweis und Integritätsprüfung. | Mittel bis hoch bei Streaming/Formatänderung | Mittel / mittel bei frühem Playback oder unvollständigem Audio | Kein zusätzlicher Provider nötig; keine spekulative Format-/Streaming-Änderung. |
| 2 | Kombinierte bzw. entfallende Netz-Roundtrips im konfliktfreien Standardturn: Frankfurt-Auth und Restzeiten belegen Netzwerkanteile; denkbar später ein strikt authentifizierter zusammengesetzter Pfad, der vor TTS eine klare Richtung, Cache und Consent berücksichtigt. | Mittel bis hoch | Mittel / hoch bei Auth-, API-, Fehler- oder Consent-Änderung | Potenziell ein Roundtrip weniger, unveränderte Providerkosten. Keine Änderung in diesem Schritt; die heutige Auth ist notwendig und bei fra1 bereits deutlich schneller. |
| 3 | Bestehenden Audio-Cache besser nutzen: bei vollem 24-MiB-Cache wurden bisher zuerst eingefügte Einträge eviktiert, selbst nach kürzlichem Replay. Ein Treffer erspart erneut TTS, Auth, Übertragung und Synthesekosten. | Niedrig | Niedrig / niedrig, bestehender Cache-Key/Account-Lebenszyklus unverändert | **Lokal umgesetzt:** Treffer ans Ende der Map verschieben (LRU statt FIFO). Kein Mehrspeicher oder neuer Request. Nutzen nur bei Cache-Eviktionsdruck und Wiederholung, kein behaupteter Erstturn-Gewinn. |

Terra-/STT-Providerzeiten weiter getrennt beobachten, aber ohne nachgewiesenen internen Leerlauf keine Parameter-/Prompt-Optimierung. Für neue reguläre kurze Sätze bleiben 1 und 2 die größten Hypothesen; ihr erwartbarer Nutzen ist derzeit nur eine Größenordnung, kein kausaler Nachweis. Das Risiko für Audiointegrität und Security überwiegt einen ungemessenen Umbau. Die konkrete lokale Codeoptimierung in Rang 3 wird mit einem 24-MiB-Mock und vier Einträgen getestet: A/B/C füllen den Cache, Replay A, Eintrag D eviktiert B, erneutes Replay A benötigt keine Synthese. Insgesamt vier statt ansonsten fünf Mock-Requests bei diesem Zugriffsmuster.

## 5. Messlogik

Rohwert `stopToPlaybackStartedMs` sowie `medianUserPerceivedPostStopLatencyMs` bleiben als tatsächlich erlebte Zeit einschließlich Nutzerentscheidung erhalten. Neue Felder `userDecisionMs`, `systemStopToPlaybackMs`, `systemTranslationRequestMs` ziehen eine dokumentierte, plausible Sprachkonflikt-Entscheidungsdauer ab; Korrekturrequest bleibt Systemzeit. Fehlende/diskrepante Entscheidungsdauer ergibt unbekannte Systemzeit, keine künstliche Null. Neue Stop-to-Play-Systemwerte gelten ausschließlich bei initialem Autoplay mit gemessener Wiedergabestartzeit; manuelle Replays werden nicht als Erstturn-Zeit aufgefüllt. Bestehende noch nicht trennbare Rohstufen bleiben als solche erkennbar. Budgetwarnungen für Stop-to-Play und Transkript→Sichtbarkeit ziehen die konkrete Entscheidung ab; der überlappende Client-Render-Zeitraum wird bei Konflikt explizit als inklusive Entscheidung beschriftet.

`processingKind` klassifiziert normal / recovery / failed. Expliziter geplanter Upload mit `realtime_disabled` ist kein Recovery-Fall. Fehlgeschlagene/alternative Processing-Attempts, diagnostizierte Fehler/Degradationen, andere Fallbacks und erneute Verarbeitung bereits gespeicherter Aufnahmen zählen als Recovery. Der neue Marker `pendingAudioRetry` erfasst letztere. QA-Simulationen bleiben aus natürlichen Gruppen heraus. Der neue technische Summaryblock `classicLatency` enthält separate Median/P90/Anzahl für normale und Recovery-Systemlatenzen, Translation-Systemzeit, Nutzerentscheidung sowie Startdauer frischer/wiederverwendeter/unbekannter Captures und Anzahl fehlender Messungen/fehlgeschlagener Turns. P90 nach Nearest Rank; kleine Stichproben als solche ausweisen. Safe Export enthält nur explizit whitelisted Zahlen und Klassifikationsfelder. Kein Gesprächsinhalt, Schlüssel, Audio oder Hash neu exponiert. Bestehende Rohreportfelder bleiben abwärtskompatibel.

## 6. Validierung und nächste Maßnahme

| Prüfung | Ergebnis |
|---|---|
| Vitest vollständig | 1.525/1.525, 239 Dateien |
| Gezielte Report-/Export-Regressionen | 31/31 |
| Speech-Player-Regression nach Fixture-Typkorrektur | 21/21 |
| TypeScript und relevantes ESLint (nach Fixture-Korrektur) | bestanden |
| Chromium/WebKit, isoliertes Classic-Dual-Speaker-/Azure-Mockprofil | 12/12, kein Skip |
| Git-Diff-/Whitespace-Prüfung | bestanden |
| Neue kostenpflichtige Provideraufrufe | 0 |

Der neue Test-Asset-Mock benötigte für TypeScript das bestehende verpflichtende Feld `ttsGenerationMs`; danach Typprüfung, ESLint und gezielter Speech-Player-Test bestanden. Offline-Regressionen prüfen Rohzeit vs. Systemzeit, Entscheidungskorrektur, geplanten Upload vs. Recovery, fehlende Autoplay-/Entscheidungsdaten, sichere technische Exportprojektion und LRU-Verhalten. Der erneute Browserlauf prüft insbesondere Classic-Upload, Sprachkorrektur, Replay, Kontowechsel, Pending-Audio und Evidenzexport mit leeren Providerkeys und Mockantworten. Lokale Artefakte `/var/folders/d0/fztd444s2zsgt404trd26cz80000gn/T/swahili-translator-results-JCGYne/`. Keine neuen externen Benchmarks. Produktbuild und separate SEC-01-Integration wurden bei dieser reinen Client-/Reportänderung nicht erneut gestartet; bisherige Q8b-Evidenz bleibt historisch dokumentiert. Keine neue Online-Performancebehauptung.

Die jetzt priorisierte Classic-Aufgabe ist eine spätere gezielte Messung normaler kurzer neuer Turns und Wiederholungen mit dem korrigierten Report auf Frankfurt. Keine erneute vollständige manuelle Abnahme des bereits akzeptierten Q8f.5.6-Layouts. Ein vergleichbarer kurzer Test erst nach separater Freigabe der betreffenden neuen Preview/Provider. Ziel Median ≤4 s, P90 ≤6 s bleibt offen. Neue TTS-/API-Architektur nur bei belegter kritischer Pfadverbesserung und vollständigem Sicherheits-/Qualitätsgate. Separate Vokabelimport-Aufgabe bleibt im operativen Backlog. Rollback: Cache-Touch und zusätzliche Reportableitungen separat rücknehmbar, keine Datenmigration, kein Wechsel der Provider-/Preview-Konfiguration.

### Q9a.3 – MP3-Architektur und Reliability (31.12.2026)

Christian lieferte Ray-Auswertung der praktischen iPhone-Abnahme; Originalreports im Workspace nicht gefunden. MP3 4/4, 87,4 % weniger Bytes, 71,5 % kürzerer Download und 48,6 % kürzerer Request über zwei gepaarte Kurzfälle. WAV Langfall failed, Ursache unbekannt, letzter WAV-Fall gemäß Stopregel ausgelassen. MP3 24 kHz/48 kbit/s mono verbindlicher Classic-Zielstandard mit bewusstem WAV-Rollback; Production-Selektor bleibt gesichert. Strukturierte technische Fehlerdiagnostik einschließlich beobachteter Teilbytes und Providerphase, kein automatischer Retry. Vitest 1.610, relevante Browser 8/8, gezieltes ESLint und isolierter Produktionsbuild bestanden. Keine Provideranfragen. Q9b nächste Priorität deterministische Zeitintegrität in beide Richtungen, keine Implementierung hier. Integrierte Abnahme erst nach Q9b. [Bericht](AP-02-Q9a.3-MP3-ARCHITECTURE-RELIABILITY-INTEGRATION.md).
