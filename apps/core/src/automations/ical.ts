import { and, eq } from "drizzle-orm";
import { automations } from "@bibu/db";
import { db } from "../db";
import { nextCron } from "./service";

// The routines (time plans) as a calendar: every run of the next 30 days, at most 300 events.

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export async function routinesCalendar(userId: string): Promise<string> {
  const rows = await db.select().from(automations).where(and(eq(automations.userId, userId), eq(automations.enabled, true)));
  const until = Date.now() + 30 * 86_400_000;
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//BibuWork//Routinen//DE", "CALSCALE:GREGORIAN", "X-WR-CALNAME:BibuWork Routinen", "X-WR-TIMEZONE:Europe/Berlin"];
  let count = 0;
  const now = stamp(new Date());
  for (const a of rows) {
    const times: Date[] = [];
    if (a.kind === "cron") {
      const cfg = a.config as { cron?: string; timezone?: string };
      if (!cfg.cron) continue;
      let at = new Date();
      for (let i = 0; i < 200 && count + times.length < 300; i++) {
        try {
          at = nextCron(cfg.cron, cfg.timezone ?? "Europe/Berlin", at);
        } catch {
          break;
        }
        if (at.getTime() > until) break;
        times.push(at);
      }
    } else if (a.kind === "wake" && a.nextRunAt) times.push(a.nextRunAt);
    for (const t of times) {
      const end = new Date(t.getTime() + 15 * 60_000);
      const target = a.target as { type?: string; prompt?: string } | null;
      lines.push(
        "BEGIN:VEVENT",
        `UID:${a.id}-${t.getTime()}@bibuwork`,
        `DTSTAMP:${now}`,
        `DTSTART:${stamp(t)}`,
        `DTEND:${stamp(end)}`,
        `SUMMARY:${esc(a.name)}`,
        `DESCRIPTION:${esc(target?.type === "thread" ? (target.prompt ?? "").slice(0, 500) : a.kind === "wake" ? String((a.config as { note?: string }).note ?? "") : "Workflow")}`,
        "END:VEVENT",
      );
      count++;
    }
  }
  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
