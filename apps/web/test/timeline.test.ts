import { describe, expect, it } from "vitest";
import type { MessageDTO, MessagePart } from "@bibu/shared";
import { buildPieces, fmtDuration, groupMessages, thoughtSections } from "../lib/timeline";

let seq = 0;
function msg(role: MessageDTO["role"], kind: MessageDTO["kind"], parts: MessagePart[], jobId: string | null = "j1"): MessageDTO {
  seq += 1;
  return { id: `m${seq}`, threadId: "t", jobId, botId: null, reactions: [], role, kind, parts, model: null, createdAt: new Date(Date.UTC(2026, 10, 16, 10, 0, seq)).toISOString() };
}
const text = (t: string): MessagePart => ({ type: "text", text: t });
const step = (name: string): MessagePart => ({ type: "tool-call", toolCallId: `c${seq}${name}`, toolName: name, input: {}, status: "done" });

describe("Gedanken", () => {
  it("nimmt fette Überschriften als Titel und zeigt keine Sternchen", () => {
    const t = thoughtSections("**Suche planen**\n\nErst suchen.\n\n**Quellen wählen**\n\nDirekt beim Anbieter.");
    expect(t).toEqual([
      { title: "Suche planen", body: "Erst suchen." },
      { title: "Quellen wählen", body: "Direkt beim Anbieter." },
    ]);
  });

  it("nimmt sonst den ersten Satz und wiederholt ihn nicht im Rest", () => {
    expect(thoughtSections("Der Nutzer möchte Ökostrom. Ich prüfe die Tarife.")).toEqual([{ title: "Der Nutzer möchte Ökostrom.", body: "Ich prüfe die Tarife." }]);
    expect(thoughtSections("Kurz und knapp.")).toEqual([{ title: "Kurz und knapp.", body: "" }]);
    expect(thoughtSections("  \n ")).toEqual([]);
  });
});

describe("Verlauf eines Jobs", () => {
  it("hält einen Job mit Nachricht während der Arbeit in einem Block", () => {
    const list = [
      msg("user", "chat", [text("Recherchiere")], null),
      msg("assistant", "chat", [step("web_search")]),
      msg("user", "steering", [text("Auch Ökostrom")]),
      msg("assistant", "reception", [text("Gebe ich weiter.")]),
      msg("assistant", "notice", [{ type: "notice", kind: "steering", text: "Neue Nachricht am Prüfpunkt gelesen" }]),
      msg("assistant", "chat", [step("browser"), text("Fertig")]),
    ];
    const groups = groupMessages(list);
    expect(groups.map((g) => g.type)).toEqual(["user", "job"]);
    const job = groups[1];
    if (job?.type !== "job") throw new Error("kein Job");
    const pieces = buildPieces(job.ms);
    expect(pieces.map((p) => p.kind)).toEqual(["seg", "steer", "seg"]);
    const steer = pieces[1];
    if (steer?.kind !== "steer") throw new Error("keine Nachricht");
    expect(steer.read).toBe(true);
    expect(steer.reply?.kind).toBe("reception");
  });

  it("markiert eine Nachricht erst als gelesen, wenn danach weitergearbeitet wird", () => {
    const pieces = buildPieces([msg("assistant", "chat", [step("shell")]), msg("user", "steering", [text("Stopp bei Fehlern")])]);
    const steer = pieces[1];
    expect(steer?.kind === "steer" && steer.read).toBe(false);
  });

  it("legt Pausen in die Schritte und Fehler als eigene Zeile darunter", () => {
    const pieces = buildPieces([
      msg("assistant", "chat", [step("shell")]),
      msg("assistant", "notice", [{ type: "notice", kind: "paused", text: "Pausiert" }]),
      msg("assistant", "notice", [{ type: "notice", kind: "error", text: "Kaputt" }]),
    ]);
    expect(pieces.map((p) => p.kind)).toEqual(["seg", "notice"]);
    const seg = pieces[0];
    expect(seg?.kind === "seg" && seg.work.map((w) => w.kind)).toEqual(["step", "note"]);
  });
});

describe("Dauer", () => {
  it("schreibt Sekunden, Minuten und Stunden", () => {
    expect(fmtDuration(400)).toBe("1 s");
    expect(fmtDuration(42_000)).toBe("42 s");
    expect(fmtDuration(125_000)).toBe("2 min 5 s");
    expect(fmtDuration(3_720_000)).toBe("1 h 2 min");
  });
});
