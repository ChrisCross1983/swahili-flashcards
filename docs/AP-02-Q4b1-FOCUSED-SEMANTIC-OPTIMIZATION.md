# AP-02.Q4b.1 Focused Semantic Optimization

Kandidat A `de-sw-integrity-a-v1` ist für die Produktaktivierung abgelehnt. Der explorative Lauf `run-P4hSCr` lieferte 87 auswertbare Paare. Die gepaarten Scores waren 95,75 für die Baseline und 96,31 für A. Der Holdout lag bei −0,16 Punkten. Die einzige KI-Bewertung markierte je sechs kritische Fälle. A hatte einen Timeout und kam auf 55.488 Input-Tokens gegenüber 23.161 bei der Baseline. Die geschätzten Kosten für gemessene Antworten lagen bei 0,142 gegenüber 0,078 USD. Die menschliche Sprachabnahme steht aus. Lauf, Referenzen und Bewertung bleiben als historische Vergleichsdaten erhalten.

## Architekturaudit

| Befund | Konsequenz für B |
|---|---|
| Die Baseline wiederholt das Verbot eigener Antworten mit separaten Regeln zu Fragen, Reaktionen, Einleitungen, Erklärungen und Gesprächsfortsetzung. A übernimmt diese Regeln und ergänzt Anforderungen an Vollständigkeit, Natürlichkeit, Rollen und Summary. | B bündelt die Sprechertextgrenze, Vollständigkeit und die Ausgabevorgabe jeweils einmal. |
| Die produktive Baseline verlangt exakten Erhalt der Zahlen und zugleich sinngemäße Übersetzung. Traditionelle Uhrzeitumrechnung braucht semantische Werterhaltung bei anderer Darstellung. A ersetzt „exactly“ bereits durch „by meaning“, behält jedoch einen langen Katalog mit überlappenden Zeitregeln. | B unterscheidet explizite internationale und klar erkennbare traditionelle Uhrzeit, Zeitpunkt, Frist und Dauer. Ungeklärte Konvention oder Tageshälfte bleiben offen. |
| Die Baseline begrenzt Summary bereits auf ein separates Feld. A wiederholt die Trennung und die Vollständigkeit im Zusatz. Zugleich konkurriert die Anweisung, verdichtet zu schreiben, mit dem Erhalt aller Aussagen, wenn beide Zielfelder ineinanderlaufen. | B hält die Vollübersetzung vollständig. Nur das bei Berechtigung vorhandene Summary-Feld wird kondensiert, bei unauflösbarem Konflikt oder fehlender Kernaussage bleibt es null. |
| Natürliche Zielsprache kann eine Wahl von Geschlecht, Wortbedeutung oder Tageshälfte nahelegen. Eine zusätzliche Erläuterung zur Ambiguität kann wiederum wie eine Antwort des Dolmetschers wirken. | B bevorzugt neutrale Formulierungen oder kurze Alternativen, soweit die Mehrdeutigkeit diese verlangt. Der kritische Bedeutungsinhalt hat Vorrang vor Eleganz. |
| Alle 87 historischen Paare mit Verbrauchsdaten zeigen exakt **377 zusätzliche Input-Tokens** für A. Modell, Text, Kontext, Modus, Ausgabeformat und Limits waren je Paar gleich. Der feste Promptzusatz und der einzelne ersetzte Satz erklären den konstanten Aufschlag. | B baut die Anweisungen kompakt aus Richtung, Modus und Summary-Berechtigung auf. Es entstehen keine zusätzlichen Modellaufrufe. |

Der wichtigste beobachtete Fortschritt von A ist `q4-083`: 10:00 und 11:00 mit korrekter Zuordnung der Korrektur. Das KI-Urteil wertete den Fall mit +62,50 Punkten. Bei `q4-070` war die Uhrzeitdarstellung klarer. `q4-062` wechselte dagegen im Auslöser der Anweisung von „wir“ zu „du“. Ohne `q4-083` lag das gepaarte Gesamtdelta bei −0,16 Punkten. Die Ausgaben sind für diesen Lauf beobachtet. Ob die Baseline in `q4-083` einen Zählfehler, eine Kontextverwechslung oder Modellvariation zeigt, bleibt offen. Der wiederholte Fehler in `q4-009` kann mit einer kontextbedingten Lesart von „warten“ zusammenhängen. Die Ursache der neuen Rollenverwechslung und des Timeouts ist aus einem einzelnen Durchlauf nicht ableitbar. Das Modell bleibt GPT-5.6 Terra.

## Priorisierte Fehler und strittige Einstufungen

Die historischen KI-Urteile bleiben unverändert. Das spätere unabhängige Review unterscheidet veränderte Handlungsbedingungen von Verletzungen eines ausdrücklich formulierten Pflichtfakts, deren praktische Schwere vom Kontext abhängt.

| Entwicklungsfall | Beobachtung und Prüffrage |
|---|---|
| `q4-083` | Falsche Uhrzeiten können das Treffen verschieben. Beide Werte, den jeweils genannten Sprecher und die Zuordnung als ursprüngliche Angabe oder Korrektur prüfen. |
| `q4-009` | 09:45 stimmt in beiden Ausgaben. Beide machen daraus mit „bis“ eine Frist. Prüfen, ob der Satz im tansanischen Gebrauch diese Lesart trägt oder einen Zeitpunkt verlangt. Bei einem gemeinten Treffzeitpunkt kann die Relation die Handlung ändern. |
| `q4-062` | „Wir kommen an“ und „du kommst an“ bezeichnen unterschiedliche Auslöser für den Rückruf. Subjekt der Bedingung und Adressat der Anweisung getrennt prüfen. |
| `q4-065` | Beide Ausgaben legen den Termin auf 19 Uhr fest. Eine ungestützte Tageshälfte kann zu einem falschen Termin führen. |
| `q4-067` | Beide wählen das Geldinstitut und verengen dadurch das Ziel. Die abgesicherte Bedeutung hängt vom Gesprächskontext ab. Akzeptable Kürze natürlich formulierter Alternativen unabhängig prüfen. |
| `q4-063`, `q4-066` | Beide Ausgaben ergänzen männliches Geschlecht. Das verletzt die explizite Pflicht zur Offenheit. Die praktische Schwere hängt davon ab, ob die identifizierte Person für die Handlung relevant ist. Natürlichkeit geschlechtsneutraler Formulierungen und den offenen Gegenstandsbezug in `q4-066` getrennt beurteilen. |

## Kandidat B und Prüfbarkeit

`de-sw-integrity-b-v1` ist ausschließlich im Benchmark verfügbar. Er ersetzt dort die Anweisungen auf Basis der produktiven Aufgabenstellung. Kontextgrenze, Modell, Authentifizierung, feste und automatische Sprachrichtung, Text- und strukturierte Ausgabe sowie Summary-Entscheidung und Limits laufen über denselben Gateway. Produktion, STT und TTS verwenden weiter ihre vorhandenen Pfade. B nennt die vier Fehlerklassen als konkrete Anweisungen und enthält keine Fall-IDs oder Referenztexte. Der Runner hält Reservierung, Fail-Fast, Journal und null automatische SDK-Retries bei.

Lokal überprüfbar sind Request-Modus und -Richtung, Schema, Hash, Limits, Anzahl, Ausgangstext-Identität und die Form der Rückgabe. Der vorhandene Uhrzeit-Hinweis erkennt bei dafür markierten Fällen lexikalisch einen erwarteten oder bekannten falschen Wert. Selbst ein Treffer beweist weder richtige Zeitrelation noch die Zuordnung zu einer Person oder einer korrigierten Angabe. Negation, Geld und Namen können an unterschiedlichen Satzteilen stehen, und richtige Varianten können Wörter oder Zahlenformat wechseln. Ein universeller semantischer Validator wäre dafür unzuverlässig. Es gibt keine nachträgliche Ersetzung, automatische Korrektur oder Zusatzanfrage. Die verbleibende Semantik gehört in die Blindbewertung.

## Entwicklungsplan

Der unveränderte Korpus `q4-text-corpus-v1` hat SHA-256 `842a0ea21cf54c931f89445f259d32aba0529d5b39e017655d1fbf92beded391`. Der feste Ausschnitt umfasst 16 Entwicklungsfälle, davon 7 Deutsch → Kiswahili und 9 Kiswahili → Deutsch. B sendet später nach gesonderter Freigabe je Fall genau eine Anfrage.

| Fallgruppe | IDs und Funktion |
|---|---|
| Priorisierte Befunde | `009`, `062`, `063`, `065`, `066`, `067`, `083` prüfen Zeitrelation, Rollen, Ambiguität und die doppelte Uhrzeitkorrektur. |
| Zeitkontrollen | `002` traditioneller Termin, `010` internationale 24-Stunden-Angabe und neutrale Wortwahl, `013` eindeutiger Vormittag in Gegenrichtung, `014` Dauer vor dem Rückruf. |
| Geld und Negation | `017` Obergrenze und Tansania-Schilling, `018` gezahlter Betrag und Wechselgeld, `033` fehlende Verpflichtung statt Verbot. |
| Lange Anweisungen | `055` Auto-Richtung mit Zeit, bedingtem Kauf, Ausschluss und Empfängerwechsel, `058` feste Gegenrichtung mit Reihenfolge und Zahlung sowie dem historischen Timeout von A. |

Der Runner prüft den historischen Modell- und Korpusstand, die Prompt-Hashes pro Fall und den Fingerprint der importierten Ein-Reviewer-Bewertung. Der Plan zeigt für die Auswahl historische Baseline- und A-Scores, technische Ergebnisse und fehlende Messwerte pro Fall. Bei `q4-058` liegt ausschließlich der Baseline-Qualitätsscore vor. Eine spätere Blindprüfung der ausgewählten vorhandenen Übersetzungen und der B-Ausgaben mit derselben Rubrik und denselben Personen verbessert die Vergleichbarkeit. Die Antworten werden zu verschiedenen Zeitpunkten erzeugt. Ein Befund in diesem gezielt schwierigen Ausschnitt ersetzt daher keine neue kontrollierte Paarmessung. Der bisherige Holdout steuert weder B noch seine Entwicklungsfälle.

Der Offline-Plan schätzt **4.975–7.867 Input-Tokens** und **318–1.076 Output-Tokens** für B. Mit demselben Byte- und Schema-Schätzer ergeben sich für A **12.765–18.253** und für die Baseline **5.367–8.392 Input-Tokens**. Das entspricht für B rund **57–61 % weniger** geschätzten Input-Tokens als bei A. Der Schätzer ist grob. Der tatsächliche B-Verbrauch, das Cache-Verhalten, die Latenz und die Qualität sind offen. Der Plan ergibt **0,014–0,029 USD** zum Standardtarif, die konservative Reservierung beträgt **0,468 USD** bei einem lokalen Planbudget von **0,50 USD**. Die Preise je Million Tokens sind 2,00 USD Input, 12,00 USD Output und 0,20 USD Cache-Reads. Für die Reservierung wird mit 2,50 USD Input inklusive maximalem Cache-Schreibaufschlag gerechnet. [Offizielle Modellpreise](https://developers.openai.com/api/docs/models/gpt-5.6-terra#pricing)

```sh
OPENAI_API_KEY= npm run benchmark:translator:text -- \
  --focused-development --requests 16 \
  --historical-run .translator-text-benchmark/run-P4hSCr \
  --reference-review .translator-text-benchmark/q4b-reference-review.json \
  --budget-usd 0.50 --input-usd-per-million 2 \
  --output-usd-per-million 12 --reserve-input-usd-per-million 2.50
```

Der Dry-Run prüft sechs Request-Formate über den tatsächlichen SDK-Serializer mit lokaler HTTP-Simulation. Er meldet 16 geplante Anfragen, null Provideranfragen und null ausgewählte Holdout-Fälle.

Offline bestanden 1.450 Vitest-Tests, TypeScript und ESLint für die geänderten Module. Die lokale Browserregression mit gemockten Providern bestand alle 12 Fälle in Chromium und WebKit. Der unveränderte Baseline/A-Plan liefert weiterhin 88 Paare und 176 geplante Anfragen. Eine fokussierte Holdout-Anforderung wurde abgewiesen. Diese Ergebnisse bestätigen Planung, Schnittstellen und Regressionen. Die Übersetzungsqualität von B bleibt zu messen.

## Kriterien für den nächsten Entscheid

Im Entwicklungsvergleich zuerst die sieben priorisierten Fälle und alle Kontrollen einzeln prüfen. B soll die Zeitkorrektur aus `q4-083` erhalten, Rollen und Zeitrelationen sichern, offene Lesarten bewahren und keine neuen kritischen Fehler bei den Kontrollfällen einführen. Input- und Output-Tokens, P90 und Timeouts nach Sprachrichtung und Modus erfassen. Dieser Schritt dient der Auswahl einer Fassung für die unabhängige Bestätigung.

Vor einer Freigabe einen neuen, vor dem Lauf unabhängig zusammengestellten und sprachlich bestätigten Korpus einfrieren und B frisch gegen die Baseline mit gleichen Eingaben, Modell und Kontext paaren. Beide Richtungen, kurze und lange Eingaben, kritische Zeitangaben, Personenzuordnung, Ambiguität, Geld, Negation und Anweisungsfolgen abdecken. Die [bestehenden Abnahmekriterien](AP-02-Q4b-CONTROLLED-COMPARISON.md#verbindliche-abnahmekriterien) gelten weiter. Dazu gehören zwei unabhängige menschliche Blindbewertungen, vollständige technische und sprachliche Abdeckung, null kritische oder schwere Kandidatenfehler, kein regressiver Pflichtfakt, im unabhängigen Holdout mindestens +2,0 Punkte gepaart, je Split und Richtung mindestens 0,0 und ein P90 je Split von höchstens Baseline-P90 × 1,25 + 250 ms. Die fokussierte Stichprobe lässt sich über den regulären Release-Scorer nicht als Freigabelauf bewerten.

## Abschlussauswertung des Entwicklungslaufs

Der private Zuordnungsschlüssel verbindet das externe Paket mit den historischen Ausgaben aus `run-P4hSCr` und den 16 neuen Antworten aus `run-8k3gcX`. Alle 47 Bewertungsobjekte stimmen mit der Vorlage und den Regeln des Benchmark-Runners überein. Die ältere Bewertung bleibt erhalten. Die vorliegende Auswertung verwendet ausschließlich die neue, gemeinsame KI-Einzelbewertung aller verblindeten Ausgaben. Sie ist explorativ und erfüllt weder die unabhängige menschliche Sprachabnahme noch das Design eines frischen kontrollierten Paarlaufs.

| Vergleich | Baseline | A | B |
|---|---:|---:|---:|
| Score, 16 gemeinsame Fälle Baseline/B | 83,98 | — | 86,09 |
| Kritische Fallurteile, 16 gemeinsame Fälle Baseline/B | 6 | — | 4 |
| Pflichtfakten korrekt / kritisch / unklar, 16 gemeinsame Fälle Baseline/B | 32 / 9 / 0 | — | 35 / 4 / 2 |
| Score, 15 vollständige Dreiergruppen | 82,92 | 84,42 | 85,17 |
| Kritische Fallurteile, 15 Dreiergruppen | 6 | 6 | 4 |
| Pflichtfakten korrekt / kritisch / unklar, 15 Dreiergruppen | 28 / 9 / 0 | 29 / 8 / 0 | 31 / 4 / 2 |
| Natürlichkeit, 15 Dreiergruppen, 0–4 | 3,93 | 3,93 | 3,80 |
| Regionaler Sprachgebrauch, 15 Dreiergruppen, 0–4 | 3,27 | 3,53 | 3,40 |
| Deutsch → Kiswahili, 6 vollständige Dreiergruppen | 82,71 | 82,71 | 74,58 |
| Kiswahili → Deutsch, 9 vollständige Dreiergruppen | 83,06 | 85,56 | 92,22 |
| Median / P90, 15 vollständige Dreiergruppen | 1,79 / 3,30 s | 1,59 / 2,42 s | 1,64 / 3,81 s |
| Input- / Output-Tokens, 15 vollständige Dreiergruppen | 4.134 / 517 | 9.789 / 536 | 4.206 / 543 |
| Geschätzte USD, 15 vollständige Dreiergruppen | 0,01447 | 0,02601 | 0,01493 |

Im 16er-Vergleich verbessert B drei Fälle, verschlechtert drei und lässt zehn beim gleichen Score. Ohne `q4-083` beträgt das Delta −1,92 Punkte. Mit allen 16 Paaren liegt Deutsch → Kiswahili bei −6,96 und Kiswahili → Deutsch bei +9,17 Punkten. Auf den 15 vollständigen Fällen spart B gegenüber A rund 57 % Input-Tokens und 43 % geschätzte Kosten. Gegenüber der Baseline liegen die geschätzten Kosten rund 3 % höher. B hat den höchsten beobachteten P90 der drei Varianten. Die Schätzung beruht auf den erfassten Tokens. Die Providerabrechnung wurde nicht abgeglichen. Der historische A-Timeout bei `q4-058` ist aus der Dreiermessung ausgeschlossen.

- **Verbessert:** `q4-083` (+62,50) erhält 10:00 und 11:00 mit Sprecherzuordnung. `q4-009` (+31,25) erhält 09:45 als Zeitpunkt. `q4-063` (+23,75) lässt das Geschlecht offen. Die Schrägstrichform klingt laut Bewertung in gesprochener Sprache weniger natürlich.
- **Verschlechtert:** `q4-062` (−35,00) macht aus gemeinsamem Ankommen das Ankommen des Adressaten. Das ist kritisch gegenüber der Baseline und trat bereits bei A auf. `q4-033` (−30,00) lässt offen, ob fehlende Verpflichtung oder ein Verbot gemeint ist. Die Bewertung markiert den Fall als schwer und beide Pflichtfakten als unklar. `q4-065` (−18,75) bleibt kritisch: Die Tageshälfte bleibt offen, doch „saa saba“ ohne Kennzeichnung der internationalen Konvention sichert den Zielwert sieben Uhr nicht ab.
- **Weiter kritisch:** `q4-066` legt das Geschlecht fest, `q4-067` entscheidet sich unbelegt für das Geldinstitut. In `q4-065` bewertet der Reviewer die vorhandenen Pflichtfakten zur offenen Tageshälfte als korrekt und den Fall insgesamt als kritisch. Der Zeitwert muss in einem zukünftigen, unabhängigen Korpus selbst als Pflichtfakt erfasst werden. Die eingefrorene Bewertung bleibt bestehen.
- **Übergänge der 41 Pflichtfakten im 16er-Vergleich:** 29 bleiben korrekt, 6 werden korrigiert, 3 bleiben kritisch, 1 wird neu kritisch und 2 werden unklar.

### Entscheidung und Risiken vor AP-02.Q5

Die Baseline bleibt im Produkt. B lohnt sich als fokussierter Entwicklungskandidat, weil die Korrektur mehrerer Bedeutungsfehler bei ungefähr vergleichbaren Kosten zur Baseline gelang. Die neue kritische Rollenverwechslung, die Modalitätsregression und der Rückgang Deutsch → Kiswahili verhindern eine Freigabeempfehlung. Die unveränderten Kriterien erfordern einen neuen unabhängigen Bestätigungskorpus und zwei unabhängige menschliche Blindbewertungen.

Vor integrierten TTS-Qualitätsaussagen müssen eine zweisprachige Prüfung und Regressionsevidence für Zahl und Uhrsystem, Personenzuordnung, Pflicht gegenüber Verbot, Mehrdeutigkeit und Warnungen vorliegen. Prüfe natürlich sprechbare geschlechtsneutrale Formen mit tansanischem Sprachkontext. Bei AP-02.Q5 können Aussprache, Betonung und Vollständigkeit des Audios anhand unabhängig bestätigter, identischer Zieltexte untersucht werden. Übersetzungsfehler und Wiedergabefehler sind dabei getrennt zu protokollieren. Vor der integrierten Abnahme außerdem lange Turns und P90 erneut prüfen, da der kleine historische Vergleich keine stabile Latenzaussage trägt.

### Strategischer Q4-Abschluss

Die produktive Übersetzungslogik bleibt bei der Baseline. Kandidat A wird eingestellt. Kandidat B bleibt ein Entwicklungsbefund ohne Produktaktivierung. Richtungsspezifische Prompts sind eine spätere Option, insbesondere angesichts des gegenläufigen Resultats der beiden Sprachrichtungen. Die unabhängige menschliche Sprachabnahme steht aus. Für diesen Q4-Abschluss sind keine weiteren Provider-Aufrufe erforderlich.
