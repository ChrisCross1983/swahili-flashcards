# Statistik- und Lernfortschritts-Audit

**Stand: 01.12.2026 · Code- und Repository-Audit, keine Produktionsabfragen ausgeführt**

## Nachtrag: produktiver Abgleich und Korrektur

Der vom Betreiber durchgeführte produktive Abgleich bestätigt für den betroffenen Benutzer **1.115 Karten**: 1.024 Vokabeln und 91 Sätze. Jede Karte besitzt genau einen Progress-Datensatz; `PRIMARY KEY (card_progress.card_id)` verhindert doppelte Progress-Zeilen. Die vollständige Vokabelverteilung für Level 1–6 lautet **4, 2, 40, 168, 76, 734** (Summe 1.024). Die bisherige Mastery-Formel ergibt `(168 + 76 + 734) / 1.024 = 95,51 %`, gerundet **96 %**. Damit sind die früher angezeigten 916 Vokabeln, 934 Levelzeilen und 94 % Mastery unvollständig und falsch.

Der Codepfad bestätigt die Ursache: `/api/stats/overview` lud `cards` und `card_progress` zuvor unabhängig als ungepaginierte Listen, während `/api/learn/setup-counts` einen exakten Count verwendet. Das im Repository getestete PostgREST-Zeilenlimit kann diese Listen abschneiden; da beide Listen getrennt geladen und verschieden gefiltert werden, müssen ihre Teilsummen nicht übereinstimmen. Der exakte produktive Grenzwert und die Zusammensetzung jeder alten abgeschnittenen Liste wurden nicht protokolliert. Die Datenbankbefunde schließen doppelte oder fehlende Progress-Zeilen als Erklärung für diesen Benutzer aus.

Die Route lädt nun beide Mengen mit sortierten Seiten von höchstens 500 Zeilen und `count: exact` vollständig. Sie lehnt fehlgeschlagene, unvollständige oder zwischen Seiten im Count wechselnde Antworten ab. Level werden nur für die IDs der vollständig geladenen eigenen Karten gezählt; fehlende oder doppelte Progress-Zeilen führen zu einem sichtbaren Ladefehler statt zu einer irreführenden Mastery. Typfilter werden auf derselben Kartenpopulation angewendet. Die Session- und UTC-Logik bleibt unberührt.

Die Regressionstests simulieren ein 1.000-Zeilen-Limit mit den bestätigten 1.115 Karten und der Levelverteilung sowie 10.025 Karten bei kleinerem Limit. Die produktiven Daten wurden für diese Codeänderung nicht erneut abgefragt oder geändert.

Die Abschnitte 1–11 dokumentieren den früheren Diagnose- und Testplan. Aussagen darin, die Duplikate, fehlende Progress-Zeilen oder die Ursache der konkreten Produktionsdifferenzen noch als offen bezeichnen, sind durch diesen Nachtrag für den betroffenen Benutzer ersetzt.

## 1. Executive Summary

Die drei beobachteten Werte messen nachweislich verschiedene Mengen: Das Trainer-Dashboard meldet die Anzahl von `cards`, die Statistikübersicht zählt ebenfalls `cards`, aber ihre Level-Verteilung zählt passende `card_progress`-Zeilen. Die Statistik berechnet Mastery aus diesen Level-Zeilen. Deshalb sind 1.024, 916 und 934 ohne identische Abfragezeit und gleiche Filter nicht gegeneinander beweisbar. Aus dem Code folgt ein konkretes Zählrisiko: Level-Zeilen werden nicht auf `card_progress.card_id` dedupliziert. Der `cards!inner`-Join und der Karten-Ownerfilter schließen verwaiste sowie fremde Karten aus. Mehrere Progress-Zeilen pro eigener Karte könnten die Level-Summe über die Kartenanzahl heben, falls das reale Schema sie zulässt. Zusätzlich können ungepaginierte Overview-Abfragen bei einem produktiven Zeilenlimit unterschiedliche Teilmengen liefern.

Bestätigt sind außerdem ein Zeitzonenfehler für „heute“ in `api/learn/stats` (UTC statt Africa/Dar_es_Salaam), ein missverständlicher Nenner für Mastery und das Weglassen von Lernaktivität bei Typfiltern. Die verfügbaren Tests testen UTC-Semantik und Cross-Owner-Isolation teilweise, nicht die beobachteten Integritätsfälle. Produktiv nicht feststellbar ohne schreibgeschützte DB-Abfragen: Ursache der konkreten Differenzen, Constraints/duplizierte Progress-Zeilen, Datenzeitpunkte und verwaiste Referenzen.

**Vertrauenswürdigkeit:** Karten-Gesamtzahlen sind je Endpunkt plausibel, aber ohne deklarierte Semantik kein einheitlicher Wert. Level-/Mastery-Werte sind derzeit nur als „Progress-Datensatz“-Metrik interpretierbar, nicht sicher als Anteil aller Karten. Tagesmetriken verwenden UTC und können am lokalen Tagesrand falsch zugeordnet sein. Die konkreten Produktionszahlen bleiben bis zum Datenabgleich ungeklärt.

## 2. Architektur und Datenfluss

- Start-/Trainer-Dashboard lädt `/api/learn/setup-counts` (`TrainerClient`, `lib/trainer/api.ts`). Ohne Gruppenfilter wird RPC `public.trainer_setup_counts(text,text,date)` verwendet; bei Fehler Fallback auf getrennte Counts von `cards`, `card_progress` und `learn_last_missed`. `totalCards` stammt aus `cards`; Owner- und Typfilter werden angewendet. Gruppenfilter zählt nur erlaubte Karten.
- Lernqueue: `/api/learn/today`, Quick Start und Drill-Lader (siehe `src/app/api/learn`, `src/lib/trainer`). Das sind gefilterte Arbeitsmengen, nicht der Gesamtbestand. Bewertung läuft über `/api/learn/grade`; Ergebnis- und Sessionstatus werden clientseitig in `useTrainerSession` geführt und Sessionaggregate über `/api/learn/sessions` persistiert.
- Statistikdashboard (`src/app/stats/StatsClient.tsx`) lädt `/api/stats/overview` mit `cache: no-store`; die Route liest getrennt `cards`, `card_progress` mit `cards!inner(type)` und die letzten 7 Tage `learn_sessions`. Authentifizierung/Ownerfilter erfolgt pro Abfrage. Filterzustand wird beim Typwechsel neu geladen; kein Dashboard-Cache ist im Client erkennbar.
- `api/learn/stats` ist ein älterer separater Fortschrittsendpunkt: gezählt werden Progress-Zeilen, nicht Karten. Dieser Endpunkt ist nicht die Quelle des Statistik-Dashboards.
- Mastery und Diagramm werden im Client aus `byLevel` berechnet; `overview.ts` mappt gespeicherte Level 0–5 zu Anzeigelevel 1–6.
- KI-Coach ist eine separate Session-/Accuracy-Domäne (`AiCoachPanel`, `useAiCoachSession`); die untersuchten Dashboard-Statistiken integrieren seine Antworten nicht.

## 3. Kennzahlenmatrix

| Kennzahl | Quelle / Formel | Filter und Randfälle |
|---|---|---|
| Trainer „insgesamt“ | `COUNT(cards)` in `setup-counts` oder RPC | Owner; Typ: `sentence` oder vocab einschließlich `type IS NULL`; optional Gruppe. Karten ohne Progress zählen. Gruppenfilter kann Zahl senken. |
| Dashboard Gesamt/Vokabeln/Sätze | Iteration über Owner-`cards`; Gesamt zählt jeden Kartensatz einmal; sentence exakt `type='sentence'`, vocab alle übrigen Werte inkl. NULL | Typfilter schränkt `totals.all` ein; ohne Filter teilt es dieselbe geladene Kartenmenge. Keine sichtbare Archiv-/Ausblendfilterung in der Route. |
| Level 1–6 | `COUNT(progress rows)` pro `getDisplayLevel(level)`; `NULL`-Level wird zu 0 und angezeigt als Level 1 | Owner-Progress plus inner join auf Owner-Karte; nach Typ anhand Kartentyp gefiltert. Kein DISTINCT `card_id`, kein explizites `level`-Range-Filtering. Verwaiste und fremde Karten werden durch inner join/Ownercheck ausgeschlossen. |
| Mastery | `(Level4 + Level5 + Level6) / Sum(Level1..6)`, Prozent `Math.round(fraction*100)` | Nenner sind Progress-Zeilen, nicht Gesamt-Karten. Bei null Levelzeilen 0%. Eine Karte ohne Progress fehlt. |
| Level-Balken | `count / totalLevels * 100` | Gleicher Progress-Zeilen-Nenner; Rundungsanzeige nur indirekt als Balken. |
| Heute gelernt / Trefferquote | Sessionaggregate: `reviewed=sum(max(total_count,0))`; `correct=sum(min(reviewed,max(correct_count,0)))`; wrong=`reviewed-correct`; Quote=`correct/reviewed`, bei 0=0 | Nur `learn_sessions` der letzten 7 UTC-Kalendertage. Session mit total 0 wird aus Sessionanzahl entfernt. Typfilter `vocab`/`sentence` blendet die kompletten Sessionmetriken aus, weil Sessionzeilen keinen Kartentyp/IDs speichern. |
| Aktivitätsdiagramm | Anzahl Sessionaggregate je UTC-Tag; Höhe basiert auf `reviewed` | Letzte 7 UTC-Tage, nicht lokale Tage. Sessions außerhalb Range fehlen. Aggregat zählt Sessions mit mehr als 0 Karten. |
| `api/learn/stats` Level/Fälligkeit | Progress-Zeilen; Level map nach rohem level; due today wenn `due_date <= UTC today`, morgen exakt UTC tomorrow, sonst later einschließlich `NULL` | Owner und Karte derselben Owner-ID, Typfilter. Kein `DISTINCT`; `NULL due_date` wird „later“ zugeordnet; nächste Fälligkeit ist frühestes Datum `> today`. Nicht dieselbe Semantik wie Kartenzahl. |
| Fällig / zuletzt falsch im Setup | `COUNT(card_progress.card_id WHERE due_date <= UTC today)` und Count `learn_last_missed` mit Ownerkarte | Keine Deduplication erkennbar; Gruppen-/Typfilter. Wiederholte Speicherung könnte Mehrfachzählung erzeugen, sofern keine Unique-Constraints greifen. |
| Trainingsstatus/Treffer | Session-lokale Antwort-/Wrong-ID-Sets in `useTrainerSession`; persistiertes Aggregat in `learn_sessions` | Korrektheit hängt von Save-/Resume-Idempotenz und Session-Normalisierung ab. Keine per-Karte historische Rekonstruktion im Overview. |
| KI-Coach Trefferquote | eigener Hook-/Sessionzustand | Keine belegte Verbindung zum allgemeinen Dashboard. |

Fehlende Progress-Datensätze senken Levelverteilung/Mastery-Nenner, nicht den Kartentotal. Gelöschte Karten verschwinden aus `cards`; Progress-Summaries mit inner join auf Karten ignorieren verwaiste Zeilen. Historische Sessions werden als Aggregate behandelt und sind nicht nach Typ rückwirkend filterbar. Typ-NULL wird im Dashboard und Vokabeltypfilter als Vokabel gerechnet. Cache: Requests `no-store`; UI State kann bis Filterwechsel/Reload veraltet bleiben, initiale Race-/Sync-Semantik muss noch gezielt getestet werden.

## 4. Differenzen 1.024 / 916 / 934

- 1.024 gegen 916: beide sollen nach Code zwar Karten aus `cards` zählen, aber der Trainer kann andere Filter verwenden (Trainer-Typ, Gruppe, gegebenenfalls Zeitpunkt); Dashboard-Filter „Nur Vokabeln“ schließt `type='sentence'` aus und zählt NULL als Vokabel. Ohne Aufschlüsselung von 1.024 nach Typ/Gruppe und identischen Snapshot kann 108 keine Fehlzählung beweisen.
- 934 gegen 916: 916 ist Zahl der vocab-`cards`; 934 ist Summe der Progress-Zeilen nach Typ und Owner-Kartenjoin. Differenz 18 ist ein bestätigter Unterschied der aktuellen Formeln, aber Ursache in Produktionsdaten ist offen: Mehrfach-Progress-Zeilen, unterschiedliche Snapshots oder andere vom DB-Join gelieferte Zeilen sind zu untersuchen. Keine deduplication ist im Code sichtbar.
- Sicherheitsbefunde: 30 Karten mit ungültigem Auth-Besitzer werden unter normalem Auth-Ownerfilter nicht in fremden Nutzersichten gezählt; sie können bei Sicht des jeweiligen Eigentümers weiterhin in `cards`/Statistik auftauchen, obwohl Auth-Identität fehlt. 129 verwaiste AI-Zeilen beeinflussen die hier untersuchten Counts nicht direkt, da keine Statistikabfrage diese AI-Tabellen liest. Verwaiste Progress-Zeilen werden vom inner join ausgeschlossen. RLS wird im Serverzugriff durch `requireUser` plus explizite `owner_key`-Filter ergänzt; Security-RPC-Zugriff ersetzt hier nicht den Ownervergleich.
- Gruppenzugehörigkeit: Dashboardoverview hat keinen Gruppenfilter; Trainer-Setup kann es haben. Archiv-/ausgeblendeter Status wird in den gezeigten Queries nicht abgefragt. Ein anderer Zeitpunkt bleibt möglich.

## 5. Bestätigte Fehler vs. offene Hypothesen

**Bestätigt durch Code:** Statistik-Mastery-Nenner ist Progressanzahl statt Kartenzahl; Levelcount zählt Zeilen statt eindeutiger Karten; Overview-Listen sind ungepaginert. UTC statt Africa/Dar_es_Salaam bei Tagesgrenzen in den untersuchten Routes. Typgefilterte Sessionmetriken sind nicht verfügbar. UI erklärt weder Nenner von Mastery noch, dass Level-Summe Progress-Zeilen meint. Keine Tabellenabfrage kann anhand gelieferter Aggregate Ursache der 18 oder 108 bestimmen.

**Offen, produktiv zu prüfen:** 18 doppelte/zusätzliche Progresszeilen; Anzahl fehlender Progresszeilen unter den 916 Karten; Constraints/Unique-Index; tatsächliche Typ-NULL-Verteilung; welche Filter 1.024 beeinflussen; verwaiste/cross-owner Progress- und last-missed-Referenzen; Soft-delete/Archivregeln; RPC- vs Fallback-Antwort zum Zeitpunkt; Session-Write-Duplikate/Resume-Reparatur.

## 6. Priorisierte Findings

- **P1 – Level-Verteilung kann vom angezeigten Kartenbestand abweichen.** Progress-Zeilen werden nicht DISTINCT gezählt und Overview-Listen nicht paginiert. Nutzer sehen 934 Levelobjekte zu 916 angezeigten Karten. Wirkung: Fortschrittsübersicht irreführend, Mastery möglicherweise verzerrt.
- **P1 – Mastery fachlich nicht selbsterklärend und Nenner progressabhängig.** Karten ohne Progress sind aus dem Nenner entfernt; Prozent kann höher oder niedriger als „beherrschte Karten / alle Karten“ sein.
- **P1 – lokale Tagesgrenze falsch.** UTC-Tag kann Tanzania um drei Stunden verschoben zuordnen (Africa/Dar_es_Salaam ist UTC+3, ohne Sommerzeit). „Heute“ und Fälligkeit am Morgen können abweichen.
- **P1 – Gesamtzahlen haben unterschiedliche Filtersemantik.** Der Trainer unterstützt Gruppen/Trainerkontext, Dashboard Typfilter; gleiche Bezeichnung „insgesamt“ ohne Scopeklärung.
- **P2 – Historische Sessionaggregate nicht nach Typ filterbar.** UI erklärt dies, aber keine Aufschlüsselung für Filtertypen; Null-/Legacytypen können nicht rekonstruiert werden.
- **P2 – fehlende Progress/Orphan-Daten und Löschsemantik nicht transparent.** DB-Prüfung nötig; AI orphan rows beeinflussen Stats nicht direkt.
- **P2 – Testabdeckung deckt UTC und einfache Isolation ab, nicht Joins/NULL/dupes/Timezone/RPC parity vollständig.**

Kein P0 ist im Codeaudit belegt; es wurde keine Evidenz für fremde Datenoffenlegung ermittelt.

## 7. Auswirkungen

Nutzer könnten Mastery als Prozent aller Vokabeln verstehen, obwohl es der Anteil der vorhandenen Progresszeilen in Level 4–6 ist. Level-Summen oberhalb der Kartenanzahl vermindern Vertrauen. UTC-Abweichung ordnet nahe Mitternacht lokale Lernaktivität dem falschen Tag zu. Sessionaggregate erlauben keine nachträgliche Zuordnung zu Vokabeln/Sätzen oder Karten; falsche Typfilter würden Genauigkeit vortäuschen, weshalb die UI sie derzeit ausblendet.

## 8. Nachhaltige Korrekturen (nach Diagnose)

1. Fachlich festlegen: Level-Verteilung über eindeutige aktive Karten oder Progressdatensätze? Empfehlung: eine Zeile pro Karte als Invariante erzwingen und Progress-ohne-Row als expliziten Status darstellen; nicht still aus Nennern entfernen.
2. DB-seitige Unique-Invariante für Progress pro `(owner_key, card_id)` erst nach Duplikat-Audit und separatem Migrationsreview. Nicht Teil dieser Auditphase.
3. Statistik-API liefert `cardsTotal`, `cardsWithProgress`, `cardsWithoutProgress`, `orphanProgress` (letztere nur aggregiert/diagnostisch), `byLevel` und festgelegten Nenner. UI benennt Mastery als „Karten auf Level 4–6 / Karten mit Lernstand“ oder verwendet alle Karten samt klarer ungestartet-Kategorie.
4. Eine gemeinsame kanonische Filter-/Count-Semantik für Vokabel, Satz, NULL legacy, Gruppe und aktiv/archiviert zwischen Setup und Overview festlegen.
5. Sessionereignisse künftig mit Kartentyp/IDs oder aggregierten Typcounts ergänzen; historische Sessions bleiben „nicht zuordenbar“, nicht rückwirkend schätzen.
6. Tagesgrenzen in expliziter User-Zeitzone (Africa/Dar_es_Salaam derzeit) als `[local midnight, next local midnight)` berechnen; Fälligkeit nutzt dieselbe Tagesdefinition. Tests für UTC+3.
7. Datenbestand nach erfolgreicher Repair-/Resume-Prüfung reloadbar/invalidierbar halten; UI zeigt Aktualisierungsfehler statt stillem alten State.

## 9. Automatisierter Testplan

Keine Tests in dieser Auditphase angelegt oder ausgeführt.

- Einheitlicher Fixturebestand: 10 Vokabeln (eine `type=NULL`), 3 Sätze; Progress für 8 Vokabeln und 2 Sätze; gezielt Level 0–5 je einmal; erwartet Karten 13, Progress 10, ungestartet 3, Levelsumme 10, Mastery (definierter Nenner) exakt 30% bei L4–6=3 von 10.
- Eine Karte ohne Progress, ein orphan progress, Progress mit fremdem Owner, fremde Karte mit manipuliertem Owner-Key; API darf nur gültige eigene Karte aggregieren.
- Zwei Progresszeilen derselben Karte: aktuelle API weist Summe 2 aus; angestrebte Invariante muss entweder DB-seitig ablehnen oder deduplizierte API klar testen.
- `type=NULL` wird in Alle und Vokabel gezählt, nicht Satz. Gruppenfilter testet Schnittmenge, Dashboard ohne Gruppe bleibt Gesamtumfang.
- Progress-Level NULL, außerhalb 0–5 und negative Werte: definiertes Validierungs-/Fehlerverhalten statt impliziter Level-1-Verschiebung bzw. Objektproperty-Fehler prüfen.
- Sessions: mehrere Runs, 0 Karten, `correct > total`, negative/null Counts, fehlende/duplizierte Speicherung, Wiederaufnahme; Werte begrenzen und Idempotenz prüfen.
- Historische Sessions ohne Typ: „Alle“ enthält sie, Typfilter zeigt keine nicht belegbare Aktivität und markiert die Lücke.
- Zeitzonen: Zeitpunkte unmittelbar vor/nach Mitternacht Africa/Dar_es_Salaam und UTC, Wochen-/Monatswechsel, Leap day; Heute/Fälligkeit/7-Tage-Buckets konsistent.
- Mastery/Prozente: null Karten/null Progress, 0%, 100%, Grenzwerte und Rundung; Summe-Level = definierte Population.
- Cache/Reload: nach Grade, Delete, Import, Typ-/Gruppenwechsel und Benutzerwechsel kein alter Count oder Cross-user state; parallele Requests/Abort müssen neuesten Filter gewinnen.
- RPC-/Fallback-Parität: exakt gleiche Typ-, Owner-, Group-, due- und orphan-Semantik; RPC-Fehler macht Unterschied sichtbar.
- KI-Coach: separat testen und UI-Kennzahl explizit von allgemeiner Trefferquote unterscheiden.

## 10. Diagnosephase vom 01.12.2026: Schema und Produktionsabgleich

**Zugriff:** Kein autorisierter Produktionszugriff über die verfügbaren Werkzeuge oder Umgebungsvariablen erkennbar. Deshalb wurden keine Datenbankabfragen ausgeführt. Die realen Constraints, Datentypen und Ergebnisse sind weiterhin unbestätigt. Die bisherigen Beispiele mit `:owner_id` waren im Supabase SQL Editor keine unmittelbar ausführbare Syntax; sie werden durch die folgenden Schritte ersetzt.

**Wichtige zusätzliche Codeursache:** `/api/stats/overview` fragt `cards`, `card_progress` und `learn_sessions` als ungepaginierte Listen ab. `setup-counts` verwendet dagegen einen exakten RPC-Count beziehungsweise `head: true, count: exact`. Repositorytests modellieren ein konfiguriertes PostgREST-Limit von 1.000 Zeilen (`dueCountParity.test.ts`). Ein tatsächliches Produktionslimit und das Erreichen dieses Limits sind nicht belegt. Das Dashboard prüft weder `count` noch weitere Seiten. Damit ist eine stille Teilmenge technisch möglich. Für 916 Vokabeln und 934 Levelzeilen ist das Limit als alleinige Ursache noch nicht bewiesen; Filter, Ausgangsmenge und Reihenfolge müssen zusammen geprüft werden. Insbesondere können die zwei getrennten Listen verschiedene Teilmengen zurückgeben.

### Schritt 1: Struktur und Beziehungen (nur Katalogdaten)

Diese Abfrage zuerst manuell ausführen. Sie gibt ausschließlich Schema-Metadaten aus und entscheidet, ob Schritt 2 in der vorliegenden Form gültig ist. Erwartet werden `cards.id/type/owner_key`, `card_progress.card_id/owner_key/level`, `learn_sessions.owner_key/created_at`; die tatsächlichen Typen, Eindeutigkeit und FKs sind zu protokollieren. Ein Dokumentationshinweis auf einen empfohlenen Unique-Index ist kein Beweis für dessen Existenz.

```sql
select c.table_name, c.column_name, c.data_type, c.is_nullable
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name in ('cards','card_progress','learn_last_missed','learn_sessions','card_groups')
  and c.column_name in ('id','card_id','owner_key','type','level','due_date','created_at','group_id')
order by c.table_name, c.ordinal_position;

select cl.relname as table_name, co.conname as constraint_name,
       co.contype as constraint_type, pg_get_constraintdef(co.oid) as definition
from pg_catalog.pg_constraint co
join pg_catalog.pg_class cl on cl.oid = co.conrelid
join pg_catalog.pg_namespace ns on ns.oid = cl.relnamespace
where ns.nspname = 'public'
  and cl.relname in ('cards','card_progress','learn_last_missed','learn_sessions','card_groups')
order by cl.relname, co.conname;

select tbl.relname as table_name, idx.relname as index_name,
       pi.indisunique as is_unique, pg_get_indexdef(idx.oid) as definition
from pg_catalog.pg_index pi
join pg_catalog.pg_class tbl on tbl.oid = pi.indrelid
join pg_catalog.pg_class idx on idx.oid = pi.indexrelid
join pg_catalog.pg_namespace ns on ns.oid = tbl.relnamespace
where ns.nspname = 'public' and tbl.relname in ('cards','card_progress')
order by tbl.relname, idx.relname;
```

### Schritt 2: Eigener aggregierter Snapshot

Nur ausführen, wenn Schritt 1 die genannten Spalten und die Verknüpfung `card_progress.card_id → cards.id` bestätigt. Im ersten CTE die Null-UUID durch die UUID des betroffenen **eigenen** Auth-Benutzers ersetzen; der Query gibt sie nicht aus. `::text` macht den Vergleich für historische Text-/UUID-`owner_key`-Spalten ausführbar. Dieser Cast ist für eine einmalige Diagnose vertretbar, kann aber Indexnutzung verschlechtern. Keine fremden Identifikatoren oder Kartentexte ausgeben. Als SQL-Editor-Rolle mit passenden Leserechten ausführen; Service-Role-Sicht muss durch die expliziten Ownerfilter begrenzt bleiben.

```sql
with target as (select '00000000-0000-0000-0000-000000000000'::text as owner_key),
cards_scope as (
  select c.id::text as id, c.type
  from public.cards c cross join target t
  where c.owner_key::text = t.owner_key
),
progress_scope as (
  select p.card_id::text as card_id, p.level
  from public.card_progress p cross join target t
  where p.owner_key::text = t.owner_key
),
per_card as (
  select c.id, c.type, count(p.card_id) as progress_rows
  from cards_scope c left join progress_scope p on p.card_id = c.id
  group by c.id, c.type
)
select
  count(*) as cards_all,
  count(*) filter (where type = 'sentence') as cards_sentence,
  count(*) filter (where type is null or type = 'vocab') as cards_vocab_filter,
  count(*) filter (where type is null) as cards_legacy_null_type,
  count(*) filter (where type is not null and type not in ('vocab','sentence')) as cards_other_type,
  count(*) filter (where progress_rows = 0) as cards_without_progress,
  count(*) filter (where progress_rows > 1) as cards_with_multiple_progress,
  coalesce(sum(progress_rows),0) as progress_rows_matching_own_cards,
  count(*) filter (where progress_rows > 0) as distinct_cards_with_progress
from per_card;

with target as (select '00000000-0000-0000-0000-000000000000'::text as owner_key)
select coalesce(c.type,'<NULL>') as card_type, p.level,
       count(*) as progress_rows, count(distinct c.id) as distinct_cards
from public.card_progress p
join public.cards c on c.id::text = p.card_id::text
cross join target t
where p.owner_key::text = t.owner_key and c.owner_key::text = t.owner_key
group by 1,2 order by 1,2;

with target as (select '00000000-0000-0000-0000-000000000000'::text as owner_key)
select
  count(*) filter (where c.id is null) as orphan_progress_rows,
  count(*) filter (where c.id is not null and c.owner_key::text <> t.owner_key) as cross_owner_progress_rows
from public.card_progress p
cross join target t
left join public.cards c on c.id::text = p.card_id::text
where p.owner_key::text = t.owner_key;
```

**Erwarteter Abgleich:** `cards_all = cards_sentence + cards_vocab_filter + cards_other_type`. Bei typgerechten Progressdaten ist die Summe der Vokabel-Levelzeilen identisch zur passenden Vokabel-Progress-Zeilenzahl. `progress_rows_matching_own_cards - distinct_cards_with_progress` quantifiziert Duplikate (sofern vorhanden). `cards_without_progress` erklärt eine kleinere Levelsumme, aber nicht allein eine größere. Die 18 sind erst erklärt, wenn Zahlen für *denselben Owner, Filter und Snapshot* diese Beziehung reproduzieren. Der Trainerwert 1.024 ist erst vergleichbar, wenn bekannt ist, ob er Vokabeln, alle Karten oder eine Gruppe bezeichnet.

### Schritt 3: API- und Owner-Parität

- Dieselbe Auth-Sitzung und denselben Zeitpunkt für `/api/learn/setup-counts?type=vocab`, `/api/stats/overview?type=vocab` und (wenn relevant) Gruppe/Alle/Satz verwenden; nur aggregierte Antwortfelder dokumentieren. Eine Server-/Browserantwort kann veraltet sein, wenn zwischen den Requests Karten geändert werden.
- Das produktive PostgREST-Zeilenlimit und die Anzahl tatsächlich zurückgegebener Rows in den drei Overview-Abfragen serverseitig prüfen, ohne Rowinhalte zu protokollieren. Wenn `cards` oder `card_progress` genau am Limit liegen, weitere Seiten beziehungsweise einen exakten `count` als schreibgeschützten Diagnoseabruf vergleichen.
- Owner-Schutz: Der Overview-Join verlangt `p.owner_key = auth user` und `cards.owner_key = auth user`; der SQL-Editor-Query oben spiegelt das mit zwei Ownerfiltern. Ein cross-owner Progress-Eintrag muss im Overview fehlen. RLS-Policy-Definitionen aus dem Security-Audit separat mit Schema-Metadaten vergleichen. Keine fremden Einzelzeilen ausgeben.
- Sessionzahlen beeinflussen weder die 1.024/916-Kartenzahlen noch die 934-Levelsumme. Für eine eigene Sessiondiagnose nur Tages-Counts/Summen aggregieren; dafür erst `learn_sessions`-Spalten aus Schritt 1 prüfen.

### Zwischenstand und priorisierter Vorschlag

**Bestätigt:** Die Queries haben verschiedene Zählobjekte; das Overview nutzt ungepaginierte Listen, das Setup exakte Counts. Die SQL-Editor-Platzhalter im ersten Bericht waren nicht direkt ausführbar. **Nicht bestätigt:** produktives Limit, Duplikate, fehlende Progressdaten, Ownerdaten oder Ursache der konkreten 108/18.

**P1:** Schritte 1–3 für einen zeitnahen gemeinsamen Snapshot ausführen. Bei nachgewiesenem Row-Cap Overview-Listen durch vollständige Pagination oder serverseitige Aggregate ersetzen; in jedem Fall die Levelpopulation/den Mastery-Nenner fachlich festlegen und auf eindeutige Karten beziehen. **P2:** Erst nach Daten- und Constraintnachweis Duplikat-/Orphan-Reparatur und mögliche Unique-/FK-Migration gesondert planen. Keine Bereinigung aus den aktuellen Beobachtungen ableiten.

## 11. Umsetzungsplan

1. Read-only-Abfragen und Schema-Constraints prüfen; 1.024/916/934 in einen Snapshot nach Typ, Progress, Duplikaten und Filtern zerlegen.
2. Mit Produktverantwortlichen Statistikbegriffe/Nenner, NULL- und fehlender-Progress-Semantik festlegen.
3. Testfixtures zuerst als reine Tests ergänzen (separate Implementierungsphase); RPC/Fallback und Route gegen gemeinsame erwartete Ergebnisse verifizieren.
4. Erst danach Korrekturdesign, Datenbereinigungsvorschlag separat vorlegen; keine automatische Löschung oder Migration ohne Review.
5. UI-Erklärungen und Zeitstempel/Refresh-Verhalten an die vereinbarte Semantik anpassen.
6. Nach Korrektur Datenbank- und App-Tests erneut ausführen und Monitoring für Count-Parität/Session-Idempotenz einrichten.

**Abschließende Einschätzung:** Noch nicht belastbar genug, Mastery als Anteil aller Karten oder die Levelsumme als Kartenzahl zu interpretieren. Bestätigte Codebefunde sind der Progresszeilen-Nenner/Count, ungepaginierte Overview-Listen und UTC-Tagessemantik. Die konkreten 108/18 Ursachen sind ausdrücklich unbewiesen und benötigen den beschriebenen aggregierten Produktionsabgleich. Nächster notwendiger Schritt ist dieser read-only Snapshot einschließlich Constraint- und Zeitfilterprüfung; danach verbindliche Statistikdefinition und Testabdeckung, dann erst Implementierung.
