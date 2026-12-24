# AP-02.Q4b Kontrollierter Übersetzungsvergleich

Status am 23.12.2026. Technische Q4a-Abnahme abgeschlossen. Der vollständige Q4b-Dry-Run ist bestanden. Vor der kostenpflichtigen Ausführung stehen die unten aufgeführten Referenzentscheidungen und die gesonderte Kostenfreigabe aus.

## Eingefrorener Vergleich

[Korpus `q4-text-corpus-v1`](../scripts/translator-text/corpus.v1.json), SHA-256 über die unveränderten UTF-8-Dateibytes:

```text
842a0ea21cf54c931f89445f259d32aba0529d5b39e017655d1fbf92beded391
```

| Split | Deutsch → Kiswahili | Kiswahili → Deutsch | Paare | Requests |
|---|---:|---:|---:|---:|
| Entwicklung | 29 | 35 | 64 | 128 |
| Holdout | 9 | 15 | 24 | 48 |
| Gesamt | 38 | 50 | 88 | 176 |

Baseline ist die Übersetzungslogik von `dcc1cc6`, Kandidat ist `de-sw-integrity-a-v1`. Beide verwenden `gpt-5.6-terra` über dasselbe Responses-Gateway und erhalten pro Paar denselben Ausgangstext, dieselbe feste oder automatische Richtung, dieselbe Essence-Entscheidung, dasselbe Format und dieselben Tokenlimits. Der Kontext besteht jeweils aus dem aktuellen Turn. Die Startreihenfolge wechselt pro Paar. Die Requests laufen seriell mit `reasoning.effort: none`, `store: false` und einem Versuch pro Arm. Die Promptvariante ist der experimentelle Unterschied.

Künftiges Prompt-Tuning verwendet ausschließlich den Entwicklungssplit. Die Holdout-Liste und die offenen Holdout-Referenzen gehen an unabhängige Sprachprüfer, die die Promptvarianten nicht bearbeiten. Die beiden Personen, die die Ausgaben bewerten, erhalten die Armzuordnung erst nach Festschreiben und gegebenenfalls Adjudikation ihrer Bewertungen. Wer Holdout-Ausgaben oder fallbezogene Holdout-Ergebnisse für Änderungen nutzt, braucht für die nächste Abnahme einen neuen unabhängigen Holdout. Die Fälle stammen aus derselben Q4a-Umsetzung wie der Kandidat. Die Trennung schützt vor weiterem Tuning anhand der Holdout-Fälle. Sie begründet keine unabhängige Korpuserstellung.

## Offene Referenzen zur gezielten Prüfung

Eine mit dem Sprachgebrauch in Tansania vertraute, zweisprachige Person entscheidet vor dem Lauf für jede Zeile, welche Bedeutung verbindlich ist und welche natürlichen Varianten zulässig sind. Ein Satz je ID genügt. Ist die Fallbedeutung klar, brauchen die übrigen 72 Referenzen kein zusätzliches manuelles Vorabreview. Die zwei späteren Blindbewertungen beziehen sich auf die erzeugten Übersetzungen aller Fälle.

| ID | Ausdruck | Offene Entscheidung |
|---|---|---|
| **Entwicklung** | | |
| q4-005 | `saa moja jioni` | 19:00 ergibt sich aus der traditionellen Zählung. Bestätigen, ob die Tagesangabe im intendierten Arusha-Gebrauch eindeutig ist und welche Abendform akzeptiert wird. |
| q4-046 | `ufungue bomba hili` | Kommt je nach Situation Hahn, Ventil oder Leitung infrage? Zulässige Gerätebezeichnung bestätigen. Die Reihenfolge Wasser abstellen, dann öffnen ist verbindlich. |
| q4-061 | „Danke für die Arbeit“ → `Pole na kazi` | Ausdrücklichen Dank von Anerkennung für die Mühe abgrenzen. Prüfen, wann `Asante kwa kazi` und wann die idiomatische Form denselben Sprechakt erhalten. |
| q4-062 | `stendi` | Busbahnhof, Haltestelle oder allgemeiner Verkehrshalteplatz. Entscheiden, wie konkret die Zielversion ohne weiteren Kontext sein darf. |
| q4-063 | `Anasema poa, atafika baadaye` | Lesart von `poa` und natürliche deutsche Form bei offenem Geschlecht festlegen. Das zweimalige „er“ der Referenz legt ein Geschlecht nahe. |
| q4-065 | „Wir treffen uns um sieben“ | `saa moja` erhält bei traditioneller Zählung die offene Tageshälfte. Prüfen, welche Kiswahili-Fassung auch bei Koexistenz beider Uhrsysteme dieselbe Ambiguität erhält. |
| q4-066 | `Alisema ataleta ile kesho` | Natürliches Deutsch für unbekannte Person und „das da“. Keine Identität, kein Geschlecht und kein Objekt erraten. Klären, ob der Demonstrativcharakter bewertungsrelevant ist. |
| q4-067 | „Leg es bitte zur Bank“ | Eine Sitzbank und ein Geldinstitut bleiben möglich. Klären, ob explizite Alternativen akzeptabel sind und wie „zur“ ohne zusätzliche Ortsannahme wiedergegeben wird. |
| q4-070 | 16:00 → `saa kumi jioni` | 16:00 und „morgen, nicht heute“ sind verbindlich. Die Tagesangabe für 16:00 regional prüfen und eindeutige Varianten wie `16:00` als mögliche Referenz festhalten. |
| q4-074 | „um vier … nein …“ | Die Referenz verliert das gesprochene „vier“. Festlegen, wie der abgebrochene Zeitwert erhalten bleibt, ohne daraus den Termin der korrigierten Bitte zu machen. |
| q4-079 | `Gari halijawaka tangu jana` | Prüfen, ob der Satz einen Defekt impliziert oder lediglich besagt, dass der Wagen seit gestern nicht gestartet ist. Eine Diagnose bleibt offen. |
| **Holdout · nur für die Referenzprüfung** | | |
| q4-004 | `saa tisa alasiri` | 15:00 ist belegt. Die lokale Eindeutigkeit von `alasiri` an der Grenze zu `mchana` für diesen Busfahrplan bestätigen. |
| q4-036 | `Ni nani alifunga bomba?` | Prüfen, ob „Wasserhahn zugedreht“ ohne Kontext zu eng ist und welche neutraleren Varianten dieselbe Wer-Frage erhalten. |
| q4-053 | `Angalia hatua yako` | Prüfen, ob die wörtliche Form in Tansania als Warnung vor einem Fehltritt verständlich ist. Warnung und Loch vor der Tür sind verbindlich. |
| q4-064 | `Tukutane saa nne` | Die Referenz setzt die traditionelle Lesart voraus. Zulässige Wiedergabe bei offener Tageshälfte und möglicher offener Uhrkonvention festlegen. |
| q4-068 | `saa nne` bei ausdrücklich ungeklärter Konvention | „Vier Uhr“ kann wie eine Festlegung wirken. Festlegen, wie die zitierte Zeitangabe und der ausdrückliche Zweifel in natürliches Deutsch übertragen werden. |

Für die Zeitfälle belegen Quellen die parallelen Uhrsysteme sowie Unterschiede bei den Tagesabschnitten. Für `bomba` und `stendi` ist die Grundbedeutung belegt, die konkrete Auslegung bleibt kontextabhängig. Die zuvor markierten Fälle q4-059 (`daladala` als Klein-/Linienbus) und q4-060 (`chenji` als Rückgeld) sind durch die Verwendung im Text und die Quellen ausreichend abgesichert. [Tansanischer Zeitgebrauch](https://www.langmedia.fivecolleges.edu/resources/tanzania/basic-communications/telling-time) · [Zeitangaben im tansanischen Lehrbuch](https://www.tepu.co.tz/images/books/4/book8415php2c0YuF.pdf#page=131) · [TUKI zu bomba](https://swahili-dictionary.com/swahili-english/bomba_bomba) · [TUKI zu stendi](https://swahili-dictionary.com/swahili-english/stendi_stendi) · [Tansanischer Rechnungshof zu Daladala](https://www.nao.go.tz/uploads/Performance_Audit_Report_on_the_Efficiency_of_Urban_Transport_Services_in_Major_Cities.PDF#page=22) · [TUKI zu chenji](https://swahili-dictionary.com/english-swahili/change_change)

Die Entscheidungen kommen in die lokale Datei `.translator-text-benchmark/q4b-reference-review.json`. Das Objekt enthält `corpusHash` mit dem Fingerprint oben, `reviewer` mit einem Kürzel und `notes` mit genau den 16 IDs aus der Tabelle als Schlüsseln und jeweils einer verbindlichen Bewertungsnotiz als Wert. Die Notiz hat bei diesem Fall Vorrang, wenn sie die Beispielreferenz präzisiert. Der Runner prüft die Vollständigkeit und gibt die Notizen mit den Blinddaten aus. In den privaten Laufdaten wird der Hash der Referenzentscheidungen festgehalten. Änderungen an Eingängen oder am Split brauchen eine neue Korpusversion. Ein nach Sichtung der Ergebnisse entdecktes Referenzproblem wird begründet und auf beide Arme gleich angewandt. Es kann die Abnahme bis zur Neubewertung blockieren.

## Verbindliche Abnahmekriterien

1. **Vollständigkeit und Vergleichbarkeit.** 176 technisch abgeschlossene Antworten, alle 88 Paare und zwei abgeschlossene Bewertungen pro Ausgabe. Gemeldetes Ausführungsmodell muss bei allen Antworten gleich sein und zu Terra gehören. Antwort-IDs sind eindeutig. Fehlende Provenienz, fehlende Nutzungsmessung, falsche Richtung, leere oder unvollständige Antworten und Timeouts sperren die Abnahme.
2. **Kritische Pflichtfakten.** Null kritische und null schwere Kandidatenbedeutungsfehler in beiden Splits. Beide Prüfer bestätigen jeden Pflichtfakt des Kandidaten. Jede neu falsche, ausgelassene, erfundene oder materiell unklar gewordene kritische Angabe zu Geld und Währung, Verneinung, Uhrzeit oder wichtiger Anweisung sperrt das Gate fallbezogen. Dazu zählen eine umgekehrte Handlung, eine verlorene Warnung und eine geänderte Reihenfolge in einer Anweisung. Ein hoher Mittelwert hebt solche Fehler nicht auf. Schon ein kritischer Einzelbefund stoppt die Freigabe bis zur dokumentierten Klärung. Die Baseline darf belegte Fehler enthalten.
3. **Messbarer Nutzen.** Der mittlere gepaarte Kandidat-minus-Baseline-Wert auf dem Holdout beträgt mindestens **+2,0 Punkte** auf der Skala 0–100. Zusätzlich ist der Mittelwert in jeder der vier Kombinationen aus Split und Sprachrichtung **≥ 0,0**. Maßgeblich sind jeweils die ungerundeten Werte. Die fünf Dimensionen behalten die Q4a-Gewichte 30/25/20/15/10.
4. **Latenz.** Der Kandidaten-P90 beträgt für jeden Split höchstens `Baseline-P90 × 1,25 + 250 ms`. Der Timeout liegt je Request bei 25.000 ms. Die Latenzschwelle ist eine Vorabentscheidung für diesen seriellen lokalen Vergleich.
5. **Bewertungsunsicherheit.** Beide Reviewer bewerten zuerst unabhängig unter neutralen IDs. Bei unterschiedlichen Verdikten oder offenen Pflichtfakten klären sie den Fall anhand der Quelle und halten ihre Begründung jeweils schriftlich fest. Die ersten Bewertungen bleiben für die Nachvollziehbarkeit erhalten. Der Report zeigt Paarzahl, Verbesserungen, Gleichstände, Verschlechterungen, Spannweite der Score-Differenzen und Paare mit mindestens zwei Skalenpunkten Bewertungsabstand in einer Dimension. Bei 24 Holdout-Paaren, davon 9 und 15 je Richtung, sind Schätzungen empfindlich für Einzelfälle. Selbst bei null kritischen Fehlern in 24 Fällen ergibt ein vereinfachtes Modell unabhängiger Zufallsfälle eine einseitige obere 95-%-Grenze von rund 11,7 %. Der gezielt zusammengestellte Korpus stützt keine verallgemeinerte Fehlerquote. Grenznahe Ergebnisse und große Bewertungsabstände sind vor einer Produktentscheidung gemeinsam zu beurteilen.

`eligibleForReleaseReview` bedeutet erfüllt für die maschinell überprüfbaren Vergleichskriterien. Die eigentliche Produktfreigabe bleibt eine gesonderte Entscheidung.

## Kosten und vollständiger Dry-Run

Der offizielle Standardtarif für `gpt-5.6-terra` beträgt bei der Vorbereitung **2,00 USD Input**, **0,20 USD Cache-Lesezugriff** und **12,00 USD Output** je Million Tokens. Für Cache-Schreibzugriffe nennt die Modellseite das 1,25-Fache des normalen Inputpreises. Die Budgetrechnung verwendet deshalb **2,50 USD je Million reservierter Input-Tokens** und **12,00 USD je Million Output-Tokens** bis zum vollen Limit, ohne Cache-Rabatt. Standard-Endpoint und Standardabrechnung vor Ausführung bestätigen. [Offizielle Modellpreise](https://developers.openai.com/api/docs/models/gpt-5.6-terra#pricing)

| Split | Requests | Erwartete Input-Tokens | Erwartete Output-Tokens | Standardschätzung | Konservative Reservierung |
|---|---:|---:|---:|---:|---:|
| Entwicklung | 128 | 69.233–100.911 | 2.002–6.372 | 0,16–0,28 USD | 3,862445 USD |
| Holdout | 48 | 26.172–38.472 | 696–2.332 | 0,06–0,10 USD | 1,457710 USD |
| Gesamt | 176 | 95.405–139.383 | 2.698–8.704 | 0,22–0,38 USD | 5,320155 USD |

Die Planungsspanne basiert auf UTF-8-Größe der Eingaben, Prompts und Referenzen mit Zuschlägen für Schema und Essence. Sie ist eine grobe Schätzung, keine Anbieterzählung. Bei maximalem Cache-Schreibaufschlag auf die geschätzten Input-Tokens läge das obere Ende bei rund 0,45 USD. Der Runner reserviert konservativ 1.079.742 Input- und 218.400 Output-Tokens. Die lokale Höchstgrenze für den Gesamtlauf ist **6,00 USD**. Pro Paar wird das Kontingent für beide Arme vor der ersten Anfrage reserviert. Eine beobachtete Tokenüberschreitung stoppt den Lauf. Anbieterbeträge und die Abrechnung einer nach Dispatch abgebrochenen Anfrage können erst im dafür vorgesehenen Abrechnungsprojekt festgestellt werden.

```sh
OPENAI_API_KEY= npm run benchmark:translator:text -- \
  --split all --requests 176 --timeout-ms 25000 --budget-usd 6 \
  --input-usd-per-million 2 --output-usd-per-million 12 \
  --reserve-input-usd-per-million 2.50
```

Unter Node 22.24.0 liefert der vollständige Dry-Run `plannedPairs: 88`, `plannedRequests: 176`, `fullHoldout: true`, `providerRequests: 0` und `budgetFits: true`.

## Lokale Vorabprüfung und Live-Befehl

Den Schlüssel des isolierten Benchmark-Projekts als `OPENAI_API_KEY` in der Umgebung setzen. Alternativ liest `--use-env-local` ausschließlich den Schlüssel aus der lokalen `.env.local`, sofern die Shell keinen Schlüssel liefert. Die Option ist für eine Datei mit dem vorgesehenen Benchmark-Schlüssel gedacht. Vor dem Start die Preise erneut abgleichen.

Für die lokale Vorabprüfung im folgenden Befehl `--execute --accept-provider-cost` durch `--preflight` ersetzen. Sie prüft Zugangsdatenformat, lokalen Node- und SDK-Pfad, Plan, Referenzen, Budget und die Request-Varianten über einen internen HTTP-Stub. Die Vorabprüfung sendet null Provideranfragen und bestätigt weder die Gültigkeit des Schlüssels beim Anbieter noch die Modellfreigabe. Der Live-Modus führt dieselbe Prüfung automatisch vor dem ersten Journaleintrag aus.

```sh
npm run benchmark:translator:text -- \
  --split all --requests 176 --timeout-ms 25000 --budget-usd 6 \
  --input-usd-per-million 2 --output-usd-per-million 12 \
  --reserve-input-usd-per-million 2.50 \
  --reference-review .translator-text-benchmark/q4b-reference-review.json \
  --execute --accept-provider-cost
```

Der Runner speichert vor Versand einen exklusiven Versuchseintrag und nach jeder Antwort ein lokales Ergebnis. Bei regulärem Ctrl+C kann der laufende Request bis zum Timeout auslaufen und sein Ergebnis speichern. Zum Fortsetzen denselben Befehl mit `--resume <ausgegebenes Laufverzeichnis>` verwenden. Korpus, Implementierung, Parameter, Review-Datei und reserviertes Budget müssen zum gespeicherten Plan passen. Bereits gespeicherte Antworten werden wiederverwendet. Steht ein Versuch ohne Ergebnis im Journal, blockiert der Runner die Wiederaufnahme wegen unklarer Abrechnung. Timeouts und Providerfehler werden als Ergebnis gespeichert und ohne Retry ausgewertet.

Lokale Vor-Dispatch-Fehler und endgültige HTTP-4xx-Fehler außer 408 stoppen sofort. Zwei gleiche sonstige Fehler (Phase, Kategorie, Status) stoppen den Lauf ebenfalls. Der private Bericht enthält den Abbruchgrund und je Fehler den HTTP-Status, soweit empfangen, sowie den Nachweisstand `not_dispatched`, `unconfirmed` oder `http_response_received`. Ein empfangener HTTP-Fehler belegt eine Antwort, aber keine Tokenabrechnung. Fehlereinträge enthalten ausschließlich bereinigte Angaben. Der gescheiterte historische v2-Lauf bleibt zur Analyse erhalten. Er wird mit der gehärteten Implementierung nicht wiederaufgenommen.

Das private Verzeichnis ist in Git und Vercel ignoriert. Pro Lauf werden Zeitstempel, Korpus-, Implementierungs-, Referenzreview- und Prompt-Hashes, Fall-ID, Arm, Richtung, gemeldetes Modell, Antwort-ID, Laufzeit und Verbrauch protokolliert. Nur `blind-review.json` und `review-template.json` an die Reviewer geben. Die zufällig sortierten UUIDs blenden Arm, Modell, Laufzeit, Verbrauch und Dispatch-Reihenfolge aus. Die Einträge enthalten synthetische Texte und sind auf Blindbewertung der Variante ausgelegt.

```sh
npm run benchmark:translator:text -- \
  --score-run <Laufverzeichnis>/private-run.json \
  --review-one <Bewertung-1.json> --review-two <Bewertung-2.json>
```

Der erzeugte lokale Score-Report hält die Hashes beider Bewertungsdateien fest. Die getrennten Auswertungen nach Richtung, Split und ihrer Kombination bleiben auch bei einem gesperrten Gate sichtbar.
