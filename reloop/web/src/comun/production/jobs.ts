/** Public progress and handoff contracts. The lease belongs only to the claiming worker. */
import type { taskNames, jobStateNames } from "./constants/jobs.ts";
import type { ComparisonManifest } from "../comparison.ts";
import type { Outcome } from "../outcomes.ts";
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
  /** What the assistant understood of the piece. Only the fields that are new or that the person corrected. */
  context?: Partial<Brief>;
  /** What the person explicitly asked to repeat in every request. */
  remember?: string[];
  /** What it read in the screenshots. Only when it completes a `results` request. */
  metrics?: Outcome;
};
export interface JobRequest {
  projectId: string;
  request: string;
  kind: JobKind;
  resources: string[];
  comparisonRevision?: number;
  /** Screenshots of the statistics of its only video. Only in a `results` request. */
  captures?: string[];
  mode: "auto" | "manual";
}
export interface JobSummary extends Omit<JobRequest, "request" | "captures"> {
  id: string;
  state: JobState;
  revision: number;
  createdAt: string;
  updatedAt: string;
  title: string;
  outputs: string[];
  attempt: number;
  expected?: number;
}
export type RecordingSources = { script: string; takes: string[]; supports: Record<string, string> };
export interface Job extends JobSummary {
  request: string;
  captures?: string[];
  /** Read and still to be confirmed by the person: it is not a saved result. */
  metrics?: Outcome;
  message: string;
  messages: { author: "assistant" | "person"; text: string; at: string }[];
  context: { brief: Brief; preferences: string[]; recordings?: RecordingSources[]; comparison?: ComparisonManifest };
}
export function canResume(state: JobState) {
  return state === "failed" || state === "cancelled" || state === "interrupted";
}
export function inProgress(state: JobState) {
  return state === "running" || state === "cancelling" || state === "queued";
}
