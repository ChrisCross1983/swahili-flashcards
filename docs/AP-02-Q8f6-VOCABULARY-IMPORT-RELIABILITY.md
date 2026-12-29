# AP-02.Q8f.6 – Vocabulary Import Reliability

Stand 28.12.2026. Ausgangspunkt: Branch `ap-02/translator-reliability-ux` auf `20dc024`, drei lokale Commits vor dem vorhandenen Remote-Tracking-Ref, sauberer Arbeitsbaum bei Übernahme. Q8b.2 ist lokal abgeschlossen (1.525 Vitest-Tests laut Bericht). Im Projekt und den übergeordneten Verzeichnissen wurden keine AGENTS.md-Anweisungen gefunden. Masterplan, Roadmap, Q8f.4-Importaudit und Q8b.2-Entscheidung bilden die Grundlage.

Christians Beobachtung bei 196 Vokabeln war rund 40 nicht erkannte Zeilen in AUTO gegenüber 196/196 bei expliziter Richtung Deutsch → Kiswahili. Der Originalimport lag für diese Untersuchung nicht als Testfixture vor. Die konkreten rund 40 Fälle sind daher ein Nutzerbefund. Der Vergleich unten verwendet unabhängig erstellte synthetische Alltagspaare.

## 1. Audit des vollständigen Importpfads

| Station | Befund im Ausgangsstand | Änderung |
| --- | --- | --- |
| Parser (`parseImportText`) | Tab, Semikolon, Gleichheitszeichen und beidseitig umrahmter Bindestrich, auch typografische Striche; Nummern/Bullets, äußere Anführungszeichen und Leerzeichen werden bereinigt. 120 Zeichen je Seite, 400 je Zeile, Junkprüfung. Identische Sprachseiten wurden hart verworfen; Kopf-/Leerzeilen verschwanden aus der Bilanz; bloße Nummerierungen konnten ebenfalls verschwinden. | Formate und Längengrenzen erhalten. Physische Zeilen inklusive Leer-/Kopfzeilen bilanziert; Nummerierung ohne Paar wird ungültig. Identische Werte (Lehnwörter) zulässig. Unicode-NFC für Vergleich, typografische Striche innerhalb eines Werts bleiben erhalten. CRLF, LF und CR unterstützt. |
| AUTO (`classifyImportRows`) | Zwei Kandidatenscores je Zeile aus kleinen Wortlisten, Laut-/Buchstabenmustern, Nomenklassenpräfixen, Großschreibung und bestehenden Karten. Zusätzlicher DE-links-Positionsbonus 1,4 und asymmetrische Vorwärts-Ausnahme. Schwache Werte resultierten in Review oder falscher Richtung, selbst innerhalb einer konsistenten Liste. | Symmetrische Evidenz und gemeinsame Richtung über die Liste; keine automatische zeilenweise Richtungsumkehr. Explizite Zuordnung umgeht die Heuristik. |
| Kurze Wörter / Nomenklassen / Mehrwortbegriffe | Präfixe wie m-, ki-, vi- oder wa- sowie ch/sh/nd und deutsche Endungen kommen in unterschiedlichen Wörtern vor. Kurze Wörter, Lehnwörter, plurale oder unveränderte Nomenklassenformen und Sätze können einer orthografischen Heuristik wenig oder widersprüchliche Evidenz geben. | Keine morphologische Umformung. Wortpaare, Pluralformen, Sätze, Schrägstriche, Klammern und interne Apostrophe behalten ihren Inhalt; schwache Hinweise übernehmen die ausreichend belegte Listenrichtung. |
| Duplikate/Konflikte | Intralisten-Duplikate wurden als ungültig gezählt, zusätzlich wurden vertauschte Paare über einen richtungsunabhängigen Schlüssel blockiert. Ein einseitiger Treffer im Kartenbestand wird als Konflikt ausgewiesen, auch bei legitimen alternativen Glossierungen. | Normalisierte, geordnete Paaridentität mit kollisionsfreiem Tupelschlüssel. Duplikate innerhalb der Liste und aus der DB mit jeweiligem Grund in derselben Kategorie. Umgekehrte Paarungen bei verbindlicher expliziter Richtung bleiben getrennte Datensätze. Bestehende einseitige Konflikte bleiben sichtbar und müssen korrigiert oder übersprungen werden. |
| Vorschau/Neuprüfung | Nur die ersten 20 neuen und vorhandenen Paare sichtbar. Summenzahlen unterschieden Duplikate, ungültige und unsichere Zeilen unzureichend. Neuprüfung unter `revalidate-row.ts/route.ts` wurde unter einer anderen URL registriert als vom Client aufgerufen. Richtungsbuttons änderten teils nur das Metadatum, bearbeitete Felder behielten ihren vorherigen Commit-Status, Auswahlwechsel ließen alte Vorschau bestehen. | Alle Paare samt Zeilennummern sichtbar, Originalzeile und beschriftete Felder im Review. Korrekte Route `revalidate-row/route.ts`; Richtungswechsel tauscht die Werte, Änderungen verlangen Neuprüfung, Eingabe-/Moduswechsel setzt Vorschau zurück. Unentschiedene Richtungs- und Konfliktfälle blockieren Commit bis Korrektur/Bestätigung bzw. Überspringen. |
| Datenbestand/Commit | Vorschau, Review und Commit luden den Bestand mit jeweils einer begrenzten PostgREST-Abfrage. Commit klassifizierte bereits zugeordnete Daten ohne erneute Paarvalidierung, zählte geplantes Insert-Payload und die UI verwarf die Ausschlusszahlen. | Gemeinsame paginierte, nach ID geordnete, nutzergebundene Abfrage für Vokabeln inklusive älterer null-Typen. Gemeinsame Paarvalidierung und Dublettenprüfung auch für Bearbeitung/Commit. Commit verwendet die zugeordneten Felder verbindlich, meldet zurückgegebene Insert-IDs als gespeicherte Anzahl sowie nicht übernommene Zeilen und Gründe. Teilfehler nach Insert enthalten gespeicherte Anzahl. |

AUTO war somit nachweislich in der Lage, formal gültige Paare auf Review zu verschieben oder falsch herum für die Speicherung vorzubereiten. Parser-Ausschlüsse betrafen beide Modi gleichermaßen. Die alte UI konnte auch korrekt klassifizierte Paare hinter der 20-Zeilen-Anzeige verbergen. Die konkrete Verteilung im Originalimport ist unbekannt.

## 2. Deterministische Zielarchitektur

1. Parser erzeugt Zeilen mit ursprünglichem Text, bereinigtem linkem/rechtem Wert und Vergleichsnormalisierung. Vollständige Bilanz aus formalen Paaren, ungültigen sowie Leer-/Kopfzeilen.
2. Im expliziten Modus ist die gewählte Richtung verbindlich. Ein unbekannter API-Modus wird abgelehnt. AUTO bewertet beide Richtungen symmetrisch mit der vorhandenen Bewertungslogik ohne Vorwärtsbonus.
3. Deutliche Richtungshinweise zählen als Stimmen pro **unterschiedlichem** Paar: eindeutiger exakter Bestandstreffer, einseitig passende Sprachmarker mit Scoreabstand mindestens 2,8 oder beidseitig stützende lexikalische Hinweise mit Abstand mindestens 6 und je Seite mindestens 1 Vorsprung. Ein bloßes Präfix, einzelne Großschreibung oder eine Wiederholung derselben Zeile genügen dadurch nicht als eigenständige Evidenz. Die Schwellen sind konservative Heuristikparameter, keine statistischen Wahrscheinlichkeiten.
4. Bei mindestens zwei unterschiedlichen stützenden Paaren ohne Gegenstimme (bei einer Liste mit genau einem unterschiedlichen Paar genügt dessen deutlicher Hinweis) wird die gemeinsame Zuordnung in der Vorschau angegeben. Alle formal gültigen Zeilen übernehmen diese Richtung; Zeilen ohne eigene deutliche Evidenz tragen niedrige Konfidenz und den sichtbaren Hinweis „Listenrichtung übernommen“.
5. Bei Gegenstimmen oder unzureichender Evidenz bleibt die gesamte Liste im Richtungsreview. Eindeutige lokale Hinweise dienen als sichtbare Feldvorschläge; der Nutzer kann pro Zeile Werte bestätigen/tauschen oder die Liste bewusst mit explizitem Modus neu analysieren. Keine automatische Übersetzung, keine Änderung der Inhalte aufgrund der geschätzten Sprache.
6. Nach der Zuordnung werden Paaridentität, Kartenbestand, Konflikte und Importierbarkeit ausgewertet. Clientseitige Neuprüfung markiert nachträglich erzeugte Intralisten-Duplikate. Server-Commit wiederholt Validierung und bestandsbezogene Prüfung anhand der aktuellen Daten.

Die Bilanz vor manuellen Änderungen erfüllt:

`Gesamtzeilen = Leer-/Kopfzeilen + ungültig + Duplikate + Konflikte + unsicher + neu`

`Formal gültige Paare = Duplikate + Konflikte + unsicher + neu`

Während der Bearbeitung zeigt die Vorschau die anfängliche Anzahl formal gültiger Paare und die aktuellen disjunkten Statuszahlen inklusive übersprungener Zeilen. Beim Speichern kann sich der Bestand seit der Vorschau verändert haben; die Antwort weist neue Ausschlüsse mit Zeilennummer und Grund aus. Die UI erhält in diesem Fall den eingefügten Text für eine weitere Prüfung.

## 3. Vergleichbare Offline-Regressionen

Fixture `src/lib/cards/import.fixture.ts`: 204 unterschiedliche deutsch-kiswahilische Alltagspaare, unabhängig vom Originalimport. Enthalten sind Einwortpaare, kurze Funktionswörter, mehrere Nomenklassen (z.B. mtoto/watoto, jicho/macho, kiatu/viatu), gleichbleibende Pluralformen (samaki, mbuzi, kondoo), mehrteilige Begriffe, vollständige Sätze, Apostroph und Umlaute. Die ursprüngliche Implementierung auf `20dc024` wurde mit exakt diesen Paaren und Gleichheitszeichen als Trenner vor der Codeänderung ausgeführt. Neue Tests prüfen dieselben Paare mit einheitlichem sowie abwechselndem Trennzeichen, beiden Sprachreihenfolgen und umgekehrter Zeilenfolge.

| Modus | Alt korrekte neue Paare | Alt unsicher | Alt falsch zugeordnet | Neu korrekte neue Paare | Neu unsicher / falsch |
| --- | ---: | ---: | ---: | ---: | ---: |
| AUTO, Deutsch links | 197 | 7 | 0 | 204 | 0 / 0 |
| Explizit, Deutsch links | 204 | 0 | 0 | 204 | 0 / 0 |
| AUTO, Kiswahili links | 162 | 39 | 3 | 204 | 0 / 0 |
| Explizit, Kiswahili links | 204 | 0 | 0 | 204 | 0 / 0 |

Alle 204 Zeilen waren im Ausgangsparser formal gültig, ohne Bestandsdaten oder Duplikate. Die drei falsch zugeordneten Paare waren Teil der 165 als neu eingestuften Zeilen im alten AUTO mit Kiswahili links. Der synthetische Vergleich bestätigt das Fehlerprinzip und die Richtungsasymmetrie. Eine Fehlerquote für Christians konkrete Liste ist daraus nicht ableitbar.

Zusatzregressionen:
- 15-Zeilen-Mischformat mit zwei Leer-/Kopfzeilen, acht formal gültigen Paaren (davon ein Duplikat, sieben importierbar), fünf ungültigen Zeilen mit Gründen. Radio/Radio zulässig, Fisch/Fische mit samaki getrennt, wiederholte Tabs und Varianten der Trennzeichen.
- Gemischte Richtungslisten, schwache Hinweise, gegensätzliche Hinweise außerhalb der kleinen Markerwortlisten und manuelle Zuordnung; keine automatisch gespeicherte Zeile im ungeklärten Mischfall.
- Bestehende Duplikate und Konflikte, bearbeitete ungültige Werte, expliziter Modus auch bei reversen Paaren, alternative Glossierung bleibt als Konflikt erkennbar.
- Gemockter vollständiger API-Pfad: Preview → Commit mit allen 204 korrekten Sprachfeldern, Vokabeltyp und zugehörigen 204 Progress-Schreiboperationen; Wiederholung erkennt 204 Duplikate. Bestandstreffer auf zweiter Seite; ungültige/seit Vorschau ausgeschlossene Commitzeilen; Bericht der bereits gespeicherten Karten bei nachfolgendem Progress-Fehler; manuelle Neuprüfung und ungültiger Modus.

## 4. Grenzen und praktische Kurzabnahme

Die Heuristik kann keine semantische Übersetzungsqualität garantieren. Eine Liste ohne deutliche Merkmale, falsch gelabelte Bestandskarten, Sprachenmischungen ohne erkennbare Gegenstimme, Lehnwörter und gleichsprachige Paare bleiben intrinsisch schwierig. Ein starker Gegenhinweis führt vorsorglich zum Review der ganzen Liste; auch schwache Einzelzeilen sind als Kontextentscheidung sichtbar. Vorhandene einseitige Konflikte erfordern weiterhin Korrektur oder Überspringen (etwa bei verschiedenen Übersetzungen mit identischer SW-Pluralform). Parsergrenzen und Zweispaltigkeit bleiben erhalten; vollständige CSV-Zitierregeln/mehrspaltige Dateien sind keine unterstützten Formate. Kopfzeilen mit Sprachbezeichnungen werden gezählt und ignoriert. Äußere Anführungszeichen und Listenpräfixe bleiben Formatbereinigung. Die getrennten Karten-, Progress- und Gruppen-Schreibvorgänge sind wie zuvor keine gemeinsame DB-Transaktion. Fehler nach dem Karteninsert werden jetzt quantitativ ausgewiesen; eine automatische Reparatur fehlender Progress-/Gruppenzeilen oder eine konkurrierende transaktionale Deduplikation würde gesonderte Datenbankarbeit erfordern. Der gemockte API-Test belegt die Anwendungslogik und Schreibpayloads, keine tatsächlich produktiv gespeicherten Karten.

Kurze praktische Abnahme in einem isolierten lokalen Testkonto oder später freigegebenen geschützten Preview-Konto:

1. 204 Paare aus der synthetischen Fixture als `Deutsch = Kiswahili` einfügen und AUTO prüfen. Ohne vorhandene Paare müssen 204/204 formal gültig und importierbar sein. Explizit Deutsch links erneut prüfen; dieselben Werte und Zählungen. Mit Kiswahili links wiederholen, AUTO gegen explizit, alle Felder korrekt orientiert.
2. Mischliste `Hund = mbwa`, `Katze = paka`, `nyumba = Haus`, `ja = ndiyo` jeweils auf eigener Zeile einfügen. Vier gültige, vier unsichere Zeilen; Importbutton erst nach Review freigegeben. Eine Zuordnung tauschen und zurücktauschen, akzeptieren, prüfen, dass die beschrifteten Felder stimmen. Alternativ Gesamtrichtung wählen und neu prüfen.
3. Den 15-Zeilen-Fall aus `import.reliability.test.ts` prüfen. 15 = 2 ignoriert + 5 ungültig + 1 Duplikat + 7 importierbar. Jede Zeile samt Ablehnungsgrund einsehbar. Ein ungültiges Paar korrigieren und erneut prüfen; Status und Anzahl müssen sich entsprechend ändern.
4. Einige synthetische Paare in eine neue Testgruppe importieren (nur isolierter Datenbestand). Gemeldete gespeicherte Anzahl mit Trainer/Kartenliste vergleichen, eine Karte in beiden Sprachrichtungen prüfen und dieselbe Liste erneut einfügen; Duplikate müssen sichtbar und die Anzahl neu null sein. Die Original-Liste von Christian kann bei Verfügbarkeit lokal als zusätzlicher Preview-Vergleich dienen; private Inhalte bleiben außerhalb von Git.

## 5. Validierung und Status

| Prüfung | Ergebnis |
| --- | --- |
| Vitest vollständig (isolierte Kopie, leere Providerkeys) | 1.536/1.536 Tests, 241 Dateien |
| Importbezogene Tests im Gesamtlauf | 33/33, vier Dateien |
| TypeScript (frisch generierte Next-Routentypen) | bestanden |
| ESLint (alle geänderten Importdateien und API-Routen) | bestanden |
| Isolierter Next.js-Produktionsbuild | bestanden, 66/66 statische Seiten, alle drei Import-API-Routen registriert |
| Git-Diff-/Whitespace-Prüfung | bestanden |

Die erste Typprüfung im Arbeitsbaum stieß nach Verschieben der Route auf veraltete generierte .next-Typen. Die frische isolierte Kopie bestätigte die neue Route und bestand die vollständige Typprüfung. Beim ersten isolierten Vitest-Lauf fehlten benötigte Migrationsdateien und ein Dummy-OpenAI-Key widersprach der Erwartung eines bestehenden Diagnose-Tests. Der korrigierte isolierte Lauf mit versionierten Migrationen und leeren Providerkeys bestand vollständig.

Lokale Implementierung, keine Provideraufrufe, keine Produktionsdatenänderungen und kein Deployment. Die Buildprüfung erfolgt mit separater, credential-freier Kopie und Dummy-Supabase-URL auf Loopback. Die praktische Browser-/Datenbankabnahme im isolierten Konto bleibt offen. Rücknahme durch Rücksetzen der Importdateien und Route möglich; keine Migration oder Änderung der Q8b.2-Übersetzerarchitektur.

## 6. AP-02.Q8f.6.1 – Integrated Preview & Import Acceptance

Bereitstellung und technische Preview-Abnahme am 28.12.2026 (EAT), Dokumentationsstand 29.12.2026. Die technische Preview-Abnahme ist bestanden; Christians kurze praktische UI-Abnahme steht aus.

### Git und geschützte Bereitstellung

| Prüfung | Verifiziertes Ergebnis |
| --- | --- |
| Ausgangsstand | Feature-Branch `ap-02/translator-reliability-ux`, `20dc024`, Q8b.2 enthalten |
| Implementierungscommit | `66d8539de4f4077daad44ca0886becf844de47cc` — fix: infer vocabulary import direction across consistent lists |
| Geschützte gemeinsame Preview | `dpl_H416WCsxVEXrd6D2EMo2kur35nYv`, READY, Vercel Inspect `target=preview` |
| Funktionsregion | `fra1` per Deployment-Region, Lambda-Metadaten für Importseite, Preview, Commit, Review und Translator-Translate/Speech/Session; authentifizierte Import-API-Antworten mit `x-vercel-id` jeweils `cpt1::fra1::…` |
| Zugriffsschutz | `vercel_authentication` in den Deployment-Metadaten; anonymer GET /import liefert 302 nach `vercel.com/sso-api`; geschützter authentifizierter Aufruf /import HTTP 200 |
| Production vor/nach | `dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R`, READY, unverändert. Lokales main, origin/main und Remote-main `eeece0ca90c1deaa5339f2094546950b6774813d` unverändert |
| Branch-Referenz | Lokaler Commit, exakte Git-SHA/Branch in Deployment-Metadaten. Remote-Feature-Branch blieb `6c9cc11`, da die gezielte CLI-Preview ohne Git-Push und damit ohne ein zusätzlich ausgelöstes Git-Deployment erstellt wurde. |

**[Geschützte Frankfurt-Preview – Vokabelimport](https://swahili-flashcards-n80l62tji-chriscross-projects-79715c15.vercel.app/import)**

Die Bereitstellung verwendete einen sauberen temporären Checkout von `66d8539`. Der erste reine Upload-Dry-Run im Arbeitsbaum fand unversionierte Testartefakte; beim erneuten Dry-Run des sauberen Checkouts waren sämtliche 784 Uploadpfade versioniert. Damit gelangten die privaten lokalen Dateien, Zugangsdaten, Browsertraces und Benchmarkartefakte nicht in die Bereitstellung. Kein Production-Deploy, keine Projektregions- oder Umgebungsänderung. Die bestandenen 1.536 Offline-Tests wurden in diesem Schritt nicht pauschal erneut ausgeführt; der neue Vercel-Build ist erfolgreich.

### Preview-Profil und Isolation

- Preview- und Production-Konfigurationsvergleich ergab getrennte Supabase-URLs (Client und Server) sowie unterschiedliche öffentliche Anon-Keys. Preview-Client und Preview-Server zeigen auf dasselbe bereits dokumentierte isolierte Q7b-Testprojekt. Der Testaccount wurde erfolgreich ausschließlich an dessen Auth-Endpunkt angemeldet. Direkte Datenbanklesungen unter der Testaccount-Sitzung bestätigen die isoliert geschriebenen Karten und Progress-Zeilen.
- `OPENAI_API_KEY`, `AZURE_SPEECH_KEY` und `SUPABASE_SERVICE_ROLE_KEY` sind als branchgebundene Preview-Secrets vorhanden und in der Deployment-Variablenliste enthalten. Vercel maskiert die Secretwerte; ein Bytevergleich der geheimen Provider-Schlüssel mit Production ist deshalb nicht möglich. Die Deployment-spezifische Env-Pull-Abfrage wurde vom CLI für einen bereits READY-Stand abgelehnt. Verifikation erfolgte stattdessen über Branch-Konfiguration, Deployment-Metadaten, Authentifizierung und tatsächliche Runtime- bzw. Datenbankevidenz. Keine Secretwerte ausgegeben oder geändert.
- Branch-Profil `gpt-transcribe-dual-speaker`: GPT Transcribe für Classic-Upload DE und SW, gemäß `sttPolicy.ts` ohne Legacy-Alternative. Terra `gpt-5.6-terra` ist im bereitgestellten Code die Übersetzungsmodell-ID. Providerfreier authentifizierter GET /translator lieferte HTTP 200 und servergerendert `dualSpeaker=true`, `directedRealtime=false`; das experimentelle gerichtete Realtime-Profil ist nicht aktiv. AUTO bleibt experimentell.
- Tatsächlich servergerendertes Sprachmodell für DE/SW `azure-speech-standard-neural`, Provider Azure. Die beiden gerenderten Cache-Profil-Hashes stimmten mit der erwarteten Region `germanywestcentral`, Katja/Conrad (DE) und Daudi/Rehema (SW), PCM-Format und SSML-Version überein. Classic-Starttempo 0,9 gemäß Code, gespeicherte persönliche Präferenzen gelten weiter.
- Keine kostenpflichtigen KI-Anfragen, keine neue Live-Überprüfung von STT-/Terra-/Azure-Antworten, keine neue Latenz- oder Übersetzungsqualitätsmessung. Modellrouting ist durch Konfiguration und Code belegt. Die bisherige praktische Translator-Abnahme Q8f.5.6/Q8b.2 bleibt gültig.

### Automatisierte Abnahme auf der gehosteten Preview

Der geschützte Importseitenaufruf und die echten authentifizierten Import-API-Routen wurden mit der synthetischen Q8f.6-Fixture geprüft. Der Testaccount enthielt für diese Paare keine Konflikte oder Duplikate. Jede Zeile wurde nach ursprünglicher Zeilennummer auch inhaltlich auf die erwarteten Deutsch-/Kiswahili-Felder und die jeweilige Sprachrichtung geprüft, einschließlich des umgekehrten Formats.

| Test | Formale Paare | Korrekt zugeordnet | Neu importierbar | Unsicher / ungültig / Duplikat |
| --- | ---: | ---: | ---: | ---: |
| AUTO, Deutsch links | 204 | 204 | 204 | 0 / 0 / 0 |
| Explizit Deutsch links | 204 | 204 | 204 | 0 / 0 / 0 |
| AUTO, Kiswahili links | 204 | 204 | 204 | 0 / 0 / 0 |
| Explizit Kiswahili links | 204 | 204 | 204 | 0 / 0 / 0 |

Alle vier Preview-Requests HTTP 200 und vollständig gleichwertige Bilanz. Die jeweils 204 Paare blieben reine Vorschauen.

| Weiterer Prüfungsschritt | Tatsächliches Ergebnis |
| --- | --- |
| Gemischte Richtung (vier Paare) | 4 formal gültig, 4 sichtbar unsicher, 0 neu. Alle vier Review-Zeilen mit Originaltext und Grund; Rückwärtsvorschlag `Haus / nyumba` korrekt. |
| Manuelle Neubewertung | HTTP 200 auf korrigierter `/api/cards/import/revalidate-row`; `Haus / nyumba` nach expliziter Bestätigung importierbar, beide Felder korrekt. |
| Duplikat + ungültige Zeile | 4 Zeilen = 2 neu + 1 Intralisten-Duplikat + 1 ungültig; Duplikat und ungültige Zeile mit Grund. |
| Tatsächliche Stichprobe | Drei synthetische Paare mit demselben eindeutigen QA-Markierungszusatz auf beiden Seiten; vor Schreibzugriff keine Treffer. Explizite SW-links-Vorschau, dann Commit mit 3/3 gemeldeten Inserts. App-Kartenabfrage bestätigt beide Sprachfelder und Typ `vocab` für alle drei Karten. |
| Direkter isolierter DB-Nachweis | Authentifizierter Supabase-SELECT der drei konkreten Karten-IDs liefert 3/3, alle Felder korrekt; `card_progress` liefert 3/3 auf Level 0. |
| Wiederholung | AUTO-Vorschau derselben drei Paare ergibt 3 exakte Duplikate, 0 neu; erneuter Commit 0 Inserts und 3 Duplikate. |
| Bereinigung | Nur die drei vorher nach Marker, beiden exakten Sprachfeldern, Typ und ID geprüften eigenen Karten gelöscht. App-Abfrage 0 Treffer; anschließende direkte isolierte Supabase-Abfragen der drei Karten- und Progress-IDs jeweils 0 Treffer. |

Alle automatisierten Abnahmeschritte bestanden. Der Test verifiziert reale gehostete Serverlogik und Speicherung; die interaktive Browserbedienung übernimmt die folgende kurze praktische Abnahme. Die ursprünglichen 196 privaten Vokabeln bleiben außerhalb dieses Tests und Git.

### Kurze praktische Abnahme für Christian

1. [Geschützte Importseite öffnen](https://swahili-flashcards-n80l62tji-chriscross-projects-79715c15.vercel.app/import), Vercel-SSO und vorhandenes Preview-App-Konto verwenden.
2. [204 Vokabeln – Deutsch links](fixtures/q8f6-vokabeltest-de-sw.txt) vollständig kopieren, AUTO auswählen, **Import prüfen**. Erwartet: 204 formal gültige Paare, bei leerem Testbestand 204 importierbar, 0 unsicher und 0 ungültig. Die unten stehenden Sprachfelder stimmen; schwache Zeilen dürfen den Hinweis „Listenrichtung übernommen“ tragen. Dann Deutsch links explizit wählen und erneut prüfen; dieselbe Bilanz.
3. [204 Vokabeln – Kiswahili links](fixtures/q8f6-vokabeltest-sw-de.txt) einfügen und AUTO sowie explizit Kiswahili links prüfen. Wieder 204 formal gültige Paare mit gleicher Deutsch-/Kiswahili-Zuordnung. Ein abschließender Zeilenumbruch kann als zusätzliche ignorierte Leerzeile bilanziert werden. Vorhandene eigene Karten können transparent als Duplikate/Konflikte ausgewiesen sein. Die 204er-Listen für diesen Check nur in der Vorschau prüfen.
4. Gemischte Eingabe jeweils auf eigener Zeile: `Hund = mbwa`, `Katze = paka`, `nyumba = Haus`, `ja = ndiyo`. AUTO muss vier unsichere Zuordnungen mit Originalzeilen zeigen. Eine Zeile unter „Bearbeiten“ tauschen, zurücktauschen und akzeptieren; die beschrifteten Felder und der Zeilenstatus müssen sich passend ändern. Die ungeklärten Zeilen halten den Importbutton gesperrt.
5. Optional im isolierten Preview-Konto zwei selbst eindeutig markierte synthetische Paare importieren und im Trainer nach dem Marker suchen. Erneute Vorschau muss zwei Duplikate melden; anschließend ausschließlich diese eigenen Testkarten entfernen. Der automatisierte Live-Test hat die Speicherung und Bereinigung bereits für drei Paare erbracht.

Feedback an Codex: 204er-Bilanz je Richtung, sichtbare Feldzuordnung, Mischlisten-Review und eventuelle Abweichung mit Zeilennummer. Keine Translator-Vollabnahme erforderlich.

## 7. Abschluss der praktischen Importabnahme (Q8f.7)

Christian meldete für die AUTO-Importvorschau auf Q8f.6.1 **157 importierbare Vokabelpaare, 0 Duplikate und 0 zu prüfende Einträge**. Weitere Nutzerprobleme wurden nicht gemeldet. Die praktische Importvorschau ist damit aus Nutzersicht erfolgreich abgenommen; Q8f.6.1 ist abgeschlossen. Diese Meldung ergänzt den gehosteten synthetischen 204er-Vergleich und die nachgewiesene isolierte Drei-Karten-Speicherprobe. Eine unabhängige sprachliche Einzelprüfung aller 157 Paare oder ein Nachweis ihrer tatsächlichen Speicherung lässt sich aus der gemeldeten Vorschau nicht ableiten. Keine privaten Eingaben oder Diagnosedaten wurden übernommen.
