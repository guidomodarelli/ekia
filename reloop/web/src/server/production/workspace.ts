/**
 * Stores the context Claude understood and what the person asked to repeat. Content stays in its native store.
 * @module server/production/workspace
 */
import { briefFields, briefLimits, emptyBrief } from "../../comun/production/constants/brief.ts";
import type { Brief, Plan, Preference, PreferenceDraft, Workspace } from "../../comun/production/workspace.ts";
import type { Bindings } from "../env.ts";
import { fail } from "../http.ts";
import { nextUpdatedAt } from "../storage/document-text.ts";
import { isIdeaId } from "../storage/ideas.ts";
import { isScriptId } from "../storage/preproduction.ts";
import { isBoardId } from "../storage/scale-boards.ts";
import { isSeriesId } from "../storage/series.ts";
import { isStoryId } from "../storage/stories.ts";
import { isPieceId } from "../storage/studio.ts";
import { isVideoId } from "../storage/video-meta.ts";

const KEY = "production/workspace.json";
const WRITE_ATTEMPTS = 5;
const CONFLICT = "Se guardó otro cambio. Revisá la versión actual antes de guardar.";
const validators = {
  idea: isIdeaId,
  script: isScriptId,
  series: isSeriesId,
  story: isStoryId,
  video: isVideoId,
  scale: isBoardId,
  piece: isPieceId,
};

export const isProductionId = (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{16,32}$/.test(id);

export function isResource(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 80) return false;
  const [kind, id, ...other] = value.split(":");
  return (
    !!kind &&
    !!id &&
    !other.length &&
    Object.hasOwn(validators, kind) &&
    validators[kind as keyof typeof validators](id)
  );
}

export function projectKey(value: unknown): string {
  if (
    isResource(value) ||
    (typeof value === "string" && value.startsWith("project:") && isProductionId(value.slice(8)))
  )
    return value;
  fail(400, "Elegí un proyecto válido.");
}

export function resourcesOf(value: unknown): string[] {
  if (
    !Array.isArray(value) ||
    value.length > briefLimits.resources ||
    !value.every(isResource) ||
    new Set(value).size !== value.length
  )
    fail(400, "Revisá los recursos elegidos. Cada pieza puede aparecer una sola vez.");
  return value;
}

export function checkedText(value: unknown, limit: number, required = false) {
  if (typeof value !== "string" || value.length > limit || (required && !value.trim()))
    fail(400, "Revisá los campos obligatorios y la extensión del texto.");
  return value.trim();
}

export function revisionOf(value: unknown) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) fail(400, "Falta la revisión de origen.");
  return value;
}

async function readWorkspace(env: Bindings) {
  const object = await env.VIDEOS.get(KEY);
  const data: Workspace = object ? await object.json<Workspace>() : { projects: [], preferences: [] };
  return { data, etag: object?.etag };
}

export async function workspaceOf(env: Bindings) {
  return (await readWorkspace(env)).data;
}

/** Reapply a change to the latest snapshot on unrelated writes. Per-entry revisions protect the same edit. */
async function changeWorkspace<Entry>(env: Bindings, change: (workspace: Workspace) => Entry) {
  for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt++) {
    const { data, etag } = await readWorkspace(env);
    const result = change(data);
    const stored = await env.VIDEOS.put(KEY, JSON.stringify(data), {
      httpMetadata: { contentType: "application/json" },
      onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: "*" },
    });
    if (stored) return result;
  }
  fail(409, CONFLICT);
}

type Learned = { context: Partial<Brief>; remember: string[] };

/** Check what an assistant reports before anything changes. Both parts are optional. */
export function learnedOf(sent: Record<string, unknown>): Learned {
  const context: Partial<Brief> = {};
  if (sent.context !== undefined) {
    const fields = sent.context;
    if (!fields || typeof fields !== "object" || Array.isArray(fields)) fail(400, "Revisá el contexto informado.");
    for (const [key, value] of Object.entries(fields)) {
      if (!Object.hasOwn(briefFields, key)) fail(400, "Revisá los campos del contexto informado.");
      context[key as keyof Brief] = checkedText(value, briefLimits.paragraph, true);
    }
  }
  const remember = sent.remember ?? [];
  if (!Array.isArray(remember) || remember.length > briefLimits.remember)
    fail(400, "Revisá la lista de lo que hay que recordar.");
  return { context, remember: remember.map((text) => checkedText(text, briefLimits.paragraph, true)) };
}

const sameWords = (first: string, second: string) =>
  first.trim().toLocaleLowerCase("es") === second.trim().toLocaleLowerCase("es");

/** Add something once. The words identify it, so repeating a request never duplicates it. */
function rememberIn(workspace: Workspace, id: string, draft: PreferenceDraft) {
  const known = workspace.preferences.find((rule) => sameWords(rule.text, draft.text));
  if (known) return known;
  if (workspace.preferences.some((rule) => rule.id === id)) fail(409, CONFLICT);
  const entry: Preference = { ...draft, id, createdAt: new Date().toISOString() };
  workspace.preferences.unshift(entry);
  return entry;
}

/** Keep what the assistant understood. Fields it leaves out stay as they were. */
export async function keepLearned(env: Bindings, projectId: string, { context, remember }: Learned, source: string) {
  if (!remember.length && !Object.keys(context).length) return;
  await changeWorkspace(env, (workspace) => {
    if (Object.keys(context).length) {
      const current = workspace.projects.find((plan) => plan.id === projectId);
      const updatedAt = nextUpdatedAt(new Date().toISOString(), current?.updatedAt);
      const next: Plan = { ...emptyBrief, ...current, ...context, id: projectId, updatedAt };
      workspace.projects = [next, ...workspace.projects.filter((plan) => plan.id !== projectId)];
    }
    for (const text of remember) rememberIn(workspace, crypto.randomUUID().replaceAll("-", ""), { text, source });
  });
}

export async function savePreference(env: Bindings, id: string, sent: Record<string, unknown>) {
  if (!isProductionId(id)) fail(400, "Revisá el identificador de lo que querés recordar.");
  const text = checkedText(sent.text, briefLimits.paragraph, true);
  const source = checkedText(sent.source, briefLimits.source, true);
  return changeWorkspace(env, (workspace) => rememberIn(workspace, id, { text, source }));
}

/** Forgetting twice is the same as forgetting once. */
export async function forgetPreference(env: Bindings, id: string) {
  if (!isProductionId(id)) fail(400, "Revisá el identificador de lo que querés olvidar.");
  return changeWorkspace(env, (workspace) => {
    workspace.preferences = workspace.preferences.filter((rule) => rule.id !== id);
    return { id };
  });
}
