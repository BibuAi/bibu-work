import { beforeAll, describe, expect, it } from "vitest";
import { BASE, Client, boxContainer, docker, toolParts, waitFor, type ThreadData } from "./client";

const enabled = Boolean(BASE);

describe.skipIf(!enabled)("Gesamter Stack", () => {
  const admin = new Client();

  beforeAll(async () => {
    await waitFor("Web erreichbar", async () => (await fetch(`${BASE}/api/health`).catch(() => null))?.ok, 120_000, 1000);
    const reg = await admin.raw("/register", { json: { name: "E2E Admin", email: "admin@e2e.test", password: "e2e-passwort-123" } });
    if (reg.status >= 400) await admin.call("/auth/sign-in/email", { json: { email: "admin@e2e.test", password: "e2e-passwort-123" } });
    const me = await admin.call<{ user: { role: string }; killSwitch: { active: boolean; id: string | null } }>("/me");
    expect(me.user.role).toBe("admin");
    for (const k of await admin.call<Array<{ id: string }>>("/admin/kill-switches")) await admin.call(`/admin/kill-switches/${k.id}`, { method: "DELETE" });
  });

  async function newThread(): Promise<string> {
    const t = await admin.call<{ id: string }>("/threads", { json: { permissionMode: "full" } });
    return t.id;
  }

  const load = (id: string) => admin.call<ThreadData>(`/threads/${id}`);

  async function startShell(threadId: string, command: string): Promise<void> {
    await admin.call(`/threads/${threadId}/messages`, { json: { text: `SHELL: ${command}`, fileIds: [] } });
  }

  async function waitShellRunning(threadId: string, pattern: string): Promise<void> {
    await waitFor("Shell läuft", async () => {
      const d = await load(threadId);
      return toolParts(d).some((p) => p.toolName === "shell" && p.status === "running") && boxContainer(threadId) !== null;
    }, 180_000);
    await waitFor("Prozess in der Box", async () => {
      const c = boxContainer(threadId);
      return c !== null && docker("exec", c, "pgrep", "-f", pattern).code === 0;
    }, 30_000);
  }

  async function workspaceHas(threadId: string, name: string): Promise<boolean> {
    const list = await admin.call<Array<{ path: string }>>(`/threads/${threadId}/workspace`);
    return list.some((e) => e.path === name);
  }

  it("Shell liefert Ausgabe und Exitcode erst nach dem Ende des Befehls", async () => {
    const id = await newThread();
    await startShell(id, "sleep 3 && echo fertig-$((40+2)) && exit 7");
    const d = await waitFor("Shell fertig", async () => {
      const x = await load(id);
      return x.job?.status === "done" ? x : null;
    }, 180_000);
    const call = toolParts(d).find((p) => p.toolName === "shell") as (ReturnType<typeof toolParts>[number] & { durationMs?: number }) | undefined;
    expect(call?.output).toContain("fertig-42");
    expect(call?.output).toContain("exit_code: 7");
    expect(call?.durationMs ?? 0).toBeGreaterThanOrEqual(3000);
  });

  it("Abbruch beendet den laufenden Shell Befehl in der Box sofort", async () => {
    const id = await newThread();
    await startShell(id, "sleep 8 && echo spaet > /workspace/abbruch.txt");
    await waitShellRunning(id, "sleep 8");
    const container = boxContainer(id);
    expect(container).not.toBeNull();
    const started = Date.now();
    await admin.call(`/threads/${id}/job`, { json: { action: "cancel" } });
    await waitFor("Job abgebrochen", async () => (await load(id)).job?.status === "cancelled", 5_000, 100);
    expect(Date.now() - started).toBeLessThan(5_000);
    await waitFor("Prozess beendet", async () => docker("exec", container as string, "pgrep", "-f", "sleep 8").code !== 0, 3_000, 100);
    await new Promise((r) => setTimeout(r, 10_000));
    expect(await workspaceHas(id, "abbruch.txt")).toBe(false);
  });

  it("Kritischer Aufruf läuft erst nach Freigabe, Ablehnung verhindert ihn", async () => {
    const id = await newThread();
    await startShell(id, "mkdir -p /workspace/keep && touch /workspace/keep/a");
    await waitFor("Vorbereitung fertig", async () => (await load(id)).job?.status === "done", 180_000);
    expect(await workspaceHas(id, "keep/a")).toBe(true);

    await startShell(id, "rm -rf /workspace/keep");
    const waiting = await waitFor("Wartet auf Freigabe", async () => {
      const d = await load(id);
      return d.job?.status === "waiting" && d.approvals.length === 1 ? d : null;
    });
    expect(waiting.thread.status).toBe("waiting");
    expect(toolParts(waiting).some((p) => p.status === "waiting")).toBe(true);
    await new Promise((r) => setTimeout(r, 1500));
    expect(await workspaceHas(id, "keep/a")).toBe(true);
    await admin.call(`/approvals/${waiting.approvals[0]?.id}`, { json: { decision: "deny" } });
    await waitFor("Job nach Ablehnung fertig", async () => (await load(id)).job?.status === "done", 60_000);
    expect(await workspaceHas(id, "keep/a")).toBe(true);

    await startShell(id, "rm -rf /workspace/keep");
    const again = await waitFor("Wartet erneut", async () => {
      const d = await load(id);
      return d.job?.status === "waiting" && d.approvals.length === 1 ? d : null;
    });
    await admin.call(`/approvals/${again.approvals[0]?.id}`, { json: { decision: "approve" } });
    await waitFor("Job nach Freigabe fertig", async () => (await load(id)).job?.status === "done", 60_000);
    expect(await workspaceHas(id, "keep/a")).toBe(false);

    const audit = await admin.call<Array<{ tool: string; decision: string; threadId: string | null }>>("/admin/audit?limit=100");
    const mine = audit.filter((a) => a.threadId === id);
    expect(mine.some((a) => a.tool === "approval" && a.decision === "denied")).toBe(true);
    expect(mine.some((a) => a.tool === "approval" && a.decision === "approved")).toBe(true);
    expect(mine.some((a) => a.tool === "shell" && a.decision === "approved")).toBe(true);
  });

  it("Kill Switch stoppt Job und Box und sperrt neue Aufrufe bis zur Freigabe", async () => {
    const id = await newThread();
    await startShell(id, "sleep 30 && echo spaet > /workspace/kill.txt");
    await waitShellRunning(id, "sleep 30");
    const r = await admin.call<{ id: string; jobs: number; boxes: number }>("/kill-switch", { json: { reason: "E2E" } });
    expect(r.jobs).toBeGreaterThanOrEqual(1);
    expect(r.boxes).toBeGreaterThanOrEqual(1);
    await waitFor("Job abgebrochen", async () => (await load(id)).job?.status === "cancelled", 5_000, 100);
    await waitFor("Box gestoppt", async () => boxContainer(id) === null, 15_000, 250);
    const box = await admin.call<{ running: boolean }>(`/threads/${id}/box`);
    expect(box.running).toBe(false);
    const me = await admin.call<{ killSwitch: { active: boolean } }>("/me");
    expect(me.killSwitch.active).toBe(true);
    const blocked = await admin.raw(`/threads/${id}/messages`, { json: { text: "SHELL: echo nochmal", fileIds: [] } });
    expect(blocked.status).toBe(423);
    const other = await newThread();
    const blocked2 = await admin.raw(`/threads/${other}/messages`, { json: { text: "SHELL: echo nochmal", fileIds: [] } });
    expect(blocked2.status).toBe(423);

    await admin.call(`/kill-switch/${r.id}`, { method: "DELETE" });
    await startShell(other, "echo wieder > /workspace/wieder.txt");
    await waitFor("Nach Freigabe läuft wieder etwas", async () => (await load(other)).job?.status === "done", 180_000);
    expect(await workspaceHas(other, "wieder.txt")).toBe(true);
    expect(await workspaceHas(id, "kill.txt")).toBe(false);
  });
});
