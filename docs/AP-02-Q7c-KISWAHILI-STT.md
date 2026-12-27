# AP-02.Q7c · Kiswahili-STT im Classic-Upload

Q7c prüft genau den in Q7b reproduzierten Satz „Nipe ndizi nne na maembe mawili, tafadhali.“ Erwartet wird eine Bitte um vier Bananen und zwei Mangos. Q3b hatte bei Kiswahili-Uploads für `gpt-transcribe` eine WER von 46,5 % gegenüber 62,8 % für Mini und 9/10 gegenüber 7/10 erhaltene Pflichtfakten gemessen. Diese kleine Stichprobe begründet den Kandidatentest. [Q3b-Auswertung](AP-02-Q3b-STT-RESULTS.md)

## Vergleich auf identischen Aufnahmen

Die Originale dieses synthetischen Tests sind die archivierten Q5-Synthesen des Entwicklungsfalls `sw-02` bei Tempo 1,0. Die Q7b-SHA-256-Werte stimmten vor dem Versuch und nach dem Aufbau des Multipart-Requests bytegenau überein. RIFF-Länge, Datenchunk, Mono, 24 kHz und 16 Bit wurden geprüft. Weitere Audiogenerierung, eine neue Mini-Messung und die Nutzung des Holdouts waren hierfür entbehrlich.

Die Dateien enthalten 89.049 beziehungsweise 92.523 Samples. Die Spitzen lagen bei −6,43 dBFS (Daudi) und −6,73 dBFS (Rehema), jeweils ohne Samples am digitalen Vollanschlag. Die Messung bestätigt die technische Integrität. Ob die synthetischen Eingabestimmen den Satzanfang klar genug aussprechen, bleibt eine Frage für die Hörprüfung.

| Eingabestimme | Dauer und SHA-256 |
|---|---|
| Daudi | 3,710 s · `6e30e728ee42a740818b3f4a403f405c775d9c73d159bcf8ec6126ebea20e9a3` |
| Rehema | 3,855 s · `fea0b0ab1d31b2b117caba44c0b2327fdbcdbd9831b40a13971ae302ab8e754e` |

Der Kandidat lief über den bestehenden Schalter `gpt-transcribe-upload` im lokalen Servergateway mit Preview-Konfiguration und getrenntem OpenAI-Testprojekt. Der normale Audiopfad erhielt explizit SW → DE und der Anbieter `languages: ["sw"]`. Der vorhandene Benchmark-Adapter verwendete den unveränderten Übersetzungsprompt, `store: false`, eine lokale Requestgrenze und keine SDK-Retries. Die gehostete Q7b-Auswertung und die früheren lokalen Mini-Ergebnisse dienen als historischer Vergleich.

| Audio | Modell | Transkript | Vollständige ausgegebene Übersetzung | Vier Bananen / zwei Mangos |
|---|---|---|---|---|
| Daudi · Q7b auf Vercel | Mini | Niipendezine na maembe mawili tafadhali. | Bitte geben Sie mir zwei leckere Mangos. | fehlt / erhalten |
| Daudi · Q7b lokal | Mini | Niipendizine na maembe mawili tafadhali. | Bitte geben Sie mir eine Aubergine und zwei Mangos. | falsch / erhalten |
| Daudi · Q7c lokal | `gpt-transcribe` | Ni ipi ndizi nne na maembe mawili tafadhali. | Welche vier Bananen und zwei Mangos bitte. | erhalten / erhalten |
| Rehema · Q7b lokal | Mini | Nipe ndivyo na maembe mawili, tafadhali. | Geben Sie mir bitte auch zwei Mangos. | fehlt / erhalten |
| Rehema · Q7c lokal | `gpt-transcribe` | Ni pendizi nne na maembe mawili tafadhali. | Vier Bananen und zwei Mangos, bitte. | erhalten / erhalten |

Der Kandidat erhielt die beiden Mengen und Obstsorten in 2/2 Ausgaben. Beim Daudi-Clip wurde die Bitte zur Frage. Beim Rehema-Clip entstellte STT den Satzanfang, die elliptische deutsche Bitte blieb verständlich. Das ist ein enger Vorteil bei den Pflichtfakten. Der Satzmodus und die unabhängige sprachliche Bestätigung bleiben Abnahmepunkte.

Die Provenienz meldete zweimal `audio_upload`, angefragt `gpt-transcribe`, ohne Fallback und ohne vom STT-Anbieter gemeldete Ausführungsmodell-ID. Die Übersetzungsantwort meldete `gpt-5.6-terra`. Für Daudi wurden 2,913 s STT und 3,014 s Übersetzung gemessen, für Rehema 1,316 s und 2,586 s. Die jeweiligen Serverketten dauerten 5,928 s und 3,902 s. Die Provider-HTTP-Zeiten lagen bei 2,892/3,011 s sowie 1,311/2,582 s. Die früheren lokalen Q7b-Messungen lagen für Daudi bei 2,793/2,299 s und für Rehema bei 2,947/5,102 s. Das sind Einzelmessungen aus unterschiedlichen lokalen Läufen.

Vier OpenAI-Aufrufe wurden abgeschlossen. Der Anbieter meldete bei STT je vier abrechenbare Sekunden und bei der Übersetzung zusammen 414 Eingabe- und 30 Ausgabetokens ohne Cache. Bei 0,0045 USD je STT-Minute und 2,00/12,00 USD je Million Texttokens ergibt sich eine rechnerische Schätzung von **0,001788 USD**. Die lokale Planreserve betrug **0,068 USD** bei einem Limit von **0,10 USD**. Die Rechnung des Anbieters wurde nicht abgeglichen. [GPT-Transcribe-Preis](https://developers.openai.com/api/docs/models/gpt-transcribe#pricing) · [Terra-Preise](https://developers.openai.com/api/docs/models/gpt-5.6-terra#pricing)

## Sprachabhängige Preview-Policy

Der serverseitige Wert `TRANSLATOR_STT_PREVIEW_PROFILE=gpt-transcribe-upload-sw` greift ausschließlich mit `VERCEL=1` und `VERCEL_ENV=preview`. Der Audio-Endpunkt reicht die validierte Quellsprache an den Gateway weiter. Bei explizitem Kiswahili verwendet Upload `gpt-transcribe` mit einem 25-s-Timeout und der bisherigen einzelnen Mini-Alternative bei den vorhandenen Fallback-Auslösern. Deutsch und AUTO verwenden weiterhin Mini und gegebenenfalls Whisper. AUTO erhält durch diese Änderung keine Kiswahili-Zuordnung. Die interne QA-Route verwendet dieselbe Policy für Produktparität und behält ihre direkte, eingeschränkte Kandidatenauswahl.

Das ältere Q3c-Profil `gpt-transcribe-upload` bleibt für gezielte Vergleiche verfügbar. Realtime-STT, Sprachhinweise der Bestandsmodelle, Übersetzung, Azure TTS, Session-/Kontogrenzen und Abbruchverhalten bleiben bestehen. Die Auswahl ist kein Clientparameter. Zum Rückbau den branchspezifischen Q7c-Wert entfernen und ausschließlich die geschützte Branch-Preview neu bauen.

Die vollständige Vitest-Suite bestand mit 1.485 Tests. TypeScript, ESLint für die geänderten Dateien und die Diff-Prüfung bestanden. Die neuen Gateway-Tests prüfen explizites Kiswahili, Deutsch, AUTO, fehlende Quellsprache und die Production-Grenze. Sie bestätigen außerdem genau eine Mini-Alternative, die Modellprovenienz und den Abbruch ohne weitere Anfrage. Die HTTP-Tests prüfen die validierte Quellsprache nach der Anmeldung. Die vorhandene Browser-Suite bestand mit 12/12 Fällen in Chromium und WebKit und deckt Kontowechsel, Aufnahmeabbruch und geschützte Diagnoseevidenz mit gemockten Providern ab.

Commit `da9b547` ist auf dem Feature-Branch veröffentlicht. Vercel meldet Deployment `dpl_2TXbCXuwPgF7WVznne8ChU1hc2JJ` als Ready. Der branchspezifische Q7c-Wert wurde über die Vercel-API bestätigt. Anonyme Aufrufe wurden sowohl am Branch-Alias als auch an der festen URL zur Vercel-Anmeldung umgeleitet. Der angemeldete WebKit-Aufruf des gehosteten Übersetzers erreichte HTTP 200. Bei gehostetem Chromium blieb der automatisierte Weg nach Timeouts beim Zugang und beim Login-Redirect unbestätigt. Der lokale Chromium-Regressionstest war erfolgreich. Während der gehosteten Zugangsprüfung waren Provider-POSTs gesperrt. Production blieb auf `eeece0c`. [Festes Q7c-Deployment](https://swahili-flashcards-4bamfg1l6-chriscross-projects-79715c15.vercel.app/translator)

## Einordnung der Q7b-Latenz

| Q7b-Messpunkt | DE → SW lokal / Vercel | SW → DE lokal / Vercel |
|---|---:|---:|
| Übersetzungsaufruf aus dem Server bis zur Antwort | 7,225 / 1,861 s | 2,296 / 1,077 s |
| Azure vom Server bis zum ersten Audiobyte | 1,745 / 0,536 s | 1,121 / 0,451 s |
| Azure-Erzeugung einschließlich Empfang und Verpackung | 7,443 / 0,938 s | 3,089 / 0,741 s |
| Browser bis zu den TTS-HTTP-Headern | 8,197 / 2,281 s | 3,559 / 1,317 s |
| Browser bis Ende des TTS-Downloads | 8,198 / 3,608 s | 3,560 / 2,305 s |

Die Servermessungen enthalten den Netzwerkpfad zum Anbieter und dessen Antwortzeit. Sie trennen die interne Providerarbeit nicht von dieser Übertragung. Die Azure-Route puffert PCM und erstellt den WAV-Container vor der Audioantwort. Die Differenz zwischen Azure-Gesamtzeit und Browser-Headerzeit umfasst unter anderem Authentifizierung, serverseitige Vorbereitung, Proxy und Netz. Der Abstand von Headern bis Downloadende wuchs auf Vercel um 1,327 s beziehungsweise 0,988 s. Browser-Downloadende und Wiedergabestart sind getrennte Ereignisse. Laufzeitumgebung und Syntax variierten, und die ausgegebenen TTS-Texte waren nicht bytegleich. Aus diesen Einzelmessungen lässt sich kein stabiler Engpass für einen Architekturumbau ableiten.

## Praktische Abnahme für Christian

1. Die [geschützte Branch-Preview](https://swahili-flashcards-git-ap-0-3cfc24-chriscross-projects-79715c15.vercel.app/translator) mit dem zugelassenen Vercel-Konto öffnen. Danach mit dem synthetischen Testkonto aus der lokalen Datei `.vercel/q7b-test-login.env` anmelden.
2. **iPhone Safari, Classic, SW → DE.** „Nipe ndizi nne na maembe mawili, tafadhali.“ Im Transkript `Nipe`, `ndizi nne` und `maembe mawili` markieren. Die deutsche Ausgabe soll eine Bitte um vier Bananen und zwei Mangos sein. Mit Katja bei Tempo 1,0 bis zum Ende anhören. Bei einem Fehler zuerst Transkript, dann Übersetzung und dann Audio beurteilen.
3. **iPhone Safari, DE → SW und AUTO.** „Bitte kaufen Sie vier Bananen und zwei Mangos.“ Anschließend in AUTO „Tafadhali usifunge mlango.“ Übersetzungsrichtung, beide Mengen und die Verneinung prüfen. Bei Upload muss hier das bisherige Modell Mini gewählt sein, sofern kein vorhandener Fallback eintritt.
4. **Mac Chrome, Classic, SW → DE.** Den Satz aus Schritt 2 wiederholen und den technischen Report auf den tatsächlich verwendeten Pfad prüfen. Bei normalem WebRTC ist `gpt-live-transcribe` zu erwarten. Ein Upload oder Upload-Rescue mit explizitem Kiswahili soll den Q7c-Kandidaten zeigen. Browser, Pfad und Zeit getrennt notieren.
5. **Mac Chrome und iPhone Safari.** „Dieser Versuch wird verworfen“ nach Aufnahmestart abbrechen und erst danach „Tukutane saa nne asubuhi.“ sprechen. Der verworfene Versuch soll weder Text noch Audio liefern. Für den Folgesatz die traditionelle Zeitangabe, zehn Uhr morgens, im Transkript und Zieltext getrennt prüfen.

Die technische Prüfung eines kurzen Entwicklungssatzes reicht für eine Produktionsfreigabe nicht aus. Reale Gesprächsinhalte bleiben bis zur bestehenden Datenschutzfreigabe ausgeschlossen. Bei systematischen Fehlern, Timeout oder Quota-Stopp zuerst Befunde sichern und keine Serienwiederholung durchführen.
