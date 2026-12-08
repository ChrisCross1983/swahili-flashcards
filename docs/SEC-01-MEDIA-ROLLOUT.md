# SEC-01: Medienautorisierung und sichere Freigabe

## Ursache und Schutz

`authenticated` konnte `cards.image_path` und `cards.audio_path` über PostgREST direkt setzen. Die API-Prüfung beim Speichern griff dort nicht. Eine eigene Karte mit einem fremden Objektpfad konnte anschließend den Service-Role-Signer erreichen.

`20261203000000_card_media_authorization.sql` entzieht `authenticated`, `anon` und `PUBLIC` die Tabellenrechte `INSERT` und `UPDATE` auf `cards` und gewährt `authenticated` diese Rechte nur für die bisherigen Nicht-Medienspalten. `SELECT` und `DELETE` sowie die Owner-RLS bleiben bestehen; `service_role` behält ihre Rechte. Die Migration erstellt zusätzlich `legacy_card_image_authorizations`, eine ausschließlich für die Service Role zugängliche Zuordnung von Karte, Besitzer und historischem Bildpfad. Sie enthält bewusst **keine** automatische Übernahme historischer Zeilen.

Der Signer verlangt für Bilder und Audio mit modernem Pfad ein gültiges `<owner_key>/...`-Präfix. Ein Bild im historischen Bucket-Hauptverzeichnis wird nur signiert, wenn eine exakte Zuordnung aus `legacy_card_image_authorizations` für Karte, Besitzer und Pfad vorliegt. Historisches Audio ohne Owner-Präfix wird nicht freigegeben. Fehler beim Lesen der Zuordnung oder beim Signieren führen zu einer Fehlermeldung ohne Signed URL.

## Auswirkungen vor dem produktiven Rollout

- Normale Karten- und Medienspeicherung über die Serverrouten nutzt die Service Role und bleibt nach Anwendung der Migration möglich.
- Direkte PostgREST-Schreibvorgänge für *andere* Kartenspalten bleiben möglich. Direkte Inserts oder Updates, die `image_path` oder `audio_path` setzen, werden verweigert. Vor dem Rollout prüfen, ob unbekannte Clients solche Schreibvorgänge verwenden.
- Die sechs bekannten Legacy-Bilder funktionieren mit dem neuen Signer erst nach manuell geprüfter Freigabe in der neuen Zuordnungstabelle. Ohne Eintrag wird sicher verweigert. Es werden weder Karten noch Storage-Objekte automatisch verändert, gelöscht oder verschoben.
- Die Zeitzonenmigration `20261201000000_user_time_preferences.sql` steht chronologisch vor SEC-01 und muss in der gewählten Testumgebung erfolgreich ausführbar sein. Keine Migration dieses Dokuments wurde produktiv ausgeführt.

## Sicherer Ablauf in isolierter Umgebung und später in Produktion

1. Vor dem Rollout mit dem bestehenden lesenden Security-Audit die sechs Legacy-Referenzen erneut zählen. Jede Zuordnung aus `cards.id`, `cards.owner_key` und `cards.image_path` einzeln gegen die historischen Auditnachweise und das private Storage-Objekt prüfen. Keine Pfade oder Kartendaten in Logs oder Tickets übernehmen.
2. Migration in einer isolierten Instanz anwenden. Effektive Rechte mit `has_column_privilege` für `authenticated` auf `cards.image_path` und `cards.audio_path` prüfen: `INSERT=false`, `UPDATE=false`; für `german_text` weiterhin `INSERT=true`, `UPDATE=true`. Für `legacy_card_image_authorizations` müssen `anon` und `authenticated` sämtliche Tabellenrechte verlieren und RLS aktiviert sein.
3. Mit zwei isolierten Auth-Benutzern direkte PostgREST-INSERTs und UPDATEs auf beiden Medienspalten sowie den API-Pfad testen: A besitzt ein privates Bild und Audio. B kennt beide Pfade, kann sie weder in eigene Karten schreiben noch eine Signed URL dafür erhalten. A kann eigene Medien weiter abrufen. Ein separat autorisiertes Legacy-Bild funktioniert nur für die exakt freigegebene Karte und ihren Besitzer.
4. Für die sechs geprüften Legacy-Referenzen die Zuordnungen **einzeln und ausdrücklich freigegeben** in `legacy_card_image_authorizations` eintragen. Keine pauschale `INSERT ... SELECT`-Übernahme aus `cards` verwenden. Vor App-Deployment die Anzahl und den exakten Abgleich erneut prüfen; nur aggregierte Ergebnisse dokumentieren.
5. Erst danach den neuen App-Code freigeben. Eine erneute Sicherheitsprüfung muss sicherstellen, dass keine weiteren Root-Pfade, fremden Owner-Präfixe oder öffentlichen Buckets vorhanden sind. Bei unerwarteten Werten den Rollout stoppen und die Ursache untersuchen.

Die lokale SQL-Testhilfe unter `supabase/local-bootstrap/` wurde für diesen Auftrag nicht verändert. In einer isolierten Docker-Testumgebung wurden echte Zwei-Benutzer-PostgREST-Tests durchgeführt: Fremde Kartenänderungen und direkte Schreibzugriffe auf die Medienspalten wurden verweigert; eigene Textänderungen blieben möglich. Zusätzlich wurden mit eigens eingerichteten Storage-Test-Policies ein privater Bild-Upload, die Verweigerung fremder Downloads und Signed URLs sowie die erfolgreiche Signierung und der Download durch den Eigentümer nachgewiesen (HTTP 200, gültiges PNG, 70 Bytes). Vier automatisierte Testdateien bestanden mit insgesamt 15/15 Tests. Noch nicht nachgewiesen sind ein vollständiger HTTP-End-to-End-Test der Next.js-Route mit echter Supabase-Auth-Sitzung, die direkte Audio-Zugriffsprüfung per Download durch einen fremden Benutzer und die individuelle Freigabe der sechs historischen Bilder. Der reale Storage-API-Audiotest bestätigte: Upload durch A erfolgreich, fremde Signed URL für B verweigert und eigener signierter WAV-Download durch A erfolgreich (HTTP 200, 44 Bytes). Diese Test-Policies sind keine produktiv ausgerollten Storage-Policies.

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

Erwartung nach der manuellen Freigabe der derzeit bekannten Bilder: vier Medien-Schreibflags `false`, zwei Text-Schreibflags `true`, beide Legacy-Leseflags `false`, beide aggregierten Counts `6`. Jede Abweichung muss vor dem App-Rollout geklärt werden.

## Ergänzender isolierter Legacy-Test

Die Tabelle `legacy_card_image_authorizations` wurde mit einer künstlichen Testkarte innerhalb einer SQL-Transaktion geprüft. Nur die exakte Kombination aus Karten-ID, Besitzer und Bildpfad ergab eine Freigabe; fremder Besitzer, fremde Karte und anderer Bildpfad ergaben jeweils keine Freigabe. Die Transaktion wurde zurückgerollt. Eine anschließende Kontrolle bestätigte 0 verbliebene Freigaben und 0 verbliebene Testpfade. Dies belegt die Datenbankzuordnung, nicht den vollständigen HTTP-Signer-Ablauf oder die Freigabe der sechs echten historischen Bilder.

## Rücknahme ohne Wiederöffnung der Lücke

Bei Problemen mit der neuen Zuordnung den Signed-URL-Endpunkt vorübergehend sperren und die betreffende Zuordnung nach Prüfung korrigieren. Die neue Pfadprüfung und die eingeschränkten Kartenspaltenrechte währenddessen beibehalten. Ein Zurückrollen auf den alten Signer oder erneute allgemeine Client-Schreibrechte für Medienspalten würde SEC-01 wieder öffnen und ist kein sicherer Betriebs-Rollback. Ein vollständiger Schema-Rollback ist erst nach Abschaltung aller davon abhängigen App-Versionen und gesonderter Sicherheitsfreigabe möglich.
