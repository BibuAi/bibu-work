import { z } from "zod";
import { memories } from "@bibu/db";
import { db } from "../../db";
import { defineTool } from "../types";
import { createWakeup } from "../../automations/service";

export const rememberTool = defineTool({
  name: "remember",
  category: "core",
  description:
    "Speichert eine dauerhafte Notiz über den Nutzer oder seine Vorlieben im Memory. Nur für Dinge, die in künftigen Threads hilfreich sind, nicht für Zwischenergebnisse.",
  schema: z.object({ text: z.string().min(3).max(1000), projectOnly: z.boolean().default(false) }),
  label: (i) => i.text.slice(0, 60),
  async execute(input, ctx) {
    await db.insert(memories).values({ userId: ctx.userId, text: input.text, projectId: input.projectOnly ? ctx.projectId : null, source: "agent" });
    return { output: "Im Memory gespeichert.", summary: "gespeichert" };
  },
});

export const scheduleWakeupTool = defineTool({
  name: "schedule_wakeup",
  category: "core",
  description:
    "Weckt diesen Thread später wieder auf, zum Beispiel um etwas erneut zu prüfen. Gib entweder minutes (ab jetzt) oder at (ISO Zeitpunkt) an und eine Notiz, was dann zu tun ist.",
  schema: z.object({
    minutes: z.number().int().min(1).max(60 * 24 * 60).optional(),
    at: z.string().optional(),
    note: z.string().min(1).max(2000),
  }),
  label: (i) => (i.at ? i.at : `in ${i.minutes ?? 0} min`),
  async execute(input, ctx) {
    const when = input.at ? new Date(input.at) : new Date(Date.now() + (input.minutes ?? 60) * 60_000);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) return { output: "Ungültiger Zeitpunkt.", isError: true };
    await createWakeup({ userId: ctx.userId, threadId: ctx.threadId, at: when, note: input.note, createdBy: "agent" });
    return { output: `Wake up geplant für ${when.toISOString()}.`, summary: when.toLocaleString("de-DE") };
  },
});
