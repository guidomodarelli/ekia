/**
 * What Claude keeps between requests: the context of each piece and what the person asked to repeat.
 * @module production/workspace
 */
export type ResourceKind = "idea" | "series" | "script" | "video" | "story" | "piece" | "scale";

/** Claude completes it from the request and the material. The person corrects it with another request. */
export interface Brief {
  audience: string;
  goal: string;
  action: string;
}

export interface Plan extends Brief {
  id: string;
  updatedAt: string;
}

export interface PreferenceDraft {
  text: string;
  source: string;
}
export interface Preference extends PreferenceDraft {
  id: string;
  createdAt: string;
}
export interface Workspace {
  projects: Plan[];
  preferences: Preference[];
}
