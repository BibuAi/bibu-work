import * as webpush from "web-push";
import nodemailer from "nodemailer";
import { eq } from "drizzle-orm";
import { notifications, pushSubscriptions, user } from "@bibu/db";
import { db, sysDb } from "../db";
import { env } from "../env";
import { log } from "../log";
import { bus } from "../bus";
import { notificationDTO } from "./dto";
import { getUserSettings, setRaw } from "./settings";
import { appSettings } from "@bibu/db";

export type NotifyKind = "update" | "checkpoint" | "done" | "error" | "paused" | "approval";

let vapid: { publicKey: string; privateKey: string } | null = null;

export async function initPush(): Promise<void> {
  if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
    vapid = { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
  } else {
    const [row] = await sysDb.select().from(appSettings).where(eq(appSettings.key, "vapid"));
    if (row) vapid = row.value as { publicKey: string; privateKey: string };
    else {
      vapid = webpush.generateVAPIDKeys();
      await setRaw("vapid", vapid);
    }
  }
  webpush.setVapidDetails(env.VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);
}

export function vapidPublicKey(): string | null {
  return vapid?.publicKey ?? null;
}

const mailer = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;

export function emailAvailable(): boolean {
  return mailer !== null;
}

export async function sendEmail(opts: { to: string; subject: string; text: string }): Promise<string> {
  if (!mailer) throw new Error("Der Admin hat keinen SMTP Server eingerichtet");
  const info = await mailer.sendMail({ from: env.SMTP_FROM, to: opts.to, subject: opts.subject, text: opts.text });
  return String(info.messageId ?? "");
}

async function sendPush(userId: string, payload: { title: string; body: string; url: string }): Promise<void> {
  if (!vapid) return;
  const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
        else log.warn({ err: (err as Error).message }, "Web Push fehlgeschlagen");
      }
    }),
  );
}

async function sendNtfy(url: string, topic: string, token: string, title: string, body: string, click: string): Promise<void> {
  const headers: Record<string, string> = { Title: encodeURIComponent(title), Click: click, Tags: "robot" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${url.replace(/\/+$/, "")}/${encodeURIComponent(topic)}`, { method: "POST", headers, body, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`ntfy ${res.status}`);
}

export async function notify(opts: { userId: string; kind: NotifyKind; title: string; body: string; threadId?: string | null; jobId?: string | null; force?: boolean }): Promise<void> {
  const prefs = (await getUserSettings(opts.userId)).notifications;
  if (opts.kind === "checkpoint" && !prefs.events.checkpoint && !opts.force) return;
  const [row] = await db
    .insert(notifications)
    .values({ userId: opts.userId, kind: opts.kind, title: opts.title, body: opts.body, threadId: opts.threadId ?? null, jobId: opts.jobId ?? null })
    .returning();
  if (row) bus.user(opts.userId, { type: "notification", notification: notificationDTO(row) });
  if (!opts.force && !prefs.events[opts.kind]) return;
  const url = `${env.APP_URL}${opts.threadId ? `/t/${opts.threadId}` : "/"}`;
  const tasks: Array<Promise<void>> = [];
  if (prefs.channels.push) tasks.push(sendPush(opts.userId, { title: opts.title, body: opts.body, url }));
  if (prefs.channels.ntfy && prefs.ntfyTopic) tasks.push(sendNtfy(prefs.ntfyUrl, prefs.ntfyTopic, prefs.ntfyToken, opts.title, opts.body, url));
  if (prefs.channels.email && mailer) {
    tasks.push(
      (async () => {
        const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, opts.userId));
        if (!u) return;
        await mailer.sendMail({ from: env.SMTP_FROM, to: u.email, subject: `BibuWork: ${opts.title}`, text: `${opts.body}\n\n${url}` });
      })(),
    );
  }
  const results = await Promise.allSettled(tasks);
  for (const r of results) if (r.status === "rejected") log.warn({ err: String(r.reason) }, "Benachrichtigung fehlgeschlagen");
}
