# AP-02 Übersetzer

## Teilpakete

| Paket | Umfang | Stand |
| --- | --- | --- |
| AP-02.1 | Recording Cancellation & Lifecycle | Lokal technisch abgeschlossen. Browser QA 10/10 und SEC-01 9/9 für `bbd68c2` bestätigt. |
| AP-02.Q1 | Language Quality & Root Cause Audit | Abgeschlossen. [Auditbefunde und Benchmark-Plan](AP-02-Q1-TRANSLATOR-AUDIT.md). |
| AP-02.Q2 | Transcription Integrity, Quality Protection & Privacy | Lokal implementiert. Native SEC-01-Abnahme 9/9. Browserabnahme 9/12. AP-02.Q2a korrigiert die Dauer-Assertion und die Beobachtung des tabübergreifenden Abbruchs. Erneute Browserabnahme offen. |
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
