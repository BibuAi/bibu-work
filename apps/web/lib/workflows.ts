import type { PermissionMode, WorkflowParam, WorkflowStep } from "./types";

export type Workflow = {
  id: string;
  name: string;
  description: string;
  projectId: string | null;
  permissionMode: PermissionMode;
  params: WorkflowParam[];
  steps: WorkflowStep[];
  createdAt: string;
  updatedAt: string;
  runCount: number;
  lastRunAt: string | null;
};

export type WorkflowRun = {
  id: string;
  threadId: string | null;
  jobId: string | null;
  status: string;
  currentStep: number;
  params: Record<string, string>;
  trigger: string;
  createdAt: string;
  finishedAt: string | null;
};
