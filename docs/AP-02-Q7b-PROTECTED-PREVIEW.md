# AP-02.Q7b · Geschützte Azure-Preview

Q7a ist als `4f1a2e3` auf `ap-02/translator-reliability-ux` gesichert und zu GitHub gepusht. GitHub bestätigt `4f1a2e3` auf dem Feature-Branch und `eeece0c` auf `main`. Vor dem Push wurden die Dateipfade und Änderungen aller neun ausstehenden Commits geprüft. Die Prüfung ergab keine privaten Audio-, Diagnose- oder Ergebnisdateien, keine Treffer auf die lokal hinterlegten Azure-, OpenAI- und Supabase-Server-Schlüsselwerte und keine Treffer auf die geprüften Zugangsdatenmuster. Versionierte synthetische Testkorpora gehören zum Code. Der lokale Git-Index ist leer. Die bereits vorhandenen Roadmap-Änderungen zu Q3c und SEC-01 wurden aus dem Q7a-Commit herausgehalten.

Die authentifizierte Vercel-CLI bestätigte die bestehende Zuordnung zum Projekt `swahili-flashcards` und die GitHub-Verknüpfung. `main` ist die Production Branch. Vercel Authentication war bereits aktiv. Der Feature-Branch hatte keine zugeordnete benutzerdefinierte Domain und die Projektmetadaten zeigten keine Schutz-Ausnahmen. Ein anonymer Aufruf der vorherigen Preview erreichte die Zugriffssperre. Die technische Q7a-Abnahme mit 52 gezielten Vitest-Tests, 12 Browserfällen in Chromium und WebKit sowie dem Produktionsbuild gilt weiter.

Für diesen Feature-Branch wurden die Azure-Werte eingetragen, Remote-Diagnostik deaktiviert und der vorhandene branchspezifische STT-Profil-Override entfernt. Die ursprünglichen Projektvariablen stellten Preview und Production dasselbe Supabase-Backend und denselben OpenAI-Schlüssel bereit. Das erste Preview-Deployment wurde deshalb mit Platzhaltern ausgeliefert.

Das erste Vercel-Deployment `dpl_CzAUu5xMiwzcrSFMoNzC6HYCWneD` für `4f1a2e3` meldete **Ready** und war als Preview eingeordnet. Jeweils drei anonyme `HEAD`-Anfragen auf `/translator`, `/login` und `/api/translator/speech` führten mit HTTP 302 zur Vercel-Anmeldung. Die Prüfung umfasste den [Branch-Alias](https://swahili-flashcards-git-ap-0-3cfc24-chriscross-projects-79715c15.vercel.app/translator) und die [ursprüngliche Preview](https://swahili-flashcards-c6mq3f63a-chriscross-projects-79715c15.vercel.app/translator).

## Isoliertes Testprojekt

Nach Bestätigung von Free-Tarif, Spend Cap und freiem Projektplatz wurde das eigenständige Projekt `swahili-flashcards-q7b` in Frankfurt (`eu-central-1`) angelegt. Die lokale leere Baseline und die 17 vorhandenen Migrationen wurden ohne Seed und ohne Production-Daten angewendet. Ein anschließender Dry-Run zeigte keine ausstehenden Migrationen. Die öffentliche Selbstregistrierung ist deaktiviert. Die Anmeldung des administrativ bestätigten synthetischen Testkontos wurde über Supabase Auth erfolgreich geprüft. Das lokale Login liegt in einer ausschließlich für den Eigentümer lesbaren, Git-ignorierten Datei unter `.vercel/q7b-test-login.env`.

Eine Kontrollabfrage im Testprojekt ergab 18 registrierte Schema-Schritte, ein synthetisches Konto und null Karten. Vercel verwendet auf dem Preview-Branch die URL und die Schlüssel des neuen Projekts. Der Neubau für `4f1a2e3` meldete **Ready**. Branch-Alias und Deployment-URL leiteten anonyme Aufrufe von `/translator`, `/login` und `/api/translator/speech` jeweils mit HTTP 302 zur Vercel-Anmeldung. Production blieb auf `eeece0c`. [Supabase-Preview vor Hinterlegung des separaten OpenAI-Schlüssels](https://swahili-flashcards-d3jhemii2-chriscross-projects-79715c15.vercel.app/translator)

Der lokale Benchmark-Schlüssel war identisch mit dem Vercel-Production-Schlüssel und wurde daher nicht übernommen. Der anschließend bereitgestellte Schlüssel des getrennten OpenAI-Testprojekts wurde ausschließlich als sensitiver `OPENAI_API_KEY` für den Q7b-Branch gespeichert. Das neue Deployment `dpl_Ap1P56xUdmKUQUgNocwTXVTnD8Gd` für `4f1a2e3` meldet **Ready**. Der aktuelle Branch-Alias und seine feste URL antworteten anonym mit HTTP 302 zur Vercel-Anmeldung. Das Production-Deployment blieb auf `eeece0c`. [Aktuelle Branch-Preview](https://swahili-flashcards-git-ap-0-3cfc24-chriscross-projects-79715c15.vercel.app/translator) · [Feste Deployment-URL](https://swahili-flashcards-9u7r4agnx-chriscross-projects-79715c15.vercel.app/translator)

## Integrierter Test mit synthetischem Audio

Für den ersten Live-Test meldete sich Chromium mit dem synthetischen Konto am isolierten Supabase-Projekt an und erreichte die lokale Übersetzeroberfläche. Der lokale Next.js-Prozess verwendete denselben Anwendungscode, dieselben Modelle und die Q7b-Providerkonfiguration. Chromium übergab bereits erzeugte synthetische Q5-Entwicklungsclips an den regulären Classic-Upload-Endpunkt. Der zurückgegebene Zieltext wurde an den regulären TTS-Endpunkt übergeben.

| Fall und synthetische Eingabestimme | STT | Übersetzung | Azure erstes Byte / vollständig | TTS-Zielstimme | Audiodauer und Browserende |
|---|---:|---:|---:|---|---|
| Deutsch → Kiswahili, `de-02`, Katja | 2,658 s | 7,226 s | 1,745 / 7,443 s | `sw-TZ-DaudiNeural` | 6,223 s, `ended` |
| Kiswahili → Deutsch, `sw-02`, Daudi | 2,793 s | 2,299 s | 1,121 / 3,089 s | `de-DE-KatjaNeural` | 3,813 s, `ended` |
| Kiswahili → Deutsch, `sw-02`, gezielte Nachprobe mit Rehema | 2,947 s | 5,102 s | 1,006 / 4,457 s | `de-DE-KatjaNeural` | 2,863 s, `ended` |

Alle sechs App-Requests lieferten HTTP 200. Die Anwendung meldete `gpt-4o-mini-transcribe` ohne Fallback, `gpt-5.6-terra` für die Übersetzung und `azure-speech-standard-neural` mit den erwarteten Stimmen bei Tempo 1,0. Azure meldete keinen separaten Modell-Snapshot. Alle drei WAV-Dateien hatten vollständige RIFF-Längen und wurden als Mono-PCM mit 24 kHz und 16 Bit abgespielt. Die Browser-Downloadzeiten für TTS lagen bei 8,198 s, 3,560 s und 5,057 s. Das Browserereignis `ended` bestätigt das Medienende. Die menschliche Hörbewertung steht aus.

- **Deutsch → Kiswahili.** „Ich zahle höchstens 25.000 Tansania-Schilling für beide Reifen“ wurde vollständig transkribiert. „Nitalipa si zaidi ya shilingi elfu ishirini na tano za Tanzania kwa matairi yote mawili“ erhielt Preisobergrenze, Währung und beide Reifen.
- **Kiswahili → Deutsch.** Bei „Nipe ndizi nne na maembe mawili, tafadhali“ lieferte das Daudi-Audio das Transkript „Niipendizine na maembe mawili tafadhali.“ Die Übersetzung gab dafür „eine Aubergine und zwei Mangos“ aus. Beim Rehema-Audio lautete das Transkript „Nipe ndivyo na maembe mawili, tafadhali.“ Die Übersetzung ließ die vier Bananen weg und ergänzte „auch zwei Mangos“. Der Bedeutungsverlust war somit bereits im STT sichtbar. Die Übersetzung trug ihn in die TTS-Eingabe weiter und ergänzte Teile ohne hinreichende Grundlage. Zwei synthetische Stimmen erlauben keine allgemeine STT-Qualitätsaussage.

Für die drei synthetischen Turns wurden 0,375 USD des Planbudgets von 0,50 USD reserviert. Der STT-Minutenrichtwert für 12,70 Sekunden Eingabe beträgt rund 0,00064 USD. Mit angenommenen 400–1.000 Eingabe- und 30–100 Ausgabetokens pro Textübersetzung liegt die grobe OpenAI-Schätzung bei rund 0,005–0,012 USD. Die App lieferte für diesen Test keine abrechenbaren Tokenwerte. Der Rechnungsbetrag bleibt unbestätigt. An Azure gingen drei Syntheseanfragen mit zusammen 176 geschätzten Textzeichen, vorgesehen innerhalb des F0-Kontingents. [OpenAI-Preisliste](https://developers.openai.com/api/docs/pricing?tab=suite) · [Terra-Modellpreise](https://developers.openai.com/api/docs/models/gpt-5.6-terra#pricing) · [Azure Speech-Kontingente](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits)

### Browserabnahme direkt auf Vercel

Nach Bereitstellung des temporären Freigabelinks erreichte WebKit den geschützten Übersetzer auf dem gehosteten Deployment `dpl_Ap1P56xUdmKUQUgNocwTXVTnD8Gd`. Das Passwort-Login des synthetischen Kontos am isolierten Supabase-Projekt lieferte HTTP 200. Für zwei Uploads verwendete der Browser dieselben WAV-Bytes wie im lokalen Test in den Fällen `de-02` und `sw-02` mit Daudi-Eingabe. Beide Übersetzungs- und TTS-Aufrufe lieferten HTTP 200. WebKit spielte beide vollständigen WAV-Dateien bis zum gemeldeten `ended` ab. Die Aufnahme am echten Mikrofon, der Realtime-Pfad und die menschliche Hörbewertung bleiben Teile der praktischen Geräteabnahme.

Chromium erreichte nach dem Öffnen des Freigabelinks und dem synthetischen Supabase-Login ebenfalls `/translator` mit HTTP 200. Die ersten automatisierten Chromium-Versuche endeten vor dem Live-Aufruf durch Timeouts beim Warten auf die Navigation. Die anschließende phasenweise Anmeldung erreichte alle Prüfstellen ohne Provider-Aufruf. Der bezahlte Durchlauf auf Vercel wurde ausschließlich in WebKit ausgeführt.

| Gehosteter Fall | STT | Übersetzung | Upload-Route gesamt | Azure erstes Byte / vollständig | Browser-Download | Audio und Stimme |
|---|---:|---:|---:|---:|---:|---:|
| DE → SW, `de-02` | 1,189 s | 1,862 s | 4,867 s | 0,536 / 0,938 s | 3,608 s | 6,881 s, Daudi |
| SW → DE, `sw-02` | 1,221 s | 1,079 s | 4,437 s | 0,451 / 0,741 s | 2,305 s | 3,150 s, Katja |

STT meldete in beiden WebKit-Fällen `gpt-4o-mini-transcribe` ohne Fallback, die Übersetzung `gpt-5.6-terra`. Azure lieferte Mono-PCM mit 24 kHz/16 Bit bei Tempo 1,0. DE → SW erhielt erneut 25.000 Tansania-Schilling, Preisobergrenze und beide Reifen. Bei SW → DE lautete das gehostete Transkript „Niipendezine na maembe mawili tafadhali.“ Die Ausgabe „Bitte geben Sie mir zwei leckere Mangos“ ließ die vier Bananen weg und fügte „leckere“ hinzu. Der Fehler ist mit denselben Eingabebytes im gehosteten Lauf reproduziert.

Die zwei Live-Fälle auf Vercel nutzten die verbliebene Planreserve von 0,125 USD. Zusammen mit dem lokalen Lauf beträgt die Planreserve 0,50 USD. Für 8,85 Sekunden STT und zwei Textübersetzungen liegt die grobe zusätzliche OpenAI-Schätzung unter denselben Tokenannahmen bei 0,003–0,008 USD. Hinzu kamen zwei Azure-Synthesen mit zusammen 139 geschätzten Textzeichen im vorgesehenen F0-Kontingent. Es liegen keine bestätigten Rechnungswerte vor. Vor einem weiteren automatisierten Provider-Vergleich das neue Planbudget festlegen.

## Praktische Abnahme für Christian

1. Die geschützte Branch-Preview mit dem zugelassenen Vercel-Konto öffnen. Anschließend in der App mit dem synthetischen Konto aus der lokalen Datei `.vercel/q7b-test-login.env` anmelden.
2. Auf Mac Chrome und iPhone Safari mit Standardstimme und Tempo 1,0 beginnen. Zuerst „Ich zahle höchstens fünfundzwanzigtausend tansanische Schilling für beide Reifen“ sprechen. In der Kiswahili-Ausgabe Preisobergrenze, Betrag und beide Reifen kontrollieren. Danach „Nipe ndizi nne na maembe mawili, tafadhali“ sprechen. Im Transkript explizit `ndizi nne` prüfen und als deutsches Ergebnis vier Bananen und zwei Mangos erwarten.
3. Die weiteren Fälle im [achtteiligen Testdrehbuch](AP-02-Q7a-AZURE-PREVIEW.md#abnahmedrehbuch-für-christian) durchführen. Bei einem Bedeutungsfehler als Erstes Transkript, dann Zieltext und Audio getrennt vergleichen. Betrag, Uhrzeit, Verneinung und Anweisungsreihenfolge getrennt notieren. Auf Serientests bei Quota-Fehlern oder Timeouts verzichten. Bis zur gesonderten Datenschutzfreigabe ausschließlich synthetische Inhalte verwenden.

## Befund zum Kiswahili-Upload

Im aktiven Q7b-Branch ist `TRANSLATOR_STT_PREVIEW_PROFILE` weder auf Branch-Ebene gesetzt noch von einem allgemeinen Preview-Scope geerbt. Der Q7b-Aufbau hatte den älteren Override entfernt, um den Standardpfad für die Azure-Abnahme zu verwenden. `resolveUploadSttPolicy` wählt daher `gpt-4o-mini-transcribe` für Upload und `whisper-1` als technische Alternative. Die explizite Richtung SW → DE übergibt `language: "sw"` an Mini. Eine lokale Reproduktion mit dem echten Guard stuft beide fehlerhaften Transkripte aus dem Q7b-Entwicklungstest als `clear` und `unreviewed` ein. Die Plausibilitätsprüfung erfasst strukturelle Auffälligkeiten wie Schleifen und leere Transkripte. Sie kann einen kurzen, plausiblen Satz mit verlorener Mengenangabe ohne Referenz nicht erkennen. Der fehlende Fallback erklärt daher keinen ausgefallenen technischen Schutz. Die fehlerhafte Wortgruppe ist bereits im STT nachweisbar.

Q3b verglich im Upload sechs Kiswahili-Aufnahmen pro Modell mit identischen Bytes. Für `gpt-transcribe` sank die WER von 62,8 % auf 46,5 % und die CER von 16,4 % auf 8,6 %. Die Pflichtfakten stiegen von 7/10 auf 9/10. Über beide Sprachen stieg der Median von 977 auf 1.050 ms und P90 von 1.576 auf 2.648 ms. Die geschätzten Upload-Kosten stiegen von 0,00271 auf 0,00479 USD je Audiominute. Für Deutsch ging die WER von 1,0 % auf 2,9 % hoch, bei beiden Modellen mit 11/11 Pflichtfakten. Die kleine Studie verwendete keine Sprachhinweise und enthält keine Annahme darüber, ob `ndizi nne` im Q7b-Clip korrekt erkannt wird. [Q3b-Ergebnisse](AP-02-Q3b-STT-RESULTS.md)

Für eine gezielte Nachprüfung einen separaten geschützten Preview-Stand auf demselben Commit und mit isoliertem Testbackend verwenden. Den serverseitigen Branch-Wert `TRANSLATOR_STT_PREVIEW_PROFILE=gpt-transcribe-upload` setzen. Im Classic-Upload dieselben synthetischen WAV-Bytes mit expliziter Richtung SW → DE senden, etwa den Q7b-Fall `sw-02`; der Request an `gpt-transcribe` erhält dann `languages: ["sw"]`. Im Report `audio_upload`, die angefragte Modell-ID, einen eventuellen Mini-Fallback, das Transkript und die beiden Mengen prüfen. Die Modellwahl verlangt Vercels Systemwerte `VERCEL=1` und `VERCEL_ENV=preview`. Je STT-Anfrage gelten 25 s Timeout, keine SDK-Wiederholung und die vorhandene einzelne Mini-Alternative für berechtigte Fallback-Fälle. Der bestehende Flag gilt für sämtliche Upload-Sprachen dieser Preview einschließlich AUTO. Für eine dauerhafte Beschränkung auf explizites Kiswahili müsste die serverseitige Policy zusätzlich die Quellsprache erhalten und berücksichtigen. WebRTC verwendet weiterhin `gpt-live-transcribe` und das WebSocket-Replay aus Q3b ist ein separater Transportnachweis. Den Q7b-Baseline-Stand und Production für diese Untersuchung beibehalten. [Q3c-Konfiguration und Rückfall](AP-02-Q3c-STT-PREVIEW.md#exakte-preview-konfiguration-und-rückfall)

## Freigabe für private Gesprächsinhalte

In dieser Preview beginnt die Abnahme mit synthetischen Sätzen und isolierten Testkonten. Azure erhält im TTS-Pfad den übersetzten Zieltext und die Syntheseparameter im SSML-Request an `germanywestcentral.tts.speech.microsoft.com`. Die Mikrofonaufnahme wird über die bestehende OpenAI-STT-Verarbeitung verarbeitet und der Text über die bestehende OpenAI-Übersetzung. Der lokale Diagnose-Opt-in regelt die Aufbewahrung von Text und Audio auf dem Gerät. Das erweiterte ZIP erfordert eine weitere Bestätigung. Remote-Diagnostik bleibt für die Preview ausgeschaltet. [Microsoft REST-Referenz](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-text-to-speech)

Vor dem ersten privaten Gespräch muss die für den Betrieb verantwortliche Person dokumentiert freigeben, welche Gesprächsinhalte zu welchem Zweck und auf welcher Rechtsgrundlage verarbeitet werden dürfen. Dazu gehören insbesondere die Nutzerinformation für alle beteiligten Sprecher, die Rollen und anwendbaren Auftragsverarbeitungsbedingungen für Azure, OpenAI, Vercel und Supabase sowie die Prüfung der tatsächlichen Projekt-, Standort- und Vertragseinstellungen. Erfasst werden sollten Zugriffsberechtigungen, Unterauftragsverarbeiter, mögliche Transfers, Aufbewahrung einschließlich Logs, Löschung und das Vorgehen bei einem Incident. Bis dahin sind echte Namen, Adressen, Gesprächsmitschnitte und sonstige private Inhalte von der Preview-Abnahme ausgeschlossen. [Microsoft-DPA](https://www.microsoft.com/licensing/docs/view/Microsoft-Products-and-Services-Data-Protection-Addendum-DPA) · [Microsoft EU Data Boundary](https://learn.microsoft.com/en-us/privacy/eudb/eu-data-boundary-learn)

Microsoft beschreibt, dass bei Echtzeitsynthese mit vorgefertigten Stimmen Eingabetext und Ausgabeaudio in diesem Dienst nicht gespeichert werden. Die Region des Endpunkts beantwortet für sich allein weder Fragen zu Betriebsmetadaten und Supportzugriff noch zur Verarbeitung bei weiteren Dienstleistern. Die tatsächlichen Einstellungen und Vertragsbedingungen für das konkrete Konto sind zu prüfen. Zu den verbleibenden Risiken gehören zusätzlicher Zugriff durch Projektmitglieder, versehentliche Weitergabe von Gesprächsinhalten in einem Diagnose-ZIP und ein Transfer nach bewusster Auswahl eines anderen Providers. Die unabhängige Sprachabnahme und der Bestätigungskorpus bleiben separat offen. [Microsoft Speech, Datenverarbeitung](https://learn.microsoft.com/en-us/azure/foundry/responsible-ai/speech-service/text-to-speech/data-privacy-security)

## Einrichtung im Vercel-Dashboard

1. Das mit `ChrisCross1983/swahili-flashcards` verbundene Projekt `swahili-flashcards` öffnen. Die Production Branch muss `main` sein. Prüfen, dass der Feature-Branch ausschließlich eine Preview erzeugt und kein Production-Domain-Alias auf ihn zeigt.
2. Unter **Settings → Deployment Protection** den Schutz für die Preview-URLs prüfen. Vercel Authentication mit Zugriff für die vorgesehenen Tester verwenden und Ausnahmen sowie öffentliche Share-Links für die Preview ausschließen. Wenn die Einstellungen in diesem Projekt die gewünschte Isolierung nicht erlauben, hier anhalten. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection)
3. Unter **Settings → Environment Variables** die Tabelle anwenden und neue Werte auf **Preview → `ap-02/translator-reliability-ux`** beschränken. Den Azure-Schlüssel direkt im Dashboard aus dem Portal der Ressource `swady-speech` einsetzen. Den Tarif F0 und das verfügbare gemeinsame Kontingent prüfen. Für die übrigen Dienste nur freigegebene Preview-Projekte und Testkonten verwenden. Geerbte Preview-Werte für die drei unten aufgeführten optionalen Schalter auf Konflikte prüfen. [Vercel-Vorschauvariablen](https://vercel.com/docs/environment-variables) · [Azure Speech-Kontingente](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits)
4. Nach bestätigtem Schutz den geprüften Feature-Branch pushen. Der Push soll die Git-Preview für diesen Branch auslösen. Production weder deployen noch promoten.

   ```sh
   git push origin HEAD:refs/heads/ap-02/translator-reliability-ux
   ```

5. Unter **Deployments** die Branch-Preview vom Commit `4f1a2e3` öffnen und auf **Ready** prüfen. Sowohl die generierte Deployment-URL als auch den verwendeten Branch-Alias in einem privaten Browserfenster ohne Vercel-Anmeldung auf eine Anmeldesperre prüfen. Dann mit zugelassenem Vercel-Konto und isoliertem App-Testkonto die Übersetzeroberfläche öffnen. Diesen Erreichbarkeitstest ohne Mikrofonaufnahme, Übersetzungsaufruf oder Wiedergabe durchführen. Die geschützte Branch-URL und den Commit im Abnahmeprotokoll festhalten.
6. Die praktische Abnahme erst mit gesonderter Freigabe für die dabei anfallenden Provider-Aufrufe beginnen. Auf Mac Chrome und iPhone Safari das [Drehbuch mit acht synthetischen Fällen](AP-02-Q7a-AZURE-PREVIEW.md#abnahmedrehbuch-für-christian) ausführen. Die Auswertungsnotizen für beide Geräte getrennt erfassen. Bei 429 oder Timeout anhalten und den Fehler festhalten. Es gibt keinen automatischen Anbieterwechsel. Das F0-Kontingent wird von beiden Sprachen gemeinsam verbraucht.

### Variablen

Alle manuell eingetragenen Werte in der Tabelle gelten für diese Branch-Preview. Bereits vorhandene, korrekt isolierte Preview-Werte können weiterverwendet werden.

| Variable | Wert | Typ |
|---|---|---|
| `TRANSLATOR_AZURE_PREVIEW_ENABLED` | `true` | Server-Config |
| `TRANSLATOR_TTS_PROVIDER_DE` | `azure` | Server-Config |
| `TRANSLATOR_TTS_PROVIDER_SW` | `azure` | Server-Config |
| `TRANSLATOR_AZURE_VOICE_DE` | `de-DE-KatjaNeural` | Server-Config |
| `TRANSLATOR_AZURE_VOICE_DE_ALT` | `de-DE-ConradNeural` | Server-Config |
| `TRANSLATOR_AZURE_VOICE_SW` | `sw-TZ-DaudiNeural` | Server-Config |
| `TRANSLATOR_AZURE_VOICE_SW_ALT` | `sw-TZ-RehemaNeural` | Server-Config |
| `AZURE_SPEECH_REGION` | `germanywestcentral` | Server-Config |
| `AZURE_SPEECH_KEY` | Schlüssel von `swady-speech` | Server-Secret |
| `OPENAI_API_KEY` | Freigegebener Schlüssel des OpenAI-Preview-Projekts | Server-Secret |
| `NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED` | `false` | Client-Config |
| `NEXT_PUBLIC_SUPABASE_URL` | URL des isolierten Supabase-Testprojekts | Client-Config |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Öffentlicher Anon-Key desselben Testprojekts | Client-Config |
| `SUPABASE_URL` | URL desselben Testprojekts | Server-Config |
| `SUPABASE_SERVICE_ROLE_KEY` | Service-Role-Key desselben Testprojekts | Server-Secret |
| `VERCEL_ENV` | `preview`, durch Vercel gesetzt | System |

`NEXT_PUBLIC_TRANSLATOR_TTS_MODE`, `TRANSLATOR_TTS_DISABLED` und `TRANSLATOR_STT_PREVIEW_PROFILE` für diese Preview ungesetzt lassen. Die App startet mit Tempo 1,0 für die Azure-Preview, solange keine abweichende Preview-Präferenz gespeichert wurde. Die Option `openai` in den beiden TTS-Provider-Variablen schaltet die jeweilige Sprache bewusst auf `gpt-realtime-2.1-mini`. Die vorhandene OpenAI-Konfiguration für die Textübersetzung (`gpt-5.6-terra`) und STT (`gpt-live-transcribe` für Realtime, `gpt-4o-mini-transcribe` mit `whisper-1` als Upload-Alternative) bleibt bestehen. Die sprachabhängige Auswahl betrifft Classic und Live V2.

## Rollback

Bei Datenschutz- oder Betriebsproblemen zuerst den Zugriff auf die betroffene Preview sperren. Für den technischen Rückbau `TRANSLATOR_AZURE_PREVIEW_ENABLED=false` setzen oder eine einzelne Sprache bewusst auf `openai` stellen. Anschließend ausschließlich diese geschützte Branch-Preview neu deployen und deren Commit, Schutz und Einstellungen erneut prüfen. Alte, weiterhin erreichbare Azure-Deployments bei Bedarf separat sperren oder entfernen. Ein Wechsel auf OpenAI ist mit realen Inhalten erst nach der entsprechenden Freigabe möglich. Azure-Secrets bei Bedarf aus diesem Branch-Scope entfernen und bei Verdacht auf Offenlegung rotieren. Lokal gespeicherte Diagnoseevidenz wird über den bestehenden Widerruf gelöscht.

## Zugriffsaudit

Vercel-CLI und Vercel-API sind authentifiziert. Die bestehende Repository-Verknüpfung genügt, und die Vercel-CLI kann Variablen für den einzelnen Preview-Branch schreiben. Der Azure-Schlüssel wurde über die Standardeingabe als sensitiver Serverwert übergeben. GitHub ist per Git und dem bestehenden macOS-Credential-Helper erreichbar. Ein zusätzlicher GitHub-CLI-Login ist für diesen Ablauf entbehrlich.

Docker, Node, npm und der projektlokale Playwright-Aufruf sind verfügbar. Die Supabase-CLI kann Projektnamen und Organisationsmetadaten lesen, zeigt dabei aber weder den Tarif noch einen freien Projektplatz an. Ihr Telemetrie-Dateizugriff außerhalb des Arbeitsverzeichnisses löst im Sandbox-Modus `EPERM` aus. Die vorgesehenen Freigaben erlauben die normalen CLI-Abfragen. Die automatische Prüfung lehnte den direkten Abruf eines Supabase-Management-Tokens aus dem macOS-Schlüsselbund ab. Die reguläre CLI-Anmeldung blieb erhalten. Für diese Prüfung wurden keine Schutzregeln gelockert und keine dauerhaften Zugangsdaten in die Werkzeugkonfiguration kopiert.
