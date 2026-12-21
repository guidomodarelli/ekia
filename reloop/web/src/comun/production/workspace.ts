/**
 * Links existing assets to an editorial brief without copying or renaming their files.
 * @module production/workspace
 */
import type { Outcome } from "../outcomes.ts";

export type ResourceKind = "idea" | "series" | "script" | "video" | "story" | "piece" | "scale";
export type Metric = Exclude<keyof Outcome, "campaign" | "audience" | "from" | "to" | "currency" | "retentionBySecond">;
export type Scope = "project" | "profile" | "style";

export interface Brief {
  title: string;
  profile: string;
  style: string;
  goal: string;
  audience: string;
  concern: string;
  known: string;
  unfamiliar: string;
  takeaway: string;
  action: string;
  avoid: string;
  notes: string;
  metric: Metric | "";
  resources: string[];
}

export interface Plan extends Brief {
  id: string;
  revision: number;
  updatedAt: string;
  history: { revision: number; at: string; author: string; fields: string[] }[];
}

export interface PreferenceDraft {
  projectId: string;
  profile: string;
  style: string;
  scope: Scope;
  text: string;
  source: string;
}
export interface Preference extends PreferenceDraft {
  id: string;
  active: boolean;
  revision: number;
  createdAt: string;
  updatedAt: string;
}
export interface Workspace {
  projects: Plan[];
  preferences: Preference[];
}

/**
 * Matches only rules approved for this project or the exact person and optional style.
 * @param rule - An explicit preference, never an inferred one.
 * @param plan - Current production identity.
 * @returns Whether to include the rule in a new request.
 */
export function appliesTo(rule: Preference, plan: Pick<Plan, "id" | "profile" | "style">) {
  if (!rule.active) return false;
  if (rule.scope === "project") return rule.projectId === plan.id;
  return !!plan.profile && rule.profile === plan.profile && (rule.scope === "profile" || rule.style === plan.style);
}
