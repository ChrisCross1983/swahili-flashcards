# AP-02.Q8f.2 · Human Speech Validation

Stand 27.12.2026. Sechs Aufnahmen eingegangen, Referenzen durch Christian bestätigt, Sprecherzustimmung und Kostenlimit freigegeben. Der kontrollierte Lauf mit menschlicher Stimme ist abgeschlossen. Q8f.1 zeigte einen Azure-Vorteil auf zwei Kiswahili-Clips aus Azure TTS; dieser Gegencheck bestätigt den Vorteil nicht. Sechs Sätze einer sprechenden Person sind eine Entwicklungsstichprobe und keine allgemeine oder produktive Sprachfreigabe.

## 1. Aufnahmen und bestätigte Referenzen

| ID | Sprache | Sollreferenz | Pflichtinformationen |
|---|---|---|---|
| sw01 | Kiswahili, Tanzania | `Nipe ndizi nne na maembe mawili, tafadhali.` | Bitte; vier Bananen; zwei Mangos |
| sw02 | Kiswahili, Tanzania | `Tukutane saa nne asubuhi mbele ya duka.` | Treffen; saa nne am Morgen (traditionelle Kiswahili-Zeitangabe); vor dem Laden |
| sw03 | Kiswahili, Tanzania | `Naomba uniletee chupa tatu za maji kesho, si leo.` | Bitte bringen; drei Wasserflaschen; morgen; nicht heute |
| de01 | Deutsch | `Ich zahle höchstens 25.000 Schilling für beide Reifen.` | Obergrenze; 25.000 Schilling; beide Reifen |
| de02 | Deutsch | `Achtung, bring mir morgen drei Flaschen Wasser.` | Warnung; Aufforderung; morgen; drei Flaschen; Wasser |
| de03 | Deutsch | `Wenn die Ersatzteile fehlen, soll der Mechaniker noch nichts ausbauen.` | Bedingung; Ersatzteile fehlen; Mechaniker; noch nichts ausbauen |

Christian bestätigte, selbst alle sechs Sätze gesprochen zu haben und der Verarbeitung durch Azure und OpenAI für diesen Benchmark zuzustimmen. Referenzen und Gesamtbudget bis 0,03 USD gab er im Chat frei.

Die Dateien lagen als mono AAC/M4A mit 48 kHz vor. Doppelte `.m4a.m4a`-Suffixe wurden lokal auf die vereinbarten Namen normalisiert. Das Benchmark-Verzeichnis ist Git-ignoriert; keine Audiodatei ist Bestandteil eines Commits.

| ID | Dauer | SHA-256 |
|---|---:|---|
| sw01 | 6,976 s | `94e4c68a4bad678d9707568f2bf58a72c121e2789732506f0e432503f1b98c5c` |
| sw02 | 5,333 s | `0bab5e75fdc76933c6c5ba597b2a7eb65a9dd635abd8f10fa32d66ca62db225d` |
| sw03 | 7,147 s | `cfc0420431a96dd8c6e8c7b0ee5dc716dde83ffd9afdfafa35b070cc7acf5bcb` |
| de01 | 4,821 s | `bb1c7922c7a330f8f93d80653607aab65f9f20bf0868b96f56dbcf258e278702` |
| de02 | 4,139 s | `43b6e8ab377decb79b4347c1c90a00332700f932827bec94b19b72657193bf57` |
| de03 | 6,720 s | `a061bc2abd618b3d3355cf08792bd8134a637892c0fcc5a97695570f3f19cd70` |

## 2. Dry-Run, Zugänge und F0

Der Dry-Run verifizierte alle sechs Hashes, 35,136 Sekunden Gesamtaudio und genau zwölf geplante Requests: sechs Azure Speech Standard-STT AUTO und sechs GPT Transcribe AUTO. Seriell, ohne Retry/Fallback, ohne Prompt oder Sprachhint; keine Übersetzungs-, TTS- oder KI-Bewertungsaufrufe.

- GPT Transcribe zu 0,0045 USD/Minute: geschätzt **0,002635 USD** aus den Quelldauern; tatsächlicher Providerverbrauch war 38 Audiosekunden, also **0,002850 USD** geschätzt. Konservative Reservierung von mindestens einer Minute je Aufruf: **0,027 USD**.
- Christian bestätigte als Ressourceninhaber, dass `swady-speech` weiterhin Free F0 nutzt. Diese SKU-Angabe wurde nicht unabhängig im Portal geprüft; exakte Restkapazität wurde nicht geprüft. Microsoft dokumentiert, dass erschöpftes F0 drosselt oder Requests ablehnt und nicht automatisch auf einen Bezahltarif wechselt. Es gab hier keine Quota-Ablehnung.
- Azure Speech SDK meldete keine abrechenbare Nutzungsmenge. Kosten daher **0 USD unter der F0-Bestätigung des Ressourceninhabers**.
- Geschätzte Gesamtkosten: **0,002850 USD**, innerhalb des freigegebenen Gesamtlimits von **0,03 USD**.

Lokaler Check ohne Ausgabe von Werten: Q7B-OpenAI-Testschlüssel, Produktionskey und Azure Speech Key waren vorhanden; Q7B-Key unterschied sich vom Produktionskey. Ausschließlich `Q7B_OPENAI_API_KEY` wurde für OpenAI verwendet. Azure-Region: `germanywestcentral`.

## 3. Methode und tatsächliche Requests

Je Anbieter derselbe lokale Quelldatensatz und derselbe Referenztext. GPT Transcribe erhielt die AAC/M4A-Originalbytes. Für den Azure Speech SDK Push-Stream wurde jede identische Quelle technisch zu Mono-PCM16 mit 16 kHz dekodiert/resampelt. Keine weitere Audiobearbeitung. Der Anbieterrequest war bei beiden AUTO; bei Azure mit Kandidaten `de-DE` und `sw-TZ`. GPTs Request enthielt kein Sprachfeld, Prompt oder Keywords.

Zwölf von zwölf Providerrequests waren technisch erfolgreich. Keine Retries, keine Fehler, keine Fallbacks. Azure SDK lieferte keine Modellversionskennung; GPT-Requestmodell war `gpt-transcribe`, die Antwort enthielt keine separate Modellprovenienz. GPT meldete auch keine strukturierte erkannte Locale.

## 4. Rohtranskripte

| ID | Azure AUTO-Transkript | Azure Locale | GPT Transcribe AUTO-Transkript |
|---|---|---|---|
| sw01 | `Nipee n. Dizi Nena meme mavili tavatali.` | `de-DE` falsch | `nipe ndisi ne na mambe ma wili tawa tali.` |
| sw02 | `Tokutane Sahne Alsobui Mdbele Yaduka.` | `de-DE` falsch | `Tokutane sa n asubui mbele ya duka.` |
| sw03 | `Naomba unilité chupa, tatu, samajikeshu sileo.` | `de-DE` falsch | `Na omba unilite, tjupa tatu za maji kesho. Sileo.` |
| de01 | `Ich zahle höchstens 25000 Schilling für beide Reifen.` | `de-DE` korrekt | `Ich zahle höchstens 25.000 Schilling für beide Reifen.` |
| de02 | `Achtung, bring mir morgen 3 Flaschen Wasser.` | `de-DE` korrekt | `Achtung, bring mir morgen drei Flaschen Wasser.` |
| de03 | `Wenn die Ersatzteile fehlen, soll der Mechaniker noch nichts ausbauen.` | `de-DE` korrekt | `Wenn dir Ersatzteile fehlen, sollte Mechaniker noch nichts ausbauen.` |

## 5. Qualitätsbewertung

WER/CER wurden gegen die bestätigten Referenzen mit der vorhandenen Q3a-Normalisierung ausgewertet. Zahlenformatvarianten wie `25.000`/`25000` und `drei`/`3` werden für Textmetriken teils unterschiedlich gezählt; die Pflichtfakten wurden zusätzlich inhaltlich geprüft.

| Anbieter | SW WER | SW CER | DE WER | DE CER | Gesamt WER | Gesamt CER | Exakt |
|---|---:|---:|---:|---:|---:|---:|---:|
| Azure Speech | 87,0 % | 18,9 % | 8,0 % | 3,5 % | 45,8 % | 10,0 % | 1/6 |
| GPT Transcribe | 73,9 % | 14,2 % | 12,0 % | 2,1 % | 41,7 % | 7,2 % | 2/6 |

- **Kiswahili:** Azure ordnete 0/3 SW-Clips `sw-TZ` zu, stattdessen alle `de-DE`. Wortformen waren stark entstellt. sw01 bewahrte weder Bananen noch die beiden Mengen zuverlässig. sw02 verlor Zeit und Ort. sw03 trennte Azure `tatu` vom Nomen und entstellte Wasser, morgen und `si leo`. GPT war ebenfalls nicht sicher: sw01 entstellte Obst und Mengen; sw02 bewahrte `mbele ya duka`, aber nicht die traditionelle Zeitangabe; sw03 ließ Wasser und `kesho` erkennen, verschmolz jedoch `si leo` zu `Sileo` und entstellte `chupa`.
- **Deutsch:** Azure meldete für 3/3 Clips `de-DE` und erhielt die Pflichtbedeutung. `25000` und `3` sind hier Formatvarianten. GPT war bei de01/de02 wortgetreu. In de03 wurde `die Ersatzteile fehlen` zu `dir Ersatzteile fehlen`; die Personenzuordnung/Bedingung ist dadurch verändert. Die Negation blieb erhalten.
- **Satzmodus:** Deutsch behielt Warnung/Aufforderung bzw. Bedingung/Anweisung weitgehend bei. Für Kiswahili lassen die entstellten Formen keinen sicheren Satzmodus-Nachweis zu.
- **Locale:** Azure 0/3 korrekt bei SW und 3/3 korrekt bei DE. GPT meldet keine strukturierte erkannte Locale; die API-Ausgabe wird nicht als Locale-Erfolgsmetrik ausgegeben.

Die Stichprobe besteht aus einer Person und sechs kontrolliert gelesenen Sätzen. Sie ist explorativ, keine unabhängige Kiswahili-Sprachabnahme und keine allgemeine Qualitätsaussage.

## 6. Latenz, Kosten und Fehlerquote

| Messwert | Azure Speech | GPT Transcribe |
|---|---:|---:|
| Technisch erfolgreich | 6/6 | 6/6 |
| Technische Fehler | 0 | 0 |
| Median Request-Latenz | 3.195 ms | 2.649 ms |
| P90 (nearest rank) | 3.844 ms | 3.677 ms |
| Abgerechnete/berichtete Audiozeit | SDK meldet keine Billing-Usage | 38 s Provider-Usage |
| Kostenschätzung | 0 USD gemäß Ressourceninhaber-F0 | 0,002850 USD |

Latenz enthält Providerverbindung und Erkennung, jeweils nur sechs Beobachtungen. Kein Azure-Quotafehler trat auf; Restkontingent blieb ungeprüft. Die Gesamtkostenschätzung lag unter 0,03 USD.

## 7. Architekturentscheidung

1. Azure STT ist in dieser menschlichen SW-Stichprobe **nicht** besser als GPT Transcribe. Beide SW-Ausgaben sind für produktive Verwendung unzuverlässig; Azure hat zusätzlich 3/3 Locale-Fehler. GPT erzielt niedrigere SW-WER/CER, ist damit aber nicht für Kiswahili qualitätsfreigegeben.
2. Für Deutsch sind beide in diesem kleinen Sample brauchbar; Azure erhält Fakten, GPT ist bei zwei Sätzen exakt. GPT verändert die Bedingungsreferenz in de03.
3. Azure AUTO funktioniert in diesem Test für Deutsch, versagt aber bei Kiswahili. GPT liefert keine strukturierte Locale.
4. Azure ist unter F0 nominal günstiger; GPT war in dieser Stichprobe etwas schneller. Preis und Latenz ändern die negative SW-Qualitätsentscheidung nicht.
5. **Keine geschützte Azure-STT-Preview auf Basis dieser Daten. Kein automatischer Providerwechsel.** Vor weiteren Providerrequests den Unterschied zur synthetischen Q8f.1-Auswertung offline untersuchen, einschließlich des `de-DE`-AUTO-Routings, Audio-Decodings und SDK-/Regionkonfiguration. Keine weiteren Requests waren in diesem Paket freigegeben.

## 8. Status, Grenzen und Rollback

- Sechs Aufnahmen und Referenzen bestätigt; Sprecherzustimmung durch Christian dokumentiert.
- 12/12 Requests ausgeführt, 0 Retries, 0 Fehler. Geschätzte Kosten 0,002850 USD; F0 durch Ressourceninhaber bestätigt, Restkapazität nicht unabhängig geprüft.
- Keine Preview- oder Produktionsfreigabe. Keine Produktintegration, Tarifänderung, neue Ressource, Push oder Deployment.
- Private Originaldateien sowie Rohresultate liegen ausschließlich im Git-ignorierten `.translator-stt-benchmark/q8f2-human/`. Rohresultate: `results.json`; Plan: `dry-run.json`.
- Rollback/Löschung: lokale Benchmarkdateien unter `.translator-stt-benchmark/q8f2-human/` entfernen, wenn sie nicht mehr benötigt werden. Produktkonfiguration wurde nicht geändert.
- Nächster Schritt: Offline-Ursachenanalyse der Azure-SW-Fehlidentifikation und des Unterschieds zu Q8f.1. Danach die Architekturentscheidung anhand der bestehenden Evidenz aktualisieren. Keine neue Live-Testserie ohne eigenen begrenzten Plan.
