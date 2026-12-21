/**
 * Stores only manual links, context and explicitly confirmed preferences. Existing content stays in its native store.
 * @module server/production/workspace
 */
import { metrics } from "../../comun/outcomes.ts";
import { briefFields, briefLimits, emptyBrief } from "../../comun/production/constants/brief.ts";
import type { Brief, Plan, Preference, Workspace } from "../../comun/production/workspace.ts";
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

function identity(value: unknown) {
  const name = checkedText(value, briefLimits.identity);
  if (name && !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u.test(name))
    fail(400, "Usá letras, números, espacios o guiones para la persona y el estilo.");
  return name.toLowerCase();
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

export async function savePlan(env: Bindings, id: string, sent: Record<string, unknown>, author: string) {
  const revision = revisionOf(sent.revision);
  const fields: Brief = { ...emptyBrief, resources: resourcesOf(sent.resources) };
  for (const key of Object.keys(briefFields) as (keyof typeof briefFields)[]) {
    fields[key] =
      key === "profile" || key === "style"
        ? identity(sent[key])
        : checkedText(sent[key], key === "title" ? briefLimits.title : briefLimits.paragraph, key === "title");
  }
  if (sent.metric !== "" && (typeof sent.metric !== "string" || !Object.hasOwn(metrics, sent.metric)))
    fail(400, "Elegí una medición de la lista.");
  fields.metric = sent.metric as Brief["metric"];
  return changeWorkspace(env, (workspace) => {
    const current = workspace.projects.find((plan) => plan.id === id);
    const changed = (Object.keys(fields) as (keyof Brief)[]).filter(
      (key) => JSON.stringify(fields[key]) !== JSON.stringify((current ?? emptyBrief)[key]),
    );
    if (current && !changed.length) return current;
    if ((current?.revision ?? 0) !== revision) fail(409, CONFLICT);
    const at = nextUpdatedAt(new Date().toISOString(), current?.updatedAt);
    const next: Plan = {
      ...fields,
      id,
      revision: revision + 1,
      updatedAt: at,
      history: [...(current?.history ?? []), { revision: revision + 1, at, author, fields: changed }],
    };
    workspace.projects = [next, ...workspace.projects.filter((plan) => plan.id !== id)];
    return next;
  });
}

export async function savePreference(env: Bindings, id: string, sent: Record<string, unknown>) {
  if (!isProductionId(id)) fail(400, "Revisá el identificador de la preferencia.");
  const projectId = projectKey(sent.projectId);
  const scope = sent.scope;
  if (scope !== "project" && scope !== "profile" && scope !== "style") fail(400, "Elegí dónde se aplica.");
  const profile = identity(sent.profile);
  const style = identity(sent.style);
  if ((scope !== "project" && !profile) || (scope === "style" && !style))
    fail(400, "Indicá la persona y, si corresponde, el estilo.");
  const text = checkedText(sent.text, briefLimits.paragraph, true);
  const source = checkedText(sent.source, briefLimits.source, true);
  const now = new Date().toISOString();
  const entry: Preference = {
    id,
    projectId,
    profile,
    style,
    scope,
    text,
    source,
    createdAt: now,
    updatedAt: now,
    active: true,
    revision: 1,
  };
  return changeWorkspace(env, (workspace) => {
    const saved = workspace.preferences.find((rule) => rule.id === id);
    if (saved) {
      if (
        saved.projectId === projectId &&
        saved.style === style &&
        saved.profile === profile &&
        saved.scope === scope &&
        saved.text === text &&
        saved.source === source
      )
        return saved;
      fail(409, CONFLICT);
    }
    workspace.preferences.unshift(entry);
    return entry;
  });
}

export async function togglePreference(env: Bindings, id: string, sent: Record<string, unknown>) {
  const revision = revisionOf(sent.revision);
  const active = sent.active;
  if (typeof active !== "boolean" || !isProductionId(id)) fail(400, "Revisá la preferencia y su estado.");
  return changeWorkspace(env, (workspace) => {
    const rule = workspace.preferences.find((item) => item.id === id);
    if (!rule) fail(404, "No encontré esa preferencia.");
    if (rule.revision !== revision) fail(409, CONFLICT);
    rule.active = active;
    rule.revision++;
    rule.updatedAt = nextUpdatedAt(new Date().toISOString(), rule.updatedAt);
    return rule;
  });
}
