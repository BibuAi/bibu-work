# Entscheidungen Runde 1

Kurz festgehalten, wo die Vorgaben Spielraum ließen. Jeweils die einfachste Lösung.

## Aufbau

- **Ein öffentlicher Dienst.** Nur `web` hat einen Port. `web` leitet `/api/*` per Route Handler (mit Streaming für SSE) an `core` weiter. Better Auth läuft im Core unter `/api/auth`, Cookies gelten damit für die Web Domain. Webhooks erreichen den Core über `/api/hooks/<token>`.
- **Ein Dockerfile mit Targets** (`core`, `runner`, `web`) statt drei Dockerfiles, damit Abhängigkeiten nur einmal installiert werden. Das Box Image hat ein eigenes Dockerfile unter `box/` und wird vom Runner beim ersten Start über die Docker API gebaut. Ist `BOX_IMAGE` ein Registry Name und das Build Verzeichnis fehlt, wird es gezogen.
- **Firecrawl im Profil `firecrawl`.** `COMPOSE_PROFILES=firecrawl` ist in `.env.example` gesetzt. Für eine externe Instanz das Profil leeren und `FIRECRAWL_API_URL` plus `FIRECRAWL_API_KEY` setzen. Firecrawl bringt seine eigenen Abhängigkeiten mit (Redis, RabbitMQ, Postgres, Playwright). Das Redis gehört zu Firecrawl, BibuWork selbst nutzt nur Postgres.
- **Daten Volume mit festem Namen** (`bibuwork-data`, über `BIBU_DATA_VOLUME` änderbar). Der Runner mountet Projektordner per Docker Volume Subpath in die Box. Dafür braucht der Runner den echten Volume Namen, deshalb kein Compose Präfix. Docker Engine 26 oder neuer ist nötig.

## Agent und Jobs

- **Eigene Schleife statt `streamText` mit `maxSteps`.** Der Core ruft `LanguageModelV4.doStream` direkt auf. Ein Schritt ist genau ein Modellaufruf plus die Werkzeugaufrufe daraus. Danach kommt ein Prüfpunkt: Steuer Postfach lesen, Budget, Kosten, Fehlerschleifen, Pause und Abbruch. So bleiben alle Provider austauschbar und die Prüfpunkte liegen sauber zwischen den Schritten.
- **Pause wirkt am nächsten Prüfpunkt, Abbruch sofort.** Abbruch bricht Modellstream und laufende Werkzeuge per `AbortSignal` ab.
- **Nachrichten während eines Jobs** werden als Nachricht mit Art `steering` gespeichert und im Postfach (`inbox`) abgelegt. Der Agent sieht sie erst, wenn der Prüfpunkt sie als gelesen markiert. Der Empfang Run antwortet sofort ohne Werkzeuge in einem kurzen Modellaufruf. Ist der Job pausiert, setzt eine neue Nachricht ihn fort.
- **Thread Titel** kommen aus den ersten Worten der ersten Nachricht, ohne extra Modellaufruf.
- **Ereignisse** laufen über einen Event Bus im Prozess des Core. Es gibt genau einen Core, daher kein LISTEN/NOTIFY.
- **Wiederkehrende Aufgaben** laufen über einen pg-boss Zeitplan (jede Minute), der fällige Automatisierungen aus der Tabelle `automations` als pg-boss Jobs einreiht. Das hält beliebig viele Zeitpläne pro Nutzer verwaltbar (Liste, Pause, Löschen) und alles bleibt in pg-boss.
- **Watch** für Mail und Ordner arbeitet per Abfrage im eingestellten Intervall. Beim ersten Lauf wird nur der Stand gemerkt, Treffer gibt es erst für neue Mails und neue oder geänderte Dateien. Ordner liegen relativ zum Datenordner des Nutzers (zum Beispiel `projects/<id>/eingang`).
- **Workflows** laufen als ein Job in einem eigenen Thread. Jeder Schritt wird als Nachricht eingespielt, sobald der Agent den vorigen ohne weiteren Werkzeugaufruf abschließt. Parameter werden mit `{{name}}` eingesetzt.

## Werkzeuge und Permission Mode

- **Text:** Dateien im Projekt, `web_fetch`, `web_search`, HTML, Word, Memory, Wake ups.
- **Browser:** zusätzlich `browser` und MCP Verbindungen (MCP Server sprechen mit fremden Diensten, das passt zur mittleren Stufe).
- **Voll:** zusätzlich `shell` und Plugin Werkzeuge (beide führen Code in der Box aus).
- Nicht erlaubte Werkzeuge werden dem Modell nicht angeboten. `executeTool` lehnt trotzdem alles ab, was nicht im angebotenen Satz ist, und schreibt jeden Aufruf in `audit_log`. Der Permission Broker hängt später an `setPermissionBroker`.
- **Dateiwerkzeuge laufen über den Runner** (`fs.read`, `fs.write`, `fs.list`). Uploads, Downloads und Vorschau im Web liest der Core direkt vom gemeinsamen Volume. Später kann das für entfernte Runner ebenfalls über den RunnerClient gehen.
- **Browser Screenshots** gehen nur an die Oberfläche (Live Ansicht), das Modell bekommt Text, Links und Bedienelemente. Das funktioniert mit allen Providern gleich.
- **MCP:** nur entfernte Server (Streamable HTTP und SSE). Stdio Server würden fremden Code im Core starten, das passt nicht zur Zonen Trennung und kommt später in die Ausführungsebene.
- **Plugins** sind Ordner mit `plugin.json` (Name, Version, Beschreibung, Anweisungen oder `INSTRUCTIONS.md`, Werkzeuge mit Befehl). Installation per ZIP Upload oder durch Ablegen im Ordner `users/<id>/plugins` und „Ordner prüfen“. Plugin Werkzeuge laufen in der Box, der Plugin Ordner ist dort schreibgeschützt unter `/plugins/<name>` eingehängt, die Eingabe kommt als JSON über stdin und `BIBU_INPUT`.

## Modelle

- **ChatGPT Konto:** Device Code Flow und Anfragen wie im Codex CLI (`auth.openai.com/api/accounts/deviceauth/*`, Token Austausch mit `redirect_uri=/deviceauth/callback`, Anfragen an `chatgpt.com/backend-api/codex/responses` mit `store: false`, System Prompt als `developer` Nachricht, Header `originator`, `chatgpt-account-id`, `session-id`). Tokens liegen AES-GCM verschlüsselt in `chatgpt_tokens`, werden fünf Minuten vor Ablauf, bei 401 und alle 30 Minuten per pg-boss erneuert.
- **Austauschbarkeit:** Der Adapter `ChatGptLanguageModel` spricht nur mit einem `ChatGptTransport`. Ändert OpenAI den Endpunkt, wird nur der Transport ersetzt (`setChatgptTransportFactory`) oder per Env umgestellt (`CHATGPT_BASE_URL`, `CHATGPT_CLIENT_VERSION`).
- **Modellwahl ChatGPT:** Ohne Eintrag nimmt der Core das erste Modell aus der Modellliste des Backends (`/models`), wie das Codex CLI.
- **Kosten bei ChatGPT** werden als API Gegenwert geschätzt (Listenpreise, im Admin änderbar). So greifen Budget und Kostenspitzen auch beim Abo.
- **Eigene Schlüssel** dürfen Nutzer hinterlegen, solange der Admin das erlaubt (`allowUserKeys`). Sonst gilt der Schlüssel der Instanz.

## Sonstiges

- **Benachrichtigungen:** Ohne VAPID Werte in der Env erzeugt der Core beim ersten Start ein Schlüsselpaar und speichert es in `app_settings`.
- **Budget:** Monatslimit für Kosten und Tokens pro Nutzer in `user_limits`. Bei Erreichen werden neue Nachrichten mit HTTP 402 abgelehnt und laufende Jobs am nächsten Prüfpunkt pausiert. Die Oberfläche zeigt den Grund.
- **Box Rechte:** Box, Core und Runner laufen in dieser Runde als root im Container, damit es keine Rechteprobleme auf dem gemeinsamen Volume gibt. Das wird mit dem gehärteten Runner geändert.
- **Nur helles Design**, Schriften wie im Prototyp über Google Fonts.

# Entscheidungen Runde 2

## Row Level Security

- **Drei Rollen.** `bibu_owner` besitzt Schema und Tabellen und führt Migrationen aus. `bibu_app` ist die Rolle der App für alle Nutzeranfragen. `bibu_system` ist der Systemzugang für Login, Zeitplaner, Webhooks, Runner Verwaltung, pg-boss und Admin Ansichten. Keine der Rollen ist Superuser oder hat BYPASSRLS. Der Postgres Verwaltungszugang wird nur vom einmaligen Dienst `migrate` benutzt, der Core bekommt ihn nicht.
- **Nutzer Id pro Transaktion.** Der Datenbank Client des Core ist so gekapselt, dass jede Abfrage in einer Transaktion mit `set_config('app.user_id', …, true)` läuft. Die Id kommt aus einem AsyncLocalStorage Kontext, den die Anmeldung pro Anfrage setzt. Eine Abfrage ohne Kontext wird verweigert, statt still alle oder keine Zeilen zu liefern.
- **Jobs laufen als Besitzer.** Der Worker liest mit der System Rolle nur, wem ein Job gehört, und führt ihn dann im Kontext dieses Nutzers aus (`withJobOwner`). Gleiches gilt für Automatisierungen und die Token Erneuerung.
- **System Rolle eng begrenzt.** Sie darf Auth Tabellen, Einladungen, Einstellungen und Runner verwalten, Jobs, Threads, Workflow Läufe und Automatisierungen lesen und aktualisieren und Nutzungsdaten lesen. Nachrichten, Dateien, Memory, Projekte und Postfächer der Nutzer kann sie nicht lesen.
- **Protokoll nur anhängbar.** `audit_log` erlaubt der App nur Lesen und Anlegen, Ändern und Löschen sind für App und System verboten.
- **pg-boss** liegt im Schema `pgboss`, das der System Rolle gehört.
