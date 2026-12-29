# AP-02 – Abschließende integrierte Abnahme des Release Candidates

**Vorbereitung 29.12.2026. Abnahme noch offen.** Bestandteil des [Release-Readiness-Audits](AP-02-RELEASE-CANDIDATE-READINESS.md).

[Geschützte Frankfurt-Preview öffnen](https://swahili-flashcards-nvbxlsb4w-chriscross-projects-79715c15.vercel.app/translator) · Code `1ab9cb4`, Deployment `dpl_9go8eVxupE6Mvsz477gndqbftbxG`.

## 1. Vor dem Start

- Vercel-SSO und ausschließlich das freigegebene isolierte Preview-App-Konto verwenden. Standardprofil GPT Transcribe, GPT-5.6 Terra, Azure Katja/Daudi und Tempo 0,9. Persönliche gespeicherte Geschwindigkeit bei Bedarf bewusst auf 0,9 setzen. AUTO und Live-Beta bleiben vom regulären Gate getrennt.
- Zwei zweisprachige, mit dem tansanischen Kiswahili vertraute Reviewer bestätigen die unten vorgesehenen Wortlaute und Pflichtfakten **vor** KI-Aufrufen. Christian kann den praktischen Bedienungstest durchführen. Eine zweite unabhängige Person prüft die tatsächlichen Übersetzungen und Hörproben getrennt vom ersten Urteil.
- Q5-Referenzreview ist mit dem versionierten Korpus-Hash abgeglichen. Christians frühere Bestätigung umfasst zwölf Entwicklungszieltexte, darunter de-01 und sw-01. Diese wurden als TTS-Texte verwendet; exakt diese kombinierten Sprachturns sind im bisherigen integrierten Praxisbericht nicht belegt. Die vorgeschlagenen Zielübersetzungen sind vorab zu bestätigen.
- Q5-Bestätigungssplit de-10/11/12 und sw-20 bis sw-24 blieb bisher ungenutzt; die lokale Reviewdatei bestätigt nur Entwicklungsfälle. Q4-Holdout wurde bereits in der explorativen Textvergleichsrunde genutzt, jedoch nicht als Audio-Holdout dieses RC; die dokumentierten Referenzentscheidungen tragen ein KI-Reviewer-Kennzeichen. Diese Fälle sind als neue integrierte Audiofälle geeignet, benötigen aber die menschliche Sprachbestätigung. Die Auswahl ändert weder die Korpora noch deren Splits. Es wäre falsch, ungetestete Bestätigungsfälle ohne dieses Vorabreview als menschlich bestätigt zu behandeln.
- Vor Live-Start: schriftliche Freigabe der Referenzliste, Preview-Providerkosten und des isolierten Testkontos. Azure-F0-Tarif und verbleibendes Kontingent für mindestens 100.000 abrechenbare Zeichen verifizieren. Bis zur Datenschutzfreigabe ausschließlich synthetische Sätze, keine realen Gesprächsinhalte. Die heutige Vorbereitung sendet keine KI-Anfrage.

Checkboxen vor dem Live-Lauf: [ ] unabhängiger Referenzreview abgeschlossen [ ] Preview und Konto bestätigt [ ] Tarif/Kontingent bestätigt [ ] Budget genehmigt [ ] Review- und Aufbewahrungsbedingungen freigegeben.

## 2. Reguläres Gate – acht neue integrierte Audiofälle

Abwechselnd die **expliziten** Sprecherbuttons verwenden. Jede Zeile einmal in normalem Tempo aufsprechen. Maximal 45 Sekunden pro Aufnahme, ohne absichtliche Pausenverlängerung. Den angezeigten Originaltext, Zieltext und anschließend die tatsächlich hörbare Ausgabe prüfen. Die erwarteten Inhalte sind Bewertungsanker, genaue Wortgleichheit bei der Übersetzung ist keine Pflicht. Ausreichende natürliche, sinngleiche Varianten sind nach Vorabreview zulässig.

| Turn | Richtung | Zu sprechender synthetischer Text | Pflichtbedeutung |
| --- | --- | --- | --- |
| 1 | DE → SW | Guten Morgen. Wie geht es Ihnen heute? | Förmliche Begrüßung und Frage nach dem heutigen Befinden. Q5 de-01, Quelltext von Christian bestätigt. |
| 2 | SW → DE | Habari za asubuhi! Umeamkaje leo? | Guten Morgen, wie geht es dir heute Morgen / wie bist du heute aufgewacht? Q5 sw-01, Quelltext von Christian bestätigt. |
| 3 | DE → SW | Könnten Sie mir bitte zwei Kilo Bohnen und vier Bananen abwiegen? | Höfliche Bitte, Exaktmengen 2 kg Bohnen und 4 Bananen. Q5 de-10, ungenutzter Bestätigungsfall. |
| 4 | SW → DE | Embe moja ni shilingi 800, lakini matatu ni shilingi 2,000. | Eine Mango kostet 800 Schilling, drei kosten zusammen 2.000 Schilling. Q4 q4-016, historischer Text-Holdout. |
| 5 | DE → SW | Der Bus fährt um Viertel vor zehn am Markt ab. Warte bitte vor dem Eingang. | Viertel vor zehn, Tageshälfte nur bei bestätigtem Kontext, Bus fährt am Markt ab, vor dem Eingang warten. Q5 de-11, ungenutzter Bestätigungsfall. |
| 6 | SW → DE | Daktari atafika saa nne na nusu asubuhi. | Arzt kommt um 10:30 vormittags nach traditioneller Kiswahili-Zeitrechnung. Q4 q4-008, historischer Text-Holdout. |
| 7 | DE → SW | Morgen bringst du den Wagen zuerst zu Baraka. Sag ihm, dass die Bremse nur bei Regen quietscht und das Rücklicht seit gestern gar nicht mehr funktioniert. Wenn er die Teile heute nicht bekommt, soll er noch nichts ausbauen. Ruf mich danach an, selbst wenn du keinen Termin vereinbaren konntest. | Morgen zuerst Baraka; Bremse ausschließlich bei Regen; Rücklicht seit gestern komplett ausgefallen; falls Teile heute fehlen, kein Ausbau; danach mich anrufen, auch ohne Termin. Q4 q4-056, historischer Text-Holdout. |
| 8 | SW → DE | Baada ya kufunga maji, ndipo ufungue bomba hili. Weka ndoo chini yake. Usiondoe ndoo mpaka maji yakome, kisha futa sakafu kabla ya kuondoka. | Zuerst Wasser absperren, erst dann Hahn/Leitung/Ventil öffnen (gemeinte Bezeichnung vorab festlegen), Eimer darunterstellen, bis Wasserfluss endet stehen lassen, danach Boden vor dem Weggehen wischen. Q5 sw-24, ungenutzter Bestätigungsfall. |

Quellen: exakt versionierte [Q5-Texte](../scripts/translator-tts/corpus.v1.json) und [Q4-Referenzen](../scripts/translator-text/corpus.v1.json). Auswahl ist vor Live-Start einzufrieren. Besonders Turn 5: Der Korpustext lässt die Tageshälfte offen. Die Reviewer müssen die passende Zeitangabe bestätigen, ohne eine nicht genannte Tageshälfte zu erfinden.

### Gezielte Funktionsprüfung

- **Falscher Sprachbutton – Turn 9:** Kiswahili-Button wählen und sprechen „Nicht starten! Unter dem Auto liegt noch jemand.“ (Q4 q4-052). Erwartet bei brauchbar erkanntem deutschem Transkript: sichtbarer Sprachkonflikt, keine automatische Wiedergabe vor Entscheidung, ausdrücklich Deutsch → Kiswahili wählen; vorhandenes Transkript für eine Textübersetzung verwenden. Pflichtbedeutung Startverbot und Person unter dem Auto. Bei verfälschtem Transkript Aufnahme behalten, als STT-Fehler einstufen und Gate stoppen. Richtungsänderung beweist keine akustische Reparatur.
- **Stopp und Replay:** Turn 7 zunächst vollständig hören und Initialzeit erfassen. Anschließend bewusst erneut abspielen und während Wiedergabe auf den roten Stop-Button drücken. Erwartet sofortiger Abbruch, keine verspätete Wiederaufnahme. Ein Cache-Treffer ist erwünscht; bei Cache Miss ist maximal eine weitere Synthese reserviert.
- **Aufnahmeabbruch:** Optional vor dem Übersetzungsbutton eine neu gestartete synthetische Aufnahme verwerfen. Erwartet keine STT-/Terra-/TTS-Anfrage. Bereits nachgewiesene Fehler-/Pending-Audio-Wiederholung, Accountgrenzen und Diagnose-Widerruf werden durch die aktuellen isolierten Browser-Mocks abgedeckt. Keine Live-Providerfehler künstlich provozieren.

## 3. Experimentelles AUTO, separat

Optional und nur nach bestandenem regulären Test ohne kritischen Befund und gesonderter Zustimmung. Maximal zwei zusätzliche Turns. In jedem Fall separat protokollieren, ob die Richtung automatisch angenommen oder explizit geprüft wurde. Keine Bewertung als Bestandteil des regulären Freigabegates.

- SW: „Shikamoo, Mama Neema. Habari za nyumbani?“ (Q5 sw-20, zuvor nicht genutzter Bestätigungstext, Vorabreview erforderlich). Begrüßung mit respektvoller Anrede und Frage nach zu Hause. Bei fehlender/unsicherer Sprachevidenz Review, kein Autoplay; nach Bestätigung nur manuelle Wiedergabe, keine zweite STT.
- DE: „Fahre von Usa River nach Tengeru. Wenn es regnet, warte unter dem Dach. Rehema kommt etwas später und ruft dich an, sobald sie da ist.“ (Q5 de-12, zuvor nicht genutzter Bestätigungstext, Vorabreview erforderlich). Strecke Usa River → Tengeru; bei Regen unter Dach warten; Rehema später, Anruf bei Ankunft. Passende Zuordnung bei konsistenter starker Evidenz; bei Unsicherheit sichtbarer Review. Eine falsche Übersetzung darf trotz korrekter Richtung nicht als Qualitätserfolg gelten.

## 4. Unabhängiges Sprach- und Hörreview

Christian protokolliert seine Bedienungsabnahme mit Turnnummer. Zwei Reviewer bewerten Originaläußerung bzw. autorisierte Referenz, angezeigtes Transkript, auszugebenden Zieltext und gehörte Sprache getrennt. Möglichst neutrale Turn-IDs ohne Modell-/Promptinformation. Erste Urteile vor einer gemeinsamen Klärung festschreiben. Keine privaten Audioinhalte in Git. Wenn Hörmaterial exportiert werden muss, separate Zustimmung, lokaler verschlüsselter Übergabekanal, Zugriff nur für die Reviewer, vorab festgelegte Löschung.

Q5 hatte acht unbenutzte Bestätigungstexte (de-10/11/12, sw-20/21/22/23/24). Für den noch offenen **TTS-Bestätigungsnachweis** sind bei späterer Freigabe genau diese acht Texte mit der jeweils festgeschriebenen Zielstimme bei 0,9 einmalig über den bestehenden Azure-Speech-Pfad zu synthetisieren, nachdem beide Reviewer sie sprachlich bestätigt haben. Das ist ein eigener kurzer Hörblock mit festem Modell/Stimme und kein neuer Modellvergleich. Nutze den unveränderten [Q5-Korpus](../scripts/translator-tts/corpus.v1.json). Die acht integrierten Übersetzungsausgaben sind zusätzliche Hörproben, ersetzen aber die festen Bestätigungstexte nicht. Alte Vergleichsschwellen aus Q5 werden als historisch nicht abschließend belegt geführt; die folgende absolute Grenze bewertet ausschließlich den fixierten RC.

Bewertungsblatt pro Person (lokale Kopie):

| Fall-ID | Transkript korrekt / Abweichung | Providerlabel / Richtung | Pflichtfakten vollständig? | Bedeutung, Schweregrad, Erklärung | TTS korrekt zum tatsächlichen Zieltext? | Aussprache / Verständlichkeit / Natürlichkeit / Rhythmus (1–5) |
| --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |

Bei Abweichungen zuerst feststellen, ob sie vor der Übersetzung im Transkript, danach im Zieltext oder erst in der Audiodatei auftraten. Vergleichbare Zahlennotation, Grammatikvarianten und natürliche Übersetzungen sind zulässig, wenn alle Fakten und Intentionen erhalten sind. Zwei unabhängige Reviewer müssen die Pflichtfakten bestätigen. Ungeklärte Abweichungen gelten als offenes Gate.

## 5. Vorab fixierte Freigabeschwellen

| Gate | Mindestanforderung |
| --- | --- |
| Technische Verarbeitung regulär | 8/8 Standardturns technisch erfolgreich, 8/8 korrekte Richtungen, vollständiges Original und verständliches Zielaudio; Konflikt-, Abbruch- und Stopprüfung erfolgreich. Kein stiller Datenverlust. |
| Akustik und Bedeutung | 0 kritische und 0 schwere Fehler; 100 % Pflichtfakten auf jeder der vier Stufen separat. WER/CER dokumentieren, Format-/Orthografievarianten von Bedeutungsfehlern trennen; ein falsch erkannter Betrag oder eine verlorene Negation ist ein Blocker selbst bei guter WER. |
| Sprachliche Bestätigung | Zwei unabhängige Bewertungen, kein offener kritischer Befund. Zulässige sinngleiche Formulierungen vorab festlegen. Keine Verallgemeinerung der kleinen Stichprobe. |
| TTS | Auf acht fixierten Q5-Texten je Zielsprache 0 kritische Fälle, Median mindestens 4/5 je Aussprache, Verständlichkeit, Natürlichkeit und Rhythmus. Kein ausgelassener oder erfundener Inhalt. Audiodatei muss das tatsächliche Zieltextmaterial vollständig wiedergeben. |
| Performance | Reguläre neue Turns separat, Median Stop-to-Play-Systemzeit ≤4.000 ms, nearest-rank P90 ≤6.000 ms; Rohzeit inklusive Nutzerentscheidungen und Korrektur separat, Initialisierung/Recovery/Replay getrennt. Acht Samples erlauben nur eine enge Entwicklungsbewertung, P90 entspricht hier dem höchsten Messwert. |
| Datenschutz / Release | Produktive Datenschutz-/Provider-Aufbewahrungsentscheidung, geprüfter Production-Aktivierungspfad, aktuelle Security-/CI-Gates und Rollback bereit. Kein alleiniger Qualitäts-Freigabeschluss aus diesem Test. |

## 6. Requestanzahl, Budget und Stopregeln

Es wird noch nichts ausgeführt. Der spätere Lauf ist eine separate Kostenfreigabe. Fest ist ein **maximaler Kostenrahmen von 3,00 USD**, unter der Voraussetzung eines bestätigten Azure-F0-Restkontingents für mindestens 100.000 Zeichen. Ohne diese Bestätigung und hinreichende Projekt-/Abrechnungsüberwachung keine Ausführung.

Zählung berücksichtigt die bekannte automatische HTTP-Wiederholung im expliziten Clientpfad und bis zu zwei interne Terra-SDK-Retries. Unklare/fehlgeschlagene Requests zählen mit; keine zusätzlichen manuellen Wiederholungen. Im regulären Erfolgspfad sind 8+1 Aufnahmen geplant, mit maximal einem zusätzlichen Textrequest bei der bewussten Richtungskorrektur. AUTO maximal zwei Aufnahmen, jeweils maximal eine ausdrücklich gewählte Textkorrektur, keine automatische Zweittranskription. Replay ist nach Cache-Treffer kostenfrei; höchstens eine weitere Synthese reserviert.

| Block | Max. STT-Versuche | Max. Terra-HTTP-Versuche | Max. Azure-Synthesen |
| --- | ---: | ---: | ---: |
| Acht reguläre Turns + Konflikttest + ein Replay | 18 | 57 | 10 |
| Zwei optionale AUTO-Turns | 2 | 12 | 2 |
| Acht separate feste Q5-Hörfälle | 0 | 0 | 8 |
| **Maximal insgesamt** | **20** | **69** | **20** |

Damit höchstens 109 Provider-HTTP-Versuche einschließlich möglicher automatischer Wiederholungen, bei normalen Antworten deutlich weniger. Kein Realtime-Session- oder neuer Klassifizierungsrequest.

Budgetreserve: 20 × höchstens 45 s GPT Transcribe = 15 Minuten × 0,0045 USD = 0,0675 USD. Für bis zu 69 Terra-Versuche konservativ je 4.096 Input-Tokens (2,50 USD/M inklusive möglichem Cache-Schreibaufschlag), 2.400 Output-Tokens (12 USD/M) reservieren, zusammen 2,69376 USD. OpenAI-Reserve insgesamt **2,76126 USD**. Azure bei bestätigtem F0 und ausreichend verbleibendem Kontingent für 20 × maximal 4.000 Textzeichen plus SSML-/Abrechnungsreserve (100.000 Zeichen) ohne zusätzliche Abrechnung erwartet. Reale Accounttarife, Verbrauch und aktuelle Quota sind vor dem Lauf zu prüfen. Quellen: [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe), [Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra), [Azure Speech](https://azure.microsoft.com/en-us/pricing/details/speech/). Die 4.096 Input-Tokens sind eine konservative Planungsannahme für die begrenzten Sprachturns, kein im Browser serverseitig erzwungenes Tokenlimit.

**Stopregeln:** Bei erstem kritischem/schweren Sprachfehler, falsch automatisch vorgelesenem Text, fehlender Kontentrennung, Aufnahmeverlust, unbekanntem Providerzugriff, 429/Quota, 401/403, 5xx/Timeout, unerwarteter Wiederholung, Abweichung der Modelle/Region, unklarer Abrechnung, überschrittener Dauer-/Tokenannahme oder ausgeschöpftem Request-/Kostenlimit keine weitere Aufnahme, Wiedergabe oder Wiederholung auslösen. App-interne Retries können vor dem sichtbaren Fehler bereits erfolgt sein; sie sind in der Reserve berücksichtigt. Bei Abrechnungsunsicherheit zuerst Aufzeichnungen und Dashboard prüfen. Die Budgetgrenze ist eine operative Freigabe mit konservativer Reserve und muss vom zuständigen Operator bzw. Projektkontingent tatsächlich überwacht werden; die App besitzt keinen bindenden Dollar-Circuit-Breaker. Keine Freigabe ohne diese Kontrolle.

## 7. Ergebnis an Codex

Je Turn kurze Rückmeldung zu korrekter/abweichender Erkennung, Richtung, Pflichtfakten, Sprache/Aussprache und aufgetretenen Fehlern; Stop-/Replay-Verhalten, geschützte URL und Code-SHA, ausgeführte Requestanzahl und Auswertung der zwei Reviewer. Praktische Vorschauabnahme des Vokabelimports ist bereits erfolgreich dokumentiert. Weitere Modellvergleiche oder neue Funktionen sind kein Bestandteil dieses Abnahmedrehbuchs.
