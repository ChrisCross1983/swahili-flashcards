# GitHub CI release gate

Pull Requests und Pushes auf `main` führen `.github/workflows/ci.yml` aus: `npm ci`, Diff-Whitespace, statische Migrations-Dateiprüfung, TypeScript, Vitest und Produktionsbuild. Node 22 und npm-Cache sind festgelegt. Der Build erhält nur öffentliche, nichtproduktive Platzhalter für Supabase-URL und Schlüssel; es gibt keine produktiven Secrets und keinen Datenbankkontakt. Der Workflow hat ausschließlich `contents: read`.

`npm run lint` ist noch kein Gate: Die bestehende Baseline meldete am 03.12.2026 **80 Fehler und 14 Warnungen**. Die Fehler müssen separat ohne Abschalten der Regeln bereinigt werden; danach Lint als verpflichtenden Schritt ergänzen.

Der Migrationscheck prüft nur Dateinamen, eindeutige Versionen und nichtleere SQL-Dateien. Er führt keine Migration aus und beweist keine PostgreSQL-Syntax. Ein vollständiger lokaler Migrationslauf benötigt die gesonderten Bootstrap-Hilfen und eine funktionierende lokale Supabase-/Docker-Instanz. `security-smoke.mjs` benötigt zusätzlich einen laufenden HTTP-Server, lokale Auth-Testkonten und passende lokale Umgebungsvariablen; Browser-E2E benötigt einen reproduzierbaren Testserver. Beides wird erst als separater, isolierter CI-Job ergänzt, wenn diese Voraussetzungen bereitstehen.
