import { z } from "zod";
import { BoxNetwork } from "./runner-protocol";

export const domainPattern = /^(\*\.)?([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export const EgressDomain = z
  .string()
  .trim()
  .toLowerCase()
  .transform((d) => d.replace(/^\*\./, "").replace(/^\./, ""))
  .refine((d) => domainPattern.test(d), "Ungültiger Domainname");

export const defaultAllowlist = [
  "pypi.org",
  "files.pythonhosted.org",
  "registry.npmjs.org",
  "github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
  "raw.githubusercontent.com",
];

export const EgressSettings = z.object({
  defaultMode: BoxNetwork.default("list"),
  allowlist: z.array(EgressDomain).max(500).default(defaultAllowlist),
});
export type EgressSettings = z.infer<typeof EgressSettings>;

export const EgressSettingsInput = z.object({
  defaultMode: BoxNetwork.optional(),
  allowlist: z.array(EgressDomain).max(500).optional(),
});

export const networkLabel: Record<BoxNetwork, string> = {
  none: "Kein Netz",
  list: "Nur Liste",
  open: "Offen",
};
