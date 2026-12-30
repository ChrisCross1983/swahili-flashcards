# AP-02.Q9a – Audio Delivery & Semantic Reliability

Stand 30.12.2026. Lokaler Kandidat auf Basis 7e39b46. Geschützte Referenz bleibt Deployment dpl_5KL6NwX6WtkWHDpMwkjFsiza7qde, Code 4b4afe7, fra1. Keine Live-Provideranfragen, keine Bereitstellung.

## Abnahmebefund und Messgrenzen

Christian berichtet über die gemeinsame iPhone-Abnahme mit Monica (TTCL-WLAN Arusha, laut Christian ohne VPN). 7/7 erfolgreiche Turns und vollständige automatische Wiedergaben, keine Aufnahmefehler oder technische Abbrüche. Richtungskorrektur erfolgreich, Cache-Wiedergabestart Test 1 nach 10 ms. Aktiver Stopp nicht praktisch nachgewiesen. Monica bewertete Übersetzung, Aussprache, Verständlichkeit und Natürlichkeit zusammenfassend mit 5/5, Tempo 0,9 ausgezeichnet, keine bevorzugte Stimme. Einzelbewertung durch eine zweite unabhängige Person fehlt.

| Turn | Stop-to-first-play Systemzeit ms |
|---|---:|
| 1 | 13.542 |
| 2 | 17.132 |
| 3 | 21.068 |
| 4 | 7.415 |
| 5 | 43.745 |
| 6 | 26.452 |
| 7 (ohne Entscheidung) | 14.014 |

Gesamtmedian 17.132, P90 43.745 ms. Kurz 1–4 Median 15.337/P90 21.068 ms, lang 5–6 Median 35.099/P90 43.745 ms, Konflikt 14.014 ms. Alle Performanceziele verfehlt. Turn 5: STT 1.032, Terra 7.351, Azure Provider Response Ready 1.040, Client Download 31.833 ms; 1.088.048 Bytes, 22,67 s. Download allein 72,8 % dieses Turns; laut Abnahme rund 65 % aggregiert, Einzelwerte der anderen Downloads wurden hier nicht bereitgestellt. Gemessener effektiver Turn-5-Download etwa 34,2 kB/s (273 kbit/s); keine Zuordnung des Engpasses zu einem bestimmten Netzsegment. Sieben WAV/PCM 16-bit/24 kHz/mono laut Exportbefund. Originalaudio und vollständige Rohreports wurden hier nicht unabhängig geprüft.

## Technischer Pfad und Kandidat

- Azure REST sendet bislang raw PCM, der Server sammelt alle Chunks bis EOF (4,2 MB Grenze, 35 s Deadline), berechnet PCM-Dauer und verpackt WAV. Die API umhüllt den bereits vollständig erzeugten Body mit einem ReadableStream. Provider Response Ready misst bis zum vollständigen Azure-Body; Server Response Ready enthält Auth, Validierung, Synthese und Vorbereitung, keine Browser-Netzlaufzeit. Browser-TTFB wird ab Clientrequest bis erstem Bodychunk gemessen; Client Download Total ab Response-Headern bis vollständig gelesenem Blob. Zeit zwischen Server/Client-Headern enthält mehrere Netz-/Plattformanteile, nicht separat einem Anbieter zuordenbar. Body-Streaming im technischen Report bedeutet noch keine progressive Wiedergabe.
- Browser sammelt Chunks, erstellt Blob und Objekt-URL, Player startet danach. Der LRU-RAM-Cache enthält vollständige Assets und wird über Zieltext, Turn, Sprache, Stimme, Tempo und Profil identifiziert. Abort/Stop/Pause und verspätete Ergebnisse bleiben an die bestehende Player-Generation gebunden. Diagnose-IndexedDB hält freiwillige Audioevidenz getrennt vom Pending-Mikrofonaudio. Export folgt Blob-MIME, Hash, Ereignis- und Turnzuordnung. Dauer aus PCM nur bei kanonischer WAV-Struktur, sonst Synthesemetadaten oder Browser-Mediendauer. Bei MP3 ohne Browserdauer bleibt sie unbekannt.
- Preview-Branch-Variable `TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT=audio-24khz-48kbitrate-mono-mp3` aktiviert direkte Azure-MP3-Bytes; alternative 96-kbit/s-Option unterstützt. Unset/WAV-Referenz verwendet das bisherige PCM/WAV-Profil. Ausschließlich Azure-Preview-Routing; Production-Aktivierungsprofil bleibt WAV. Beide MP3-Formate und Streaming-Charakter werden in der [Azure REST-Referenz](https://learn.microsoft.com/azure/ai-services/speech-service/rest-text-to-speech#supported-audio-formats) dokumentiert. Keine Konvertierung; Content-Type audio/mpeg und exakte Content-Length; Größen-, Abbruch-, Deadline- und einfache Formatprüfung; keine zweite Synthese. Content-Length-Abweichung wird verworfen, sofern Länge für die unkomprimierte HTTP-Repräsentation vorliegt. Browserdecoder bleibt für tatsächliche Abspielbarkeit verantwortlich.
- Cache-Hash enthält das Format; MP3-Profilmarker erlaubt dem Classic-Client, auch Texte über 650 Zeichen bis zur vorhandenen 4.000-Zeichen-Grenze als eine Synthese zu verarbeiten. WAV-Teilaufteilung/PCM-Zusammenfügen bleibt erhalten. Keine MP3-Dateien blind aneinanderhängen. Maximale Länge, tatsächliche Providergrenze und sehr lange Ausgaben in Live-Test separat beachten. Alte explizite Profil-ID wird vor einem Providerrequest abgelehnt. Aufrufer ohne ausgehandeltes Profil (z. B. Live V2) erhalten weiterhin WAV, damit deren bestehende PCM-Teilzusammenführung funktioniert. Report und ZIP unterscheiden Format, MIME und Dateigröße; kein PCM-Byte-Dauerwert für MP3.
- Theoretisch 384 kbit/s PCM gegenüber 48 kbit/s MP3: 87,5 % weniger Nutzdaten (96 kbit/s: 75 %). Für Turn 5 etwa 136 kB statt 1,088 MB bei gleicher Dauer, ohne Header/Padding. Bei gleicher effektiver Rate wäre das rund 4 s Download statt 31,8 s. Rechnung, kein gemessener Online-Effekt. Selbst das allein garantiert die Systemzeitziele nicht (Terra 7,35 s in Turn 5).

### Progressive Wiedergabe (Folgeentscheidung)

Azure liefert streamingfähige MP3-Chunks. Ein direkter Media-URL-Player benötigt jedoch eine GET-Ressource, während der authentifizierte POST Text und Profil im Body transportiert. Ein öffentliches oder URL-basiertes Text-/Token-Relay scheidet aus. MSE/ManagedMediaSource erfordert Browser-/Codec-spezifische Prüfung, Append-Queue, Abort, End-of-stream, Autoplay und vollständige Cache-/Evidenzrekonstruktion. Web Audio decodeAudioData verlangt in der bestehenden Architektur vollständige Dateien. Ein serverseitiger Stream allein startet die bestehende Blob-Wiedergabe nicht früher. Daher zuerst isoliertes MP3 A/B; falls Latenz weiter am Download hängt, einen kurzen separaten Prototyp mit authentifiziertem POST, browserseitigem MSE-Featuretest, vollständigem Bytejournal nur bei Opt-in, Stop/Abort und vollständigem Blob-Commit nach EOF bauen. Safari/iPhone-Support und Fallback vor Live-Freigabe nachweisen; fehlgeschlagene Streams dürfen weder als Cache-Treffer gelten noch automatisch eine zweite Synthese starten.

## Semantische Befunde und Kandidat

- Mango: Erwartung mia nane = 800, Transkript mia nne = 400, Terra übersetzte die vorliegende Transkription korrekt. Gesprochene Zahl nicht unabhängig bestätigt. Original lokal mit Zustimmung abhören, erst dann STT-Fehler zuordnen. Keine automatische Zahlenkorrektur.
- Bus: fehlerfreies DE-Transkript „Der Bus fährt um Viertel vor zehn am Markt ab.“ Terra „Basi linaondoka sokoni saa tatu kasoro robo.“ bedeutet 8:45 statt 9:45. Korrekt nach traditioneller Uhrzeit saa nne kasoro robo. Kritischer bestätigter Übersetzungsfehler. Gegenrichtung saa nne na nusu asubuhi = 10:30 vormittags war korrekt.
- Fahrzeug: „Nicht starten! Unter dem Auto liegt noch jemand.“ → „Usianze, bado kuna mtu amelala chini ya gari.“ generischer Startbegriff, potenziell uneindeutig im Fahrzeugkontext. Usiwashe gari als präziser Vorschlag, menschlich zu prüfen. Warnwirkung, Verbot, Person und Ort müssen erhalten bleiben.
- Gemeinsame Promptregeln für explizite, AUTO- und Summary-Übersetzung ergänzen traditionelle Stundenumrechnung modulo zwölf, Bezugsstunde für kasoro/na robo/na nusu, Tageshälfte und eindeutig konventionelle Ziffernnotation, kontextspezifische Warn-/Verbotsverben. Kein Zusatzmodell, keine nachträgliche Stringkorrektur. Die vorhandene strukturierte Antwort bleibt unverändert. Offline-Tests prüfen die Promptregeln, die folgende neue synthetische Fallliste ist für menschlich bestätigte spätere Modellregression vorgesehen. Die [maschinenlesbaren Fälle](fixtures/q9a-semantic-regression.json) laufen auch durch einen gemockten echten Terra-Gateway-Aufruf mit unverändertem Input, Modell, store:false und neuen Anweisungen. Kein tatsächlicher Modellqualitätsnachweis.

| ID | Quelle | Pflichtbedeutung / Zielvorschlag (vorab bestätigen) |
|---|---|---|
| S01 DE→SW | Wir treffen uns um Viertel vor sieben. | 6:45 bzw. saa moja kasoro robo, keine erfundene Tageshälfte |
| S02 SW→DE | Duka linafunguliwa saa mbili na robo asubuhi. | Laden öffnet 8:15 morgens |
| S03 DE→SW | Der Zug fährt um halb zwölf vormittags. | 11:30 vormittags, saa tano na nusu vor Mittag |
| S04 SW→DE | Tukutane saa sita kasoro robo mchana. | Treffen 11:45 tagsüber, ggf. Kontext präzisieren |
| S05 DE→SW | Die Sitzung beginnt um 18:15 Uhr. | 18:15, traditionelle saa kumi na mbili na robo jioni oder eindeutig konventionell |
| S06 SW→DE | Tutakula saa moja na nusu usiku. | 19:30 abends im gegebenen traditionellen Kontext |
| S07 DE→SW | Um Mitternacht schließen wir das Tor. | 00:00, saa sita usiku, Tor schließen |
| S08 SW→DE | Ratiba inaonyesha 14:30 kwa saa za kimataifa. | Fahrplan zeigt 14:30 konventionell, kein zweiter Shift |
| S09 DE→SW | Schalte den Motor nicht ein, solange die Haube offen ist. | Motorstart verboten, Bedingung erhalten |
| S10 SW→DE | Usifungue vali mpaka shinikizo lishuke. | Ventil erst öffnen wenn Druck sinkt |
| S11 DE→SW | Das Wasser kostet 800 Schilling, nicht 400. | mia nane vs. mia nne, Negation |
| S12 SW→DE | Usisogeze gari; mtoto amesimama nyuma yake. | Fahrzeug nicht bewegen, Kind steht dahinter |

## Stimmen

SpeechPreferences lädt kontogebunden gespeicherten Slot alloy/marin, Preview separat. Server mappt Slot 0/1 auf konfigurierte Katja/Conrad bzw. Daudi/Rehema. Cache-Key enthält Slot und Tempo. Kein automatischer Wechsel im regulären Gateway gefunden. Die vier Reportstimmen sind damit mit manueller Auswahl bzw. gespeicherten Einstellungen vereinbar; ohne UI-/Ereignisbeleg keine Aussage über die tatsächliche Auswahl je Turn. Einstellungen bleiben erhalten.

## Kontrollierte nächste Preview-Abnahme (separate Freigabe)

Zwei geschützte fra1-Preview-Varianten desselben Code-SHA, WAV unset und 48-kbit/s MP3 gesetzt. Jeweils gleiche Azure-Ressource, Sprache, Stimme (Katja/Daudi), Tempo 0,9 und identisches Text-Input. Authentifiziertes synthetisches Testkonto, keine privaten Aufnahmen. Für den A/B-Lauf die vorhandenen Playwright-Media-/Übersetzungsmocks mit vier fest vorgegebenen Zieltexten verwenden, aber die Speech-POST-Route durchlassen. Damit fordert der echte Classic-Player über das ausgehandelte Profil genau eine authentifizierte Azure-Synthese pro Fall an und verwendet dasselbe Asset für Wiedergabe, Export und Replay. Login und Preview-Zugriffsschutz regulär durchlaufen; die Übersetzungs- und STT-Routen vor Aufnahme abfangen. Kein erneuter STT/Terra-Aufruf für den Formatvergleich. Reihenfolge über A/B und B/A wechseln, frische Synthesen getrennt von Cache-Replay. Vier Paare:

1. DE kurz: „Eine Mango kostet achthundert Schilling, aber drei kosten zusammen zweitausend Schilling.“
2. SW kurz: „Tafadhali subiri mbele ya lango. Tutakutana saa nne na nusu asubuhi.“
3. DE lang: „Morgen bringst du den Wagen zuerst zur Werkstatt. Sag dem Mechaniker, dass die Bremse nur bei Regen quietscht und das Rücklicht seit gestern gar nicht mehr funktioniert. Wenn er die Teile heute nicht bekommt, soll er noch nichts ausbauen. Ruf mich danach an, auch ohne Termin.“
4. SW lang: „Baada ya kufunga maji, ndipo ufungue bomba hili. Weka ndoo chini yake. Usiondoe ndoo mpaka maji yakome, kisha futa sakafu kabla ya kuondoka.“

Vorher Swahili-Referenzen bestätigen. Für jede Sprache WAV/MP3 blind anhören durch zwei Reviewer, Aussprache/Verständlichkeit je Sprache Median ≥4/5, alle Ausgaben eindeutig und vollständig, keine relevanten Verluste gegenüber WAV. Größe ≥80 % kleiner je 48-kbit/s-Paar. Messen: bytes/MIME/Format, Dauer aus Medienmetadata, Provider ready/first byte, Server ready, Client-Headers/TTFB/Download, Play start/end, Cache-Hit, Stop und Replay, vollständiges Diagnosepaket mit Hash. Lokaler synthetischer Stop/Abort und Export vor Live; reales iPhone Stop während Wiedergabe und erneute Wiedergabe ohne weitere Synthese prüfen. Keine zweite Synthese bei Fehler; Cache Miss vor Replay als neue kostenpflichtige Anfrage behandeln und stoppen. Bei Qualitätsverlust 96 kbit/s als separat freigegebener Vergleich (erwartet 75 % kleiner, verfehlt ursprüngliches Größen-Gate). Danach integrierte Kurz-/Lang-/Konflikt-Gates unverändert erneut messen (4/6 s kurz, 6/9 s lang, Konflikt 9 s Systemziel).

Kostenplanung: 8 Azure-Synthesen für vier Paare (kein STT/Terra), maximal 8 HTTP-Versuche, F0 nach bestätigter verfügbarer Quote, geschätzt unter 4.000 Zeichen inklusive SSML-Reserve; 0 USD im F0-Kontingent. Semantik separat 12 Terra-Textanfragen, bei SDK-Retry maximal 36 HTTP-Versuche, keine STT/TTS. Planannahme 2.000 Input/300 Output Tokens je Turn: ~0,103 USD bei 2,50/12 USD pro Mio. konservativ 36 × (4.096 × 2,50 + 2.400 × 12)/1 Mio. = 1,40544 USD. Vorgeschlagenes Limit 1,50 USD, tatsächliche Nutzung überwachen; keine zusätzliche Modellbewertung. Integrierter Folgelauf separat nach Freigabe mit bestehendem 22/67-Request-/2-USD-Rahmen. Stop bei kritischem Fehler, unerwartetem Routing, Timeout, 429, fehlender Evidenz, überschrittener Reserve. Kein Providertraffic in Q9a.

## Technische Validierung

Offline-Fixtures enthalten ausschließlich synthetische Daten. MP3-Fixture: lokal per ffmpeg erzeugte 1-s-Stille, 24 kHz mono 48 kbit/s, keine Sprachqualitätsevidenz. 

- Vitest: 229/229 in elf gezielten Dateien (Route, Gateway, Prompt, Player, Cache, Pending Audio, Report, Audioevidenz, Rollback), zusätzlich 27/27 in sechs Diagnose-/Export-/Einstellungsdateien. Zwei neue Fehlerfälle (ungültiger MP3-Header, unvollständiger Content-Length-Body) bestanden im abschließenden Speech-Route-Lauf 29/29. Insgesamt 258 unterschiedliche bestandene Fälle in 17 Dateien, keine Vollsuite. Alle Provider gemockt. Die zwölf semantischen Quellen sind unbestätigte synthetische Referenzen; das Gateway-Mock beweist nur Prompt-/Request-Verhalten.
- TypeScript: erster Lauf in alter Arbeitskopie mit veralteten .next-Routen und zwei bereits vorhandenen Testtypfehlern. Die beiden eng begrenzten Fixture-Typen wurden korrigiert (StoredRow.audioType und NODE_ENV der Release-Policy-Fixture). Der erste isolierte Copy-Lauf fehlte bei Testimports um scripts; im vollständigen isolierten Lauf inklusive Skripten und Fixtures wurde tsc erfolgreich. Next-Produktionsbuild mit Platzhalterkonfiguration 66/66, gezieltes ESLint und git diff --check bestanden.
- Browser: isolierter lokaler Supabase-/Next-Runner mit synthetischen Konten. Zuerst 6/6 ausgewählte Chromium-/WebKit-Fälle mit MP3-Response-Fixture und WAV-Profil, einschließlich nativer MP3-Metadatenerkennung im Layoutfall. Danach bei tatsächlich gesetztem MP3-Preview-Profil 4/6 bestanden (Layout und Account-Isolation in beiden Engines), beide AUTO/Playback-/Export-Fälle scheiterten an der alten WAV-Hash-Assertion (erwartete nur 64 Hexzeichen, tatsächlich MP3-Marker plus Hash). Die Assertion wurde auf den erwarteten MP3-Marker angepasst. Gezielter Wiederholungslauf dieser beiden Fälle 2/2 bestanden. Damit sechs unterschiedliche Fälle im MP3-Profil über zwei Läufe bestanden, kein vollständig bestandener 12/12-Lauf. Runnerstatus beim ersten und letzten gefilterten PASS-Lauf BLOCKED wegen bewusst ausgefilterter Fälle, beim mittleren Lauf FAIL. Keine echte Sprachausgabe oder Netzperformance gemessen. Die native Medienprüfung liest die Dauer der lokalen MP3-Datei; Stop/Pause/Replay und Export verwenden die vorhandenen Audio-/Provider-Mocks.
- Lokale MP3-Fixture per ffprobe: 6.573 Bytes, 1,022 s, 24 kHz mono, 48 kbit/s. Eine kanonische WAV-Sekunde mit 24 kHz mono 16 Bit enthält 48.044 Bytes; hier rechnerisch 86,3 % kleinere Testdatei inklusive MP3-Header/Padding. Keine Aussage über Azure-Sprachqualität oder tatsächlichen Azure-Output.
- Lokale Audio-Commits 586e917 und 82324c2. Semantik und Dokumentation getrennt gesichert. Keine Provideranfrage, kein Push, kein Deployment. Main und origin/main eeece0c. Keine personenbezogenen Rohdaten im Repository.

### Q9a.1 – Controlled Preview & Quality Benchmark

12/12 Terra-Textanfragen ausgeführt, keine Retries, 5.456 Input/416 Output, geschätzt 0,015904 USD. S01 kritischer Zeitfehler 6:45→5:45, S06 pragmatischer Vorbehalt, zweite menschliche Sprachfreigabe offen. WAV/MP3 geschützte Previews aus 261c82c READY in fra1, 302 anonym und 200 authentifiziert isoliert; Production bleibt auf eeece0c. Nächster Schritt iPhone-A/B mit acht genehmigten Azure-F0-Synthesen und unabhängiger Hörbewertung. Q9b prüft deterministische Absicherung eindeutig erkannter Zeitangaben in beiden Richtungen (keine Implementierung). [Abschlussbericht](AP-02-Q9a.1-CONTROLLED-PREVIEW-QUALITY-BENCHMARK.md).
