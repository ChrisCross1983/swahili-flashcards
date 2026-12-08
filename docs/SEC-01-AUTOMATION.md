# SEC-01 Integrationstest

Lokal: `npm run test:sec01` (Docker Engine, Supabase CLI und Node 22 erforderlich). Der Befehl erzeugt ein temporäres Supabase-Projekt mit zufälligen lokalen Ports, spielt das versionierte Bootstrap-Schema und alle Migrationen ein, erzeugt zwei künstliche GoTrue-Benutzer, private Buckets und Testkarten und startet eine isolierte Kopie der Next.js-App. Das Repository, `.env.local` und laufende Next.js-Prozesse werden nicht verändert. Am Ende steht `SEC-01 PASS n/n` oder `SEC-01 FAIL ...`; bei Fehlern liefert der Befehl Exitcode 1. Stack und temporäre Dateien werden auch nach Fehlern entfernt.

Die isolierte Next.js-Instanz startet mit Webpack, da ihre `node_modules` außerhalb des temporären App-Verzeichnisses liegen. Der Startcheck erwartet eine HTTP-401-Antwort auf einen anonymen POST. Er meldet Prozessende, fehlende Verbindung und unerwartete HTTP-Antworten getrennt; rohe Serverausgaben werden wegen möglicher Zugangsdaten nicht protokolliert. Die 401 beim Startcheck ersetzt nicht den späteren Authentifizierungstest.

Die Route wird per HTTP mit echten GoTrue-Sitzungen geprüft: 401 ohne Sitzung; Bild- und Audiolink für A; keine Links zu A-Karten für B; `private, no-store`; Fehler für ungültige und fremde Objektpfade. Die Standard-CI mit Unit-Tests, TypeScript und Build bleibt auf jedem PR. Der separate Workflow läuft bei Änderungen an Auth, Karten, Storage, Migrationen oder Harness sowie wöchentlich und manuell.

## Grenzen und Freigabe

Die Suite prüft noch keinen produktiven Datenbestand, keine produktiven Storage-Policies, keine individuellen Legacy-Freigaben und keine vollständige Browser-Navigation. Die sechs historischen Bilder bleiben unverändert und benötigen vor dem Produktions-Rollout eine eigene geprüfte Zuordnung und Freigabe. Ein grüner Integrationstest allein ist keine Produktionsfreigabe. Vor Freigabe: Migration und Rollenrechte in einer isolierten Staging-Umgebung prüfen, sechs Legacy-Referenzen einzeln abgleichen und anschließend den dortigen HTTP-Test wiederholen.
