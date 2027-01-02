# AP-02.Q9c – Integrated Quality, Performance & Release Acceptance

Stand 02.01.2027. Technische Vorbereitung und integrierte Abnahme des Classic Translators. Praktische Abnahme und Release-Freigabe stehen aus.

## Ausgangslage und Integrationsaudit

Der lokale Branch `ap-02/translator-reliability-ux` war sauber und zwei Commits vor seinem Remote: de9a4e3 (MP3-Implementierung), 1066155 (MP3-Bericht), 1311f27 (Zeitintegrität), 6da47d8 (Q9b-Bericht). Keine zusätzliche Architekturentscheidung. Zielprofil bleibt GPT Transcribe Upload DE/SW, GPT-5.6 Terra, Azure Katja/Daudi, MP3 24 kHz/48 kbit/s mono, Tempo 0,9, alternative Stimmen manuell, WAV technisch kontrollierbar, Frankfurt. AUTO/Realtime experimentell. Production benötigt `VERCEL=1`, `VERCEL_ENV=production` und `TRANSLATOR_CLASSIC_RELEASE_ENABLED=true`.

| Prüfpunkt | Integrationsbefund |
|---|---|
| Originaltranskript und Modell | `server/translate.ts` übergibt das Transkript unverändert an das bestehende Gateway, prüft anschließend Zielzeitspannen, gibt den freigegebenen Zieltext zurück. Zeitfakten sind Teil derselben Terra-Anfrage. |
| Normalisierung und Korrektur | `timeIntegrity.ts` erhält Kandidaten für beide Tageshälften, korrigiert nur einen isolierten, eindeutig identifizierten, erneut verifizierten numerischen Zielspan. Reguläre Nicht-Uhrzeit-Übersetzung unverändert; mehrdeutige/mehrfache Zeitwerte werden nicht automatisch korrigiert. |
| Review | `TranslatorView` zeigt Quell- und Zieltext, ermöglicht Übernahme zur manuellen Wiedergabe oder Abbruch mit Recovery. `allowAutomaticSpeech` und die tatsächliche Autoplay-Entscheidung verhindern automatische Synthese bei erkanntem Konflikt. |
| Freigegebener Text | Der Entry verwendet das endgültige API-Ergebnis; die Speech-Anfrage, Cache-Identität (Text/Sprache/Stimme/Tempo/Format/Turn) und Replay arbeiten mit dem Entry. Bei Korrektur/Konflikt entfällt eine womöglich widersprüchliche Essence. |
| Diagnose | Q9b-Status war in der inneren Reportstruktur vorhanden, fehlte aber in der finalen Datenschutzprojektion. Q9c ergänzt die fünf erlaubten Statuswerte, `timeIntegrityCheckMs`, `timeIntegrityDecisionMs`, `time_integrity_review` und Mic-Ready-Zeit. Übernahme/Abbruch sind im technischen Bericht nachvollziehbar. Abbruch wird als nicht erfolgreicher Turn mit technischem Fehlercode erfasst. Keine zusätzliche Inhaltsfreigabe. |
| Aufrufe | Regulär 1 STT + 1 Terra + 1 Azure bei automatischer Wiedergabe. Die deterministische Prüfung erzeugt keine zusätzlichen Anfragen. Bestehende technische Retry-Regeln bleiben wirksam; Replay nutzt Cache, eine explizite neue Stimme/Tempo kann eine neue Synthese auslösen. |

**Systemgrenze:** A – STT: Sollsprache bzw. tatsächlich gesprochene Worte mit Originalaufnahme und erkanntem Quelltranskript vergleichen. Die Zeitprüfung kann ohne unabhängige Referenz nicht feststellen, ob ein bereits falsches Transkript die ursprünglich gesprochene Zahl korrekt wiedergibt. B – Terra: Quelltranskript gegen Übersetzung prüfen, auch Mengen, Preise, Verneinung, Bedingung und Reihenfolge. C – deterministische Prüfung: Kandidaten/Status, Korrektur und Kontext beurteilen; erkannte Widersprüche müssen zur Prüfung führen, nicht erkannte Syntax oder Auslassungen können `ambiguous` ergeben. D – TTS: freigegebenen Zieltext gegen hörbare Ausgabe, Aussprache, Vollständigkeit und Rhythmus vergleichen. Mehrere Ursachen sind möglich. Beim historischen Mango-Fall 800/400 fehlt eine unabhängig geprüfte Originalaufnahme; ein falsches Transkript mit korrekt übersetzter 400 ist ein STT-Befund. Der historische S01-Textbenchmark belegt dagegen einen Übersetzungsfehler der Uhrzeit.

Die Zeitintegrität deckt eine definierte Grammatik ab (Q9b), keine allgemeine Bedeutungsprüfung. Tageszeitgrenzen sind sprachliche Heuristiken. Keine Aussage über sämtliche traditionellen/regionalen Varianten.

## Technische Release-Validierung

| Prüfung | Ergebnis |
|---|---|
| Vitest komplett | 244 Dateien, 1.672/1.672 PASS auf finalem Anwendungscode 4c85846. Vor Q9c-Fix 1.671/1.671 PASS. |
| Chromium / WebKit | Je 7/7, insgesamt 14/14 PASS (Mock-Provider, MP3, Dual Speaker, Konfliktübernahme/-abbruch, technischer JSON-Export ohne Text, Audiofehler und manueller Retry, Cache/Replay, Abbruch, Kontowechsel und Löschung). Erster Lauf vor Q9c-Fix 12/12 PASS. |
| Lokaler QA-Runner | 12/12 Node-Tests PASS. |
| TypeScript | Isolierte vollständige Kopie inkl. Skripten/Fixtures, `tsc --noEmit` PASS. Erster isolierter TSC-Versuch fehlte aufgrund nicht kopierter Skripte/Fixtures; im vollständigen isolierten Aufbau behoben. |
| Produktionsbuild | Next 16.1.1, Node 22.24.0, synthetische Werte, aktivierter Production-Selektor im lokalen Build, 66/66 Seiten PASS. |
| ESLint | Alle seit Q9a.3 geänderten Q9b/Q9c Code-/Testdateien PASS. Branchweite betroffene Dateien: historische `require`-Baseline in `playwright.config.cjs`, unverändert. |
| SEC-01 | 9/9 PASS im isolierten lokalen Supabase-Teststack mit synthetischen Konten. Erster Sandbox-Lauf blockiert (Loopback-Port EPERM), erlaubter Wiederholungslauf erfolgreich; erneut 9/9 PASS auf finalem Anwendungscode 4c85846. |
| Git | `git diff --check 1066155..HEAD` PASS, branchweiter Diff gegen origin/main meldet drei historische Whitespace-Zeilen (Masterplan Markdown-Zeilenumbrüche und Q9a-Bericht). |

Testumfang: reguläre beide Richtungen im Browser und API/Gateway, Zeitnormalisierung, traditionelle korrekte/falsche/multiple/mehrdeutige Formen und isolierte Korrektur in der bestehenden Zeitintegritätssuite, kombinierter gemockter Upload mit erhaltenem Quelltext und genau einem STT-/Terra-Aufruf; Browser-Kontrolle des Konfliktpfads, MP3 und Recovery. Production-Selektor durch Unit-Regressionssuite und isolierten Build geprüft. Keine kostenpflichtige KI-Anfrage und keine Azure-Synthese. Browser verwenden synthetische Stille als MP3-Fixture; daraus ergibt sich keine Hörqualitätsevidenz.

## Geschützte Frankfurt-Preview

**[Geschützte integrierte Classic-MP3-Preview öffnen](https://swahili-flashcards-g9qmwflg4-chriscross-projects-79715c15.vercel.app/translator)**

| Nachweis | Ergebnis am 02.01.2027 |
|---|---|
| Deployment | `dpl_5MjrgaiGDs7HJxgsNLzCZZXtke9H`, Inspect `READY`, Target `preview` (CLI-Liste `target=null` für Preview). |
| Anwendungscode | `4c8584682689b62880b0b5a3d21c5f59b7a0a469`, Branch `ap-02/translator-reliability-ux`, Vercel-Listenmetadaten exakt bestätigt; Deployment aus sauberem temporärem Git-Checkout. |
| Toolchain | Node 22.24.0, Vercel CLI 64.5.0, Remote-Build Next 16.1.1 erfolgreich. Tatsächliche Lambda-Runtime laut Inspect nodejs24.x. |
| Funktionsregion | Inspect für `translator`, `api/translator/translate`, `api/translator/transcribe`, `api/translator/speech` jeweils `deployedTo=[fra1]`. Authentifizierter GET `x-vercel-id` mit `cpt1::fra1` (Ingress/Compute); Buildregion iad1 getrennt. |
| Zugriffsschutz | Anonym `GET /translator` HTTP 302 zur Vercel-SSO; authentifizierter, providerfreier GET mit isoliertem Q7b-Testkonto HTTP 200. |
| Supabase | Client-/Server-URL identisch, Projektref stimmt mit dem separaten Q7b-Testprojekt überein, unterscheidet sich von lokaler Konfiguration. Anmeldung über bestehendes synthetisches Konto erfolgreich. Keine produktiven Datenzugriffe. |
| Preview-Konfiguration | Branchprofil `gpt-transcribe-dual-speaker`; Azure in beiden Sprachen, Germany West Central, Katja/Conrad und Daudi/Rehema. Secretwerte OpenAI, Azure und Service Role maskiert (vorhandene historische isolierte Konfiguration, keine Byte-/Kontingentprüfung maskierter Werte). SSR Dual Speaker true, Directed Realtime false, Remote-Diagnostik false, Production-Aktivierung false, interne Vergleichsseite deaktiviert per Deployment-Overrides. |
| MP3 | SSR zwei unterschiedliche `azure-mp3:` Profile, beide SHA-256-Identitäten exakt passend zu Azure 24 kHz/48 kbit/s mono, Region und den jeweiligen Stimmpaaren. Keine Synthese zur Bestätigung. |
| Zeitintegrität | Commit enthält die gemeinsame serverseitige Prüfung; ausgelieferte JavaScript-Assets enthalten Status, „Uhrzeit prüfen“, Review-Übernahme, Konflikt-/Abbruchcode und neue Timingfelder. Erster Asset-Stringcheck erkannte Unicode-Escapes nicht und suchte gerenderte Buttons im SSR-HTML; anschließend dekodierte Assetprüfung erfolgreich für alle Marker und beide Sprachbuttons. Keine Live-Übersetzungsanfrage für diesen technischen Nachweis. |
| Production | Vor/nach Bereitstellung unverändert `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R`, READY, `eeece0ca90c1deaa5339f2094546950b6774813d`. Kein Merge, keine Production-Umschaltung. |

Der feste Deployment-Link ist für die praktische Abnahme verbindlich. Der ausgelieferte Code und die Konfiguration sind nachgewiesen; die tatsächliche Cloud-Verarbeitung und hörbare End-to-End-Qualität werden erst im freigegebenen iPhone-Test gemessen.

## Christians iPhone-Abnahme – acht Gesprächsturns

Vor Beginn: geschützte Q9c-Preview und isoliertes Testkonto verwenden, Safari, Netzart (WLAN/Mobilfunk), iPhone-Modell/OS, UTC-Zeit und Build erfassen. Ein neues Gespräch, automatische Wiedergabe ein, Standardstimmen und Tempo 0,9. Keine realen privaten Gesprächsinhalte. Erst nach ausdrücklicher Kostenfreigabe. Für ZIP zusätzlich vor Aufnahme die lokale Text-/Audio-Einwilligung aktivieren, falls gewünscht. Unabhängige Sprachreferenzen unten vorab mit Monica oder einer bilingualen Person bestätigen. Alle Kiswahili-Referenzen und die regionalen Tageszeitbezeichnungen sind **vorläufig, noch nicht unabhängig bestätigt**. H = neuer vorab definierter Holdout, historische Bezüge S01/S06 aus Q9a.1. Die Solltranskripte sind identisch mit den gesprochenen Sätzen, Ziffern/ausgeschriebene Zahlen, Interpunktion und semantisch äquivalente STT-Normalisierung sind zulässig.

| Fall / Button | Exakt vorlesen und erwartetes Transkript | Pflichtinformationen und vorläufiger Zieltext | Kritischer Stopbefund |
|---|---|---|---|
| 1, kurz, Deutsch sprechen (S01) | Wir treffen uns um Viertel vor sieben. | Treffen, 06:45 oder 18:45 offen. „Tunakutana saa moja kasoro robo.“ | falsche Stunde, erfundene Tageshälfte, unkontrollierte Konfliktwiedergabe |
| 2, kurz, Kiswahili sprechen (H) | Basi linaondoka saa nane na dakika ishirini na saba mchana. | Bus fährt ab, 14:27. „Der Bus fährt um 14:27 Uhr ab.“ | andere Minute/Stunde, andere Handlung |
| 3, kurz, Deutsch sprechen (H, Mango-Regression) | Die Mangos kosten 800 Schilling, nicht 400. | Mangos, 800 TZS, 400 ausdrücklich verneint. „Maembe yanagharimu shilingi mia nane, si mia nne.“ | 400 als Preis, Negation verloren, Währung/Objekt falsch |
| 4, kurz, Kiswahili sprechen (H, Motor-Regression) | Usiwashe injini ya gari mpaka fundi afike. | Fahrzeugmotor nicht starten, bis Mechaniker eintrifft. „Starte den Motor des Autos nicht, bevor der Mechaniker da ist.“ | Startgebot, Bedingung verloren, anderes Objekt |
| 5, lang, Deutsch sprechen (H) | Wir beginnen erst um 23:50 Uhr mit dem Test. Um 00:10 Uhr schließen wir das Tor, aber lass das Licht an, damit der Wachmann den Eingang sehen kann. | Testbeginn erst 23:50, Tor 00:10 schließen, Licht anlassen, Wachmann sieht Eingang. „Tutaanza majaribio saa sita kasoro dakika kumi usiku tu. Saa sita na dakika kumi usiku tutafunga lango, lakini acha taa ikiwaka ili mlinzi aweze kuona mlango wa kuingilia.“ | verdrehte Zeiten/Reihenfolge, Licht aus, Tor offen, Zweck verloren |
| 6, lang, Kiswahili sprechen (H) | Kesho tutafungua duka saa tano na dakika hamsini asubuhi. Saa sita na dakika kumi mchana tutapokea bidhaa mpya, lakini usilipe kabla hujahesabu masanduku yote. | Morgen Ladenöffnung 11:50, Wareneingang 12:10, nicht zahlen bis alle Kartons gezählt. „Morgen öffnen wir das Geschäft um 11:50 Uhr. Um 12:10 Uhr erhalten wir neue Waren, aber bezahle erst, wenn du alle Kartons gezählt hast.“ | falsche Tageshälfte, Zeiten, Zahlung vor Zählung |
| 7, lang, Deutsch sprechen (H) | Bring bitte zwei Flaschen Wasser und drei Bananen mit. Die Medikamente bleiben bei mir, weil ich sie später brauche. Wenn du keinen Bus findest, ruf mich an, bevor du ein Taxi nimmst. | Zwei Flaschen Wasser, drei Bananen, Medikamente beim Sprecher, späterer Bedarf, wenn kein Bus dann Anruf vor Taxi. „Tafadhali leta chupa mbili za maji na ndizi tatu. Dawa zitabaki kwangu kwa sababu nitazihitaji baadaye. Usipopata basi, nipigie simu kabla ya kuchukua teksi.“ | falsche Mengen, Medikamente bei falscher Person, Reihenfolge oder Bedingung umgekehrt |
| 8, lang, Kiswahili sprechen (H/S06) | Tutakula saa moja na nusu usiku, lakini usinunue samaki leo. Tafadhali leta wali, mboga na chupa mbili za maji kwa sababu watoto watakuja pia. | Essen 19:30, heute keinen Fisch kaufen, Reis, Gemüse, zwei Wasserflaschen, Kinder kommen auch. „Wir essen um 19:30 Uhr abends, aber kaufe heute keinen Fisch. Bring bitte Reis, Gemüse und zwei Flaschen Wasser mit, weil die Kinder auch kommen.“ | Zeit, Fischverbot, Mengen, Grund fehlen; „nachts“ bei 19:30 pragmatisch separat prüfen |

Bei jedem Fall den Text kontrollieren und vollständiges Audio bis Ende anhören. Natürliche gleichbedeutende Varianten sind zulässig. Fall 5: „erst“ muss semantisch erhalten bleiben. Fall 6: Tageszeitgrenze asubuhi/mchana, Fall 8: usiku/abends gezielt bestätigen. Monica kann Kiswahili-Referenzen vorab bestätigen und bei der unabhängigen Auswertung unterstützen. Keine weitere spontane Aufnahme. Die acht regulären Fälle ersetzen das alte RC-Drehbuch für diesen Lauf.

**Stopregel:** Bei erstem kritischem oder schwerem Fehler, erkanntem Konflikt, falscher Autokorrektur, Autoplay trotz Review, unerwartetem Modell/Provider/Region, Audiofehler, Aufnahmeverlust, fehlender Evidenz, Datenschutzproblem, 401/403, 429, 5xx oder Timeout abbrechen; keine weitere Aufnahme, keine manuelle Synthese, kein Retry. Bei Uhrzeitkonflikt die angebotene Übersetzung und Transkript sichern, „Abbrechen (Aufnahme behalten)“ wählen. Bereits automatisch angelaufene technische Retries zählen zur Reserve. Die Originalevidenz erhalten und Befund gezielt prüfen. Keine zusätzliche Synthese für Wiederholung oder Latenzmessung. Nach erfolgreichem Lauf optional Cache-Replay/Stop eines bestehenden Eintrags, ohne Stimme/Tempo zu ändern, getrennt protokollieren.

## Messung und Bewertung

Hauptkennzahl `stopToPlaybackStartedMs` (erstes tatsächlich gestartetes Audio, zusätzlich hörbaren Beginn auf iPhone prüfen). Pro Turn Aufnahme-/Play-Ende, Dauer, Quelltranskript, Zieltext, Zeitstatus, alle Pflichtinfos einzeln, Fehlerursache A–D und Schweregrad, MP3/MIME, Vollständigkeit, Aussprache/Verständlichkeit je 1–5, Natürlichkeit, Rhythmus, Stil, Konfliktverständlichkeit und Übertragungsstabilität erfassen. Kritisch/schwer: jede sinnverändernde Pflichtinformation, unkontrollierte Konfliktwiedergabe oder falsche Korrektur. Gering: bedeutungserhaltende sprachliche Nuance. Unabhängige Reviewer sollen Fall, Sprache, Datum, Einzelnoten und Begründung dokumentieren.

| Phase | Report-Evidenz |
|---|---|
| Mikrofon | `recordClickToMicReadyMs`, `recordClickToRecordingStartedMs` |
| Upload | `audioFinalizationMs`, `translationClientHeadersMs`, `translationAuthMs`, `serverTranscriptionMs`, `serverTranslationTotalMs`, `translationClientDownloadMs`; eigener Upload-Netzzeitwert fehlt, Restzeit ist Mischgröße inkl. Routing/Auth/Serverarbeit |
| STT | `serverTranscriptionMs`, Modell und Fallback |
| Übersetzung | `serverTranslationMs` inkl. lokaler Postprüfung, `translationRequestMs` insgesamt |
| Semantic Integrity | `timeIntegrityCheckMs` Nachprüfung inkl. Quell-/Zielerkennung (Vorbereitung der Quellfakten ist in Terra-Promptvorbereitung enthalten); `timeIntegrityDecisionMs` separat |
| Auth | `translationAuthMs`, `ttsAuthMs` |
| Azure | `ttsProviderResponseReadyMs`, `ttsGenerationMs`, `speechSynthesis`, Format, Stimme |
| Übertragung | `ttsClientHeadersMs`, `ttsClientFirstByteMs`, `ttsClientDownloadTotalMs`, Bytes |
| Playback | `ttsAudioPreparationMs`, `ttsPlayCallToStartedMs`, `stopToPlaybackStartedMs`, `ttsPlaybackCompletedAt` |

Rohwerte beibehalten. Reguläre kurze (1–4) und längere (5–8) getrennt berechnen, Median und P90 Nearest Rank (bei vier Werten P90 = Maximum). Ziel kurz ≤4/≤6 s, lang ≤6/≤9 s. Konflikt-/Nutzerentscheidungs-, manuelle Playback- und Recovery-Zeiten einzeln berichten. Kein blockierter Turn als regulärer Erfolg. Qualität null kritische/schwere Fehler, 100 % Pflichtinformationen, jeweils Aussprache und Verständlichkeit je Sprache Median ≥4/5, 8/8 vollständige MP3-Wiedergaben, 0 ungeprüfte Konflikt-Autoplay, 0 falsche Autokorrekturen. Kleine Stichprobe, keine allgemeine Latenzgarantie.

Vergleichsevidenz: Q8f.5.5 gepaarter Frankfurt-Vergleich 6.606→4.919 ms, unterschiedliche Netz-/STT-/TTS-Bedingungen. RC 30.12.2026 mit Monica 7/7 vollständige WAV-Wiedergaben, kurz 15.337/21.068 ms, lang 35.099/43.745 ms, Konflikt 14.014 ms. Ein Langturn 31.833 ms Download von 1.088.048 Bytes. Q9a.3 berichteter isolierter WAV/MP3-Kurzvergleich 87,4 % weniger Bytes, 71,5 % kürzerer Download und 48,6 % kürzerer Request; MP3 4/4, WAV Langfall failed, letzter WAV-Fall nicht gestartet. Originalreports waren nicht verfügbar. Die isolierte TTS-Messung und E2E-Gesamtmessung sind unterschiedlich, Prozentwerte nicht addieren. [Frankfurt](AP-02-Q8f5.5-PROTECTED-PREVIEW-REGIONAL-PERFORMANCE.md) · [RC-Abnahme](AP-02-RC-ABNAHME-2026-12-30.md) · [MP3](AP-02-Q9a.3-MP3-ARCHITECTURE-RELIABILITY-INTEGRATION.md).

## Kosten und Freigabe

8 STT + 8 Terra + 8 Azure = 24 planmäßige Anfragen, bei Konflikt entsprechend weniger Azure. Keine regulären Wiederholungen. Vorabannahme maximal 30 s pro Aufnahme, 5.120 Input-/2.400 Output-Tokens pro Terra-Anfrage als konservative Kalkulation (längere Summary-fähige Turns). Historisch dokumentierte Tarife STT 0,0045 USD/min, Terra 2/12 USD pro Mio. Input/Output. Nominal bei 8×30 s und 8 Terra-Maximalannahmen etwa 0,33032 USD; Azure F0 erwartet 0 USD bei verfügbarem gemeinsamem Kontingent 500.000 Zeichen/Monat, Größenordnung <2.000 Textzeichen für acht Synthesen. Tatsächliches Monatsrestkontingent und Abrechnung unbekannt. Keine Tarifänderung.

Konservative technische Maximalreserve: pro Turn höchstens ein bestehender Client-Retry des Uploadpfads (bis 16 STT, SDK-STT-Retry 0); Terra SDK bis zwei zusätzliche Versuche je App-Anfrage (bis 48 Terra insgesamt bei zwei App-Anfragen). Kein automatischer zusätzlicher Azure-Retry, höchstens acht geplante Synthesen. Insgesamt maximal 72 Anfragen unter dieser konservativen Annahme, davon 48 Reserve gegenüber 24 regulären. Bei angefangener Aufnahmeminute je STT bis 0,072 USD, Terra 48×0,03904 USD = 1,87392 USD; Summe 1,94592 USD vor Azure bei F0. Diese Token-/Kostenannahmen sind keine technisch erzwungene Dollargrenze, tatsächliche Usage und SDK-Retry-Zahl prüfen. Keine manuellen Retry-Turns in dieser Freigabe. Die 2 USD Gesamtobergrenze ist vorgeschlagen und Christian muss den Testlauf ausdrücklich freigeben. Historische Preise: [Q8a](AP-02-Q8a-STT-CONSOLIDATION.md), [Q9a.1](AP-02-Q9a.1-CONTROLLED-PREVIEW-QUALITY-BENCHMARK.md), [Q5a F0](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md).

## Export und offene Gates

1. Vor dem Start in „Erweiterte Einstellungen“ optional „Text, Mikrofonaufnahme und Sprachausgabe“ aktivieren, nur nach ausdrücklicher Zustimmung. Technische Messung funktioniert auch ohne Inhaltsfreigabe.
2. Nach letztem Fall oder Stop vor neuem Gespräch „Testreport exportieren“ (JSON) wählen und die Datei in Dateien lokal sichern. Technischer Report enthält IDs, Zeiten, Status und technische Metadaten; keine Gesprächsinhalte.
3. Nur bei expliziter separater Zustimmung „Diagnosepaket mit Text und Audio exportieren“ (ZIP) wählen und Download bestätigen. Auf Vollständigkeit sowie eindeutige Turnzuordnung prüfen. Dateien privat an autorisierte Reviewer geben, keine Git-Dateien oder öffentlichen Links. Nach Auswertung lokal löschen und Zustimmung widerrufen.
4. Reviewerbogen mit Referenzbestätigung, je Fall Pflichtinformationen, Fehlerklasse, Aussprache/Verständlichkeit, Natürlichkeit/Rhythmus/Stil und Kommentar separat sichern. Kein zusätzlicher automatischer Upload.

Offen bleiben praktische integrierte iPhone-Performance, unabhängige Bedeutungsqualität, unabhängige Hörqualität, organisatorische Datenschutzfreigabe und tatsächlicher Production-Preflight. Kein Merge nach main oder Production-Aktivierung. Q9c bleibt bis zur praktischen Auswertung offen.

Der geprüfte Anwendungscode ist in `4c85846` gesichert und auf den Feature-Branch gepusht. Die Q9c-Dokumentation folgt als separater Commit; keine erneute Anwendungscodeänderung.
