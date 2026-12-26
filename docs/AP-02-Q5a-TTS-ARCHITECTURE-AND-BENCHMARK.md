# AP-02.Q5a · TTS-Architektur und Hörbenchmark

## Entscheidung und Umfang

Der produktive Audiopfad und seine Modellwahl bleiben bestehen. Q5a liefert einen lesenden Audit, einen synthetischen Korpus, einen lokal begrenzten Benchmark und eine verblindete Hörbewertung. Es wurde keine neue Sprachsynthese beauftragt. Der erste kontrollierte Vergleich in Q5b sollte **GPT-Realtime-2.1 mini gegen GPT-Realtime-2.1** mit derselben Stimme und bei Tempo 1,0 messen. Mini ist die vorhandene Referenz mit geringem Integrationsaufwand. Das Vollmodell testet, ob ein leistungsfähigeres Modell die sprachlichen Probleme bei gleichem Transport reduziert. **Azure Speech Standard Neural (sw-TZ)** ist die dritte Option, falls die tansanische Aussprache bei beiden OpenAI-Modellen unter dem Gate liegt oder eine stärkere regionale Stimme benötigt wird. Dieser Arm erfordert eine separate Provider- und Datenschutzentscheidung.

Die unabhängige Sprachabnahme der Übersetzung bleibt offen. Für Q5 werden eingefrorene Zieltexte direkt gesprochen. So kann ein STT- oder Übersetzungsfehler die Modellbewertung der Sprachausgabe nicht verfälschen.

## Tatsächliche Architektur und Deployment-Evidenz

| Pfad | Bestätigt im Code und in der Historie |
|---|---|
| Vor AP-01.3 | Vor `f5399ad` war `gpt-4o-mini-tts` mit `alloy` und MP3 der reguläre Speech-API-Pfad. HTTP-Audio wurde serverseitig durchgereicht und im Browser vollständig zum Blob gelesen. |
| `main` und aktuelle AP-02-Preview-Branch-Konfiguration | Beide enthalten die Realtime-Vorgabe `gpt-realtime-2.1-mini`. `NEXT_PUBLIC_TRANSLATOR_TTS_MODE=legacy` würde den alten HTTP-Pfad als Deployment-Profil wählen. Produktion auf `main` schaltet den qualifizierten First-Sentence-Pfad ein. Die normale Preview von `ap-02/translator-reliability-ux` hat diesen Pfad und den QA-Query-Override gemäß Branch-Regeln aus. Die geschützte Q3c-STT-Konfiguration ändert die TTS-Auswahl nicht. |
| Tatsächliche öffentliche Deployments | Die Production-Translator-Seite antwortete anonym mit HTTP 200. Die zwölf öffentlich geladenen JS-Dateien lieferten keinen TTS-Profil- oder Commitnachweis. Vercel CLI konnte ohne Authentifizierung weder die aktuelle Deployment-Zuordnung noch die Environment-Overrides lesen. Der historische Spike-Link lieferte HTTP 404. Damit ist die Realtime-Vorgabe des eingecheckten Release-Codes belegt. Ein aktueller produktiver Synthese-Nachweis oder die Auflösung eines möglichen Deployment-Overrides lag in Q5a nicht vor. |
| Spezielle Previews | Die Branch-Gates erlauben First-Sentence auf `ap-01.3/tts-feasibility` und `spike/first-sentence-fast-tts`. Nur der Spike erlaubt die QA-Abfrage `ttsMode`. Dort bedeutet `legacy` kontinuierliche Wiedergabe statt First-Sentence und ist vom Modellprofil `NEXT_PUBLIC_TRANSLATOR_TTS_MODE` zu unterscheiden. Der historische `perf/translator-region-fra1-test`-Branch enthält separat eine direkte Realtime-WebRTC-Ausgabeprobe mit Mini/Alloy und einer normalen Classic-Speech-API mit damaligem Modell. Dieser Probe-Pfad ist im aktuellen AP-02-Branch nicht vorhanden. |

### Datenfluss

1. **Eingang und Gateway.** Classic und Live V2 nehmen den finalen Übersetzungstext und verwenden `requestTranslatorSpeech` zum authentifizierten `POST /api/translator/speech`. Die Node-Route prüft Sprache (`de`/`sw`), Stimme, Tempo, leeren Text und maximal 4.000 Zeichen nach Trim. Antworten sind `private, no-store`. `GET` derselben Route liefert korrelationsbezogene, authentifizierte Diagnostik. [Speech-Route](../src/app/api/translator/speech/route.ts) · [Client](../src/lib/translator/speechClient.ts)
2. **Transport.** `TranslatorSpeechGateway` kapselt `synthesize`. Der produktive OpenAI-Adapter setzt dieselbe wortlauttreue, sprachspezifische Sprechvorgabe. Realtime öffnet pro Teil einen serverseitigen `ws` zur GA-API, setzt `session.update` mit Stimme, Tempo und PCM24k und sendet Text per `response.create` mit `conversation: none`. Er prüft Base64-Deltas, Audio-Ende, erfolgreichen Response-Abschluss, nichtleeres Audio und Größenlimit. Für den Produktadapter gelten 4.096 Output-Tokens, 4,2 MB Audio und 52 Sekunden Timeout. `wav()` setzt einen kanonischen 44-Byte-Header für PCM16 LE, Mono, 24 kHz, 48 kB/s. Realtime wird erst nach vollständiger Generation und normalisiertem Transkriptabgleich als WAV weitergegeben. Legacy liefert gestreamtes MP3 über den HTTP-Speech-Endpunkt. Der darauf wartende Browser baut in beiden Fällen zuerst den vollständigen Blob. [Gateway](../src/lib/translator/server/speech.ts) · [Realtime WS](../src/lib/translator/server/realtimeAudio.mjs) · [Produktadapter](../src/lib/translator/server/realtimeSpeech.ts)
3. **Lange Turns.** Im Realtime-Profil zerlegt der Client Texte über 650 und bis 4.000 Zeichen in serielle Requests. Die Heuristik bevorzugt einen ausreichend späten Satzschluss, sonst eine Wortgrenze. Das WAV-Merging prüft Format, Header und PCM-Länge, schreibt die Gesamtlängen neu und hängt PCM unverändert aneinander. Pausen, Crossfade und Lautheitsangleichung werden dabei nicht berechnet. Der Legacy-Client verwendet diese PCM-Zusammenführung nicht. First-Sentence ist ein zusätzliches Classic-Verfahren für geeignete vollständige Texte. Ein kurzer erster Satz kann separat abgespielt werden, während der Rest vorbereitet wird. Für den Übergang wird das Mediaelement weiterverwendet. Der dokumentierte Fallback auf kontinuierliches Playback greift nur in bestimmten Fehlern vor dem ersten hörbaren Segment. [Text-/WAV-Teile](../src/lib/translator/speechParts.ts) · [First-Sentence-Filter](../src/lib/translator/firstSentenceFastTts.ts) · [Segmentplayer](../src/lib/translator/firstSentenceSpeechPlayer.ts) · [Hook und Fallback](../src/lib/translator/useTranslatorSpeech.ts)
4. **Stimme, Tempo und Wiedergabe.** Das Produkt erlaubt `alloy` und `marin`, regulär Alloy. Der Classic-Standard beträgt **0,85** bei **0,80–1,20** in 0,05-Schritten. Die gewünschte Geschwindigkeit wird einmal zur Synthese weitergegeben, bei Realtime als Output-Speed, im Legacy-Adapter als HTTP-`speed`. Im untersuchten Playerpfad gibt es keinen zweiten `playbackRate`-Multiplikator. Ob 0,85 die hörbare Dauer proportional verändert, muss gemessen werden. Classic nutzt einen speicherbegrenzten Cache pro Player mit Modellprofil, Stimme, Tempo, Sprache, Turn-ID und Text im Schlüssel. Pause erhält die Position. Stop setzt das Audio zurück und bricht offene Requests ab. Bei Dispose werden Blob-URLs freigegeben. Operations- und Attempt-IDs entwerten späte Antworten. Live V2 nutzt den gleichen HTTP-Speech-Client mit eigener Queue/Playback-Steuerung. Legacy Live V1 mit Realtime-Übersetzungsaudio ist ein eigener Pfad außerhalb dieses Synthesevergleichs. [Tempo und Cache-Key](../src/lib/translator/speechSpeed.ts) · [Classic-Player](../src/lib/translator/translatorSpeechPlayer.ts) · [Live V2](../src/lib/translator/live/v2/liveV2Client.ts)
5. **Fehler und Diagnostik.** Es gibt keinen automatischen Modellfallback von Realtime zu Legacy. Der Legacy-Schalter wirkt beim Deployment. Ein Realtime-Protokollfehler, vorzeitiger Socket-Abschluss, Timeout oder normalisierter Transkript-Mismatch beendet die Synthese. Audio-Deltas können bereits erzeugt und potenziell berechnet worden sein. Modellanforderung, gemeldetes Modell, Stimme, Tempo, MIME, Dauer, Bytes, Usage und Provider-Zeitstempel sind für Realtime im Metadatenpfad vorhanden. Gemeldetes Modell stammt aus der Session, die Stimme ist die angeforderte Stimme. Beim Legacy-Pfad fehlt die vergleichbare durchgehende Usage-/Snapshot-Provenienz. Der bestehende Diagnoseexport behandelt Aufnahmeaudio separat und prüft Consent und Zuordnung. Ein lokaler TTS-WAV-Export stammt aus dem Benchmark. Das Produkt exportiert damit kein aus Synthese stammendes Audio. [Metadaten](../src/lib/translator/server/speechDiagnostics.ts) · [Diagnosepaket](../src/lib/translator/diagnosticBundle.ts)

## Fehler- und Qualitätsaudit

| Beobachtung | Evidenz und Abgrenzung |
|---|---|
| Realtime kann langsamer starten | Im vorhandenen lokalen Sechs-Fälle-Archiv bei Alloy/1,0 lieferten beide Modelle 6/6 Audios. Legacy-Median erster Audiobyte/komplett **848/1.682 ms**, Realtime Mini **2.907/3.550 ms**. Andere Zeitpunkte, kleine Stichprobe und keine verblindete Sprachbewertung. Der Mediansprung ist für diese Messung beobachtet. Er beweist weder ein allgemeines Latenzverhältnis noch schlechtere Aussprache. |
| WebKit-/Segment-Lifecycle | Der ältere progressive MP3-Spike scheiterte an stabiler iPhone-Mediabehandlung und Range-Verhalten. Ein separater historischer Fall zeigte verspätet gestartete zweite Segmentwiedergabe. Das sind Wiedergabeprobleme. Eigene Q5a-Browsertests laufen mit stummen Dateien oder Mocks und prüfen diesen Laufzeitvertrag. Die [Segment-2-Analyse](../reports/2026-10-08-translator-first-sentence-segment2-playback-root-cause.md) und der [Latenz-Audit](../reports/2026-10-07-translator-segmented-tts-latency-audit.md) halten ältere Geräte- und Netzbeobachtungen fest. |
| Kurze und lange Texte | Ein neuer Socket je Teil und vollständiges Puffern sind strukturelle Latenzfaktoren. Serielle Teile können Prosodie oder Randpausen verändern. Der WAV-Header und die Byteprüfung erkennen Formatfehler. Fehlende oder doppelte Wörter und hörbare Artefakte an den Segmentgrenzen sind damit nicht nachgewiesen. |
| undeutlich, unnatürliche Betonung, Kiswahili | Nutzerbeobachtungen sind Ausgangsbefunde. Voice-Eignung, modellbedingte Aussprache, Daueränderung, Wort-/Satzsegmentierung und Kontext sind Hypothesen. Normalisierte Providertranskripte ignorieren u. a. Satzzeichen und können Zahlendarstellungen unterschiedlich behandeln. Selbst ein exakter Textabgleich prüft weder Betonung noch tatsächliche Artikulation. |
| Anfang/Ende, Tempo und Sprachkontext | Die technische Pipeline trimmt Text und bevorzugt Segmentgrenzen, sie expandiert im Synthesepfad keine Zahlen nach Region. Abgeschnittene Wörter, hörbare Naht, falsche Zahlinterpretation oder inkonsistente Pausen bleiben mögliche Ursachen. Q5b muss Anbieter-WAV, zusammengesetztes WAV und Browser-Wiedergabe getrennt vergleichen. Dieselbe Providerdatei auf Chromium und WebKit isoliert den Clientanteil. |

## Modellmatrix · offizielle Eigenschaften

Preise in USD, Stand 24.12.2026. Pro Audiominute bei Realtime wird der dokumentierte Rechenwert von 1.200 Output-Audio-Tokens verwendet. Texttokens, Cache- und Regionalaufschläge kommen gegebenenfalls hinzu. Bei Zeichenpreisen ist eine Audiominute erst nach Kenntnis der tatsächlich gesprochenen Zeichen pro Minute belastbar. Angaben zur Modelllatenz sind keine Messung aus Arusha.

| Anbieter und Modell | Sprachen und Stimmen | Streaming, Tempo und Grenzen | Kosten, Laufzeit und Eignung |
|---|---|---|---|
| OpenAI `gpt-4o-mini-tts` | Speech-Guide nennt Deutsch und Swahili, keine separate Zusage für `sw-TZ`. 13 eingebaute Stimmen je aktueller Speech-Referenz, darunter Alloy und Marin. | HTTP-Audiostream, Wave/PCM/MP3 u. a. Speed 0,25–4. API 4.096 Zeichen, Modell 2.000 Input-Tokens. | 0,60/M Input, 12/M Audio-Out. Historische Anbieter-Schätzung etwa 0,015 USD/min. Vorhandene Integration, aber **Shutdown 06.01.2027**. Nur vorhandenes Archivmaterial als historischer Anker. [Sprachen und Formate](https://developers.openai.com/api/docs/guides/text-to-speech) · [Modell](https://developers.openai.com/api/docs/models/gpt-4o-mini-tts) · [API](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create) · [Abschaltungen](https://developers.openai.com/api/docs/deprecations) |
| OpenAI `gpt-realtime-2.1-mini` | Produkt unterstützt de/sw als Anweisungsprofil. Modellseite nennt Audio, aber keine dedizierte `sw-TZ`-Stimme oder separate Aussprachegarantie. Realtime bietet unter anderem Alloy, Marin und Cedar. | Realtime-Audio-Deltas über WS, Speed 0,25–1,5 auf Session-Ebene, 128k Kontext, 32k Output laut Modellseite. Die Anwendung und der Benchmark verwenden kleinere Limits. | 0,60/M Text-In, 2,40/M Text-Out, 20/M Audio-Out, rechnerisch **0,024 USD je ausgegebener Audiominute** nur Audio. Geringster Integrationsaufwand. Kein Shutdown in der geprüften API-Liste gefunden. [Modell](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini) · [Realtime und Stimmen](https://developers.openai.com/api/docs/guides/realtime-conversations) |
| OpenAI `gpt-realtime-2.1` | Selbe Realtime-Schnittstelle und gemeinsame Stimmen für kontrollierten Vergleich. Deutsch/Kiswahili sind zu prüfen, keine gesonderte offizielle `sw-TZ`-Stimme. | WS-Audio-Deltas, gleiches Speed-Feld, 128k Kontext, 32k Output. Höhere Reasoning-Effort kann laut Modellseite Latenz und Tokens erhöhen. | 4/M Text-In, 24/M Text-Out, 64/M Audio-Out, rechnerisch **0,0768 USD/min** nur Audio. Bestehender Adapter ist wiederverwendbar. Kein Shutdown in der geprüften API-Liste gefunden. [Modell](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) · [Tokenrechnung](https://developers.openai.com/api/docs/guides/voice-latency-cost?voice-api=realtime) |
| OpenAI `tts-1`, `tts-1-hd` | Generelle Speech-Liste mit Deutsch und Swahili, kleinere Stimmliste ohne die moderne Marin-Option für diese Altmodelle. | HTTP-Stream, `speed`, bis 4.096 Zeichen. Keine Stil-Instruktionen. | Historisch 15/30 USD je Mio. Zeichen. Ohne gemessene Zeichendichte kein belastbarer Minutenpreis. Beide enden **06.01.2027**. Kein sinnvoller neuer Adapter. [API und Lebenszyklus](https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create) · [Modelle und Stimmen](https://developers.openai.com/api/docs/guides/text-to-speech) |
| Azure Speech Standard Neural | Explizit `sw-TZ-RehemaNeural`, `sw-TZ-DaudiNeural` sowie separat `sw-KE` und `de-DE`, etwa Katja und Conrad. | REST/SDK mit Audio-Ausgabestream. Tempo via SSML `prosody rate` beim vollständigen Text. WS-SSML bis 64 KB, Echtzeit-Audio bis 10 Min. Azure dokumentiert getrennte Service- und Clienteinlaufzeiten, keinen universellen Zielwert. | Retail-API, West Europe S1, **15 USD/M Zeichen** für den Neural-TTS-Meter. Bei angenommenen 900 Zeichen/min wären das 0,0135 USD/min. Region, SKU und tatsächliche Zeichendichte erneut prüfen. Neuer Auth-/SSML-/Datenschutzpfad. Keine Abschaltung dieser konkreten Stimmen in den geprüften Seiten ersichtlich. [Stimmen](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support) · [Limits](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits) · [Listenpreise](https://prices.azure.com/api/retail/prices?%24filter=armRegionName%20eq%20%27westeurope%27%20and%20contains%28productName%2C%20%27Speech%27%29) · [Latenzmessung](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-lower-speech-synthesis-latency) |
| ElevenLabs v4/v4 Turbo | Modellliste nennt Swahili und German. Keine dedizierte `sw-TZ`-Garantie aus der Modellliste. Voice-Library-ID auswählen und Eignung separat bestätigen. | Turbo über Text-to-Dialogue-WebSocket, Anbieter nennt etwa 100 ms mediane Inferenz, ohne App und Netz. v4-Limits unterscheiden sich zwischen Modellseite und anderen Angaben zum API-Pfad. 100.000 Zeichen stehen in der Modellübersicht für v4, die konkrete Grenze und eine feste Turbo-Speed-Schnittstelle vor Versuchen verifizieren. | Veröffentlichte Richtwerte 0,08/0,04 USD je 1.000 Zeichen bzw. bei angenommenen 900 Zeichen/min 0,072/0,036 USD/min. Neuer API-, Stimm- und Datenpfad. Kein geprüfter Abschalttermin für v4. [Modelle und Sprachen](https://elevenlabs.io/docs/overview/models) · [Preise](https://elevenlabs.io/pricing/api) · [Datenschutzoptionen](https://elevenlabs.io/text-to-speech-api) |

Google Cloud Text-to-Speech führt in der geprüften veröffentlichten Stimmliste kein Swahili. Eine allgemeine mehrsprachige Marketingaussage genügt für diesen Test nicht. [Google-Stimmliste](https://docs.cloud.google.com/text-to-speech/docs/list-voices-and-types)

**Datenschutz:** OpenAI führt Realtime und Audio/Speech ohne Training und mit standardmäßig bis zu 30 Tagen Abuse-Monitoring sowie ZDR-Berechtigung unter den jeweiligen Voraussetzungen. Der konkrete Projektstatus ist nicht verifiziert. Microsoft dokumentiert für vorgefertigte Neural Voices, dass Text und Audio nicht in den Microsoft-Logs abgelegt werden. ElevenLabs bietet je nach Vertrag und Endpunkt EU-Residenz bzw. Zero Retention. Anbieterwechsel verlangen separat geprüfte Region, Datenschutzbedingungen, Zugriffsgrenzen und Löschung. Q5a verwendet weder Nutzertranskripte noch Stimmenklone. [OpenAI-Datenkontrollen](https://developers.openai.com/api/docs/guides/your-data) · [Azure-Datenschutz](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/data-privacy-security)

## Korpus und Kostenplan

[Korpus v1](../scripts/translator-tts/corpus.v1.json), SHA-256 `fb06d170f830fbb9c33d7c7f49d41dbf2abf16decd7741303163b8c86e80a38f`. **36 synthetische Texte, 24 Kiswahili und 12 Deutsch.** Entwicklung 28 (19/9), Bestätigung 8 (5/3). Der Bestätigungssplit bleibt von Modell-, Stimm- und Tempoauswahl ausgeschlossen. Er ist im Repository einsehbar und bleibt nur dann ungesehen für die spätere Hörprüfung, wenn er den Prüfenden und dem Tuning bis dahin nicht vorgelegt wird. Alle Einträge benötigen eine unabhängige sprachliche Bestätigung. Die Texte enthalten Arusha-Alltag, Markt und TZS, Werkstatt, Uhrzeit, Mengen, Verneinung, Namen, kurze Äußerungen und verknüpfte Anweisungen. `nne`, `mwambie`, `ng'ombe`, `ngoma`, `nyumba`, `mbwa` und `ndizi` sind ausdrücklich vertreten. Es ist keine Lautschrift als verbindliche Referenz hinterlegt.

| Stufe | Faktor und Umfang | Konservative lokale Reservierung ohne Wiederverwendung |
|---|---|---:|
| Modell | 12 Entwicklungsfälle, 8 Kiswahili / 4 Deutsch, zwei Realtime-Modelle, Alloy/1,0, **24 Requests** | **1,852 USD**, vorgeschlagenes Limit 2,00 USD |
| Stimme | 4 Entwicklungsfälle, Mini Alloy und Marin/1,0, 8 Clips. Mit kompatibler Modellreferenz sind 4 neu. | 0,273 USD ohne Referenz |
| Tempo | dieselben 4 Fälle, Mini/Alloy bei 0,85/1,0/1,15, 12 Clips. Mit kompatibler Modellreferenz sind 8 neu. | 0,409 USD ohne Referenz |
| Bestätigung | 8 zurückgehaltene Fälle, zwei Realtime-Modelle, vorab fixiert auf Alloy/1,0, 16 Requests. Eine spätere Stimmfreigabe bekommt einen eigenen fixierten Bestätigungsplan. | 1,235 USD |

Erwartungsrechnung für den ersten Modellvergleich rund **0,105–0,138 USD** bei 110–150 Wörtern/min, 1.200 Output-Audio-Tokens/min und grobem Texttoken-Zuschlag. Das ist eine Planungsspanne. Die lokale Reservierung kalkuliert je Request 1.536 maximale Output-Tokens zum höheren Audio-Out-Tarif sowie UTF-8 plus 4.096 Input-Tokens Reserve und 25 % Input-Puffer. Beobachtete Überschreitungen stoppen den Lauf. Die Schätzung ist keine Provider-Abrechnungsgrenze, insbesondere bei Timeout oder abgebrochener Verbindung.

```sh
npm run benchmark:translator:tts -- --stage model --max-requests 24 --budget-usd 2
```

Der Dry-Run überprüft jede geplante WS-Konfiguration mit einem lokalen Socket-Stub und sendet null Provider-Anfragen. Live setzt beide Schalter `--execute --accept-provider-cost` sowie explizites Budget, Request-Limit und privaten Run-Namen voraus. Zusätzlich ist ein Review-JSON mit `corpusHash`, `reviewer` und einem Array `confirmedCases` aller geplanten IDs nötig. Erst nach der Q5b-Freigabe einen dedizierten API-Schlüssel in der Umgebung und das geprüfte Referenz-JSON verwenden. Anschlussläufe mit identischem Run-Namen, Parametern, Programm-/Korpus- und Referenzhash verwenden die vorhandenen Journalergebnisse. Weitere Stufen können eine kompatible frühere Ausgabe mit `--reference-run` wiederverwenden. Ein abgelaufener Lauf mit Intent ohne Resultat bleibt wegen möglicher Abbuchung blockiert. Bei einer verwaisten Prozesssperre zuerst Prozess und Journal lokal prüfen. Ungeklärte Intents werden auch nach Entsperren nicht neu gesendet. Permanente 4xx und zwei gleichartige Ausfälle desselben Modells stoppen den Lauf. Ein expliziter Request pro Versuch, ohne Probe-Anfrage an den Anbieter und ohne ausgabenabhängige Wiederholung. WAV-Dateien und Reports unter `.tts-comparison/` sind lokal privat sowie Git- und Vercel-ignoriert.

Der Bericht erfasst je Versuch angefordertes und gemeldetes Modell, angeforderte Stimme und Tempo, erste Audio-Delta-Zeit, vollständige WS-Dauer, Fehlerphase, Duration/RTF, 24-kHz-PCM-Format, Peak, Vollaussteuerung, RMS, längsten leisen Abschnitt, Tokenzähler und Kosten mit Abdeckung. WAV-Dateien sind über SHA-256 an Ergebnisse und Wiederaufnahme gebunden. Die erste Delta-Zeit umfasst Handshake und Transport. Sie ist keine isolierte Provider-Inferenzmessung. Lokaler `playing`-Zeitpunkt nach Replay und Produktdiagnostik erfassen jeweils einen browserseitigen Startindikator. Keiner beweist physischen Tonaustritt. Akustische Kennzahlen markieren mögliche Artefakte. Aussprache oder Natürlichkeit werden dadurch nicht bewertet.

## Lokales Hörreview und Abnahme

```sh
npm run benchmark:translator:tts -- --review --run q5-modell
```

Für die spätere Hörprüfung öffnet der Review-Modus standardmäßig `http://127.0.0.1:4179/`. Er liefert ausschließlich die verblindete Liste, die zugehörigen WAV-Dateien und die Oberfläche. Audioelement und Replay-Taste erlauben erneutes Hören. Christian und Ramona haben getrennte lokale Fortschritte im gleichen Browserprofil. Unterbrechung und Fortsetzung funktionieren auf derselben Loopback-Adresse und demselben Port. Die Exporttaste erzeugt je Person eine JSON-Datei. Sie bewerten Aussprache, Verständlichkeit, Natürlichkeit, Betonung/Rhythmus, Tempo, Vollständigkeit und Freiheit von hörbaren Artefakten auf einer Skala von 1–5. Einzelne Wörter und technische Auffälligkeiten werden im Textfeld markiert. Zahlen, Auslassungen und Sinnänderungen können als kritisch markiert werden. Der technische Bericht und die Varianten-Zuordnung werden über den Server nicht freigegeben.

Vor Q5b gelten diese **Entscheidungsschwellen**. Die Modelle werden bei identischem Text erst unter gleicher Stimme und gleichem Tempo beurteilt. Die folgenden Stufen prüfen pro ausgewählter Variante jeweils einen Faktor.

1. Alle Pflichttexte und alle Vergleichsarme vollständig technisch auswertbar. Beide Personen bewerten unabhängig und ohne Modellwissen. Kritische Auslassung, Erfindung, Verfälschung von Namen, Betrag, Uhrzeit, Verneinung, Warnung oder Anweisung sperrt die Freigabe. Dissens wird bei weiter verblindeten IDs begründet geklärt.
2. Auf dem Bestätigungssatz je Sprache **0 kritische Fälle** und median mindestens **4/5** für Aussprache, Verständlichkeit, Natürlichkeit und Rhythmus. Ein Kandidat darf in Aussprache oder Verständlichkeit je Sprache im gepaarten Mittel höchstens **0,25 Punkte** gegenüber der vorhandenen Vergleichsvariante verlieren. Natürlichkeit und Rhythmus dürfen je Sprache höchstens **0,5 Punkte** verlieren. Kritische Hörfehler können durch günstige Kosten oder gute Mittelwerte nicht kompensiert werden.
3. Bei vollständiger technischer Abdeckung darf der P90 der Generierung je Sprache höchstens **Referenz-P90 × 1,25 + 250 ms** betragen. Eine Modellwahl mit mehr als **25 % höheren Kosten pro erzeugter Audiominute** braucht einen bestätigten Gewinn von mindestens **0,5 Punkten** im jeweils relevanten sprachlichen Mittel (Aussprache oder Verständlichkeit) und eine separate Budgetentscheidung. Kleine Stichproben werden als Qualitätsgate für diese Texte interpretiert, ohne daraus eine allgemeine Fehlerquote abzuleiten. Technische Produktabnahme auf beiden Browserpfaden bleibt separat.
4. Stimmen können nach Sprache unterschiedlich sinnvoll sein. Erst gemeinsame Stimmreferenz im Modellvergleich, dann separater Stimmtest. Ein sprachspezifischer Modellwechsel setzt technische, datenschutzbezogene und wirtschaftliche Freigabe pro Sprache voraus. Rücktranskription bleibt eine mögliche Diagnose zur Unterstützung. Q5a implementiert oder bezahlt dafür keinen zweiten Providerpfad.

## Lokale Validierung und Rollback

- Bestehende PCM-/WS-Tests und neue Benchmarktests bestanden (14 zusammen). Der Benchmark prüft Split, identische Texte, Requestformate, PCM, Budget, Journal, Audiohash, Wiederverwendung, Fehlerstopp, Range-Zugriff und Blinding.
- Vitest **1.450/1.450**, TypeScript, relevantes ESLint und Produktionsbuild mit lokalen Platzhalterdiensten bestanden.
- Chromium/WebKit App-Regression **12/12**, Hörreview in beiden Engines mit stummem Testclip (Playback-Initialisierung, gespeicherter Fortschritt, getrennter Reviewer, JSON-Export und kein Zugriff auf die private Zuordnung). SEC-01 **9/9**. App und SEC-01 liefen in isolierten lokalen Stacks nach automatischer Freigabe.
- Keine bezahlte Synthese, kein Produktions-Speech-Test und kein Verhörtest mit synthetisierten Sprachclips. Der Preview-/Production-Environment-Override bleibt mangels Vercel-Zugriff offen.
- Q5a enthält keinen Produktwechsel. Für Rollback den lokalen Review-Server beenden und den Benchmark bei Bedarf aus der Arbeitskopie entfernen. Private Lauf- und Bewertungsdaten bleiben getrennt und können gemäß lokaler Aufbewahrung gelöscht werden. Bei einem späteren Providerwechsel muss die bestehende Realtime-Konfiguration als Rückfall erhalten bleiben. Der alte Speech-API-Schalter taugt wegen des angekündigten Shutdowns nach dem 6. Januar 2027 nicht als dauerhafter Rollback.

## Q5b · Technischer Teillauf

Die zwölf Zieltexte wurden für den eingefrorenen Entwicklungssplit bestätigt. Dry-Run und 14 TTS-/Benchmark-Tests bestanden. Der Live-Plan umfasste höchstens 24 Versuche und 2,00 USD, beide Modelle mit Alloy und Tempo 1,0. Der private Lauf `q5-modell` stoppte nach drei Versuchen mit `systematic_failure`. Zwei verschiedene Entwicklungstexte lieferten für GPT-Realtime-2.1 den Provider-Code `model_not_found` während der Session-Erstellung. Es gab keine Wiederholungen und keine Holdout- oder Azure-Anfrage. Der Zugriff auf das Vollmodell mit der verwendeten Projektkonfiguration ist offen.

| Messgröße | GPT-Realtime-2.1 mini | GPT-Realtime-2.1 |
|---|---:|---:|
| Technisch abgeschlossene Ausgaben / Versuche | 1 / 1 | 0 / 2 |
| Erstes Audio | 3.997 ms | — |
| Vollständige Audioantwort | 4.488 ms | — |
| Wave-Dauer / Generierungszeit zu Audiodauer | 2,750 s / 1,63 | — |
| Input- / Output-Tokens | 72 / 101, davon 55 Audio-Out | unbekannt |
| Tokenbasierte Kostenschätzung | 0,001254 USD | unbekannt |

Der einzige erfolgreiche Clip ist WAV PCM16 Mono, 24 kHz. Peak 23.764 bei keiner voll ausgesteuerten Probe, RMS 4.891 und längster leiser Abschnitt 30,7 ms. Bei einer Beobachtung fallen Median und P90 rechnerisch zusammen. Kein belastbarer Latenzvergleich. Ein technisch vollständiger Response und fehlendes Clipping belegen weder Wortlauttreue noch das Fehlen hörbarer Artefakte. Die flüssige Sprache und Vollständigkeit werden in Q5c beurteilt. Die lokale Reservierung für alle drei Versuche betrug 0,274291 USD. Die tatsächliche Providerabrechnung einschließlich der abgewiesenen Versuche wurde nicht abgeglichen.

Das private Blindreview-Paket enthält einen Clip, Zieltext, Replay und getrennte Bewertung für Christian und Ramona. Beim Abgleich von acht archivierten Legacy-Ausgaben gab es keinen exakt identischen Zieltext aus dieser Stichprobe. Ein Kontrollvergleich braucht bestätigten Zugriff auf beide Modelle und eine neue ausdrücklich begrenzte Ausführung. Die vorhandenen Ergebnisse bleiben erhalten. Aus dem Teillauf folgt keine Modellentscheidung.

## Q5b · Fortsetzung nach Modellfreigabe

Die lesende Modellabfrage mit dem vorhandenen API-Key lieferte HTTP 200 für exakt `gpt-realtime-2.1`. Das ursprüngliche Journal blieb erhalten. Beide früheren Ablehnungen (`sw-01`, `sw-02`) lagen in Phase `created`, bevor `response.create` gesendet werden kann. Für diese zwei Zugriffsversuche wird deshalb kein Syntheseverbrauch angesetzt. Die ursprüngliche Mini-Reservierung von 0,033993 USD wurde weitergeführt. Der Mini-Clip wurde anhand seines WAV-Hashes überprüft und unverändert wiederverwendet.

Der Lauf `q5-modell-fortsetzung` erzeugte 23 neue Clips mit identischen Einstellungen und schloss alle **12 Modellpaare** ab. Die 23 Syntheseanfragen enthalten die zwei ausdrücklich genehmigten Wiederholungen und 21 erstmals gesendete Anfragen. Zusammen mit dem ursprünglichen Lauf waren es 26 Syntheseversuche, davon zwei Ablehnungen vor dem Syntheseauftrag. Separat fiel eine lesende Modellabfrage an. Es gab keine weiteren Wiederholungen und keine Holdout-Anfragen.

| Messgröße je 12 technisch vollständige Ausgaben | GPT-Realtime-2.1 mini | GPT-Realtime-2.1 |
|---|---:|---:|
| Erstes Audio, Median / P90 | 2,634 / 3,504 s | 2,723 / 3,311 s |
| Vollständig, Median / P90 | 3,410 / 4,316 s | 3,907 / 5,007 s |
| Audiodauer, Median / P90 | 4,950 / 12,050 s | 5,225 / 13,150 s |
| Generierungszeit zu Audiodauer, Median | 0,695 | 0,738 |
| Input- / Output-Tokens | 940 / 2.131 | 940 / 2.282 |
| Technische Fehler in der Fortsetzung | 0 | 0 |
| Clipping-Proben | 0 | 0 |
| Geschätzte Kosten inkl. des wiederverwendeten Clips | 0,029632 USD | 0,120888 USD |

Die kumulierte lokale Synthesereservierung betrug 1,851687 USD bei einer Obergrenze von 2,00 USD. Die geschätzten Kosten der 23 neuen Antworten lagen bei 0,149266 USD. Einschließlich des erhaltenen Clips ergeben sich 0,150520 USD. Die Anbieterrechnung wurde nicht abgeglichen. Die erste Audiozeit enthält Verbindungsaufbau und Übertragung. Die technische Vollständigkeit der Dateien und die Clipping-Messung ersetzen die unabhängige Prüfung auf Vollständigkeit des Wortlauts, Aussprache, Betonung oder hörbare Artefakte nicht.

Das private Blindreview-ZIP enthält 24 WAVs, neutrale IDs, Zieltexte und die eigenständige Review-Oberfläche. Die laufende Loopback-Oberfläche ist unter `http://127.0.0.1:4180/` erreichbar. Die Armzuordnung bleibt privat. Qualitative Modellentscheidung und unabhängige Bewertungen von Christian und Ramona stehen in Q5c aus.

## Q5c Explorative menschliche Hörbewertung

Christians Export wurde gegen Lauf-ID, die 24 verblindeten IDs, den privaten Schlüssel, die eingefrorenen Entwicklungsjobs und die Bewertungsfelder validiert. Archivierte und lokal gespeicherte WAV-Dateien stimmen bytegenau überein. Die Variante wurde erst nach Validierung aufgelöst. Für alle 24 Ausgaben liegt eine vollständige Bewertung vor. Die zweite unabhängige Hörbewertung und die Bestätigungsfälle bleiben offen. Das Ergebnis ist die Einschätzung eines menschlichen Reviewers, ohne Freigabestatus.

| Mittelwert auf der Hörskala 1–5 | Gesamt Mini / Vollmodell | Kiswahili Mini / Vollmodell | Deutsch Mini / Vollmodell |
|---|---:|---:|---:|
| Aussprache | 4,58 / 4,50 | 4,50 / 4,38 | 4,75 / 4,75 |
| Verständlichkeit | 4,58 / 4,67 | 4,63 / 4,50 | 4,50 / 5,00 |
| Natürlichkeit | 3,42 / 3,67 | 3,38 / 3,75 | 3,50 / 3,50 |
| Betonung und Sprachrhythmus | 3,58 / 3,58 | 3,13 / 3,63 | 4,50 / 3,50 |
| Sprechtempo | 3,75 / 4,50 | 3,38 / 4,38 | 4,50 / 4,75 |
| Vollständigkeit | 4,83 / 5,00 | 5,00 / 5,00 | 4,50 / 5,00 |
| Freiheit von hörbaren Artefakten | 5,00 / 5,00 | 5,00 / 5,00 | 5,00 / 5,00 |
| Kritische Markierungen | 1 / 0 | 0 / 0 | 1 / 0 |

Die drei Gruppen umfassen 12, 8 und 4 vollständige Modellpaare. Das Vollmodell gewinnt bei sieben der acht Kiswahili-Temposcores und ist einmal gleich. Bei Kiswahili liegen Rhythmus und Tempo im gepaarten Mittel um 0,50 bzw. 1,00 Punkte höher. Aussprache und Verständlichkeit sinken dort jeweils um 0,125 Punkte. Die Vorteile in Deutsch bei Verständlichkeit und Vollständigkeit konzentrieren sich jeweils auf den einen kritischen Fall. Der deutsche Rhythmus liegt beim Vollmodell im Mittel um 1,00 Punkt niedriger.

### Kritischer Clip de-04

**Zieltext:** „Bring morgen zuerst den Wagen zu Baraka. Sag ihm, dass die Bremse nur bei Regen quietscht. Falls die Ersatzteile fehlen, soll er noch nichts ausbauen. Ruf mich anschließend an.“

Christian hörte bei **Mini** „Abwagen“ statt „Wagen“ und „Hegen“ statt „Regen“. Der Clip ist als kritisch markiert, mit 3/5 für Verständlichkeit und Vollständigkeit. Aussprache und Freiheit von Artefakten stehen dennoch bei 5/5. Die Gesamtmarkierung und die konkreten Wörter werden gemäß Prüfregel separat gewertet. Das **Vollmodell** erhielt für denselben Text 5/5 für Verständlichkeit und Vollständigkeit sowie keine kritische Markierung. Sein Rhythmus, seine Natürlichkeit und sein Tempo wurden in diesem Fall niedriger bewertet als bei Mini.

Das Journal dokumentiert unveränderten Zieltext, jeweils eine abgeschlossene Realtime-Synthese und eine einzelne WAV pro Modell mit identischer Stimme, Geschwindigkeit und Format. Die Dateien dauern 12,55 und 13,15 Sekunden. Beide haben null Clipping-Proben und stimmen mit ihren archivierten WAV-Hashes überein. Im Vergleichsjob gab es keine App-Textsegmentierung, WAV-Verkettung oder nachträgliche Geschwindigkeitsanpassung. Damit ist ein Dateiaustausch oder ein Fehler an einer App-Segmentgrenze durch die vorhandenen Daten nicht gestützt. Die gehörten Abweichungen sind Christians Befund. Eine falsche Artikulation oder ein veränderter Modellwortlaut ist plausibel, aus den Signalwerten aber nicht ableitbar. Wiedergabegerät und individuelle Wahrnehmung bleiben mögliche Einflussfaktoren. Der Lauf speicherte keinen Ausgabetranskripttext, der eine sichere Zuordnung erlauben würde. Für die unabhängige Nachprüfung beide vorhandenen WAVs mit derselben Wiedergabekette hören und die betroffenen Stellen markieren. Dafür ist keine neue Provider-Anfrage nötig.

### Technik und Abgleich mit dem bestehenden Gate

| Gruppe | Generierung Median / P90, Mini | Generierung Median / P90, Vollmodell | Kosten pro Audiominute, Mini / Vollmodell |
|---|---:|---:|---:|
| Gesamt | 3,410 / 4,316 s | 3,907 / 5,007 s | 0,0261 / 0,0931 USD |
| Kiswahili | 3,397 / 4,488 s | 3,872 / 5,007 s | 0,0262 / 0,0942 USD |
| Deutsch | 3,410 / 3,883 s | 4,207 / 5,334 s | 0,0261 / 0,0909 USD |

Zeit bis erstes Audio gesamt, Median/P90: Mini 2,634/3,504 s, Vollmodell 2,723/3,311 s. Geschätzte Gesamtkosten 0,02963 gegenüber 0,12089 USD. Aus dem Tokenverbrauch geschätzt, ohne Rechnungsabgleich. Kosten pro Audiominute verwenden die Summe der Audiodauern pro Modell. In der Fortsetzung gab es keine technischen Fehler oder festgestelltes Clipping. Die früheren zwei Zugriffsablehnungen bleiben im Q5b-Journal dokumentiert.

- **Verfahren:** Technische Paarabdeckung 24/24. Zwei unabhängige Hörbewertungen und die sprachliche Prüfung auf dem Bestätigungssatz bleiben offen. Daher kann das Freigabegate formal nicht bestanden sein.
- **Explorative Anwendung der unveränderten Schwellen:** Mini hat die kritische Markierung in Deutsch. Beide Modelle liegen bei Natürlichkeit unter Median 4/5 in beiden Sprachen. Beim Rhythmus liegt Mini für Kiswahili darunter, das Vollmodell in beiden Sprachen. Die relativen Schwellen für Aussprache und Verständlichkeit hält das Vollmodell in beiden Sprachen ein. In Deutsch unterschreitet es die Nichtunterlegenheitsgrenze beim Rhythmus (−1,00 statt höchstens −0,50).
- **P90 und Kosten:** Das Vollmodell bleibt für Kiswahili innerhalb der P90-Grenze von 5,860 s. Für Deutsch überschreitet es 5,104 s mit 5,334 s. Bei rund 3,56-fachen Gesamtkosten pro Audiominute liegt es deutlich über der Wirtschaftlichkeitsschwelle. In Kiswahili fehlt der geforderte Gewinn von mindestens 0,5 Punkten bei Aussprache oder Verständlichkeit. In Deutsch wird die Schwelle bei der Verständlichkeit numerisch erreicht, ausschließlich durch de-04. Ein unabhängiger Nachweis des Mehrwerts fehlt.

### Empfehlung

Mini bleibt produktiv. Der kritische deutsche Clip bleibt eine gezielte menschliche Nachprüfung. Das Vollmodell bleibt ein Kandidat für die Ursachenprüfung, mit erkennbaren Vorteilen bei Kiswahili-Tempo und -Rhythmus. Die Messung begründet keinen allgemeinen Wechsel. Eine sprachabhängige Wahl kann später untersucht werden. Auf dieser Stichprobe fehlt dafür in beiden Richtungen ausreichend Evidenz. Bei Kiswahili zunächst die vorhandenen Möglichkeiten für Stimme und Tempo gezielt vergleichen. Azure Speech Standard Neural mit Rehema und Daudi ist eine sinnvolle, separat freizugebende Kiswahili-Vergleichsoption, falls Aussprache, Natürlichkeit oder Rhythmus weiter unter dem Gate bleiben. Vor einem Anbieteraufruf sind Referenzen, Vergleichsstimme, Datenschutz und Budget festzulegen. In Q5c gab es keine Provider-Aufrufe und keinen Holdout-Lauf.

## Q5c.1 Gezielter Stimmen- und Tempovergleich

GPT-Realtime-2.1 Mini bleibt produktiv. Das Vollmodell wird angesichts des begrenzten qualitativen Mehrwerts und der höheren Kosten zurückgestellt. Der kritische deutsche Aussprachebefund `de-04` (Wagen/Abwagen und Regen/Hegen) bleibt offen. Dieser Kiswahili-Vergleich liefert dazu keine neue Evidenz.

Die Produktkonfiguration lässt Alloy und Marin zu. Alloy ist voreingestellt. Der Standardwert in `speechSpeed.ts` beträgt **0,85**. Gespeicherte Nutzereinstellungen können davon abweichen. OpenAI dokumentiert für Realtime die Stimmen Alloy, Ash, Ballad, Coral, Echo, Sage, Shimmer, Verse, Marin und Cedar und empfiehlt Marin oder Cedar allgemein. Marin ist damit eine bereits unterstützte Alternative, deren Eignung für tansanisches Kiswahili im Hörtest geprüft wird. OpenAI beschreibt `audio.output.speed` als Nachbearbeitung der generierten Sprachausgabe. Mit getrennten Synthesen bleiben zufällige Unterschiede zwischen Ausgaben und zeitliche Modelländerungen möglich. Aussagen zur Ursache bleiben bei vier Texten explorativ. [OpenAI Realtime-Stimmen](https://developers.openai.com/api/docs/guides/realtime-conversations) · [OpenAI Tempo-Parameter](https://developers.openai.com/api/reference/resources/realtime/server-events)

### Mini-Hörvergleich

Die vier bestätigten Entwicklungsfälle stammen unverändert aus `q5-tts-corpus-v1` mit SHA-256 `fb06d170f830fbb9c33d7c7f49d41dbf2abf16decd7741303163b8c86e80a38f`. Sie decken Markt und Zahlwörter (`sw-02`), Konsonantenfolgen (`sw-04`), Schillingbeträge und Pausen (`sw-07`) sowie eine längere Werkstattanweisung mit Reihenfolge und Verneinung (`sw-08`) ab. Der Bestätigungssatz ist vom Plan ausgeschlossen.

| Vergleich | Gemeinsame Kontrolle | Geänderte Einstellung | Neue Synthesen |
|---|---|---|---:|
| Stimme | Mini · Alloy · 1,0 | Mini · Marin · 1,0 | 4 |
| Tempo | Mini · Alloy · 1,0 | Mini · Alloy · 0,85 | 4 |

Der Dry-Run validiert alle zwölf WebSocket-Requestformate am lokalen Stub und prüft die vier Kontrollclips anhand von Job-ID, Herkunft, Referenzbestätigung, Dateigröße und SHA-256. Vor einem freigegebenen Lauf werden diese Prüfungen wiederholt. Der vorhandene Runner übernimmt Budget, Journal, Timeout, Fail-Fast und die unveränderte Wiederverwendung der Kontrollclips. Schätzung für acht neue Synthesen **0,01835–0,02455 USD** bei 150 bzw. 110 Wörtern pro Minute und dem jeweiligen Tempo. Das ist ein Planungsszenario mit angenommener Audiodauer. Konservative lokale Reservierung **0,2722245 USD**, vorgeschlagene lokale Obergrenze **0,28 USD** bei maximal **8** Synthesen. [OpenAI-Preise](https://developers.openai.com/api/docs/pricing)

```sh
npm run benchmark:translator:tts -- --stage mini-voice-tempo-sw \
  --reference-run q5-modell-fortsetzung \
  --reference-review .tts-comparison/q5b-zieltext-review.json \
  --max-requests 8 --budget-usd 0.28
```

Nach gesonderter Kostenfreigabe ist derselbe Befehl mit `--run q5-mini-stimme-tempo --execute --accept-provider-cost` und lokal geladenem OpenAI-Key ausführbar. Nach der Synthese startet `npm run benchmark:translator:tts -- --review --run q5-mini-stimme-tempo` die bestehende Review-Oberfläche. Die ausgegebene Loopback-Adresse kann im Browser geöffnet werden. Christian und Ramona hören die zwölf randomisierten Clips mit Zieltext und füllen unabhängig die vorhandenen sieben Kriterien und das Feld für kritische Sprachfehler aus. Nach Entblindung werden für jeden Text Marin 1,0 und Alloy 0,85 jeweils gegen Alloy 1,0 ausgewertet. Verglichen werden insbesondere Aussprache, Verständlichkeit und Vollständigkeit vor Natürlichkeit, Rhythmus und Tempo. Die bestehenden Freigabekriterien gelten unverändert. Dieser Entwicklungsvergleich begründet allein keine Produktumstellung.

### Separater Azure-Speech-Vergleich

Microsoft führt für tansanisches Kiswahili die Standard-Neural-Stimmen `sw-TZ-RehemaNeural` und `sw-TZ-DaudiNeural`. Für den isolierten Versuch eignet sich eine eigene Azure-Speech-Ressource in **West Europe** (`westeurope`) mit Tarif **Free F0**, sofern das Abonnement diesen Tarif anbietet. Microsoft dokumentiert **500.000 Neural-TTS-Zeichen pro Monat** für F0. Der öffentliche S1-Listenpreis für Standard Neural in West Europe beträgt **15 USD je Million Zeichen**. Der Plan enthält acht Synthesen, 638 Zeichen gesprochenen Text und rechnerisch **0,00957 USD** zum S1-Listenpreis vor Steuern und vertragsabhängigen Abweichungen. Innerhalb des verfügbaren F0-Kontingents beträgt der erwartete Synthesepreis **0 USD**. Für einen separat freigegebenen S1-Versuch ist ein lokales Limit von **0,02 USD** angemessen. [Stimmen](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support) · [Regionen](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/regions) · [Preise und Kontingent](https://azure.microsoft.com/en-us/pricing/details/speech/) · [Azure Retail Prices API für West Europe](https://prices.azure.com/api/retail/prices?%24filter=armRegionName%20eq%20%27westeurope%27%20and%20contains%28productName%2C%20%27Speech%27%29)

```sh
npm run benchmark:translator:tts -- --stage azure-sw-plan
```

Der Offline-Plan erstellt für beide Stimmen denselben unveränderten Text als SSML mit `xml:lang="sw-TZ"` und jeweiliger Stimme im Standardtempo. Für den späteren Hörvergleich dienen dieselben vier Alloy-Clips bei 1,0 als Kontrolle. Rehema gegen Daudi vergleicht Stimmen innerhalb von Azure. Azure gegen Alloy vergleicht Anbieter und Stimme gemeinsam. Der tatsächlich gesprochene Rhythmus darf sich dabei unterscheiden.

Nach Freigabe genügt ein lokaler REST-Adapter ohne zusätzliches SDK und ohne Änderung am Produktpfad. Vor der Synthese prüft der Adapter den regionalen Stimmenkatalog. Er sendet SSML mit `Content-Type: application/ssml+xml`, regiongebundenem Key im Header `Ocp-Apim-Subscription-Key` und `X-Microsoft-OutputFormat: raw-24khz-16bit-mono-pcm` an `https://westeurope.tts.speech.microsoft.com/cognitiveservices/v1`. WAV-Verpackung, PCM-Metriken, begrenzte sequenzielle Aufrufe, private Journale und lokale Blindbewertung können aus der vorhandenen Infrastruktur übernommen werden. Für den Azure-Adapter wären Timeout, Fehlerbereinigung, Abbruch und Herkunft separat zu testen. Integrationsschätzung für den lokalen Adapter und dessen Tests etwa ein halber bis ein Arbeitstag, zuzüglich Ressourceneinrichtung und Hörbewertung. Der aktuelle Azure-Befehl ist ausschließlich offline ausführbar. [Azure REST-Referenz](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech)

Der Versuch sendet ausschließlich die vier synthetischen Zieltexte. Microsoft beschreibt für die Echtzeitsynthese mit vorgefertigten Stimmen, dass Eingabetext und Ausgabesprache nicht in Microsoft-Protokollen gespeichert werden. Dateien und Bewertungsdaten bleiben lokal im ignorierten Benchmark-Verzeichnis. [Microsoft-Datenschutz für Text-to-Speech](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/data-privacy-security)

#### Azure-Ressource für Christian einrichten

1. Im [Azure-Portal](https://portal.azure.com/) anmelden und das gewünschte Abonnement auswählen. Falls noch kein Abonnement vorhanden ist, zuerst im Portal eines anlegen.
2. Nach **Speech** suchen und eine eigene **Speech**-Ressource anlegen. Eine bestehende Test-Ressourcengruppe auswählen oder eine neue erstellen. Einen eindeutigen Ressourcennamen, **West Europe** und **Free F0** auswählen. Wenn F0 fehlt, bei diesem Schritt stoppen und den angezeigten Tarif mitteilen.
3. Die Ressource öffnen und unter **Keys and Endpoint** einen Schlüssel abrufen. In der lokalen Projektdatei `.env.local` den Schlüssel als `AZURE_SPEECH_KEY` und die Region als `AZURE_SPEECH_REGION=westeurope` hinterlegen. Den Schlüssel weder im Chat noch in Git teilen.
4. Sobald die Ressource bereit ist, genügen eine kurze Bestätigung und die gesonderte Freigabe für den Azure-Test. Der Modell- und Stimmenzugriff wird erst dann mit der Ressource geprüft. [Microsoft-Schnellstart](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/get-started-text-to-speech)

Beide Dry-Runs abgeschlossen. 17 TTS- und Benchmark-Tests bestanden. Gezieltes ESLint und `git diff --check` erfolgreich. Provideranfragen und Synthesekosten für Q5c.1 jeweils null. Sprachqualität und Live-Latenzen wurden in diesem Schritt noch nicht gemessen.

### Q5c.1 Ergebnisse des kontrollierten Live-Hörvergleichs

Der Live-Lauf `q5-mini-stimme-tempo` verwendete die bestätigten Entwicklungsfälle `sw-02`, `sw-04`, `sw-07` und `sw-08`. Der erneute Dry-Run prüfte zwölf Requestformate am lokalen Stub. Anschließend wurden acht Mini-Syntheseanfragen gesendet, alle erfolgreich und ohne Wiederholungen. Die vier Alloy-Kontrollclips bei 1,0 wurden per SHA-256 und Bytevergleich unverändert aus Q5b übernommen. Alle zwölf WAVs sind PCM16 mono bei 24 kHz. Die Auswahl enthielt keine Holdout-Fälle.

| Messgröße je vier Clips | Alloy 1,0 (Q5b-Kontrolle) | Marin 1,0 | Alloy 0,85 |
|---|---:|---:|---:|
| Erstes Audio, Median / P90 | 2,493 / 2,999 s | 2,485 / 4,048 s | 2,613 / 3,459 s |
| Vollständige Audioantwort, Median / P90 | 3,182 / 4,316 s | 3,245 / 4,557 s | 3,603 / 4,183 s |
| Audiodauer, Median / P90 | 4,975 / 12,050 s | 4,350 / 12,050 s | 5,530 / 12,965 s |
| Generierungszeit zu Audiodauer, Median | 0,624 | 0,720 | 0,647 |
| Input- / Output-Tokens, davon Audio-Output | 340 / 773 (510) | 340 / 760 (483) | 340 / 764 (496) |
| Voll ausgesteuerte PCM-Proben | 0 | 0 | 0 |
| Geschätzte neue Synthesekosten | 0 USD | 0,010529 USD | 0,010767 USD |

Für die acht neuen Clips wurden 680 Input-Tokens und 1.524 Output-Tokens gemeldet, davon 979 Audio-Tokens. Daraus ergeben sich **0,021296 USD** geschätzte Kosten bei **0,2722245 USD** konservativer lokaler Reservierung und **0,28 USD** Obergrenze. Die Providerrechnung wurde noch nicht abgeglichen.

Alloy bei 0,85 erzeugte im Median längere Audiodateien. Die Marin-Clips hatten in dieser Stichprobe niedrigere PCM-Spitzenpegel als die beiden Alloy-Gruppen. Die Audiodateien wurden unverändert in das Review übernommen. Clipping trat in keiner Datei auf. Ob leisere Wiedergabe, Pausen oder andere hörbare Merkmale die Beurteilung beeinflussen, ist Teil des Hörreviews. Die Audiozeiten enthalten Verbindungsaufbau und Übertragung. Die Q5b-Kontrollzeiten stammen aus einem früheren Lauf. Bei vier Beobachtungen pro Gruppe entspricht der P90-Wert dem Maximum. Die Latenzen erlauben damit nur eine deskriptive Einordnung.

Die lokale Oberfläche wurde im Standardbrowser geöffnet und alle zwölf anonymisierten WAV-Endpunkte wurden geprüft. Unter [Hörreview](http://127.0.0.1:4181/) zuerst den eigenen Namen wählen, jede Hörprobe mit eingeblendetem Zieltext abspielen und bewerten. Der Zwischenstand wird lokal gespeichert. Zum Schluss die Bewertungsdatei exportieren. Christian und Ramona können unabhängig bewerten. Die öffentliche Ansicht enthält neutrale Clip-IDs, Zieltexte und Sprache. Die Zuordnung zu Stimme und Tempo liegt privat im Laufverzeichnis.

Mini bleibt produktiv. Die Hörbewertungen und der deutsche Qualitätsbefund `de-04` sind offen. Azure ist zurückgestellt, weil die Subscription-Registrierung fehlschlägt. Microsoft Support wurde kontaktiert. Für Azure gab es keine Aufrufe.

### Q5c.1 Abschlussauswertung der blinden Hörbewertung

Der passende Download hieß `q5-hoerbewertung-Christian.json`. Der Import ordnete ihn anhand der Lauf-ID und aller zwölf Blind-IDs eindeutig dem Stimmen- und Tempolauf zu. Prüfschritte umfassten Schema und Wertebereiche, Übereinstimmung von Blindmanifest, Job und Korpustext, WAV-Prüfsummen, PCM-Messungen und Bytegleichheit der archivierten Kontrollen. Der unveränderte Export und die Auswertung je Clip liegen privat und Git-ignoriert in `.tts-comparison/q5-mini-stimme-tempo/`. Die explorative Auswertung umfasst vier gepaarte Kiswahili-Entwicklungstexte und einen menschlichen Reviewer.

| Hörkriterium, Mittelwert 1–5 | Alloy 1,0 | Marin 1,0 | Alloy 0,85 |
|---|---:|---:|---:|
| Aussprache | 5,00 | 5,00 | 4,75 |
| Verständlichkeit | 5,00 | 5,00 | 4,75 |
| Natürlichkeit | 4,00 | 3,00 | 4,00 |
| Betonung und Sprachrhythmus | 4,00 | 2,75 | 3,50 |
| Sprechtempo | 4,00 | 3,00 | 3,50 |
| Vollständigkeit | 5,00 | 5,00 | 5,00 |
| Freiheit von hörbaren Artefakten | 5,00 (3/4) | 5,00 (4/4) | 5,00 (4/4) |
| Kritisch markierte Clips | 0/4 | 0/4 | 0/4 |

Es liegen **83 von 84 Skalenwerten** vor. Die Artefaktbewertung für `sw-07` bei Alloy 1,0 fehlt und bleibt leer. Auf den drei Fällen mit Artefaktwerten für alle Varianten erhielten alle neun Clips 5/5. Null Clipping in allen zwölf WAVs ist ein separater technischer Messwert.

| Kiswahili-Text | Alloy 1,0 Dauer / Tempo-Score | Marin 1,0 Dauer / Tempo-Score | Alloy 0,85 Dauer / Tempo-Score | Daueränderung Alloy 0,85 zu 1,0 |
|---|---:|---:|---:|---:|
| `sw-02`, Markt | 3,50 s / 5 | 3,40 s / 2 | 4,80 s / 2 | +37,0 % |
| `sw-04`, Tiere | 4,95 s / 5 | 4,25 s / 4 | 5,26 s / 4 | +6,3 % |
| `sw-07`, Schillingbetrag | 5,00 s / 4 | 4,45 s / 2 | 5,80 s / 4 | +15,9 % |
| `sw-08`, Werkstattanweisung | 12,05 s / 2 | 12,05 s / 4 | 12,96 s / 4 | +7,6 % |

- Bei `sw-02` war Alloy 0,85 dem Reviewer deutlich zu langsam. Marin 1,0 erhielt ebenfalls 2/5 fürs Tempo, ohne Kommentar zur Richtung. Alloy 1,0 erhielt 5/5 bei einer Dauer nahe der von Marin.
- Bei `sw-04` erhielt Alloy 1,0 die beste Tempo-Note. Alloy 0,85 erhielt als einziger Clip des Vergleichs je 4/5 für Aussprache und Verständlichkeit.
- Bei `sw-07` wurde Marin 1,0 als deutlich zu schnell und unnatürlich bewertet. Der Clip war 0,55 s kürzer als Alloy 1,0. Beide Alloy-Varianten erhielten 4/5 beim Tempo.
- Bei `sw-08` erhielten Marin 1,0 und Alloy 0,85 je 4/5 beim Tempo, Alloy 1,0 erhielt 2/5 ohne Kommentar. Die beiden Clips bei 1,0 haben exakt dieselbe Gesamtdauer. Die Einzelbewertungen zeigen, dass Gesamtdauer und wahrgenommenes Tempo auseinandergehen können. Artikulation und Pausenverteilung sind mögliche Einflüsse.

Alloy 0,85 dauerte auf allen vier Texten länger. Bei einer rein proportionalen Verlangsamung derselben Aufnahme wären rund 17,6 % mehr Dauer zu erwarten. Hier stehen separat synthetisierte Aufnahmen gegenüber. Die beobachteten +6,3 bis +37,0 % erlauben deshalb keine exakte Kalibrierung des Geschwindigkeitsreglers. Marin war bei gleicher Einstellung dreimal kürzer und einmal gleich lang wie Alloy. Ein einzelner Clip pro Bedingung erlaubt keine Trennung von stabilen Stimmeneigenschaften und Synthesevariation.

| Technik und Verbrauch je vier Clips | Alloy 1,0 (historisch) | Marin 1,0 | Alloy 0,85 |
|---|---:|---:|---:|
| Erstes Audio, Median / P90 | 2,49 / 3,00 s | 2,48 / 4,05 s | 2,61 / 3,46 s |
| Vollständige Antwort, Median / P90 | 3,18 / 4,32 s | 3,25 / 4,56 s | 3,60 / 4,18 s |
| Geschätzter Verbrauchswert für vier Clips | 0,011035 USD | 0,010529 USD | 0,010767 USD |
| Geschätzte Kosten pro Audiominute | 0,0260 USD | 0,0262 USD | 0,0224 USD |

Die historischen Alloy-Clips verursachten in Q5c.1 keine neuen Kosten. Die acht neuen Clips kosteten aus Tokenverbrauch geschätzt 0,021296 USD. Die Anbieterrechnung wurde nicht abgeglichen. Die Latenzen der Kontrolle stammen aus Q5b, und bei vier Clips entspricht P90 dem Maximum. Weder die kleinen Kostendifferenzen noch die Latenzen begründen hier eine Qualitätsentscheidung.

**Empfehlung für Kiswahili: Alloy bei Tempo 1,0 als künftigen Standard weiterverfolgen.** Alloy 1,0 führt bei Rhythmus und Tempo im Mittel, erreicht durchgehend 5/5 bei Aussprache, Verständlichkeit und Vollständigkeit und liegt bei Natürlichkeit gleichauf mit Alloy 0,85. Alloy 0,85 bleibt als wählbares langsameres Tempo sinnvoll. Der längere Werkstatttext zeigt einen möglichen Vorteil dieser Einstellung im Einzelfall. Marin hat auf dieser Stichprobe keinen sprachlichen Vorteil, der einen Wechsel rechtfertigt.

Die Produktkonfiguration bleibt unverändert. Vier Texte und eine Einzelbewertung reichen für eine explorative Empfehlung. Für eine Freigabe bleiben die zweite unabhängige Hörbewertung und die Prüfung auf einem unabhängigen Bestätigungssatz offen. Der deutsche Fall `de-04` bleibt separat offen. Azure bleibt bis zur Rückmeldung von Microsoft zurückgestellt. Die Abschlussauswertung verbrauchte keine Provider-Anfragen.

### Strategischer Abschluss von Q5

GPT-Realtime-2.1 Mini bleibt das Produktmodell. Alloy bei 1,0 ist der vorläufige Favorit für Kiswahili, die produktive Konfiguration wird nicht geändert. Das Vollmodell ist zurückgestellt. Der Azure-Vergleich, eine zweite unabhängige Hörbewertung und die Prüfung auf dem Bestätigungssatz bleiben offen. Der kritische deutsche Aussprachebefund `de-04` geht als Diagnosefall in Q6 ein. Die Q5-Benchmarksoftware und der synthetische Korpus sind versionierbar. Audiodateien, Laufjournale, Blindzuordnungen und Einzelbewertungen bleiben privat.
