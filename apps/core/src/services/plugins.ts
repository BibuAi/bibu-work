import { boxRunEnv } from "../http/routes/boxapi";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { unzipSync } from "fflate";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { plugins, type PluginManifest } from "@bibu/db";
import { pluginsRoot } from "@bibu/shared";
import { db } from "../db";
import { env } from "../env";
import { classifyExternal } from "@bibu/shared";
import { defineTool, truncate, type ToolDef } from "../tools/types";

const ManifestSchema = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9-_]{0,40}$/),
  version: z.string().default("0.1.0"),
  description: z.string().default(""),
  instructions: z.string().default(""),
  instructionsFile: z.string().optional(),
  tools: z
    .array(
      z.object({
        name: z.string().regex(/^[a-zA-Z0-9_-]{1,40}$/),
        description: z.string().min(1),
        inputSchema: z.record(z.string(), z.unknown()).default({ type: "object", properties: {} }),
        command: z.string().min(1),
        timeoutSec: z.number().int().min(1).max(1800).optional(),
        readOnly: z.boolean().default(false),
      }),
    )
    .default([]),
});

async function readManifest(dir: string): Promise<PluginManifest> {
  const raw = JSON.parse(await readFile(path.join(dir, "plugin.json"), "utf8")) as unknown;
  const m = ManifestSchema.parse(raw);
  let instructions = m.instructions;
  if (m.instructionsFile) {
    const file = path.resolve(dir, m.instructionsFile);
    if (!file.startsWith(dir + path.sep)) throw new Error("instructionsFile liegt außerhalb des Plugins");
    instructions = await readFile(file, "utf8");
  } else {
    const md = await readFile(path.join(dir, "INSTRUCTIONS.md"), "utf8").catch(() => "");
    if (md && !instructions) instructions = md;
  }
  return { name: m.name, version: m.version, description: m.description, instructions, tools: m.tools };
}

async function upsertPlugin(userId: string, manifest: PluginManifest, relPath: string) {
  const [row] = await db
    .insert(plugins)
    .values({ userId, name: manifest.name, version: manifest.version, description: manifest.description, manifest, path: relPath })
    .onConflictDoUpdate({
      target: [plugins.userId, plugins.name],
      set: { version: manifest.version, description: manifest.description, manifest, path: relPath, updatedAt: new Date() },
    })
    .returning();
  return row;
}

export async function installPluginZip(userId: string, data: Uint8Array) {
  const entries = unzipSync(data);
  const names = Object.keys(entries);
  const manifestPath = names.filter((n) => n.endsWith("plugin.json")).sort((a, b) => a.length - b.length)[0];
  if (!manifestPath) throw new Error("plugin.json fehlt im Archiv");
  const prefix = manifestPath.slice(0, -"plugin.json".length);
  const manifestRaw = JSON.parse(Buffer.from(entries[manifestPath] as Uint8Array).toString("utf8")) as { name?: string };
  const name = ManifestSchema.shape.name.parse(manifestRaw.name);
  const rel = `${pluginsRoot(userId)}/${name}`;
  const dir = path.resolve(env.DATA_DIR, rel);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const n of names) {
    if (!n.startsWith(prefix) || n.endsWith("/")) continue;
    const target = path.resolve(dir, n.slice(prefix.length));
    if (!target.startsWith(dir + path.sep)) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, entries[n] as Uint8Array);
  }
  const manifest = await readManifest(dir);
  return upsertPlugin(userId, manifest, rel);
}

export async function scanPlugins(userId: string) {
  const root = path.resolve(env.DATA_DIR, pluginsRoot(userId));
  await mkdir(root, { recursive: true });
  const found: string[] = [];
  const errors: Array<{ folder: string; error: string }> = [];
  for (const folder of await readdir(root)) {
    const dir = path.join(root, folder);
    if (!(await stat(dir)).isDirectory()) continue;
    try {
      const manifest = await readManifest(dir);
      await upsertPlugin(userId, manifest, `${pluginsRoot(userId)}/${folder}`);
      found.push(manifest.name);
    } catch (err) {
      errors.push({ folder, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return { found, errors };
}

export async function deletePlugin(userId: string, id: string): Promise<void> {
  const [p] = await db.select().from(plugins).where(and(eq(plugins.id, id), eq(plugins.userId, userId)));
  if (!p) return;
  await rm(path.resolve(env.DATA_DIR, p.path), { recursive: true, force: true });
  await db.delete(plugins).where(eq(plugins.id, id));
}

export async function enabledPlugins(userId: string) {
  return db.select().from(plugins).where(and(eq(plugins.userId, userId), eq(plugins.enabled, true)));
}

export async function pluginToolsFor(userId: string): Promise<ToolDef[]> {
  const list = await enabledPlugins(userId);
  const out: ToolDef[] = [];
  for (const p of list) {
    for (const t of p.manifest.tools) {
      out.push(
        defineTool({
          name: `plugin__${p.name.replace(/-/g, "_")}__${t.name}`.slice(0, 64),
          category: "plugin",
          description: `[Plugin ${p.name}] ${t.description}`,
          schema: z.record(z.string(), z.unknown()),
          jsonSchema: { type: "object", ...t.inputSchema },
          label: () => `${p.name} · ${t.name}`,
          classify: () => classifyExternal("plugin", t.name, t.readOnly === true),
          async execute(input, ctx) {
            const runner = await ctx.box();
            if (!runner.info.capabilities.includes("shared-data")) throw new Error("Plugins laufen nur auf einem Runner, der die Daten mit dem Core teilt.");
            const payload = JSON.stringify(input);
            const r = await runner.exec(ctx.threadId, t.command, {
              cwd: undefined,
              timeoutSec: t.timeoutSec ?? 300,
              env: { ...boxRunEnv(ctx.threadId, ctx.userId, t.timeoutSec ?? 300), BIBU_INPUT: payload, BIBU_PLUGIN_DIR: `/plugins/${p.name}` },
              stdin: payload,
              signal: ctx.signal,
            });
            const text = [r.stdout && truncate(r.stdout, 20_000), r.stderr && `stderr:\n${truncate(r.stderr, 6_000)}`].filter(Boolean).join("\n\n");
            return { output: text || `(keine Ausgabe, exit ${r.exitCode})`, isError: r.exitCode !== 0, summary: `exit ${r.exitCode}` };
          },
        }),
      );
    }
  }
  return out;
}
