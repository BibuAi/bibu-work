import type { BoxExecResult, BoxListResult, BoxNetwork, BoxStatusResult, WorkspaceMount } from "@bibu/shared";
import { boxStatus, cancelExec, dockerAvailable, ensureBox, execInBox, listBoxes, stopBox, type ExecRequest } from "./boxes";

export type BackendKind = "docker" | "vm";

export interface BoxBackend {
  readonly kind: BackendKind;
  available(): Promise<boolean>;
  ensure(threadId: string, userId: string, mount: WorkspaceMount, network: BoxNetwork, desktop: boolean): Promise<{ containerId: string; created: boolean }>;
  exec(req: ExecRequest, onOutput: (stream: "stdout" | "stderr", data: string) => void): Promise<BoxExecResult>;
  cancel(execId: string): Promise<boolean>;
  stop(threadId: string): Promise<boolean>;
  status(threadId: string): Promise<BoxStatusResult>;
  list(): Promise<BoxListResult>;
}

export const dockerBackend: BoxBackend = {
  kind: "docker",
  available: dockerAvailable,
  ensure: ensureBox,
  exec: execInBox,
  cancel: cancelExec,
  stop: stopBox,
  status: boxStatus,
  list: listBoxes,
};

export function selectBackend(kind: BackendKind): BoxBackend {
  if (kind === "docker") return dockerBackend;
  throw new Error("Das VM Backend ist noch nicht eingebaut. Nur Docker steht zur Verfügung.");
}
