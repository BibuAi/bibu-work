# Plan Runde 1

Ziel: lauffähiges Grundsystem mit allen Kern Features, startbar per `docker compose up` oder Dokploy.

| # | Meilenstein | Inhalt |
| --- | --- | --- |
| 1 | Skeleton und Compose | pnpm Workspace, apps/web, apps/core, apps/runner, packages/db, packages/shared, Dockerfiles, docker-compose.yml mit postgres, browserless, firecrawl, Box Image, Healthchecks |
| 2 | Datenbank und Auth | Drizzle Schema mit userId in jeder Nutzertabelle, Migrationen beim Start des Core, Better Auth, erster Nutzer wird Admin, Einladungslinks |
| 3 | Chat und Streaming | Threads, Nachrichten, SSE Wort für Wort, Provider Anthropic, OpenAI kompatibel, ChatGPT Konto per Device Code mit eigenem AI SDK Adapter, Token Erneuerung |
| 4 | Runner und Box | RunnerClient Interface, Runner verbindet sich per WebSocket zum Core, Box pro Thread, Leerlauf Stop, Tools shell, Dateien, web_fetch, web_search, browser, HTML, Word, executeTool mit audit_log |
| 5 | Permission Mode | Text, Browser, Voll pro Thread, nicht erlaubte Werkzeuge werden nicht angeboten |
| 6 | Jobs und Steuer Postfach | Jobs in Schritten mit Prüfpunkten über pg-boss, Pause, Fortsetzen, Abbruch, Empfang Run |
| 7 | Projekte und Dateien | Projektordner pro Nutzer auf dem Volume, Dateiliste, Anweisungen |
| 8 | Cron, Webhooks, Wake ups | Automatisierungen über pg-boss, Verwaltung im UI |
| 9 | Workflows und Watch | Gespeicherte Schritte mit Parametern, IMAP und Ordner Watch |
| 10 | Memory | Einträge pro Nutzer im System Prompt, UI |
| 11 | Plugins und MCP | MCP Server pro Nutzer, Plugins als Ordner mit Manifest |
| 12 | Monitor, Benachrichtigungen, Budget | Live Jobs, Auto Pause, Web Push, ntfy, E-Mail, Monatslimit |
| 13 | Uploads und Vorschau | Uploads im Chat, Vorschau Text, Bild, PDF, HTML, Downloads, Terminal live |
| 14 | Admin | Nutzer, Einladungen, Modelle, Limits, Protokoll |

Nach jedem Meilenstein: Stack starten, prüfen, Commit.

# Plan Runde 2

Härtung, mehrere Runner, Bildschirm Stufe und privates Repo. Jeder Meilenstein endet mit Stack Start, Prüfung aller Dienste und Commit.

| # | Meilenstein | Stand |
| --- | --- | --- |
| 0 | Repo, CI, Lint, Tests, gitleaks Scan | erledigt |
| 1 | Row Level Security mit getrennten Rollen | erledigt |
| 2 | Freigaben pro Aufruf, Kill Switch, Abbruch der Prozessgruppe | erledigt |
| 3 | Docker Wächter, nicht root, getrennte Netze, Egress Proxy, Box ohne Schlüssel | erledigt |
| 4 | Mehrere Runner mit Labels, privat Runner, Abnahmetest Nebenkosten | erledigt |
| 5 | Bildschirm Stufe mit Desktop Box | erledigt |
| 6 | VM Schnittstelle hinter RunnerClient | erledigt |
| 7 | Sortierbare Threads, Workflow Canvas, eigener ChatGPT Login | erledigt |
| 8 | Lizenz, README, SECURITY, CONTRIBUTING | erledigt |

## Nach Runde 2

| Thema | Stand |
| --- | --- |
| Berechtigung als Menü in der Chatbar, Lucide Icons, schnellere Animationen | erledigt |
| Animierte Aktionen (Flamme für Firecrawl und eigene Bewegung pro Werkzeug) | erledigt |
| Skill Marktplatz mit skills.sh, Installation aus GitHub, eigene Skills | erledigt |
| MCP Marktplatz mit offizieller Registry, Schlüssel Dialog, OAuth Anmeldung | erledigt |
| Eigene animierte SVG Icons pro Werkzeug, Flamme im Firecrawl Stil | erledigt |
| Thread Verlauf: ein Block pro Job, Nachrichten während der Arbeit mit Status, Gedanken mit Titel | erledigt |
| Kompakter Schlaf Hinweis in Chat und Seitenleiste | erledigt |

## Offen nach Runde 2

- VM Backend hinter `BoxBackend` (Firecracker oder QEMU), Runner bekommt dafür `/dev/kvm`.
- Ausgehender Verkehr von Firecrawl und Browserless über Squid statt direkt.
- Live Ansicht des Bildschirms per VNC statt Einzelbildern.
- Plugins und Ordner Beobachter auch auf Runnern ohne geteiltes Datenvolume.
- DNS der Box Netze auf einen eigenen Resolver begrenzen.
- Lokale MCP Pakete (npm, pip, Docker) in einer Box starten, damit auch Server ohne entfernten Zugang laufen.
- Beschreibungen in der Skill Suche, solange skills.sh sie nicht in der öffentlichen Suche liefert.
