import { z } from "zod";
import { defineTool } from "../types";
import { sendEmail } from "../../services/notify";

export const sendEmailTool = defineTool({
  name: "send_email",
  category: "core",
  description:
    "Sendet eine E-Mail über den SMTP Server der Instanz. Jeder Versand braucht die ausdrückliche Freigabe des Nutzers, bereite den Text deshalb vollständig vor und sende erst, wenn der Inhalt fertig ist.",
  schema: z.object({
    to: z.string().trim().email().describe("Empfänger"),
    subject: z.string().trim().min(1).max(300),
    text: z.string().min(1).max(50_000).describe("Klartext der Mail"),
  }),
  label: (i) => `${i.to}: ${i.subject}`.slice(0, 80),
  classify: (i) => [{ rule: "message.send", detail: `Mail an ${i.to}` }],
  async execute(input) {
    const id = await sendEmail(input);
    return { output: `Mail an ${input.to} gesendet${id ? ` (${id})` : ""}.`, summary: "gesendet" };
  },
});
