import { z } from "zod";
import { modeAllows } from "@bibu/shared";
import { defineTool, truncate } from "../types";
import { findEnabledSkill } from "../../services/skills";

export const SKILL_DIR = ".skills";

function isText(buf: Buffer): boolean {
  return !buf.subarray(0, 8000).includes(0);
}

export const useSkillTool = defineTool({
  name: "use_skill",
  category: "core",
  description:
    "Lädt die vollständigen Anweisungen eines installierten Skills. Rufe das auf, sobald eine Aufgabe zu einem Skill aus der Liste im Systemprompt passt, und folge dann den Anweisungen. Im Mode Voll liegen die Dateien des Skills danach unter /workspace/.skills/<name>/.",
  schema: z.object({ name: z.string().min(1).max(64) }),
  label: (i) => i.name,
  async execute(input, ctx) {
    const skill = await findEnabledSkill(ctx.userId, input.name);
    if (!skill) return { output: `Kein aktiver Skill „${input.name}“ installiert.`, isError: true };
    const lines = [`# Skill: ${skill.name}`, skill.description, "", skill.instructions];
    if (skill.files.length) {
      lines.push("", "Dateien des Skills:", ...skill.files.map((f) => `- ${f.path} (${f.size} B)`));
      if (modeAllows(ctx.mode, "full")) {
        try {
          const runner = await ctx.runner();
          await runner.writeFile(ctx.workspace, `${SKILL_DIR}/${skill.name}/SKILL.md`, `---\nname: ${skill.name}\ndescription: ${JSON.stringify(skill.description)}\n---\n\n${skill.instructions}\n`, "utf8");
          for (const f of skill.files) await runner.writeFile(ctx.workspace, `${SKILL_DIR}/${skill.name}/${f.path}`, f.data, "base64");
          lines.push("", `Die Dateien liegen jetzt unter /workspace/${SKILL_DIR}/${skill.name}/. Relative Pfade in den Anweisungen beziehen sich auf diesen Ordner.`);
        } catch (err) {
          lines.push("", `Die Dateien konnten nicht in den Arbeitsbereich gelegt werden (${err instanceof Error ? err.message : String(err)}). Lies sie mit read_skill_file.`);
        }
      } else {
        lines.push("", "Lies einzelne Dateien mit read_skill_file. Skripte ausführen geht nur im Mode Voll.");
      }
    }
    return { output: truncate(lines.join("\n"), 120_000), summary: skill.name };
  },
});

export const readSkillFileTool = defineTool({
  name: "read_skill_file",
  category: "core",
  description: "Liest eine Datei, die ein installierter Skill mitbringt, zum Beispiel eine Referenz oder Vorlage, die in den Anweisungen des Skills genannt wird.",
  schema: z.object({ name: z.string().min(1).max(64), path: z.string().min(1).max(400) }),
  label: (i) => `${i.name}/${i.path}`,
  async execute(input, ctx) {
    const skill = await findEnabledSkill(ctx.userId, input.name);
    if (!skill) return { output: `Kein aktiver Skill „${input.name}“ installiert.`, isError: true };
    const wanted = input.path.replace(/^\.?\//, "");
    if (wanted === "SKILL.md") return { output: skill.instructions, summary: "SKILL.md" };
    const file = skill.files.find((f) => f.path === wanted);
    if (!file) return { output: `Der Skill „${skill.name}“ hat keine Datei ${wanted}. Vorhanden: ${skill.files.map((f) => f.path).join(", ") || "keine"}`, isError: true };
    const buf = Buffer.from(file.data, "base64");
    if (!isText(buf)) return { output: `${wanted} ist eine Binärdatei (${buf.length} B). Im Mode Voll liegt sie nach use_skill unter /workspace/${SKILL_DIR}/${skill.name}/${wanted}.`, summary: "binär" };
    return { output: truncate(buf.toString("utf8"), 80_000), summary: `${buf.length} B` };
  },
});
