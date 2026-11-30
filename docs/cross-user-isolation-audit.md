# P0 Cross-User-Isolation-Audit

Stand: 2026-11-29. Geprüft wurden alle 58 `route.ts`-API-Routen, ihre direkt
aufgerufenen Server-Helfer, die auth-gebundenen Server Components sowie die im
Repository vorhandenen RLS- und Storage-Definitionen. Es wurden keine
Produktionsabfragen und keine Migrationen ausgeführt.

## Evidenzklassen

- **A – automatisiert:** Ein Test übt die Autorisierungsentscheidung und die
  wirksamen Query-Constraints bzw. einen zustandsbehafteten In-Memory-Datensatz
  aus.
- **S – statisch:** Authentifizierung und Owner-Bindung sind im Code plausibel,
  aber nicht gegen eine echte Supabase-Instanz ausgeführt.
- **I – Integration erforderlich:** Produktive Policies, Grants, Buckets oder
  tatsächlich vorhandene/inkonsistente Daten können nur read-only gegen die
  Zielinstanz verifiziert werden.

## Risikomatrix der API-Routen

`SR` bedeutet Service-Role und damit RLS-Bypass. Bei diesen Routen ist der
serverseitige Owner-Constraint die primäre Sicherheitsgrenze.

| Endpunkt | Datenquelle | Authentifizierung | Ownership-Mechanismus | Restrisiko | Abdeckung |
|---|---|---|---|---|---|
| `GET /api/admin/health/events` | Diagnostik-Events (SR) | `requireAdmin` | explizit privilegierter Admin-Zugriff, optionaler `userId`-Filter | Mittel: absichtlicher Cross-User-Adminzugriff | A/S, I |
| `GET /api/admin/health/export` | Events/Runs/Auth-User (SR) | `requireAdmin` | Admin-Mitgliedschaft | Mittel | A/S, I |
| `GET /api/admin/health/overview` | Events/Runs (SR) | `requireAdmin` | Admin-Mitgliedschaft | Mittel | A/S, I |
| `GET /api/admin/health/runs/[runId]` | Runs/Events/Auth-User (SR) | `requireAdmin` | Run wird mit `run.user_id` korreliert | Mittel | A/S, I |
| `GET /api/admin/health/runs` | Runs (SR) | `requireAdmin` | Admin-Mitgliedschaft, optionaler User-Filter | Mittel | A/S, I |
| `GET /api/admin/health/users/[userId]` | Events/Runs/Auth-User (SR) | `requireAdmin` | validierte UUID, Admin-Mitgliedschaft | Mittel | A/S, I |
| `POST /api/ai/chat` | externer AI-Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | S |
| `POST /api/ai/interpret` | externer AI-Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | S |
| `POST /api/ai/translate` | externer AI-Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | S |
| `POST /api/aiCoach/evaluate` | `cards`, `ai_card_mastery`, `ai_learner_state` (SR) | `requireUser` | kanonische Karte via `cards.owner_key=user.id`; alle Reads/Writes mit `user.id` | Niedrig | A/S, I |
| `POST /api/aiCoach/next` | `cards`, `ai_learner_state`, Enrichment (SR) | `requireUser` | Karten, State und Enrichment auf `user.id` begrenzt | Niedrig | S, I |
| `POST /api/aiCoach/start` | `cards`, `ai_learner_state`, Enrichment (SR) | `requireUser` | Karten, State und Enrichment auf `user.id` begrenzt | Niedrig | S, I |
| `GET /api/cards/all` | `cards`, `card_notes`, `card_groups`, `groups` (SR) | `requireUser` | alle Basistabellen auf `user.id`; eingebettete Gruppe zusätzlich owner-gefiltert | Niedrig | A/S, I |
| `POST /api/cards/check-existing` | `cards` (SR) | `requireUser` | `owner_key=user.id`; `excludeId` ist nur Filter im bereits eigenen Satz | Niedrig | S, I |
| `POST /api/cards/create` | `cards`, `card_progress` (SR) | `requireUser` | Owner ausschließlich aus Session; Client-Owner wird nicht verwendet | Niedrig | A/S, I |
| `POST /api/cards/duplicates/delete` | Karten/Abhängigkeiten/Storage (SR) | `requireUser` | autoritative Karten-Vorabselektion mit `owner_key=user.id`; nur gefundene IDs werden gelöscht | Niedrig | A, I |
| `GET /api/cards/duplicates` | `cards`, `card_progress`, `card_groups` (SR) | `requireUser` | alle drei Queries mit `owner_key=user.id`, Kindqueries nur für zuvor eigene Karten-IDs | Niedrig | S, I |
| `POST /api/cards/exists` | `cards` (SR) | `requireUser` | `owner_key=user.id` | Niedrig | S, I |
| `POST /api/cards/import/commit` | `cards`, `card_progress`, `groups`, `card_groups` (SR) | `requireUser` | Owner in allen Payloads aus Session; ausgewählte Gruppe wird owner-geprüft | Niedrig; Teilimport vor ungültiger Gruppe möglich, kein Fremdzugriff | A/S, I |
| `POST /api/cards/import/preview` | `cards` (SR) | `requireUser` | Duplikatbasis `owner_key=user.id` | Niedrig | S, I |
| `POST /api/cards/import/revalidate-row.ts` | `cards` (SR) | `requireUser` | Duplikatbasis `owner_key=user.id` | Niedrig | S, I |
| `POST /api/cards/media` | `cards`, private Storage-Signing (SR) | `requireUser` | nur IDs akzeptiert; Pfade kommen ausschließlich aus owner-gefilterten Kartenzeilen | Niedrig | A, I |
| `GET/PATCH /api/cards/notes` | `cards`, `card_notes` (SR) | `requireUser` | vorgelagerte Kartenprüfung plus Note-Query/-Payload mit `owner_key=user.id` | Niedrig | A, I |
| `GET/POST/PATCH/DELETE /api/cards` | Karten/Notizen/Gruppen/Progress/Enrichment/Storage (SR) | `requireUser` | Session-Owner auf CRUD, Vorabprüfung bei Mutation, owner-basierte Medienpfade | Niedrig | A/S, I |
| `GET/POST/PUT/DELETE /api/cards/word-explanation` | `cards`, `ai_card_enrichment` (SR) | `requireUser` | eigene Karte vor Read/Write; Enrichment `(owner_key,card_id)` | Niedrig | A, I |
| `POST /api/dev/login` | Supabase Auth (anon key) | Credentials; nur `NODE_ENV=development` | keine App-Datenabfrage | Niedrig bei korrektem Produktions-Build | S |
| `POST /api/diagnostics/events` | `app_diagnostic_events` (SR) | `requireUser` + Same-Origin | `user_id` wird serverseitig gesetzt; Quote/Dedupe ebenfalls user-gefiltert | Niedrig | A, I |
| `POST /api/diagnostics/runs` | `learning_run_health` (SR) | `requireUser` + Same-Origin | jede Lookup-/Update-Kette enthält `user_id=user.id`; fremde und fehlende Runs gleich behandelt | Niedrig | A, I |
| `DELETE /api/groups/[id]/cards/[cardId]` | `card_groups` (SR) | `requireUser` | Delete enthält `owner_key=user.id`, `group_id`, `card_id` | Niedrig | S, I |
| `POST /api/groups/[id]/cards` | `groups`, `cards`, `card_groups` (SR) | `requireUser` | Gruppe und Karten separat owner-geprüft; Join-Owner aus Session | Niedrig | A, I |
| `PATCH/DELETE /api/groups/[id]` | `groups` (SR) | `requireUser` | `id` und `owner_key=user.id`; fremd/fehlend bei PATCH gleich | Niedrig | A/S, I |
| `GET/POST /api/groups` | `groups` (SR) | `requireUser` | Liste/Duplikate/Insert auf Session-Owner | Niedrig | A/S, I |
| `POST /api/images/generate` | externer Bildprovider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST /api/learn/clear-last-missed` | `learn_last_missed` (SR) | `requireUser` | Delete mit `owner_key=user.id` und `card_id` | Niedrig | S, I |
| `POST /api/learn/grade` | `cards`, `card_progress` (SR) | `requireUser` | eigene Karte wird autoritativ geprüft; Write-Owner aus Session | Niedrig | A, I |
| `GET/POST /api/learn/last-missed` | `learn_last_missed`, `cards`, Gruppen (SR) | `requireUser` | Liste/Remove owner-gefiltert; Add erst nach eigener Kartenprüfung | Niedrig | A/S, I |
| `GET /api/learn/quick-start` | `card_progress`, `learn_last_missed`, `cards`, Gruppen (SR) | `requireUser` | Kind- und eingebettete Kartenzeile owner-gefiltert; Fallback-Reads ebenfalls | Niedrig | A/S, I |
| `POST /api/learn/sessions` | `learn_sessions` (SR) | `requireUser` | Owner aus Session; Retry-Lookup auf Owner und Run-ID | Niedrig; `wrong_card_ids` sind unbestätigte Telemetrie-IDs | A/S, I |
| `GET /api/learn/setup-counts` | RPC bzw. Karten/Progress/Missed/Gruppen (SR) | `requireUser` | RPC-Owner aus Session; Fallback filtert Kind- und eingebettete Kartenowner | Niedrig | A, I |
| `GET /api/learn/stats` | `card_progress` + `cards` (SR) | `requireUser` | Progress- und eingebetteter Kartenowner müssen `user.id` sein | Niedrig | A, I |
| `GET /api/learn/today` | `card_progress` + `cards`, Gruppen (SR) | `requireUser` | Progress- und eingebetteter Kartenowner müssen `user.id` sein | Niedrig | A, I |
| `POST /api/migrate` | keine | `requireUser` | unveränderlich `410`; kein Body/DB/Storage | Niedrig | A |
| `POST /api/sentence/explanation/generate` | externer AI-Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST /api/sentence/language-check` | externer AI-Provider/Cache | `requireUser` | Cache-Key wird mit `user.id` aufgerufen | Niedrig | A/S |
| `GET /api/sentence/level1` | `cards` (SR) | `requireUser` | `owner_key=user.id` | Niedrig | S, I |
| `GET /api/stats/overview` | `cards`, `card_progress`, `learn_sessions` (SR) | `requireUser` | jede Quelle owner-gefiltert; eingebettete Karte zusätzlich owner-gefiltert | Niedrig | A, I |
| `POST /api/translator/diagnostics` | Translator Sessions/Turns (SR) | `requireUser` | `owner_key` wird serverseitig gesetzt; Composite Conflicts enthalten Owner | Niedrig | A, I |
| `POST /api/translator/feedback` | `translator_feedback` (SR) | `requireUser` | serverseitiger Owner und `(owner_key,translation_entry_id)` | Niedrig | A, I |
| `POST /api/translator/live/detect` | externer Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST /api/translator/live/session` | externer Realtime-Provider | `requireUser` | ephemerer Token, keine Benutzertabelle | Niedrig | A/S |
| `POST /api/translator/live/v2/detect` | externer Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST /api/translator/live/v2/session` | externer Realtime-Provider | `requireUser` | ephemerer Token, keine Benutzertabelle | Niedrig | A/S |
| `POST /api/translator/live/v2/translate` | externer Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `GET/POST /api/translator/speech` | externer TTS-Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST /api/translator/transcribe` | externer STT-Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST /api/translator/translate` | externer Provider | `requireUser` | keine persistente Benutzertabelle | Niedrig | A/S |
| `POST/DELETE /api/upload-audio` | `cards`, `card-audio` (SR) | `requireUser` | Kartenlookup/-update mit `id` plus `owner_key`; Pfadpräfix aus Session | Niedrig | A, I |
| `GET/POST /api/upload-image` | Bild-Bucket (SR) | `requireUser` | serverseitig erzeugter Pfad `${user.id}/${uuid}`; kein Clientpfad | Niedrig | A, I |

## Weitere serverseitige Datenzugriffe

Die Server Components unter `/import`, `/path`, `/path/basics`,
`/path/nominal-classes-intro`, `/sentence-trainer`, `/stats`,
`/trainer/sentences/level-1`, `/translator` und `/translator/live` verwenden den
cookie-gebundenen Anon-Client nur für `auth.getUser()` und führen dort keine
Service-Role-Datenabfragen aus.

Relevante zentrale Helfer:

- `cardOwnership.ts`: eigene Karte via `(id, owner_key)`; automatisiert über
  Grade/Last-Missed geprüft.
- `deleteCards.ts`: autoritative Owner-Vorabselektion, owner-gefilterte
  abhängige Deletes und Storage-Löschung nur für Owner-Pfade; automatisiert.
- `cardFilters.ts`: Joinzeile **und** eingebettete Gruppe werden owner-gefiltert;
  automatisiert.
- `cardNoteStatus.ts` und `wordUnderstandingStatus.ts`: `owner_key` plus zuvor
  eigene Karten-IDs; statisch/teilautomatisiert.
- `cardMediaUrls.ts`: signiert nur Pfade aus bereits autorisierten Kartenzeilen;
  Pfadvalidierung und Route automatisiert.
- `aiCoach/mastery.ts` und Enrichment-Helfer: `(owner_key,card_id)`; Mutation
  erst nach kanonischer eigener Kartenprüfung im Evaluate-Endpunkt.
- `admin/healthData.ts`: absichtlicher privilegierter Cross-User-Zugriff hinter
  `requireAdmin`; Admin-Mitgliedschaft und Korrelation automatisiert geprüft.

## Gefundene und behobene Lücke

**Priorität: Mittel (Defense-in-Depth bei Service-Role und Altdaten).**

Einige eingebettete PostgREST-Reads prüften nur den Owner der Kindzeile. Bei
historisch inkonsistenten Daten, etwa `card_progress.owner_key=user-a` mit einer
auf User B zeigenden `card_id`, konnten fremde Karten-Typmetadaten in Zähler
einfließen. Analog konnte eine inkonsistente `card_groups`-Zeile fremde
Gruppennamen/-farben anreichern. Reguläre aktuelle Writes werden bereits durch
API-Prüfungen und die vorbereitete RLS-Härtung verhindert; der Service-Role-Read
umgeht RLS jedoch und darf die Konsistenz nicht voraussetzen.

Fixes:

- `cards.owner_key=user.id` zusätzlich in Learn-Stats, Stats-Overview und den
  Setup-Counts-Fallbacks.
- `groups.owner_key=user.id` zusätzlich in Gruppenfilter und
  Gruppenanreicherung.
- Zustandsbasierte Zwei-User-Tests mit absichtlich inkonsistenten Referenzen.

Es wurde keine direkte Möglichkeit gefunden, fremde Karteninhalte, Notizen,
Medien, Fortschritte oder AI-Lernzustände über einen normal konsistenten
Datensatz abzurufen oder zu verändern.

## RLS und Storage

### Automatisiert nachgewiesen

- Die RLS-Härtungsmigration iteriert über alle `public`-Tabellen mit
  `owner_key`, entfernt alte permissive Policies/Grants und erzeugt Owner-CRUD.
- Child-Writes für Kartenabhängigkeiten verlangen eine eigene Karte;
  `card_groups` verlangt zusätzlich eine eigene Gruppe.
- Diagnostiktabellen haben keine Client-Grants/Policies und erlauben nur der
  Service Role CRUD.
- Translator-Storage-Pfade verwenden als erstes Segment `auth.uid()`.
- Signierte Kartenmedien werden ausschließlich nach owner-gefilterter
  Kartenabfrage erzeugt und nicht shared gecacht.

Diese Tests beweisen den Inhalt der Repository-Dateien und das Verhalten der
gemockten Route, nicht den produktiven Supabase-Zustand.

### Statisch plausibel

- Owner-Policies für `translator_feedback` und Translator-Diagnosetabellen.
- Private Translator-Bucket-Definition und Owner-Pfad-Policies.
- Service-Role-Routen leiten Owner aus `requireUser()` ab und ignorieren
  clientseitige `owner_key`-/`userId`-Werte.
- `trainer_setup_counts` ist nur für `service_role` ausführbar und bildet seine
  Zählmenge zuerst aus owner-gefilterten Karten.

### Nur mit echter Supabase-/Storage-Integration prüfbar

- Ob alle Migrationen produktiv angewandt wurden und keine späteren breiten
  Policies/Grants existieren.
- Ob `card-images` und `card-audio` tatsächlich privat sind und keine
  öffentlichen URLs/SELECT-Policies Zugriff erlauben.
- Ob RLS auf sämtlichen produktiven `owner_key`-Tabellen aktiv ist und die
  tatsächlichen Owner-Typen (`text`/`uuid`) zu den generierten Policies passen.
- Ob verwaiste oder Cross-Owner-Fremdschlüsselbeziehungen bereits existieren.
- Ob Function-Grants für `trainer_setup_counts` ausschließlich `service_role`
  erlauben.

Erforderliche read-only Audits in der Zielinstanz:

1. `pg_class`, `pg_attribute`, `pg_policies` und `information_schema.role_table_grants`
   für alle `public`-Tabellen mit `owner_key` auslesen.
2. `storage.buckets` und `pg_policies` für `storage.objects` prüfen; insbesondere
   `public=false` für Karten- und Translator-Buckets.
3. Anti-Joins/Owner-Mismatch-Zählungen zwischen `cards` und
   `card_progress`, `card_notes`, `learn_last_missed`, `ai_learner_state`,
   `ai_card_mastery`, `ai_card_enrichment`, sowie zwischen `card_groups`,
   `cards` und `groups` ausführen. Nur Counts/IDs für Admin-Review ausgeben,
   keine Inhalte.
4. `information_schema.routine_privileges` für `trainer_setup_counts` prüfen.
5. Mit zwei eigens angelegten Testkonten in einer isolierten Staging-Instanz
   CRUD, parallele Requests und Signed-URL-Nutzung gegen echte RLS/Storage-
   Policies wiederholen.

## Verbleibende Risiken

- Ohne Staging-/Produktionszugriff bleibt die tatsächliche Deployment- und
  Policy-Drift ungeprüft.
- Die Repository-Historie enthält kein vollständiges Schema für alle älteren
  Tabellen und Karten-Buckets; Foreign Keys, Constraints und Bucket-Policies
  sind daher nicht vollständig reproduzierbar.
- `learn_sessions.wrong_card_ids` wird als clientseitige Telemetrie gespeichert.
  Die IDs werden nicht dereferenziert und erlauben keinen Fremdzugriff, können
  aber in der eigenen Sessionzeile semantisch unzuverlässig sein.
- Admin-Health-Endpunkte dürfen designbedingt benutzerübergreifend lesen. Die
  Sicherheit hängt an der produktiven Integrität von `app_admin_members`.
- Unit-/In-Memory-Tests ersetzen keine echte Prüfung von PostgREST-Joinsemantik,
  RLS, Storage-Signing, Transaktionen und konkurrierenden Requests.

## Regressionstests und Qualitätssicherung

Ergänzt bzw. erweitert wurden Cross-User-Tests für:

- AI-Coach-Evaluate: fremde und fehlende Karte sind nicht unterscheidbar; kein
  Zugriff auf Mastery oder Learner State.
- Notizen: fremde Karte führt zu keiner Note-Query oder Mutation.
- Gruppen: Listenisolation, fremdes PATCH, fremde Gruppe, gemischte eigene und
  fremde Karten-IDs sowie manipuliertes `owner_key`.
- Gruppenanreicherung: Joinzeile und eingebettete Gruppe brauchen denselben
  authentifizierten Owner.
- Learn-Stats, Setup-Counts, Today und Stats-Overview: inkonsistente eigene
  Progresszeile mit fremder Karte wird weder ausgegeben noch gezählt.
- Audio: fremde/fehlende Karte führt zu keinem Upload und keinem DB-Update;
  Lookup enthält Karten-ID und Session-Owner.

Ausgeführte Prüfungen:

| Prüfung | Ergebnis |
|---|---|
| Gezielte neue Tests | 7 Dateien, 34 Tests bestanden |
| Breite Security-Auswahl | 23 Dateien, 143 Tests bestanden |
| Gesamte Vitest-Suite | 228 Dateien, 1.321 Tests bestanden |
| TypeScript `npx tsc --noEmit` | bestanden |
| Production-Build `npm run build` | bestanden; 65 statische Seiten generiert |
| `git diff --check` | bestanden |
| Fokussierter ESLint-Lauf (ohne die bereits lint-fehlerhafte `cardFilters.test.ts`) | bestanden |
| Gesamtes `npm run lint` | nicht grün: 79 vorhandene Fehler und 14 Warnungen, überwiegend `no-explicit-any`; keine pauschale Bereinigung im Security-Audit |

Es gab keine echte Supabase-/Storage-Integration, keine Datenbankabfrage und
keinen E2E-Test mit realen Konten.

## In diesem Audit geänderte Dateien

Produktionscode:

- `src/lib/server/cardFilters.ts`
- `src/app/api/learn/setup-counts/route.ts`
- `src/app/api/learn/stats/route.ts`
- `src/app/api/stats/overview/route.ts`

Tests:

- `src/lib/server/cardFilters.test.ts`
- `src/app/api/aiCoach/evaluate/route.test.ts`
- `src/app/api/cards/notes/route.test.ts`
- `src/app/api/groups/ownership.test.ts`
- `src/app/api/learn/setup-counts/__tests__/dueCountParity.test.ts`
- `src/app/api/stats/overview/route.test.ts`
- `src/app/api/upload-audio/route.test.ts`

Dokumentation:

- `docs/cross-user-isolation-audit.md`
