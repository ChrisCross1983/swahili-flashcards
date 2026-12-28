# AP-02.Q8b.1 – Realtime Quality & Performance Benchmark

## 1. Ergebnis und Entscheidung

**D – GPT Transcribe Upload bleibt bevorzugter Pfad für beide Sprachen.** Der native Chromium-WebRTC-Test mit dem Q8b-Adapter hat kontinuierliche Deltas vor Aufnahmeende auf allen vier Clips belegt. Deutsch blieb inhaltlich korrekt; eine der zwei Kiswahili-Varianten verlor im Realtime-Transkript den Lebensmittel-/Mengenbezug. Der geringere Stop-to-Final-Aufwand kompensierte den frischen Sessionaufbau im beobachteten Median nicht. Ein Sprachprofilwechsel oder eine allgemeine Qualitätsfreigabe ist deshalb nicht gerechtfertigt. Der gerichtete Realtime-Pfad bleibt lokal. Ein späterer gezielter Optimierungsschritt kann Session-Reuse und Qualität untersuchen, wenn der Nutzen den Mehrpreis und die zusätzliche Komplexität rechtfertigt.

## 2. Aufbau, Freigabe und Integrität

Quellcommit `fd09186`, bestehendes Q8b-Profil. Vier bereits von Christian bestätigte synthetische Q5-WAV-Dateien, SHA-256 bytegenau gegen Q8f.5.5 geprüft. Identische Dateien und Einzelsprachhinweise für beide Seiten. Dauer 3,710/5,138/3,855/4,688 s. Kein menschliches Original, kein Holdout. `Q7B_OPENAI_API_KEY` lokal vorhanden und verschieden von `OPENAI_API_KEY`; nur der isolierte Schlüssel verwendet, kein Wert ausgegeben. Keine Änderung von `.env.local`, Production oder F0. Keine Terra-/TTS-Anfrage. Keine Retries.

Runner `scripts/benchmark-translator-realtime.mjs`: lokale Loopback-HTTP-Seite, nativer Headless Chromium, Web Audio `AudioBufferSource` in `MediaStreamAudioDestination`, vorhandener `RealtimeTranscriptionClientV2` aus Q8b in Browser gebündelt, echte WebRTC-Verhandlung mit OpenAI und manueller Commit. Der 24-kHz-PCM-WAV-Upload verwendet die unveränderten Originalbytes, Einzelhint `languages[]` entsprechend dem verwendeten SDK-Array-Multipart-Format. Keine künstliche beschleunigte Wiedergabe oder WebSocket-Emulation. Realtime-Medien werden zwangsläufig vom Browser resampelt/über RTP kodiert; keine Bytegleichheit des Providerinputs behauptet. Der Runner verwendet den Q8b-Transport und dieselbe Session-Konfiguration (60-s-Secret, `far_field`, Einzelhint, manuelle Turngrenze) mit einem lokalen, auf den isolierten Schlüssel beschränkten Credential-Endpunkt. Er ist kein gehosteter kompletter App-Turn und enthält kein Supabase-Auth, kein Terra/TTS und keinen iPhone-Nachweis. Für die Explikation der STT-Qualität wurde Setup bis 12 s zugelassen; für den Produktpfad gilt 3,5 s, daher getrennte Bewertung.

Vor Live wurden Schema-Fixtures (gültiges Secret/Hint, falsche Sprache, fehlendes Secret, gültiges Upload-Textfeld, Fehlerantwort), Audioheader und Hashes geprüft. Erste Dry-Run-Versuche scheiterten providerfrei am Sandbox-Loopback (`listen EPERM`) und am fehlenden Browser-Build-Env-Define (30-s-Timeout). Behoben durch autorisierten Loopback-Zugriff und Ersetzen der Buildzeitvariable. Finaler Dry-Run 0 Provideranfragen, native Audioquelle 3,710 s tatsächlich in 3,723 s abgespielt. Die maximal vier Uploads und vier Secret-/SDP-Sessions wurden anschließend ohne Wiederholung ausgeführt. Antwort-/Eventjournal `.translator-stt-benchmark/q8b1/2026-12-28T14-53-22.767Z/` (Git-ignoriert, private Dateirechte): Upload-JSON vor Parsing, Credential-Rohantwort mit redigiertem Secret, SDP-Antwort und rohe DataChannel-Events vor Ergebnisauswertung. Vier zugeordnet bestätigte Finals, dokumentierte Usage; keine Rohdateien oder Token in Git. Lokaler Clientstandort nicht unabhängig geolokalisiert. API-Aufrufe direkt vom lokalen Rechner, keine regionalen Vercel-Funktionsmessungen.

## 3. Transkriptqualität

| Clip | Bestätigte Referenz | A Upload GPT Transcribe | B Realtime GPT Live Transcribe |
|---|---|---|---|
| SW Daudi | Nipe ndizi nne na maembe mawili, tafadhali. | Ni ipi ndizi nne na maembe mawili tafadhali. | Nipendizi nne na maembe mawili tafadhali. |
| DE Preis | Ich zahle höchstens 25.000 Tansania-Schilling für beide Reifen. | Ich zahle höchstens 25.000 Tansania-Schilling für beide Reifen. | Ich zahle höchstens fünfundzwanzigtausend Tansania-Schilling für beide Reifen. |
| SW Rehema | Nipe ndizi nne na maembe mawili, tafadhali. | Ni pendizi nne na maembe mawili tafadhali. | Nilipendi sinne na maembe mawili tafadhali. |
| DE Termin | Der Termin ist am 18. Juni um 16:20 Uhr. | Der Termin ist am 18. Juni um 16:20 Uhr. | Der Termin ist am achtzehnten Juni um sechzehn Uhr zwanzig. |

WER/CER nach vorhandener Benchmark-Normalisierung (`evaluation.mjs`, `transcriptEdits.ts`): Unicode NFC, Kleinschreibung, Satzzeichen entfernt, Zahlenzeichen erhalten, Zeichenfehler ohne Leerzeichen. Aggregation nach Anzahl Referenzwörter/-zeichen je Sprache.

| Sprache | Upload WER / CER | Realtime WER / CER |
|---|---:|---:|
| DE | 0,0 % / 0,0 % (0/18, 0/84) | 22,2 % / 56,0 % (4/18, 47/84) |
| SW | 28,6 % / 2,9 % (4/14, 2/70) | 35,7 % / 4,3 % (5/14, 3/70) |

DE: Beide Realtime-Transkripte erhalten sämtliche Fakten. Die erhöhten WER/CER stammen ausschließlich aus semantisch gleichwertigen ausgeschriebenen Zahlen und Uhrzeit/Datum; bei manuell formatnormalisierter Bewertung ist DE in beiden Pfaden vollständig und korrekt. SW: Daudi hat im Upload einen eingefügten/entstellten Imperativ; Live verbindet `Nipe ndizi` zu `Nipendizi` (CER 0, Wortgrenze falsch). Beide Mengen und Früchte sind in diesem Fall bei konservativer Interpretation noch erkennbar. Rehema Upload verbindet den Satzanfang falsch, behält aber die vier Bananen/zwei Mangos erkennbar. Rehema Realtime entstellt `Nipe ndizi nne` zu `Nilipendi sinne`; vier Bananen sind nicht mehr eindeutig erkennbar, kritischer Verlust, während zwei Mangos und Bitte erhalten bleiben. Diese Abweichung liegt auf STT-Stufe, keine Aussage über Terra. Satzmodus/Bitte im SW bleibt in allen Varianten zu prüfen; keine automatische Korrektur. Keine Verneinungsreferenz oder traditionelle Kiswahili-Uhrzeit in dieser Stichprobe; diese Gaten bleiben offen. 4/4 Upload-Provider-Sprachangaben korrekt; 4/4 Realtime-Hints bestätigt mit Modellprovenienz und Item-ID, Realtime liefert keine unabhängige Sprachvorhersage. Alle vier Transkripte jeweils in der gewählten Sprache; Fehler in SW keine sprachliche Verwechslung im engeren Sinn.

## 4. Performance (ms)

A: API-Upload-Request ab Absenden der vollständigen WAV bis Antwort; B: Credential-/SDP-Setup, native Wiedergabe in Echtzeit und manueller Commit. Erster Delta-Zeitpunkt ist Beobachtung nach Aktivierung des Senders, noch ohne Final-Item-Zuordnung. Stop = Ende der WAV-Quelle, danach 150 ms kontrollierter RTP-Nachlauf im Benchmark vor Sender-Gate/Commit. Session-/SDP-Zeiten sind Teil des Setups. B Gesamt ab Verbindungsstart bis Final, einschließlich Sprechdauer.

| Clip | A Upload Request | B Secret HTTP | B SDP HTTP | B Setup | B erste Delta ab Aufnahmebeginn | B Aufnahme | B Stop→Final | B Commit→Final | B Gesamt |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| SW Daudi | 2.662 | 860 | 2.605 | 4.799 | 1.814 | 3.709 | 1.127 | 975 | 9.636 |
| DE Preis | 5.392 | 949 | 665 | 2.833 | 1.505 | 5.137 | 1.102 | 951 | 9.072 |
| SW Rehema | 2.445 | 943 | 586 | 2.897 | 1.591 | 3.855 | 869 | 717 | 7.622 |
| DE Termin | 2.079 | 888 | 626 | 2.989 | 1.533 | 4.688 | 1.178 | 1.027 | 8.854 |
| Median | 2.554 | 916 | 646 | 2.943 | 1.562 | 4.272 | 1.115 | 963 | 8.963 |
| P90 nearest rank (n=4) | 5.392 | 949 | 2.605 | 4.799 | 1.814 | 5.137 | 1.178 | 1.027 | 9.636 |

Alle vier B-Turns hatten Delta-Ereignisse vor Audioende. Stop-to-Final gegenüber vollständigem Upload-Request im Median rund 1.439 ms bzw. 56,4 % kürzer, allerdings unterschiedliche Start-/Endgrenzen und der RTP-Nachlauf. Die Session lag bei Daudi mit 4.799 ms über dem Q8b-Produktlimit 3.500 ms. Rechnerisch würde dieser Turn im aktuellen Produktprofil bereits zum Upload wechseln; 3/4 Sessions blieben unter dem Limit (vor Aktivierung). Keiner der vier tatsächlich weitergeführten Benchmark-Turns benötigte technischen Upload-Rescue; der produktive Fallback-Anteil ergibt sich noch nicht aus dieser Stichprobe. Der Rehema-Fall hätte zusätzlich eine inhaltliche Korrektur/gezielte Rescue-Erwägung nötig; keine zusätzliche Anfrage ausgeführt.

Rechnerischer A-Gesamtwert (WAV-Dauer + Upload-Request, ohne Mikrofon-/Recorder-/Browserkosten): Median 6.570 ms, P90 10.529 ms. B tatsächlich gemessener Median 8.963 ms, P90 9.636 ms. B gewinnt bei dieser Rechnung nur den DE-Preisfall; Median um ca. 2.393 ms langsamer. Das ist ein kontrollierter STT-Vergleich mit modell-/transportbedingten Grenzen, kein App-End-to-End-Vergleich. Stop-to-Play wurde bewusst nicht gemessen. Für das Ziel ≤4 s Median blieben bei B medianen 1.115 ms Stop-to-Final rechnerisch 2.885 ms für Translation, TTS und restlichen Clientweg; die P90-Restzeit zum 6-s-Ziel wäre 4.822 ms. Das sind Zeitbudgets, keine beobachteten Stop-to-Play-Werte. Historische Q8f.5.5-Browser- und API-Zeiten sind wegen anderer Messgrenzen nur Kontext und wurden nicht hinzugerechnet.

## 5. Zuverlässigkeit und Verbrauch

4/4 Uploads und 4/4 WebRTC-Transkriptionssessions technisch erfolgreich, genau vier Client-Secrets und vier SDP-Verhandlungen, keine Retries, keine weiteren KI-Aufrufe. Die bestehenden Offline-Mocks wurden erneut gezielt ausgeführt: 89/89 Tests in vier Dateien (Session-Route, Adapter, Classic-Manager, Classic-Translation-Pipeline). Sie decken Fehler, Abbruch, zeitversetzte/duplizierte Events, Finalbindung, Vorgaben, Sprecherwechsel und sequenziellen Audio Rescue ab. Reale Fehlerfälle wurden nicht absichtlich kostenpflichtig erzeugt. Setup-Deadline des echten Produktmanagers wurde bei der Auswertung getrennt berücksichtigt.

Gemeldete Audio-Usage: A 4+6+4+5 = 19 s, B 4+6+4+5 = 19 s. Bei den zuvor verifizierten Modellpreisen 0,0045 bzw. 0,017 USD/min ergibt das A 0,001425 USD, B 0,005383 USD, zusammen **0,006808 USD geschätzt**. Die tatsächliche Abrechnung einschließlich etwaiger Sessionkosten wurde nicht unabhängig abgeglichen. Reserve <0,20 USD aufgrund der maximal vier begrenzten Kurzsessions plus vier Uploads, keine Tarifwechsel. Quellen: [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe), [GPT Live Transcribe](https://developers.openai.com/api/docs/models/gpt-live-transcribe), [Realtime-Transkription](https://developers.openai.com/api/docs/guides/realtime-transcription).

## 6. Nächster Schritt

Upload bleibt das verlässlichere gemeinsame Produktprofil. Die lokale Realtime-Variante ist für einen späteren eng begrenzten Architektur-Spike erhalten: zunächst Setup-Latenz und Session-Reuse offline untersuchen, SW-Qualitätsgate gegen die bereits bestätigten menschlichen Q8f.2-Pflichtfälle nur nach passender Verarbeitungs- und Kostenfreigabe. Keine allgemeine neue Modellsuche und kein automatischer Wechsel nur aufgrund der deutschen Zahlenformatierung. Bis mindestens vergleichbare Bedeutungsgenauigkeit (einschließlich vier Bananen, traditionelle Uhrzeit und Verneinung) sowie echter Button-to-Playback-/Stop-to-Play-Nutzen belegt sind, bleibt Realtime experimentell. Q8f.5.6-Frankfurt-Preview bleibt der praktische Referenzstand. Keine Bereitstellung oder Production-Aktivierung in Q8b.1.
