# SEC-01: Medienautorisierung und sichere Freigabe

**Status: CLOSED – produktiv verifiziert am 10.12.2026 (von Christian bestätigt).** SEC-01-Migration installiert; SQL-Postflight 15/15, lokale HTTP-Tests 9/9, vier GitHub-Checks und neun manuelle Produktions-Funktionstests erfolgreich. QA-01 bestand anschließend gegen `https://swahili-flashcards.vercel.app` mit **PASS 5/5** einschließlich anonymer, Cross-Owner-, Legacy- und gemischter Medienanfrage. Vercel Production meldete `f9ae75a` auf `main` als Ready / Current; die Commit-Zuordnung wurde vom QA-Runner nicht unabhängig verifiziert. Sechs historische Root-Bilder bleiben ohne Legacy-Autorisierung in Quarantäne. Die nachfolgenden Abschnitte dokumentieren den ursprünglichen Rollout und sind keine Aufforderung zu einem weiteren Migrationslauf.

## Ursache und Schutz

`authenticated` konnte `cards.image_path` und `cards.audio_path` über PostgREST direkt setzen. Die API-Prüfung beim Speichern griff dort nicht. Eine eigene Karte mit einem fremden Objektpfad konnte anschließend den Service-Role-Signer erreichen.

`20261203000000_card_media_authorization.sql` entzieht `authenticated`, `anon` und `PUBLIC` die Tabellenrechte `INSERT` und `UPDATE` auf `cards` und gewährt `authenticated` diese Rechte nur für die bisherigen Nicht-Medienspalten. `SELECT` und `DELETE` sowie die Owner-RLS bleiben bestehen; `service_role` behält ihre Rechte. Die Migration erstellt zusätzlich `legacy_card_image_authorizations`, eine ausschließlich für die Service Role zugängliche Zuordnung von Karte, Besitzer und historischem Bildpfad. Sie enthält bewusst **keine** automatische Übernahme historischer Zeilen.

Der Signer verlangt für Bilder und Audio mit modernem Pfad ein gültiges `<owner_key>/...`-Präfix. Ein Bild im historischen Bucket-Hauptverzeichnis wird nur signiert, wenn eine exakte Zuordnung aus `legacy_card_image_authorizations` für Karte, Besitzer und Pfad vorliegt. Ohne diese Zuordnung bleibt `imageUrl` für die betreffende Karte `null`; andere autorisierte Medien derselben Sammelanfrage bleiben verfügbar. Historisches Audio ohne Owner-Präfix und fremde Owner-Pfade werden nicht freigegeben. Fehler beim Lesen der Zuordnung oder beim Signieren sind dagegen Infrastrukturfehler: Die gesamte Anfrage schlägt ohne Signed URL fehl.

## Auswirkungen beim produktiven Rollout (historische Prüfung)

- Normale Karten- und Medienspeicherung über die Serverrouten nutzt die Service Role und bleibt nach Anwendung der Migration möglich.
- Direkte PostgREST-Schreibvorgänge für *andere* Kartenspalten bleiben möglich. Direkte Inserts oder Updates, die `image_path` oder `audio_path` setzen, werden verweigert. Vor dem Rollout prüfen, ob unbekannte Clients solche Schreibvorgänge verwenden.
- Für die sechs bekannten Legacy-Bilder ist eine Einzelentscheidung nötig. Es dürfen **0 bis 6** Freigaben entstehen; ohne Eintrag bleibt das jeweilige Bild in Quarantäne. Es werden weder Karten noch Storage-Objekte automatisch verändert, gelöscht oder verschoben.
- Die Zeitzonenmigration `20261201000000_user_time_preferences.sql` stand chronologisch vor SEC-01 und war vor dessen produktivem Lauf bereits installiert.

## Historischer Freigabeablauf in isolierter Umgebung und Produktion

1. Vor dem Rollout mit dem bestehenden lesenden Security-Audit die sechs Legacy-Referenzen erneut zählen. Jede Zuordnung aus `cards.id`, `cards.owner_key` und `cards.image_path` einzeln gegen die historischen Auditnachweise und das private Storage-Objekt prüfen. Keine Pfade oder Kartendaten in Logs oder Tickets übernehmen.
2. Migration in einer isolierten Instanz anwenden. Effektive Rechte mit `has_column_privilege` für `authenticated` auf `cards.image_path` und `cards.audio_path` prüfen: `INSERT=false`, `UPDATE=false`; für `german_text` weiterhin `INSERT=true`, `UPDATE=true`. Für `legacy_card_image_authorizations` müssen `anon` und `authenticated` sämtliche Tabellenrechte verlieren und RLS aktiviert sein.
3. Mit zwei isolierten Auth-Benutzern direkte PostgREST-INSERTs und UPDATEs auf beiden Medienspalten sowie den API-Pfad testen: A besitzt ein privates Bild und Audio. B kennt beide Pfade, kann sie weder in eigene Karten schreiben noch eine Signed URL dafür erhalten. A kann eigene Medien weiter abrufen. Ein separat autorisiertes Legacy-Bild funktioniert nur für die exakt freigegebene Karte und ihren Besitzer.
4. Nur fachlich bestätigte Legacy-Referenzen **einzeln und ausdrücklich** in `legacy_card_image_authorizations` eintragen. Ohne unabhängige Bestätigung bleiben Bilder in Quarantäne; 0 bis 6 Freigaben sind zulässig. Keine pauschale `INSERT ... SELECT`-Übernahme aus `cards` verwenden. Vor App-Deployment die Anzahl und den exakten Abgleich erneut prüfen; nur aggregierte Ergebnisse dokumentieren.
5. Erst danach den neuen App-Code freigeben. Eine erneute Sicherheitsprüfung muss sicherstellen, dass keine weiteren Root-Pfade, fremden Owner-Präfixe oder öffentlichen Buckets vorhanden sind. Bei unerwarteten Werten den Rollout stoppen und die Ursache untersuchen.

Der SEC-01-HTTP-Test mit echten GoTrue-Sitzungen bestand nach der Quarantäneänderung lokal mit 9/9; vier GitHub-Checks waren vor dem Merge erfolgreich. Die Tests verwenden künstliche Nutzer und private Test-Buckets. Sie belegen keine individuelle Freigabe der sechs historischen Bilder. Die produktiven Bucket- und Rechtebefunde stammen aus dem separat bestätigten SQL-Postflight.

Die folgende Abfrage liefert nur Berechtigungs- und Bestands-Flags. Sie eignet sich als lesender Preflight nach Anwendung der Migration:

```sql
select
  has_column_privilege('authenticated', 'public.cards', 'image_path', 'INSERT') as image_insert,
  has_column_privilege('authenticated', 'public.cards', 'image_path', 'UPDATE') as image_update,
  has_column_privilege('authenticated', 'public.cards', 'audio_path', 'INSERT') as audio_insert,
  has_column_privilege('authenticated', 'public.cards', 'audio_path', 'UPDATE') as audio_update,
  has_column_privilege('authenticated', 'public.cards', 'german_text', 'INSERT') as text_insert,
  has_column_privilege('authenticated', 'public.cards', 'german_text', 'UPDATE') as text_update,
  has_table_privilege('authenticated', 'public.legacy_card_image_authorizations', 'SELECT') as client_legacy_select,
  has_table_privilege('anon', 'public.legacy_card_image_authorizations', 'SELECT') as anon_legacy_select;

select count(*) as legacy_references
from public.cards
where image_path is not null and position('/' in image_path) = 0;

select count(*) as authorized_legacy_references
from public.cards c
join public.legacy_card_image_authorizations a
  on a.card_id = c.id and a.owner_key = c.owner_key and a.image_path = c.image_path
where c.image_path is not null and position('/' in c.image_path) = 0;
```

Erwartung nach der Einzelprüfung: vier Medien-Schreibflags `false`, zwei Text-Schreibflags `true`, beide Legacy-Leseflags `false`, `legacy_references = 6` und `authorized_legacy_references` zwischen `0` und `6`, entsprechend der Anzahl fachlich bestätigter Freigaben. Eine kleinere Freigabezahl ist kein Fehler. Unerwartete Bestands- oder Berechtigungswerte müssen vor dem App-Rollout geklärt werden.

## Ergänzender isolierter Legacy-Test

Die Tabelle `legacy_card_image_authorizations` wurde mit einer künstlichen Testkarte innerhalb einer SQL-Transaktion geprüft. Nur die exakte Kombination aus Karten-ID, Besitzer und Bildpfad ergab eine Freigabe; fremder Besitzer, fremde Karte und anderer Bildpfad ergaben jeweils keine Freigabe. Die Transaktion wurde zurückgerollt. Eine anschließende Kontrolle bestätigte 0 verbliebene Freigaben und 0 verbliebene Testpfade. Dies belegt die Datenbankzuordnung, nicht den vollständigen HTTP-Signer-Ablauf oder die Freigabe der sechs echten historischen Bilder.

## Rücknahme ohne Wiederöffnung der Lücke

Bei Problemen mit der neuen Zuordnung den Signed-URL-Endpunkt vorübergehend sperren und die betreffende Zuordnung nach Prüfung korrigieren. Die neue Pfadprüfung und die eingeschränkten Kartenspaltenrechte währenddessen beibehalten. Ein Zurückrollen auf den alten Signer oder erneute allgemeine Client-Schreibrechte für Medienspalten würde SEC-01 wieder öffnen und ist kein sicherer Betriebs-Rollback. Ein vollständiger Schema-Rollback ist erst nach Abschaltung aller davon abhängigen App-Versionen und gesonderter Sicherheitsfreigabe möglich.
