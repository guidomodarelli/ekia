/** Shared editing helpers for post descriptions, messages and resource attachments. */
import type { ScriptRequest, ShareResources } from "../../api/queries/scripts.ts";
import { plainTextOf } from "./script-text.ts";

const KILOBYTE = 1024;
const MEGABYTE = KILOBYTE * 1024;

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
