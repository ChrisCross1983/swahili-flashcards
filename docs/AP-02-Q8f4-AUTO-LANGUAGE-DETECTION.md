# AP-02.Q8f.4 · Automatische Spracherkennung und Import-Audit

**Stand:** 27.12.2026 · **Scope:** Offline-Codeaudit, sechs GPT-Transcribe-Aufrufe auf bereits bestätigten Q8f.2-Aufnahmen und Offline-Audit des Vokabelimports. Keine Azure-, Übersetzungs-, TTS- oder Realtime-Aufrufe; keine Produktänderung.

## Ergebnis in Kürze

Der dokumentierte `gpt-transcribe`-Parameter `languages` nimmt eine Liste erwarteter Eingabesprachen an. `languages: ["de", "sw"]` ist ein Hinweis, keine erzwungene Beschränkung. Diese Kombination war im Classic-Upload noch nicht getestet; Q8f.3 hatte nur `languages: ["sw"]` getestet. Der begrenzte Vergleich verbesserte Kiswahili-WER gegenüber GPT AUTO von 73,9 % auf 26,1 %, ließ aber die traditionelle Uhrzeit unverständlich und die Negationsgrenze unsicher. Alle drei Kiswahili-Antworten meldeten fälschlich `de` als erkannte Sprache. Deutsch fiel von 12,0 % auf 16,0 % WER zurück; beim Ersatzteilsatz wurde `Ersatzteile` zu `Satzteile`. Das reicht nicht für eine verlässliche AUTO-Freigabe.

Empfehlung: **B – AUTO braucht weitere gezielte Optimierung.** Für reale Gesprächswechsel AUTO beibehalten und weiter absichern. Als mögliche spätere UX sprachspezifische Aufnahmebuttons anbieten, die direkt mit Deutsch- beziehungsweise Kiswahili-Richtung starten. Die bestehenden expliziten Richtungen sind auf dieser kleinen Stichprobe zuverlässiger, ersetzen aber keine unabhängige Abnahme. Keine UI- oder Produktänderung in Q8f.4.

## 1. API und Codeaudit

Die aktuelle OpenAI-Dokumentation erlaubt `languages` für `gpt-transcribe`, als Liste erwarteter Eingabesprachen und als Hilfestellung für mehrsprachiges Audio. Für dieses Modell ersetzt die Liste das einzelne Feld `language`; beide sollen nicht zusammen gesendet werden. Die Doku beschreibt den Parameter nicht als harte Decode-Beschränkung. Der Anbieter liefert bei JSON die erkannte Sprache als `languages: [{"code":"…"}]`, oder `languages: []`, wenn keine verlässliche Erkennung möglich ist. [Speech-to-Text-Dokumentation](https://developers.openai.com/api/docs/guides/speech-to-text) · [Transcriptions API](https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create)

| Pfad | Tatsächliches Verhalten im Checkout |
|---|---|
| Classic-Aufnahme/Upload | `createOpenAITranslatorGateway` erhält für explizite DE-/SW-Richtung einen Sprachwert. `gpt-transcribe` sendet dann `languages: [language]`; AUTO sendet keine Liste. Q8f.4 prüfte im Benchmark separat den ungetesteten AUTO-Hint `['de','sw']`, ohne den Produktadapter zu ändern. |
| Classic Audio Rescue / Qualitätsrettung | Läuft weiter durch dasselbe serverseitige Transkriptionsgateway und dessen Policy. Explizite Herkunft kann einen Singleton-Hint liefern; AUTO bleibt unhinted. Die Q8f.4-Benchmark-Requests waren direkte Datei-Transkriptionen und kein Rescue-Durchlauf. |
| Interne Benchmarkroute | Erlaubt kontrollierte Modellwahl, aber verwendet denselben Gatewaypfad. Der neue Q8f.4-Lauf war ein isolierter Skriptlauf mit den bestätigten lokalen Dateien, nicht eine produktive Route. |
| Classic Realtime / Live V1 | Eigener Realtime-Providerpfad `gpt-live-transcribe`. Die Datei-API-Liste `languages` wurde dort nicht ergänzt und ist kein Nachweis für Realtime-Parameterkompatibilität. |
| Live V2 | Sessionkonfiguration nennt `expectedLanguages: ['de','sw']` sowie ein allgemeines DE/SW-Transkriptionsprompt und Kiswahili-Keywords. Das ist eine getrennte Realtime-Konfiguration und nicht derselbe Transcriptions-API-Parameter. |

**Adapterbefund:** `src/lib/translator/server/openai.ts` liest die Antwort derzeit aus einem singularen `response.language`. Bei `gpt-transcribe`-Antworten mit dokumentiertem `response.languages` findet es keinen Wert und fällt für AUTO auf `input.language` zurück, also `null`. Die AUTO-Richtung wird anschließend über die bestehende Textklassifikation/Übersetzungslogik bestimmt. Die Provider-Metadaten werden so nicht für Richtung oder Diagnose normalisiert. Im Q8f.4-Benchmark wurde `languages` erfasst; Produktcode blieb unverändert. Ein nächster Offline-Schritt sollte die Antwortform mit Tests normalisieren und klar zwischen „Hint gesendet“, „Provider-Sprache erkannt“ und „appseitige Richtung bestimmt“ unterscheiden. Eine korrekte Metadatenzuordnung allein belegt keine bessere Transkription.

## 2. Gezielter Vergleich

### Plan und Ausführung

- Sechs identische Q8f.2-Menschaufnahmen: drei Kiswahili, drei Deutsch; SHA-256, Referenztext, mono AAC/48 kHz und Dateien vor Versand kontrolliert.
- Je Datei genau ein `gpt-transcribe`-Request mit `languages: ['de','sw']`; kein Prompt, keine Keywords, kein fallback und keine Retries.
- Nur `Q7B_OPENAI_API_KEY`; lokaler Check bestätigte vorhanden und von `OPENAI_API_KEY` verschieden, ohne Schlüsselwerte auszugeben.
- Dry-Run: 35,136 Sekunden Audio, modellierte Kosten 0,0026352 USD, konservative Reserve 0,027 USD bei 0,03 USD Gesamtlimit, null Provideraufrufe.
- Live: 6/6 technisch erfolgreich, 0 Retries, 38 Sekunden Usage laut Antworten, geschätzte Kosten 0,00285 USD. Keine Übersetzungs- oder TTS-Requests.

### Exakte Transkripte und Vergleich

| ID | Referenz | Q8f.2 GPT AUTO | Q8f.4 AUTO `['de','sw']` | Provider meldet |
|---|---|---|---|---|
| sw01 | `Nipe ndizi nne na maembe mawili, tafadhali.` | `nipe ndisi ne na mambe ma wili tawa tali.` | `nipe ndizi nne na maembe mawili tafadhali.` | `de` |
| sw02 | `Tukutane saa nne asubuhi mbele ya duka.` | `Tokutane sa n asubui mbele ya duka.` | `tokutana sa n asubui mbele ya duka.` | `de` |
| sw03 | `Naomba uniletee chupa tatu za maji kesho, si leo.` | `Na omba unilite, tjupa tatu za maji kesho. Sileo.` | `Naomba uniletee chupa tatu za maji kesho. Sileo.` | `de` |
| de01 | `Ich zahle höchstens 25.000 Schilling für beide Reifen.` | identisch | identisch | `de` |
| de02 | `Achtung, bring mir morgen drei Flaschen Wasser.` | identisch | identisch | `de` |
| de03 | `Wenn die Ersatzteile fehlen, soll der Mechaniker noch nichts ausbauen.` | `Wenn dir Ersatzteile fehlen, sollte Mechaniker noch nichts ausbauen.` | `Wenn dir Satzteile fehlen, sollte Mechaniker noch nichts ausbauen.` | `de` |

| Sprache/Modus | WER | CER | Exakt | Bemerkung |
|---|---:|---:|---:|---|
| SW GPT AUTO Q8f.2 | 73,9 % | 14,2 % | 0/3 | Kritische Zeitangabe und Negationswortgrenze in vorhandener Baseline nicht korrekt. |
| SW GPT AUTO mit bilingualem Hint Q8f.4 | 26,1 % | 5,7 % | 1/3 | sw01 vollständig; sw02 Zeit nicht wiederhergestellt; sw03 `si leo` bleibt `sileo`. |
| SW GPT explizit `['sw']` Q8f.3 | 8,7 % | 0,0 % | 2/3 | Vergleichbare drei Clips; dritter Clip ebenfalls `sileo`. |
| DE GPT AUTO Q8f.2 | 12,0 % | 2,1 % | 2/3 | Referenz- und Q8f.4-Dateien identisch. |
| DE GPT AUTO mit bilingualem Hint Q8f.4 | 16,0 % | 2,8 % | 2/3 | de03 wird gegenüber Baseline weiter entstellt (`Ersatzteile` → `Satzteile`). |
| Alle sechs GPT AUTO Q8f.2 | 41,7 % | 7,2 % | 2/6 | Gepaarte historische Baseline. |
| Alle sechs Q8f.4 | 20,8 % | 4,0 % | 3/6 | Niedrigere aggregierte Edit-Raten, aber ein zusätzlicher deutscher Inhaltsfehler. |

Zahlen- und Mengenhinweise sw01/sw03 bleiben erhalten; im sw02-Transkript fehlen `saa nne` als verständliche Zeitangabe. `si leo` wird weiterhin zu `sileo` verbunden. Beim deutschen de03 bleiben „dir“ und `Satzteile` statt „die Ersatzteile“ eine Bedeutungsverschiebung. WER/CER bilden die Severity nicht ab: ein einzelner Verlust einer Uhrzeit oder eines fachlich wichtigen Nomens wiegt mehr als mehrere harmlose Schreibfehler. CER entfernt Leerzeichen und kann deshalb die `si leo`/`sileo`-Grenze verdecken.

### Latenz und Verbrauch

Die sechs Q8f.4-Latenzen lagen zwischen 1.022 und 2.352 ms; Median 1.519,5 ms und nearest-rank P90 2.352 ms. Die sechs Q8f.2 GPT-Baseline-Latenzen hatten Median 2.649 ms und P90 3.677 ms. Die Stichprobe ist zu klein und Netzwerk-/Providerstreuung zu groß, um daraus einen Performancegewinn zu folgern. Tatsächlicher GPT-Usage-Verbrauch: 38 Sekunden; geschätzte Kosten 0,00285 USD bei 0,0045 USD/Minute. Keine billed-amount-Angabe im Response. Gesamtlimit 0,03 USD eingehalten.

## 3. Gesprächswechsel und Richtungszustand

- **Classic Upload:** die konkrete Anfrage trägt `sourceLanguage` in jedem Request. AUTO übergibt `null`; kein gespeicherter vorheriger Sprecher oder Turn wird in den nächsten Upload übernommen. AUTO-Textklassifikation soll Richtung aus dem jeweiligen Inhalt bestimmen.
- **Classic Realtime:** `beginTurn` legt neue leere Transcriptpuffer an; `detectedLanguage`/`targetLanguage` werden zurückgesetzt. Die endgültige Serverklassifikation arbeitet auf dem längsten Transkriptkandidaten dieses Turns. Die lokale Live-Heuristik dient Zwischenanzeige/Fehlerfallback, ist kein stabiler Session-Memory.
- **Live V2:** `expectedNext` startet pro neuer Session als `null`. Nach erfolgreichem Turn wird die Gegenrichtung als `expectedNext` für den Folge-Turn gespeichert und an Terra als explizit schwacher Hinweis gegeben; die Serverinstruktion sagt, aktuelle klare Evidenz gewinnt. Bei unknown/error wird der Erwartungswert nicht aktualisiert, sodass der zuvor gespeicherte schwache Hinweis bis zu einem erkannten Turn stehenbleiben kann. Neue beendete Session setzt ihn zurück. Das ist begrenzt und sichtbar, aber verdient Tests für abrupte Sprecherwechsel und unknown→anderer Sprecher.
- **Unsicheres Transkript:** Classic/Live V2 haben Guards gegen leer/strukturell auffällige Texte. Ein plausibles, aber semantisch falsches Wort kann die Guardprüfung bestehen. Provider-`languages`-Metadaten aus GPT Transcribe fließen derzeit nicht in Classic AUTO ein; bei Live V2 wird Sprache separat aus dem finalen Transkript klassifiziert. Daher kann ein plausibel falsches Transkript trotzdem zur falschen Richtung führen.

Empfohlene Regressionen: DE→SW→DE in aufeinanderfolgenden Turns; SW→DE trotz zuvor erwartetem SW; unknown/kurzer Turn gefolgt von Wechsel; sichere Unknown-Ausgabe ohne Übersetzungsrichtung; Classic Neuaufnahme ohne Sprachzustand; Fehler/Abbruch und erneuter Turn; ein plausibles Fehltranskript mit falscher, aber grammatischer Richtungszuordnung. Realtime-Transport und `gpt-live-transcribe` bleiben davon getrennt.

## 4. Vokabelimport – Offline-Ursachenanalyse

Der Import verwendet keinen Provider. `parseImportText` trennt jede Zeile einzeln anhand Tab, Semikolon, Gleichheitszeichen oder umrahmtem Bindestrich. Es prüft Leer-/Junkwerte, identische Seiten und Längen. `classifyImportRows` entscheidet anschließend ebenfalls **pro Zeile** zwischen DE→SW und SW→DE. AUTO nutzt feste lexikalische Wortlisten, orthografische Merkmale, Groß-/Kleinschreibung, den bestehenden Kartenbestand und einen Positionsbonus für links-deutsch. Es berechnet keine gemeinsame Richtung für alle 196 Zeilen. Eine explizite Reihenfolge setzt die Richtung pro Zeile mit hoher Sicherheit und umgeht die Heuristik.

**Wahrscheinlichste technische Ursache:** Bei einem größeren DE→SW-Import geraten kurze, lexikalisch schwache oder mehrdeutige Wörter in AUTO häufiger in `ambiguousRows` oder bekommen eine falsche Richtung; vorhandene DB-Konflikte/Duplikate können zusätzlich als nicht neu importierbar erscheinen. Die feste Wortlisten- und Richtungsheuristik erklärt, weshalb eine globale explizite Reihenfolge robuster sein kann. Das ist eine Code-basierte Erklärung, kein Beweis für die konkreten 40 Fälle: die ursprüngliche 196-Zeilen-Datei und deren Preview-Counts lagen für diesen Offline-Audit nicht als freigegebene reproduzierbare Eingabe vor.

Der Parser verwirft nicht kommentarlos alle fehlerhaften nichtleeren Zeilen: kaputte Trennzeichen, leere Seite, zu lange Seite, junk und Duplikate gehen in `invalidRows`; unsichere Richtung geht in `ambiguousRows`; Konflikte und vorhandene Duplikate werden getrennt gemeldet. Blankzeilen und erkannte Sprachheader werden bewusst übersprungen. Die Preview zeigt importierbar, bereits vorhanden, Review nötig und übersprungen an. Für Ursachenklärung muss genau geprüft werden, welche dieser Preview-Gruppen in der Formulierung „nicht erkannt“ zusammengefasst wurden.

**Kleiner Folgeschritt (AP-02.Q8f.5 Import AUTO Audit):** nur dieselbe 196-Zeilen-Eingabe lokal erneut in AUTO und explizit DE→SW klassifizieren; pro Fall line number, parse outcome, AUTO-Richtungsentscheidung/Score, Konfliktstatus und explizites Resultat vergleichen. Fehlende Fälle nach Parser, Ambiguität, falscher Richtung, Duplikat und DB-Konflikt gruppieren. Danach eine gemeinsame Import-Richtung mit Konfidenz plus sichtbarer Review für Ausnahmen erwägen; nicht die aktuelle Preview entfernen und keine Providererkennung ergänzen.

Sinnvolle synthetische Tests: short/ambiguous words in beiden Richtungen; ein konsistenter Gesamtimport mit wenigen Ausnahmen; gemischte Liste; Zeilenreihenfolge/whitespace/Unicode stabil; Header/Blankline/invalid delimiter; duplicate und existing-card conflict; Vorschau-Counts und committed count stimmen, keine parse-/ambiguous-Zeile verschwindet ohne sichtbaren Status.

## 5. Ziel-UX und nächste Entscheidung

Als mögliche spätere Aufnahmebedienung: **Automatisch**, **Deutsch aufnehmen**, **Kiswahili aufnehmen**. Die sprachspezifischen Buttons starten sofort die passende Richtung, ohne vorgeschaltete Modusumschaltung. AUTO bleibt Standard für natürliche Gespräche und Sprecherwechsel. Kein UI in Q8f.4.

- **A – AUTO verbessert und bereit:** nicht erreicht. Der Hint senkt SW-WER, aber führt die Sprache weiterhin in 3/3 SW-Fällen falsch und hält kritische Fehler.
- **B – AUTO weiter optimieren:** empfohlen. Offline zuerst Adapter-Metadaten normalisieren und Richtungs-/Turntests spezifizieren; keine sofortige Architektur- oder Providererweiterung.
- **C – explizite Buttons:** als mögliche zuverlässigere Bedienung bei bekanntem Einzelspracheingang vormerken. Auf Q8f.3/q8f.4 kleinen Clips deutlich bessere SW-Ergebnisse, aber keine allgemeine Freigabe und kein Ersatz für AUTO bei wechselndem Gespräch.

Keine allgemeine Qualitätsfreigabe aus einer sprechenden Person und sechs Clips ableiten. Der bilinguale Hint kostet laut dieser Stichprobe ähnlich wenig wie der unhinted Lauf; Kosten sind kein Grund, kritische Bedeutungsfehler zu akzeptieren.

## 6. Grenzen und nächster Arbeitsschritt

Keine UI-, Provider- oder Produktionsänderung. Keine neuen Audios. Keine Azure-, Terra-, TTS- oder Realtime-Requests. Die bestätigten Benchmark-Audios, dry-run, rohe Antwortdatei und temporärer Runner verbleiben unter dem Git-ignorierten `.translator-stt-benchmark/`.

**Validierung:** Dry-Run mit 0 Provideraufrufen bestanden; Live-Limit sechs Requests eingehalten; alle sechs Eingabehashes gegen die vorhandenen Q8f.2 GPT-Dateien identisch. `src/lib/cards/import.test.ts`: 21/21 bestanden. `git diff --check` bestanden. Keine vollständige Suite, TypeScript- oder Build-Prüfung ausgeführt, weil kein Produktcode geändert wurde. Adapter-/Turn-Regressionen sind als nächster Offline-Schritt empfohlen, nicht in diesem Paket umgesetzt.

Nächster konkreter Schritt: kleiner Offline-Adapterpatch/Testplan für `response.languages[]` inklusive Provider-/App-Provenienz; daneben Q8f.5 anhand der tatsächlich verwendeten 196-Zeilen-Importdatei, sofern Christian diese lokal zur reproduzierbaren Auswertung bereitstellt. Keine weiteren Live-Aufrufe nötig, bis diese offline Punkte geklärt sind.
