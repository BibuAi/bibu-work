import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { detectKvm, kvmCapabilities } from "../src/kvm";

describe("Virtualisierung und Backends", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "bibu-kvm-"));
  const cpu = (flags: string) => {
    const f = path.join(dir, `cpu-${Math.random().toString(36).slice(2)}`);
    writeFileSync(f, `processor\t: 0\nflags\t\t: fpu ${flags} sse\n`);
    return f;
  };
  const dev = path.join(dir, "kvm");
  writeFileSync(dev, "");

  it("meldet kvm nur, wenn das Gerät nutzbar ist", async () => {
    expect(await detectKvm({ dev, cpuinfo: cpu("vmx") })).toMatchObject({ kvm: true, cpuVirt: true });
    expect(await detectKvm({ dev: path.join(dir, "fehlt"), cpuinfo: cpu("svm") })).toMatchObject({ kvm: false, cpuVirt: true });
    expect(await detectKvm({ dev: path.join(dir, "fehlt"), cpuinfo: cpu("") })).toMatchObject({ kvm: false, cpuVirt: false });
    expect(kvmCapabilities({ kvm: true, cpuVirt: true, reason: "" })).toEqual(["kvm", "cpu-virt"]);
    expect(kvmCapabilities({ kvm: false, cpuVirt: true, reason: "" })).toEqual(["cpu-virt"]);
  });

  it("Docker ist das einzige Backend", async () => {
    process.env.RUNNER_TOKEN ??= "test-runner-token";
    const { dockerBackend, selectBackend } = await import("../src/backend");
    expect(selectBackend("docker")).toBe(dockerBackend);
    expect(() => selectBackend("vm")).toThrow(/VM Backend/);
  });
});
