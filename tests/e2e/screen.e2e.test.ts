import { beforeAll, describe, expect, it } from "vitest";
import { BASE, adminClient, boxContainer, docker, toolParts, waitFor, type Client, type ThreadData } from "./client";

const enabled = Boolean(BASE);

async function firstEvent(client: Client, threadId: string, type: string, timeoutMs: number): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await client.stream(`/threads/${threadId}/events`, ctrl.signal);
    const reader = res.getReader();
    let buf = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) return false;
      buf += new TextDecoder().decode(value);
      if (buf.includes(`"type":"${type}"`)) return true;
    }
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

describe.skipIf(!enabled)("Bildschirm Stufe", () => {
  let admin: Client;
  let me = "";

  beforeAll(async () => {
    admin = await adminClient();
    me = (await admin.call<{ user: { id: string } }>("/me")).user.id;
  });

  const load = (id: string) => admin.call<ThreadData>(`/threads/${id}`);

  async function say(id: string, action: Record<string, unknown>) {
    await admin.call(`/threads/${id}/messages`, { json: { text: `SCREEN: ${JSON.stringify(action)}`, fileIds: [] } });
  }

  it("ohne Admin Freischaltung lässt sich der Modus nicht setzen", async () => {
    await admin.call(`/admin/users/${me}/screen`, { method: "PUT", json: { allowed: false } });
    const t = await admin.call<{ id: string }>("/threads", { json: { permissionMode: "full" } });
    expect((await admin.raw(`/threads/${t.id}`, { method: "PATCH", json: { permissionMode: "screen" } })).status).toBe(403);
    expect((await admin.raw("/threads", { json: { permissionMode: "screen" } })).status).toBe(403);
  });

  it("jede Sitzung braucht eine Freigabe, Live Bild und Stopp funktionieren", async () => {
    await admin.call(`/admin/users/${me}/screen`, { method: "PUT", json: { allowed: true } });
    const t = await admin.call<{ id: string; permissionMode: string }>("/threads", { json: { permissionMode: "screen" } });
    expect(t.permissionMode).toBe("screen");

    await say(t.id, { action: "screenshot" });
    const refused = await waitFor("ohne Sitzung abgelehnt", async () => {
      const d = await load(t.id);
      return d.job?.status === "done" ? d : null;
    }, 300_000);
    expect(toolParts(refused).find((p) => p.toolName === "screen")?.output).toContain("Keine freigegebene Bildschirm Sitzung");

    await say(t.id, { action: "start" });
    const waiting = await waitFor("Start wartet auf Freigabe", async () => {
      const d = await load(t.id);
      return d.job?.status === "waiting" && d.approvals.length === 1 ? d : null;
    }, 120_000);
    expect((await admin.call<{ active: boolean }>(`/threads/${t.id}/screen`)).active).toBe(false);
    const sawFrame = firstEvent(admin, t.id, "screen.frame", 60_000);
    await admin.call(`/approvals/${waiting.approvals[0]?.id}`, { json: { decision: "always" } });
    await waitFor("Start fertig", async () => (await load(t.id)).job?.status === "done", 120_000);
    expect((await admin.call<{ active: boolean }>(`/threads/${t.id}/screen`)).active).toBe(true);
    expect(await sawFrame).toBe(true);

    const box = boxContainer(t.id) as string;
    expect(docker("inspect", "-f", "{{.Config.Image}} {{.Config.User}} {{.HostConfig.Privileged}}", box).out).toBe("bibuwork-box-desktop:latest 1000:1000 false");
    expect(docker("inspect", "-f", "{{.HostConfig.NetworkMode}}", box).out).toMatch(/^bibu-net-/);

    await say(t.id, { action: "type", text: "hallo welt" });
    const typed = await waitFor("Tippen fertig", async () => {
      const d = await load(t.id);
      return d.job?.status === "done" ? d : null;
    }, 120_000);
    const part = toolParts(typed).filter((p) => p.toolName === "screen").pop() as (ReturnType<typeof toolParts>[number] & { fileIds?: string[] }) | undefined;
    expect(part?.output).toContain("type ausgeführt");
    expect(part?.fileIds?.length).toBe(1);

    await say(t.id, { action: "start" });
    const again = await waitFor("Zweiter Start fragt trotz Immer erlauben", async () => {
      const d = await load(t.id);
      return d.job?.status === "waiting" && d.approvals.length === 1 ? d : null;
    }, 120_000);
    await admin.call(`/approvals/${again.approvals[0]?.id}`, { json: { decision: "deny" } });
    await waitFor("Abgelehnt", async () => (await load(t.id)).job?.status === "done", 120_000);

    await admin.call(`/threads/${t.id}/screen/stop`, { json: {} });
    expect((await admin.call<{ active: boolean }>(`/threads/${t.id}/screen`)).active).toBe(false);
    await say(t.id, { action: "click", x: 10, y: 10 });
    const after = await waitFor("Nach Stopp", async () => {
      const d = await load(t.id);
      return d.job?.status === "done" ? d : null;
    }, 120_000);
    expect(toolParts(after).filter((p) => p.toolName === "screen").pop()?.output).toContain("Keine freigegebene Bildschirm Sitzung");

    await admin.call(`/admin/users/${me}/screen`, { method: "PUT", json: { allowed: false } });
  }, 900_000);
});
