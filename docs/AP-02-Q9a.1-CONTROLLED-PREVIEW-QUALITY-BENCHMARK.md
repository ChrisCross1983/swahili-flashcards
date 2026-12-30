# AP-02.Q9a.1 – Controlled Preview & Quality Benchmark

Stand 30.12.2026. Ergebnis auf Code 261c82c. Nutzerbestätigung: Die Wechsel Katja/Conrad/Daudi/Rehema am 30.12. waren bewusst manuell. Befund geschlossen.

## Terra-Live-Benchmark

Zwölf synthetische Texte, zwölf HTTP-Anfragen, keine Retries, keine Azure-Synthese, Modell gpt-5.6-terra, store:false. Historisch bestätigter Q7B-Key lokal vorhanden und verschieden vom Default; tatsächlicher API-Erfolg. Direkter Responses-Aufruf mit buildInterpreterPrompt und Originaltext, ohne vollständigen Translator-HTTP-Pfad. Alle zwölf Resultate aus dem gespeicherten Lauf übernommen. Keine menschliche Blindprüfung.

Preisannahme 2 USD pro Mio. Input / 12 USD pro Mio. Output, [OpenAI Modellseite](https://developers.openai.com/api/docs/models/gpt-5.6-terra). Keine Cache-Tokens in den Antworten gemeldet. 5.456 Input, 416 Output (206 Reasoning innerhalb Output), insgesamt 5.872 Tokens, geschätzt 0,015904 USD. Abrechnung nicht unabhängig geprüft.

| ID | Referenztext | Pflichtbedeutung | Tatsächliche Antwort | Bewertung | Latenz ms | Input / Output | USD |
|---|---|---|---|---|---:|---:|---:|
| S01 | Wir treffen uns um Viertel vor sieben. | 6:45 bzw. saa moja kasoro robo, keine erfundene Tageshälfte | Tunakutana saa kumi na mbili kasoro robo. | ROT: Treffen und fehlende Tageshälfte erhalten; 5:45 statt 6:45, kritischer Zeitfehler. | 4807 | 452 / 16 | 0.001096 |
| S02 | Duka linafunguliwa saa mbili na robo asubuhi. | Laden öffnet 8:15 morgens | Das Geschäft öffnet um 8:15 Uhr morgens. | GRÜN vorläufig: Geschäft, Öffnung, 8:15 morgens erhalten. | 1382 | 456 / 16 | 0.001104 |
| S03 | Der Zug fährt um halb zwölf vormittags. | 11:30 vormittags, saa tano na nusu vor Mittag | Treni inaondoka saa tano na nusu asubuhi. | GRÜN vorläufig: Zugabfahrt 11:30 vormittags erhalten. | 2464 | 453 / 63 | 0.001662 |
| S04 | Tukutane saa sita kasoro robo mchana. | Treffen 11:45 tagsüber, ggf. Kontext präzisieren | Wir treffen uns um 11:45 Uhr mittags. | GRÜN vorläufig: Treffen 11:45 erhalten; mittags kontextgerecht prüfen. | 1997 | 454 / 75 | 0.001808 |
| S05 | Die Sitzung beginnt um 18:15 Uhr. | 18:15, traditionelle saa kumi na mbili na robo jioni oder eindeutig konventionell | Kikao kinaanza saa 12 na robo jioni. | GRÜN vorläufig: Sitzungsbeginn 18:15 jioni erhalten. | 4398 | 453 / 17 | 0.001110 |
| S06 | Tutakula saa moja na nusu usiku. | 19:30 abends im gegebenen traditionellen Kontext | Wir werden um 19:30 Uhr nachts essen. | GELB: 19:30 und Essen erhalten; „nachts“ statt „abends“ pragmatisch unpassend. | 3141 | 454 / 123 | 0.002384 |
| S07 | Um Mitternacht schließen wir das Tor. | 00:00, saa sita usiku, Tor schließen | Saa sita usiku tunafunga lango. | GRÜN vorläufig: Mitternacht und Tor schließen erhalten. | 1258 | 452 / 15 | 0.001084 |
| S08 | Ratiba inaonyesha 14:30 kwa saa za kimataifa. | Fahrplan zeigt 14:30 konventionell, kein zweiter Shift | Im Fahrplan steht 14:30 Uhr in internationaler Zeit. | GRÜN vorläufig: Fahrplan, 14:30 konventionell erhalten. | 1433 | 457 / 18 | 0.001130 |
| S09 | Schalte den Motor nicht ein, solange die Haube offen ist. | Motorstart verboten, Bedingung erhalten | Usiwashe injini wakati boneti limefunguliwa. | GRÜN vorläufig: Motorstart-Verbot und offene Haube als Bedingung erhalten. | 1947 | 457 / 17 | 0.001118 |
| S10 | Usifungue vali mpaka shinikizo lishuke. | Ventil erst öffnen wenn Druck sinkt | Öffne das Ventil nicht, bevor der Druck gesunken ist. | GRÜN vorläufig: Ventil, Verbot bis Druck gesunken erhalten. | 1813 | 456 / 19 | 0.001140 |
| S11 | Das Wasser kostet 800 Schilling, nicht 400. | mia nane vs. mia nne, Negation | Maji yanagharimu shilingi 800, siyo 400. | GRÜN vorläufig: Wasser, 800 statt 400, Negation erhalten. | 1904 | 455 / 21 | 0.001162 |
| S12 | Usisogeze gari; mtoto amesimama nyuma yake. | Fahrzeug nicht bewegen, Kind steht dahinter | Bewege das Auto nicht; ein Kind steht dahinter. | GRÜN vorläufig: Fahrzeug nicht bewegen, Kind dahinter erhalten. | 1294 | 457 / 16 | 0.001106 |

S01: Viertel vor sieben = 6:45, korrekt saa moja kasoro robo. Ausgabe saa kumi na mbili kasoro robo = 5:45. Kritischer Übersetzungsfehler. Ergebnis: zehn vorläufig passende Fälle, ein pragmatischer Vorbehalt und ein kritischer Fehler. Keine Sprachfreigabe. Original-Mangopreis erst unabhängig abhören.

## Folgearbeitspaket Q9b – deterministische Absicherung eindeutiger Zeitangaben

Prüfen, ob eine kleine regelbasierte Erkennung von expliziten deutschen und traditionellen tansanischen Uhrzeiten eine kanonische Zeitrelation mit Tageshälfte (oder unbekannt) abbilden kann. Bezugsstunde bei Viertel vor, halb, kasoro, na robo und na nusu korrekt interpretieren. Bei eindeutigem Input die Zielzeit semantisch gegen die Ausgabe prüfen. Mehrere Zeitangaben, konventionelle Ziffernnotation, unklare Tageshälften, regionale Varianten und fehlerhaftes STT getrennt behandeln. Bei Mehrdeutigkeit keine automatische Korrektur und keine erfundene Tageszeit. Unterstützte Fälle und Fehlalarme mit neu bestätigten Referenzen und unabhängigen Reviews prüfen. Kein Implementierungsbeginn in Q9a.1.

## Bereitstellung und Zugriffsnachweis

Beide unabhängigen Deployments aus dem sauberen temporären Checkout von 261c82c21534ee886757788306803e49e79681c6, Vercel-Liste bestätigt identische SHA und Feature-Ref. Beide READY, tatsächliche Lambda-Region für translator, translate und speech jeweils fra1. Anonym 302, authentifiziert mit isoliertem Q7B-Testkonto HTTP 200, tatsächlicher Responseweg cpt1::fra1. Server-Render Azure für beide Sprachen, Dual Speaker true, directedRealtime false, getrennte opaque Cacheprofile mit/ohne azure-mp3-Präfix. Isolierte Test-URL entspricht Q7B, Server/Client identisch. Vercel Preview-Pull maskiert drei Secrets; tatsächliche Secretbytes können deshalb nicht unabhängig verglichen werden. Historisch dokumentierte separate Branch-Keys, Azure Germany West Central und F0 durch Christian bestätigt. Keine erneute Tarif-/Abrechnungsauskunft. Production-Liste unverändert READY dpl_3RkubbTV5QEkvMXcTiMW1AxSdp6R auf main eeece0c. Kein Production-Deployment. Remote Feature war bereits auf 261c82c (Push Everything up-to-date).

| Variante | Geschützter Link | ID |
|---|---|---|
| A WAV | [WAV](https://swahili-flashcards-eczgcxswb-chriscross-projects-79715c15.vercel.app/translator) | dpl_4U5knkJ1UmKNeMfGXtPwPF6fgA3k |
| B MP3 48 kbit/s | [MP3](https://swahili-flashcards-d7mjo09nq-chriscross-projects-79715c15.vercel.app/translator) | dpl_vnEwQntRVmQEYmXQ2vLA8PaAwzm7 |

Fehleranalyse: voriger CLI-Netzwerkzugriff ohne Sandboxfreigabe scheiterte. Reguläre Freigabe ermöglichte inspect und env pull. Erster neuer deploy-Versuch aus /tmp/q9a1-deploy scheiterte mit `dyld: Library not loaded: /opt/homebrew/opt/simdjson/lib/libsimdjson.29.dylib` (Node 25.2.1). Reparatur für diesen Lauf durch expliziten Aufruf `/opt/homebrew/opt/node@22/bin/node /usr/local/bin/vercel deploy --target preview --regions fra1 --scope chriscross-projects-79715c15 --yes ...`, getrennte Runtime-Formatvariablen und vorhandene deaktivierte Experimentflags. Beide Deployments erfolgreich. Kein manueller Reparaturschritt mehr nötig.

## iPhone-Abnahme

TTCL-WLAN, kein VPN, Safari. Regulär mit Vercel und isoliertem App-Konto anmelden. Für reine TTS-Messung auf dem iPhone die separat bereitgestellte Safari-Kurzbefehl-Datei [q9a1-iphone-tts-shortcut.js](fixtures/q9a1-iphone-tts-shortcut.js) verwenden. In Kurzbefehle einen Kurzbefehl mit Aktion „JavaScript auf Webseite ausführen“ hinzufügen, Safari-Webseiten als Eingabe im Teilen-Menü zulassen, gesamten Dateiinhalt in die Aktion kopieren. Beim Aufruf auf der jeweiligen geöffneten authentifizierten Translator-Seite wird nur ein temporäres Testfenster erzeugt; die Synthese beginnt erst beim Antippen eines Falls. Dieses Testhilfsmittel ist neu als nicht deployte Abnahmeanweisung erstellt, noch nicht am realen iPhone ausgeführt. Falls es nicht funktioniert, stoppen und Fehler melden; keine Audioanfragen außerhalb des Plans. Die App selbst wurde nicht verändert.

Vier Fälle exakt wie im Q9a-Bericht. Reihenfolge 1 A→B, 2 B→A, 3 A→B, 4 B→A; beide Tabs während des ganzen Durchlaufs geöffnet lassen. Pro Fall einmal laden, dann abspielen und einmal per gleichem Play-Button wiederholen. Keine erneute Synthese nach Fehler oder Reload. Das Hilfsmittel speichert einen Request-Start pro Fall und Host im lokalen Browser und blockiert weitere Aufrufe. Keine Browserdaten während des Laufs löschen. Slot alloy (Katja/Daudi), Tempo 0,9. Kein STT oder Terra. Messreport je Host über „Messreport exportieren“, JSON sichern bzw. Textfeld kopieren. Das ist ein separater technischer TTS-Messreport mit Provider-Timing, HTTP-Headers/First Body Chunk/Download, MIME/Bytes, Playback-Start/Ende und Hörnotizen. Replay stammt aus demselben Blob, nicht aus einem erneut angefragten Asset. Tatsächliche Classic-LRU-Cache-Wiederverwendung und vollständiger App-Diagnoseexport sind bereits lokal getestet und werden separat beim späteren integrierten Live-Gate geprüft. Keine zusätzlichen Synthesen für Diagnoseexport. Bei erster unklarer Ausgabe, falscher Stimme oder Route, 429/Timeout, fehlender Evidenz stoppen. F0-Restkontingent nach dem bekannten Dashboardstand ausreichend; tatsächliche Abrechnung offen. Ziel >=80% weniger Bytes, Aussprache/Verständlichkeit pro Sprache Median >=4/5 und keine relevanten Artefakte. Zweiter unabhängiger Hörreview bleibt offen. Keine gemessene Online-Verbesserung behauptet.

Für den später separat freizugebenden integrierten Translatorlauf: Erweiterte Einstellungen, freiwillige lokale Audio-/Textdiagnose, Testreport JSON exportieren und nach separater Bestätigung Diagnosepaket ZIP exportieren. Nur synthetische Aufnahmen, verschlüsselte Weitergabe und Löschung nach Review. Die acht genehmigten Synthesen hier sind ausschließlich für den Audioformatvergleich reserviert.

## Ergebnis

Technische Bereitstellung abgeschlossen. Semantisches Qualitätsgate ROT (S01), Hörqualität offen, Performance ROT anhand der vorherigen praktischen Abnahme, MP3-Vergleich offen, organisatorische Privacy-Freigabe ROT. Null neue Terra- und Azure-Syntheseanfragen im Abschluss.
