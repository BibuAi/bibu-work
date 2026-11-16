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

## Freigaben, Kill Switch und Abbruch

- **Eine Stelle für die Entscheidung.** Jeder Werkzeugaufruf läuft durch `executeTool`. Dort prüft der Broker erst den Kill Switch, dann eine bereits erteilte Freigabe für genau diesen Aufruf, dann die Richtlinie. Ergebnis ist erlauben, fragen oder verbieten. Jede Entscheidung landet mit Grund in `audit_log`.
- **Regeln statt Werkzeuglisten.** Werkzeuge melden über `classify`, welche kritischen Regeln ein konkreter Aufruf berührt (zum Beispiel `shell.destructive` für `rm -rf`, `fs.outside_project` für Schreiben außerhalb von `/workspace`, `mcp.write` für MCP Werkzeuge ohne Lese Kennzeichen). Dazu kommt pro Werkzeug ein Schlüssel `tool:<name>`. So bleibt ein harmloses `ls` ohne Rückfrage, ein `rm -rf` fragt.
- **Ebenen.** Thread vor Nutzer vor Admin vor eingebautem Standard. Ein Verbot des Admins gilt immer und lässt sich von Nutzer oder Thread nicht lockern. „Immer erlauben in diesem Thread“ wandelt nur Fragen in Erlauben um, nie ein Verbot.
- **Kritisch ab Werk.** Löschen oder Überschreiben außerhalb des Projektordners, Mails und Nachrichten senden, MCP und Plugin Schreibzugriffe, Plugin Installation, destruktive Shell Befehle, Netz und Systemänderungen, Bildschirmsteuerung und jede Erhöhung des Permission Mode stehen auf Fragen.
- **Fragen pausiert den Job.** Der Aufruf wird nicht ausgeführt, der Job bekommt den Status „wartet auf Freigabe“, der Thread zeigt eine Karte mit dem genauen Aufruf, und eine Benachrichtigung geht raus. Nach der Entscheidung setzt der Job genau an diesem Aufruf fort. Eine Freigabe gilt einmal für genau diesen Aufruf. Nach dem Zeitlimit des Admins (Standard 30 Minuten) gilt die Anfrage als abgelehnt.
- **Kill Switch als Tabelle.** Global oder pro Nutzer. Beim Auslösen werden alle betroffenen Jobs abgebrochen, offene Freigaben verfallen, Boxen auf allen Runnern und Browser Sitzungen werden gestoppt. Solange er aktiv ist, verweigern `executeTool`, neue Nachrichten, Jobs, Automatisierungen und Plugin Installationen mit HTTP 423. Einen globalen oder vom Admin gesetzten Kill Switch hebt nur der Admin auf.
- **Abbruch erreicht die Prozessgruppe.** Jeder Shell Befehl startet in der Box mit `setsid` und schreibt seine Prozess Id in eine Datei. Beim Abbruch schickt der Core `box.cancel` an den Runner, der die ganze Prozessgruppe mit `SIGKILL` beendet. Ein geschlossener Docker Exec Stream allein hätte den Befehl weiterlaufen lassen.
- **E2E gegen den echten Stack.** `scripts/e2e.sh` startet ein eigenes Compose Projekt `bibu-e2e` mit einem Mock LLM, das auf `SHELL: <befehl>` mit einem Shell Aufruf antwortet. Die Tests prüfen Abbruch, Freigabe und Kill Switch mit echten Boxen.

## Container, Netze und Egress

- **Eigener Docker Wächter statt fertigem Socket Proxy.** Ein reiner Endpunkt Filter wie docker-socket-proxy kann nicht verhindern, dass über erlaubte Endpunkte ein privilegierter Container oder ein Container mit Host Mount entsteht. Der Wächter (`apps/runner/src/guard`) ist der einzige Dienst mit Zugriff auf den Docker Socket. Er lässt nur eine feste Liste von Endpunkten zu, prüft jeden Container und jedes Exec gegen eine Allowlist der Felder (kein Privileged, CapDrop ALL, no-new-privileges, Nutzer 1000, Limits gesetzt, nur das eigene Projektverzeichnis als Mount, nur Box Netze) und erlaubt Exec, Stop und Löschen nur für Container mit den Labels dieses Runners. Listen werden auf den eigenen Runner gefiltert, Query Parameter werden neu aufgebaut. Der Runner spricht ihn über ein internes Netz mit eigenem Token an.
- **Nicht root.** Core, Runner, Web, Migrate und Egress laufen ohne root, mit `cap_drop: ALL`, `no-new-privileges`, CPU, Speicher und Prozess Limits und schreibgeschütztem Dateisystem plus tmpfs. Der Wächter läuft als uid 0 ohne Capabilities, weil der Socket root gehört. Postgres behält nur die Capabilities, die sein Einstieg zum Rechtewechsel braucht. Der einmalige Dienst `data-init` übergibt Dateien auf den Volumes an uid 1000.
- **Boxen ohne Rechte.** Boxen laufen als uid 1000 ohne Capabilities. `apt` steht damit nicht mehr zur Verfügung, Pakete kommen über `pip install --user` oder npm.
- **Ein Netz pro Box.** Jede Box bekommt ein eigenes internes Docker Netz (ein /28 aus `BOX_SUBNET_POOL`), in dem nur sie und der passende Egress Proxy hängen. Boxen sehen sich gegenseitig nicht, und weder Core, Datenbank, Runner noch Wächter liegen in einem Netz mit einer Box. „Kein Netz“ startet die Box mit `network_mode: none`.
- **Zwei Squid Instanzen statt Quell IP Regeln.** `egress-list` lässt nur die Allowlist des Admins durch, `egress-open` das öffentliche Internet. Welche eine Box erreicht, entscheidet allein, mit welchem Proxy ihr Netz verbunden ist, nicht eine Einstellung in der Box. Beide sperren private Bereiche (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, 100.64/10 und IPv6 Gegenstücke), Host und Metadaten Namen, rohe IP Adressen und andere Ports als 80 und 443. Die Allowlist schreibt der Runner in ein Volume, ein kleiner Helfer in Squid liest sie bei jeder Anfrage mit kurzem Cache, Änderungen gelten ohne Neustart.
- **Box ohne Schlüssel.** Die Box bekommt keine Umgebungsvariablen aus dem Core. Pro Befehl bekommt sie `BIBU_RUN_TOKEN`, ein HMAC Token mit Thread, Nutzer und Ablauf (Zeitlimit plus eine Minute), abgeleitet über HKDF aus dem Auth Geheimnis. Es gilt nur für `/box-api` (`whoami`, `notify`), das ausschließlich über den Egress Proxy und nur mit genau diesem Pfad erreichbar ist.
- **Getrennte Netze in Compose.** `db` (Postgres, Migrate, Core), `app` (Core, Web, Runner), `tools` (Core, Browserless, Firecrawl), `firecrawl` (Firecrawl intern), `boxapi` (Core, Egress), `dockerapi` (Runner, Wächter) sind intern. Nur `edge` (Web), `core-out`, `tools-out` und `egress-out` haben Internet.

## Mehrere Runner

- **Runner melden sich, der Core wählt.** Runner bauen die Verbindung selbst auf (WebSocket, ausgehend) und bekommen Aufträge über diese eine Leitung. Der Core öffnet nie eine Verbindung zu einem Runner. Dafür gibt es einen eigenen Port 4001, der nur `/runner/ws`, `/health` und die Box API kennt. Die API des Core auf 4000 bleibt intern.
- **Eigenes Netz des Betreibers.** BibuWork bindet sich an keinen VPN Anbieter. Der Port 4001 wird über `CORE_RUNNER_BIND` auf die Adresse gelegt, die der Betreiber wählt (WireGuard, Tailscale, LAN, SSH Tunnel). Standard ist 127.0.0.1, also nur der Runner im selben Stack.
- **Token pro Runner.** Der Admin legt einen Runner an und bekommt einmalig ein Token, gespeichert wird nur ein SHA 256 Hash. Labels legt der Admin fest, nicht der Runner, damit sich kein Runner selbst zum privat Runner erklären kann. `RUNNER_TOKEN` bleibt als Bootstrap Token für den Runner im eigenen Compose Stack. Ein gesperrter Runner wird sofort getrennt und abgewiesen, ein neues Token macht das alte ungültig.
- **Auswahl und Bindung.** Gewählt wird nach Labels, Fähigkeiten und der geringsten Last (laufende Boxen plus laufende Befehle). Ein Thread bleibt auf seinem Runner, ein Projekt ebenso, damit Dateien nicht auseinanderlaufen. Ist der Runner weg, wartet der Thread, statt still umzuziehen.
- **Privat.** Projekte können beim Anlegen als privat markiert werden. Ihre Threads laufen nur auf Runnern mit dem Label `privat`, und privat Runner bekommen keine anderen Threads. Auf privat Runnern starten Boxen ohne Netz, und Web, Browser, MCP und Mail Werkzeuge werden nicht angeboten. Die Regel wird bei jeder Bindung erneut geprüft, auch wenn der Admin Labels später ändert.
- **Dateiübertragung.** Dateien liegen auf dem Runner, der den Thread oder das Projekt ausführt. Der Core liest und schreibt sie über die bestehende Runner Verbindung (`fs.read`, `fs.write`, `fs.list`, `fs.remove`, base64, bis 64 MB pro Datei). Ein Runner, der das Datenvolume mit dem Core teilt, meldet `shared-data`, dann greift der Core direkt zu. Es gibt keinen zweiten Kanal und keine Synchronisation.
- **Schritte auf anderen Runnern.** Ein Workflow Schritt mit Runner Labels läuft in einem eigenen Unter Thread auf einem passenden Runner. Er bekommt nur seine Anweisung und die Parameter, keine Ergebnisse früherer Schritte. Zurück in den Haupt Thread kommt nur seine Zusammenfassung. Ein Skript Schritt läuft ohne Agent direkt in der Box, nur die Standardausgabe wird übernommen. So sieht weder der Core noch der Modellanbieter die privaten Rohdaten.
- **Parameter in Skripten.** Parameter werden nie in Skripte eingesetzt, sondern als Umgebungsvariablen `BIBU_PARAM_<NAME>` mit sicherer Quotierung übergeben. Ein Mail Betreff kann so keine Befehle einschleusen.
- **Mail senden.** Das Werkzeug `send_email` fällt immer unter die Regel „Mails und Nachrichten senden“ und braucht standardmäßig eine Freigabe.
- **Grenzen.** Plugins laufen nur auf Runnern mit `shared-data`. Der Ordner Watch sieht nur Dateien auf dem Volume des Core.

## Bildschirm Stufe

- **Eigene Stufe über Voll.** `screen` ist ein vierter Permission Mode. Er ist aus, bis der Admin ihn für einen Nutzer freischaltet (`user_limits.screen_allowed`). Ohne Freischaltung lehnen Thread Anlage, Moduswechsel und `request_mode` mit 403 ab, und das Werkzeug wird nicht angeboten. Entzieht der Admin die Stufe, enden laufende Sitzungen sofort.
- **Jede Sitzung braucht eine Freigabe.** `screen.control` ist eine Regel, die sich nicht lockern lässt: weder Nutzer, Thread, Admin noch „Immer erlauben“ machen daraus ein Erlauben, nur ein Verbot greift. Erst `screen start` braucht die Freigabe, danach gilt die Sitzung für eine vom Admin gesetzte Dauer (Standard 15 Minuten). Stopp im Thread, Zeitablauf, Kill Switch, Abbruch und Entzug beenden sie.
- **Desktop Box.** Ein zweites Ziel im Box Image enthält Xvfb, Fluxbox, xdotool, ImageMagick und Firefox ESR. Es läuft wie jede Box als uid 1000 ohne Capabilities, mit demselben Netz pro Box und denselben Egress Regeln. Nur Runner mit `RUNNER_SCREEN=true` und gebautem Desktop Image melden die Fähigkeit `screen`, und Threads im Bildschirm Modus werden nur an solche Runner gebunden.
- **Live Ansicht über Bilder statt VNC.** Die Live Ansicht im Thread zeigt etwa alle zwei Sekunden ein JPEG, das der Core über die bestehende Runner Verbindung holt und per SSE ausliefert. Einen VNC Server in der Box haben wir bewusst nicht offen: er bräuchte einen zusätzlichen Weg vom Browser in das isolierte Box Netz. Das Modell bekommt nach jeder Aktion den neuesten Screenshot als Bild.
- **Eingaben ohne Shell Einschleusung.** Text wird für xdotool sicher quotiert, Tastennamen sind auf ein enges Muster begrenzt.

## VM Schnittstelle

- **Nur die Schnittstelle.** Im Runner liegen alle Box Operationen hinter `BoxBackend` (`apps/runner/src/backend.ts`): bereitstellen, ausführen, abbrechen, stoppen, Status, Liste. Docker ist die einzige Implementierung, ein VM Backend würde dieselbe Schnittstelle erfüllen, ohne dass Core, Protokoll oder `RunnerClient` sich ändern. Wer `vm` wählt, bekommt einen klaren Fehler.
- **KVM Erkennung.** Der Runner prüft beim Verbinden, ob `/dev/kvm` lesbar und schreibbar ist (Fähigkeit `kvm`) und ob die CPU Virtualisierung kann (`cpu-virt`, aus vmx oder svm in `/proc/cpuinfo`). Zusätzlich meldet er sein Backend (`backend:docker`). Der Admin sieht das pro Runner. Der Runner bekommt `/dev/kvm` heute nicht durchgereicht, weil noch nichts damit startet.

## Oberfläche und eigener ChatGPT Login

- **Reihenfolge per Ziehen.** Threads lassen sich in der Seitenleiste ziehen. Innerhalb einer Gruppe ändert das die Reihenfolge, zwischen Angepinnt, Projekten und Threads verschiebt es den Thread. Gespeichert wird `threads.sort_order` pro Nutzer, neue Threads ohne Platz stehen oben.
- **Canvas für Workflows.** Der Workflow Editor hat neben der Liste eine Canvas Ansicht wie im Prototyp: Schritte als Knoten mit Pfeilen, frei verschiebbar, Anordnen setzt die automatische Anordnung zurück, ein Klick öffnet den Schritt im Inspektor. Positionen werden mit dem Workflow gespeichert.
- **Eigene ChatGPT Anmeldung.** BibuWork meldet sich per Gerätecode selbst an und liest keine Anmeldedatei des Codex CLI. Ein früher übernommenes Token wird als `legacy` markiert und weder genutzt noch erneuert, weil eine Erneuerung das Token des lokalen Codex CLI ungültig machen würde. Der Nutzer sieht in den Einstellungen, dass er einmal neu verbinden muss. Tokens liegen nur verschlüsselt in der Datenbank des Core und verlassen ihn nicht.

## Skills, MCP Marktplatz und Aktionen

- **Skills nach dem offenen Agent Skills Format.** Ein Skill ist ein Ordner mit `SKILL.md` (Kopf mit `name` und `description`, darunter Anweisungen) und beliebigen Dateien. Der Systemprompt nennt nur Name und Beschreibung aller aktiven Skills. Die vollen Anweisungen lädt der Agent erst bei Bedarf mit `use_skill`, Dateien liest er mit `read_skill_file`. So kostet ein installierter Skill kaum Kontext.
- **Quelle skills.sh, Inhalt von GitHub.** Gesucht wird über die öffentliche Suche von skills.sh, ohne Konto und ohne Schlüssel. Installiert wird direkt aus dem GitHub Repository des Skills, damit BibuWork den Inhalt selbst prüft und speichert. Skills ohne GitHub Quelle werden angezeigt, lassen sich aber nicht installieren. Eigene Skills legt man im Editor an oder lädt sie über einen GitHub Link.
- **Skills liegen in der Datenbank.** Anweisungen und Dateien stehen in der Tabelle `skills` mit Row Level Security, nicht im Dateisystem eines Runners. So gelten sie auf jedem Runner, auch auf privat Runnern, und sind pro Nutzer getrennt. Grenzen: 80 Dateien, 512 KB pro Datei, 2 MB pro Skill, Pfade ohne `..`, ohne absolute Pfade und ohne Backslash.
- **Skripte nur im Mode Voll.** `use_skill` legt die Dateien eines Skills nur im Mode Voll unter `/workspace/.skills/<name>/` ab, wo sie in der abgeschotteten Box laufen können. In den Modi Text und Browser liest der Agent Dateien nur.
- **Installation fragt.** Ein Skill ist Text, dem der Agent folgt, also ein Weg für fremde Anweisungen. Die Regel `skill.install` steht daher wie `plugin.install` standardmäßig auf Fragen, ein Admin Verbot ist bindend, jede Installation steht im Audit Log. Wer Skills ohne Rückfrage installieren will, stellt die Regel in den eigenen Freigaben auf Erlauben.
- **MCP Server aus der offiziellen Registry.** Der Marktplatz liest `registry.modelcontextprotocol.io`. Angeboten werden Server mit entferntem Zugang (Streamable HTTP oder SSE). Lokale Pakete (npm, pip, Docker) zeigt er als „Nur lokal“ an, weil BibuWork keine fremden Prozesse neben dem Core startet. Platzhalter in Adresse und Headern fragt ein kurzer Dialog ab, Werte mit Zeilenumbruch werden verworfen.
- **OAuth für MCP.** Viele bekannte Server (Notion, Linear, Atlassian, Stripe) verlangen eine Anmeldung. BibuWork registriert sich dafür per Dynamic Client Registration, nutzt PKCE und einen zufälligen `state`, der an den Server Eintrag gebunden ist. Der Rückruf läuft über `/api/mcp/oauth/callback` und gilt nur für den angemeldeten Nutzer und nur mit passendem `state`. Tokens liegen verschlüsselt in `mcp_servers.oauth_enc` und werden vom SDK erneuert. Hintergrundjobs starten keine neue Anmeldung, damit sie eine laufende nicht überschreiben. Die Rückruf Adresse folgt `APP_URL`. Manche Anbieter erlauben dort nur `https` oder `localhost`.
- **Animierte Aktionen mit eigenen Icons.** Jede Werkzeugart hat ein eigenes, selbst gezeichnetes SVG Icon mit einer kurzen Bewegung, solange sie läuft. Firecrawl zeigt eine Flamme im Stil des Firecrawl Logos, deren Zungen flackern und aus der Funken steigen. Der Browser ist ein Fenster, in dem die Seite scrollt, die Shell tippt hinter dem Prompt, Lesen fährt eine Linie über das Dokument, Schreiben zieht die Zeilen nach, Mail ist ein Papierflieger, MCP ein Stecker, der einrastet. Fertige Schritte stehen still. Bei reduzierter Bewegung im System entfallen alle Animationen, auch die Flamme.
- **Ein Job, ein Block.** Alles, was zu einem Job gehört, steht in einem Block: Gedanken, Schritte, Nachrichten während der Arbeit, die kurze Antwort des Empfangs und das Ergebnis. Eine Nachricht während der Arbeit erscheint als eigene Sprechblase mit Status darunter („Liest BibuWork am nächsten Prüfpunkt“, danach „übernommen“). Die Hinweiszeile „am Prüfpunkt gelesen“ und der zweite Kopf „Gearbeitet für“ entfallen. Die Logik dafür liegt in `apps/web/lib/timeline.ts` und ist getestet.
- **Gedanken mit Titel.** Zusammenfassungen des Modells beginnen oft mit einer fetten Überschrift. Die wird als Titel gezeigt, der Rest nach Klick, ohne Sternchen. Ohne Überschrift dient der erste Satz als Titel. Läuft ein Gedanke gerade, steht sein Titel im Kopf des Blocks. Antworten ohne Schritte und ohne Gedanken haben gar keinen Kopf mehr.

## Lizenz

- **AGPL 3.0 oder später.** BibuWork ist ein Dienst, den man selbst betreibt und anderen über das Netz anbietet. Unter MIT oder Apache 2.0 könnte jemand BibuWork verändert als gehosteten Dienst anbieten, ohne die Änderungen weiterzugeben. Die AGPL verlangt genau das: Wer eine veränderte Version über das Netz anbietet, stellt den Quelltext seinen Nutzern bereit. Für Familien und Selbsthoster ändert sich nichts, sie dürfen BibuWork frei nutzen, anpassen und betreiben.
- **Verträglichkeit geprüft.** Alle Abhängigkeiten stehen unter MIT, ISC, BSD, Apache 2.0, MPL 2.0, LGPL 3.0 oder CC Lizenzen für Daten und sind mit der AGPL vereinbar (`pnpm licenses list --prod`).
- **Gegen Apache 2.0 entschieden**, obwohl es eine ausdrückliche Patentlizenz hat. Die AGPL 3.0 enthält ebenfalls eine Patentlizenz und schützt zusätzlich davor, dass Verbesserungen hinter einem gehosteten Angebot verschwinden.
