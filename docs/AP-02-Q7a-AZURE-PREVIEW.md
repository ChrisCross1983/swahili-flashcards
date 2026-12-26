# AP-02.Q7a · Geschützte Azure-TTS-Preview

Q6b.2 ist im lokalen Commit `868d1fd` gesichert. Die Azure-Preview ist lokal vorbereitet. Für einen neuen Preview-Nutzer gilt Tempo **1,0** und der Standard-Stimmplatz; Änderungen daran werden getrennt von den normalen Kontoeinstellungen gespeichert. Der Produktdefault bleibt 0,85. STT und Übersetzung verwenden die vorhandenen OpenAI-Pfade. Der TTS-Wechsel betrifft Classic und Live V2; der alte Live-V1-Pfad ist außerhalb dieses Routings.

## Vercel-Konfiguration

Alle neu zu setzenden Werte ausschließlich für **Preview auf `ap-02/translator-reliability-ux`** vorsehen. Vor einer separaten Freigabe weder konfigurieren noch deployen. Vercel Deployment Protection aktivieren, Zugriff auf freigegebene Testkonten begrenzen und die Preview mit isolierten Testdaten verbinden. Die authentifizierte Anwendungsroute ergänzt den Deployment-Schutz. [Vercel Deployment Protection](https://vercel.com/docs/deployment-protection)

| Variable | Erforderlicher Wert für die geschützte Vorschau | Typ | Scope |
|---|---|---|---|
| `VERCEL_ENV` | `preview`, automatisch von Vercel | System | Preview |
| `TRANSLATOR_AZURE_PREVIEW_ENABLED` | `true` nach Freigabe | Config | Branch-Preview |
| `TRANSLATOR_TTS_PROVIDER_DE`, `TRANSLATOR_TTS_PROVIDER_SW` | je `azure`. Bewusste Alternative je Sprache `openai`. | Config | Branch-Preview |
| `TRANSLATOR_AZURE_VOICE_DE` / `TRANSLATOR_AZURE_VOICE_DE_ALT` | `de-DE-KatjaNeural` / `de-DE-ConradNeural` | Config | Branch-Preview |
| `TRANSLATOR_AZURE_VOICE_SW` / `TRANSLATOR_AZURE_VOICE_SW_ALT` | `sw-TZ-DaudiNeural` / `sw-TZ-RehemaNeural` | Config | Branch-Preview |
| `AZURE_SPEECH_REGION` | `germanywestcentral` | Config | Branch-Preview |
| `AZURE_SPEECH_KEY` | Schlüssel zu `swady-speech` (F0) | Secret | Branch-Preview |
| `OPENAI_API_KEY` | vorhandener, für die Preview freigegebener OpenAI-Projektschlüssel | Secret | Preview |
| `NEXT_PUBLIC_TRANSLATOR_REMOTE_DIAGNOSTICS_ENABLED` | `false` oder ungesetzt | Config | Branch-Preview |
| `NEXT_PUBLIC_TRANSLATOR_TTS_MODE`, `TRANSLATOR_TTS_DISABLED`, `TRANSLATOR_STT_PREVIEW_PROFILE` | ungesetzt für diese Abnahme. Kein Legacy-Modus, kein Abschalten von TTS, kein abweichendes STT-Profil. | Config | Branch-Preview |

Keine Variable für das Tempo: Der vorhandene Player trägt 1,0 als Azure-Preview-Startwert. Vorhandene Supabase-Variablen für die isolierte App behalten (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`). Letzteres bleibt ein Server-Secret. Für Production und main sind keine Änderungen vorgesehen. [Vercel-Systemvariablen](https://vercel.com/docs/environment-variables/system-environment-variables)

## Schutz und Freigabe

- Der Sprachendpunkt routet pro Zielsprache serverseitig. Der Browser verwendet nur Stimmplätze und opake Cache-Profile. Provider, Modell und tatsächliche Stimme sind in der TTS-Diagnostik nachvollziehbar. Auf Azure-429 oder Timeout folgen eine kontrollierte Fehlermeldung und kein automatischer zweiter Anbieteraufruf. Cache-Replay verwendet vorhandenes Audio.
- F0 gilt gemeinsam für beide Sprachen. Azure begrenzt Echtzeit-TTS auf 20 Transaktionen pro 60 Sekunden sowie monatlich 500.000 Neural-Zeichen im Free-Tarif. Regionale Kapazität kann ebenfalls 429 auslösen. Die App wertet 429 aus und hält keine verteilte Quota-Buchhaltung. Vor Freigabe Tarif und Restkontingent im Portal prüfen, Pilot auf die zugelassenen Konten und das unten stehende Drehbuch begrenzen, danach Nutzung prüfen. Kein automatischer Tarifwechsel. [Azure-Quotas](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/speech-services-quotas-and-limits) · [Azure-Preise](https://azure.microsoft.com/en-us/pricing/details/speech/)
- Der lokale Opt-in erlaubt die Aufbewahrung von Text und Audio zu Diagnosezwecken. Separat bestätigt wird der ZIP-Download. Die Opt-ins sind ans Konto gebunden, Widerruf sperrt zuvor freigegebene Evidenz und stößt Löschung an. Standardreports enthalten keine Gesprächsinhalte. Die Remote-Diagnose bleibt ausgeschaltet. Pending Audio ist Wiederaufnahme und kein Azure-Evidenzspeicher.
- Der lokale Opt-in gibt die Verarbeitung durch Azure nicht frei. Vor realen Gesprächsinhalten Verantwortliche, Auftragsverarbeitung, regionale Verarbeitung und Aufbewahrung für den tatsächlichen Azure- und OpenAI-Account, Nutzerhinweise, Berechtigte, Freigabe und Löschweg dokumentieren. Azure erhält im vorbereiteten TTS-Pfad den Zieltext, während STT und Übersetzung weiterhin OpenAI nutzen. Browser-Abschluss und HTTP-Zeit belegen kein menschliches Hören. Die unabhängige Sprachabnahme und der Holdout stehen aus.

## Abnahmedrehbuch für Christian

Nach gesonderter Freigabe dieselben synthetischen Sätze auf **Mac Chrome** und **iPhone Safari** sprechen. Erst im geschützten Testkonto prüfen, dass Tempo 1,0 und Standardstimme gewählt sind. Pro Test Zieltext, verständliche Pflichtinformationen, wahrgenommenen Start und vollständiges Ende prüfen. Bei auffälligen Wörtern einen Zeitbereich und die gehörte Version notieren. Einstellungen und Inhalte nur in der Test-Preview verwenden.

| Fall | Exakt zu sprechender Satz | Beobachtung |
|---|---|---|
| 1 | „Bitte zahlen Sie fünfzehntausend tansanische Schilling.“ | DE → SW, Betrag erhalten, Daudi beim automatischen Start. |
| 2 | „Tukutane saa moja jioni mbele ya duka.“ | SW → DE, 19 Uhr, Katja manuell starten. |
| 3 | „Öffne das Ventil noch nicht. Stell zuerst das Wasser ab.“ | Verneinung und Reihenfolge. Pause, Fortsetzen, Stop und Replay aus dem Cache. |
| 4 | „Mwambie Asha anunue ndizi nne, si tano.“ | `mwambie`, `nne`, Empfängerin und vier statt fünf. |
| 5 | „Bring morgen zuerst den Wagen zu Baraka. Sag ihm, dass die Bremse nur bei Regen quietscht. Falls die Ersatzteile fehlen, soll er noch nichts ausbauen. Ruf mich anschließend an.“ | Lange Ausgabe, Reihenfolge und Wortlautabhängigkeit. Zuhören bis zum natürlichen Ende. |
| 6 | „Tafadhali usifunge mlango. Nitafika baada ya dakika kumi.“ | Mit leisem künstlichem Hintergrundgeräusch, etwa einem Ventilator. Verneinung und zehn Minuten. Einmal Alternative wählen und Wirkung notieren. |
| 7 | „Das Paket kommt morgen um zehn Uhr.“ Dann „Usiiweke nje.“ | Zwei schnelle Turns, keine alte Antwort an den zweiten Turn binden. Einen zusätzlichen Aufnahmestart bewusst abbrechen. |
| 8 | „Sijakubali bei hiyo.“ | Mit lokaler Einwilligung technisches JSON und nach Bestätigung ZIP prüfen. Widerrufen und neuen Export versuchen. Übersetzung bleibt im Gespräch sichtbar. |

Bei Provider-Ablehnung oder Quota-Stopp den Pilot unterbrechen und den technischen Fehler dokumentieren. Keine automatische Wiederholung auslösen. Rollback über `TRANSLATOR_AZURE_PREVIEW_ENABLED=false` oder `TRANSLATOR_TTS_PROVIDER_DE/SW=openai`, danach Preview neu laden. Diagnose-Widerruf und Löschung bleiben separat verfügbar.

Die vorgemerkten UI/UX-Arbeiten bleiben im Folgepaket. Dazu gehören verständliche Stimmen- und Tempoauswahl, konsistentes Fokus-/Hover-/Touch-Verhalten, einklappbarer Verlauf und ein klarer Reportbereich.

## Technische Abnahme

Die serverseitigen gemockten Route-Tests prüfen alle vier Stimmen bei Tempo 1,0, die OpenAI-Alternative, Preview-/Produktionsgrenze, 429, 504 und den Verzicht auf automatische Anbieterausweichung. In der Browser-Preview werden die HTTP-Antworten der App gemockt; sie prüft Bedienung und Evidenz, ohne Azure zu kontaktieren. Produktive Provider-Performance und Klang sind aus diesen Prüfungen nicht ableitbar. SEC-01 9/9 aus Q6b.2 übernommen, da seine Sicherheitsregeln, Routen und Infrastruktur unverändert sind.

- **52/52 gezielte Vitest-Tests** und **12/12 Preview-Browserfälle** (6 Chromium, 6 WebKit) bestanden. Das Browserpaket prüft Tempo, getrennte Cache-Profile je Richtung, schnelle Folgeturns, Aufnahmeabbruch, Pause/Stop/Replay, Kontowechsel, verspätete Antworten sowie TTS-Datei und Hash im bestätigten ZIP. Die Browser- und Gateway-Mocks sind getrennte Prüfebenen und ersetzen keinen Live-Provider-Test.
- Produktionsbuild mit Platzhalterdiensten einschließlich TypeScript, gezieltes ESLint und Git-Whitespace-Prüfung bestanden. Die tatsächlich lokal konfigurierten OpenAI- und Azure-Schlüsselwerte wurden in den statischen Client-Bundles nicht gefunden. Keine Provider-Aufrufe, keine produktiven Zugriffe, keine Preview-Aktivierung und kein Deployment.
