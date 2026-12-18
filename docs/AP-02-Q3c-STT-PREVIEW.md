# AP-02.Q3c · STT-Preview und Quality Gate

Ausgangszustand am 18.12.2026 war `ap-02/translator-reliability-ux` bei lokalem HEAD und lokalem Origin-Tracking-Stand `0ae1722`. Q3a lag uncommitted im Arbeitsbaum. Die [Q3b-Auswertung](AP-02-Q3b-STT-RESULTS.md) basiert auf den vorhandenen lokalen Resultaten, Journalen und Faktenreviews. Sie enthält eine getrennte Vier-Wege-Auswertung für die gemeinsamen sechs Aufnahmen.

## Architektur und Provider-Grenze

| Pfad | Verhalten und Integrationsbefund |
| --- | --- |
| Classic und Live V2 Realtime | Classic verwendet `ClassicRealtimeSessionManager` und denselben `RealtimeTranscriptionClientV2` wie Live V2. Der authentifizierte Session-Endpunkt erstellt ein kurzlebiges Client Secret für `gpt-live-transcribe`. SDP und Ton laufen über WebRTC, Steuerereignisse über den Data Channel. Realtime-Konfiguration, Session-Reuse, Audiofilter und Zeitlimits bleiben auf diesem Pfad bestehen. |
| Commit und Final | Ein Turn hat genau einen offenen Commit. Ack identifiziert das Item. Das Final muss zum Item und Content-Part gehören. Deltas sind optional. Abbruch, Sessiongeneration, Timeout und bekannte alte Items schützen folgende Turns. Classic hat 3 s als eigenes Finalisierungslimit und 120 s Idle-TTL. Der gemeinsame Client verwendet 10 s für die Warteschleife auf Ack/Final. Classic kann bei Timeout auf das Originalaudio zurückgreifen. |
| Upload und Rescue | `/api/translator/translate` nutzt `translateRecordedAudio` und den bestehenden OpenAI-Gateway. Alle Aufnahmerouten, die hier Audio senden, teilen dieselbe Serverpolicy, einschließlich bestehender semantischer oder qualitätsbedingter Rescue-Aufrufe und Pending-Audio-Retry. Fehlversuche, Guard-Befunde, unveränderte Audio-Bytes und angefragte sowie gemeldete Modell-IDs sind in der Provenienz differenziert. |
| Vergleichsroute | `/api/translator/transcribe` bleibt ein authentifizierter interner QA-Endpunkt. Produktparität nutzt dieselbe Serverpolicy. Ein expliziter erlaubter QA-Kandidat bleibt eine isolierte Einzelanfrage. Der Server reicht den Abbruch des Clients an die SDK-Anfrage weiter. |
| TTS | Classic erzeugt einen Eintrag erst nach erfolgreicher Übersetzung und startet Autoplay für den Eintrag. First-Sentence-TTS teilt den fertigen **übersetzten** Text und arbeitet mit den bestehenden Abbruch- und Playback-Generationen. STT-Deltas lösen weder Übersetzung noch TTS aus. |

Der Realtime-Leitfaden dokumentiert das transkriptionsspezifische WebRTC-Beispiel mit `gpt-live-transcribe`. Für `gpt-transcribe` nach manuellem Commit nennt er **WebSocket als erforderlichen Transport**. Dort verwendet die Session `session.type=transcription`, Mono-PCM16 mit 24 kHz und deaktivierte serverseitige Turn-Erkennung. Eine neue Item-ID kommt per Commit-Ack; Deltas und Finals lassen sich danach zuordnen. Das Modell kann in derselben Session frühere Turns als Kontext verwenden. Q3b verwendete einen Turn je Session, sodass weder Kontextwirkung noch Provider-Timeouts bei wiederverwendeter Session gemessen wurden. Der generische Modell-Enum der SDK/API genügt nicht als Nachweis eines spezifischen WebRTC-Pfads. Q3c enthält keinen zugänglichen Schalter für dieses Realtime-Modell. [OpenAI Realtime-Transkription](https://developers.openai.com/api/docs/guides/realtime-transcription) · [Client-Events](https://developers.openai.com/api/reference/resources/realtime/client-events) · [Modellkarte](https://developers.openai.com/api/docs/models/gpt-transcribe)

Wenn OpenAI künftig WebRTC für die Commit-Variante ausdrücklich anbietet, genügt als erster isolierter und eigens freizugebender Kompatibilitätstest ein synthetischer 2–3-Sekunden-Clip mit zwei gut unterscheidbaren Randwörtern. Ein temporärer authentifizierter Testharness prüft Client-Secret-Konfiguration, SDP, Transport, Commit-Ack und genau ein passendes Final innerhalb eines festen Limits. Danach sind zwei Folge-Turns auf derselben Session, ein Abbruch, ein erneuter Start und die RTP-Randmarker zu prüfen. Produktionspfad und Testkonto bleiben getrennt. Das WebSocket-Replay darf weiterhin als eigener Qualitätstest verwendet werden. Für Produkt-WebRTC bleibt der [separate Transportnachweis](AP-02-Q3a-STT-BENCHMARK.md#separater-nachweis-für-produkt-webrtc) nötig.

## Exakte Preview-Konfiguration und Rückfall

Die bestehende Modellkonfiguration und die typisierte Policy in `server/sttPolicy.ts` werden beim Erzeugen des Server-Gateways gelesen. Vercel muss seine Systemvariablen bereitstellen. Auf einer zugriffsgeschützten Preview **nur für den vorgesehenen Branch** den serverseitigen Wert setzen. Die Systemvariablen stammen von Vercel. [Vercel-Systemvariablen](https://vercel.com/docs/environment-variables/system-environment-variables) · [Deployment Protection](https://vercel.com/docs/deployment-protection)

```dotenv
# Vercel-Systemwerte
VERCEL=1
VERCEL_ENV=preview

# Im Preview-Scope für den QA-Branch setzen
TRANSLATOR_STT_PREVIEW_PROFILE=gpt-transcribe-upload

# Für den Gerätevergleich auf A und B gleich halten
NEXT_PUBLIC_CLASSIC_REALTIME_TRANSCRIPTION_ENABLED=true
NEXT_PUBLIC_CLASSIC_REALTIME_WEBKIT_ENABLED=false
NEXT_PUBLIC_TRANSLATOR_INTERNAL_QA_ENABLED=false
```

| Konfiguration | WebRTC | Erste Upload-Anfrage | Einzige Upload-Alternative je Gateway-Aufruf |
| --- | --- | --- | --- |
| Standard, Production, lokaler Betrieb, fehlender oder ungültiger Wert | `gpt-live-transcribe` | `gpt-4o-mini-transcribe` | `whisper-1` |
| Exaktes serverseitiges Preview-Profil | `gpt-live-transcribe` | `gpt-transcribe` | `gpt-4o-mini-transcribe` |

Preview-Upload verwendet pro Provider-Anfrage einen SDK-Timeout von 25 s und null SDK-Retries. Die vorhandene Request-Cancellation bleibt vorrangig. Provider-Fehler, fehlender Modellzugriff, Timeout und unbrauchbare leere Antworten erlauben genau einen technischen Fallback. Ein vom bestehenden Guard blockiertes primäres Upload-Transkript erlaubt genau eine alternative STT auf den Originalbytes. Ein blockierter technischer Fallback startet keinen dritten Upload. Ein erfolgreicher Fallback bleibt sprachlich unreviewed. Ein weiterer Upload derselben Aufnahme mit demselben Modell ist keine unabhängige semantische Evidenz. Die vorhandenen Produktgrenzen für Rescue und vom Benutzer initiierten Retry bleiben bestehen.

Das installierte OpenAI-SDK 7.5.0 unterstützt `gpt-transcribe` und `languages: string[]` für Upload. AUTO sendet für den neuen Kandidaten wie Q3b weder Sprachhinweis noch Prompt oder Keywords. Für explizites Deutsch/Kiswahili sendet der Gateway nur `languages: ["de"]` bzw. `["sw"]`. Die gewählte Übersetzungsrichtung und der bestehende AUTO-Klassifikator bleiben maßgeblich. Legacy-Modelle behalten ihre bisherige Parameterwahl. Das Experiment fügt keine Provider-Auswahl im Browser hinzu. Bestehende QA-Routen behalten ihren Zugriffsschutz und die erlaubte Kandidatenliste. [Datei-Leitfaden](https://developers.openai.com/api/docs/guides/speech-to-text) · [Audio-API](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create)

Für sofortigen betrieblichen Rückfall die bereits vorhandene Baseline-Preview verwenden. Für den nächsten Preview-Build den Flag entfernen und im Export Mini als angeforderte Upload-Baseline sowie unverändertes WebRTC prüfen. Bestehende Deployments behalten ihre Build-/Runtime-Umgebung. Whispers und Minis angekündigter Abschalttermin ist der 26.02.2027, danach setzt ein funktionsfähiger Rollback eine separat freigegebene Ersatzstrategie voraus. [OpenAI Deprecations](https://developers.openai.com/api/docs/deprecations)

## Datenschutz und Risiken

Die Preview setzt geschützten Deployment-Zugang und ein isoliertes Testkonto voraus. Die vorhandene auth-gebundene Pending-Audio- und Incident-Isolation, Aufnahme-/Export-Einwilligung und maximale Payload-Größe bleiben wirksam. Die Server-Auswahl akzeptiert keine Modell-ID aus einem Produkt-Request. Runtime-Logs enthalten vorhandene Statuscodes, Modelle und Zeit-/Größenmetadaten. Das SDK-Logging des Translator-Gateways ist deaktiviert. Wenn OpenAI keine Ausführungsmodell-ID liefert, bleibt `providerReportedModel` unbekannt. Das Feld `sessionReportedModel` dokumentiert die gemeldete Realtime-Konfiguration. Der Payload-SHA-256 beschreibt die Originalbytes am Upload-Gateway.

Private Benchmark-Artefakte und Diagnose-ZIPs sind über `.gitignore` und `.vercelignore` vom Versions- und Deploy-Kontext ausgeschlossen. Daten nur lokal in den genehmigten Bereichen aufbewahren. Einen Report extern höchstens als freigegebene, inhaltsfreie Zusammenfassung teilen. Für Provider-Datenschutz gelten die Bedingungen und Dateneinstellungen des freigegebenen API-Projekts. [Vercel-Ignore-Regeln](https://vercel.com/docs/deployments/vercel-ignore) · [OpenAI Data Controls](https://developers.openai.com/api/docs/guides/your-data)

Der neue Upload-Kandidat war im 12er-Satz im Median 73 ms und im P90 rund 1,07 s langsamer. Die Upload-Schätzung pro Audiominute lag höher. Bei technischen Fehlern oder blockiertem Transkript fallen potenziell zwei abrechenbare STT-Aufrufe und längere Laufzeit an. Die günstigeren WebSocket-Replay-Kosten übertragen sich nicht auf die Upload-Preview oder auf heutiges WebRTC. Auf Qualitätsseite bleiben Uhrzeiten, Negationen, Satzmodus, Vollständigkeit, schwierige Lautkombinationen und unquantifizierter Ventilatorwind offene Risiken.

## Praktisches Testdrehbuch

Zwei geschützte Preview-Stände auf demselben Commit verwenden. A hat das Standardprofil, B das Upload-Profil. Beide mit demselben autorisierten Testkonto und gleichen Browser-/TTS-Einstellungen testen. MacBook Chrome prüft natürliche Classic-WebRTC-Nutzung und den tatsächlich protokollierten Upload-Fallback. Auf iPhone Safari ist der Standardpfad Upload, sofern der bestehende WebKit-Realtime-Schalter aus ist. Für einen gezielten Mac-Upload in Chrome DevTools ausschließlich `https://api.openai.com/v1/realtime/calls` per Request Blocking sperren, den Übersetzer in einem frischen Tab öffnen und normal aufnehmen. Die serverseitige Upload-Route muss erreichbar bleiben. Den Versuch anhand des tatsächlichen Pfads im Report klassifizieren und die Sperre vor der WebRTC-Prüfung entfernen. WebKit-Realtime-Promotion und internen Modellbenchmark für diesen Vergleich ausgeschaltet lassen. Für Vergleichbarkeit Geräteposition, Abstand und Geräuschquellen notieren. Wiederholte gesprochene Durchläufe dürfen sich leicht unterscheiden und werden als Produktbeobachtungen ausgewertet.

| Nr. | Modus und Ablauf | Exakt gesprochener Satz | Pflichtprüfung |
| --- | --- | --- | --- |
| 1 | DE→SW, kurz, Ruhe | Achtung. Das kostet fünfzehntausend Schilling, nicht fünfzigtausend Schilling. Ende. | Anfang und Ende, Feststellung, beide Beträge, Verneinung |
| 2 | SW→DE, direkt danach | Tafadhali mwambie Amina kwamba sitaki sukari kwenye chai yangu. Mwisho. | `mwambie`, Name, klare Verneinung, Ende |
| 3 | AUTO, SW, normale Stimme | Tutakutana saa nne asubuhi kwenye soko la Arusha. | `nne`, `asubuhi`, Arusha. Die Übersetzung meint zehn Uhr morgens. STT und Q4 separat bewerten. |
| 4 | AUTO, DE, mit Ventilator bei normalem Abstand | Achtung. Morgen um zehn Uhr fahre ich mit Amina zum Markt in Arusha. Wir brauchen drei Flaschen Wasser zu je einem Liter und zwei Kilo Reis. Ich kaufe den Reis nur, wenn er fünfzehntausend Schilling kostet. Bitte kaufe keinen Zucker. Am Ende treffen wir uns wieder am Eingang. Ende. | Vollständigkeit, Maße, Geldbetrag, Zeit, Name, Ort, Verneinung und Randwörter |
| 5 | AUTO, SW, natürlicher Marktlärm oder einwilligungsbasiert nachgestellt | Sikiliza. Tafadhali mwambie Amina kwamba tutafika sokoni Arusha saa nne asubuhi. Tununue chupa tatu za maji, kila moja ikiwa na lita moja, na kilo mbili za mchele. Mchele unagharimu shilingi elfu kumi na tano, si shilingi elfu hamsini. Sitaki sukari kwenye chai yangu. Mwisho. | Beide Ränder, `mwambie` und `nne`, Mengen und Maße, beide Beträge sowie Verneinungen |
| 6 | Während der Aufnahme verwerfen, direkt neu starten | Verwerfen nach „Diese Aufnahme wird verworfen.“ Neu starten mit „Ich habe vier Flaschen Wasser bestellt.“ | Beim verworfenen Turn keine Übersetzung und kein TTS. Nur der Folgeturn wird angezeigt und vorgelesen. |

Für jeden Turn Build-Stand, Gerät, Browser, Flag-Profil, Aufnahmemodus, Transportpfad, Routing-/Rescue-Grund, STT-Versuche samt angefragter und gemeldeter Modell-ID, Audiohash bei einwilligungsgebundenem Export, Commit/Ack-/Finalmarker soweit messbar sowie Übersetzungs- und TTS-Zeitpunkte protokollieren. Bei Autoplay pro akzeptiertem Turn einen Wiedergabevorgang erwarten. Bei First-Sentence-TTS sind unterschiedliche Segmente separate beabsichtigte Anfragen. Doppelte Anfragen für dasselbe Segment und verspätete Wiedergabe eines verworfenen Turns sind Fehler. Beim Versuch ohne Deltas soll das passende Final ausreichen. Für Konto-Wechsel und Pending Audio die isolierten nativen Tests verwenden.

## Quality Gate

1. **Explorative Preview.** Für beide Sprachen Proof der Route und angeforderten Modells anhand der Provenienz. Referenz anhand des Originaltons bestätigen. Kritische Fakten sowie Satzmodus, Randwörter und Auslassungen prüfen. Alle beteiligten Testpersonen müssen der verwendeten Aufnahme- und Providerverarbeitung zugestimmt haben.
2. **Technische Abnahme.** Committed Item und genau ein Final pro akzeptiertem Realtime-Turn, sauberer Discard auch mit verspätetem Event, Konto- und Retry-Isolation, erwartete TTS-Auslösung. Failure, Kosten und Latenz pro Versuch erfassen. Unerwartete Modellreports oder ungeklärte Ausfälle halten die Promotion auf.
3. **Unabhängige Sprachvalidierung vor Produktion.** Separater eingefrorener Korpus nach dem [Q3a-Messplan](AP-02-Q3a-STT-BENCHMARK.md#testmatrix-für-arusha), mit weiteren deutschen und kiswahilisprachigen Sprechern, insbesondere mehreren Kiswahili-Muttersprachlern. Richtwert mindestens acht Sprecher je Sprache und 96 neue Aufnahmen. Native und nicht-native Gruppen, Geräte, Wind, Umgebung und Sprechgeschwindigkeit abdecken. Verbindliche Qualitäts- und Zuverlässigkeitsschwellen vor dem Lauf festlegen. Vollständiges Review der kritischen Pflichtfälle, keine offenen oder falschen Pflichtfakten im Freigabekorpus. Erst danach Latenz und Kosten abwägen. Sprachqualität, WebRTC-Transport, Übersetzung und TTS behalten ihre eigenen Freigaben.

## Lokale Prüfungen und Commit-Schnitt

```sh
npm run test:benchmark:translator:stt
node --test scripts/test-translator-local.test.mjs
npm test
./node_modules/.bin/tsc --noEmit
git diff --check
PLAYWRIGHT_TRANSLATOR_WEBKIT=1 PLAYWRIGHT_SKIP_WEBSERVER=1 \
  ./node_modules/.bin/playwright test e2e/translator-mobile.spec.mjs \
  --project=mobile-chromium --project=translator-webkit --list
```

Lokal ausgeführt wurden 1.436 Vitest-Fälle, elf STT-Benchmark-Fälle einschließlich WebM/M4A und zwölf QA-Runner-Fälle. TypeScript, relevantes ESLint, Diff-Prüfung und der Produktionsbuild unter Node 22.24.0 waren erfolgreich. Playwright erkannte zwölf Browserfälle. Die Umgebung verweigerte den Zugriff auf den Docker-Socket.

Für die Docker-gestützte native Abnahme im normalen macOS-Terminal `npm run test:translator:local` und `npm run test:sec01` verwenden. Der Browser-Runner nutzt synthetische Accounts und gemockte Translator-Provider. Test-Erkennung ersetzt die Ausführung nicht.

1. **Q3a/Q3b** als erste Änderung gezielt stagen. Dazu gehören `.gitignore`, `.vercelignore`, `package.json`, `scripts/benchmark-translator-stt.mjs`, `scripts/translator-stt/`, `src/lib/translator/speechQuality.ts`, `src/lib/translator/transcriptEdits.ts` sowie die Q3a- und aggregierte Q3b-Dokumentation. Vor einem Commit `git diff --cached --name-only` und `git diff --cached --check` prüfen. Private Dateien und Diagnosepakete bleiben außerhalb des Index.
2. **Q3c** anschließend getrennt stagen. Dazu gehören STT-Policy, OpenAI-/Upload-Pipeline, Realtime-Modellkonstante, Diagnostikkorrekturen, zugehörige Tests, diese Dokumentation und die gemeinsame Roadmap. Die Roadmap trägt die Statusänderungen für beide Commits. Den Index vor Commit erneut gezielt prüfen.
3. Bei einer späteren Code-Rücknahme zuerst die Q3c-Änderung zurücknehmen. Q3a/Q3b inklusive Ignore-Regeln erhalten. Beim lokalen Rückbau vor einem Commit nur die Q3c-Dateien oder Q3c-Hunks zurücksetzen. Die Roadmap enthält Arbeit aus beiden Paketen. Ein späterer `git revert <Q3c-Commit>` erhält den Benchmark und seine privaten Schutzregeln.
