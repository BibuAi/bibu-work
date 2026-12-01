import { z } from "zod";
import { eq } from "drizzle-orm";
import { memories, threads } from "@bibu/db";
import { bus } from "../../bus";
import { threadDTO } from "../../services/dto";
import { db } from "../../db";
import { defineTool } from "../types";
import { createWakeup } from "../../automations/service";
import { PermissionMode, modeAllows } from "@bibu/shared";
import { assertScreenAllowed } from "../../services/screen";

export const rememberTool = defineTool({
  name: "remember",
  category: "core",
  description:
    "Speichert eine dauerhafte Notiz im Memory: über den Nutzer, seine Vorlieben oder dauerhafte Regeln für dich. Nur für Dinge, die in künftigen Chats hilfreich sind, nicht für Zwischenergebnisse. Mit botOnly gilt die Notiz nur für dich, sonst für alle Bots.",
  schema: z.object({ text: z.string().min(3).max(1000), botOnly: z.boolean().default(false) }),
  label: (i) => i.text.slice(0, 60),
  async execute(input, ctx) {
    await db.insert(memories).values({ userId: ctx.userId, text: input.text, projectId: input.botOnly ? (ctx.botId ?? ctx.projectId) : null, source: "agent" });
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


export const requestModeTool = defineTool({
  name: "request_mode",
  category: "core",
  description:
    "Bittet um einen anderen Permission Mode für diesen Thread, zum Beispiel browser für Webseiten bedienen oder full für die Shell. Eine Erhöhung braucht eine Freigabe des Nutzers. Danach stehen die zusätzlichen Werkzeuge im nächsten Schritt bereit.",
  schema: z.object({ mode: PermissionMode, reason: z.string().min(3).max(500) }),
  label: (i) => i.mode,
  classify: (i, ctx) => (!modeAllows(ctx.mode, i.mode) ? [{ rule: "mode.escalate" as const, detail: `${ctx.mode} → ${i.mode}` }] : []),
  async execute(input, ctx) {
    if (input.mode === "screen") await assertScreenAllowed(ctx.userId);
    const [t] = await db.update(threads).set({ permissionMode: input.mode, updatedAt: new Date() }).where(eq(threads.id, ctx.threadId)).returning();
    if (t) {
      ctx.emit({ type: "thread.updated", thread: threadDTO(t) });
      bus.user(ctx.userId, { type: "thread.updated", thread: threadDTO(t) });
    }
    return { output: `Permission Mode ist jetzt ${input.mode}. Die passenden Werkzeuge stehen ab dem nächsten Schritt bereit.`, summary: input.mode };
  },
});
