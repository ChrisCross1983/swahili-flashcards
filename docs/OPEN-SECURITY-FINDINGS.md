# Offene Security- und Datenintegritätsbefunde

Dieses Dokument ist das dauerhafte Backlog für noch nicht abgeschlossene Sicherheits- und Datenintegritätsbefunde. Es enthält ausschließlich aggregierte Ergebnisse und keine Benutzer-IDs, Kartentexte, Tokens oder privaten Storage-Pfade.

Stand: 10.12.2026

## Statusübersicht

| ID | Kurzbeschreibung | Status | Schweregrad | Entdeckt |
|---|---|---|---|---|
| SEC-01 | Fremde Medienpfade in eigenen Karten können den Service-Role-Signer erreichen | **CLOSED – produktiv verifiziert** | Hoch | 03.12.2026 |
| FINDING-001 | Verwaiste AI-Datensätze | **OFFEN** | Niedrig | 30.11.2026 |
| FINDING-002 | Karten ohne gültigen Auth-Besitzer | **OFFEN** | Mittel | 30.11.2026 |
| FINDING-003 | Storage-Objekte ohne gültigen Owner-Pfad | **IN PRÜFUNG** | Niedrig | 30.11.2026 |
| FINDING-004 | Abweichende Karten-Bildpfade | **SECHS BILDER IN QUARANTÄNE; EIGENTÜMERSCHAFT UNGEKLÄRT** | Mittel | 30.11.2026 |
| FINDING-005 | Übermäßige EXECUTE-Berechtigungen für `trainer_setup_counts` | **BEHOBEN (Datenbankebene)** | Niedrig | 30.11.2026 |
| FINDING-006 | Übermäßige Default-Privileges im Schema `public` | **TEILWEISE BEHOBEN** | Mittel | 30.11.2026 |
| MIGRATION-HISTORY | Kartenformat- und Security-Migration registriert | **ABGESCHLOSSEN** | Hinweis | 30.11.2026 |
| RESOLVED-001 | Zu weitreichende Rechte auf Translator-Diagnosetabellen | **BEHOBEN** | Hoch vor Behebung; keine bestätigte Ausnutzung | 30.11.2026 |

Statusdefinitionen:

- **CLOSED:** Produktive Behebung und die vorgesehenen positiven und negativen Sicherheitsprüfungen sind bestätigt.
- **OFFEN:** Analyse oder Folgemaßnahme steht aus.
- **IN PRÜFUNG:** Untersuchung läuft; Ursache oder sichere Maßnahme ist noch nicht abschließend bestätigt.
- **WEITGEHEND GEKLÄRT:** Die Datenabweichung ist überwiegend erklärt; eine klar benannte Verifikation steht noch aus.
- **TEILWEISE BEHOBEN:** Der bestätigte produktive Teilbefund wurde nur teilweise korrigiert; klar abgegrenzte Restprüfungen oder Härtungen stehen aus.
- **BEHOBEN:** Produktiver Risikozustand wurde beseitigt und verifiziert. Offene Dokumentations- oder Migrationsnacharbeiten bleiben ausdrücklich aufgeführt.

Schweregrade bewerten das bestätigte Risiko, nicht allein die Anzahl betroffener Datensätze. Keiner der Befunde belegt derzeit einen tatsächlich ausgeführten Cross-User-Zugriff oder eine öffentliche Datenoffenlegung. SEC-01 wurde am 09.12.2026 laut Christians Abschlussbefund mit Migration und App-Code produktiv ausgerollt: SQL-Postflight 15/15, lokale HTTP-Tests 9/9, vier GitHub-Checks und neun manuelle Produktions-Funktionstests bestanden. Am 10.12.2026 bestätigte Christian zusätzlich QA-01 gegen die produktive Medienroute mit **PASS 5/5**, ohne FAIL, BLOCKED oder SKIP: anonym 401, eigene signierte Medien, Cross-Owner-Sperre, Legacy-Quarantäne und gemischte Anfrage. Die Zuordnung der Domain zu Commit `f9ae75a` wurde vom Runner nicht unabhängig verifiziert. Sechs Legacy-Bilder bleiben ohne Freigabe in Quarantäne. Details: [SEC-01-MEDIA-ROLLOUT.md](SEC-01-MEDIA-ROLLOUT.md) und [QA-01-PRODUCTION-SMOKE.md](QA-01-PRODUCTION-SMOKE.md).

## FINDING-001 – Verwaiste AI-Datensätze

**Status:** OFFEN
**Schweregrad:** Niedrig – bestätigte Datenintegritätsabweichung, aber kein nachgewiesener Cross-User-Zugriff
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- `ai_card_enrichment`: 71 Einträge ohne zugehörige Karte.
- Letzte Aktualisierungen dieser Einträge liegen zwischen 01.03.2026 und 30.05.2026.
- `ai_card_mastery`: 58 Einträge ohne zugehörige Karte.
- Letzte Aktualisierungen dieser Einträge liegen zwischen 10.03.2026 und 18.04.2026.
- Insgesamt wurden 129 verwaiste Einträge festgestellt.
- Acht Cross-Owner-Prüfungen waren unauffällig.

### Hypothese

Historische Überreste gelöschter Karten sind eine plausible Erklärung. Die Ursache ist nicht abschließend bestätigt.

### Nächste Aktionen

- Löschprozess für Karten und zugehörige AI-Datensätze nachvollziehen.
- Datenbeziehungen und fehlende beziehungsweise nicht wirksame Löschkaskaden prüfen.
- Auswirkungen der verwaisten Einträge auf AI-Coach, Statistiken und Speicherbedarf bewerten.
- Keine automatische Datenbereinigung durchführen.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 07 „Core parent/child integrity“.

## FINDING-002 – Karten ohne gültigen Auth-Besitzer

**Status:** OFFEN
**Schweregrad:** Mittel – verletzte Besitzerintegrität; keine fremde Nutzung oder Offenlegung nachgewiesen
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- 30 Karten besitzen einen `owner_key`, der keiner vorhandenen `auth.users.id` entspricht.
- Die Karten verteilen sich auf sechs unterschiedliche Owner-UUIDs.
- Es wurden keine leeren oder syntaktisch ungültigen Owner-Schlüssel festgestellt.
- Der Erstellungszeitraum reicht vom 25.12.2025 bis zum 30.12.2025.

### Hypothese

Historische Test- oder Legacy-Daten sind möglich. Diese Ursache ist nicht bewiesen.

### Nächste Aktionen

- Frühere Migrationen, Testdatenimporte und Löschvorgänge aus diesem Zeitraum nachvollziehen.
- Historische Besitzerzuordnungen und das Verhalten bei Auth-Account-Löschungen prüfen.
- Keine Karten löschen oder einem anderen Besitzer zuordnen.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 08 „User, diagnostics and translator relationship integrity“.

## FINDING-003 – Storage-Objekte ohne gültigen Owner-Pfad

**Status:** IN PRÜFUNG
**Schweregrad:** Niedrig – Legacy- und Storage-Hygiene ungeklärt; keine aktive Datenfreigabe nachgewiesen
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- Im privaten Bucket `card-images` existieren 23 Bildobjekte ohne gültiges Auth-Owner-Präfix.
- Alle 23 Objekte liegen direkt im Bucket-Hauptverzeichnis und entsprechen damit der Legacy-Struktur.
- Sechs Objekte werden noch durch `cards.image_path` referenziert.
- 17 Objekte werden durch keine `cards.image_path` referenziert.
- Der Bucket ist nachweislich privat.
- Es wurden keine öffentlichen Storage-Policies gefunden.
- Eine aktive Datenfreigabe ist nicht nachgewiesen.

### Hypothesen

- Für die 17 nicht über `cards.image_path` referenzierten Objekte kommen verwaiste Legacy-Dateien oder andere historische Verwendungen infrage.
- Andere mögliche Verwendungen dieser 17 Objekte sind noch nicht ausgeschlossen.

### Nächste Aktionen

- Ausschließlich aggregiert untersuchen, ob die 17 nicht durch `cards.image_path` referenzierten Objekte noch anderweitig verwendet werden.
- Mögliche historische Verwendungen nur ohne Ausgabe privater Pfade oder Inhalte prüfen.
- Keine Storage-Objekte löschen oder verschieben.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitte 04 „Storage“ und 09 „Media-path and storage-object owner-prefix integrity“.

## FINDING-004 – Abweichende Karten-Bildpfade

**Status:** Sechs Bilder in Quarantäne; ursprüngliche Eigentümerschaft ungeklärt
**Schweregrad:** Mittel – Abweichung von der aktuellen Owner-Pfad-Invariante; keine unautorisierte Medienausgabe nachgewiesen
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- Sechs `cards.image_path`-Einträge entsprechen nicht dem erwarteten `owner_key`-Präfix.
- Alle sechs Einträge verwenden das Legacy-Hauptverzeichnisformat.
- Die sechs zugehörigen Storage-Objekte existieren.
- Der aktuelle SEC-01-Signer gibt Root-Bilder nur nach exakter Einzelautorisierung frei; produktiv sind 0 von 6 autorisiert.
- Die sechs Einträge entsprechen den sechs noch durch `cards.image_path` referenzierten Objekten aus FINDING-003.

### Sicherheitsentscheidung

Die damalige Uploadroute verwendete die Service Role ohne Nutzerprüfung; der Kartenpfad war im damaligen API-Request manipulierbar. Storage-`owner_id = NULL` und heutiger `cards.owner_key` beweisen die ursprüngliche Bild-Eigentümerschaft nicht. Deshalb bleiben alle sechs Bilder ohne Einzelautorisierung in Quarantäne.

### Nächste Aktionen

- Nur bei unabhängiger fachlicher Bestätigung eine exakte Karte-Owner-Pfad-Zuordnung einzeln freigeben; andernfalls Quarantäne beibehalten.
- Keine Medienpfade oder Storage-Objekte automatisch ändern.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 09 „Media-path and storage-object owner-prefix integrity“.

## FINDING-005 – Übermäßige EXECUTE-Berechtigungen für `trainer_setup_counts`

**Status:** BEHOBEN auf Datenbankebene – Funktionstest offen
**Schweregrad:** Niedrig – unnötig breite Funktionsberechtigung, aber RLS blieb wirksam und ein Cross-User-Datenabfluss wurde nicht nachgewiesen
**Entdeckt:** 30.11.2026
**Produktiv behoben und verifiziert:** 30.11.2026

### Bestätigte Fakten

- `public.trainer_setup_counts(text,text,date)` war für `anon` und `authenticated` ausführbar.
- Die Funktion verwendet `SECURITY INVOKER`; die zugrunde liegenden Tabellen sind RLS-geschützt.
- Ein tatsächlicher Cross-User-Datenabfluss wurde nicht nachgewiesen.
- In Supabase wurden die `EXECUTE`-Rechte für `PUBLIC`, `anon` und `authenticated` entzogen.
- Die anschließende Live-Verifikation ergab `anon=false`, `authenticated=false` und `service_role=true`.

### Repository-Abgleich

- Die bestehende Migration `20261123000000_trainer_setup_counts_rpc.sql` entzieht `PUBLIC` die Ausführung und gewährt sie der `service_role`.
- Direkte `EXECUTE`-Grants an `anon` und `authenticated` werden dort nicht ausdrücklich entzogen.
- Die sechs Anweisungen der Migration `20261130000000_restrict_production_privileges.sql` wurden produktiv abgeglichen; die Migration wurde als angewendet registriert, ohne ihre SQL-Anweisungen erneut auszuführen.

### Offene Maßnahmen

- Den Trainer-Funktionspfad gezielt testen, damit der alleinige Zugriff über die `service_role` nachweislich weiterhin funktioniert.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 03C „All public routines and effective EXECUTE access“.

## FINDING-006 – Übermäßige Default-Privileges im Schema `public`

**Status:** TEILWEISE BEHOBEN
**Schweregrad:** Mittel – unnötig breite Standardrechte konnten neue Tabellen betreffen; für bestehende Tabellen wurde kein entsprechender Clientzugriff festgestellt
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- Die Rollen `postgres` und `supabase_admin` vergaben ursprünglich weitreichende Standardrechte auf neu erstellte Tabellen im Schema `public`.
- Für durch `postgres` erstellte Tabellen wurden `TRUNCATE`, `TRIGGER`, `REFERENCES` und `MAINTAIN` aus den Default-Privileges für `anon` und `authenticated` entzogen.
- Für durch `postgres` erstellte Sequenzen wurden `SELECT`, `UPDATE` und `USAGE` aus den Default-Privileges für `anon` und `authenticated` entzogen; bestehende Sequenzen im Schema `public` wurden nicht gefunden.
- `EXECUTE` auf `public.set_updated_at()` wurde `PUBLIC`, `anon` und `authenticated` entzogen; der bestehende Trigger bleibt erhalten.
- Neue Funktionen erhalten weiterhin offene Default-`EXECUTE`-Rechte. Diese werden mit dieser Migration nicht geändert.
- Die produktive Verifikation zeigt dort nur noch explizite Tabellen-Default-Grants für `SELECT`, `INSERT`, `UPDATE` und `DELETE`.
- Auf bestehenden Tabellen wurden keine `TRUNCATE`-, `TRIGGER`- oder `MAINTAIN`-Berechtigungen für `anon` oder `authenticated` gefunden.
- `CREATE` auf dem Schema `public` ist für `anon=false`, `authenticated=false` und `service_role=false`; für `postgres=true` und `supabase_admin=true`.
- Für die geprüften Rollen wurden keine expliziten globalen Default-ACL-Einträge gefunden.
- `supabase_admin` blieb als Supabase-verwaltete Rolle unverändert.
- Default-`EXECUTE`-Grants für Funktionen bleiben offen und sind noch nicht abschließend bewertet.

### Einordnung

- Die konkret bestätigten übermäßigen Tabellen-Default-Rechte von `postgres` sind produktiv korrigiert.
- Für bestehende Tabellen wurde kein entsprechender gefährlicher Client-Grant festgestellt.
- Ob und wie Default-Privileges der verwalteten Rolle `supabase_admin` sowie offene Default-`EXECUTE`-Rechte neuer Funktionen angepasst werden dürfen, ist noch nicht abschließend geklärt.

### Offene Maßnahmen

- Offene Default-`EXECUTE`-Grants für neue Funktionen separat inventarisieren und risikobasiert bewerten.
- Änderungen an `supabase_admin` nur nach Abgleich mit den Supabase-Vorgaben erwägen.
- Die bestätigten produktiven Korrekturen sind in der registrierten Migration `20261130000000_restrict_production_privileges.sql` versioniert.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitte 03B „Effective public-sequence privileges“, 03C „All public routines“ und 03D „Default privileges“.

## MIGRATION-HISTORY – Kartenformat- und Security-Migration registriert

**Status:** ABGESCHLOSSEN – Registrierung und History abgeglichen am 30.11.2026
**Schweregrad:** Hinweis – frühere Lücke in der Migration History
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- Zum Zeitpunkt des produktiven Audits waren 13 von 14 geprüften Repository-Migrationen in der Supabase Migration History registriert.
- Die Spalten `german_format` und `swahili_format` wurden einschließlich Datentyp, Nullbarkeit, Defaults und Kommentaren vollständig mit `20261129000000_card_text_formatting.sql` abgeglichen.
- Die sechs Berechtigungsanweisungen aus `20261130000000_restrict_production_privileges.sql` wurden mit den produktiven Prüfungen abgeglichen.
- Beide Versionen wurden mit Supabase CLI 2.117.0 per `migration repair --status applied --linked` registriert. Keine der beiden SQL-Dateien wurde dabei erneut ausgeführt.
- `supabase migration list --linked` bestätigte anschließend 15 von 15 Migrationen lokal und remote.

### Einordnung

- Die Registrierung dokumentiert den abgeglichenen produktiven Zustand; sie belegt nicht, auf welchem Weg die Änderungen ursprünglich ausgeführt wurden.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 05 „Migration history and security-relevant schema drift“.

## RESOLVED-001 – Zu weitreichende Rechte auf Translator-Diagnosetabellen

**Status:** BEHOBEN
**Schweregrad:** Hoch vor Behebung – weitreichende Tabellenrechte mit Integritätsauswirkung; keine Ausnutzung bestätigt
**Entdeckt:** 30.11.2026
**Produktiv behoben und verifiziert:** 30.11.2026

### Bestätigte Fakten

- Für `translator_diagnostic_sessions`, `translator_diagnostic_turns` und `translator_speech_quality_samples` hatten `anon` und `authenticated` zu weitreichende Rechte.
- `TRUNCATE`, `TRIGGER`, `REFERENCES` und `MAINTAIN` wurden in Supabase entzogen.
- Die Verifikation ergab für beide Rollen, alle drei Tabellen und alle vier Rechte jeweils `false`.

### Repository-Abgleich

- Die allgemeine Migration `20261113000000_public_owner_rls_hardening.sql` entzieht den betroffenen Owner-Tabellen bereits sämtliche Clientrechte, bevor sie nur CRUD für `authenticated` neu gewährt.
- Die konkrete produktive Korrektur bleibt in `20261130000000_restrict_production_privileges.sql` als explizite, idempotente Migration dokumentiert.
- Die sechs Berechtigungsanweisungen wurden mit dem produktiven Zustand abgeglichen und die Migration anschließend ohne erneute SQL-Ausführung als angewendet registriert.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 02 „Effective table privileges“ und Abschnitt 02B „ACL entries“.

## Pflege bei künftigen Audits

1. Jeden neuen offenen Befund sofort mit stabiler ID, Entdeckungsdatum, Status und risikobasiertem Schweregrad ergänzen.
2. Bestätigte Fakten, Hypothesen und nächste Aktionen getrennt halten. Vermutungen niemals als Ursache oder Sicherheitslücke formulieren.
3. Nur aggregierte, nicht personenbezogene Evidenz dokumentieren; keine IDs, Inhalte, Tokens oder privaten Pfade eintragen.
4. Bei jeder Prüfung Datum, Audit-Skript/Abschnitt und den zuletzt bestätigten Zustand aktualisieren. Count-Änderungen nicht ohne erklärende Evidenz überschreiben.
5. Den Status nur nach nachvollziehbarer Evidenz auf **IN PRÜFUNG**, **WEITGEHEND GEKLÄRT** oder **BEHOBEN** ändern. Behobene Einträge nicht löschen, sondern mit Behebungs- und Verifikationsdatum erhalten.
6. Produktive Datenkorrekturen, Berechtigungsänderungen oder Migrationen immer separat prüfen und freigeben; dieses Backlog autorisiert keine Ausführung.
