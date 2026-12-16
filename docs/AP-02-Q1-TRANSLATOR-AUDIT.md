# AP-02.Q1 Audit der Sprachqualität

Verglichen wurden der produktive Referenzcommit `eeece0c` und der Entwicklungsstand `bbd68c2`. Synthetische Reproduktionen liefen mit gemocktem Gateway und ohne Providerzugriff. Historische Berichte über lange oder leise Aufnahmen, Wiederholungen, schwankende Retrys, Zahlenfehler, Wortverwechslungen, 502 und Aussprache sind Nutzerbefunde. Originalaudio und manuell bestätigte Referenztranskripte standen für diesen Audit nicht zur Verfügung.

## Nachgewiesene Ursachen und technische Grenzen

| Priorität | Befund | Evidenz und betroffener Pfad |
| --- | --- | --- |
| P0 | Realtime-Finale konnte zu einem anderen Turn gelangen | Im synthetischen Test erfüllte eine fremde `item_id` den Waiter trotz Commit-Bestätigung für ein anderes Item. Der Fehler bestand in beiden Git-Ständen. Classic und Live V2 teilen `realtimeTranscriptionClient.ts`. |
| P0 | Unterschiedliche Qualitätsprüfung | Der reine Realtime-Textpfad in `server/translate.ts` leitete eine exakte 205-fache Wiederholung an die Übersetzung weiter. Dateiupload blockierte das exakte Muster. Ein leicht variiertes Muster konnte den alten Upload-Guard passieren. |
| P0 | Kontogrenze fehlte in lokalen Datenbanken | `pendingAudioStore.ts` und `incidentPersistence.ts` verwendeten feste Datenbanknamen pro Origin. Ein synthetischer A–B-Wechsel mit den beiden Originaladaptern aus `bbd68c2` reproduzierte die Offenlegung in beiden Stores. Eine historische Offenlegung mit realen Konten wurde nicht verifiziert. |
| P1 | Retry verlor die ursprüngliche Dauer | Der Pending-Datensatz bewahrte Blob, Richtung und Dauer. Der erneute Aufruf konstruierte einen neuen Stopwatch-Zeitraum für den bereits vorhandenen Blob. |
| P1 | Auffällig kurzes Transkript konnte technisch erfolgreich sein | Ein kurzer plausibler Text bei künstlich gesetzter Dauer von 54 Sekunden erreichte die Übersetzung. Die Dauer allein erlaubt keinen Schluss auf die gesprochene Menge. |
| P1 | Diagnoseprovenienz war unvollständig | Frühere Diagnose war absichtlich eine andere Session. Der Export konnte die Audiozuordnung pauschal als konsistent kennzeichnen. Upload-Bytes hatten keinen Hash und mehrere Versuche desselben Turns keine eigenen IDs. |
| P1 | Technischer Erfolg und Sprachprüfung waren nicht getrennt | `classicReport.ts` aggregierte technische Abschluss- und Fehlerereignisse. Ein 200-Ergebnis liefert keine unabhängige Evidenz für Bedeutungstreue oder Vollständigkeit. |
| P2 | Terra-Bezeichnung erklärt | Der Translator fordert im eigenen Gateway weiterhin `gpt-5.6-terra` an. Die zentrale Textmodellmigration betraf andere Aufrufer. Konfiguriertes, angefordertes und vom Provider gemeldetes Modell sind getrennte Nachweise. |

AP-02.1 schützt bereits Aufnahmebesitz und Abbruch, behandelt verspätete Callbacks verworfener Aufnahmen, isoliert die Löschung anhand der Turn-ID und hat die lokale WebKit-Blob-Kompatibilität adressiert. Die P0-Zuordnung bleibt auch auf einer warmen, korrekt arbeitenden Verbindung erforderlich.

## Offene Hypothesen und Folgeprüfungen

- MediaRecorder und der WebRTC-Sender erfassen unterschiedliche Datenpfade. Start-/Rebind-Reihenfolge, Track-Stummschaltung, RTP-Übertragung und das Erfassen des letzten Chunks sind getrennt zu messen. Ein vollständiger Blob oder dessen Hash bestätigt nicht die Realtime-Audioübertragung.
- Gemessene Live-Analyser-Werte dokumentieren Pegel, Stille und Clipping am Messpunkt. Browser und Geräte können unterschiedliche Standardwerte für AGC, Echo-Unterdrückung und Rauschreduktion anwenden. Weder ein niedriger Pegel noch ein hoher Pegel erklärt die beobachteten Wortfehler allein.
- In den verwendeten Realtime-Sessions erfolgt der Turn-Commit manuell. Classic nutzt ein kürzeres Finalisierungsbudget als der Transport und wechselt bei technischen Fehlern auf Dateiupload. Leere Finals, Zeitüberschreitungen und die tatsächliche übertragene Audiodauer müssen separat beobachtet werden.
- Kurze oder lange Transkripte, Code-Switching, Sprachübungen und Hintergrundgespräche brauchen Referenz und Hörprüfung. Kein Guard kann aus solchen Merkmalen eine korrekte Zahl oder ein fehlendes Wort ableiten.
- Bei 502 ist die kategorisierte Fehlerphase auszuwerten. Realtime-TTS hat mehrere mögliche Fehlerquellen wie Timeout, Providerfehler, Segmentgrenzen und Ausgabetranskriptprüfung. Zeit- oder Textgleichheit belegt keine gute Aussprache.
- Offizielle Modell-Lifecycle-Hinweise und tatsächlichen Projektzugriff getrennt prüfen. Q1 fand angekündigte Abschalttermine für Legacy-STT im Februar 2027 und Legacy-TTS im Januar 2027. [OpenAI Deprecations](https://developers.openai.com/api/docs/deprecations)

## Benchmark und Freigabe

Datei-STT zunächst außerhalb der Produktionspipeline vergleichen. Die bestehende Infrastruktur in `safeSttModelBenchmark` und `sameAudioBenchmark` eignet sich für direkten Modellvergleich und Produktpfad-Parität. Für freigegebene lokale Diagnosepakete Manifest-IDs, Dateipfad, Bytegröße und SHA-256 vor der Verwendung abgleichen. Jedes Datei-Modell erhält exakt denselben Blob. Realtime ist wegen seines eigenen Transport- und Commit-Verhaltens eine getrennte Messreihe.

Für Deutsch und tansanisches Kiswahili getrennt gegen bestätigte Referenzen messen. WER/CER, Auslassungen, Halluzinationen und bedeutungsverändernde Fehler separat zählen. Der Korpus soll kurze und lange Turns, Pausen, niedrige Pegel, Code-Switching, Zahlen, Preise, Uhrzeiten, Negationen, Namen und Ortsnamen enthalten. Wiederholte Läufe quantifizieren Streuung. Kosten und Latenz separat erfassen. Private Audios erfordern Freigabe und bleiben außerhalb des Git-Repositories.

Übersetzung mit festen, bestätigten Transkripten auf Bedeutungstreue, Vollständigkeit und Natürlichkeit testen. TTS mit denselben Texten blind auf Verständlichkeit, Wortakzent und Betonung vergleichen. Alloy und Marin bleiben die Referenzstimmen. Azure-Stimmen für sw-TZ können als getrennte Hörprobe evaluiert werden. [Azure Speech Sprachunterstützung](https://learn.microsoft.com/azure/ai-services/speech-service/language-support)

Vorgeschlagene Freigabekriterien sind keine falsch zugeordneten Finals, keine kontoübergreifende Offenlegung, vollständige Abdeckung der festgelegten Langaufnahmefälle, keine unmarkierten bedeutungsverändernden Fehler im Pflichtkorpus und eine vorab vereinbarte Hörbewertung für TTS. Synthetische Tests belegen Integrationsverhalten. Die sprachliche Bewertung erfordert einen geprüften Korpus und muttersprachliche Hörtests.
