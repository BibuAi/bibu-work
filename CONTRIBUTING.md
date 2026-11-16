# Mitmachen

Danke, dass du BibuWork verbessern willst. Diese Seite beschreibt, wie wir arbeiten.

## Vor dem Start

- Für größere Änderungen erst ein Issue öffnen und die Idee kurz beschreiben, damit wir die Richtung abstimmen können.
- Sicherheitslücken nie als Issue melden, sondern wie in [SECURITY.md](SECURITY.md) beschrieben.
- Entscheidungen mit Folgen für Architektur oder Sicherheit kommen mit Begründung in [docs/decisions.md](docs/decisions.md).

## Einrichtung

```bash
pnpm install
cp .env.example .env
cp .env.dev.example .env.dev
docker compose -f docker-compose.dev.yml up -d
pnpm dev
```

Für die Datenbank Tests brauchst du einen Postgres, auf dem der Test Benutzer Datenbanken anlegen darf:

```bash
docker run -d --name bibu-testdb -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:17-alpine
export TEST_DATABASE_ADMIN_URL=postgres://postgres:postgres@localhost:55432/bibu_test
```

## Regeln für Code

- TypeScript überall, streng typisiert, keine `any`.
- Keine Kommentare im Code. Namen und kleine Funktionen sollen sich selbst erklären, Begründungen gehören in `docs/decisions.md`.
- Keine Platzhalter und keine halben Funktionen. Was eingebaut wird, funktioniert vollständig.
- Jeder Werkzeugaufruf läuft über `executeTool`. Werkzeuge mit Nebenwirkungen melden über `classify`, welche Regeln sie berühren.
- Jede Tabelle mit Nutzerdaten hat `user_id` und Row Level Security. Neue Tabellen bekommen Policies und Grants in derselben Migration.
- Geheimnisse bleiben im Core. Nichts aus der Umgebung des Core darf in eine Box gelangen.
- Neue Schutzfunktionen bekommen einen Test, der fehlschlägt, wenn die Funktion ausgebaut wird. Prüfe das einmal, indem du die Funktion lokal entfernst.

## Prüfen vor dem Pull Request

```bash
pnpm typecheck
pnpm lint
pnpm test
bash scripts/e2e.sh
```

`scripts/e2e.sh` startet ein eigenes Compose Projekt `bibu-e2e` mit Mock Modell, Mock Firecrawl, Greenmail und zwei Runnern und räumt danach auf. Die CI führt dieselben Schritte aus.

## Pull Requests

- Kleine, in sich geschlossene Änderungen, eine Sache pro Pull Request.
- Beschreibe, was sich ändert, warum, und wie du es getestet hast.
- Migrationen erzeugst du mit `pnpm --filter @bibu/db generate` und prüfst sie auf einer leeren Datenbank und auf einer mit Daten.
- Mit dem Einreichen stimmst du zu, dass dein Beitrag unter der Lizenz des Projekts steht (AGPL 3.0 oder später).
