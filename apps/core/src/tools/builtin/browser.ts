import { z } from "zod";
import { defineTool, truncate, type ToolContext } from "../types";
import { browserSession, closeBrowserSession, pageSnapshot } from "../../services/browser";
import { registerAgentFile } from "../../services/files";

async function capture(ctx: ToolContext, page: Awaited<ReturnType<typeof browserSession>>["page"]): Promise<string | null> {
  try {
    const shot = await page.screenshot({ type: "jpeg", quality: 70, encoding: "base64" });
    const runner = await ctx.runner();
    const rel = `.bibu/browser/${Date.now()}.jpg`;
    const w = await runner.writeFile(ctx.workspace, rel, String(shot), "base64");
    const file = await registerAgentFile({ userId: ctx.userId, root: ctx.workspace, rel: w.path, threadId: ctx.threadId, projectId: ctx.projectId, size: w.size });
    return file.id;
  } catch {
    return null;
  }
}

export const browserTool = defineTool({
  name: "browser",
  category: "browser",
  description:
    "Steuert einen echten Browser (Browserless, eigene Sitzung pro Thread, frisches Profil). Aktionen: open (url), click (selector oder text), type (selector, text, submit), press (key), scroll (direction), read (Text der Seite), back, close. Nach jeder Aktion kommen Adresse, Titel, sichtbarer Text, Links und Eingabefelder zurück.",
  schema: z.object({
    action: z.enum(["open", "click", "type", "press", "scroll", "read", "back", "close"]),
    url: z.string().optional(),
    selector: z.string().optional(),
    text: z.string().optional(),
    key: z.string().optional(),
    submit: z.boolean().default(false),
    direction: z.enum(["down", "up"]).default("down"),
  }),
  label: (i) => (i.action === "open" ? (i.url ?? "") : `${i.action}${i.selector ? ` ${i.selector}` : ""}${i.text && i.action !== "type" ? ` ${i.text}` : ""}`),
  async execute(input, ctx) {
    if (input.action === "close") {
      await closeBrowserSession(ctx.threadId);
      return { output: "Browser Sitzung beendet.", summary: "geschlossen" };
    }
    const { page } = await browserSession(ctx.threadId, ctx.userId);
    const nav = { waitUntil: "networkidle2" as const, timeout: 45_000 };
    switch (input.action) {
      case "open": {
        if (!input.url) return { output: "Für open wird url benötigt.", isError: true };
        const url = /^https?:\/\//.test(input.url) ? input.url : `https://${input.url}`;
        await page.goto(url, nav);
        break;
      }
      case "click": {
        if (input.selector) {
          await page.waitForSelector(input.selector, { timeout: 10_000 });
          await Promise.all([page.waitForNavigation(nav).catch(() => undefined), page.click(input.selector)]);
        } else if (input.text) {
          const handle = await page.waitForSelector(`::-p-text(${input.text})`, { timeout: 10_000 });
          if (!handle) return { output: `Kein Element mit Text "${input.text}" gefunden.`, isError: true };
          await Promise.all([page.waitForNavigation(nav).catch(() => undefined), handle.click()]);
        } else return { output: "Für click wird selector oder text benötigt.", isError: true };
        break;
      }
      case "type": {
        if (!input.selector || input.text === undefined) return { output: "Für type werden selector und text benötigt.", isError: true };
        await page.waitForSelector(input.selector, { timeout: 10_000 });
        await page.click(input.selector, { count: 3 });
        await page.type(input.selector, input.text, { delay: 15 });
        if (input.submit) await Promise.all([page.waitForNavigation(nav).catch(() => undefined), page.keyboard.press("Enter")]);
        break;
      }
      case "press": {
        if (!input.key) return { output: "Für press wird key benötigt.", isError: true };
        await Promise.all([page.waitForNavigation({ ...nav, timeout: 8_000 }).catch(() => undefined), page.keyboard.press(input.key as never)]);
        break;
      }
      case "scroll": {
        await page.evaluate((dir: string) => {
          const w = globalThis as unknown as { scrollBy: (x: number, y: number) => void; innerHeight: number };
          w.scrollBy(0, (dir === "up" ? -1 : 1) * w.innerHeight * 0.85);
        }, input.direction);
        break;
      }
      case "back": {
        await page.goBack(nav).catch(() => undefined);
        break;
      }
      case "read":
        break;
    }
    const snap = await pageSnapshot(page, 24_000);
    const screenshotFileId = await capture(ctx, page);
    ctx.emit({ type: "browser", url: snap.url, title: snap.title, screenshotFileId });
    const out = [
      `Adresse: ${snap.url}`,
      `Titel: ${snap.title}`,
      `Text:\n${truncate(snap.text, 20_000)}`,
      snap.links.length ? `Links:\n${snap.links.slice(0, 40).map((l) => `- ${l.text}: ${l.href}`).join("\n")}` : "",
      snap.inputs.length ? `Bedienelemente:\n${snap.inputs.map((x) => `- ${x}`).join("\n")}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    return { output: out, summary: snap.title || snap.url, preview: { kind: "browser", url: snap.url, title: snap.title, fileId: screenshotFileId } };
  },
});
