/**
 * Guiones' API (`/api/preproduction`, `preproductionRoute` in `_worker.js`): the scripts Claude writes with
 * `tools/preproduction.py` and what the page changes. The texts come already escaped by the server, with only `<em>`
 * (the key word) and `<br>` left.
 */
import { queryOptions } from "@tanstack/react-query";
import type { ApiClient } from "../api-client.ts";

/** Recorded or still to record. */
export type ScriptStatus = "por grabar" | "grabado";

/** A row of `GET /api/preproduction` → `guiones`. */
export interface ScriptSummary {
  id: string;
  titulo?: string;
  segundos?: number;
  estado?: ScriptStatus;
  palabras?: number;
  /** The chosen hook plus the extra ones. */
  ganchos?: number;
  /** When Claude saved it, in seconds since 1970 (UTC). */
  creado?: number;
}

/** `GET /api/preproduction`: the scripts, newest first, and the person's speaking rate. */
export interface ScriptsAnswer {
  guiones?: ScriptSummary[];
  /** Measured by Claude in the person's videos (`preproduction.py pace`). */
  ritmo?: { valor?: number } | null;
  /** Words per second until it is measured. */
  ritmoPorDefecto?: number;
}

/** An extra hook for Trial Reels. */
export interface ScriptVariant {
  dice?: string;
  placa?: string;
  angulo?: string;
}

/** `GET /api/preproduction/scripts/<id>`. */
export interface Script {
  id: string;
  titulo?: string;
  idea?: string;
  ganchos: { dice?: string }[];
  /** The chosen hook (old scripts had several to pick from). */
  elegido?: number;
  variantes?: ScriptVariant[];
  partes: { texto?: string }[];
  /** The final question, so people comment. */
  cierre?: string;
  /** The other final questions Claude proposed. */
  cierres_extra?: string[];
  segundos?: number;
  estado?: ScriptStatus;
  /** When it was last saved: the page sends it back so a newer save by Claude is not overwritten (409). */
  editado?: number;
}

/** What the page sends to `POST /api/preproduction/scripts/<id>` (each field is optional). */
export interface ScriptEdit {
  gancho?: string;
  partes?: string[];
  cierre?: string;
  cierres_extra?: string[];
  variantes?: ScriptVariant[];
  estado?: ScriptStatus;
}

/** `POST /api/preproduction/delete` and `/api/preproduction/restore`. */
export interface TrashAnswer {
  borrados?: number;
  restaurados?: number;
  guiones?: ScriptSummary[];
}

/** A row of `GET /api/scale` (only what Guiones reads): the script a Contenido a escala project came from. */
export interface ScaleProjectSummary {
  id: string;
  guion?: string | null;
}

export const scriptKeys = {
  all: ["scripts"] as const,
  list: ["scripts", "list"] as const,
  one: (id: string) => ["scripts", "one", id] as const,
  scaleProjects: ["scripts", "scale-projects"] as const,
};

/** The scripts and the speaking rate. */
export function scriptListQuery(api: ApiClient) {
  return queryOptions({ queryKey: scriptKeys.list, queryFn: () => api.get<ScriptsAnswer>("/api/preproduction") });
}

/** One script, to edit. */
export function scriptQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: scriptKeys.one(id),
    queryFn: () => api.get<Script>(`/api/preproduction/scripts/${id}`),
  });
}

/** The Contenido a escala projects, to know which scripts already have one. */
export function scaleProjectsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: scriptKeys.scaleProjects,
    queryFn: () => api.get<ScaleProjectSummary[]>("/api/scale"),
  });
}
