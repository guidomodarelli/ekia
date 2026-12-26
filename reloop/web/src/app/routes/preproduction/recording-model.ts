/**
 * «Para grabar» and «Recursos para compartir» of a script, without the page: what a script saved before them has, when a
 * video promises something (and so shows its resources), how existing hook recommendations follow edits, file sizes and the requests copied for
 * Claude's chat.
 */
import type { RecordingPlan, ScriptRequest, ShareResources } from "../../api/queries/scripts.ts";
import { plainTextOf } from "./script-text.ts";

/** A script with nothing in «Para grabar» (what one saved before it has). */
export const EMPTY_PLAN: RecordingPlan = { gancho: null, porque: "", preparar: [], orden: [] };
/** A script that shares nothing. */
export const EMPTY_RESOURCES: ShareResources = { archivos: [], mensaje: "", pregunta: "" };

const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * 1024;

/**
 * The script's «Para grabar» (empty for one saved before it).
 *
 * @param script what Reloop sent.
 */
export const planOf = (script: { para_grabar?: RecordingPlan }): RecordingPlan => script.para_grabar ?? EMPTY_PLAN;

/**
 * The script's resources (empty for one saved before them).
 *
 * @param script what Reloop sent.
 */
export const resourcesOf = (script: { recursos?: ShareResources }): ShareResources =>
  script.recursos ?? EMPTY_RESOURCES;

/**
 * Whether the page shows «Recursos para compartir»: the video asks to comment a word (it promises something), or it
 * already has something loaded there, so changing the request never hides what was written.
 *
 * @param requestType the script's `pedido.tipo` ("" when none).
 * @param resources what the script shares.
 */
export const promisesResources = (requestType: string, resources: ShareResources): boolean =>
  requestType === "comenta" ||
  resources.archivos.length > 0 ||
  !!resources.mensaje.trim() ||
  !!resources.pregunta.trim();

/**
 * The recommended hook after the extra hooks changed (one was removed or its text was emptied): it stays on the same
 * hook, which may now have another number, or on none if that hook is gone. The plan keeps the hook by its number (G1 is
 * the script's own, G2 and G3 the extra ones in order), so without this a change points it at another hook.
 *
 * @param recommended the plan's hook, or null.
 * @param before the keys of the extra hooks (the rows of the page) in the order the numbers were given: the first is G2.
 * @param after the keys of the extra hooks that have text now, in order.
 * @returns the plan's hook now; the same one when it is not an extra hook the page knew.
 */
export function followHook(
  recommended: RecordingPlan["gancho"],
  before: readonly number[],
  after: readonly number[],
): RecordingPlan["gancho"] {
  if (recommended === null || recommended < 2) return recommended;
  const key = before[recommended - 2];
  if (key === undefined) return recommended;
  const position = after.indexOf(key);
  return position < 0 ? null : ((position + 2) as RecordingPlan["gancho"]);
}

/**
 * A file's size as a person reads it: «340 KB», «1,2 MB».
 *
 * @param bytes the size.
 */
export function formatFileSize(bytes: number): string {
  if (bytes >= MEGABYTE) return `${(bytes / MEGABYTE).toFixed(bytes >= 10 * MEGABYTE ? 0 : 1).replace(".", ",")} MB`;
  return `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / KILOBYTE))} KB`;
}

/**
 * Ask for a caption only. The request includes the script reference (see
 * `preproduction.py --help`).
 *
 * @param titleHtml the script's title.
 * @returns the text.
 */
export const descriptionRequest = (titleHtml: string | undefined): string =>
  `Escribí o mejorá la introducción del Reel «${plainTextOf(titleHtml)}». Conservá lo que ya escribí y respetá el tono del guion. ` +
  "Guardá solo descripcion con preproduction.py recording y un JSON que contenga únicamente esa clave. No cambies el guion ni las tomas.";

/**
 * «Que lo haga Claude», for the resources: the file to make, the message and the question.
 *
 * @param titleHtml the script's title.
 * @param request the script's `pedido`: the word and what is sent for it.
 * @returns the text.
 */
export function resourceRequest(
  titleHtml: string | undefined,
  request: Pick<ScriptRequest, "palabra" | "que">,
): string {
  const promise =
    request.palabra || request.que
      ? `el video promete mandar ${request.que ? `«${request.que}»` : "algo"} a quien comente ${request.palabra ? `«${request.palabra}»` : "la palabra"}`
      : "lo que promete el video";
  return (
    `Armá los recursos de mi guion «${plainTextOf(titleHtml)}»: ${promise}. ` +
    "Hacé el archivo (un PDF o imágenes), el mensaje para mandarlo y la pregunta que sigue cuando contestan."
  );
}
