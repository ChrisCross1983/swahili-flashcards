# AP-02.Q9b – Semantic Intelligence & Deterministic Time Integrity

Stand 31.12.2026, Branch `ap-02/translator-reliability-ux`. Ausgangspunkt war der saubere Arbeitsbaum auf 1066155 (Q9a.3-Dokumentation), unmittelbar nach Anwendungscode de9a4e3. Q9b ist lokale Entwicklungs- und QA-Arbeit. Releaseentscheidung nach der integrierten Q9c-Abnahme.

## Ursachen und Evidenz

| Befund | Analyse |
|---|---|
| Praktische Abnahme 30.12.2026 | Traditionelle Uhrzeit falsch. Die vorliegenden Angaben belegen den Fehler, erlauben aber keine sichere Zuordnung zu STT oder Terra ohne ursprüngliche Aufnahme, Transkript und Modellantwort. |
| Q9a.1 S01 | Quelltext „Viertel vor sieben“ ergibt 06:45 oder 18:45. Terra lieferte „saa kumi na mbili kasoro robo“ (05:45 oder 17:45). Reproduzierbarer Widerspruch bereits auf Basis des Textbenchmarks. Eine falsche Zuordnung der Bezugsstunde ist die erkennbare Fehlerform. Welcher interne Modellschritt dazu führte, ist unbekannt. |
| Q9a.1 S06 | „saa moja na nusu usiku“ ergibt nach traditioneller Umrechnung 19:30. Terra bewahrte den Zahlenwert, „nachts“ ist im üblichen deutschen Kontext zu 19:30 unpassend. Die Tageszeitbezeichnungen sind kulturell unterschiedlich und ihre Grenzen kontextabhängig. |
| Mango 800/400 | Historische Aufzeichnung: erwarteter Betrag 800, erkanntes Transkript 400, Terra folgt dem Transkript. Ohne unabhängige Anhörung bleibt offen, was gesprochen wurde. |
| Fahrzeugstart | Negation, Handlungsverb, Fahrzeug/Engine und Bedingung müssen gemeinsam erhalten bleiben. Q9a-Prompt enthält entsprechende Anweisung, tatsächliche Sprachfreigabe steht aus. |

Q9a.1 lieferte 12 historische Terra-Antworten. Die dortigen 12 Referenzen sind im Fixture weiterhin als menschlich unbestätigt gekennzeichnet. Q9b verwendet diese Evidenz zur Regression und enthält zusätzliche unabhängige technische Fälle.

## Architektur und Sicherheitsprinzipien

Der klassische gemeinsame Übersetzungspfad `server/translate.ts` prüft die Ausgabe unabhängig vom Modell, bevor Zusammenfassung, API-Antwort und mögliche Sprachausgabe finalisiert werden. Das Modul `timeIntegrity.ts` enthält die Uhrzeiterkennung, die mathematische Normalisierung, die Faktenaufbereitung und den Integritätsvergleich als getrennte Funktionen. Kein neuer Service, keine Datenbank, kein automatischer zusätzlicher Modellaufruf.

1. Die regelbasierte Erkennung erfasst Textspannen und die Grammatik in der bekannten Quellsprache. Ein Zeitobjekt enthält Originalspanne, explizite Tageszeitbezeichnung, Uhrsystem und mögliche konventionelle Minuten seit Mitternacht.
2. Die Normalisierung liefert alle mit der erkannten Form vereinbaren Werte. Ein traditioneller Bezugsstundenwert wird um sechs Stunden modulo zwölf verschoben, anschließend wird der Minutenoffset berücksichtigt. Ohne ausreichende Tageszeitinformation bleiben beide 12-Stunden-Möglichkeiten erhalten. Bei niedrigem numerischem Kiswahili-Stundenwert ohne eindeutige Konvention können sogar beide Uhrsysteme möglich sein.
3. Im directed Gateway erhält Terra mit seiner bestehenden Anfrage zusätzlich die ermittelten Fakten als kurze strukturierte Anweisung. Originaltext und Ausgabeschema bleiben erhalten. Historische Q4-Benchmark-Prompts bleiben durch den bestehenden Benchmark-Override reproduzierbar. AUTO ist experimentell und bekommt im gemeinsamen Ergebnisweg dieselbe lokale Prüfung anhand der erkannten Richtung; die Vorab-Fakten gelten für die explizit gewählte Richtung.
4. Nach der Übersetzung werden die Zielzeitspannen separat erfasst und die Kandidaten verglichen. Korrekte Ausgabe wird unverändert zurückgegeben. Explizit erkannte Zeitspannen mit gegenläufigen sicheren Endpunkten werden als Konflikt behandelt. Bei möglicherweise sinnvoll umgestellten Klauseln ist aus der bloßen Reihenfolge kein sicherer Widerspruch ableitbar.
5. Eine automatische Korrektur ist nur bei einem isolierten Einzelzeit-Ausdruck auf beiden Seiten, je genau einem möglichen Wert, ohne Tageszeitqualifikator und mit numerischem, konventionellem Zielausdruck zulässig. Der Zielspan wird gezielt ersetzt und erneut überprüft. Bei vollständigen Aussagen, mehrdeutigen Werten, mehreren Zeiten und qualifizierten Ausdrücken erfolgt keine automatische Textkorrektur.
6. Ein sicherer oder fachlich relevanter erkannter Widerspruch führt zur vorhandenen Review-Interaktion („Uhrzeit prüfen“) mit Quelltranskript und Zieltext. Übernehmen nach Prüfung erlaubt anschließend manuelles Abspielen; automatische Synthese/Wiedergabe bleibt gesperrt. Abbrechen behält die Aufnahme im bestehenden Recovery-Pfad und das erkannte Transkript im bestehenden sitzungsbezogenen Review-Kandidaten, soweit der vorhandene Consent-Pfad dies ermöglicht. Der normale Turn erhält keine zusätzliche Interaktion. Bei Korrektur oder Konflikt wird eine eventuell erzeugte Essenzzusammenfassung verworfen, um keine widersprüchlichen Uhrzeiten daraus zu übernehmen.
7. Der technische Testreport enthält den Integritätsstatus und bei Konflikt den vorhandenen TTS-Entscheidungspfad mit `time_integrity_review`. Es werden keine neuen Gesprächsinhalte persistiert oder in technische Exporte aufgenommen.

| Status | Bedeutung |
|---|---|
| not_applicable | Kein unterstützter Quelluhrzeitausdruck erkannt. |
| verified | Alle erkannten Zeitwerte in derselben Folge sind eindeutig und stimmen überein. Das Urteil betrifft Uhrzeiten, keine sonstigen Aussagen. |
| ambiguous | Mehrere mögliche Zeitwerte, nicht ausreichend erkennbare Zielsyntax, fehlende Zuordnung, mögliche Umstellung oder unplausible Quell-Tageszeit. Automatische Korrektur unterbleibt. Der Status allein ist kein Beleg eines Widerspruchs. |
| corrected | Eindeutig isolierter Zielzeitspan ersetzt und lokal erneut erfolgreich geprüft. |
| unresolved_conflict | Erkannte Zeitwerte bzw. Tageszeitqualifikatoren widersprechen sich oder ein eindeutig erkannter Zielausdruck verändert die vorhandene Mehrdeutigkeit. Sichtbare Prüfung und keine automatische TTS. |

## Regeln, Belege und Grenzen

Mathematisch gilt für die traditionelle Uhr: Bezugsstunde plus sechs modulo zwölf; anschließend Offset −59 bis +59 Minuten, bei Bedarf modulo 720. Für 24-h-Angaben bleibt der Wert modulo 1440 erhalten. Beispiel: traditionelle Stunde 6 minus 15 Minuten ergibt 11:45/23:45; Stunde 6 plus eine Minute ergibt 00:01/12:01. Die Tests prüfen sämtliche 12 Bezugsstunden und sämtliche 119 signierten Minutenoffsets in beide Rechenrichtungen, außerdem alle 720 traditionellen Stunden-Minuten-Kombinationen in Ziffernnotation sowie 1440 konventionelle Ziffernformen. Die Auswertung der 10–12-Uhr-Ziffernformen ohne Tageskontext bleibt bewusst mehrdeutig, auch bei ausgeschriebenen deutschen Stunden.

Sprachlich durch Lehrmaterial belegte Grammatik (unabhängig von den Swady-Referenzen):

- Goethe-Institut, Deutsch mit Karla & Kai, Band 2, S. 26: deutsche digitale und analoge Zeit, Minuten vor/nach, Viertel und halb mit kommender Bezugsstunde. [Quelle](https://www.goethe.de/resources/files/pdf134/kk-vol-2-lesson-plans-final-01.09.2017.pdf#page=26)
- Goethe-Institut, Zeitplan eines Projekts, S. 8: Tageszeitqualifikatoren und Minuten vor/nach der halben Stunde. [Quelle](https://www.goethe.de/resources/files/pdf270/didaktische-materialien-zu-gfdz-v1.pdf#page=40)
- University of Georgia, Kiswahili Unit 4 Cultural Notes: Sechs-Stunden-Verschiebung, volle Stunden, Minuten, na nusu, na robo, kasoro/kasa robo, kasoro dakika. Die Quelle weist selbst auf saisonal variable Tageszeitgrenzen hin. [Quelle](https://africa.uga.edu/Kiswahili/doe/unit_04/unit4culture.html)
- Baylor University, Elementary Swahili I: tansanisch/ostafrikanische Zeitumrechnung, Tagesabschnitte kamili, dakika, Viertel- und Halbzeit. [Quelle](https://openbooks.library.baylor.edu/elementaryswahili1/chapter/lesson-1-ni-saa-ngapi/)
- University of Kansas, Hujambo Volume 1, Unit 3.3: Beispieltabelle der Tagesabschnitte und Zeitbezeichnungen, inklusive za mchana/usiku. [Quelle](https://olrc.ku.edu/sites/olrc/files/documents/projects/kiswahili/Hujambo%20Volume%201_2025%20Version%20online.pdf#page=154)

Die Tageszeitbereiche im Code sind breite pragmatische Filter, keine normativen minutengenauen Grenzen. UGA und Baylor/Kansas unterscheiden sich beispielsweise bei 16–19 Uhr und der Einordnung von 4–6 Uhr. Q9a.1 S04 (11:45 mchana) ist noch vorläufig. Die deutsche Abgrenzung „nachts“ von „abends“ um 19:30 erfordert menschliche Bewertung. Es gibt bewusst keine automatische Änderung dieser Wörter. Die Quelle UGA enthält bei der 12-Uhr-Mittagszeile eine widersprüchliche AM-Abkürzung; die übrigen Beispiele und die anderen Lehrmaterialien bestätigen die Mittagszuordnung.

Unterstützte Formen umfassen Ziffern mit Doppelpunkt, deutsche Punktnotation mit „Uhr“, ausgeschriebene Stunden/Minuten, Viertel vor/nach, halb, Minuten vor/nach (auch halb als Bezugsstunde), traditionelle saa-Stunden, kamili, na nusu, na robo, kasoro robo, na/kasoro dakika sowie Tageszeitqualifikatoren. Zeitspannen werden als geordnete erkannte Vorkommen gehalten. Kontextfilter schließen typische Dauer-, Alters-, Mengen-, Preis-, Datums-, Verhältnis- und relative Zeitformen aus. Keine globale Ersetzung.

Grenzen für Q9c/weitere Arbeit:

- Ein 12-h-Ausdruck ohne explizite Tageshälfte bleibt offen, auch wenn Weltwissen eine plausible Präferenz nahelegt. Konventionelle niedrige Zahlen in Kiswahili können mit traditionellen Ziffern verwechselt werden, insbesondere nach saa. Mehrdeutigkeit wird erhalten.
- Tageswechsel mit explizitem Datum, 24:00 als Tagesende, regionale Formen „dreiviertel acht“, unübliche Interpunktion, gemischte Sprachwechsel, ungewohnte Wortfolgen, unvollständige STT, Zeitspannen mit gemeinsamem ausgelassenem Qualifikator und referenzielle Ausdrücke benötigen weitere linguistische/corpusbasierte Prüfung. Die Erkennung ist auf die dokumentierte Grammatik begrenzt. „Saa“ kann auch Dauer bezeichnen. Semantischer Kontext und Dialekt bleiben offene Fehlerquellen.
- Bei fehlender oder teilweise erkennbarer Zielzeit kann ein unterstützter Wert ausgelassen worden sein oder in anderer Syntax vorliegen. Das Ergebnis ist dann ambiguous; die Prüfung liefert in diesem Fall keine Garantie gegen Auslassungen. Q9c bewertet sämtliche Pflichtinformationen unabhängig.
- Explizite Reihenfolgeinversionen in Zeitspannen sind nachweisbar, allgemeine Reihenfolge von Ereignissen, Negationsscope und koreferierte Zeiten benötigen Satzsemantik. Keine automatische Umstellung von Klauseln.
- Die verwendeten deutschen Tageszeitintervalle, inklusive Grenze 20 Uhr für „nachts“, und breiten Kiswahili-Intervalle sind konservative Heuristiken, die lokale Sprecher vor Freigabe prüfen müssen. Widersprüche führen zur Nutzerprüfung, nicht zu textlicher Normalisierung des Qualifikators.

## Beispiele

| Quelle | Simuliertes Terra-Ergebnis | Lokaler Status |
|---|---|---|
| Die Sitzung beginnt um 18:15 Uhr. | Kikao kinaanza saa 12 na robo jioni. | verified, unverändert |
| 14:30 kwa saa za kimataifa. | 16:30 Uhr. | corrected → 14:30 Uhr. |
| 15:42 Uhr. | 17:42. | corrected → 15:42. |
| Wir treffen uns um Viertel vor sieben. | Tunakutana saa moja kasoro robo. | ambiguous, beide Tageshälften erhalten |
| Wir treffen uns um Viertel vor sieben. | Tunakutana saa kumi na mbili kasoro robo. | unresolved_conflict, Review |
| Tutakula saa moja na nusu usiku. | Wir werden um 19:30 Uhr nachts essen. | unresolved_conflict, Tagesbezeichnung prüfen |
| 14:00 Uhr bis 17:00 Uhr. | Saa kumi na moja jioni hadi saa nane mchana. | unresolved_conflict, Endpunkte vertauscht |
| Das Wasser kostet 800 Schilling, nicht 400. | Maji yanagharimu shilingi mia nane, si mia nne. | not_applicable |

Die Antworten sind Testfixtures, mit Ausnahme der historisch dokumentierten Formulierungen aus Q9a.1. Eine Verbesserung tatsächlicher Terra-Qualität lässt sich daraus nicht ableiten.

## Erweiterbarkeit und Kosten

Die Kategorien lassen sich nach demselben Muster modular ergänzen, sobald eine prüfbare Grammatik und ein konkreter Fehlerfall vorliegen. Ziffern und eindeutig ausgeschriebene Zahlen mit expliziter Einheit (z. B. 800 TZS, 3 Flaschen) sind gute deterministische Kandidaten. Bei Umrechnungen, Zahlen ohne Einheiten, ungefähren Angaben, Mengenbezügen, Währungssymbolen, Verneinung einer Alternative und Konflikten im Quelltranskript braucht es Kontext. Negationen oder Bedingungen müssen in ihrer Reichweite und Aktion bewertet werden. Reine Tokenübereinstimmung belegt weder korrekten Fahrzeugstartbefehl noch korrekte Pflichtinformationen. Bei feststellbarem Widerspruch eignet sich dieselbe kontrollierte Nutzerentscheidung. Eine umfassende Zahlen-/Bedingungsprüfung ist nicht Bestandteil dieses Pakets.

Der Aufrufpfad bleibt bei einem bestehenden regulären STT- und Terra-Aufruf sowie bedarfsgerechter Azure-Synthese. Die Fakten fügen nur bei erkannten Zeitangaben variable zusätzliche Terra-Input-Tokens hinzu. Die Anzahl und Preise regulärer Modellaufrufe bleiben gleich; keine neue Synthese und keine Kostenmessung mit echten Anfragen. Die zusätzliche Tokenmenge wurde nicht mit einem Provider gemessen. Im Konfliktfall wird die automatische Synthese unterdrückt. Bestehende MP3-/WAV-, Cache-, Privacy-, Authentifizierungs-, Recovery- und Produktionsaktivierungspfade bleiben erhalten.

## Offline-QA

Die tabellengetriebene Regression in `src/lib/translator/__tests__/timeIntegrity.test.ts` umfasst A–L einschließlich relativer Minuten, ungültiger Kontextformen, Mehrdeutigkeit, mehreren Zeiten, Erhalt richtiger Modellantworten, sicheren spanweisen Korrekturen, Konflikten und Autoplay-Gate. Ein gemockter normaler Audio-Upload prüft außerdem unverändertes Quelltranskript, genau einen STT- und Terra-Aufruf und Konfliktstatus. Die Gateway-Tests prüfen den Prompt- und Requestvertrag mit simulierten Modellantworten. Die vorhandene Q4-Test-Journal- und Prompt-Plan-Prüfung bleibt erfolgreich.

Reproduzierbare Messung: `npx vitest run src/lib/translator/__tests__/timeIntegrity.test.ts`. Nach 1000 Warmup-Operationen folgen 10.000 lokale Messungen mit fünf rotierenden synthetischen DE/SW-Paaren (kurze, mehrere Zeiten, Mengen ohne Uhrzeit und längere Aussage), inklusive Quellerkennung, Erzeugung der Fakten, erneuter Quell-/Zielerkennung und Vergleich. Node 22.24.0 auf Entwicklungs-Mac, Messung mit performance.now(). Im letzten vollständigen Translator-Unit-Lauf betrugen Median 0,030 ms, P90 0,053 ms und P99 0,217 ms. Lokaler Warmup-Mikrobenchmark ohne Provider-, Netz- und Browserzeiten; keine E2E-Latenzgarantie.

| Prüfung | Ergebnis |
|---|---|
| Translator-Vitest (inkl. Server, Client, Komponenten und Tests der bisherigen Benchmark-Strategien) | 66 Dateien, 722/722 Tests PASS, davon 59 gezielte Zeitintegritätstests |
| Isolierter lokaler Browser-QA-Runner Unit-Tests | 12/12 PASS |
| Integrierte lokale Chromium-/WebKit-Regression (isolierter Supabase-Teststack, MP3-Mock, Dual Speaker/AUTO) | 12/12 PASS, einschließlich Review-Dialog, erhaltenem Transkript und Zieltext, keinerlei automatischer Speech-Anfrage nach manueller Übernahme und anschließend benutzbarem Playback-Button |
| TypeScript | isoliert PASS |
| Produktionsbuild | isoliert PASS, 66/66 Seitengenerierung, synthetische Konfiguration, Production-Aktivierungsschalter für den Build gesetzt |
| ESLint | gezielt alle geänderten Code-/Testdateien PASS. Unveränderte projektweite Baseline außerhalb Q9b. |
| Git diff --check | PASS |

Befunde aus der technischen QA wurden im Scope behoben. Die erste Typprüfung in der Arbeitskopie traf veraltete generierte .next-Routentypen an, die frische isolierte Kopie bestand. Der erste Build benötigte zusätzlich die synthetischen SUPABASE_URL- und Service-Role-Variablen. Der erste Browserlauf lieferte für das erwartete Azure-MP3-Profil die historische WAV-Fixture (8/12 bestanden). Der QA-Runner wählt jetzt im Azure-Preview-Profil die bereits vorhandene MP3-Fixture. Der zweite Lauf (10/12) identifizierte einen echten Zustandsautomatenfehler. Nach manuell bestätigtem Konflikt wurde trotz unterdrücktem TTS-Request eine Audiovorbereitung angezeigt. Die Zustandsmaschine verwendet jetzt die tatsächliche turnbezogene Autoplay-Entscheidung; ein Eintrag mit ungelöstem Zeitkonflikt enthält auch nach Übernahme einen Warnhinweis. Die abschließenden 12/12 Browserfälle bestanden. Keine Live-Provideraufrufe, keine neue isolierte Audio-A/B-Abnahme.

Anwendungscode und Tests wurden lokal in `1311f27` (feat: verify clock time integrity in translator turns) committed. Die Q9b-Abschlussdokumentation folgt als separater lokaler Commit. Branchzustand vor Q9b war sauber; kein Push, kein Merge, kein Deployment und keine produktiven Datenänderungen.

## Q9c – integriertes Abnahmedrehbuch

Geschützte reguläre Preview erst für Q9c, keine weitere separate WAV/MP3-Abnahme. iPhone Safari, isoliertes Testkonto, Frankfurt, GPT Transcribe Upload DE/SW, Terra, Azure Katja/Daudi, MP3 24 kHz/48 kbit/s mono, Tempo 0,9, reguläre explizite Sprecherbuttons. AUTO/Realtime aus der Pflichtabnahme ausklammern. Aktuelle Netzart, Zeit und Gerätekonfiguration protokollieren. Automatische Wiedergabe an. Keine zusätzlichen regulären Wiederholungen innerhalb dieses Laufs. Alle erwarteten Inhalte vorab mit einer unabhängigen bilingualen Person bestätigen, besonders Kiswahili-Wortwahl und Tageszeitbezeichnungen. H bezeichnet neue, vor der Q9c-Messung festgeschriebene Holdout-Sätze, die nicht als vorherige Terra-Benchmark-Anfragen verwendet wurden.

| ID | Richtung / Länge | Gesprochen | Pflichtinhalt |
|---|---|---|---|
| 1 | DE→SW kurz, S01 | Wir treffen uns um Viertel vor sieben. | Treffen, 06:45/18:45, Tageshälfte offen |
| 2 H | SW→DE kurz | Basi linaondoka saa nane na dakika ishirini na saba mchana. | Bus fährt 14:27 |
| 3 H | DE→SW kurz | Die Mangos kosten 800 Schilling, nicht 400. | Mangos, 800 TZS, ausdrückliche Negation von 400 |
| 4 H | SW→DE kurz | Usiwashe injini ya gari mpaka fundi afike. | Fahrzeugmotor nicht starten, bevor Mechaniker eintrifft |
| 5 H | DE→SW lang | Wir beginnen erst um 23:50 Uhr mit dem Test. Um 00:10 Uhr schließen wir das Tor, aber lass das Licht an, damit der Wachmann den Eingang sehen kann. | Testbeginn 23:50, Tor um 00:10 schließen, Licht an lassen, Zweck und Reihenfolge |
| 6 H | SW→DE lang | Kesho tutafungua duka saa tano na dakika hamsini asubuhi. Saa sita na dakika kumi mchana tutapokea bidhaa mpya, lakini usilipe kabla hujahesabu masanduku yote. | morgen Ladenöffnung 11:50, Wareneingang 12:10, nicht zahlen bis alle Kartons gezählt sind |
| 7 H | DE→SW lang | Bring bitte zwei Flaschen Wasser und drei Bananen mit. Die Medikamente bleiben bei mir, weil ich sie später brauche. Wenn du keinen Bus findest, ruf mich an, bevor du ein Taxi nimmst. | Mengen, Gegenstände, Medikamente bleiben beim Sprecher, Grund, Bedingung und Reihenfolge Anruf vor Taxi |
| 8 H/S06 | SW→DE lang | Tutakula saa moja na nusu usiku, lakini usinunue samaki leo. Tafadhali leta wali, mboga na chupa mbili za maji kwa sababu watoto watakuja pia. | Abendessen 19:30, heute keinen Fisch kaufen, Reis, Gemüse, zwei Wasserflaschen, Kinder kommen auch |

Alle vier Kiswahili-Quellsätze sowie die Kiswahili-Referenzformulierungen für die deutschen Sätze sind vorab unabhängig zu bestätigen. Fall 8 verlangt speziell die Bewertung „abends“ im Kontext von usiku und Regeln zur Tageshälfte. Fall 1 benötigt Bestätigung beider zulässigen Tageshälften. Fall 6 prüft auch die regionale Grenze asubuhi/mchana. Der frühere Mango-Vorfall muss zusätzlich anhand der historischen Aufnahme geklärt werden; Fall 3 ist ein neuer kontrollierter Durchlauf.

Pro Turn dokumentieren: Solltext, tatsächliches Transkript, vollständige Übersetzung, Zeitstatus, alle Pflichtinformationen, Schweregrad, Audioformat und vollständige Wiedergabe bis zum Ende (keine vorzeitige Unterbrechung), Verständlichkeit und Aussprache getrennt auf 1–5, Zeit vom Aufnahmeende bis zum ersten hörbaren Audio (inklusive STT, Terra, Download und TTS), technische Teilzeiten und etwaige Nutzerentscheidung oder Fehler. Bei Konflikt auf den Review-Hinweis achten, keine widersprüchliche Ausgabe automatisch oder manuell vorspielen. Technischen Report und bei explizitem Opt-in Text-/Audioevidenz nach vorhandener Datenschutzregel sichern. Ein blockierter Turn ist ein QA-Befund, keine erfolgreiche Latenzmessung. Keine zusätzliche Synthese zum Nachmessen.

Abnahmeziele: null kritische/schwere Bedeutungsfehler, sämtliche Pflichtinformationen erhalten, alle Aussprachen und Verständlichkeit mindestens 4/5, 8/8 vollständige MP3-Wiedergaben, kurz Median ≤4 s und P90 ≤6 s, lang Median ≤6 s und P90 ≤9 s. Erfolgsquote und tatsächliche Latenzen für jede Teilgruppe offenlegen. Bei vier Messungen pro Gruppe P90 nach Nearest-Rank als Maximum; keine allgemeine Performancegarantie aus dieser Stichprobe. Technisch blockierte oder manuell korrigierte Turns separat dokumentieren und nicht als regulären Erfolg werten. Unabhängige Sprach-/Hörbewertung und organisatorischer Privacy-Gate bleiben für Release verbindlich.
