/**
 * Guiones' API (`/api/preproduction`, `preproductionRoute` in `_worker.js`): the scripts Claude writes with
 * `tools/preproduction.py` and what the page changes. The texts come already escaped by the server, with only `<em>`
 * (the key word) and `<br>` left.
 */
import { queryOptions } from "@tanstack/react-query";
import type {
  ScriptRequest,
  Shot,
  Script as StoredScript,
  Style as StoredStyle,
} from "../../../server/storage/preproduction.ts";
import type { RecordingPlan, RecordingPlanEdit } from "../../../server/storage/recording-plan.ts";
import type { RecordingProgress, RecordingSummary } from "../../../server/storage/recording-session.ts";
import type { ResourceFile, ResourcesEdit, ShareResources } from "../../../server/storage/script-resources.ts";
import type { ApiClient } from "../api-client.ts";

export type { ScriptRequest, Shot } from "../../../server/storage/preproduction.ts";
export type { RecordingPlan, ResourceFile, ShareResources };

/** Recorded or still to record. */
export type ScriptStatus = "por grabar" | "grabado";

/** A row of `GET /api/preproduction` → `guiones`. */
export interface ScriptSummary {
  id: string;
  recording?: RecordingSummary;
  titulo?: string;
  segundos?: number;
  estado?: ScriptStatus;
  /** What the video is for (`SCRIPT_INTENTS`), or "" in a script saved before this field. */
  intencion?: string;
  /** How it is built (`SCRIPT_SHAPES`), or "". */
  forma?: string;
  /** What the viewer is asked at the end: the type of its `pedido` (`SCRIPT_REQUEST_TYPES`), or "". */
  pedido?: string;
  palabras?: number;
  /** The chosen hook plus the extra ones. */
  ganchos?: number;
  /** When Claude saved it, in seconds since 1970 (UTC). */
  creado?: number;
  /** The idea of the Ideas page it came from («Crear guion»), or "". */
  idea_id?: string;
  /** The episode of a series it came from («Crear guion» on Series), or "". */
  episodio_id?: string;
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
  /** How to record it and how to say it (the page sends them back with the hook, so editing its text keeps them). */
  tomas?: Shot[];
  como_decirlo?: string;
}

/** `GET /api/preproduction/scripts/<id>`. */
export interface Script {
  id: string;
  recording?: RecordingProgress;
  titulo?: string;
  idea?: string;
  /** Each hook, with how to record it and how to say it when Claude said so. */
  ganchos: { dice?: string; tomas?: Shot[]; como_decirlo?: string }[];
  /** The chosen hook (old scripts had several to pick from). */
  elegido?: number;
  variantes?: ScriptVariant[];
  /** Each line, with how to record it and how to say it when Claude said so. */
  partes: { texto?: string; tomas?: Shot[]; como_decirlo?: string }[];
  /** The final question, so people comment. */
  cierre?: string;
  /** The other final questions Claude proposed. */
  cierres_extra?: string[];
  /** How to record the final question. */
  cierre_tomas?: Shot[];
  /** How to say the closing. */
  cierre_como_decirlo?: string;
  /** What the video is for (`SCRIPT_INTENTS`), or "" in a script saved before this field. */
  intencion?: string;
  /** How it is built (`SCRIPT_SHAPES`; «Formato» on the page), or "". */
  forma?: string;
  /** What the viewer is asked at the end; the closing fulfils it. */
  pedido?: ScriptRequest;
  /** What to know before recording; missing in a script saved before it. */
  para_grabar?: RecordingPlan;
  /** What the video promises to send (the word the viewers comment is `pedido.palabra`); missing in a script saved before it. */
  recursos?: ShareResources;
  /** The text of the post («Descripción de la publicación»), plain with its paragraphs. */
  descripcion?: string;
  /** The speaking pace it was written for (words per second). */
  ritmo?: number | null;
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
  intencion?: string;
  forma?: string;
  pedido?: Partial<ScriptRequest>;
  /** «Para grabar»: the fields that change (what is absent stays as it was). */
  para_grabar?: RecordingPlanEdit;
  /** «Recursos para compartir»: the fields that change; the files are the ids of the ones already uploaded. */
  recursos?: ResourcesEdit;
  descripcion?: string;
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

/**
 * The script of `GET /api/preproduction/scripts/<id>`. The same route answers a style for `styles/<id>`, so the type
 * says either: a document without hooks is not a script.
 *
 * @param document what Reloop answered.
 * @returns the script.
 * @throws when Reloop answered a style.
 */
export function scriptOf(document: StoredScript | StoredStyle): StoredScript {
  if (!("ganchos" in document))
    throw new Error(`scripts:scriptOf Reloop respondió el estilo ${document.id} en vez de un guion`);
  return document;
}

/** The scripts and the speaking rate. */
export function scriptListQuery(api: ApiClient) {
  return queryOptions({
    queryKey: scriptKeys.list,
    queryFn: (): Promise<ScriptsAnswer> => api.call(api.rpc.api.preproduction.$get()),
  });
}

/** One script, to edit. */
export function scriptQuery(api: ApiClient, id: string) {
  return queryOptions({
    queryKey: scriptKeys.one(id),
    queryFn: async (): Promise<Script> =>
      scriptOf(await api.call(api.rpc.api.preproduction[":kind"][":id"].$get({ param: { kind: "scripts", id } }))),
  });
}

/**
 * Where a file of the script's resources is served: to see it (`inline`) or, with `download`, to save it. The same
 * address on the computer and on the phone (it goes through the phone's door with the rest of the script).
 *
 * @param scriptId the script.
 * @param fileId the file (`ResourceFile.id`).
 * @param download whether the browser should save it instead of showing it.
 * @returns the path.
 */
export const scriptFileUrl = (scriptId: string, fileId: string, download = false): string =>
  `/api/preproduction/scripts/${scriptId}/files/${fileId}${download ? "?download=1" : ""}`;

/**
 * Uploads a file for the script's resources (it still has to be listed with an edit of `recursos.archivos`). Uploading
 * the same content again answers the same file.
 *
 * @param api the client.
 * @param scriptId the script it is for.
 * @param file what the person picked.
 * @returns the file as the script lists it.
 */
export function uploadScriptFile(api: ApiClient, scriptId: string, file: File): Promise<ResourceFile> {
  return api.call(
    api.rpc.api.preproduction.scripts[":id"].files.$post(
      { param: { id: scriptId }, query: { name: file.name } },
      { init: { body: file } },
    ),
  );
}

/** The Contenido a escala projects, to know which scripts already have one. */
export function scaleProjectsQuery(api: ApiClient) {
  return queryOptions({
    queryKey: scriptKeys.scaleProjects,
    queryFn: (): Promise<ScaleProjectSummary[]> => api.call(api.rpc.api.scale.$get()),
  });
}
