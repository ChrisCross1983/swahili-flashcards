# AP-02.Q9a.3 – MP3 Architecture Decision, Reliability & Integration

## Entscheidung und iPhone-Evidenz, 31.12.2026

Die Originaldateien swady-q9a2-wav.json und swady-q9a2-mp3.json sind im Workspace nicht gefunden worden. Die folgenden verbindlichen Werte stammen aus Christians Übermittlung der Ray-Auswertung, ohne unabhängige Rohdatenprüfung.

| Format / Fall | Bytes | Request ms | Download ms | Azure ms | Aussprache / Verständlichkeit | Befund |
|---|---:|---:|---:|---:|---|---|
| WAV DE kurz | 328.738 | 3.734 | 970 | 758 | 5/4 | zweitausend auffällig |
| WAV SW kurz | 327.078 | 2.727 | 1.204 | 548 | 5/5 | erfolgreich |
| WAV DE lang | – | – | – | – | – | failed, Netzwerkfehlermeldung |
| WAV SW lang | – | – | – | – | – | not_started gemäß Stopregel |
| MP3 DE kurz | 41.472 | 1.751 | 306 | 446 | 4/5 | zweitausend auffällig |
| MP3 SW kurz | 41.184 | 1.568 | 313 | 270 | 5/5 | erfolgreich |
| MP3 DE lang | 126.000 | 1.989 | 642 | 916 | 5/5 | 21 Sekunden |
| MP3 SW lang | 78.192 | 2.143 | 400 | 727 | 5/5 | 13,032 Sekunden |

Zwei gepaarte Kurzfälle: Summen 655.816→82.656 Bytes (−87,4 %), 2.174→619 ms Download (−71,5 %), 6.461→3.319 ms Request (−48,6 %). MP3 4/4 vollständige Wiedergaben, Aussprache Ø4,75/5, Verständlichkeit Ø5/5. Beide Kurzformate mit Auffälligkeit bei zweitausend, kein belegter formatspezifischer Aussprachefehler. Kleine Stichprobe, unvollständige WAV-Langvergleichsdaten, zweite unabhängige Hörbewertung und integrierte End-to-End-Performance offen. Schwankungen im Netz nicht ausgeschlossen. Keine kausale Zuordnung des WAV-Fehlers.

**Verbindliches Zielprofil** Classic GPT Transcribe Upload DE/SW, GPT-5.6 Terra, Azure Katja/Daudi (Alternativstimmen manuell), Tempo 0,9, MP3 24 kHz 48 kbit/s mono, Frankfurt. Preview und explizit freigeschaltetes Production-Profil verwenden MP3 standardmäßig bei ausgehandeltem Profil. Bewusster WAV-Rollback per TRANSLATOR_AZURE_PREVIEW_AUDIO_FORMAT bzw. TRANSLATOR_CLASSIC_AUDIO_FORMAT = raw-24khz-16bit-mono-pcm. Alte Aufrufer ohne ausgehandeltes Profil bekommen weiterhin WAV (bestehende Kompatibilität, keine automatische Wiederholung). Cache-Key enthält Format, Sprache, Stimme, Tempo, Text und Turn. Kein Cross-Format-Replay, keine automatische WAV-Neusynthese, keine neue Streamingarchitektur. Vorhandene Production-Aktivierung bleibt explizit und unabhängig von Preview-Variablen. AUTO/Realtime experimentell. Bestehende Blob-/MIME-/Audioevidenz-Duration- und Exportpfade sowie Kontotrennung und Löschmechanismen bleiben erhalten.

## Reliability

WAV-Fall 3 meldete „Die Verbindung wurde kurz unterbrochen. Du kannst direkt erneut aufnehmen.“ Der bisherige SpeechClient verwendete dieselbe networkFailure-Kategorie sowohl bei Fehlern vor den HTTP-Headers als auch beim Lesen eines Audiobodies. Der Benchmark speicherte nur die allgemeine Exception-Message, sodass keine Zuordnung zu Verbindungsabbruch, Provider, Download oder anderem Netzsegment möglich ist. Keine detaillierten Timingdaten. Ursache unbekannt.

Neuer technischer Fehler-Snapshot mit Phase connection/http/download/incomplete/format/aborted/decode/playback, HTTP-Status/Code, Korrelations-ID, beobachteter Request-, Header-, First-Byte- und Downloadzeit, MIME/Format, empfangenen und erwarteten Bytes sowie verfügbaren Provider-/Server-Timings. Azure-REST-Pfad unterscheidet HTTP, Verbindungs-/Downloadfehler, unvollständige Bytes, Größenlimit und ungültigen Formatheader. Auf Providerfehler liefert die Route sichere Phasen-/Byte-/Zeitmetadaten und ggf. Upstream-Status; Timeout/Quota/Nutzerabbruch werden weiterhin separat gemappt. Verbindungsursache bleibt ohne detailliertere Netzbeobachtung unbekannt. Keine Gesprächsinhalte, keine Credentials, keine ungefilterte Providerantwort im Report. Die Snapshot-Informationen bleiben bei manuellem Recovery im Eintrag erhalten und werden über eine explizite technische Allowlist exportiert. Das interne Vergleichshilfsmittel behält dieselben Stopregeln und speichert die strukturierte Fehlerevidenz.

Regulärer Translator behält die erfolgreiche Übersetzung. Die Fehlermeldung verweist auf die Wiedergabe des bestehenden Eintrags, kein erneutes Sprechen. Keine automatische Anfrageschleife. MP3-Profil akzeptiert nur audio/mpeg. Dekodierfehler/ungeeignetes Medienformat (Browsercode 3/4) invalidieren defektes Cache-Asset, nächste Synthese ausschließlich nach manueller Entscheidung. Wiedergabe-/Autoplayprobleme mit brauchbarem Audio nutzen den Cache. Abbruch, Pause, Stop, Replay und konfliktbedingte Nutzerentscheidung bleiben im bisherigen Playerpfad.

## Technische Nachweise

Vitest-Gesamtsuite final 243 Dateien, 1.610 Tests bestanden. Gezielte Tests zu Production-Schalter, MP3-Default, explizitem WAV-Rollback und Cacheidentität, Teiltransfer, unvollständigem Stream, falschem MIME, Decode-Fehler und kontrollierter Wiederholung, Diagnose-Allowlist und HTTP-/Providerfehler. Chromium/WebKit mit lokalen Mocks: 8/8 ausgewählte Fälle (Layout/Stop, AUTO-Konflikt/Replay/Export, Account Isolation, Audiofehler/Erhalt der Übersetzung/manuel­ler Retry/Cache). Vier absichtlich ausgefilterte Fälle, Runner-Gesamtstatus BLOCKED nur wegen Teilumfang. Kein vollständiger Browserlauf in diesem Paket. Vollständiges ESLint meldet 79 Fehler/15 Warnungen in unveränderten bestehenden Dateien. Gezieltes ESLint der geänderten Dateien ohne Fehler. Isolierte Typprüfung und Production-Build mit synthetischer Konfiguration und aktiviertem Release-Schalter erfolgreich; keine Provideranfragen. Git diff --check bestanden.

## Folgearbeit Q9b – deterministische Zeitintegrität

Ziel: eindeutig erkannte Zeitangaben in beiden Sprachrichtungen auf einen kanonischen Stunden-/Minutenwert plus explizite oder unbekannte Tageshälfte und Herkunft der Notation abbilden. Deutsche relative Uhrzeiten (Viertel vor/nach, halb) auf die richtige Referenzstunde beziehen. Traditionelle tansanische Stunde modulo zwölf um sechs verschieben; kasoro vor der genannten Bezugsstunde, na robo/na nusu danach. Explizite 24-h-Ziffernnotation nur mit ausreichender Evidenz konventionell interpretieren; Tagesbezeichnungen asubuhi/mchana/jioni/usiku in Kontext prüfen. Fehlende Tageshälfte bleibt unbekannt. Mehrere Zeitwerte, regionale Varianten, Datumswechsel, Mehrdeutigkeiten, fragmentierte oder verdächtige STT-Ausgaben separat als unsicher kennzeichnen. Keine stillschweigende Korrektur, keine erfundene Präzision. Prüfen, ob eindeutig extrahierte Zeitrelation im Zieltext erhalten ist und bei Konflikt sichtbare Nutzerentscheidung bzw. eng begrenzte deterministische Korrektur erst nach bestätigten Regeln. Testkorpus neue menschlich bestätigte Referenzen, beide Richtungen, Grenzfälle, Negativbeispiele und Mehrdeutigkeit. Keine Optimierung auf einzelne Sätze. Analog Mengen/Preise mit Einheit und Negationen mit korrektem Skopus als weitere Kandidaten bewerten, bevor neue Regeln ergänzt werden. Keine Implementierung in Q9a.3. Nächste praktische Abnahme integriert im regulären Translator nach Q9b, kein weiteres isoliertes Audio-A/B durch Christian. Kritischer S01-Fehler aus Q9a.1 bleibt Releaseblocker bis Nachweis; unabhängige Hörqualität, Performance und Datenschutzfreigabe offen.
