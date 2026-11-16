import path from "node:path";

export type GuardConfig = {
  runnerId: string;
  images: string[];
  dataVolume: string;
  mountMode: "volume" | "bind";
  hostDataDir: string;
  boxUser: string;
  networkPrefix: string;
};

export type Verdict = { allow: true } | { allow: false; reason: string };

export type Route =
  | { kind: "ping" }
  | { kind: "version" }
  | { kind: "containers.list" }
  | { kind: "containers.create" }
  | { kind: "container"; id: string; op: "json" | "start" | "stop" | "kill" | "wait" | "delete" | "exec" }
  | { kind: "exec"; id: string; op: "start" | "json" | "resize" }
  | { kind: "image.inspect"; name: string }
  | { kind: "image.pull" }
  | { kind: "networks.list" }
  | { kind: "networks.create" }
  | { kind: "network"; id: string; op: "json" | "delete" | "connect" | "disconnect" };

const ID = "([A-Za-z0-9][A-Za-z0-9_.-]{0,127})";

const table: Array<[string, RegExp, (m: RegExpExecArray) => Route]> = [
  ["GET", /^\/_ping$/, () => ({ kind: "ping" })],
  ["HEAD", /^\/_ping$/, () => ({ kind: "ping" })],
  ["GET", /^\/version$/, () => ({ kind: "version" })],
  ["GET", /^\/containers\/json$/, () => ({ kind: "containers.list" })],
  ["POST", /^\/containers\/create$/, () => ({ kind: "containers.create" })],
  ["GET", new RegExp(`^/containers/${ID}/json$`), (m) => ({ kind: "container", id: m[1] as string, op: "json" })],
  ["POST", new RegExp(`^/containers/${ID}/start$`), (m) => ({ kind: "container", id: m[1] as string, op: "start" })],
  ["POST", new RegExp(`^/containers/${ID}/stop$`), (m) => ({ kind: "container", id: m[1] as string, op: "stop" })],
  ["POST", new RegExp(`^/containers/${ID}/kill$`), (m) => ({ kind: "container", id: m[1] as string, op: "kill" })],
  ["POST", new RegExp(`^/containers/${ID}/wait$`), (m) => ({ kind: "container", id: m[1] as string, op: "wait" })],
  ["DELETE", new RegExp(`^/containers/${ID}$`), (m) => ({ kind: "container", id: m[1] as string, op: "delete" })],
  ["POST", new RegExp(`^/containers/${ID}/exec$`), (m) => ({ kind: "container", id: m[1] as string, op: "exec" })],
  ["POST", new RegExp(`^/exec/${ID}/start$`), (m) => ({ kind: "exec", id: m[1] as string, op: "start" })],
  ["GET", new RegExp(`^/exec/${ID}/json$`), (m) => ({ kind: "exec", id: m[1] as string, op: "json" })],
  ["POST", new RegExp(`^/exec/${ID}/resize$`), (m) => ({ kind: "exec", id: m[1] as string, op: "resize" })],
  ["GET", /^\/images\/(.+)\/json$/, (m) => ({ kind: "image.inspect", name: decodeURIComponent(m[1] as string) })],
  ["POST", /^\/images\/create$/, () => ({ kind: "image.pull" })],
  ["GET", /^\/networks$/, () => ({ kind: "networks.list" })],
  ["POST", /^\/networks\/create$/, () => ({ kind: "networks.create" })],
  ["GET", new RegExp(`^/networks/${ID}$`), (m) => ({ kind: "network", id: m[1] as string, op: "json" })],
  ["DELETE", new RegExp(`^/networks/${ID}$`), (m) => ({ kind: "network", id: m[1] as string, op: "delete" })],
  ["POST", new RegExp(`^/networks/${ID}/connect$`), (m) => ({ kind: "network", id: m[1] as string, op: "connect" })],
  ["POST", new RegExp(`^/networks/${ID}/disconnect$`), (m) => ({ kind: "network", id: m[1] as string, op: "disconnect" })],
];

export function stripVersion(p: string): string {
  return p.replace(/^\/v\d+\.\d+(?=\/)/, "");
}

export function parseRoute(method: string, pathname: string): Route | null {
  const p = stripVersion(pathname);
  if (p.includes("..") || p.includes("//")) return null;
  for (const [m, re, build] of table) {
    if (m !== method) continue;
    const hit = re.exec(p);
    if (hit) return build(hit);
  }
  return null;
}

type Labels = Record<string, string> | null | undefined;

export function isBox(labels: Labels, cfg: GuardConfig): boolean {
  return Boolean(labels && labels["bibu.runner"] === cfg.runnerId && labels["bibu.thread"]);
}

export function isEgress(labels: Labels, cfg: GuardConfig): boolean {
  return Boolean(labels && labels["bibu.runner"] === cfg.runnerId && (labels["bibu.egress"] === "list" || labels["bibu.egress"] === "open"));
}

export function isOwnNetwork(name: string, labels: Labels, cfg: GuardConfig): boolean {
  return Boolean(labels && labels["bibu.runner"] === cfg.runnerId && name.startsWith(cfg.networkPrefix));
}

function normalizeImage(ref: string): string {
  const last = ref.split("/").pop() ?? ref;
  return last.includes(":") || last.includes("@") ? ref : `${ref}:latest`;
}

export function imageAllowed(ref: string, cfg: GuardConfig): boolean {
  const want = normalizeImage(ref);
  return cfg.images.some((i) => normalizeImage(i) === want);
}

function deny(reason: string): Verdict {
  return { allow: false, reason };
}

const OK: Verdict = { allow: true };

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function unknownKeys(obj: Record<string, unknown>, allowed: string[]): string[] {
  return Object.keys(obj).filter((k) => !allowed.includes(k) && obj[k] !== undefined && obj[k] !== null);
}

const CREATE_KEYS = ["Image", "name", "Cmd", "WorkingDir", "Tty", "Labels", "Env", "User", "HostConfig", "NetworkingConfig", "Hostname", "AttachStdout", "AttachStderr", "AttachStdin", "OpenStdin", "StopTimeout"];
const HOST_KEYS = ["Mounts", "Memory", "NanoCpus", "PidsLimit", "NetworkMode", "SecurityOpt", "CapDrop", "CapAdd", "Init", "Privileged", "ReadonlyRootfs", "Tmpfs"];
const FORBIDDEN_SECOPT = /unconfined|label[:=]disable|systempaths/i;
const SUBPATH = /^users\/[A-Za-z0-9_-]+(\/[A-Za-z0-9 ._()-]+)*$/;

function mountAllowed(m: unknown, cfg: GuardConfig): string | null {
  if (!isObject(m)) return "Ungültiger Mount";
  const extra = unknownKeys(m, ["Type", "Source", "Target", "ReadOnly", "VolumeOptions"]);
  if (extra.length) return `Mount Felder nicht erlaubt: ${extra.join(", ")}`;
  const target = String(m.Target ?? "");
  if (!(target === "/workspace" || /^\/plugins\/[A-Za-z0-9_-]+$/.test(target))) return `Mount Ziel nicht erlaubt: ${target}`;
  if (target.startsWith("/plugins/") && m.ReadOnly !== true) return "Plugin Mounts müssen schreibgeschützt sein";
  if (cfg.mountMode === "volume") {
    if (m.Type !== "volume") return "Nur Volume Mounts erlaubt";
    if (m.Source !== cfg.dataVolume) return `Volume nicht erlaubt: ${String(m.Source)}`;
    const vo = m.VolumeOptions;
    if (!isObject(vo)) return "Subpath fehlt";
    const extraVo = unknownKeys(vo, ["Subpath"]);
    if (extraVo.length) return `Volume Optionen nicht erlaubt: ${extraVo.join(", ")}`;
    const sub = String(vo.Subpath ?? "");
    if (!SUBPATH.test(sub) || sub.split("/").some((s) => s === "." || s === "..")) return `Subpath nicht erlaubt: ${sub}`;
    return null;
  }
  if (m.Type !== "bind") return "Nur Bind Mounts erlaubt";
  if (m.VolumeOptions !== undefined) return "Volume Optionen bei Bind nicht erlaubt";
  const src = String(m.Source ?? "");
  const base = path.posix.normalize(cfg.hostDataDir.replace(/\\/g, "/"));
  const norm = path.posix.normalize(src.replace(/\\/g, "/"));
  if (norm !== src.replace(/\\/g, "/") || !norm.startsWith(`${base}/users/`)) return `Bind Quelle nicht erlaubt: ${src}`;
  return null;
}

export function validateContainerCreate(body: unknown, cfg: GuardConfig): Verdict {
  if (!isObject(body)) return deny("Ungültiger Körper");
  const extra = unknownKeys(body, CREATE_KEYS);
  if (extra.length) return deny(`Felder nicht erlaubt: ${extra.join(", ")}`);
  if (typeof body.Image !== "string" || !imageAllowed(body.Image, cfg)) return deny(`Image nicht erlaubt: ${String(body.Image)}`);
  const labels = body.Labels as Labels;
  if (!isBox(labels, cfg)) return deny("Labels bibu.runner und bibu.thread fehlen oder passen nicht");
  if (body.User !== cfg.boxUser) return deny(`Box muss als ${cfg.boxUser} laufen`);
  const hc = body.HostConfig;
  if (!isObject(hc)) return deny("HostConfig fehlt");
  const extraHc = unknownKeys(hc, HOST_KEYS);
  if (extraHc.length) return deny(`HostConfig Felder nicht erlaubt: ${extraHc.join(", ")}`);
  if (hc.Privileged === true) return deny("Privilegierte Container sind verboten");
  if (Array.isArray(hc.CapAdd) && hc.CapAdd.length > 0) return deny("CapAdd ist verboten");
  if (!Array.isArray(hc.CapDrop) || !hc.CapDrop.includes("ALL")) return deny("CapDrop ALL fehlt");
  const secopt = Array.isArray(hc.SecurityOpt) ? hc.SecurityOpt.map(String) : [];
  if (!secopt.some((s) => /^no-new-privileges(:true|=true)?$/.test(s))) return deny("no-new-privileges fehlt");
  if (secopt.some((s) => FORBIDDEN_SECOPT.test(s))) return deny("SecurityOpt nicht erlaubt");
  for (const k of ["Memory", "NanoCpus", "PidsLimit"] as const) {
    const v = hc[k];
    if (typeof v !== "number" || !(v > 0)) return deny(`${k} muss gesetzt sein`);
  }
  if ((hc.PidsLimit as number) > 4096) return deny("PidsLimit zu hoch");
  const net = String(hc.NetworkMode ?? "");
  if (!(net === "none" || net.startsWith(cfg.networkPrefix))) return deny(`Netz nicht erlaubt: ${net || "Standard"}`);
  if (body.NetworkingConfig !== undefined) {
    const nc = body.NetworkingConfig;
    if (!isObject(nc) || unknownKeys(nc, ["EndpointsConfig"]).length) return deny("NetworkingConfig nicht erlaubt");
    const eps = nc.EndpointsConfig;
    if (eps !== undefined && (!isObject(eps) || Object.keys(eps).some((k) => k !== net))) return deny("Endpunkte außerhalb des Box Netzes");
  }
  if (hc.Tmpfs !== undefined) {
    if (!isObject(hc.Tmpfs) || Object.keys(hc.Tmpfs).some((p) => !/^\/(tmp|home\/[a-z]+\/\.cache)$/.test(p))) return deny("Tmpfs Pfad nicht erlaubt");
  }
  const mounts = hc.Mounts;
  if (!Array.isArray(mounts) || mounts.length === 0) return deny("Box braucht genau ihr Projektverzeichnis");
  if (mounts.filter((m) => isObject(m) && m.Target === "/workspace").length !== 1) return deny("Genau ein Mount auf /workspace nötig");
  for (const m of mounts) {
    const problem = mountAllowed(m, cfg);
    if (problem) return deny(problem);
  }
  return OK;
}

const EXEC_KEYS = ["Cmd", "Env", "AttachStdout", "AttachStderr", "AttachStdin", "Tty", "WorkingDir", "User", "Privileged"];

export function validateExecCreate(body: unknown, cfg: GuardConfig): Verdict {
  if (!isObject(body)) return deny("Ungültiger Körper");
  const extra = unknownKeys(body, EXEC_KEYS);
  if (extra.length) return deny(`Felder nicht erlaubt: ${extra.join(", ")}`);
  if (body.Privileged === true) return deny("Privilegierte Ausführung ist verboten");
  if (body.User !== undefined && body.User !== "" && body.User !== cfg.boxUser) return deny(`Ausführung nur als ${cfg.boxUser}`);
  if (!Array.isArray(body.Cmd) || body.Cmd.length === 0) return deny("Cmd fehlt");
  return OK;
}

export function validateNetworkCreate(body: unknown, cfg: GuardConfig): Verdict {
  if (!isObject(body)) return deny("Ungültiger Körper");
  const extra = unknownKeys(body, ["Name", "Internal", "Labels", "Driver", "IPAM", "CheckDuplicate"]);
  if (extra.length) return deny(`Felder nicht erlaubt: ${extra.join(", ")}`);
  const name = String(body.Name ?? "");
  if (!name.startsWith(cfg.networkPrefix) || !/^[a-z0-9-]+$/.test(name)) return deny(`Netzname nicht erlaubt: ${name}`);
  if (body.Internal !== true) return deny("Box Netze müssen intern sein");
  if (body.Driver !== undefined && body.Driver !== "bridge") return deny("Nur bridge Netze");
  const labels = body.Labels as Labels;
  if (!labels || labels["bibu.runner"] !== cfg.runnerId) return deny("Label bibu.runner fehlt");
  if (body.IPAM !== undefined) {
    const ipam = body.IPAM;
    if (!isObject(ipam) || unknownKeys(ipam, ["Config", "Driver"]).length) return deny("IPAM nicht erlaubt");
    const conf = ipam.Config;
    if (!Array.isArray(conf) || conf.length !== 1 || !isObject(conf[0]) || unknownKeys(conf[0], ["Subnet"]).length) return deny("Genau ein Subnetz erlaubt");
    const sub = String(conf[0].Subnet ?? "");
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(sub);
    if (!m || Number(m[5]) < 24 || Number(m[5]) > 29 || m.slice(1, 5).some((o) => Number(o) > 255)) return deny(`Subnetz nicht erlaubt: ${sub}`);
  }
  return OK;
}

export function connectTarget(body: unknown): { container: string; aliases: string[] } | null {
  if (!isObject(body)) return null;
  if (unknownKeys(body, ["Container", "EndpointConfig", "Force"]).length) return null;
  if (typeof body.Container !== "string" || !body.Container) return null;
  let aliases: string[] = [];
  if (body.EndpointConfig !== undefined) {
    const ep = body.EndpointConfig;
    if (!isObject(ep) || unknownKeys(ep, ["Aliases"]).length) return null;
    if (ep.Aliases !== undefined) {
      if (!Array.isArray(ep.Aliases) || ep.Aliases.some((a) => typeof a !== "string")) return null;
      aliases = ep.Aliases as string[];
    }
  }
  return { container: body.Container, aliases };
}

export function validateConnect(target: { aliases: string[] }, labels: Labels, cfg: GuardConfig): Verdict {
  if (isEgress(labels, cfg)) return target.aliases.every((a) => a === "egress") ? OK : deny("Alias nicht erlaubt");
  if (isBox(labels, cfg)) return target.aliases.length === 0 ? OK : deny("Boxen bekommen keine Aliase");
  return deny("Nur Boxen und Egress Proxy dieses Runners dürfen verbunden werden");
}

export function forceLabelFilter(query: URLSearchParams, cfg: GuardConfig): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of query) if (k === "all") out.set(k, v);
  let filters: Record<string, unknown> = {};
  const raw = query.get("filters");
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (isObject(parsed)) filters = parsed;
    } catch {
      filters = {};
    }
  }
  const labelFilter = filters.label;
  const labels: string[] = Array.isArray(labelFilter) ? labelFilter.map(String) : isObject(labelFilter) ? Object.keys(labelFilter) : [];
  const keep: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(filters)) {
    if (k === "label") continue;
    if (["name", "status", "id"].includes(k)) keep[k] = Array.isArray(v) ? v.map(String) : isObject(v) ? Object.keys(v) : [];
  }
  keep.label = [...labels.filter((l) => !l.startsWith("bibu.runner")), `bibu.runner=${cfg.runnerId}`];
  out.set("filters", JSON.stringify(keep));
  return out;
}

export function pullAllowed(query: URLSearchParams, cfg: GuardConfig): boolean {
  const from = query.get("fromImage") ?? "";
  const tag = query.get("tag") || "latest";
  if (!from || from.includes("@")) return false;
  return imageAllowed(`${from}:${tag}`, cfg);
}

export function createQuery(query: URLSearchParams): URLSearchParams | null {
  const name = query.get("name");
  const out = new URLSearchParams();
  if (name !== null) {
    if (!/^bibu-box-[a-z0-9-]{1,80}$/.test(name)) return null;
    out.set("name", name);
  }
  return out;
}

export function opQuery(route: Route, query: URLSearchParams): URLSearchParams {
  const out = new URLSearchParams();
  const pass: Record<string, string[]> = { stop: ["t"], kill: ["signal"], delete: ["force", "v"], wait: ["condition"], resize: ["h", "w"] };
  const keys = route.kind === "container" || route.kind === "exec" ? (pass[route.op] ?? []) : [];
  for (const k of keys) {
    const v = query.get(k);
    if (v !== null && /^[A-Za-z0-9-]{1,20}$/.test(v)) out.set(k, v);
  }
  return out;
}
