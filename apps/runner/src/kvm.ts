import { constants } from "node:fs";
import { access, readFile } from "node:fs/promises";

export type KvmState = { kvm: boolean; cpuVirt: boolean; reason: string };

export async function detectKvm(paths: { dev: string; cpuinfo: string } = { dev: "/dev/kvm", cpuinfo: "/proc/cpuinfo" }): Promise<KvmState> {
  const cpu = await readFile(paths.cpuinfo, "utf8").catch(() => "");
  const flags = cpu
    .split("\n")
    .filter((l) => /^flags\s*:/.test(l) || /^Features\s*:/.test(l))
    .join(" ");
  const cpuVirt = /\b(vmx|svm)\b/.test(flags);
  const dev = await access(paths.dev, constants.R_OK | constants.W_OK).then(
    () => true,
    () => false,
  );
  if (dev) return { kvm: true, cpuVirt, reason: "/dev/kvm ist nutzbar" };
  if (cpuVirt) return { kvm: false, cpuVirt, reason: "Die CPU kann Virtualisierung, aber /dev/kvm ist nicht durchgereicht oder nicht beschreibbar" };
  return { kvm: false, cpuVirt, reason: "Keine Hardware Virtualisierung gefunden" };
}

export function kvmCapabilities(s: KvmState): string[] {
  return [...(s.kvm ? ["kvm"] : []), ...(s.cpuVirt ? ["cpu-virt"] : [])];
}
