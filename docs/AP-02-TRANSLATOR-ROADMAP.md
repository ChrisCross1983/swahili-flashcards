# AP-02 Übersetzer

## Teilpakete

| Paket | Umfang | Stand |
| --- | --- | --- |
| AP-02.1 | Recording Cancellation & Lifecycle | Lokal technisch abgeschlossen. Browser QA 10/10 und SEC-01 9/9 für `bbd68c2` bestätigt. |
| AP-02.Q1 | Language Quality & Root Cause Audit | Abgeschlossen. [Auditbefunde und Benchmark-Plan](AP-02-Q1-TRANSLATOR-AUDIT.md). |
| AP-02.Q2 | Transcription Integrity, Quality Protection & Privacy | Q2/Q2a in `8b172f9` abgenommen. Native Browser-Tests 12/12, SEC-01 9/9. Kein Merge in main. |
| AP-02.Q2b | Realtime Attribution & Audio Diagnostics | Synthetisch reproduzierte Diagnosefehler lokal korrigiert. Native Wiederholungsabnahme offen. |
| AP-02.Q3 | Same-Audio-STT und Transportnachweis | Korpus und Referenzen einfrieren, Datei-STT und Realtime getrennt messen. |
| AP-02.Q4 | Translation Quality | Kandidaten mit identischen bestätigten Eingangstexten vergleichen. |
| AP-02.Q5 | TTS Quality | Identische Zieltexte blind anhören und technische Ergebnisse separat messen. |
| AP-02.Q6 | Diagnosepakete und integrierte Abnahme | Freiwillige Audioexporte und eigenständiges Sprachqualitäts-Gate. |
| AP-02.2 | Long Recording Reliability & Payload Management | Bis zum Qualitätsbenchmark zurückgestellt. Vollständigkeit von Aufnahme und Transport separat prüfen. |
| AP-02.3 | Translation & TTS Recovery | Nach Q2 die TTS-Fehlerphasen korrelieren. Übersetzungs- und TTS-Vergleiche mit festen Eingaben durchführen. |
| AP-02.4 | Transcription Quality | Reproduzierbaren Benchmark mit bestätigten Referenzen durchführen. Modellentscheidungen anhand der Ergebnisse und Modellverfügbarkeit treffen. |
| AP-02.5 | Translator UI/UX | Offen |
| AP-02.6 | Integrated Acceptance | Offen |

Für AP-02.5 vorgemerkt

- Sprechtempo als kompakte Auswahl mit sechs sinnvollen Abstufungen
- Deutlich erkennbare Stimmenauswahl Alloy und Marin
- Einheitliche Interaktionszustände sämtlicher bedienbarer Elemente
- Standardmäßig maximal drei sichtbare aktuelle Übersetzungen
- Ältere Übersetzungen aufklappbar, ohne Datenverlust
- Schneller Zugang zum Diagnosebereich bei langen Gesprächen
- Eigener Reports- und Exportbereich innerhalb der Diagnoseeinstellungen
- Kompaktere responsive Gestaltung
- Korrekte Build- und Umgebungsanzeige

## Aufnahme-Lifecycle in AP-02.1

`TranslatorView` koordiniert den Classic-Übersetzer unter `/translator`. Der Reducer bildet Mikrofonaufbau, Aufnahme und Verarbeitung als sichtbare Zustände ab. Der `AudioRecorderController` besitzt MediaRecorder, Listener, Chunks, Blob und Capture-Stream. Die Aufnahme-Vorschau älterer Pending-Audio-Einträge besitzt davon unabhängige Audio-Elemente. Der Classic-Realtime-Manager besitzt die WebRTC-Verbindung, Eingabefreigabe, Timeouts und den Turn. Bei kalter, nicht verfügbarer oder für WebKit deaktivierter Realtime-Erkennung verarbeitet die bestehende Übersetzungsroute den MediaRecorder-Blob. Die Route verwendet die vorhandenen STT-, Übersetzungs- und Fallbackpfade. Die Browser-App startet TTS nach der synchronen Übernahme der Übersetzung in den Verlauf. Die experimentelle Live-Ansicht unter `/translator/live` hat einen eigenen Gesprächsmodus.

- **Übersetzen / Tafsiri** schließt den Recorder regulär ab und verarbeitet den aktuellen Turn. Sein Blob bleibt bis zur Übernahme des Ergebnisses in IndexedDB für Recovery verfügbar. TTS verwendet die vorhandenen Player, Abbruchsignale und Caches.
- **Verwerfen / Futa rekodi** invalidiert die Turn-Identität vor der Bereinigung. Der Aufnahmestart bleibt auch bei noch offenem Berechtigungsdialog abbrechbar. Ein verspäteter Mikrofonstream wird beendet. Auf Desktop kann ein deaktivierter Capture-Stream wiederverwendet werden. WebKit erhält für den nächsten Turn einen frischen Stream.
- Während der Verarbeitung einer frischen Aufnahme kann derselbe Turn bis zur Übernahme der Übersetzung verworfen werden. IndexedDB-Schreibvorgänge für diesen Turn werden vor dessen gezielter Löschung abgewartet. Eine lokale Löschmarkierung aus Turn-ID und Flag hält die Aufnahme währenddessen auch bei einem Reload von Recovery fern. Bei einem Löschfehler bleibt die Markierung zur Unterdrückung des Eintrags erhalten. Wenn IndexedDB und die lokale Markierung gleichzeitig ausfallen, lässt sich eine physische Löschung oder Unterdrückung nach Reload nicht garantieren. Ein bestehender Recovery-Eintrag hat seine eigene Verwerfen-Aktion.
- Der Realtime-Manager kann einen unbestätigten Eingabepuffer leeren und eine gesunde Verbindung wiederverwenden. Bei Abbruch während der Realtime-Finalisierung wird die Verbindung geschlossen, damit verspätete Ergebnisse nicht einen späteren Turn erreichen. Der nächste Turn darf bereits lokal aufnehmen. Ggf. wärmt er eine neue Verbindung im Hintergrund auf.
- Beim Übergang in die Audiovorbereitung ist die Übersetzung bereits Teil des Verlaufs. **Sprachausgabe stoppen** kann die verbleibende Ausgabevorbereitung oder laufende Wiedergabe beenden.
- `recording_discarded` erscheint als lokales Sitzungsereignis mit Zeitpunkt und Phase. Der Testreport und der Diagnoseexport enthalten dieses Ereignis ohne Turn-ID, Text oder Audio. Es löst keinen Recovery-Vorgang und keinen Fehler im Health Center aus. Technische Bereinigungsfehler erscheinen separat mit einem festen Ressourcencode und können im lokalen Bericht den Status auf degradiert setzen. Ein an einen externen Dienst übertragener Audio- oder Textanteil kann durch Browser-Abbruch oder Verbindungsende nicht zurückgerufen werden.

Die Browserabnahme vom 16.12.2026 nach AP-02.1a ergab fünf bestandene von acht Fällen. AP-02.1b ergänzt die fehlenden AUTO-Diagnostikfelder im Übersetzungs-Mock. In WebKit speichert der bestehende Pending-Audio-Store neue Aufnahmen als `ArrayBuffer` mit dem ursprünglichen Blob-MIME-Type. Beim Lesen entsteht daraus wieder ein Blob. Bereits gespeicherte Blobs bleiben lesbar. Datenbankversion, Turn-Schlüssel und Löschumfang bleiben gleich. Die Korrekturen sind lokal umgesetzt. Die erneute Browserabnahme umfasst auch einen isolierten IndexedDB-Test mit nicht persistentem Kontext in beiden Engines und persistentem WebKit-Kontext.

## AP-02.Q2 Integrität und Kontentrennung

- Realtime ordnet genau einen offenen Commit der bestätigten `item_id` zu. Ein früh eintreffendes Final wird begrenzt gepuffert. Duplikate, fremde Items und Fehler werden kategorisiert. Ein verlorener Commit-Ack erfordert eine neue Verbindung. Nach bekanntem Item kann der Transport verspätete Finals auf derselben Verbindung sicher ignorieren. Live V2 nutzt denselben Transport und Guard. Die Live-Ansicht hat keinen Originaldatei-Rescue.
- Realtime-Text und Audio-Upload nutzen denselben Guard vor der Übersetzung. Verdacht bleibt vom blockierten Ergebnis und von der sprachlichen Prüfung getrennt. Bei blockiertem Realtime-Text versucht Classic einmal den Upload des Originals. Innerhalb des Uploads ist höchstens eine Alternative über den bestehenden Whisper-Pfad möglich. Ein erneut auffälliges Ergebnis nach Qualitäts-Recovery wird blockiert. Das Audio bleibt bei einem Fehlschlag für eine bewusste Wiederholung erhalten, sofern es erfolgreich gespeichert werden konnte.
- Retry behält Dauer, Richtung und Originalaufnahme-ID. Verarbeitungsversuche haben eigene IDs. Der Datei-Hash bezieht sich auf die dem Datei-Gateway übergebenen Bytes. Er bestätigt weder Empfang beim Provider noch die übertragene WebRTC-Audiofolge. Ein gemeldetes Modell wird separat geführt. Bei Realtime bezeichnet es die gemeldete Session-Konfiguration, keine unabhängige Bestätigung der Modellausführung. Fehlende Angaben bleiben unbekannt.
- Pending Audio und Incidents sind an den verifizierten Benutzer gebunden. Logout und Accountwechsel invalidieren die Arbeitsansicht. Die Speicher-Namensräume behalten die Datensätze für eine spätere Anmeldung desselben Kontos. Die früheren ownerlosen Datenbanken bleiben unangetastet und sind aus der normalen UI weder lesbar noch wiederherstellbar. Blob- und ArrayBuffer-Formate werden innerhalb des jeweiligen Namensraums unterstützt.
- Browserprofil, Developer Tools, Erweiterungen und Code mit Origin-Zugriff können lokale Daten grundsätzlich lesen. Die Trennung ist keine Festplattenverschlüsselung. Ownerlose Altdaten brauchen für eine Wiederherstellung ein separates Verfahren mit nachweisbarer Zuordnung. Eine Rückkehr zu `bbd68c2` macht neue kontoabhängige Daten in der alten UI unsichtbar und öffnet dort wieder den alten gemeinsamen Datenbestand. Ein partieller Rollback sollte die Kontentrennung beibehalten.
- Der ZIP-Export kennzeichnet aktuellen oder früheren Snapshot und validiert Session-, Report-, Turn- und Versuchszusammenhänge. Gelesene Originaldateien werden mit Bytegröße und SHA-256 verzeichnet. Unzuordenbare Audiofiles werden ausgelassen und Inkonsistenzen ausgewiesen. Diagnose-Hashes bleiben lokal im Bericht. Die Ergebnisqualität ist bis zur menschlichen Prüfung offen.

## AP-02.Q2b Preview-Audit

### Evidenz

Der Nutzer meldete für Chrome auf dem MacBook im AUTO-Modus bei Preview `8b172f9` zwölf technische Übersetzungserfolge aus 15 Aufnahmestarts, drei bewusste Abbrüche, keinen Verbindungsabbruch und eine bestätigte Wiederverwendung einer Verbindung. Alle zwölf TTS-Anfragen waren erfolgreich. Elf Ausgaben liefen vollständig, eine wurde bewusst gestoppt. Zwölf verschiedene Realtime-Items und zwölf exportierte WebM-Aufnahmen mit extern bestätigten Datei-Hashes wurden gemeldet. Die Zähler, RMS-Werte, Hörprüfung und Hashprüfung sind bereitgestellte Abnahmebefunde. Einzelereignisse und Audiodateien wurden für Q2b nicht unabhängig erneut ausgewertet. Das positive Gegenbeispiel dauerte 29,4 Sekunden und bewahrte laut Abnahme alle kritischen Informationen. Die bestätigten Fehler bei Geldbetrag, erkannter Sprache und Uhrzeit bleiben Sprachqualitätsfehler ohne gesicherte Transportursache.

### Realtime

`ClassicRealtimeSessionManager` benutzt den gemeinsamen `RealtimeTranscriptionClientV2` mit einem offenen Commit. Der Anbieter liefert einen Commit-Ack mit `item_id`. `previous_item_id` ist optional und bezeichnet den Vorgänger. Der Client-Correlation-ID wird im Ack kein Echo garantiert. Deltas und Terminal-Events gehören zum angegebenen Item und Content-Part. Das offizielle Beispiel für einen manuellen Turn puffert Resultate, bis der Ack das Item identifiziert. WebRTC hat separate Kanäle für Audio und Steuerereignisse. Ein Ack beweist damit kein vollständiges RTP-Intervall. [OpenAI Realtime Transcription](https://developers.openai.com/api/docs/guides/realtime-transcription) · [Server Events](https://developers.openai.com/api/reference/resources/realtime/server-events) · [WebRTC und Push-to-talk](https://developers.openai.com/api/docs/guides/realtime-conversations#push-to-talk)

Bei `8b172f9` führte jedes gültig geformte Transkriptionsereignis ohne Waiter zum gleichen `stale_transcription_event`-Zähler wie ein altes bestätigtes Item. Ein Delta bei offenem Commit vor dessen Ack ging außerdem ohne Zuordnung verloren. Der gezielte Regressionstest reproduziert beides. Die 219 historischen Meldungen lassen sich aus einem Summenzähler weder den zwölf Turns zuordnen noch nach Duplikat, Alt-Item, frühem Delta und sonstigen Events zerlegen. Die acht sichtbaren ersten Deltas und vier fehlenden Marker passen zu mehreren möglichen Ereignisfolgen. Die zwölf Finals belegen Abschluss und Item-Zuordnung für die jeweiligen erfolgreichen Turns.

Q2b unterscheidet bestätigte frühe Deltas vor Commit und vor Ack, bestätigte frühe Finals, bekannte veraltete Items, beobachtete Duplikate, fremde und nicht zuordenbare Ereignisse sowie Ack- und Final-Timeouts. Vor dem Commit hält der Client ausschließlich begrenzte ID-Hinweise. Bei offenem Commit bleiben bis zu 64 frühe Deltas im Arbeitsspeicher. Erst ein passender Ack erlaubt die Übergabe an den bisherigen Delta-Konsumenten. Der erste Delta-Zeitpunkt aus dieser Übergabe bezeichnet den Zeitpunkt der verifizierten Verarbeitung. Deltas dienen der Anzeige und Diagnostik. Übersetzung und Live V2 verwenden weiterhin das bestätigte Final. Abbruch, Clear und Verbindungswechsel verwerfen vorbereitete Zustände. Geschlossene oder fremde Items lösen keinen Turn aus. Classic verwendet beim Retry das getrennt gespeicherte Original und die ursprüngliche Richtung. Ein Sprachwechsel ändert keine Zuordnungsregel.

Classic startet MediaRecorder vor Clear/Rebinding und der Freigabe des Senders. Beim Abschluss finalisiert der lokale Recorder den Blob, bevor die Realtime-Finalisierung fortgesetzt wird. Der Sender wird anschließend deaktiviert und der Commit gesendet. Dadurch können lokale Aufnahme und gesendete Medienzeit auseinanderliegen. Verlust einer ersten oder letzten Silbe durch Rebinding, RTP, Jitterpuffer oder Commit-Reihenfolge ist für keinen Preview-Turn nachgewiesen. Der Bericht hält dafür Browserzeitpunkte für Sendersteuerung, Commit und Ack neben Recorderzeiten fest. Die Senderzeitpunkte fehlen in Live V2 bewusst, weil es den Mikrofontrack separat steuert. RTP-Zähler oder bestätigte serverseitige Audio-Dauer wären zusätzliche technische Evidenz. Zuerst eine freigegebene synthetische Probe mit markiertem Anfang und Ende, schnellen Folgeturns, Discard und Reconnect auf Mac Chrome und iOS/WebKit vergleichen. Kein künstlicher Flush-Delay auf Verdacht.

### Audio und Sprachqualität

Die zwölf gemeldeten WebM-RMS-Werte liegen zwischen −23,5 und −10,7 dBFS. `learningSignal.signalQuality` beschreibt die vorhandene Benchmark-Evidenz aus Same-Audio-Vergleich, Originalaufnahme und Review. Der neue Name `learningEvidenceQuality` macht diese Bedeutung explizit und das alte Feld bleibt kompatibel. Ein `low`-Wert sagt nichts über Audiopegel, Hintergrundgeräusch oder Verständlichkeit aus.

Der einwilligungsgebundene Browser-Analyser startet nach Rebind. Er liest nominell alle 200 ms ein Fenster von 512 PCM-Samples. Bei 48 kHz sind das rund 10,7 ms pro Fenster. Der RMS ist die Wurzel des Mittels der quadrierten Stichproben, der Peak ihr größter Betrag. Beide werden als dBFS auf zwei Nachkommastellen ausgegeben. Die Verhältnisse sind auf vier Stellen gerundete Sampleanteile. Clipping ist ein Hinweis bei Betrag ≥0,99, Stille ein Hinweis bei Betrag <0,01 und `speechActivityRatio` zählt Beträge ≥0,02. Ventilatorgeräusch kann diese Schwellen ebenfalls überschreiten. Die Fenster sind weder eine VAD noch ein SNR- oder Verständlichkeitsmaß. Fensterzahl, Samplezahl, Kontext-Samplerate und Zeitspanne ermöglichen die Einschätzung der Messabdeckung. Fehlende Fenster bleiben als nicht gemessen markiert. Erfasste niedrige Aktivität und exakt null Energie bleiben auch nach erfolgreicher STT als Messung erhalten. Dateidekodierung über die gesamte WebM-Aufnahme, der lokale Analyser und beim Provider eintreffendes Audio sind unterschiedliche Messobjekte. Classic fordert `audio: true`, Live V2 explizit AGC, Echo-Unterdrückung und Rauschreduktion. Der Provider nutzt separat `far_field`. Effektive Browserwerte sollten in einer praktischen Vergleichsmessung über die Track-Settings erhoben werden. Die Preview belegt kein defektes Mikrofon.

Der Guard eignet sich für mechanische Anomalien wie Schleifen, leere bzw. nicht verwertbare Transkripte und starke Schrift- oder Sprachindizien. Auffällige Fragmentierung und Sprachwechsel können einen Verdacht auslösen. Plausible falsche Zahlen, Namen, Uhrzeiten oder Verneinungen erfordern eine unabhängige Transkription oder bestätigte Referenz. Die gemeldeten Fehler bleiben darum trotz technischem Abschluss und unauffälligem Guard offene Qualitätsfälle.

### Abnahmekriterien für Q3 bis Q6

- **Q3 STT.** `SafeSttModelBenchmarkRunner` für direkte Modellvergleiche und `SameAudioBenchmarkRunner` für Produktpfad-Parität erweitern. Einwilligungsgebundene, lokal gehaltene Originaldateien per MIME, Bytegröße und SHA-256 beim Import verifizieren. Kandidaten erhalten identische Bytes pro Fall. Ein versionierter, unabhängig gegengeprüfter Referenztext und annotierte Pflichtfakten bleiben für alle Kandidaten konstant. WER/CER mit dokumentierter Normalisierung sowie Auslassungen, Halluzinationen und kritische Fakten getrennt auswerten. Deutsch und Kiswahili nach Erst-/Zweitsprache, kurzer/langer Aufnahme, leise/normal/lauter Stimme sowie Ruhe, Ventilator und Straßenlärm stratifizieren. Latenz, Wiederholungsstreuung und Kosten je Versuch ausweisen. Realtime als eigene Messreihe mit Transportmarkern führen. Gate sind reproduzierbare Paarungen, vollständige Abdeckung aller Pflichtgruppen und dokumentierte kritische Treffer und Fehler. Modellfreigaben erfolgen separat.
- **Q4 Übersetzung.** Eingänge aus bestätigten Referenzen einfrieren und kontrolliert erzeugte STT-Fehler als getrennte Vergleichsgruppe führen. Deutsch und tansanisches Kiswahili in beide Richtungen prüfen. Blind bewerten anhand von Bedeutung, Vollständigkeit, Natürlichkeit sowie Preisen, Namen, ostafrikanischen Uhrzeiten und Negationen. Abnahme verlangt pro Kandidat dieselben Texte und eine unabhängige Zweitbewertung strittiger Pflichtfakten.
- **Q5 TTS.** Das vorhandene `scripts/compare-tts-models.mjs` als lokale Benchmarkbasis nutzen. Text, Stimme, Tempo und Format pro Modellvergleich fixieren. Alloy und Marin getrennt auswerten. Hörende bewerten blind Aussprache, Betonung, Natürlichkeit, Verständlichkeit und vollständige Wiedergabe. Technisch Fehlerquote, Zeit bis zur tatsächlichen Wiedergabe und Kosten separat erfassen. Abnahme verlangt vollständige Testausgaben und eine vorab definierte Hörschwelle für beide Sprachen.
- **Q6 Export und integrierte Abnahme.** Das vorhandene Diagnose-ZIP um eine eigene optionale TTS-Audiospur erweitern. Audioquelle getrennt von Originalaufnahme, Session, Turn und STT-/TTS-Attempt eindeutig zuordnen. SHA-256, Bytezahl, MIME, Modelle, Stimme und Tempo ins Manifest aufnehmen. Eigene Einwilligung für TTS-Audio, kontogebundener Zugriff, kurze Aufbewahrung, explizite Löschung und Export nur bei aktiver Auswahl. Vorhandener Player und Cache bleiben die Quelle bis zur Ausgestaltung der Löschregeln. Das Gate verlangt Manifest-Validierung sowie Discard-, Stop- und Konto-Wechsel-Tests in beiden Browsern. Separates Sprachqualitäts-Gate verlangt vorab vereinbarte Schwellen je Sprache und keine unmarkierten kritischen Faktenfehler im eingefrorenen Pflichtkorpus. AP-02.5 behält die vorgemerkten UI/UX-Themen. Audiokomprimierung bleibt bis nach der Qualitätsabsicherung zurückgestellt.

## Lokale Validierung

Node 22 mit den vorhandenen Projektabhängigkeiten verwenden.

```sh
node --version
git status --short --branch
git diff --check
node scripts/check-migrations.mjs
./node_modules/.bin/tsc --noEmit
npm test
node --test scripts/tts-audio.test.mjs
npm run test:production:unit
OPENAI_API_KEY= \
NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321 \
NEXT_PUBLIC_SUPABASE_ANON_KEY=ci-placeholder-anon-key \
SUPABASE_URL=http://127.0.0.1:54321 \
SUPABASE_SERVICE_ROLE_KEY=ci-placeholder-service-key npm run build
npm run test:sec01
```

SEC-01 benötigt eine lokale Docker- und Supabase-CLI-Umgebung mit Loopback-Zugriff. Der separate `scripts/security-smoke.mjs` benötigt isolierte Testkonten und einen lokalen Entwicklungsserver. Er ruft AI-Coach-POST-Routen auf. Für einen kostenfreien Durchlauf muss die Provideranbindung des Tests isoliert oder gemockt sein. [SEC-01-AUTOMATION.md](SEC-01-AUTOMATION.md) · [CI-RELEASE-GATE.md](CI-RELEASE-GATE.md)

### Browserabnahme mit AP-02.1c

Vorausgesetzt sind Node 22, die vorhandenen Projektabhängigkeiten, Docker Desktop, Supabase CLI und die installierten Playwright-Browser Chromium und WebKit. Der Runner verwendet unter macOS den lokalen Docker-Desktop-Socket. Beim ersten lokalen Start können fehlende öffentliche Supabase-Container-Images geladen werden.

```sh
npm run test:translator:local
```

Der Runner startet Docker Desktop bei Bedarf und wartet bis zu zwei Minuten auf den lokalen Daemon. Er erstellt ein temporäres Supabase-Projekt mit eigenen Ports und lädt das versionierte Bootstrap-Schema und die Migrationen. Die zwei synthetischen Konten entstehen über den verifizierten lokalen Auth-Endpunkt. Next.js startet aus einer temporären Kopie ohne Projekt-`.env.local`. Playwright prüft Chromium und WebKit mit einem Worker ohne Retries. Die zwölf Fälle nutzen die vorhandenen Translator-Mocks und prüfen den Kontowechsel in beiden Engines.

Das Ergebnisverzeichnis steht am Ende der Ausgabe. `summary.json` enthält die bereinigten Ergebnisse je Browser und Testposition. Dieser Runner schaltet Traces aus, damit Login-Requests und Cookies aus den Berichten bleiben. Bei einem regulären Ende werden App und Supabase-Projekt geschlossen und das Arbeitsverzeichnis entfernt. Das Ergebnisverzeichnis und Docker Desktop bleiben verfügbar.

- `PASS` erfordert zwölf bestandene Fälle und erfolgreiches Cleanup. Exitcode 0.
- `FAIL` kennzeichnet gescheiterte Browserfälle. Exitcode 1.
- `BLOCKED` kennzeichnet fehlende Voraussetzungen, unvollständige Tests, übersprungene Fälle oder fehlgeschlagenes Cleanup. Einzelne übersprungene Fälle stehen als `SKIP` im Bericht. Exitcode 2.
- Bei Ctrl+C bricht der Runner die laufenden Prozesse ab und führt das Cleanup aus. Exitcode 130.

Bei einem Portkonflikt meldet der Runner die betroffene Phase. Ein neuer Aufruf verwendet andere freie Ports. Bei fehlgeschlagenem Cleanup stehen Projekt-ID und temporärer Arbeitsordner in der Ausgabe. Im normalen Terminal kann das **angegebene Projekt** gezielt beendet werden:

```sh
DO_NOT_TRACK=1 DOCKER_HOST="unix://$HOME/.docker/run/docker.sock" \
  supabase stop --workdir "<ausgegebenes Arbeitsverzeichnis>" \
  --project-id "<ausgegebene Projekt-ID>" --no-backup
```

Den temporären Arbeitsordner nach erfolgreichem Stop bei Bedarf entfernen. Ergebnisse aus früheren Läufen liegen weiterhin lokal. `test-results/` und `playwright-report/` sind ignoriert. Git verfolgt die bereits eingecheckte `test-results/.last-run.json` weiterhin. Um sie künftig nur lokal zu behalten, bei der nächsten autorisierten Änderung am Index `git rm --cached -- test-results/.last-run.json` ausführen.

Die Orchestrator-Tests lassen sich ohne Docker und Browser mit `node --test scripts/test-translator-local.test.mjs` ausführen.

Für die Geräteabnahme auf MacBook und iPhone in isolierter Umgebung Mikrofonaufbau und Aufnahme verwerfen, direkt erneut aufnehmen, regulär übersetzen und separat die Ausgabe stoppen. Beim Start mit offener Mikrofonfreigabe nach Verwerfen die Freigabe erteilen und den nachfolgenden Start prüfen. Vor kostenpflichtigen Provideraufrufen ist eine Freigabe erforderlich. Für eine spätere Aktivierung von WebKit-Realtime gilt das bestehende Promotion-Gate. [README.md](../README.md#webkit-realtime-promotion-gate)

## Rollback

Die Änderung benötigt keine Datenbankmigration. Solange der Arbeitsbaum ausschließlich die AP-02.1-Änderungen enthält, lässt sich der getrackte Patch sichern, prüfen und lokal zurücknehmen.

```sh
git diff --binary 497bf62 > /tmp/ap-02.1.patch
git apply -R --check /tmp/ap-02.1.patch
git apply -R /tmp/ap-02.1.patch
```

Nach einem späteren Commit lässt sich AP-02.1 mit `git revert <AP-02.1-Commit>` zurücknehmen. Bereits gelöschte Aufnahmen bleiben gelöscht. Ein Stand vor AP-02.1b kann die neuen WebKit-Datensätze erst nach erneuter Aktualisierung als Audio öffnen.
