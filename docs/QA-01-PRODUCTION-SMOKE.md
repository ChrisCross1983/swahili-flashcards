# QA-01: Lesender Production Smoke und Security Check

**Produktiver Nachweis vom 10.12.2026 (von Christian bestätigt): PASS 5/5**, keine FAIL-, BLOCKED- oder SKIP-Ergebnisse. Gegen `https://swahili-flashcards.vercel.app` bestanden `anonymous_media_401` (581 ms), `own_media_signed` (1943 ms), `cross_owner_hidden` (1332 ms), `legacy_image_quarantined` (1742 ms) und `mixed_batch_preserves_allowed_media` (1512 ms). Der angegebene Deployment-Commit war `f9ae75a`; der Runner verifizierte die Domain-Commit-Zuordnung nicht unabhängig. Dieser Nachweis schließt den offenen negativen SEC-01-Live-API-Test ab.

## Ein Befehl

```sh
npm run test:production -- --url https://swahili-flashcards.vercel.app --confirm-url https://swahili-flashcards.vercel.app --deployment f9ae75a --auth
```

Der Befehl läuft in Bash auf macOS. Danach nur die E-Mail-Adressen und Passwörter von **zwei bestehenden, ausdrücklich autorisierten Konten** interaktiv eingeben. Die Eingaben bleiben verborgen, stehen nicht in der Shell-History und werden nicht gespeichert. Das Skript ordnet die Konten intern zu und sucht geeignete eigene Karten automatisch. Karten- und Benutzerkennungen werden nicht angezeigt. Eine manuelle SQL-Vorbereitung ist nicht nötig.

Das Skript liest nur die vorhandenen öffentlichen Werte `NEXT_PUBLIC_SUPABASE_URL` und `NEXT_PUBLIC_SUPABASE_ANON_KEY` aus der Umgebung oder der ignorierten `.env.local`. Vor der Anmeldung gleicht es die Supabase-URL automatisch mit der vorhandenen lokalen Projektverknüpfung `supabase/.temp/project-ref` ab. Fehlt diese oder stimmt sie nicht überein, werden die angemeldeten Checks `BLOCKED`; der öffentliche Check läuft unabhängig. Die Produktionsdomain wird durch `--url` und `--confirm-url` ausdrücklich bestätigt. `--deployment` ist ein vom Bediener angegebener Commit-Hinweis und kein unabhängiger Deployment-Nachweis.

## Prüfungen und Ergebnis

Das Skript fragt über die normale Benutzersitzung unter RLS pro Konto höchstens 25 Kandidaten je Kartenart ab, jeweils mit ausdrücklichem Owner-Filter. Es sucht eine eigene moderne Karte mit Bild und Audio und eine eigene historische Root-Bild-Karte. Es fragt keine fremden Bestände ab. Liegen beide Kartenarten beim selben Konto, laufen alle fünf Checks: anonym 401, eigene signierte Bild-/Audiolinks samt `private, no-store`, kein Zugriff des zweiten Kontos, Legacy-Quarantäne und gemischte Sammelanfrage. Liegen sie bei verschiedenen Konten, läuft der Legacy-Check mit dem jeweiligen Besitzer; die gemischte Prüfung meldet `BLOCKED`. Fehlen geeignete Karten, steht der konkrete Grund im Ergebnis.

Jede Prüfung meldet `PASS`, `FAIL`, `SKIP` oder `BLOCKED` mit deutscher Erklärung und Dauer. Die letzte Zeile ist ein bereinigter JSON-Report für eine spätere Health-Center-Integration. Er enthält Zeitpunkt, Ziel, angegebenes Deployment und Status, aber keine IDs, E-Mails, Cookies, Tokens, Pfade oder signierten URLs. `PASS` als Gesamtstatus erfordert fünf bestandene Checks; `FAIL` hat Exit-Code 1, unvollständige Läufe Exit-Code 2. Ohne `--auth` kann der öffentliche 401-Check allein ausgeführt werden; die anderen vier Checks sind dann `SKIP`.

Nur falls die automatische Auswahl keine passende Karte findet, kann Christian denselben Befehl mit `--manual-cards` ergänzen. Dann werden zwei bereits bekannte Karten-IDs interaktiv und verborgen abgefragt. Der Fallback ändert keine Daten und umgeht RLS nicht.

## Sicherheitsgrenzen und Fehlersuche

Der Runner sendet `POST /api/cards/media` nur mit ausgewählten Karten-IDs. Der Server liest die Sitzung und owner-gefilterte Kartendaten und erzeugt signierte URLs; er schreibt weder Karten noch Storage-Objekte. Eine zusätzliche lesende RLS-Abfrage bestätigt vor dem Cross-Owner-Check, dass die Testkarte tatsächlich dem Medienbesitzerkonto gehört. Die signierten URLs werden auf Form und Bucket geprüft, ihre Objektbytes werden nicht heruntergeladen. Das schreibende `npm run test:sec01`-Harness und `scripts/security-smoke.mjs` dürfen nicht für Produktion verwendet werden. Die Admin-Health-Center-Routen benötigen Admin-Zugriff und sind keine öffentlichen Checks. Authentifizierte Produktionstests laufen nicht automatisch in GitHub Actions.

Ein interaktiver GoTrue-Login kann übliche Auth-Sitzungsmetadaten ändern; die Medienprüfungen selbst ändern keine persistenten Daten. Ohne geeignete autorisierte Konten oder Karten niemals auf andere Benutzerbestände ausweichen.

Die Fehlerdiagnostik unterscheidet Anmeldung von Konto A/B, fehlende oder ungültige manuelle IDs, fehlende eigene Medienpfade, unerwartete HTTP-Status- und API-Antworten, Linkformfehler und verweigerte Medienautorisierung. Eine für A und B unsichtbare Karte lässt sich ohne privilegierten Zugriff nicht sicher als gelöscht oder einem Dritten gehörend unterscheiden. Ein HTTP 503 der Medienroute belegt nicht, ob ein Storage-Objekt fehlt oder ein Dienst ausgefallen ist. Der Runner behauptet in diesen Fällen keine ungeprüfte Ursache.

Lokale Regression: `npm run test:production:unit`. Sie ist Teil der Standard-CI und verwendet keine Produktionskonten oder Produktionsrequests.
