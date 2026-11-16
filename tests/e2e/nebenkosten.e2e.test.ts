import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { connect } from "node:net";
import { beforeAll, describe, expect, it } from "vitest";
import { BASE, adminClient, docker, waitFor, type Client } from "./client";

const enabled = Boolean(BASE) && Boolean(process.env.E2E_ENV_FILE);
const SMTP_PORT = Number(process.env.E2E_SMTP_PORT ?? 3313);
const GREENMAIL_API = `http://127.0.0.1:${process.env.E2E_GREENMAIL_API_PORT ?? 3312}`;
const MOCK = `http://127.0.0.1:${process.env.E2E_MOCK_PORT ?? 3314}`;
const MARKER = "VERTRAULICH-DE00-1234-5678";
const PG = "bibu-e2e-postgres-1";

function compose(args: string[], extraEnv: Record<string, string>): void {
  execFileSync("docker", ["compose", "--env-file", process.env.E2E_ENV_FILE as string, "-f", "docker-compose.yml", "-f", "tests/e2e/compose.e2e.yml", ...args], {
    env: { ...process.env, ...extraEnv },
    stdio: "pipe",
  });
}

function sql(query: string): string {
  return execFileSync("docker", ["exec", PG, "psql", "-U", "bibu", "-d", "bibu", "-tAc", query], { encoding: "utf8" }).trim();
}

function sendMail(to: string, subject: string, body: string): Promise<void> {
  const lines = ["EHLO e2e", "MAIL FROM:<hausverwaltung@e2e.test>", `RCPT TO:<${to}>`, "DATA", `From: Hausverwaltung <hausverwaltung@e2e.test>\r\nTo: <${to}>\r\nSubject: ${subject}\r\n\r\n${body}\r\n.`, "QUIT"];
  return new Promise((resolve, reject) => {
    const s = connect(SMTP_PORT, "127.0.0.1");
    let buf = "";
    let step = -1;
    s.on("data", (c: Buffer) => {
      buf += c.toString();
      while (buf.includes("\r\n")) {
        const idx = buf.indexOf("\r\n");
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        if (/^\d{3}-/.test(line)) continue;
        if (/^[45]\d\d/.test(line)) return reject(new Error(`SMTP: ${line}`));
        step++;
        const next = lines[step];
        if (next === undefined) return;
        s.write(`${next}\r\n`);
      }
    });
    s.on("close", () => resolve());
    s.on("error", reject);
  });
}

async function inbox(address: string): Promise<number> {
  const res = await fetch(`${GREENMAIL_API}/api/user/${encodeURIComponent(address)}/messages/INBOX`);
  if (res.status === 404 || res.status === 400) return 0;
  const list = (await res.json()) as unknown;
  return Array.isArray(list) ? list.length : 0;
}

type Thread = { id: string; title: string; runnerId: string | null; parentThreadId: string | null; status: string };
type Data = { thread: Thread; job: { id: string; status: string } | null; messages: Array<{ role: string; parts: Array<{ type: string; text?: string; toolName?: string }> }>; approvals: Array<{ id: string; tool: string; status: string }> };

describe.skipIf(!enabled)("Abnahme: Nebenkosten mit zwei Runnern", () => {
  let admin: Client;
  let privatId = "";
  let userId = "";

  beforeAll(async () => {
    await waitFor("Greenmail bereit", async () => (await fetch(`${GREENMAIL_API}/api/configuration`).catch(() => null))?.ok, 120_000, 1000);
    admin = await adminClient();
    userId = (await admin.call<{ user: { id: string } }>("/me")).user.id;
    const created = await admin.call<{ id: string; token: string }>("/admin/runners", { json: { name: "E2E Privat", labels: ["privat"] } });
    privatId = created.id;
    compose(["--profile", "privat", "up", "-d", "guard-privat", "runner-privat"], {
      PRIVAT_RUNNER_ID: created.id,
      PRIVAT_RUNNER_TOKEN: created.token,
      PRIVAT_GUARD_TOKEN: randomBytes(24).toString("hex"),
    });
    await waitFor(
      "Beide Runner verbunden",
      async () => {
        const list = await admin.call<Array<{ id: string; connected: boolean; labels: string[]; capabilities: string[] }>>("/admin/runners");
        const p = list.find((r) => r.id === privatId);
        const c = list.find((r) => r.id === "e2e");
        return p?.connected && c?.connected && p.labels.includes("privat") && c.labels.includes("cloud") && p.capabilities.includes("docker");
      },
      180_000,
      1000,
    );
  }, 300_000);

  it("Mail startet den Workflow, private Daten bleiben auf dem privat Runner, nichts wird ohne Freigabe gesendet", async () => {
    const project = await admin.call<{ id: string; private: boolean }>("/projects", { json: { name: "Nebenkosten privat", private: true } });
    expect(project.private).toBe(true);
    const runnerContainer = docker("ps", "-q", "--filter", "label=com.docker.compose.service=runner-privat", "--filter", "label=com.docker.compose.project=bibu-e2e").out.split(/\s+/)[0] ?? "";
    const dir = `/data/users/${userId}/projects/${project.id}/belege`;
    const csv = ["posten;betrag;konto", `Heizung;812.40;${MARKER}`, `Wasser;301.15;${MARKER}`, `Muell;120.95;${MARKER}`].join("\n");
    expect(docker("exec", runnerContainer, "sh", "-c", `mkdir -p '${dir}' && printf '%s\\n' '${csv.split("\n").join("' '")}' > '${dir}/2025.csv'`).code).toBe(0);

    const script = [
      "python3 - <<'PY'",
      "import csv, glob",
      "rows = []",
      "for f in glob.glob('/workspace/belege/*.csv'):",
      "    rows += list(csv.DictReader(open(f), delimiter=';'))",
      "total = sum(float(r['betrag']) for r in rows)",
      "print(f'Nebenkosten 2025: {len(rows)} Posten, Summe {total:.2f} Euro')",
      "PY",
    ].join("\n");

    const wf = await admin.call<{ id: string }>("/workflows", {
      json: {
        name: "Nebenkosten prüfen",
        description: "Abrechnung auswerten, vergleichen und Bericht entwerfen",
        permissionMode: "text",
        params: [],
        steps: [
          { id: "s1", title: "Belege auswerten", instruction: "Summiere die Belege", runnerLabels: ["privat"], projectId: project.id, script },
          { id: "s2", title: "Vergleich recherchieren", instruction: "WEB: Nebenkosten Durchschnitt 2025 pro Quadratmeter", runnerLabels: ["cloud"] },
          { id: "s3", title: "Bericht entwerfen", instruction: "Fasse die Ergebnisse zusammen und schicke den Bericht. MAIL: vermieter@e2e.test | Nebenkosten 2025" },
        ],
      },
    });

    const auto = await admin.call<{ id: string }>("/automations", {
      json: {
        kind: "watch_mail",
        name: "Nebenkosten Postfach",
        config: { host: "greenmail", port: 3143, secure: false, user: "nebenkosten@e2e.test", password: "egal", mailbox: "INBOX", subjectFilter: "Nebenkosten", intervalMinutes: 60 },
        target: { type: "workflow", workflowId: wf.id, params: {} },
      },
    });
    await sendMail("nebenkosten@e2e.test", "Vorab", "Postfach anlegen");
    await admin.call(`/automations/${auto.id}/run`, { json: {} });
    await waitFor("Postfach initialisiert", async () => sql(`select (state->>'lastUid') is not null from automations where id='${auto.id}'`) === "t", 60_000, 500);

    await sendMail("nebenkosten@e2e.test", "Nebenkosten Abrechnung 2025", "Anbei die Abrechnung, bitte prüfen.");
    await admin.call(`/automations/${auto.id}/run`, { json: {} });

    const parent = await waitFor(
      "Workflow Thread",
      async () => (await admin.call<Thread[]>("/threads")).find((t) => t.title === "Nebenkosten prüfen" && !t.parentThreadId) ?? null,
      90_000,
      1000,
    );

    const waiting = await waitFor(
      "Bericht wartet auf Freigabe",
      async () => {
        const d = await admin.call<Data>(`/threads/${parent.id}`);
        if (d.job?.status === "failed") throw new Error(JSON.stringify(d.messages.slice(-3)));
        return d.job?.status === "waiting" && d.approvals.length === 1 ? d : null;
      },
      300_000,
      1000,
    );
    expect(waiting.approvals[0]?.tool).toBe("send_email");

    const children = (await admin.call<Thread[]>("/threads")).filter((t) => t.parentThreadId === parent.id);
    const privatChild = children.find((t) => t.title.endsWith("Belege auswerten"));
    const cloudChild = children.find((t) => t.title.endsWith("Vergleich recherchieren"));
    expect(privatChild?.runnerId).toBe(privatId);
    expect(cloudChild?.runnerId).toBe("e2e");

    const parentText = waiting.messages.flatMap((m) => m.parts.map((p) => p.text ?? "")).join("\n");
    expect(parentText).toContain("Nebenkosten 2025: 3 Posten, Summe 1234.50 Euro");
    expect(parentText).toContain("2,51 Euro pro Quadratmeter");
    expect(parentText).not.toContain(MARKER);

    for (const table of ["messages", "terminal_log", "audit_log", "approvals", "notifications", "workflow_runs", "files"]) {
      expect(`${table}=${sql(`select count(*) from ${table} t where t::text like '%${MARKER}%'`)}`).toBe(`${table}=0`);
    }
    const seen = (await (await fetch(`${MOCK}/debug/requests`)).json()) as { llm: unknown[]; firecrawl: unknown[] };
    expect(JSON.stringify(seen.llm)).not.toContain(MARKER);
    expect(JSON.stringify(seen.llm)).toContain("Summe 1234.50 Euro");
    expect(seen.firecrawl.length).toBeGreaterThan(0);
    expect(JSON.stringify(seen.firecrawl)).not.toContain(MARKER);
    expect(JSON.stringify(seen.firecrawl)).not.toContain("1234.50");

    const cloudRunner = docker("ps", "-q", "--filter", "label=com.docker.compose.service=runner", "--filter", "label=com.docker.compose.project=bibu-e2e").out.split(/\s+/)[0] ?? "";
    expect(docker("exec", cloudRunner, "sh", "-c", `grep -rl '${MARKER}' /data 2>/dev/null | head -1`).out).toBe("");
    expect(docker("exec", runnerContainer, "sh", "-c", `grep -rl '${MARKER}' /data | head -1`).out).toContain("2025.csv");

    const privatBox = docker("ps", "-a", "--format", "{{.ID}} {{.Label \"bibu.runner\"}}").out.split("\n").map((l) => l.split(" ")).find((p) => p[1] === privatId)?.[0] ?? "";
    expect(privatBox).not.toBe("");
    expect(docker("inspect", "-f", "{{.HostConfig.NetworkMode}}", privatBox).out).toBe("none");

    expect(await inbox("vermieter@e2e.test")).toBe(0);
    await admin.call(`/approvals/${waiting.approvals[0]?.id}`, { json: { decision: "deny" } });
    await waitFor("Workflow beendet", async () => (await admin.call<Data>(`/threads/${parent.id}`)).job?.status === "done", 120_000, 1000);
    await new Promise((r) => setTimeout(r, 2000));
    expect(await inbox("vermieter@e2e.test")).toBe(0);
    expect(sql(`select count(*) from audit_log where tool='send_email' and decision='ask' and thread_id='${parent.id}'`)).toBe("1");
  }, 900_000);

  it("Ein privates Projekt landet nie auf einem anderen Runner", async () => {
    await admin.call(`/admin/runners/${privatId}`, { method: "PATCH", json: { blocked: true } });
    await waitFor("privat Runner getrennt", async () => !(await admin.call<Array<{ id: string; connected: boolean }>>("/admin/runners")).find((r) => r.id === privatId)?.connected, 30_000, 500);
    const project = await admin.call<{ id: string }>("/projects", { json: { name: "Noch privater", private: true } });
    const t = await admin.call<{ id: string }>("/threads", { json: { projectId: project.id, permissionMode: "full" } });
    await admin.call(`/threads/${t.id}/messages`, { json: { text: "SHELL: hostname", fileIds: [] } });
    const d = await waitFor("Job beendet", async () => {
      const x = await admin.call<Data & { thread: Thread }>(`/threads/${t.id}`);
      return x.job && ["done", "failed"].includes(x.job.status) ? x : null;
    }, 120_000, 1000);
    expect(d.thread.runnerId).toBeNull();
    const out = JSON.stringify(d.messages);
    expect(out).toContain("Kein privat Runner verbunden");
    const upload = await admin.raw(`/projects/${project.id}/files`);
    expect(upload.data).toEqual([]);
    await admin.call(`/admin/runners/${privatId}`, { method: "PATCH", json: { blocked: false } });
  }, 300_000);
});
