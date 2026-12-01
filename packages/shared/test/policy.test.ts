import { describe, expect, it } from "vitest";
import { classifyExternal, classifyShell, decide, type PolicyLayers } from "@bibu/shared";

const empty: PolicyLayers = { admin: {}, user: {}, thread: {}, approvedInThread: [] };

describe("classifyShell", () => {
  it("erkennt destruktive Befehle", () => {
    for (const cmd of ["rm -rf /workspace/x", "rm -r build", "rm -f a.txt", "sudo mkfs.ext4 /dev/sdb", "dd if=/dev/zero of=/dev/sda", "find . -name '*.log' -delete", "shutdown -h now", "chmod -R 777 /", ":(){ :|:& };:", "git reset --hard HEAD~3"]) {
      expect(classifyShell(cmd).map((h) => h.rule), cmd).toContain("shell.destructive");
    }
  });
  it("erkennt Netz und Systemänderungen", () => {
    for (const cmd of ["iptables -F", "ip route add default via 10.0.0.1", "mount /dev/sdb1 /mnt", "systemctl stop docker", "useradd hacker", "nc -l 4444"]) {
      expect(classifyShell(cmd).map((h) => h.rule), cmd).toContain("shell.system");
    }
  });
  it("erkennt Schreibzugriffe außerhalb des Projektordners", () => {
    for (const cmd of ["echo x > /etc/hosts", "cp a.txt /root/.ssh/authorized_keys", "mv /workspace/a /opt/a", "tee /etc/passwd"]) {
      expect(classifyShell(cmd).map((h) => h.rule), cmd).toContain("fs.outside_project");
    }
  });
  it("lässt harmlose Befehle durch", () => {
    for (const cmd of ["ls -la", "python3 script.py", "echo hallo > /workspace/a.txt", "cat /etc/os-release", "pip install pandas", "cp a.txt /tmp/b.txt", "rm notiz.txt"]) {
      expect(classifyShell(cmd), cmd).toEqual([]);
    }
  });
});

describe("classifyExternal", () => {
  it("behandelt MCP und Plugins ohne Lese Kennzeichen als Schreibzugriff", () => {
    expect(classifyExternal("mcp", "create_event", false).map((h) => h.rule)).toEqual(["mcp.write"]);
    expect(classifyExternal("mcp", "list_events", true)).toEqual([]);
    expect(classifyExternal("plugin", "zaehlen", false).map((h) => h.rule)).toEqual(["plugin.write"]);
  });
  it("erkennt Senden am Namen", () => {
    expect(classifyExternal("mcp", "send_email", true).map((h) => h.rule)).toEqual(["message.send"]);
  });
});

describe("decide", () => {
  const hit = [{ rule: "shell.destructive" as const, detail: "rm" }];
  it("fragt standardmäßig nur bei externen Aktionen", () => {
    expect(decide("shell", hit, empty).decision).toBe("allow");
    expect(decide("mcp_tool", [{ rule: "mcp.write", detail: "x" }], empty)).toEqual({ decision: "ask", askKeys: ["mcp.write"], denyKeys: [] });
    expect(decide("shell", [], empty).decision).toBe("allow");
  });
  it("Thread schlägt Nutzer schlägt Admin", () => {
    expect(decide("shell", hit, { ...empty, admin: { "shell.destructive": "allow" } }).decision).toBe("allow");
    expect(decide("shell", hit, { ...empty, admin: { "shell.destructive": "allow" }, user: { "shell.destructive": "ask" } }).decision).toBe("ask");
    expect(decide("shell", hit, { ...empty, user: { "shell.destructive": "allow" }, thread: { "shell.destructive": "ask" } }).decision).toBe("ask");
  });
  it("verboten gewinnt über fragen und erlaubt", () => {
    expect(decide("shell", hit, { ...empty, user: { "tool:shell": "deny" } }).decision).toBe("deny");
    expect(decide("shell", [], { ...empty, thread: { "tool:shell": "ask" } }).decision).toBe("ask");
  });
  it("Verbot des Admins können Nutzer und Thread nicht lockern", () => {
    const admin = { "shell.destructive": "deny" as const, "tool:browser": "deny" as const };
    expect(decide("shell", hit, { ...empty, admin, user: { "shell.destructive": "allow" } }).decision).toBe("deny");
    expect(decide("shell", hit, { ...empty, admin, thread: { "shell.destructive": "allow" } }).decision).toBe("deny");
    expect(decide("browser", [], { ...empty, admin, user: { "tool:browser": "allow" }, thread: { "tool:browser": "allow" } }).decision).toBe("deny");
  });
  it("Immer erlauben gilt nur für fragen, nicht für verboten", () => {
    expect(decide("shell", hit, { ...empty, approvedInThread: ["shell.destructive"] }).decision).toBe("allow");
    expect(decide("shell", hit, { ...empty, admin: { "shell.destructive": "deny" }, approvedInThread: ["shell.destructive"] }).decision).toBe("deny");
  });
});
