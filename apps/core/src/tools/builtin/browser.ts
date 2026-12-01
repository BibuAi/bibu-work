import { z } from "zod";
import { defineTool, truncate, type ToolContext } from "../types";
import { browserSession, closeBrowserSession, pageSnapshot, touchProfile } from "../../services/browser";
import { listVault, vaultValue } from "../../services/vault";
import { addNotice } from "../../agent/threads";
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
    "Steuert einen echten Browser mit deinem eigenen Profil: Logins (Cookies) bleiben über Chats hinweg erhalten. Aktionen: open (url), click (selector oder text), type (selector, text, submit), fill_secret (selector, secret = Name eines Tresor Eintrags, field username oder secret: tippt den Wert ein, ohne dass du ihn siehst), press (key), scroll (direction), read (Text der Seite), back, handoff (text: bittet den Nutzer, selbst zu übernehmen, etwa für einen Login, ein Captcha oder eine Bestätigung; danach beende deinen Zug und warte auf seine Nachricht), close. Nach jeder Aktion kommen Adresse, Titel, sichtbarer Text, Links und Eingabefelder zurück. Passwörter fragst du nie im Chat ab: nutze fill_secret oder handoff.",
  schema: z.object({
    action: z.enum(["open", "click", "type", "fill_secret", "press", "scroll", "read", "back", "handoff", "close"]),
    secret: z.string().optional(),
    field: z.enum(["username", "secret"]).default("secret"),
    url: z.string().optional(),
    selector: z.string().optional(),
    text: z.string().optional(),
    key: z.string().optional(),
    submit: z.boolean().default(false),
    direction: z.enum(["down", "up"]).default("down"),
  }),
  label: (i) => (i.action === "open" ? (i.url ?? "") : i.action === "fill_secret" ? `${i.secret ?? ""} eintragen` : `${i.action}${i.selector ? ` ${i.selector}` : ""}${i.text && i.action !== "type" ? ` ${i.text}` : ""}`),
  async execute(input, ctx) {
    if (input.action === "close") {
      await closeBrowserSession(ctx.threadId);
      return { output: "Browser Sitzung beendet.", summary: "geschlossen" };
    }
    const { page } = await browserSession(ctx.threadId, ctx.userId, ctx.botId ?? ctx.projectId);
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
      case "fill_secret": {
        if (!input.selector || !input.secret) return { output: "Für fill_secret werden selector und secret benötigt.", isError: true };
        const value = await vaultValue(ctx.userId, input.secret, input.field);
        if (value === null) {
          const names = (await listVault(ctx.userId)).map((r) => r.name);
          return { output: `Im Tresor gibt es keinen Eintrag „${input.secret}“${input.field === "username" ? " mit Benutzernamen" : ""}. Vorhanden: ${names.join(", ") || "nichts"}. Bitte sonst den Nutzer mit handoff um den Login.`, isError: true };
        }
        await page.waitForSelector(input.selector, { timeout: 10_000 });
        await page.click(input.selector, { count: 3 });
        await page.type(input.selector, value, { delay: 15 });
        if (input.submit) await Promise.all([page.waitForNavigation(nav).catch(() => undefined), page.keyboard.press("Enter")]);
        break;
      }
      case "handoff": {
        await addNotice(ctx.userId, ctx.threadId, ctx.jobId, "takeover", input.text?.trim() || "Bitte übernimm kurz den Browser.");
        const snap = await pageSnapshot(page, 2000);
        const fileId = await capture(ctx, page);
        ctx.emit({ type: "browser", url: snap.url, title: snap.title, screenshotFileId: fileId });
        return { output: "Der Nutzer sieht jetzt eine Karte, mit der er den Browser übernehmen kann. Schreib ihm kurz, was er tun soll, und beende dann deinen Zug. Er meldet sich, wenn er fertig ist.", summary: "an dich übergeben" };
      }
      case "read":
        break;
    }
    touchProfile(ctx.threadId);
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

export const vaultListTool = defineTool({
  name: "vault_list",
  category: "browser",
  description: "Zeigt die Einträge im Tresor des Nutzers: Name, Adresse und Benutzername, nie das Passwort. Mit browser fill_secret trägst du sie ein.",
  schema: z.object({}),
  label: () => "Tresor",
  async execute(_input, ctx) {
    const rows = await listVault(ctx.userId);
    if (!rows.length) return { output: "Der Tresor ist leer. Der Nutzer kann Logins unter Einstellungen › Tresor hinterlegen, oder du bittest ihn mit browser handoff.", summary: "leer" };
    return { output: rows.map((r) => `- ${r.name}${r.url ? ` (${r.url})` : ""}${r.username ? `, Benutzer ${r.username}` : ""}`).join("\n"), summary: `${rows.length} Einträge` };
  },
});
