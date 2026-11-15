Du baust BibuWork, einen selbst gehosteten, quelloffenen Arbeitsagenten für meine Familie (Multi User). Lies zuerst docs/architecture.md (Architektur) und docs/prototype.html (UI Referenz, helles minimalistisches Design). Halte dich daran.

ZIEL DIESER RUNDE
Ein lauffähiges Grundsystem mit allen Kern Features, das ich per Dokploy oder mit docker compose up auf einem Server hosten kann. Fokus ganz auf Features. Keine komplizierten Rechte, keine Freigabe Dialoge, keine Netz Isolation, kein Row Level Security. Sicherheit kommt später, aber die Schnittstellen dafür müssen jetzt schon sauber sein (siehe Pflicht Schnittstellen).

STACK
- Alles TypeScript, pnpm Workspace Monorepo.
- apps/web, Next.js (App Router), Tailwind, helles minimalistisches UI nach docs/prototype.html.
- apps/core, Hono Dienst mit Agent Loop, Jobs, Orchestrator, Tool Ausführung.
- apps/runner, kleiner Dienst, der Boxen (Docker Container) startet, Befehle ausführt und Dateien liefert. Er verbindet sich selbst zum Core und holt Aufträge ab.
- packages/db, Postgres, Drizzle ORM, Migrationen, laufen beim Start des Core.
- packages/shared, Zod Schemas und gemeinsame Typen.
- Jobs und Warteschlange mit pg-boss in Postgres. Kein Redis für uns.
- Login mit Better Auth. Der erste registrierte Nutzer wird Admin, weitere Nutzer lädt der Admin per Einladungslink ein.
- Modelle über das Vercel AI SDK. Provider einstellbar im Admin Bereich und per Env: Anthropic API Key und beliebige OpenAI kompatible Base URL mit Key. Streaming zum Browser per SSE.
- Zusätzlich Login mit dem ChatGPT Konto wie im Codex CLI. Jede Person verbindet in ihren Einstellungen das eigene ChatGPT Konto per Device Code Flow (Code und Link anzeigen, im Hintergrund auf die Bestätigung warten). Die Tokens liegen verschlüsselt pro Nutzer in der Datenbank, nur im Core, und werden automatisch erneuert. Die Anfragen gehen an denselben Endpunkt wie im Codex CLI, dafür wird ein eigener Provider Adapter für das AI SDK geschrieben (Streaming und Tool Calls inklusive). Orientiere dich am Open Source Code des Codex CLI von OpenAI für Flow, Endpunkte und Header. Der Provider ist pro Nutzer wählbar, der Adapter muss austauschbar bleiben, weil der Endpunkt nicht offiziell dokumentiert ist und sich ändern kann.
- MCP Client mit dem offiziellen TypeScript SDK, Server pro Nutzer konfigurierbar.

FEATURES IN DIESER RUNDE
1. Multi User, Rollen Admin und Nutzer, jeder sieht nur seine eigenen Daten (einfach per userId Filter in jeder Query).
2. Chat mit Threads, Streaming Wort für Wort, Sidebar mit Threads und Projekten, Nutzungsanzeige (Tokens und Kosten pro Nutzer).
3. Projekte mit Dateien. Jedes Projekt hat einen Ordner pro Nutzer auf einem Volume.
4. Agent Loop mit Tools. Werkzeuge in dieser Runde: shell in der Box, Datei lesen und schreiben im Projekt, web_fetch und web_search über Firecrawl, browser über Browserless, HTML im Chat rendern (nur in sandboxed iframe), Word Export mit der docx Bibliothek.
5. Eine Box pro Thread. Der Runner startet sie beim ersten Bedarf, stoppt sie nach Leerlauf und mountet das Projektverzeichnis.
6. Jobs in Schritten mit Prüfpunkten. Pausieren, fortsetzen, abbrechen. Neue Nachricht während eines Jobs landet in einem Steuer Postfach pro Thread und wird an den Prüfpunkten gelesen. Ein kurzer Empfang Run antwortet sofort, ohne den Job zu stören.
7. Wiederkehrende Aufgaben (Cron), Webhooks als Auslöser und Wake ups, alle über pg-boss. Verwaltung im UI mit Liste, Pause und Löschen.
8. Memory pro Nutzer (einfache Einträge, die in den System Prompt fließen und im UI bearbeitbar sind).
9. Admin Bereich mit Nutzern, Einladungen, Modell Einstellungen und Protokoll Ansicht.
10. Einstellungen pro Nutzer mit Modell Provider Wahl (ChatGPT Konto, Anthropic Key, OpenAI kompatibel) und Verbinden oder Trennen des ChatGPT Kontos.
11. Workflows. Mehrstufige Abläufe aus gespeicherten Schritten und Anweisungen, manuell oder per Trigger (Cron, Webhook, Watch) startbar, mit Eingabe Parametern.
12. Watch. Auslöser bei neuen Mails (IMAP, funktioniert auch mit einer Hydroxide Bridge für Proton) und bei neuen oder geänderten Dateien in einem Ordner. Ein Treffer startet einen Thread oder Workflow.
13. Monitor Seite. Live Ansicht von laufenden Jobs mit Prüfpunkten, Kosten und Protokoll. Jobs pausieren automatisch bei Fehlerschleifen oder Kostenspitzen und melden das.
14. Benachrichtigungen. Web Push im Browser, optional ntfy oder E-Mail, bei Updates, Prüfpunkten, Fertig und Fehlern. Pro Nutzer einstellbar.
15. Plugins und Verbindungen. MCP Server und Plugins pro Nutzer verwalten, ein Plugin ist ein Ordner mit Manifest und kann Werkzeuge und Anweisungen mitbringen.
16. Budget. Monatliches Limit für Kosten oder Tokens pro Nutzer, vom Admin einstellbar. Bei Erreichen wird einfach gesperrt und der Nutzer sieht den Grund.
17. Einfacher Permission Mode pro Thread. Stufen Text (Firecrawl), Browser (plus Browserless) und Voll (plus Shell). Nicht erlaubte Werkzeuge werden dem Agenten gar nicht erst angeboten. Keine Freigabe Dialoge in dieser Runde.
18. Datei Uploads im Chat, Vorschau für Text, Bilder, PDF und HTML, Download von Ergebnissen, Ansicht der Terminal Ausgabe der Box live im Thread.

NICHT IN DIESER RUNDE
Freigabe Dialoge, Kill Switch, Egress Proxy, Firewall Regeln, RLS, VMs, Bildschirm Steuerung, Bots, Sprache, Familien Features.

FRÜHER HÄRTEN
Diese Härtung kommt vor dem Hosting für die Familie, nicht jetzt. Baue nichts davon, aber blockiere sie nicht. Freigaben für kritische Aktionen, Egress über Proxy mit Liste, Netz Regeln für Boxen, Row Level Security, Kill Switch, gehärteter Runner statt Docker Socket.

PFLICHT SCHNITTSTELLEN (damit Sicherheit später nur eingeschaltet werden muss)
- Jeder Werkzeugaufruf läuft durch genau eine Funktion executeTool(ctx, call) im Core. Aktuell erlaubt sie alles und schreibt einen Eintrag in die Tabelle audit_log. Später wird dort der Permission Broker eingehängt.
- Der Core spricht nur über ein RunnerClient Interface mit Boxen und Werkzeug Diensten, nie direkt mit Docker. Runner haben Labels und Fähigkeiten, der Core wählt beim Thread Start einen Runner. In dieser Runde gibt es einen lokalen Runner im Compose Stack.
- Firecrawl und Browserless sind eigene Dienste im Compose Stack, geteilt von allen Threads, nicht pro Box. Der Zugriff geht über Werkzeuge im Core, die Box ruft sie nie direkt auf.
- Geheimnisse (API Keys) liegen nur im Core und werden nie in die Box gegeben.
- Jede Tabelle mit Nutzerdaten hat eine userId Spalte.

DEPLOYMENT
- Eine docker-compose.yml im Projektstamm, kompatibel mit Dokploy (Compose Typ). Dienste web, core, runner, postgres, browserless und firecrawl (mit seinen Abhängigkeiten, Firecrawl alternativ über FIRECRAWL_API_URL und Key einer externen Instanz konfigurierbar).
- Benannte Volumes, Healthchecks, depends_on mit Bedingung, keine container_name, keine festen Host Ports außer optional für web. Domains und HTTPS übernimmt Dokploy, optional liegt ein Caddy Profil bei.
- Der Runner bekommt in dieser Runde /var/run/docker.sock gemountet. Das ist bewusst einfach und wird später gehärtet, vermerke das in der README.
- Box Image als eigenes Dockerfile (Debian slim, Node, Python, git, curl, gängige Tools), wird beim ersten Start gebaut oder gezogen.
- .env.example mit allen Variablen (DATABASE_URL, BETTER_AUTH_SECRET, APP_URL, ANTHROPIC_API_KEY, OPENAI_BASE_URL, OPENAI_API_KEY, FIRECRAWL_API_URL, BROWSERLESS_URL, RUNNER_TOKEN und weitere).
- README mit Deployment Anleitung für Dokploy und für lokales docker compose up, plus Entwicklung lokal mit pnpm dev.

ARBEITSWEISE
- Schreibe zuerst einen kurzen Plan mit Meilensteinen und warte nicht auf Freigabe, sondern arbeite ihn ab. Reihenfolge Skeleton und Compose startet, Datenbank und Auth, Chat und Streaming mit Providern inklusive ChatGPT Login, Runner und Box mit Tools, Permission Mode, Jobs und Steuer Postfach, Projekte und Dateien, Cron Webhooks Wake ups, Workflows und Watch, Memory, Plugins und MCP, Monitor Benachrichtigungen und Budget, Uploads und Vorschau, Admin.
- Nach jedem Meilenstein startest du den Stack, prüfst, dass er läuft, und machst einen Commit.
- Code gründlich und vollständig, typsicher, ohne Kommentare, ohne Platzhalter und ohne TODO Stubs, außer wenn oben ausdrücklich als später genannt.
- UI minimalistisch, nur hell, wie der Prototyp.
- Wenn etwas unklar ist, entscheide selbst mit der einfachsten Lösung und halte die Entscheidung kurz in docs/decisions.md fest.
