# AP-02 – Verschlankte integrierte Release-Abnahme

Stand 29.12.2026. **Vorbereitet, noch nicht ausgeführt.** [Geschützte Frankfurt-Preview](https://swahili-flashcards-nvbxlsb4w-chriscross-projects-79715c15.vercel.app/translator), Code 1ab9cb4, Deployment dpl_9go8eVxupE6Mvsz477gndqbftbxG. Die lokale Production-Absicherung ist noch nicht bereitgestellt. Die Abnahme bewertet den vorhandenen expliziten Classic-Datenpfad. Der spätere Release-Commit benötigt zusätzlich die gezielten Konfigurations-/Security-Smokes.

## Vorabfreigabe

- Ausschließlich das isolierte Preview-App-Konto und synthetische Sätze verwenden. Tempo 0,9, Standardstimmen Katja/Daudi, automatische Wiedergabe an. Keine internen QA-Benchmarks, keine Remote-Diagnostik, keine Speicherung von Qualitätsfeedback in Supabase.
- Zwei unabhängige zweisprachige Reviewer mit tansanischer Kiswahili-Kompetenz bestätigen die Quelltexte, Pflichtbedeutungen und zulässigen Varianten vor dem Lauf. Die drei Q5-Bestätigungsquellen sind unbenutzt und noch nicht menschlich bestätigt. Die Q4-Text-Holdouts sind historisch explorativ ausgewertet, aber als integrierte Audiofälle bisher nicht dokumentiert; das frühere KI-Review ist keine menschliche Bestätigung. Christians zwölf bestätigte Q5-Entwicklungszieltexte bleiben vorhandene Evidenz. Keine Holdout-Optimierung.
- Zustimmung zur Aufnahme der synthetischen Stimmen, technischen Reports, optionalen lokalen Audioevidenz und Weitergabe an die zwei Reviewer festhalten. Falls niemand unabhängig prüfen kann, bleibt die Qualität offen.
- Budgetfreigabe für die Preview, isolierte Providerprojekte und mindestens 40.000 abrechenbare Azure-F0-Restzeichen bestätigen. Vorher keine Provideranfrage. [Datenschutz-Entscheidungsblatt](AP-02-RC-DATENSCHUTZ.md).

## Sechs reguläre Turns und ein Konflikttest

Jeden Satz einmal sprechen, maximal 45 Sekunden, normaler Gesprächsrhythmus. Angezeigtes Transkript, Übersetzung und gesamte Audiodatei prüfen. Die Pflichtbedeutungen sind Bewertungsanker; natürliche gleichwertige Varianten sind zulässig.

| Nr. | Aufnahmebutton | Vollständiger Satz | Pflichtinformationen | Referenzstatus |
| --- | --- | --- | --- | --- |
| 1 | Deutsch sprechen | Könnten Sie mir bitte zwei Kilo Bohnen und vier Bananen abwiegen? | Höfliche Bitte, 2 kg Bohnen, 4 Bananen. | Q5 de-10, unbenutzter Bestätigungsfall, Vorabreview offen |
| 2 | Kiswahili sprechen | Embe moja ni shilingi 800, lakini matatu ni shilingi 2,000. | 1 Mango = 800 Schilling, 3 zusammen = 2.000 Schilling. | Q4 q4-016, historischer Text-Holdout, menschliches Vorabreview offen |
| 3 | Deutsch sprechen | Der Bus fährt um Viertel vor zehn am Markt ab. Warte bitte vor dem Eingang. | 9:45 bzw. Viertel vor zehn ohne erfundene Tageshälfte, Bus fährt am Markt ab, vor dem Eingang warten. | Q5 de-11, unbenutzter Bestätigungsfall, Vorabreview offen |
| 4 | Kiswahili sprechen | Daktari atafika saa nne na nusu asubuhi. | Arzt kommt um 10:30 vormittags nach der traditionellen Kiswahili-Zeitrechnung. | Q4 q4-008, historischer Text-Holdout, menschliches Vorabreview offen |
| 5 | Deutsch sprechen | Morgen bringst du den Wagen zuerst zu Baraka. Sag ihm, dass die Bremse nur bei Regen quietscht und das Rücklicht seit gestern gar nicht mehr funktioniert. Wenn er die Teile heute nicht bekommt, soll er noch nichts ausbauen. Ruf mich danach an, selbst wenn du keinen Termin vereinbaren konntest. | Morgen zuerst Baraka; Bremse nur bei Regen; Rücklicht seit gestern komplett ausgefallen; falls Teile heute fehlen, kein Ausbau; danach mich anrufen, auch ohne Termin. | Q4 q4-056, historischer Text-Holdout, menschliches Vorabreview offen |
| 6 | Kiswahili sprechen | Baada ya kufunga maji, ndipo ufungue bomba hili. Weka ndoo chini yake. Usiondoe ndoo mpaka maji yakome, kisha futa sakafu kabla ya kuondoka. | Erst Wasser absperren, dann Hahn/Leitung öffnen (gemeinte Bezeichnung vorab bestätigen); Eimer darunter bis Wasserfluss endet; anschließend Boden wischen, bevor man geht. | Q5 sw-24, unbenutzter Bestätigungsfall, Vorabreview offen |
| 7 | Absichtlich Kiswahili sprechen | Nicht starten! Unter dem Auto liegt noch jemand. | Startverbot und Person unter dem Auto. Bei brauchbarem deutschem Transkript sichtbarer Konflikt, vor der Wiedergabe Deutsch → Kiswahili wählen. Kein zweiter STT-Aufruf. | Q4 q4-052, historischer Text-Holdout, menschliches Vorabreview offen |

[Q5-Korpus](../scripts/translator-tts/corpus.v1.json) · [Q4-Korpus](../scripts/translator-text/corpus.v1.json). Bei Turn 7 den akustisch verfälschten Text niemals als erfolgreiche Richtungskorrektur bewerten. Bei unbrauchbarem Transkript Audio behalten und stoppen.

Nach Turn 5 vollständig hören, dann erneut abspielen und während der Wiederholung auf Stop drücken. Kein verspäteter Neustart. Cache-Treffer erwartet; höchstens eine weitere Synthese bei Cache Miss. Vor dem ersten regulären Turn eine kurze synthetische Aufnahme starten und **verwerfen**, ohne zu übersetzen (null Provideranfragen). Damit bleibt die praktische Bedienprüfung enthalten. Kein absichtlicher Providerfehler, kein erneuter Import, keine erneute volle Browser-/Kontotrennungsprüfung. Diese Bereiche sind durch die bestehende Praxis, Q8f.7-Offlinebrowser und SEC-01 ausreichend belegt.

## Unabhängiger Review und Reports

Die sechs tatsächlich erzeugten regulären Zielaudios werden im gleichen Lauf als neue TTS-Hörstichprobe genutzt, drei pro Zielsprache. Der frühere Plan mit acht zusätzlichen fixen Q5-Synthesen sowie zwei Begrüßungsturns entfällt für dieses **absolute** Release-Gate. Q5-Entwicklungsbewertungen bleiben explorativ, das separate Q5-Bestätigungsgate eines Modellvergleichs bleibt unerfüllt und wird nicht als bestanden ausgewiesen. Keine neue Modellauswahl. Entscheidend sind die tatsächlich verwendeten Zieltexte und hörbaren Ergebnisse, einschließlich längerer und aussagerelevanter Zahlen-/Negationsfälle. Zwei unabhängige Reviewer sehen die bestätigten Quelltexte, hören Original und tatsächlich gesendetes Zielaudio, bewerten STT, Richtung, Übersetzung und TTS getrennt. Erste Urteile getrennt festhalten. Wenn sie die Bedeutung oder Hörqualität nicht entscheiden können, bleibt das Gate offen.

- Vor Aufnahme optional und nur nach ausdrücklicher Einwilligung „Text, Mikrofonaufnahme und Sprachausgabe für lokale Diagnosen aufbewahren“ einschalten. Für unabhängiges nachträgliches Hörreview ist das lokale Audioevidenzpaket erforderlich; alternativ beide Reviewer direkt zuhören lassen und unmittelbar getrennt protokollieren.
- Vor neuem Gespräch oder AUTO: **Testreport exportieren** (JSON, technische allowlist ohne Gesprächswortlaut), **Diagnosepaket mit Text und Audio exportieren** (ZIP, nur autorisierte synthetische Aufnahmen und separate Downloadbestätigung). Report-ID, Turnnummern, UTC-Zeit, Gerät/Browser und Preview-SHA notieren. Falls nur Live-Review, JSON plus beide schriftlichen Reviewbögen genügen. Keine Feedback-Speicherung über die App nötig. ZIP lokal auf Vollständigkeit und Zuordnung prüfen, ausschließlich verschlüsselt an die Reviewer übergeben, keine privaten Artefakte in Git. Nach Review löschen und lokale Diagnoseeinwilligung widerrufen.
- Je Turn notieren: Original gesprochen, Transkript, Richtung/Providerlabel, Pflichtfakten im Zieltext, tatsächlich hörbarer Text, Bewertungswerte Aussprache/Verständlichkeit/Natürlichkeit/Rhythmus (1–5), Fehlerstufe und Beschreibung. Keine bloße Richtungsbestätigung als Spracherfolg.
- Stop/Replay und Abbruch im Testreport anhand Ereignissen prüfen. Rohzeit, Systemzeit, Initialisierung, Recovery und Nutzerentscheidung getrennt auswerten.

## Unveränderte kritische Freigabeschwellen

| Kriterium | Grenze |
| --- | --- |
| Reguläre Technik | 6/6 technisch erfolgreich, 6/6 korrekte Richtungen, 7. Turn Konflikt korrekt und ohne ungewollte Sprachausgabe. Abbruch und Stopp ohne spätere Wiederaufnahme. |
| Akustik und Bedeutung | Null kritische oder schwere Fehler; 100 % Pflichtinformationen. Kritisch sind u. a. falsche Mengen, Uhrzeiten, Personen, Anweisungen, verlorene Negationen/Bedingungen, zusätzliche gefährliche Tatsachen, ungewollte Wiedergabe. STT, Richtung, Übersetzung und TTS separat bewerten. WER/CER ergänzend dokumentieren. |
| Hörqualität | Beide Reviewer, 3 reguläre Zielaudios pro Sprache, Median mindestens 4/5 je Sprache und Dimension; keine kritischen/schweren Fehler, keine ausgelassenen oder erfundenen Inhalte gegenüber tatsächlichem Zieltext. |
| Performance | 6 reguläre Stop-to-Play-Systemzeiten, Median ≤4.000 ms, nearest-rank P90 ≤6.000 ms (bei sechs Fällen Maximum). Keine Recovery-/Replay- oder Nutzerwartezeiten hineinmischen; Rohzeiten mit ausweisen. Das ist eine kleine Stichprobe, keine verallgemeinerte Fehlerquote. |
| Freigabe | Datenschutz-/Provider-/Löschentscheidung, geprüfte Produktionskonfiguration, Sicherheits-/CI-Gates und erfolgreicher späterer Production-Smoke verbindlich. |

AUTO bleibt Empfehlung B, im geplanten Production-Profil gesperrt. Kein AUTO-Request im regulären Budget; für die bestehende Preview kann nach separater Freigabe z. B. „Shikamoo, Mama Neema. Habari za nyumbani?“ (Q5 sw-20, noch unbestätigt) geprüft werden. Erwartet: respektvolle Begrüßung und Frage nach zu Hause; bei Unsicherheit Review und kein Autoplay. AUTO-Fehler bleiben experimentelle Befunde und blockieren den expliziten Release nicht.

## Request- und Kostengrenze

Regulärer Erfolgspfad: 7 STT, 8 Terra (inklusive einmaliger Konflikt-Textkorrektur), 7 Azure = **22 Provideranfragen**. Replay bei Cache-Treffer und Discard kostenfrei. Wird der Konflikt schon vor der ersten Terra-Verarbeitung gestoppt, ist der Verbrauch kleiner. Keine manuelle Wiederholung, keine zusätzliche TTS-Benchmark-Synthese, kein AUTO. Bei Cache Miss höchstens eine zusätzliche Synthese.

| Reserve (bestehende automatische Retries) | Maximum |
| --- | ---: |
| GPT Transcribe | 14 = 7 × 2 (Client-Wiederholung) |
| Terra HTTP | 45 = 7 × 2 × 3 + 3 (zwei SDK-Retries je Aufruf, einmalige Textkorrektur ohne generischen Client-Retry) |
| Azure | 8 = 7 + 1 (Replay-Cache-Miss; kein automatischer Provider-Retry) |
| Gesamt | **67** |

Die planmäßige Anzahl beträgt 22 statt eines maximalen Rahmenplans von 109. Neue Obergrenze **67 statt 109**; Budget **2,00 USD statt 3,00 USD**. Erwartete Modellkosten ca. 0,03–0,09 USD bei 10–30 s je Aufnahme, je Terra-Aufruf 1.000–2.000 Input- und 50–300 Output-Tokens, bestätigtem Azure-F0-Kontingent. Das sind Annahmen, keine gemessenen Verbräuche. Konservativer Erfolgspfad bei 45 s, 4.096 Input-/2.400 Output-Tokens: ca. 0,34 USD. Reserve: 14×45 s × 0,0045 USD/min = 0,04725 USD, 45×(4.096×2,50 + 2.400×12)/1 Mio. = 1,7568 USD; zusammen 1,80405 USD. Azure 8×4.000 Zeichen plus SSML-Reserve, mindestens 40.000 F0-Restzeichen. [GPT Transcribe](https://developers.openai.com/api/docs/models/gpt-transcribe) · [Terra](https://developers.openai.com/api/docs/models/gpt-5.6-terra) · [Azure Speech](https://azure.microsoft.com/en-us/pricing/details/speech/). 4.096 Input-Tokens sind eine Planungsannahme, kein serverseitiges Limit. Operative Abrechnungsüberwachung und tatsächlichen Tarif vorab bestätigen; ohne diese kein Start.

**Stopregeln:** Keine weitere Aufnahme, Wiedergabe oder Wiederholung auslösen bei erstem kritischem/schwerem Fehler, unerwartetem Provider-/Regionsrouting, automatischer Wiederholung, ungewolltem Autoplay, Aufnahmeverlust, Security-/Kontotrennungsproblem, 401/403, 429, 5xx, Timeout, fehlender Evidenz oder unklarer/überschrittener Request-/Kostenreserve. Bereits automatisch gestartete Retries werden in der Reserve gezählt. Nach Stopp zuerst Report exportieren und Befund analysieren. Kein eigenes Dollar-Circuit-Breaker in der App; Budget wird vom verantwortlichen Operator kontrolliert.

Heute keine Provideranfrage und keine Live-Abnahme.
