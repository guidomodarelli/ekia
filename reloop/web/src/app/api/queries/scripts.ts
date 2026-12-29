/**
 * Guiones' API (`/api/preproduction`, `server/routes/preproduction.ts`): the scripts Claude writes with
 * `tools/preproduction.py` and what the page changes. The texts come already escaped by the server, with only `<em>`
 * (the key word) and `<br>` left.
 */
import { queryOptions } from "@tanstack/react-query";
import type {
  Script,
  ScriptSummary,
  ScriptVariant as StoredVariant,
  Style as StoredStyle,
} from "../../../server/storage/preproduction.ts";
import type { ScriptCut } from "../../../comun/forecasts.ts";
import type { ScriptVerdicts } from "../../../comun/script-verdicts.ts";
import type { ResourceFile } from "../../../server/storage/script-resources.ts";
import type { ApiClient } from "../api-client.ts";

export type { Script, ScriptEdit, ScriptRequest, ScriptSummary, Shot } from "../../../server/storage/preproduction.ts";
export type { ResourceFile, ShareResources } from "../../../server/storage/script-resources.ts";

export type ScriptStatus = Script["estado"];

/** `GET /api/preproduction`: the scripts, newest first, and the person's speaking rate. */
export interface ScriptsAnswer {
  guiones?: ScriptSummary[];
  /** Measured by Claude in the person's videos (`preproduction.py pace`). */
  ritmo?: { valor?: number } | null;
  /** Words per second until it is measured. */
  ritmoPorDefecto?: number;
}

/** Draft openings may be empty while the user writes them. */
export type ScriptVariant = Partial<StoredVariant>;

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
  verdictsOf: (id: string) => ["scripts", "verdicts", id] as const,
  verdicts: (id: string, editado: number) => ["scripts", "verdicts", id, editado] as const,
  scaleProjects: ["scripts", "scale-projects"] as const,
  cuts: (id: string, editado: number) => ["scripts", "cuts", id, editado] as const,
};

/**
 * The script of `GET /api/preproduction/scripts/<id>`. The same route answers a style for `styles/<id>`, so the type
 * says either: a document without hooks is not a script.
 *
 * @param document what Reloop answered.
 * @returns the script.
 * @throws when Reloop answered a style.
 */
export function scriptOf(document: Script | StoredStyle): Script {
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

/** The videos that say they came out of a script. The key has its last save: they say whether it changed after them. */
export function scriptCutsQuery(api: ApiClient, id: string, editado: number) {
  return queryOptions({
    queryKey: scriptKeys.cuts(id, editado),
    queryFn: (): Promise<ScriptCut[]> =>
      api.call(api.rpc.api.preproduction.scripts[":id"].cuts.$get({ param: { id } })),
    // the list stays while it is compared with the new text
    placeholderData: (previous, query) => (query?.queryKey.includes(id) ? previous : undefined),
  });
}

/** Who read each version of a script. The key has its last save: a changed text never keeps the verdict of another. */
export function scriptVerdictsQuery(api: ApiClient, id: string, editado: number) {
  return queryOptions({
    queryKey: scriptKeys.verdicts(id, editado),
    queryFn: (): Promise<ScriptVerdicts> =>
      api.call(api.rpc.api.preproduction.scripts[":id"].verdicts.$get({ param: { id } })),
    // the ones of the text before stay while the new ones come: their `editado` tells them apart
    placeholderData: (previous, query) => (query?.queryKey.includes(id) ? previous : undefined),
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
