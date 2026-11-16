import type {
  BoxExecResult,
  BoxListResult,
  BoxStatusResult,
  FsListResult,
  FsReadResult,
  BoxNetwork,
  RunnerInfo,
  WorkspaceMount,
} from "@bibu/shared";

export type ExecOptions = {
  cwd?: string;
  timeoutSec: number;
  env?: Record<string, string>;
  stdin?: string;
  onOutput?: (stream: "stdout" | "stderr", data: string) => void;
  signal?: AbortSignal;
};

export interface RunnerClient {
  readonly info: RunnerInfo;
  readonly connected: boolean;
  ensureBox(threadId: string, userId: string, mount: WorkspaceMount, network: BoxNetwork, desktop: boolean): Promise<{ containerId: string; created: boolean }>;
  setAllowlist(domains: string[]): Promise<void>;
  exec(threadId: string, command: string, opts: ExecOptions): Promise<BoxExecResult>;
  stopBox(threadId: string): Promise<void>;
  boxStatus(threadId: string): Promise<BoxStatusResult>;
  listBoxes(): Promise<BoxListResult["boxes"]>;
  readFile(root: string, path: string, encoding: "utf8" | "base64", maxBytes: number): Promise<FsReadResult>;
  writeFile(root: string, path: string, content: string, encoding: "utf8" | "base64"): Promise<{ size: number; path: string }>;
  listFiles(root: string, path: string, recursive?: boolean): Promise<FsListResult["entries"]>;
  removePath(root: string, path: string): Promise<void>;
}

export type RunnerRequirements = { labels?: string[]; capabilities?: string[]; privat?: boolean };
