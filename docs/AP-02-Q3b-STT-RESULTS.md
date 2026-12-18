# AP-02.Q3b · Kontrollierter Vergleich der STT-Modelle

## Verifizierte Datengrundlage

Die beiden privaten Läufe `upload-q3b` und `replay-q3b` wurden am 18.12.2026 lokal ausgewertet. Für jeden Lauf stimmen Planfingerprint, Ergebnis und Faktenreview überein. Alle 36 Ergebniszeilen sind abgeschlossenen, journalisierten Versuchen zugeordnet. Die bestätigten Referenzen und semantischen Urteile wurden erneut gegen die gespeicherten Scores berechnet. Innerhalb eines Pfads erhielten die Kandidaten identische Payload-Hashes. Die sechs Replay-Aufnahmen haben dieselben Original-Audio-Hashes und Referenzen wie ihre Upload-Gegenstücke. Kein erneuter Provider-Aufruf war erforderlich.

Die Dateien enthalten keine getrennt gemeldeten Ausführungsmodell-IDs für die Uploads oder die WebSocket-Finals. Die Replay-Sessions meldeten jeweils das angeforderte Sessionmodell. `gpt-transcribe-ws` ist der lokale Kandidatenname für die Provider-ID `gpt-transcribe`. Dieser Audit verifiziert Konsistenz und Bewertungen der gespeicherten Läufe. Der veröffentlichte Bericht enthält ausschließlich Aggregate und qualitative Befunde.

## Upload · alle zwölf Aufnahmen

Je sechs bestätigte deutsche und kiswahilisprachige Aufnahmen, 24/24 technisch abgeschlossen. Beide Modelle erhielten die Originaldatei. Die Benchmarks verwendeten keine Sprachhinweise, Prompts oder Keywords.

| Upload-Modell | WER DE | WER SW | CER SW | Fakten DE | Fakten SW | Fakten gesamt | Request Median | Request P90 | Geschätzte USD gesamt |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `gpt-transcribe` | 2,9 % | 46,5 % | 8,6 % | 11/11 | 9/10 | 20/21 | 1.050 ms | 2.648 ms | 0,00795 |
| `gpt-4o-mini-transcribe` | 1,0 % | 62,8 % | 16,4 % | 11/11 | 7/10 | 18/21 | 977 ms | 1.576 ms | 0,00450 |

Die Upload-Schätzungen entsprechen rund 0,00479 bzw. 0,00271 USD je Audiominute. Über diese Stichprobe hatte der neue Upload-Kandidat weniger kritische Fehler in Kiswahili und eine höhere deutsche WER. Die Zeitwerte messen Request bis zur vollständigen Antwort.

## Vier Wege · dieselben sechs Originalaufnahmen

Je drei deutsche und kiswahilisprachige Referenzen aus dem Upload-Satz. Upload verwendet die Originalbytes, Replay aus denselben Quellen dekodiertes PCM. Die vier Wege lieferten je sechs Ergebnisse. Die zwölf Upload-Ergebnisse sind Teil der vorherigen Tabelle.

| Modellpfad | WER DE | WER SW | CER SW | Fakten DE | Fakten SW | Fakten gesamt | Latenz Median / P90 | Geschätzte USD/Audiominute |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| Upload `gpt-transcribe` | 3,8 % | 30,4 % | 6,9 % | 7/7 | 4/5 | 11/12 | Request 1.050 / 9.277 ms | 0,00470 |
| Upload `gpt-4o-mini-transcribe` | 1,3 % | 65,2 % | 19,3 % | 7/7 | 3/5 | 10/12 | Request 1.361 / 2.082 ms | 0,00274 |
| Replay `gpt-transcribe-ws` | 3,8 % | 34,8 % | 7,6 % | 7/7 | 4/5 | 11/12 | Finalisierung 871 / 1.466 ms | 0,00470 |
| Replay `gpt-live-transcribe` | 5,0 % | 56,5 % | 18,6 % | 7/7 | 3/5 | 10/12 | Finalisierung 738 / 967 ms | 0,01777 |

Im Replay sank die Kiswahili-WER relativ um 38,5 %, die CER um 59,3 % und die geschätzten Kosten pro Audiominute um 73,5 %. Der Median der Finalisierung stieg um 133 ms. Finalisierung bedeutet manueller Commit bis bestätigtes Final und enthält weder die vorherige Audiowiedergabe noch Übersetzung oder Wiedergabestart. Upload-Request und Replay-Finalisierung haben verschiedene Startpunkte. Die Schätzungen beruhen auf gemeldeter Usage und dokumentierten Preisen. [OpenAI Pricing](https://developers.openai.com/api/docs/pricing)

## Befunde und Freigabegrenzen

- Der neue Kandidat erkannte die Aussage zum Verzicht auf Zucker im Tee in beiden Pfaden vollständig. Beim bisherigen Realtime-Modell ging die Aussage durch mehrere Wortersetzungen verloren.
- Bei einer Aufnahme der ostafrikanischen Uhrzeit `saa nne asubuhi` fehlte bei allen vier Varianten der konkrete Zeitwert. Das bleibt ein STT-Pflichtfall. Die Umrechnung einer korrekt erkannten Phrase in „zehn Uhr morgens“ ist zusätzlich Pflichtfall für Q4.
- In einer deutschen Replay-Aufnahme machte das bisherige Realtime-Modell aus einer Feststellung zum Preis eine Frage, obwohl die Geldbeträge erhalten blieben. Die Faktenbewertung deckt die annotierten Pflichtwerte ab. Satzmodus, Bedeutung und Vollständigkeit brauchen eigene Hör- und Textbewertung.
- Der Nutzer bestätigte teils erheblichen Ventilatorwind. Die Belastung wurde je Sample nicht quantifiziert. Die kleine Stichprobe und der gemeinsame Explorationskorpus erlauben keine repräsentative Qualitätsfreigabe. Der Replay-Test belegt weder vollständigen RTP-Empfang noch Gleichwertigkeit mit dem WebRTC-Produktpfad.

Q3c kann den dokumentierten Upload-Pfad in einer geschützten Preview prüfen. Für eine Produktionsfreigabe folgt die unabhängige Validierung nach dem [Q3a-Messplan](AP-02-Q3a-STT-BENCHMARK.md#testmatrix-für-arusha) und dem [Q3c-Gate](AP-02-Q3c-STT-PREVIEW.md).
