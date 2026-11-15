import type { workflowRuns, workflows } from "@bibu/db";

export function fillParams(text: string, params: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-zA-Z_][a-zA-Z0-9_.]*)\s*\}\}/g, (_, key: string) => params[key] ?? `{{${key}}}`);
}

export function workflowStepText(wf: typeof workflows.$inferSelect, run: typeof workflowRuns.$inferSelect, index: number): string {
  const step = wf.steps[index];
  if (!step) return "";
  const header = `Workflow „${wf.name}“, Schritt ${index + 1} von ${wf.steps.length}: ${step.title}`;
  const paramLines = Object.entries(run.params).length
    ? `\n\nParameter:\n${Object.entries(run.params)
        .map(([k, v]) => `- ${k}: ${v}`)
        .join("\n")}`
    : "";
  const intro = index === 0 && wf.description ? `\n\nZiel des Workflows: ${wf.description}` : "";
  const rule = "\n\nErledige nur diesen Schritt. Wenn er fertig ist, antworte mit einer kurzen Zusammenfassung ohne weiteren Werkzeugaufruf.";
  return `${header}${intro}${index === 0 ? paramLines : ""}\n\n${fillParams(step.instruction, run.params)}${rule}`;
}
