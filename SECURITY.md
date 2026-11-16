# Sicherheit

BibuWork führt Code aus, den ein Sprachmodell vorschlägt, und verwaltet die Daten mehrerer Personen. Sicherheit ist deshalb kein Zusatz, sondern ein Teil jeder Funktion. Jede Schutzfunktion hat einen Test, der fehlschlägt, wenn sie ausgebaut wird.

## Lücken melden

Bitte melde Sicherheitslücken nicht als öffentliches Issue. Nutze die private Meldung über **Security, Report a vulnerability** im Repository oder schreibe den Maintainern direkt. Beschreibe, was du gefunden hast, wie es sich nachstellen lässt und welche Version betroffen ist. Wir bestätigen den Eingang innerhalb einer Woche und melden uns mit einer Einschätzung und einem Zeitplan für die Behebung.

## Was als Lücke zählt

- Ein Nutzer kann Daten eines anderen Nutzers lesen, ändern oder löschen.
- Code in einer Box erreicht den Host, die Datenbank, den Core, den Runner, den Docker Wächter, eine andere Box oder private Adressbereiche.
- Ein kritischer Werkzeugaufruf läuft ohne die nötige Freigabe, oder der Kill Switch hält etwas nicht an.
- Schlüssel, Tokens oder Passwörter gelangen in eine Box, ins Protokoll oder an einen anderen Nutzer.
- Ein Skill kann Dateien außerhalb seines Ordners schreiben, ohne Freigabe installiert werden oder bei einem anderen Nutzer auftauchen.
- Ein MCP Rückruf verbindet ein fremdes Konto oder Tokens tauchen unverschlüsselt auf.
- Ein Runner kann sich ohne gültiges Token anmelden, sich selbst Labels geben oder Threads eines privaten Projekts außerhalb eines privat Runners ausführen.
- Über den Docker Wächter lässt sich ein privilegierter Container, ein Host Mount oder ein Exec in einen fremden Container erzeugen.

## Schutzschichten

| Schicht | Umsetzung | Belegt durch |
| --- | --- | --- |
| Trennung der Nutzer | Row Level Security, App Rolle ohne Superuser und BYPASSRLS, Nutzer Id pro Transaktion, System Rolle eng begrenzt | `packages/db/test/rls.test.ts` |
| Freigaben | Richtlinie in `executeTool`, kritische Regeln fragen, Admin Verbote bindend, Bildschirm nie lockerbar | `packages/shared/test/policy.test.ts`, `apps/core/test/approvals.test.ts`, `apps/core/test/screen.test.ts` |
| Kill Switch und Abbruch | Stoppt Jobs, Boxen, Browser und Bildschirm, beendet die Prozessgruppe in der Box | `apps/core/test/approvals.test.ts`, `tests/e2e/stack.e2e.test.ts` |
| Docker Zugriff | Wächter mit Endpunkt und Feld Allowlist, nur Boxen dieses Runners | `apps/runner/test/guard-policy.test.ts`, `apps/runner/test/guard-server.test.ts` |
| Boxen | uid 1000, keine Capabilities, eigenes Netz, Squid, kein Schlüssel, kurzes Lauf Token | `tests/e2e/isolation.e2e.test.ts`, `apps/core/test/boxtoken.test.ts` |
| Runner | Token pro Runner nur als Hash, Labels vom Admin, Sperren, Privat Trennung | `apps/core/test/runners.test.ts`, `tests/e2e/nebenkosten.e2e.test.ts` |
| Skills | Installation nach Richtlinie, Pfade und Größen geprüft, getrennt pro Nutzer, Skripte nur in der Box | `apps/core/test/skills.test.ts`, `packages/db/test/rls.test.ts` |
| MCP Anmeldung | OAuth mit PKCE, `state` an Server und Nutzer gebunden, Tokens verschlüsselt, keine Header Injection aus der Registry | `apps/core/test/mcp.test.ts` |
| ChatGPT Anmeldung | Eigene Anmeldung, Tokens nur verschlüsselt, keine fremde Anmeldedatei | `apps/core/test/chatgpt.test.ts` |
| Repository | Keine Geheimnisse im Repo, gitleaks vor jedem Push | `.gitignore`, CI |

## Bekannte Grenzen

Die Grenzen stehen in der [README](README.md#grenzen). Die wichtigste: Der Docker Wächter hat Zugriff auf den Docker Socket des Hosts. Wer BibuWork für Personen betreibt, denen er nicht vertraut, sollte jeden Runner zusätzlich in einer eigenen VM oder mit rootless Docker betreiben.

## Betrieb

- Lege den Runner Port 4001 nur auf eine Adresse in deinem privaten Netz, nie ins offene Internet.
- Setze alle Pflichtgeheimnisse aus `.env.example` mit langen Zufallswerten und bewahre `.env` außerhalb des Repositorys auf.
- Halte die Images aktuell (`docker compose build --pull`) und sichere die Datenbank regelmäßig.
