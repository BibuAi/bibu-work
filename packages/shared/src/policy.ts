import { z } from "zod";

export const Decision = z.enum(["allow", "ask", "deny"]);
export type Decision = z.infer<typeof Decision>;

export const policyRules = {
  "fs.outside_project": { label: "Löschen oder Überschreiben außerhalb des Ordners", default: "allow" },
  "shell.destructive": { label: "Destruktive Shell Befehle", default: "allow" },
  "shell.system": { label: "Netz und Systemänderungen", default: "allow" },
  "message.send": { label: "Mails und Nachrichten senden", default: "ask" },
  "mcp.write": { label: "Schreibzugriffe über Verbindungen (MCP)", default: "ask" },
  "plugin.write": { label: "Plugin Werkzeuge mit Schreibzugriff", default: "ask" },
  "plugin.install": { label: "Plugins installieren", default: "ask" },
  "skill.install": { label: "Skills installieren", default: "allow" },
  "screen.control": { label: "Bildschirm Steuerung", default: "ask" },
  "mode.escalate": { label: "Bildschirmsteuerung einschalten", default: "ask" },
  "bot.delete": { label: "Bots löschen", default: "ask" },
} as const satisfies Record<string, { label: string; default: Decision }>;

export type RuleKey = keyof typeof policyRules;
export const ruleKeys = Object.keys(policyRules) as RuleKey[];

export const PolicyMap = z.record(z.string().regex(/^(tool:[a-zA-Z0-9_-]{1,80}|[a-z]+\.[a-z_]+)$/), Decision);
export type PolicyMap = z.infer<typeof PolicyMap>;

export type RuleHit = { rule: RuleKey; detail: string };

const rank: Record<Decision, number> = { allow: 0, ask: 1, deny: 2 };

export function strictest(decisions: Decision[]): Decision {
  return decisions.reduce<Decision>((acc, d) => (rank[d] > rank[acc] ? d : acc), "allow");
}

export type PolicyLayers = { admin: PolicyMap; user: PolicyMap; thread: PolicyMap; approvedInThread: string[] };

export const alwaysAsk = new Set<string>(["screen.control", "bot.delete"]);

export function resolveKey(key: string, layers: PolicyLayers, fallback: Decision): Decision {
  if (layers.admin[key] === "deny") return "deny";
  const d = layers.thread[key] ?? layers.user[key] ?? layers.admin[key] ?? fallback;
  return alwaysAsk.has(key) && d === "allow" ? "ask" : d;
}

export type PolicyOutcome = { decision: Decision; askKeys: string[]; denyKeys: string[] };

export function decide(toolName: string, hits: RuleHit[], layers: PolicyLayers): PolicyOutcome {
  const toolKey = `tool:${toolName}`;
  const entries = [
    { key: toolKey, d: resolveKey(toolKey, layers, "allow") },
    ...hits.map((h) => ({ key: h.rule as string, d: resolveKey(h.rule, layers, policyRules[h.rule].default) })),
  ].map((e) => (e.d === "ask" && !alwaysAsk.has(e.key) && layers.approvedInThread.includes(e.key) ? { ...e, d: "allow" as Decision } : e));
  return {
    decision: strictest(entries.map((e) => e.d)),
    askKeys: [...new Set(entries.filter((e) => e.d === "ask").map((e) => e.key))],
    denyKeys: [...new Set(entries.filter((e) => e.d === "deny").map((e) => e.key))],
  };
}

export function policyLabel(key: string): string {
  if (key.startsWith("tool:")) return `Werkzeug ${key.slice(5)}`;
  return (policyRules as Record<string, { label: string }>)[key]?.label ?? key;
}

const destructive: Array<[RegExp, string]> = [
  [/\brm\s+(?:-[a-zA-Z]*\s+)*-[a-zA-Z]*[rRf]/, "rm mit -r oder -f"],
  [/\bmkfs(\.\w+)?\b/, "Dateisystem formatieren"],
  [/\bdd\b[^|;&]*\bof=/, "dd schreibt auf ein Gerät oder eine Datei"],
  [/\b(shred|wipefs|fdisk|sfdisk|parted|blkdiscard)\b/, "Datenträger überschreiben oder partitionieren"],
  [/:\s*\(\s*\)\s*\{[^}]*:\s*\|\s*:/, "Fork Bombe"],
  [/\b(shutdown|reboot|halt|poweroff|init\s+[06])\b/, "System herunterfahren"],
  [/\bfind\b[^|;&]*\s-delete\b/, "find -delete"],
  [/\bchmod\s+-R\b/, "Rechte rekursiv ändern"],
  [/>\s*\/dev\/(sd|nvme|vd|xvd|hd)/, "auf ein Blockgerät schreiben"],
  [/\bgit\s+(clean\s+-[a-z]*f|reset\s+--hard|push\s+[^;&|]*--force)/, "Git Änderungen verwerfen oder überschreiben"],
];

const system: Array<[RegExp, string]> = [
  [/\b(iptables|ip6tables|nft|ufw)\b/, "Firewall ändern"],
  [/\bip\s+(link|route|addr|address|rule|netns)\b/, "Netzwerk ändern"],
  [/\b(ifconfig|ifup|ifdown|route\s+(add|del))\b/, "Netzwerk ändern"],
  [/\bsysctl\b\s+-w|\bsysctl\b\s+\S+=/, "Kernel Parameter ändern"],
  [/\b(mount|umount|swapon|swapoff)\b/, "Dateisysteme einhängen"],
  [/\b(systemctl|service\s+\S+\s+(start|stop|restart|disable))\b/, "Dienste steuern"],
  [/\b(useradd|userdel|usermod|groupadd|passwd|chpasswd|visudo)\b/, "Benutzer ändern"],
  [/\b(crontab|modprobe|insmod|rmmod)\b/, "System Konfiguration ändern"],
  [/\b(nc|ncat|socat)\b[^|;&]*\s-l/, "Netzwerk Dienst öffnen"],
];

const writeVerbs = new Set(["rm", "mv", "cp", "tee", "truncate", "chmod", "chown", "chgrp", "ln", "install", "rsync", "unlink", "rmdir", "touch", "mkdir"]);
const allowedRoots = [/^\/workspace(\/|$)/, /^\/tmp(\/|$)/, /^\/dev\/null$/, /^\/dev\/std(out|err)$/];

function outsidePath(path: string): boolean {
  const clean = path.replace(/^['"]|['"]$/g, "");
  return clean.startsWith("/") && !allowedRoots.some((r) => r.test(clean));
}

function outsideTargets(command: string): string[] {
  const found: string[] = [];
  for (const m of command.matchAll(/>>?\s*(['"]?\/[^\s;&|'"]+)/g)) if (m[1] && outsidePath(m[1])) found.push(m[1]);
  for (const segment of command.split(/;|&&|\|\||\||\n/)) {
    const words = segment.trim().split(/\s+/).filter(Boolean);
    while (words[0] && ["sudo", "env", "nohup", "time", "command"].includes(words[0])) words.shift();
    const verb = words[0];
    if (!verb) continue;
    const inPlaceSed = verb === "sed" && words.some((w) => w === "-i" || w.startsWith("-i"));
    if (!writeVerbs.has(verb) && !inPlaceSed) continue;
    for (const w of words.slice(1)) if (!w.startsWith("-") && outsidePath(w)) found.push(w);
  }
  return found;
}

export function classifyShell(command: string): RuleHit[] {
  const hits: RuleHit[] = [];
  const d = destructive.find(([re]) => re.test(command));
  if (d) hits.push({ rule: "shell.destructive", detail: d[1] });
  const s = system.find(([re]) => re.test(command));
  if (s) hits.push({ rule: "shell.system", detail: s[1] });
  const o = outsideTargets(command);
  if (o.length) hits.push({ rule: "fs.outside_project", detail: `Pfad ${[...new Set(o)].join(", ")}` });
  return hits;
}

const sendLike = /(^|[_\-.])(send|mail|email|message|msg|post|publish|reply|sms|tweet|notify|invite|share)([_\-.]|$)/i;

export function classifyExternal(kind: "mcp" | "plugin", toolName: string, readOnly: boolean): RuleHit[] {
  const hits: RuleHit[] = [];
  if (sendLike.test(toolName)) hits.push({ rule: "message.send", detail: toolName });
  if (!readOnly) hits.push({ rule: kind === "mcp" ? "mcp.write" : "plugin.write", detail: toolName });
  return hits;
}

export type ApprovalDTO = {
  id: string;
  threadId: string;
  jobId: string | null;
  toolCallId: string;
  tool: string;
  rules: RuleHit[];
  title: string;
  description: string;
  input: unknown;
  status: "pending" | "approved" | "denied" | "expired";
  expiresAt: string;
  decidedAt: string | null;
  createdAt: string;
};

export const ApprovalDecisionInput = z.object({ decision: z.enum(["approve", "deny", "always"]) });

export const PolicyUpdateInput = z.object({ policy: PolicyMap });
export const AdminPolicyInput = z.object({ policy: PolicyMap.optional(), approvalTimeoutMinutes: z.number().int().min(1).max(24 * 60).optional() });

export const KillSwitchInput = z.object({ scope: z.enum(["global", "user"]), userId: z.string().optional(), reason: z.string().trim().max(500).default("") });
