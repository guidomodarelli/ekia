/** Public progress and handoff contracts. The lease belongs only to the claiming worker. */
import type { taskNames, jobStateNames } from "./constants/jobs.ts";
import type { Brief } from "./workspace.ts";

export type JobKind = keyof typeof taskNames;
export type JobState = keyof typeof jobStateNames;
export type JobAgent = "claude" | "codex" | "other";
export type JobCommand = { revision: number; action: "cancel" | "resume" | "reply" | "manual"; text?: string };
export type JobReport = {
  lease: string;
  event: "progress" | "fail" | "complete" | "question" | "cancelled";
  message: string;
  outputs: string[];
};
export interface JobRequest {
  projectId: string;
  request: string;
  kind: JobKind;
  resources: string[];
  mode: "auto" | "manual";
}
export interface JobSummary extends Omit<JobRequest, "request"> {
  id: string;
  state: JobState;
  revision: number;
  createdAt: string;
  updatedAt: string;
  title: string;
  outputs: string[];
  attempt: number;
}
export interface Job extends JobSummary {
  request: string;
  message: string;
  messages: { author: "assistant" | "person"; text: string; at: string }[];
  context: { brief: Brief; preferences: string[] };
}
export function canResume(state: JobState) {
  return state === "failed" || state === "cancelled" || state === "interrupted";
}
export function inProgress(state: JobState) {
  return state === "running" || state === "cancelling" || state === "queued";
}
