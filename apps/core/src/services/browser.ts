import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { env } from "../env";
import { log } from "../log";

type Session = { browser: Browser; page: Page; lastUsed: number; userId: string };

const sessions = new Map<string, Session>();
const IDLE_MS = 10 * 60 * 1000;

function endpoint(): string {
  const url = new URL(env.BROWSERLESS_URL);
  if (env.BROWSERLESS_TOKEN) url.searchParams.set("token", env.BROWSERLESS_TOKEN);
  url.searchParams.set("blockAds", "true");
  return url.toString();
}

export async function browserSession(threadId: string, userId: string): Promise<Session> {
  const existing = sessions.get(threadId);
  if (existing && existing.browser.connected && !existing.page.isClosed()) {
    existing.lastUsed = Date.now();
    return existing;
  }
  if (existing) await closeBrowserSession(threadId);
  const browser = await puppeteer.connect({ browserWSEndpoint: endpoint(), protocolTimeout: 120_000 });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 860 });
  const session: Session = { browser, page, lastUsed: Date.now(), userId };
  sessions.set(threadId, session);
  browser.on("disconnected", () => {
    if (sessions.get(threadId) === session) sessions.delete(threadId);
  });
  return session;
}

export async function closeBrowserSession(threadId: string): Promise<void> {
  const s = sessions.get(threadId);
  sessions.delete(threadId);
  if (!s) return;
  try {
    await s.browser.close();
  } catch (err) {
    log.debug({ err }, "Browser Sitzung bereits geschlossen");
  }
}

export function hasBrowserSession(threadId: string): boolean {
  return sessions.has(threadId);
}

setInterval(() => {
  const now = Date.now();
  for (const [threadId, s] of sessions) {
    if (now - s.lastUsed > IDLE_MS) void closeBrowserSession(threadId);
  }
}, 60_000).unref();

export async function pageSnapshot(page: Page, maxChars: number): Promise<{ url: string; title: string; text: string; links: Array<{ text: string; href: string }>; inputs: string[] }> {
  const data = await page.evaluate((limit: number) => {
    const doc = (globalThis as unknown as { document: { title: string; body: { innerText: string } | null; querySelectorAll: (s: string) => ArrayLike<Record<string, unknown>> } }).document;
    const text = (doc.body?.innerText ?? "").replace(/\n{3,}/g, "\n\n").slice(0, limit);
    const links = Array.from(doc.querySelectorAll("a[href]"))
      .slice(0, 60)
      .map((a) => ({ text: String(a.innerText ?? "").trim().slice(0, 80), href: String(a.href ?? "") }))
      .filter((l) => l.text && l.href.startsWith("http"));
    const inputs = Array.from(doc.querySelectorAll("input, textarea, select, button"))
      .slice(0, 40)
      .map((el) => {
        const tag = String(el.tagName ?? "").toLowerCase();
        const id = el.id ? `#${String(el.id)}` : "";
        const name = el.name ? `[name="${String(el.name)}"]` : "";
        const label = String(el.placeholder ?? el.innerText ?? el.value ?? "").trim().slice(0, 40);
        return `${tag}${id}${name}${label ? ` (${label})` : ""}`;
      });
    return { title: doc.title, text, links, inputs };
  }, maxChars);
  return { url: page.url(), ...data };
}
