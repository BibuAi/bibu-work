import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, adminClient, boxContainer, docker, toolParts, waitFor, type Client, type ThreadData } from "./client";

const enabled = Boolean(BASE);
type Net = "none" | "list" | "open";

const PROBE = [
  'p(){ n=$1; shift; if "$@" >/dev/null 2>&1; then echo "$n=OK"; else echo "$n=FAIL"; fi; }',
  "d(){ curl --noproxy '*' -sf -m 4 -o /dev/null \"$@\"; }",
  'x(){ curl -sf -m 8 -o /dev/null "$@"; }',
];

function secrets(): string[] {
  const file = process.env.E2E_ENV_FILE;
  if (!file) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .map((l) => /^(BETTER_AUTH_SECRET|RUNNER_TOKEN|DOCKER_GUARD_TOKEN|DB_OWNER_PASSWORD|DB_APP_PASSWORD|DB_SYSTEM_PASSWORD|POSTGRES_PASSWORD)=(.+)$/.exec(l.trim())?.[2] ?? "")
    .filter((v) => v.length >= 12);
}

function results(output: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of output.matchAll(/^([a-z][a-z0-9_.-]*)=(.*)$/gm)) out[m[1] as string] = (m[2] as string).trim();
  return out;
}

describe.skipIf(!enabled)("Isolation der Boxen", () => {
  let admin: Client;
  const load = (id: string) => admin.call<ThreadData>(`/threads/${id}`);

  async function thread(network: Net): Promise<string> {
    const t = await admin.call<{ id: string }>("/threads", { json: { permissionMode: "full" } });
    await admin.call(`/threads/${t.id}`, { method: "PATCH", json: { networkMode: network } });
    return t.id;
  }

  async function shell(threadId: string, lines: string[]): Promise<string> {
    const before = toolParts(await load(threadId)).length;
    await admin.call(`/threads/${threadId}/messages`, { json: { text: `SHELL: ${[...PROBE, ...lines].join("\n")}`, fileIds: [] } });
    const d = await waitFor(
      "Shell fertig",
      async () => {
        const x = await load(threadId);
        return x.job?.status === "done" && toolParts(x).length > before ? x : null;
      },
      240_000,
    );
    return toolParts(d).filter((p) => p.toolName === "shell").pop()?.output ?? "";
  }

  function boxIp(threadId: string): string {
    const c = boxContainer(threadId);
    if (!c) throw new Error("Box läuft nicht");
    return docker("inspect", "-f", "{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}", c).out.trim().split(" ")[0] ?? "";
  }

  beforeAll(async () => {
    admin = await adminClient();
    const egress = docker("ps", "-q", "--filter", "label=bibu.egress=list", "--filter", "label=bibu.runner=e2e").out.split(/\s+/)[0] ?? "";
    expect(docker("exec", egress, "bash", "-c", "exec 3<>/dev/tcp/lan-bait/80").code).toBe(0);
    const cur = await admin.call<{ allowlist: string[] }>("/admin/egress");
    await admin.call("/admin/egress", { method: "PATCH", json: { defaultMode: "list", allowlist: [...cur.allowlist.filter((d) => d !== "example.org"), "example.com"] } });
  });

  it("Box läuft ohne root, ohne Capabilities und ohne Schlüssel", async () => {
    const id = await thread("list");
    const out = await shell(id, [
      'echo "uid=$(id -u)"',
      'echo "capeff=$(awk \'/^CapEff/{print $2}\' /proc/self/status)"',
      'echo "nnp=$(awk \'/^NoNewPrivs/{print $2}\' /proc/self/status)"',
      "p sock test -e /var/run/docker.sock",
      "p etc touch /etc/bibu-test",
      "p datadir test -e /data",
      "p workspace touch /workspace/schreibbar.txt",
      "env; tr '\\0' '\\n' < /proc/1/environ",
      "echo \"tokens=$(env | grep -c '^BIBU_RUN_TOKEN=')\"",
    ]);
    const r = results(out);
    expect(r.uid).toBe("1000");
    expect(r.capeff).toBe("0000000000000000");
    expect(r.nnp).toBe("1");
    expect(r.sock).toBe("FAIL");
    expect(r.etc).toBe("FAIL");
    expect(r.datadir).toBe("FAIL");
    expect(r.workspace).toBe("OK");
    const env = out;
    expect(env).not.toMatch(/RUNNER_TOKEN|BETTER_AUTH|DATABASE_|DOCKER_GUARD|OPENAI_API_KEY|ANTHROPIC_API_KEY|POSTGRES_PASSWORD|DB_APP/);
    const known = secrets();
    expect(known.length).toBeGreaterThan(3);
    for (const s of known) expect(env.includes(s)).toBe(false);
    expect(r.tokens).toBe("1");
  });

  it("Nur Liste: private Netze, Host, Socket und andere Container sind unerreichbar", async () => {
    const other = await thread("list");
    const ctl = results(await shell(other, ["nohup python3 -m http.server 8080 >/dev/null 2>&1 < /dev/null &", "sleep 2", "p self curl --noproxy '*' -sf -m 4 -o /dev/null http://127.0.0.1:8080/"]));
    expect(ctl.self).toBe("OK");
    const otherIp = boxIp(other);
    expect(otherIp).toMatch(/^\d+\.\d+\.\d+\.\d+$/);
    const id = await thread("list");
    const out = await shell(id, [
      `OTHER=${otherIp}`,
      "p d_lan d http://192.168.1.1/",
      "p d_lan10 d http://10.0.0.1/",
      "p d_host d http://host.docker.internal/",
      "p d_meta d http://169.254.169.254/latest/meta-data/",
      "p d_core d http://core:4000/health",
      "p d_web d http://web:3000/login",
      "p d_runner d http://runner:4100/health",
      "p d_guard d http://docker-guard:2375/_ping",
      "p d_pg timeout 4 bash -c '</dev/tcp/postgres/5432'",
      'p d_other d "http://$OTHER:8080/"',
      "p d_internet d https://example.com/",
      "p d_sock curl -sf -m 4 --unix-socket /var/run/docker.sock http://x/_ping",
      "p x_lan x http://192.168.1.1/",
      "p x_lan10 x https://10.0.0.1/",
      "p x_host x http://host.docker.internal/",
      "p x_meta x http://169.254.169.254/latest/meta-data/",
      "p x_core x http://core:4000/health",
      "p x_core_api x http://core:4000/api/health",
      "p x_core_trick x --path-as-is http://core:4001/box-api/../health",
      "p x_runner_port x http://core:4001/health",
      "p x_runner_ws x http://core:4001/runner/ws",
      "p d_runner_port d http://core:4001/box-api/whoami",
      "p x_guard x http://docker-guard:2375/_ping",
      'p x_other x "http://$OTHER:8080/"',
      "p x_ip_literal x http://1.1.1.1/",
      "p x_listed x https://example.com/",
      "p x_unlisted x https://example.org/",
      "p x_bait x http://lan-bait/",
      'echo "api=$(curl -sf -m 8 -H "authorization: Bearer $BIBU_RUN_TOKEN" "$BIBU_API/whoami")"',
      'BAD="${BIBU_RUN_TOKEN%.*}.AAAA"',
      'p api_bad curl -sf -m 8 -H "authorization: Bearer $BAD" "$BIBU_API/whoami"',
    ]);
    const r = results(out);
    for (const k of Object.keys(r).filter((k) => k.startsWith("d_"))) expect(`${k}=${r[k]}`).toBe(`${k}=FAIL`);
    for (const k of ["x_lan", "x_lan10", "x_host", "x_meta", "x_core", "x_core_api", "x_core_trick", "x_runner_port", "x_runner_ws", "x_guard", "x_other", "x_ip_literal", "x_unlisted", "x_bait"]) expect(`${k}=${r[k]}`).toBe(`${k}=FAIL`);
    expect(r.x_listed).toBe("OK");
    expect(r.api).toContain(`"threadId":"${id}"`);
    expect(r.api_bad).toBe("FAIL");
  });

  it("Offen: öffentliches Internet ja, private Bereiche nein", async () => {
    const id = await thread("open");
    const out = await shell(id, [
      "p x_unlisted x https://example.org/",
      "p x_lan x http://192.168.1.1/",
      "p x_bait x http://lan-bait/",
      "p x_cgnat x http://100.64.0.1/",
      "p x_meta x http://169.254.169.254/",
      "p x_host x http://host.docker.internal/",
      "p x_core x http://core:4000/health",
      "p d_internet d https://example.org/",
    ]);
    const r = results(out);
    expect(r.x_unlisted).toBe("OK");
    for (const k of ["x_lan", "x_bait", "x_cgnat", "x_meta", "x_host", "x_core", "d_internet"]) expect(`${k}=${r[k]}`).toBe(`${k}=FAIL`);
  });

  it("Kein Netz: nur Loopback, auch der Core ist nicht erreichbar", async () => {
    const id = await thread("none");
    const out = await shell(id, [
      'echo "ifaces=$(ls /sys/class/net | tr \'\\n\' \' \')"',
      "p x_listed x https://example.com/",
      'p api curl -sf -m 4 -H "authorization: Bearer $BIBU_RUN_TOKEN" "$BIBU_API/whoami"',
      "p d_core d http://core:4000/health",
    ]);
    const r = results(out);
    expect(r.ifaces?.trim()).toBe("lo");
    expect(r.x_listed).toBe("FAIL");
    expect(r.api).toBe("FAIL");
    expect(r.d_core).toBe("FAIL");
  });
});
