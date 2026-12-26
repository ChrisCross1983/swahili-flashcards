# AP-02.Q6b.2 · TTS-Evidenz und Wiedergabenachweis

Classic kann die tatsächlich erzeugte Sprachausgabe im lokalen Diagnosepaket mit dem erkannten Transkript, dem vollständigen Zieltext und den Ereignissen des Players zusammenführen. Die Speech-Route, Azure und OpenAI, die Formatwahl, die normalen Cache-Regeln und die Produktionskonfiguration bleiben bestehen. Für die Diagnose wird keine Synthese angefordert.

## Verarbeitung und Nachweis

- Der vorhandene Player meldet die fertige Datei beim Empfang und ihre ID beim Setzen der Medienquelle. Der ID sind Turn, erfolgreicher Verarbeitungsversuch soweit vorhanden, Sprache über den Turn, angefordertes Modell, vom Provider gemeldetes Modell soweit vorhanden, Stimme, Tempo und Format zugeordnet. Dauer kommt aus kanonischen PCM-Bytes, Provider-Metadaten oder dem Medienobjekt. Fehlt die Quelle, bleibt die Angabe offen.
- Normale Dateien erhalten eine Asset-ID. Bei einer aus mehreren Providerantworten zusammengesetzten WAV beschreibt das Manifest die Teilreihenfolge und ihre PCM-Bereiche in der fertigen Datei, soweit diese aus den Bytezahlen belegbar sind. Die tatsächlich verwendete Gesamtdatei bleibt die Evidenz. Der separat aktivierte First-Sentence-Pfad meldet je physisch gesetzter Quelle ein eigenes Segment. Erster Audioempfang, Generierung und das Setzen einer Quelle bedeuten für sich genommen keine Wiedergabe. Aus einem fehlgeschlagenen Join wird keine fertige Datei rekonstruiert.
- Wiedergabeversuche haben eigene IDs. Aus dem Cache verwendet der Player die ursprüngliche Datei-ID. Erneutes Abspielen erzeugt eine neue Ereignisfolge und keine zweite Archivkopie. Ist die ursprüngliche Datei nicht mehr in der Evidenz verfügbar, kennzeichnet das Manifest den fehlenden Dateibeleg.
- Der Player erfasst das erfüllte `play()`, das native `playing`, Pause, bestätigte Fortsetzung, natürliches Segmentende, manuellen Stop, Abbruch und Fehler als getrennte Ereignisse. Für Unterbrechungen werden verfügbare Medienposition und Dauer festgehalten. Die Zuordnung weist einen vollständigen Abschluss nur aus, wenn der Player den Abschluss meldet und für alle erwarteten Segmente das Setzen der Quelle und das natürliche Ende derselben verifizierten Datei vorliegen. Ohne vollständige Ereigniskette bleibt der Nachweis unvollständig. Diese Signale sagen nichts darüber aus, ob ein Mensch die Ausgabe tatsächlich gehört hat. [MDN playing](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playing_event) · [MDN ended](https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/ended_event)

## Freigabe, Speicherung und Export

Der Opt-in in Classic nennt jetzt ausdrücklich Text, Mikrofon und erzeugte Sprachausgabe. Die frühere Mikrofon-Einwilligung wird für diesen erweiterten Umfang nicht übernommen. Die alte Evidenzgeneration ist bei Zugriff gesperrt und wird über Q6b.1 bereinigt. Pending Audio bleibt ein eigener Wiederaufnahmeweg. Zustimmung muss beim Aufnahmestart vorliegen, beim Turn-Abschluss weiter gelten und für Beobachtung, Ablage und Export noch aktuell sein. Der Download verlangt zusätzlich eine Bestätigung.

Das Journal hält immutable Blob-Referenzen nur für freigegebene Turns. SHA-256 wird asynchron aus dem Blob berechnet, der dem Player übergeben wird. Späte Ergebnisse nach Widerruf, History-Wechsel oder Kontowechsel werden verworfen. Die bestehende konto- und revisionsgebundene IndexedDB speichert bei einem Incident sowohl Mikrofon- als auch TTS-Evidenz. WebKit nutzt weiterhin die Byte-Konvertierung und prüft die Freigabe danach erneut. Persistenzfehler blockieren keine Übersetzung oder Wiedergabe. Snapshots bei TTS-Ereignissen werden kurz gesammelt. Bei abruptem Beenden kann die letzte Ereignisfolge fehlen.

Mikrofon- und TTS-Daten teilen sich 16 MiB pro Evidenzsnapshot und ZIP. Der TTS-Teil behält maximal 20 Dateien und 240 Ereignisse. Der Metadatenteil hat eine 2-MiB-Grenze. Im bestehenden Incident-Store gelten bis zu zwei Snapshots. TTS-Evidenz läuft ab 45 Minuten nach Beginn der Erfassung ab. Eine geöffnete Classic-Ansicht bereinigt abgelaufene TTS-Evidenz, sonst erfolgt die Bereinigung beim Zugriff. Die normale Wiedergabe darf ihren flüchtigen Player-Cache weiter nutzen, ohne gelöschte Diagnosedateien erneut zu archivieren. Hashing und ZIP-Aufbau benötigen vorübergehend Speicher in Größenordnung der bearbeiteten Audiodaten. Der Player wartet darauf nicht. Für WebKit kann die Snapshot-Ablage zusätzlich Bytekopien benötigen.

Das erweiterte Manifest `5.2.7+tts-evidence-v1` verknüpft Mikrofonaufnahmen unter `audio/`, TTS-Dateien unter `tts/`, Zieltexte in `report.json` und TTS-Dateien bzw. Player-Ereignisse unter `manifest.tts`. Vor dem Export werden Turn und Attempt, Zuordnung der Generierung, Dateigröße, zulässiger MIME-Typ und der erneut berechnete SHA-256 geprüft. Fehlende, nicht zuordenbare, verfälschte oder budgetbedingt ausgelassene Dateien erscheinen als Lücken. Der technische Standardreport enthält keine dieser Audiohashes, Inhalte oder Player-Asset-IDs. Es gibt keine neue externe Übertragung.

## Lokaler Hörvergleich und Benchmark-Kompatibilität

Mit Node 22 lässt sich ein eigenes freigegebenes ZIP direkt öffnen. Der Viewer verwendet die bestehende lokale Review-Server-Infrastruktur, bindet ausschließlich an Loopback und extrahiert keine Dateien auf die Festplatte.

```sh
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/review-translator-evidence.mjs /pfad/zum/translator-diagnostic.zip
```

Anschließend die ausgegebene Adresse öffnen. Pro Turn stehen Mikrofonaufnahme, Transkript, Zieltext, TTS-Audio und Player-Ereignisse zusammen. ZIP und Browseransicht können vertrauliche Texte enthalten. Vor weiterer Weitergabe Inhalt und Empfänger prüfen und den Server nach Gebrauch beenden.

Der Q3-Importer akzeptiert weiterhin `5.2.7`. Er prüft bei erweiterten ZIPs zusätzlich erlaubte TTS-Mitglieder, Hashes, Zuordnung und Abschlüsse. Nur Mikrofonaufnahmen gehen in den STT-Korpus ein. Der Q5-Blindreview-Pfad für synthetische Modellvergleiche bleibt mit der vorhandenen Oberfläche separat. Der neue Viewer teilt den lokalen Server, verwendet jedoch keine verblindete Bewertung von Incident-Audio.

## Rollback und geschützte Azure-Preview

Bei einem lokalen Problem die Audioevidenz ausschalten oder löschen. Der Rollback im Code kann den TTS-Beobachter und das erweiterte Exportangebot ausblenden, während technische Reports, Kontofilter, Löschsperren und Pending Audio bestehen bleiben. Beim Rückgang auf Q6b.1 mit bereits vorhandener TTS-Evidenz zuerst die erweiterte Evidenz im Browser widerrufen und löschen. Eine bereits heruntergeladene ZIP-Datei muss der Nutzer separat löschen.

Die Preview bleibt aus. Nach Datenschutzfreigabe Vercel Deployment Protection und zugelassene Testkonten prüfen, dann die Preview mit synthetischem Material pro Sprache aktivieren. Als bevorzugte Einstellung Azure Katja für Deutsch und Azure Daudi für Kiswahili wählen. OpenAI bleibt eine bewusst konfigurierte Alternative. Die Gateway-Konfiguration darf bei Fehlern keinen Zieltext automatisch an einen anderen Anbieter weiterleiten. Die OpenAI-Pfade für STT und Übersetzung bleiben bestehen.

Für die Preview-Abnahme in Chromium und WebKit je Sprache WAV-Zuordnung und Wortlaut anhand synthetischer kurzer und langer Texte prüfen. Pause, Fortsetzung, Cache, Stop zwischen Segmenten, verspätete Antworten und Quota-Fehler separat nachstellen. Mit zwei isolierten Konten Widerruf und Export während eines laufenden Vorgangs prüfen. Vor echten Gesprächsinhalten Auftragsverarbeitung, Regionen, Aufbewahrung, Hinweise, Testzugang und Quota-Verantwortung freigeben. Unabhängige Sprachbewertung und Bestätigungssatz bleiben offen. `de-04` soll mit Wort- und Zeitmarke unabhängig nachgehört werden.

## Git und Validierung

Q6b.1 ist im lokalen Commit `2c276d6` gesichert. Private Laufjournale, Audios, Bewertungen und Zugangsdaten waren nicht Bestandteil des Commits. Q6b.2 liegt zur Abnahme im Arbeitsbaum.

- Vitest vollständig **1.471/1.471** in 239 Dateien. Die neuen Fälle prüfen OpenAI-/Azure-Metadaten, Datei-Hashes und geänderte Bytes, Cache-Replay, Stop, Pause, Fortsetzung, verspätete Generierung, Segmentende, widerrufene Hash-Berechnung, Ablauf, Speicherkappen und WebKit-Snapshots über Kontowechsel. Die Q6b.1-Tests für Löschfehler und Wiederaufnahme bleiben Teil der Suite.
- Node-Benchmark- und Runner-Tests **42/42**. Legacy-Import, erweitertes Paket, separater Mikrofonbestand und der sichere lokale Viewer sind geprüft.
- TypeScript, gezieltes ESLint, Produktionsbuild **66/66** und Git-Whitespace-Prüfung bestanden. SEC-01 **9/9** mit isoliertem lokalem Supabase und leeren Provider-Schlüsseln.
- Die **finale Chromium-/WebKit-Abnahme ist mit 12/12 bestanden**, je sechs Fälle, ohne Fehler, Skips oder Blockaden. Der Browserfall prüft das tatsächlich heruntergeladene ZIP bytegenau gegen das gemockte TTS-WAV, den SHA-256, Pause und Fortsetzung, Stop, Cache-Replay ohne zweite Synthese und das Fehlen von Asset-ID und Hash im technischen Report. Die bestehenden Browserfälle für Abbruch, Pending Audio und Kontowechsel bestanden ebenfalls.
- Die Abschlussprüfung hat den letzten Browserlauf mit dem aktuellen Teststand und die vorhandenen Build-, Unit-, Benchmark- und SEC-01-Ergebnisse mit den jeweils geprüften Dateien abgeglichen. Seitdem wurden nur Abschlussbericht und Roadmap ergänzt. Eine erneute Browser- oder Sicherheitsprüfung war für diesen Stand nicht erforderlich. Kein Provider-Aufruf, produktiver Datenzugriff, Tarifwechsel, Push, Deployment oder Aktivierung einer Preview.
