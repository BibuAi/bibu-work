import { EgressSettings, type BoxNetwork } from "@bibu/shared";
import { log } from "../log";
import { onRunnerConnected, runnerHub } from "../runner/hub";
import type { RunnerClient } from "../runner/client";
import { getRawSetting, setRaw } from "./settings";

export async function getEgressSettings(): Promise<EgressSettings> {
  const parsed = EgressSettings.safeParse((await getRawSetting<unknown>("egress")) ?? {});
  return parsed.success ? parsed.data : EgressSettings.parse({});
}

async function push(runner: RunnerClient, domains: string[]): Promise<void> {
  if (!runner.info.capabilities.includes("egress")) return;
  try {
    await runner.setAllowlist(domains);
  } catch (err) {
    log.warn({ err, runner: runner.info.id }, "Allowlist konnte nicht an den Runner gesendet werden");
  }
}

export async function saveEgressSettings(next: Partial<EgressSettings>): Promise<EgressSettings> {
  const cur = await getEgressSettings();
  const merged = EgressSettings.parse({ ...cur, ...next, allowlist: [...new Set(next.allowlist ?? cur.allowlist)].sort() });
  await setRaw("egress", merged);
  await Promise.all(runnerHub.list().map((r) => push(r, merged.allowlist)));
  return merged;
}

export async function networkForThread(mode: BoxNetwork | null): Promise<BoxNetwork> {
  return mode ?? (await getEgressSettings()).defaultMode;
}

onRunnerConnected(async (runner) => {
  await push(runner, (await getEgressSettings()).allowlist);
});
