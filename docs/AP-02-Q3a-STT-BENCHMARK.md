# AP-02.Q3a · Lokaler Same-Audio-STT-Benchmark

Basis ist `ap-02/translator-reliability-ux` bei `0ae1722`. Q3a führt keine Provider-Anfragen aus. Q3b verwendet den eingefrorenen lokalen Korpus und misst Sprachqualität zuerst, danach Laufzeit und Kosten.

## Architekturaudit

| Bestehender Baustein | Geprüfte Aufgabe und Verwendung in Q3a |
| --- | --- |
| `sttRouting` und `classicTranslationPipeline` | Realtime, Upload-Fallback, semantische und qualitätsbedingte Rescue-Pfade beschreiben Produktverhalten. `learningEvidenceQuality` beschreibt die vorhandene Benchmark-Evidenz, etwa Review und Originalaudio. Historische Routing- und Lernsignale eignen sich zur Kandidatensichtung. |
| `transcriptionProvenance` | Der Upload-Hash bezeichnet die Bytes am Gateway. Der Realtime-Pfad meldet Sessionmodell, Item und Commit-Marker. Der Import prüft die vorhandene Upload-Provenienz. Der CLI-Adapter verwendet dieselbe Prüfung für Modellbezeichner und weist bestätigte Antwortmodelle und Sessionmeldungen einzeln aus. |
| `transcriptAnomaly` | Der Benchmark übernimmt den mechanischen Guard als Hinweis auf Schleifen. Ein unauffälliges Ergebnis kann falsche Zahlen, Zeiten und plausible Auslassungen enthalten. |
| `server/openai`, `server/translate`, `server/models` | `transcribeSafeAudio` bindet Produkt und Browser-QA an denselben Gateway-Pfad. Regulär gilt Mini mit bedingtem Whisper-Fallback. Der direkte Browser-QA-Modus unterbindet die Modellsubstitution. Für kontrollierte Rohantwort, Usage und identische Parameter verwendet das CLI dieselbe SDK-Audioschnittstelle mit eigenem Optionssatz. Produkt-Auto-Prompt, Rescues, Webrouten und Produktmodellkonfiguration bleiben erhalten. |
| `classicReport`, `diagnosticBundle`, `turnConsent`, `audioFormats` | Der Import liest den existierenden ZIP-Vertrag und übernimmt die Originaldatei, die Consent-Regel, die MIME-Normalisierung und die Report-/Turn-/Attempt-Bezüge. Ausgewählte App-Reviews und Sprachzuweisungen dienen als historische Hinweise. Der vollständige Originalbericht bleibt im Eingabe-ZIP. |
| `realtimeTranscriptionClient` | Produkt-WebRTC verwendet Mikrofontrack und Data Channel. Q2b ordnet frühe Ereignisse nach Commit-Ack dem bestätigten Item zu. Der lokale WebSocket-Adapter übernimmt dieses Protokollprinzip für Dateireplay und dokumentiert gesendete PCM-Bytes. |
| `safe-stt-parity-v1` | `SameAudioBenchmarkRunner` vergleicht historische Live-Primär-STT mit dem Produkt-Uploadpfad inklusive dessen Fallback- und Retry-Verhalten. `deferredBenchmarkQueue` plant lokale QA-Ausführung. Referenzreview kann auf beide vorhandenen Browser-Auswertungen wirken. |
| `safe-stt-model-benchmark-v1` | `SafeSttModelBenchmarkRunner` schickt denselben Blob an Mini und Whisper und erfasst Zugriffsausfälle separat. Tests decken identische Blob-Instanz, Review-Reihenfolge und Fehlerisolierung ab. Die frühere manuelle Serie hatte nach [dem V5.2.8-Bericht](translator-v5.2.8-stt-quality-benchmark.md) für beide Modelle 18 technische Abschlüsse, aber nur zwei zugeordnete Referenzreviews vor dem Wiring-Fix. |
| `speechQuality`, `transcriptEdits` | Der gemeinsame Levenshtein-Kern liefert WER und Editzählungen. Der historische Browser-Benchmark behält seinen Normalisierungsvertrag. Der CLI-Korpus ergänzt CER, kritische Fakten, eingefrorene Referenzen und Gruppenmetriken. |

Die vorhandene Browser-QA bleibt der Einstieg für Produktparität. Die neue lokale Ausführung liest dieselben Export-Artefakte und braucht weder eine weitere Browser-Oberfläche noch einen Server-Speicher. Ein Transkript aus einem alten Report zählt ausschließlich als historische Evidenz.

## Offiziell dokumentierte Kandidaten am 18.12.2026

| Kandidat im CLI | Dokumentierter Pfad und Parameter | Preis in USD |
| --- | --- | --- |
| `gpt-transcribe` | Datei über `POST /v1/audio/transcriptions`. `languages`, `prompt` und `keywords` zur Kontextsteuerung. Empfohlener aktueller Datei-Kandidat. | 0,0045 pro Audiominute |
| `gpt-4o-mini-transcribe` | Datei über denselben Endpoint. `language` als einzelner Hinweis und optional `prompt`. Aktuelle Preview-Upload-Baseline. | ca. 0,003 pro Minute. Pro Mio. Tokens 3,00 Audioeingang, 1,25 Texteingang, 5,00 Textausgang. |
| `gpt-4o-transcribe` | Datei über denselben Endpoint. Einzelnes `language` und optional `prompt`. | ca. 0,006 pro Minute. Pro Mio. Tokens 6,00 Audioeingang, 2,50 Texteingang, 10,00 Textausgang. |
| `whisper-1` | Datei über denselben Endpoint. Einzelnes `language`, optional gleichsprachiger `prompt`. `verbose_json` für Zeitmarken, kein Streaming der Dateiantwort. | 0,006 pro Minute |
| `gpt-live-transcribe` | Realtime-Transkriptionssession über WebSocket oder Browser-WebRTC. `languages`, `prompt`, `keywords` und einstellbare Verzögerung. Manueller Commit, ohne Server-/Semantic-VAD. | 0,017 pro Audiominute |
| `gpt-transcribe-ws` | CLI-Name für `gpt-transcribe` in einer Realtime-Transkriptionssession über WebSocket. Verarbeitung nach Commit. Der Anbieter kann vorherige Turns derselben Session als Kontext verwenden. | 0,0045 pro Audiominute |

OpenAI dokumentiert für den Datei-Endpoint bis zu 25 MB und FLAC, MP3, MP4, MPEG, MPGA, M4A, Ogg, WAV sowie WebM. Der Import ist bewusst auf Classic-Exporte und deren Audioformate begrenzt. Für das ausgewählte Realtime-Verfahren dokumentiert OpenAI `wss://api.openai.com/v1/realtime?intent=transcription`, `session.update`, 24-kHz-PCM und Matching des Final-Events über die bestätigte Item-ID. [Datei-Leitfaden](https://developers.openai.com/api/docs/guides/speech-to-text) · [Audio-Referenz](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create) · [Transkriptionsübersicht](https://developers.openai.com/api/docs/guides/transcription) · [Realtime-Leitfaden](https://developers.openai.com/api/docs/guides/realtime-transcription)

Mini, 4o und Whisper sind laut OpenAI bis zur geplanten Abschaltung am **26.02.2027** Legacy-Kandidaten. Der aktuelle Mini-Snapshot hat denselben Abschalttermin. `gpt-realtime-whisper` ist weiterhin als Realtime-Kandidat für bestehende Integrationen dokumentiert und kostet 0,017 USD/Minute. `gpt-4o-transcribe-diarize` dient der Sprechersegmentierung und ist ebenfalls zur Abschaltung vorgesehen. Für die erste kontrollierte Einzelturn-Messung umfasst der Adapter die oben aufgeführten Kandidaten mit dokumentiertem Ausführungspfad. [Deprecations](https://developers.openai.com/api/docs/deprecations) · [Pricing](https://developers.openai.com/api/docs/pricing) · [Whisper](https://developers.openai.com/api/docs/models/whisper-1) · [Mini-Preise](https://developers.openai.com/api/docs/models/gpt-4o-mini-transcribe) · [4o-Preise](https://developers.openai.com/api/docs/models/gpt-4o-transcribe) · [Realtime Whisper](https://developers.openai.com/api/docs/models/gpt-realtime-whisper)

Die Preview belegt bereits ausgeführte Produktaufrufe für Live und Mini in der dortigen Konfiguration. Das lokale API-Projekt kann andere Rechte und Limits haben. Die Modelle wurden für dieses Paket anhand öffentlicher Dokumentation geprüft. Projektbezogener Zugriff und etwaige Provider-Snapshots bleiben bis zu tatsächlichen Q3b-Antworten offen. Der bestehende Models-API-Audit kann bei Bedarf Sichtbarkeit abfragen und bestätigt allein keine Ausführung über einen bestimmten Endpoint. Das öffentliche Whisper-Vokabular listet Deutsch und Kiswahili. Für alle Kandidaten bleibt die Qualität bei Deutsch und tansanischem Kiswahili einschließlich Dialekt, Aussprache und Hintergrundgeräuschen eine empirische Frage. [GPT-Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe) · [GPT-Live-Transcribe](https://developers.openai.com/api/docs/models/gpt-live-transcribe) · [Whisper-Tokenizer](https://github.com/openai/whisper/blob/main/whisper/tokenizer.py)

## Lokaler Import und Review

Unter macOS oder Linux Node 22.19 oder neuer innerhalb der 22er-Linie sowie die installierten npm-Abhängigkeiten verwenden. Standard-PCM-WAV in Mono mit 24 kHz kann der Import direkt lesen. Andere WAV-Varianten, Browser-WebM und iPhone-M4A benötigen aktuelle lokale `ffmpeg`- und `ffprobe`-Binaries im PATH. Der Decoder-Build und der PCM-Hash stehen im Laufplan. Für bitweise Wiederholung dieselbe Decoder-Version und Build-Konfiguration verwenden. Das Produkt exportiert gespeicherte ZIP32-Einträge. Der Import akzeptiert genau diese Formatversion mit gespeicherten Einträgen und verarbeitet Root-JSON sowie Audio in einem flachen `audio/`-Ordner.

Die Pfade verweist der Datentreuhänder explizit auf die drei ZIPs außerhalb des Checkouts. Vor einem Review bestätigt er die Berechtigung und Aufbewahrung für alle Sprecher. Vor Q3b bestätigt er separat die Übermittlung der ausgewählten Originale an das konkrete OpenAI-Projekt. Die Export-Einwilligung ist dabei notwendige Import-Evidenz. Pro berechtigtem Nutzer-/Korpuskontext ein eigenes `--workspace` unter einem privaten Betriebssystemkonto verwenden. ZIPs enthalten keine kryptografisch prüfbare Kontobindung. Wer den ZIP-Inhalt verändern kann, kann auch eingebettete Flags und Prüfsummen ersetzen.

```sh
set -- \
  --bundle "/absoluter/privater/pfad/translator-diagnostic-20261217-0702.zip" \
  --bundle "/absoluter/privater/pfad/translator-diagnostic-20261218-0654.zip" \
  --bundle "/absoluter/privater/pfad/translator-diagnostic-20261218-0701.zip"

npm run benchmark:translator:stt -- "$@" --workspace arusha-q3 --review
npm run benchmark:translator:stt -- "$@" --workspace arusha-q3 --dry-run \
  --models gpt-transcribe,gpt-4o-mini-transcribe --samples 12 --max-requests 24 --budget-usd 0.80
```

1. `import.json` ordnet pseudonyme Sample-IDs ihren lokalen Audio-Hashes, Archiv-Hashes und Ursprungs-IDs zu. Bei mehrfach vorhandenem identischem Audio bleiben mehrere Herkunftsverweise und ein bewertbares Sample bestehen. Widersprüchliche Zuordnungen oder Prüfsummen brechen den Import ab. Bei inhaltlich mehrdeutiger Zuordnung `uncertain` setzen.
2. Unter `.translator-stt-benchmark/arusha-q3/review-audio/` die Datei zur Sample-ID lokal anhören. `references.json` beginnt für jedes Sample mit leerem `draft`, Sprache und Aufnahmegruppen `unknown`, Referenzversion 1 und ohne Fakten. Testskripte dürfen nach eindeutiger Zuordnung als `draft` eingetragen werden. Erst eine Hörprüfung bestätigt den Wortlaut. Referenzänderungen als neue `referenceVersion` erfassen.
3. `language` mit `de` oder `sw` belegen, wenn geprüft. `speaker` und `environment` nur mit bekannter Herkunft setzen. `device`, `pronunciation` (Tags), `register`, `pace`, `distance`, `voiceLevel` und `corpusSplit` aus dokumentierter Erhebung erfassen. Bei fehlender Information `unknown` bzw. leere Tags verwenden. Märkte mit `environment: "other"` und `environmentDetail: "market"` dokumentieren. Eine bekannte `speakerId` nur als lokales Pseudonym für sprechergruppierte Analysen erfassen. Für Sensitivitätsauswertung `--split validation` verwenden.
4. Eine ausdrücklich bestätigte Aussage kann man als einzelnes Faktum mit `status: "confirmed"` eintragen, auch wenn der restliche Wortlaut `draft` bleibt. `evidence` dokumentiert die Bestätigungsart knapp und pseudonymisiert. Solange die Aufnahme nicht eindeutig zugeordnet ist, bleibt der Eintrag `uncertain`. Der bekannte falsch erkannte Geldbetrag und die am 17.12. bestätigte Uhrzeit werden erst nach diesem Abgleich verknüpft.

Beispiel für einen Eintrag in `facts`. Die Phrase ist eine zulässige Darstellung, keine automatische Wertung des ganzen Turns.

```json
{
  "id": "amount-1",
  "kind": "money",
  "status": "confirmed",
  "evidence": "Betrag vom Sprecher bestätigt und Aufnahme abgeglichen",
  "accepted": ["15.000 Schilling", "fünfzehntausend Schilling"]
}
```

Der Import überprüft ZIP-Pfade und Header, CRC-32, SHA-256, Konsistenzflags, Identität, erlaubte Endungen, MIME/Container, einen einzelnen Audiostream, tatsächliche Audio-Dekodierung und Dauer. Größenlimits sind 128 MiB je Archiv, 16 MiB je JSON-Eintrag, 25 MB je Audiofile, 180 Sekunden dekodierte Dauer, bis zu acht Archive und 256 eindeutige Samples in einem Lauf. Der speicherresident gehaltene Korpus einschließlich optionalem PCM ist auf 128 MiB begrenzt. SHA und Größenprüfungen decken die beim Upload registrierten Payloads ab, sofern vorhanden. Die manifestierte Dauer wird mit der dekodierten Länge verglichen. Die Toleranz ist das Maximum aus einer Sekunde und 10 % der dekodierten Dauer, weil Recorder-Zeitmarken und Medienlänge differieren können. M4A kann einen seekbaren lokalen Decoder-Eingang benötigen. Diese temporäre Kopie verwendet private Dateirechte und wird regulär nach dem Decoderaufruf entfernt.

Private Dateien liegen im lokalen, Git- und Vercel-ignorierten Arbeitsverzeichnis. Verzeichnisse verwenden 0700, Ausgabedateien 0600. CLI-Logs enthalten Zählwerte und feste Fehlercodes. `review` ist der einzige Modus, der abspielbare Kopien ausgibt. Der CLI benutzt keinen produktiven Account-Speicher und keine Datenbank. Die Betriebssystemgrenze schützt vor anderen lokalen Konten. Personen mit Zugriff auf dasselbe Betriebssystemkonto, lokale Admins und Backups können die Dateien lesen. Löschfristen pro Korpus festlegen und bei Widerruf Original-ZIPs, Review-Kopien, Referenzen, Ergebnisordner und ggf. temporäre Reste oder Backups berücksichtigen. Artefakte nicht in CI, Cloud-Sync, öffentlichen Anhängen oder in getrackten Dateien ablegen.

## Mess- und Bewertungsvertrag

- **Upload.** Alle Datei-Kandidaten bekommen pro Sample dieselbe unkomprimierte ZIP-Member-Datei mit denselben ursprünglichen Audio-Bytes. Kein Wechsel des Audio-Codecs. Dateiname ist `recording.<Endung>` ohne IDs. Payload-SHA-256 bezeichnet die File-Bytes vor Multipart. Sprache, Prompt und Keywords bleiben bei allen Kandidaten frei. Damit misst die Baseline STT ohne Sprachhinweise. Die mit `review` eingetragene Sprache geht nur in die Bewertung ein.
- **WebSocket.** Ein isolierter Turn pro neuer Session. Vollständiges Original wird offline zu Mono-PCM16 little endian mit 24 kHz dekodiert. Das CLI streamt 4.800 Bytes je 100 ms mit monotoner Uhr und letztem Teilchunk. Der Commit folgt nach dem vollständigen Medienintervall. PCM-Hash, Decoder, Bytes, Chunkzahl und maximale Planabweichung stehen im Ergebnis. Bei starker Drift oder Rückstau bricht der Versuch ab. Zuordnung über bestätigte Item-ID und Content-Index 0. Frühe Finals zählen erst nach Ack. Gelesene Originaldaten, lokal gesendete PCM-Bytes und Provider-Eingang bleiben als Evidenz getrennt.
- **Qualität.** WER und CER werden aus aufsummierten Levenshtein-Edits pro Gruppe berechnet. CER verwendet Unicode-Codepoints ohne Wortzwischenräume. Normalisierung vereinheitlicht Unicode-NFC, Groß-/Kleinschreibung und Satzzeichen mit Erhalt bedeutungstragender Zahlenzeichen, Minus und Einheiten. Den Rohtext bewahrt `result.json`. Ein Fact-Hinweis kann sprachüblich gruppierte Ziffern erkennen, beispielsweise deutsche Tausenderpunkte. Ausformulierte Varianten werden als Äquivalente am Fakt erfasst. Wortgenauigkeit, Wiederholungsverdacht und kritische Fakten stehen eigenständig im Report.
- **Faktenreview.** Nach einem Lauf pro bestätigtem Fakt und erfolgreichem Modellresultat `fact-review.json` anhand von Referenz und Rohtranskript lokal adjudizieren. Erlaubt sind `correct`, `incorrect` und `needs_review`. Ein Treffer der hinterlegten Phrase ist nur ein Suchhinweis. Kontext, Widerspruch, Verneinung und Bedeutung brauchen Review. Fehlgeschlagene Versuche erhalten `no_result`. Kategorien sind Zahl, Geld, Menge/Maßeinheit, Uhrzeit, Name, Ort und Verneinung. Für einen Bericht nach Faktenreview `npm run benchmark:translator:stt -- --workspace arusha-q3 --report --run upload-q3b` ausführen.
- **Laufzeit.** Upload misst vom SDK-Aufruf bis zur kompletten Antwort. Isolierte Anbieter-Rechenzeit und Upload-Server-Finalisierung sind unbekannt. Realtime erfasst Sessionaufbau plus Replay bis zum gebundenen Final, Replay-Dauer, erstes Delta und Commit bis Ack/Final getrennt. `gpt-transcribe` über WebSocket beginnt nach Commit. Die beobachtete Commit-zu-Final-Zeit enthält Netzwerk und Ack. Produkt-E2E inklusive Mikrofon, Übersetzung und TTS liegt außerhalb dieser Messung. Median/P90 verwenden dokumentierte Stichprobenzahlen und abgeschlossene Messwerte. Fehlversuche haben eigene Status und gemessene Versuchsdauer.
- **Vergleich.** Gepaarte WER/CER berücksichtigen dieselben erfolgreichen bestätigten Samples mit identischem Hash innerhalb eines Transports. Die Tabelle zählt bestätigte Gesamtpaare und Ausfälle zusätzlich. Pfadübergreifende Paare teilen die Originalquelle und weisen die abweichenden Bytes bzw. den abweichenden Transport ausdrücklich aus. Exact Match und Fehlerquote zählen fehlende Ergebnisse mit. Draft-Bewertung bestätigter Fakten ändert den Wortlautstatus nicht. Ein kleiner Satz und ein einzelner Sprachfehler tragen allein keine Modellfreigabe.
- **Kosten.** Die Schätzung verwendet bestätigte Duration-Usage oder dokumentierte Input-/Output-Tokens, sonst die lokal dekodierte Dauer. Fehlversuche können ebenfalls abrechenbar sein und erscheinen mit unbekannter Quote. Kosten je Aufnahme, Audiominute und Erfolg sind Schätzungen mit Abdeckung. Lokale Budgetreservierung rundet Dauerpreise auf mindestens eine Minute pro Versuch auf und kalkuliert bei Token-Kandidaten mindestens dokumentierte 16.000 Kontext- plus 2.000 Output-Tokens zum jeweiligen Maximalpreis. Vor dem Versand verweigert das CLI eine zu große Planung und hält jede Reservierung im Journal fest. Unerwartet höhere beobachtete Kosten reduzieren das verbleibende Budget. Providerabrechnung, Steuern, Regionalpreise und andere Aufrufe im Projekt liegen außerhalb der lokalen Budgetschätzung.

## Separater Nachweis für Produkt-WebRTC

1. Einen synthetischen Testkorpus mit reproduzierbarer Anfangs- und Endmarke, bekannter Dauer und kurzen gesprochenen Markerwörtern erzeugen. Das Audio in den normalen Senderpfad der Produktionsintegration einspeisen. Im instrumentierten Browserlauf Aufnahmegrenzen auf monotoner Uhr erfassen. Track-Settings für AGC, Echo-Unterdrückung und Rauschreduktion dokumentieren.
2. Zuerst Mac Chrome/Chromium und tatsächliches iOS/WebKit getrennt im isolierten Testbetrieb prüfen. Einen lokalen WebRTC-Gegenpeer für Empfangsaudio und RTP-Metriken sowie Schnellfolgen, Verwerfen vor Commit, Stop/Start, Reconnect und Wiederverwendung testen. Anfangs- und Endmarker im empfangenen PCM abgleichen. Pro Turn Track-/SSRC-Zuordnung und `getStats()`-Differenzen für Bytes und Pakete dokumentieren. Mit Delay, Jitter und Verlust kontrolliert variieren. Die Produkt-WebRTC-Verbindung zum Anbieter verlangt eine separat freigegebene synthetische Probe. Auf iOS war Preview-Realtime deaktiviert, also bis zur gezielten Promotion nur als Testkonfiguration behandeln.
3. Commit-Zeit, Ack-Item, bestätigte Events, zusätzliches Fallback und finale Marker je Probe protokollieren. Ein lokaler Gegenpeer belegt den Instrumentierungspfad. Die Anbieterprobe bestätigt deren beobachtbaren Transportverlauf. RTP-Sendezähler und Datenkanal-Ack allein messen weder serverseitigen Medienempfang noch dessen Vollständigkeit. Falls serverseitig dekodierter Input verfügbar wird, Marker und Dauer dort zusätzlich verifizieren. WebSocket-Replay-Ergebnisse erlauben keine Aussage über die Mediengrenzen des produktiven WebRTC-Pfads.

## Testmatrix für Arusha

| Umfeld | Capture und Abdeckung | Sprachliche Pflichtfälle |
| --- | --- | --- |
| Ruhiger Raum | Mac Chrome, iPhone WebKit/Brave, typischer Abstand, natürliche leise/normal/laute Stimme | Kurzantwort, Langturn, Namen, Verneinung, Anfangs- und Endwort |
| Ventilator | Nah und weiter entfernt, gleichbleibendes mechanisches Geräusch, mehrere Mikrofone | Geldbetrag und Stückzahl, Maßeinheit, `mwambie` und Lautkombinationen |
| Straße | Wechselnder Verkehr und unterschiedliche Sprecherlautstärke, natürliche Pausen | Richtungen, Orte, Uhrzeit mit Tageszeit, Wiederholung und Selbstkorrektur |
| Markt | Räumlich wechselnde Hintergrundgeräusche, mit Einwilligung aller hörbaren Sprecher bzw. kontrolliert nachgestellt | Preisverhandlung, Zahlenkontraste, Deutsch/Kiswahili und natürlicher Sprachwechsel |

Die 26 gemeldeten Originale sind die explorative Stichprobe und werden mitsamt Ablehnungen und Dubletten bilanziert. Für eine unabhängige Validierung 96 neue Aufnahmen als Startumfang planen. Ziel sind mindestens acht Sprecher je Sprache, auf native und nicht-native Sprecher verteilt, mit etwa sechs Aufnahmen je Sprecher. Pro Sprache und Umfeld beide Sprechergruppen abdecken und Geräte, Abstand und Lautstärke über die Teilgruppen rotieren. Ungeskriptete Rede und gezielte kritische Kontrastpaare kombinieren. Sprecher, Aufnahme-Sessions und Testtexte der Validierung von explorativen Auswahl- und Tuningläufen getrennt halten. Referenzen und Faktannotation durch unabhängige deutsch- und kiswahilikundige Personen prüfen. Für strittige Fälle Zweitreview dokumentieren.

Vor der Erhebung die Qualitätsgrenzen für jede Sprache, maximale kritische Fehler je Pflichtkategorie, Mindestabdeckung, technische Fehler, P90 und feste Stichprobengröße freigeben. Vergleichsunsicherheit gepaart und nach Sprecher gruppiert ausweisen. Erst kritische Fehler und Vollständigkeit, danach Laufzeit und zuletzt Kosten für die Modellentscheidung berücksichtigen. Q3a enthält die Messinfrastruktur, kein Freigabeurteil über die Sprachqualität.

## Q3b · Kostenbegrenzte Ausführung

Bei zwölf bestätigten Clips und zwei Upload-Kandidaten fallen maximal 24 Requests an. Sind beide Sprachen ausreichend vertreten, wählt das CLI je sechs Clips anhand der stabilen pseudonymen IDs. Für die Auswahl eines eingefrorenen Satzes kann man `--sample ID` mehrfach übergeben. Bei durchschnittlich 10 Sekunden je Clip sind rund **0,015 USD** für beide Kandidaten zu erwarten, bei 30 Sekunden rund **0,045 USD**. Je Clip bis 60 Sekunden reserviert das CLI für das Beispiel insgesamt **0,75 USD**. Mit den realen Dauern und Referenzen zeigt der Dry-Run die konkrete Kalkulation. Die Hypothese `hypotheticalIfReviewed` verwendet ausgewählte importierte Clips, `selectedEligible` die tatsächlich für Live auswählbaren. Der Beispielbefehl sendet erst bei expliziter Ausführung und aktivierter Zustimmung.

```sh
npm run benchmark:translator:stt -- "$@" --workspace arusha-q3 --run upload-q3b \
  --models gpt-transcribe,gpt-4o-mini-transcribe --samples 12 --max-requests 24 \
  --budget-usd 0.80 --timeout-ms 60000 --parallel 1 --live --authorize-openai
```

Der getrennte WebSocket-Lauf kann sechs zugelassene Clips mit zwei Modellen vergleichen. Bei 10 Sekunden im Mittel sind rund 0,0215 USD geschätzt, bei Clips bis zu einer Minute 0,129 USD reserviert. 12 Verbindungen entsprechen 12 Versuchen mit je einem Commit.

```sh
npm run benchmark:translator:stt -- "$@" --workspace arusha-q3 --run replay-q3b \
  --models gpt-live-transcribe,gpt-transcribe-ws --samples 6 --max-requests 12 \
  --budget-usd 0.15 --timeout-ms 90000 --parallel 1 --live --authorize-openai
```

Das CLI liest `OPENAI_API_KEY` aus dem Prozess oder `.env.local` erst nach Import, Auswahl und Limitprüfung. Kein Modell-Fallback oder automatischer Retry. Der identische Aufruf setzt unter derselben Run-ID offene Versuche fort. Eingaben, Node-Version, Kandidaten, Audiodaten, Referenzen und Bedingungen sind im Fingerprint gebunden. Bereits versandte, gescheiterte und nach Crash unklare Versuche bleiben im Resultat. Ctrl+C während eines Live-Laufs beendet offene Adapter und schreibt das Zwischenergebnis. Nach einem harten Abbruch vor dem Cleanup kann `.lock` bleiben. Erst prüfen, dass der darin gespeicherte Prozess des Benchmarks beendet ist, und dann ausschließlich dessen Lock-Datei im gewählten Workspace löschen. Ein erfolgreicher CLI-Prozess kann eine leere Dry-Run-Auswahl melden. Ein Live-Lauf mit Fehlversuchen oder unvollständiger Matrix erzeugt seinen Report und endet mit Fehlerstatus.

## Validierung und Rücknahme

```sh
npm run test:benchmark:translator:stt
npm test
./node_modules/.bin/tsc --noEmit
./node_modules/.bin/eslint scripts/benchmark-translator-stt.mjs scripts/translator-stt/*.mjs \
  src/lib/translator/speechQuality.ts src/lib/translator/transcriptEdits.ts
git diff --check
```

Die Regressionen benutzen synthetische Classic-ZIPs, PCM und gemockte Provider. Ohne übergebene Archive meldet der Dry-Run null Samples und null Provider-Anfragen. Eine Modell- oder Qualitätsaussage erfordert einen freigegebenen Q3b-Lauf.

Q3a benutzt weder Migrationen noch neue Endpunkte. Für die lokale Rücknahme vor einem Commit den Q3a-Diff sichern, die Q3a-Änderungen in `package.json`, `.gitignore`, `src/lib/translator/speechQuality.ts` und der Roadmap zurücknehmen und die neu hinzugefügten CLI-, Test-, Schutz- und Doku-Dateien aus der Änderung entfernen. Vor Entfernen der Ignore-Regeln private Benchmark-Daten aus dem Checkout verschieben oder gemäß Aufbewahrung löschen. Nach einem späteren Commit gilt `git revert <Q3a-Commit>`. Das Zurücknehmen des Codes löscht die separat verwalteten privaten Daten nicht.
