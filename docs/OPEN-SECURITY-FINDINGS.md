# Offene Security- und Datenintegritätsbefunde

Dieses Dokument ist das dauerhafte Backlog für noch nicht abgeschlossene Sicherheits- und Datenintegritätsbefunde. Es enthält ausschließlich aggregierte Ergebnisse und keine Benutzer-IDs, Kartentexte, Tokens oder privaten Storage-Pfade.

Stand: 30.11.2026

## Statusübersicht

| ID | Kurzbeschreibung | Status | Schweregrad | Entdeckt |
|---|---|---|---|---|
| FINDING-001 | Verwaiste AI-Datensätze | **OFFEN** | Niedrig | 30.11.2026 |
| FINDING-002 | Karten ohne gültigen Auth-Besitzer | **OFFEN** | Mittel | 30.11.2026 |
| FINDING-003 | Storage-Objekte ohne gültigen Owner-Pfad | **IN PRÜFUNG** | Niedrig | 30.11.2026 |
| FINDING-004 | Abweichende Karten-Bildpfade | **WEITGEHEND GEKLÄRT** | Mittel | 30.11.2026 |
| RESOLVED-001 | Zu weitreichende Rechte auf Translator-Diagnosetabellen | **BEHOBEN** | Hoch vor Behebung; keine bestätigte Ausnutzung | 30.11.2026 |

Statusdefinitionen:

- **OFFEN:** Analyse oder Folgemaßnahme steht aus.
- **IN PRÜFUNG:** Untersuchung läuft; Ursache oder sichere Maßnahme ist noch nicht abschließend bestätigt.
- **WEITGEHEND GEKLÄRT:** Die Datenabweichung ist überwiegend erklärt; eine klar benannte Verifikation steht noch aus.
- **BEHOBEN:** Produktiver Risikozustand wurde beseitigt und verifiziert. Offene Dokumentations- oder Migrationsnacharbeiten bleiben ausdrücklich aufgeführt.

Schweregrade bewerten das bestätigte Risiko, nicht allein die Anzahl betroffener Datensätze. Keiner der vier offenen Befunde belegt derzeit einen Cross-User-Zugriff oder eine öffentliche Datenoffenlegung.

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

**Status:** WEITGEHEND GEKLÄRT – gezielter Laufzeittest offen
**Schweregrad:** Mittel – Abweichung von der aktuellen Owner-Pfad-Invariante; keine unautorisierte Medienausgabe nachgewiesen
**Entdeckt:** 30.11.2026

### Bestätigte Fakten

- Sechs `cards.image_path`-Einträge entsprechen nicht dem erwarteten `owner_key`-Präfix.
- Alle sechs Einträge verwenden das Legacy-Hauptverzeichnisformat.
- Die sechs zugehörigen Storage-Objekte existieren.
- Der bestehende Anwendungscode unterstützt bekannte Legacy-Bilder.
- Die sechs Einträge entsprechen den sechs noch durch `cards.image_path` referenzierten Objekten aus FINDING-003.

### Noch zu verifizierende Annahme

Die statische Legacy-Kompatibilität und bestehende Owner-Prüfungen sprechen für eine weiterhin autorisierte Medienanzeige. Das tatsächliche Laufzeitverhalten wurde für diese sechs Objekte noch nicht gezielt verifiziert.

### Nächste Aktionen

- Mit einem gezielten Laufzeittest die Owner-Prüfungen und tatsächliche Medienanzeige der Legacy-Bilder verifizieren.
- Dabei insbesondere Lesen, Signieren, Ersetzen und Löschen unter autorisiertem und fremdem Benutzerkontext prüfen.
- Keine Medienpfade automatisch ändern.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 09 „Media-path and storage-object owner-prefix integrity“.

## RESOLVED-001 – Zu weitreichende Rechte auf Translator-Diagnosetabellen

**Status:** BEHOBEN
**Schweregrad:** Hoch vor Behebung – weitreichende Tabellenrechte mit Integritätsauswirkung; keine Ausnutzung bestätigt
**Entdeckt:** 30.11.2026
**Produktiv behoben und verifiziert:** 30.11.2026

### Bestätigte Fakten

- Für `translator_diagnostic_sessions`, `translator_diagnostic_turns` und `translator_speech_quality_samples` hatten `anon` und `authenticated` zu weitreichende Rechte.
- `TRUNCATE`, `TRIGGER`, `REFERENCES` und `MAINTAIN` wurden in Supabase entzogen.
- Die Verifikation ergab für beide Rollen, alle drei Tabellen und alle vier Rechte jeweils `false`.

### Offene Nacharbeit

- Die produktive Änderung als versionierte Migration dokumentieren.
- Die Migration vor einer Anwendung gegen den Live-Zustand prüfen und nicht ungeprüft erneut ausführen.

### Audit-Referenz

- [`sql/audit-production-security.sql`](../sql/audit-production-security.sql), Abschnitt 02 „Effective table privileges“ und Abschnitt 02B „ACL entries“.

## Pflege bei künftigen Audits

1. Jeden neuen offenen Befund sofort mit stabiler ID, Entdeckungsdatum, Status und risikobasiertem Schweregrad ergänzen.
2. Bestätigte Fakten, Hypothesen und nächste Aktionen getrennt halten. Vermutungen niemals als Ursache oder Sicherheitslücke formulieren.
3. Nur aggregierte, nicht personenbezogene Evidenz dokumentieren; keine IDs, Inhalte, Tokens oder privaten Pfade eintragen.
4. Bei jeder Prüfung Datum, Audit-Skript/Abschnitt und den zuletzt bestätigten Zustand aktualisieren. Count-Änderungen nicht ohne erklärende Evidenz überschreiben.
5. Den Status nur nach nachvollziehbarer Evidenz auf **IN PRÜFUNG**, **WEITGEHEND GEKLÄRT** oder **BEHOBEN** ändern. Behobene Einträge nicht löschen, sondern mit Behebungs- und Verifikationsdatum erhalten.
6. Produktive Datenkorrekturen, Berechtigungsänderungen oder Migrationen immer separat prüfen und freigeben; dieses Backlog autorisiert keine Ausführung.
