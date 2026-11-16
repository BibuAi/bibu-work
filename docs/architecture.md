# BibuWork Architektur

Nov 12, 2026 · @henri

## Überblick

BibuWork ist ein selbst gehosteter, quelloffener Arbeitsagent für die ganze Familie. Man gibt ihm Aufgaben im Chat, er arbeitet sie Schritt für Schritt auf einem eigenen abgeschotteten Rechner ab und fragt vor kritischen Aktionen nach.

- Alles läuft in TypeScript, mit Next.js für die Oberfläche und einem eigenen Core Dienst für den Agenten.
- Jede Person hat ein eigenes Konto, eigene Daten, ein eigenes Budget und eigene Rechte.
- Jeder Thread bekommt einen eigenen abgeschotteten Rechner, die Box. Sie läuft auf einem Runner, und es können mehrere Server als Runner dienen.
- Jede Aktion des Agenten läuft über einen Permission Broker, der erlaubt, nach Freigabe fragt oder ablehnt.
- Private Daten bleiben auf dem Server oder Runner zu Hause und kommen nie in Berührung mit dem Internet.

## Bausteine

Sieben Bausteine tragen das System, jeder mit einer klaren Aufgabe.

| Baustein | Aufgabe | Technik |
| --- | --- | --- |
| Web | Chat, Projekte, Monitor, Admin | Next.js, TypeScript |
| Core | Agent Loop, Jobs, Orchestrator, Permission Broker | TypeScript, Hono |
| Datenbank | Nutzer, Threads, Jobs, Protokoll, Memory | Postgres mit Row Level Security, Drizzle |
| Warteschlange | Jobs, Wake-ups, Wiederholungen | pg-boss in Postgres |
| Runner | Startet und beaufsichtigt Boxen auf einem Server | TypeScript Dienst, Docker API |
| Box | Ein abgeschotteter Rechner pro Thread | Rootless Docker, später VMs |
| Werkzeuge | Web lesen und Browser als gemeinsame Dienste, Verbindungen | Firecrawl und Browserless als eigene Instanzen, MCP |

## Ablauf einer Aufgabe

Eine Aufgabe geht in fünf Schritten vom Chat bis zum Ergebnis, und neue Nachrichten können jederzeit dazukommen.

1. Die Person schreibt im Thread. Ein kurzer Empfang antwortet sofort und legt die Nachricht in ein Steuer Postfach.
2. Der Agent plant und startet einen Job in Schritten mit Prüfpunkten.
3. Jeder Werkzeugaufruf geht an den Permission Broker, der gegen den Permission Mode des Threads prüft.
4. Der Runner führt den Aufruf in der Box des Threads aus und gibt nur das Ergebnis zurück.
5. An jedem Prüfpunkt liest der Job neue Nachrichten aus dem Steuer Postfach, schickt ein Update und macht weiter, pausiert oder bricht ab.

## Technik im Detail

Eine Sprache für alles heißt weniger Wechsel und gemeinsame Typen zwischen Oberfläche, Core und Runner.

### Sprache und Aufbau

- TypeScript überall, in einem Monorepo mit Web, Core und Runner als getrennten Paketen.
- Rust bleibt eine Option für später, zum Beispiel für den Dienst in der Box. Version 1 braucht es nicht.

### Web

- Next.js mit TypeScript für Chat, Projekte, Nutzung, Monitor und Admin.
- Antworten kommen per Server Sent Events Wort für Wort an.
- HTML aus dem Agenten läuft nur in einem abgeschotteten iframe mit strenger Content Security Policy.

### Core

- Ein eigener Dienst mit Hono, getrennt vom Webserver, damit lange Jobs nicht an Seitenaufrufen hängen.
- Enthält Agent Loop, Orchestrator, Permission Broker, Budget und Protokoll.

### Daten

- Postgres als einzige Datenbank. Row Level Security trennt die Daten der Nutzer.
- Drizzle als ORM, pg-boss für Jobs, Wake-ups und wiederkehrende Aufgaben, daher kein Redis.
- Dateien und Projekte liegen auf einem Volume, pro Nutzer getrennt.

### Login und Nutzer

- Better Auth, selbst gehostet. Der Admin lädt Personen ein.
- Rollen Admin und Nutzer. Budget, Limits und Permission Mode gelten pro Person.

### Modelle

- Eine dünne Schicht für die Anthropic API und OpenAI kompatible APIs, später auch ChatGPT Devicecode. Dafür dient das Vercel AI SDK.
- Verbindungen und Plugins laufen über MCP mit dem offiziellen TypeScript SDK.

## Agent, Rechte und Runner

Der Agent denkt nur im Core. Alles, was er tun will, geht durch den Permission Broker und landet erst dann in einer Box.

### Agent und Jobs

- Der Agent arbeitet in Schritten mit Prüfpunkten. Ein Job kann pausiert, fortgesetzt oder abgebrochen werden.
- Neue Nachrichten während eines Jobs landen im Steuer Postfach und werden an den Prüfpunkten gelesen. Ein Empfang antwortet sofort, ohne den Job zu unterbrechen.
- Auslöser sind Chat, Watch auf Postfächer und Dateien, Webhooks, wiederkehrende Aufgaben und Wake-ups.
- Der Monitor zeigt laufende Jobs, Kosten und Protokoll und pausiert bei Auffälligkeiten.

### Permission Mode

Jeder Thread hat einen Mode, der festlegt, welche Werkzeuge es dort gibt.

| Stufe | Werkzeug | Regel |
| --- | --- | --- |
| Text | Firecrawl, nur Text lesen, Dateien | Immer erlaubt |
| Browser | Browserless, isolierte Sitzung, MCP | Pro Thread einschalten |
| Voll | Shell in der Box, Plugins | Pro Thread einschalten |
| Bildschirm | Desktop in der Box mit Maus und Tastatur | Standard aus, nur vom Admin pro Nutzer freischaltbar, jede Sitzung mit Freigabe und Zeitlimit |

- Nicht erlaubte Werkzeuge sind im Thread gar nicht vorhanden, das wird technisch erzwungen.
- Kritische Aktionen wie Senden oder Löschen fragen standardmäßig nach. Pro Aufruf entscheidet die Richtlinie aus Thread, Nutzer und Admin über erlauben, fragen oder verbieten, ein Verbot des Admins gilt immer.
- Jede Stufe, die der Agent höher geht, steht im Protokoll.

### Boxen

- Eine Box pro Thread, ein gehärteter Container ohne Docker Socket, mit Limits für Rechenzeit, Speicher und Laufzeit.
- Die Box stoppt, wenn nichts mehr zu tun ist, und bekommt nie Passwörter, nur ein kurzes Token pro Lauf.
- Echte VMs, zum Beispiel mit Firecracker oder QEMU, folgen als spätere Stufe hinter derselben Schnittstelle. Die Schnittstelle `BoxBackend` und die KVM Erkennung stehen, Docker ist das einzige Backend.

### Firecrawl und Browserless

Firecrawl und Browserless sind eigene Instanzen und laufen nicht in jeder Box. Eine Box mit eigenem Browser bräuchte sehr viel Arbeitsspeicher, und bei vielen Threads würde das nicht mehr funktionieren.

- Beide laufen als eigene Dienste in der Ausführungsebene und werden von allen Threads gemeinsam genutzt.
- Die Box ruft sie nie direkt auf. Der Aufruf geht über den Permission Broker, und nur wenn der Mode des Threads das Werkzeug erlaubt.
- Beide liegen in eigenen Netzen ohne Zugriff auf Datenbank, Runner oder Boxen, nur der Core erreicht sie. Sie haben feste Limits. Ihr ausgehender Verkehr geht heute direkt ins Internet und noch nicht über den Proxy mit Liste.
- Firecrawl liefert nur Text zurück. Browserless öffnet pro Thread eine eigene Sitzung mit frischem Profil, ohne gemeinsame Cookies, ohne Downloads. Die Sitzung wird am Ende gelöscht.
- Die Zahl gleichzeitiger Sitzungen ist begrenzt, weitere warten in einer Schlange.
- Auf einem Runner mit privaten Daten laufen sie nicht mit. Sie stehen auf einem eigenen Runner, damit private Daten und Internet getrennt bleiben.

### Runner und mehrere Server

- Ein Runner ist ein kleiner Dienst auf einem Server. Er baut die Verbindung selbst zum Core auf und holt Aufträge ab.
- Jeder Runner hat Labels wie cloud oder home und Fähigkeiten wie Docker oder VM. Der Core wählt beim Start eines Threads den passenden Runner.
- Ein lokaler Runner läuft im selben Stack, weitere Runner melden sich mit eigenem Token über den Port 4001 im privaten Netz. Der Admin vergibt Labels, ein Thread und ein Projekt bleiben auf ihrem Runner.

## Netz, Sicherheit und Betrieb

Nichts von außen kommt in Box, Netz oder PC. Alle Verbindungen gehen von innen nach draußen, und private Daten und Internet werden getrennt.

### Drei Zonen

- Server, vertrauenswürdig. Agent, Login, Datenbank, Orchestrator, Geheimnisse und Permission Broker.
- Ausführungsebene, nicht vertrauenswürdig. Boxen, Browserless, Firecrawl, Plugins und MCP.
- Clients, also der Browser der Familie.

### Netz

- Server und Runner hängen in einem privaten Netz. Das kann ein lokales Netz, WireGuard oder jedes andere VPN sein. BibuWork hängt von keinem bestimmten Produkt ab, damit jeder es selbst einrichten kann.
- Der Standard ist das lokale Netz.
- Runner zu Hause stehen in einem eigenen Netz ohne Zugriff auf andere Geräte. Boxen erreichen nur ausdrückliche Freigaben wie das Proton Drive.
- Ausgehender Verkehr der Boxen läuft über Squid, entweder nur zu einer Liste von Domains oder offen ins öffentliche Internet. Private Adressbereiche, Host und Metadaten sind immer gesperrt. Jede Box hat ein eigenes internes Netz.
- Alle API Aufrufe an Modelle gehen nur nach außen.

### Schutz im Betrieb

- Schlüssel liegen nur auf dem Server, die Box bekommt kurze Tokens pro Lauf.
- Budget, Rate Limits und ein Kill Switch pro Person und gesamt.
- Ein Protokoll für jede Aktion, einsehbar für den Admin, für andere nur die eigenen Einträge.
- Plugins und MCP gelten als nicht vertrauenswürdiger Code und laufen nur in der Ausführungsebene.

### Beispiel Mietrecht

Eine Mail zu Nebenkosten startet per Watch einen Thread. Der private Schritt mit den Akten läuft auf dem Runner zu Hause ohne Internet. Die Recherche zum Mietrecht läuft über die Firecrawl Instanz und ohne private Daten. Der Core bekommt nur Zusammenfassungen, erstellt den Bericht als Entwurf und verschickt nichts ohne Freigabe.

### Betrieb

- Alles läuft per Docker Compose auf einem Server im eigenen Netz.
- Caddy sorgt für HTTPS im lokalen Netz.
- Open Source, mit Anleitung zum Selbsthosten und eigener Konfiguration von Netz und Runnern.
- Logs mit pino, dazu eine Admin Seite für Monitor und Protokoll.
