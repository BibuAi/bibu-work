import puppeteer, { type Browser, type Page } from "puppeteer-core";
import { and, eq } from "drizzle-orm";
import { browserProfiles } from "@bibu/db";
import { decrypt, encrypt } from "../crypto";
import { db, withUser } from "../db";
import { env } from "../env";
import { log } from "../log";

type Session = { browser: Browser; page: Page; lastUsed: number; userId: string; botId: string | null; saveTimer?: NodeJS.Timeout };
type Cookie = Record<string, unknown>;

// Every Bot keeps its browser profile: the cookies are saved (encrypted) after each action and
// come back with the next session, so a login lasts across chats and restarts.

async function loadProfile(page: Page, userId: string, botId: string): Promise<void> {
  const [row] = await withUser(userId, () => db.select().from(browserProfiles).where(and(eq(browserProfiles.userId, userId), eq(browserProfiles.botId, botId))));
  if (!row) return;
  try {
    const cookies = JSON.parse(decrypt(row.cookies)) as Cookie[];
    if (!cookies.length) return;
    const cdp = await page.createCDPSession();
    await cdp.send("Network.setCookies", { cookies: cookies as never });
    await cdp.detach();
  } catch (err) {
    log.warn({ err, botId }, "Browser Profil konnte nicht geladen werden");
  }
}

async function saveProfile(s: Session): Promise<void> {
  if (!s.botId || !s.browser.connected || s.page.isClosed()) return;
  try {
    const cdp = await s.page.createCDPSession();
    const { cookies } = (await cdp.send("Network.getAllCookies")) as unknown as { cookies: Cookie[] };
    await cdp.detach();
    // Session cookies too: many logins live in them, and the profile is meant to keep them.
    const keep = cookies.slice(0, 3000);
    const value = encrypt(JSON.stringify(keep));
    const botId = s.botId;
    await withUser(s.userId, () =>
      db
        .insert(browserProfiles)
        .values({ userId: s.userId, botId, cookies: value })
        .onConflictDoUpdate({ target: [browserProfiles.userId, browserProfiles.botId], set: { cookies: value, updatedAt: new Date() } }),
    );
  } catch (err) {
    log.debug({ err }, "Browser Profil nicht gespeichert");
  }
}

/** Saves the profile a moment after the last action. */
export function touchProfile(threadId: string): void {
  const s = sessions.get(threadId);
  if (!s?.botId) return;
  if (s.saveTimer) clearTimeout(s.saveTimer);
  s.saveTimer = setTimeout(() => void saveProfile(s), 1500);
}

/** Forgets the saved logins of a Bot. */
export async function clearProfile(userId: string, botId: string): Promise<void> {
  await db.delete(browserProfiles).where(and(eq(browserProfiles.userId, userId), eq(browserProfiles.botId, botId)));
}

const sessions = new Map<string, Session>();
const IDLE_MS = 10 * 60 * 1000;

function endpoint(): string {
  const url = new URL(env.BROWSERLESS_URL);
  if (env.BROWSERLESS_TOKEN) url.searchParams.set("token", env.BROWSERLESS_TOKEN);
  url.searchParams.set("blockAds", "true");
  return url.toString();
}

export async function browserSession(threadId: string, userId: string, botId: string | null = null): Promise<Session> {
  const existing = sessions.get(threadId);
  if (existing && existing.browser.connected && !existing.page.isClosed()) {
    existing.lastUsed = Date.now();
    return existing;
  }
  if (existing) await closeBrowserSession(threadId);
  const browser = await puppeteer.connect({ browserWSEndpoint: endpoint(), protocolTimeout: 120_000 });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 860 });
  if (botId) await loadProfile(page, userId, botId);
  const session: Session = { browser, page, lastUsed: Date.now(), userId, botId };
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
  if (s.saveTimer) clearTimeout(s.saveTimer);
  await saveProfile(s);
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

/** The browser page of a chat as a picture, while the user takes over. */
export async function browserShot(threadId: string): Promise<{ url: string; title: string; data: string } | null> {
  const s = sessions.get(threadId);
  if (!s || s.page.isClosed()) return null;
  s.lastUsed = Date.now();
  const data = await s.page.screenshot({ type: "jpeg", quality: 60, encoding: "base64" });
  return { url: s.page.url(), title: await s.page.title().catch(() => ""), data: String(data) };
}

/** A click, typing or a key from the user who took over the browser. */
export async function browserInput(
  threadId: string,
  input: { type: "click"; x: number; y: number } | { type: "type"; text: string } | { type: "key"; key: string } | { type: "scroll"; dy: number } | { type: "goto"; url: string } | { type: "back" },
): Promise<boolean> {
  const s = sessions.get(threadId);
  if (!s || s.page.isClosed()) return false;
  s.lastUsed = Date.now();
  const page = s.page;
  const vp = page.viewport() ?? { width: 1280, height: 860 };
  const nav = page.waitForNavigation({ waitUntil: "domcontentloaded", timeout: 6000 }).catch(() => undefined);
  switch (input.type) {
    case "click":
      await page.mouse.click(Math.round(input.x * vp.width), Math.round(input.y * vp.height));
      break;
    case "type":
      await page.keyboard.type(input.text, { delay: 12 });
      break;
    case "key":
      await page.keyboard.press(input.key as never);
      break;
    case "scroll":
      await page.mouse.wheel({ deltaY: input.dy });
      break;
    case "goto":
      await page.goto(/^https?:\/\//.test(input.url) ? input.url : `https://${input.url}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      break;
    case "back":
      await page.goBack({ waitUntil: "domcontentloaded", timeout: 15_000 }).catch(() => undefined);
      break;
  }
  if (input.type === "click" || input.type === "key") await Promise.race([nav, new Promise((r) => setTimeout(r, 700))]);
  touchProfile(threadId);
  return true;
}
