# AP-02.Q8f.3 · Kiswahili Root Cause Analysis

Stand 27.12.2026. Offline-Abgleich der Q8f.1-/Q8f.2-Evidenz plus sechs freigegebene explizite STT-Aufrufe auf exakt den drei Q8f.2-Menschaufnahmen. Keine neuen Aufnahmen, Translation/TTS/Realtime-Aufrufe oder Produktänderungen. Eine sprechende Person, drei Sätze; explorativ, keine allgemeine Freigabe.

## 1. Offline-Ursachenanalyse

### Vorhandene Resultate

- **Q8f.1:** zwei SW-Referenzen, beide derselbe Satz `Nipe ndizi nne na maembe mawili, tafadhali.` mit den Azure-TTS-Stimmen Daudi und Rehema. Im expliziten `sw-TZ`- und AUTO-Lauf erkannte Azure beide sauber als `sw-TZ` und gab beide Pflichtmengen und Früchte aus. Beide SW-Quellclips sind synthetische 24-kHz-WAVs. GPT-Transcribe hatte dagegen auf diesen zwei SW-Clips bereits im expliziten Pfad eine Wortgrenzenentstellung; Q8f.1-AUTO produzierte ebenfalls fehlerhafte Wortformen.
- **Q8f.2 AUTO, menschliche Stimme:** drei verschiedene, bestätigte Sätze in AAC/M4A, mono 48 kHz. Azure erhielt die unveränderten Quelldateien nach technischer Dekodierung/Resampling zu mono PCM16 16 kHz. GPT erhielt M4A/AAC direkt. Beide Requests waren ohne Prompt, Keywords oder Sprachhint. Azure wählte für alle drei SW-Clips `de-DE`; die Wortfolgen waren stark entstellt. GPTs unhinted Ausgabe war ebenfalls schwach.
- **Q8f.3 explizit:** dieselben Q8f.2-Dateien und Hashes. Azure nutzte weiter denselben M4A→PCM16/16-kHz-Pfad, diesmal mit `speechRecognitionLanguage=sw-TZ`. GPT erhielt M4A/AAC mit `languages: ["sw"]`, ohne Prompt oder Keywords. Der Kontrast AUTO gegen explizit ändert damit den Sprachmodus, nicht den Clip oder Audiodecoder.

Die Q8f.1-/Q8f.2-Quellen unterscheiden sich zugleich in Sprecher, Sätzen, Synthese versus menschlicher Stimme und WAV versus AAC/M4A. Deshalb isoliert der Vergleich zwischen diesen beiden Paketen allein keinen Codec- oder Sprecher-Effekt. Innerhalb Q8f.2/Q8f.3 bleiben Eingabehash und Azure-Konvertierung gleich; explizite Sprachvorgabe behebt die Erkennung auf denselben drei Clips stark. Das spricht dafür, dass das AUTO-/Locale-Routing ein Hauptfaktor des Q8f.2-Azure-Ausfalls war. Es beweist nicht, ob Akzent, die Locale-Rangfolge oder ein anderer AUTO-Effekt die Fehlklassifikation auslöste.

### Konfiguration und bestehender Produktpfad

Q8f.1 und Q8f.2 verwendeten für Azure AUTO dieselben Kandidaten `de-DE` und `sw-TZ`. Q8f.3 schaltete nur auf die feste Azure-Locale `sw-TZ`. Q8f.2 hatte für GPT im AUTO-Test keinen Sprachhinweis. Der aktuelle Translator-Gateway-Code sendet bei `gpt-transcribe` für bekannte explizite Sprache `languages: ["sw"]`, bei AUTO keinen Hinweis. Das ist bereits der vorgesehene Produktvertrag; Q8f.3 ändert oder integriert keine Route.

Die aktuelle OpenAI-Dokumentation sagt für `gpt-transcribe`, dass `languages` die Singularform `language` ersetzt, beschreibt den Parameter als Hinweis auf erwartete Eingabesprachen und nennt ISO-639-1-Codes als gültiges Format. Der Test verwendete genau `languages: ["sw"]`; die API-Antwort gab `languages: [{"code":"sw"}]` zurück. Kein Satzwort, Prompt oder Keyword wurde übermittelt. [OpenAI Speech-to-Text](https://developers.openai.com/api/docs/guides/speech-to-text) · [gpt-transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe)

### Metrikgrenze

Die vorhandene Q3a-Normalisierung bewahrt Zahlen, Trenner und Einheiten. Sie zählt geschriebene Kiswahili-Zahlwörter `nne`/`tatu` und Ziffern `4`/`3` unterschiedlich: semantisch korrekte Azure-Zahlendarstellungen verursachen weiterhin WER/CER-Edits. CER entfernt Wortzwischenräume; daher erhält GPTs `sileo` gegenüber `si leo` CER 0, obwohl WER die Wortgrenze als Fehler erkennt. CER allein darf diesen Negations-/Segmentierungsfall nicht als fehlerfrei behandeln. Pflichtfakten und Rohtext werden getrennt beurteilt.

## 2. Anfrageplan und Durchführung

- Genau **3 Azure-STT-Aufrufe** mit festem `sw-TZ` und **3 GPT-Transcribe-Aufrufe** mit `languages: ["sw"]`.
- 19,456 s Quelldauer, alle Hashes gegen Q8f.2 geprüft. GPT erhielt Originalbytes; Azure wie Q8f.2 aus denselben Quellbytes mono PCM16/16 kHz.
- Kein Prompt, Keyword, Satzkontext oder zusätzliche Richtungserkennung. Seriell, Timeout 25 s, SDK-Wiederholung deaktiviert bzw. keine explizite Retrylogik; sofortiger Abbruch bei Fehler. Kein Fallback.
- Dry-Run: GPT-Schätzung 0,001459 USD, konservative Reservierung 0,0135 USD (eine Minute je Request). Azure 0 USD nur unter bestehender F0-Ressource. Gesamtlimit 0,03 USD.
- Ergebnis: **6/6 erfolgreich**, 0 Retries, keine Quota- oder Providerfehler. GPT-Usage laut API 21 Audi sekunden und geschätzte **0,001575 USD**. Azure berechnet laut Ressourceninhaber aus F0; Restkontingent wurde nicht unabhängig abgefragt. Keine Tarifänderung oder neue Ressource.

## 3. Exakte Ergebnisse und AUTO-Vergleich

| ID | Q8f.2 Azure AUTO | Q8f.3 Azure `sw-TZ` | Q8f.2 GPT AUTO | Q8f.3 GPT `languages:["sw"]` |
|---|---|---|---|---|
| sw01 | `Nipee n. Dizi Nena meme mavili tavatali.` (`de-DE`) | `Nipe ndizi 4 na maembe mawili tafadhali.` | `nipe ndisi ne na mambe ma wili tawa tali.` | `Nipe ndizi nne na maembe mawili tafadhali.` |
| sw02 | `Tokutane Sahne Alsobui Mdbele Yaduka.` (`de-DE`) | `Tukutane 04:00 asubuhi mbele ya duka.` | `Tokutane sa n asubui mbele ya duka.` | `Tukutane saa nne asubuhi mbele ya duka.` |
| sw03 | `Naomba unilité chupa, tatu, samajikeshu sileo.` (`de-DE`) | `Naomba uniletee chupa 3 za maji kesho si leo.` | `Na omba unilite, tjupa tatu za maji kesho. Sileo.` | `Naomba uniletee chupa tatu za maji kesho, sileo.` |

`sw01` explicit Azure writes four as `4`, semantically the expected four. `sw02` explicit Azure converts `saa nne asubuhi` to `04:00 asubuhi`, which is **not equivalent**: in the Kiswahili clock `saa nne asubuhi` is 10:00 a.m. [University of Kansas Kiswahili lesson](https://kiswahili.ku.edu/sites/kiswahili/files/documents/lessons/lesson_17.pdf). This is a critical time error despite the improved acoustic transcription. `sw03` explicit Azure preserves all critical details with `3` for `tatu`. GPT explicit gives the exact first two sentences; in the third it merges `si leo` into `sileo`. The intended negation is inferable in context but the transcription loses the word boundary and requires review.

| Anbieter / Modus | WER SW | CER SW | Exakt | Pflichtinformationen |
|---|---:|---:|---:|---|
| Azure AUTO Q8f.2 | 87,0 % | 18,9 % | 0/3 | keine verlässliche Komplettaufnahme; Locale 0/3 korrekt |
| Azure explizit Q8f.3 | 17,4 % | 12,3 % | 0/3 | Mengen/Obst und Wasserangaben erhalten; `saa nne` kritisch zu `04:00` geändert |
| GPT AUTO Q8f.2 | 73,9 % | 14,2 % | 0/3 | keine verlässliche Komplettaufnahme |
| GPT explizit Q8f.3 | 8,7 % | 0,0 % | 2/3 | sw01/sw02 exakt; sw03 Negationswortgrenze unsicher |

Explizit senkte Azure-WER relativ um 80 % und GPT-WER um rund 88 % in diesen drei Paaren. Diese Differenz ist ein starkes Signal für die explizite Sprachvorgabe, kein repräsentativer Effektwert. GPT-CER 0 % in explizit ist für sw03 irreführend: CER entfernt den Abstand aus `si leo`/`sileo`, während WER den Fehler erfasst.

## 4. Latenz und Kosten

P90 ist nearest-rank; n=3 bedeutet Maximum und bleibt rein deskriptiv.

| Anbieter | Q8f.2 AUTO Median / P90 | Q8f.3 explizit Median / P90 | Q8f.3 GPT Usage/Kosten |
|---|---:|---:|---:|
| Azure Speech | 3.345 / 3.844 ms | 3.389 / 3.666 ms | — |
| GPT Transcribe | 2.794 / 3.677 ms | 2.464 / 3.155 ms | 21 s / 0,001575 USD |

Azure-Latenz enthält Speech SDK und Erkennung; GPT-Latenz enthält Upload und Antwort. Die Samples sind zu klein für einen Performance-Schluss.

## 5. Bisherige GPT Live Transcribe Evidenz

Q3b maß `gpt-live-transcribe` in einem WebSocket-Replay mit drei SW-Aufnahmen: 56,5 % WER, 18,6 % CER und 3/5 SW-Pflichtfakten. `gpt-transcribe` im passenden Replay erreichte 34,8 % WER, 7,6 % CER und 4/5. Das ist ein historischer Realtime-Modellvergleich, jedoch WebSocket-Replay und kein Nachweis für den Produkt-WebRTC-Mikrofonpfad. [Q3b-Ergebnisse](AP-02-Q3b-STT-RESULTS.md)

Der spätere menschliche App-Praxistest in Masterplan/Q8a lief 11/12 Mal mit GPT Live Transcribe und einmal über Upload-Fallback. 9/12 Gesamtübersetzungen wurden als plausibel gewertet; drei Defizite betrafen einmal eine im Fallback verlorene Bananenmenge und zweimal eine nach korrektem STT in Terra ausgelassene Warnung. Drei Realtime-Wiederholungen des Bananensatzes erhielten vier Bananen und zwei Mangos. Das sind End-to-End-Ergebnisse mit Übersetzung und TTS, keine isolierte Realtime-STT-Abnahme. Kein neuer Realtime-Aufruf in Q8f.3; GPT Live bleibt separat.

## 6. Ursachenurteil und Architekturentscheidung

1. **AUTO/LID ist der Hauptverdacht für den Q8f.2-Azure-Ausfall:** dieselben menschlichen Dateien und der gleiche Azure-Decoder liefern nach festem `sw-TZ` deutlich bessere Formen. Die vorherige falsche `de-DE`-Locale ist bestätigt. Ob Sprechermerkmale, Kandidatenranking oder ein anderer AUTO-Effekt ursächlich ist, bleibt offen.
2. **Der Uploadformatunterschied allein erklärt den Q8f.2-Ausfall nicht:** Q8f.2 und Q8f.3 verwenden dieselben M4A-Dateien und dieselbe Azure-Konvertierung, aber der explizite SW-Modus ändert das Ergebnis. Q8f.1 ist wegen anderer Stimmen, Inhalte und Container kein kontrollierter menschlicher Vergleich.
3. **GPTs Sprachhinweis verbessert stark:** das pluralische dokumentierte `languages:["sw"]` liefert 2/3 exakte Texte; der dritte behält eine kritische Segmentierungsunsicherheit bei `si leo`. Keine Satzinhalte wurden als Hint übergeben.
4. **Azure ist nicht für geschützte Preview zu empfehlen:** der kulturelle Zeitwert `saa nne asubuhi` wurde als westliche 04:00 ausgegeben statt 10:00. Sonstige Felder verbessern sich deutlich, aber ein kritischer Zeitfehler verhindert die Qualitätsfreigabe.
5. **Architektur:** bestehenden GPT-Transcribe-Upload bei explizitem SW mit `languages:["sw"]` beibehalten; genau dieser Vertrag steht bereits im Gateway. Keinen Azure-Provider ergänzen. AUTO bleibt ungelöst: dieser Test beweist weder `languages:["de","sw"]` noch eine produktive Verbesserung von AUTO. GPT Live Transcribe/WebRTC bleibt unangetastet.
6. **Nächster Schritt:** ein kleiner Offline-Audit des AUTO-Requestvertrags und des vorhandenen Quality Gate. Falls AUTO ein Produktfreigabeblocker bleibt, separat ein begrenzter Vergleich mit `languages:["de","sw"]` auf denselben bestätigten DE-/SW-Dateien planen. Keine weiteren Providerrequests oder Preview-Änderungen in Q8f.3.

## 7. Datenschutz, Artefakte und Abschluss

- Verarbeitung durch beide Anbieter von Christian ausdrücklich für diese drei eigenen Aufnahmen freigegeben; F0 durch Ressourceninhaber bestätigt, Restkapazität nicht unabhängig geprüft.
- Genau 3 Azure und 3 GPT Aufrufe, 0 Retries, keine Folgeaufrufe; Kosten innerhalb 0,03 USD.
- Rohresultate, Dry-Run und Runner bleiben in `.translator-stt-benchmark/q8f3-explicit/`; Quelldateien werden nur aus dem vorhandenen Q8f.2-Ordner gelesen. Beides Git-ignoriert. Keine Produktintegration, neuen Aufnahmen, Testsuite, Pushes oder Deployments.
- Kein allgemeiner Sprach- oder Produktionsfreigabestatus. Kleine Einsprecher-Stichprobe; Q8f.3 isoliert keinen menschlichen Sprecherpool, Akzent oder Gerätefaktor.
