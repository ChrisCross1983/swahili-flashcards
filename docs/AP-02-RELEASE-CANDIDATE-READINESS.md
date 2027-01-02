# AP-02 – Release Candidate & Final Readiness Audit

Stand 30.12.2026, aktualisiert durch Final Privacy & Release Candidate. **Finaler Release Candidate in geschützter Frankfurt-Preview READY. Production-Freigabe offen.** Die datenschutztechnischen Maßnahmen und der Production-Selektor sind im vollständigen finalen Entwicklungsstand enthalten; der Production-Selektor ist weiterhin nicht gesetzt. Aktueller Deploymentnachweis in Abschnitt 8. Keine neuen Funktionen oder Modelloptimierungen.

## 1. Festgeschriebener Stand und Zielarchitektur

| Gegenstand | Verbindlicher RC |
| --- | --- |
| Implementierungscommit | `4b4afe7ed593d26a722d3b8e38285d34dd50c4ce` – fix: minimize translator storage and expire recovery audio after 24 hours (enthält c336785 und vorherigen RC 1ab9cb4) |
| Branch | `ap-02/translator-reliability-ux`; Q8b.2, Q8f.6/6.1 und Q8f.7 gemeinsam enthalten |
| Preview | `dpl_5KL6NwX6WtkWHDpMwkjFsiza7qde`, READY, `target=preview`, `fra1` |
| STT | `gpt-transcribe`, Classic-Upload mit genau einem expliziten Hinweis DE oder SW. Kein Legacy-Fallback im gewählten Profil. Experimentelles AUTO mit bilingualem Hinweis und Q8f.7-Review. |
| Übersetzung | `gpt-5.6-terra`, unveränderte Baseline, feste Richtung bei expliziter Wahl |
| TTS | Azure Speech Standard Neural `germanywestcentral`; Katja DE, Daudi SW, bewusst wählbare Alternativen Conrad/Rehema. Standardtempo 0,9; gespeicherte individuelle Einstellung gilt weiterhin. |
| Bedienung | Explizite Deutsch-/Kiswahili-Buttons regulärer Standard; AUTO sichtbar experimentell und außerhalb des regulären Qualitätsgates. |
| Realtime / QA | Regulärer Classic-Realtime-Pfad deaktiviert. Gerichtetes Realtime-Experiment deaktiviert. Interne QA und Remote-Diagnostik in RC deaktiviert. Vorhandener separater Live-Beta-Pfad nicht Teil des Classic-Freigabegates. |

**[Geschützte RC-Preview öffnen](https://swahili-flashcards-26adjh5kg-chriscross-projects-79715c15.vercel.app/translator)** · [Import](https://swahili-flashcards-26adjh5kg-chriscross-projects-79715c15.vercel.app/import).

### Historischer RC 1ab9cb4 – Deployment-Reproduzierbarkeit und Schutz

Der Ausgangsstand `97f485c` enthielt die bestätigte Q8f.6.1-Dokumentation; sämtliche lokalen Q8f.7-Änderungen wurden zusammen als `1ab9cb4` eingecheckt. Bereitstellung aus sauberem temporärem Git-Checkout desselben Commits. Vercel-Dry-Run wies 789 versionierte Uploadpfade und 0 unversionierte Dateien aus. Der Feature-Branch wurde nicht gepusht; so entstand ausschließlich die beauftragte deploymentbezogene Frankfurt-Preview, ohne zusätzliches Git-Trigger-Deployment. REST-Metadaten bestätigen exakte Git-SHA, Branch und Region, Vercel Inspect READY und Preview. Die folgenden RC-Schalter wurden pro Deployment bei Build und Runtime explizit auf false gesetzt, ohne projektweite Einstellungen oder Production zu ändern:

- `NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED=false`
- `NEXT_PUBLIC_CLASSIC_REALTIME_WEBKIT_ENABLED=false`
- `NEXT_PUBLIC_TRANSLATOR_INTERNAL_QA_ENABLED=false`

Das vorhandene branchgebundene Profil `TRANSLATOR_STT_PREVIEW_PROFILE=gpt-transcribe-dual-speaker` und die Azure-Preview-Variablen stimmen mit Q8f.6.1 überein. Region als Vercel-Deploymentoverride `fra1`. Funktionsmetadaten für Importseite, Translatorseite, Import-Preview/Commit/Review, Translate/Speech und Live-V2-Session bestätigen Frankfurt. Authentifizierte dynamische HTTP-Antworten für Translator, Import und Importvorschau melden `fra1`, während statische Dateien separat über CDN ausgeliefert werden.

Anonymer GET /translator lieferte vor und nach den Prüfungen HTTP 302 zu `vercel.com/sso-api`. Die Projektmetadaten zeigen aktiven SSO-Schutz und einen bereits am 28.12.2026 bestehenden Automation-Bypass; dieser war vor dem RC vorhanden und wurde nicht verändert. Ein automatisierter Zugriff erfolgt nur unter eigener Vercel-Autorisierung und mit dem isolierten App-Konto.

Preview-Client/Server-Supabase-URLs gehören zum bereits bestätigten Testprojekt, sind von Production verschieden und verwenden unterschiedliche öffentliche Anon-Keys. Der Login gelang genau am Testprojekt. Die geheimen `OPENAI_API_KEY`, `AZURE_SPEECH_KEY`, `SUPABASE_SERVICE_ROLE_KEY` sind als Feature-Branch-Preview-Secrets vorhanden und in den Deployment-Metadaten aufgeführt. Vercel maskiert deren Werte; eine exakte Bytegleichheitsprüfung mit Production ist unmöglich. Kein neuer KI-Aufruf und keine Prüfung der Provider-Quota durch API.

Providerfreier authentifizierter GET /translator lieferte HTTP 200 und tatsächlich serverseitig `dualSpeaker=true`, `directedRealtime=false`, für beide Sprachen Azure `azure-speech-standard-neural`. Die übertragenen Cache-Profil-Hashes passen exakt zur geprüften Region/Format-/Stimmkonfiguration. GPT Transcribe und Terra sind durch bereitgestellte Code-Policy und Branchkonfiguration belegt, ohne Live-Modellaufruf. Der Importseitenaufruf sowie eine reine synthetische Dreier-Importvorschau bestätigten 3/3 korrekt orientierte Datenpaare, ohne Inserts.

Production vor/nach: `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R`, READY. Lokaler main, origin/main und GitHub-Remote-main blieben `eeece0ca90c1deaa5339f2094546950b6774813d`. Remote-Feature-Branch blieb `6c9cc11`. Kein Merge, kein Production-Deployment, keine Änderungen an Produktionsdaten oder -variablen.

### Historischer RC 1ab9cb4 – Client-Bundle und Sicherheitstest

- Tatsächliche RC-Translator-/Importseiten: 16 verlinkte JavaScript-Assets (1.278.433 Bytes) authentifiziert heruntergeladen. Keine Treffer für private OpenAI-/Supabase-Secret-Key-Muster, Service-Role-JWTs oder fünf bekannte serverseitige, nicht maskierte Vergleichswerte. Die öffentliche Supabase-URL und der öffentliche Anon-Key gehören absichtlich in den Browser; sie erteilen keine Service-Role-Rechte.
- Separater vollständiger, isolierter Build des exakten RC-Codes mit gleichartigen Preview-Flags, Dummy-Backend und eindeutigen **künstlichen** serverseitigen Prüfwerten für OpenAI, Azure und Supabase-Service-Role: 103 statische Dateien (2.051.441 Bytes), null private Prüfwerttreffer. Der öffentliche Anon-Prüfwert war erwartungsgemäß in vier Dateien vorhanden. Build 66/66; keine geheimen Preview-Providerwerte ausgelesen. Die Kombination belegt die geprüfte Client-Auslieferung und lokale vollständige Build-Trennung; ein exakter Vergleich maskierter Preview-Secretbytes oder eine Behauptung, jedes gehostete Asset der gesamten App gescannt zu haben, wäre unbelegt.
- Aktueller **SEC-01 9/9 PASS** auf RC-Code in einem getrennten temporären lokalen Supabase-Stack mit synthetischen Konten: anonyme 401, eigene Bild-/Audio-Signierung, no-store, Gegenkonto-Sperre, gemischte Anfrage/Quarantäne, fremde Pfade/Storage-Zugriff. Keine Produktionsdaten. Die bisherigen SEC-01-Rollout-Nachweise bleiben als historische Evidenz getrennt.
- Keine vollständige Wiederholung der 1.557 Vitest- und 12 Browserfälle in diesem Audit: Der RC-Commit sichert exakt den bereits lokal geprüften Q8f.7-Code. Der erneute Vercel-Build, isolierte Sentinel-Build, SEC-01 und lesende RC-Smokes sind die neuen technischen Prüfungen. Ein erster Bundle-Check musste korrigiert werden, da statische CDN-Antworten keinen Lambda-Regionsheader tragen; alle 16 Assets bestanden danach.

## 2. Release-Readiness-Matrix

**GRÜN** bedeutet im genannten Scope nachgewiesen. **GELB** kennzeichnet einen offenen praktischen oder unabhängigen Nachweis. **ROT** kennzeichnet einen konkreten Releaseblocker. Eine zwingende gelbe Teilanforderung muss vor Freigabe grün werden. Grün bei technischen Regressionen ist keine sprachliche oder rechtliche Freigabe.

| Bereich | Status | Vorhandener Nachweis / noch erforderlicher Nachweis |
| --- | --- | --- |
| Git/Build/geschützte Preview | GRÜN | Exakte SHA 4b4afe7, READY, fra1 tatsächlich, SSO 302, isolierte Anmeldung und Konfigurationsmetadaten in Abschnitt 8. Historischer RC-Nachweis separat. |
| Reguläres Modell-/Stimmrouting im RC | GRÜN | Code und Branchprofil GPT Transcribe/Terra; im finalen RC servergerenderte Azure-Modelle und Stimmhashes passend zu Katja/Daudi. Keine neue Live-Sprachqualität behauptet. |
| STT und Bedeutungsgenauigkeit | ROT | Q8f.2/.3/.4/8b.1 belegen kritische akustische Zeit-/Mengen-/Negationsfehler in AUTO/Realtime und Restfehler auch explizit. Explizite GPT-SW-Referenzen 2/3 exakt, WER 8,7 % in kleiner Stichprobe. Praktische explizite Q8f.5.4/5.6-Fälle positiv. Neuen integrierten bestätigten Satzsatz mit null kritischen/schweren Fehlern abnehmen. |
| Terra-Übersetzungsqualität | ROT | Q4b explorativ, je sechs kritische Fälle Baseline/A; A/B-Kandidaten abgelehnt, unveränderte Baseline. Q8f.5.6 praktische reguläre Fälle 4/4 korrekt nach Nutzermeldung. Pflichtinformation, Uhrzeit, Negation, Mengen und Personenzuordnung auf aktueller RC-Ausgabe unabhängig bewerten. |
| Azure-TTS technisch | GRÜN | Q5/Q7/Q8f.5.5/5.6 WAV-/Playbacks, bestätigte Profile im RC. Aktuelles Verhalten mit Stopp/Cache offline gemockt. |
| Azure-Hörqualität Katja/Daudi | GELB, zwingend | Christian bevorzugte Daudi/Katja, 0,9 akzeptiert, bisher nur explorative Hörergebnisse. Daudi Rhythmus 3,5/5 auf Entwicklungssplit, absolute Bestätigungsschwelle 4. Zwei unabhängige Hörreviews mit festem Profil an den sechs neuen integrierten Zielaudios (drei pro Sprache). Aussprache/Verständlichkeit und sprachliche Korrektheit zwingend, Natürlichkeit/Rhythmus ergänzende Bewertungen; historischer Q5-Modellvergleich bleibt unvollständig. |
| Sprachkonfliktbehandlung | GRÜN technisch / GELB praktisch | Expliziter Q8f.5.6-Konflikt laut Christian behoben; Q8f.7 12/12 Offlinebrowser inklusive AUTO-Review, Terra-Unknown, keine automatische TTS nach Review. Ein neuer bewusst falscher Sprachbutton-Turn auf RC praktisch prüfen. Keine akustische Reparatur durch Richtung allein. |
| Aufnahme, Abbruch, Stopp, Wiedergabe | GRÜN technisch / GELB praktisch | Q8f.7 12/12 Chromium/WebKit, Pending Audio und Schutz vor verspäteten Antworten; Q8f.5.6 Stop subjektiv positiv, kein unabhängiger Eventbeleg für die konkrete Unterbrechung. RC-Stop/Replay auf Gerät abnehmen. |
| Audio Rescue / Wiederholung | GRÜN technisch | Bestehender Upload-/Pending-Audio-Retry und kontrollierte Recovery, Q8f.7 Mocks und Single-Upload-Test. Realtime-Rescue bleibt getrennt; neues AUTO keine automatische Doppeltranskription. Optional keine Live-Fehler induzieren, aktuelle technische Nachweise ausreichend für Fehlermock. |
| Cache und Performance-Messung | GRÜN technisch / GELB praktisch | Q8b.2 LRU-Test und getrennte System-/Nutzer-/Recovery-Zeiten; echter neuer RC-Stop-to-Play-Median/P90 noch offen. Vorab getrennte Ziele: kurze Turns ≤4 s Median/≤6 s P90, längere Turns ≤6 s/≤9 s, Konflikt-/Recovery-/Nutzerzeiten separat. Historische gepaarte Frankfurt-Verbesserung 6.606 → 4.919 ms; neue Ziele noch nicht nachgewiesen. |
| Vokabelimport | GRÜN | Q8f.6.1 vier gehostete 204er-Vorschauen 204/204, drei markierte Karten samt Progress geschrieben/zurückgelesen/bereinigt. Christian praktische 157 importierbar, 0 Duplikate, 0 zu prüfen, keine weiteren Probleme. Vorschauabnahme keine unabhängige Prüfung oder Speicherung aller 157 Paare. Aktueller RC 3/3 lesender Smoke. |
| Browserkompatibilität | GRÜN technisch / GELB praktisch | 1.557/1.557 Vitest und 12/12 Chromium/WebKit auf exakt enthaltenem Q8f.7-Code (synthetische Medien-/Provider-Mocks). Aktuelles Endgerät, Safari-Mikrofon und reale Hörqualität per integriertem Test nachweisen. |
| Kontotrennung und Zugriffsschutz | GRÜN technisch | Q6b.1/Q6b.2 konto-/revisionsgebundene Browserdaten, Accountwechsel und Auth; aktueller SEC-01 9/9, SSO, Testkonto, isolierter Preview-Bestand. Keine neue Production-Kontenprüfung. |
| Client-Secrets | GRÜN geprüft | 16 real ausgelieferte Chunks und kompletter isolierter Build mit künstlichen Serverprüfwerten ohne Treffer. Öffentlicher Anon-Key erwartungsgemäß sichtbar. Maskierte Preview-Secrets sind nicht bytevergleichbar; tatsächlicher Deployment-Scope geprüft. |
| Diagnoseexport/Widerruf | GRÜN technisch / GELB für reale Nutzung | Q6b.1/Q6b.2 Allowlist, Opt-in, Widerruf, Generationstrennung, Lösch-/Late-Write-Mocks und Q8f.7 sicherer Entscheidungscode. RC Remote-Diagnostik aus. Nutzerinformation und verbindliche Umgangsregeln für heruntergeladene ZIPs/Weitergabe offen. |
| Datenschutz und Aufbewahrung | ROT | Technische Maßnahmen GRÜN lokal validiert und in finaler Preview bereitgestellt (store:false, 24h Pending-Audio-TTL); organisatorisches Gate ROT: keine dokumentierte Freigabe konkreter Production-Providerprojekte/Verträge/Retention/Löschverfahren inklusive Browsergrenzen. Tatsächliche Supabase-Regionen und Preview-Profile lesend nachgewiesen. [Entscheidungsblatt](AP-02-RC-DATENSCHUTZ.md). |
| Provider-Kosten | GELB, zwingend | Historische begrenzte Benchmarks und aktuelle öffentliche Tarife nachvollziehbar. Preview-F0 früher vom Nutzer bestätigt, aktuelle Restquota/Abrechnung/Production-Tarif nicht nachgewiesen. Vor Live-/Production-Freigabe prüfen. Kein neuer Modellaufruf. |
| Production-Aktivierung (Code) | GRÜN lokal / GELB zwingend für Deployment | Expliziter Production-Selektor, GPT-Transcribe ohne Legacy-Fallback, Azure fest, Experimente serverseitig gesperrt und Build-Flags ausgeschaltet. 235 gezielte Tests und vollständiger lokaler Production-Sentinel-Build bestanden; tatsächlicher Production-Preflight, exakte Release-SHA und fra1-Runtime noch offen. |
| Modell-Lifecycle und Rollback | GELB zwingend | Altes Profil bleibt bei abgeschaltetem Selektor erhalten; Legacy-STT-Abschaltung 26.02.2027 begrenzt dessen Nutzbarkeit. Vor Release stabilen Deploymentpointer sichern, nach Altmodell-Ende unterstützten Rückfallstand bzw. Funktionssperre vorsehen. |
| Production-Smoke / tatsächliche Umschaltung | GELB, zwingend | Heute nur Plan, Production und main unverändert. Nach separater Freigabe durchführen. |

### Aktualisierung: Provider-Dashboard-Evidenz und gezielter Browsernachweis (30.12.2026)

Die Matrix oben beschreibt den dokumentierten RC-Auditstand. Folgende neuen, enger abgegrenzten Evidenzen ändern einzelne Unterpunkte, schließen aber die organisatorischen Datenschutz- oder sprachlichen Freigabegates nicht:

| Bereich | Aktueller Status | Evidenz und offene Grenze |
| --- | --- | --- |
| OpenAI-Projekt-/Sharing-Konfiguration | GELB, Dashboardstand von Christian bestätigt | Screenshot/Nutzerangabe: Default-Projekt ist das bisherige Production-Projekt; separates Testing-&-Preview-Projekt; beide Global Residency/Standard tier; Feedback-, Evaluation/Fine-Tuning- und Input/Output-Sharing deaktiviert; API Call Logging je Aufruf an, Audit Logging aus. Projektlimits und Enforcement nutzerbestätigt abgeschlossen (Production 10 USD, Testing & Preview 5 USD, Warnungen 80/100 %; Stop-Warnmeldung angezeigt). Organisationslimit 15 USD und Warnungen bestätigt, org-level Enforcement nicht ausdrücklich bestätigt. Global ist keine EU-Residency. Projektumbenennung nicht bestätigt. `store:false` ist codeverifiziert und keine ZDR-Zusage. |
| Azure-Ressource und F0-Metrik | GELB, Dashboardstand von Christian bestätigt | `swady-speech`, SpeechServices, Germany West Central, aktiv, F0; ca. 5.370/500.000 Synthesized Characters (1,074 %, rechnerisch rund 494.630 Rest). Keine unabhängige Abrechnungsbestätigung; Vertrag/Metadatenretention offen. |
| Privacy/vertragliche Freigabe | ROT | Provider-Dashboardwerte ersetzen keine DPA-/Vertrags-, Aufbewahrungs-, Transfer-, Lösch- und Verantwortlichkeitsentscheidung. Konkrete Restliste siehe Datenschutz-Entscheidungsblatt. |
| Browser-Layouttest | GRÜN, nur fokussierter Nachweis | Bestehender Fall `translator controls fit at mobile and desktop widths` mit 47,5-px-Grenze: Chromium PASS und WebKit PASS. Der lokale Runnerstatus lautet BLOCKED, weil zehn nicht angeforderte Tests ausgefiltert wurden; daher weder Gesamtsuite 12/12 noch neue Vollabnahme. Der vorherige 11/12-Lauf bleibt historisch unverändert dokumentiert. |
| Qualität / Hörbewertung | ROT | Die sieben vollständigen DE/SW-Referenzen und Bewertungsbögen sind im zentralen Abnahmedrehbuch. Zweisprachige Vorabbestätigung sowie zwei unabhängige Ergebnisreviews fehlen; keine Provideranfragen in dieser Aktualisierung. |

**Verbleibende Pflichtschritte:** Vorab die sieben Quellen/Zielvorschläge zweisprachig bestätigen, danach die genehmigte integrierte iPhone-Abnahme (22 geplante Requests, 67 maximale Retry-Grenze, 2 USD Budget) samt unabhängiger getrennt bewerteter Hör-/Sprachprüfung durchführen; die konkrete Anbieter-/Hosting-Aufbewahrung, Vertragslage, Nutzerinformation und verantwortliche Freigabe dokumentieren; anschließend erst den gezielten Production-Preflight und Production-Smoke nach separat freigegebenem Go durchführen. Kein AUTO-Gate für den expliziten Release.

### Abnahme 30.12.2026 und Q9a (aktuell maßgeblich)

| Bereich | Stand | Nachweis / offenes Pflichtgate |
| --- | --- | --- |
| Regulärer Ablauf / Konflikt | GRÜN praktisch | 7/7 technische Turns und vollständige automatische Wiedergaben, Richtungskorrektur erfolgreich; 0 Aufnahmefehler/Abbrüche. Aktiver Stopp praktisch GELB. |
| STT / Bedeutung | ROT | Mango 800 erwartet, Transkript 400, Terra folgt Transkript; tatsächlich Gesprochenes unabhängig abhören. |
| Terra | ROT | Kritischer traditioneller Zeitfehler (9:45 → 8:45), Fahrzeug-Verbot sprachlich prüfen. Q9a ergänzt allgemeine Promptregeln lokal; kein neuer Modellnachweis. |
| Azure Hörqualität | GELB zwingend | Monica laut Christian 5/5 für Übersetzung/Aussprache/Verständlichkeit/Natürlichkeit, Tempo ausgezeichnet; unabhängiger zweiter Review und Einzelfallprüfung fehlen. MP3-Hörqualität separat prüfen. |
| Performance | ROT | Kurz Median/P90 15.337/21.068 ms, lang 35.099/43.745 ms, Konflikt 14.014 ms, Gates verfehlt. MP3-Kandidat lokal; keine gemessene neue Netzperformance. |
| Audioformat / Cache / Export | GRÜN technisch lokal | Direkte Azure MP3-Ausgabe Preview-Profil, WAV Referenz, Format-Cache-Isolation, MP3-MIME und Dauerquelle, Browser-/Mocktests. Live-A/B GELB. |
| Datenschutz / Production | ROT / GELB | Bestehende organisatorische Datenschutzfreigabe und Production-Preflight offen. |
| Kosten | GRÜN projektbezogen / GELB Live | Projekt-Hard-Limits nutzerbestätigt, neuer Live-Test separat freigeben. |

[Abnahmebericht 30.12.2026](AP-02-RC-ABNAHME-2026-12-30.md) · [Q9a Implementierung und Vergleichsdrehbuch](AP-02-Q9a-AUDIO-DELIVERY-SEMANTIC-RELIABILITY.md). Geschützter RC bleibt unverändert auf 4b4afe7. Keine Release-Freigabe.

**Verbindliche No-Go-Regel:** Keine Production-Umschaltung, bis alle roten Punkte geschlossen und zwingenden gelben Gates belegbar grün sind. Die Kernarchitektur ist eingefroren. AUTO bleibt Empfehlung B in Preview und ist im neuen Production-Profil gesperrt. Kein AUTO-Qualitätsnachweis als Voraussetzung für den expliziten Release. Optionale spätere Verbesserungen: zusätzlicher allgemeiner AUTO-Akustikbenchmark, weitere Stimmen-/Tempooptionen, Latenzoptimierung hinter konkretem Messaudit, Realtime-Experiment, App-weite Lint-Bereinigung und Datenhygiene. Keinen dieser Punkte pauschal als neue RC-Funktion starten.

Die bekannten app-weiten Security-/Datenintegritätspunkte in [OPEN-SECURITY-FINDINGS](OPEN-SECURITY-FINDINGS.md) bleiben nach ihrer bestehenden Einstufung nachverfolgbar; sechs Legacy-Bilder bleiben quarantänisiert. Aktuell keine neue aktive Cross-Owner-Freigabe nachgewiesen. CI-Lint-Baseline ist laut [CI-RELEASE-GATE](CI-RELEASE-GATE.md) noch kein verpflichtendes globales Gate; die geänderten Translator-/Importdateien sind gezielt geprüft. Lokale technische Nachweise ersetzen spätere PR-CI auf dem exakten Release-Commit nicht.

## 3. Sprachliche Abnahme vorbereitet

Das separate [abschließende Testdrehbuch](AP-02-RC-ABNAHMEDREHBUCH.md) enthält Reihenfolge, konkrete Referenzsätze, Pflichtfakten, zwei Reviewer, Qualitätsgrenzen, Kostenreserve, maximal zulässige Requests und Stopregeln. Sechs reguläre alternierende DE/SW-Turns, ein absichtlicher Sprachkonflikt plus Stopp/Replay und Aufnahmeverwerfen. Die sechs tatsächlich erzeugten Zielaudios dienen der absoluten unabhängigen TTS-Hörbewertung (drei je Sprache). Die separate fixe Q5-Bestätigungsrunde, zwei Begrüßungsturns und AUTO aus dem regulären Budget entfallen. Das frühere Q5-Modellvergleichsgate bleibt offen. Kein weiterer Modellvergleich.

Referenzstatus sorgfältig abgeglichen: Die versionierten Korpus-Hashes stimmen mit den vorhandenen lokalen Reviewdateien überein. Zwölf Q5-Entwicklungszieltexte wurden von Christian bestätigt, kein Q5-Bestätigungsfall. Die Q4-Referenzentscheidungen für 16 Fälle sind als KI-Review gekennzeichnet; die damaligen 24 Holdouts wurden im historischen Textvergleich bereits ausgewertet. Deshalb werden passende Q4-Text-Holdouts erstmals als integrierte Audiofälle und drei bisher ungenutzte Q5-Bestätigungstexte vorgeschlagen. Bereits bestätigte Q5-Entwicklungsquellen bleiben vorhandene Evidenz. **Die vollständig ungetesteten Fälle sind noch nicht unabhängig menschlich sprachbestätigt.** Mindestens eine zweisprachige Person präzisiert die vorgesehenen Referenzen vor dem Lauf; das ist ein notwendiges Vorabgate und keine vorgetäuschte Bestätigung. Kein Holdout-Tuning.

Ziel für reguläre neue Turns: null kritische/schwere semantische Fehler, sämtliche Pflichtfakten und Richtungen korrekt, vollständige unabhängige Hörbewertung, kurze Turns Median ≤4 s/P90 ≤6 s, längere ≤6 s/≤9 s; Konflikt-/Recovery-/Nutzerentscheidung und Replay separat. Aussprache und Verständlichkeit zwingend; Natürlichkeit und Rhythmus weiterhin bewerten, allein kein Blocker. Kleine Stichprobe erlaubt keine generalisierte Fehlerquote. Die detaillierten Q4/Q5-Modellvergleichsgates werden als historische unvollständige Evidenz beibehalten; die neue Abnahme testet die festgeschriebene Zielkonfiguration anhand absoluter Qualitätsgrenzen.

## 4. Datenverarbeitung, Kosten und Modell-Lifecycle

### Datenschutz und Aufbewahrung

Aktualisierte konkrete Datenflussübersicht, Nachweise und verantwortliche Entscheidungen siehe [Datenschutz-Entscheidungsblatt](AP-02-RC-DATENSCHUTZ.md). Der rechtliche/organisatorische Freigabestatus bleibt ROT.

Die tatsächliche RC-Datenflusskette: Aufnahme an OpenAI Datei-STT, erkanntes Transkript an OpenAI Terra, Zieltext an Azure in Germany West Central; Auth/Kartenbestand in Supabase, Next-Funktion in Frankfurt. Die Vercel-Region allein belegt keine Region oder Aufbewahrung des OpenAI-Projekts.

- Lokale Pending-Audio-Warteschlange wird bei erfolgreichem Commit, Verwerfen oder spätestens nach 24 Stunden ab Aufnahmebeginn logisch gesperrt und beim aktiven Zugriff physisch gelöscht. Keine Fristverlängerung bei Retry. Physische Löschung bei aktivem Translator durch Timer/Fokus, bei geschlossenem Browser oder anderem Konto beim nächsten Zugriff des ursprünglichen Kontos; Speicherfehler werden beim nächsten Sweep erneut versucht. Die Frist ist festgelegt und implementiert; verantwortliche Bestätigung der Browsergrenze und sicheren Geräte-/Kontonutzung bleibt offen. Lokale Diagnose-Incidents sind separat auf zwei Sessions und bis zu 45 Minuten begrenzt, Cleanup beim Zugriff; Exporte maximal 20 Audioturns/16 MiB und Widerruf schützt vor erneutem lokalen Zugriff. Eine bereits herausgegebene ZIP oder abgeschlossene Übertragung kann die App nicht zurückrufen. [Q6b.1](AP-02-Q6b1-DIAGNOSTIC-PRIVACY.md) · [Q6b.2](AP-02-Q6b2-AUDIO-EVIDENCE.md).
- OpenAI-Dokumentation weist reguläre API-Trainingsnutzung nur bei Opt-in aus, unterscheidet Abuse-Monitoring und Application State. Die Datei-Transkription ist in der veröffentlichten Retention-Tabelle ohne reguläre Aufbewahrung für diese Kategorien aufgeführt, während Responses standardmäßig Datenaufbewahrung haben kann. Alle Terra-Responses setzen jetzt `store:false` einschließlich expliziter, AUTO-, Zusammenfassungs- und Live-Klassifikationspfade. Der synchrone Einzelturnpfad benötigt keinen gespeicherten Response-State. Separate Sicherheitslogs und konkrete Projektoptionen bleiben offen. Vor Freigabe DPA/AVV, Übermittlungen, Regionen, Aufbewahrung, echte Projekteinstellungen einschließlich `store` bzw. ZDR, Löschprozess und Nutzerinformation prüfen; die vorgenommene Minimierung und verbleibende Aufbewahrung schriftlich bestätigen. [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data).
- Microsoft dokumentiert bei vorgefertigten Stimmen über Echtzeit-TTS keine Speicherung des Eingabetexts oder erzeugten Audios durch diesen Dienst. Der tatsächliche Azure-Projektvertrag, Ressourcenregion, Zugriff, Abrechnung und Verarbeitung bleiben zu bestätigen. Eine transparente Information über KI-generierte Sprache und Drittanbieter ist Teil der Produktfreigabe, ebenso klare Grenzen der Diagnoseeinwilligung. [Microsoft TTS Datenschutz](https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/speech-service/text-to-speech/data-privacy-security) · [Microsoft Transparenzhinweis](https://learn.microsoft.com/en-us/azure/ai-foundry/responsible-ai/speech-service/text-to-speech/transparency-note) · [OpenAI TTS-Hinweis](https://developers.openai.com/api/docs/guides/text-to-speech).
- Remote-Diagnostik im RC deaktiviert; vorhandene serverseitige Speicherung/Retention und Löschweg noch separat klären, bevor Remote-Diagnostik produktiv aktiviert wird. Diagnostik-, Feedback- und Recoverydaten getrennt behandeln. Technische Validierung ersetzt keine verantwortliche Datenschutzfreigabe. Keine Vertrags-/Legalentscheidung im Audit.

### Provider-Kosten und Lebenszyklus

Öffentliche Anbieterdokumentation wurde für diesen Audit lesend geprüft, ohne Zugang zu kostenpflichtigen Modell-Endpunkten. GPT Transcribe 0,0045 USD/Minute; Terra 2,00 USD/M Input, 0,20 USD/M Cache-Read, 12,00 USD/M Output, Cache-Schreibreserve 2,50 USD/M. Azure F0 führt 0,5 Mio. Neural-TTS-Zeichen/Monat auf; tatsächlich verbleibendes Kontingent/Production-Preis hängt vom Konto und Vertrag ab. Vor dem Live-Drehbuch bestätigen. Der reduzierte spätere Prüfrahmen beträgt 2,00 USD bei bestätigtem F0-Restkontingent (40.000 Zeichen) und höchstens 67 Provider-HTTP-Versuchen einschließlich möglicher SDK-/App-Retries. Regulärer Erfolgspfad 22 Anfragen, geschätzt 0,03–0,09 USD. Detaillierte Herleitung und Stopregeln im Drehbuch. Heute 0 neue kostenpflichtige KI-Aufrufe. [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe) · [Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra) · [Azure Speech Preise](https://azure.microsoft.com/en-us/pricing/details/speech/).

OpenAI weist die Datei-STT-Altmodelle `whisper-1`, `gpt-4o-transcribe`, `gpt-4o-mini-transcribe` zur Einstellung am **26.02.2027** aus; die Alt-TTS-Modelle `gpt-4o-mini-tts`, `tts-1` und `tts-1-hd` am **06.01.2027**. Der geprüfte RC-Classic-Pfad nutzt diese alten STT-Modelle nicht und hat keinen Legacy-Fallback. Produktionsdefaults bzw. interne Legacy-/QA-Routen und der bisherige Rollbackstand können jedoch noch Altmodelle erreichen. Kein Ausrollen eines unbeabsichtigten Legacy-Profils und kein langfristiger Rückfall auf einen abgeschalteten Endpoint. Migration und Deaktivierung alter regulärer Pfade sind releasekritisch, keine erneute Modelloptimierung. [OpenAI Deprecations](https://developers.openai.com/api/docs/deprecations) · [Transcription Guide](https://developers.openai.com/api/docs/guides/transcription).

## 5. Production-Readiness und gezielter Rolloutplan (jetzt nicht ausführen)

### Releaseblocker – gemeinsame Production-Aktivierung lokal umgesetzt

Der vorherige Audit identifizierte Preview-only-STT/TTS, abweichende Main-Fast-TTS-Segmentierung und eigenständiges Live-Beta. Die folgende kleine Änderung behebt den Konfigurationsblocker **lokal**, ohne eine Variable zu setzen oder zu deployen. Die damalige geschützte Preview blieb Code 1ab9cb4; der final bereitgestellte Stand 4b4afe7 enthält diesen Patch.

- Gemeinsamer Selektor `classicReleaseEnabled(env)` in `src/lib/translator/releaseProfile.ts` für Build und Server. Nur `VERCEL=1`, `VERCEL_ENV=production` und exakt `TRANSLATOR_CLASSIC_RELEASE_ENABLED=true` aktivieren das Profil. Preview-Flags bleiben unabhängig. Fehlt der Selektor oder ist er false, greifen die bisherigen Production-Defaults inklusive Main-Fast-TTS. Rollback erfordert Wiederherstellung der alten Build-/Runtime-Konfiguration samt Deploymentpointer; kein Hot-Switch in einem existierenden Build.
- STT nutzt denselben konsolidierten GPT-Transcribe-Upload wie die RC-Preview mit explizitem Sprachhinweis, 25-s-Timeout und ohne Legacy-Fallback. Terra unverändert. Azure fest für DE/SW, Katja/Daudi als Standardslot, Conrad/Rehema als vorhandene Alternativen. Tempo 0,9 für neue Einstellungen, bewusst gespeicherte Präferenzen bleiben gültig. Feed der Preview-Provider-/Stimmflags ist für das neue Production-Profil ohne Wirkung.
- Azure-Konfiguration zentral geprüft: nicht leerer formatgültiger serverseitiger Schlüssel, Germany West Central, kein Legacy-TTS und kein TTS-Stopflag. Bei unvollständiger Konfiguration 503 ohne Providerwechsel; der reguläre Übersetzungsgateway prüft auch Azure, bevor kostenpflichtige Verarbeitung beginnt. Fehlender OpenAI-Key verhindert die Gateway-Erstellung. Keine Live-Validierung der tatsächlichen Zugangsdaten.
- Bei Aktivierung werden AUTO-Button und Live-Beta-Einstieg verborgen, direkte AUTO-Text-/Upload-Anfragen abgewiesen; Live-Seite leitet um, sämtliche Live-APIs (v1/v2), interne Transcribe-QA und Remote-Diagnostik serverseitig gesperrt. Build schaltet Classic-Realtime, WebKit-Realtime, interne QA, Remote-Diagnostik, Fast-TTS und TTS-QA aus. Explizite Richtungskorrektur per vorhandenem Transkript bleibt möglich. Vorheriges Production-Profil und Preview-Experimente bleiben ohne Aktivierung unverändert.
- Frankfurt bleibt verpflichtendes Deploymentziel per später ausdrücklich autorisiertem `--regions fra1` und tatsächlichem Region-Smoke; keine projektweite Regionsänderung. Keine neue Migration.

Gezielte lokale Prüfung: **235/235 Vitest in 16 Dateien**, darunter Selektor-Aktivierung und -Rollback, Preview-Isolation, beide Sprachen, fehlende/ungültige Azure-Konfiguration, fehlender OpenAI-Key, kein STT-Fallback, echte Speech-Route mit gemocktem Azure, AUTO-Sperre in Multipart/JSON, alle fünf Live-API-Sperren, interne QA-/Remote-Diagnostik-Sperren, Build-Schalter. Isolierter Production-Build mit künstlichen Credentials: 66/66 Seiten, TypeScript im Build bestanden; 103 statische Dateien/2.051.341 Bytes, null private Sentinel-Treffer, öffentlicher Anon-Wert in vier Dateien. Erster direkter TypeScript-Lauf im Arbeitsbaum fand ausschließlich veraltete generierte .next-Importpfade; frischer isolierter Build beseitigt diese Fehlerursache. Nach der letzten kleinen Provider-/Fokusänderung zusätzlich 106/106 gezielte Policy-/Gateway-/Speech-Tests (Teilmenge der 235), ESLint auf allen geänderten TypeScript-Dateien und finaler isolierter Build bestanden. Keine vollständige Wiederholung der 1.557 historischen Tests, keine KI-Aufrufe.

Der Codeblocker ist damit lokal geschlossen. Deployment- und Production-Konfigurationsnachweis bleiben zwingend GELB. Die tatsächliche Freigabe der personenbezogenen Verarbeitung bleibt ROT, ebenso die unabhängige Bedeutungsqualität. Keine automatische Aktivierung durch dieses Arbeitspaket.

### Variablen und Datenbank

| Rolle | Erforderliche Konfiguration bei späterer freigegebener Production-Aktivierung |
| --- | --- |
| Vercel | Frankfurt als deploymentbezogene Zielregion. Produktionsziel erst in freigegebener Deployment-Aktion. Keine projektweiten Preview-Overrides in Production übernehmen. |
| STT / Classic | Nur nach Release-Go `TRANSLATOR_CLASSIC_RELEASE_ENABLED=true` im Production-Build und Runtime; Vercel Production-Target und Systemvariablen erforderlich. Preview-Werte allein aktivieren nicht. GPT Transcribe mit expliziten Hints, kein Legacy-Fallback. |
| Übersetzung / OpenAI | Dedizierter produktiver `OPENAI_API_KEY` als serverseitiges Secret, Zugriff auf GPT Transcribe und `gpt-5.6-terra`, Kosten-/Datenschutz-/Retryregeln bestätigt. Kein `NEXT_PUBLIC_OPENAI_API_KEY`. |
| Azure / TTS | Produktiver `AZURE_SPEECH_KEY` als serverseitiges Secret, bestätigte Region `germanywestcentral`; `AZURE_SPEECH_REGION=germanywestcentral`. Azure mit Stimmen Katja/Conrad und Daudi/Rehema wird durch den expliziten Release-Selektor festgelegt, ohne Preview-Provider-/Stimmvariablen. `NEXT_PUBLIC_TRANSLATOR_TTS_MODE` nicht auf legacy setzen, kein automatischer Providerwechsel; `TRANSLATOR_TTS_DISABLED` bewusst als Stoppmöglichkeit vorsehen. |
| Client-Flags | `NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED=false`, `NEXT_PUBLIC_CLASSIC_REALTIME_WEBKIT_ENABLED=false`, `NEXT_PUBLIC_TRANSLATOR_INTERNAL_QA_ENABLED=false`, `NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED=false` bis gezielt freigegeben. `NEXT_PUBLIC_TRANSLATOR_TTS_QA_ENABLED` ausschließlich Spike; Fast-TTS-Flag durch Selektor auf false erzwungen. AUTO, Live-Beta und Remote-Diagnostik sind bei aktivem Selektor auch serverseitig gesperrt. |
| Supabase / Storage | Produktionswerte ausschließlich aus dem autorisierten Production-Projekt: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_STORAGE_BUCKET`, ggf. bestehende Storage-Limits. Client-/Server-Projekt müssen übereinstimmen. Keine isolierten Preview-Keys nach Production kopieren, keine Service Role in Client-Bundle. |

Git-Vergleich `main..1ab9cb4` unter `supabase/migrations` ist leer; es gibt **keine neue Translator-/Importmigration in diesem RC**. Das bestehende Schema muss im späteren autorisierten Release-Preflight anhand der Migration-History und Rechte gegen die vorausgesetzte Version verifiziert werden. SEC-01 zeigt lokalen erfolgreichen Bootstrap aller vorhandenen Migrationen; keine neue Aussage zur tatsächlichen Production-Migrationshistorie. Bestehende Quarantäne und Rollen erhalten.

### Reihenfolge nach separater Freigabe

1. Verifizierte RC-SHA und Vercel-Snapshot festhalten. Referenzreview, unabhängigen Hör-/Bedeutungstest und Performance wie im [Abnahmedrehbuch](AP-02-RC-ABNAHMEDREHBUCH.md) absolvieren; Budget vorher genehmigen. Keine kritischen Bedeutungsfehler, Datenschutzfreigabe schriftlich, alle zwingenden Gates schließen.
2. Die lokal geprüfte Production-Freischaltung auf exaktem Release-Commit mit synthetischen Credentials und aktivem simuliertem Vercel-Production-Target bauen und die gezielten Policy-/Route-/Client-Tests in CI nachweisen. Geschützte Preview unverändert unabhängig vom Production-Selektor testen; keine Produktionsflags in Preview umdeuten. Bei späterer autorisierter Bereitstellung tatsächliches Zielprofil, Region, Experimentsperren, Legacy-Erreichbarkeit und Client-Secrets per providerfreiem Smoke bestätigen.
3. Feature-Branch zum ausdrücklich freigegebenen Zeitpunkt sichern/pushen und PR gegen main erstellen. PR-CI (Migration-Dateien, Diff, Typprüfung, Vitest, Build), relevante Browser-/SEC-01-Suites auf exakt diesem freizugebenden Release-Commit, geschützte Preview, Marker, SSO und Syntax der Konfiguration prüfen. Noch nicht mergen.
4. Release-Go persönlich bestätigen; zuständiger Operator prüft Production-Projekt, Quota, Variablen, Deploymentregion, Schema, bestehenden stabilen Deploymentpointer und Rückfallmöglichkeit. Provider-Keys und expliziten Release-Selektor erst nach Freigabe im Production-Scope bereitstellen; Build und Runtime müssen identisch selektieren. Vorher keine Production-Konfigurationsänderung. Keine Preview-Secrets wiederverwenden. Budgetverantwortlicher muss bereitstehen.
5. Erst nach Freigabe Merge/Production-Deployment in Frankfurt. Build, exakte SHA und neue Production-ID verifizieren. Smoke: Login, Trainer/Kartenliste, reine synthetische Importvorschau, anonyme 401 auf geschützten APIs, gegeneinander isolierte autorisierte QA-Konten, Produktions-X-Vercel-ID, keine Client-Secrets, keine Aktivierung von experimentellen Schaltern. Siehe auch [QA-01-Production-Smoke](QA-01-PRODUCTION-SMOKE.md) und SEC-01. KI-Smoke nur nach separater Kostenfreigabe mit je einem synthetischen kurzen regulären DE-/SW-Turn und korrekter Modellprovenienz, kein versehentlicher AUTO-/Live-Turn; bei Fehler sofort stoppen.
6. Freigabestatus, tatsächlichen Kostenverbrauch, Latenzen, Datenschutz- und Regressionsergebnis festhalten. Nur bewusst und freigegeben Traffic übernehmen. Kein automatisches Datenbereinigen oder Migration ohne separate Notwendigkeit.

### Rollback bei Fehlfunktion

Vor Umschaltung bisherigen stabilen Production-Stand `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R` / `eeece0c` und dessen Konfiguration sichern. Bei kritischer Fehlfunktion, falschem Modell-/Regionrouting, Zugriffsschutzproblem, Datenschutzproblem, Budgetüberschreitung oder fehlerhafter Speicherung: keine weiteren KI-Requests, Release stoppen und nach autorisierter Entscheidung den bisherigen Ready-Production-Stand/Domainpointer wiederherstellen. Falls produktive Variablen vorher geändert wurden, diese aus der gesicherten geprüften Production-Konfiguration wiederherstellen. Keine Preview-Testdaten in Production einbringen. Kein Datenbankrollback für diesen RC erforderlich, da keine neue Migration enthalten ist. Bereits persistierte Nutzerkarten bleiben erhalten; keine pauschale Rückabwicklung von Nutzerdaten. Anschließend Production-ID, Auth-/Medien- und Karten-Smokes sowie Fehler-/Kostenstatus prüfen. Nach Abschaltung des Legacy-STT-Endpunkts ist der alte Stand als dauerhafter Translator-Rückfall unbrauchbar; dann einen vorher separat getesteten unterstützten Classic-Stand oder eine bewusst gesperrte Translator-Funktion nutzen. Keine unkontrollierte automatische Providerkaskade.

## 6. Abschlussentscheidung

**Technischer RC in Preview bereit. Kein Production-Go.** Zwingend noch offen sind unabhängige Sprach-/Hörqualität und praktische Performance auf dem RC, Datenschutz-/Provider-/Retention-Freigabe, der tatsächliche Production-Preflight mit lokal vorbereitetem Selektor und der anschließend autorisierte Production-Smoke samt Rollback. Der vorhandene Import ist praktisch abgenommen. AUTO ist experimentell; keine weitere Modelloptimierung für dieses Arbeitspaket. Keine neuen Funktionen, kein Merge nach main, keine Production-Änderungen, keine kostenpflichtigen KI-Aufrufe.

[Konkretes Abnahmedrehbuch für Christian](AP-02-RC-ABNAHMEDREHBUCH.md) · [Q8f.7-Bericht](AP-02-Q8f7-AUTO-LANGUAGE-RECOGNITION.md).


## 7. Final Privacy – gezielte technische Validierung (30.12.2026)

- 150/150 Vitest in zehn gezielten Dateien bestanden (Pending Audio, OpenAI Gateway, Übersetzung, Live-Terra-Klassifikation, Diagnoseeinwilligung, Incident-/Audioevidenz, Export, UI). Nach zusätzlichen expliziten store:false-Assertions und Ablaufprüfung vor Retry 81/81 in drei betroffenen Dateien erneut bestanden; Teilmenge, keine Addition. ESLint auf geänderten Code-/Testdateien und git diff --check bestanden.
- Native Chromium/WebKit: die erweiterte Pending-Audio-Abnahme speichert eine synthetische Aufnahme, prüft erfolgreiche Erhaltung bei Abbruch einer anderen Aufnahme, setzt die ursprüngliche Aufnahmezeit auf 24 h zurück und lädt neu. Physische IndexedDB-Löschung, kein erneutes Retry, keine neue STT-/Terra-/TTS-Anfrage in beiden Engines nachgewiesen. Erster Lauf 10/12, beide TTL-Fälle erreichten Löschung und UI-Entfernung, scheiterten aber an einer falschen Testannahme zur Anzahl der HTTP-Mock-Requests (der zweite Upload wurde bereits im Browser gehalten). Nach Korrektur 11/12 im erneuten Lauf, beide TTL-Fälle bestanden. Ein zuvor bestandener, unveränderter Chromium-Layouttest verfehlte eine 48-px-BoundingBox-Assertion durch Gleitkommarundung (47,99998474121094 px); keine reale Bedienflächenunterschreitung festgestellt. Alle 12 Fall-/Browserkombinationen haben über beide Läufe einen Pass, kein 12/12-Einzellauf behauptet. Keine weiteren KI- oder allgemeinen Tests nötig.
- Isolierter Preview-Build mit künstlichen Zugangsdaten erfolgreich (TypeScript, 66/66 Seiten). 103 Client-Dateien/2.053.261 Bytes, 0 private Sentinel-Treffer; öffentlicher Anon-Prüfwert in vier Dateien. Keine tatsächlichen Provideranfragen. Keine Änderung von Migrationen.
- Nutzerinformation zur Kernverarbeitung, deaktiviertem Responses-State, 24-h-Aufbewahrung und der Browsergrenze ergänzt. Keine zusätzliche Gesprächs- oder Audiospeicherung, bisherige freiwillige Diagnosebedingungen und Widerruf unverändert. Physische Bereinigung bei geschlossenem Browser oder inaktivem Konto erst beim nächsten Zugriff; ignorierte historische ownerlose Daten werden nicht zum aktuellen Konto migriert. Bei Speicherausfall unbenutzbare abgelaufene Aufnahme und erneuter Bereinigungsversuch.

Die sieben Referenzen und Qualitätsgrenzen sind vor dem Live-Test fixiert. Noch keine unabhängige Sprach-/Hörfreigabe oder tatsächliche Performance-Messung. Kein Production-Go.


## 8. Finaler Release Candidate – tatsächlicher Deploymentnachweis (30.12.2026)

[Finale geschützte Frankfurt-Preview öffnen](https://swahili-flashcards-26adjh5kg-chriscross-projects-79715c15.vercel.app/translator) · [Import](https://swahili-flashcards-26adjh5kg-chriscross-projects-79715c15.vercel.app/import).

| Prüfung | Tatsächliches Ergebnis |
| --- | --- |
| Code | `4b4afe7ed593d26a722d3b8e38285d34dd50c4ce` auf ap-02/translator-reliability-ux (Git-Metadaten REST verifiziert), vollständiger Stand inklusive c336785 |
| Deployment | `dpl_5KL6NwX6WtkWHDpMwkjFsiza7qde`, CLI READY, Preview-Target. Vercel REST meldet nicht-produktives target=null, regions=[fra1]. |
| Upload | Temporärer sauberer Checkout des exakten Commits, Dry-Run 794 Uploadpfade aus 795 versionierten Dateien (.gitignore ausgeschlossen), null zusätzliche Dateien. Cloud-Build 66/66 Seiten, TypeScript bestanden. Buildmaschine iad1, tatsächliche Funktionen fra1. |
| Regionen | Vercel Lambda deployedTo=[fra1] für Translator, Import, Translate/Speech, Live-V2-Session, Import-Preview/Commit. Authentifizierte SSR-Aufrufe Translator und Import HTTP 200, x-vercel-id mit Edge cpt1 und Funktion fra1. |
| Schutz | Anonym HTTP 302 zu Vercel SSO; Projekt ssoProtection=all_except_custom_domains unverändert. Anzahl/Metadaten des vorhandenen Automation-Bypasses unverändert (1). Keine neue Zugriffsausnahme. |
| Supabase | CLI: Production eu-west-1, isoliertes swahili-flashcards-q7b eu-central-1, beide ACTIVE_HEALTHY. Preview-URL exakt Testprojekt, Server/Client identisch und vom Production-Projekt verschieden. Anmeldung des existierenden synthetischen Testkontos und authentifizierte Seiten erfolgreich. Keine Datensätze geschrieben. |
| Provider | Branchprofil gpt-transcribe-dual-speaker, GPT-5.6 Terra im exakten Code; Azure DE/SW und Germany West Central, Katja/Daudi, Cacheprofilsignaturen für beide Stimmen bestätigt. DualSpeaker=true, directedRealtime=false. Realtime-/WebKit-Realtime-/interne QA-/Remote-Diagnoseflags explizit false in Build und Runtime. Preview-AUTO experimentell sichtbar. Keine tatsächliche Inferenz, keine Aussage zur persönlichen Sprachqualität. |
| Datenschutz im ausgelieferten Code | Translator-Route-Clientchunk HTTP 200, 320.083 Bytes, enthält 24-Stunden- und Responses-Speicherinformation. Exakter Commit enthält store:false und Pending-Audio-TTL. Lokale isolierte Client-Sentinel-Prüfung in Abschnitt 7. |
| Production und Git | Production-Alias vor/nach `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R`, READY. Production-Selektor vor/nach nicht gelistet. Lokaler/Origin-/Remote-main `eeece0ca90c1deaa5339f2094546950b6774813d`, Remote-Feature `6c9cc11d3e7c928a98be12b6b4b001bf6eb0a252` unverändert. Kein Push, Merge oder Production-Deployment. |

**Abschluss:** Datenschutztechnik und Production-Aktivierungscode GRÜN im genannten technischen Scope. Der tatsächliche Production-Preflight ist noch GELB. ROT bleiben die unabhängige Bedeutungsqualität und rechtlich/organisatorische Datenschutzfreigabe inklusive tatsächlicher Provider-Accountbedingungen. Kein kostenpflichtiger oder anderer KI-Provideraufruf. Keine Tarif-/Vertragsänderungen. Keine neuen Modellbenchmarks. [Datenschutz-Entscheidungsblatt](AP-02-RC-DATENSCHUTZ.md) · [Sieben bestätigungsbedürftige Referenzen und Bewertungsplan](AP-02-RC-ABNAHMEDREHBUCH.md).

### Q9a.1 – Controlled Preview & Quality Benchmark

12/12 Terra-Textanfragen ausgeführt, keine Retries, 5.456 Input/416 Output, geschätzt 0,015904 USD. S01 kritischer Zeitfehler 6:45→5:45, S06 pragmatischer Vorbehalt, zweite menschliche Sprachfreigabe offen. WAV/MP3 geschützte Previews aus 261c82c READY in fra1, 302 anonym und 200 authentifiziert isoliert; Production bleibt auf eeece0c. Nächster Schritt iPhone-A/B mit acht genehmigten Azure-F0-Synthesen und unabhängiger Hörbewertung. Q9b prüft deterministische Absicherung eindeutig erkannter Zeitangaben in beiden Richtungen (keine Implementierung). [Abschlussbericht](AP-02-Q9a.1-CONTROLLED-PREVIEW-QUALITY-BENCHMARK.md).

| Bereich | Q9a.1 Status |
|---|---|
| Preview WAV/MP3 in fra1 | GRÜN technisch, beide READY |
| Semantik | ROT, S01 kritisch |
| Hörqualität | GELB, unabhängiger Review ausstehend |
| Performance | ROT, praktischer A/B-Nachweis ausstehend |
| Datenschutz | ROT, organisatorische Freigabe ausstehend |
| Production | GELB, Preflight und separate Freigabe offen |

### Q9a.2 – Simplified Audio Acceptance (31.12.2026)

Safari-Kurzbefehl durch geschützte responsive Preview-Testseite ersetzt. Vier feste Fälle, direkte Azure-TTS-Anfrage pro Fall, IDB-Reservierung und gespeicherte Audio-Bytes, Replay/Bewertung/JSON. Beide Frankfurt-Previews READY auf d4497d9, 302 anonym/200 isoliert authentifiziert, Chromium/WebKit je Audioformat 2/2 mit Mocks. Keine Live-Provideranfrage. Praktische Abnahme auf iPhone bleibt offen. [Q9a.2 Bericht und Links](AP-02-Q9a.2-SIMPLIFIED-AUDIO-ACCEPTANCE.md).

### Q9a.3 – MP3-Architektur und Reliability (31.12.2026)

Christian lieferte Ray-Auswertung der praktischen iPhone-Abnahme; Originalreports im Workspace nicht gefunden. MP3 4/4, 87,4 % weniger Bytes, 71,5 % kürzerer Download und 48,6 % kürzerer Request über zwei gepaarte Kurzfälle. WAV Langfall failed, Ursache unbekannt, letzter WAV-Fall gemäß Stopregel ausgelassen. MP3 24 kHz/48 kbit/s mono verbindlicher Classic-Zielstandard mit bewusstem WAV-Rollback; Production-Selektor bleibt gesichert. Strukturierte technische Fehlerdiagnostik einschließlich beobachteter Teilbytes und Providerphase, kein automatischer Retry. Vitest 1.610, relevante Browser 8/8, gezieltes ESLint und isolierter Produktionsbuild bestanden. Keine Provideranfragen. Q9b nächste Priorität deterministische Zeitintegrität in beide Richtungen, keine Implementierung hier. Integrierte Abnahme erst nach Q9b. [Bericht](AP-02-Q9a.3-MP3-ARCHITECTURE-RELIABILITY-INTEGRATION.md).

| Bereich | Q9a.3 Status |
|---|---|
| Audioarchitektur und technische Integration | GRÜN |
| Isolierte MP3-Abnahme | GRÜN Nutzerbericht, 4/4 |
| Unabhängige Hörqualität | GELB |
| Integrierte End-to-End-Performance | ROT, nach Q9b |
| Semantik | ROT, S01 |
| Datenschutzfreigabe | ROT organisatorisch |
| Production-Aktivierung | GELB, separate Freigabe und Preflight |

### Q9b – Semantic Integrity & Deterministic Time Integrity (31.12.2026)

Anwendungscode 1311f27 lokal auf dem Feature-Branch. Schlanke Zeitintegritätsprüfung in beide Sprachrichtungen mit erkannten Quellspannen, normalisierten Kandidatenwerten, lokalen Fakten für die bestehende Terra-Anfrage und unabhängiger Zielprüfung. Mehrdeutige Tageshälften bleiben offen. Automatische spanweise Korrektur auf zweifelsfrei isolierte Einzelzeiten begrenzt. Historischer S01-Konflikt erkannt, S06 zur Tageszeitprüfung markiert. Konflikte nutzen vorhandene Review- und Recovery-Interaktion, automatische Synthese/Wiedergabe gesperrt. Zustandsautomat berücksichtigt die tatsächliche Autoplay-Entscheidung. 66 Translator-Testdateien, 722/722 Tests, lokale Chromium-/WebKit-QA mit MP3-Mocks 12/12, isoliertes TypeScript und Production-Build (66/66, synthetische Konfiguration), gezieltes ESLint bestanden. Lokaler Offline-Median 0,030 ms, P90 0,053 ms. Null Provider-Aufrufe, keine zusätzliche reguläre Anfragerunde, variable zusätzliche Input-Tokens nur für erkannte Zeiten. Sprachliche Tageszeitgrenzen und neue Referenzen unabhängig prüfen. Mango 800/400 bleibt offen. Nächster Schritt Q9c mit acht integrierten DE/SW-Turns in einer geschützten Classic-MP3-Preview. Keine neue isolierte Audioformat-Abnahme. [Q9b-Abschlussbericht und Q9c-Drehbuch](AP-02-Q9b-SEMANTIC-INTEGRITY.md).

| Bereich | Q9b Status |
|---|---|
| Zeitintegrität – technische Regeln, Tests und Konfliktbehandlung | GRÜN lokal im unterstützten Regelumfang |
| Semantik / Live-Modellqualität | ROT bis integrierter Q9c-Nachweis, S01 und S06 noch nicht praktisch bestätigt |
| Historischer Mangopreis 800/400 | ROT, unabhängige Anhörung offen |
| Integrierte End-to-End-Performance | ROT, Q9c Median/P90-Ziele noch nicht live geprüft |
| MP3-Wiedergabe / unabhängige Hörqualität | GELB, historische Nutzerabnahme und lokale Mocks, integrierte Q9c-Bewertung offen |
| Datenschutzfreigabe | ROT organisatorisch |
| Production-Aktivierung | GELB, separate Freigabe und Preflight |

Die Q9c-Preview wird erst mit dem integrierten Abnahmepaket bereitgestellt. Die Release-Gates bleiben bis zum erfolgreichen praktischen Nachweis offen.


### Q9c – integrierter technischer Stand (02.01.2027)

Aktueller Anwendungscode `4c85846`. Die [integrierte Q9c-Vorbereitung](AP-02-Q9c-INTEGRATED-ACCEPTANCE.md) hat Vorrang für die folgenden Gates; frühere Abschnitte dokumentieren historische Evidenz.

| Gate | Status | Nachweis / noch erforderlich |
|---|---|---|
| Technische lokale Regression | GRÜN | 1.672/1.672 Vitest; 14/14 Chromium/WebKit (Provider-Mocks); 12/12 QA-Runner; SEC-01 9/9, isolierter TypeScript-/Production-Build 66/66, gezieltes ESLint und Q9b/Q9c Diff-Check. Historische projektweite ESLint-Baseline unverändert. |
| Git und geschützte integrierte Preview | GRÜN technisch | Anwendungscode gepusht, [feste Preview](https://swahili-flashcards-g9qmwflg4-chriscross-projects-79715c15.vercel.app/translator), `dpl_5MjrgaiGDs7HJxgsNLzCZZXtke9H`, READY, fra1 Metadaten und authentifizierter HTTP-Header, 302 Vercel-SSO anonym/200 isoliert, exakte MP3-48k-Profile, Zeitintegritätsassets. Production unverändert. |
| Zeitintegritätsprüfung, Review und Diagnose | GRÜN technisch / GELB praktisch | Prüfung/Status, Korrekturgrenzen, Autoplay-Sperre, Übernahme/Abbruch, technische Projektion und Review-Zeiten. Grammatik/Tageszeitgrenzen und echte STT-/Terra-Qualität offen. |
| Bedeutungsqualität STT/Terra | ROT | Null kritische/schwere Fehler, alle Pflichtinformationen unabhängig bestätigt, tatsächliches Quelltranskript gegen Gesagtes prüfen. Acht festgelegte Fälle; historische S01/S06/Mango-Befunde gezielt bewerten. |
| MP3 technisch / unabhängig hörbare Qualität | GRÜN technisch / GELB, zwingend praktisch | MP3- und Fehlermocks inkl. Replay/Stop/Recovery, echte integrierte 8/8 Vollständigkeit sowie Aussprache/Verständlichkeit je Sprache Median ≥4/5 offen. |
| Tatsächliche integrierte Performance | ROT | Kurze Turns Median ≤4 s/P90 ≤6 s, lange Median ≤6 s/P90 ≤9 s, Nutzer-/Recovery-Zeiten separat. Noch keine neuen iPhone-Messungen. |
| Datenschutz / Kontotrennung | GRÜN technisch / GELB, zwingend organisatorisch | SEC-01, lokale Löschung, Allowlist-Export; ZIP nur mit explizitem Opt-in. Organisatorische Freigabe offen. |
| Production-Preflight | GELB, zwingend | Aktivierungssicherung lokal geprüft; tatsächlicher Preflight und Releaseentscheidung ausstehend. |
| Kosten und Live-Testfreigabe | GELB | Vorbereitung 0 KI-Anfragen und 0 Azure-Synthesen. Geplanter Test 24 Anfragen, konservative technische Reserve, max. 2 USD vorgeschlagen; Christian muss freigeben. |

**Release No-Go.** Q9c ist bis zur praktischen Qualitäts- und Performanceauswertung offen.
