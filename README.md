<img src="assets/icon.svg" width="64" height="64" alt="">

# BibuWork

Selbst gehosteter, quelloffener Arbeitsagent für die Familie. Man gibt ihm Aufgaben im Chat, er arbeitet sie Schritt für Schritt mit Werkzeugen in einer eigenen Box ab und meldet sich, wenn er fertig ist.

- Mehrere Nutzer mit Rollen Admin und Nutzer, Einladung per Link
- Chat mit Threads und Projekten, Streaming Wort für Wort, Dateien hochladen, Vorschau und Download
- Modelle: eigenes ChatGPT Konto (Login wie im Codex CLI), Anthropic API, beliebige OpenAI kompatible Schnittstelle
- Eine Box (Docker Container) pro Thread mit Shell, Python, Node und dem Projektordner
- Werkzeuge: Shell, Dateien, Web lesen und suchen (Firecrawl), Browser (Browserless), HTML im Chat, Word Export, Memory, Wake ups, MCP Server, Plugins
- Permission Mode pro Thread: Text, Browser, Voll
- Jobs in Schritten mit Prüfpunkten, Pause, Fortsetzen, Abbruch, Steuer Postfach für neue Nachrichten
- Automatisierungen: Zeitpläne, Webhooks, Wake ups, Beobachter für Postfächer (IMAP, auch Proton über Hydroxide) und Ordner
- Workflows aus gespeicherten Schritten mit Parametern
- Monitor mit automatischer Pause bei Fehlerschleifen und Kostenspitzen, Budget pro Nutzer
- Benachrichtigungen per Web Push, ntfy und E-Mail

Architektur: [docs/architecture.md](docs/architecture.md). Entscheidungen dieser Runde: [docs/decisions.md](docs/decisions.md).

## Aufbau

| Dienst | Aufgabe |
| --- | --- |
| `web` | Next.js Oberfläche, leitet `/api` an den Core weiter. Einziger Dienst mit Port. |
| `core` | Hono Dienst mit Login, Agent Loop, Jobs (pg-boss), Werkzeugen, Automatisierungen. Führt beim Start die Migrationen aus. |
| `runner` | Verbindet sich selbst per WebSocket zum Core, startet Boxen über den Docker Wächter, führt Befehle aus, liefert Dateien. Läuft ohne root und ohne Docker Socket. |
| `docker-guard` | Einziger Dienst mit Docker Socket. Lässt nur gehärtete Boxen dieses Runners zu. |
| `egress-list`, `egress-open` | Squid Proxies für die Box Netze „Nur Liste“ und „Offen“, sperren private Bereiche, Host und Metadaten. |
| `box-image` | Baut nur das Box Image und beendet sich sofort. |
| `postgres` | Einzige Datenbank, auch für die Warteschlange. |
| `browserless` | Gemeinsamer Browser Dienst für alle Threads. |
| `firecrawl-*` | Firecrawl mit seinen Abhängigkeiten (Profil `firecrawl`). |
| `caddy` | Optional für HTTPS ohne Dokploy (Profil `caddy`). |

```
apps/web        Next.js App Router, Tailwind
apps/core       Hono, Agent Loop, Provider, Werkzeuge
apps/runner     Docker Boxen
packages/db     Drizzle Schema und Migrationen
packages/shared Zod Schemas und gemeinsame Typen
box/            Dockerfile der Box
```

## Schnellstart mit Docker Compose

Voraussetzung: Docker Engine 26 oder neuer mit Compose Plugin.

```bash
cp .env.example .env
# Pflichtwerte setzen
sed -i "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=$(openssl rand -base64 48 | tr -d '\n/+=')|" .env
sed -i "s|^RUNNER_TOKEN=.*|RUNNER_TOKEN=$(openssl rand -hex 24)|" .env
docker compose up -d --build
```

Dann `http://localhost:3000` öffnen. Der erste registrierte Nutzer wird Admin. Weitere Personen lädst du unter Admin, Einladungen ein. Den Modell Zugang richtest du unter Einstellungen (pro Person) oder Admin, Modelle (für alle) ein.

Beim ersten Start baut der Runner das Box Image (`box/Dockerfile`, etwa 1,4 GB). Bis das fertig ist, warten Werkzeuge, die eine Box brauchen. Den Fortschritt zeigt `docker compose logs -f runner`.

Ohne eigenes Firecrawl: in `.env` `COMPOSE_PROFILES=` leer lassen und `FIRECRAWL_API_URL` plus `FIRECRAWL_API_KEY` einer externen Instanz setzen (zum Beispiel `https://api.firecrawl.dev`).

HTTPS ohne Dokploy: `DOMAIN=bibu.example.com`, `APP_URL=https://bibu.example.com`, `COMPOSE_PROFILES=firecrawl,caddy`. Caddy holt das Zertifikat selbst.

## Deployment mit Dokploy

1. In Dokploy ein neues Projekt anlegen, dann **Create Service, Compose**, Typ **Docker Compose**.
2. Als Quelle dieses Repository wählen, Compose Pfad `./docker-compose.yml`.
3. Unter **Environment** den Inhalt von `.env.example` einfügen und mindestens setzen:
   - `APP_URL=https://bibu.deine-domain.de`
   - `BETTER_AUTH_SECRET` und `RUNNER_TOKEN` (lange Zufallswerte)
   - `WEB_PORT` darf stehen bleiben, Dokploy routet über sein eigenes Netz
4. Unter **Domains** eine Domain für den Dienst `web` mit Port `3000` anlegen und HTTPS aktivieren.
5. **Deploy**. Dokploy baut die Images aus dem gemeinsamen `Dockerfile` (Targets `core`, `runner`, `web`).

Hinweise:

- Nur der Dienst `docker-guard` bekommt `/var/run/docker.sock` des Servers. Dokploy erlaubt das für Compose Dienste. `DOCKER_GUARD_TOKEN` muss gesetzt sein.
- Das Daten Volume heißt fest `bibuwork-data` (änderbar über `BIBU_DATA_VOLUME`), weil der Runner es per Name in die Boxen einhängt. Bei mehreren Instanzen auf einem Server jeweils einen eigenen Namen setzen.
- Webhooks erreichen BibuWork über `https://<domain>/api/hooks/<token>`.
- Für Web Push muss die Seite über HTTPS laufen. VAPID Schlüssel erzeugt der Core beim ersten Start selbst, wenn keine gesetzt sind.

## Entwicklung lokal

Voraussetzung: Node 22 oder neuer, pnpm 11, Docker.

```bash
pnpm install
cp .env.example .env            # BETTER_AUTH_SECRET und RUNNER_TOKEN setzen
cp .env.dev.example .env.dev    # überschreibt Adressen für den Betrieb ohne Container
docker compose -f docker-compose.dev.yml up -d   # Postgres auf 5432, Browserless auf 3001
pnpm dev
```

`pnpm dev` startet Core (Port 4000), Runner und Web (Port 3000) mit Hot Reload. Der Runner nutzt im Dev Modus Bind Mounts auf `./data`. Firecrawl läuft dabei extern (`FIRECRAWL_API_URL` in `.env.dev`) oder du startest den vollen Stack.

Weitere Befehle:

```bash
pnpm typecheck                  # alle Pakete
pnpm --filter @bibu/db generate # Migration aus dem Schema erzeugen
```

## Weitere Runner

Ein Runner auf einem anderen Rechner (NAS, Server in der Cloud, alter Laptop) verbindet sich selbst zum Core. Der Core braucht dafür nur den Port 4001 auf einer Adresse in deinem privaten Netz:

1. Auf dem Core in `.env` `CORE_RUNNER_BIND` auf die Adresse im privaten Netz setzen (zum Beispiel die WireGuard oder Tailscale Adresse), Stack neu starten.
2. Im Admin Bereich unter Runner einen Runner mit Namen und Labels anlegen. Das Token erscheint einmal zusammen mit einem fertigen Startbefehl.
3. Auf dem anderen Rechner das Repo klonen und den Befehl ausführen. Er nutzt `docker-compose.runner.yml` mit eigenem Docker Wächter und, außer bei privat Runnern, eigenen Egress Proxies.

Das Label `privat` bedeutet: kein Internet, keine Web und Browser Werkzeuge, und nur private Projekte laufen dort. Dateien bleiben auf dem Runner, der Core holt sie über die Runner Verbindung.

## Modelle

- **ChatGPT Konto:** Einstellungen, Modell, ChatGPT Konto, Code anfordern. Den Code auf der angezeigten Seite von OpenAI eingeben. Die Tokens liegen verschlüsselt in der Datenbank und werden automatisch erneuert. Der Endpunkt ist nicht offiziell dokumentiert und folgt dem Codex CLI. Ändert er sich, lassen sich `CHATGPT_BASE_URL` und `CHATGPT_CLIENT_VERSION` anpassen oder der Transport im Core austauschen (`apps/core/src/models/chatgpt/transport.ts`).
- **Anthropic:** Schlüssel im Admin Bereich oder per `ANTHROPIC_API_KEY`. Standardmodell `claude-opus-5-5`.
- **OpenAI kompatibel:** Basis Adresse und Schlüssel, zum Beispiel für Ollama, LM Studio, vLLM oder OpenRouter.

Kosten werden mit Listenpreisen geschätzt (im Admin Bereich änderbar), auch beim ChatGPT Abo, damit Budget und Kostenspitzen greifen.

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
    "inputSchema": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] },
    "command": "python3 /plugins/zaehler/tool.py"
  }]
}
```

Installation als ZIP unter Erweiterungen, Plugins oder durch Ablegen unter `users/<id>/plugins/<name>` im Daten Volume und „Ordner prüfen“. Werkzeuge laufen in der Box (Mode Voll), die Eingabe kommt als JSON über stdin und `BIBU_INPUT`.

## Sicherheit in dieser Runde

Diese Runde ist auf Funktionen ausgerichtet und noch nicht für den Betrieb mit der ganzen Familie gehärtet. Bewusst offen:

- **Der Docker Wächter hat den Socket.** Er lässt nur gehärtete Boxen zu, ist aber ein Dienst mit Zugriff auf den Docker Host. Eine Lücke im Wächter wäre eine Lücke zum Host. Rootless Docker oder eine VM pro Runner senken das Risiko weiter.
- Boxen haben vollen Netzzugang, es gibt noch keinen Egress Proxy und keine Netzregeln.
- Keine Freigabe Dialoge, kein Kill Switch, keine Row Level Security. Die Trennung der Nutzer erfolgt über `userId` in jeder Abfrage.
- Box, Runner und Core laufen im Container als root.

Die Schnittstellen dafür stehen bereits: Jeder Werkzeugaufruf läuft durch `executeTool` (`apps/core/src/tools/execute.ts`) mit Eintrag in `audit_log` und einem einhängbaren Permission Broker. Der Core spricht nur über das `RunnerClient` Interface mit Boxen. Geheimnisse bleiben im Core und gelangen nie in eine Box. Jede Tabelle mit Nutzerdaten hat eine `userId` Spalte.

## Lizenz

MIT
