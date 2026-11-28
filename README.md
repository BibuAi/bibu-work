<img src="assets/icon.svg" width="64" height="64" alt="">

# BibuWork

Selbst gehosteter Arbeitsagent für die Familie. Man gibt ihm Aufgaben im Chat, er arbeitet sie Schritt für Schritt mit Werkzeugen in einer abgeschotteten Box ab, fragt vor kritischen Schritten nach und meldet sich, wenn er fertig ist.

## Überblick

- **Mehrere Nutzer.** Der erste Nutzer wird Admin, weitere kommen per Einladungslink. Jede Person sieht nur ihre eigenen Daten, erzwungen durch Row Level Security in Postgres.
- **Chat mit Threads und Projekten.** Streaming Wort für Wort, Uploads, Vorschau, Word und Markdown Export, Memory, Wake ups, Sortieren per Ziehen.
- **Modelle.** Eigenes ChatGPT Konto per Gerätecode, Anthropic API oder jede OpenAI kompatible Schnittstelle (Ollama, LM Studio, vLLM, OpenRouter).
- **Box pro Thread.** Ein Docker Container mit Shell, Python, Node und dem Projektordner, ohne root, ohne Capabilities, mit eigenem Netz.
- **Werkzeuge.** Shell, Dateien, Web lesen und suchen (Firecrawl), Browser (Browserless), HTML im Chat, Word, Mail senden, MCP Server, Plugins und auf Wunsch die Bildschirm Stufe mit Maus und Tastatur auf einem Desktop.
- **Permission Mode pro Thread.** Text, Browser, Voll und Bildschirm. Dazu Freigaben pro Aufruf mit erlauben, fragen oder verbieten.
- **Jobs.** In Schritten mit Prüfpunkten, Pause, Fortsetzen, Abbruch, Kill Switch, automatische Pause bei Fehlerschleifen und Kostenspitzen, Budget pro Nutzer.
- **Automatisierungen.** Zeitpläne, Webhooks, Postfach und Ordner Beobachter, Workflows mit Parametern in Liste oder Canvas, auch mit Schritten auf anderen Runnern.
- **Mehrere Runner.** Weitere Rechner (NAS, Cloud Server) verbinden sich über dein eigenes privates Netz. Ein Runner mit dem Label `privat` hält private Daten vom Internet fern.

Architektur in [docs/architecture.md](docs/architecture.md), alle Entscheidungen mit Begründung in [docs/decisions.md](docs/decisions.md), der Stand der Meilensteine in [docs/plan.md](docs/plan.md).

## Aufbau

| Dienst | Aufgabe |
| --- | --- |
| `web` | Next.js Oberfläche, leitet `/api` an den Core weiter. Einziger Dienst mit öffentlichem Port. |
| `core` | Hono Dienst mit Login, Agent Loop, Jobs (pg-boss), Werkzeugen, Freigaben und Automatisierungen. Port 4000 nur intern, Port 4001 für Runner. |
| `migrate` | Einmaliger Dienst: legt die Datenbank Rollen an und führt Migrationen als Besitzer aus. |
| `data-init` | Einmaliger Dienst: übergibt die Volumes an uid 1000. |
| `runner` | Verbindet sich selbst zum Core, startet Boxen über den Docker Wächter, liefert Dateien. Ohne root und ohne Docker Socket. |
| `docker-guard` | Einziger Dienst mit Docker Socket. Lässt nur gehärtete Boxen dieses Runners zu. |
| `egress-list`, `egress-open` | Squid Proxies für die Box Netze „Nur Liste“ und „Offen“. |
| `box-image`, `box-desktop-image` | Bauen die Box Images (Desktop im Profil `screen`) und halten sie mit einem schlafenden Mini Container in Benutzung, damit Docker Bereinigungen sie nicht löschen. |
| `postgres` | Einzige Datenbank, auch für die Warteschlange. |
| `browserless` | Browser Dienst für das Browser Werkzeug. |
| `firecrawl-*` | Firecrawl mit Abhängigkeiten (Profil `firecrawl`). |
| `caddy` | Optional für HTTPS ohne Dokploy (Profil `caddy`). |

```
apps/web        Next.js App Router, Tailwind
apps/core       Hono, Agent Loop, Provider, Werkzeuge, Freigaben
apps/runner     Runner, Docker Wächter, Box Backend
packages/db     Drizzle Schema, Migrationen, Rollen
packages/shared Zod Schemas, Richtlinie, gemeinsame Typen
box/            Dockerfile der Box und der Desktop Box
egress/         Squid Konfiguration
tests/e2e       Tests gegen den echten Stack
```

## Schnellstart mit Docker Compose

Voraussetzung: Docker Engine 26 oder neuer mit Compose Plugin.

```bash
cp .env.example .env
for k in BETTER_AUTH_SECRET RUNNER_TOKEN DOCKER_GUARD_TOKEN POSTGRES_PASSWORD DB_OWNER_PASSWORD DB_APP_PASSWORD DB_SYSTEM_PASSWORD; do
  sed -i "s|^$k=.*|$k=$(openssl rand -hex 24)|" .env
done
docker compose up -d --build
```

Dann `http://localhost:3000` öffnen. Der erste registrierte Nutzer wird Admin. Weitere Personen lädst du unter Admin, Einladungen ein. Den Modell Zugang richtest du unter Einstellungen (pro Person) oder Admin, Modelle (für alle) ein.

Der erste Build dauert, weil das Box Image (etwa 1,4 GB) mitgebaut wird. `docker compose ps` zeigt, wann alle Dienste gesund sind.

Prüfe vorher, dass sich `BIBU_NET_PREFIX` (Standard `10.212`) und `BOX_SUBNET_POOL` (Standard `10.213.0.0/16`) nicht mit deinem LAN überschneiden.

- **Ohne eigenes Firecrawl:** `COMPOSE_PROFILES=` leer lassen und `FIRECRAWL_API_URL` plus `FIRECRAWL_API_KEY` einer externen Instanz setzen.
- **HTTPS ohne Dokploy:** `DOMAIN=bibu.example.com`, `APP_URL=https://bibu.example.com`, `COMPOSE_PROFILES=firecrawl,caddy`.
- **Zugriff aus dem LAN:** die zusätzliche Adresse in `TRUSTED_ORIGINS` eintragen.
- **Bildschirm Stufe:** `COMPOSE_PROFILES` um `screen` ergänzen, `RUNNER_SCREEN=true` setzen und die Stufe im Admin Bereich pro Nutzer freischalten.

## Deployment mit Dokploy

1. In Dokploy ein Projekt anlegen, dann **Create Service, Compose**, Typ **Docker Compose**.
2. Als Quelle dieses Repository wählen, Compose Pfad `./docker-compose.yml`.
3. Unter **Environment** den Inhalt von `.env.example` einfügen und die Pflichtwerte setzen (siehe Schnellstart), dazu `APP_URL=https://bibu.deine-domain.de`.
4. Unter **Domains** eine Domain für den Dienst `web` mit Port `3000` anlegen und HTTPS aktivieren.
5. **Deploy**. Dokploy baut die Images aus dem gemeinsamen `Dockerfile` und `box/Dockerfile`.

Hinweise:

- Nur `docker-guard` bekommt `/var/run/docker.sock`. Dokploy erlaubt das für Compose Dienste.
- Dokploys tägliche Docker Bereinigung löscht ungenutzte Images. Damit das Box Image bleibt, laufen `box-image` und `box-desktop-image` dauerhaft als schlafende Mini Container. Fehlt es trotzdem, meldet der Thread „Das Box Image fehlt“, dann einmal neu deployen.
- Das Daten Volume heißt fest `bibuwork-data` (änderbar über `BIBU_DATA_VOLUME`), weil der Runner es per Name in die Boxen einhängt. Bei mehreren Instanzen auf einem Server jeweils eigene Namen und eigene `BIBU_NET_PREFIX` setzen.
- Webhooks erreichen BibuWork über `https://<domain>/api/hooks/<token>`.
- Web Push braucht HTTPS. VAPID Schlüssel erzeugt der Core beim ersten Start selbst.

## Mehrere Runner

Ein Runner auf einem anderen Rechner verbindet sich selbst zum Core. Der Core öffnet keine Verbindung zu Runnern und braucht nur den Port 4001 in deinem privaten Netz. Welches Netz das ist, entscheidest du: WireGuard, Tailscale, Headscale, LAN oder ein SSH Tunnel.

1. Auf dem Core `CORE_RUNNER_BIND` auf die Adresse im privaten Netz setzen, zum Beispiel die WireGuard Adresse, und den Stack neu starten. Lege den Port nie ins offene Internet.
2. Im Admin Bereich unter Runner einen Runner mit Namen und Labels anlegen. Das Token erscheint einmal zusammen mit einem fertigen Startbefehl.
3. Auf dem anderen Rechner das Repo klonen und den Befehl ausführen. Er nutzt `docker-compose.runner.yml` mit eigenem Docker Wächter und, außer bei privat Runnern, eigenen Egress Proxies.

Der Admin sieht pro Runner Verbindung, Labels, Fähigkeiten, Last, KVM Fähigkeit und gebundene Threads und kann Runner sperren, Tokens erneuern oder Runner entfernen. Ein Thread bleibt auf seinem Runner, ein Projekt ebenso.

Das Label `privat` bedeutet: kein Internet, keine Web, Browser, MCP und Mail Werkzeuge, und nur Threads aus privaten Projekten laufen dort. Private Projekte laufen nie woanders. Dateien liegen auf dem Runner, der Core holt sie über die Runner Verbindung. Ein Workflow Schritt mit Skript auf einem privat Runner liefert nur seine Ausgabe zurück, die Rohdaten sieht weder der Core noch der Modellanbieter.

## Entwicklung lokal

Voraussetzung: Node 22 oder neuer, pnpm 11, Docker.

```bash
pnpm install
cp .env.example .env            # Pflichtwerte setzen
cp .env.dev.example .env.dev    # Adressen für den Betrieb ohne Container
docker compose -f docker-compose.dev.yml up -d
pnpm dev
```

Prüfen:

```bash
pnpm typecheck
pnpm lint
TEST_DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:55432/bibu_test pnpm test   # Test Postgres siehe CONTRIBUTING.md
bash scripts/e2e.sh             # eigener Stack bibu-e2e mit Mock Modell, echten Boxen und zwei Runnern
pnpm --filter @bibu/db generate # Migration aus dem Schema erzeugen
```

## Modelle

- **ChatGPT Konto:** Einstellungen, Modell, ChatGPT Konto, Code anfordern und auf der Seite von OpenAI eingeben. BibuWork bekommt eine eigene Anmeldung und teilt nichts mit einem lokalen Codex CLI. Die Tokens liegen verschlüsselt in der Datenbank und werden automatisch erneuert. Der Endpunkt ist nicht offiziell dokumentiert, `CHATGPT_BASE_URL` und `CHATGPT_CLIENT_VERSION` lassen sich anpassen.
- **Anthropic:** Schlüssel im Admin Bereich oder per `ANTHROPIC_API_KEY`.
- **OpenAI kompatibel:** Basis Adresse und Schlüssel.

Kosten werden mit Listenpreisen geschätzt (im Admin Bereich änderbar), damit Budget und Kostenspitzen greifen.

## Skills und MCP Server

Unter Erweiterungen gibt es einen Marktplatz mit drei Bereichen:

- **Skills** von [skills.sh](https://skills.sh): suchen, ansehen und mit einem Klick installieren. Der Inhalt kommt direkt aus dem GitHub Repository des Skills. Eigene Skills legst du im Editor an oder lädst sie über einen GitHub Link (`owner/repo/skill` oder `https://github.com/owner/repo/tree/main/skills/name`). Der Agent sieht Name und Beschreibung jedes aktiven Skills und lädt die Anweisungen mit `use_skill`, sobald eine Aufgabe passt.
- **MCP Server** aus der [offiziellen Registry](https://registry.modelcontextprotocol.io): mit einem Klick verbinden. Braucht ein Server einen Schlüssel, fragt ein kurzer Dialog danach. Verlangt er eine Anmeldung (OAuth), leitet BibuWork einmal zur Anmeldeseite des Anbieters und zurück. Eigene Server trägst du wie bisher mit Adresse und Headern ein.
- **Plugins** wie unten beschrieben.

Die Installation eines Skills fragt standardmäßig einmal nach (Regel „Skills installieren“). `GITHUB_TOKEN` ist optional und hebt nur das Abruflimit von GitHub an.

## Plugins

Ein Plugin ist ein Ordner mit `plugin.json`:

```json
{
  "name": "zaehler",
  "version": "1.0.0",
  "description": "Zählt Wörter",
  "instructions": "Nutze zaehlen, wenn Wörter gezählt werden sollen.",
  "tools": [{
    "name": "zaehlen",
    "description": "Zählt Wörter in einem Text",
    "readOnly": true,
    "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] },
    "command": "python3 /plugins/zaehler/tool.py"
  }]
}
```

Installation als ZIP unter Erweiterungen, Plugins. Werkzeuge laufen in der Box (Mode Voll), die Eingabe kommt als JSON über stdin und `BIBU_INPUT`. Werkzeuge ohne `readOnly: true` gelten als schreibend und fragen standardmäßig nach.

## Sicherheitsmodell

Kurz, ausführlich in [SECURITY.md](SECURITY.md) und [docs/decisions.md](docs/decisions.md):

- **Trennung der Nutzer in der Datenbank.** Row Level Security auf allen Tabellen mit Nutzerdaten. Die App Rolle ist weder Superuser noch BYPASSRLS, die Nutzer Id gilt pro Transaktion. Hintergrundarbeit läuft unter einer eng begrenzten System Rolle.
- **Eine Stelle für jeden Werkzeugaufruf.** `executeTool` prüft Kill Switch, Freigabe und Richtlinie und schreibt jede Entscheidung in `audit_log`. Kritische Aufrufe pausieren den Job, bis jemand Ja oder Nein sagt.
- **Abgeschottete Boxen.** uid 1000, keine Capabilities, no-new-privileges, Limits, nur das eigene Projektverzeichnis, ein eigenes internes Netz pro Box. Internet nur über Squid, private Bereiche, Host und Metadaten sind immer gesperrt. Boxen bekommen keine Schlüssel, nur ein kurzes Token pro Befehl.
- **Docker nur über den Wächter.** Allowlist für Endpunkte und Felder, Exec nur in Boxen dieses Runners.
- **Eigene Container ohne root**, mit Limits und schreibgeschütztem Dateisystem, getrennte Netze für Datenbank, App, Werkzeuge, Boxen und Docker.

## Grenzen

- **Der Docker Wächter hat den Docker Socket.** Er lässt nur gehärtete Boxen zu, eine Lücke im Wächter wäre aber eine Lücke zum Host. Rootless Docker oder eine VM pro Runner senken das Risiko weiter. Das VM Backend ist vorbereitet, aber nicht gebaut.
- **Docker DNS in Box Netzen.** Boxen können über den eingebauten DNS Server von Docker Namen auflösen lassen. Das ist ein schmaler Kanal nach außen, der Datenverkehr selbst läuft nur über Squid.
- **Bildschirm Live Ansicht ohne VNC.** Die Ansicht zeigt Bilder etwa alle zwei Sekunden, eine direkte VNC Verbindung gibt es nicht.
- **Plugins nur neben dem Core.** Plugins laufen nur auf einem Runner, der das Datenvolume mit dem Core teilt. Der Ordner Beobachter sieht nur Dateien auf dem Volume des Core.
- **ChatGPT Endpunkt inoffiziell.** Er kann sich ohne Ankündigung ändern.
- **Rohe IP Adressen.** Der Modus „Offen“ lässt keine rohen IP Adressen zu, nur Namen.
- **MCP nur entfernt.** Der Marktplatz verbindet nur Server mit Streamable HTTP oder SSE. Lokale MCP Pakete (npm, pip, Docker) laufen nicht. Für OAuth muss die Rückruf Adresse unter `APP_URL` für den Anbieter zulässig sein, manche verlangen `https`.
- **Firecrawl und Browserless gehen direkt ins Internet.** Sie liegen in eigenen Netzen ohne Zugriff auf Datenbank, Runner oder Boxen, ihr ausgehender Verkehr läuft aber noch nicht über Squid.

## Lizenz

GNU Affero General Public License 3.0 oder später, siehe [LICENSE](LICENSE) und die Begründung in [docs/decisions.md](docs/decisions.md).
