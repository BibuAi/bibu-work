import { eq } from "drizzle-orm";
import { userLimits } from "@bibu/db";
import { db } from "../db";
import { bus } from "../bus";
import { log } from "../log";
import type { RunnerClient } from "../runner/client";
import { getRawSetting, setRaw } from "./settings";

export class ScreenForbiddenError extends Error {
  constructor() {
    super("Die Bildschirm Stufe ist für dieses Konto nicht freigeschaltet. Nur der Admin kann sie aktivieren.");
  }
}

export async function screenAllowed(userId: string): Promise<boolean> {
  const [row] = await db.select({ screenAllowed: userLimits.screenAllowed }).from(userLimits).where(eq(userLimits.userId, userId));
  return row?.screenAllowed === true;
}

export async function assertScreenAllowed(userId: string): Promise<void> {
  if (!(await screenAllowed(userId))) throw new ScreenForbiddenError();
}

export type ScreenSettings = { sessionMinutes: number; frameIntervalMs: number };

export async function getScreenSettings(): Promise<ScreenSettings> {
  const raw = (await getRawSetting<Partial<ScreenSettings>>("screen")) ?? {};
  return { sessionMinutes: raw.sessionMinutes ?? 15, frameIntervalMs: raw.frameIntervalMs ?? 2000 };
}

export async function saveScreenSettings(next: ScreenSettings): Promise<void> {
  await setRaw("screen", next);
}

export const DISPLAY = ":99";
export const SCREENSHOT_CMD = `DISPLAY=${DISPLAY} import -window root -resize '1280x800>' -quality 60 jpg:- | base64 -w0`;

type Session = { userId: string; threadId: string; boxKey: string; expiresAt: number; timer: NodeJS.Timeout; runner: RunnerClient; busy: boolean };
const sessions = new Map<string, Session>();

export function screenSession(threadId: string): { active: boolean; expiresAt: string | null } {
  const s = sessions.get(threadId);
  if (!s || s.expiresAt <= Date.now()) return { active: false, expiresAt: null };
  return { active: true, expiresAt: new Date(s.expiresAt).toISOString() };
}

export function stopScreenSession(threadId: string, reason: string): boolean {
  const s = sessions.get(threadId);
  if (!s) return false;
  clearInterval(s.timer);
  sessions.delete(threadId);
  bus.thread(threadId, { type: "screen.state", active: false, expiresAt: null, reason });
  log.info({ threadId, reason }, "Bildschirm Sitzung beendet");
  return true;
}

export function stopScreenSessionsFor(userId: string | null, reason: string): number {
  let n = 0;
  for (const s of [...sessions.values()]) if (userId === null || s.userId === userId) n += stopScreenSession(s.threadId, reason) ? 1 : 0;
  return n;
}

async function frame(s: Session): Promise<void> {
  if (s.busy) return;
  if (s.expiresAt <= Date.now()) {
    stopScreenSession(s.threadId, "Zeitlimit erreicht");
    return;
  }
  s.busy = true;
  try {
    const r = await s.runner.exec(s.boxKey, SCREENSHOT_CMD, { timeoutSec: 20 });
    if (r.exitCode === 0 && r.stdout) bus.thread(s.threadId, { type: "screen.frame", data: r.stdout.trim(), at: new Date().toISOString() });
  } catch (err) {
    log.warn({ err: err instanceof Error ? err.message : err, threadId: s.threadId }, "Bildschirm Bild fehlgeschlagen");
  } finally {
    s.busy = false;
  }
}

export async function startScreenSession(opts: { userId: string; threadId: string; boxKey: string; runner: RunnerClient }): Promise<{ expiresAt: string }> {
  stopScreenSession(opts.threadId, "neu gestartet");
  const cfg = await getScreenSettings();
  const expiresAt = Date.now() + cfg.sessionMinutes * 60_000;
  const s: Session = { ...opts, expiresAt, busy: false, timer: setInterval(() => void frame(s), cfg.frameIntervalMs) };
  sessions.set(opts.threadId, s);
  bus.thread(opts.threadId, { type: "screen.state", active: true, expiresAt: new Date(expiresAt).toISOString(), reason: null });
  void frame(s);
  return { expiresAt: new Date(expiresAt).toISOString() };
}
