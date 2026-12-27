# AP-02.Q8f.1 · Azure Speech-to-Text Challenger

Stand 27.12.2026. Explorative Gegenprobe auf vier von Christian bestätigten synthetischen Q8a.1-Entwicklungsclips. Die zwei SW-Aufnahmen sprechen denselben Satz mit Azure-TTS-Stimmen Daudi und Rehema. Ergebnis gilt für diese Clips. Unabhängige menschliche Sprecher und Geräuschsituationen bleiben offen.

## 1. Ausgangslage und Fehlerstufen

Referenz für beide SW-Clips ist `Nipe ndizi nne na maembe mawili, tafadhali.` („Gib mir bitte vier Bananen und zwei Mangos“). Die gespeicherten Q8a.1-Ergebnisse zeigen:

| Clip/Modus | GPT-Transcribe-Transkript | Gespeicherte Terra-Ausgabe | Erste Fehlerstufe und Folge |
|---|---|---|---|
| Daudi explizit | Ni pendizi nne na maembe mawili tafadhali. | Vier Kochbananen und zwei Mangos, bitte. | STT trennt die Wörter `Nipe ndizi` falsch. Terra erhält Mengen und Mango, verengt Banane zu Kochbanane. |
| Daudi AUTO | Ni pindi zinne na maembe mawili tafadhali. | Vier Brötchen und zwei Mangos, bitte. | STT entstellt die Bitte und Banane. Terra deutet die mehrdeutige Wortfolge kritisch falsch. |
| Rehema explizit | Ni pendizi nne na maembe mawili tafadhali. | Vier Bananen und zwei Mangos, bitte. | STT-Wortgrenzen falsch. Terra rekonstruiert Bedeutung der Referenz korrekt. |
| Rehema AUTO | Niipendizi nne na maembe mawili tafadhali. | Vier Orangen und zwei Mangos, bitte. | STT entstellt die Wortgrenzen und Aussprachewiedergabe. Terra ersetzt Bananen durch Orangen. |

Die isolierte Terra-Qualität bei korrekt erkanntem Originaltext bleibt offen. Diese Untersuchung vergleicht die Spracherkennung; die Terra-Ausgaben sind ausschließlich historische Hinweise auf die erste Fehlerstufe. Deutsche Referenzen sind `Ich zahle höchstens 25.000 Tansania-Schilling für beide Reifen.` und `Der Termin ist am 18. Juni um 16:20 Uhr.` GPT Transcribe erkannte beide jeweils wortgetreu. [Q8a.1](AP-02-Q8a-STT-CONSOLIDATION.md)

## 2. Microsoft-Dokumentation und Ressource

- Standard-Echtzeit-STT unterstützt `de-DE` und `sw-TZ`. Beide stehen auch in der expliziten Locale-Liste für Language Identification. At-start LID nimmt bis zu vier Kandidatensprachen an; `de-DE` und `sw-TZ` sind zwei unterschiedliche Basissprachen. Der Dienst wählt auch bei fremdsprachigem Audio einen der angebotenen Kandidaten. Die Kombination eignet sich für den begrenzten DE/SW-Modus. [Sprachsupport](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-support) · [Sprachidentifikation](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/language-identification)
- `germanywestcentral` unterstützt Echtzeit-STT. Die Standard-REST-Kurzschnittstelle dokumentiert WAV/PCM oder OGG/Opus (16 kHz mono); die Speech SDK unterstützt WAV/PCM und weitere Formate. Für die Gegenprobe wurde das offizielle Node Speech SDK mit einem PCM-Push-Stream (16 kHz, 16 Bit, mono) genutzt. Die Original-WAVs wurden per SHA-256 gegen Q8a geprüft und mit FFmpeg ausschließlich im Speicher auf 16 kHz resampelt. Dadurch unterscheidet sich das technische Eingabeformat von GPT Transcribe (24-kHz-Original-WAV). [Regionen](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/regions) · [Audioformate](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short)
- F0 erlaubt fünf Audio-Stunden pro Monat gemeinsam für Standard- und Custom-Echtzeit-STT, mit maximal einer gleichzeitigen Base-Model-Anfrage. Fast/Batch-Transkription ist in F0 nicht verfügbar. Microsoft erklärt, dass beim Erreichen der Freigrenze eine Anfrage abgelehnt oder gedrosselt wird und ein kostenpflichtiger Tarif ausdrücklich gewählt werden muss. [Preise](https://azure.microsoft.com/en-us/pricing/details/speech/) · [Quotas](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits) · [Microsoft Q&A, F0](https://learn.microsoft.com/en-au/answers/questions/5566384/azure-ai-speech-what-happens-after-free-tier-%28t0%29)

Die bestehende Ressource `swady-speech` wurde im Q5-Bericht als F0 in Germany West Central bestätigt. Lokaler Vorabcheck ergab vorhandenen `AZURE_SPEECH_KEY` und Region `germanywestcentral`; nur diese Zugangsdaten wurden verwendet. Der aktuelle SKU-/Restkontingentwert konnte nicht unabhängig abgefragt werden (Azure CLI fehlt, Browser-Runtime meldet `No browser is available`). Der Lauf stützt sich auf den dokumentierten F0-Status der bestehenden Ressource, die feste F0-Grenze und das kleine Anfragelimit. Kein Tarifwechsel, keine neue Ressource. Auf Basis der vorhandenen Tarif-Evidenz und der erfolgreichen Anfragen sind 0 USD zu erwarten, Rechnungsnachweis offen. [Q5 Azure-Ressource](AP-02-Q5a-TTS-ARCHITECTURE-AND-BENCHMARK.md)

## 3. Live-Ergebnisse STT

Vier vorab bestätigte Originaldateien, je explizit und AUTO. Das SDK wurde temporär außerhalb des Repository installiert. Je Fall ein `recognizeOnceAsync`, seriell, 25 s Timeout, Stopp bei Fehler, keine vom Runner ausgelöste Wiederholung. AUTO über SDK-`AutoDetectSourceLanguageConfig` mit `de-DE` und `sw-TZ`. Keine zusätzlichen Audio-Dateien. Keine produktive Integration. Messzeit umfasst SDK-Verbindung bis Erkennung; GPT-Zeit aus vorherigem Uploadlauf. Acht erfolgreiche Azure-STT-Erkennungsanfragen, 0 neue OpenAI-, Terra-, TTS- oder andere Erkennungsanfragen. Eventuelle interne SDK-Netzwerkhandshakes sind keine zusätzlichen vom Runner gestarteten Erkennungsanfragen.

| Clip/Modus | Azure-Transkript | Azure Locale | Azure ms | GPT ms | Azure WER/CER | GPT WER/CER |
|---|---|---|---:|---:|---:|---:|
| Daudi explizit | Nipe ndizi 4 na maembe mawili tafadhali. | sw-TZ vorgegeben | 4487 | 2874 | 14,3 % / 8,6 % | 28,6 % / 0 % |
| Rehema explizit | Nipe ndizi 4 na maembe mawili tafadhali. | sw-TZ vorgegeben | 2408 | 2303 | 14,3 % / 8,6 % | 28,6 % / 0 % |
| Katja Preis explizit | Ich zahle höchstens 25000 Tansania Schilling für beide Reifen. | de-DE vorgegeben | 2684 | 2131 | 11,1 % / 1,9 % | 0 % / 0 % |
| Katja Termin explizit | Der Termin ist am 18. Juni um 16:20 Uhr. | de-DE vorgegeben | 2788 | 2330 | 0 % / 0 % | 0 % / 0 % |
| Daudi AUTO | Nipe ndizi 4 na maembe mawili tafadhali. | sw-TZ erkannt | 2756 | 2929 | 14,3 % / 8,6 % | 42,9 % / 2,9 % |
| Rehema AUTO | Nipe ndizi 4 na maembe mawili tafadhali. | sw-TZ erkannt | 2916 | 2409 | 14,3 % / 8,6 % | 28,6 % / 2,9 % |
| Katja Preis AUTO | Ich zahle höchstens 25000 Tansania Schilling für beide Reifen. | de-DE erkannt | 5531 | 1257 | 11,1 % / 1,9 % | 0 % / 0 % |
| Katja Termin AUTO | Der Termin ist am 18. Juni um 16:20 Uhr. | de-DE erkannt | 2810 | 2225 | 0 % / 0 % | 0 % / 0 % |

WER/CER mit bestehendem `scoreResult` gegen die menschlich bestätigten Referenzen neu berechnet, inklusive bisher fehlender GPT-AUTO-Werte. Azure schreibt `nne` als `4` sowie `25.000 Tansania-Schilling` als `25000 Tansania Schilling`; die Metrik zählt Formatabweichungen. Die Bedeutung und Pflichtinformationen bleiben in allen acht Azure-Ausgaben erhalten. Die niedrige GPT-CER bei entstellten SW-Wortgrenzen zeigt die Begrenzung der Zeichenmetrik. Semantisch äquivalente Zahlendarstellungen und Bindestriche führen hier zu null inhaltlichen Abweichungen bei Azure. Bitte-/Aufforderungsmodus, beide Mengen, Obstsorten, Preisobergrenze, Währung, beide Reifen, Datum und Uhrzeit bleiben jeweils erhalten. GPT-AUTO-Sprachrichtung wurde historisch durch Terra bestimmt; keine separate GPT-STT-Locale in der gespeicherten Providerantwort. Azure-LID meldet viermal die korrekte Locale direkt aus dem STT.

| Messwert | Azure | GPT Transcribe (Q8a.1) |
|---|---:|---:|
| Erkennung technisch | 8/8 | 8/8 |
| Kritische SW-Bedeutung komplett als STT-Text | 4/4 | 0/4 wortgetreu; Wortgrenzen und lexikalische Zuordnung entstellt |
| Deutsche Pflichtinformationen | 4/4 | 4/4 |
| Median STT | 2799 ms | 2316,5 ms |
| P90 STT (nearest rank) | 5531 ms | 2929 ms |
| Audio-Eingabe insgesamt | ca. 34,781 s | ca. 34,781 s |
| Geschätzte STT-Kosten | 0 USD im bestehenden F0 | 0,002850 USD (38 abgerechnete Audiosekunden laut Provider) |

Azure meldete Erkennungsdauern summiert 27,78 s (Gesprächsabschnitte, keine Abrechnungsangabe). Maximal eingeplant ca. 35 Audiosekunden, entsprechend unter 0,2 % des monatlichen F0-STT-Kontingents von 18.000 s. Zeitwerte sind wegen unterschiedlicher Transportpfade, Cold-Start und kleinem Satz explorativ. Rohresultate lokal unter `.translator-stt-benchmark/q8f1-azure/results.json`. Die vorhandene GPT-Datei wurde nur gelesen.

## 4. Entscheidung und Reihenfolge

1. Azure erkennt den bestätigten tansanischen Marktsatz in allen vier Modi bedeutungstreu und mit korrekter Wortgrenze. GPT Transcribe hat auf denselben Originalclips in jedem SW-Fall den Satzanfang entstellt. Weil beide Clips aus Azure TTS stammen und denselben Satz enthalten, besteht ein möglicher Vorteil durch synthetische Stimmen desselben Anbieters.
2. Bei den beiden deutschen Sätzen bestehen ausschließlich Formatunterschiede in der gemessenen Stichprobe. Die kritischen Preis- und Zeitwerte bleiben korrekt.
3. Azure AUTO identifiziert beide Sprachen direkt im Audio in 4/4 Fällen. GPTs bestehende AUTO-Kette erkannte die Richtung ebenfalls in 4/4 Fällen über die Übersetzung.
4. Azure ist in diesem kleinen Test der qualitativ bessere STT-Kandidat für SW, unter F0 nominal kostenfrei und mit bestehender Azure-Infrastruktur nutzbar. GPT Transcribe bleibt schneller und ist bereits in den Upload-/Rescue-Pfad eingebunden. Azure benötigt einen Speech-SDK- oder vergleichbaren Echtzeitadapter, PCM-Aufbereitung, Timeout-/Fehlerzuordnung und Integration der Locale-Ergebnisse, F0-Dienstgrenzen sowie Datenschutz- und Browser-/Transportprüfung. Ein Wechsel des Live-WebRTC-Modells würde zusätzlich eine eigene Transportprüfung benötigen. Standard-S0-Kosten und Produktionskapazität sind offen. Die geringe absolute Preisdifferenz der Probe rechtfertigt für sich allein keinen Wechsel.
5. **Empfehlung:** Q8f.2 vor weiterer Modellkonsolidierung als kleinen unabhängigen Vergleich mit freigegebenen menschlichen DE-/SW-Sprechern und verdächtigen Mengen/Negationen/Zeitangaben durchführen. Bei Bestätigung eine geschützte Azure-STT-Upload-/Rescue-Preview als gezielte Variante prüfen. Q8b (Realtime-Transport) erst nach Entscheid über den geeigneten Upload-Kandidaten. Keine allgemeine Qualitätsfreigabe oder automatische Providerumstellung. Q8a-Dokumentation und bestehende Zielkonfiguration sind im Repository als Basis vorhanden.
