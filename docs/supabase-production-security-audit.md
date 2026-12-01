# Supabase Production Security Audit (read-only)

Diese Anleitung gehört zu [`sql/audit-production-security.sql`](../sql/audit-production-security.sql). Das Skript vergleicht den Live-Katalog mit den Sicherheitsannahmen des Repositorys. Es verändert weder Daten noch Schema, Policies, Grants, Buckets oder Migration History.

Offene oder nur teilweise abgeschlossene Ergebnisse werden dauerhaft in [`OPEN-SECURITY-FINDINGS.md`](./OPEN-SECURITY-FINDINGS.md) geführt.

Ein Katalog-Audit belegt Konfiguration und Datenintegrität zum Ausführungszeitpunkt. Es ist kein vollständiger Penetrationstest und kein Laufzeitnachweis für API-, JWT-, Cache- oder Signed-URL-Verhalten.

## Sichere Ausführung

1. Im Supabase Dashboard ausdrücklich das richtige Produktionsprojekt auswählen und dessen Namen/Projekt-ID nochmals prüfen.
2. Den SQL Editor öffnen und eine neue, nicht wiederverwendete Query anlegen. Es werden keine Service-Role-Schlüssel oder andere Zugangsdaten benötigt oder in die Query kopiert.
3. Aus dem Audit **nur einen nummerierten Abschnitt auf einmal** kopieren und ausführen. Nicht das gesamte Skript mit „Run“ starten.
4. Mit der ersten Abfrage in Abschnitt **00** beginnen. Sie prüft die 17 erwarteten Tabellen, Owner-Spalten sowie RLS/FORCE-RLS.
5. Danach die Katalogabschnitte **00B bis 05** einzeln ausführen. Abschnitt 04 erst nach seinem Storage-Preflight; Abschnitt 05B nur, wenn 05A die Migration-History-Tabelle und ihre `version`-Spalte bestätigt.
6. Abschnitt **06** als Spalten-Preflight ausführen. Abschnitte **07 bis 09** nur ausführen, wenn alle dafür benötigten Tabellen und Spalten als `OK` gemeldet wurden. Diese drei Abschnitte lesen Anwendungsdaten, geben aber ausschließlich aggregierte Counts zurück.
7. Abschließend Abschnitt **10** ausführen. Für historische, möglicherweise manuell angewandte Migrationen zusätzlich [`sql/audit-unrecorded-supabase-migrations.sql`](../sql/audit-unrecorded-supabase-migrations.sql) abschnittsweise verwenden. Keine Migration History reparieren.

Die Katalogabfragen sind leichtgewichtig. Die Count-Abfragen in 07 bis 09 können bei großen Tabellen dennoch Last erzeugen; sie sollten einzeln und in einem verkehrsarmen Zeitfenster ausgeführt werden. Ergebnisse nur als Audit-Metadaten ablegen. Keine nachträglichen Detailabfragen mit User-IDs, Karteninhalten, Tokens oder Storage-Pfaden ergänzen.

## Ergebnisbewertung

- **OK:** Der geprüfte Live-Zustand entspricht der im Repository erkennbaren Erwartung. Das beweist noch nicht, dass alle Laufzeitpfade sicher sind.
- **WARNING / MANUAL:** Drift, eine fehlende Historienzeile oder eine nicht eindeutig bewertbare Konfiguration. Den tatsächlichen Live-Ausdruck beziehungsweise die historische Ausführung prüfen, aber keine automatische Reparatur durchführen.
- **CRITICAL:** Insbesondere deaktiviertes RLS, ein öffentlicher Medien-Bucket, Client-Rechte auf service-only Tabellen, eine offene permissive Policy, ungewolltes Function-EXECUTE oder ein positiver Cross-Owner-Count. Ergebnis sichern, betroffenen Zugriffspfad stoppen beziehungsweise eskalieren und eine getrennt freigegebene Korrektur vorbereiten.

Bei Policy-Ergebnissen sind drei Ebenen auseinanderzuhalten:

1. **Tatsächliche Berechtigungen:** `has_*_privilege` und ACLs zeigen, welche Operationen eine Rolle grundsätzlich ausführen darf.
2. **RLS-Konfiguration:** RLS-Flags und Policy-Ausdrücke zeigen, wie Zeilen beschränkt werden sollen. Mehrere permissive Policies werden mit `OR` kombiniert.
3. **Laufzeitsicherheit:** Erst echte Requests mit gültigen JWTs beweisen das Zusammenspiel von Grants, RLS, API-Code, Service-Role-Pfaden und Storage.

## Manuell zu verifizieren

- Das Repository enthält kein vollständiges historisches Baseline-Schema. Fehlende oder abweichende Legacy-Spaltentypen müssen anhand der Katalogausgabe bewertet werden.
- Stand 30.11.2026: Supabase CLI 2.117.0 bestätigte mit `supabase migration list --linked` 15 von 15 Migrationen lokal und remote. Die zuvor fehlenden Versionen `20261129000000` und `20261130000000` wurden nach vollständigem Abgleich ihrer Wirkungen per `migration repair --status applied --linked` registriert; ihre SQL-Dateien wurden dabei nicht erneut ausgeführt. Künftige fehlende History-Zeilen weiterhin mit den Live-Artefakten abgleichen.
- `docs/supabase-schema.md` und `docs/storage-service-role-security.md` beschreiben für `card-images` und `card-audio` noch öffentliche URLs. Der aktuelle Anwendungscode verwendet private Buckets und kurzlebige Signed URLs. Maßgeblich für Produktion sind Bucket-Flag, Storage-Policies und Laufzeittests.
- Policy-Text-Heuristiken erkennen offensichtliche offene Bedingungen, ersetzen aber keine semantische Prüfung komplexer SQL-Ausdrücke.
- FORCE RLS schützt Tabellenbesitzer, verhindert aber keinen beabsichtigten `BYPASSRLS`-Zugriff der Supabase Service Role. Jeder serverseitige Service-Role-Pfad muss deshalb zusätzlich explizite Owner-Constraints besitzen.

## Zusätzliche isolierte Integrationstests

Diese Tests nur in einem isolierten Supabase-Stagingprojekt mit zwei eigens angelegten Testbenutzern A und B durchführen:

- Direkte PostgREST-Requests als `anon`, A und B gegen alle 14 Owner-RLS-Tabellen: Listen dürfen nie fremde Zeilen liefern; fremde IDs dürfen weder gelesen noch verändert oder gelöscht werden.
- Direkte Requests gegen `app_diagnostic_events`, `learning_run_health` und `app_admin_members`: `anon` und `authenticated` müssen vollständig abgewiesen werden; ausschließlich kontrollierte Serverpfade dürfen zugreifen.
- Parent-Child-Angriffe mit fremder `card_id`, `group_id`, `session_id`, `diagnostic_run_id` und manipuliertem `owner_key`; anschließend den unveränderten Zustand beider Benutzer verifizieren.
- Öffentliche Storage-URLs für alle drei Buckets müssen ohne Autorisierung scheitern. A darf keine Signed URL für Bs Objekt erhalten; eigene Signed URLs müssen nach Ablauf unbrauchbar sein und dürfen nicht über öffentliche Caches weitergegeben werden.
- Direkte Storage-Operationen prüfen: Für `translator-speech-quality-private` nur der eigene erste Pfadordner; für `card-images` und `card-audio` kein Clientzugriff, solange sie ausschließlich serververmittelt sind.
- `trainer_setup_counts` als `anon` und `authenticated` muss nicht ausführbar sein; der kontrollierte Serverpfad muss funktionieren und darf den Owner nicht aus einem Clientparameter übernehmen.
- Wiederholte und konkurrierende Requests mit fremden IDs ausführen und danach sowohl Datenbank- als auch Storage-Zustand beider Benutzer prüfen.

Die Produktionskonfiguration und die Aggregat-Counts benötigen echte, ausdrücklich manuell ausgeführte Supabase-Abfragen. Die Integrationstests benötigen zusätzlich ein isoliertes Stagingprojekt; sie dürfen nicht mit realen Fremdkonten oder Produktionsdaten durchgeführt werden.
